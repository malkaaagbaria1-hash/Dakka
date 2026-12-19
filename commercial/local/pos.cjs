'use strict'
// Dakka POS / ordering-channel connector.
// Inbound: POST /pos/<connectionId>  with header  X-Dakka-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>
// Outbound: order status changes are POSTed (signed the same way) to the connection's callback URL, with retries.
// Vendor adapters translate vendor payloads to the Dakka order format; vendors without public/partner docs are marked.
const crypto=require('node:crypto')
const PROVIDERS={
 webhook:{live:true,label:'Dakka API / Webhook'},
 mapped:{live:true,label:'Custom JSON (field mapping)'},
 simulator:{live:false,simulated:true,label:'POS simulator'},
 tabit:{live:false,partner:true,label:'Tabit',note:'Partner access required (integration request at tabit.cloud)'},
 beecomm:{live:false,partner:true,label:'BeeComm',note:'Partner API credentials required'},
 caspit:{live:false,invoicing:true,label:'Caspit',note:'Accounting/invoicing API (not an order source) - used for invoices'},
 restigo:{live:false,backoffice:true,label:'Restigo',note:'Back-office ERP (not an order source)'}
}
const STATUS={open:'received',assigned:'courier_assigned',picked:'picked_up',delivered:'delivered',cancelled:'cancelled'}

