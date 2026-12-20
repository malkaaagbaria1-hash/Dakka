'use strict'
// Pilot administration (run on the server machine only).
//   node local/pilot-admin.cjs setup                      -> platform admin + first delivery company manager
//   node local/pilot-admin.cjs add-manager "<company>" <email>
//   node local/pilot-admin.cjs reset <email>               -> new one-time password, signs out all devices
//   node local/pilot-admin.cjs backup                      -> consistent copy in data/backups/
//   node local/pilot-admin.cjs list
//   node local/pilot-admin.cjs leads                       -> contact requests from the public site
// Passwords are printed once on this screen. Share them in person; users should change them after first login.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const dataDir=path.resolve(process.env.DAKKA_DATA_DIR||path.resolve(__dirname,'../data'))
fs.mkdirSync(dataDir,{recursive:true})
const store=require('./store.cjs')(path.join(dataDir,'dakka.sqlite'))
const {db,run}=store
db.exec('CREATE TABLE IF NOT EXISTS accounts(email TEXT PRIMARY KEY,uid TEXT UNIQUE,salt TEXT,password TEXT,admin INTEGER DEFAULT 0)')
// Easy to read and retype: no I/l/1/O/0, grouped, always has letters and digits (~62 bits).
const SAFE='abcdefghjkmnpqrstuvwxyz23456789'
const password=()=>{const pick=n=>Array.from({length:n},()=>SAFE[crypto.randomInt(SAFE.length)]).join('');return 'Dk'+[pick(4),pick(4),pick(4)].join('-')+'7'}
function create(email,admin=false){
 email=email.trim().toLowerCase()
 if(!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email))throw Error('Invalid email: '+email)
 if(db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))throw Error('Exists: '+email)
 const pw=password(),salt=crypto.randomUUID(),uid=crypto.randomUUID()
 db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').run(email,uid,salt,crypto.scryptSync(pw,salt,32).toString('hex'),admin?1:0)
 return {uid,pw,email}
}
async function main([cmd,...args]){
 if(cmd==='setup'){
  if(db.prepare('SELECT count(*) n FROM accounts WHERE admin=1').get().n)throw Error('Already set up. Use add-manager.')
  const adminEmail=args[0]||'admin@dakka.local'
  const a=create(adminEmail,true)
  await run({uid:a.uid,verified:true},{action:'register',role:'customer',name:'Dakka Platform'})
  console.log('Platform admin   '+a.email+'   '+a.pw)
  return
 }
 if(cmd==='add-manager'){
  const [company,email]=args
  if(!company||!email)throw Error('Usage: add-manager "<company>" <email>')
  const m=create(email)
  await run({uid:m.uid,verified:true},{action:'register',role:'manager',name:company})
  console.log('Delivery company manager   '+m.email+'   '+m.pw)
  console.log('Next: sign in, open "Team", create invite links for restaurants and couriers.')
  return
 }
 if(cmd==='reset'){
  const email=String(args[0]||'').toLowerCase(),row=db.prepare('SELECT uid,salt FROM accounts WHERE email=?').get(email)
  if(!row)throw Error('No such account')
  const pw=password(),salt=crypto.randomUUID()
  if(!store.rotateCredentials(row.uid,row.salt,salt,crypto.scryptSync(pw,salt,32).toString('hex')))throw Error('Account changed, check before retrying')
  console.log('New password   '+email+'   '+pw+'   (all sessions signed out)')
  return
 }
 if(cmd==='backup'){
  const dir=path.join(dataDir,'backups');fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'dakka-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite')
  db.exec("VACUUM INTO '"+file.replace(/'/g,"''")+"'")
  console.log('Backup written: '+file)
  return
 }
 if(cmd==='list'){
  for(const r of db.prepare("SELECT a.email,a.admin,json_extract(d.v,'$.role') role,json_extract(d.v,'$.name') name FROM accounts a LEFT JOIN docs d ON d.c='fleetProfiles' AND d.k=a.uid ORDER BY a.email").all())
   console.log((r.admin?'admin   ':(r.role||'-').padEnd(8))+' '+r.email+'   '+(r.name||''))
  return
 }
 if(cmd==='leads'){
  db.exec('CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, at INTEGER, data TEXT)')
  for(const r of db.prepare('SELECT at,data FROM leads ORDER BY at DESC LIMIT 200').all()){const l=JSON.parse(r.data);console.log(new Date(r.at).toISOString().slice(0,16),l.kind.padEnd(10),l.name,'|',l.phone,'|',l.email,'|',l.company,'|',l.message)}
  return
 }
 console.log(fs.readFileSync(__filename,'utf8').split('\n').slice(1,8).join('\n'))
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
