'use strict'
// Real notifications for Dakka, three channels:
//  1. Web Push (RFC 8291 aes128gcm + VAPID RFC 8292): browsers/PWA on Android, desktop, iPhone (installed to Home Screen, iOS 16.4+). No account needed.
//  2. APNs (native iOS app): token auth with an Apple .p8 key  -> local/secrets/apns.json
//  3. FCM HTTP v1 (native Android app): Firebase service account -> local/secrets/fcm-service-account.json
// Triggers come from order changes in the shared store.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),http2=require('node:http2')
const b64u=b=>Buffer.from(b).toString('base64url')

// ---------- Web Push ----------
function vapidKeys(file){
 if(file&&fs.existsSync(file))return JSON.parse(fs.readFileSync(file,'utf8'))
 const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys()
 const keys={publicKey:b64u(ecdh.getPublicKey()),privateKey:b64u(ecdh.getPrivateKey())}
 if(file)fs.writeFileSync(file,JSON.stringify(keys),{mode:0o600})
 return keys
}
function vapidAuth(keys,endpoint,subject){
 const pub=Buffer.from(keys.publicKey,'base64url')
 const jwk={kty:'EC',crv:'P-256',x:b64u(pub.subarray(1,33)),y:b64u(pub.subarray(33,65)),d:keys.privateKey}
 const key=crypto.createPrivateKey({key:jwk,format:'jwk'})
 const data=b64u(JSON.stringify({typ:'JWT',alg:'ES256'}))+'.'+b64u(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*3600,sub:subject}))
 const sig=crypto.sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'})
 return 'vapid t='+data+'.'+b64u(sig)+', k='+keys.publicKey
}
// Encrypt one record (RFC 8291 / RFC 8188).
function encrypt(payload,p256dh,authSecret){
 const ua=Buffer.from(p256dh,'base64url'),auth=Buffer.from(authSecret,'base64url')
 const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys()
 const as=ecdh.getPublicKey(),shared=ecdh.computeSecret(ua)
 const ikm=Buffer.from(crypto.hkdfSync('sha256',shared,auth,Buffer.concat([Buffer.from('WebPush: info\0'),ua,as]),32))
 const salt=crypto.randomBytes(16)
 const cek=Buffer.from(crypto.hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16))
 const nonce=Buffer.from(crypto.hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12))
 const c=crypto.createCipheriv('aes-128-gcm',cek,nonce)
 const body=Buffer.concat([c.update(Buffer.concat([Buffer.from(payload),Buffer.from([2])])),c.final(),c.getAuthTag()])
 const rs=Buffer.alloc(4);rs.writeUInt32BE(4096)
 return Buffer.concat([salt,rs,Buffer.from([as.length]),as,body])
}

