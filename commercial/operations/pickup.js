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
 if(!r.ok)throw Object.assign(Error(result.error||'Unavailable'),{status:r.status})
 return result
}
function fail(error){
 if(error.message==='Menu unavailable'){notice.textContent=L('התפריט אינו זמין כעת','Menu temporarily unavailable');return}
 const minimum=/^Minimum order (\d+)$/.exec(error.message)
 if(minimum){notice.textContent=L('מינימום הזמנה לכתובת זו לפני הנחה ודמי משלוח ','Minimum for this address before discounts and delivery ')+money(+minimum[1]);return}
 notice.textContent=error.message==='Invalid coupon'?L('קופון לא תקין','Invalid coupon'):
 error.message==='Minimum order'?L('לא הגעתם למינימום ההזמנה למשלוח','Below the delivery minimum'):
 error.message==='Outside service area'?L('הכתובת מחוץ לאזור המשלוחים','Address is outside the delivery area'):
 error.message==='Address not found'?L('הכתובת לא נמצאה. נסו "שימוש במיקום שלי"','Address not found. Try "Use my location"'):
 error.message==='Invalid phone'?L('מספר טלפון לא תקין','Invalid phone number'):
 error.message==='Business closed'?L('העסק אינו מקבל הזמנות כרגע','This business is not taking orders right now'):
 error.message==='Too many attempts'?L('נא לנסות שוב מאוחר יותר','Try again later'):
 L('לא ניתן להשלים את הפעולה. בדקו את החיבור ורעננו.','Unable to complete. Check your connection and refresh.')
}
function track(receipt){
 root.replaceChildren()
 const heading=el(root,'h1'),state=el(root,'p'),again=el(root,'button',L('הזמנה חדשה','New order'))
 again.onclick=()=>{sessionStorage.removeItem(storage);location.reload()}
 const states={waiting:L('ממתין לאישור העסק','Waiting for confirmation'),preparing:L('בהכנה','Preparing'),ready:L('מוכן לאיסוף','Ready for pickup'),collected:L('נאסף','Collected'),dispatched:L('הועבר למשלוח','Sent for delivery'),delivered:L('נמסר','Delivered'),rejected:L('העסק דחה את ההזמנה','Declined by the business')}
 async function poll(){
  try{
   const result=await call('pickupStatus',{receipt})
   heading.textContent='#'+result.number+' · '+money(result.total)
   state.textContent=states[result.state];notice.textContent=''
   if(['collected','delivered','rejected'].includes(result.state))return
  }catch(e){fail(e)}
  setTimeout(poll,6000)
 }
 poll()
 if(kiosk)setTimeout(again.onclick,30000)
}
async function start(){
 const saved=sessionStorage.getItem(storage)
 if(saved)return track(saved)
 const pending=storage+':pending'
 const previous=sessionStorage.getItem(pending)
 if(previous){
  try{
   await call('pickupStatus',{receipt:previous})
   sessionStorage.setItem(storage,previous);sessionStorage.removeItem(pending)
   return track(previous)
  }catch(e){if(e.status!==400)throw e}
 }
 const data=await call('viewMenu'),receipt=previous||crypto.randomUUID()
 el(root,'h1',data.name)
 const report=el(root,'details')
 el(report,'summary',L('דיווח על התפריט','Report this menu'))
 for(const [reason,title] of [['content',L('תוכן פוגעני','Offensive content')],['misleading',L('מידע מטעה','Misleading information')],['privacy',L('פגיעה בפרטיות','Privacy concern')]]){
  const flag=el(report,'button',title);flag.type='button';flag.dataset.report=reason
  flag.onclick=async()=>{
   flag.disabled=true
   try{
    await call('reportMenu',{reason})
    report.replaceChildren();el(report,'summary',L('הדיווח נשלח לבדיקה','Report sent for review'))
   }catch(e){flag.disabled=false;fail(e)}
  }
 }
 el(root,'p',(data.delivery?L('איסוף עצמי או משלוח · ','Pickup or delivery · '):L('איסוף עצמי · תשלום בדלפק · ','Pickup · Pay at the counter · '))+data.address)
 if(data.closed){el(root,'p',L('העסק אינו מקבל הזמנות כרגע','This business is not taking orders right now'));return}
 const form=el(root,'section')
 const rows=data.items.map(i=>{
  const label=el(form,'label',i[lang]+' · '+money(i.price)+(i.available===false?' · '+L('לא זמין כעת','Not available now'):''))
  if(i.img){const im=el(label,'img');im.src='/menu-img/'+i.img;im.alt=i[lang];im.className='menuPhoto';im.loading='lazy'}
  const input=el(label,'input');input.type='number';input.min=0;input.max=20;input.value=0
  if(i.available===false){input.disabled=true;label.classList.add('itemOff')}
  const picks=(i.extras||[]).map(x=>{const c=el(el(form,'label','+ '+x[lang]+(x.price?' · '+money(x.price):'')),'input');c.type='checkbox';return {x,c}})
  return {i,input,picks}
 })
 // Delivery to the customer (when the business enabled it): address + phone, fee and minimum shown.
 let mode,address,phone,here
 if(data.delivery&&!kiosk){
  mode=el(el(form,'label',L('אופן קבלה','How to receive')),'select')
  for(const [v,t] of [['pickup',L('איסוף עצמי','Pickup')],['delivery',L('משלוח · ','Delivery · ')+money(data.delivery.fee)+(data.delivery.min?L(' · מינימום ',' · minimum ')+money(data.delivery.min):'')]])el(mode,'option',t).value=v
  address=el(el(form,'label',L('כתובת למשלוח','Delivery address')),'input')
  phone=el(el(form,'label',L('טלפון','Phone')),'input');phone.type='tel'
  const loc=el(form,'button',L('שימוש במיקום שלי','Use my location'));loc.type='button'
  let positionRequest=0
  function clearPosition(){
   positionRequest++;here=null;loc.disabled=false;notice.textContent='';reset()
  }
  address.oninput=clearPosition
  loc.onclick=()=>{
   clearPosition()
   const request=positionRequest
   const unavailable=()=>{if(request===positionRequest){loc.disabled=false;notice.textContent=L('המיקום לא זמין','Location unavailable')}}
   if(!navigator.geolocation)return unavailable()
   loc.disabled=true
   navigator.geolocation.getCurrentPosition(r=>{
    if(request!==positionRequest)return
    here=[r.coords.latitude,r.coords.longitude];loc.disabled=false;reset()
    notice.textContent=L('המיקום נשמר','Location saved')
   },unavailable,{timeout:12000,enableHighAccuracy:true})
  }
  const show=()=>{const off=mode.value!=='delivery'?'none':'';for(const x of [address.parentElement,phone.parentElement,loc])x.style.display=off}
  mode.onchange=()=>{clearPosition();show()};show()
 }
 const coupon=el(el(form,'label',L('קופון','Coupon')),'input')
 let loyalty
 if(data.loyalty&&!kiosk){
  loyalty=el(el(form,'label',L('שמירת כרטיסייה במכשיר זה · 10% לאחר 5 איסופים, ללא כפל קופונים','Save a loyalty card on this device · 10% after five pickups, cannot combine with coupons')),'input')
  loyalty.type='checkbox'
 }
 const consent=el(el(form,'label',L('קראתי ואני מסכים לתנאים ולמדיניות הפרטיות','I agree to the terms and privacy policy')),'input')
 consent.type='checkbox'
 for(const [id,title] of [['terms',L('תנאים','Terms')],['privacy',L('פרטיות','Privacy')],['cookies',L('אחסון במכשיר','Device storage')]]){
  const link=el(form,'a',title);link.style.marginInlineEnd='14px';link.href='/'+id+'.html';link.target='_blank';link.rel='noopener'
 }
 const sum=el(form,'h2'),review=el(form,'button',L('בדיקת מחיר','Review price')),send=el(form,'button',L('אישור ההזמנה','Place order'))
 let draft
 function reset(){
  draft=null;send.hidden=true;review.hidden=false
  sum.textContent=money(rows.reduce((s,{i,input,picks})=>s+(i.price+picks.reduce((n,p)=>n+(p.c.checked?p.x.price:0),0))*Number(input.value),0))
 }
 form.oninput=reset;reset()
 review.onclick=async()=>{
  notice.textContent=''
  if(!consent.checked||!rows.some(x=>+x.input.value>0)||rows.some(x=>!x.input.checkValidity())){
   notice.textContent=L('יש לבחור כמויות ולאשר את התנאים','Choose quantities and accept the terms');return
  }
  const request={receipt,revision:data.revision,terms:true,coupon:coupon.value,lines:rows.filter(x=>+x.input.value).map(({i,input,picks})=>({id:i.id,qty:+input.value,extras:picks.filter(p=>p.c.checked).map(p=>p.x.id)}))}
  if(mode?.value==='delivery'){
   if(!address.value.trim()||!phone.value.trim()){notice.textContent=L('יש למלא כתובת וטלפון','Enter address and phone');return}
   Object.assign(request,{mode:'delivery',address:address.value,phone:phone.value},here?{to:here}:{})
  }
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
   sum.textContent=(request.mode?L('לתשלום לשליח (כולל משלוח) ','Pay the courier (incl. delivery) '):L('לתשלום בדלפק ','Due at counter '))+money(quoted.total)
   if(request.card)sum.textContent+=L(' · חותמות: ',' · Stamps: ')+quoted.stamps+(quoted.redeem?' (−5)':'')
   send.hidden=false;review.hidden=true
  }catch(e){fail(e)}finally{review.disabled=false}
 }
 send.onclick=async()=>{
  if(!draft)return
  send.disabled=true
  try{
   sessionStorage.setItem(pending,receipt)
   await call('pickupOrder',draft)
   sessionStorage.setItem(storage,receipt)
   sessionStorage.removeItem(pending)
   track(receipt)
  }catch(e){
   if(e.status===400||e.status===429)sessionStorage.removeItem(pending)
   fail(e)
  }finally{send.disabled=false}
 }
}
start().catch(fail)
