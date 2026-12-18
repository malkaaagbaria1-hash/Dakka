// HTTP-level tenant isolation sweep against a real pilot server in a temporary folder (synthetic data only).
// Covers the actions handled in local/server.cjs (staff, POS connections, tracking links, map snapshots, push,
// location tokens, leads, account actions) plus a sample of business actions, called by company B / outsiders
// with company A ids. Findings: any change to company A rows in SQLite, or company A private values in a response.
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const {spawn,execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite')
const root=path.resolve(__dirname,'..'),PORT=4197,ORIGIN='http://127.0.0.1:'+PORT
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-iso-')),keys=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-iso-keys-'))
const env={PATH:process.env.PATH,PORT:String(PORT),DAKKA_PUBLIC_ORIGIN:ORIGIN,DAKKA_DATA_DIR:dir,DAKKA_SECRETS_DIR:keys,DAKKA_ALLOW_SIMULATOR:'1'}
let ip=20
function call(action,data={},token='',local){
 const body=JSON.stringify({...data,action})
 return new Promise((ok,no)=>{const r=http.request(ORIGIN+'/api',{method:'POST',localAddress:local||'127.0.0.'+(ip++%200+20),headers:{'Content-Type':'application/json',Origin:ORIGIN,Authorization:token,'Content-Length':Buffer.byteLength(body)}},res=>{
  let s='';res.setEncoding('utf8');res.on('data',c=>s+=c);res.on('end',()=>{let j={};try{j=JSON.parse(s)}catch{};ok({status:res.statusCode,body:j,text:s})})});r.on('error',no);r.end(body)})
}
const must=async(...a)=>{const r=await call(...a);if(r.status>=400)throw Error(a[0]+' '+r.status+' '+r.body.error);return r.body}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
 const server=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:root,env,stdio:['ignore','ignore','pipe']})
 try{
  for(let i=0;i<50;i++){try{await new Promise((ok,no)=>http.get(ORIGIN+'/healthz',r=>{r.resume();r.statusCode===200?ok():no()}).on('error',no));break}catch{await sleep(200)}}
  const admin=(co,email)=>execFileSync(process.execPath,['local/pilot-admin.cjs','add-manager',co,email],{cwd:root,env}).toString().match(/\S+@\S+\s+(\S+)/)[1]
  const pw=()=>'Iso'+crypto.randomBytes(9).toString('base64url')+'7'
  const company=async(tag)=>{
   const email=`iso-m-${tag}@example.test`,mp=admin('Fleet '+tag,email)
   const M=(await must('login',{email,password:mp})).token
   const member=async role=>{const {code}=await must('invite',{role},M),e=`iso-${role}-${tag}@example.test`,p=pw()
    await must('signupInvite',{code,email:e,password:p,name:role+' '+tag,terms:true});return (await must('login',{email:e,password:p})).token}
   return {M,B:await member('business'),C:await member('courier')}
  }
  const A=await company('a'),Bc=await company('b')
  const meA=await must('board',{},A.M),org=meA.me.org,bA=meA.team.find(x=>x.role==='business').id,cA=meA.team.find(x=>x.role==='courier').id
  await must('settings',{id:bA,address:'A st 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80},A.M)
  await must('zonePolicy',{zone:'sharon',shape:'circle',center:[32.18,34.87],radiusM:8000,extra:0},A.M)
  await must('start',{zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15},A.C)
  const q=await must('quote',{channel:'fleet',from:[32.18,34.87],to:[32.19,34.89],pickup:'A st 1',dropoff:'Secret Street 7',zone:'sharon',vehicle:'any',payment:'unpaid',phone:'+972501234567',notes:'private note A'},A.B)
  const {id:order}=await must('confirm',{id:q.id},A.B)
  await must('assign',{id:order,courier:cA},A.M);await must('ack',{id:order},A.C)
  const shift=(await must('board',{},A.C)).me.shift
  const {code:staffCode}=await must('invite',{role:'dispatcher',staff:true},A.M).catch(()=>({}))
  await must('branch',{name:'A kitchen',address:'A st 1',from:[32.18,34.87],zone:'sharon',active:true},A.B)
  const branchA=(await must('board',{},A.B)).branches[0].id
  const pos=await call('posSave',{provider:'webhook',name:'A POS',branch:branchA},A.B)
  const posA=pos.body?.connection?.id||pos.body?.id||''
  const privateVals=[order,shift,branchA,'Secret Street 7','private note A','+972501234567',...(posA?[posA]:[])]
  const ids=[order,shift,bA,cA,org,branchA,posA].filter(Boolean)
  const dbr=new DatabaseSync(path.join(dir,fs.readdirSync(dir).find(f=>f.endsWith('.sqlite'))),{readOnly:true})
  const snapshot=()=>[
   ...dbr.prepare("SELECT c,k,v FROM docs WHERE json_extract(v,'$.org')=? OR k IN (?,?,?,?) ORDER BY c,k").all(org,order,shift,bA,cA).map(r=>r.c+r.k+r.v),
   ...dbr.prepare('SELECT * FROM pos_connections ORDER BY id').all().filter(r=>r.owner===bA).map(r=>JSON.stringify(r)),
   ...dbr.prepare('SELECT uid,principal,role FROM staff ORDER BY uid').all().map(r=>JSON.stringify(r)),
   ...dbr.prepare('SELECT email,uid,password FROM accounts ORDER BY email').all().filter(r=>/-a@/.test(r.email)).map(r=>JSON.stringify(r))].join('\n')
  const actions=['admin','block','board','changes','contactRequest','deleteAccount','disableLocation','enableLocation','invite','leadList','leadUpdate',
   'mapSnapshot','password','payCard','pushStatus','pushSubscribe','pushTest','pushUnsubscribe','staffList','staffRemove','inviteList','revokeInvite','trackLink','revokeTracking',
   'posList','posSave','posRotate','posRemove','posTest','posSimulate','proof','chat','cancel','assign','release','settle','recordTransfer','reviewTransfer','transferHistory','deliver','support','stopOrder','payAdjust','zoneDelete']
  const fields=['id','uid','shift','connection','order','courier','business','target','staff','member','remove','settle','user']
  const findings=[];let calls=0
  // Positive control: detectors must see company A's own reads and writes.
  const ctrl=JSON.stringify(await must('board',{},A.B));if(!privateVals.some(x=>ctrl.includes(x)))throw Error('read detector inactive')
  const before0=snapshot();await must('payAdjust',{courier:cA,amount:500,reason:'ctrl'},A.M);if(snapshot()===before0)throw Error('write detector inactive')
  for(const [who,tok] of [['managerB',Bc.M],['businessB',Bc.B],['courierB',Bc.C],['anonymous','']])for(const action of actions)for(const id of ids){
   const before=snapshot(),data={current:'x',password:'Wrong-pass-123',endpoint:'https://fcm.googleapis.com/fcm/send/x',keys:{p256dh:'x',auth:'x'}}
   for(const f of fields)data[f]=id
   const r=await call(action,data,tok);calls++
   if(snapshot()!==before){findings.push(`WRITE ${who} ${action} ${id}`);break}
   const leaked=privateVals.filter(x=>r.text.includes(x));if(leaked.length){findings.push(`READ ${who} ${action} → ${leaked.join(',')}`);break}
  }
  // POS webhook for company A without its secret must be refused.
  if(posA){const r=await new Promise(ok=>{const b='{"id":"x1","dropoff":"Evil 1"}';const q=http.request(ORIGIN+'/pos/'+posA,{method:'POST',headers:{'Content-Type':'application/json','X-Dakka-Signature':'t=1,v1=00'}},res=>{res.resume();ok(res.statusCode)});q.end(b)});if(r<400)findings.push('POS webhook accepted without a valid signature')}
  console.log(`HTTP isolation sweep: ${actions.length} actions × 4 outsider roles × ${ids.length} ids = ${calls} calls${posA?'':' (POS connection not created: '+JSON.stringify(pos.body).slice(0,80)+')'}`)
  if(findings.length){console.log(findings.join('\n'));process.exitCode=1}else console.log('PASS no outsider changed or read company A data over HTTP\nhttp isolation checks passed')
  dbr.close()
 }finally{server.kill();await sleep(300);fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(keys,{recursive:true,force:true})}
})().catch(e=>{console.error('FAIL',e.message);process.exitCode=1})
