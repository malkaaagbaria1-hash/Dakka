'use strict'
// Commercial-readiness checks: POS connector security & sync, customer tracking privacy,
// Apple MapKit token signing, and pilot-mode accounts / tenant isolation / persistence.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),http=require('node:http')
const {spawn,execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const root=path.resolve(__dirname,'..')
const results=[]
const ok=m=>{results.push(m);console.log('PASS '+m)}

function server(port,args=[],env={}){
 const child=spawn(process.execPath,['local/server.cjs',...args],{cwd:root,env:{...process.env,PORT:String(port),...env}})
 let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d)
 return new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('server did not start: '+out)),10000)
  child.stdout.on('data',()=>{if(/http:\/\/127\.0\.0\.1/.test(out)){clearTimeout(t);resolve({child,log:()=>out})}})
 })
}
function client(port){
 const origin='http://127.0.0.1:'+port
 let token=''
 const call=async(action,data={},expect)=>{
  const r=await fetch(origin+'/api',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:token},body:JSON.stringify({...data,action})})
  const j=await r.json()
  if(j.token)token=j.token
  if(expect!==undefined)assert.equal(r.status,expect,action+' '+JSON.stringify(j))
  else if(!r.ok)throw Object.assign(Error(action+': '+j.error),{status:r.status,body:j})
  return j
 }
 return {call,origin,get token(){return token},set token(v){token=v}}
}
const sign=(secret,body,t=Math.floor(Date.now()/1000))=>'t='+t+',v1='+crypto.createHmac('sha256',secret).update(t+'.'+body).digest('hex')
const until=async(fn,ms=8000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,150))}}

