// Tenant isolation sweep (real business logic, in-memory store).
// Company A is fully populated. Every action in functions/operations.js is then called by each user of company B,
// by an independent courier and by a private customer, with every kind of company-A id in every common field.
// Findings: (1) any change to company A's documents, (2) any company-A private id in a response.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
;(async()=>{
 const store=require('../local/store.cjs')(':memory:'),db=store.db
 let now=Date.UTC(2027,0,13,10)
 const as=uid=>(data,t=now)=>store.run({uid,verified:true},data,t)
 const actions=[...new Set([...fs.readFileSync(path.join(__dirname,'../functions/operations.js'),'utf8').matchAll(/a==='([a-zA-Z]+)'/g)].map(m=>m[1]))]
 // Company A
 const MA=as('mA'),BA=as('bA'),CA=as('cA')
 await MA({action:'register',role:'manager',name:'Fleet A'})
 for(const [u,role] of [[BA,'business'],[CA,'courier']]){await u({action:'register',role,name:role+' A'});const {code}=await MA({action:'invite',role});await u({action:'join',code})}
 await MA({action:'settings',id:'bA',address:'A st 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 await MA({action:'zonePolicy',zone:'sharon',label:'Sharon',shape:'circle',center:[32.18,34.87],radiusM:8000,extra:0,businesses:['bA'],couriers:['cA']})
 await MA({action:'timePricing',rules:[{label:'Night',from:1320,to:360,extra:500}]})
 await MA({action:'fleetRules',reply:120,radius:0,noDecline:false,photo:false})
 await BA({action:'branch',name:'A kitchen',address:'A st 1',from:[32.18,34.87],zone:'sharon',active:true})
 await CA({action:'start',zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15})
 const quote=(u,extra={})=>u({action:'quote',channel:'fleet',from:[32.18,34.87],to:[32.19,34.89],pickup:'A st 1',dropoff:'Secret Street 7',zone:'sharon',vehicle:'any',payment:'cash',phone:'+972501234567',notes:'private note A',...extra})
 const orders=[]
 for(let i=0;i<3;i++){const q=await quote(BA);const {id}=await BA({action:'confirm',id:q.id});orders.push(id)}
 await MA({action:'assign',id:orders[1],courier:'cA'});await CA({action:'ack',id:orders[1]})
 await MA({action:'assign',id:orders[2],courier:'cA'});await CA({action:'ack',id:orders[2]});await CA({action:'pick',id:orders[2]})
 const pin=(await BA({action:'board'})).orders.find(o=>o.id===orders[2]).pin
 await CA({action:'deliver',id:orders[2],pin,collected:true})
 const {id:adj}=await MA({action:'payAdjust',courier:'cA',amount:1000,reason:'A bonus'})
 const boardA=await MA({action:'board'})
 const zoneA=boardA.zones[0].id,branchA=(await BA({action:'board'})).branches[0].id
 const shiftA=(await CA({action:'board'})).me.shift
 const openQuote=(await quote(BA)).id
 // Company B and outsiders
 const MB=as('mB'),BB=as('bB'),CB=as('cB'),IND=as('iX'),CUS=as('uX')
 await MB({action:'register',role:'manager',name:'Fleet B'})
 for(const [u,role] of [[BB,'business'],[CB,'courier']]){await u({action:'register',role,name:role+' B'});const {code}=await MB({action:'invite',role});await u({action:'join',code})}
 await MB({action:'settings',id:'bB',address:'B st 1',pos:'none',dispatch:'manual',prep:10,base:2000,rate:300,share:80})
 await CB({action:'start',zone:'',vehicle:'scooter',location:[32.181,34.871],radius:15}).catch(()=>{})
 await IND({action:'register',role:'courier',name:'Independent'});await CUS({action:'register',role:'customer',name:'Customer'})
 // Private markers of company A that must never appear in an outsider's response
 const privateIds=[...orders,adj,zoneA,branchA,shiftA,openQuote,'Secret Street 7','private note A','+972501234567']
 const ownedByA=()=>db.prepare("SELECT c,k,v FROM docs WHERE json_extract(v,'$.org')=? OR json_extract(v,'$.owner') IN ('bA','mA') OR json_extract(v,'$.courier')='cA' OR k IN ('mA','bA','cA') OR k IN ("+privateIds.slice(0,7).map(()=>'?').join(',')+") ORDER BY c,k")
  .all(boardA.me.org,...privateIds.slice(0,7)).map(r=>r.c+'|'+r.k+'|'+r.v).join('\n')
 const fields=['id','order','courier','business','zone','branch','shift','remove','settle','quote','member','target','user','menu','plan']
 const ids=[...orders,adj,zoneA,branchA,shiftA,openQuote,'mA','bA','cA',boardA.me.org]
 const findings=[]
 let calls=0
 for(const [who,U] of [['managerB',MB],['businessB',BB],['courierB',CB],['independent',IND],['customer',CUS]])for(const action of actions){
  for(const id of ids){
   const before=ownedByA()
   const data={action}
   for(const f of fields)data[f]=id
   let res=null
   try{res=await U(data)}catch{}
   calls++
   const after=ownedByA()
   if(after!==before){findings.push(`WRITE ${who} ${action} with ${id}`);break}
   if(res){const text=JSON.stringify(res);const leaked=privateIds.filter(x=>text.includes(x));if(leaked.length){findings.push(`READ ${who} ${action} → ${leaked.join(', ')}`);break}}
  }
 }
 // Positive control: the same detectors must see company A's own manager read and change its data.
 const ctrlRead=JSON.stringify(await MA({action:'board'}));assert(privateIds.some(x=>ctrlRead.includes(x)),'detector sees insider reads')
 const ctrlBefore=ownedByA();await MA({action:'payAdjust',remove:adj});assert.notEqual(ownedByA(),ctrlBefore,'detector sees insider writes')
 console.log(`isolation sweep: ${actions.length} actions × 5 outsider roles × ${ids.length} company-A ids = ${calls} calls`)
 if(findings.length){console.log(findings.join('\n'));process.exitCode=1}
 else console.log('PASS no outsider changed or read company A data\nisolation checks passed')
})().catch(e=>{console.error(e);process.exit(1)})
