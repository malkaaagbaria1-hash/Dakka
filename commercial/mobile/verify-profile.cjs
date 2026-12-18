'use strict'
// Inspect only decoded Xcode build products on the runner. Never log their content.
const fs=require('node:fs'),plist=require('plist')
function verify(profile,signed,now=Date.now()){
 const allowed=profile?.Entitlements,app='app.dakka.delivery'
 const team=profile?.TeamIdentifier?.[0]
 if(!team||team!=='T7FDJT5J7H'||!allowed||!signed)throw Error('Unexpected Apple team or missing entitlements')
 const expires=Date.parse(profile.ExpirationDate)
 if(!Number.isFinite(expires)||expires<=now)throw Error('Expired or missing provisioning profile')
 if(profile.ProvisionsAllDevices||profile.ProvisionedDevices)throw Error('Expected App Store distribution profile')
 for(const ent of [allowed,signed]){
  if(ent['com.apple.developer.team-identifier']!==team)throw Error('Signing team mismatch')
  if(ent['application-identifier']!==team+'.'+app)throw Error('App identifier mismatch')
  if(ent['aps-environment']!=='production'||ent['get-task-allow'])throw Error('Push or debugging entitlement mismatch')
 }
}
module.exports={verify}
if(require.main===module){
 try{
  const [profile,signature]=process.argv.slice(2).map(path=>plist.parse(fs.readFileSync(path,'utf8')))
  verify(profile,signature)
  console.log('PASS distribution profile, team, bundle ID, expiration and push entitlements')
 }catch{console.error('Distribution profile verification failed. Check team, expiry, type, app and entitlements.');process.exitCode=1}
}
