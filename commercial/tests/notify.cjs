'use strict'
// Notifications: Web Push encryption/VAPID (decrypted as a browser would), end-to-end push on courier assignment,
// APNs request format over HTTP/2, FCM v1 OAuth + message format.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),http=require('node:http'),http2=require('node:http2')
const {spawn}=require('node:child_process'),path=require('node:path')
const {encrypt,vapidKeys,vapidAuth,apnsClient,fcmClient}=require('../local/notify.cjs')
const ok=m=>console.log('PASS '+m)

// Browser side of RFC 8291: decrypt with the subscription's private key + auth secret.
function browser(){
 const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys()
 const auth=crypto.randomBytes(16)
 return {keys:{p256dh:ecdh.getPublicKey().toString('base64url'),auth:auth.toString('base64url')},
  decrypt(buf){
   const salt=buf.subarray(0,16),idlen=buf[20],as=buf.subarray(21,21+idlen),ct=buf.subarray(21+idlen)
   const ua=ecdh.getPublicKey(),shared=ecdh.computeSecret(as)
   const ikm=Buffer.from(crypto.hkdfSync('sha256',shared,auth,Buffer.concat([Buffer.from('WebPush: info\0'),ua,as]),32))
   const cek=Buffer.from(crypto.hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16))
   const nonce=Buffer.from(crypto.hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12))
   const d=crypto.createDecipheriv('aes-128-gcm',cek,nonce);d.setAuthTag(ct.subarray(ct.length-16))
   const plain=Buffer.concat([d.update(ct.subarray(0,ct.length-16)),d.final()])
   assert.equal(plain[plain.length-1],2);return plain.subarray(0,-1).toString()
  }}
}
function verifyJWT(jwt,publicKey){
 const [h,p,s]=jwt.split('.')
 assert(crypto.verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')),'JWT signature')
 return [JSON.parse(Buffer.from(h,'base64url')),JSON.parse(Buffer.from(p,'base64url'))]
}

async function unit(){
 const b=browser(),msg=JSON.stringify({title:'דקה',body:'משלוח חדש שובץ לך'})
 assert.equal(b.decrypt(encrypt(msg,b.keys.p256dh,b.keys.auth)),msg)
 ok('Web Push payload (aes128gcm) decrypts correctly in a simulated browser, Hebrew intact')
 const keys=vapidKeys(null),auth=vapidAuth(keys,'https://fcm.googleapis.com/fcm/send/abc','mailto:ops@dakka.test')
 const m=/^vapid t=([^,]+), k=(.+)$/.exec(auth);assert(m)
 const pub=Buffer.from(keys.publicKey,'base64url')
 const jwk={kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')}
 const [,claims]=verifyJWT(m[1],crypto.createPublicKey({key:jwk,format:'jwk'}))
 assert.equal(claims.aud,'https://fcm.googleapis.com');assert.equal(claims.sub,'mailto:ops@dakka.test');assert(claims.exp-Date.now()/1000<=24*3600)
 ok('VAPID authorization: ES256 JWT with push-service audience, contact and <24h expiry')

 // APNs over HTTP/2 against a local server.
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'})
 const seen=[]
 const h2=http2.createServer();h2.on('stream',(stream,headers)=>{let body='';stream.on('data',d=>body+=d);stream.on('end',()=>{seen.push({headers,body});stream.respond({':status':200});stream.end()})})
 await new Promise(r=>h2.listen(4361,r))
 const apns=apnsClient({teamId:'TEAM123456',keyId:'KEYAPNS123',bundleId:'app.dakka.delivery',privateKey:privateKey.export({type:'pkcs8',format:'pem'}),host:'http://127.0.0.1:4361'})
 await apns.send('a1b2c3',{title:'דקה',body:'משלוח חדש',orderId:'o1'})
 const req=seen[0]
 assert.equal(req.headers[':path'],'/3/device/a1b2c3');assert.equal(req.headers['apns-topic'],'app.dakka.delivery');assert.equal(req.headers['apns-push-type'],'alert')
 const [hdr,cl]=verifyJWT(req.headers.authorization.replace('bearer ',''),publicKey)
 assert.equal(hdr.kid,'KEYAPNS123');assert.equal(cl.iss,'TEAM123456')
 assert.equal(JSON.parse(req.body).aps.alert.body,'משלוח חדש')
 h2.close()
 ok('APNs: HTTP/2 request, bundle topic, alert payload, ES256 provider token verifies')

 // FCM v1 with a fake Google endpoint.
 assert.throws(()=>fcmClient({project_id:'rido-d38ec',client_email:'svc@rido-d38ec.iam.gserviceaccount.com'}),/shared FCM/)
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048})
 const calls=[]
 const fake=async(url,opt)=>{calls.push({url,opt});return url.includes('oauth2')?new Response(JSON.stringify({access_token:'ya29.test',expires_in:3600})):new Response('{}')}
 const fcm=fcmClient({client_email:'svc@dakka-prod.iam.gserviceaccount.com',project_id:'dakka-prod',private_key:rsa.privateKey.export({type:'pkcs8',format:'pem'})},fake)
 await fcm.send('device-token',{title:'Dakka',body:'New delivery',orderId:'o2'})
 assert(calls.every(c=>c.opt.redirect==='error'&&c.opt.signal instanceof AbortSignal))
 const assertion=new URLSearchParams(calls[0].opt.body).get('assertion').split('.')
 assert(crypto.verify('sha256',Buffer.from(assertion[0]+'.'+assertion[1]),rsa.publicKey,Buffer.from(assertion[2],'base64url')))
 assert.equal(calls[1].url,'https://fcm.googleapis.com/v1/projects/dakka-prod/messages:send')
 assert.equal(calls[1].opt.headers.Authorization,'Bearer ya29.test')
 assert.equal(JSON.parse(calls[1].opt.body).message.token,'device-token')
 ok('FCM v1: RS256 service-account assertion verifies, OAuth token used, message addressed to device')
}

