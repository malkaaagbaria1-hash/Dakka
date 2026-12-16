// Feature-parity functions, run against the real business logic with a controlled clock (in-memory store).
// Admin pricing (trial, per-delivery fee, commission, discount, billing), workload modes, courier pay templates,
// rating-weighted dispatch, exclusive market offers, delivery companies in the open market, menu extras and customer delivery.
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const {score}=require('../functions/operations.js')
const ok=m=>console.log('PASS '+m)
;(async()=>{
 const store=require('../local/store.cjs')(':memory:')
 let now=Date.UTC(2027,0,10,10)
 const as=uid=>(data,t=now)=>store.run({uid,verified:true},data,t)
 const fails=async(pr,re)=>{await assert.rejects(pr,e=>re.test(e.message))}
 const admin=(data,t=now)=>store.run({uid:'root',verified:true,admin:true},data,t)
 const M=as('m1'),B=as('b1'),C=as('c1'),C2=as('c2')
 await M({action:'register',role:'manager',name:'Fleet One'})
 const org=(await M({action:'board'})).me.org
 for(const [u,role] of [[B,'business'],[C,'courier'],[C2,'courier']]){
  await u({action:'register',role,name:role+Math.random()})
  const {code}=await M({action:'invite',role});await u({action:'join',code})
 }
 await M({action:'settings',id:'b1',address:'Ahuza 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 const fleetQuote=()=>B({action:'quote',channel:'fleet',from:[32.18,34.87],to:[32.19,34.89],pickup:'Ahuza 1',dropoff:'Herzl 2',zone:'sharon',vehicle:'any',payment:'unpaid'})
 const order=async()=>{const q=await fleetQuote();const {id}=await B({action:'confirm',id:q.id});return {q,id}}
 const get=async(id,who=B)=>(await who({action:'board'})).orders.find(o=>o.id===id)

 // 1. Admin pricing per company: trial → no fee; then fixed + commission with a 50% discount; billing statement.
 await fails(M({action:'plan',id:org,monthly:10000,commission:10}),/Denied/)
 await admin({action:'plan',id:org,monthly:20000,commission:10,perDelivery:300,trialUntil:now+14*86400000,discount:50,discountUntil:null})
 const t1=await order()
 assert.equal((await get(t1.id,M)).platform,0)
 await admin({action:'plan',id:org,monthly:20000,commission:10,perDelivery:300,trialUntil:null,discount:50,discountUntil:now+86400000})
 const t2=await order()
 assert.equal((await get(t2.id,M)).platform,Math.round((300+Math.round(t2.q.price*10/100))*0.5))
 now+=2*86400000
 const t4=await order()
 assert.equal((await get(t4.id,M)).platform,300+Math.round(t4.q.price*10/100))
 await fails(M({action:'billing',from:now-86400000*5,to:now+86400000}),/Denied/)
 ok('Admin pricing per company: free trial, per-delivery fee + commission %, time-limited discount; changed from the admin panel without code changes')

 // 2. Workload modes: busy/peak add minutes and a surcharge %.
 const normal=await fleetQuote()
 await fails(B({action:'workload',mode:'peak'}),/Denied/)
 await M({action:'workload',mode:'peak',peak:{minutes:20,surcharge:10}})
 const peak=await fleetQuote()
 assert.equal(peak.eta,normal.eta+20);assert.equal(peak.price,normal.price+Math.round(normal.price*10/100))
 await M({action:'workload',mode:'normal'})
 assert.equal((await fleetQuote()).price,normal.price)
 ok('Workload modes: contractor switches normal/busy/peak; peak adds 20 min to ETA and 10% to the price; back to normal restores pricing')

 // 3. Courier pay templates.
 const {id:tpl}=await M({action:'payTemplate',name:'Evening',mode:'fixed',base:1500,perKm:100,max:3000})
 await fails(M({action:'courierPay',courier:'c1',template:'nope'}),/Denied/)
 await M({action:'courierPay',courier:'c1',template:tpl})
 await C({action:'start',zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15})
 const run=await order()
 await M({action:'assign',id:run.id,courier:'c1'})
 await C({action:'ack',id:run.id});await C({action:'pick',id:run.id})
 const pin=(await get(run.id)).pin
 await C({action:'deliver',id:run.id,pin})
 const done=await get(run.id,M)
 assert.equal(done.pay,Math.min(3000,1500+Math.round(100*run.q.meters/1000)));assert.equal(done.payTemplate,'Evening')
 ok('Courier pay templates: named fixed+per-km scheme with cap assigned to a courier; delivered order pays by the template')

 // 4. Ratings feed dispatch: same distance, better-rated courier ranks first.
 await B({action:'rate',id:run.id,rating:2})
 assert.equal((await M({action:'board'})).team.find(x=>x.id==='c1').rateCount,1)
 const o={from:[32.18,34.87],org:null,zone:'z',vehicle:'any'},base={role:'courier',available:true,shift:'s',location:[32.181,34.87],seen:now,org:null,zone:'z',radius:10}
 assert(score({...base,rateSum:15,rateCount:3},o,now)<score({...base,rateSum:6,rateCount:3},o,now))
 assert.equal(score({...base,rateSum:2,rateCount:1},o,now),score(base,o,now))
 ok('Ratings: restaurant rating updates the courier average; after 3 ratings it weighs in automatic courier selection')

 // 5. Open market: exclusive 60 s offer to the best independent courier, then everyone; delivery companies can claim.
 const IB=as('ib'),I1=as('i1'),I2=as('i2')
 await IB({action:'register',role:'business',name:'Indie'})
 for(const [u,loc] of [[I1,[32.1801,34.8701]],[I2,[32.20,34.90]]]){
  await u({action:'register',role:'courier',name:'I'+Math.random()})
  await u({action:'start',zone:'sharon',vehicle:'car',location:loc,radius:20})
 }
 await admin({action:'marketRates',base:2000,rate:300,commission:15,zone:'',surcharge:0,autoOffer:true})
 const mq=()=>IB({action:'quote',channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'A 1',dropoff:'B 2',zone:'sharon',vehicle:'any',payment:'unpaid'})
 const m1=await mq(),{id:mid}=await IB({action:'confirm',id:m1.id,consent:true})
 assert((await I1({action:'board'})).offers.some(x=>x.id===mid))
 assert(!(await I2({action:'board'})).offers.some(x=>x.id===mid))
 await fails(I2({action:'accept',id:mid}),/Offered to another courier/)
 assert((await I2({action:'board'},now+61000)).offers.some(x=>x.id===mid))
 await I2({action:'accept',id:mid},now+61000)
 ok('Open market auto-offer: best courier by distance/load/rating gets an exclusive 60 s offer; others see it only afterwards')

 await admin({action:'marketRates',base:2000,rate:300,commission:15,zone:'',surcharge:0,autoOffer:false})
 const m2=await mq(),{id:mid2}=await IB({action:'confirm',id:m2.id,consent:true})
 assert.equal((await M({action:'board'})).marketPool.length,0)
 await fails(M({action:'claim',id:mid2,courier:'c1'}),/Denied/)
 await M({action:'marketJoin',on:true})
 assert((await M({action:'board'})).marketPool.some(x=>x.id===mid2))
 await fails(M({action:'claim',id:mid2,courier:'i1'}),/No eligible courier/)
 await M({action:'claim',id:mid2,courier:'c1'})
 await fails(I1({action:'accept',id:mid2}),/Denied/)
 await C({action:'ack',id:mid2});await C({action:'pick',id:mid2})
 await C({action:'deliver',id:mid2,pin:(await get(mid2,IB)).pin})
 const claimed=(await M({action:'board'})).orders.find(x=>x.id===mid2)
 assert.equal(claimed.status,'delivered');assert.equal(claimed.fleet,org)
 assert.equal((await admin({action:'billing',from:now-86400000,to:now+86400000})).rows.find(r=>r.id===org).deliveries>=2,true)
 ok('Delivery companies in the open market: contractor opts in, sees open market jobs, assigns its own courier; delivery recorded for the company')

 // 6. Menu extras and customer delivery ordering with pay-on-delivery collected by the courier.
 const SB=as('sb'),guest=(data,t=now)=>store.run({uid:'guest',guest:true},data,t)
 await SB({action:'register',role:'business',name:'Shop'})
 const br=await SB({action:'branch',name:'Shop Main',address:'Ahuza 50',zone:'sharon',from:[32.18,34.87],active:true})
 await fails(SB({action:'saveMenu',branch:br.id,published:true,items:[{he:'פיצה',en:'Pizza',price:4000,station:'Oven',extras:new Array(9).fill({he:'א',en:'x',price:1})}]}),/Denied/)
 const {slug}=await SB({action:'saveMenu',branch:br.id,published:true,delivery:true,deliveryFee:1500,minOrder:5000,maxKm:8,
  items:[{he:'פיצה',en:'Pizza',price:4000,station:'Oven',extras:[{he:'זיתים',en:'Olives',price:500},{he:'גבינה',en:'Cheese',price:700}]}]})
 const menu=await guest({action:'viewMenu',menu:slug})
 assert.equal(menu.items[0].extras.length,2);assert.equal(menu.delivery.fee,1500)
 const it=menu.items[0],receipt=crypto.randomUUID()
 const req={menu:slug,revision:menu.revision,receipt,lines:[{id:it.id,qty:2,extras:[it.extras[0].id]}],mode:'delivery',address:'Herzl 9, Raanana',phone:'050-7654321',to:[32.19,34.88],terms:true}
 await fails(guest({...req,action:'pickupQuote',lines:[{id:it.id,qty:1,extras:['bogus']}]}),/Denied/)
 await fails(guest({...req,action:'pickupQuote',lines:[{id:it.id,qty:1}]}),/Minimum order/)
 await fails(guest({...req,action:'pickupQuote',to:[32.9,35.2]}),/Outside service area/)
 const pq=await guest({...req,action:'pickupQuote'})
 assert.equal(pq.total,2*(4000+500)+1500)
 await guest({...req,action:'pickupOrder',total:pq.total,redeem:false})
 const ticket=(await SB({action:'board'})).kitchen[0]
 assert.equal(ticket.deliver.address,'Herzl 9, Raanana');assert.equal(ticket.lines[0].extras[0].en,'Olives')
 for(const state of ['preparing','ready'])await SB({action:'kitchenStep',id:ticket.id,state})
 await I1({action:'gps',location:[32.1801,34.8701]})
 const dq=await SB({action:'quote',channel:'market',branch:br.id,kitchenTicket:ticket.id,to:[32.5,34.9],dropoff:'ignored',vehicle:'any',payment:'cash'})
 const {id:did}=await SB({action:'confirm',id:dq.id,consent:true})
 const dord=await get(did,SB)
 assert.deepEqual(dord.to,[32.19,34.88]);assert.equal(dord.dropoff,'Herzl 9, Raanana');assert.equal(dord.payment,'unpaid');assert.equal(dord.foodCash,pq.total)
 await I1({action:'accept',id:did});await I1({action:'pick',id:did})
 await fails(I1({action:'deliver',id:did,pin:dord.pin}),/Confirm cash/)
 await I1({action:'deliver',id:did,pin:dord.pin,collected:true})
 assert.equal((await guest({action:'pickupStatus',menu:slug,receipt})).state,'delivered')
 ok('Menu extras priced on the server; customer delivery order (address, phone, zone, minimum, fee) → kitchen → courier collects the customer total on delivery')
 console.log('parity checks passed')
})().catch(e=>{console.error(e);process.exitCode=1})
