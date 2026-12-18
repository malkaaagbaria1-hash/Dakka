// Delivery zones (real business logic, in-memory store): circle and polygon zones with names and colors,
// edit/delete persisted, price per zone, automatic zone from the customer's address, coverage warn/block,
// restaurants and couriers linked to zones, old circle zones still working.
const assert=require('node:assert/strict')
const ok=m=>console.log('PASS '+m)
;(async()=>{
 const store=require('../local/store.cjs')(':memory:')
 const now=Date.UTC(2027,0,10,10)
 const as=uid=>(data)=>store.run({uid,verified:true},data,now)
 const fails=async(pr,re)=>{await assert.rejects(pr,e=>re.test(e.message),String(re))}
 const M=as('m1'),B=as('b1'),B2=as('b2'),C=as('c1'),C2=as('c2'),X=as('x1')
 await M({action:'register',role:'manager',name:'Fleet One'})
 for(const [u,role] of [[B,'business'],[B2,'business'],[C,'courier'],[C2,'courier']]){
  await u({action:'register',role,name:role+Math.random()})
  const {code}=await M({action:'invite',role});await u({action:'join',code})
 }
 await X({action:'register',role:'manager',name:'Other fleet'})
 await M({action:'settings',id:'b1',address:'Ahuza 120',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 await M({action:'settings',id:'b2',address:'Weizmann 8',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 const raanana=[32.1808,34.8743],kfarSaba=[32.1780,34.9080],herzliya=[32.1663,34.8436]
 const quote=(who,to,from=raanana)=>who({action:'quote',channel:'fleet',from,to,pickup:'a',dropoff:'b',zone:'',vehicle:'any',payment:'unpaid'})

 // 1. Circle and polygon zones with name, label, color, price; validation; stored and returned to the manager.
 const ra=await M({action:'zonePolicy',zone:'Raanana',label:'רעננה',color:'#71C400',shape:'circle',center:raanana,radiusM:2500,extra:0,base:1500,rate:200})
 const ks=await M({action:'zonePolicy',zone:'Kfar Saba',label:'כפר סבא',color:'#7446ce',shape:'polygon',polygon:[[32.19,34.89],[32.19,34.93],[32.16,34.93],[32.16,34.89]],extra:700})
 await fails(M({action:'zonePolicy',zone:'raanana',shape:'circle',center:raanana,radiusM:900}),/Duplicate zone/)
 await fails(M({action:'zonePolicy',zone:'Bad',shape:'polygon',polygon:[[32.1,34.8],[32.2,34.9]]}),/Invalid boundary/)
 await fails(M({action:'zonePolicy',zone:'Tiny',shape:'circle',center:raanana,radiusM:50}),/Invalid/)
 await fails(B({action:'zonePolicy',zone:'Mine',shape:'circle',center:raanana,radiusM:900}),/Denied/)
 let zs=(await M({action:'board'})).zones
 assert.equal(zs.length,2)
 const zr=zs.find(z=>z.name==='raanana'),zk=zs.find(z=>z.name==='kfar saba')
 const branch=await B({action:'branch',name:'Kitchen',address:'Ahuza 120',zone:'raanana',from:raanana,active:true})
 const {slug}=await B({action:'saveMenu',branch:branch.id,published:true,delivery:true,minOrder:1000,deliveryFee:500,maxKm:15,
  items:[{he:'מרק',en:'Soup',price:2500,station:'hot'}]})
 const guest=d=>store.run({uid:'guest',guest:true},{menu:slug,...d},now)
 const menu=await guest({action:'viewMenu'})
 const req={revision:menu.revision,lines:[{id:menu.items[0].id,qty:1}],receipt:require('crypto').randomUUID(),terms:true,
  mode:'delivery',to:raanana,phone:'0501234567',address:'Test',action:'pickupQuote'}
 const old=await guest(req)
 const update=minOrder=>M({action:'zonePolicy',...zr,zone:zr.name,minOrder})
 await fails(update(-1),/Invalid amount/)
 await update(4000)
 await fails(guest({...req,action:'pickupOrder',total:old.total}),/Minimum order 4000/)
 assert.equal((await guest({...req,to:kfarSaba})).total,3000)
 assert.equal((await guest({...req,mode:'pickup'})).total,2500)
 await M({action:'coverage',mode:'block'})
 await fails(guest({...req,to:herzliya}),/Outside service area/)
 await M({action:'coverage',mode:'warn'})
 await update(0)
 ok('Zone minimum and coverage rechecked at guest checkout, separate zone and counter unaffected')
 assert.equal(zr.color,'#71c400');assert.equal(zr.radiusM,2500);assert.equal(zr.label,'רעננה');assert.equal(zr.base,1500)
 assert.equal(zk.shape,'polygon');assert.equal(zk.polygon.length,4);assert.equal(zk.color,'#7446ce')
 assert.equal((await X({action:'board'})).zones.length,0,'other company sees no zones')
 ok('Circle (radius in metres) and polygon zones with name, label, color and price saved; invalid shapes, duplicates and non-managers refused; other companies see nothing')

 // 2. Automatic zone from the customer's address and price per zone.
 const q1=await quote(B,[32.1860,34.8700])               // inside Raanana circle
 assert.equal(q1.dropZone,'raanana');assert.equal(q1.outside,false)
 const q2=await quote(B,kfarSaba)                         // inside the Kfar Saba polygon
 assert.equal(q2.dropZone,'kfar saba')
 const mq1=(await store.run({uid:'b1',verified:true},{action:'board'},now)) // keep store warm
 assert(mq1)
 // Raanana zone price: base 15 + 2/km; Kfar Saba: company tariff 20 + 3/km + 7 surcharge.
 const meters=q=>q.meters
 assert.equal(q1.price,1500+Math.ceil(meters(q1)*200/1000))
 assert.equal(q2.price,700+2000+Math.ceil(meters(q2)*300/1000))
 ok(`Zone found automatically from the drop-off address; price per zone (Raanana ₪${q1.price/100}, Kfar Saba ₪${q2.price/100})`)

 // 3. Outside coverage: warn by default (order marked for the contractor), block when the contractor chooses.
 const q3=await quote(B,herzliya)
 assert.equal(q3.outside,true);assert.equal(q3.dropZone,null)
 const {id}=await B({action:'confirm',id:q3.id})
 const o=(await M({action:'board'})).orders.find(x=>x.id===id)
 assert.equal(o.outside,true)
 await fails(B({action:'coverage',mode:'block'}),/Denied/)
 await M({action:'coverage',mode:'block'})
 assert.equal((await M({action:'board'})).coverage,'block')
 await fails(quote(B,herzliya),/Outside coverage/)
 await M({action:'coverage',mode:'warn'})
 ok('Outside the zones: the order is flagged for the contractor (warn), or refused when the contractor sets "block"')

 // 4. Restaurants linked to zones deliver only there; couriers linked to zones can start shifts only there.
 await M({action:'zonePolicy',id:ks.id,zone:'Kfar Saba',shape:'polygon',polygon:zk.polygon,color:'#7446ce',extra:700,businesses:['b2'],couriers:['c2']})
 const q4=await quote(B2,[32.1860,34.8700],[32.175,34.905])      // b2 linked only to Kfar Saba: Raanana drop-off is outside its coverage
 assert.equal(q4.outside,true)
 assert.equal((await quote(B2,kfarSaba,[32.175,34.905])).dropZone,'kfar saba')
 assert.equal((await quote(B,[32.1860,34.8700])).dropZone,'raanana','unlinked restaurant still uses all zones')
 await fails(C2({action:'start',zone:'raanana',vehicle:'car',location:raanana,radius:15}),/Zone not assigned/)
 await C2({action:'start',zone:'kfar saba',vehicle:'car',location:kfarSaba,radius:15})
 await C({action:'start',zone:'raanana',vehicle:'scooter',location:raanana,radius:15})
 assert.deepEqual((await C2({action:'board'})).zones.map(z=>z.name),['kfar saba'])
 ok('Restaurant linked to a zone delivers only into it; courier linked to a zone can only start a shift there and only sees it')

 // 5. Edit and delete persist; a zone with a courier on shift cannot be deleted; old circle zones still work.
 await M({action:'zonePolicy',id:ra.id,zone:'Raanana',label:'רעננה מרכז',shape:'circle',center:raanana,radiusM:3000,color:'#00aaff',base:1600,rate:200})
 zs=(await M({action:'board'})).zones
 assert.equal(zs.find(z=>z.id===ra.id).radiusM,3000);assert.equal(zs.find(z=>z.id===ra.id).color,'#00aaff');assert.equal(zs.find(z=>z.id===ra.id).label,'רעננה מרכז')
 await fails(M({action:'zoneDelete',id:ra.id}),/Zone in use/)
 await C({action:'end'}).catch(()=>{})
 const legacy=await M({action:'zonePolicy',zone:'Old',center:herzliya,radius:3,extra:0})
 assert.equal((await quote(B,herzliya)).dropZone,'old')
 await M({action:'zoneDelete',id:legacy.id})
 assert(!(await M({action:'board'})).zones.some(z=>z.id===legacy.id))
 assert.equal((await quote(B,herzliya)).outside,true)
 ok('Zones edited and deleted permanently; deletion refused while a courier is on shift in it; old km-radius zones still work')
 console.log('zone checks passed')
})().catch(e=>{console.error('FAIL',e);process.exit(1)})
