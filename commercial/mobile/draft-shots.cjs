'use strict'
const audit=require('./audit-store.cjs')
const {apple,appleHeaders,identifier}=audit
const {createHash}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const display='APP_IPHONE_67'
const pins=[
 ['he','HE','91a69759bd1b7012675ef047fd085201bc50d35460a4447632ce7ea87471f3bd'],
 ['en-US','EN','52bda6f2ea0c8a4638edb27fa0a990a9b374027dcab8a2bfe7b198580827a937']
]
const digest=(algorithm,data)=>createHash(algorithm).update(data).digest('hex')
function ensure(ok){if(!ok)throw Error()}
function files(rows){
 return pins.map(([tag,name,pin])=>{
  const matches=rows.filter(row=>row.attributes.locale===tag)
  ensure(matches.length===1)
  const bytes=require('node:fs').readFileSync(require('node:path').join(__dirname,'store-art','iphone',name+'.png'))
  ensure(digest('sha256',bytes)===pin&&bytes.readUInt32BE(16)===1320&&bytes.readUInt32BE(20)===2868&&bytes[25]===2)
  return {tag,locale:identifier(matches[0].id),bytes,checksum:digest('md5',bytes)}
 })
}
async function mutate(path,data){
 ensure(/^appScreenshotSets$|^appScreenshots(\/[a-zA-Z0-9-]+)?$/.test(path))
 const response=await fetch('https://api.appstoreconnect.apple.com/v1/'+path,{
  method:path.includes('/')?'PATCH':'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{...appleHeaders(),'Content-Type':'application/json'},body:JSON.stringify({data})
 })
 ensure(response.ok)
 return (await response.json()).data
}
async function send(ops,bytes,put=fetch){
 ensure(Array.isArray(ops)&&ops.length>0&&ops.length<=32)
 let offset=0
 const parts=[...ops].sort((a,b)=>a.offset-b.offset).map(op=>{
  const u=new URL(op.url)
  ensure(op.method==='PUT'&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/\.(apple\.com|icloud\.com|mzstatic\.com)$/.test(u.hostname))
  ensure(op.offset===offset&&Number.isSafeInteger(op.length)&&op.length>0)
  offset+=op.length
  const headers=new Headers()
  for(const h of op.requestHeaders||[]){
   ensure(!/^(authorization|cookie|proxy-authorization|host)$/i.test(h.name))
   headers.set(h.name,h.value)
  }
  return {u,headers,body:bytes.subarray(op.offset,offset)}
 })
 ensure(offset===bytes.length)
 for(const {u,headers,body} of parts){
  const r=await put(u,{method:'PUT',redirect:'error',credentials:'omit',headers,body,signal:AbortSignal.timeout(30000)})
  ensure(r.ok)
 }
}
async function run({id,rows},{get=apple,write=mutate,upload=send,wait=pause,log=console.log}={}){
 const base='appStoreVersions/'+identifier(id)
 const guard=async()=>{
  const v=(await get(base,{appStoreVersions:'versionString,platform,releaseType,appStoreState'})).attributes
  ensure(v.platform==='IOS'&&v.versionString==='1.0'&&v.releaseType==='MANUAL'&&v.appStoreState==='PREPARE_FOR_SUBMISSION')
  const a=(await get(base+'/build',{builds:'version,processingState,expired'})).attributes
  ensure(a.version==='10'&&a.processingState==='VALID'&&a.expired===false)
 }
 const fields={appScreenshots:'sourceFileChecksum,assetDeliveryState'}
 const inspect=async file=>{
  const sets=await get('appStoreVersionLocalizations/'+file.locale+'/appScreenshotSets',{appScreenshotSets:'screenshotDisplayType'})
  const targets=sets.filter(s=>s.attributes.screenshotDisplayType===display)
  ensure(targets.length<=1)
  if(!targets.length)return {}
  const set=identifier(targets[0].id)
  const shots=await get('appScreenshotSets/'+set+'/appScreenshots',fields)
  ensure(Array.isArray(shots)&&shots.length<=1)
  if(!shots.length)return {set}
  const a=shots[0].attributes
  ensure(a.sourceFileChecksum?.toLowerCase()===file.checksum&&a.assetDeliveryState?.state==='COMPLETE')
  return {set,complete:true}
 }
 const images=files(rows)
 await guard()
 for(const file of images)await inspect(file)
 for(const file of images){
  await guard()
  let state=await inspect(file)
  if(state.complete){log('SHOTS '+file.tag+' already verified');continue}
  if(!state.set){
   log('SHOTS '+file.tag+' creating empty set')
   const created=await write('appScreenshotSets',{type:'appScreenshotSets',attributes:{screenshotDisplayType:display},
    relationships:{appStoreVersionLocalization:{data:{type:'appStoreVersionLocalizations',id:file.locale}}}})
   state=await inspect(file)
   ensure(state.set===identifier(created.id)&&!state.complete)
  }
  log('SHOTS '+file.tag+' reserving image')
  const shot=await write('appScreenshots',{type:'appScreenshots',attributes:{fileName:'Dakka-MapKit-'+file.tag+'.png',fileSize:file.bytes.length},
   relationships:{appScreenshotSet:{data:{type:'appScreenshotSets',id:state.set}}}})
  const sid=identifier(shot.id)
  log('SHOTS '+file.tag+' uploading')
  await upload(shot.attributes.uploadOperations,file.bytes)
  log('SHOTS '+file.tag+' committing')
  await write('appScreenshots/'+sid,{type:'appScreenshots',id:sid,attributes:{uploaded:true,sourceFileChecksum:file.checksum}})
  for(let attempt=0;attempt<12;attempt++){
   const status=(await get('appScreenshots/'+sid,fields)).attributes.assetDeliveryState.state
   if(status==='COMPLETE')break
   ensure(status!=='FAILED')
   await wait(3000)
  }
  ensure((await inspect(file)).complete)
  log('SHOTS '+file.tag+' COMPLETE checksum verified')
 }
 await guard()
 log('SHOTS manual draft build 10 verified')
}
module.exports={run,files,send}
if(require.main===module)(async()=>{
 ensure(process.argv.length===3&&process.argv[2]==='--add-mapkit')
 const context={}
 audit(undefined,context)
 await run(context)
})().catch(()=>{console.error('SHOTS incomplete. Inspect inventory before retry.');process.exitCode=1})
