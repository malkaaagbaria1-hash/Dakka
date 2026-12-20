'use strict'
const assert=require('node:assert/strict'),test=require('node:test')
const run=require('./add-english.cjs'),copy=require('./store-version-1.json')
function fixture(o={}){
 const rows=[{id:'first',attributes:{locale:'he',...copy.HE,description:'PRIVATE'}}]
 if(o.existing)rows.push({attributes:{locale:'en-GB'}})
 const calls=[]
 function read(...args){
  switch(args.join(' ')){
   case 'apps list --bundle-id-identifier app.dakka.delivery --strict-match-identifier':
    return [{id:'12',attributes:{bundleId:o.bundle||'app.dakka.delivery'}}]
   case 'apps app-store-versions 12':
    return [{id:'abc',attributes:{platform:'IOS',versionString:'1.0',appStoreState:'PREPARE_FOR_SUBMISSION',releaseType:'MANUAL',...o.v}}]
   case 'app-store-versions localizations abc':return rows
   default:throw Error()
  }
 }
 const create=(...args)=>{
  calls.push(args)
  if(o.fail)throw Error('PRIVATE')
  rows.push({attributes:{locale:'en-US',...copy.EN,...o.fields}})
  if(o.drift)rows[0].attributes.description='changed'
  if(o.timeout)throw Error('timeout')
 }
 return {read,create,calls}
}
test('one additive operation, validated readback even on ambiguous completion',()=>{
 const {read,create,calls}=fixture({timeout:true})
 assert.match(run(read).at(-1),/read only/)
 assert.equal(calls.length,0)
 const result=run(read,create)
 assert.match(result.at(-1),/five fields verified/)
 assert(!result.join('').includes('PRIVATE'))
 assert.match(run(read,create).at(-1),/already present/)
 const d=copy.EN
 assert.deepEqual(calls,[['app-store-version-localizations','create','abc','en-US','--description',d.description,
  '--keywords',d.keywords,'--marketing-url',d.marketingUrl,'--promotional-text',d.promotionalText,'--support-url',d.supportUrl]])
})
test('deny automatic release, wrong record, submitted draft or existing English',()=>{
 for(const o of [{v:{releaseType:'AFTER_APPROVAL'}},{v:{appStoreState:'IN_REVIEW'}},{v:{versionString:'2.0'}},{bundle:'other'},{existing:true}]){
  const {read,create,calls}=fixture(o)
  if(o.existing)assert.match(run(read,create).at(-1),/already present/)
  else assert.throws(()=>run(read,create))
  assert.equal(calls.length,0)
 }
})
test('readback failures never trigger retries or overwrites',()=>{
 for(const o of [{drift:true},{fail:true},{fields:{keywords:''}}]){
  const {read,create,calls}=fixture(o)
  assert.throws(()=>run(read,create))
  assert.equal(calls.length,1)
 }
})
