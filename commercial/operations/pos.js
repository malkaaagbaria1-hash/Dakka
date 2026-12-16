// Restaurant "POS connection" page: connections per branch, secret, test, simulator, sync & error log.
const POS_L={
 title:['חיבור לקופה','POS connection'],
 intro:['קבלת הזמנות משלוח אוטומטית מהקופה או מערוץ הזמנות. כל הזמנה נכנסת לשיבוץ לפי הגדרות חברת המשלוחים.','Receive delivery orders automatically from your POS or ordering channel. Each order is dispatched by your delivery company settings.'],
 provider:['ספק','Provider'],name:['שם החיבור','Connection name'],branch:['סניף','Branch'],callback:['כתובת HTTPS מאושרת לעדכוני סטטוס (לא חובה)','Approved HTTPS status callback URL (optional)'],
 add:['הוספת חיבור','Add connection'],test:['בדיקת חיבור','Test connection'],simulate:['שליחת הזמנת בדיקה מהמדמה','Send test order from simulator'],
 rotate:['החלפת מפתח','Rotate secret'],remove:['מחיקה','Remove'],disable:['השבתה','Disable'],enable:['הפעלה','Enable'],
 endpoint:['כתובת קבלת הזמנות','Order endpoint'],secret:['מפתח חתימה — מוצג פעם אחת בלבד. שמרו אותו בקופה.','Signing secret — shown once. Store it in the POS.'],
 log:['יומן סנכרון ושגיאות','Sync and error log'],none:['אין חיבורים עדיין','No connections yet'],
 live:['פעיל','Live'],sim:['הדמיה — לא קופה אמיתית','Simulation — not a real POS'],partner:['דורש הסכם/מפתח מהספק','Needs vendor partner access'],
 info:['מידע','Info'],noBranch:['יש להוסיף סניף לפני חיבור קופה','Add a branch before connecting a POS'],
 docs:['פורמט ההזמנה (JSON)','Order format (JSON)'],
 mapping:['מיפוי שדות (JSON): לאיזה שדה בהזמנה של הקופה מתאים כל נתון','Field mapping (JSON): which field of your POS order holds each value'],
 maxPrice:['מחיר משלוח מרבי לאישור אוטומטי בשוק הפתוח (₪)','Max delivery price auto-approved on the open market (₪)'],
 marketNote:['עסק עצמאי: הזמנות מהקופה נשלחות לשוק הפתוח ומאושרות אוטומטית עד המחיר שהגדרתם. מעל המחיר — ההזמנה נדחית ומופיעה ביומן.','Independent business: POS orders go to the open market and are auto-approved up to your limit. Above it the order is refused and logged.'],lastSeen:['הזמנה אחרונה','Last order'],ok:['תקין','OK'],fail:['שגיאה','Error']
}
const POS_SAMPLE=`POST {endpoint}
X-Dakka-Signature: t=<unix>,v1=<HMAC-SHA256(secret, t + "." + body)>
{
 "externalId": "A-1042",
 "customer": {"name": "…", "phone": "+9725…"},
 "address": {"text": "Ahuza 120, Ra'anana", "lat": 32.18, "lon": 34.87, "notes": "floor 2"},
 "items": [{"name": "Pita", "qty": 2, "price": 22}],
 "total": 56, "prepMinutes": 12, "payment": "cash" | "paid", "notes": "…"
}
→ 201 {"id", "deliveryPrice", "eta"} · duplicate externalId → 200 {"duplicate": true}
Status callbacks: received → courier_assigned → picked_up → delivered | cancelled`

