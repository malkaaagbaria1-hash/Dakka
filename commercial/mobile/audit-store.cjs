'use strict'
// Only list operations. Never emit raw metadata, identifiers or CLI error contents.
const {execFileSync}=require('node:child_process')
const bundle='app.dakka.delivery'
const read=(...args)=>JSON.parse(execFileSync('app-store-connect',[...args,'--json'],{
 stdio:['ignore','pipe','pipe'],timeout:45000,maxBuffer:4194304
}))
function audit(get=read){
 const apps=get('apps','list','--bundle-id-identifier',bundle,'--strict-match-identifier')
 if(!Array.isArray(apps)||apps.length!==1||apps[0].attributes.bundleId!==bundle||!/^\d+$/.test(apps[0].id))throw Error()
 const versions=get('apps','app-store-versions',apps[0].id)
 if(!Array.isArray(versions))throw Error()
 const hits=versions.filter(({attributes:a})=>a.platform==='IOS'&&a.versionString==='1.0')
 if(!hits.length)return ['DRAFT iOS 1.0 not found, no change made']
 if(hits.length!==1||!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/.test(hits[0].id))throw Error()
 const {attributes:v,id}=hits[0]
 const state=['PREPARE_FOR_SUBMISSION','READY_FOR_REVIEW','WAITING_FOR_REVIEW','IN_REVIEW','REJECTED','PENDING_DEVELOPER_RELEASE'].includes(v.appStoreState)?v.appStoreState:'OTHER'
 const release=['MANUAL','AFTER_APPROVAL','SCHEDULED'].includes(v.releaseType)?v.releaseType:'UNKNOWN'
 const present=value=>typeof value==='string'&&value.trim().length>0
 const result=['DRAFT iOS 1.0 state='+state+' release='+release+' copyright='+present(v.copyright)]
 const rows=get('app-store-versions','localizations',id)
 if(!Array.isArray(rows))throw Error()
 for(const language of ['he','en']){
  const locales=rows.map(r=>r.attributes).filter(a=>typeof a.locale==='string'&&a.locale.split('-')[0]===language)
  if(!locales.length)result.push('DRAFT '+language+' missing locale')
  for(const a of locales){
   const tag=['he','he-IL','en-US','en-GB','en-AU','en-CA'].includes(a.locale)?a.locale:language
   const missing=['description','keywords','supportUrl','marketingUrl','promotionalText'].filter(k=>!present(a[k]))
   const bytes=present(a.keywords)?Buffer.byteLength(a.keywords):0
   result.push('DRAFT '+tag+' empty='+(missing.join(',')||'none')+' keywordBytes='+bytes)
  }
 }
 return result
}
module.exports=audit
if(require.main===module)try{
 if(process.argv.length!==2)throw Error()
 for(const line of audit())console.log(line)
}catch{console.error('DRAFT read unavailable. No changes made.');process.exitCode=1}
