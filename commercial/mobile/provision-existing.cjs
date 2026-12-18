'use strict'
// Manual Codemagic job. Use only the configured distribution identity. Never revoke,
// replace or create a certificate, enable capabilities or publish a build.
const crypto=require('node:crypto')
const bundle='app.dakka.delivery',team='T7FDJT5J7H'
const name='Dakka App Store 20261218'
const fail=message=>{throw Object.assign(Error(message),{safe:true})}
function id(x){
 if(!/^[A-Za-z0-9-]+$/.test(x?.id||''))fail('Invalid Apple resource identifier')
 return x.id
}
function chooseIdentity(certs,installed){
 const list=certs.filter(c=>c.attributes.certificateType==='DISTRIBUTION'&&
  Date.parse(c.attributes.expirationDate)>Date.now()&&installed(c.attributes.certificateContent))
 if(list.length!==1)fail('Expected one Apple Distribution certificate matching team and creation window')
 return id(list[0])
}
// Codemagic requires an existing profile to install a signing identity. Match
// Apple's public certificate by team and recorded generation time beforehand.
function matchesCertificate(cert){
 const start=Date.parse(cert.validFrom),end=Date.parse(cert.validTo)
 return cert.subject.split('\n').includes('OU='+team)&&
  start>=Date.parse('2026-12-18T17:30:00Z')&&start<Date.parse('2026-12-18T18:00:00Z')&&
  end>=Date.parse('2027-12-18T00:00:00Z')&&end<Date.parse('2027-12-19T00:00:00Z')
}
function approved(base64){
 if(!base64)return false
 try{return matchesCertificate(new crypto.X509Certificate(Buffer.from(base64,'base64')))}
 catch{fail('Unable to parse Apple public certificate')}
}
async function provision(api,installed){
 const inventory=await api('/bundleIds?filter[identifier]='+bundle)
 const exact=inventory.filter(x=>x.attributes?.identifier===bundle)
 const apps=exact.filter(x=>['IOS','UNIVERSAL'].includes(x.attributes.platform))
 console.log('Bundle inventory counts',inventory.length,exact.length,apps.length)
 if(apps.length!==1)fail('Expected one registered iOS bundle app.dakka.delivery')
 const app=id(apps[0])
 const capabilities=await api('/bundleIds/'+app+'/bundleIdCapabilities')
 if(!capabilities.some(c=>c.attributes.capabilityType==='PUSH_NOTIFICATIONS'))fail('Enable Push Notifications on the explicit App ID before provisioning')
 const cert=chooseIdentity(await api('/certificates?filter[certificateType]=DISTRIBUTION&limit=100'),installed)
 const existing=await api('/bundleIds/'+app+'/profiles?limit=100')
 const profiles=existing.filter(p=>p.attributes.profileType==='IOS_APP_STORE'&&p.attributes.profileState==='ACTIVE'&&Date.parse(p.attributes.expirationDate)>Date.now())
 for(const profile of profiles){
  const certificates=await api('/profiles/'+id(profile)+'/certificates')
  if(certificates.some(c=>id(c)===cert))return 'Found matching active App Store profile'
 }
 if(existing.some(p=>p.attributes.name===name))fail('Profile name already used. No changes made')
 const created=await api('/profiles',{data:{type:'profiles',attributes:{name,profileType:'IOS_APP_STORE'},
  relationships:{bundleId:{data:{type:'bundleIds',id:app}},certificates:{data:[{type:'certificates',id:cert}]}}}})
 if(created?.attributes?.profileState!=='ACTIVE'||created.attributes.profileType!=='IOS_APP_STORE')fail('Check profile status in Apple before retrying')
 return 'Created App Store profile with the approved certificate'
}
function client(run=require('node:child_process').spawnSync){
 return async(route,body)=>{
  let args
  if(route==='/bundleIds?filter[identifier]='+bundle)args=['bundle-ids','list','--bundle-id-identifier',bundle,'--strict-match-identifier']
  else if(route.startsWith('/bundleIds/')&&route.endsWith('/bundleIdCapabilities'))args=['bundle-ids','capabilities',route.split('/')[2]]
  else if(route.startsWith('/certificates?'))args=['certificates','list','--type','DISTRIBUTION']
  else if(route.startsWith('/bundleIds/')&&route.includes('/profiles?'))args=['bundle-ids','profiles','--bundle-ids',route.split('/')[2],'--type','IOS_APP_STORE']
  else if(route.startsWith('/profiles/')&&route.endsWith('/certificates'))fail('Active App Store profile found. Fetch it in Codemagic before signing')
  else if(route==='/profiles'&&body){
   const rel=body.data.relationships
   args=['profiles','create',id(rel.bundleId.data),'--certificate-ids',id(rel.certificates.data[0]),'--type','IOS_APP_STORE','--name',name]
  }else fail('Unrecognized operation')
  const operation=args.slice(0,2).join(' ')
  console.log('Codemagic CLI',operation)
  const result=run('app-store-connect',[...args,'--json'],{encoding:'utf8',timeout:60000,maxBuffer:8388608})
  if(result.status!==0){
   const reason=/forbidden|403/i.test(result.stderr)?'permission denied':/unauthorized|401/i.test(result.stderr)?'authentication failed':/unrecognized arguments|usage:/i.test(result.stderr)?'CLI syntax':'request failed'
   fail(operation+' '+reason)
  }
  let value
  try{value=JSON.parse(result.stdout)}catch{fail(operation+' response unreadable')}
  const data=value?.data??value
  if(body)return Array.isArray(data)?data[0]:data
  if(!Array.isArray(data))fail(operation+' response not a list')
  return data
 }
}
module.exports={provision,matchesCertificate,client}
if(require.main===module){
 Promise.resolve().then(()=>provision(client(),approved)).then(console.log).catch(e=>{
  console.error(e.safe?e.message:'Apple signing inventory incomplete. No automatic retry.')
  process.exitCode=1
 })
}
