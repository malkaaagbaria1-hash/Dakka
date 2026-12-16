'use strict'
const {DatabaseSync}=require('node:sqlite')
const crypto=require('node:crypto')
const digest=token=>crypto.createHash('sha256').update(token).digest('hex')

// Keep sessions out of business backups. A password reset rotates the account salt.
module.exports=function sessions(accounts,path=':memory:'){
 const db=new DatabaseSync(path)
 db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,uid TEXT NOT NULL,salt TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS locationSessions(
   uid TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,parent TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
   shift TEXT NOT NULL,created INTEGER NOT NULL)`)
 const account=accounts.prepare("SELECT email,salt,admin FROM accounts WHERE uid=? AND NOT EXISTS(SELECT 1 FROM docs WHERE c='blocked' AND k=accounts.uid)")
 const add=db.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
 const lookup=db.prepare('SELECT uid,salt,expires FROM sessions WHERE id=?')
 const revoke=db.prepare('DELETE FROM sessions WHERE id=?')
 const expire=db.prepare('DELETE FROM sessions WHERE expires<=?')
 const revokeUser=db.prepare('DELETE FROM sessions WHERE uid=? RETURNING id')
 function issue({uid,salt},now=Date.now()){
  if(!salt||account.get(uid)?.salt!==salt)return null
  const token=crypto.randomBytes(32).toString('base64url')
  add.run(digest(token),uid,salt,now+12*3600000)
  return token
 }
 function find(token,now=Date.now()){
  if(typeof token!=='string'||!/^[\w-]{43}$/.test(token))return null
  return authenticate(digest(token),now)
 }
 function authenticate(id,now){
  const record=lookup.get(id)
  if(!record)return null
  const current=account.get(record.uid)
  if(record.expires<=now||current?.salt!==record.salt){
   revoke.run(id)
   return null
  }
  return {id,uid:record.uid,email:current.email,verified:true,admin:current.admin===1}
 }
 const setLocation=db.prepare('INSERT OR REPLACE INTO locationSessions VALUES(?,?,?,?,?)')
 const byLocation=db.prepare('SELECT * FROM locationSessions WHERE id=?')
 const stopLocation=db.prepare('DELETE FROM locationSessions WHERE uid=?')
 function issueLocation(user,shift,now=Date.now()){
  if(authenticate(user.id,now)?.uid!==user.uid)return null
  const token='gps_'+crypto.randomBytes(32).toString('base64url')
  setLocation.run(user.uid,digest(token),user.id,shift,now)
  return token
 }
 function location(token,shift,now=Date.now()){
  if(typeof token!=='string'||!/^gps_[\w-]{43}$/.test(token))return null
  const record=byLocation.get(digest(token))
  if(!record||record.shift!==shift||authenticate(record.parent,now)?.uid!==record.uid)return null
  return {uid:record.uid,verified:true,locationShift:shift,created:record.created}
 }
 return {issue,find,issueLocation,location,stopLocation:uid=>stopLocation.run(uid),
  revoke:id=>revoke.run(id),revokeUser:uid=>revokeUser.all(uid),prune:()=>expire.run(Date.now()),close:()=>db.close()}
}
