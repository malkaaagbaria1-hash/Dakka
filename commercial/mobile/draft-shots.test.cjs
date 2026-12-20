'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {run,send,files}=require('./draft-shots.cjs')
const ctx={id:'draft',rows:['he','en-US'].map(id=>({id,attributes:{locale:id}}))}
function fixture({manual=true,existing=false,valid=true,fail=false}={}){
 const sets=new Set(),images=new Map(),writes=[]
 if(existing){sets.add('en-US');images.set('en-US',{sourceFileChecksum:'other'})}
 async function get(path){
  const [resource,id,rel]=path.split('/')
  if(resource==='appStoreVersions')return {attributes:rel==='build'?{version:valid?'10':'8',expired:false,processingState:'VALID'}:
   {platform:'IOS',versionString:'1.0',releaseType:manual?'MANUAL':'AFTER_APPROVAL',appStoreState:'PREPARE_FOR_SUBMISSION'}}
  if(resource==='appStoreVersionLocalizations')return sets.has(id)?[{id,attributes:{screenshotDisplayType:'APP_IPHONE_67'}}]:[]
  if(resource==='appScreenshotSets')return images.has(id)?[{attributes:images.get(id)}]:[]
  if(resource==='appScreenshots')return {attributes:images.get(id)}
  throw Error()
 }
 async function write(path,data){
  writes.push(path)
  if(path==='appScreenshotSets'){
   const id=data.relationships.appStoreVersionLocalization.data.id
   sets.add(id)
   return {id}
  }
  if(path==='appScreenshots')return {id:data.relationships.appScreenshotSet.data.id,attributes:{}}
  assert.equal(path,'appScreenshots/'+data.id)
  images.set(data.id,{...data.attributes,assetDeliveryState:{state:fail?'FAILED':'COMPLETE'}})
 }
 return {writes,go:()=>run(ctx,{get,write,upload:async()=>{},log:()=>{}})}
}
test('pinned original RGB captures and one verified addition per localization',async()=>{
 const f=fixture()
 assert.equal(files(ctx.rows).length,2)
 await f.go()
 await f.go()
 assert.deepEqual(f.writes,['appScreenshotSets','appScreenshots','appScreenshots/he','appScreenshotSets','appScreenshots','appScreenshots/en-US'])
})
test('no changes on protected content, wrong selection or automatic release',async()=>{
 for(const config of [{existing:true},{manual:false},{valid:false}]){
  const f=fixture(config)
  await assert.rejects(f.go())
  assert.equal(f.writes.length,0)
 }
 const failed=fixture({fail:true})
 await assert.rejects(failed.go())
 await assert.rejects(failed.go())
 assert.equal(failed.writes.length,3)
})
test('validate all chunks before transfer and isolate storage headers',async()=>{
 const op={method:'PUT',url:'https://upload.apple.com/test',offset:0,length:1}
 const bytes=Buffer.from('ab'),sent=[]
 const put=async(url,options)=>{
  assert.equal(options.headers.has('Authorization'),false)
  assert.equal(options.redirect,'error')
  sent.push(options.body.toString())
  return {ok:true}
 }
 for(const bad of [{offset:0},{length:2},{method:'POST'},{url:'https://apple.com.invalid/'},{requestHeaders:[{name:'Authorization',value:'bad'}]}]){
  await assert.rejects(send([op,{...op,offset:1,...bad}],bytes,put))
 }
 assert.deepEqual(sent,[])
 await send([{...op,offset:1},op],bytes,put)
 assert.deepEqual(sent,['a','b'])
})
