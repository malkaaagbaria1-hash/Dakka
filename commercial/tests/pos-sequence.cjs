'use strict'
const assert=require('node:assert/strict')
const {test}=require('node:test')
test('POS retries retain order across outages, disabled connections and account suspension',async()=>{
 const store=require('../local/store.cjs')(':memory:')
 const {db}=store
 const seen=[]
 const hub=require('../local/pos.cjs')({store,callbackOrigins:['https://merchant.example'],fetchImpl:async(url,opts)=>{
  assert.equal(opts.redirect,'error')
  seen.push(JSON.parse(opts.body).status)
  return new Response('',{status:seen.length===1?503:200})
 }})
 try{
  const doc=db.prepare('INSERT INTO docs(c,k,v) VALUES(?,?,?)')
  doc.run('fleetProfiles','owner',JSON.stringify({role:'business',name:'Kitchen'}))
  doc.run('dispatchBranches','kitchen',JSON.stringify({owner:'owner',active:true}))
  const user={uid:'owner'},data={provider:'webhook',branch:'kitchen',name:'POS',callback:'https://merchant.example/updates'}
  const {id}=hub.save(user,data)
  const add=db.prepare('INSERT INTO pos_outbox(connection,orderId,body,next) VALUES(?,?,?,0)')
  for(const job of ['job','other'])db.prepare('INSERT INTO pos_orders(orderId,connection,externalId) VALUES(?,?,?)').run(job,id,job)
  for(const status of ['received','courier_assigned','picked_up'])add.run(id,'job',JSON.stringify({status}))
  add.run(id,'other',JSON.stringify({status:'cancelled'}))
  const retry=()=>db.exec('UPDATE pos_outbox SET next=0 WHERE done=0')
  await hub.flush()
  await hub.flush()
  assert.deepEqual(seen,['received','cancelled'])
  hub.save(user,{...data,id,active:false})
  retry();await hub.flush()
  assert.equal(seen.length,2)
  hub.save(user,{...data,id,active:true})
  retry();await hub.flush()
  assert.deepEqual(seen,['received','cancelled','received'])
  await hub.flush()
  assert.equal(seen.at(-1),'courier_assigned')
  doc.run('blocked','owner','{}')
  await hub.flush()
  assert.equal(seen.length,4)
  assert.equal(db.prepare('SELECT count(*) n FROM pos_outbox WHERE done=0').get().n,1)
 }finally{db.close()}
})
for(const change of ['disable','rotate','lower cap','move branch','change destination','remove','suspend','disable before confirmation','unchanged']){
 test('POS rechecks merchant authorization after routing: '+change,async()=>{
  let update
  const store=require('../local/store.cjs')(':memory:',async()=>{
   update()
   return {meters:2200,seconds:400}
  })
  try{
   const user={uid:'synthetic',verified:true}
   const run=data=>store.run(user,data)
   await run({action:'register',role:'business',name:'Kitchen'})
   const branch=(await run({action:'branch',name:'Main',address:'Ahuza 100',zone:'test',from:[32.18,34.87]})).id
   const second=(await run({action:'branch',name:'North',address:'Ahuza 120',zone:'test',from:[32.19,34.87]})).id
   const hub=require('../local/pos.cjs')({callbackOrigins:['https://merchant.example'],store:{...store,run:(...args)=>{
    if(change==='disable before confirmation'&&args[1].action==='confirm')hub.save(user,{...cfg,id,active:false})
    return store.run(...args)
   }}})
   const cfg={name:'Test',provider:'webhook',branch,maxPrice:20000}
   const {id,secret}=hub.save(user,cfg)
   let called=false
   update=()=>{
    called=true
    if(change==='disable')hub.save(user,{...cfg,id,active:false})
    if(change==='rotate')hub.rotate(user,{id})
    if(change==='lower cap')hub.save(user,{...cfg,id,maxPrice:500})
    if(change==='move branch')hub.save(user,{...cfg,id,branch:second})
    if(change==='change destination')hub.save(user,{...cfg,id,callback:'https://merchant.example/new'})
    if(change==='remove')hub.remove(user,{id})
    if(change==='suspend')store.db.prepare("INSERT INTO docs VALUES('blocked',?,'{}')").run(user.uid)
   }
   const raw=JSON.stringify({externalId:'ORDER1',address:{text:'Destination',lat:32.19,lon:34.89}})
   const result=await hub.inbound(id,raw,{'x-dakka-signature':hub.signature(secret,raw)})
   assert(called)
   const accepted=change==='unchanged'
   assert.equal(result.status,accepted?201:409)
   assert.equal(store.db.prepare('SELECT COUNT(*) n FROM pos_orders').get().n,accepted?1:0)
   if(change!=='suspend')assert.equal((await run({action:'board'})).orders.length,accepted?1:0)
  }finally{store.db.close()}
 })
}
test('POS callbacks stay with the original path through retry, removal and restoration',async()=>{
 const store=require('../local/store.cjs')(':memory:')
 const {db}=store
 const sent=[]
 try{
  const user={uid:'synthetic',verified:true}
  await store.run(user,{action:'register',role:'business',name:'Kitchen'})
  const branch=(await store.run(user,{action:'branch',name:'Main',address:'Ahuza 100',zone:'test',from:[32.18,34.87]})).id
  const origin='https://merchant.example'
  const hub=require('../local/pos.cjs')({store,callbackOrigins:[origin],fetchImpl:async(url,o)=>{
   sent.push([url,JSON.parse(o.body).externalId,JSON.parse(o.body).status])
   return new Response('',{status:sent.length===1?503:200})
  }})
  const first=origin+'/one',second=origin+'/two'
  const cfg={name:'POS',provider:'webhook',branch,callback:first,maxPrice:20000}
  const {id,secret}=hub.save(user,cfg)
  const send=(externalId,type='order')=>{
   const raw=JSON.stringify({type,externalId,address:{text:'Destination',lat:32.19,lon:34.89}})
   return hub.inbound(id,raw,{'x-dakka-signature':hub.signature(secret,raw)})
  }
  assert.equal((await send('A')).status,201)
  await hub.flush()
  hub.save(user,{...cfg,id,callback:second})
  db.exec('UPDATE pos_outbox SET next=0 WHERE done=0')
  await hub.flush()
  assert.deepEqual(sent,[[first,'A','received']])
  assert.equal((await send('B')).status,201)
  await hub.flush()
  assert.deepEqual(sent.at(-1),[second,'B','received'])
  assert.equal((await send('A','cancel')).status,200)
  hub.save(user,{...cfg,id,callback:''})
  db.exec('UPDATE pos_outbox SET next=0 WHERE done=0')
  await hub.flush()
  assert.equal(sent.length,2)
  assert.equal(db.prepare('SELECT count(*) n FROM pos_outbox WHERE done=0').get().n,2)
  hub.save(user,{...cfg,id})
  await hub.flush()
  await hub.flush()
  assert.deepEqual(sent.slice(2),[[first,'A','received'],[first,'A','cancelled']])
 }finally{db.close()}
})
test('Legacy callbacks survive an endpoint change without transferring historical status',async()=>{
 const store=require('../local/store.cjs')(':memory:')
 const {db}=store
 try{
  const sent=[],origin='https://merchant.example'
  const hub=require('../local/pos.cjs')({store,callbackOrigins:[origin],fetchImpl:async url=>{sent.push(url);return new Response('')}})
  const user={uid:'owner'}
  const add=db.prepare('INSERT INTO docs(c,k,v) VALUES(?,?,?)')
  add.run('fleetProfiles','owner',JSON.stringify({role:'business'}))
  add.run('dispatchBranches','kitchen',JSON.stringify({owner:'owner',active:true}))
  const cfg={provider:'webhook',branch:'kitchen',callback:origin+'/sync?shop=a'}
  const {id}=hub.save(user,cfg)
  db.prepare('INSERT INTO pos_orders VALUES(?,?,?,?)').run('legacy',id,'ref','received')
  db.prepare('INSERT INTO pos_outbox(connection,orderId,body,next) VALUES(?,?,?,0)').run(id,'legacy',JSON.stringify({status:'received'}))
  hub.save(user,{...cfg,id,callback:origin+'/sync?shop=b'})
  await hub.flush()
  assert.deepEqual(sent,[])
  assert.equal(db.prepare('SELECT attempts FROM pos_outbox').get().attempts,0)
  assert.doesNotMatch(JSON.stringify(hub.list(user).events),/shop=/)
  hub.save(user,{...cfg,id})
  await hub.flush()
  assert.deepEqual(sent,[cfg.callback])
 }finally{db.close()}
})
