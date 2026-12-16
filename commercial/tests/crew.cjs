// Contractor money and time tools against the real business logic (in-memory store, controlled clock):
// time-of-day pricing (Israel time, crossing midnight, by weekday), courier bonuses/deductions,
// recipient signature as proof of delivery, cash held by couriers until settlement.
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const ok=m=>console.log('PASS '+m)
;(async()=>{
 const store=require('../local/store.cjs')(':memory:')
 // 2027-01-13 is a Wednesday. 10:00 UTC = 12:00 Israel (winter, UTC+2).
 let now=Date.UTC(2027,0,13,10)
 const as=uid=>(data,t=now)=>store.run({uid,verified:true},data,t)
 const fails=async(pr,re)=>{await assert.rejects(pr,e=>re.test(e.message),String(re))}
 const M=as('m1'),B=as('b1'),C=as('c1'),X=as('x1')
 await M({action:'register',role:'manager',name:'Fleet One'})
 for(const [u,role] of [[B,'business'],[C,'courier']]){
  await u({action:'register',role,name:role+Math.random()})
  const {code}=await M({action:'invite',role});await u({action:'join',code})
 }
 await X({action:'register',role:'manager',name:'Other'})
 await M({action:'settings',id:'b1',address:'Ahuza 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 const quote=(extra={},t=now)=>B({action:'quote',channel:'fleet',from:[32.18,34.87],to:[32.19,34.89],pickup:'Ahuza 1',dropoff:'Herzl 2',zone:'sharon',vehicle:'any',payment:'cash',...extra},t)
 const get=async(id,who=B)=>(await who({action:'board'})).orders.find(o=>o.id===id)

 // 1. Time-of-day pricing.
 const plain=await quote()
 await fails(B({action:'timePricing',rules:[]}),/Denied/)
 await fails(M({action:'timePricing',rules:[{label:'x',from:600,to:600,extra:100}]}),/Invalid rule/)
 await fails(M({action:'timePricing',rules:[{label:'x',from:600,to:700}]}),/Invalid rule/)
 await M({action:'timePricing',rules:[
  {label:'Night',from:22*60,to:6*60,extra:500,days:[0,1,2,3,4,5,6]},
  {label:'Friday evening',from:16*60,to:22*60,percent:20,days:[5]},
  {label:'Lunch',from:12*60,to:14*60,extra:200,days:[0,1,2,3,4]}]})
 const lunch=await quote()                                  // Wed 12:00 Israel → Lunch
 assert.equal(lunch.price,plain.price+200);assert.equal(lunch.timeRule,'Lunch')
 const night=await quote({},Date.UTC(2027,0,13,21,30))      // Wed 23:30 Israel → Night (starts Wed)
 assert.equal(night.price,plain.price+500);assert.equal(night.timeRule,'Night')
 const early=await quote({},Date.UTC(2027,0,14,2))          // Thu 04:00 Israel → Night (started Wed)
 assert.equal(early.price,plain.price+500)
 const friday=await quote({},Date.UTC(2027,0,15,16))        // Fri 18:00 Israel → +20%
 assert.equal(friday.price,plain.price+Math.round(plain.price*20/100));assert.equal(friday.timeRule,'Friday evening')
 const afternoon=await quote({},Date.UTC(2027,0,13,13))     // Wed 15:00 → no rule
 assert.equal(afternoon.price,plain.price);assert.equal(afternoon.timeRule,null)
 const sched=await quote({scheduleAt:Date.UTC(2027,0,13,20,30)}) // ordered at noon for 22:30 → Night applies to the pickup time
 assert.equal(sched.price,plain.price+500)
 assert.deepEqual((await B({action:'board'})).timeRules.map(r=>r.label),['Night','Friday evening','Lunch'])
 assert.equal((await X({action:'board'})).timeRules.length,0)
 ok('Time-of-day pricing: lunch +₪2 on weekdays, night +₪5 across midnight, Friday evening +20%, by Israel time at pickup (also for scheduled orders); bad rules and non-managers refused')
 // "00:00–23:59" covers the whole day, including the last minute (Wed 23:59:30 Israel).
 await M({action:'timePricing',rules:[{label:'All day',from:0,to:1439,extra:300,days:[0,1,2,3,4,5,6]}]})
 assert.equal((await quote({},Date.UTC(2027,0,13,21,59,30))).timeRule,'All day')
 assert.equal((await quote({},Date.UTC(2027,0,13,22,0,30))).timeRule,'All day')
 await M({action:'timePricing',rules:[]})

 // 2. Signature proof of delivery (required by company rule) and cash held by the courier.
 await M({action:'fleetRules',reply:120,radius:0,noDecline:false,photo:false,signature:true})
 await C({action:'start',zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15})
 const q=await quote(),{id}=await B({action:'confirm',id:q.id})
 await M({action:'assign',id,courier:'c1'});await C({action:'ack',id});await C({action:'pick',id})
 const pin=(await get(id)).pin
 await fails(C({action:'deliver',id,pin,collected:true}),/Signature required/)
 await fails(C({action:'deliver',id,pin,collected:true,signature:'data:image/png;base64,AAAA'}),/Invalid signature/)
 const png='data:image/png;base64,iVBORw0KGgo'+'A'.repeat(400)
 await fails(C({action:'deliver',id,pin,collected:true,signature:png,cashTip:-1}),/Invalid amount/)
 await C({action:'deliver',id,pin,collected:true,signature:png,cashTip:1250})
 const done=await get(id,M)
 assert.equal(done.cashTip,1250)
 assert.equal(done.pay,(await get(id,C)).pay)
 ok('Direct cash tip recorded separately from contracted fee and cash held for settlement')
 assert.equal(done.status,'delivered');assert.equal(done.signed,true);assert.equal(done.cash,q.price)
 assert.equal((await B({action:'proof',id})).signature,png)
 await fails(X({action:'proof',id}),/Denied/)
 ok('Recipient signature: required by the company rule, invalid images refused, stored with the delivery and visible to the restaurant and contractor only; cash order records cash held by the courier')

 // 3. Bonuses and deductions.
 await fails(B({action:'payAdjust',courier:'c1',amount:1000,reason:'x'}),/Denied/)
 await fails(X({action:'payAdjust',courier:'c1',amount:1000,reason:'x'}),/Denied/)
 await fails(M({action:'payAdjust',courier:'c1',amount:0,reason:'x'}),/Invalid amount/)
 const {id:bonus}=await M({action:'payAdjust',courier:'c1',amount:2500,reason:'Rainy day bonus'})
 const {id:fine}=await M({action:'payAdjust',courier:'c1',amount:-1000,reason:'Late to shift'})
 let adj=(await C({action:'board'})).adjustments
 assert.equal(adj.length,2);assert.equal(adj.reduce((n,a)=>n+a.amount,0),1500)
 assert.equal((await B({action:'board'})).adjustments.length,0,'restaurants do not see courier pay')
 await M({action:'payAdjust',settle:bonus,reference:'Jan'})
 await fails(M({action:'payAdjust',remove:bonus}),/Denied/)
 await M({action:'payAdjust',remove:fine})
 adj=(await M({action:'board'})).adjustments
 assert.equal(adj.length,1);assert(adj[0].settled)
 ok('Courier bonuses and deductions: added by the contractor with a reason, visible to the courier, hidden from restaurants and other companies; paid ones are locked, open ones can be removed')

 // 4. Settling the order clears the courier's open cash.
 await M({action:'settle',id,reference:'cash handed'})
 assert.equal((await get(id,M)).settled.net,done.pay-done.cash)
 ok('Settlement clears the cash held by the courier for that order')
 // 5. Price cap and km included in the base price, per restaurant.
 const before=await quote()
 await M({action:'settings',id:'b1',address:'Ahuza 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80,freeKm:1})
 const incl=await quote()
 assert.equal(incl.price,before.price-300,'first km free')
 await M({action:'settings',id:'b1',address:'Ahuza 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80,maxPrice:2100})
 assert.equal((await quote()).price,2100)
 await M({action:'settings',id:'b1',address:'Ahuza 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 assert.equal((await quote()).price,before.price)
 ok('Per-restaurant km included in the base price and maximum price per delivery')

 // 6. Contractor reorders a courier's stops; invalid orders refused; the courier sees the manual order.
 await M({action:'fleetLimits',maxJobs:3})
 const jobs=[]
 for(const to of [[32.19,34.89],[32.17,34.86]]){const q=await quote({to});const {id}=await B({action:'confirm',id:q.id});await M({action:'assign',id,courier:'c1'});await C({action:'ack',id});jobs.push(id)}
 const auto=(await C({action:'board'})).stops
 assert.equal(auto.length,4);assert(!auto[0].manual)
 const [j1,j2]=jobs
 await fails(M({action:'stopOrder',courier:'c1',order:[j1+':d',j1+':p',j2+':p',j2+':d']}),/Invalid stop order/)
 await fails(M({action:'stopOrder',courier:'c1',order:[j1+':p',j1+':d']}),/Invalid stop order/)
 await fails(X({action:'stopOrder',courier:'c1',order:[j2+':p',j2+':d',j1+':p',j1+':d']}),/Denied/)
 await M({action:'stopOrder',courier:'c1',order:[j2+':p',j1+':p',j2+':d',j1+':d']})
 const manual=(await C({action:'board'})).stops
 assert.deepEqual(manual.map(s=>s.id+(s.picking?':p':':d')),[j2+':p',j1+':p',j2+':d',j1+':d']);assert(manual[0].manual)
 assert.equal(Object.keys((await M({action:'board'})).courierStops).length,1)
 await C({action:'pick',id:j2})   // the set of stops changes: the old manual order no longer matches → automatic again
 assert(!(await C({action:'board'})).stops[0].manual)
 ok('Contractor reorders a courier\'s stops (pickup must precede drop-off, other companies refused); courier sees the manual order; it falls back to automatic when the stops change')

 // 7. Shifts only as scheduled by the contractor.
 for(const id of jobs){const o=await get(id);if(o.status==='assigned')await C({action:'pick',id});await C({action:'deliver',id,pin:(await get(id)).pin,collected:true,signature:png})}
 await C({action:'end'})
 await M({action:'fleetRules',reply:120,radius:0,noDecline:false,photo:false,signature:false,managerShifts:true})
 await fails(C({action:'start',zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15}),/Scheduled shift required/)
 await M({action:'schedule',courier:'c1',start:now,until:now+3600000,hourly:3000,zone:'sharon'})
 await C({action:'start',zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15})
 assert((await C({action:'board'})).me.shift)
 ok('Company rule: couriers cannot open a shift outside a shift scheduled by the contractor; inside the scheduled shift they can')
 // 8. Menu item photos and availability hours.
 await B({action:'branch',name:'Main',address:'Ahuza 1',from:[32.18,34.87],zone:'sharon',active:true})
 const br=(await B({action:'board'})).branches[0].id
 await fails(B({action:'menuImage',image:'data:image/png;base64,AAAA'}),/Invalid photo/)
 const jpg='data:image/jpeg;base64,/9j/'+'A'.repeat(2000)
 const {id:img}=await B({action:'menuImage',image:jpg})
 const {id:otherImg}=await as('b9')({action:'register',role:'business',name:'Other kitchen'}).then(()=>as('b9')({action:'menuImage',image:jpg}))
 await fails(B({action:'saveMenu',branch:br,published:true,items:[{he:'פיצה',en:'Pizza',price:4000,station:'main',img:otherImg}]}),/Invalid photo/)
 // Breakfast 07:00–11:00 Israel time; now is 12:00 Israel → unavailable. Pizza always.
 await B({action:'saveMenu',branch:br,published:true,items:[{he:'פיצה',en:'Pizza',price:4000,station:'main',img},{he:'בוקר',en:'Breakfast',price:3500,station:'main',hours:{from:420,to:660}}]})
 const slug=(await B({action:'board'})).pickupMenus[0].slug
 const view=await store.run({uid:'guest',guest:true},{action:'viewMenu',menu:slug},now)
 const pizza=view.items.find(i=>i.en==='Pizza'),bf=view.items.find(i=>i.en==='Breakfast')
 assert.equal(pizza.img,img);assert.equal(pizza.available,true);assert.equal(bf.available,false)
 const morning=await store.run({uid:'guest',guest:true},{action:'viewMenu',menu:slug},Date.UTC(2027,0,13,6))  // 08:00 Israel
 assert.equal(morning.items.find(i=>i.en==='Breakfast').available,true)
 await fails(store.run({uid:'guest',guest:true},{action:'pickupQuote',menu:slug,revision:view.revision,receipt:crypto.randomUUID(),lines:[{id:bf.id,qty:1}]},now),/Item unavailable/)
 ok('Menu: item photos (own images only), breakfast shown as unavailable outside 07:00–11:00 and cannot be ordered; available in the morning')
 console.log('crew checks passed')
})().catch(e=>{console.error(e);process.exit(1)})
