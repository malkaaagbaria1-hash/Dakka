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
