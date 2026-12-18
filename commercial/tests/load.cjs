// Load test against a staging server (never production). Usage: node tests/load.cjs <https://staging-...> <accounts-file>
// Creates its own restaurant + courier via invites from the "fleet-a" contractor, then measures under load.
const assert=require('node:assert/strict'),fs=require('node:fs')
const [base,file]=process.argv.slice(2)
if(base!=='https://staging-188-191-147-129.sslip.io')throw Error('Staging URL only')
const accounts=fs.readFileSync(file,'utf8'),run=Date.now().toString(36)
const pct=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(s.length*p))]}
function client(){
 let token=''
 const call=async(action,data={})=>{
  const r=await fetch(base+'/api',{method:'POST',redirect:'error',headers:{Origin:base,'Content-Type':'application/json',Authorization:token},body:JSON.stringify({...data,action})})
  const j=await r.json().catch(()=>({}));if(j.token)token=j.token
  if(!r.ok)throw Object.assign(Error(action+' '+r.status+' '+j.error),{status:r.status})
  return j
 }
 return {call}
}
async function timed(n,conc,fn){
 const times=[];let errors=0,i=0
 await Promise.all(Array.from({length:conc},async()=>{while(i<n){const k=i++;const t=performance.now();try{await fn(k)}catch(e){errors++;if(errors<3)console.log('  error',e.message)}times.push(performance.now()-t)}}))
 return {n,errors,p50:Math.round(pct(times,.5)),p95:Math.round(pct(times,.95)),max:Math.round(Math.max(...times))}
}
;(async()=>{
 const m=/fleet-a@\S+\s+(\S+)/.exec(accounts)||/(\S*fleet-a\S*@\S+)\s+(\S+)/.exec(accounts)
 const [email,password]=/(fleet-a@\S+)\s+(\S+)/.exec(accounts).slice(1)
 const M=client();await M.call('login',{email,password})
 const {code:bc}=await M.call('invite',{role:'business'}),{code:cc}=await M.call('invite',{role:'courier'})
 const R=client(),C=client()
 await R.call('signupInvite',{terms:true,code:bc,name:'Load Kitchen '+run,email:'load-k-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a'})
 await C.call('signupInvite',{terms:true,code:cc,name:'Load Rider '+run,email:'load-c-'+run+'@staging.test',password:require('node:crypto').randomBytes(24).toString('base64url')+'B7a'})
 const zone='load-'+run
 await M.call('zonePolicy',{zone,center:[32.1802,34.8773],radiusM:8000,active:true,extra:0})
 await R.call('branch',{name:'Load '+run,address:'Ahuza 100, Ra’anana',from:[32.1802,34.8773],zone:'load-'+run,active:true})
 await C.call('start',{zone:'load-'+run,vehicle:'scooter',location:[32.181,34.876],radius:15})
 const shift=(await C.call('board')).me.shift
 const branch=(await R.call('board')).branches[0].id
 const out={}
 // 1. 100 open live-sync connections (long-poll) held while everything else runs
 // 25 devices (sessions) × 4 open connections each — the per-session limit is 4 by design
 const devices=await Promise.all(Array.from({length:25},async()=>{const x=client();await x.call('login',{email,password});return {x,cursor:(await x.call('board')).cursor}}))
 const waits=devices.flatMap(({x,cursor})=>Array.from({length:4},()=>x.call('changes',{since:cursor}).catch(e=>({error:e.message}))))
 // 2. Dashboard loads
 out.boards=await timed(300,50,()=>M.call('board'))
 // 3. Orders: quote + confirm, 10 in parallel
 const ids=[];const t0=Date.now()
 out.orders=await timed(40,10,async()=>{const q=await R.call('quote',{channel:'fleet',branch,to:[32.1905,34.8751],dropoff:'HaPalmach 8, Ra’anana',vehicle:'any',payment:'cash'});ids.push((await R.call('confirm',{id:q.id})).id)})
 const woke=await Promise.race([Promise.all(waits),new Promise(r=>setTimeout(()=>r(null),25000))])
 out.liveSync={connections:waits.length,devices:25,allWoken:!!woke&&woke.every(w=>w.changed===true),seconds:((Date.now()-t0)/1000).toFixed(1),results:woke?Object.entries(woke.reduce((a,w)=>(a[JSON.stringify(w)]=(a[JSON.stringify(w)]||0)+1,a),{})):'timeout'}
 // 4. GPS burst from the courier
 out.gps=await timed(200,20,k=>C.call('gps',{shift,location:[32.181+k*1e-5,34.876]}))
 // cleanup
 out.cancel=await timed(ids.length,8,k=>R.call('cancel',{id:ids[k]}))
 await C.call('end',{shift})
 const h=await (await fetch(base+'/healthz')).json()
 console.log(JSON.stringify(out,null,1))
 assert.equal(h.ok,true)
 for(const k of ['boards','orders','gps','cancel'])assert.equal(out[k].errors,0,k+' errors')
 assert(out.liveSync.allWoken,'all live connections woken')
 assert(out.boards.p95<1500&&out.orders.p95<3000&&out.gps.p95<1500,'latency budget')
 console.log('load test passed')
})().catch(e=>{console.error(e);process.exitCode=1})