// ---------- APNs ----------
function apnsClient(config,connect=http2.connect){
 const key=config.privateKey||[path.resolve(__dirname,'..',config.keyFile),path.join(process.env.DAKKA_SECRETS_DIR||path.resolve(__dirname,'secrets'),path.basename(config.keyFile))].filter(f=>fs.existsSync(f)).map(f=>fs.readFileSync(f,'utf8'))[0]
 let jwt=null,jwtAt=0
 const token=()=>{
  if(jwt&&Date.now()-jwtAt<40*60000)return jwt
  const data=b64u(JSON.stringify({alg:'ES256',kid:config.keyId}))+'.'+b64u(JSON.stringify({iss:config.teamId,iat:Math.floor(Date.now()/1000)}))
  jwt=data+'.'+b64u(crypto.sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'}));jwtAt=Date.now();return jwt
 }
 const host=config.host||(config.production?'https://api.push.apple.com':'https://api.sandbox.push.apple.com')
 // Xcode debug builds get sandbox tokens; TestFlight/App Store builds get production tokens.
 // With production:true we try production first and retry once on the sandbox when Apple says the token is from the other environment.
 const fallback=!config.host&&config.production?'https://api.sandbox.push.apple.com':null
 const sessions={}
 const open=h=>{let x=sessions[h];if(!x||x.closed||x.destroyed){x=sessions[h]=connect(h);x.on('error',()=>{delete sessions[h]});x.unref?.()}return x}
 async function send(device,note){
  try{return await attempt(host,device,note)}
  catch(e){if(fallback&&e.status===400&&/BadDeviceToken/.test(e.message))return attempt(fallback,device,note);throw e}
 }
 function attempt(target,device,note){
  const session=open(target)
  return new Promise((resolve,reject)=>{
   const req=session.request({':method':'POST',':path':'/3/device/'+device,authorization:'bearer '+token(),'apns-topic':config.bundleId,'apns-push-type':'alert','apns-priority':'10'})
   let status=0,out='';req.on('response',h=>status=h[':status']);req.on('data',d=>out+=d)
   req.on('end',()=>status===200?resolve({ok:true}):reject(Object.assign(Error('APNs '+status+' '+out),{status,gone:status===410||/BadDeviceToken|Unregistered/.test(out)})))
   req.on('error',reject)
   req.end(JSON.stringify({aps:{alert:{title:note.title,body:note.body},sound:'default'},orderId:note.orderId||null}))
  })
 }
 return {send,token}
}

// ---------- FCM HTTP v1 ----------
function fcmClient(account,fetchImpl=fetch){
 if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(account.project_id)||account.project_id==='rido-d38ec'||
    !account.client_email?.endsWith('@'+account.project_id+'.iam.gserviceaccount.com'))throw Error('Invalid or shared FCM project')
 const signingKey=crypto.createPrivateKey(account.private_key)
 if(signingKey.asymmetricKeyType!=='rsa')throw Error('Invalid FCM signing key')
 let access=null
 async function token(){
  if(access&&access.expires>Date.now()+60000)return access.value
  const now=Math.floor(Date.now()/1000)
  const data=b64u(JSON.stringify({alg:'RS256',typ:'JWT'}))+'.'+b64u(JSON.stringify({iss:account.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600}))
  const assertion=data+'.'+b64u(crypto.sign('sha256',Buffer.from(data),signingKey))
  const r=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion='+assertion})
  if(!r.ok)throw Error('FCM auth '+r.status)
  const j=await r.json();access={value:j.access_token,expires:Date.now()+j.expires_in*1000};return access.value
 }
 async function send(device,note){
  const r=await fetchImpl('https://fcm.googleapis.com/v1/projects/'+account.project_id+'/messages:send',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},
   body:JSON.stringify({message:{token:device,notification:{title:note.title,body:note.body},data:{orderId:String(note.orderId||'')},android:{priority:'high'}}})})
  if(!r.ok){const t=await r.text();throw Object.assign(Error('FCM '+r.status),{gone:/UNREGISTERED/.test(t)})}
  return {ok:true}
 }
 return {send,token}
}

// ---------- Messages ----------
const TEXT={
 pickup:['הזמנה חדשה ממתינה לאישור במטבח','New pickup order awaiting approval'],
 assigned:['משלוח חדש שובץ לך','New delivery assigned to you'],
 market:['משלוח חדש בשוק הפתוח באזור שלך','New open-market delivery in your zone'],
 created:['הזמנה חדשה ממתינה לשיבוץ','New order waiting for dispatch'],
 picked:['השליח אסף את ההזמנה','The courier picked up the order'],
 delivered:['ההזמנה נמסרה','Order delivered'],
 cancelled:['ההזמנה בוטלה','Order cancelled'],
 chat:['הודעה חדשה בהזמנה','New message on an order']
}

