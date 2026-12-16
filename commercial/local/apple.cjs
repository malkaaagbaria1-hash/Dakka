'use strict'
// Apple Maps: MapKit JS tokens for browsers + Maps Server API (geocoding) for the server.
// The private key (.p8) never leaves the server. Configure with environment variables or local/secrets/apple.json:
//   {"teamId":"ABCDE12345","keyId":"XYZ987","keyFile":"local/secrets/AuthKey_XYZ987.p8"}
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const b64=x=>Buffer.from(typeof x==='string'?x:JSON.stringify(x)).toString('base64url')

function loadConfig(env=process.env,root=path.resolve(__dirname,'..')){
 let file={}
 const dir=env.DAKKA_SECRETS_DIR||path.join(root,'local/secrets'),json=path.join(dir,'apple.json')
 if(fs.existsSync(json))file=JSON.parse(fs.readFileSync(json,'utf8'))
 const teamId=env.DAKKA_APPLE_TEAM_ID||file.teamId,keyId=env.DAKKA_APPLE_KEY_ID||file.keyId
 const keyFile=env.DAKKA_APPLE_KEY_FILE||file.keyFile
 const privateKey=env.DAKKA_APPLE_PRIVATE_KEY||(keyFile?[path.resolve(root,keyFile),path.join(dir,path.basename(keyFile))].filter(f=>fs.existsSync(f)).map(f=>fs.readFileSync(f,'utf8'))[0]||'':'')
 if(!teamId||!keyId||!privateKey)return null
 if(!/^[A-Z0-9]{10}$/.test(teamId)||!/^[A-Z0-9]{10}$/.test(keyId))throw Error('Apple teamId/keyId must be 10 characters')
 return {teamId,keyId,privateKey}
}
function sign(config,claims,ttl=1800,now=Math.floor(Date.now()/1000)){
 const header={alg:'ES256',kid:config.keyId,typ:'JWT'}
 const payload={iss:config.teamId,iat:now,exp:now+ttl,...claims}
 const data=b64(header)+'.'+b64(payload)
 const sig=crypto.sign('sha256',Buffer.from(data),{key:config.privateKey,dsaEncoding:'ieee-p1363'})
 return data+'.'+sig.toString('base64url')
}
// Browser token, locked to the page origin when known.
const mapkitToken=(config,origin)=>sign(config,origin?{origin}:{},1800)

function server(config,fetchImpl=fetch){
 let access=null
 async function token(){
  if(access&&access.expires>Date.now()+60000)return access.value
  const r=await fetchImpl('https://maps-api.apple.com/v1/token',{headers:{Authorization:'Bearer '+sign(config,{},600)},signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error('Apple token '+r.status)
  const j=await r.json()
  access={value:j.accessToken,expires:Date.now()+(j.expiresInSeconds||1800)*1000}
  return access.value
 }
 // Returns {lat,lon,label} for the best Israeli match, or null.
 async function geocode(q,lang='he'){
  const url='https://maps-api.apple.com/v1/geocode?q='+encodeURIComponent(q)+'&limitToCountries=IL&lang='+lang
  const r=await fetchImpl(url,{headers:{Authorization:'Bearer '+await token()},signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error('Apple geocode '+r.status)
  const hit=(await r.json()).results?.[0]
  return hit?{lat:hit.coordinate.latitude,lon:hit.coordinate.longitude,label:(hit.formattedAddressLines||[]).join(', ')}:null
 }
 // Road distance/time for pricing and ETA. Returns {meters, seconds}.
 async function directions(from,to,vehicle){
  const url='https://maps-api.apple.com/v1/directions?origin='+from.join(',')+'&destination='+to.join(',')+'&transportType=Automobile'
  const r=await fetchImpl(url,{headers:{Authorization:'Bearer '+await token()},signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error('Apple directions '+r.status)
  const best=(await r.json()).routes?.[0]
  if(!best)throw Error('No route')
  return {meters:Math.max(1,Math.round(best.distanceMeters)),seconds:Math.max(1,Math.round(best.durationSeconds*(vehicle==='bike'?1.6:1)))}
 }
 return {token,geocode,directions}
}
module.exports={loadConfig,sign,mapkitToken,server}
