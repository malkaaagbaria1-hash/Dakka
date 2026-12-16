'use strict'
// Load test with SYNTHETIC data only, against a temporary isolated Dakka instance (its own empty data folder,
// no Apple/APNs/FCM keys, loopback only). Never point it at production or staging data.
// Usage on the server:  node deploy/loadtest.cjs <release dir> [orders=3000]
// It starts the instance itself, seeds 1 company + 5 restaurants + 20 couriers, runs the phases, prints a report,
// then stops the instance. Synthetic files remain in the temporary folder. No production probes.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {spawn,execFileSync}=require('node:child_process')
const release=path.resolve(process.argv[2]||'.'),ORDERS=Number(process.argv[3]||3000),PORT=4397,ORIGIN='http://127.0.0.1:'+PORT
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-load-')),secrets=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-load-keys-'))
const env={PATH:process.env.PATH,PORT:String(PORT),DAKKA_PUBLIC_ORIGIN:ORIGIN,DAKKA_DATA_DIR:dir,DAKKA_SECRETS_DIR:secrets}
const agent=new http.Agent({keepAlive:true,maxSockets:64})
let ipSeq=10
function call(action,data={},token='',localAddress){
 const body=JSON.stringify({...data,action})
 return new Promise((resolve,reject)=>{
  const t0=performance.now()
  const req=http.request(ORIGIN+'/api',{method:'POST',agent,headers:{'Content-Type':'application/json',Origin:ORIGIN,Authorization:token,'X-Forwarded-For':localAddress||'127.0.0.1','Content-Length':Buffer.byteLength(body)}},res=>{
   let s='';res.setEncoding('utf8');res.on('data',c=>s+=c)
   res.on('end',()=>{const ms=performance.now()-t0;let j={};try{j=JSON.parse(s)}catch{}
    if(res.statusCode>=400){const e=Error(action+' '+res.statusCode+' '+(j.error||''));e.ms=ms;e.status=res.statusCode;reject(e)}else resolve({...j,_ms:ms})})
  })
  req.on('error',reject);req.end(body)
 })
}
const stats={}
async function timed(phase,fn){const t0=performance.now();try{return await fn()}finally{(stats[phase]??=[]).push(performance.now()-t0)}}
const errors={}
const pct=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(p/100*s.length))]||0}
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const k=i++;try{await fn(items[k],k)}catch(e){const key=e.message.replace(/[0-9a-f-]{36}/g,'…');errors[key]=(errors[key]||0)+1}}}))}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const pw=()=>'Lt'+crypto.randomBytes(9).toString('base64url')+'7'

