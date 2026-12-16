const root=document.querySelector('#app'),notice=document.querySelector('#notice')
const menu=location.hash.slice(1),kiosk=new URLSearchParams(location.search).get('kiosk')==='1'
const storage='pickup:'+menu,lang=sessionStorage.pickupLanguage==='en'?'en':'he'
const L=(he,en)=>lang==='en'?en:he,money=x=>'₪'+(x/100).toFixed(2)
document.documentElement.lang=lang
document.documentElement.dir=L('rtl','ltr')
const language=document.querySelector('#language')
language.textContent=L('English','עברית')
language.onclick=()=>{sessionStorage.pickupLanguage=L('en','he');location.reload()}
window.onhashchange=()=>location.reload()
function el(parent,tag,text=''){
 const n=document.createElement(tag);n.textContent=text;parent.append(n);return n
}
async function call(action,data={}){
 const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,menu,...data})})
 const result=await r.json()
 if(!r.ok)throw Error(result.error||'Unavailable')
 return result
}
function fail(error){
 notice.textContent=error.message==='Invalid coupon'?L('קופון לא תקין','Invalid coupon'):
 error.message==='Too many attempts'?L('נא לנסות שוב מאוחר יותר','Try again later'):
 L('לא ניתן להשלים את הפעולה. בדקו את החיבור ורעננו.','Unable to complete. Check your connection and refresh.')
}
function track(receipt){
 root.replaceChildren()
 const heading=el(root,'h1'),state=el(root,'p'),again=el(root,'button',L('הזמנה חדשה','New order'))
 again.onclick=()=>{sessionStorage.removeItem(storage);location.reload()}
 const states={waiting:L('ממתין לאישור העסק','Waiting for confirmation'),preparing:L('בהכנה','Preparing'),ready:L('מוכן לאיסוף','Ready for pickup'),collected:L('נאסף','Collected'),rejected:L('העסק דחה את ההזמנה','Declined by the business')}
 async function poll(){
  try{
   const result=await call('pickupStatus',{receipt})
   heading.textContent='#'+result.number+' · '+money(result.total)
   state.textContent=states[result.state];notice.textContent=''
   if(['collected','rejected'].includes(result.state))return
  }catch(e){fail(e)}
  setTimeout(poll,6000)
 }
 poll()
 if(kiosk)setTimeout(again.onclick,30000)
}
async function start(){
 const saved=sessionStorage.getItem(storage)
 if(saved)return track(saved)
 const data=await call('viewMenu'),receipt=crypto.randomUUID()
 el(root,'h1',data.name)
 el(root,'p',L('איסוף עצמי · תשלום בדלפק · ','Pickup · Pay at the counter · ')+data.address)
 const form=el(root,'section')
 const rows=data.items.map(i=>{
  const label=el(form,'label',i[lang]+' · '+money(i.price))
  const input=el(label,'input');input.type='number';input.min=0;input.max=20;input.value=0
  return {i,input}
 })
 const coupon=el(el(form,'label',L('קופון','Coupon')),'input')
 let loyalty
 if(data.loyalty&&!kiosk){
  loyalty=el(el(form,'label',L('שמירת כרטיסייה במכשיר זה · 10% לאחר 5 איסופים, ללא כפל קופונים','Save a loyalty card on this device · 10% after five pickups, cannot combine with coupons')),'input')
  loyalty.type='checkbox'
 }
 const consent=el(el(form,'label',L('קראתי ואני מסכים לתנאים ולמדיניות הפרטיות','I agree to the terms and privacy policy')),'input')
 consent.type='checkbox'
 for(const [id,title] of [['terms',L('תנאים','Terms')],['privacy',L('פרטיות','Privacy')],['cookies',L('אחסון במכשיר','Device storage')]]){
  const link=el(form,'a',title+' ');link.href='/'+id+'.html';link.target='_blank';link.rel='noopener'
 }
 const sum=el(form,'h2'),review=el(form,'button',L('בדיקת מחיר','Review price')),send=el(form,'button',L('אישור ההזמנה','Place order'))
 let draft
 function reset(){
  draft=null;send.hidden=true;review.hidden=false
  sum.textContent=money(rows.reduce((s,{i,input})=>s+i.price*Number(input.value),0))
 }
 form.oninput=reset;reset()
 review.onclick=async()=>{
  notice.textContent=''
  if(!consent.checked||!rows.some(x=>+x.input.value>0)||rows.some(x=>!x.input.checkValidity())){
   notice.textContent=L('יש לבחור כמויות ולאשר את התנאים','Choose quantities and accept the terms');return
  }
  const request={receipt,revision:data.revision,terms:true,coupon:coupon.value,lines:rows.filter(x=>+x.input.value).map(({i,input})=>({id:i.id,qty:+input.value}))}
  draft=request;review.disabled=true
  try{
   if(loyalty?.checked){
    const key='loyalty:'+menu
    request.card=localStorage.getItem(key)||crypto.randomUUID()
    localStorage.setItem(key,request.card)
   }
   const quoted=await call('pickupQuote',request)
   if(draft!==request)return
   request.total=quoted.total
   request.redeem=quoted.redeem
   sum.textContent=L('לתשלום בדלפק ','Due at counter ')+money(quoted.total)
   if(request.card)sum.textContent+=L(' · חותמות: ',' · Stamps: ')+quoted.stamps+(quoted.redeem?' (−5)':'')
   send.hidden=false;review.hidden=true
  }catch(e){fail(e)}finally{review.disabled=false}
 }
 send.onclick=async()=>{
  if(!draft)return
  send.disabled=true
  try{
   await call('pickupOrder',draft)
   sessionStorage.setItem(storage,receipt)
   track(receipt)
  }catch(e){fail(e)}finally{send.disabled=false}
 }
}
start().catch(fail)
