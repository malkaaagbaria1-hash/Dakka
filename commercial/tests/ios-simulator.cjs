// Windows-compatible checks. No Apple connection, macOS runner, signing or submissions.
'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process')
const mobile=path.resolve(__dirname,'../mobile')
const swift=fs.readFileSync(path.join(mobile,'ios/App/App/MainViewController.swift'),'utf8')
const probe=swift.split('web.evaluateJavaScript("""')[1].split('"""')[0]
assert(probe.includes('\\(locale)'))
for(const target of ['he','en']){
 const select={value:'he',dispatchEvent:e=>{assert.equal(e.type,'change');changes++}}
 let changes=0,visible=false
 const document={documentElement:{lang:'he',dir:'rtl'},querySelector:s=>s==='#lang'?select:null,
  querySelectorAll:()=>visible?[{offsetWidth:10,offsetHeight:10}]:[]}
 const evaluate=()=>require('node:vm').runInNewContext(probe.replace('\\(locale)',target),{document,Event})
 assert.equal(evaluate(),false)
 assert.equal(changes,0)
 visible=true
 assert.equal(evaluate(),target==='he')
 assert.equal(changes,target==='he'?0:1)
 document.documentElement.lang=target
 document.documentElement.dir=target==='en'?'rtl':'ltr'
 assert.equal(evaluate(),false)
 document.documentElement.dir=target==='en'?'ltr':'rtl'
 assert.equal(evaluate(),true)
}
console.log('PASS simulator language selection waits for login and correct page direction')
const {prepare}=require('../mobile/ios-simulator.cjs')
const {candidates,createPhone}=require('../mobile/ios-simulator.cjs')
const prefix='com.apple.CoreSimulator.SimDeviceType.',runtime='com.apple.CoreSimulator.SimRuntime.iOS-27-2'
const inventory={runtimes:[{isAvailable:false,identifier:runtime+'-beta',version:'28'},
 {isAvailable:true,identifier:runtime,version:'27.2',supportedDeviceTypes:['iPad-Pro','iPhone-18','iPhone-17'].map(n=>({identifier:prefix+n}))}],
 devices:{[runtime]:[{isAvailable:true,deviceTypeIdentifier:prefix+'iPhone-18'}]}}
