'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {provision,matchesCertificate,client}=require('../mobile/provision-existing.cjs')
test('Codemagic CLI is restricted to inventory and one explicit App Store profile',async()=>{
 const calls=[]
 const cli=client((cmd,args)=>{
  assert.equal(cmd,'app-store-connect')
  assert.equal(args.at(-1),'--json')
  calls.push(args.slice(0,2).join(' '))
  const rows={
   'bundle-ids list':[{id:'B1',attributes:{platform:'IOS',identifier:'app.dakka.delivery'}}],
   'bundle-ids capabilities':[{attributes:{capabilityType:'PUSH_NOTIFICATIONS'}}],
   'certificates list':[{id:'C1',attributes:{certificateType:'DISTRIBUTION',certificateContent:'fixture',expirationDate:'2040-01-01'}}],
   'bundle-ids profiles':[],
   'profiles create':{attributes:{profileType:'IOS_APP_STORE',profileState:'ACTIVE'}}
  }
  return {status:0,stdout:JSON.stringify(rows[calls.at(-1)])}
 })
 await provision(cli,()=>true)
 assert.deepEqual(calls,['bundle-ids list','bundle-ids capabilities','certificates list','bundle-ids profiles','profiles create'])
 await assert.rejects(cli('/certificates/delete'),/Unrecognized/)
 await assert.rejects(client(()=>({status:1,stderr:'403'}))('/certificates?'),/permission denied/)
})
test('Team, generation window and expiration must all match',()=>{
 const cert={subject:'OU=T7FDJT5J7H',validFrom:'2026-12-18T17:42:00Z',validTo:'2027-12-18T17:42:00Z'}
 assert(matchesCertificate(cert))
 for(const wrong of [{subject:'OU=OTHER'},{validFrom:'2026-12-18T18:01:00Z'},{validTo:'2027-12-17'}]){
  assert(!matchesCertificate({...cert,...wrong}))
 }
})
function run(change={}){
 const cert={id:'C1',attributes:{certificateType:'DISTRIBUTION',certificateContent:'fixture',expirationDate:'2040-01-01'}}
 const profile={id:'P1',attributes:{profileType:'IOS_APP_STORE',profileState:'ACTIVE',expirationDate:'2040-01-01'}}
 const inventory={
  '/bundleIds':[{id:'B1',attributes:{platform:'IOS',identifier:'app.dakka.delivery'}}],
  '/bundleIds/B1/bundleIdCapabilities':[{attributes:{capabilityType:'PUSH_NOTIFICATIONS'}}],
  '/certificates':[cert],'/bundleIds/B1/profiles':[],'/profiles/P1/certificates':[cert],...change}
 const writes=[]
 const result=provision(async(route,body)=>{
  if(body){writes.push({route,body});return profile}
  return inventory[route.split('?')[0]]
 },x=>x==='fixture')
 return {writes,result,profile}
}
test('Only one profile for the exact certificate and application',async()=>{
 const {result,writes}=run()
 await result
 assert.equal(writes.length,1)
 const [{route,body:{data}}]=writes
 assert.equal(route,'/profiles')
 assert.equal(data.attributes.profileType,'IOS_APP_STORE')
 assert.deepEqual(data.relationships.certificates.data,[{type:'certificates',id:'C1'}])
 assert.equal(data.relationships.bundleId.data.id,'B1')
})
test('Universal app identifier supports the iOS profile',async()=>{
 const r=run({'/bundleIds':[{id:'B1',attributes:{identifier:'app.dakka.delivery',platform:'UNIVERSAL'}}]})
 await r.result
 assert.equal(r.writes.length,1)
})
test('Existing matching profile is reused',async()=>{
 const {profile,result}=run()
 await result
 const r=run({'/bundleIds/B1/profiles':[profile]})
 assert.match(await r.result,/Found matching/)
 assert.equal(r.writes.length,0)
})
for(const [name,change] of Object.entries({
 'missing app':{'/bundleIds':[]},
 'mac only':{'/bundleIds':[{id:'B1',attributes:{identifier:'app.dakka.delivery',platform:'MAC_OS'}}]},
 'wrong app':{'/bundleIds':[{attributes:{identifier:'other',platform:'IOS'}}]},
 'push disabled':{'/bundleIds/B1/bundleIdCapabilities':[]},
 'different certificate':{'/certificates':[{id:'other',attributes:{certificateType:'DISTRIBUTION',expirationDate:'2040-01-01',certificateContent:'other'}}]},
 'expired certificate':{'/certificates':[{id:'C1',attributes:{certificateType:'DISTRIBUTION',expirationDate:'2000-01-01',certificateContent:'fixture'}}]},
 'conflicting profile':{'/bundleIds/B1/profiles':[{attributes:{name:'Dakka App Store 20261218'}}]}
})){
 test(name+' prevents creation',async()=>{
  const r=run(change)
  await assert.rejects(r.result)
  assert.equal(r.writes.length,0)
 })
}
