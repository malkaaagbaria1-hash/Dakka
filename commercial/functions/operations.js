'use strict'
const {randomUUID:uuid,randomInt,randomBytes,createHash}=require('node:crypto')
class Invalid extends Error {}
function check(ok,m='Denied'){if(!ok)throw new Invalid(m)}
function str(x,n=180){check(typeof x==='string'&&x.trim()&&x.length<=n,'Invalid text');return x.trim()}
function key(x){check(typeof x==='string'&&/^[\w-]{1,128}$/.test(x),'Invalid ID');return x}
function one(x,choices){check(choices.includes(x),'Invalid selection');return x}
function int(x,min,max){check(Number.isSafeInteger(x)&&x>=min&&x<=max,'Invalid amount');return x}
function point(x){
 check(Array.isArray(x)&&x.length===2&&x.every(Number.isFinite)&&x[0]>=29&&x[0]<=34&&x[1]>=34&&x[1]<=36,'Check coordinates')
 return x
}
function km(a,b){
 const r=Math.PI/180
 return 12742*Math.asin(Math.sqrt(Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2))
}
const hash=x=>createHash('sha256').update(x).digest('hex')
const active=o=>['assigned','picked'].includes(o.status)
const menuItems=[
 {id:'pita',names:['بيتا فلافل','פיתה פלאפל','Falafel pita'],price:2200,addon:['حمص','חומוס','Hummus'],extra:300},
 {id:'bowl',names:['سلطة متوسطية','סלט ים תיכוני','Mediterranean salad'],price:3400,addon:['جبنة فيتا','גבינת פטה','Feta'],extra:500},
 {id:'drink',names:['ليمون بالنعناع','לימונענע','Mint lemonade'],price:1200,addon:['حجم كبير','גודל גדול','Large'],extra:400}
]
function score(c,o,now,max=2){
 if(!c||c.suspended||c.role!=='courier'||!c.available||!c.shift||!c.location||now-c.seen>300000||
 (c.org||null)!==o.org||c.zone!==o.zone||o.vehicle!=='any'&&o.vehicle!==c.vehicle||
 (c.load||0)>=max)return Infinity
 const distance=km(c.location,o.from)
 return distance<=c.radius?distance+4*(c.load||0):Infinity
}
// Simple delivery polygons in the same local latitude/longitude bounds as point().
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function onEdge(a,b,p){
 return Math.abs(cross(a,b,p))<1e-12&&p.every((v,i)=>v>=Math.min(a[i],b[i])-1e-10&&v<=Math.max(a[i],b[i])+1e-10)
}
function boundary(raw){
 check(Array.isArray(raw)&&(!raw.length||raw.length>=3&&raw.length<=64),'Invalid boundary')
 const ring=raw.map(point),n=ring.length
 for(let i=0;i<n;i++){
  const a=ring[i],b=ring[(i+1)%n]
  check(Math.abs(cross(a,b,ring[(i+2)%n]))>1e-12,'Invalid boundary')
  for(let j=i+2;j<n;j++){
   if(!i&&j===n-1)continue
   const c=ring[j],d=ring[(j+1)%n]
   check(!(onEdge(a,b,c)||onEdge(a,b,d)||onEdge(c,d,a)||onEdge(c,d,b)||
     cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0),'Invalid boundary')
  }
 }
 return ring
}
function covers(ring,p){
 if(!ring?.length)return true
 let inside=false
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[j],b=ring[i]
  if(onEdge(a,b,p))return true
  if((a[0]>p[0])!==(b[0]>p[0])&&p[1]<a[1]+(p[0]-a[0])*(b[1]-a[1])/(b[0]-a[0]))inside=!inside
 }
 return inside
}
// Enumerate only valid pickup-before-dropoff routes, pruning longer paths.
function route(start,jobs){
 if(!start||!jobs.length||jobs.length>4)return []
 let best=Infinity,path=[]
 function walk(pos,left,total,steps){
  if(total>=best)return
  if(!left.length&&total<best){best=total;path=steps}
  for(const j of left){
   const picking=j.status==='assigned',dest=picking?j.from:j.to
   const next=left.filter(v=>v!==j)
   if(picking)next.push({...j,status:'picked'})
   walk(dest,next,total+km(pos,dest),[...steps,{id:j.id,address:picking?j.pickup:j.dropoff,point:dest,picking}])
  }
 }
 walk(start,jobs,0,[])
 return path
}
const P='fleetProfiles',O='dispatchOrders',Q='dispatchQuotes',S='dispatchShifts',T='dispatchTickets'
// Execute once per order inside the same transaction as the capacity reservation.
// scheduler is supplied only by the server. The client cannot set it through payload fields.
async function retryFleet({get,list,put},id,now){
 const o=await get(O,id)
 if(!o||!o.org||o.channel!=='fleet'||!o.auto||o.hold||o.accepted||!['assigned','open'].includes(o.status))return {}
 const emit=type=>{
  put('dispatchEvents',uuid(),{order:id,org:o.org,owner:o.owner,courier:o.courier,type,status:o.status,actor:'scheduler',at:now})
  o.history=[...(o.history||[]).slice(-49),{type,at:now}]
 }
 let expired=false
 if(o.status==='assigned'){
  if(!o.replyBy||now<o.replyBy)return {}
  const current=await get(P,o.courier)
  check(current&&current.org===o.org&&current.load>0)
  put(P,o.courier,{...current,load:current.load-1})
  o.skip=[...(o.skip||[]),o.courier]
  o.courier=null;o.shift=null;o.status='open'
  delete o.replyBy;delete o.assigned
  expired=true;emit('expired')
 }
 const sender=await get(P,o.owner)
 if(sender?.org===o.org&&sender.settings?.dispatch==='auto'&&!await get('blocked',o.owner)){
  const max=(await get('fleetOrgs',o.org))?.maxJobs||2
  const candidates=(await list(P,'org',o.org)).filter(c=>!(o.skip||[]).includes(c.id)&&Number.isFinite(score(c,o,now,max)))
  candidates.sort((a,b)=>score(a,o,now,max)-score(b,o,now,max)||a.id.localeCompare(b.id))
  for(const c of candidates){
   if(await get('blocked',c.id))continue
   put(P,c.id,{...c,load:(c.load||0)+1})
   Object.assign(o,{status:'assigned',courier:c.id,assigned:now,shift:c.shift,replyBy:now+120000})
   emit('assigned');put(O,id,o);return {assigned:c.id}
  }
 }
 if(expired)put(O,id,o)
 return {expired}
}
async function execute(db,user,d,now=Date.now()){
 const uid=key(user.uid),a=d.action
 const {get,list,put,del}=db
 const plans='dispatchPlans'
 if(user.guest===true){
  if(a==='pickupStatus'){
   const ticket=await get('pickupOrders',hash(str(d.receipt,80)))
   check(ticket)
   return {number:ticket.number,state:ticket.state,total:ticket.total}
  }
  const slug=key(d.menu),owner=(await get('pickupLinks',slug))?.owner
  check(owner&&!await get('blocked',owner)&&!await get('pending',owner))
  const menu=await get('pickupMenus',owner)
  check(menu?.published&&menu.slug===slug)
  const branch=await get('dispatchBranches',menu.branch)
  check(branch?.active&&branch.owner===owner)
  const revision=hash(menu.version+branch.version)
  if(a==='viewMenu')return {name:branch.name,address:branch.address,revision,loyalty:!!menu.loyalty,items:menu.items.map(({id,he,en,price})=>({id,he,en,price}))}
  check((a==='pickupQuote'||a==='pickupOrder'&&d.terms===true)&&d.revision===revision&&typeof d.receipt==='string'&&/^[0-9a-f-]{36}$/.test(d.receipt),'Refresh quote')
  const id=hash(d.receipt),previous=await get('pickupOrders',id)
  check(Array.isArray(d.lines)&&d.lines.length&&d.lines.length<=menu.items.length)
  const used=new Set()
  let subtotal=0
  const lines=d.lines.map(row=>{
   const item=menu.items.find(i=>i.id===row?.id)
   check(item&&!used.has(item.id))
   used.add(item.id)
   const qty=int(row.qty,1,20)
   subtotal+=qty*item.price
   return {...item,qty}
  })
  const coupon=String(d.coupon||'').trim().toUpperCase()
  check(!coupon||coupon===menu.coupon,'Invalid coupon')
  if(d.card)check(menu.loyalty&&typeof d.card==='string'&&/^[a-f0-9-]{36}$/.test(d.card))
  const wallet=d.card?hash(slug+':'+d.card):null
  const fingerprint=hash(JSON.stringify([owner,revision,lines,coupon,wallet]))
  if(previous){check(previous.fingerprint===fingerprint);return {number:previous.number,total:previous.total}}
  const stamps=wallet?(await get('pickupStamps',wallet))?.count||0:0
  const redeem=!coupon&&stamps>=5
  const total=subtotal-Math.floor(subtotal*(coupon?menu.percent:redeem?10:0)/100)
  if(a==='pickupQuote')return {subtotal,total,stamps,redeem}
  check(d.total===total&&!!d.redeem===redeem,'Refresh quote')
  check((await list('pickupOrders','owner',owner)).filter(x=>!['collected','rejected'].includes(x.state)).length<100,'Kitchen busy')
  const number=uuid().slice(0,8).toUpperCase()
  if(redeem)put('pickupStamps',wallet,{count:stamps-5})
  put('pickupOrders',id,{owner,branch:branch.name,number,lines,subtotal,total,fingerprint,wallet,redeem,state:'waiting',created:now,updated:now,consent:'2026-12-16-draft-2'})
  return {number,total}
 }
 async function closeShift(id){
  const shift=await get(S,id)
  check(shift&&!shift.end&&now>=shift.start)
  if(shift.plan){
   const plan=await get(plans,shift.plan)
   check(plan?.shift===id&&plan.state==='active')
   const ms=Math.max(0,Math.min(now,plan.until)-shift.start)
   const guarantee=Math.round(ms*plan.hourly/3600000)
   const jobs=(await list(O,'shift',id)).filter(o=>o.courier===shift.courier&&o.status==='delivered'&&o.delivered<=plan.until)
   const earned=jobs.reduce((n,o)=>n+o.pay,0)
   const extra=Math.max(0,guarantee-earned)
   put(plans,shift.plan,{...plan,state:'closed',ms,guarantee,earned,extra,end:now})
  }
  put(S,id,{...shift,end:now})
 }
 if(user.scheduler===true&&a==='retryFleet')return retryFleet(db,key(d.id),now)
 // Scheduled orders stay invisible to dispatch and the market until the server releases them before pickup time.
 if(user.scheduler===true&&a==='releaseScheduled'){
  const {get:g,put:pt}=db,id=key(d.id),o=await g(O,id)
  if(!o||o.status!=='scheduled'||o.scheduledFor-now>((o.prep??10)+20)*60000)return {}
  o.status='open';o.pool=o.channel==='market'?o.zone:null
  o.history=[...(o.history||[]).slice(-49),{type:'released',at:now}]
  pt('dispatchEvents',uuid(),{order:id,org:o.org,owner:o.owner,courier:null,type:'released',status:'open',actor:'scheduler',at:now})
  pt(O,id,o);return {released:true,auto:!!o.auto}
 }
 check(user.verified&&!await get('blocked',uid)&&(a==='register'||!await get('pending',uid)))
 if(user.provider===true&&['captured','voided'].includes(a)){
  const id=key(d.id),order=await get(O,id)
  check(order?.status==='delivered'&&order.payment==='unpaid'&&order.price===d.amount)
  const attempt=await get('dispatchPayments',key(d.key))
  check(attempt?.order===id&&attempt.method===d.method&&attempt.amount===d.amount)
  if(attempt.state!=='pending'){
   check(attempt.state===a&&attempt.reference===d.reference)
   return {duplicate:true}
  }
  check(!order.receipt&&order.pendingPayment?.key===d.key)
  delete order.pendingPayment
  put('dispatchPayments',d.key,{...attempt,state:a,reference:d.reference,finished:now})
  if(a==='voided'){
   put(O,id,order)
   return {ok:true}
  }
  const receiptId=hash(d.reference),previous=await get('dispatchCaptures',receiptId)
  check(!previous,'Reference already used')
  const receipt={by:uid,method:d.method,at:now,amount:order.price,reference:d.reference}
  put('dispatchCaptures',receiptId,{order:id,...receipt})
  put('dispatchReceipts',id,{order:id,org:order.org,business:order.owner,...receipt})
  put(O,id,{...order,receipt})
  put('dispatchEvents',uuid(),{order:id,owner:order.owner,org:order.org,actor:uid,at:now,status:order.status,type:'collect'})
  return {ok:true}
 }
 const p=await get(P,uid)
 const marketRates=async()=>await get('dispatchConfig','market')||{base:2000,rate:300,commission:15,zone:'',surcharge:0}
 if(a==='marketRates'){
  check(user.admin)
  const rates={base:int(d.base,100,100000),rate:int(d.rate,0,10000),commission:int(d.commission,0,99),
    zone:d.zone?str(d.zone,45).toLowerCase():'',surcharge:int(d.surcharge,0,100000)}
  put('dispatchConfig','market',rates)
  put('dispatchAudit',uuid(),{by:uid,target:'market',plan:rates,at:now})
  return {}
 }
 if(a==='plan'){
  check(user.admin)
  const id=key(d.id),orgDoc=await get('fleetOrgs',id);check(orgDoc)
  const plan={monthly:int(d.monthly,0,10000000),commission:int(d.commission,0,100),updated:now}
  put('fleetOrgs',id,{...orgDoc,plan})
  put('dispatchAudit',uuid(),{by:uid,target:id,plan,at:now});return {}
 }
 if(a==='admin'){
  check(user.admin)
  const companies=await list('fleetOrgs'),tickets=await list(T,'state','open')
  const allOrders=await list(O)
  return {marketRates:await marketRates(),companies,tickets,totals:{orders:allOrders.length,fees:allOrders.reduce((n,o)=>n+(o.status==='delivered'?o.platform:0),0)},
   pendingPayments:allOrders.filter(o=>o.pendingPayment).map(o=>({id:o.id,org:o.org,amount:o.price,...o.pendingPayment})).sort((a,b)=>a.at-b.at),
   audit:(await list('dispatchAudit')).sort((a,b)=>b.at-a.at).slice(0,100),pending:(await list(O,'channel','market')).filter(o=>o.status==='delivered'&&!o.settled).map(({id,courier,pay,cash})=>({id,courier,pay,cash})),accounts:(await list(P)).map(({id,name,role,org})=>({id,name,role,org})),blocked:(await list('blocked')).map(v=>v.id)}
 }
 if(a==='approve'){
  // Approve a self-signed-up independent account (see server signupPublic).
  check(user.admin&&await get('pending',key(d.id)))
  del('pending',key(d.id));put('dispatchAudit',uuid(),{by:uid,target:key(d.id),approved:true,at:now});return {}
 }
 if(a==='block'){
  check(user.admin&&key(d.id)!==uid&&await get(P,d.id)&&typeof d.enabled==='boolean')
  const blockedUser=await get(P,d.id)
  if(d.enabled&&blockedUser.role==='courier'){
   check(!blockedUser.load,'Check active jobs')
   if(blockedUser.shift)await closeShift(blockedUser.shift)
   put(P,d.id,{...blockedUser,shift:null,location:null,available:false})
  }
  if(d.enabled){put('blocked',d.id,{by:uid,at:now});del('pending',d.id)}
  else del('blocked',d.id)
  put('dispatchAudit',uuid(),{by:uid,target:d.id,blocked:d.enabled,at:now})
  return {}
 }
 if(a==='resolve'){
  check(user.admin)
  const ticket=await get(T,key(d.id));check(ticket?.state==='open')
  put(T,d.id,{...ticket,state:'closed',reply:str(d.reply,800),by:uid,closed:now});return {}
 }
 if(a==='register'){
  check(!p)
  const role=one(d.role,['manager','business','customer','courier']),name=str(d.name,90),org=role==='manager'?uuid():null
  if(org)put('fleetOrgs',org,{owner:uid,name,createdAt:now})
  put(P,uid,{name,role,org,available:false});return {}
 }
 check(p,'Register first')
 const manager=p.role==='manager',driver=p.role==='courier',org=p.org||null
 const customer=uid===user.demoRecipient&&p.role==='customer',merchant=uid===user.demoMerchant&&p.role==='business'
 const carts='menuRequests'
 if(a==='sendCart'){
  check(customer&&user.demoMerchant&&!await get('blocked',user.demoMerchant))
  check(Array.isArray(d.lines)&&d.lines.length>0&&d.lines.length<=6)
  let total=0
  const used=new Set()
  const lines=d.lines.map(row=>{
   const item=menuItems.find(i=>i.id===row?.id)
   check(item&&typeof row.extra==='boolean'&&!used.has(item.id+row.extra))
   used.add(item.id+row.extra)
   const qty=int(row.qty,1,9)
   total+=qty*(item.price+(row.extra?item.extra:0))
   return {id:item.id,qty,extra:row.extra}
  })
  const id=uuid()
  put(carts,id,{owner:user.demoMerchant,recipient:uid,created:now,status:'waiting',address:str(d.address),lines,total})
  return {id,total}
 }
 if(a==='acceptCart'||a==='rejectCart'){
  check(merchant&&org)
  const id=key(d.id),cart=await get(carts,id)
  check(cart?.owner===uid&&cart.recipient===user.demoRecipient)
  const status=a==='acceptCart'?'accepted':'rejected'
  if(cart.status===status)return {id,order:cart.order}
  check(cart.status==='waiting')
  if(status==='accepted'){
   check(!await get('blocked',cart.recipient))
   // Feed the same pricing and dispatch code, retaining a single atomic commit.
   let saved
   const adapter={...db,put:(c,k,x)=>{if(c===Q)saved=x;else put(c,k,x)}}
   const quote=await execute(adapter,user,{action:'quote',channel:'fleet',vehicle:'any',zone:'Sharon',
    pickup:p.settings?.address||'Olive Kitchen',dropoff:cart.address,item:'Olive Kitchen #'+id.slice(0,6),
    from:[32.18,34.87],to:[32.19,34.89],payment:'cash',demoDelivery:true},now)
   const confirm={...db,get:(c,k)=>c===Q&&k===quote.id?saved:get(c,k)}
   await execute(confirm,user,{action:'confirm',id:quote.id},now)
   cart.order=quote.id
  }
  put(carts,id,{...cart,status,reviewed:now})
  return {id,order:cart.order}
 }
 if(user.locationShift){
  check(driver&&p.shift===user.locationShift&&!p.gpsStopped&&['gps','stopGPS'].includes(a))
  if(a==='gps')check(Number.isSafeInteger(d.at)&&d.at>=user.created-5000&&d.at>=now-60000&&d.at<=now+10000&&d.at>(p.lastFix||0),'Stale location')
 }
 if(user.pos){
  check(p.role==='business'&&p.settings?.pos&&p.settings.pos!=='none')
  if(a==='status'){
   const order=await get(O,key(d.id));check(order?.owner===uid&&order.org===org)
   return {id:d.id,status:order.status,accepted:!!order.accepted}
  }
  // POS orders: via the restaurant's delivery company, or (independent restaurant, no company) to the open market only.
  check(a==='quote'&&(org?d.channel==='fleet':d.channel==='market')||a==='confirm')
 }
 const save=x=>put(P,uid,{...p,...x})
 const branches='dispatchBranches',zones='dispatchZones'
 if(a==='saveMenu'){
  check(p.role==='business'&&!user.staff)
  const previous=await get('pickupMenus',uid)
  check((previous?.version||null)===(d.version||null),'Refresh quote')
  const branch=await get(branches,key(d.branch))
  check(branch?.owner===uid&&(!d.published||branch.active))
  check(Array.isArray(d.items)&&d.items.length<=40&&(!d.published||d.items.length))
  const items=d.items.map(i=>({id:uuid(),he:str(i.he,60),en:str(i.en,60),price:int(i.price,1,100000),station:str(i.station,40)}))
  const coupon=String(d.coupon||'').trim().toUpperCase()
  check(!coupon||/^[A-Z0-9-]{3,24}$/.test(coupon),'Invalid coupon')
  const slug=previous?.slug||uuid()
  put('pickupMenus',uid,{owner:uid,slug,branch:d.branch,published:d.published===true,loyalty:d.loyalty===true,items,coupon,percent:coupon?int(d.percent,1,90):0,version:uuid()})
  put('pickupLinks',slug,{owner:uid})
  return {slug}
 }
 if(a==='kitchenStep'){
  const id=key(d.id),ticket=await get('pickupOrders',id)
  check(p.role==='business'&&ticket?.owner===uid)
  const transitions={waiting:['preparing','rejected'],preparing:['ready','rejected'],ready:['collected']}
  check(transitions[ticket.state]?.includes(d.state))
  if(ticket.wallet&&(d.state==='collected'||d.state==='rejected'&&ticket.redeem)){
   const count=(await get('pickupStamps',ticket.wallet))?.count||0
   put('pickupStamps',ticket.wallet,{count:count+(d.state==='rejected'?5:1)})
  }
  put('pickupOrders',id,{...ticket,state:d.state,updated:now,actor:user.staff?.uid||uid})
  return {}
 }
 if(a==='schedule'){
  check(manager)
  const courier=key(d.courier),c=await get(P,courier)
  check(c?.org===org&&c.role==='courier'&&!c.suspended&&!await get('blocked',courier))
  const start=int(d.start,now,now+366*86400000),until=int(d.until,start+60000,start+86400000)
  const hourly=int(d.hourly,1,100000),zone=str(d.zone,45).toLowerCase()
  await zoneFor(zone)
  const rows=await list(plans,'courier',courier)
  check(!rows.some(x=>x.state!=='cancelled'&&x.start<until&&start<x.until),'Overlapping shift')
  // Serialize simultaneous inserts even when the query returns an empty set.
  const id=uuid()
  put(P,courier,{...c,calendarRevision:id})
  put(plans,id,{org,courier,start,until,zone,hourly,state:'planned'})
  return {id}
 }
 if(a==='cancelPlan'||a==='payPlan'){
  check(manager)
  const id=key(d.id),v=await get(plans,id)
  check(v?.org===org)
  if(a==='cancelPlan'){
   check(v.state==='planned')
   put(plans,id,{...v,state:'cancelled',cancelled:now})
  }else{
   check(v.state==='closed'&&v.extra>0&&!v.paid)
   const paid={by:uid,at:now,amount:v.extra,reference:str(d.reference,100)}
   put('dispatchWagePayments',id,{org,courier:v.courier,...paid})
   put(plans,id,{...v,paid})
  }
  return {}
 }
 if(a==='removeDevice'){
  const id=hash(str(d.token,4096))
  if((await get('dispatchDevices',id))?.uid===uid)del('dispatchDevices',id)
  return {}
 }
 if(a==='device'){
  const token=str(d.token,4096)
  put('dispatchDevices',hash(token),{uid,token,platform:one(d.platform,['ios','android']),lang:one(d.lang??'ar',['ar','he','en']),at:now})
  return {}
 }
 if(a==='branch'){
  check(p.role==='business')
  const id=d.id?key(d.id):uuid(),previous=await get(branches,id)
  check(!d.id||previous?.owner===uid)
  const v={name:str(d.name,80),address:str(d.address),from:point(d.from),zone:str(d.zone,45).toLowerCase(),owner:uid,active:d.active!==false,version:uuid()}
  v.boundary=boundary(d.boundary===undefined?previous?.boundary||[]:d.boundary)
  put(branches,id,v);return {id}
 }
 if(a==='zonePolicy'){
  check(manager)
  const id=d.id?key(d.id):uuid(),previous=await get(zones,id)
  check(!d.id||previous?.org===org)
  const name=str(d.zone,45).toLowerCase()
  const existing=await list(zones,'org',org)
  check(!existing.some(z=>z.id!==id&&z.name===name),'Duplicate zone')
  const v={name,org,center:point(d.center),radius:int(d.radius,1,100),extra:int(d.extra,0,100000),active:d.active!==false,version:uuid()}
  put(zones,id,v);put('dispatchAudit',uuid(),{target:id,by:uid,at:now,zone:v.name,active:v.active});return {id}
 }
 async function zoneFor(name,location){
  const rules=await list(zones,'org',org)
  if(!rules.length)return null
  const z=rules.find(x=>x.name===name&&x.active)
  check(z&&(!location||km(z.center,location)<=z.radius),'Outside service area')
  return z
 }
 if(a==='suspend'){
  check(manager&&typeof d.suspended==='boolean')
  const c=await get(P,key(d.id))
  check(c?.role==='courier'&&c.org===org&&!c.load,'Check active jobs')
  if(c.shift)await closeShift(c.shift)
  put(P,d.id,{...c,suspended:d.suspended,shift:null,location:null,available:false})
  put('dispatchAudit',uuid(),{target:d.id,by:uid,at:now,suspended:d.suspended})
  return {}
 }
 if(driver&&p.suspended)check(a==='board'||a==='support','Suspended')
 if(a==='fleetLimits'){
  check(manager&&org)
  const fleet=await get('fleetOrgs',org)
  put('fleetOrgs',org,{...fleet,maxJobs:int(d.maxJobs,1,4)});return {}
 }
 if(a==='invite'){
  check(manager)
  const code=randomBytes(20).toString('hex')
  put('fleetInvites',hash(code),{org,role:one(d.role,['business','courier']),expires:now+86400000});return {code}
 }
 if(a==='join'){
  const k=hash(key(d.code)),v=await get('fleetInvites',k)
  check(!org&&!p.shift&&!p.load&&v?.role===p.role&&v.expires>now)
  save({org:v.org,available:false});del('fleetInvites',k);return {}
 }
 if(a==='settings'){
  check(manager)
  const b=await get(P,key(d.id));check(b?.role==='business'&&b.org===org)
  const settings={zone:d.zone?str(d.zone,45).toLowerCase():'',surcharge:int(d.surcharge??0,0,100000),address:str(d.address),pos:str(d.pos,40),dispatch:one(d.dispatch,['auto','manual']),
   prep:int(d.prep??10,0,180),base:int(d.base,100,100000),rate:int(d.rate,0,10000),share:int(d.share,1,100),market:d.market===true}
  put(P,d.id,{...b,settings});return {}
 }
 if(a==='start'){
  check(driver&&!p.shift)
  const shift=uuid(),zone=str(d.zone,45).toLowerCase(),vehicle=one(d.vehicle,['bike','scooter','car','van'])
  if(org)await zoneFor(zone)
  let plan=null
  if(org){
   const scheduled=(await list(plans,'courier',uid)).find(v=>v.org===org&&v.state==='planned'&&v.start<=now&&now<v.until)
   if(scheduled){
    check(scheduled.zone===zone,'Use scheduled zone')
    plan=scheduled.id
    put(plans,plan,{...scheduled,state:'active',shift,actual:now})
   }
  }
  save({shift,zone,vehicle,radius:int(d.radius,1,100),available:true,location:point(d.location),seen:now,gpsStopped:false,lastFix:0})
  put(S,shift,{plan,org,courier:uid,start:now,zone,vehicle});return {}
 }
 if(a==='stopGPS'){
  check(driver&&p.shift)
  save({location:null,available:false,seen:0,gpsStopped:true,lastFix:0});return {}
 }
 if(a==='gps'||a==='pause'){
  check(driver&&p.shift&&(a==='gps'||p.location))
  if(a==='gps'&&d.shift!==undefined)check(d.shift===p.shift&&(!p.gpsStopped||d.resume===true))
  save(a==='gps'?{location:point(d.location),seen:now,gpsStopped:false,...(user.locationShift?{lastFix:d.at}:{})}:{available:!p.available});return {}
 }
 if(a==='end'){
  check(driver&&p.shift&&!p.load)
  await closeShift(p.shift);save({shift:null,available:false,location:null});return {}
 }
 const members=()=>list(P,'org',org)
 if(a==='board'){
  let orders=await list(O,driver?'courier':manager?'org':'owner',driver||!manager?uid:org)
  if(manager)orders.push(...(await list(O,'owner',uid)).filter(o=>!o.org))
  const offers=[],team=manager?(await members()).sort((a,b)=>a.name.localeCompare(b.name)):[]
  for(const member of team)if(!member.shift||now-member.seen>300000)delete member.location
  if(driver&&p.available&&!org){
   for(const o of await list(O,'pool',p.zone)){
    if(o.status==='open'&&o.channel==='market'&&Number.isFinite(score(p,o,now)))
     offers.push({id:o.id,zone:o.zone,vehicle:o.vehicle,meters:o.meters,pay:o.pay,approach:Math.ceil(km(p.location,o.from)*10)/10})
   }
  }
  for(const o of orders){
   if(['scheduled','open','assigned','picked'].includes(o.status)||now-(o.delivered||o.created||0)<86400000)o.chat=(await list('dispatchMessages','order',o.id)).sort((x,y)=>x.at-y.at).slice(-40).map(m=>({name:m.name,role:m.role,text:m.text,at:m.at,mine:m.from===uid}))
   if(o.owner!==uid)delete o.pin
   if(!manager&&!driver){delete o.pay;delete o.platform;delete o.settled}
   if(driver){delete o.receipt;delete o.consent;delete o.owner;delete o.pendingPayment}
   if(o.pendingPayment)delete o.pendingPayment.key
   if(!manager&&o.status==='cancelled')delete o.pin
   if(driver&&(!active(o)||!o.accepted)){
    o.item='';o.branchName='';o.branch=null
    o.phone='';o.notes='';o.from=null;o.to=null;o.pickup='—';o.dropoff='—'
   }
   delete o.attempts;delete o.skip
   if(active(o)){
    const c=await get(P,o.courier)
    if(c?.location&&now-c.seen<300000)o.gps={location:c.location,seen:c.seen}
   }
  }
  const receiving=[]
  if(p.role==='customer'&&!user.admin){
   const incoming=await list(O,'recipient',uid)
   for(const order of incoming.sort((a,b)=>b.created-a.created)){
    const {id,from,to,pickup,dropoff,status,accepted,arrived,created,delivered,courier,meters,eta}=order
    const card={id,from,to,pickup,dropoff,status,accepted,arrived,created,delivered,courier,meters,eta}
    if(active(order)){
     card.pin=order.pin
     const c=await get(P,courier)
     if(c?.location&&now-c.seen<300000)card.gps={location:c.location,seen:c.seen}
    }
    receiving.push(card)
   }
  }
  const shop=merchant||customer?{items:menuItems,requests:(await list(carts,merchant?'owner':'recipient',uid)).sort((a,b)=>b.created-a.created)}:null
  return {receiving,shop,serverTime:Math.floor(now/60000)*60000,
   pickupMenu:p.role==='business'&&!user.staff?await get('pickupMenus',uid):null,
   kitchen:p.role==='business'?(await list('pickupOrders','owner',uid)).filter(x=>!['rejected','collected'].includes(x.state)).sort((a,b)=>a.created-b.created).map(({wallet,fingerprint,...ticket})=>ticket):[],
   plans:org&&(manager||driver)?await list(plans,manager?'org':'courier',manager?org:uid):[],
   branches:p.role==='business'?await list(branches,'owner',uid):[],
   zones:org?(await list(zones,'org',org)).map(z=>manager?z:{name:z.name,active:z.active}):[],
   plan:manager?(await get('fleetOrgs',org))?.plan||null:null,maxJobs:org?(await get('fleetOrgs',org))?.maxJobs||2:2,me:p,uid,admin:!!user.admin,team,orders:orders.sort((x,y)=>y.created-x.created),offers,
   stops:driver?route(p.location,orders.filter(o=>active(o)&&o.accepted)):[],
   tickets:await list(T,'owner',uid),shifts:manager||driver?await list(S,manager?'org':'courier',manager?org:uid):[]}
 }
 if(a==='quote'){
  check(!driver)
  const channel=one(d.channel,['fleet','market']),fleet=channel==='fleet'
  const s=p.settings||{}
  check(fleet?org:!org||manager||s.market===true)
  let posKey,fingerprint
  if(user.pos){
   const receipt=str(d.externalId,120)
   posKey=hash(JSON.stringify([uid,receipt]))
   fingerprint=hash(JSON.stringify([p.settings.pos,...['branch','from','to','pickup','dropoff','zone','vehicle','payment','phone','item','notes','sms'].map(k=>d[k]??null)]))
   const prior=await get('dispatchPosReceipts',posKey)
   if(prior){
    check(prior.fingerprint===fingerprint&&prior.org===org,'POS receipt conflict')
    const previous=await get(Q,prior.quote.id)
    if(previous?.used)return {...prior.quote,confirmed:true}
    if(previous?.expires>now)return prior.quote
   }
  }
  const branch=d.branch?await get(branches,key(d.branch)):null
  check(!d.branch||branch?.owner===uid&&branch.active)
  const from=point(branch?.from||d.from),to=point(d.to)
  check(covers(branch?.boundary,to),'Outside service area')
  const vehicle=one(d.vehicle,['any','bike','scooter','car','van'])
  const prep=fleet?(user.pos&&Number.isSafeInteger(d.prep)?int(d.prep,0,180):s.prep??10):10
  let meters=Math.ceil(km(from,to)*1000),eta=prep+Math.ceil(meters/400)
  check(meters>0&&meters<=150000,'Invalid distance')
  const zone=branch?.zone||str(d.zone,45).toLowerCase()
  const region=fleet?await zoneFor(zone,from):null
  // Route outside the transaction, then validate the current branch and policy again.
  const routing={from,to,vehicle,branchVersion:branch?.version||null}
  if(user.routeProbe===true)return {routing}
  if(user.directInput)check(JSON.stringify(routing)===user.directInput,'Refresh quote')
  if(user.road){
   check(JSON.stringify(routing)===user.road.input,'Refresh quote')
   meters=int(user.road.meters,1,150000)
   eta=prep+Math.ceil(int(user.road.seconds,1,86400)/60)
  }
  const tariff=fleet?s:await marketRates()
  const price=(region?region.extra:zone===tariff.zone?tariff.surcharge:0)+(tariff.base??tariff.basePrice??1800)+Math.ceil(meters*(tariff.rate??250)/1000)
  check(price>0)
  const q={owner:uid,org:fleet?org:null,channel,from,to,meters,price,pay:Math.round(price*(fleet?s.share??80:100-tariff.commission)/100),
   eta,distanceSource:user.road?'road':'direct',pickup:branch?.address||str(d.pickup),dropoff:str(d.dropoff),zone,
   branch:d.branch||null,branchName:branch?.name||'',branchVersion:branch?.version||null,zoneVersion:region?.version||null,
   payment:one(d.payment,['cash','unpaid']),vehicle,
   sms:d.sms===true&&typeof d.phone==='string'&&/^\+972[0-9]{8,9}$/.test(d.phone),phone:d.phone?str(d.phone,24):'',notes:d.notes?str(d.notes,400):'',item:d.item?str(d.item,80):'',
   auto:fleet&&s.dispatch==='auto',expires:now+300000,accountOrg:org,prep,scheduledFor:d.scheduleAt==null||d.scheduleAt===''?null:int(d.scheduleAt,now+1800000,now+7*86400000),policy:JSON.stringify(s,Object.keys(s).sort())}
  if(fleet&&merchant&&user.demoRecipient&&d.demoDelivery===true)q.recipient=user.demoRecipient
  const id=uuid(),quote={id,price,eta:q.eta,meters,distanceSource:q.distanceSource,channel,expires:q.expires,scheduledFor:q.scheduledFor}
  if(user.pos){
   q.posKey=posKey
   put('dispatchPosReceipts',posKey,{org,owner:uid,fingerprint,quote})
  }
  put(Q,id,q);return quote
 }
 const id=key(d.id)
 const event=(o,type)=>{
  const record={order:id,org:o.org,owner:o.owner,courier:o.courier||null,type,at:now,actor:uid,status:o.status}
  put('dispatchEvents',uuid(),record)
  o.history=[...(o.history||[]).slice(-49),{type,at:now}]
 }
 async function assign(o,target){
  const team=target?[{...await get(P,target),id:target}]:await members()
  const max=o.org?(await get('fleetOrgs',o.org))?.maxJobs||2:2
  const ranked=team.filter(c=>(target||!(o.skip||[]).includes(c.id))&&Number.isFinite(score(c,o,now,max))).sort((x,y)=>score(x,o,now,max)-score(y,o,now,max)||x.id.localeCompare(y.id))
  for(const c of ranked){
   if(await get('blocked',c.id))continue
   put(P,c.id,{...c,load:(c.load||0)+1})
   Object.assign(o,{courier:c.id,status:'assigned',assigned:now,shift:c.shift,pool:null})
   if(!target&&o.auto){o.replyBy=now+120000;o.hold=false}
   event(o,'assigned');return true
  }
  return false
 }
 if(a==='confirm'){
  const q=await get(Q,id);check(q?.owner===uid&&(!user.pos||q.org===org&&q.channel===(org?'fleet':'market')))
  if(user.pos||q.posKey){
   check(user.pos&&q.posKey===hash(JSON.stringify([uid,str(d.externalId,120)])),'POS receipt required')
   check((await get('dispatchPosReceipts',q.posKey))?.quote.id===id,'Stale POS quote')
  }
  if(q.used)return {id}
  const s=p.settings||{}
  check(q.expires>now&&q.accountOrg===org&&q.policy===JSON.stringify(s,Object.keys(s).sort()),'Refresh quote')
  check(q.channel==='fleet'||d.consent===true,'Consent required')
  if(q.branch){
   const current=await get(branches,q.branch)
   check(current?.owner===uid&&current.active&&current.version===q.branchVersion,'Refresh quote')
  }
  if(q.channel==='fleet')check(((await zoneFor(q.zone,q.from))?.version||null)===q.zoneVersion,'Refresh quote')
  const {policy,accountOrg,expires,zoneVersion,branchVersion,...data}=q
  const commission=q.org?(await get('fleetOrgs',org))?.plan?.commission||0:0
  const later=!!q.scheduledFor
  const o={...data,platform:q.org?Math.round(q.price*commission/100):q.price-q.pay,status:later?'scheduled':'open',created:now,courier:null,pin:String(randomInt(100000,1000000)),
   pool:q.channel==='market'&&!later?q.zone:null,consent:q.channel==='market'?{uid,at:now,price:q.price}:null}
  event(o,'created')
  if(q.auto&&!later)await assign(o)
  delete o.posKey
  put(O,id,o);put(Q,id,{owner:uid,org:q.org,channel:q.channel,used:true,...(q.posKey?{posKey:q.posKey}:{})});return {id}
 }
 const o=await get(O,id);check(o)
 const manages=manager&&o.org===org&&o.channel==='fleet',owner=o.owner===uid,mine=driver&&o.courier===uid
 if(a==='reservePayment'){
  check(user.checkout===true&&owner&&o.status==='delivered'&&o.payment==='unpaid'&&!o.receipt)
  const method=one(d.method,['card','bit'])
  if(o.pendingPayment){
   check(o.pendingPayment.method===method,'paymentPending')
   return {amount:o.price,key:o.pendingPayment.key}
  }
  const attempt=uuid()
  o.pendingPayment={key:attempt,method,at:now}
  put('dispatchPayments',attempt,{order:id,org:o.org,owner:uid,method,amount:o.price,at:now,state:'pending'})
  put(O,id,o)
  return {amount:o.price,key:attempt}
 }
 if(a==='balance'){
  check(owner&&o.status==='delivered'&&o.payment==='unpaid'&&!o.receipt)
  return {amount:o.price}
 }
 if(a==='chat'){
  // Per-order conversation between the restaurant, the assigned courier and the contractor (managers of the order's company).
  check((owner||mine||manager&&o.org===org)&&!['cancelled'].includes(o.status))
  const text=str(d.text,500);check(text.trim().length>0,'Invalid text')
  check((await list('dispatchMessages','order',id)).length<300,'Too many messages')
  put('dispatchMessages',uuid(),{order:id,org:o.org,owner:o.owner,courier:o.courier||null,from:uid,name:p.name,role:mine?'courier':owner?'business':'manager',text,at:now})
  return {}
 }
 if(a==='support'){
  check(owner||mine||manages)
  put(T,uuid(),{order:id,owner:uid,body:str(d.body,800),state:'open',at:now});return {}
 }
 if(a==='cancel'){
  check((owner||manages)&&['open','scheduled'].includes(o.status));o.status='cancelled';o.pool=null;delete o.pin
 }
 else if(['assign','auto','accept'].includes(a)){
  check(o.status==='open'&&(a==='accept'?driver&&!org&&o.channel==='market':manages))
  check(await assign(o,a==='auto'?null:a==='accept'?uid:key(d.courier)),'No eligible courier')
  if(a==='accept')o.accepted=now
  put(O,id,o);return {}
 }else if(a==='ack'){
  check(mine&&o.status==='assigned'&&!o.accepted&&(!o.replyBy||now<o.replyBy));o.accepted=now;delete o.replyBy
 }else if(a==='decline'||a==='release'){
  check(o.channel==='fleet'&&o.status==='assigned'&&!o.accepted&&(a==='release'?manages:mine))
  const c=await get(P,o.courier)
  put(P,o.courier,{...c,load:Math.max(0,c.load-1)})
  if(a==='decline')o.skip=[...new Set([...(o.skip||[]),uid])]
  if(a==='release')o.hold=true
  o.status='open';o.courier=null;o.shift=null;delete o.assigned;delete o.replyBy
 }else if(a==='arrive'){
  check(mine&&o.status==='assigned'&&o.accepted&&!o.arrived);o.arrived=now
 }else if(a==='pick'){check(mine&&o.status==='assigned'&&o.accepted);o.status='picked';o.picked=now}
 else if(a==='deliver'){
  check(mine&&o.status==='picked'&&(!o.lock||o.lock<=now),'Check status or retry in 5 minutes')
  if(o.pin!==d.pin){
   o.attempts=(o.attempts||0)+1
   if(o.attempts%5===0)o.lock=now+300000
   put(O,id,o);return {wrong:true}
  }
  check(o.payment!=='cash'||d.collected===true,'Confirm cash')
  o.cash=o.payment==='cash'?o.price:0;o.status='delivered';o.delivered=now;o.proof='PIN';delete o.pin
  save({load:Math.max(0,p.load-1)})
  put('dispatchLedger',id,{order:id,org:o.org,courier:uid,fee:o.price,platform:o.platform,pay:o.pay,cash:o.cash,at:now})
 }else if(a==='collect'){
  check(manages&&o.status==='delivered'&&o.payment==='unpaid'&&!o.receipt)
  check(!o.pendingPayment,'paymentPending')
  o.receipt={by:uid,at:now,reference:str(d.reference,120),amount:o.price}
  put('dispatchReceipts',id,{org,order:id,business:o.owner,...o.receipt})
 }else if(a==='rate'){check(owner&&o.status==='delivered'&&!o.rating);o.rating=int(d.rating,1,5)}
 else if(a==='settle'){
  check((manages||(!o.org&&user.admin))&&o.status==='delivered'&&!o.settled)
  o.settled={at:now,by:uid,reference:str(d.reference),net:o.pay-o.cash}
  put('dispatchSettlements',id,{...o.settled,order:id,org:o.org,courier:o.courier})
 }else throw new Invalid('Unknown action')
 event(o,a);put(O,id,o);return {}
}
module.exports={execute,Invalid,score,route,km}
