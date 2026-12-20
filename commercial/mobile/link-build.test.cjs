'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {run,attach}=require('./link-build.cjs')
const ctx={id:'draft',app:'123'}
function fixture({draft={},build={},train={},existing=null,duplicate=false,timeout=false,ignore=false}={}){
 const writes=[]
 const candidate={id:'target',attributes:{version:'10',expired:false,processingState:'VALID',buildAudienceType:'APP_STORE_ELIGIBLE',...build}}
 const get=async path=>{
  switch(path){
   case 'apps/123/builds':return duplicate?[candidate,candidate]:[candidate]
   case 'builds/target/preReleaseVersion':return {attributes:{version:'1.0',platform:'IOS',...train}}
   case 'appStoreVersions/draft':return {id:'draft',attributes:{platform:'IOS',versionString:'1.0',releaseType:'MANUAL',appStoreState:'PREPARE_FOR_SUBMISSION',...draft}}
   case 'appStoreVersions/draft/build':return existing
   default:throw Error()
  }
 }
 const write=async(...args)=>{
  writes.push(args)
  if(!ignore)existing=candidate
  if(timeout)throw Error()
  return true
 }
 return {writes,go:(apply=true)=>run(ctx,get,apply?write:null)}
}
test('readback on ambiguous response and only one attachment across runs',async()=>{
 for(const timeout of [true,false]){
  const f=fixture({timeout})
  assert.match(await f.go(false),/no changes/)
  assert.equal(f.writes.length,0)
  assert.match(await f.go(),/manual release verified/)
  assert.match(await f.go(),/already linked/)
  assert.deepEqual(f.writes,[['draft','target']])
 }
 const failed=fixture({ignore:true})
 await assert.rejects(failed.go(),/not verified/)
 assert.equal(failed.writes.length,1)
})
test('protect existing selection, nonmanual versions and ineligible builds',async()=>{
 for(const x of [{existing:{id:'other'}},{duplicate:true},{draft:{releaseType:'AFTER_APPROVAL'}},
  {draft:{appStoreState:'IN_REVIEW'}},{draft:{versionString:'1.1'}},{build:{expired:true}},
  {build:{processingState:'PROCESSING'}},{build:{version:'9'}},{build:{buildAudienceType:'INTERNAL_ONLY'}},
  {build:{buildAudienceType:null}},{train:{version:'1.1'}},{train:{platform:'MAC_OS'}}]){
  const f=fixture(x)
  await assert.rejects(f.go())
  assert.deepEqual(f.writes,[])
 }
})
test('only patch build relationship, no declarations, no redirects',async t=>{
 const original=process.env
 t.after(()=>{process.env=original})
 const {privateKey}=require('node:crypto').generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 process.env={...original,APP_STORE_CONNECT_KEY_IDENTIFIER:'test',APP_STORE_CONNECT_ISSUER_ID:'test',
  APP_STORE_CONNECT_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})}
 const http=t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(url,'https://api.appstoreconnect.apple.com/v1/appStoreVersions/draft/relationships/build')
  assert.equal(opts.method,'PATCH')
  assert.equal(opts.redirect,'error')
  assert.deepEqual(JSON.parse(opts.body),{data:{type:'builds',id:'target'}})
  return {status:204}
 })
 assert.equal(await attach('draft','target'),true)
 await assert.rejects(attach('../other','target'))
 assert.equal(http.mock.callCount(),1)
})