async function sampleChecks(){
 const port=4311
 // Local POS "cloud" that receives status callbacks.
 const received=[]
 let cbSecret=''
 const cb=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{received.push({sig:req.headers['x-dakka-signature'],body:b});res.end('ok')})}).listen(4312)
 const {child}=await server(port,[],{DAKKA_LOOPBACK_TEST:'1'})
 try{
  const biz=client(port),mgr=client(port),drv=client(port)
  await biz.call('login',{email:'business@example.test',password:'Dakka-Show-24'})
  await mgr.call('login',{email:'manager@example.test',password:'Dakka-Show-24'})
  await drv.call('login',{email:'driver@example.test',password:'Dakka-Show-24'})
  const list=await biz.call('posList')
  const simulator=list.connections.find(c=>c.provider==='simulator')
  assert(simulator,'simulator connection provisioned')
  assert(!('secret' in simulator),'secret never listed')
  // Simulator order goes through the signed path and is auto-dispatched by the restaurant's settings.
  const sim=await biz.call('posSimulate',{id:simulator.id})
  assert(sim.id)
  const board=await biz.call('board')
  const order=board.orders.find(o=>o.id===sim.id)
  assert(order&&['assigned','open'].includes(order.status))
  ok('POS simulator order → signed intake → order '+order.status+' (auto-dispatch per restaurant settings)')

  // Real webhook connection: signature, replay window, duplicates, validation.
  const branch=board.branches[0].id
  await biz.call('posSave',{provider:'webhook',name:'Unapproved',branch,callback:'https://unapproved.example/hooks'},400)
  const conn=await biz.call('posSave',{provider:'webhook',name:'Front POS',branch,callback:'http://127.0.0.1:4312/cb'})
  assert.match(conn.secret,/^[0-9a-f]{64}$/);cbSecret=conn.secret
  const url=biz.origin+'/pos/'+conn.id
  const payload={externalId:'A-1001',customer:{name:'Dana',phone:'+972501234567'},address:{text:'HaPalmach 8, Ra’anana',lat:32.19,lon:34.89},items:[{name:'Pita',qty:2}],total:44,prepMinutes:15,payment:'paid'}
  const body=JSON.stringify(payload)
  const post=(b,sig)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Dakka-Signature':sig},body:b})
  assert.equal((await post(body,'t=1,v1='+'0'.repeat(64))).status,401)
  assert.equal((await post(body,sign(conn.secret,body,Math.floor(Date.now()/1000)-900))).status,401)
  assert.equal((await post(body,sign('f'.repeat(64),body))).status,401)
  ok('POS webhook rejects bad signature, wrong secret and replayed (stale) requests')
  const first=await post(body,sign(conn.secret,body));assert.equal(first.status,201)
  const created=await first.json()
  const again=await post(body,sign(conn.secret,body));assert.equal(again.status,200)
  assert.deepEqual((await again.json()),{id:created.id,duplicate:true})
  const bad=JSON.stringify({externalId:'A-1002',address:{text:'x'}})
  const badR=await post(bad,sign(conn.secret,bad));assert.equal(badR.status,422)
  ok('POS webhook creates order once (duplicate externalId ignored) and rejects incomplete orders with 422')
  const st=JSON.stringify({type:'status',externalId:'A-1001'})
  const stR=await post(st,sign(conn.secret,st));assert.equal(stR.status,200);assert.equal((await stR.json()).id,created.id)
  const c2=JSON.stringify({...payload,externalId:'A-2001'});const made=await (await post(c2,sign(conn.secret,c2))).json()
  const cancel=JSON.stringify({type:'cancel',externalId:'A-2001'});const cr=await post(cancel,sign(conn.secret,cancel))
  assert(cr.status===200||cr.status===409)
  if(cr.status===200)assert.equal((await biz.call('board')).orders.find(o=>o.id===made.id).status,'cancelled')
  ok('POS API: status lookup and cancel by externalId ('+(cr.status===200?'cancelled while open':'refused once a courier has it')+')')
  // Prep time from POS is used in the ETA.
  const b2=await biz.call('board');const posOrder=b2.orders.find(o=>o.id===created.id)
  assert(posOrder.eta>=15,'POS prep time applied');assert.match(posOrder.notes,/Dana/)

  // Isolation: another account cannot use or read this connection.
  await assert.rejects(mgr.call('posTest',{id:conn.id}),e=>e.status===403)
  await assert.rejects(drv.call('posList'),e=>e.status===403)
  ok('POS connections are private to the owning restaurant (manager/courier denied)')

  // Status sync back to the POS, signed with the connection secret.
  await mgr.call('assign',{id:created.id,courier:(await mgr.call('board')).team.find(c=>c.name==='Driver 01').id}).catch(()=>{})
  await until(()=>received.some(r=>JSON.parse(r.body).externalId==='A-1001'),20000)
  const sent=received.find(r=>JSON.parse(r.body).externalId==='A-1001')
  const [t,v1]=sent.sig.split(',');assert.equal(sign(cbSecret,sent.body,t.slice(2)).split(',')[1],v1)
  ok('Order status pushed back to POS callback ('+JSON.parse(sent.body).status+'), HMAC-signed, via retrying outbox')
  const log=(await biz.call('posList')).events
  assert(log.some(e=>e.kind==='auth'&&!e.ok)&&log.some(e=>e.message.includes('duplicate')))
  ok('Sync and error log records auth failures, duplicates and status pushes')

  // Customer tracking link: signed, minimal data, tamper-proof, owner/manager only.
  const {url:track}=await biz.call('trackLink',{id:created.id})
  const t2=track.split('#')[1]
  const data=await (await fetch(biz.origin+'/track-data?t='+t2)).json()
  assert.equal(typeof data.status,'string')
  for(const k of ['pin','phone','notes','owner','courierName','price','pay','branch','to','from','seen'])assert(!(k in data),'leaks '+k)
  assert.equal((await fetch(biz.origin+'/track-data?t='+t2.slice(0,-1)+(t2.endsWith('A')?'B':'A'))).status,404)
  await assert.rejects(drv.call('trackLink',{id:created.id}),e=>e.status===403)
  assert.equal((await fetch(biz.origin+'/track.html')).status,200)
  const trackStatus=async token=>(await fetch(biz.origin+'/track-data',{headers:{'X-Dakka-Track':token}})).status
  assert.equal(await trackStatus(t2),200)
  assert.equal(await trackStatus(t2+'.other'),404)
  await drv.call('revokeTracking',{id:created.id},400)
  await biz.call('revokeTracking',{id:created.id})
  assert.equal(await trackStatus(t2),404)
  assert.equal((await fetch(biz.origin+'/track-data?t='+t2)).status,404)
  const replacement=(await biz.call('trackLink',{id:created.id})).url.split('#')[1]
  assert.equal(await trackStatus(replacement),200)
  ok('Tracking signatures rotate on request. Earlier header and URL links cease working')
  ok('Customer tracking link: signed, tamper-proof, no PIN/phone/price, issued only to sender or company')
  const mk=await (await fetch(biz.origin+'/mapkit-token',{headers:{Origin:biz.origin}})).json()
  assert(mk.configured===false||typeof mk.token==='string'&&mk.token.split('.').length===3,'mapkit-token shape')
 }finally{child.kill();cb.close()}
}

