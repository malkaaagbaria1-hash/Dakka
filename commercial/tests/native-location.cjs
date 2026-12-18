'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const source=require('node:fs').readFileSync(require.resolve('../operations/app.js'),'utf8')
const method=source.slice(source.indexOf('async function nativePoint()'),source.indexOf('function locationNow()'))
function scenario(platform,code,systemFixIfNeeded){
 let calls=0
 const Geolocation={async getCurrentPosition(){
  if(code)throw Object.assign(Error(code),{code})
  return {coords:{latitude:32.1,longitude:34.8}}
 }}
 const shift={systemFixIfNeeded,async foregroundFix(){calls++;return {latitude:32.2,longitude:34.9}}}
 const nativePoint=Function('window','shiftLocation',method+';return nativePoint')({Capacitor:{getPlatform:()=>platform,Plugins:{Geolocation}}},shift)
 return {nativePoint,count:()=>calls}
}
test('AOSP gets a system fix without Google resolution or a second permission request',async()=>{
 const fix=async()=>({latitude:32,longitude:35})
 assert.deepEqual(await scenario('android','unexpected',fix).nativePoint(),[32,35])
 const denied=async()=>{throw Error('locationPermission')}
 await assert.rejects(scenario('android',null,denied).nativePoint(),/locationPermission/)
 assert.deepEqual(await scenario('ios',null,denied).nativePoint(),[32.1,34.8])
})
test('Google devices and older Capacitor versions keep the original provider',async()=>{
 for(const probe of [async()=>({required:false}),async()=>{throw Object.assign(Error(),{code:'UNIMPLEMENTED'})}]){
  assert.deepEqual(await scenario('android',null,probe).nativePoint(),[32.1,34.8])
 }
})
test('Primary native location success never requests a second fix',async()=>{
 const s=scenario('android')
 assert.deepEqual(await s.nativePoint(),[32.1,34.8])
 assert.equal(s.count(),0)
})
test('Only Android Play Services errors use the permitted satellite fix',async()=>{
 for(const code of ['OS-PLUG-GLOC-0014','OS-PLUG-GLOC-0015']){
  const s=scenario('android',code)
  assert.deepEqual(await s.nativePoint(),[32.2,34.9])
  assert.equal(s.count(),1)
 }
})
test('Denial, disabled location, timeout and iOS failures never fall back',async()=>{
 for(const [platform,code] of [['android','0003'],['android','0007'],['android','0010'],['ios','0014']]){
  const s=scenario(platform,'OS-PLUG-GLOC-'+code)
  await assert.rejects(s.nativePoint(),{code:'OS-PLUG-GLOC-'+code})
  assert.equal(s.count(),0)
 }
})
