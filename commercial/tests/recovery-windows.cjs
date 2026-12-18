'use strict'
// Local fixture only. No SSH, no project or staging records.
const {createArchive,checkArchive}=require('../deploy/staging-recovery.cjs')
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
if(process.platform!=='win32')throw Error('Requires Windows DPAPI')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'dakka-protection-'))
const file=path.join(dir,'synthetic.sqlite'),backup=path.join(dir,'synthetic.dpapi')
const db=new DatabaseSync(file)
db.exec("CREATE TABLE fixture(v TEXT); INSERT INTO fixture VALUES('synthetic-test-only')")
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
db.close()
const data=fs.readFileSync(file),hash=crypto.createHash('sha256').update(data).digest('hex')
const release='rc17-00000000'
assert.throws(()=>createArchive(data,release,'bad hash'))
const encrypted=createArchive(data,release,hash)
assert(!encrypted.includes(Buffer.from('synthetic-test-only')))
fs.writeFileSync(backup,encrypted,{flag:'wx'})
assert.equal(checkArchive(fs.readFileSync(backup),release),hash)
assert.throws(()=>checkArchive(encrypted,'rc17-00000001'))
encrypted[encrypted.length-1]^=1
assert.throws(()=>checkArchive(encrypted,release))
console.log('PASS local synthetic SQLite protection, persisted round trip, wrong digest, wrong revision and tampering')