let posOpen=false
export async function posPanel(parent,{api,lang,branches}){
 const i=lang==='en'?1:0,T=k=>POS_L[k][i]
 const box=document.createElement('details');box.className='posPanel';box.dataset.test='pos';parent.append(box)
 const sum=document.createElement('summary');sum.textContent=T('title');box.append(sum)
 const el=(p,tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;p.append(e);return e}
 const btn=(p,text,fn,cls='')=>{const b=el(p,'button',text,cls);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){status.textContent=e.message}finally{b.disabled=false}};return b}
 el(box,'p',T('intro'),'muted')
 const status=el(box,'p','','posStatus');status.setAttribute('role','status')
 const body=el(box,'div')
 const origin=location.origin
 async function draw(fresh){
  const data=await api('posList')
  body.replaceChildren()
  const list=el(body,'div','','posList')
  if(!data.connections.length)el(list,'p',T('none'),'muted')
  const names=Object.fromEntries(branches.map(b=>[b.id,b.name]))
  for(const c of data.connections){
   const info=data.providers[c.provider]||{}
   const card=el(list,'article','','posCard');card.dataset.provider=c.provider
   const head=el(card,'div','','row')
   el(head,'h3',c.name+' · '+(info.label||c.provider))
   el(head,'span',info.simulated?T('sim'):info.live?(c.active?T('live'):T('disable')):T('partner'),'badge '+(info.simulated?'demo':info.live?'live':'needs'))
   el(card,'small',T('branch')+': '+(names[c.branch]||'—')+(c.lastSeen?' · '+T('lastSeen')+': '+new Date(c.lastSeen).toLocaleString(lang==='en'?'en-IL':'he-IL'):''))
   if(info.note)el(card,'small',info.note,'muted')
   if(info.live){
    el(card,'label',T('endpoint'))
    const url=el(card,'code',origin+'/pos/'+c.id,'posURL');url.dir='ltr'
   }
   if(fresh?.id===c.id&&fresh.secret){el(card,'label',T('secret'));const s=el(card,'code',fresh.secret,'posSecret');s.dir='ltr'}
   const actions=el(card,'div','','row')
   btn(actions,T('test'),async()=>{const r=await api('posTest',{id:c.id});status.textContent=(r.ok?'✓ ':'✕ ')+T('test')+(r.message?' · '+r.message:'');await draw()})
   if(c.provider==='simulator')btn(actions,T('simulate'),async()=>{const r=await api('posSimulate',{id:c.id});status.textContent=r.error?'✕ '+r.error:'✓ '+(r.id||'').slice(0,8)+(r.duplicate?' (dup)':'');await draw()},'primary').dataset.action='posSimulate'
   if(info.live)btn(actions,T('rotate'),async()=>draw(await api('posRotate',{id:c.id})))
   btn(actions,T('remove'),async()=>{if(confirm(T('remove')+'?')){await api('posRemove',{id:c.id});await draw()}})
  }
  // Add form
  const form=el(body,'div','','posForm')
  if(!branches.length){el(form,'p',T('noBranch'),'muted');return logView(data)}
  const field=(k,node)=>{const w=el(form,'label',T(k));w.append(node);return node}
  const provider=field('provider',document.createElement('select'))
  for(const [id,info] of Object.entries(data.providers)){const o=el(provider,'option',info.label+(info.simulated?' — '+T('sim'):info.live?'':' — '+T('partner')));o.value=id}
  const branch=field('branch',document.createElement('select'))
  for(const b of branches.filter(b=>b.active)){const o=el(branch,'option',b.name);o.value=b.id}
  const name=field('name',document.createElement('input'));name.value='POS'
  const callback=field('callback',document.createElement('input'));callback.dir='ltr';callback.placeholder='https://'
  const mapping=field('mapping',document.createElement('textarea'));mapping.dir='ltr';mapping.rows=5
  mapping.value=JSON.stringify({externalId:'order.id',addressText:'order.delivery.address',customerName:'order.customer.name',customerPhone:'order.customer.phone',items:'order.items',itemName:'title',itemQty:'quantity',total:'order.total',payment:'order.paymentType',cashValue:'CASH'},null,1)
  const mapWrap=mapping.parentElement,show=()=>{mapWrap.hidden=provider.value!=='mapped'};provider.addEventListener('change',show);show()
  let maxPrice=null
  if(data.independent){el(form,'p',T('marketNote'),'muted');maxPrice=field('maxPrice',document.createElement('input'));maxPrice.type='number';maxPrice.min=5;maxPrice.max=500;maxPrice.value=50}
  btn(form,T('add'),async()=>{const r=await api('posSave',{provider:provider.value,branch:branch.value,name:name.value,callback:callback.value,...(provider.value==='mapped'?{mapping:mapping.value}:{}),...(maxPrice?{maxPrice:Math.round(+maxPrice.value*100)}:{})});await draw(r)},'primary').dataset.action='posAdd'
  const help=el(body,'details','','posDocs');el(help,'summary',T('docs'));const pre=el(help,'pre',POS_SAMPLE.replace('{endpoint}',origin+'/pos/<id>'));pre.dir='ltr'
  logView(data)
 }
 function logView(data){
  const log=el(body,'details','','posLog');log.open=true;el(log,'summary',T('log'))
  const ul=el(log,'ul')
  for(const e of data.events.slice(0,30)){
   const li=el(ul,'li','',e.ok?'ok':'fail')
   el(li,'span',new Date(e.at).toLocaleTimeString(lang==='en'?'en-IL':'he-IL'))
   el(li,'b',e.kind)
   el(li,'span',(e.externalId?e.externalId+' · ':'')+e.message)
  }
 }
 box.addEventListener('toggle',()=>{posOpen=box.open;if(box.open)draw().catch(e=>status.textContent=e.message)})
 if(posOpen)box.open=true
 return box
}
