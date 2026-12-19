const assert = require('node:assert/strict')
const fs = require('node:fs')
async function check(){
 const source = fs.readFileSync('public/firebase-config.js','utf8')
 assert.equal(source, fs.readFileSync('Dakka-admin/firebase-config.js','utf8'))
 const load = name => import('data:text/javascript;base64,'+Buffer.from(source).toString('base64')+'#'+name)
 let calls=0
 global.location={hostname:'localhost'}
 global.fetch=async (url,opts)=>{
  calls++
  assert.equal(url,'/__/firebase/init.json')
  assert.equal(opts.redirect,'error')
  assert.equal(opts.credentials,'omit')
  return {ok:true,json:async()=>({projectId:calls===1?'rido-d38ec':'different',apiKey:'demo-key',appId:'fixture'})}
 }
 assert.equal((await load('local')).firebaseConfig.projectId,'demo-dakka')
 assert.equal(calls,0)
 location.hostname='dakka-app.web.app'
 assert.equal((await load('hosted')).firebaseConfig.projectId,'rido-d38ec')
 await assert.rejects(load('wrong'),/Unexpected Firebase/)
 global.fetch=async()=>({ok:false})
 await assert.rejects(load('unavailable'),/unavailable/)
 console.log('PASS isolated emulator, matching Hosting project, wrong project and unavailable config')
}
check().catch(e=>{console.error(e.message);process.exitCode=1})
