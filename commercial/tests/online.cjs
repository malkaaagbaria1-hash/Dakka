// Live test against a deployed STAGING server over the internet (HTTPS, Caddy, real Apple keys).
// Usage: node tests/online.cjs https://staging-<ip>.sslip.io <accounts-file>
//   accounts-file = output of pilot-admin setup/add-manager (two managers). Never point this at production data.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs')
const base=process.argv[2],accounts=fs.readFileSync(process.argv[3],'utf8')
assert(base==='https://staging-188-191-147-129.sslip.io','online tests run only against a staging host')
const managers=[...accounts.matchAll(/manager\s+(\S+@\S+)\s+(\S+)/g)].map(m=>({email:m[1],password:m[2]}))
assert(managers.length>=2,'need two managers in the accounts file')
const ok=m=>console.log('PASS '+m),run=crypto.randomBytes(3).toString('hex')

function client(){
 let token=''
 const call=async(action,data={},expect)=>{
  const r=await fetch(base+'/api',{method:'POST',redirect:'error',headers:{Origin:base,'Content-Type':'application/json',Authorization:token},body:JSON.stringify({...data,action})})
  const j=await r.json().catch(()=>({}))
  if(j.token)token=j.token
  if(expect!==undefined)assert.equal(r.status,expect,action+' response status')
  else if(!r.ok)throw Object.assign(Error(action+': '+(j.error||r.status)),{status:r.status})
  return j
 }
 return {call}
}