assert.deepEqual(candidates(inventory),[[prefix+'iPhone-18',runtime],[prefix+'iPhone-17',runtime]])
const uuid='12345678-abcd-1234-abcd-123456789abc'
const {capture}=require('../mobile/ios-simulator.cjs')
const {displayCandidates,checkSize}=require('../mobile/ios-simulator.cjs')
const duo=structuredClone(inventory)
duo.runtimes[1].supportedDeviceTypes=[{identifier:prefix+'iPhone-Duo'}]
duo.runtimes.push({isAvailable:true,identifier:runtime+'-older',version:'26.1',supportedDeviceTypes:[{identifier:prefix+'iPhone-16-Pro-Max'}]})
duo.devicetypes=[{identifier:prefix+'iPhone-17-Pro'}]
assert.deepEqual(displayCandidates(duo,'large'),[[prefix+'iPhone-16-Pro-Max',runtime+'-older']])
assert.deepEqual(displayCandidates(duo,'medium')[0],[prefix+'iPhone-17-Pro',runtime])
assert.throws(()=>displayCandidates(duo,'unknown'))
const header=Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000','hex')
for(const [w,h,group] of [[1206,2622,'medium'],[1320,2868,'large'],[1398,2034,'duo']]){
 header.writeUInt32BE(w,16);header.writeUInt32BE(h,20)
 if(group==='duo')assert.throws(()=>checkSize('large',header))
 else assert.equal(checkSize(group,header),w+'x'+h)
 assert.throws(()=>checkSize(group==='large'?'medium':'large',header))
}
console.log('PASS medium and large display selection, size checks and Duo exclusion')
const multi=structuredClone(inventory)
multi.runtimes[1].supportedDeviceTypes.push({identifier:prefix+'iPhone-17-Pro-Max'})
assert.equal(candidates(multi)[0][0],prefix+'iPhone-17-Pro-Max')
const calls=[]
capture(uuid,'route.png',(_,args)=>{
 calls.push(args)
 return calls.length===1?{status:22,stderr:'Cannot choose between 2 displays. Specify one with --display:\n --display=3  LCD-1 (primary-1) 2007x2853\n --display=1  LCD (primary) 1398x2034'}:{status:0}
})
assert.deepEqual(calls,[['simctl','io',uuid,'screenshot','route.png'],['simctl','io',uuid,'screenshot','--display=1','route.png']])
assert.throws(()=>capture(uuid,'route.png',()=>({status:1,stderr:'device offline'})),/device offline/)
const {captureFresh}=require('../mobile/ios-simulator.cjs')
const tmpShots=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-sim-test-'))
const target=path.join(tmpShots,'fixture.png')
const icon=fs.readFileSync(path.join(mobile,'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'))
const attempts=[]
const timeout={status:null,error:Object.assign(Error('timeout'),{code:'ETIMEDOUT'})}
captureFresh(uuid,target,(_,args,opts)=>{
 assert.equal(opts.timeout,60000)
 attempts.push(args.at(-1))
 fs.writeFileSync(args.at(-1),attempts.length===1?icon.subarray(0,200):icon,{flag:'wx'})
 return attempts.length===1?timeout:{status:0}
})
assert.equal(new Set(attempts).size,2)
assert(fs.readFileSync(target).equals(icon))
assert.throws(()=>captureFresh(uuid,target,()=>assert.fail()),/already exists/)
let retries=0
assert.throws(()=>captureFresh(uuid,target+'.timeout',()=>{retries++;return timeout}),/timeout/)
assert.equal(retries,2)
assert.throws(()=>captureFresh(uuid,target+'.partial',(_,args)=>{
 fs.writeFileSync(args.at(-1),icon.subarray(0,200))
 return {status:0}
}),/Incomplete screenshot/)
assert(!fs.existsSync(target+'.partial'))
const shell=fs.readFileSync(path.join(mobile,'codemagic.sh'),'utf8')
assert(shell.indexOf('dakka-login-captured')>shell.indexOf('--check-size'))
assert(swift.includes('fileExists(atPath: NSTemporaryDirectory() + "dakka-login-captured")'))
assert(swift.indexOf('dakka-login-captured')<swift.indexOf('button.click()'))
console.log('PASS login capture handshake, bounded timeout recovery and incomplete PNG rejection')
console.log('PASS phone preference, primary display fallback and capture failure propagation')
assert.equal(createPhone((_,args)=>args[1]==='list'?{status:0,stdout:JSON.stringify(inventory)}:
 args[3].endsWith('18')?{status:147,stderr:'Incompatible device'}:{status:0,stdout:uuid}),uuid)
assert.throws(()=>createPhone(()=>({status:0,stdout:'{"runtimes":[]}'})),/No compatible/)
const work=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-ios-sim-'))
const original=fs.readFileSync(path.join(mobile,'capacitor.config.json'),'utf8')
const check=(cwd,...args)=>cp.spawnSync(process.execPath,['preflight.cjs','--ios',...args],{
 cwd,env:{PATH:process.env.PATH,NODE_PATH:path.join(mobile,'node_modules')},encoding:'utf8'
})
prepare(work)
assert.throws(()=>prepare(work),/empty/)
const config=JSON.parse(fs.readFileSync(path.join(work,'capacitor.config.json'),'utf8'))
assert.equal(config.server.url,'https://staging-188-191-147-129.sslip.io')
assert.deepEqual(config.server.allowNavigation,['staging-188-191-147-129.sslip.io'])
assert(!fs.readFileSync(path.join(work,'www/index.html'),'utf8').includes('https://dakka.co.il'))
assert(!fs.existsSync(path.join(work,'ios/App/App/public')))
assert(!fs.existsSync(path.join(work,'ios/App/App/capacitor.config.json')))
assert(!fs.existsSync(path.join(work,'android')))
assert.equal(fs.readFileSync(path.join(mobile,'capacitor.config.json'),'utf8'),original)
for(const [dir,args] of [[mobile,[]],[work,['--simulator']]]){
 const result=check(dir,...args)
 assert.equal(result.status,0,result.stderr)
}
assert.equal(check(mobile,'--simulator').status,1)
assert.equal(check(work).status,1)
console.log('PASS isolated iOS simulator copy, release URL unchanged, staging-only fallback and cross-mode rejection')
