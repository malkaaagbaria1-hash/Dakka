// CI-only App Store signing through the App Store Connect API (no Mac account, no registered devices needed).
//   node ios-signing.cjs setup <csr.pem> <outDir>   → creates an Apple Distribution certificate + an App Store profile
//   node ios-signing.cjs cleanup <outDir>           → deletes the profile and revokes the temporary certificate
// Revoking the certificate afterwards does not affect builds already uploaded to TestFlight / the App Store.
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH. Nothing secret is printed.
'use strict'
const fs=require('fs'),path=require('path'),crypto=require('crypto')
const BUNDLE='app.dakka.delivery',API='https://api.appstoreconnect.apple.com/v1'
function jwt(){
 const b=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),now=Math.floor(Date.now()/1000)
 const head=b({alg:'ES256',kid:process.env.ASC_KEY_ID,typ:'JWT'}),body=b({iss:process.env.ASC_ISSUER_ID,iat:now,exp:now+1100,aud:'appstoreconnect-v1'})
 const sig=crypto.sign('sha256',Buffer.from(head+'.'+body),{key:fs.readFileSync(process.env.ASC_KEY_PATH),dsaEncoding:'ieee-p1363'})
 return head+'.'+body+'.'+sig.toString('base64url')
}
async function api(method,url,body){
 const r=await fetch(url.startsWith('http')?url:API+url,{method,headers:{Authorization:'Bearer '+jwt(),'Content-Type':'application/json'},body:body&&JSON.stringify(body)})
 const text=await r.text(),j=text?JSON.parse(text):{}
 if(!r.ok){
  const e=j.errors?.[0]||{}
  console.error(`App Store Connect ${method} ${url.split('?')[0]} → ${r.status} ${e.code||''}: ${e.detail||e.title||''}`)
  if(r.status===401)console.error('→ ASC_KEY_ID / ASC_ISSUER_ID / ASC_KEY_P8 do not match one active key.')
  if(r.status===403)console.error('→ This API key role is not allowed to do this. Apple Distribution certificates need an API key with the Admin role.')
  if(e.code==='ENTITY_ERROR.ATTRIBUTE.INVALID'||/maximum|limit/i.test(e.detail||''))console.error('→ The team reached its distribution-certificate limit. Revoke an unused one in Certificates, Identifiers & Profiles.')
  throw Error('App Store Connect request failed')
 }
 return j
}
async function setup(csrPath,out){
 fs.mkdirSync(out,{recursive:true})
 const ids=(await api('GET','/bundleIds?filter[identifier]='+BUNDLE+'&limit=20')).data.filter(x=>x.attributes.identifier===BUNDLE)
 if(ids.length!==1)throw Error('App ID '+BUNDLE+' not found in this team')
 console.log('App ID found:',BUNDLE,'· platform',ids[0].attributes.platform)
 const cert=(await api('POST','/certificates',{data:{type:'certificates',attributes:{certificateType:'DISTRIBUTION',csrContent:fs.readFileSync(csrPath,'utf8')}}})).data
 fs.writeFileSync(path.join(out,'ids.json'),JSON.stringify({certificate:cert.id}))
 fs.writeFileSync(path.join(out,'dist.cer'),Buffer.from(cert.attributes.certificateContent,'base64'))
 console.log('Temporary Apple Distribution certificate created, expires',cert.attributes.expirationDate)
 const name='Dakka CI '+(process.env.GITHUB_RUN_ID||Date.now())
 const prof=(await api('POST','/profiles',{data:{type:'profiles',attributes:{name,profileType:'IOS_APP_STORE'},
  relationships:{bundleId:{data:{type:'bundleIds',id:ids[0].id}},certificates:{data:[{type:'certificates',id:cert.id}]}}}})).data
 fs.writeFileSync(path.join(out,'ids.json'),JSON.stringify({certificate:cert.id,profile:prof.id}))
 fs.writeFileSync(path.join(out,'app.mobileprovision'),Buffer.from(prof.attributes.profileContent,'base64'))
 fs.writeFileSync(path.join(out,'profile.env'),`PROFILE_NAME='${name}'\nPROFILE_UUID='${prof.attributes.uuid}'\n`)
 console.log('App Store provisioning profile created:',name)
}
async function cleanup(out){
 const file=path.join(out,'ids.json')
 if(!fs.existsSync(file))return console.log('Nothing to clean up')
 const ids=JSON.parse(fs.readFileSync(file))
 if(ids.profile)await api('DELETE','/profiles/'+ids.profile).then(()=>console.log('Profile deleted'),()=>{})
 if(ids.certificate)await api('DELETE','/certificates/'+ids.certificate).then(()=>console.log('Temporary certificate revoked'),()=>{})
}
const [cmd,a,b]=process.argv.slice(2)
;(cmd==='setup'?setup(a,b):cmd==='cleanup'?cleanup(a):Promise.reject(Error('usage: setup <csr> <out> | cleanup <out>')))
 .catch(e=>{console.error(e.message);process.exit(1)})
