'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const telegram=require('../local/telegram.cjs')
test('Telegram fixture to signed POS and real marketplace logic without network access',async()=>{
 const store=require('../local/store.cjs')(':memory:')
 const {db}=store
 const user={uid:'synthetic',verified:true}
 const run=data=>store.run(user,data)
 try{
  await run({action:'register',role:'business',name:'Kitchen'})
  const branch=(await run({action:'branch',name:'Main',address:'Ahuza 100',zone:'test',from:[32.18,34.87]})).id
  const pos=require('../local/pos.cjs')({store})
  const config={name:'Private chat',branch,provider:'webhook',maxPrice:20000}
  const {id}=pos.save(user,config)
  const secret=require('node:crypto').randomBytes(32).toString('hex')
  const binding={chat:123,connection:id,owner:user.uid,lang:'en'}
  const hook=telegram({db,pos,secret,bindings:[binding]})
  const order='/order REF1 32.19 34.89 Example 44'
  const call=(text,extra={},key=secret)=>hook(key,JSON.stringify({update_id:1,message:{chat:{id:123,type:'private'},from:{id:123,is_bot:false},date:Math.floor(Date.now()/1000),text,...extra}}))
  assert.equal((await call(order,{},'x')).status,403)
  for(const extra of [{date:1},{from:{id:3,is_bot:false}},{chat:{id:123,type:'group'}},{forward_origin:{}},{from:{id:123,is_bot:true}}])
   assert.deepEqual((await call(order,extra)).body,{})
  assert.match((await call('/order BAD 44 52 invalid')).body.text,/Use/)
  assert.equal((await run({action:'board'})).orders.length,0)
  const [one,two]=await Promise.all([call(order),call(order)])
  assert.equal(one.body.text,'Order recorded in Dakka.')
  assert.deepEqual(two.body,{})
  assert.equal((await call(order)).body.text,'Already recorded.')
  const state=(await call('/status REF1')).body
  assert.deepEqual(state,{method:'sendMessage',chat_id:123,text:'Received'})
  pos.save(user,{...config,id,maxPrice:500})
  assert.match((await call(order.replace('REF1','REF2'))).body.text,/Cannot confirm/)
  assert.equal((await run({action:'board'})).orders.length,1)
  pos.save(user,{...config,id,active:false})
  assert.deepEqual((await call('/status REF1')).body,{})
 }finally{db.close()}
})
