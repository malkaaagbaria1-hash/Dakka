'use strict'
// Presentation (default, in-memory sample data) or pilot (--pilot: persistent data, real accounts, real GPS).
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const crypto=require('node:crypto')
const {Invalid}=require('../functions/operations')
const pilot=process.argv.includes('--pilot')
const dataDir=path.resolve(process.env.DAKKA_DATA_DIR||path.resolve(__dirname,'../data'))
if(pilot)fs.mkdirSync(dataDir,{recursive:true})
const apple=require('./apple.cjs')
let appleConfig=null
if(pilot)try{appleConfig=apple.loadConfig()}catch(e){console.warn('Apple Maps config:',e.message)}
const appleServer=appleConfig?apple.server(appleConfig):null
// Real road distance/ETA from Apple when keys are configured; straight-line fallback if Apple is unreachable.
const router=appleServer?async r=>{try{return await appleServer.directions(r.from,r.to,r.vehicle)}catch{console.warn('Apple directions unavailable, using direct distance');return null}}:null
const store=require('./store.cjs')(pilot?path.join(dataDir,'dakka.sqlite'):':memory:',router)
const {db,run}=store
if(pilot)db.exec('PRAGMA journal_mode=WAL')
const hub=require('./changes.cjs')(store)
const port=Number(process.env.PORT||4188)
const room=crypto.randomBytes(18).toString('base64url')
const loopback='127.0.0.1'
const localDir=path.resolve(__dirname,'../operations')
// Public HTTPS address (e.g. https://pilot.example.co.il behind a tunnel/reverse proxy). Needed for phone GPS, PWA install and POS webhooks.
// One or more HTTPS addresses (comma separated). The first is the primary one; others (e.g. the temporary sslip.io link) keep working.
const publicOrigins=String(process.env.DAKKA_PUBLIC_ORIGIN||'').split(',').map(x=>x.trim().replace(/\/$/,'')).filter(Boolean)
const publicOrigin=publicOrigins[0]||''
const publicHosts=new Map(publicOrigins.map(o=>[new URL(o).host,o]))
const notifier=require('./notify.cjs').notify({store,dataDir:pilot?dataDir:null,allowLocal:!pilot,
 ...(!pilot?{secrets:path.join(__dirname,'sample-no-credentials')}:{}),subject:process.env.DAKKA_PUSH_CONTACT||'mailto:support@dakka.co.il'})
// Grow card payments (optional; enabled when secrets/grow.json exists)
const growLib=require('./grow.cjs')
let growPay=null
if(pilot)try{const c=growLib.loadConfig();if(c)growPay=growLib.grow(c)}catch{console.warn('Invalid Grow configuration')}
db.exec('CREATE TABLE IF NOT EXISTS grow_payments(key TEXT PRIMARY KEY, orderId TEXT, processId TEXT, processToken TEXT, amount INTEGER, state TEXT, at INTEGER, reference TEXT)')
// The transaction token is required by Grow for refunds. Added in place for databases created before refunds.
if(!db.prepare("SELECT 1 FROM pragma_table_info('grow_payments') WHERE name='token'").get())db.exec('ALTER TABLE grow_payments ADD COLUMN token TEXT')
if(!db.prepare("SELECT 1 FROM pragma_table_info('grow_payments') WHERE name='checkout'").get())db.exec('ALTER TABLE grow_payments ADD COLUMN checkout TEXT')
const pendingPages=new Map(),pendingNotifications=new Map()
function singlePayment(map,key,fn){
 if(!map.has(key))map.set(key,Promise.resolve().then(fn).finally(()=>map.delete(key)))
 return map.get(key)
}
async function growNotify(raw,type){
 const n=growLib.parseNotify(raw,type)
 const row=db.prepare('SELECT * FROM grow_payments WHERE processId=?').get(String(n.processId||''))
 if(!row||n.cField1&&n.cField1!==row.key)return {status:200,body:{ok:false}}
 if(['captured','refunding','refunded','refund-review'].includes(row.state))return {status:200,body:{ok:true,duplicate:true}}
 return singlePayment(pendingNotifications,row.key,async()=>{
 const v=await growPay.verify(row.processId,row.processToken) // ask Grow directly; the notification itself is not trusted
 if(!v.paid||v.sum!==row.amount){db.prepare('UPDATE grow_payments SET state=? WHERE key=?').run(v.paid?'sum-mismatch':'unpaid',row.key);return {status:200,body:{ok:false}}}
 await run({uid:'grow',verified:true,provider:true},{action:'captured',id:row.orderId,key:row.key,method:'card',amount:row.amount,reference:'grow:'+v.transactionId})
 db.prepare('UPDATE grow_payments SET state=?,reference=?,token=?,checkout=NULL WHERE key=?').run('captured',v.transactionId,v.transactionToken||null,row.key)
 growPay.approve({...v.raw,processId:row.processId,processToken:row.processToken}).catch(()=>console.warn('Grow approval requires reconciliation'))
 return {status:200,body:{ok:true}}
 })
}
// Staff accounts: a contractor's dispatchers and a restaurant's cashiers act on behalf of the owner (principal),
// limited to an explicit list of actions. Every change they make is logged in staff_log.
db.exec(`CREATE TABLE IF NOT EXISTS staff(uid TEXT PRIMARY KEY, principal TEXT NOT NULL, role TEXT NOT NULL, name TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS staff_principal ON staff(principal);
CREATE TABLE IF NOT EXISTS staff_invites(code TEXT PRIMARY KEY, principal TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS staff_log(at INTEGER, staff TEXT, principal TEXT, action TEXT, target TEXT);
CREATE TABLE IF NOT EXISTS signups(uid TEXT PRIMARY KEY, at INTEGER, data TEXT);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, at INTEGER, data TEXT);
CREATE TABLE IF NOT EXISTS lead_status(lead INTEGER PRIMARY KEY, state TEXT NOT NULL, revision INTEGER NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lead_history(lead INTEGER, state TEXT, actor TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS manager_invites(digest TEXT PRIMARY KEY, lead INTEGER, email TEXT NOT NULL, company TEXT NOT NULL, issuer TEXT NOT NULL, expires INTEGER NOT NULL, used TEXT, revoked INTEGER);
CREATE INDEX IF NOT EXISTS manager_invite_lead ON manager_invites(lead);
CREATE TABLE IF NOT EXISTS consents(uid TEXT, at INTEGER, version TEXT, documents TEXT)`)
function leadStatus(id,state,actor){
 const now=Date.now()
 db.prepare('INSERT INTO lead_status VALUES(?,?,1,?,?) ON CONFLICT(lead) DO UPDATE SET state=excluded.state,revision=revision+1,actor=excluded.actor,at=excluded.at').run(id,state,actor,now)
 db.prepare('INSERT INTO lead_history VALUES(?,?,?,?)').run(id,state,actor,now)
}
const LEGAL_VERSION='2026-12-17-draft-4'
const consent=(uid,docs)=>db.prepare('INSERT INTO consents VALUES(?,?,?,?)').run(uid,Date.now(),LEGAL_VERSION,docs)
// A scoped role is stored as one value so older releases deny it on rollback.
const inviteHandle=digest=>crypto.createHash('sha256').update('manage:'+digest).digest('hex')
function staffScope(row){
 if(!row?.role?.startsWith('zone:'))return row
 const [id,name]=JSON.parse(row.role.slice(5))
 return {...row,role:'zoneDispatcher',zone:{id,name}}
}
const STAFF={
 zoneDispatcher:{of:'manager',allow:['board','assign','release']},
 dispatcher:{of:'manager',allow:['board','chat','trackLink','mapSnapshot','quote','confirm','cancel','assign','auto','release','resolve','schedule','support','claim','workload','proof']},
 cashier:{of:'business',allow:['board','chat','trackLink','mapSnapshot','quote','confirm','cancel','rate','support','kitchenStep','storeStatus','proof']}
}
const profileOf=uid=>JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(uid)?.v||'null')
const posHub=require('./pos.cjs')({store,geocode:appleServer?q=>appleServer.geocode(q):null,
 callbackOrigins:pilot?(process.env.DAKKA_POS_CALLBACK_ORIGINS||'').split(','):[],
 testCallback:!pilot&&process.env.DAKKA_LOOPBACK_TEST==='1'})
