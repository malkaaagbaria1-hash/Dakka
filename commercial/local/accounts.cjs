const crypto=require('node:crypto')
async function provision(store,mode,print=console.log){
 const {run,db}=store
 db.exec('CREATE TABLE IF NOT EXISTS accounts(email TEXT PRIMARY KEY,uid TEXT UNIQUE,salt TEXT,password TEXT,admin INTEGER DEFAULT 0)')
 if(mode==='local'||db.prepare('SELECT count(*) n FROM accounts').get().n)return
 const users={}
 for(const [name,role,title] of [['manager','manager','Dakka Logistics'],['business','business','Olive Kitchen'],['driver','courier','Driver 01'],['driver2','courier','Driver 02'],['customer','customer','Express 01'],['independent','courier','Independent 01'],['admin','customer','Platform']]){
  const password=mode==='sample'?'Dakka-Show-24':crypto.randomBytes(16).toString('base64url')
  const salt=crypto.randomUUID(),uid=crypto.randomUUID(),email=name+'@example.test'
  db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').run(email,uid,salt,crypto.scryptSync(password,salt,32).toString('hex'),Number(name==='admin'))
  users[name]={uid,verified:true,admin:name==='admin'}
  await run(users[name],{action:'register',role,name:title})
  if(mode==='pilot')print(email+'   '+password)
 }
 for(const [name,role] of [['driver','courier'],['driver2','courier'],['business','business']]){
  const {code}=await run(users.manager,{action:'invite',role})
  await run(users[name],{action:'join',code})
 }
 await run(users.manager,{action:'settings',id:users.business.uid,address:mode==='sample'?'Ahuza 100, Ra’anana':'—',pos:'none',dispatch:'auto',base:1800,rate:250,share:80,market:true})
 if(mode==='sample'){
  for(const name of ['driver','driver2','independent'])await run(users[name],{action:'start',zone:'Sharon',vehicle:'car',radius:15,location:name==='driver2'?[32.193,34.892]:[32.18,34.87]})
 }
}
module.exports={provision}
