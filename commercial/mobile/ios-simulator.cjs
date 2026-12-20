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
  // Prefer a single-screen iPhone for repeatable portrait captures.
  const rank=id=>id?.endsWith('iPhone-17-Pro-Max')?0:id?.endsWith('iPhone-16-Pro-Max')?1:2
  for(const id of [...new Set(ids)].sort((a,b)=>rank(a)-rank(b)))if(id?.startsWith('com.apple.CoreSimulator.SimDeviceType.iPhone-'))pairs.push([id,r.identifier])
 }
 return pairs
}
// https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
const displaySizes={medium:['1206x2622','1179x2556'],large:['1320x2868','1290x2796','1260x2736']}
function displayCandidates(inventory,group){
 if(!group)return candidates(inventory)
 assert(Object.hasOwn(displaySizes,group),'Unexpected display group')
 const models=group==='medium'?['17-Pro','16-Pro','17','18-Pro','16','15-Pro','15','14-Pro']:
  ['17-Pro-Max','16-Pro-Max','18-Pro-Max','15-Pro-Max','16-Plus','15-Plus','14-Pro-Max']
 const pairs=candidates(inventory)
 // Some runtimes list only precreated devices. Ask simctl to verify any
 // matching installed device type instead of falling back to the Duo.
 const runtimes=inventory.runtimes.filter(r=>r.isAvailable&&r.identifier.includes('.iOS-'))
  .sort((a,b)=>b.version.localeCompare(a.version,'en',{numeric:true}))
 return models.flatMap(model=>{
  const id='com.apple.CoreSimulator.SimDeviceType.iPhone-'+model
  return runtimes.filter(r=>pairs.some(([type,rt])=>type===id&&rt===r.identifier)||
   inventory.devicetypes?.some(t=>t.identifier===id)).map(r=>[id,r.identifier])
 })
}
function checkSize(group,png){
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 assert.equal(png.toString('ascii',12,16),'IHDR')
 const size=png.readUInt32BE(16)+'x'+png.readUInt32BE(20)
 assert(displaySizes[group]?.includes(size),'Unexpected '+group+' screenshot '+size)
 return size
}
function createPhone(run=require('node:child_process').spawnSync,group){
 const sim=(...args)=>run('xcrun',['simctl',...args],{encoding:'utf8',maxBuffer:8388608,timeout:30000})
 const list=sim('list','-j')
 assert.equal(list.status,0,'Cannot enumerate simulators')
 for(const [type,runtime] of displayCandidates(JSON.parse(list.stdout),group)){
  const result=sim('create','Dakka QA '+process.pid,type,runtime)
  if(result.status===0&&/^[a-f0-9-]{36}$/i.test(result.stdout.trim())){
   console.error('Created fresh simulator',type,runtime)
   return result.stdout.trim()
  }
  if(!/incompatible device|invalid device type/i.test(result.stderr||''))throw Error('Simulator creation failed: '+result.stderr)
 }
 throw Error('No compatible iPhone and available iOS runtime')
}
function capture(device,file,run=require('node:child_process').spawnSync){
 const shot=(...options)=>run('xcrun',['simctl','io',device,'screenshot',...options,file],{encoding:'utf8',timeout:60000})
 let result=shot()
 if(result.status!==0){
  const primary=String(result.stderr).match(/^\s*--display=(\d+)\s+[^\r\n]*\(primary\)\s+/m)
  if(primary&&/Cannot choose between/.test(result.stderr))result=shot('--display='+primary[1])
 }
 if(result.error)throw result.error
 assert.equal(result.status,0,'Simulator screenshot failed: '+result.stderr)
}
function captureFresh(device,file,run){
 // A killed process can leave a partial PNG. Never publish it as the completed shot.
 assert(!fs.existsSync(file),'Capture target already exists')
 for(let attempt=1;attempt<=2;attempt++){
  const tmp=file+'.attempt-'+attempt+'.png'
  assert(!fs.existsSync(tmp),'Capture attempt already exists')
  try{capture(device,tmp,run)}
  catch(e){
   if(attempt===1&&e.code==='ETIMEDOUT'){
    console.error('simctl timed out, retrying once with a fresh output path')
    continue
   }
   throw e
  }
  const bytes=fs.readFileSync(tmp)
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.equal(bytes.subarray(-12).toString('hex'),'0000000049454e44ae426082','Incomplete screenshot')
  fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL)
  return
 }
}
if(require.main===module){
 if(process.argv[2]==='--create-phone')console.log(createPhone(undefined,process.argv[3]))
 else if(process.argv[2]==='--check-size')console.log('PASS simulator dimensions',process.argv[3],checkSize(process.argv[3],fs.readFileSync(process.argv[4])))
 else if(process.argv[2]==='--capture')captureFresh(process.argv[3],process.argv[4])
 else prepare(process.argv[2])
}
module.exports={prepare,candidates,createPhone,capture,captureFresh,displayCandidates,checkSize}