let telegramHook
if(pilot&&process.env.DAKKA_TELEGRAM_ENABLED==='1'){
 try{
  const file=path.join(process.env.DAKKA_SECRETS_DIR||path.join(__dirname,'secrets'),'telegram.json')
  const {secret,bindings}=JSON.parse(fs.readFileSync(file,'utf8'))
  telegramHook=require('./telegram.cjs')({db,pos:posHub,secret,bindings})
 }catch{console.warn('Telegram disabled due to invalid configuration')}
}
// Tracking links are signed; the secret persists in pilot mode so links survive restarts.
const secretFile=path.join(dataDir,'link-secret')
const linkSecret=pilot?(fs.existsSync(secretFile)?fs.readFileSync(secretFile,'utf8'):(fs.writeFileSync(secretFile,crypto.randomBytes(32).toString('hex')),fs.readFileSync(secretFile,'utf8'))):crypto.randomBytes(32).toString('hex')
const {deliveryDeadline}=require('../functions/operations.js')
const trackingVersion=db.prepare("SELECT json_extract(v,'$.version') version FROM docs WHERE c='dispatchTracking' AND k=?")
function trackSig(id){
 const version=trackingVersion.get(id)?.version
 return crypto.createHmac('sha256',linkSecret).update('track:'+id+(version?':'+version:'')).digest('base64url').slice(0,22)
}
// Login throttling: 8 attempts / 10 minutes per address+email.
const attempts=new Map()
function throttled(key){
 const now=Date.now(),list=(attempts.get(key)||[]).filter(t=>now-t<600000)
 attempts.set(key,list)
 return list.length>=8
}
function hashPassword(password,salt){return crypto.scryptSync(password,salt,32).toString('hex')}
// Spaces copied from a message or added by a phone keyboard must not lock people out:
// try the password exactly as typed, then without leading/trailing spaces. New passwords are stored trimmed.
function passwordMatches(password,row){
 if(!row||typeof password!=='string')return false
 const same=p=>crypto.timingSafeEqual(Buffer.from(hashPassword(p,row.salt),'hex'),Buffer.from(row.password,'hex'))
 return same(password)||(password.trim()!==password&&same(password.trim()))
}
function passwordOK(p){return typeof p==='string'&&p.length>=10&&p.length<=128&&/[a-zA-Z]/.test(p)&&/\d/.test(p)}

