'use strict'
// Build the simulator in a fresh directory. Never rewrite the distribution checkout.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const host='staging-188-191-147-129.sslip.io',origin='https://'+host
function prepare(destination){
 const out=fs.realpathSync(destination)
 assert(!fs.readdirSync(out).length,'Simulator destination must be empty')
 assert(!out.startsWith(path.join(__dirname,'ios')+path.sep))
 for(const f of ['package.json','package-lock.json','preflight.cjs','ios/ExportOptions.plist','ios/App/Podfile','ios/App/App.xcodeproj','ios/App/App.xcworkspace','ios/App/App','www']){
  const src=path.join(__dirname,f)
  fs.cpSync(src,path.join(out,f),{recursive:true,force:false,errorOnExist:true,filter:p=>{
   const rel=path.relative(__dirname,p).split(path.sep).join('/')
   if(/(^|\/)(?:xcuserdata|\.DS_Store|build|Pods)$/.test(rel)||/^ios\/App\/App\/(?:public|capacitor\.config\.json)$/.test(rel))return false
   assert(!fs.lstatSync(p).isSymbolicLink()&&!/\.(p8|p12|pem|key|mobileprovision)$/i.test(p),'Unexpected signing material or symlink')
   return true
  }})
 }
 const config=JSON.parse(fs.readFileSync(path.join(__dirname,'capacitor.config.json')))
 assert.equal(config.server.url,'https://dakka.co.il')
 config.server.url=origin
 config.server.allowNavigation=[host]
 fs.writeFileSync(path.join(out,'capacitor.config.json'),JSON.stringify(config,null,2),{flag:'wx'})
 const fallback=path.join(out,'www/index.html')
 const html=fs.readFileSync(fallback,'utf8').replace(/const targets=\[[^\]]+\]/,'const targets='+JSON.stringify([origin]))
 assert(html.includes('const targets='+JSON.stringify([origin])))
 fs.writeFileSync(fallback,html.replace(/^\/\/.*(?:dakka\.co\.il|sslip\.io).*$/gm,''))
}
function candidates({runtimes,devices={},devicetypes=[]}){
 const pairs=[]
 for(const r of runtimes.filter(r=>r.isAvailable&&r.identifier.includes('.iOS-'))
   .sort((a,b)=>b.version.localeCompare(a.version,'en',{numeric:true}))){
  const ids=[...(devices[r.identifier]||[]).filter(d=>d.isAvailable).map(d=>d.deviceTypeIdentifier),
   ...(r.supportedDeviceTypes||[]).map(t=>t.identifier),
   ...devicetypes.filter(t=>t.productFamily==='iPhone'&&t.minRuntimeVersion<=r.versionNumber&&t.maxRuntimeVersion>=r.versionNumber).map(t=>t.identifier)]
  for(const id of new Set(ids))if(id?.startsWith('com.apple.CoreSimulator.SimDeviceType.iPhone-'))pairs.push([id,r.identifier])
 }
 return pairs
}
function createPhone(run=require('node:child_process').spawnSync){
 const sim=(...args)=>run('xcrun',['simctl',...args],{encoding:'utf8',maxBuffer:8388608,timeout:30000})
 const list=sim('list','-j')
 assert.equal(list.status,0,'Cannot enumerate simulators')
 for(const [type,runtime] of candidates(JSON.parse(list.stdout))){
  const result=sim('create','Dakka QA '+process.pid,type,runtime)
  if(result.status===0&&/^[a-f0-9-]{36}$/i.test(result.stdout.trim())){
   console.error('Created fresh simulator',type,runtime)
   return result.stdout.trim()
  }
  if(!/incompatible device|invalid device type/i.test(result.stderr||''))throw Error('Simulator creation failed: '+result.stderr)
 }
 throw Error('No compatible iPhone and available iOS runtime')
}
if(require.main===module){
 if(process.argv[2]==='--create-phone')console.log(createPhone())
 else prepare(process.argv[2])
}
module.exports={prepare,candidates,createPhone}
