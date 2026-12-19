'use strict'
// Fresh Node processes, private synthetic SQLite files and a local callback fixture.
// Never read a deployment database, contact a merchant or accept a database path.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createHash}=require('node:crypto')

async function worker(){
 const assert=require('node:assert/strict')
 const [phase,file]=process.argv.slice(1)
 const times={seed:0,restart:1000,hold:30000,restore:60000,settled:7200000}
 Date.now=()=>1800000000000+times[phase]
 const store=require('./local/store.cjs')(file)
 const {db}=store
 const user={uid:'rehearsal',verified:true}
 const run=data=>store.run(user,data)
 const origin='https://merchant.example',callback=origin+'/status?shop=original'
 const sent=[]
 const hub=require('./local/pos.cjs')({store,callbackOrigins:[origin],fetchImpl:async(url,options)=>{
  const body=JSON.parse(options.body)
  const connection=db.prepare('SELECT secret FROM pos_connections').get()
  sent.push([url,body.externalId,body.status,hub.verify(connection.secret,options.body,options.headers['X-Dakka-Signature'])])
  return new Response('',{status:phase==='seed'?503:200})
 }})
 const queue=()=>db.prepare('SELECT attempts,done FROM pos_outbox ORDER BY id').all().map(x=>[x.attempts,x.done])
 const send=(connection,type)=>{
  const raw=JSON.stringify({type,externalId:'A',address:{text:'Destination',lat:32.19,lon:34.89}})
  return hub.inbound(connection.id,raw,{'x-dakka-signature':hub.signature(connection.secret,raw)})
 }
 try{
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  const config={provider:'webhook',name:'Fixture',callback,maxPrice:20000}
  if(phase==='seed'){
   await run({action:'register',role:'business',name:'Kitchen'})
   const branch=(await run({action:'branch',name:'Main',address:'Main 1',zone:'test',from:[32.18,34.87]})).id
   const conn=hub.save(user,{...config,branch})
   assert.equal((await send(conn,'order')).status,201)
   await hub.flush()
   assert.deepEqual(sent,[[callback,'A','received',true]])
   assert.equal((await send(conn,'cancel')).status,200)
   assert.deepEqual(queue(),[[1,0],[0,0]])
   return
  }
  const conn=db.prepare('SELECT id,branch,secret FROM pos_connections').get()
  const cfg={...config,id:conn.id,branch:conn.branch}
  assert.equal((await send(conn,'order')).body.duplicate,true)
  assert.equal(db.prepare('SELECT count(*) n FROM pos_orders').get().n,1)
  if(phase==='restart'){
   await hub.flush()
   assert.deepEqual(sent,[])
   assert.deepEqual(queue(),[[1,0],[0,0]])
   hub.save(user,{...cfg,callback:origin+'/status?shop=other'})
   await require('node:sqlite').backup(db,process.argv[3])
  }else if(phase==='hold'){
   await hub.flush()
   assert.deepEqual(sent,[])
   assert.deepEqual(queue(),[[1,0],[0,0]])
   assert(hub.list(user).events.some(x=>x.message.includes('original callback')))
  }else if(phase==='restore'){
   hub.save(user,cfg)
   await hub.flush()
   assert.deepEqual(queue(),[[2,1],[0,0]])
   await hub.flush()
   assert.deepEqual(sent,[[callback,'A','received',true],[callback,'A','cancelled',true]])
   assert.deepEqual(queue(),[[2,1],[1,1]])
  }else{
   await hub.flush()
   assert.deepEqual(sent,[])
   assert.deepEqual(queue(),[[2,1],[1,1]])
  }
 }finally{db.close()}
}

test('POS recovers retry deadlines, pinned callback, FIFO and completed receipts across five processes',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-pos-recovery-'))
 const original=path.join(dir,'fixture.sqlite'),snapshot=path.join(dir,'snapshot.sqlite'),restored=path.join(dir,'restored.sqlite')
 const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 const run=(phase,...paths)=>execFileSync(process.execPath,['-e','('+worker.toString()+')().catch(e=>{console.error(e);process.exitCode=1})',phase,...paths],
  {cwd:path.resolve(__dirname,'..'),timeout:15000})
 run('seed',original)
 run('restart',original,snapshot)
 const hash=digest(snapshot)
 fs.copyFileSync(snapshot,restored,fs.constants.COPYFILE_EXCL)
 assert.equal(digest(restored),hash)
 for(const phase of ['hold','restore','settled'])run(phase,restored)
 assert.equal(digest(snapshot),hash)
})
