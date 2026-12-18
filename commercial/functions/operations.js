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
function deliveryDeadline(o){
 if(!Number.isFinite(o.eta)||o.eta<0||!Number.isFinite(o.created))return null
 // ETA includes preparation. A scheduled pickup already accounts for that time.
 return o.scheduledFor?o.scheduledFor+Math.max(0,o.eta-(o.prep??10))*60000:o.created+o.eta*60000
}
function km(a,b){
 const r=Math.PI/180
 return 12742*Math.asin(Math.sqrt(Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2))
}
const hash=x=>createHash('sha256').update(x).digest('hex')
const active=o=>['assigned','picked'].includes(o.status)
// Platform fee per delivery from the admin-set company plan: free trial, fixed fee + commission %, time-limited discount.
function platformFee(plan,price,now){
 if(!plan||plan.trialUntil&&now<plan.trialUntil)return 0
 const gross=(plan.perDelivery||0)+Math.round(price*(plan.commission||0)/100)
 const off=plan.discount&&(!plan.discountUntil||now<plan.discountUntil)?plan.discount:0
 return Math.round(gross*(100-off)/100)
}
function monthlyDue(plan,at){
 if(!plan?.monthly||plan.trialUntil&&at<plan.trialUntil)return 0
 const off=plan.discount&&(!plan.discountUntil||at<plan.discountUntil)?plan.discount:0
 return Math.round(plan.monthly*(100-off)/100)
}
// Courier pay from a named company template: share of the delivery price, or fixed base + per km (with cap).
function templatePay(t,price,meters){
 if(!t)return null
 if(t.mode==='share')return Math.round(price*t.share/100)
 const v=t.base+Math.round(t.perKm*meters/1000)
 return t.max?Math.min(t.max,v):v
}
const rating=c=>c?.rateCount>=3?c.rateSum/c.rateCount:null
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
 const r=rating(c)
 return distance<=c.radius?distance+4*(c.load||0)+(r==null?0:(5-r)):Infinity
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
// Delivery zones: a circle (center + radiusM metres) or a polygon. Old zones stored only center + radius (km).
function zoneRadius(z){return z.radiusM??(z.radius||0)*1000}
function zoneContains(z,p){
 if(!z||!Array.isArray(p))return false
 if(z.shape==='polygon'&&z.polygon?.length>=3)return covers(z.polygon,p)
 return Array.isArray(z.center)&&km(z.center,p)*1000<=zoneRadius(z)
}
function zoneArea(z){
 if(z.shape==='polygon'&&z.polygon?.length>=3){const r=z.polygon;let a=0;for(let i=0,j=r.length-1;i<r.length;j=i++)a+=(r[j][1]+r[i][1])*(r[j][0]-r[i][0]);return Math.abs(a)*6e9}
 return Math.PI*zoneRadius(z)**2
}
// Smallest active zone that contains the point (a small zone inside a big one wins).
// Israel local weekday (0 = Sunday) and minute of day for a timestamp.
const ilClock=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Jerusalem',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function ilTime(ms){
 const parts=Object.fromEntries(ilClock.formatToParts(new Date(ms)).map(x=>[x.type,x.value]))
 return {day:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday),minute:+parts.hour*60+ +parts.minute}
}
// Time-of-day price rules matching a moment. A rule may cross midnight (from > to): it then belongs to the day it starts.
// An end of 23:59 means "until midnight": the last minute is included.
const endOf=to=>to===1439?1440:to
function timeRulesAt(fleet,ms){
 const {day,minute}=ilTime(ms)
 return (fleet?.timeRules||[]).filter(r=>r.from<r.to?r.days.includes(day)&&minute>=r.from&&minute<endOf(r.to)
  :r.days.includes(day)&&minute>=r.from||r.days.includes((day+6)%7)&&minute<r.to)
}
const fleetDoc0=x=>x||{}
// Menu item available at this moment (no hours = always). Hours may cross midnight.
function itemOpen(hours,ms){
 if(!hours)return true
 const {minute}=ilTime(ms)
 return hours.from<hours.to?minute>=hours.from&&minute<endOf(hours.to):minute>=hours.from||minute<hours.to
}
function zoneAt(rules,p){return rules.filter(z=>z.active&&zoneContains(z,p)).sort((a,b)=>zoneArea(a)-zoneArea(b))[0]||null}
async function deliveryZone(db,org,owner,to){
 if(!org)return null
 const rules=(await db.list('dispatchZones','org',org)).filter(z=>z.active)
 if(!rules.length)return null
 const mine=rules.filter(z=>z.businesses?.includes(owner))
 const zone=zoneAt(mine.length?mine:rules,to)
 if(!zone&&(await db.get('fleetOrgs',org))?.coverage==='block')throw new Invalid('Outside service area')
 return zone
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
// Steps of the courier's accepted jobs: pickup (if not picked yet) and drop-off. Key: <order id>:p / :d
function steps(jobs){
 return jobs.flatMap(j=>[...(j.status==='assigned'?[{key:j.id+':p',id:j.id,address:j.pickup,point:j.from,picking:true}]:[]),{key:j.id+':d',id:j.id,address:j.dropoff,point:j.to,picking:false}])
}
// A manual stop order is valid when it has exactly the current steps and every pickup comes before its drop-off.
function manualOrder(jobs,order){
 const all=steps(jobs),byKey=new Map(all.map(x=>[x.key,x]))
 if(!Array.isArray(order)||order.length!==all.length||new Set(order).size!==order.length||!order.every(k=>byKey.has(k)))return null
 if(order.some((k,i)=>k.endsWith(':d')&&order.indexOf(k.slice(0,-2)+':p')>i))return null
 return order.map(k=>{const {key,...x}=byKey.get(k);return {...x,manual:true}})
}
function route(start,jobs,manual){
 const fixed=manual?manualOrder(jobs,manual):null
 if(fixed)return fixed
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
async function reopenClaim(db,id,o,now,actor,reason){
 check(o.channel==='market'&&o.fleet&&o.status==='assigned'&&!o.accepted)
 const c=await db.get(P,o.courier)
 check(c&&c.org===o.fleet&&c.load>0)
 db.put(P,o.courier,{...c,load:c.load-1})
 db.put('dispatchEvents',uuid(),{order:id,org:o.fleet,owner:o.owner,courier:o.courier,type:reason,status:'open',actor,at:now})
 o.history=[...(o.history||[]).slice(-49),{type:reason,at:now}]
 Object.assign(o,{status:'open',courier:null,shift:null,pool:o.zone})
 for(const field of ['fleet','replyBy','assigned','offerTo','offerUntil'])delete o[field]
 db.put(O,id,o)
 return {released:true}
}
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
  const fleetDoc=await get('fleetOrgs',o.org),max=fleetDoc?.maxJobs||2
  const candidates=(await list(P,'org',o.org)).filter(c=>!(o.skip||[]).includes(c.id)&&Number.isFinite(score(c,o,now,max)))
  candidates.sort((a,b)=>score(a,o,now,max)-score(b,o,now,max)||a.id.localeCompare(b.id))
  for(const c of candidates){
   if(await get('blocked',c.id))continue
   put(P,c.id,{...c,load:(c.load||0)+1})
   Object.assign(o,{status:'assigned',courier:c.id,assigned:now,shift:c.shift,replyBy:now+(fleetDoc?.rules?.reply||120)*1000})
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
   return {number:ticket.number,state:ticket.delivery&&ticket.state==='collected'?'delivered':ticket.state,total:ticket.total}
  }
  const slug=key(d.menu),link=await get('pickupLinks',slug),owner=link?.owner
  check(owner&&!await get('blocked',owner)&&!await get('pending',owner))
  const menu=await get('pickupMenus',link.menuId||owner)
  check(menu?.published&&menu.slug===slug&&menu.owner===owner)
  check(!menu.hidden,'Menu unavailable')
  const branch=await get('dispatchBranches',menu.branch)
  check(branch?.active&&branch.owner===owner)
  if(a==='reportMenu'){
   const reason=one(d.reason,['content','misleading','privacy'])
   const row=await get('menuReports',slug)
   if(row?.state==='open'&&row.reasons.includes(reason))return {ok:true}
   const reasons=row?.state==='open'?[...row.reasons,reason]:[reason]
   put('menuReports',slug,{state:'open',reasons,owner,branch:branch.name,at:now,revision:uuid()})
   return {ok:true}
  }
  const revision=hash(menu.version+branch.version)
  const closed=!!(await get(P,owner))?.closed
  if(a==='viewMenu')return {closed,name:branch.name,address:branch.address,revision,loyalty:!!menu.loyalty,items:menu.items.map(({id,he,en,price,extras,img,hours})=>({id,he,en,price,img:img||null,hours:hours||null,available:itemOpen(hours,now),extras:(extras||[]).map(({id,he,en,price})=>({id,he,en,price}))})),
   delivery:menu.delivery?{fee:menu.delivery.fee,min:menu.delivery.min}:null}
  check(!closed,'Business closed')
  check((a==='pickupQuote'||a==='pickupOrder'&&d.terms===true)&&d.revision===revision&&typeof d.receipt==='string'&&/^[0-9a-f-]{36}$/.test(d.receipt),'Refresh quote')
  const id=hash(d.receipt),previous=await get('pickupOrders',id)
  check(Array.isArray(d.lines)&&d.lines.length&&d.lines.length<=menu.items.length)
  const used=new Set()
  let subtotal=0
  const lines=d.lines.map(row=>{
   const item=menu.items.find(i=>i.id===row?.id)
   check(item&&!used.has(item.id))
   check(itemOpen(item.hours,now),'Item unavailable')
   used.add(item.id)
   const qty=int(row.qty,1,20)
   check(row.extras===undefined||Array.isArray(row.extras)&&row.extras.length<=8)
   const extras=[...new Set(row.extras||[])].map(x=>{const e=(item.extras||[]).find(v=>v.id===x);check(e);return e})
   subtotal+=qty*(item.price+extras.reduce((n,e)=>n+e.price,0))
   return {...item,extras,qty}
  })
  // Customer delivery: inside the branch boundary and distance, minimum order, fixed customer fee set by the business.
  let deliver=null
  if(d.mode==='delivery'){
   check(menu.delivery,'Delivery unavailable')
   const to=point(d.to)
   check(covers(branch.boundary,to)&&km(branch.from,to)<=menu.delivery.max,'Outside service area')
   check(typeof d.phone==='string'&&/^0\d{8,9}$/.test(d.phone.replace(/[\s-]/g,'')),'Invalid phone')
   const zone=await deliveryZone(db,(await get(P,owner))?.org,owner,to)
   const minimum=Math.max(menu.delivery.min,zone?.minOrder||0)
   check(subtotal>=minimum,'Minimum order '+minimum)
   deliver={address:str(d.address,180),phone:d.phone.replace(/[\s-]/g,''),to,fee:menu.delivery.fee}
  }
  const coupon=String(d.coupon||'').trim().toUpperCase()
  check(!coupon||coupon===menu.coupon,'Invalid coupon')
  if(d.card)check(menu.loyalty&&typeof d.card==='string'&&/^[a-f0-9-]{36}$/.test(d.card))
  const wallet=d.card?hash(slug+':'+d.card):null
  const fingerprint=hash(JSON.stringify([owner,revision,lines,coupon,wallet,deliver]))
  if(previous){check(previous.fingerprint===fingerprint);return {number:previous.number,total:previous.total}}
  const stamps=wallet?(await get('pickupStamps',wallet))?.count||0:0
  const redeem=!coupon&&stamps>=5
  const total=subtotal-Math.floor(subtotal*(coupon?menu.percent:redeem?10:0)/100)+(deliver?.fee||0)
  if(a==='pickupQuote')return {subtotal,total,stamps,redeem,deliveryFee:deliver?.fee||0}
  check(d.total===total&&!!d.redeem===redeem,'Refresh quote')
  check((await list('pickupOrders','owner',owner)).filter(x=>!['collected','rejected'].includes(x.state)).length<100,'Kitchen busy')
  const number=uuid().slice(0,8).toUpperCase()
  if(redeem)put('pickupStamps',wallet,{count:stamps-5})
  put('pickupOrders',id,{owner,branch:branch.name,branchId:menu.branch,number,lines,subtotal,total,fingerprint,wallet,redeem,deliver,state:'waiting',created:now,updated:now,consent:'2026-12-17-draft-4'})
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
 if(user.scheduler===true&&a==='retryMarket'){
  const id=key(d.id),o=await get(O,id)
  if(!o||o.channel!=='market')return {}
  if(o.status==='assigned'&&o.fleet&&!o.accepted&&o.replyBy&&o.replyBy<=now)
   return reopenClaim(db,id,o,now,'scheduler','expired')
  if(o.status==='open'&&o.pool&&o.offerTo&&o.offerUntil<=now){
   delete o.offerTo;delete o.offerUntil
   put(O,id,o)
   return {released:true}
  }
  return {}
 }
 // Scheduled orders stay invisible to dispatch and the market until the server releases them before pickup time.
 if(user.scheduler===true&&a==='releaseScheduled'){
  const {get:g,put:pt}=db,id=key(d.id),o=await g(O,id)
  if(!o||o.status!=='scheduled'||o.scheduledFor-now>((o.prep??10)+20)*60000)return {}
  o.status='open';o.pool=o.channel==='market'?o.zone:null;o.releasedAt=now
  o.history=[...(o.history||[]).slice(-49),{type:'released',at:now}]
  pt('dispatchEvents',uuid(),{order:id,org:o.org,owner:o.owner,courier:null,type:'released',status:'open',actor:'scheduler',at:now})
  pt(O,id,o);return {released:true,auto:!!o.auto}
 }
 check(user.verified&&!await get('blocked',uid)&&(a==='register'||!await get('pending',uid)))
 // Card refund recorded after Grow confirmed it (server.cjs refundCard). Full refunds only, once per order.
 if(user.provider===true&&a==='refunded'){
  const id=key(d.id),order=await get(O,id)
  check(order?.receipt?.method==='card'&&!order.refund&&order.receipt.amount===d.amount)
  const refund={at:now,amount:d.amount,reference:str(d.reference,120),by:uid}
  put('dispatchRefunds',id,{order:id,org:order.org,business:order.owner,...refund})
  put(O,id,{...order,refund,history:[...(order.history||[]).slice(-49),{type:'refunded',at:now}]})
  put('dispatchEvents',uuid(),{order:id,owner:order.owner,org:order.org,actor:uid,at:now,status:order.status,type:'refund'})
  return {ok:true}
 }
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
    zone:d.zone?str(d.zone,45).toLowerCase():'',surcharge:int(d.surcharge,0,100000),autoOffer:d.autoOffer===true}
  put('dispatchConfig','market',rates)
  put('dispatchAudit',uuid(),{by:uid,target:'market',plan:rates,at:now})
  return {}
 }
 if(a==='plan'){
  check(user.admin)
  const id=key(d.id),orgDoc=await get('fleetOrgs',id);check(orgDoc)
  const until=x=>x==null||x===''?null:int(x,0,now+3*366*86400000)
  const plan={monthly:int(d.monthly,0,10000000),commission:int(d.commission,0,100),perDelivery:int(d.perDelivery??0,0,100000),
   trialUntil:until(d.trialUntil),discount:int(d.discount??0,0,100),discountUntil:until(d.discountUntil),note:d.note?str(d.note,200):'',updated:now}
  put('fleetOrgs',id,{...orgDoc,plan})
  put('dispatchAudit',uuid(),{by:uid,target:id,plan,at:now});return {}
 }
 if(a==='billing'){
  check(user.admin)
  const from=int(d.from,0,now+86400000),to=int(d.to,from+1,from+40*86400000)
  const delivered=(await list(O)).filter(o=>o.status==='delivered'&&o.delivered>=from&&o.delivered<to)
  const rows=(await list('fleetOrgs')).map(c=>{
   const mine=delivered.filter(o=>o.org===c.id||o.fleet===c.id)
   const fees=mine.reduce((n,o)=>n+(o.platform||0),0),monthly=monthlyDue(c.plan,to-1)
   return {id:c.id,name:c.name,deliveries:mine.length,fees,monthly,total:fees+monthly,trial:!!(c.plan?.trialUntil&&to-1<c.plan.trialUntil),discount:c.plan?.discount||0}
  })
  const market=delivered.filter(o=>!o.org)
  return {from,to,rows,market:{deliveries:market.length,fees:market.reduce((n,o)=>n+(o.platform||0),0)}}
 }
 if(a==='moderateMenu'){
  check(user.admin&&!user.staff)
  const slug=key(d.id),report=await get('menuReports',slug)
  check(report&&report.revision===d.revision,'Refresh quote')
  const decision=one(d.decision,report.state==='open'?['hide','dismiss']:report.state==='hidden'?['restore']:[])
  const link=await get('pickupLinks',slug),mid=link?.menuId||report.owner
  const menu=await get('pickupMenus',mid)
  check(menu?.slug===slug&&menu.owner===report.owner)
  if(decision!=='dismiss')put('pickupMenus',mid,{...menu,hidden:decision==='hide',version:uuid()})
  put('menuReports',slug,{...report,state:decision==='hide'?'hidden':'resolved',revision:uuid(),reviewed:now})
  put('dispatchAudit',uuid(),{target:report.owner,menu:slug,decision,reasons:report.reasons,at:now,by:uid})
  return {ok:true}
 }
 if(a==='reviewMenu'){
  check(user.admin&&!user.staff)
  const slug=key(d.id),report=await get('menuReports',slug)
  check(report&&['open','hidden'].includes(report.state))
  const link=await get('pickupLinks',slug)
  const menu=await get('pickupMenus',link?.menuId||report.owner)
  check(menu?.slug===slug&&menu.owner===report.owner)
  if(d.photo){
   check(menu.items.some(x=>x.img===d.photo))
   const photo=await get('menuImages',key(d.photo))
   check(photo?.owner===report.owner)
   return {image:photo.image}
  }
  return {items:menu.items.map(({he,en,price,img,extras})=>({he,en,price,img,extras}))}
 }
 if(a==='admin'){
  check(user.admin)
  const companies=await list('fleetOrgs'),tickets=await list(T,'state','open')
  const allOrders=await list(O)
  const menuReports=[...await list('menuReports','state','open'),...await list('menuReports','state','hidden')]
  return {menuReports,marketRates:await marketRates(),companies,tickets,totals:{orders:allOrders.length,fees:allOrders.reduce((n,o)=>n+(o.status==='delivered'?o.platform:0),0)},
   merchantTransfers:allOrders.filter(o=>!o.org&&o.channel==='market'&&o.status==='delivered'&&o.foodCash>0&&o.settled&&o.remittance?.state!=='received')
    .map(({id,owner,delivered,foodCash,remittance})=>({id,owner,delivered,foodCash,remittance})),
   pendingPayments:allOrders.filter(o=>o.pendingPayment).map(o=>({id:o.id,org:o.org,amount:o.price,...o.pendingPayment})).sort((a,b)=>a.at-b.at),
   audit:(await list('dispatchAudit')).sort((a,b)=>b.at-a.at).slice(0,100),pending:(await list(O,'channel','market')).filter(o=>o.status==='delivered'&&!o.settled).map(({id,courier,pay,cash,foodCash})=>({id,courier,pay,cash,foodCash})),accounts:(await list(P)).filter(x=>!x.deleted).map(({id,name,role,org})=>({id,name,role,org})),blocked:(await list('blocked')).map(v=>v.id)}
 }
 if(a==='approve'){
  // Approve a self-signed-up independent account (see server signupPublic).
  check(user.admin&&await get('pending',key(d.id))&&!await get('blocked',d.id))
  del('pending',key(d.id));put('dispatchAudit',uuid(),{by:uid,target:key(d.id),approved:true,at:now});return {}
 }
 if(a==='block'){
  check(user.admin&&key(d.id)!==uid&&await get(P,d.id)&&typeof d.enabled==='boolean')
  const blockedUser=await get(P,d.id)
  check(!blockedUser.deleted)
  if(d.enabled&&blockedUser.role==='courier'){
   check(!blockedUser.load,'Check active jobs')
   if(blockedUser.shift)await closeShift(blockedUser.shift)
   put(P,d.id,{...blockedUser,shift:null,location:null,available:false})
  }
  if(d.enabled){
   put('blocked',d.id,{by:uid,at:now})
   if(blockedUser.role==='manager'&&blockedUser.org){
    for(const invitation of await list('fleetInvites','org',blockedUser.org)){
     if(invitation.expires>now)put('fleetInvites',invitation.id,{...invitation,expires:0,revoked:now,revokedBy:uid})
    }
   }
  }else{
   // Suspension and onboarding approval are separate decisions, including for legacy rejections.
   if(user.recheckSignup&&!await get('pending',d.id))put('pending',d.id,{by:'signup',at:now})
   del('blocked',d.id)
  }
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
 if(user.staff?.role==='zoneDispatcher'){
  const scope=user.staff.zone
  check(manager&&org&&scope&&['board','assign','release'].includes(a))
  const z=await get('dispatchZones',key(scope.id))
  check(z?.active&&z.org===org&&z.name===scope.name,'Denied')
  const inZone=o=>o?.org===org&&o.channel==='fleet'&&o.zone===z.name&&['open','assigned','picked'].includes(o.status)
  const eligible=c=>c?.role==='courier'&&c.org===org&&c.zone===z.name&&c.shift&&!c.suspended
  if(a==='board'){
   // Project only active pickup-zone dispatch fields. No owner board, GPS history or billing.
   const orders=(await list(O,'org',org)).filter(inZone)
    .map(o=>{const {id,status,courier,accepted,pickup,dropoff,vehicle,created,from,to,scheduledFor}=o
     return {id,status,courier,accepted,pickup,dropoff,vehicle,created,from,to,scheduledFor,deliverBy:deliveryDeadline(o)}})
    .sort((x,y)=>y.created-x.created)
   const team=(await list(P,'org',org)).filter(eligible)
    .map(({id,name,role,available,vehicle,location,seen})=>({id,name,role,available,vehicle,location:now-seen<300000?location:null}))
   return {uid:user.staff.uid,me:{name:z.name,role:'manager',org},dispatchZone:{id:scope.id,name:z.name},
    orders,team,offers:[],receiving:[],tickets:[],zones:[],branches:[],admin:false}
  }
  const job=await get(O,key(d.id))
  check(inZone(job),'Outside dispatch zone')
  check(eligible(await get(P,key(a==='assign'?d.courier:job.courier))),'No eligible courier')
 }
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
 if(a==='menuPreview'){
  check(p.role==='business'&&!user.staff)
  const photo=await get('menuImages',key(d.id))
  check(photo?.owner===uid)
  return {image:photo.image}
 }
 if(a==='menuImage'){
  check(p.role==='business'&&!user.staff)
  check(typeof d.image==='string'&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]{100,280000}$/.test(d.image),'Invalid photo')
  const id=hash(uid+'|'+d.image).slice(0,24)
  put('menuImages',id,{owner:uid,image:d.image,at:now});return {id}
 }
 if(a==='saveMenu'){
  check(p.role==='business'&&!user.staff)
  const legacy=await get('pickupMenus',uid)
  const menuId=legacy?.branch===d.branch?uid:hash(JSON.stringify([uid,key(d.branch)]))
  const previous=await get('pickupMenus',menuId)
  check(!previous||previous.owner===uid&&previous.branch===d.branch)
  check((previous?.version||null)===(d.version||null),'Refresh quote')
  const branch=await get(branches,key(d.branch))
  check(branch?.owner===uid&&(!d.published||branch.active))
  check(Array.isArray(d.items)&&d.items.length<=40&&(!d.published||d.items.length))
  const items=d.items.map(i=>{
   check(i.extras===undefined||Array.isArray(i.extras)&&i.extras.length<=8)
   // Optional image (uploaded by this business) and daily availability hours (Israel time).
   const img=i.img?key(i.img):null
   const hours=i.hours?{from:int(i.hours.from,0,1439),to:int(i.hours.to,1,1440)}:null
   check(!hours||hours.from!==hours.to)
   return {id:uuid(),he:str(i.he,60),en:str(i.en,60),price:int(i.price,1,100000),station:str(i.station,40),...(img?{img}:{}),...(hours?{hours}:{}),
    extras:(i.extras||[]).map(x=>({id:uuid().slice(0,8),he:str(x.he,40),en:str(x.en,40),price:int(x.price,0,100000)}))}
  })
  for(const i of items)if(i.img)check((await get('menuImages',i.img))?.owner===uid,'Invalid photo')
  const delivery=d.delivery===true?{fee:int(d.deliveryFee,0,50000),min:int(d.minOrder??0,0,500000),max:int(d.maxKm??8,1,30)}:null
  const coupon=String(d.coupon||'').trim().toUpperCase()
  check(!coupon||/^[A-Z0-9-]{3,24}$/.test(coupon),'Invalid coupon')
  const slug=previous?.slug||uuid()
  if(previous){
   const report=await get('menuReports',slug)
   if(report&&report.state!=='resolved')put('menuReports',slug,{...report,revision:uuid()})
  }
  put('pickupMenus',menuId,{owner:uid,slug,branch:d.branch,hidden:!!previous?.hidden,published:d.published===true,loyalty:d.loyalty===true,items,coupon,percent:coupon?int(d.percent,1,90):0,delivery,version:uuid()})
  put('pickupLinks',slug,{owner:uid,menuId})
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
  check(name.length>0,'Invalid text')
  const shape=d.shape==='polygon'?'polygon':'circle'
  const v={name,org,shape,label:d.label?str(d.label,60):'',color:/^#[0-9a-f]{6}$/i.test(d.color||'')?d.color.toLowerCase():'#7446ce',
   extra:int(d.extra??0,0,100000),active:d.active!==false,version:uuid()}
  if(shape==='polygon'){
   v.polygon=boundary(d.polygon);check(v.polygon.length>=3,'Invalid boundary')
   v.center=point([v.polygon.reduce((n,x)=>n+x[0],0)/v.polygon.length,v.polygon.reduce((n,x)=>n+x[1],0)/v.polygon.length])
  }else{
   v.center=point(d.center)
   v.radiusM=d.radiusM!==undefined?int(Math.round(d.radiusM),200,100000):int(d.radius,1,100)*1000
  }
  v.radius=Math.max(1,Math.ceil(zoneRadius(v)/1000))
  // Optional zone price (agorot): replaces the company base fare / per-km rate for drop-offs in this zone.
  if(d.base!==undefined&&d.base!==null&&d.base!=='')v.base=int(d.base,0,1000000)
  if(d.rate!==undefined&&d.rate!==null&&d.rate!=='')v.rate=int(d.rate,0,100000)
  v.minOrder=int(d.minOrder??previous?.minOrder??0,0,500000)
  // Links: restaurants that deliver into this zone and couriers who work in it (company members only).
  const team=new Set((await list(P,'org',org)).map(m=>m.id))
  for(const k of ['businesses','couriers'])v[k]=Array.isArray(d[k])?[...new Set(d[k].map(x=>key(x)))].filter(x=>team.has(x)).slice(0,500):previous?.[k]||[]
  put(zones,id,v);put('dispatchAudit',uuid(),{target:id,by:uid,at:now,zone:v.name,active:v.active});return {id}
 }
 if(a==='zoneDelete'){
  check(manager)
  const id=key(d.id),z=await get(zones,id)
  check(z?.org===org)
  const busy=(await list(P,'org',org)).some(c=>c.shift&&c.zone===z.name)
  check(!busy,'Zone in use')
  del(zones,id);put('dispatchAudit',uuid(),{target:id,by:uid,at:now,zone:z.name,deleted:true});return {}
 }
 if(a==='coverage'){
  check(manager)
  const o=await get('fleetOrgs',org)||{}
  put('fleetOrgs',org,{...o,coverage:one(d.mode,['warn','block'])});return {}
 }
 async function zoneFor(name,location){
  const rules=await list(zones,'org',org)
  if(!rules.length)return null
  // The named zone if it covers the point; otherwise the zone found automatically at that point.
  const named=rules.find(x=>x.name===name&&x.active)
  const z=location?(named&&zoneContains(named,location)?named:zoneAt(rules,location)):named
  check(z,'Outside service area')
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
 // Delivery-company operating rules: courier reply window, decline lock, drop-off radius and photo proof.
 if(a==='fleetRules'){
  check(manager&&org)
  const fleet=await get('fleetOrgs',org)
  const rules={reply:int(d.reply,30,600),noDecline:d.noDecline===true,radius:int(d.radius,0,2000),photo:d.photo===true,signature:d.signature===true,managerShifts:d.managerShifts===true}
  put('fleetOrgs',org,{...fleet,rules})
  put('dispatchAudit',uuid(),{target:org,by:uid,at:now,rules});return {rules}
 }
 if(a==='payTemplate'){
  check(manager&&org)
  const fleet=await get('fleetOrgs',org),list0=fleet.payTemplates||[]
  if(d.remove){fleet.payTemplates=list0.filter(t=>t.id!==key(d.remove));put('fleetOrgs',org,fleet);return {}}
  const mode=one(d.mode,['share','fixed']),id=d.id?key(d.id):uuid().slice(0,8)
  const t={id,name:str(d.name,40),mode,share:mode==='share'?int(d.share,1,100):0,base:mode==='fixed'?int(d.base,0,100000):0,perKm:mode==='fixed'?int(d.perKm,0,10000):0,max:mode==='fixed'?int(d.max??0,0,100000):0}
  const next=[...list0.filter(x=>x.id!==id),t];check(next.length<=10,'Too many')
  put('fleetOrgs',org,{...fleet,payTemplates:next});put('dispatchAudit',uuid(),{target:org,by:uid,at:now,payTemplate:t});return {id}
 }
 if(a==='courierPay'){
  check(manager&&org)
  const c=await get(P,key(d.courier));check(c?.role==='courier'&&c.org===org)
  const t=d.template?key(d.template):null
  check(!t||((await get('fleetOrgs',org)).payTemplates||[]).some(x=>x.id===t))
  put(P,d.courier,{...c,payTemplate:t});return {}
 }
 // Time-of-day pricing: surcharge (₪ and/or %) for hours and days, e.g. nights or Friday evening. Times are Israel time.
 if(a==='timePricing'){
  check(manager&&org&&Array.isArray(d.rules)&&d.rules.length<=8)
  const rules=d.rules.map(r=>{
   const days=Array.isArray(r.days)?[...new Set(r.days.map(x=>int(x,0,6)))].sort():[0,1,2,3,4,5,6]
   check(days.length>0)
   const x={label:str(r.label||'-',40),days,from:int(r.from,0,1439),to:int(r.to,1,1440),extra:int(r.extra??0,0,100000),percent:int(r.percent??0,0,100)}
   check(x.from!==x.to&&(x.extra||x.percent),'Invalid rule');return x})
  const fleet=await get('fleetOrgs',org)
  put('fleetOrgs',org,{...fleet,timeRules:rules});put('dispatchAudit',uuid(),{target:org,by:uid,at:now,timeRules:rules});return {rules}
 }
 // Courier pay adjustments: bonus (+) or deduction (-) with a reason; included in the courier's pay statement.
 if(a==='payAdjust'){
  check(manager&&org)
  if(d.remove){
   const x=await get('payAdjustments',key(d.remove));check(x?.org===org&&!x.settled)
   del('payAdjustments',d.remove);put('dispatchAudit',uuid(),{target:org,by:uid,at:now,payAdjustRemoved:x});return {}
  }
  if(d.settle){
   const x=await get('payAdjustments',key(d.settle));check(x?.org===org&&!x.settled)
   put('payAdjustments',d.settle,{...x,settled:{at:now,by:uid,reference:str(d.reference||'-',80)}});return {}
  }
  const c=await get(P,key(d.courier));check(c?.role==='courier'&&c.org===org)
  const amount=int(d.amount,-1000000,1000000);check(amount!==0,'Invalid amount')
  const id=uuid(),x={org,courier:d.courier,amount,reason:str(d.reason,80),by:uid,at:now}
  put('payAdjustments',id,x);put('dispatchAudit',uuid(),{target:org,by:uid,at:now,payAdjust:{id,...x}});return {id}
 }
 // Contractor sets the order of a courier's stops (or clears it to return to the automatic order).
 if(a==='stopOrder'){
  check(manager&&org)
  const c=await get(P,key(d.courier));check(c?.role==='courier'&&c.org===org)
  if(d.order===null){put(P,d.courier,{...c,stopOrder:null});return {}}
  const jobs=(await list(O,'courier',d.courier)).filter(o=>(o.org===org||o.fleet===org)&&active(o)&&o.accepted)
  check(manualOrder(jobs,d.order),'Invalid stop order')
  put(P,d.courier,{...c,stopOrder:d.order.map(String)});put('dispatchAudit',uuid(),{target:d.courier,by:uid,at:now,stopOrder:d.order});return {}
 }
 if(a==='workload'){
  check(manager&&org)
  const fleet=await get('fleetOrgs',org),m=x=>({minutes:int(x?.minutes??0,0,120),surcharge:int(x?.surcharge??0,0,100)})
  const workload={mode:one(d.mode,['normal','busy','peak']),busy:m(d.busy||fleet.workload?.busy||{minutes:10,surcharge:0}),peak:m(d.peak||fleet.workload?.peak||{minutes:20,surcharge:10})}
  put('fleetOrgs',org,{...fleet,workload});put('dispatchAudit',uuid(),{target:org,by:uid,at:now,workload});return {workload}
 }
 if(a==='marketJoin'){
  check(manager&&org&&typeof d.on==='boolean')
  put('fleetOrgs',org,{...await get('fleetOrgs',org),market:d.on});return {}
 }
 // A business can pause new orders (closed) without leaving the platform.
 if(a==='storeStatus'){
  check(p.role==='business'&&typeof d.open==='boolean')
  save({closed:!d.open});return {open:d.open}
 }
 if(a==='invite'){
  check(manager)
  const code=randomBytes(20).toString('hex')
  put('fleetInvites',hash(code),{org,role:one(d.role,['business','courier']),expires:now+86400000});return {code}
 }
 if(a==='join'){
  const k=hash(key(d.code)),v=await get('fleetInvites',k)
  check(!org&&!p.shift&&!p.load&&v?.role===p.role&&v.expires>now)
  const company=await get('fleetOrgs',v.org)
  check(company&&(!company.owner||!await get('blocked',company.owner)),'Invite expired')
  save({org:v.org,available:false});del('fleetInvites',k);return {}
 }
 if(a==='settings'){
  check(manager)
  const b=await get(P,key(d.id));check(b?.role==='business'&&b.org===org)
  const settings={zone:d.zone?str(d.zone,45).toLowerCase():'',surcharge:int(d.surcharge??0,0,100000),address:str(d.address),pos:str(d.pos,40),dispatch:one(d.dispatch,['auto','manual']),
   prep:int(d.prep??10,0,180),base:int(d.base,100,100000),rate:int(d.rate,0,10000),share:int(d.share,1,100),market:d.market===true,
   freeKm:int(d.freeKm??0,0,50),maxPrice:int(d.maxPrice??0,0,1000000)}
  put(P,d.id,{...b,settings});return {}
 }
 if(a==='start'){
  check(driver&&!p.shift)
  const shift=uuid(),zone=str(d.zone,45).toLowerCase(),vehicle=one(d.vehicle,['bike','scooter','car','van'])
  if(org){
   await zoneFor(zone)
   // A courier linked to zones may only start shifts in those zones.
   const linked=(await list(zones,'org',org)).filter(z=>z.couriers?.includes(uid))
   check(!linked.length||linked.some(z=>z.name===zone),'Zone not assigned')
  }
  let plan=null
  if(org){
   const scheduled=(await list(plans,'courier',uid)).find(v=>v.org===org&&v.state==='planned'&&v.start<=now&&now<v.until)
   // Company rule: couriers start shifts only inside a shift the contractor scheduled.
   if(!scheduled)check(!(await get('fleetOrgs',org))?.rules?.managerShifts,'Scheduled shift required')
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
  if(a==='gps'){
   if(d.shift!==undefined)check(d.shift===p.shift)
   if(p.gpsStopped)check(!user.locationShift&&d.resume===true&&d.shift===p.shift)
  }
  save(a==='gps'?{location:point(d.location),seen:now,gpsStopped:false,...(user.locationShift?{lastFix:d.at}:{})}:{available:!p.available});return {}
 }
 if(a==='end'){
  check(driver&&p.shift&&!p.load)
  await closeShift(p.shift);save({shift:null,available:false,location:null});return {}
 }
 const members=()=>list(P,'org',org)
 if(a==='board'){
  let orders=await list(O,driver?'courier':manager?'org':'owner',driver||!manager?uid:org)
  if(manager)orders.push(...(await list(O,'owner',uid)).filter(o=>!o.org),...(org?await list(O,'fleet',org):[]))
  const fleetDoc=org?await get('fleetOrgs',org):null
  const marketPool=manager&&fleetDoc?.market?(await list(O,'channel','market')).filter(o=>o.status==='open'&&o.pool&&!(o.offerTo&&now<o.offerUntil))
   .map(o=>({id:o.id,zone:o.zone,vehicle:o.vehicle,meters:o.meters,pay:o.pay,pickup:o.pickup,created:o.created})):[]
  const offers=[],team=manager?(await members()).sort((a,b)=>a.name.localeCompare(b.name)):[]
  for(const member of team)if(!member.shift||now-member.seen>300000)delete member.location
  if(driver&&p.available&&!org){
   for(const o of await list(O,'pool',p.zone)){
    if(o.status==='open'&&o.channel==='market'&&Number.isFinite(score(p,o,now))&&!(o.offerTo&&o.offerTo!==uid&&now<o.offerUntil))
     offers.push({id:o.id,zone:o.zone,vehicle:o.vehicle,meters:o.meters,pay:o.pay,approach:Math.ceil(km(p.location,o.from)*10)/10})
   }
  }
  for(const o of orders){
   delete o.kitchenTicket
   o.deliverBy=deliveryDeadline(o)
   if(o.scheduledFor&&!o.releasedAt)o.releasedAt=o.history?.find(h=>h.type==='released')?.at||null
   if(user.staff||driver||!(o.owner===uid||manager&&o.org===org&&o.channel==='fleet')){
    delete o.remittance
    if(o.history)o.history=o.history.filter(h=>h.type!=='recordTransfer'&&h.type!=='reviewTransfer')
   }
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
  const pickupMenus=p.role==='business'&&!user.staff?await list('pickupMenus','owner',uid):[]
  return {receiving,shop,serverTime:Math.floor(now/60000)*60000,
   pickupMenu:pickupMenus[0]||null,pickupMenus,
   kitchen:p.role==='business'?(await list('pickupOrders','owner',uid)).filter(x=>['waiting','preparing','ready'].includes(x.state)).sort((a,b)=>a.created-b.created).map(({wallet,fingerprint,...ticket})=>ticket):[],
   plans:org&&(manager||driver)?await list(plans,manager?'org':'courier',manager?org:uid):[],
   branches:p.role==='business'?await list(branches,'owner',uid):[],
   zones:org?(await list(zones,'org',org)).filter((z,i,all)=>manager||p.role!=='courier'||!all.some(x=>x.couriers?.includes(uid))||z.couriers?.includes(uid)).map(z=>manager?z:{name:z.name,active:z.active,label:z.label||'',color:z.color||''}):[],
   coverage:manager?(await get('fleetOrgs',org))?.coverage||'warn':undefined,
   timeRules:org&&!driver?fleetDoc?.timeRules||[]:[],
   adjustments:org&&(manager||driver)?(await list('payAdjustments',manager?'org':'courier',manager?org:uid)).sort((a,b)=>b.at-a.at):[],
   plan:manager?(await get('fleetOrgs',org))?.plan||null:null,maxJobs:org?(await get('fleetOrgs',org))?.maxJobs||2:2,rules:org?(await get('fleetOrgs',org))?.rules||null:null,
   payTemplates:manager?fleetDoc?.payTemplates||[]:[],workload:org?fleetDoc?.workload||{mode:'normal'}:null,marketJoined:!!fleetDoc?.market,marketPool,me:p,uid,admin:!!user.admin,team,orders:orders.sort((x,y)=>y.created-x.created),offers,
   stops:driver?route(p.location,orders.filter(o=>active(o)&&o.accepted),p.stopOrder):[],
   courierStops:manager?Object.fromEntries(team.filter(c=>c.role==='courier'&&c.shift).map(c=>[c.id,route(c.location,orders.filter(o=>o.courier===c.id&&active(o)&&o.accepted),c.stopOrder)]).filter(([,v])=>v.length>1)):undefined,
   tickets:await list(T,'owner',uid),shifts:manager||driver?await list(S,manager?'org':'courier',manager?org:uid):[]}
 }
 if(a==='quote'){
  check(!driver)
  const channel=one(d.channel,['fleet','market']),fleet=channel==='fleet'
  const s=p.settings||{}
  check(!p.closed,'Business closed')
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
  const ticket=d.kitchenTicket?await get('pickupOrders',key(d.kitchenTicket)):null
  if(d.kitchenTicket)check(!user.pos&&p.role==='business'&&ticket?.owner===uid&&ticket.state==='ready'&&ticket.branchId===d.branch&&branch&&!d.scheduleAt&&(d.foodPaid===true||!!ticket.deliver))
  if(ticket?.deliver)Object.assign(d,{dropoff:ticket.deliver.address,phone:ticket.deliver.phone,payment:'unpaid'})
  const from=point(branch?.from||d.from),to=point(ticket?.deliver?.to||d.to)
  check(covers(branch?.boundary,to),'Outside service area')
  const vehicle=one(d.vehicle,['any','bike','scooter','car','van'])
  const prep=fleet?(user.pos&&Number.isSafeInteger(d.prep)?int(d.prep,0,180):s.prep??10):10
  let meters=Math.ceil(km(from,to)*1000),eta=prep+Math.ceil(meters/400)
  check(meters>0&&meters<=150000,'Invalid distance')
  // Fleet orders may leave the zone empty: it is then found from the pickup point.
  let zone=branch?.zone||(fleet&&!d.zone?'':str(d.zone,45).toLowerCase())
  const region=fleet?await zoneFor(zone,from):null
  if(region)zone=region.name
  // Drop-off zone, found automatically from the customer's address: price per zone and coverage check.
  let dropZone=null,outside=false
  if(fleet){
   const rules=(await list(zones,'org',org)).filter(z=>z.active)
   if(rules.length){
    const mine=rules.filter(z=>z.businesses?.includes(uid))
    dropZone=zoneAt(mine.length?mine:rules,to)
    if(!dropZone){
     const policy=(await get('fleetOrgs',org))?.coverage||'warn'
     check(policy!=='block','Outside coverage')
     outside=true
    }
   }
  }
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
  // Delivery-company workload mode (normal / busy / peak): extra minutes and surcharge %.
  const load=fleet?(await get('fleetOrgs',org))?.workload:null,mode=load?.mode&&load.mode!=='normal'?load[load.mode]:null
  if(mode)eta+=mode.minutes
  const surcharge=dropZone?dropZone.extra:region?region.extra:zone===tariff.zone?tariff.surcharge:0
  // Distance included in the base price (per restaurant), then price per km.
  const paidMeters=Math.max(0,meters-(fleet?(s.freeKm||0)*1000:0))
  const base=surcharge+(dropZone?.base??tariff.base??tariff.basePrice??1800)+Math.ceil(paidMeters*(dropZone?.rate??tariff.rate??250)/1000)
  // Time-of-day rules apply at the pickup time (scheduled time or now), Israel time.
  const timed=fleet?timeRulesAt(fleetDoc0(await get('fleetOrgs',org)),d.scheduleAt?Number(d.scheduleAt):now):[]
  const timeExtra=timed.reduce((n,r)=>n+r.extra+Math.round(base*r.percent/100),0)
  // Maximum price per delivery for this restaurant (0 = no cap).
  const raw=base+timeExtra+(mode?Math.round(base*mode.surcharge/100):0),price=fleet&&s.maxPrice?Math.min(raw,s.maxPrice):raw
  check(price>0)
  const q={owner:uid,org:fleet?org:null,channel,from,to,meters,price,pay:Math.round(price*(fleet?s.share??80:100-tariff.commission)/100),
   eta,distanceSource:user.road?'road':'direct',pickup:branch?.address||str(d.pickup),dropoff:str(d.dropoff),zone,
   branch:d.branch||null,branchName:branch?.name||'',branchVersion:branch?.version||null,zoneVersion:region?.version||null,
   dropZone:dropZone?.name||null,dropVersion:dropZone?.version||null,outside,timeRule:timed.map(r=>r.label).join(', ')||null,
   payment:one(d.payment,['cash','unpaid']),vehicle,
   sms:d.sms===true&&typeof d.phone==='string'&&/^\+972[0-9]{8,9}$/.test(d.phone),phone:d.phone?str(d.phone,24):'',notes:d.notes?str(d.notes,400):'',item:d.item?str(d.item,80):'',
   auto:fleet&&s.dispatch==='auto',expires:now+300000,accountOrg:org,prep,scheduledFor:d.scheduleAt==null||d.scheduleAt===''?null:int(d.scheduleAt,now+1800000,now+7*86400000),policy:JSON.stringify(s,Object.keys(s).sort())}
  if(ticket){q.kitchenTicket=d.kitchenTicket;q.ticketRevision=ticket.updated;q.item='#'+ticket.number;if(ticket.deliver)q.foodCash=ticket.total}
  if(fleet&&merchant&&user.demoRecipient&&d.demoDelivery===true)q.recipient=user.demoRecipient
  const id=uuid(),quote={id,price,eta:q.eta,meters,distanceSource:q.distanceSource,channel,expires:q.expires,scheduledFor:q.scheduledFor,zone:q.zone,dropZone:q.dropZone,outside,timeRule:q.timeRule}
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
  const fleetDoc=o.org?await get('fleetOrgs',o.org):null,max=fleetDoc?.maxJobs||2
  const ranked=team.filter(c=>(target||!(o.skip||[]).includes(c.id))&&Number.isFinite(score(c,o,now,max))).sort((x,y)=>score(x,o,now,max)-score(y,o,now,max)||x.id.localeCompare(y.id))
  for(const c of ranked){
   if(await get('blocked',c.id))continue
   put(P,c.id,{...c,load:(c.load||0)+1})
   Object.assign(o,{courier:c.id,status:'assigned',assigned:now,shift:c.shift,pool:null})
   if(!target&&o.auto){o.replyBy=now+(fleetDoc?.rules?.reply||120)*1000;o.hold=false}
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
  if(q.dropVersion)check((await list(zones,'org',org)).find(z=>z.name===q.dropZone)?.version===q.dropVersion,'Refresh quote')
  if(q.kitchenTicket){
   const ticket=await get('pickupOrders',q.kitchenTicket)
   check(ticket?.owner===uid&&ticket.state==='ready'&&ticket.branchId===q.branch&&ticket.updated===q.ticketRevision,'Refresh quote')
   put('pickupOrders',q.kitchenTicket,{...ticket,state:'dispatched',delivery:id,updated:now,approvedBy:user.staff?.uid||uid})
  }
  const {policy,accountOrg,expires,zoneVersion,dropVersion,branchVersion,ticketRevision,...data}=q
  const companyPlan=q.org?(await get('fleetOrgs',org))?.plan:null
  const later=!!q.scheduledFor
  const o={...data,platform:q.org?platformFee(companyPlan,q.price,now):q.price-q.pay,status:later?'scheduled':'open',created:now,courier:null,pin:String(randomInt(100000,1000000)),
   pool:q.channel==='market'&&!later?q.zone:null,consent:q.channel==='market'?{uid,at:now,price:q.price}:null}
  event(o,'created')
  if(q.auto&&!later)await assign(o)
  // Open market: offer first, for 60 s, to the best independent courier (distance, load, rating); then to everyone.
  if(q.channel==='market'&&!later&&(await marketRates()).autoOffer){
   const best=(await list(P)).filter(c=>!c.org&&Number.isFinite(score(c,o,now))).sort((x,y)=>score(x,o,now)-score(y,o,now)||x.id.localeCompare(y.id))[0]
   if(best){o.offerTo=best.id;o.offerUntil=now+60000}
  }
  delete o.posKey
  put(O,id,o);put(Q,id,{owner:uid,org:q.org,channel:q.channel,used:true,...(q.posKey?{posKey:q.posKey}:{})});return {id}
 }
 const o=await get(O,id);check(o)
 if(a==='claim'){
  check(manager&&org&&(await get('fleetOrgs',org))?.market&&o.channel==='market'&&o.status==='open'&&o.pool&&!(o.offerTo&&now<o.offerUntil))
  const courier=key(d.courier),c=await get(P,courier),max=(await get('fleetOrgs',org))?.maxJobs||2
  check(c?.org===org&&Number.isFinite(score(c,{...o,org},now,max))&&!await get('blocked',courier),'No eligible courier')
  put(P,courier,{...c,load:(c.load||0)+1})
  const reply=(await get('fleetOrgs',org))?.rules?.reply||120
  Object.assign(o,{courier,fleet:org,status:'assigned',assigned:now,replyBy:now+reply*1000,shift:c.shift,pool:null})
  put('dispatchEvents',uuid(),{order:id,org,owner:o.owner,courier,type:'claimed',at:now,actor:uid,status:o.status})
  put(O,id,o);return {}
 }
 const manages=manager&&o.org===org&&o.channel==='fleet',owner=o.owner===uid,mine=driver&&o.courier===uid
 if(a==='revokeTracking'){
  check(!user.staff&&!user.pos&&(manages||owner))
  put('dispatchTracking',id,{version:uuid(),by:uid,at:now})
  return {}
 }
 if(a==='transferHistory'){
  check(!user.staff&&!user.pos&&o.foodCash>0&&o.status==='delivered'&&
   (manages||owner&&p.role==='business'||user.admin&&!o.org&&o.channel==='market'))
  const rows=await list('dispatchRemittances','order',id)
  return {entries:rows.sort((x,y)=>x.revision-y.revision).map(({revision,state,reference,amount,at,reviewed,reason})=>
   ({revision,state,reference,amount,at:reviewed||at,reason}))}
 }
 const claimManager=manager&&!!org&&o.channel==='market'&&o.fleet===org
 if((a==='release'||a==='decline')&&o.channel==='market'&&o.fleet){
  check(a==='release'?claimManager:mine)
  if(a==='decline')check(!(await get('fleetOrgs',o.fleet))?.rules?.noDecline,'Decline disabled')
  return reopenClaim(db,id,o,now,uid,a)
 }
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
 if(a==='refundCheck'){
  check((manages||user.admin&&!user.staff)&&o.status==='delivered'&&o.receipt?.method==='card'&&!o.refund,'Refund unavailable')
  return {amount:o.receipt.amount}
 }
 if(a==='balance'){
  check(owner&&o.status==='delivered'&&o.payment==='unpaid'&&!o.receipt)
  return {amount:o.price}
 }
 if(a==='chat'){
  // Per-order conversation between the restaurant, the assigned courier and the contractor (managers of the order's company).
  check((owner||mine||manages||claimManager)&&o.status!=='cancelled')
  const text=str(d.text,500);check(text.trim().length>0,'Invalid text')
  check((await list('dispatchMessages','order',id)).length<300,'Too many messages')
  put('dispatchMessages',uuid(),{order:id,org:o.org,owner:o.owner,courier:o.courier||null,from:uid,name:p.name,role:mine?'courier':owner?'business':'manager',text,at:now})
  return {}
 }
 if(a==='proof'){
  check((owner||mine||manages||claimManager||user.admin)&&o.status==='delivered')
  const v=await get('dispatchProofs',id)
  return {proof:o.proof||null,image:v?.image||null,signature:v?.signature||null,at:v?.at||o.delivered}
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
  if(a==='accept')check(!(o.offerTo&&o.offerTo!==uid&&now<o.offerUntil),'Offered to another courier')
  check(await assign(o,a==='auto'?null:a==='accept'?uid:key(d.courier)),'No eligible courier')
  if(a==='accept')o.accepted=now
  put(O,id,o);return {}
 }else if(a==='ack'){
  check(mine&&o.status==='assigned'&&!o.accepted&&(!o.replyBy||now<o.replyBy));o.accepted=now;delete o.replyBy
 }else if(a==='decline'||a==='release'){
  check(o.channel==='fleet'&&o.status==='assigned'&&!o.accepted&&(a==='release'?manages:mine))
  if(a==='decline')check(!(await get('fleetOrgs',o.org))?.rules?.noDecline,'Decline disabled')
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
  check(o.payment!=='cash'&&!o.foodCash||d.collected===true,'Confirm cash')
  // Optional courier report of a direct cash tip. It never changes fees, payout or the restaurant balance.
  const cashTip=int(d.cashTip??0,0,100000)
  if(cashTip)o.cashTip=cashTip
  const rules=(o.org||o.fleet)?(await get('fleetOrgs',o.org||o.fleet))?.rules:null
  if(rules?.radius)check(p.location&&km(p.location,o.to)*1000<=rules.radius,'Too far from drop-off')
  const photo=typeof d.photo==='string'&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]{100,700000}$/.test(d.photo)?d.photo:null
  check(photo||d.photo===undefined,'Invalid photo')
  check(photo||!rules?.photo,'Photo required')
  // Recipient signature drawn on the courier's screen (small PNG).
  const signature=typeof d.signature==='string'&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]{100,200000}$/.test(d.signature)?d.signature:null
  check(signature||d.signature===undefined,'Invalid signature')
  check(signature||!rules?.signature,'Signature required')
  o.cash=o.payment==='cash'?o.price:0;o.status='delivered';o.delivered=now;o.proof=photo?'PIN+photo':'PIN';delete o.pin
  if(signature)o.signed=true
  if(photo||signature)put('dispatchProofs',id,{order:id,org:o.org,owner:o.owner,courier:uid,image:photo,signature,at:now,location:p.location||null})
  save({load:Math.max(0,p.load-1)})
  if(o.org&&p.payTemplate){
   const t=((await get('fleetOrgs',o.org))?.payTemplates||[]).find(x=>x.id===p.payTemplate)
   if(t){o.pay=templatePay(t,o.price,o.meters);o.payTemplate=t.name}
  }
  put('dispatchLedger',id,{order:id,org:o.org,fleet:o.fleet||null,courier:uid,fee:o.price,platform:o.platform,pay:o.pay,cash:o.cash,food:o.foodCash||0,cashTip,at:now})
 }else if(a==='collect'){
  check(manages&&o.status==='delivered'&&o.payment==='unpaid'&&!o.receipt)
  check(!o.pendingPayment,'paymentPending')
  o.receipt={by:uid,at:now,reference:str(d.reference,120),amount:o.price}
  put('dispatchReceipts',id,{org,order:id,business:o.owner,...o.receipt})
 }else if(a==='rate'){
  check(owner&&o.status==='delivered'&&!o.rating);o.rating=int(d.rating,1,5)
  const c=await get(P,o.courier)
  if(c)put(P,o.courier,{...c,rateSum:(c.rateSum||0)+o.rating,rateCount:(c.rateCount||0)+1})
 }
 else if(a==='recordTransfer'||a==='reviewTransfer'){
  // Evidence of an external cash handoff only. Never move funds or change courier earnings.
  check(!user.staff&&!user.pos&&o.status==='delivered'&&o.foodCash>0&&o.settled?.merchantCash===o.foodCash)
  const previous=o.remittance
  check(d.revision===(previous?.revision||0)&&d.amount===o.foodCash,'Refresh quote')
  const revision=d.revision+1
  if(a==='recordTransfer'){
   check((manages||user.admin&&!o.org&&o.channel==='market')&&!owner)
   check(!previous||previous.state==='disputed')
   const reference=str(d.reference,64)
   check(!/[\r\n\t]/.test(reference),'Invalid text')
   o.remittance={revision,state:'sent',reference,at:now,amount:o.foodCash}
  }else{
   check(owner&&p.role==='business'&&previous?.state==='sent')
   const state=one(d.state,['received','disputed'])
   o.remittance={...previous,revision,state,reviewed:now}
   if(state==='disputed')o.remittance.reason=one(d.reason,['notReceived','amountMismatch','incorrectReference'])
  }
  put('dispatchRemittances',uuid(),{order:id,org:o.org,owner:o.owner,actor:uid,...o.remittance})
 }else if(a==='settle'){
  check((manages||(!o.org&&user.admin))&&o.status==='delivered'&&!o.settled)
  // Signed net from the courier's perspective. Restaurant money is never delivery revenue.
  const merchantCash=o.foodCash||0
  o.settled={at:now,by:uid,reference:str(d.reference),net:o.pay-o.cash-merchantCash,merchantCash}
  put('dispatchSettlements',id,{...o.settled,order:id,org:o.org,fleet:o.fleet||null,courier:o.courier})
 }else throw new Invalid('Unknown action')
 if(o.kitchenTicket&&['cancel','deliver'].includes(a)){
  const ticket=await get('pickupOrders',o.kitchenTicket)
  check(ticket?.delivery===id&&ticket.state==='dispatched')
  if(a==='deliver'&&ticket.wallet){
   const count=(await get('pickupStamps',ticket.wallet))?.count||0
   put('pickupStamps',ticket.wallet,{count:count+1})
  }
  put('pickupOrders',o.kitchenTicket,{...ticket,delivery:a==='deliver'?id:null,state:a==='deliver'?'collected':'ready',updated:now})
 }
 event(o,a);put(O,id,o);return {}
}
module.exports={execute,Invalid,score,route,km,deliveryDeadline}