;(async()=>{
 const server=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:release,env,stdio:['ignore','pipe','pipe']})
 let serverErr='';server.stderr.on('data',c=>{serverErr=(serverErr+c).slice(-4000)})
 const stop=()=>{try{server.kill()}catch{}}
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('No isolated server')),10000)
   server.stdout.on('data',s=>{if(String(s).includes(ORIGIN)){clearTimeout(timer);resolve()}})
   server.once('exit',()=>{clearTimeout(timer);reject(Error('Isolated server exited'))})
  })
  // Seed: company manager through the admin tool (same as a real pilot), then invite links for restaurants and couriers.
  const out=execFileSync(process.execPath,['local/pilot-admin.cjs','add-manager','Load Test Fleet','load-manager@example.test'],{cwd:release,env}).toString()
  const mpw=out.match(/load-manager@example\.test\s+(\S+)/)[1]
  const M=(await call('login',{email:'load-manager@example.test',password:mpw})).token
  const join=async(role,k)=>{
   const {code}=await call('invite',{role},M)
   const email=`load-${role}-${k}@example.test`,password=pw()
   await call('signupInvite',{code,email,password,name:role+' '+k,terms:true},'','127.0.0.'+(ipSeq++))
   return {token:(await call('login',{email,password},'','127.0.0.'+(ipSeq++))).token,email}
  }
  const B=[],C=[]
  for(let k=0;k<5;k++)B.push(await join('business',k))
  for(let k=0;k<20;k++)C.push(await join('courier',k))
  const team=(await call('board',{},M)).team
  for(const b of B)b.id=team.find(x=>x.name===`business ${B.indexOf(b)}`).id
  for(const c of C)c.id=team.find(x=>x.name===`courier ${C.indexOf(c)}`).id
  for(const b of B)await call('settings',{id:b.id,address:'Ahuza 1',pos:'none',dispatch:'manual',prep:10,base:1800,rate:250,share:80},M)
  await call('fleetLimits',{maxJobs:4},M).catch(()=>{})
  const rnd=(a,b)=>a+Math.random()*(b-a)
  await pool(C,10,c=>call('start',{zone:'sharon',vehicle:'scooter',location:[rnd(32.16,32.2),rnd(34.85,34.9)],radius:20},c.token))
  console.log('seeded: 1 company, 5 restaurants, 20 couriers on shift')

  // Probe the dedicated test instance only.
  const prodLat=[];let probing=true
  const probe=(async()=>{while(probing&&server.exitCode===null&&!server.killed){const t0=performance.now();await new Promise(ok=>http.get(ORIGIN+'/healthz',r=>{r.resume();r.on('end',ok)}).on('error',()=>{errors.health=(errors.health||0)+1;ok()}));prodLat.push(performance.now()-t0);await sleep(500)}})()

  // Phase 1: order creation (quote + confirm) by 5 restaurants in parallel.
  const created=[],t1=performance.now()
  await pool(Array.from({length:ORDERS},(_,i)=>i),20,async i=>{
   const b=B[i%B.length]
   const q=await timed('quote',()=>call('quote',{channel:'fleet',from:[rnd(32.17,32.19),rnd(34.86,34.88)],to:[rnd(32.15,32.21),rnd(34.84,34.92)],pickup:'Ahuza 1',dropoff:'Synthetic '+i,zone:'sharon',vehicle:'any',payment:'unpaid'},b.token))
   const r=await timed('confirm',()=>call('confirm',{id:q.id},b.token))
   created.push({id:r.id,b,q:q.id})
  })
  const createSec=(performance.now()-t1)/1000
  console.log(`phase 1: ${created.length}/${ORDERS} orders in ${createSec.toFixed(1)} s = ${(created.length/createSec).toFixed(0)} orders/s`)

  // Phase 2: duplicate protection — confirm the same quote again, 3 times in parallel, for 200 orders.
  let dupOk=0,dupNew=0
  await pool(created.slice(0,200),20,async o=>{
   const rs=await Promise.allSettled([1,2,3].map(()=>call('confirm',{id:o.q},o.b.token)))
   for(const r of rs){if(r.status==='fulfilled'&&r.value.id&&r.value.id!==o.id)dupNew++;else dupOk++}
  })
  console.log(`phase 2: ${dupOk} repeated confirms returned the same order or were refused; new duplicates: ${dupNew}`)

  // Phase 3: board load with thousands of orders (manager and restaurant).
  for(let k=0;k<20;k++){await timed('board manager',()=>call('board',{},M));await timed('board restaurant',()=>call('board',{},B[k%5].token))}

  // Phase 4: full delivery cycle for a share of the orders: assign → accept → pick → deliver with PIN.
  const pins=new Map()
  for(const b of B)for(const o of (await call('board',{},b.token)).orders)if(o.pin)pins.set(o.id,o.pin)
  const deliverN=Math.min(600,created.length),toDeliver=created.slice(0,deliverN),t4=performance.now()
  let delivered=0
  const queues=C.map(()=>[]);toDeliver.forEach((o,i)=>queues[i%C.length].push(o))
  await Promise.all(C.map(async(c,ci)=>{
   for(const o of queues[ci]){
    try{
     await timed('assign',()=>call('assign',{id:o.id,courier:c.id},M))
     await timed('accept',()=>call('ack',{id:o.id},c.token))
     await timed('pick',()=>call('pick',{id:o.id},c.token))
     await timed('deliver',()=>call('deliver',{id:o.id,pin:pins.get(o.id)},c.token))
     delivered++
     if(delivered%100===0)console.log('  delivered '+delivered+' after '+((performance.now()-t4)/1000).toFixed(1)+' s')
    }catch(e){const key=e.message.replace(/[0-9a-f-]{36}/g,'…');errors[key]=(errors[key]||0)+1}
   }
  }))
  const cycSec=(performance.now()-t4)/1000
  console.log(`phase 4: ${delivered}/${deliverN} full deliveries in ${cycSec.toFixed(1)} s = ${(delivered*4/cycSec).toFixed(0)} dispatch steps/s`)

  // Phase 5: concurrent double assignment — the same order to two couriers at the same time.
  let doubleAssign=0
  const rest=created.slice(deliverN,deliverN+100)
  await pool(rest,10,async(o,i)=>{
   const rs=await Promise.allSettled([call('assign',{id:o.id,courier:C[i%20].id},M),call('assign',{id:o.id,courier:C[(i+1)%20].id},M)])
   const acks=await Promise.allSettled([call('ack',{id:o.id},C[i%20].token),call('ack',{id:o.id},C[(i+1)%20].token)])
   if(acks.filter(r=>r.status==='fulfilled').length>1)doubleAssign++
   void rs
  })
  console.log(`phase 5: orders accepted by two couriers at once: ${doubleAssign}`)

  // Integrity check from the manager's board.
  const all=(await call('board',{},M)).orders
  const ids=new Set(all.map(o=>o.id))
  const deliveredOrders=all.filter(o=>o.status==='delivered').length
  console.log(`integrity: orders on the board ${all.length} (created ${created.length}, unique ${ids.size}); delivered ${deliveredOrders} (counted ${delivered})`)

  // Phase 6: cancel what is still open (restaurants).
  const open=all.filter(o=>o.status==='open')
  await pool(open,20,o=>timed('cancel',()=>call('cancel',{id:o.id},B.find(b=>b.id===o.owner).token)))
  probing=false;await probe
  console.log('\nlatency (ms)        n      p50    p95    p99    max')
  for(const [k,v] of Object.entries(stats))console.log(k.padEnd(18),String(v.length).padStart(6),...[50,95,99].map(p=>pct(v,p).toFixed(0).padStart(6)),Math.max(...v).toFixed(0).padStart(6))
  console.log('isolated /healthz during test: n='+prodLat.length+' p50='+pct(prodLat,50).toFixed(0)+' p95='+pct(prodLat,95).toFixed(0)+' max='+Math.max(...prodLat).toFixed(0)+' ms')
  const dbBytes=fs.readdirSync(dir).filter(f=>f.endsWith('.sqlite')).reduce((n,f)=>n+fs.statSync(path.join(dir,f)).size,0)
  console.log('database size: '+(dbBytes/1048576).toFixed(1)+' MB; memory of this process: '+(process.memoryUsage().rss/1048576).toFixed(0)+' MB')
  console.log('errors:',Object.keys(errors).length?errors:'none')
  if(Object.keys(errors).length||doubleAssign||dupNew||ids.size!==ORDERS||all.length!==ORDERS||delivered!==deliverN||deliveredOrders!==delivered)throw Error('Integrity check failed')
  if(serverErr.trim())console.log('server stderr (tail):',serverErr.slice(-600))
 }finally{stop()}
})().catch(e=>{console.error('FAIL',e.message);process.exitCode=1})
