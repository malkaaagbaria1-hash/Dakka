// Self-contained presentation. No server access or real accounts.
const fs=require('node:fs')
const read=file=>fs.readFileSync(file,'utf8')
const logic=read('functions/operations.js').split('module.exports=')[0]
 .replace(/const \{randomUUID:.*?require\('node:crypto'\)/,`
 const uuid=()=>crypto.randomUUID(),randomInt=(a,b)=>a+Math.floor(Math.random()*(b-a)),
 randomBytes=()=>({toString:()=>uuid()})`)
 .replace(/const hash=x=>.*/,'const hash=x=>x')
const transport=`
window.dakkaMode='sample';window.offlineShow=true
const processAction=(()=>{${logic}
return execute})()
const demoKey='dakka-presentation-isolated-2026'
const account=()=>sessionStorage.presentationActor
async function connect(){
 async function transact(fn){
  return navigator.locks.request(demoKey,async()=>{
   const store=JSON.parse(localStorage.getItem(demoKey)||'{}')
   const db={
    get:(c,k)=>structuredClone(store[c]?.[k]),
    list:(c,f,v)=>Object.entries(store[c]||{}).map(([id,row])=>({...structuredClone(row),id})).filter(row=>!f||row[f]===v),
    put:(c,k,v)=>{store[c]??={};store[c][k]=structuredClone(v)},
    del:(c,k)=>delete store[c][k]
   }
   const run=(uid,action,data={})=>processAction(db,{uid,admin:uid==='admin',verified:true,demoRecipient:'customer',demoMerchant:'business'},{...data,action})
   if(!store.fleetProfiles){
    for(const [uid,role,name] of [['manager','manager','Dakka Logistics'],['business','business','Olive Kitchen'],['driver','courier','Driver 01'],['driver2','courier','Driver 02'],['customer','customer','Express 01'],['independent','courier','Independent 01'],['admin','customer','Platform']])
     await run(uid,'register',{role,name})
    for(const [uid,role] of [['driver','courier'],['driver2','courier'],['business','business']])await run(uid,'join',await run('manager','invite',{role}))
    await run('manager','settings',{id:'business',address:'Ahuza 100, Ra’anana',pos:'none',dispatch:'auto',base:1800,rate:250,share:80,market:true})
    await run('business','branch',{name:'Olive Kitchen · Sharon',address:'Ahuza 100, Ra’anana',from:[32.18,34.87],zone:'Sharon',active:true})
    for(const uid of ['driver','driver2','independent'])await run(uid,'start',{zone:'Sharon',vehicle:'car',location:uid==='driver2'?[32.193,34.892]:[32.18,34.87],radius:15})
   }
   for(const [uid,row] of Object.entries(store.fleetProfiles))if(row.shift){
    row.seen=Date.now()
    const job=Object.values(store.dispatchOrders||{}).find(o=>o.courier===uid&&o.status==='picked')
    if(job)row.location=job.from.map((n,i)=>n+(job.to[i]-n)*Math.min(1,(Date.now()-job.picked)/45000))
   }
   for(const [id,o] of Object.entries(store.dispatchOrders||{}))if(o.auto&&!o.accepted)
    await processAction(db,{uid:'scheduler',scheduler:true},{action:'retryFleet',id})
   const result=await fn(run)
   localStorage.setItem(demoKey,JSON.stringify(store))
   return result
  })
 }
 return async(action,data={})=>{
  if(action==='login'){sessionStorage.presentationActor=data.email.split('@')[0];return {}}
  if(action==='logout'){delete sessionStorage.presentationActor;return {}}
  if(!account())throw Error('Login')
  return transact(run=>run(account(),action,data))
 }
}
`
const js=transport+"\nwindow.dakkaAppleToken='';\n"+['lang','finance','tracking','fleet-map','apple','zones','crew','signature','shop','pos','site','app'].map(name=>read('operations/'+name+'.js').replace(/^export /gm,'').replace(/^import .*$/gm,'')).join('\n')
const css=['style','presentation','tracking','fleet-map','shop','stage'].map(name=>read('operations/'+name+'.css')).join('\n')
const html=read('operations/index.html').split('<script')[0].replace(/<link [^>]+>/g,'').replace('</head>',()=>'<style>'+css+'</style></head>')
fs.writeFileSync('Dakka-Presentation.html',html+'<script type="module">'+js+'</script></body></html>')
