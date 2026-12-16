'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {provision}=require('../local/accounts.cjs')
const store=require('../local/store.cjs')
test('routing fallback presents direct distance when the provider is unavailable',async t=>{
 const s=store(':memory:',async()=>null)
 t.after(()=>s.db.close())
 const run=d=>s.run({uid:'shop',verified:true},d)
 await run({action:'register',role:'business',name:'Kitchen'})
 const quote=await run({action:'quote',channel:'market',vehicle:'any',zone:'test',payment:'cash',from:fromA,to,pickup:'A',dropoff:'B'})
 assert.equal(quote.distanceSource,'direct')
})
test('four accepted orders produce a valid route including partially picked orders',()=>{
 const {route}=require('../functions/operations')
 const jobs=Array.from({length:4},(_,id)=>({id,status:'assigned',from:[32.1+id*.01,34.85],to:[32.2+id*.01,34.85]}))
 const path=route([32,34.85],jobs)
 assert.equal(path.length,8)
 for(const j of jobs)assert.deepEqual(path.filter(s=>s.id===j.id).map(s=>s.picking),[true,false])
 jobs[0].status='picked'
 assert.equal(route([32,34.85],jobs).length,7)
})
test('branch delivery polygon applies to quotes, accepts edges and invalidates stale confirmations',async t=>{
 const {call}=await setup(t)
 const branch={zone:'Sharon',name:'Kitchen',address:'Test',from:fromA,boundary:[[32,34.8],[32,35],[32.3,35],[32.3,34.8]]}
 const {id}=await call('business','branch',branch)
 const quote=to=>call('business','quote',{branch:id,channel:'fleet',to,dropoff:'Test',vehicle:'any',payment:'cash'})
 const q=await quote([32.2,34.9])
 await quote([32.2,35])
 await assert.rejects(quote([32.31,34.9]),/Outside service area/)
 await assert.rejects(call('business','branch',{...branch,id,boundary:[[32,34],[33,35],[33,34],[32,35]]}),/Invalid boundary/)
 await call('business','branch',{...branch,id,boundary:[]})
 await assert.rejects(call('business','confirm',{id:q.id}),/Refresh quote/)
 await quote([32.31,34.9])
})
const fromA=[32.18,34.87],fromB=[32.193,34.892],to=[32.208,34.91]
async function setup(t){
 const s=store()
 t.after(()=>s.db.close())
 await provision(s,'sample')
 const uid=name=>s.db.prepare('SELECT uid FROM accounts WHERE email=?').get(name+'@example.test').uid
 const call=(name,action,data={})=>s.run({uid:uid(name),verified:true},{action,...data})
 const board=name=>call(name,'board')
 const card=async(name,id)=>(await board(name)).orders.find(x=>x.id===id)
 const quote=(from,payment='cash')=>call('business','quote',{channel:'fleet',from,to,zone:'Sharon',
  pickup:'Test pickup',dropoff:'Test delivery',payment,vehicle:'car',phone:'+972500000000'})
 const order=async(from,payment)=>{
  const q=await quote(from,payment)
  await call('business','confirm',{id:q.id})
  return q
 }
 return {call,board,card,order,quote,uid}
}
test('each pickup favors the nearest idle courier and then balances load, with two jobs per courier',async t=>{
 for(const [pickup,nearest,other] of [[fromA,'driver','driver2'],[fromB,'driver2','driver']]){
  const {order,card,board,uid}=await setup(t)
  const assignments=[]
  for(let i=0;i<5;i++){
   const {id}=await order(pickup)
   const job=await card('manager',id)
   assignments.push(job.courier)
   assert.equal(job.status,i===4?'open':'assigned')
  }
  assert.deepEqual(assignments,[uid(nearest),uid(other),uid(nearest),uid(other),null])
  assert.equal((await board('driver')).me.load,2)
  assert.equal((await board('driver2')).me.load,2)
  assert.equal((await board('independent')).orders.length,0)
 }
})
test('manual reassignment changes GPS owner, ack reveals addresses, delivery ends tracking and nets cash once',async t=>{
 const {call,board,card,order,uid}=await setup(t)
 const {id,price}=await order(fromB)
 assert.deepEqual((await card('business',id)).gps.location,fromB)
 assert.equal((await card('driver2',id)).from,null)
 await call('manager','release',{id})
 assert.equal((await card('business',id)).gps,undefined)
 assert.equal((await board('driver2')).me.load,0)
 await call('manager','assign',{id,courier:uid('driver')})
 await assert.rejects(call('driver2','ack',{id}))
 assert.equal(await card('driver2',id),undefined)
 assert.equal((await card('driver',id)).phone,'')
 await call('driver','ack',{id})
 assert.deepEqual((await card('driver',id)).from,fromB)
 await assert.rejects(call('manager','release',{id}))
 const location=[32.182,34.879]
 await call('driver','gps',{location,shift:(await board('driver')).me.shift})
 for(const role of ['business','manager'])assert.deepEqual((await card(role,id)).gps.location,location)
 await call('driver','pick',{id})
 const {pin}=await card('business',id)
 assert.equal((await card('driver',id)).pin,undefined)
 await call('driver','deliver',{id,pin,collected:true})
 assert.equal((await card('business',id)).gps,undefined)
 assert.equal((await card('driver',id)).from,null)
 const settlement={id,reference:'demo-cash'}
 await call('manager','settle',settlement)
 assert.equal((await card('driver',id)).settled.net,Math.round(price*.8)-price)
 await assert.rejects(call('manager','settle',settlement))
})
test('restaurant preparation changes ETA only, custom price and non-cash payout use contracted share',async t=>{
 const {call,quote,card,order,uid}=await setup(t)
 const settings={id:uid('business'),address:'Test',pos:'none',dispatch:'auto',base:2100,
  rate:321,share:73,zone:'Sharon',surcharge:250,market:true}
 await call('manager','settings',settings)
 const before=await quote(fromA,'unpaid')
 assert.equal(before.eta,10+Math.ceil(before.meters/400))
 await assert.rejects(call('manager','settings',{...settings,prep:181}))
 await call('manager','settings',{...settings,prep:25})
 await assert.rejects(call('business','confirm',{id:before.id}))
 const {id,price,meters,eta}=await order(fromA,'unpaid')
 assert.equal(price,before.price)
 assert.equal(price,2350+Math.ceil(meters*321/1000))
 assert.equal(eta,before.eta+15)
 await call('driver','ack',{id})
 await call('driver','pick',{id})
 await call('driver','deliver',{id,pin:(await card('business',id)).pin})
 await call('manager','settle',{id,reference:'demo-credit'})
 const job=await card('manager',id)
 assert.equal(job.pay,Math.round(price*.73))
 assert.equal(job.settled.net,job.pay)
})
