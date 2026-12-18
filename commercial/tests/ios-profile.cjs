'use strict'
const assert=require('node:assert/strict'),{verify}=require('../mobile/verify-profile.cjs')
const team='T7FDJT5J7H'
const signed={'application-identifier':team+'.app.dakka.delivery','com.apple.developer.team-identifier':team,'aps-environment':'production','get-task-allow':false}
const profile={TeamIdentifier:[team],Entitlements:{...signed},ExpirationDate:new Date('2030-01-01T00:00:00Z')}
const now=Date.UTC(2026,11,17)
verify(profile,signed,now)
for(const change of [{ExpirationDate:new Date(now)},{ExpirationDate:null},{ProvisionedDevices:['test']},{ProvisionsAllDevices:true},{TeamIdentifier:['OTHER']}]){
 assert.throws(()=>verify({...profile,...change},signed,now))
}
for(const change of [{'application-identifier':team+'.other'},{'com.apple.developer.team-identifier':'OTHER'},{'aps-environment':'development'},{'get-task-allow':true}]){
 assert.throws(()=>verify(profile,{...signed,...change},now))
 assert.throws(()=>verify({...profile,Entitlements:{...signed,...change}},signed,now))
}
console.log('PASS 14 synthetic iOS profile and entitlement cases')
