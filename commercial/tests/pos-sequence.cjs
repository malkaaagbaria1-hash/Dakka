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
for(const change of ['disable','rotate','lower cap','move branch','remove','suspend','disable before confirmation','unchanged']){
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
   const hub=require('../local/pos.cjs')({store:{...store,run:(...args)=>{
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
