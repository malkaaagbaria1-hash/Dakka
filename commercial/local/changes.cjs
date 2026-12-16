'use strict'
const {randomUUID}=require('node:crypto')

// Only the server's scoped board determines subscriptions. A wake-up has no data.
function changes(store,timeout=20000){
 const topics=new Map(),sessions=new Map()
 function remove(id){
  const s=sessions.get(id)
  if(!s)return
  sessions.delete(id)
  for(const topic of s.topics){
   const set=topics.get(topic)
   set.delete(s)
   if(!set.size)topics.delete(topic)
  }
  for(const done of s.waiters)done(true)
 }
 function attach(id,board){
  const {uid,me,orders}=board
  const names=new Set(['self:'+uid])
  if(me.org)names.add('zones:'+me.org)
  if(me.role==='manager')names.add('manager:'+me.org)
  if(me.role==='courier'&&!me.org&&me.available&&me.shift)names.add('pool:'+me.zone)
  for(const o of [...orders,...board.receiving||[]]){
   if(['assigned','picked'].includes(o.status)){
    names.add('order:'+o.id)
    if(o.courier)names.add('gps:'+o.courier)
   }
  }
  for(const offer of board.offers)names.add('order:'+offer.id)
  let s=sessions.get(id)
  if(!s){
   s={cursor:randomUUID(),waiters:new Set(),topics:new Set()}
   sessions.set(id,s)
  }
  for(const name of s.topics)if(!names.has(name)){
   const set=topics.get(name)
   set.delete(s)
   if(!set.size)topics.delete(name)
  }
  for(const name of names){
   if(!topics.has(name))topics.set(name,new Set())
   topics.get(name).add(s)
  }
  s.topics=names
  s.last=Date.now()
  return s.cursor
 }
 store.subscribe(writes=>{
  const changed=new Set()
  function mark(name,value){
   if(value)for(const s of topics.get(name+':'+value)||[])changed.add(s)
  }
  for(const {c,k,x} of writes){
   if(c==='blocked')mark('self',k)
   if(!x)continue
   if(c==='fleetProfiles'){
    mark('self',k);mark('gps',k);mark('manager',x.org)
   }else if(c==='menuRequests'||c==='pickupOrders'||c==='pickupMenus'){
    mark('self',x.owner);mark('self',x.recipient)
   }else if(c==='dispatchOrders'){
    mark('order',k);mark('self',x.owner);mark('self',x.courier);mark('self',x.recipient)
    mark('manager',x.org);mark('pool',x.pool)
   }else if(c==='dispatchMessages'){
    mark('order',x.order);mark('self',x.owner);mark('self',x.courier);mark('manager',x.org)
   }else if(c==='dispatchPlans'||c==='dispatchShifts'){
    mark('self',x.courier);mark('manager',x.org)
   }else if(c==='dispatchZones')mark('zones',x.org)
   else if(['dispatchTickets','dispatchBranches','fleetOrgs'].includes(c))mark('self',x.owner)
  }
  for(const s of changed){
   s.cursor=randomUUID()
   for(const done of s.waiters)done(true)
  }
 })
 function wait(id,since,res,send){
  const s=sessions.get(id)
  if(!s||s.cursor!==since)return send({changed:true})
  if(s.waiters.size>=4)return send({error:'Too many listeners'},429)
  s.last=Date.now()
  const done=changed=>{
   clearTimeout(timer)
   s.waiters.delete(done)
   res.off('close',close)
   if(changed!==null&&!res.destroyed)send({changed})
  }
  const close=()=>done(null)
  const timer=setTimeout(()=>done(false),timeout)
  res.once('close',close)
  s.waiters.add(done)
 }
 function prune(now=Date.now()){
  for(const [id,s] of sessions)if(now-s.last>120000)remove(id)
 }
 return {attach,wait,remove,prune}
}
module.exports=changes
