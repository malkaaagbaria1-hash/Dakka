'use strict'
// Isolated pilot server. Synthetic registrations only. No notification sends.
const assert=require('node:assert/strict')
const {execFileSync,spawn}=require('node:child_process')
const {DatabaseSync}=require('node:sqlite')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto')
const cwd=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-reset-'))
const origin='http://127.0.0.1:4387'
const env={PATH:process.env.PATH,PORT:'4387',BIND:'127.0.0.1',DAKKA_PUBLIC_ORIGIN:origin,
 DAKKA_DATA_DIR:dir,DAKKA_SECRETS_DIR:path.join(dir,'isolated')}
function admin(...args){
 const out=execFileSync(process.execPath,['local/pilot-admin.cjs',...args],{cwd,env,stdio:['ignore','pipe','pipe']})
 return out.toString().match(/@\S+\s+(\S+)/)[1]
}
async function api(token,action,data={},status=200){
 const res=await fetch(origin+'/api',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
  headers:{Origin:origin,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify({action,...data})})
 assert.equal(res.status,status,action+' returned '+res.status)
 return res.json()
}
const login=async(email,password)=>(await api('','login',{email,password})).token
const random=()=>crypto.randomBytes(20).toString('base64url')
async function register(token){
 await api(token,'device',{platform:'ios',token:random()})
 await api(token,'device',{platform:'android',token:random()})
 return web(token)
}
async function web(token){
 const endpoint='https://fcm.googleapis.com/'+random()
 await api(token,'pushSubscribe',{subscription:{endpoint,
  keys:{auth:random(),p256dh:crypto.randomBytes(65).toString('base64url')}}})
 return endpoint
}
function atomicity(){
 const {db,rotateCredentials}=require('../local/store.cjs')()
 try{
  db.exec("CREATE TABLE accounts(uid TEXT PRIMARY KEY,salt TEXT,password TEXT); INSERT INTO accounts VALUES('a','old','old');")
  assert.equal(rotateCredentials('a','old','second','second'),true)
  assert.equal(rotateCredentials('a','old','ignored','ignored'),false)
  db.exec(`CREATE TABLE push_subs(uid TEXT);
   INSERT INTO push_subs VALUES('a');
   INSERT INTO docs VALUES('dispatchDevices','test','{"uid":"a"}');
   CREATE TRIGGER reject BEFORE DELETE ON push_subs BEGIN SELECT RAISE(ABORT,'rollback test'); END;`)
  assert.throws(()=>rotateCredentials('a','second','third','third'),/rollback test/)
  assert.equal(db.prepare('SELECT salt FROM accounts').get().salt,'second')
  assert.equal(db.prepare('SELECT count(*) n FROM docs').get().n,1)
  console.log('PASS pre-web-push database, stale rotation refusal and rollback on subscription failure')
 }finally{db.close()}
}
async function run(){
 atomicity()
 const child=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd,env,stdio:['ignore','pipe','ignore']})
 let db
 try{
  await new Promise((ok,no)=>{
   const t=setTimeout(()=>no(Error('startup timeout')),10000)
   child.stdout.on('data',buf=>{if(buf.toString().includes(origin)){clearTimeout(t);ok()}})
   child.once('exit',()=>{clearTimeout(t);no(Error('startup failed'))})
  })
  const a='alpha@example.test',b='beta@example.test'
  const current=admin('add-manager','Alpha',a),other=admin('add-manager','Beta',b)
  const first=await login(a,current),second=await login(a,current),neighbor=await login(b,other)
  db=new DatabaseSync(path.join(dir,'dakka.sqlite'),{readOnly:true})
  function counts(email){
   const {uid}=db.prepare('SELECT uid FROM accounts WHERE email=?').get(email)
   return [db.prepare("SELECT count(*) n FROM docs WHERE c='dispatchDevices' AND json_extract(v,'$.uid')=?").get(uid).n,
    db.prepare('SELECT count(*) n FROM push_subs WHERE uid=?').get(uid).n]
  }
  await register(first);const neighborEndpoint=await register(neighbor)
  const password=random()+'D7'
  await api(first,'password',{current:random(),password},401)
  assert.deepEqual(counts(a),[2,1])
  const fresh=(await api(first,'password',{current,password})).token
  await api(second,'board',{},401)
  await api(first,'board',{},401)
  await api(fresh,'board')
  assert.deepEqual(counts(a),[0,0])
  assert.deepEqual(counts(b),[2,1])
  console.log('PASS password change revokes old sessions and push grants for one account')
  await register(fresh)
  assert.deepEqual(counts(a),[2,1])
  const replacement=admin('reset',a)
  await api(fresh,'board',{},401)
  assert.deepEqual(counts(a),[0,0])
  await api(await login(a,replacement),'board')
  await api(neighbor,'board')
  assert.deepEqual(counts(b),[2,1])
  console.log('PASS operator reset, new login and independent tenant registrations')
  const session=await login(a,replacement)
  const endpoint=await web(session)
  await web(session)
  await api(session,'logout',{webEndpoint:endpoint})
  await api(session,'board',{},401)
  assert.deepEqual(counts(a),[0,1])
  await api(await login(a,replacement),'logout',{webEndpoint:neighborEndpoint})
  assert.deepEqual(counts(b),[2,1])
  console.log('PASS logout detaches only this browser for the authenticated account')
  const manager=await login(a,replacement)
  const {code}=await api(manager,'invite',{role:'courier'})
  const email='courier@example.test',pw=random()+'K7a'
  await api('','signupInvite',{code,email,password:pw,name:'Review Courier',terms:true})
  const courier=await login(email,pw),tablet=await login(email,pw)
  const uid=db.prepare('SELECT uid FROM accounts WHERE email=?').get(email).uid
  await register(courier)
  await api(manager,'deleteAccount',{current:replacement},409)
  await api(courier,'deleteAccount',{current:random()},401)
  assert.deepEqual(counts(email),[2,1])
  assert.equal((await api(courier,'deleteAccount',{current:pw})).deleted,true)
  for(const token of [courier,tablet])await api(token,'board',{},401)
  await api('','login',{email,password:pw},401)
  assert.equal(db.prepare('SELECT count(*) n FROM push_subs WHERE uid=?').get(uid).n,0)
  assert.equal(db.prepare("SELECT count(*) n FROM docs WHERE c='dispatchDevices' AND json_extract(v,'$.uid')=?").get(uid).n,0)
  const profile=JSON.parse(db.prepare("SELECT v FROM docs WHERE c='fleetProfiles' AND k=?").get(uid).v)
  assert.ok(profile.deleted)
  assert.equal(profile.name,'Deleted user')
  console.log('PASS active member protects manager, courier deletion invalidates both sessions and all notification grants')
  assert.equal((await api(manager,'deleteAccount',{current:replacement})).deleted,true)
  await api(manager,'board',{},401)
  await api('','login',{email:a,password:replacement},401)
  await api(neighbor,'board')
  assert.deepEqual(counts(b),[2,1])
  console.log('PASS deleted member history does not prevent fleet owner deletion, other tenant unchanged')
 }finally{db?.close();child.kill()}
}
run().catch(e=>{console.error(e.name,e.message);process.exitCode=1})
