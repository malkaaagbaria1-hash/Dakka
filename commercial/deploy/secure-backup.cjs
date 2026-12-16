'use strict'
// Encrypted backup of signing keys. AES-256-GCM (authenticated) + scrypt key derivation (N=2^17, r=8, p=1).
// The password is read from STDIN (first line) — never from arguments or environment, so it does not appear in process lists.
//   node secure-backup.cjs backup  <sourceFolder> <file.dakkabk>
//   node secure-backup.cjs verify  <file.dakkabk> <sourceFolder>   (decrypts in memory, compares SHA-256 with the originals)
//   node secure-backup.cjs list    <file.dakkabk>                  (decrypts in memory, prints file names + SHA-256)
//   node secure-backup.cjs restore <file.dakkabk> <targetFolder>   (refuses to overwrite existing files)
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const MAGIC=Buffer.from('DAKKABK1'),N=1<<17,R=8,P=1
const readPassword=()=>new Promise((ok,fail)=>{let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{const pw=s.split(/\r?\n/)[0];pw?ok(pw):fail(Error('No password on stdin'))})})
const derive=(pw,salt)=>crypto.scryptSync(pw.normalize('NFC'),salt,32,{N,r:R,p:P,maxmem:256*1024*1024})
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
function seal(pw,obj){
 const salt=crypto.randomBytes(16),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',derive(pw,salt),iv)
 c.setAAD(MAGIC);const body=Buffer.concat([c.update(JSON.stringify(obj)),c.final()])
 return Buffer.concat([MAGIC,salt,iv,c.getAuthTag(),body])
}
function open(pw,buf){
 if(!buf.subarray(0,8).equals(MAGIC))throw Error('Not a Dakka backup file')
 const salt=buf.subarray(8,24),iv=buf.subarray(24,36),tag=buf.subarray(36,52),body=buf.subarray(52)
 const d=crypto.createDecipheriv('aes-256-gcm',derive(pw,salt),iv);d.setAAD(MAGIC);d.setAuthTag(tag)
 try{return JSON.parse(Buffer.concat([d.update(body),d.final()]).toString())}catch{throw Error('Wrong password or damaged file')}
}
;(async()=>{
 const [cmd,a,b]=process.argv.slice(2)
 if(!['backup','verify','list','restore'].includes(cmd)||!a)throw Error('Usage: backup|verify|list|restore ...')
 const pw=await readPassword()
 if(cmd==='backup'){
  const files={};for(const f of fs.readdirSync(a)){const p=path.join(a,f);if(fs.statSync(p).isFile())files[f]=fs.readFileSync(p).toString('base64')}
  if(!Object.keys(files).length)throw Error('Source folder is empty')
  if(fs.existsSync(b))throw Error('Backup file already exists: '+b)
  fs.writeFileSync(b,seal(pw,{format:1,created:new Date().toISOString(),files}),{flag:'wx'})
  console.log('BACKUP-WRITTEN',Object.keys(files).length,'files')
 }else{
  const data=open(pw,fs.readFileSync(a))
  if(cmd==='list')for(const [f,v] of Object.entries(data.files))console.log(f,sha(Buffer.from(v,'base64')))
  if(cmd==='verify'){
   let ok=true
   for(const [f,v] of Object.entries(data.files)){const same=sha(Buffer.from(v,'base64'))===sha(fs.readFileSync(path.join(b,f)));ok&&=same;console.log(same?'MATCH':'DIFFERENT',f)}
   const missing=fs.readdirSync(b).filter(f=>!data.files[f]);if(missing.length){ok=false;console.log('NOT IN BACKUP',missing.join(', '))}
   console.log(ok?'VERIFY-OK':'VERIFY-FAILED');if(!ok)process.exitCode=2
  }
  if(cmd==='restore'){
   fs.mkdirSync(b,{recursive:true})
   for(const [f,v] of Object.entries(data.files)){fs.writeFileSync(path.join(b,f),Buffer.from(v,'base64'),{flag:'wx'});console.log('restored',f)}
  }
 }
})().catch(e=>{console.error('ERROR:',e.message);process.exitCode=1})
