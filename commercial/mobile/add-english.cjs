'use strict'
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const copy=require('./store-version-1.json')
const bundle='app.dakka.delivery'
const options={stdio:['ignore','pipe','pipe'],timeout:40000,maxBuffer:4194304}
const get=(...args)=>JSON.parse(execFileSync('app-store-connect',[...args,'--json'],options))
function snapshot(read){
 const apps=read('apps','list','--bundle-id-identifier',bundle,'--strict-match-identifier')
 if(!Array.isArray(apps)||apps.length!==1||apps[0].attributes.bundleId!==bundle||!/^\d+$/.test(apps[0].id))throw Error()
 const app=apps[0].id
 const versions=read('apps','app-store-versions',app)
 const hits=versions.filter(({attributes:a})=>a.platform==='IOS'&&a.versionString==='1.0')
 if(hits.length!==1)throw Error()
 const {attributes:v,id}=hits[0]
 if(!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/.test(id)||v.appStoreState!=='PREPARE_FOR_SUBMISSION'||v.releaseType!=='MANUAL')throw Error()
 const rows=read('app-store-versions','localizations',id)
 if(!Array.isArray(rows)||rows.some(r=>typeof r.attributes.locale!=='string'))throw Error()
 const he=rows.filter(r=>r.attributes.locale==='he')
 if(he.length!==1)throw Error()
 return {app,id,rows:structuredClone(rows)}
}
function run(read,create){
 if(createHash('sha256').update(JSON.stringify(copy)).digest('hex')!=='d1a6d4962faecc9fedb159e1adb2d56670d1247e45040af5caa567421c2c9575')throw Error()
 const before=snapshot(read)
 const changes=Object.keys(copy.HE).filter(k=>before.rows.find(r=>r.attributes.locale==='he').attributes[k]!==copy.HE[k])
 const lines=['STORE Hebrew differing fields: '+(changes.join(',')||'none')]
 if(before.rows.some(r=>/^en(?:-|$)/i.test(r.attributes.locale)))return [...lines,'STORE English already present, no changes']
 if(before.rows.length!==1)throw Error()
 if(!create)return [...lines,'STORE English absent, read only']
 const d=copy.EN
 // Never update or delete an existing locale. Re-read even after a timeout.
 try{
  create('app-store-version-localizations','create',before.id,'en-US','--description',d.description,
   '--keywords',d.keywords,'--marketing-url',d.marketingUrl,'--promotional-text',d.promotionalText,'--support-url',d.supportUrl)
 }catch{}
 const after=snapshot(read)
 if(before.app!==after.app||before.id!==after.id||after.rows.length!==2)throw Error()
 const prev=after.rows.find(r=>r.attributes.locale==='he')
 if(!isDeepStrictEqual(prev.attributes,before.rows[0].attributes)||prev.id!==before.rows[0].id)throw Error()
 const en=after.rows.find(r=>r.attributes.locale==='en-US')?.attributes
 if(!en||Object.keys(d).some(k=>d[k]!==en[k]))throw Error()
 return [...lines,'STORE en-US five fields verified, Hebrew unchanged and manual release confirmed']
}
module.exports=run
if(require.main===module)try{
 if(process.argv.length>3||process.argv.length===3&&process.argv[2]!=='--create-missing-en-US')throw Error()
 const create=process.argv.length===3?(...args)=>execFileSync('app-store-connect',args,options):null
 for(const line of run(get,create))console.log(line)
}catch{console.error('STORE verification incomplete. Read inventory before any further action.');process.exitCode=1}
