'use strict'
const {execFileSync}=require('node:child_process')
const bundle='app.dakka.delivery'
function read(...args){
 return JSON.parse(execFileSync('app-store-connect',[...args,'--json'],{stdio:['ignore','pipe','pipe'],timeout:60000,maxBuffer:8388608}))
}
function betaState(rows,get,version){
 if(!['8','9','10'].includes(version))throw Error()
 const candidates=rows.filter(row=>row.attributes.version===version)
 if(candidates.length!==1)throw Error()
 const {id,attributes}=candidates[0]
 if(typeof id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/.test(id)||attributes.expired!==false||attributes.processingState!=='VALID')throw Error()
 const one=x=>Array.isArray(x)?(x.length===1?x[0]:null):x
 const release=one(get('builds','pre-release-version',id))?.attributes
 if(release?.platform!=='IOS'||release.version!=='1.0')throw Error()
 const beta=one(get('builds','beta-details',id))?.attributes
 const state=beta?.internalBuildState
 if(!['PROCESSING','PROCESSING_EXCEPTION','MISSING_EXPORT_COMPLIANCE','READY_FOR_BETA_TESTING','IN_BETA_TESTING','EXPIRED','IN_EXPORT_COMPLIANCE_REVIEW','INVALID','WAITING_FOR_EXPORT_COMPLIANCE_REVIEW','NOT_AVAILABLE'].includes(state))throw Error()
 return 'Apple iOS 1.0 ('+version+') internal state '+state
}
function report(get=read,inspectBeta=false){
 const apps=get('apps','list','--bundle-id-identifier',bundle,'--strict-match-identifier')
 if(!Array.isArray(apps)||apps.length!==1||apps[0].attributes.bundleId!==bundle||!/^\d+$/.test(apps[0].id))throw Error()
 const rows=get('builds','list','--app-id',apps[0].id)
 if(!Array.isArray(rows)||!rows.length)throw Error()
 const result=[]
 for(const {attributes:a} of rows.sort((a,b)=>Date.parse(b.attributes.uploadedDate)-Date.parse(a.attributes.uploadedDate)).slice(0,5)){
  if(!/^\d{1,9}$/.test(a.version)||!['PROCESSING','FAILED','INVALID','VALID'].includes(a.processingState))continue
  result.push('Apple build '+a.version+' state '+a.processingState+(a.expired?' expired':''))
 }
 if(!result.length)throw Error()
 if(['9','10'].includes(inspectBeta)){
  const exact=rows.filter(row=>row.attributes.version===inspectBeta)
  if(!exact.length)return [...result,'Apple build '+inspectBeta+' not visible in inventory yet. Do not upload again.']
  if(exact.length===1&&['PROCESSING','FAILED','INVALID'].includes(exact[0].attributes.processingState)){
   return ['Apple build '+inspectBeta+' state '+exact[0].attributes.processingState]
  }
 }
 if(inspectBeta)result.push(betaState(rows,get,inspectBeta===true?'8':inspectBeta))
 return result
}
module.exports=report
if(require.main===module)try{
 const args=process.argv.slice(2)
 if(args.length>1||args.length===1&&!/^--beta-(?:8|9|10)$/.test(args[0]))throw Error()
 console.log(report(read,args[0]?.slice(7)).join('\n'))
}catch{console.error('Could not verify Apple status. Do not retry upload.');process.exitCode=1}
