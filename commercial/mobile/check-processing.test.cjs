'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const report=require('./check-processing.cjs')
function check(changes={},inspect=true){
 const row={id:'abc-8',attributes:{version:'8',processingState:'VALID',expired:false,...changes.build},...changes.row}
 const replies={
  'apps list --bundle-id-identifier app.dakka.delivery --strict-match-identifier':[{id:'1',attributes:{bundleId:changes.bundle||'app.dakka.delivery'}}],
  'builds list --app-id 1':changes.duplicate?[row,row]:[row],
  'builds pre-release-version abc-8':{attributes:{version:'1.0',platform:'IOS',...changes.release}},
  'builds beta-details abc-8':[{attributes:{internalBuildState:changes.state||'READY_FOR_BETA_TESTING'}}]
 }
 return report((...args)=>{
  const key=args.join(' ')
  assert(Object.hasOwn(replies,key))
  return replies[key]
 },inspect)
}
test('processing alone makes no beta availability claim',()=>assert.deepEqual(check({},false),['Apple build 8 state VALID']))
test('inspect build 9 independently of internal build 8',()=>{
 assert.deepEqual(check({build:{version:'9'}},'9'),['Apple build 9 state VALID','Apple iOS 1.0 (9) internal state READY_FOR_BETA_TESTING'])
 assert.match(check({},'9').at(-1),/not visible/)
 for(const processingState of ['PROCESSING','FAILED','INVALID']){
  assert.deepEqual(check({build:{version:'9',processingState}},'9'),['Apple build 9 state '+processingState])
 }
 assert.throws(()=>check({build:{version:'9'},duplicate:true},'9'))
 assert.throws(()=>check({build:{version:'11'}},'11'))
})
for(const state of ['READY_FOR_BETA_TESTING','MISSING_EXPORT_COMPLIANCE','IN_BETA_TESTING'])
 test(state,()=>assert.equal(check({state})[1],'Apple iOS 1.0 (8) internal state '+state))
for(const change of [{bundle:'other'},{duplicate:true},{row:{id:'--invalid'}},{build:{expired:true}},{build:{version:'7'}},{build:{processingState:'INVALID'}},{release:{platform:'MAC_OS'}},{release:{version:'2.0'}},{state:'unexpected'}])
 test('reject '+JSON.stringify(change),()=>assert.throws(()=>check(change)))

test('inspect build 10 without mistaking 9 for a successful upload',()=>{
 assert.deepEqual(check({build:{version:'10'}},'10'),['Apple build 10 state VALID','Apple iOS 1.0 (10) internal state READY_FOR_BETA_TESTING'])
 assert.match(check({build:{version:'9'}},'10').at(-1),/10 not visible/)
 for(const processingState of ['PROCESSING','INVALID','FAILED'])
  assert.deepEqual(check({build:{version:'10',processingState}},'10'),['Apple build 10 state '+processingState])
 assert.throws(()=>check({build:{version:'10'},duplicate:true},'10'))
})
