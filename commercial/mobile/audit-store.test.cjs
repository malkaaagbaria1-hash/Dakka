'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),audit=require('./audit-store.cjs')
const ctx={app:'123',id:'v1',rows:['he','en-US'].map(locale=>({id:locale,attributes:{locale}}))}
test('market audit reports selection, open reviews and classification without names or identifiers',async()=>{
 const data={
  'apps/123/appInfos':[{id:'draft',attributes:{appStoreState:'PREPARE_FOR_SUBMISSION'}}],
  'appInfos/draft':{attributes:{appStoreAgeRating:'FOUR_PLUS'},relationships:{primaryCategory:{data:{id:'PRIVATE'}},ageRatingDeclaration:{data:null}}},
  'apps/123/appAvailabilityV2':{id:'availability'},
  'appAvailabilities/availability/territoryAvailabilities':['ISR','USA'].map(id=>({attributes:{available:id==='ISR'},relationships:{territory:{data:{id}}}})),
  'apps/123/reviewSubmissions':['COMPLETE','IN_REVIEW','PRIVATE'].map(state=>({attributes:{state,platform:'IOS'}}))
 }
 const get=async(path,fields,options)=>{
  if(path.endsWith('territoryAvailabilities'))assert.deepEqual(options,{version:2,include:'territory',limit:200})
  return data[path]
 }
 const lines=await audit.market(ctx,get)
 assert.doesNotMatch(lines.join(' '),/PRIVATE/)
 assert.match(lines[0],/category=present declaration=absent/)
 assert.equal(lines[1],'MARKET distribution IsraelSelected=true selectedCount=1')
 assert.equal(lines[2],'MARKET review iOSrecords=3 unresolved=2')
 data['apps/123/reviewSubmissions']=[]
 data['appAvailabilities/availability/territoryAvailabilities'].shift()
 const partial=await audit.market(ctx,get)
 assert.equal(partial[1],'MARKET distribution unavailable')
 assert.equal(partial[2],'MARKET review iOSrecords=0 unresolved=0')
})
test('provider and permission failures are not reported as empty records',async()=>{
 const lines=await audit.market(ctx,async()=>{throw Error('PRIVATE')})
 assert.equal(lines.filter(l=>l.endsWith(' unavailable')).length,3)
 assert.doesNotMatch(lines.join(' '),/PRIVATE/)
})
test('isolated transport uses GET only, rejects redirects and suppresses remote error text',async t=>{
 const {generateKeyPairSync}=require('node:crypto')
 const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const env={...process.env,APP_STORE_CONNECT_KEY_IDENTIFIER:'test',APP_STORE_CONNECT_ISSUER_ID:'test',
  APP_STORE_CONNECT_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'}).replace(/\n/g,'\\n')}
 const original=process.env
 t.after(()=>{process.env=original})
 process.env=env
 const http=t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(url.origin,'https://api.appstoreconnect.apple.com')
  assert.equal(opts.method,'GET')
  assert.equal(opts.redirect,'error')
  return {ok:false,status:403,statusText:'PRIVATE'}
 })
 const lines=await audit.coverage(ctx)
 assert.equal(http.mock.callCount(),5)
 assert.equal(lines.filter(l=>l.endsWith(' HTTP 403 unavailable')).length,5)
 assert.doesNotMatch(lines.join(' '),/PRIVATE/)
 const fs=require('node:fs'),path=require('node:path')
 const filename=path.resolve('fixture-not-on-disk.p8')
 const originalRead=fs.readFileSync,originalStat=fs.lstatSync
 const pem=env.APP_STORE_CONNECT_PRIVATE_KEY.replace(/\\n/g,'\n')
 t.mock.method(fs,'lstatSync',(file,...args)=>file===filename?{size:pem.length,isFile:()=>true}:originalStat(file,...args))
 t.mock.method(fs,'readFileSync',(file,...args)=>file===filename?pem:originalRead(file,...args))
 env.APP_STORE_CONNECT_PRIVATE_KEY_DATA=pem
 for(const source of ['@file:'+filename,'@env:APP_STORE_CONNECT_PRIVATE_KEY_DATA']){
  env.APP_STORE_CONNECT_PRIVATE_KEY=source
  assert.equal((await audit.coverage(ctx)).filter(l=>l.endsWith(' HTTP 403 unavailable')).length,5)
 }
 for(const source of ['@file:relative','@env:OTHER','PRIVATE']){
  env.APP_STORE_CONNECT_PRIVATE_KEY=source
  const result=await audit.coverage(ctx)
  assert.equal(result.filter(l=>l.endsWith(' key input unavailable')).length,5)
  assert.doesNotMatch(result.join(' '),/PRIVATE|relative|OTHER/)
 }
 delete env.APP_STORE_CONNECT_KEY_IDENTIFIER
 assert.equal((await audit.coverage(ctx)).filter(l=>l.endsWith(' integration unavailable')).length,5)
 assert.equal(http.mock.callCount(),15)
})
test('only report processing counts and presence, never private fields',async()=>{
 const calls=[]
 const lines=await audit.coverage(ctx,async(path,fields)=>{
  calls.push([path,fields])
  switch(path){
   case 'appStoreVersions/v1/build':return {attributes:{version:'10',processingState:'VALID',expired:false}}
   case 'appStoreVersions/v1/appStoreReviewDetail':return {attributes:{contactEmail:'PRIVATE',demoAccountRequired:true,demoAccountName:'PRIVATE',notes:'PRIVATE'}}
   case 'apps/123/appInfos':return [{id:'draft',attributes:{appStoreState:'PREPARE_FOR_SUBMISSION'}}]
   case 'appInfos/draft/appInfoLocalizations':return [{attributes:{locale:'he',name:'PRIVATE',privacyPolicyUrl:'PRIVATE'}}]
   case 'appStoreVersionLocalizations/he/appScreenshotSets':return [{id:'set1',attributes:{screenshotDisplayType:'APP_IPHONE_67'}}]
   case 'appScreenshotSets/set1/appScreenshots':return ['COMPLETE','FAILED'].map(state=>({attributes:{assetDeliveryState:{state}}}))
   case 'appStoreVersionLocalizations/en-US/appScreenshotSets':return []
   default:throw Error()
  }
 })
 assert.doesNotMatch(JSON.stringify(calls),/password/i)
 assert.equal(calls.length,7)
 assert.deepEqual(lines,[
  'DRAFT build linked=true build10=true valid=true unexpired=true',
  'DRAFT review contactComplete=false demoRequired=true demoName=true notes=true',
  'DRAFT appInfo he name=true subtitle=false privacy=true / en-US missing or ambiguous',
  'DRAFT he screenshots APP_IPHONE_67 complete=1/2',
  'DRAFT en-US screenshots no sets'])
})
test('distinguish absent and inaccessible resources and block unsafe identifiers',async()=>{
 const calls=[]
 const lines=await audit.coverage({...ctx,rows:[{id:'../x',attributes:{locale:'he'}}]},async path=>{
  calls.push(path)
  if(path.endsWith('/build'))return null
  throw Error('PRIVATE')
 })
 assert.equal(calls.length,3)
 assert.equal(lines[0],'DRAFT build unlinked')
 assert.equal(lines.filter(l=>l.endsWith(' unavailable')).length,4)
 assert.doesNotMatch(lines.join(' '),/PRIVATE/)
 await assert.rejects(audit.coverage({...ctx,id:undefined},()=>assert.fail()))
})
function inspect({app={},v={},id='version-1',duplicate=false,rows=[]}={}){
 const data={id,attributes:{platform:'IOS',versionString:'1.0',releaseType:'MANUAL',appStoreState:'PREPARE_FOR_SUBMISSION',...v}}
 return audit((...args)=>{
  switch(args.join(' ')){
   case 'apps list --bundle-id-identifier app.dakka.delivery --strict-match-identifier':
    return [{id:'123',attributes:{bundleId:'app.dakka.delivery',...app}}]
   case 'apps app-store-versions 123':return duplicate?[data,data]:[data]
   case 'app-store-versions localizations version-1':return rows.map(attributes=>({attributes}))
   default:assert.fail('Unexpected operation')
  }
 })
}
test('read only, no raw values and no default release assumption',()=>{
 const lines=inspect({v:{copyright:'PRIVATE',releaseType:'PRIVATE'},rows:[{locale:'he',description:'PRIVATE',keywords:'שליח',supportUrl:'PRIVATE'}]})
 assert.deepEqual(lines,['DRAFT iOS 1.0 state=PREPARE_FOR_SUBMISSION release=UNKNOWN copyright=true',
  'DRAFT he empty=marketingUrl,promotionalText keywordBytes=8','DRAFT en missing locale'])
 assert.match(inspect()[0],/release=MANUAL/)
 assert.match(inspect({v:{releaseType:'AFTER_APPROVAL'}})[0],/release=AFTER_APPROVAL/)
})
test('never fall back to a different app or ambiguous version',()=>{
 assert.throws(()=>inspect({app:{bundleId:'other'}}))
 assert.throws(()=>inspect({duplicate:true}))
 assert.throws(()=>inspect({id:'--help'}))
 for(const v of [{platform:'MAC_OS'},{versionString:'1.1'}])assert.match(inspect({v})[0],/not found/)
})
