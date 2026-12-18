// Pull or verify an immutable staging SQLite snapshot on the current Windows account.
// Contents stay in memory until protected. This tool never opens the live system or session database.
'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {spawnSync}=require('node:child_process')
const limit=64*1024*1024
const magic=Buffer.from('DakkaStage1\0')
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
function run(command,args,input,maxBuffer){
 const r=spawnSync(command,args,{input,maxBuffer,timeout:120000,windowsHide:true})
 if(r.error||r.status!==0)throw Error('Recovery command failed: '+command+' '+(r.error?.code||r.status))
 return r.stdout
}
function protect(data,reverse=false){
 const operation=reverse?'Unprotect':'Protect'
 const script=`$ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Security
 $buffer=New-Object System.IO.MemoryStream
 [Console]::OpenStandardInput().CopyTo($buffer)
 $result=[System.Security.Cryptography.ProtectedData]::${operation}($buffer.ToArray(),$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
 [Console]::OpenStandardOutput().Write($result,0,$result.Length)`
 return run(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',script],data,limit+65536)
}
function verify(data,expected){
 if(data.length>limit||!data.subarray(0,16).equals(Buffer.from('SQLite format 3\0'))||digest(data)!==expected)throw Error('Snapshot verification failed')
}
function checkArchive(cipher,release,expected){
 const plain=protect(cipher,true)
 try{
  const prefix=Buffer.concat([magic,Buffer.from(release+'\0')])
  if(!plain.subarray(0,prefix.length).equals(prefix))throw Error('Wrong staging release')
  const hash=plain.subarray(prefix.length,prefix.length+64).toString('ascii')
  if(expected&&hash!==expected)throw Error('Hash differs from staging manifest')
  verify(plain.subarray(prefix.length+64),hash)
  return hash
 }finally{plain.fill(0)}
}
function createArchive(data,release,hash){
 verify(data,hash)
 const payload=Buffer.concat([magic,Buffer.from(release+'\0'+hash),data])
 let cipher
 try{cipher=protect(payload)}finally{payload.fill(0)}
 checkArchive(cipher,release,hash)
 return cipher
}
function main(){
 const [mode,release,folder]=process.argv.slice(2)
 if(!['pull','verify'].includes(mode)||!/^rc17-[a-f0-9]{8}$/.test(release)||!folder||process.platform!=='win32')throw Error('Usage on Windows: pull|verify rc17-xxxxxxxx folder')
 const file=path.resolve(folder,release+'.sqlite.dpapi')
 if(mode==='verify'){
  if(fs.statSync(file).size>limit+65536)throw Error('Archive too large')
  console.log('Verified staging snapshot',release,checkArchive(fs.readFileSync(file),release))
  return
 }
 if(fs.existsSync(file))throw Error('Refusing to overwrite an existing archive')
 const dir='/root/'+release
 const remote=(cmd,max)=>run('ssh',['-T','-o','BatchMode=yes','dakka','cd '+dir+' && '+cmd],undefined,max)
 const line=remote("grep -E '^[0-9a-f]{64}  dakka[.]sqlite$' SHA256SUMS",256).toString().trim()
 if(!/^[0-9a-f]{64}  dakka[.]sqlite$/.test(line))throw Error('Missing snapshot in staging manifest')
 const hash=line.slice(0,64)
 if(remote("sqlite3 -readonly dakka.sqlite 'PRAGMA integrity_check;'",1024).toString().trim()!=='ok')throw Error('SQLite integrity check failed')
 const data=remote('cat -- dakka.sqlite',limit)
 try{
  const cipher=createArchive(data,release,hash)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,cipher,{flag:'wx',mode:0o600})
  checkArchive(fs.readFileSync(file),release,hash)
  console.log('Encrypted and verified staging snapshot',release,hash)
 }finally{data.fill(0)}
}
module.exports={createArchive,checkArchive}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
