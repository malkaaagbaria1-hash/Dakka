'use strict'
const audit=require('./audit-store.cjs')
const {identifier,apple,appleHeaders}=audit
const origin='https://api.appstoreconnect.apple.com/v1/'
const requireState=(ok,reason)=>{if(!ok)throw new Blocked(reason)}
class Blocked extends Error{}
async function attach(draft,build){
 const response=await fetch(origin+'appStoreVersions/'+identifier(draft)+'/relationships/build',{
  method:'PATCH',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{...appleHeaders(),'Content-Type':'application/json'},
  body:JSON.stringify({data:{type:'builds',id:identifier(build)}})
 })
 return response.status===204
}
async function run({app,id},get,write){
 const base='appStoreVersions/'+identifier(id)
 const builds=await get('apps/'+identifier(app)+'/builds',{builds:'version,processingState,expired,buildAudienceType'})
 const choices=builds.filter(b=>b.attributes.version==='10')
 requireState(choices.length===1,'build not unique')
 const build=identifier(choices[0].id),a=choices[0].attributes
 requireState(a.processingState==='VALID'&&a.expired===false,'processing or expiry')
 requireState(a.buildAudienceType==='APP_STORE_ELIGIBLE','store eligibility not confirmed')
 const train=await get('builds/'+build+'/preReleaseVersion',{preReleaseVersions:'version,platform'})
 requireState(train.attributes.version==='1.0'&&train.attributes.platform==='IOS','wrong train')
 const check=async()=>{
  const draft=await get(base,{appStoreVersions:'versionString,platform,releaseType,appStoreState'})
  const v=draft.attributes
  requireState(draft.id===id&&v.versionString==='1.0'&&v.platform==='IOS'&&v.releaseType==='MANUAL'&&v.appStoreState==='PREPARE_FOR_SUBMISSION','draft changed')
  const linked=await get(base+'/build',{builds:'version'})
  if(linked===null)return false
  requireState(linked.id===build&&linked.attributes.version==='10','existing selection protected')
  return true
 }
 if(await check())return 'already linked, manual release verified'
 if(!write)return 'eligible and unlinked, no changes'
 let acknowledged=false
 try{acknowledged=await write(id,build)}catch{}
 requireState(await check(),'link not verified, inspect before retry')
 return acknowledged?'linked build 10, manual release verified':'link confirmed by readback, manual release verified'
}
module.exports={run,attach}
if(require.main===module)(async()=>{
 const apply=process.argv.length===3&&process.argv[2]==='--attach-10'
 if(!apply&&process.argv.length!==2)throw Error()
 const context={}
 audit(undefined,context)
 console.log('LINK '+await run(context,apple,apply?attach:null))
})().catch(e=>{
 console.error('LINK '+(e instanceof Blocked?e.message:'check incomplete, inspect draft before retry'))
 process.exitCode=1
})
