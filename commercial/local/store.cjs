const {DatabaseSync}=require('node:sqlite')
const {execute}=require('../functions/operations')
module.exports=function store(path=':memory:',router=null){
 const db=new DatabaseSync(path)
 db.exec('PRAGMA busy_timeout=5000')
 db.exec('CREATE TABLE IF NOT EXISTS docs(c TEXT,k TEXT,v TEXT, PRIMARY KEY(c,k))')
 const read=db.prepare('SELECT v FROM docs WHERE c=? AND k=?')
 const all=db.prepare('SELECT k,v FROM docs WHERE c=?')
 // Only these hard-coded fields enter SQL. Keep tenant filtering inside SQLite.
 const filters=new Map()
 for(const field of ['org','owner','recipient','courier','pool','shift','state','channel','order','fleet']){
  const expr="json_extract(v,'$."+field+"')"
  db.exec('CREATE INDEX IF NOT EXISTS docs_'+field+' ON docs(c,'+expr+') WHERE '+expr+' IS NOT NULL')
  filters.set(field,db.prepare('SELECT k,v FROM docs INDEXED BY docs_'+field+' WHERE c=? AND '+expr+' IS NOT NULL AND '+expr+'=? ORDER BY k'))
 }
 function list(c,field,value){
  const rows=field?filters.get(field).all(c,value):all.all(c)
  return rows.map(r=>({...JSON.parse(r.v),id:r.k}))
 }
 const write=db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?)')
 const remove=db.prepare('DELETE FROM docs WHERE c=? AND k=?')
 let queue=Promise.resolve()
 const listeners=new Set()
 function subscribe(listener){
  listeners.add(listener)
  return ()=>listeners.delete(listener)
 }
 async function run(user,data,now,onSnapshot,guard){
  if(router&&data.action==='quote'){
   const probe=await transaction({...user,routeProbe:true},data,now,undefined,guard)
   if(!probe.routing)return probe // existing POS quote
   const input=JSON.stringify(probe.routing)
   const road=await router(probe.routing)
   if(road)user={...user,road:{input,meters:road.meters,seconds:road.seconds}}
   else user={...user,directInput:input}
  }
  return transaction(user,data,now,onSnapshot,guard)
 }
 function transaction(user,data,now,onSnapshot,guard){
  const job=queue.then(async()=>{
   db.exec(user.routeProbe||['board','admin','status','balance'].includes(data.action)?'BEGIN':'BEGIN IMMEDIATE')
   const writes=[]
   let result
   try{
    // Recheck caller-owned policy inside the transaction, including after routing.
    guard?.()
    result=await execute({
     get:(c,k)=>JSON.parse(read.get(c,k)?.v||'null'),
     list,
     put:(c,k,x)=>writes.push({c,k,x}),
     del:(c,k)=>writes.push({c,k})
    },user,data,now)
    if(writes.length)guard?.()
    for(const {c,k,x} of writes){
     if(x===undefined)remove.run(c,k)
     else write.run(c,k,JSON.stringify(x))
    }
    db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');throw e}
   if(writes.length)for(const notify of listeners){
    try{notify(writes)}catch(e){console.error('Failed to signal board update',e.name)}
   }
   onSnapshot?.(result)
   return result
  })
  queue=job.catch(()=>{})
  return job
 }
 // Notification registrations outlive sessions. Revoke the old device grants
 // in the same transaction as credential rotation, even from the offline CLI.
 function rotateCredentials(uid,oldSalt,salt,digest){
  db.exec('BEGIN IMMEDIATE')
  try{
   const updated=db.prepare('UPDATE accounts SET salt=?,password=? WHERE uid=? AND salt=?').run(salt,digest,uid,oldSalt)
   if(updated.changes!==1){db.exec('ROLLBACK');return false}
   db.prepare("DELETE FROM docs WHERE c='dispatchDevices' AND json_extract(v,'$.uid')=?").run(uid)
   if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='push_subs'").get()){
    db.prepare('DELETE FROM push_subs WHERE uid=?').run(uid)
   }
   db.exec('COMMIT')
   return true
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 return {run,db,subscribe,rotateCredentials}
}