const types={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',json:'application/json',svg:'image/svg+xml'}
let phoneURL='',sessions
const accounts=new Map()
function qr(text){
 const QR=require('./QRCode'),code=new QR(-1,require('./QRCode/QRErrorCorrectLevel').M)
 code.addData(text);code.make()
 const width=code.moduleCount+8
 let d=''
 code.modules.forEach((row,y)=>row.forEach((on,x)=>{if(on)d+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'}))
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+width+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+d+'"/></svg>'
}
async function handler(req,res){
 const viaPublic=publicHosts.has(req.headers.host)
 const host=req.socket.localAddress+':'+port,desktop=req.socket.localAddress===loopback&&!viaPublic
 const origin=viaPublic?publicHosts.get(req.headers.host):'http://'+host
 // Behind the HTTPS proxy (Caddy) the client address comes from X-Forwarded-For; it is set by the proxy, which listens on loopback only.
 const client=viaPublic&&req.socket.remoteAddress===loopback?String(req.headers['x-forwarded-for']||'').split(',').pop().trim()||loopback:req.socket.remoteAddress
 function send(value,status=200,type='application/json'){
  if(res.destroyed)return
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
   'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
   ...(viaPublic?{'Strict-Transport-Security':'max-age=31536000'}:{}),
   'Permissions-Policy':'geolocation=(self), camera=(), microphone=()',
   'Content-Security-Policy':"default-src 'self'; script-src 'self' https://*.apple-mapkit.com 'wasm-unsafe-eval'; img-src 'self' data: blob: https://*.apple-mapkit.com; style-src 'self' 'unsafe-inline'; connect-src 'self' https://*.apple-mapkit.com blob:; worker-src 'self' https://*.apple-mapkit.com blob:; frame-src https://*.apple-mapkit.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
  res.end(type==='application/json'?JSON.stringify(value):value)
 }
 async function readBody(limit=16000){
  let body='';req.setEncoding('utf8')
  for await(const part of req){body+=part;if(body.length>limit)throw Object.assign(Error('Too large'),{status:413})}
  return body
 }
 try{
  if(req.headers.host!==host&&!viaPublic)return send({},403)
  if(req.method==='GET'){
   const [route,query='']=req.url.split('?'),name=route.slice(1)||'index.html'
   if(desktop&&name==='join.json')return send({phoneURL})
   if(desktop&&phoneURL&&name==='join.svg')return send(qr(phoneURL),200,'image/svg+xml')
   if(name==='mode.js')return send("window.dakkaMode='"+(pilot?'pilot':'sample')+"'",200,'text/javascript')
   if(name==='healthz')return send({ok:true,mode:pilot?'pilot':'sample',apple:!!appleConfig,apns:notifier.channels.apns,fcm:notifier.channels.fcm})
   if(name==='push-key')return send({publicKey:notifier.publicKey})
   if(name==='mapkit-token'){
    if(!appleConfig)return send({configured:false})
    return send({token:apple.mapkitToken(appleConfig,origin)})
   }
   // Public menu item images (only images referenced by a published menu are shown on the ordering page).
   if(/^menu-img\/[0-9a-f]{24}$/.test(name)){
    const row=db.prepare(`SELECT i.v FROM docs i
      JOIN docs m ON m.c='pickupMenus' AND json_extract(m.v,'$.owner')=json_extract(i.v,'$.owner')
      JOIN docs b ON b.c='dispatchBranches' AND b.k=json_extract(m.v,'$.branch')
      WHERE i.c='menuImages' AND i.k=? AND json_extract(m.v,'$.published')=1
      AND coalesce(json_extract(m.v,'$.hidden'),0)=0
      AND json_extract(b.v,'$.active')=1 AND json_extract(b.v,'$.owner')=json_extract(i.v,'$.owner')
      AND NOT EXISTS (SELECT 1 FROM docs WHERE c IN ('blocked','pending') AND k=json_extract(i.v,'$.owner'))
      AND EXISTS (SELECT 1 FROM json_each(m.v,'$.items') WHERE json_extract(value,'$.img')=i.k)
      LIMIT 1`).get(name.slice(9))
    if(!row)return send({},404)
    const img=Buffer.from(JSON.parse(row.v).image.split(',')[1],'base64')
    res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Length':img.length})
    return res.end(img)
   }
   if(name==='track-data'){
    // Current clients keep the link out of the request URL. Legacy clients can still use t.
    const link=req.headers['x-dakka-track']??new URLSearchParams(query).get('t')
    const match=/^([\w-]{8,64})\.([\w-]{22})$/.exec(link||'')
    if(!match||!crypto.timingSafeEqual(Buffer.from(match[2]),Buffer.from(trackSig(match[1]))))return send({},404)
    const id=match[1]
    const o=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='dispatchOrders' AND k=?").get(id)?.v||'null')
    if(!o)return send({},404)
    // Only what a recipient needs: no names, phone numbers, PIN, prices or courier identity.
    const live=o.status==='picked'&&o.courier?JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(o.courier)?.v||'null'):null
    return send({status:o.status,created:o.created,picked:o.picked||null,delivered:o.delivered||null,eta:o.eta,deliverBy:deliveryDeadline(o),serverTime:Date.now(),
     scheduledFor:o.scheduledFor||null,courier:live?.location&&Date.now()-live.seen<300000?live.location:null})
   }
   if(!/^[a-zA-Z0-9_.-]+$/.test(name)||!fs.existsSync(path.join(localDir,name))||!fs.statSync(path.join(localDir,name)).isFile())return send({},404)
   return send(fs.readFileSync(path.join(localDir,name)),200,types[name.split('.').pop()])
  }
  // POS / ordering-channel webhooks: authenticated by per-connection HMAC signature, not by session.
  const posRoute=/^\/pos\/(pos_[0-9a-f]{24})$/.exec(req.url)
  if(req.method==='POST'&&req.url==='/telegram/orders'){
   if(!telegramHook)return send({},404)
   const r=await telegramHook(req.headers['x-telegram-bot-api-secret-token'],await readBody(16000))
   return send(r.body,r.status)
  }
  if(req.method==='POST'&&posRoute){
   const r=await posHub.inbound(posRoute[1],await readBody(64000),req.headers)
   return send(r.body,r.status)
  }
  if(req.method==='POST'&&req.url==='/pay/grow/notify'){
   if(!growPay)return send({},404)
   try{const r=await growNotify(await readBody(64000),req.headers['content-type']||'');return send(r.body,r.status)}
   catch(e){console.warn('Grow notify',e.message);return send({ok:false},200)}
  }
  const nativeGPS=pilot&&/^gps_[\w-]{43}$/.test(String(req.headers.authorization||''))&&!req.headers.origin
  if(req.method!=='POST'||req.url!=='/api'||req.headers.origin!==origin&&!nativeGPS)return send({},403)
  if(!pilot&&!desktop&&req.headers['x-room']!==room)return send({error:'scanAgain'},403)
  // Large API bodies: delivery proof photo/signature and menu item images (compressed, under ~500 KB).
  const big=req.headers['x-dakka-proof']==='1'
  const d=JSON.parse(await readBody(big?920000:16000)),a=d.action
  if(big&&!['deliver','menuImage'].includes(a))return send({error:'Too large'},413)
  // New passwords (sign-up, change) are stored without leading/trailing spaces; login keeps the exact-then-trimmed check.
  if(a!=='login'&&typeof d.password==='string')d.password=d.password.trim()
  if(pilot&&['viewMenu','pickupQuote','pickupOrder','pickupStatus','reportMenu'].includes(a)){
   if(a==='reportMenu'||a==='pickupOrder'||a==='pickupQuote'&&d.coupon){
    const limit=client+(a==='reportMenu'?'|menuReport':'|pickup')
    if(throttled(limit))return send({error:'Too many attempts'},429)
    attempts.get(limit).push(Date.now())
   }
   // Customer delivery address → coordinates on the server (Apple Maps), unless the browser sent its own location.
   if(d.mode==='delivery'&&!Array.isArray(d.to)&&typeof d.address==='string'&&d.address.trim()){
    if(!appleServer)return send({error:'Address not found'},422)
    const hit=await appleServer.geocode(d.address.slice(0,180)).catch(()=>null)
    if(!hit)return send({error:'Address not found'},422)
    d.to=[hit.lat,hit.lon]
   }
   return send(await run({uid:'guest',guest:true},d))
  }
  if(a==='mapSnapshot'){
   if(pilot||req.headers['x-room']!==room)return send({},403)
   const manager=accounts.get('manager@example.test')
   const board=await run({uid:manager.uid,verified:true},{action:'board'})
   const couriers=board.team.filter(c=>c.role==='courier'&&c.location).map(({id,name,location,available})=>({id,name,location,available}))
   const orders=board.orders.filter(o=>o.channel==='fleet'&&['open','assigned','picked'].includes(o.status))
    .map(({id,from,to,status,courier,meters,eta})=>({id,from,to,status,courier:courier||null,meters,eta}))
   return send({couriers,orders})
  }
  if(a==='login'){
   const email=String(d.email||'').trim().toLowerCase(),limit=client+'|'+email
   if(throttled(limit))return send({error:'Too many attempts'},429)
   const account=pilot?db.prepare('SELECT email,uid,salt,password FROM accounts WHERE email=?').get(email):accounts.get(email)
   const ok=pilot?passwordMatches(d.password,account)
    :!!account&&d.password==='Dakka-Show-24'
   if(!ok){attempts.get(limit).push(Date.now());return send({error:'Login'},401)}
   if(pilot&&db.prepare("SELECT 1 FROM staff s JOIN docs b ON b.c='blocked' AND b.k=s.principal WHERE s.uid=?").get(account.uid))return send({error:'Denied'},403)
   const token=sessions.issue(account)
   const previous=sessions.find(req.headers.authorization)
   if(token&&previous){sessions.revoke(previous.id);hub.remove(previous.id)}
   return token?send({token}):send({error:'Denied'},403)
  }
  if(a==='contactRequest'){
   // Public "contact us" form. Stored only on this server; listed with: node local/pilot-admin.cjs leads
   const key='lead|'+client
   if(throttled(key))return send({error:'Too many attempts'},429)
   const clean=(v,n)=>String(v??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').trim().slice(0,n)
   const lead={name:clean(d.name,80),phone:clean(d.phone,20),email:clean(d.email,120),company:clean(d.company,80),kind:['fleet','restaurant','courier','other'].includes(d.kind)?d.kind:'other',message:clean(d.message,1000)}
   if(lead.name.length<2||!/^[+\d][\d\s-]{7,18}$/.test(lead.phone)||lead.email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email))return send({error:'Invalid'},400)
   attempts.get(key).push(Date.now())
   db.exec('CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, at INTEGER, data TEXT)')
   db.prepare('INSERT INTO leads(at,data) VALUES(?,?)').run(Date.now(),JSON.stringify(lead))
   return send({ok:true})
  }
  if(a==='signupPublic'){
   // Self sign-up for independent restaurants/businesses and independent couriers (open market).
   // The account starts blocked as "pending" until a platform admin approves it in the admin panel.
   if(!pilot)return send({error:'Denied'},403)
   if(throttled(client+'|signup'))return send({error:'Too many attempts'},429)
   attempts.get(client+'|signup').push(Date.now())
   const email=String(d.email||'').trim().toLowerCase(),name=String(d.name||'').trim(),phone=String(d.phone||'').trim()
   const role=d.role==='courier'?'courier':d.role==='business'?'business':null
   if(!role||d.terms!==true||!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)||!passwordOK(d.password)||name.length<2||name.length>90||!/^[+\d][\d\s-]{7,18}$/.test(phone))return send({error:'Invalid text'},400)
   if(db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))return send({error:'Email exists'},409)
   const salt=crypto.randomUUID(),uid=crypto.randomUUID()
   db.prepare('INSERT INTO accounts VALUES(?,?,?,?,0)').run(email,uid,salt,hashPassword(d.password,salt))
   const business=String(d.business||'').trim().slice(0,90)
   try{await run({uid,verified:true},{action:'register',role,name:role==='business'&&business.length>=2?business:name})}
   catch(e){db.prepare('DELETE FROM accounts WHERE uid=?').run(uid);throw e}
   const now=Date.now()
   db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?)').run('pending',uid,JSON.stringify({by:'signup',at:now}))
   db.exec('CREATE TABLE IF NOT EXISTS signups(uid TEXT PRIMARY KEY, at INTEGER, data TEXT)')
   db.prepare('INSERT OR REPLACE INTO signups VALUES(?,?,?)').run(uid,now,JSON.stringify({email,phone,role,name,vehicle:role==='courier'?String(d.vehicle||'').slice(0,20):'',zone:String(d.zone||'').slice(0,45),business:role==='business'?String(d.business||'').slice(0,90):''}))
   const token=sessions.issue({uid,salt})
   consent(uid,role==='courier'?'terms,privacy,courier-terms,location':'terms,privacy,business-terms')
   return send({token,pending:true})
  }
  if(a==='signupInvite'){
   // Pilot onboarding: a delivery-company manager shares an invite link; the invitee creates a real account.
   if(!pilot)return send({error:'Denied'},403)
   const email=String(d.email||'').trim().toLowerCase(),name=String(d.name||'').trim()
   if(throttled(client+'|signup'))return send({error:'Too many attempts'},429)
   attempts.get(client+'|signup').push(Date.now())
   if(!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)||!passwordOK(d.password)||!name||name.length>90)return send({error:'Invalid text'},400)
   if(!/^[0-9a-f]{40}$/.test(String(d.code||'')))return send({error:'Invalid ID'},400)
   if(d.terms!==true)return send({error:'Accept terms'},400)
   const digest=crypto.createHash('sha256').update(d.code).digest('hex')
   const managerInvite=db.prepare('SELECT * FROM manager_invites WHERE digest=?').get(digest)
   if(managerInvite){
    const now=Date.now()
    if(managerInvite.email!==email||managerInvite.expires<=now||managerInvite.revoked||managerInvite.used||
      !db.prepare("SELECT 1 FROM accounts WHERE uid=? AND admin=1 AND NOT EXISTS(SELECT 1 FROM docs WHERE c='blocked' AND k=accounts.uid)").get(managerInvite.issuer))
     return send({error:'Invite expired'},400)
    if(d.fleetTerms!==true)return send({error:'Accept terms'},400)
    if(db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))return send({error:'Email exists'},409)
    const salt=crypto.randomUUID(),uid=crypto.randomUUID(),org=crypto.randomUUID()
    db.exec('BEGIN IMMEDIATE')
    try{
     if(db.prepare('UPDATE manager_invites SET used=? WHERE digest=? AND used IS NULL AND revoked IS NULL AND expires>?').run(uid,digest,now).changes!==1)throw Error('Invite unavailable')
     db.prepare('INSERT INTO accounts VALUES(?,?,?,?,0)').run(email,uid,salt,hashPassword(d.password,salt))
     const doc=db.prepare('INSERT INTO docs(c,k,v) VALUES(?,?,?)')
     doc.run('fleetOrgs',org,JSON.stringify({owner:uid,name:managerInvite.company,createdAt:now}))
     doc.run('fleetProfiles',uid,JSON.stringify({name,role:'manager',org,available:false}))
     consent(uid,'terms,privacy,fleet-terms')
     leadStatus(managerInvite.lead,'onboarded',uid)
     db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    return send({token:sessions.issue({uid,salt})})
   }
   const staffInvite=db.prepare('SELECT * FROM staff_invites WHERE code=?').get(digest)
   if(staffInvite){
    const principal=profileOf(staffInvite.principal),scope=staffScope(staffInvite)
    if(staffInvite.expires<=Date.now()||!principal||principal.deleted||STAFF[scope.role]?.of!==principal.role||
      db.prepare("SELECT 1 FROM docs WHERE c='blocked' AND k=?").get(staffInvite.principal))return send({error:'Invite expired'},400)
    if(scope.zone){
     const area=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='dispatchZones' AND k=?").get(scope.zone.id)?.v||'null')
     if(!area?.active||area.name!==scope.zone.name||area.org!==principal.org)return send({error:'Invite expired'},400)
    }
    if(db.prepare('SELECT COUNT(*) n FROM staff WHERE principal=?').get(staffInvite.principal).n>=25)return send({error:'Too many'},400)
    if(db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))return send({error:'Email exists'},409)
    const salt=crypto.randomUUID(),uid=crypto.randomUUID()
    db.exec('BEGIN')
    try{
     db.prepare('INSERT INTO accounts VALUES(?,?,?,?,0)').run(email,uid,salt,hashPassword(d.password,salt))
     db.prepare('INSERT INTO staff VALUES(?,?,?,?,?)').run(uid,staffInvite.principal,staffInvite.role,name,Date.now())
     db.prepare('DELETE FROM staff_invites WHERE code=?').run(staffInvite.code)
     consent(uid,'terms,privacy')
     db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    return send({token:sessions.issue({uid,salt})})
   }
   const invite=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetInvites' AND k=?").get(crypto.createHash('sha256').update(d.code).digest('hex'))?.v||'null')
   if(!invite||invite.expires<Date.now())return send({error:'Invite expired'},400)
   if(db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))return send({error:'Email exists'},409)
   const salt=crypto.randomUUID(),uid=crypto.randomUUID()
   db.prepare('INSERT INTO accounts VALUES(?,?,?,?,0)').run(email,uid,salt,hashPassword(d.password,salt))
   const who={uid,verified:true}
   try{
    await run(who,{action:'register',role:invite.role,name})
    await run(who,{action:'join',code:d.code})
   }catch(e){
    db.prepare('DELETE FROM accounts WHERE uid=?').run(uid);db.prepare("DELETE FROM docs WHERE c='fleetProfiles' AND k=?").run(uid)
    throw e
   }
   consent(uid,invite.role==='courier'?'terms,privacy,location':'terms,privacy')
   return send({token:sessions.issue({uid,salt})})
  }
  // Native background location: a shift-scoped token that can only post GPS for that shift.
  if(pilot&&/^gps_/.test(String(req.headers.authorization||''))){
   const located=sessions.location(req.headers.authorization,String(d.shift||''))
   if(!located||!['gps','stopGPS'].includes(a))return send({error:'Login'},401)
   if(a==='stopGPS')sessions.stopLocation(located.uid)
   return send(await run(located,d))
  }
  let user=sessions.find(req.headers.authorization)
  if(!user)return send({error:'Login'},401)
  const hold=db.prepare("SELECT 1 FROM docs WHERE c='pending' AND k=?").get(user.uid)
  if(hold&&!['logout','password','deleteAccount'].includes(a)){
   if(a!=='board'&&a!=='changes')return send({error:'Pending approval'},403)
   if(a==='changes')return hub.wait(user.id,d.since,res,send)
   const me=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(user.uid)?.v||'null')
   const cursor=hub.attach(user.id,{uid:user.uid,me:{},orders:[],offers:[]})
   return send({pending:true,me:{name:me?.name,role:me?.role},cursor})
  }
  const staffRow=staffScope(db.prepare('SELECT * FROM staff WHERE uid=?').get(user.uid))
  if(a==='leadList'||a==='leadUpdate'){
   if(!pilot||!user.admin||staffRow)return send({error:'Denied'},403)
   const selectLead="SELECT l.id,l.at,l.data,coalesce(s.state,'new') state,coalesce(s.revision,0) revision FROM leads l LEFT JOIN lead_status s ON l.id=s.lead"
   if(a==='leadList'){
    const before=Number.isSafeInteger(d.before)&&d.before>0?d.before:Number.MAX_SAFE_INTEGER
    const rows=db.prepare(selectLead+' WHERE l.id<? ORDER BY l.id DESC LIMIT 26').all(before)
    return send({more:rows.length>25,leads:rows.slice(0,25).map(({data,...row})=>({...row,contact:JSON.parse(data)}))})
   }
   const row=Number.isSafeInteger(d.id)&&db.prepare(selectLead+' WHERE l.id=?').get(d.id)
   if(!row||row.revision!==d.revision||row.state==='onboarded')return send({error:'Refresh quote'},409)
   if(!['contacted','closed','new','invited'].includes(d.state))return send({error:'Invalid selection'},400)
   const lead=JSON.parse(row.data),email=String(d.email||'').trim().toLowerCase(),company=String(d.company||'').trim()
   const issue=d.state==='invited'
   if(issue&&(lead.kind!=='fleet'||d.verified!==true||!company||company.length>80||!/^\S{1,64}@[^@\s]{1,190}\.[a-z]{2,}$/i.test(email)||email.split('@').length!==2))
    return send({error:'Invalid text'},400)
   if(issue&&db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))return send({error:'Email exists'},409)
   const code=issue?crypto.randomBytes(20).toString('hex'):null,now=Date.now()
   db.exec('BEGIN IMMEDIATE')
   try{
    db.prepare('UPDATE manager_invites SET revoked=? WHERE lead=? AND used IS NULL AND revoked IS NULL').run(now,row.id)
    if(issue)db.prepare('INSERT INTO manager_invites(digest,lead,email,company,issuer,expires) VALUES(?,?,?,?,?,?)')
     .run(crypto.createHash('sha256').update(code).digest('hex'),row.id,email,company,user.uid,now+86400000)
    leadStatus(row.id,d.state,user.uid)
    db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');throw e}
   return send({ok:true,code})
  }
  if(staffRow&&!['logout','password','changes','deleteAccount'].includes(a)){
   const rule=STAFF[staffRow.role],principal=profileOf(staffRow.principal)
   const blockedPrincipal=db.prepare("SELECT 1 FROM docs WHERE c='blocked' AND k=?").get(staffRow.principal)
   if(!rule||principal?.role!==rule.of||blockedPrincipal||!rule.allow.includes(a))return send({error:'Denied'},403)
   if(!['board','mapSnapshot','trackLink'].includes(a))db.prepare('INSERT INTO staff_log VALUES(?,?,?,?,?)').run(Date.now(),user.uid,staffRow.principal,a,String(d.id||d.courier||'').slice(0,64))
   user={...user,uid:staffRow.principal,staff:{uid:user.uid,role:staffRow.role,name:staffRow.name,zone:staffRow.zone}}
  }
  if(!staffRow&&pilot&&['inviteList','revokeInvite'].includes(a)){
   const me=profileOf(user.uid)
   if(!me||!['manager','business'].includes(me.role)||me.role==='manager'&&!me.org)return send({error:'Denied'},403)
   const now=Date.now()
   const open=db.prepare('SELECT code,role,expires FROM staff_invites WHERE principal=? AND expires>?').all(user.uid,now).map(staffScope)
   if(me.role==='manager')open.push(...db.prepare("SELECT k code,json_extract(v,'$.role') role,json_extract(v,'$.expires') expires,1 fleet FROM docs WHERE c='fleetInvites' AND json_extract(v,'$.org')=? AND json_extract(v,'$.expires')>?").all(me.org,now))
   // A management handle is distinct from both the credential and its stored digest.
   const handle=row=>inviteHandle(row.code)
   if(a==='inviteList')return send({invites:open.sort((x,y)=>y.expires-x.expires).map(row=>({id:handle(row),expires:row.expires,role:row.zone?'dispatcher':row.role,zone:row.zone?.name}))})
   const row=open.find(x=>handle(x)===d.id)
   if(!row)return send({error:'Invite expired'},409)
   const changed=row.fleet?
    db.prepare("UPDATE docs SET v=json_set(v,'$.expires',0,'$.revoked',?,'$.revokedBy',?) WHERE c='fleetInvites' AND k=? AND json_extract(v,'$.org')=? AND json_extract(v,'$.expires')>?").run(now,user.uid,row.code,me.org,now):
    db.prepare('UPDATE staff_invites SET expires=0 WHERE code=? AND principal=? AND expires>?').run(row.code,user.uid,now)
   if(!changed.changes)return send({error:'Invite expired'},409)
   return send({ok:true})
  }
  if(!staffRow&&(a==='invite'&&['dispatcher','zoneDispatcher','cashier'].includes(d.role)||a==='staffList'||a==='staffRemove')){
   const me=profileOf(user.uid)
   if(!me||!['manager','business'].includes(me.role)||me.role==='manager'&&!me.org)return send({error:'Denied'},403)
   if(a==='invite'){
    if(STAFF[d.role].of!==me.role)return send({error:'Denied'},403)
    if(db.prepare('SELECT COUNT(*) n FROM staff WHERE principal=?').get(user.uid).n>=25)return send({error:'Too many'},400)
    const code=crypto.randomBytes(20).toString('hex')
    let role=d.role
    if(role==='zoneDispatcher'){
     const id=String(d.zoneId||'')
     const z=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='dispatchZones' AND k=?").get(id)?.v||'null')
     if(!z?.active||z.org!==me.org)return send({error:'Denied'},403)
     role='zone:'+JSON.stringify([id,z.name])
    }
    const digest=crypto.createHash('sha256').update(code).digest('hex')
    db.prepare('INSERT INTO staff_invites VALUES(?,?,?,?)').run(digest,user.uid,role,Date.now()+86400000)
    return send({code,handle:inviteHandle(digest)})
   }
   if(a==='staffList')return send({staff:db.prepare('SELECT s.uid id,s.name,s.role,s.at,a.email,(SELECT MAX(at) FROM staff_log l WHERE l.staff=s.uid) last,(SELECT COUNT(*) FROM staff_log l WHERE l.staff=s.uid) actions FROM staff s JOIN accounts a ON a.uid=s.uid WHERE s.principal=? ORDER BY s.at').all(user.uid).map(staffScope)})
   const row=db.prepare('SELECT * FROM staff WHERE uid=? AND principal=?').get(String(d.id||''),user.uid)
   if(!row)return send({error:'Denied'},403)
   // Removing staff: revoke access immediately and lock the login; their action log is kept.
   db.prepare('DELETE FROM staff WHERE uid=?').run(row.uid)
   db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?)').run('blocked',row.uid,JSON.stringify({by:user.uid,staffRemoved:true,at:Date.now()}))
   for(const {id} of sessions.revokeUser(row.uid))hub.remove(id)
   return send({})
  }
  if(a==='disableLocation'){sessions.stopLocation(user.uid);return send({})}
  if(a==='enableLocation'){
   if(!pilot||d.consent!==true)return send({error:'Denied'},403)
   const me=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(user.uid)?.v||'null')
   if(me?.role!=='courier'||!me.shift||me.gpsStopped||me.shift!==d.shift)return send({error:'Denied'},403)
   const locationToken=sessions.issueLocation(user,me.shift)
   if(locationToken)consent(user.uid,'location,background-request')
   return locationToken?send({locationToken}):send({error:'Denied'},403)
  }
  if(!pilot){
   user.demoMerchant=accounts.get('business@example.test').uid
   user.demoRecipient=accounts.get('customer@example.test').uid
  }
  if(a==='logout'){
   sessions.revoke(user.id);hub.remove(user.id)
   if(typeof d.webEndpoint==='string'&&d.webEndpoint.length<=2048)notifier.unsubscribe(user,{endpoint:d.webEndpoint})
   return send({})
  }
  if(a==='changes')return hub.wait(user.id,d.since,res,send)
  if(a==='deleteAccount'){
   // Disable credentials and remove profile data. Linked order and chat records need a separate retention policy.
   const row=db.prepare('SELECT salt,password FROM accounts WHERE uid=?').get(user.uid)
   if(!pilot||!passwordMatches(String(d.current||''),row))return send({error:'Login'},401)
   const me=profileOf(user.uid)
   const active=db.prepare("SELECT COUNT(*) n FROM docs WHERE c='dispatchOrders' AND (json_extract(v,'$.owner')=? OR json_extract(v,'$.courier')=?) AND json_extract(v,'$.status') IN ('open','assigned','picked','scheduled')").get(user.uid,user.uid).n
   const pickup=db.prepare("SELECT 1 FROM docs WHERE c='pickupOrders' AND json_extract(v,'$.owner')=? AND json_extract(v,'$.state') IN ('waiting','preparing','ready') LIMIT 1").get(user.uid)
   // Retain anonymized profiles for order history without treating them as current members.
   const hasMembers=me?.role==='manager'&&db.prepare(`SELECT 1 FROM docs WHERE c='fleetProfiles'
    AND json_extract(v,'$.org')=? AND k<>? AND json_extract(v,'$.role')<>'manager'
    AND NOT (json_type(v,'$.deleted') IS 'integer' AND json_extract(v,'$.deleted')>0) LIMIT 1`).get(me.org,user.uid)
   if(active||pickup||me?.load||hasMembers)
    return send({error:'Active orders'},409)
   const uid=user.uid,now=Date.now()
   db.exec('BEGIN')
   try{
    db.prepare('UPDATE accounts SET email=?,salt=?,password=? WHERE uid=?').run('deleted-'+uid+'@deleted.invalid',crypto.randomUUID(),crypto.randomBytes(32).toString('hex'),uid)
    if(me)db.prepare("UPDATE docs SET v=? WHERE c='fleetProfiles' AND k=?").run(JSON.stringify({role:me.role,org:me.org||null,name:'Deleted user',deleted:now,available:false}),uid)
    db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?)').run('blocked',uid,JSON.stringify({by:uid,deleted:true,at:now}))
    db.prepare("DELETE FROM docs WHERE c IN ('dispatchDevices') AND json_extract(v,'$.uid')=?").run(uid)
    db.prepare("DELETE FROM docs WHERE c='pending' AND k=?").run(uid)
    db.prepare('DELETE FROM push_subs WHERE uid=?').run(uid)
    db.prepare('DELETE FROM signups WHERE uid=?').run(uid)
    db.prepare('DELETE FROM staff WHERE uid=?').run(uid)
    for(const st of db.prepare('SELECT uid FROM staff WHERE principal=?').all(uid)){db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?)').run('blocked',st.uid,JSON.stringify({by:uid,staffRemoved:true,at:now}));for(const {id} of sessions.revokeUser(st.uid))hub.remove(id)}
    db.prepare('DELETE FROM staff WHERE principal=?').run(uid)
    db.prepare('DELETE FROM pos_connections WHERE owner=?').run(uid)
    db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');throw e}
   sessions.stopLocation(uid)
   for(const {id} of sessions.revokeUser(uid))hub.remove(id)
   return send({deleted:true})
  }
  if(a==='password'){
   const row=db.prepare('SELECT salt,password FROM accounts WHERE uid=?').get(user.uid)
   if(!pilot||!passwordMatches(String(d.current||''),row))return send({error:'Login'},401)
   if(!passwordOK(d.password))return send({error:'Invalid text'},400)
   const salt=crypto.randomUUID()
   if(!store.rotateCredentials(user.uid,row.salt,salt,hashPassword(d.password,salt)))return send({error:'Login'},401)
   for(const {id} of sessions.revokeUser(user.uid))hub.remove(id)
   return send({token:sessions.issue({uid:user.uid,salt})})
  }
  const pos={posList:'list',posSave:'save',posRotate:'rotate',posRemove:'remove',posTest:'test',posSimulate:'simulate'}[a]
  if(pos){
   if(a==='posSimulate'&&pilot&&!process.env.DAKKA_ALLOW_SIMULATOR)return send({error:'Denied'},403)
   try{return send(await posHub[pos](user,d))}catch(e){return send({error:e.message},e.message==='Denied'?403:400)}
  }
  if(a==='pushSubscribe'||a==='pushUnsubscribe'||a==='pushStatus'){
   try{return send(a==='pushStatus'?notifier.status(user):a==='pushSubscribe'?notifier.subscribe(user,d):notifier.unsubscribe(user,d))}
   catch(e){return send({error:e.message},400)}
  }
  if(a==='pushTest'){return send({sent:await notifier.send(user.uid,'assigned','test')})}
  if(a==='payCard'){
   // Business pays a delivered, unpaid delivery by card on Grow's secure payment page.
   if(!growPay)return send({error:'Card payments not configured'},503)
   const phone=String(d.phone||'').replace(/[^\d]/g,'').replace(/^9725/,'05')
   if(!growLib.israeliMobile(phone))return send({error:'Invalid text'},400)
   const {amount,key}=await run({...user,checkout:true},{action:'reservePayment',id:String(d.id||''),method:'card'})
   const me=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(user.uid)?.v||'null')
   const id=String(d.id)
   const page=await singlePayment(pendingPages,key,async()=>{
   const prior=db.prepare('SELECT * FROM grow_payments WHERE key=?').get(key)
   if(prior){
    if(prior.orderId!==id||prior.amount!==amount||!prior.checkout||!['pending','unpaid'].includes(prior.state))return null
    const saved=JSON.parse(prior.checkout)
    return saved.sandbox===growPay.sandbox?saved:null
   }
   const p=await growPay.createPayment({sum:amount,description:'Dakka delivery '+id.slice(0,8),fullName:me?.name||'Dakka',phone,key,orderId:id,
    successUrl:origin+'/#paid',cancelUrl:origin+'/',notifyUrl:origin+'/pay/grow/notify'})
   const result={url:p.url,sandbox:growPay.sandbox}
   db.prepare('INSERT INTO grow_payments(key,orderId,processId,processToken,amount,state,at,checkout) VALUES(?,?,?,?,?,?,?,?)').run(key,id,p.processId,p.processToken,amount,'pending',Date.now(),JSON.stringify(result))
   return result
   })
   return page?send(page):send({error:'Payment requires review'},409)
  }
  if(a==='refundCard'){
   // Contractor (or admin) refunds a delivery paid by card through Grow. Authorization and order state are checked
   // by the business logic first; the row lock (captured → refunding) prevents a second refund of the same payment.
   if(!growPay)return send({error:'Card payments not configured'},503)
   const id=String(d.id||'')
   await run(user,{action:'refundCheck',id})
   const row=db.prepare("SELECT * FROM grow_payments WHERE orderId=? AND state='captured'").get(id)
   if(!row?.token||db.prepare("UPDATE grow_payments SET state='refunding' WHERE key=? AND state='captured'").run(row.key).changes!==1)
    return send({error:'Refund unavailable'},409)
   let r
   try{r=await growPay.refund({transactionId:row.reference,transactionToken:row.token,sum:row.amount})}
   catch(e){db.prepare("UPDATE grow_payments SET state=? WHERE key=?").run(e.declined?'captured':'refund-review',row.key);console.warn('Grow refund unsuccessful');return send({error:'Refund failed'},502)}
   db.prepare("UPDATE grow_payments SET state='refunded' WHERE key=?").run(row.key)
   await run({uid:'grow',verified:true,provider:true},{action:'refunded',id,amount:row.amount,reference:'grow-refund:'+String(r?.transactionId||row.reference)})
   return send({ok:true,amount:row.amount})
  }
  if(a==='trackLink'){
   if(typeof d.id!=='string'||!/^[\w-]{8,64}$/.test(d.id))return send({error:'Denied'},403)
   const o=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='dispatchOrders' AND k=?").get(String(d.id||''))?.v||'null')
   const me=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(user.uid)?.v||'null')
   if(!o||!(o.owner===user.uid||me?.role==='manager'&&me.org&&me.org===o.org))return send({error:'Denied'},403)
   return send({url:origin+'/track.html#'+d.id+'.'+trackSig(d.id)})
  }
  const denied=pilot?['register','checkout','captured','reservePayment']:['register','device','removeDevice','gps','stopGPS','checkout','captured','reservePayment']
  if(denied.includes(a))return send({error:'Denied'},403)
  if(pilot&&user.admin&&a==='block'&&d.enabled===false&&typeof d.id==='string'){
   user.recheckSignup=!!db.prepare("SELECT 1 FROM signups s JOIN docs b ON b.c='blocked' AND b.k=s.uid WHERE s.uid=? AND NOT EXISTS(SELECT 1 FROM docs a WHERE a.c='dispatchAudit' AND json_extract(a.v,'$.target')=s.uid AND json_extract(a.v,'$.approved')=1)").get(d.id)
  }
  const result=await run(user,d,undefined,a==='board'?b=>{b.cursor=hub.attach(user.id,b);b.staff=user.staff?{role:user.staff.zone?'dispatcher':user.staff.role,name:user.staff.name,zone:user.staff.zone}:null;b.capabilities={...(b.capabilities||{}),shiftGPS:!!(pilot&&b.me?.role==='courier'&&!user.staff),cardPay:!!growPay,push:notifier.channels.apns,androidPush:notifier.channels.fcm,webPush:true}}:undefined)
  if(pilot&&(a==='end'||a==='stopGPS'))sessions.stopLocation(user.uid)
  if(a==='block'&&d.enabled){
   for(const {id} of sessions.revokeUser(d.id))hub.remove(id)
   db.prepare('UPDATE staff_invites SET expires=0 WHERE principal=? AND expires>0').run(d.id)
   for(const {uid} of db.prepare('SELECT uid FROM staff WHERE principal=?').all(d.id)){
    for(const {id} of sessions.revokeUser(uid))hub.remove(id)
   }
  }
  if(a==='admin'&&result){
   // Self sign-ups waiting for approval, with the contact details the admin needs to vet them.
   db.exec('CREATE TABLE IF NOT EXISTS signups(uid TEXT PRIMARY KEY, at INTEGER, data TEXT)')
   result.signups=db.prepare("SELECT s.uid,s.at,s.data FROM signups s JOIN docs b ON b.c='pending' AND b.k=s.uid WHERE NOT EXISTS(SELECT 1 FROM docs x WHERE x.c='blocked' AND x.k=s.uid) ORDER BY s.at").all().map(r=>({id:r.uid,at:r.at,...JSON.parse(r.data)}))
   // System health for the platform admin (written by deploy/monitor.sh every 5 minutes on the server).
   let monitor=null;try{monitor=JSON.parse(fs.readFileSync(path.join(dataDir,'monitor.json'),'utf8'))}catch{}
   result.system={monitor,uptime:Math.round(process.uptime()),rss:Math.round(process.memoryUsage().rss/1048576),
    db:Math.round((fs.statSync(path.join(dataDir,'dakka.sqlite'),{throwIfNoEntry:false})?.size||0)/1048576),release:path.basename(fs.realpathSync(path.resolve(__dirname,'..')))}
  }
  if(pilot&&a==='invite'&&result?.code)result.handle=inviteHandle(crypto.createHash('sha256').update(result.code).digest('hex'))
  send(result)
 }catch(e){send({error:e instanceof Invalid?e.message:e.status===413?'Too large':'Request failed'},e.status||400)}
}
// Dispatch loop (all modes): re-offer unanswered fleet jobs and release scheduled orders before pickup time.
async function dispatchLoop(){
 const scheduler={uid:'scheduler',scheduler:true}
 for(const {k} of db.prepare("SELECT k FROM docs WHERE c='dispatchOrders' AND json_extract(v,'$.status')='scheduled' AND json_extract(v,'$.scheduledFor')<=?").all(Date.now()+200*60000)){
  try{await run(scheduler,{action:'releaseScheduled',id:k})}catch(e){console.warn('Release',k,e.message)}
 }
 for(const {k,v} of db.prepare("SELECT k,v FROM docs WHERE c='dispatchOrders' AND json_extract(v,'$.status') IN ('open','assigned')").all()){
  const order=JSON.parse(v)
  if(order.channel==='market'&&((order.status==='open'&&order.offerUntil<=Date.now())||
     (order.status==='assigned'&&order.fleet&&!order.accepted&&order.replyBy<=Date.now())))
   try{await run(scheduler,{action:'retryMarket',id:k})}catch(e){console.warn('Market release',e.name)}
  if(order.auto&&!order.accepted&&!order.hold)try{await run(scheduler,{action:'retryFleet',id:k})}catch(e){console.warn('Dispatch',k,e.message)}
 }
}
async function simulate(){
 const now=Date.now()
 const orders=db.prepare("SELECT k,v FROM docs WHERE c='dispatchOrders' AND json_extract(v,'$.status') IN ('open','assigned','picked')").all()
 for(const key of ['driver','driver2','independent']){
  const {uid}=accounts.get(key+'@example.test')
  const p=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(uid).v)
  if(!p.shift||p.suspended)continue
  const job=orders.map(r=>JSON.parse(r.v)).find(o=>o.courier===uid&&o.accepted)
  if(!job&&now-p.seen<60000)continue
  let location=key==='driver2'?[32.193,34.892]:[32.18,34.87]
  if(job){
   const progress=job.picked?Math.min(1,(now-job.picked)/45000):0
   location=job.from.map((n,i)=>n+(job.to[i]-n)*progress)
  }
  await run({uid,verified:true},{action:'gps',location,shift:p.shift})
 }
}
async function start(){
 if(pilot){
  await require('./accounts.cjs').provision(store,'local')
  sessions=require('./sessions.cjs')(db,path.join(dataDir,'sessions.sqlite'))
  setInterval(()=>{sessions.prune();hub.prune()},60000).unref()
  setInterval(()=>dispatchLoop().catch(e=>console.warn('Dispatch loop',e.message)),5000).unref()
  if(!db.prepare('SELECT count(*) n FROM accounts').get().n)console.log('No accounts yet. Run: node local/pilot-admin.cjs setup')
  if(!publicOrigin)console.log('Tip: set DAKKA_PUBLIC_ORIGIN to your HTTPS address so phones can share GPS and install the app.')
 }else{
 await require('./accounts.cjs').provision(store,'sample')
 sessions=require('./sessions.cjs')(db)
 for(const a of db.prepare('SELECT email,uid,salt FROM accounts').all())accounts.set(a.email,a)
 const uid=accounts.get('business@example.test').uid
 await run({uid,verified:true},{action:'branch',name:'Olive Kitchen · Sharon',address:'Ahuza 100, Ra’anana',from:[32.18,34.87],zone:'Sharon',active:true})
 const branch=db.prepare("SELECT k FROM docs WHERE c='dispatchBranches' AND json_extract(v,'$.owner')=?").get(uid).k
 posHub.save({uid},{provider:'simulator',name:'POS simulator',branch})
 setInterval(()=>{sessions.prune();hub.prune()},60000).unref()
 setInterval(()=>dispatchLoop().catch(e=>console.warn('Dispatch loop',e.message)),5000).unref()
 setInterval(()=>simulate().catch(e=>console.warn('Simulation',e.name)),3000).unref()
 }
 const server=http.createServer(handler)
 // Behind Caddy: keep idle upstream connections open longer than the proxy does, so it never reuses a socket Node is closing (502 EOF).
 server.keepAliveTimeout=130000;server.headersTimeout=135000
 server.listen(port,loopback,()=>{
  console.log((pilot?'Dakka pilot':'Dakka-Presentation')+' http://'+loopback+':'+port+(publicOrigin?'  ·  public '+publicOrigins.join(' , '):''))
  if(process.argv.includes('--open')&&process.platform==='win32'){
   setTimeout(()=>require('node:child_process').execFile('explorer.exe',['http://127.0.0.1:'+port+'/'],()=>{}),800)
  }
  if(!process.argv.includes('--lan'))return
  const entries=Object.entries(os.networkInterfaces()).filter(([name])=>!/virtual|vethernet|docker|vmware|vpn/i.test(name))
  entries.sort(([a],[b])=>Number(/wi-?fi|wlan/i.test(b))-Number(/wi-?fi|wlan/i.test(a)))
  const address=entries.flatMap(([,items])=>items).find(a=>a.family==='IPv4'&&!a.internal&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address
  if(!address)return console.log('No private LAN interface. Desktop only.')
  const mobile=http.createServer(handler)
  mobile.on('error',e=>console.warn('LAN unavailable',e.code))
  mobile.listen(port,address,()=>{
   phoneURL='http://'+address+':'+port+'/#room='+room
   console.log('Scan the QR on the desktop page to join via Wi-Fi.')
  })
 })
}
start().catch(e=>{console.error(e.message);process.exitCode=1})