async function endToEnd(){
 // A local "push service" receives what the server would send to Google/Apple/Mozilla push endpoints.
 const pushes=[]
 const svc=http.createServer((req,res)=>{const c=[];req.on('data',d=>c.push(d));req.on('end',()=>{pushes.push({path:req.url,headers:req.headers,body:Buffer.concat(c)});res.writeHead(201);res.end()})}).listen(4362)
 const port=4363,origin='http://127.0.0.1:'+port
 const child=spawn(process.execPath,['local/server.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:String(port)}})
 await new Promise((r,j)=>{const t=setTimeout(()=>j(Error('start')),10000);child.stdout.on('data',d=>{if(/127\.0\.0\.1/.test(d)){clearTimeout(t);r()}})})
 try{
  const client=()=>{let token='';return async(action,data={})=>{const r=await fetch(origin+'/api',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:token},body:JSON.stringify({...data,action})});const j=await r.json();if(j.token)token=j.token;if(!r.ok)throw Object.assign(Error(action+' '+j.error),{status:r.status});return j}}
  const biz=client(),browsers={}
  await biz('login',{email:'business@example.test',password:'Dakka-Show-24'})
  for(const who of ['driver','driver2']){
   const c=client();await c('login',{email:who+'@example.test',password:'Dakka-Show-24'})
   const b=browser();browsers[who]=b
   await c('pushSubscribe',{subscription:{endpoint:'http://127.0.0.1:4362/push/'+who,keys:b.keys},lang:'he'})
   await assert.rejects(c('pushSubscribe',{subscription:{endpoint:'http://10.0.0.5/x',keys:b.keys}}),e=>e.status===400)
   for(const endpoint of ['https://unrelated.example/push','https://fcm.googleapis.com.invalid/test','https://127.0.0.1/push'])
    await assert.rejects(c('pushSubscribe',{subscription:{endpoint,keys:b.keys}}),e=>e.status===400)
  }
  const key=await (await fetch(origin+'/push-key')).json();assert.match(key.publicKey,/^[\w-]{87}$/)
  const board=await biz('board')
  const q=await biz('quote',{channel:'fleet',branch:board.branches[0].id,to:[32.19,34.89],dropoff:'HaPalmach 8',vehicle:'any',payment:'cash'})
  await biz('confirm',{id:q.id})
  const end=Date.now()+8000
  while(!pushes.length&&Date.now()<end)await new Promise(r=>setTimeout(r,100))
  assert(pushes.length,'push delivered')
  const p=pushes[0],who=p.path.split('/').pop()
  assert.equal(p.headers['content-encoding'],'aes128gcm');assert.match(p.headers.authorization,/^vapid t=.+, k=/)
  const note=JSON.parse(browsers[who].decrypt(p.body))
  assert.equal(note.body,'משלוח חדש שובץ לך');assert.equal(note.title,'דקה')
  ok('End-to-end: restaurant order auto-assigned → encrypted push to that courier’s device ('+who+'), decrypted text correct')
  assert.equal((await (await fetch(origin+'/healthz')).json()).ok,true)
 }finally{child.kill();svc.close()}
}

