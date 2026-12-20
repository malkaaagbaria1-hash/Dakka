'use strict'
// Only list operations. Never emit raw metadata, identifiers or CLI error contents.
const {execFileSync}=require('node:child_process')
const bundle='app.dakka.delivery'
const read=(...args)=>JSON.parse(execFileSync('app-store-connect',[...args,'--json'],{
 stdio:['ignore','pipe','pipe'],timeout:45000,maxBuffer:4194304
}))
function audit(get=read,context={}){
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
 Object.assign(context,{app:apps[0].id,id,rows})
 return result
}
function identifier(id){
 if(typeof id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/.test(id))throw Error()
 return id
}
class AuditFailure extends Error{}
// Resolve only the designated integration key. Never log the reference or content.
function signingInput(value){
 try{
  if(value.startsWith('@file:')){
   const fs=require('node:fs'),path=require('node:path')
   const filename=value.slice(6).replace(/^(?:~|\$HOME|\$\{HOME\})\//,()=>require('node:os').homedir()+'/')
   if(!path.isAbsolute(filename))throw Error()
   const stat=fs.lstatSync(filename)
   if(!stat.isFile()||stat.size>16384)throw Error()
   value=fs.readFileSync(filename,'utf8')
  }else if(value.startsWith('@env:')){
   const name=value.slice(5)
   if(!/^APP_STORE_CONNECT_PRIVATE_KEY_[A-Z0-9_]+$/.test(name))throw Error()
   value=process.env[name]
  }
  const key=require('node:crypto').createPrivateKey(value.trim().replace(/\\n/g,'\n'))
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw Error()
  return key
 }catch{throw new AuditFailure('key input')}
}
function appleHeaders(){
 const {APP_STORE_CONNECT_KEY_IDENTIFIER:kid,APP_STORE_CONNECT_ISSUER_ID:iss,APP_STORE_CONNECT_PRIVATE_KEY:pem}=process.env
 if(!kid||!iss||!pem)throw new AuditFailure('integration')
 const key=signingInput(pem)
 const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
 const iat=Math.floor(Date.now()/1000)
 const payload=encode({alg:'ES256',kid,typ:'JWT'})+'.'+encode({iss,iat,exp:iat+180,aud:'appstoreconnect-v1'})
 let sig
 try{sig=require('node:crypto').sign('sha256',Buffer.from(payload),{key,dsaEncoding:'ieee-p1363'})}
 catch{throw new AuditFailure('signing')}
 return {Authorization:'Bearer '+payload+'.'+sig.toString('base64url')}
}
async function apple(path,fields,{version=1,include,limit}={}){
 if(![1,2].includes(version))throw Error()
 const url=new URL('https://api.appstoreconnect.apple.com/v'+version+'/'+path)
 if(include)url.searchParams.set('include',include)
 if(limit)url.searchParams.set('limit',limit)
 for(const [type,names] of Object.entries(fields))url.searchParams.set('fields['+type+']',names)
 const r=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),
  headers:appleHeaders()})
 if(!r.ok)throw new AuditFailure([400,401,403,404,429].includes(r.status)?'HTTP '+r.status:'service')
 const json=await r.json()
 if(json.links?.next||json.data===undefined)throw Error()
 return json.data
}
async function market({app},get=apple){
 const base='apps/'+identifier(app)+'/'
 const lines=[]
 const check=async(label,read)=>{
  try{lines.push('MARKET '+label+' '+await read())}
  catch(e){lines.push('MARKET '+label+(e instanceof AuditFailure?' '+e.message:'')+' unavailable')}
 }
 await check('classification',async()=>{
  const infos=await get(base+'appInfos',{appInfos:'appStoreState'})
  const drafts=infos.filter(i=>i.attributes.appStoreState==='PREPARE_FOR_SUBMISSION')
  if(drafts.length!==1)throw Error()
  const info=await get('appInfos/'+identifier(drafts[0].id),{appInfos:'appStoreAgeRating,primaryCategory,ageRatingDeclaration'},{include:'primaryCategory,ageRatingDeclaration'})
  const present=name=>{
   const data=info.relationships?.[name]?.data
   return data===null?'absent':data?.id?'present':'unknown'
  }
  const rating=info.attributes.appStoreAgeRating
  return 'category='+present('primaryCategory')+' declaration='+present('ageRatingDeclaration')+' ageRating='+
   (rating==null?'absent':/^(FOUR|NINE|TWELVE|THIRTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN)_PLUS$/.test(rating)?rating:'unconfirmed')
 })
 await check('distribution',async()=>{
  const availability=await get(base+'appAvailabilityV2',{appAvailabilities:'availableInNewTerritories'})
  if(availability===null)return 'not configured'
  const territories=await get('appAvailabilities/'+identifier(availability.id)+'/territoryAvailabilities',
   {territoryAvailabilities:'available,territory'},{version:2,include:'territory',limit:200})
  const israel=territories.filter(t=>t.relationships?.territory?.data?.id==='ISR')
  if(israel.length!==1||typeof israel[0].attributes.available!=='boolean')throw Error()
  return 'IsraelSelected='+israel[0].attributes.available+' selectedCount='+territories.filter(t=>t.attributes.available===true).length
 })
 await check('review',async()=>{
  const reviews=await get(base+'reviewSubmissions',{reviewSubmissions:'platform,state'})
  if(!Array.isArray(reviews)||reviews.some(r=>!r.attributes.platform||!r.attributes.state))throw Error()
  const ios=reviews.filter(r=>r.attributes.platform==='IOS')
  return 'iOSrecords='+ios.length+' unresolved='+ios.filter(r=>!['COMPLETE','CANCELED'].includes(r.attributes.state)).length
 })
 return lines
}
async function coverage({app,id,rows},get=apple){
 const version='appStoreVersions/'+identifier(id)+'/'
 const lines=[]
 const check=async(label,fn)=>{
  try{lines.push('DRAFT '+label+' '+await fn())}
  catch(error){lines.push('DRAFT '+label+(error instanceof AuditFailure?' '+error.message:'')+' unavailable')}
 }
 const has=x=>typeof x==='string'&&!!x.trim()
 await check('build',async()=>{
  const build=await get(version+'build',{builds:'version,processingState,expired'})
  if(build===null)return 'unlinked'
  const a=build.attributes
  return 'linked=true build10='+(a.version==='10')+' valid='+(a.processingState==='VALID')+' unexpired='+(a.expired===false)
 })
 await check('review',async()=>{
  const contact=['contactFirstName','contactLastName','contactPhone','contactEmail']
  const row=await get(version+'appStoreReviewDetail',{appStoreReviewDetails:[...contact,'demoAccountRequired','demoAccountName','notes'].join(',')})
  if(row===null)return 'missing'
  const a=row.attributes
  return 'contactComplete='+contact.every(k=>has(a[k]))+' demoRequired='+(typeof a.demoAccountRequired==='boolean'?a.demoAccountRequired:'unknown')+' demoName='+has(a.demoAccountName)+' notes='+has(a.notes)
 })
 await check('appInfo',async()=>{
  const infos=await get('apps/'+identifier(app)+'/appInfos',{appInfos:'appStoreState'})
  const drafts=infos.filter(i=>i.attributes.appStoreState==='PREPARE_FOR_SUBMISSION')
  if(drafts.length!==1)throw Error()
  const data=await get('appInfos/'+identifier(drafts[0].id)+'/appInfoLocalizations',{appInfoLocalizations:'locale,name,subtitle,privacyPolicyUrl'})
  return ['he','en-US'].map(tag=>{
   const matches=data.filter(i=>i.attributes.locale===tag)
   if(matches.length!==1)return tag+' missing or ambiguous'
   const a=matches[0].attributes
   return tag+' name='+has(a.name)+' subtitle='+has(a.subtitle)+' privacy='+has(a.privacyPolicyUrl)
  }).join(' / ')
 })
 for(const tag of ['he','en-US'])await check(tag+' screenshots',async()=>{
  const matches=rows.filter(r=>r.attributes.locale===tag)
  if(matches.length!==1)throw Error()
  const sets=await get('appStoreVersionLocalizations/'+identifier(matches[0].id)+'/appScreenshotSets',{appScreenshotSets:'screenshotDisplayType'})
  if(!Array.isArray(sets)||sets.length>12)throw Error()
  const summary=[]
  for(const set of sets){
   const type=set.attributes.screenshotDisplayType
   const shots=await get('appScreenshotSets/'+identifier(set.id)+'/appScreenshots',{appScreenshots:'assetDeliveryState'})
   const complete=shots.filter(s=>s.attributes.assetDeliveryState?.state==='COMPLETE').length
   summary.push((/^APP_IPHONE_[0-9]{2,3}$/.test(type)?type:'other')+' complete='+complete+'/'+shots.length)
  }
  return summary.join(', ')||'no sets'
 })
 return lines
}
module.exports=audit
module.exports.coverage=coverage
module.exports.market=market
module.exports.apple=apple
module.exports.appleHeaders=appleHeaders
module.exports.identifier=identifier
if(require.main===module)try{
 if(process.argv.length!==2)throw Error()
 const context={}
 for(const line of audit(read,context))console.log(line)
 if(context.id)Promise.all([coverage(context),market(context)]).then(results=>{
  const lines=results.flat()
  for(const line of lines)console.log(line)
  if(lines.some(l=>l.endsWith(' unavailable')))process.exitCode=1
 }).catch(()=>{console.error('DRAFT coverage unavailable');process.exitCode=1})
}catch{console.error('DRAFT read unavailable. No changes made.');process.exitCode=1}
