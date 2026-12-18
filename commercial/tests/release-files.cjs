// Compare fresh, locally unpacked archives against their reviewed source tree.
// Run from the project root. This does not extract anything or contact a server.
'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assert=require('node:assert/strict')
const [commercial,staging,android]=process.argv.slice(2)
assert(commercial&&staging&&android,'Provide unpacked commercial, staging and Android build source roots')
const files=root=>{
 const list=[]
 function walk(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   const file=path.join(dir,entry.name)
   assert(!entry.isSymbolicLink(),'Unexpected link')
   if(entry.isDirectory())walk(file)
   else {assert(entry.isFile());list.push(path.relative(root,file).replaceAll(path.sep,'/'))}
  }
 }
 walk(root)
 return list.sort()
}
const digest=(dir,name)=>crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,name))).digest('hex')
const release=files(commercial),server=files(staging)
const compare=(a,b,f)=>assert.equal(digest(a,f),digest(b,f),'Mismatch in '+f)
for(const file of release){
 assert(!/(^|\/)(?:secrets|evidence|node_modules|data|\.git|\.env)(?:\/|$)|google-services\.json|\.(?:jks|p12|p8|pem|key|dpapi|sqlite|log|bak|keystore)$/i.test(file),'Unexpected payload '+file)
 compare('.',commercial,file)
}
for(const file of server){
 assert(release.includes(file),'Staging-only file '+file)
 compare(staging,commercial,file)
}
for(const file of release.filter(f=>/^(?:local|operations|functions)\//.test(f)))assert(server.includes(file),'Missing on staging '+file)
for(const file of ['codemagic.yaml','package-lock.json','mobile/package-lock.json','mobile/codemagic.sh','mobile/ios-build-number.sh','tests/ios-build-number.sh','RELEASE_READINESS.md','MERCHANT-OPERATIONS.md','mobile/ios-simulator.cjs','tests/ios-simulator.cjs','deploy/grow-check.cjs','tests/grow-check.cjs','LAUNCH-CHECKLIST.md'])assert(release.includes(file),'Missing '+file)
const test=JSON.parse(fs.readFileSync(path.join(commercial,'package.json'))).scripts.test
for(const file of test.match(/tests\/[\w.-]+\.cjs/g))assert(release.includes(file),'Test omitted '+file)
const native=release.filter(f=>/^mobile\/android\/app\/src\/main\/java\/.+\.java$/.test(f))
assert(native.length>=4)
for(const file of native)compare(commercial,android,file)
console.log('PASS matching source files',release.length,'staging',server.length,'Android Java',native.length)