async function reassignment(){
 const db=new (require('node:sqlite').DatabaseSync)(':memory:')
 db.exec('CREATE TABLE docs(c TEXT,k TEXT,v TEXT)')
 const endpoint='http://127.0.0.1:4362/push/shared'
 let finish
 const network=new Promise(resolve=>{finish=resolve})
 const push=require('../local/notify.cjs').notify({store:{db,subscribe:()=>{}},allowLocal:true,secrets:path.join(__dirname,'no-config'),fetchImpl:()=>network})
 const add=uid=>push.subscribe({uid},{subscription:{endpoint,keys:browser().keys}})
 add('former')
 const pending=push.send('former','chat','first')
 add('new')
 finish(new Response('',{status:410}))
 await pending
 assert.equal(push.status({uid:'former'}).subscriptions,0)
 assert.equal(push.status({uid:'new'}).subscriptions,1)
 db.close()
 ok('Expired push response cannot remove a reassigned shared device')
}
async function exclusive(){
 const db=new (require('node:sqlite').DatabaseSync)(':memory:')
 db.exec('CREATE TABLE docs(c TEXT,k TEXT,v TEXT)')
 const sent=[]
 let write
 const push=require('../local/notify.cjs').notify({store:{db,subscribe:f=>write=f},allowLocal:true,secrets:path.join(__dirname,'no-config'),fetchImpl:async url=>{sent.push(url.split('/').pop());return new Response('',{status:201})}})
 for(const uid of ['first','second','outside','busy','staff','blocked','pending']){
  if(['blocked','pending'].includes(uid))db.prepare('INSERT INTO docs VALUES(?,?,?)').run(uid,uid,'{}')
  db.prepare('INSERT INTO docs VALUES(?,?,?)').run('fleetProfiles',uid,JSON.stringify({role:'courier',org:uid==='staff'?'company':null,available:uid!=='busy',zone:uid==='outside'?'other':'z'}))
  push.subscribe({uid},{subscription:{endpoint:'http://127.0.0.1:4362/push/'+uid,keys:browser().keys}})
 }
 const event=x=>write([{c:'dispatchOrders',k:'one',x:{status:'open',channel:'market',pool:'z',...x}}])
 const tick=()=>new Promise(r=>setTimeout(r,750))
 event({offerTo:'first',offerUntil:Date.now()+60000});await tick()
 assert.deepEqual(sent,['first'])
 event({});event({});await tick()
 assert.deepEqual(sent,['first','second'])
 db.close()
 ok('Exclusive market push then one pool release, excluding busy, fleet and out-of-zone couriers')
}
;(async()=>{await unit();await reassignment();await exclusive();await endToEnd();console.log('notification checks passed')})().catch(e=>{console.error(e);process.exitCode=1})