// Field mapping for any POS / ordering channel that sends its own JSON (e.g. Tabit once its schema is provided).
// Values are dot paths into the incoming JSON, e.g. "order.customer.phone" or "items.0.name".
const MAP_FIELDS=['externalId','addressText','lat','lon','addressNotes','customerName','customerPhone','notes','total','totalAgorot','items','itemName','itemQty','payment','cashValue','prepMinutes','type','cancelValue']
function cleanMapping(m){
 if(typeof m==='string'){try{m=JSON.parse(m)}catch{throw Error('Field mapping must be JSON')}}
 if(!m||typeof m!=='object'||Array.isArray(m))throw Error('Field mapping must be JSON')
 const out={}
 for(const [k,v] of Object.entries(m)){
  if(!MAP_FIELDS.includes(k))throw Error('Unknown mapping field: '+String(k).slice(0,30))
  if(typeof v!=='string'||!/^[\w.\-]{1,80}$/.test(v))throw Error('Invalid mapping path for '+k)
  out[k]=v
 }
 if(!out.externalId||!out.addressText)throw Error('Mapping needs externalId and addressText')
 return out
}
const pick=(o,path)=>path?String(path).split('.').reduce((x,k)=>x==null||typeof x!=='object'||!Object.hasOwn(x,k)?undefined:x[k],o):undefined
function mapPayload(m,b){
 const items=pick(b,m.items)
 const out={externalId:pick(b,m.externalId),address:{text:pick(b,m.addressText),lat:pick(b,m.lat),lon:pick(b,m.lon),notes:pick(b,m.addressNotes)},
  customer:{name:pick(b,m.customerName),phone:pick(b,m.customerPhone)},notes:pick(b,m.notes),total:pick(b,m.total),totalAgorot:pick(b,m.totalAgorot),
  items:Array.isArray(items)?items.map(i=>({name:pick(i,m.itemName||'name'),qty:pick(i,m.itemQty||'qty')})):undefined,
  payment:m.payment&&String(pick(b,m.payment))===String(m.cashValue||'cash')?'cash':'unpaid',prepMinutes:m.prepMinutes?Number(pick(b,m.prepMinutes)):undefined}
 if(m.type&&String(pick(b,m.type))===String(m.cancelValue||'cancel'))out.type='cancel'
 for(const k of ['externalId','total','totalAgorot'])if(out[k]!=null&&typeof out[k]!=='object')out[k]=k==='externalId'?String(out[k]):out[k]
 return out
}
function pos({store,geocode=null,fetchImpl=fetch,log=console.warn,callbackOrigins=[],testCallback=false}){
 const {db,run}=store
 db.exec(`CREATE TABLE IF NOT EXISTS pos_connections(id TEXT PRIMARY KEY,owner TEXT NOT NULL,provider TEXT NOT NULL,name TEXT NOT NULL,
   branch TEXT,zone TEXT,callback TEXT,secret TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created INTEGER,lastSeen INTEGER);
  CREATE TABLE IF NOT EXISTS pos_events(id INTEGER PRIMARY KEY AUTOINCREMENT,connection TEXT,owner TEXT,at INTEGER,kind TEXT,ok INTEGER,externalId TEXT,message TEXT);
  CREATE INDEX IF NOT EXISTS pos_events_owner ON pos_events(owner,at);
  CREATE TABLE IF NOT EXISTS pos_orders(orderId TEXT PRIMARY KEY,connection TEXT NOT NULL,externalId TEXT NOT NULL,status TEXT,UNIQUE(connection,externalId));
  CREATE TABLE IF NOT EXISTS pos_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT,connection TEXT,orderId TEXT,body TEXT,attempts INTEGER DEFAULT 0,next INTEGER,done INTEGER DEFAULT 0);
  CREATE INDEX IF NOT EXISTS pos_pending_order ON pos_outbox(connection,orderId,id) WHERE done=0;
  CREATE INDEX IF NOT EXISTS pos_pending_due ON pos_outbox(next,id) WHERE done=0`)
 for(const col of ['mapping TEXT','maxPrice INTEGER'])try{db.exec('ALTER TABLE pos_connections ADD COLUMN '+col)}catch{}
 // Keep the full callback path and query private, and bind retries to the
 // destination approved at intake. Legacy orders retain the pre-edit endpoint.
 const destination=url=>crypto.createHash('sha256').update(url).digest('hex')
 // A separate table preserves compatibility with the previous four-value INSERT.
 db.exec('CREATE TABLE IF NOT EXISTS pos_destinations(orderId TEXT PRIMARY KEY,destination TEXT NOT NULL)')
 const q={
  conn:db.prepare('SELECT * FROM pos_connections WHERE id=?'),
  mine:db.prepare('SELECT id,provider,name,branch,zone,callback,active,created,lastSeen,mapping,maxPrice FROM pos_connections WHERE owner=? ORDER BY created'),
  extra:db.prepare('UPDATE pos_connections SET mapping=?,maxPrice=? WHERE id=?'),
  add:db.prepare('INSERT INTO pos_connections(id,owner,provider,name,branch,zone,callback,secret,active,created) VALUES(?,?,?,?,?,?,?,?,1,?)'),
  update:db.prepare('UPDATE pos_connections SET name=?,branch=?,zone=?,callback=?,active=? WHERE id=? AND owner=?'),
  rotate:db.prepare('UPDATE pos_connections SET secret=? WHERE id=? AND owner=?'),
  remove:db.prepare('DELETE FROM pos_connections WHERE id=? AND owner=?'),
  seen:db.prepare('UPDATE pos_connections SET lastSeen=? WHERE id=?'),
  event:db.prepare('INSERT INTO pos_events(connection,owner,at,kind,ok,externalId,message) VALUES(?,?,?,?,?,?,?)'),
  events:db.prepare('SELECT connection,at,kind,ok,externalId,message FROM pos_events WHERE owner=? ORDER BY id DESC LIMIT 80'),
  order:db.prepare('SELECT p.*,d.destination FROM pos_orders p LEFT JOIN pos_destinations d USING(orderId) WHERE p.orderId=?'),
  byExternal:db.prepare('SELECT * FROM pos_orders WHERE connection=? AND externalId=?'),
  link:db.prepare('INSERT OR IGNORE INTO pos_orders VALUES(?,?,?,?)'),
  pin:db.prepare('INSERT OR IGNORE INTO pos_destinations(orderId,destination) VALUES(?,?)'),
  pinLegacy:db.prepare('INSERT OR IGNORE INTO pos_destinations(orderId,destination) SELECT orderId,? FROM pos_orders WHERE connection=?'),
  resume:db.prepare('UPDATE pos_outbox SET next=0 WHERE connection=? AND done=0 AND orderId IN (SELECT orderId FROM pos_orders JOIN pos_destinations USING(orderId) WHERE connection=? AND destination=?)'),
  setStatus:db.prepare('UPDATE pos_orders SET status=? WHERE orderId=?'),
  enqueue:db.prepare('INSERT INTO pos_outbox(connection,orderId,body,next) VALUES(?,?,?,?)'),
  // A retried event cannot overtake the previous status for the same delivery.
  due:db.prepare(`SELECT o.* FROM pos_outbox o WHERE o.done=0 AND o.next<=?
    AND NOT EXISTS (SELECT 1 FROM pos_outbox prior WHERE prior.done=0 AND prior.connection=o.connection AND prior.orderId=o.orderId AND prior.id<o.id)
    ORDER BY o.next,o.id LIMIT 20`),
  restricted:db.prepare("SELECT 1 FROM docs WHERE k=? AND c IN ('blocked','pending')"),
  retry:db.prepare('UPDATE pos_outbox SET attempts=?,next=?,done=? WHERE id=?'),
  profile:db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?"),
  branch:db.prepare("SELECT v FROM docs WHERE c='dispatchBranches' AND k=?"),
  putProfile:db.prepare("UPDATE docs SET v=? WHERE c='fleetProfiles' AND k=?")
 }
 const orderDoc=db.prepare("SELECT v FROM docs WHERE c='dispatchOrders' AND k=?")
 const event=(c,kind,ok,externalId,message)=>q.event.run(c.id,c.owner,Date.now(),kind,ok?1:0,externalId||null,String(message||'').slice(0,300))
 const signature=(secret,body,t=Math.floor(Date.now()/1000))=>'t='+t+',v1='+crypto.createHmac('sha256',secret).update(t+'.'+body).digest('hex')
 function verify(secret,body,header,now=Date.now()){
  const m=/^t=(\d+),v1=([0-9a-f]{64})$/.exec(header||'')
  if(!m||Math.abs(now/1000-Number(m[1]))>300)return false
  const want=Buffer.from(signature(secret,body,m[1]).split('v1=')[1],'hex')
  return crypto.timingSafeEqual(want,Buffer.from(m[2],'hex'))
 }
 const profile=uid=>JSON.parse(q.profile.get(uid)?.v||'null')
 const enabled=c=>c.active&&!q.restricted.get(c.owner)&&profile(c.owner)?.role==='business'
 const text=(x,n)=>typeof x==='string'&&x.trim()?x.trim().slice(0,n):''
 const origins=new Set(callbackOrigins.map(s=>s.trim()).filter(Boolean))
 function isCallback(value){
  if(!value)return true
  if(testCallback&&value==='http://127.0.0.1:4312/cb')return true
  try{
   const u=new URL(value)
   return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&origins.has(u.origin)
  }catch{return false}
 }

 // ---- Management (called for an authenticated restaurant user) ----
 function owned(user,id){const c=q.conn.get(String(id||''));if(!c||c.owner!==user.uid)throw Error('Denied');return c}
 function requireBusiness(user){const p=profile(user.uid);if(p?.role!=='business')throw Error('Denied');return p}
 function list(user){
  requireBusiness(user)
  const p=profile(user.uid)
  return {providers:PROVIDERS,independent:!p.org,mappingFields:MAP_FIELDS,connections:q.mine.all(user.uid),events:q.events.all(user.uid)}
 }
 function save(user,d){
  const p=requireBusiness(user)
  // Independent restaurants (open market) may connect too: orders go to the market, auto-approved up to maxPrice.
  const maxPrice=p.org?null:Number.isSafeInteger(Number(d.maxPrice))&&d.maxPrice>=500&&d.maxPrice<=50000?Number(d.maxPrice):5000
  const mapping=d.provider==='mapped'||d.mapping?cleanMapping(d.mapping):null
  const name=text(d.name,60)||'POS',zone=text(d.zone,45).toLowerCase(),callback=text(d.callback,300)
  if(!isCallback(callback))throw Error('Use an approved HTTPS callback origin')
  const branch=text(d.branch,128)||null
  if(!branch)throw Error('Choose a branch')
  if(JSON.parse(q.branch.get(branch)?.v||'null')?.owner!==user.uid)throw Error('Denied')
  if(d.id){
   const c=owned(user,d.id)
   if(c.callback!==callback)q.pinLegacy.run(destination(c.callback||''),c.id)
   q.update.run(name,branch,zone,callback,d.active===false?0:1,c.id,user.uid)
   if(c.callback!==callback&&callback)q.resume.run(c.id,c.id,destination(callback))
   q.extra.run(c.provider==='mapped'&&mapping?JSON.stringify(mapping):c.mapping,maxPrice,c.id)
   event(c,'config',true,null,'updated');return {id:c.id}
  }
  const provider=String(d.provider||'')
  if(!Object.hasOwn(PROVIDERS,provider))throw Error('Invalid selection')
  const id='pos_'+crypto.randomBytes(12).toString('hex'),secret=crypto.randomBytes(32).toString('hex')
  if(provider==='mapped'&&!mapping)throw Error('Field mapping required')
  q.add.run(id,user.uid,provider,name,branch,zone,callback,secret,Date.now())
  q.extra.run(provider==='mapped'?JSON.stringify(mapping):null,maxPrice,id)
  // The restaurant opted in to POS intake; mark it on its profile (the delivery company still controls pricing/dispatch).
  if(!p.settings?.pos||p.settings.pos==='none'){p.settings={...(p.settings||{}),pos:'dakka-connector'};q.putProfile.run(JSON.stringify(p),user.uid)}
  event({id,owner:user.uid},'config',true,null,'created '+provider)
  return {id,secret}
 }
 function rotate(user,d){const c=owned(user,d.id),secret=crypto.randomBytes(32).toString('hex');q.rotate.run(secret,c.id,user.uid);event(c,'config',true,null,'secret rotated');return {id:c.id,secret}}
 function remove(user,d){const c=owned(user,d.id);q.remove.run(c.id,user.uid);return {}}

 // ---- Inbound orders ----
 function adapt(c,b){
  if(c.provider==='webhook'||c.provider==='simulator')return b
  if(c.provider==='mapped')return mapPayload(JSON.parse(c.mapping||'{}'),b)
  const info=PROVIDERS[c.provider]
  throw Error(info.note||'Provider adapter not available')
 }
 async function intake(c,payload){
  if(!enabled(c))throw Object.assign(Error('Connection disabled'),{status:409})
  const o=adapt(c,payload)
  const externalId=text(o.externalId,121)
  if(externalId.length>120)throw Object.assign(Error('externalId too long'),{status:422})
  if(!externalId)throw Object.assign(Error('externalId required'),{status:422})
  const prior=q.byExternal.get(c.id,externalId)
  if(prior){event(c,'order',true,externalId,'duplicate ignored');return {status:200,body:{id:prior.orderId,duplicate:true}}}
  const addr=o.address||{}
  let to=[Number(addr.lat),Number(addr.lon)]
  let dropoff=text(addr.text,180)
  if(!dropoff)throw Object.assign(Error('address.text required'),{status:422})
  if(!to.every(Number.isFinite)){
   if(!geocode)throw Object.assign(Error('Missing address.lat/lon (address search needs Apple Maps keys)'),{status:422})
   const hit=await geocode(dropoff)
   if(!hit)throw Object.assign(Error('Address not found'),{status:422})
   to=[hit.lat,hit.lon]
  }
  const p=profile(c.owner)
  const items=Array.isArray(o.items)?o.items.slice(0,40).map(i=>(Number(i.qty)>1?i.qty+'× ':'')+text(i.name,40)).filter(Boolean):[]
  const total=Number.isFinite(Number(o.totalAgorot))?Number(o.totalAgorot):Number.isFinite(Number(o.total))?Math.round(Number(o.total)*100):null
  const notes=[text(o.notes,200),text(addr.notes,120),items.length?items.join(', '):'',total!==null?'₪'+(total/100).toFixed(2):'',text(o.customer?.name,60)].filter(Boolean).join(' · ').slice(0,400)
  const phone=text(o.customer?.phone,24)
  const prep=Number.isSafeInteger(o.prepMinutes)&&o.prepMinutes>=0&&o.prepMinutes<=180?o.prepMinutes:undefined
  const user={uid:c.owner,verified:true,pos:true}
  const branch=c.branch?JSON.parse(q.branch.get(c.branch)?.v||'null'):null
  if(!branch?.active||branch.owner!==c.owner)throw Object.assign(Error('Branch inactive'),{status:409})
  // Geocoding and routing yield control. Never approve using a stale merchant policy.
  const guard=()=>{
   const live=q.conn.get(c.id)
   const current=JSON.parse(q.branch.get(c.branch)?.v||'null')
   if(!live||!enabled(live)||['owner','provider','secret','zone','branch','mapping','maxPrice','callback'].some(k=>live[k]!==c[k])||
      profile(c.owner)?.org!==p?.org||!current?.active||current.owner!==c.owner||
      ['zone','address','name','from'].some(k=>JSON.stringify(current[k])!==JSON.stringify(branch[k])))
    throw Object.assign(Error('POS configuration changed. Review before retrying.'),{status:409})
  }
  const market=!p?.org
  const data=market?{channel:'market',externalId,from:branch.from,pickup:branch.address||branch.name,to,dropoff,zone:branch.zone||c.zone,vehicle:'any',payment:o.payment==='cash'?'cash':'unpaid',phone,item:items[0]?.slice(0,80)||'',notes,prep}
   :{channel:'fleet',externalId,branch:c.branch,to,dropoff,zone:branch.zone||c.zone,vehicle:'any',payment:o.payment==='cash'?'cash':'unpaid',phone,item:items[0]?.slice(0,80)||'',notes,prep}
  for(const k of Object.keys(data))if(data[k]===undefined||data[k]==='')delete data[k]
  const quote=await run(user,{action:'quote',...data},undefined,undefined,guard)
  if(market&&quote.price>(c.maxPrice||5000))throw Object.assign(Error('Delivery price ₪'+(quote.price/100).toFixed(2)+' is above the auto-approve limit ₪'+((c.maxPrice||5000)/100).toFixed(2)),{status:409})
  const done=quote.confirmed?{id:quote.id}:await run(user,{action:'confirm',id:quote.id,externalId,...(market?{consent:true}:{})},undefined,undefined,guard)
  q.link.run(done.id,c.id,externalId,null)
  q.pin.run(done.id,destination(c.callback||''))
  push(done.id,JSON.parse(orderDoc.get(done.id)?.v||'null'))
  q.seen.run(Date.now(),c.id)
  event(c,'order',true,externalId,'accepted · ₪'+(quote.price/100).toFixed(2)+' delivery')
  return {status:201,body:{id:done.id,deliveryPrice:quote.price,eta:quote.eta}}
 }
 async function inbound(id,raw,headers){
  const c=q.conn.get(String(id||''))
  if(!c)return {status:404,body:{error:'Unknown connection'}}
  if(!verify(c.secret,raw,headers['x-dakka-signature'])){event(c,'auth',false,null,'bad signature');return {status:401,body:{error:'Bad signature'}}}
  if(!enabled(c))return {status:409,body:{error:'Connection disabled'}}
  if(!PROVIDERS[c.provider]?.live&&c.provider!=='simulator')return {status:409,body:{error:'Provider approval required'}}
  let payload
  try{payload=JSON.parse(raw)}catch{event(c,'order',false,null,'invalid JSON');return {status:400,body:{error:'Invalid JSON'}}}
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return {status:422,body:{error:'Order object required'}}
  if(c.provider==='mapped'){const mp=mapPayload(JSON.parse(c.mapping||'{}'),payload);if(mp.type==='cancel')payload={type:'cancel',externalId:mp.externalId}}
  // Same endpoint, other operations: {"type":"cancel"|"status","externalId":"..."}
  if(payload?.type==='cancel'||payload?.type==='status'){
   const id=text(payload.externalId,121)
   if(!id||id.length>120)return {status:422,body:{error:'Invalid externalId'}}
   const link=q.byExternal.get(c.id,text(payload.externalId,120))
   if(!link){event(c,payload.type,false,payload.externalId,'unknown order');return {status:404,body:{error:'Unknown order'}}}
   if(payload.type==='status'){const o=JSON.parse(orderDoc.get(link.orderId)?.v||'null');return {status:200,body:{id:link.orderId,status:STATUS[o?.status]||'unknown',eta:o?.eta??null}}}
   if(link.status==='cancelled')return {status:200,body:{id:link.orderId,status:'cancelled',duplicate:true}}
   try{await run({uid:c.owner,verified:true},{action:'cancel',id:link.orderId});event(c,'cancel',true,payload.externalId,'cancelled');return {status:200,body:{id:link.orderId,status:'cancelled'}}}
   catch(e){event(c,'cancel',false,payload.externalId,e.message==='Denied'?'too late to cancel (courier already on it)':e.message);return {status:409,body:{error:'Cannot cancel at this stage'}}}
  }
  try{return await intake(c,payload)}
  catch(e){
   event(c,'order',false,text(payload?.externalId,120),e.message)
   return {status:e.status||422,body:{error:e.message}}
  }
 }

 // ---- Test + simulator (simulator traffic goes through the same signed inbound path) ----
 async function test(user,d){
  const c=owned(user,d.id)
  if(c.provider==='simulator'){event(c,'test',true,null,'simulator ready');return {ok:true,simulated:true}}
  if(PROVIDERS[c.provider].partner||PROVIDERS[c.provider].backoffice||PROVIDERS[c.provider].invoicing){event(c,'test',false,null,PROVIDERS[c.provider].note);return {ok:false,message:PROVIDERS[c.provider].note}}
  if(!c.callback){event(c,'test',true,null,'inbound ready · no callback URL');return {ok:true,inboundOnly:true}}
  const body=JSON.stringify({type:'ping',connection:c.id,at:Date.now()})
  try{
   if(!isCallback(c.callback))throw Error('Unapproved callback origin')
   const r=await fetchImpl(c.callback,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Dakka-Signature':signature(c.secret,body)},body,signal:AbortSignal.timeout(8000)})
   event(c,'test',r.ok,null,'callback HTTP '+r.status);return {ok:r.ok,status:r.status}
  }catch(e){event(c,'test',false,null,'callback unreachable: '+e.message);return {ok:false,message:e.message}}
 }
 const streets=['Ahuza 120','HaPalmach 8','Weizmann 40','Borochov 15','Ostrovsky 30','HaBanim 4']
 async function simulate(user,d){
  const c=owned(user,d.id)
  if(c.provider!=='simulator')throw Error('Denied')
  const n=crypto.randomInt(0,streets.length)
  const body=JSON.stringify({externalId:'SIM-'+Date.now().toString(36).toUpperCase(),customer:{name:'Test customer',phone:'+972500000000'},
   address:{text:streets[n]+', Ra’anana',lat:32.176+crypto.randomInt(0,250)/10000,lon:34.862+crypto.randomInt(0,300)/10000},
   items:[{name:'Falafel pita',qty:2,price:22},{name:'Lemonade',qty:1,price:12}],total:56,prepMinutes:12,payment:d.cash?'cash':'paid',notes:'Simulated POS order'})
  const r=await inbound(c.id,body,{'x-dakka-signature':signature(c.secret,body)})
  if(r.status>=400)throw Error(r.body.error)
  return r.body
 }

 // ---- Outbound status sync ----
 function push(k,x){
  const link=q.order.get(k)
  if(!link||!x||link.status===STATUS[x.status])return
  q.setStatus.run(STATUS[x.status],k)
  const conn=q.conn.get(link.connection)
  if(!conn)return
  const body=JSON.stringify({type:'status',externalId:link.externalId,orderId:k,status:STATUS[x.status],eta:x.eta,at:Date.now()})
  if(conn.provider==='simulator'){event(conn,'status',true,link.externalId,'→ '+STATUS[x.status]+' (simulated POS)');return}
  if(link.destination?link.destination!==destination(''):conn.callback)q.enqueue.run(conn.id,k,body,Date.now())
 }
 store.subscribe(writes=>{for(const {c,k,x} of writes)if(c==='dispatchOrders')push(k,x)})
 let busy=false
 async function flush(){
  if(busy)return;busy=true
  try{
   for(const row of q.due.all(Date.now())){
    const c=q.conn.get(row.connection)
    if(!c){q.retry.run(row.attempts,0,1,row.id);continue}
    const link=q.order.get(row.orderId)
    if(!c.callback||!link||link.connection!==c.id||link.destination&&link.destination!==destination(c.callback)){
     q.retry.run(row.attempts,Date.now()+3600000,0,row.id)
     event(c,'status',false,null,'Status held until the original callback is restored')
     continue
    }
    if(!enabled(c)){q.retry.run(row.attempts,Date.now()+60000,0,row.id);continue}
    if(!isCallback(c.callback)){
     q.retry.run(row.attempts,Date.now()+3600000,0,row.id)
     event(c,'status',false,null,'Waiting for callback origin approval')
     continue
    }
    const status=JSON.parse(row.body).status
    try{
     const r=await fetchImpl(c.callback,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Dakka-Signature':signature(c.secret,row.body)},body:row.body,signal:AbortSignal.timeout(8000)})
     if(!r.ok)throw Error('HTTP '+r.status)
     q.retry.run(row.attempts+1,0,1,row.id);event(c,'status',true,null,'→ '+status)
    }catch(e){
     const attempts=row.attempts+1,give=attempts>=8
     q.retry.run(attempts,Date.now()+Math.min(3600000,10000*2**attempts),give?1:0,row.id)
     event(c,'status',false,null,(give?'gave up: ':'retry '+attempts+': ')+e.message)
    }
   }
  }finally{busy=false}
 }
 const timer=setInterval(()=>flush().catch(e=>log('POS outbox',e.message)),5000);timer.unref()
 return {list,save,rotate,remove,inbound,test,simulate,flush,signature,verify,PROVIDERS}
}
module.exports=pos
module.exports.mapPayload=mapPayload
module.exports.cleanMapping=cleanMapping