function notify({store,dataDir=null,allowLocal=false,subject='mailto:support@dakka.app',fetchImpl=fetch,secrets=process.env.DAKKA_SECRETS_DIR||path.resolve(__dirname,'secrets'),log=console.warn}){
 const {db}=store
 db.exec(`CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY,uid TEXT NOT NULL,p256dh TEXT NOT NULL,auth TEXT NOT NULL,lang TEXT,created INTEGER);
  CREATE INDEX IF NOT EXISTS push_subs_uid ON push_subs(uid);
  CREATE TABLE IF NOT EXISTS push_log(id INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT,channel TEXT,kind TEXT,ok INTEGER,at INTEGER,message TEXT)`)
 const keys=vapidKeys(dataDir?path.join(dataDir,'vapid.json'):null)
 const read=f=>{try{return JSON.parse(fs.readFileSync(path.join(secrets,f),'utf8'))}catch{return null}}
 const apnsConf=read('apns.json'),fcmConf=read('fcm-service-account.json')
 let apns=null,fcm=null
 try{if(apnsConf)apns=apnsClient(apnsConf)}catch(e){log('APNs config',e.message)}
 try{if(fcmConf)fcm=fcmClient(fcmConf,fetchImpl)}catch(e){log('FCM config',e.message)}
 const q={
  add:db.prepare('INSERT OR REPLACE INTO push_subs VALUES(?,?,?,?,?,?)'),
  del:db.prepare('DELETE FROM push_subs WHERE endpoint=? AND uid=? AND auth=? AND created=?'),
  hasSub:db.prepare('SELECT 1 FROM push_subs WHERE endpoint=? AND uid=? AND auth=? AND created=?'),
  restricted:db.prepare("SELECT 1 FROM docs WHERE k=? AND c IN ('blocked','pending')"),
  delMine:db.prepare('DELETE FROM push_subs WHERE endpoint=? AND uid=?'),
  subs:db.prepare('SELECT * FROM push_subs WHERE uid=?'),
  devices:db.prepare("SELECT k,v FROM docs WHERE c='dispatchDevices' AND json_extract(v,'$.uid')=?"),
  hasDevice:db.prepare("SELECT 1 FROM docs WHERE c='dispatchDevices' AND k=? AND v=?"),
  dropDevice:db.prepare("DELETE FROM docs WHERE c='dispatchDevices' AND k=? AND v=?"),
  profile:db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?"),
  managers:db.prepare("SELECT k FROM docs WHERE c='fleetProfiles' AND json_extract(v,'$.org')=? AND json_extract(v,'$.role')='manager'"),
  pool:db.prepare("SELECT k FROM docs WHERE c='fleetProfiles' AND json_extract(v,'$.role')='courier' AND json_extract(v,'$.org') IS NULL AND json_extract(v,'$.available')=1 AND json_extract(v,'$.zone')=?"),
  log:db.prepare('INSERT INTO push_log(uid,channel,kind,ok,at,message) VALUES(?,?,?,?,?,?)')
 }
 function approvedEndpoint(value){
  if(typeof value!=='string'||value.length>2048||/\s/.test(value))return false
  let url
  try{url=new URL(value)}catch{return false}
  if(url.username||url.password||url.hash||url.pathname.length<2)return false
  if(allowLocal&&url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port==='4362'&&url.pathname.startsWith('/push/'))return true
  if(url.protocol!=='https:'||url.port)return false
  const h=url.hostname
  return h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com')
 }
 function subscribe(user,d){
  const s=d.subscription||{}
  if(!approvedEndpoint(s.endpoint))throw Error('Invalid subscription')
  const {p256dh,auth}=s.keys||{}
  if(!/^[\w-]{80,100}$/.test(p256dh||'')||!/^[\w-]{16,32}$/.test(auth||''))throw Error('Invalid subscription')
  q.add.run(s.endpoint,user.uid,p256dh,auth,d.lang==='en'?'en':'he',Date.now())
  return {ok:true}
 }
 function unsubscribe(user,d){q.delMine.run(String(d.endpoint||''),user.uid);return {}}
 async function webPush(sub,note){
  if(!approvedEndpoint(sub.endpoint))throw Error('Invalid subscription')
  const body=encrypt(JSON.stringify(note),sub.p256dh,sub.auth)
  const r=await fetchImpl(sub.endpoint,{method:'POST',redirect:'error',headers:{'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'3600',Urgency:'high',
   Authorization:vapidAuth(keys,sub.endpoint,subject)},body,signal:AbortSignal.timeout(10000)})
  if(r.status===404||r.status===410){q.del.run(sub.endpoint,sub.uid,sub.auth,sub.created);throw Error('subscription expired')}
  if(!r.ok)throw Error('push '+r.status)
 }
 async function send(uid,kind,orderId){
  const out=[]
  for(const sub of q.subs.all(uid)){
   if(q.restricted.get(uid))return out
   if(!q.hasSub.get(sub.endpoint,uid,sub.auth,sub.created))continue
   const [title,body]=[sub.lang==='en'?'Dakka':'דקה',TEXT[kind][sub.lang==='en'?1:0]]
   try{await webPush(sub,{title,body,orderId,tag:'order-'+orderId});q.log.run(uid,'web',kind,1,Date.now(),'');out.push('web')}
   catch(e){q.log.run(uid,'web',kind,0,Date.now(),e.message)}
  }
  for(const {k,v} of q.devices.all(uid)){
   if(q.restricted.get(uid))return out
   if(!q.hasDevice.get(k,v))continue
   const dev=JSON.parse(v),client=dev.platform==='ios'?apns:fcm,en=dev.lang==='en'
   if(!client)continue
   try{await client.send(dev.token,{title:en?'Dakka':'דקה',body:TEXT[kind][en?1:0],orderId});q.log.run(uid,dev.platform,kind,1,Date.now(),'');out.push(dev.platform)}
   catch(e){if(e.gone)q.dropDevice.run(k,v);q.log.run(uid,dev.platform,kind,0,Date.now(),e.status?'Push status '+Number(e.status):'Push unavailable')}
  }
  return out
 }
 // Order change -> who gets told what.
 const seen=new Map()
 const profile=uid=>JSON.parse(q.profile.get(uid)?.v||'null')
 function targets(id,o){
  const prev=seen.get(id);seen.set(id,{status:o.status,courier:o.courier,offerTo:o.offerTo})
  if(seen.size>20000)seen.delete(seen.keys().next().value)
  const out=[]
  if(!prev||o.status==='open'&&(prev.status==='scheduled'||o.channel==='market'&&(prev.status!=='open'||prev.offerTo&&!o.offerTo))){
   if(o.status==='open'&&o.channel==='market'&&o.pool)for(const {k} of q.pool.all(o.pool)){
    if(o.offerTo&&o.offerUntil>Date.now()&&k!==o.offerTo)continue
    if(prev?.offerTo===k&&!o.offerTo)continue
    out.push([k,'market'])
   }
   if(o.status==='open'&&o.channel==='fleet'&&o.org)for(const {k} of q.managers.all(o.org))out.push([k,'created'])
  }
  if(o.courier&&o.courier!==prev?.courier&&o.status==='assigned')out.push([o.courier,'assigned'])
  if(prev&&prev.status!==o.status&&['picked','delivered','cancelled'].includes(o.status)){
   if(o.owner)out.push([o.owner,o.status])
   if(o.status==='cancelled'&&o.courier)out.push([o.courier,'cancelled'])
  }
  return out
 }
 const pending=[]
 store.subscribe(writes=>{for(const {c,k,x} of writes){
  if(c==='pickupOrders'&&x?.state==='waiting')pending.push([x.owner,'pickup',x.number])
  if(c==='dispatchOrders'&&x)for(const t of targets(k,x))pending.push([...t,k])
  if(c==='dispatchMessages'&&x){ // chat: everyone on the order except the sender
   const to=new Set([x.owner,x.courier,...(x.org?q.managers.all(x.org).map(r=>r.k):[])].filter(Boolean));to.delete(x.from)
   for(const uid of to)pending.push([uid,'chat',x.order])
  }
 }})
 const timer=setInterval(()=>{while(pending.length){const [uid,kind,id]=pending.shift();send(uid,kind,id).catch(e=>log('notify',e.message))}},500);timer.unref()
 function status(user){
  return {webPush:true,publicKey:keys.publicKey,apns:!!apns,fcm:!!fcm,subscriptions:q.subs.all(user.uid).length}
 }
 return {publicKey:keys.publicKey,subscribe,unsubscribe,send,status,channels:{apns:!!apns,fcm:!!fcm}}
}
module.exports={notify,encrypt,vapidKeys,vapidAuth,apnsClient,fcmClient}
