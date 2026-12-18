'use strict'
// Optional operator-configured Telegram webhook. No bot API token on the server.
// A dedicated webhook connection belonging to the merchant supplies the POS rules.
const crypto=require('node:crypto')
function telegram({db,pos,secret,bindings,now=Date.now}){
 if(typeof secret!=='string'||!/^[A-Za-z0-9_-]{32,256}$/.test(secret)||!Array.isArray(bindings)||!bindings.length)throw Error('Invalid Telegram configuration')
 const chats=new Map(),unique=new Set()
 for(const {chat,connection,owner,lang} of bindings){
  if(!Number.isSafeInteger(chat)||chat<=0||chats.has(chat)||unique.has(connection)||!/^pos_[a-f0-9]{24}$/.test(connection)||typeof owner!=='string'||!owner)throw Error('Invalid Telegram binding')
  chats.set(chat,{connection,owner,lang});unique.add(connection)
 }
 const lookup=db.prepare("SELECT secret FROM pos_connections WHERE id=? AND owner=? AND active=1 AND provider='webhook'")
 const pending=new Map()
 return async(header,body)=>{
  if(typeof header!=='string'||Buffer.byteLength(header)!==Buffer.byteLength(secret)||!crypto.timingSafeEqual(Buffer.from(header),Buffer.from(secret)))return {status:403,body:{}}
  const ignore={status:200,body:{}}
  let update
  try{update=JSON.parse(body)}catch{return {status:400,body:{}}}
  const m=update?.message,chat=m?.chat?.id,b=chats.get(chat)
  if(!b||m.chat.type!=='private'||m.from?.id!==chat||m.from.is_bot!==false||
     !Number.isSafeInteger(update.update_id)||!Number.isSafeInteger(m.date)||Math.abs(now()/1000-m.date)>300||
     typeof m.text!=='string'||m.text.length>400||m.forward_origin||m.via_bot||m.sender_chat)return ignore
  const row=lookup.get(b.connection,b.owner)
  if(!row)return ignore
  const reply=(he,en)=>({status:200,body:{method:'sendMessage',chat_id:chat,text:b.lang==='en'?en:he}})
  const usage=()=>reply('הזמנה חדשה /order REF LAT LON ADDRESS או בדיקת מצב /status REF. אין לשלוח פרטי תשלום או קוד מסירה.','Use /order REF LAT LON ADDRESS or /status REF. Never send payment data or a delivery PIN.')
  const match=/^\/(order|status) ([a-zA-Z0-9_-]{1,40})(?: (\d{2}(?:\.\d{1,8})?) (\d{2}(?:\.\d{1,8})?) ([^\r\n]{2,180}))?$/.exec(m.text.trim())
  if(!match)return usage()
  const [,action,ref,lat,lon,address]=match
  const externalId='TG-'+b.connection+'-'+ref
  if(action==='order'&&(!address?.trim()||+lat<29||+lat>34||+lon<34||+lon>36.1)||action==='status'&&address)return usage()
  const key=b.connection+'/'+externalId
  if(pending.has(key))return ignore
  const raw=JSON.stringify(action==='status'?{type:'status',externalId}:{externalId,address:{lat:+lat,lon:+lon,text:address.trim()},payment:'unpaid'})
  pending.set(key,true)
  try{
   const r=await pos.inbound(b.connection,raw,{'x-dakka-signature':pos.signature(row.secret,raw)})
   if(r.status!==200&&r.status!==201)return reply('לא ניתן לאשר. בדקו את ההזמנה בדקה לפני ניסיון נוסף.','Cannot confirm. Check Dakka before retrying.')
   if(action==='order')return r.body.duplicate?reply('ההזמנה כבר רשומה.','Already recorded.'):reply('ההזמנה נרשמה בדקה.','Order recorded in Dakka.')
   const labels={received:['התקבלה','Received'],courier_assigned:['שויך שליח','Assigned'],picked_up:['נאספה','Picked up'],delivered:['נמסרה','Delivered'],cancelled:['בוטלה','Cancelled']}
   return reply(...(labels[r.body.status]||['בדקו בדקה','Check Dakka']))
  }finally{pending.delete(key)}
 }
}
module.exports=telegram