;(async()=>{
 // 1. Transport security
 const h=await fetch(base+'/healthz');const health=await h.json()
 assert.equal(health.mode,'pilot');assert.equal(health.apple,true)
 assert.match(h.headers.get('strict-transport-security')||'',/max-age=/)
 const plain=await fetch(base.replace('https:','http:')+'/',{redirect:'manual'})
 assert(plain.status===301||plain.status===308);assert.equal(plain.headers.get('location'),base+'/')
 const home=await fetch(base+'/')
 assert.match(home.headers.get('content-security-policy')||'',/frame-ancestors 'none'/)
 for(const p of ['/local/secrets/apple.json','/../local/secrets/apple.json','/%2e%2e/local/secrets/apple.json','/data/dakka.sqlite','/dakka.sqlite','/functions/operations.js','/package.json'])
  assert.notEqual((await fetch(base+p)).status,200,'exposed '+p)
 ok('HTTPS + HSTS + HTTP→HTTPS redirect; CSP; secrets, database and server code not downloadable')

 // 2. API protections
 assert.equal((await fetch(base+'/api',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{"action":"board"}'})).status,401)
 assert.equal((await fetch(base+'/api',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json'},body:'{"action":"board"}'})).status,403)
 await client().call('login',{email:'sample@example.test',password:'Dakka-Show-24'},401)
 assert.equal((await fetch(base+'/track-data?t=x.y')).status,404)
 assert.equal((await fetch(base+'/pos/pos_'+'0'.repeat(24),{method:'POST',headers:{'X-Dakka-Signature':'t=1,v1=00'},body:'{}'})).status>=400,true)
 ok('API: no anonymous access, foreign Origin refused, demo accounts disabled, forged tracking/POS calls refused')

 // 3. Accounts and invites
 const A=client(),B=client()
 await A.call('login',managers[0]);await B.call('login',managers[1])
 const biz=client(),drv=client()
 const {code:bc}=await A.call('invite',{role:'business'}),{code:dc}=await A.call('invite',{role:'courier'})
 await biz.call('signupInvite',{terms:true,code:bc,name:'Staging Kitchen '+run,email:'kitchen-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a'})
 await drv.call('signupInvite',{terms:true,code:dc,name:'Staging Courier '+run,email:'courier-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a'})
 await client().call('signupInvite',{terms:true,code:bc,name:'Reuse',email:'reuse-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a'},400)
 ok('Contractor invites a restaurant and a courier; invite links are single-use')

 // 4. Restaurant branch, courier shift with GPS
 await biz.call('branch',{name:'Kitchen '+run,address:'Ahuza 100, Ra’anana',from:[32.1802,34.8773],zone:'sharon',active:true})
 // Re-runnable against the same staging contractor: update the existing zone instead of creating a duplicate.
 const known=(await A.call('board')).zones?.find(z=>z.name==='sharon')
 const {id:area}=await A.call('zonePolicy',{...(known?{id:known.id}:{}),zone:'sharon',center:[32.1802,34.8773],radiusM:8000,active:true,extra:0})
 assert((await A.call('board')).zones.some(z=>z.id===area&&z.active))
 await drv.call('start',{zone:'sharon',vehicle:'scooter',location:[32.181,34.876],radius:15})
 const shift=(await drv.call('board')).me.shift
 await drv.call('gps',{shift,location:[32.1805,34.877]})
 ok('Restaurant branch created; courier starts a shift and sends live GPS')

 // 5. Order with real Apple road distance; live sync to the courier and the contractor
 const branch=(await biz.call('board')).branches.find(b=>b.name==='Kitchen '+run).id
 const q=await biz.call('quote',{channel:'fleet',branch,to:[32.1905,34.8751],dropoff:'HaPalmach 8, Ra’anana',vehicle:'any',payment:'cash'})
 assert.equal(q.distanceSource,'road')
 const drvBoard=await drv.call('board'),mgrBoard=await A.call('board')
 const t0=Date.now()
 const waitMgr=A.call('changes',{since:mgrBoard.cursor}).then(r=>{assert.equal(r.changed,true);return Date.now()-t0})
 const {id}=await biz.call('confirm',{id:q.id})
 const syncMs=await waitMgr
 let order=(await A.call('board')).orders.find(o=>o.id===id)
 const courierId=(await A.call('board')).team.find(c=>c.name==='Staging Courier '+run)?.id
 let drvMs='auto'
 if(order.status==='open'){const c=(await drv.call('board')).cursor,t2=Date.now(),w=drv.call('changes',{since:c});await A.call('assign',{id,courier:courierId});assert.equal((await w).changed,true);drvMs=Date.now()-t2;order=(await A.call('board')).orders.find(o=>o.id===id)}
 assert.equal(order.status,'assigned')
 ok(`Order priced by Apple road distance (${q.meters} m, ETA ${q.eta} min); new order on contractor screen in ${syncMs} ms; assignment on courier phone in ${drvMs} ms`)

 // 6. Isolation: company B sees nothing
 const bBoard=await B.call('board')
 assert(!bBoard.orders.some(o=>o.id===id));await B.call('trackLink',{id},403)
 await drv.call('fleetLimits',{maxJobs:4},400);await biz.call('assign',{id,courier:'x'},400)
 ok('Isolation: second contractor cannot see/track the order; restaurant/courier cannot use manager actions')

 // 7. Full lifecycle with delivery PIN and customer tracking
 const {url}=await biz.call('trackLink',{id})
 const t=url.split('#')[1]||url.split('t=')[1]
 await drv.call('ack',{id});await drv.call('arrive',{id});await drv.call('pick',{id})
 await drv.call('gps',{shift,location:[32.185,34.876]})
 const follow=key=>fetch(base+'/track-data',{headers:{'X-Dakka-Track':key},redirect:'error'})
 const track=await (await follow(t)).json()
 assert.equal(track.status,'picked');for(const k of ['pin','phone','price','courierName'])assert(!(k in track))
 assert.equal(track.deliverBy,track.created+track.eta*60000)
 await B.call('revokeTracking',{id},400)
 await biz.call('revokeTracking',{id})
 assert.equal((await follow(t)).status,404)
 const current=(await biz.call('trackLink',{id})).url.split('#')[1]
 assert.equal((await follow(current)).status,200)
 ok('Tracking link rotated, prior access rejected, replacement valid and isolated from other contractors')
 const pin=(await biz.call('board')).orders.find(o=>o.id===id).pin
 assert.equal((await drv.call('deliver',{id,pin:'0000'==pin?'1111':'0000'})).wrong,true)
 await drv.call('deliver',{id,pin},400)
 await drv.call('deliver',{id,pin,collected:true})
 const complete=await (await follow(current)).json()
 assert.equal(complete.courier,null);assert.equal(complete.status,'delivered')
 assert.equal((await biz.call('board')).orders.find(o=>o.id===id).status,'delivered')
 ok('Courier: accept → arrive → pickup → live position on customer tracking page (no PII) → delivery with PIN + cash confirmation (wrong PIN refused)')

 // 8. Performance: 30 parallel board reads
 const t1=Date.now();await Promise.all(Array.from({length:30},()=>A.call('board')));const per=(Date.now()-t1)
 ok(`Performance: 30 concurrent dashboard loads in ${per} ms`)
 await drv.call('end',{shift})
 // 9. Open market with self-signed-up independents, approval, chat, scheduled order (needs admin in the accounts file)
 const adm=/admin\s+(\S+@\S+)\s+(\S+)/.exec(accounts)
 if(adm){
  const R=client();await R.call('login',{email:adm[1],password:adm[2]})
  const ib=client(),ic=client(),z='online-'+run
  await ib.call('signupPublic',{role:'business',name:'Owner '+run,business:'Indie Kitchen '+run,phone:'050-1234567',zone:z,email:'ib-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a',terms:true})
  await ic.call('signupPublic',{role:'courier',name:'Indie Rider '+run,phone:'052-7654321',zone:z,vehicle:'scooter',email:'ic-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a',terms:true})
  assert.equal((await ib.call('board')).pending,true)
  await ib.call('quote',{channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'a',dropoff:'b',zone:z,vehicle:'any',payment:'cash'},403)
  for(const s of (await R.call('admin')).signups.filter(s=>s.email.endsWith(run+'@staging.test')))await R.call('approve',{id:s.id})
  await ic.call('start',{zone:z,vehicle:'scooter',location:[32.1806,34.8768],radius:15})
  const icShift=(await ic.call('board')).me.shift
  const mq=await ib.call('quote',{channel:'market',from:[32.1802,34.8773],to:[32.1905,34.8751],pickup:'Ahuza 100',dropoff:'HaPalmach 8',zone:z,vehicle:'any',payment:'cash'})
  assert.equal(mq.distanceSource,'road')
  const before=(await ic.call('board')).cursor,t3=Date.now(),wake=ic.call('changes',{since:before})
  const {id:mid}=await ib.call('confirm',{id:mq.id,consent:true})
  await wake;const marketMs=Date.now()-t3
  assert((await ic.call('board')).offers.some(o=>o.id===mid))
  await ic.call('accept',{id:mid})
  await ib.call('chat',{id:mid,text:'Ring twice please'});await ic.call('chat',{id:mid,text:'OK, 4 minutes'})
  assert.equal((await ib.call('board')).orders.find(o=>o.id===mid).chat.length,2)
  await ic.call('pick',{id:mid})
  const mpin=(await ib.call('board')).orders.find(o=>o.id===mid).pin
  await ic.call('deliver',{id:mid,pin:mpin,collected:true})
  assert.equal((await ib.call('board')).orders.find(o=>o.id===mid).status,'delivered')
  ok(`Open market online: self sign-up → pending → admin approval → independent order (road price) → offer reached the courier in ${marketMs} ms → accept → chat → pickup → PIN delivery`)
  const sq=await ib.call('quote',{channel:'market',from:[32.1802,34.8773],to:[32.1905,34.8751],pickup:'Ahuza 100',dropoff:'HaPalmach 8',zone:z,vehicle:'any',payment:'cash',scheduleAt:Date.now()+3*3600000})
  const {id:sid}=await ib.call('confirm',{id:sq.id,consent:true})
  assert.equal((await ib.call('board')).orders.find(o=>o.id===sid).status,'scheduled')
  assert(!(await ic.call('board')).offers.some(o=>o.id===sid))
  await ib.call('cancel',{id:sid})
  await ic.call('end',{shift:icShift})
  ok('Scheduled order online: saved as scheduled, hidden from couriers, cancellable')
 }
 console.log('online checks passed')
})().catch(e=>{console.error('FAIL',e.message);process.exitCode=1})