function mapkitChecks(){
 const apple=require('../local/apple.cjs')
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'})
 const config={teamId:'ABCDE12345',keyId:'KEY1234567',privateKey:privateKey.export({type:'pkcs8',format:'pem'})}
 const jwt=apple.mapkitToken(config,'https://dakka.example')
 const [h,p,s]=jwt.split('.')
 const header=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'))
 assert.deepEqual(header,{alg:'ES256',kid:'KEY1234567',typ:'JWT'})
 assert.equal(claims.iss,'ABCDE12345');assert.equal(claims.origin,'https://dakka.example');assert(claims.exp-claims.iat===1800)
 assert(crypto.verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')))
 assert.equal(apple.loadConfig({},fs.mkdtempSync(path.join(os.tmpdir(),'dk-'))),null)
 ok('Apple MapKit JS token: ES256 JWT, kid/iss/origin/expiry correct, signature verifies')
}

async function pilotChecks(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-pilot-')),env={DAKKA_DATA_DIR:dir}
 const admin=a=>execFileSync(process.execPath,['local/pilot-admin.cjs',...a],{cwd:root,env:{...process.env,...env}}).toString()
 const pw=out=>/@\S+\s+(\S+)/.exec(out)[1]
 admin(['setup','admin@pilot.test'])
 admin(['add-manager','Fleet One','one@pilot.test'])
 const one=admin(['list'])
 assert.match(one,/manager\s+one@pilot\.test/)
 const pass1=pw(admin(['reset','one@pilot.test']))
 const pass2=pw(admin(['add-manager','Fleet Two','two@pilot.test']).split('\n')[0])
 const port=4321
 let {child}=await server(port,['--pilot'],env)
 try{
  const a=client(port),b=client(port)
  await a.call('login',{email:'one@pilot.test',password:'Dakka-Show-24'},401)
  await a.call('login',{email:'one@pilot.test',password:pass1})
  await b.call('login',{email:'two@pilot.test',password:pass2})
  ok('Pilot: real accounts with generated passwords; demo password rejected')
  assert.equal(await (await fetch(a.origin+'/mode.js')).text(),"window.dakkaMode='pilot'")
  // Invite-based onboarding of a restaurant and a courier for company One.
  const {code:bizCode}=await a.call('invite',{role:'business'})
  const {code:drvCode}=await a.call('invite',{role:'courier'})
  const biz=client(port),drv=client(port),evil=client(port)
  await biz.call('signupInvite',{terms:true,code:bizCode,name:'Real Kitchen',email:'kitchen@pilot.test',password:'short'},400)
  await biz.call('signupInvite',{terms:true,code:bizCode,name:'Real Kitchen',email:'kitchen@pilot.test',password:'Kitchen-2026-ok'})
  await drv.call('signupInvite',{terms:true,code:drvCode,name:'Avi',email:'avi@pilot.test',password:'Courier-2026-ok'})
  await evil.call('signupInvite',{terms:true,code:bizCode,name:'Reuse',email:'x@pilot.test',password:'Another-2026-ok'},400)
  ok('Pilot: invite links create restaurant/courier accounts; invites are single-use; weak passwords refused')
  // Restaurant branch + order; courier shift with real GPS from the phone session.
  await biz.call('branch',{name:'Kitchen · Center',address:'Ahuza 50, Ra’anana',from:[32.18,34.87],zone:'Sharon',active:true})
  await a.call('zonePolicy',{zone:'Sharon',center:[32.18,34.87],radiusM:9000,active:true,extra:0})
  await drv.call('start',{zone:'Sharon',vehicle:'scooter',location:[32.181,34.871],radius:15})
  const shift=(await drv.call('board')).me.shift
  await drv.call('gps',{shift,location:[32.182,34.872]})
  ok('Pilot: courier phone session can send live GPS during a shift')
  assert.equal((await drv.call('board')).capabilities.shiftGPS,true)
  assert.equal((await biz.call('board')).capabilities.shiftGPS,false)
  await drv.call('enableLocation',{shift,consent:false},403)
  const {locationToken}=await drv.call('enableLocation',{shift,consent:true})
  const native=(body,tok=locationToken)=>fetch(drv.origin+'/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:tok},body:JSON.stringify(body)})
  assert.equal((await native({action:'gps',shift,location:[32.183,34.873],at:Date.now()})).status,200)
  assert.equal((await native({action:'board',shift})).status,401)
  assert.equal((await native({action:'gps',shift:'other',location:[32.183,34.873],at:Date.now()})).status,401)
  await biz.call('enableLocation',{shift,consent:true},403)
  await drv.call('stopGPS')
  const update={action:'gps',shift,location:[32.183,34.873],at:Date.now()}
  assert.equal((await native(update)).status,401)
  await drv.call('enableLocation',{shift,consent:true},403)
  await drv.call('gps',{location:update.location},400)
  await drv.call('gps',{resume:true,location:update.location},400)
  await drv.call('gps',{shift,resume:true,location:update.location})
  await drv.call('pause')
  const next=await drv.call('enableLocation',{shift,consent:true})
  await drv.call('end',{shift})
  assert.equal((await native(update,next.locationToken)).status,401)
  await drv.call('start',{zone:'Sharon',vehicle:'scooter',location:update.location,radius:15})
  ok('Stopping GPS and ending a shift revoke prior tokens. Resume requires an explicit current shift')
  ok('Pilot: native background GPS token posts location only, only for its own shift, only for couriers')
  const br=(await biz.call('board')).branches[0].id
  const q=await biz.call('quote',{channel:'fleet',branch:br,to:[32.19,34.89],dropoff:'HaPalmach 8',vehicle:'any',payment:'cash'})
  const {id}=await biz.call('confirm',{id:q.id})
  // Tenant isolation: company Two sees nothing of company One and cannot act on its order.
  const two=await b.call('board')
  assert.equal(two.orders.length,0);assert(!two.team.some(t=>t.name==='Avi'||t.name==='Real Kitchen'))
  await assert.rejects(b.call('assign',{id,courier:two.me.id||'x'}),e=>e.status===400)
  await assert.rejects(b.call('trackLink',{id}),e=>e.status===403)
  const oneBoard=await a.call('board')
  assert(oneBoard.orders.some(o=>o.id===id))
  await a.call('fleetLimits',{maxJobs:3})
  assert.equal((await a.call('board')).maxJobs,3);assert.equal((await b.call('board')).maxJobs,2)
  await biz.call('fleetLimits',{maxJobs:4},400)
  ok('Pilot: contractor sets deliveries-per-courier limit (3); other companies unaffected; restaurants cannot change it')
  ok('Pilot: tenant isolation — company Two cannot see or act on company One orders, team or tracking')
  // Brute-force throttling.
  const brute=client(port)
  for(let i=0;i<8;i++)await brute.call('login',{email:'two@pilot.test',password:'wrong-'+i},401)
  await brute.call('login',{email:'two@pilot.test',password:pass2},429)
  ok('Pilot: login throttled after 8 failed attempts')
  // Persistence across restart.
  child.kill();await new Promise(r=>setTimeout(r,500))
  ;({child}=await server(port,['--pilot'],env))
  const after=await a.call('board')
  assert(after.orders.some(o=>o.id===id))
  ok('Pilot: data and sessions persist across server restart')
  // Password change signs out other sessions.
  const old=a.token
  await a.call('password',{current:pass1,password:'NewPass-2026-ok'})
  const stale=client(port);stale.token=old
  await stale.call('board',{},401)
  ok('Pilot: password change revokes previous sessions')
  admin(['backup']);assert(fs.readdirSync(path.join(dir,'backups')).length===1)
  ok('Pilot: consistent database backup')
 }finally{child.kill()}
}

;(async()=>{
 mapkitChecks()
 await sampleChecks()
 await pilotChecks()
 console.log(results.length+' commercial checks passed')
})().catch(e=>{console.error(e);process.exitCode=1})
