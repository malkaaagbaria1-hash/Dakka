'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),audit=require('./audit-store.cjs')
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
