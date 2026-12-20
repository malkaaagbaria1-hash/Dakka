import {connect} from './transport.js'
import {labels} from './lang.js'
import {wageReport} from './finance.js'
import {tracking} from './tracking.js'
import './apple-config.js'
import {appleMap,searchAddress,editBoundary,liveMap,pruneLiveMaps} from './apple.js'
import {posPanel} from './pos.js'
import {fleetMap} from './fleet-map.js'
import {zoneManager} from './zones.js'
import {crewPanels} from './crew.js'
import {signaturePad} from './signature.js'
import {shop} from './shop.js'
import {siteSections} from './site.js'
const $=s=>document.querySelector(s),root=$('#app'),notice=$('#notice'),exit=$('#exit')
const lang=localStorage.language==='en'?'en':'he',idx=['ar','he','en'].indexOf(lang)
document.documentElement.lang=lang
document.documentElement.dir=lang==='en'?'ltr':'rtl'
$('#lang').value=lang
$('#lang').setAttribute('aria-label',lang==='he'?'שפה':'Language')
$('#lang').onchange=e=>{localStorage.language=e.target.value;location.reload()}
const t=k=>labels[k]?.[idx]||k,money=n=>'₪'+(n/100).toFixed(2),time=n=>new Date(n).toLocaleString(lang==='he'?'he-IL':'en-IL',{timeZone:'Asia/Jerusalem'})
const vehicles=['bike','scooter','car','van'],statuses=['open','assigned','picked','delivered','cancelled']
const sample=window.dakkaMode==='sample',pilot=window.dakkaMode==='pilot'
if(pilot||sample)el($('#mode'),'span',t(pilot?'pilot':'sample'),'tag')
const appName=t('appName')
let nativePushFor=null
const shiftLocation=window.Capacitor?.isNativePlatform?.()&&window.Capacitor.Plugins.ShiftLocation
document.title=appName+' · '+t('tagline')
$('.wordmark strong').firstChild.nodeValue=appName
$('.wordmark strong').dir=document.documentElement.dir
$('.wordmark small').textContent=t('tagline')
if(!window.offlineShow&&!window.dakkaAppleToken)window.dakkaAppleReady=fetch('/mapkit-token',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(x=>{if(x?.token){window.dakkaAppleToken=x.token;if(state)render(state)}}).catch(()=>{})
let api,state,revision=0,adminView=false,watch=null,lastGPS=0
function el(parent,tag,text='',cls=''){
 const e=document.createElement(tag);e.textContent=text;e.className=cls;parent.append(e);return e
}
const div=(p,c='')=>el(p,'div','',c),heading=(p,k)=>el(p,'h2',t(k)),line=(p,x)=>el(p,'p',x)
// Folding panels keep their open/closed state across re-renders (the screen redraws after every action and live update).
const openPanels=new Set()
function panel(p,title,fold=false){
 const x=el(p,fold?'details':'section');el(x,fold?'summary':'h2',t(title))
 if(fold){x.dataset.panel=title;x.open=openPanels.has(title);x.addEventListener('toggle',()=>{if(x.open)openPanels.add(title);else openPanels.delete(title)})}
 return x
}
function error(e){const key=e.message==='Verify email'?'verify':typeof GeolocationPositionError!=='undefined'&&e instanceof GeolocationPositionError||/location/i.test(e?.message||'')&&!labels[e.message]?'locationPermission':e.message;notice.textContent=t(labels[key]?key:'requestError')}
// ESC/POS raster stripes let the browser shape Hebrew instead of relying on a
// printer-specific code page. Feed only. No drawer, cut or persistent commands.
function kitchenRaster(rows,width){
 if(width!==384&&width!==576)throw Error('paper')
 const canvas=document.createElement('canvas')
 canvas.width=width;canvas.height=40
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 ctx.direction=lang==='he'?'rtl':'ltr'
 ctx.textAlign='start';ctx.textBaseline='middle'
 const chunks=[Uint8Array.of(27,64)]
 function stripe(text){
  if(chunks.length>600)throw Error('ticket')
  ctx.fillStyle='white';ctx.fillRect(0,0,width,40)
  ctx.fillStyle='black';ctx.fillText(text,lang==='he'?width-8:8,20,width-16)
  const px=ctx.getImageData(0,0,width,40).data
  const bytes=new Uint8Array(8+width*5)
  bytes.set([29,118,48,0,width/8,0,40,0])
  for(let j=0;j<width*40;j++)if(px[4*j]<150)bytes[8+(j>>3)]|=128>>(j&7)
  chunks.push(bytes)
 }
 for(const [index,row] of rows.entries()){
  ctx.font=index===0?'bold 28px Arial':'24px Arial'
  let line=''
  for(const word of String(row).trim().split(/\s+/)){
   if(line&&ctx.measureText(line+' '+word).width>width-16){stripe(line);line=''}
   if(line)line+=' '
   for(const char of word){
    if(line&&ctx.measureText(line+char).width>width-16){stripe(line);line=''}
    line+=char
   }
  }
  if(line)stripe(line)
 }
 chunks.push(Uint8Array.of(10,10,10))
 return new Blob(chunks,{type:'application/octet-stream'})
}
function button(p,k,fn){
 const b=el(p,'button',t(k));b.dataset.action=k
 b.onclick=async()=>{b.disabled=true;notice.textContent='';try{await fn()}catch(e){error(e)}finally{b.disabled=false}}
 return b
}
function input(p,k,v='',type='text'){
 // Real (pilot) accounts need 10+ characters with a letter and a digit (server: passwordOK).
 const l=el(p,'label',k==='password'&&type==='password'&&pilot?tr('','סיסמה · 10 תווים לפחות, אות וספרה','Password · 10+ characters, a letter and a digit'):t(k)),i=el(l,'input');i.type=type;i.name=k;i.value=v
 // Phone keyboards must not capitalise, autocorrect or add spaces to sign-in fields; password managers get the right hints.
 if(k==='email'||type==='password'){i.autocapitalize='none';i.setAttribute('autocorrect','off');i.spellcheck=false;i.autocomplete=k==='email'?'username':k==='current'||k==='password'&&!l.closest('[data-signup]')?'current-password':'new-password'}
 if(type==='password'){
  const eye=el(l,'button',tr('','הצגה','Show'));eye.type='button';eye.className='showPw'
  eye.onclick=()=>{const on=i.type==='password';i.type=on?'text':'password';eye.textContent=on?tr('','הסתרה','Hide'):tr('','הצגה','Show')}
 }
 return i
}
function check(p,k,v=false){const i=input(p,k,'','checkbox');i.checked=v;return i}
function select(p,k,values,v){
 const s=el(el(p,'label',t(k)),'select');s.name=k
 for(const x of values){const [key,label]=Array.isArray(x)?x:[x,t(x)];el(s,'option',label).value=key}
 if(v!==undefined)s.value=v
 return s
}
async function nativePoint(){
 const geo=window.Capacitor.Plugins.Geolocation
 if(window.Capacitor.getPlatform()==='android'&&shiftLocation?.systemFixIfNeeded){
  try{
   const fix=await shiftLocation.systemFixIfNeeded()
   if(fix.required!==false)return [fix.latitude,fix.longitude]
  }catch(e){
   // Older installed Capacitor shells lack this method.
   if(e.code!=='UNIMPLEMENTED')throw e
  }
 }
 try{
  const r=await geo.getCurrentPosition({enableHighAccuracy:true,timeout:15000})
  return [r.coords.latitude,r.coords.longitude]
 }catch(error){
  if(window.Capacitor.getPlatform()!=='android'||!['OS-PLUG-GLOC-0014','OS-PLUG-GLOC-0015'].includes(error.code)||!shiftLocation)throw error
  const fix=await shiftLocation.foregroundFix()
  return [fix.latitude,fix.longitude]
 }
}
function locationNow(){
 if(window.Capacitor?.isNativePlatform?.())return nativePoint()
 if(sample)return [32.18,34.87]
 return new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(r=>ok([r.coords.latitude,r.coords.longitude]),no,{timeout:12000,enableHighAccuracy:true}))
}
function mapLink(p,coords,label){
 const a=el(p,'a',label);a.href='https://maps.apple.com/?ll='+coords.join(',')+'&q='+encodeURIComponent(label);a.target='_blank';a.rel='noreferrer'
}
async function act(action,data={}){
 const result=await api(action,data)
 if(result.wrong)throw Error('wrong')
 await refresh()
 if(result.code){
  const link=location.origin+'/#invite='+result.code
  notice.textContent=pilot?(result.handle?'#'+result.handle.slice(0,8)+' · ':'')+tr('','קישור הצטרפות (24 שעות): ','Invite link (24h): ')+link:t('code')+' · '+result.code
  if(pilot)navigator.clipboard?.writeText(link).catch(()=>{})
 }
}
const tr=(ar,he,en)=>[ar,he,en][idx]
const mapHosts=new Map()
let audience=null
function mapProvider(parent,id,couriers,orders){
 if(!window.dakkaAppleToken)return
 let host=mapHosts.get(id)
 if(!host){host=document.createElement('div');mapHosts.set(id,host)}
 parent.append(host)
 const points=[]
 function add(p,title,kind){
  if(p)points.push({lat:p[0],lon:p[1],title,kind})
 }
 couriers.forEach(c=>add(c.location,c.name,'courier'))
 orders.forEach(o=>{
  add(o.from,t('pickup')+' · '+o.id.slice(0,6),'pickup')
  add(o.to,t('dropoff')+' · '+o.id.slice(0,6),'dropoff')
 })
 appleMap(host,points,id==='team'?null:orders[0],lang)
}
function closeUnusedMaps(){
 pruneLiveMaps()
 for(const [id,host] of mapHosts)if(!host.isConnected){
  appleMap(host,[],null,lang)
  mapHosts.delete(id)
 }
}
function nativeRoute(parent,from,to){
 const cap=window.Capacitor
 if(window.offlineShow||cap?.getPlatform?.()!=='ios'||!cap.isPluginAvailable?.('DakkaRoute'))return
 if(![from,to].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180))return
 const b=el(parent,'button',lang==='en'?'Preview in Apple Maps':'תצוגת מסלול במפות Apple')
 b.type='button'
 b.dataset.action='nativeRoute'
 b.onclick=async()=>{
  if(b.disabled)return
  b.disabled=true
  try{await cap.Plugins.DakkaRoute.show({a:from[0],b:from[1],c:to[0],d:to[1],lang})}
  catch{b.textContent=lang==='en'?'Route unavailable. Try again':'המסלול אינו זמין. נסו שוב'}
  finally{b.disabled=false}
 }
}
function showRoute(parent,o){
 const live=liveMap('job-'+o.id,lang)
 if(live){
  parent.append(live.box)
  live.update({points:[{key:'p',at:o.from,kind:'pickup',glyph:'A',title:t('pickup')},{key:'d',at:o.to,kind:'drop',glyph:'B',title:t('dropoff')},
   ...(o.gps?.location?[{key:'c',at:o.gps.location,kind:'courier',glyph:'🛵',title:t('courier')}]:[])],route:{from:o.from,to:o.to}})
  live.onfail=()=>{if(live.box.isConnected){const slot=document.createElement('div');live.box.replaceWith(slot);tracking(slot,o,lang)}}
 }else tracking(parent,o,lang)
 const couriers=o.gps?[{name:t('courier'),location:o.gps.location}]:[]
 mapProvider(parent,'job-'+o.id,couriers,[o])
 nativeRoute(parent,o.from,o.to)
 const link=el(parent,'a',t('nav')+' · Apple Maps ↗')
 link.href='https://maps.apple.com/directions?source='+o.from.join(',')+'&destination='+o.to.join(',')+'&mode=driving'
 link.target='_blank';link.rel='noopener noreferrer'
 if(o.eta)el(parent,'small',(o.meters/1000).toFixed(2)+' '+t('km')+' · '+o.eta+' '+t('minutesDemo'))
}
function drawAudience(b){
 if(!audience)return
 const box=audience.querySelector('.projection')
 box.replaceChildren()
 const orders=b.orders.filter(o=>o.channel==='fleet')
 const active=orders.filter(o=>['open','assigned','picked'].includes(o.status))
 const done=orders.filter(o=>o.status==='delivered')
 const metrics=div(box,'stats')
 for(const [k,value] of [['orders',orders.length],['delivered',done.length],['cash',money(done.reduce((n,o)=>n+o.cash,0))],['pay',money(done.reduce((n,o)=>n+o.pay,0))]]){
  const cell=div(metrics);el(cell,'span',t(k));el(cell,'b',value)
 }
 const last=active[0]||done[0]
 const step=last?.settled?'paidDemo':last?.status==='assigned'&&last.accepted?'accepted':last?.status||'awaitingOrder'
 const status=el(box,'h2',(last?'#'+last.id.slice(0,6)+' · ':'')+t(step))
 status.setAttribute('aria-live','polite')
 fleetMap(box,b.team.filter(c=>c.role==='courier'),active,lang,liveMap('projector',lang))
}
const roleNames=[['manager',t('manager')],['business',t('business')],['driver',t('courier')+' · '+t('fleet')+' 01'],['driver2',t('courier')+' · '+t('fleet')+' 02'],['customer',t('customer')],['independent',t('courier')+' · '+t('market')],['admin',t('admin')]]
const stage=div($('#mode'),'stage')
const switcher=el(stage,'select')
switcher.setAttribute('aria-label',t('switchRole'))
for(const [id,label] of [['',t('switchRole')],...roleNames]){
 const option=el(switcher,'option',label);option.value=id
}
switcher.hidden=true
switcher.onchange=async()=>{
 const next=switcher.value;switcher.value=''
 if(!next)return
 switcher.disabled=true
 try{
  stopListening();revision++
  await api('login',{email:next+'@example.test',password:'Dakka-Show-24'})
  state=null;dirty=false;adminView=false;notice.textContent=''
  await refresh()
  window.scrollTo(0,0)
 }catch(e){error(e);if(state)listen(state.cursor)}
 finally{switcher.disabled=false}
}
function stageDialog(title){
 const box=el(document.body,'dialog','','stageDialog')
 const top=div(box,'row')
 heading(top,title)
 const close=button(top,'×',()=>box.close())
 close.setAttribute('aria-label',t('back'))
 box.addEventListener('close',()=>box.remove(),{once:true})
 box.showModal()
 return box
}
if(!pilot)button(stage,'walkthrough',()=>{
 const dlg=stageDialog('walkthrough')
 const steps=el(dlg,'ol')
 for(const id of ['demo1','demo2','demo3','demo4','demo5'])el(steps,'li',t(id))
 line(dlg,t('demoLimits'))
})
if(!window.offlineShow&&location.hostname==='127.0.0.1'){
 fetch('/join.json').then(r=>r.json()).then(({phoneURL})=>{
  if(!phoneURL)return
  button(stage,'phones',()=>{
   const dlg=stageDialog('phones')
   line(dlg,t('wifi'))
   const qr=el(dlg,'img');qr.alt=t('phones');qr.src='/join.svg'
   const direct=el(dlg,'a',phoneURL)
   direct.href=phoneURL;direct.dir='ltr';direct.target='_blank';direct.rel='noopener noreferrer'
   line(dlg,t('demoLimits'))
  })
 }).catch(()=>{})
}
const icons={
 business:'M3 10V7l2-4h14l2 4v3a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0M5 13v8h14v-8M10 21v-5h4v5',
 courier:'M8 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 17l4-9 5 9H5M14 17l3-10-2-3h-3M3 7h6V3H3zM18 8h3',
 customer:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a9 7 0 0 1 18 0z',
 admin:'M12 2l3 3 4-.2.3 4L22 12l-2.7 3.2-.3 4-4-.2-3 3-3-3-4 .2-.3-4L2 12l2.7-3.2.3-4L9 5zM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 speed:'M14 2L4 14h7l-1 8 10-12h-7z',shield:'M12 2l9 4v6q-1 7-9 10-8-3-9-10V6zM8 12l3 3 5-6',layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 manager:'M3 21V4h12v17M15 9h6v12H2M7 8h4M7 12h4M7 16h4'
}
function symbol(parent,k){
 parent.insertAdjacentHTML('beforeend','<svg aria-hidden="true" width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>')
}
// Honest status of every capability: working now, simulated in this demo, or waiting for an external account/key.
function integrationStatus(parent){
 const box=el(parent,'details','','status');box.dataset.test='status'
 el(box,'summary',tr('ما الذي يعمل فعليًا؟','מה עובד בפועל ומה בהדגמה','What is live and what is simulated'))
 const kinds={live:tr('يعمل','פועל','Live'),demo:tr('محاكاة','הדמיה','Simulated'),needs:tr('بحاجة لحساب','דורש חשבון/מפתח','Needs account/key')}
 const rows=[
  ['live',tr('مزامنة لحظية','סנכרון חי בין מכשירים','Live sync across devices'),tr('حاسوب + هواتف عبر Wi‑Fi وQR','מחשב וטלפונים ברשת Wi‑Fi דרך QR','Desktop + phones on local Wi‑Fi via QR')],
  ['live',tr('توزيع تلقائي ويدوي','דיספצ׳ר: שיבוץ אוטומטי וידני','Dispatcher: auto and manual assignment'),tr('أقرب شليح متاح، حتى مهمتين','השליח הפנוי הקרוב, עד 2 משימות לשליח','Nearest idle courier, up to 2 jobs each')],
  ['live',tr('السوق المفتوح','שוק פתוח לשליחים עצמאיים','Open market for independent couriers'),tr('نشر بموافقة الزبون وقبول الشليح','פרסום באישור הלקוח וקבלה ע״י שליח','Listing with sender consent, courier accepts')],
  ['live',tr('ورديات وأجور وتسويات','משמרות, שכר, עמלות והתחשבנות','Shifts, wages, commissions, settlements'),tr('تقارير وCSV وطباعة','דוחות, CSV והדפסה','Reports, CSV and print')],
  ['live',tr('عزل بيانات الشركات','הפרדת נתונים בין חברות ותפקידים','Company and role data isolation'),tr('تحقق بالخادم لكل إجراء','נבדק בשרת בכל פעולה','Checked on the server for every action')],
  ['demo',tr('موقع GPS للشليح','מיקום GPS של שליח','Courier GPS location'),tr('حركة محاكاة في العرض','תנועה מדומה בהדגמה; GPS אמיתי באפליקציה הנייטיב','Simulated in the demo; real GPS in the native app')],
  ['demo',tr('تسجيل الدخول','התחברות','Sign-in'),tr('حسابات عرض جاهزة','חשבונות הדגמה מוכנים; בייצור — Firebase Auth','Ready demo accounts; production uses Firebase Auth')],
  ['needs',tr('خرائط Apple','Apple Maps אינטראקטיבית','Interactive Apple Maps'),tr('رمز MapKit JS','טוקן MapKit JS (חשבון Apple Developer)','MapKit JS token (Apple Developer account)')],
  ['needs',tr('إشعارات Push','התראות Push לטלפון','Push notifications'),tr('APNs وFCM','APNs + Firebase Cloud Messaging','APNs + Firebase Cloud Messaging')],
  ['needs',tr('دفع إلكتروني وفواتير','תשלום מקוון וחשבוניות','Online payment and invoices'),tr('مزوّد دفع إسرائيلي','ספק סליקה וחשבוניות ישראלי','Israeli payment/invoicing provider')],
  ['needs',tr('ربط الكوبات','חיבור לקופות (POS)','POS integration'),tr('API من مزوّد الكوبة','API מספק הקופה','API from the POS vendor')],
  ['needs',tr('App Store وGoogle Play','App Store ו-Google Play','App Store and Google Play'),tr('حسابات مطوّر','חשבונות מפתח; כרגע אפליקציית Web להתקנה','Developer accounts; installable web app today')]
 ]
 const list=el(box,'ul')
 for(const [kind,name,note] of rows){
  const li=el(list,'li');li.dataset.kind=kind
  el(li,'span',kinds[kind],'badge '+kind)
  const text=div(li);el(text,'b',name);el(text,'small',note)
 }
 if(!window.offlineShow){const a=el(box,'a',tr('سياسة الخصوصية','מדיניות פרטיות','Privacy policy'),'privacy');a.href='/privacy.html';a.target='_blank';a.rel='noreferrer'}
}
// Product mockup drawn in code (Hebrew/English only): restaurant live map + courier job offer.
function heroPhones(host){
 const pin='<svg viewBox="0 0 64 64" width="22" height="22"><path fill="#A3FF12" d="M39 60S20 41.5 20 26a19 19 0 0 1 38 0c0 15.5-19 34-19 34Z"/><circle cx="39" cy="26" r="11" fill="#0B0B0B"/><path d="M39 26v-7M39 26l5 3" stroke="#A3FF12" stroke-width="3.2" stroke-linecap="round"/></svg>'
 const T=(he,en)=>lang==='en'?en:he
 host.innerHTML=`<div class="phone back"><div class="notch"></div><div class="screen">
  <div class="ph-top">${pin}<b>${T('דקה','Dakka')}</b><span class="ph-chip">${T('דוגמה','Sample')}</span></div>
  <div class="ph-stats"><div><small>${T('בדרך','En route')}</small><b>7</b></div><div><small>${T('שליחים','Couriers')}</small><b>12</b></div><div><small>${T('ממוצע','Avg')}</small><b>24′</b></div></div>
  <div class="ph-card"><span class="ph-dot"></span><div><b>${T('הזמנה חדשה מהקופה','New order from POS')}</b><small>${T('שובץ אוטומטית · 18 דק׳','Auto-assigned · 18 min')}</small></div></div>
 </div></div>
 <div class="phone front"><div class="notch"></div><div class="screen">
  <div class="ph-top">${pin}<b>${T('משלוח חדש','New job')}</b><span class="ph-chip violet">${T('שוק פתוח','Open market')}</span></div>
  <div class="ph-offer"><small>${T('איסוף','Pickup')}</small><b>${T('המסעדה שלך','Your restaurant')}</b><small>${T('מסירה','Drop-off')}</small><b>${T('כתובת הלקוח','Customer address')}</b>
   <div class="ph-row"><span>1.8 ${T('ק״מ','km')}</span><span>12 ${T('דק׳','min')}</span><strong>₪24</strong></div></div>
  <div class="ph-accept">${T('קבלת המשלוח','Accept job')}</div><div class="ph-decline">${T('דילוג','Skip')}</div>
 </div></div>`
}
function login(){
 audience?.close()
 switcher.hidden=true
 exit.hidden=true;root.replaceChildren()
 closeUnusedMaps()
 const box=div(root,'portal'),phones=div(box,'devices')
 phones.setAttribute('aria-hidden','true')
 heroPhones(phones)
 const right=div(box,'lead')
 el(right,'span',tr('منصة واحدة للمطاعم والشليحيم والأفراد','פלטפורמה אחת לעסקים, שליחים ולקוחות','One platform for businesses, couriers and senders'),'eyebrow')
 const h=el(right,'h1')
 el(h,'span',appName)
 h.append(tr(' — توصيل أذكى',' — משלוח חכם',' — Smarter delivery'))
 line(right,tr('اربط مطعمك بشليحيم الشركة أو اطلب شليح مستقل من السوق المفتوح.','עבדו עם צי החברה או הזמינו שליח עצמאי מהשוק הפתוח.','Dispatch your own fleet or request an independent courier from the open market.'))
 const perks=div(right,'perks')
 for(const [k,v] of [['customer',tr('مرونة كاملة','גמישות','Flexibility')],['layers',tr('سعر قبل التأكيد','מחיר מראש','Upfront pricing')],['speed',tr('توزيع ذكي','שיבוץ חכם','Smart dispatch')],['shield',tr('تسليم برمز','קוד מסירה','PIN delivery')]]){
  const item=div(perks);symbol(item,k);el(item,'span',v)
 }
 const f=panel(right,sample?tr('اختر نوع حسابك','בחירת חשבון','Choose an account'):'login')
 if(sample){
  const users=div(f,'quick')
  const enter=async role=>{await api('login',{email:role+'@example.test',password:'Dakka-Show-24'});await refresh();window.scrollTo(0,0)}
  for(const [role,desc] of [['business',tr('إدارة الطلبات والتوصيل','ניהול משלוחים','Manage orders')],['courier',''],['customer',tr('تتبّع طلب أو إرسال غرض','מעקב ומשלוח אישי','Track or send a parcel')],['admin',tr('النظام والمستخدمون','ניהול המערכת','Manage users')]]){
   const card=role==='courier'?div(users):button(users,role,()=>enter(role))
   card.className='choice';card.replaceChildren();symbol(card,role)
   el(card,'b',t(role))
   if(role==='courier'){
    const picks=div(card,'picks')
    for(const [id,k,label] of [['driver','Driver • Fleet',t('fleet')+' 01'],['driver2','Driver • Fleet 02',t('fleet')+' 02'],['independent','Driver • Market',tr('مستقل','עצמאי','Solo')]]){
     const b=button(picks,k,()=>enter(id));b.textContent=label
    }
   }else{el(card,'small',desc);el(card,'span','→')}
  }
  const manager=button(f,'manager',()=>enter('manager'))
  manager.className='managerLink';manager.textContent=tr('دخول الكبلان · إدارة شركة التوصيل','כניסת מנהל חברת משלוחים','Fleet manager sign in');symbol(manager,'manager')
  integrationStatus(right)
 }
 if(sample)return
 const invite=new URLSearchParams(location.hash.slice(1)).get('invite')
 if(pilot&&!invite){
  const s=panel(right,'joinIndependent',true)
  line(s,t('joinIndependentText'))
  const role=select(s,'role',[['business',t('independentBusiness')],['courier',t('independentCourier')]])
  const n=input(s,'fullName'),biz=input(s,'businessName'),ph=input(s,'contactPhone','','tel'),zn=input(s,'workZone')
  const vh=select(s,'vehicle',vehicles),em=input(s,'email','','email'),pw=input(s,'password','','password')
  const sync=()=>{biz.parentElement.hidden=role.value!=='business';vh.parentElement.hidden=role.value!=='courier'};role.onchange=sync;sync()
  const terms=check(s,'acceptTerms'),docs=div(s,'legalLinks')
  const drawDocs=()=>{docs.replaceChildren();legalLinks(docs,role.value==='courier'?['terms','courier-terms','privacy','location']:['terms','business-terms','privacy','cancellation'])}
  role.addEventListener('change',drawDocs);drawDocs()
  button(s,'signup',async()=>{
   await api('signupPublic',{role:role.value,name:n.value,business:biz.value,phone:ph.value,zone:zn.value,vehicle:vh.value,email:em.value,password:pw.value,terms:terms.checked})
   await refresh()
  })
 }
 if(pilot&&invite){
  const s=panel(right,'signup')
  line(s,tr('','יצירת חשבון באמצעות הזמנה מחברת המשלוחים. סיסמה: לפחות 10 תווים עם אות ומספר.','Create your account from your delivery company invite. Password: 10+ characters with a letter and a digit.'))
  const n=input(s,'name'),e=input(s,'email','','email'),pw=input(s,'password','','password')
  const fleet=new URLSearchParams(location.hash.slice(1)).get('fleet')==='1'
  const terms=check(s,'acceptTerms');legalLinks(div(s,'legalLinks'),fleet?['terms','privacy','fleet-terms']:['terms','privacy','location'])
  const fleetTerms=fleet&&check(s,tr('','קראתי ואישרתי את הסכם חברות המשלוחים','I accept the delivery company agreement'))
  button(s,'signup',async()=>{
   await api('signupInvite',{code:invite,name:n.value,email:e.value,password:pw.value,terms:terms.checked,fleetTerms:!!fleetTerms?.checked})
   history.replaceState(null,'',location.pathname);await refresh()
  })
 }
 const area=sample?panel(f,'login',true):f
 // Public product site below the sign-in box (production/pilot only; the presentation build keeps its own landing).
 if(pilot&&!window.offlineShow)siteSections(root,{lang,api,hero:phones,openMap:liveMap,nativeRoute,onLogin:()=>{window.scrollTo({top:0,behavior:'smooth'});setTimeout(()=>email.focus(),400)}})
 const email=input(area,'email','','email'),password=input(area,'password','','password')
 for(const k of (pilot?['login']:['login','signup']))button(area,k,async()=>{
  const r=await api(k,{email:email.value,password:password.value})
  if(r?.verify){await api('logout');notice.textContent=t('verify');return}
  await refresh()
 })
}
function register(){
 root.replaceChildren();exit.hidden=false
 const f=panel(root,'signup'),name=input(f,'name'),role=select(f,'role',['customer','business','courier','manager'])
 button(f,'save',()=>act('register',{name:name.value,role:role.value}))
}
// Shrink a camera photo to a JPEG under ~500 KB before upload (delivery proof).
// Menu photos: smaller than delivery photos (max 640 px, under ~200 KB).
async function smallJpeg(file){
 const bmp=await createImageBitmap(file),k=Math.min(1,640/Math.max(bmp.width,bmp.height))
 const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k)
 c.getContext('2d').drawImage(bmp,0,0,c.width,c.height)
 for(const q of [0.8,0.65,0.5,0.35]){const url=c.toDataURL('image/jpeg',q);if(url.length<270000)return url}
 throw Error('Invalid photo')
}
async function jpeg(file){
 const bmp=await createImageBitmap(file),k=Math.min(1,1280/Math.max(bmp.width,bmp.height))
 const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k)
 c.getContext('2d').drawImage(bmp,0,0,c.width,c.height)
 for(const q of [0.8,0.6,0.45]){const url=c.toDataURL('image/jpeg',q);if(url.length<650000)return url}
 throw Error('Invalid photo')
}
function btn(p,k,he,en,fn){const x=button(p,k,fn);x.textContent=tr('',he,en);return x}
const day=ms=>ms?new Date(ms).toISOString().slice(0,10):''
const dayMs=v=>v?Date.parse(v+'T23:59:59+02:00'):null
function storeStatus(p,b){
 const f=panel(p,'storeStatus'),open=!b.me.closed
 line(f,open?t('storeOpen'):t('storeClosed'))
 button(f,open?'pauseOrders':'resumeOrders',()=>act('storeStatus',{open:!open}))
}
function company(p,b){
 const f=panel(p,'team',true),role=select(f,'role',['business','courier'])
 // Contractor setting: how many active deliveries one courier may carry (batching).
 const lim=div(f,'row'),maxJobs=el(lim,'select');maxJobs.name='maxJobs'
 for(const n of [1,2,3,4]){const o=el(maxJobs,'option',tr('',n+' משלוחים לשליח במקביל',n+' deliveries per courier'));o.value=n;o.selected=n===(b.maxJobs||2)}
 button(lim,'saveLimits',()=>act('fleetLimits',{maxJobs:+maxJobs.value})).textContent=tr('','שמירה','Save')
 // Operating rules: courier reply window, decline lock, drop-off radius, photo proof.
 const r=b.rules||{},rules=div(f,'row')
 const reply=select(rules,'replyWindow',[30,60,90,120,180,300,600].map(n=>[n,n+' '+tr('','שניות','sec')]),String(r.reply||120))
 const radius=select(rules,'dropRadius',[0,100,200,300,500,1000].map(n=>[n,n?n+' '+tr('','מ׳','m'):tr('','ללא','None')]),String(r.radius||0))
 const noDecline=check(rules,'noDecline',!!r.noDecline),photo=check(rules,'photoProof',!!r.photo),signature=check(rules,'signatureProof',!!r.signature),managerShifts=check(rules,'managerShifts',!!r.managerShifts)
 button(rules,'saveRules',()=>act('fleetRules',{reply:+reply.value,radius:+radius.value,noDecline:noDecline.checked,photo:photo.checked,signature:signature.checked,managerShifts:managerShifts.checked})).textContent=tr('','שמירה','Save')
 // Workload mode: extra minutes and surcharge for busy/peak periods.
 const w=b.workload||{mode:'normal'},wl=div(f,'row')
 const mode=select(wl,tr('','מצב עומס','Workload mode'),[['normal',tr('','רגיל','Normal')],['busy',tr('','עמוס','Busy')],['peak',tr('','שיא','Peak')]],w.mode)
 const bm=input(wl,tr('','עמוס: דקות נוספות','Busy: extra minutes'),w.busy?.minutes??10,'number'),bs=input(wl,tr('','עמוס: תוספת %','Busy: surcharge %'),w.busy?.surcharge??0,'number')
 const pm=input(wl,tr('','שיא: דקות נוספות','Peak: extra minutes'),w.peak?.minutes??20,'number'),ps=input(wl,tr('','שיא: תוספת %','Peak: surcharge %'),w.peak?.surcharge??10,'number')
 btn(wl,'workload','עדכון מצב עומס','Set workload',()=>act('workload',{mode:mode.value,busy:{minutes:+bm.value,surcharge:+bs.value},peak:{minutes:+pm.value,surcharge:+ps.value}}))
 // Courier pay templates (e.g. evening tariff), assigned per courier below.
 const tp=panel(f,tr('','תבניות שכר לשליחים','Courier pay templates'),true)
 for(const x of b.payTemplates||[]){
  const row=div(tp,'row');line(row,x.name+' · '+(x.mode==='share'?x.share+'%':money(x.base)+' + '+money(x.perKm)+'/'+t('km')+(x.max?' ≤ '+money(x.max):'')))
  btn(row,'removeTemplate','הסרה','Remove',()=>act('payTemplate',{remove:x.id}))
 }
 const tg=div(tp,'grid'),tn=input(tg,tr('','שם התבנית','Template name')),tm=select(tg,tr('','סוג','Type'),[['share',tr('','אחוז ממחיר המשלוח','Share of delivery price')],['fixed',tr('','בסיס + לק״מ','Base + per km')]])
 const tsh=input(tg,tr('','אחוז','Share %'),80,'number'),tb=input(tg,tr('','בסיס ₪','Base ₪'),15,'number'),tk=input(tg,tr('','לק״מ ₪','Per km ₪'),1,'number'),tx=input(tg,tr('','תקרה ₪ (0 = ללא)','Cap ₪ (0 = none)'),0,'number')
 btn(tp,'addTemplate','הוספת תבנית','Add template',()=>act('payTemplate',{name:tn.value,mode:tm.value,share:+tsh.value,base:Math.round(tb.value*100),perKm:Math.round(tk.value*100),max:Math.round(tx.value*100)}))
 // Open market: take independent restaurants' jobs with this company's couriers.
 const mk=panel(f,tr('','שוק Dakka הפתוח','Dakka open market'),true)
 btn(mk,'marketJoin',b.marketJoined?'הפסקת קבלת משלוחים מהשוק':'הצטרפות לשוק הפתוח',b.marketJoined?'Stop taking market jobs':'Join the open market',()=>act('marketJoin',{on:!b.marketJoined}))
 const ready=b.team.filter(c=>c.role==='courier'&&c.available&&c.shift)
 for(const o of b.marketPool||[]){
  const row=el(mk,'article');line(row,o.pickup+' · '+(o.meters/1000).toFixed(1)+' '+t('km')+' · '+t(o.vehicle)+' · '+money(o.pay))
  if(!ready.length){line(row,tr('','אין שליח זמין במשמרת','No courier available on shift'));continue}
  const who=select(row,'courier',ready.map(c=>[c.id,c.name]))
  btn(row,'claim','שיבוץ לשליח שלנו','Assign to our courier',()=>act('claim',{id:o.id,courier:who.value}))
 }
 button(f,'invite',()=>act('invite',{role:role.value}))
 for(const m of b.team){
  if(m.role==='manager')continue
  const a=el(f,'article');el(a,'h3',m.name+' · '+appName+' '+t(m.role))
  if(m.role==='courier'){
   button(a,m.suspended?'enable':'disable',()=>act('suspend',{id:m.id,suspended:!m.suspended}))
   if(m.location)mapLink(a,m.location,t('track')+' · '+time(m.seen))
   line(a,t('orders')+' · '+(m.load||0)+(m.rateCount?' · ★ '+(m.rateSum/m.rateCount).toFixed(1)+' ('+m.rateCount+')':''))
   if(b.payTemplates?.length){
    const pt=select(a,tr('','תבנית שכר','Pay template'),[['',tr('','ברירת מחדל','Default')],...b.payTemplates.map(x=>[x.id,x.name])],m.payTemplate||'')
    pt.onchange=()=>act('courierPay',{courier:m.id,template:pt.value||null}).catch(error)
   }
   line(a,[t(m.available?'available':'offline'),m.zone,t(m.vehicle)].join(' · '));continue}
  const s=m.settings||{},g=div(a,'grid'),address=input(g,'address',s.address),pos=input(g,'pos',s.pos||'none')
  const zone=input(g,'zone',s.zone),surcharge=input(g,'surcharge',(s.surcharge||0)/100,'number')
  const dispatch=select(g,'channel',['manual','auto'],s.dispatch==='auto'?'auto':'manual')
  const prep=input(g,'prep',s.prep??10,'number');prep.min=0;prep.max=180
  const base=input(g,'base',(s.base??s.basePrice??1800)/100,'number'),rate=input(g,'rate',(s.rate??250)/100,'number'),share=input(g,'share',s.share??80,'number'),market=check(a,'allow',s.market)
  const freeKm=input(g,'freeKm',s.freeKm||0,'number'),maxPrice=input(g,'maxPrice',(s.maxPrice||0)/100,'number');freeKm.min=0;freeKm.max=50;maxPrice.min=0
  button(a,'save',()=>act('settings',{id:m.id,freeKm:+freeKm.value||0,maxPrice:Math.round((+maxPrice.value||0)*100),prep:+prep.value,zone:zone.value,surcharge:Math.round(surcharge.value*100),address:address.value,pos:pos.value,dispatch:dispatch.value,base:Math.round(base.value*100),rate:Math.round(rate.value*100),share:+share.value,market:market.checked}))
 }
}
function locations(p,b){
 const merchant=b.me.role==='business',list=merchant?b.branches:b.zones
 // Contractors with Apple Maps get the map zone manager; the text form below stays as the fallback.
 if(!merchant&&window.dakkaAppleToken&&!window.offlineShow){
  const box=panel(p,'zones',true)
  zoneManager(box,b,{lang,act,locationNow,errorText:e=>t(e.message)})
  return
 }
 const panelEl=panel(p,merchant?'branches':'zones',true)
 if(!merchant)line(panelEl,t('zoneHint'))
 function edit(v){
  const block=el(panelEl,'article'),g=div(block,'grid')
  const zone=input(g,'zone',merchant?v.zone:v.name)
  const coords=input(g,merchant?'coords':'center',(merchant?v.from:v.center)?.join(', ')||'')
  coords.dir='ltr';coords.placeholder='32.18, 34.87'
  const name=input(g,merchant?'name':'radius',merchant?v.name:v.radius||10,merchant?'text':'number')
  const address=input(g,merchant?'address':'surcharge',merchant?v.address:(v.extra||0)/100,merchant?'text':'number')
  button(block,'here',async()=>{coords.value=(await locationNow()).join(', ');dirty=true})
  let ring=v.boundary||[]
  if(merchant){
   const status=line(block,'')
   const refresh=()=>{status.textContent=ring.length
    ?tr('', 'גבול משלוח • נקודות: ','Delivery boundary • points: ')+ring.length
    :tr('','ללא הגבלת אזור לסניף','No branch delivery boundary')}
   refresh()
   if(window.dakkaAppleToken)button(block,tr('','ציור אזור משלוח','Draw delivery area'),async()=>{
    const center=coords.value.split(',').map(Number)
    if(center.length!==2||!center.every(Number.isFinite)||!center[0]||!center[1])throw Error('Check coordinates')
    const result=await editBoundary(center,ring,lang)
    if(result){ring=result;dirty=true;refresh()}
   })
  }
  const save=active=>{
   const pair=coords.value.split(',').map(Number)
   const data=merchant?{name:name.value,address:address.value,from:pair,boundary:ring}:{radius:+name.value,extra:Math.round(address.value*100),center:pair}
   return act(merchant?'branch':'zonePolicy',{...data,id:v.id||'',zone:zone.value,active})
  }
  button(block,v.id?'save':'add',()=>save(v.active!==false))
  if(v.id)button(block,v.active?'disable':'enable',()=>save(!v.active))
 }
 list.forEach(edit);edit({})
}
function order(p,m,branches,kitchen=[]){
 const f=panel(p,'order',m.role==='manager'),g=div(f,'grid')
 function address(k,v){
  const a=div(g),name=input(a,k,v),coords=input(a,'coords');coords.placeholder='32.18, 34.87';coords.dir='ltr'
  // Apple Maps address search (Israel). Choosing a result fills the coordinates.
  if(window.dakkaAppleToken){
   const list=el(a,'ul','','suggest');let timer,seq=0
   name.setAttribute('autocomplete','off')
   name.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(async()=>{
    const mine=++seq,found=await searchAddress(name.value,lang).catch(()=>[])
    if(mine!==seq)return
    list.replaceChildren()
    for(const r of found){const li=el(list,'li',r.label);li.onclick=()=>{name.value=r.label;coords.value=r.lat.toFixed(5)+', '+r.lon.toFixed(5);list.replaceChildren();serial++;preview.replaceChildren()}}
   },350)})
  }
  button(a,'here',async()=>{coords.value=(await locationNow()).join(', ');serial++;preview.replaceChildren()})
  return ()=>[name.value,coords.value.split(',').map(Number)]
 }
 const pickup=address('pickup',m.settings?.address||(sample?'Ahuza 100, Ra’anana':'')),dropoff=address('dropoff',sample?'HaPalmach 8, Ra’anana':'')
 if(sample){const inputs=g.querySelectorAll('[name=coords]');inputs[0].value='32.18,34.87';inputs[1].value='32.19,34.89'}
 const options=div(f,'grid'),zone=input(options,'zone',sample?'Sharon':''),vehicle=select(options,'vehicle',['any',...vehicles])
 const channel=select(options,'channel',!m.org?['market']:m.role==='manager'||m.settings?.market?['fleet','market']:['fleet'])
 const available=branches.filter(v=>v.active)
 const branch=available.length?select(options,'branch',[['',t('custom')],...available.map(v=>[v.id,v.name])]):null
 if(branch)branch.onchange=()=>{
  const v=available.find(v=>v.id===branch.value)
  const address=g.querySelector('[name=pickup]'),coords=g.querySelector('[name=coords]')
  address.value=v?.address||'';coords.value=v?.from.join(', ')||'';zone.value=v?.zone||''
  address.readOnly=coords.readOnly=zone.readOnly=!!v
  g.querySelector('[data-action=here]').disabled=!!v
  serial++;preview.replaceChildren()
 }
 const phone=input(options,'phone','','tel'),notes=input(options,'notes'),item=input(options,'item')
 const ready=kitchen.filter(ticket=>ticket.state==='ready'&&available.some(v=>v.id===ticket.branchId))
 const ticket=ready.length?select(options,tr('','הזמנה מוכנה מהמטבח','Ready kitchen ticket'),[['','—'],...ready.map(v=>[v.id,'#'+v.number+' · '+v.branch])]):null
 const paid=ticket&&check(f,tr('','הלקוח אישר משלוח ושילם לעסק על האוכל. המחיר כאן למשלוח בלבד.','Customer agreed to delivery and paid the business for food. This quote covers delivery only.'))
 const payment=select(options,'payment',['cash','unpaid'])
 // Scheduled order: leave empty for "now"; 30 minutes to 7 days ahead.
 const when=input(options,'scheduleAt','','datetime-local')
 if(ticket){
  paid.parentElement.hidden=true
  ticket.onchange=()=>{
   const selected=ready.find(v=>v.id===ticket.value)
   paid.checked=false;paid.parentElement.hidden=!selected||!!selected.deliver
   if(selected?.deliver)line(options,tr('','משלוח ללקוח: ','Customer delivery: ')+selected.deliver.address+' · '+selected.deliver.phone+' · '+tr('','השליח יגבה ','courier collects ')+money(selected.total))
   branch.disabled=when.disabled=item.readOnly=!!selected
   when.value='';item.value=selected?'#'+selected.number:''
   branch.value=selected?.branchId||'';branch.onchange()
  }
 }
 const pad=n=>String(n).padStart(2,'0'),local=x=>{const d=new Date(x);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())}
 when.min=local(Date.now()+31*60000);when.max=local(Date.now()+7*86400000)
 const recipient=sample&&m.role==='business'&&m.org&&check(f,'demoDelivery',true)
 if(recipient)channel.onchange=()=>{recipient.parentElement.hidden=channel.value!=='fleet'}
 const sms=state?.capabilities?.sms&&check(f,'sms')
 let serial=0
 button(f,'quote',async()=>{
  const version=++serial
  if(ticket?.value&&!paid.checked&&!ready.find(v=>v.id===ticket.value)?.deliver)throw Error('Food payment required')
  const [a,from]=pickup(),[b,to]=dropoff()
  if(sms?.checked&&!/^\+972[0-9]{8,9}$/.test(phone.value))throw Error('+972XXXXXXXXX')
  const q=await api('quote',{kitchenTicket:ticket?.value||'',foodPaid:!!paid?.checked,demoDelivery:!!recipient?.checked,sms:!!sms?.checked,branch:branch?.value||'',phone:phone.value,notes:notes.value,item:item.value,pickup:a,dropoff:b,from,to,zone:zone.value,vehicle:vehicle.value,channel:channel.value,scheduleAt:when.value?new Date(when.value).getTime():null,payment:payment.value})
  if(serial!==version)return
  preview.replaceChildren()
  const x=el(preview,'article');el(x,'h2',t(q.channel)+' · '+money(q.price)+' · '+(q.meters/1000).toFixed(1)+' '+t('km'))
  line(x,t(q.distanceSource==='road'?'roadDistance':'directDistance')+' · '+q.eta+' '+t('estimate'))
  if(q.dropZone)line(x,t('dropZone')+' · '+q.dropZone)
  if(q.timeRule)line(x,tr('','תוספת לפי שעה: ','Time surcharge: ')+q.timeRule)
  if(q.outside)line(x,t('outsideZone'))
  if(q.scheduledFor)line(x,t('scheduledFor')+' · '+time(q.scheduledFor))
  const consent=q.channel==='market'&&check(x,'consent')
  button(x,'confirm',()=>act('confirm',{id:q.id,consent:!!consent?.checked}))
 })
 const preview=div(f)
 f.oninput=e=>{if(!preview.contains(e.target)){serial++;preview.replaceChildren()}}
}
function courier(p,b){
 const f=panel(p,'shifts'),m=b.me
 if(!m.shift){
  const g=div(f,'grid'),zone=input(g,'zone',m.zone||(sample?'Sharon':'')),radius=input(g,'radius',m.radius||10,'number'),vehicle=select(g,'vehicle',vehicles,m.vehicle)
  line(f,t('consentGPS'))
  button(f,'start',async()=>{delete sessionStorage.noGPS;await act('start',{zone:zone.value,radius:+radius.value,vehicle:vehicle.value,location:await locationNow()})})
 }else{
  line(f,m.zone+' · '+t(m.vehicle)+' · '+t(m.available?'available':'offline')+' · '+time(m.seen))
  button(f,m.available?'pause':'resume',()=>act('pause'))
  if(!sample){
   button(f,'gps',async()=>{
    const location=await locationNow()
    await api('gps',{location,shift:m.shift,resume:true})
    delete sessionStorage.noGPS
    await refresh()
   })
   if(sessionStorage.noGPS!=='1'&&!m.gpsStopped){
    button(f,'stopGPS',async()=>{
     sessionStorage.noGPS='1';gps(null)
     await stopNative()
     await act('stopGPS')
    })
    if(b.capabilities?.shiftGPS&&shiftLocation)backgroundControls(f,m.shift)
   }
  }
  button(f,'end',async()=>{await api('end');await stopNative();await refresh()})
 }
 if(b.stops.length){
  const x=panel(p,'route')
  if(b.stops[0]?.manual)line(x,tr('','הסדר נקבע ע״י הקבלן','Order set by the contractor'))
  b.stops.forEach((s,i)=>mapLink(el(x,'p'),s.point,(i+1)+' · '+t(s.picking?'pickup':'dropoff')+' · '+s.address))
 }
 if(!m.org&&m.shift){
  const offers=panel(p,'offers')
  if(!b.offers.length)line(offers,t('empty'))
  for(const o of b.offers){
   const a=el(offers,'article')
   line(a,o.zone+' · '+t(o.vehicle)+' · '+t('pickup')+' '+o.approach+' '+t('km')+' · '+(o.meters/1000).toFixed(1)+' '+t('km')+' · '+t('pay')+' '+money(o.pay))
   button(a,'accept',()=>act('accept',{id:o.id}))
  }
 }
}
const courierNet=o=>o.pay-o.cash-(o.foodCash||0)
function settle(a,o){
 if(o.foodCash)line(a,t('merchantCash')+' '+money(o.foodCash)+' · '+t('net')+' '+money(courierNet(o)))
 const ref=input(a,'reference')
 button(a,'settle',()=>act('settle',{id:o.id,reference:ref.value}))
}
const transferStatus=r=>t(({sent:'transferPending',received:'transferReceived',disputed:'transferDisputed'})[r.state])
function merchantTransfer(parent,o,sender){
 const r=o.remittance
 const data={id:o.id,amount:o.foodCash,revision:r?.revision||0}
 const box=div(parent,'stack')
 if(r){
  line(box,transferStatus(r)+' · '+money(r.amount)+' · '+time(r.reviewed||r.at))
  line(box,t('reference')+' · '+r.reference)
  if(r.reason)line(box,t('transferReason')+' · '+t(r.reason))
  const log=div(box,'stack')
  button(box,'transferHistory',async()=>{
   const {entries}=await api('transferHistory',{id:o.id})
   log.replaceChildren()
   for(const x of entries)line(log,[time(x.at),transferStatus(x),money(x.amount),x.reference,x.reason&&t(x.reason)].filter(Boolean).join(' · '))
  })
 }
 if(sender&&(!r||r.state==='disputed')){
  line(box,t('transferNote'))
  const ref=input(box,'reference');ref.maxLength=64
  button(box,'recordTransfer',()=>{
   if(!ref.value.trim())throw Error('Invalid text')
   if(confirm(t('recordTransfer')+' · '+money(data.amount)+' · '+ref.value.trim()))return act('recordTransfer',{...data,reference:ref.value.trim()})
  })
 }else if(!sender&&r?.state==='sent'){
  button(box,'confirmTransfer',()=>{
   if(confirm(t('confirmTransfer')+' · '+money(data.amount)+' · '+r.reference))return act('reviewTransfer',{...data,state:'received'})
  })
  const reason=select(box,'transferReason',['notReceived','amountMismatch','incorrectReference'])
  button(box,'disputeTransfer',()=>act('reviewTransfer',{...data,state:'disputed',reason:reason.value}))
 }
}
function cards(p,b){
 const f=panel(p,'orders'),filter=select(f,'orders',['all','scheduled',...statuses]),list=div(f)
 if(!b.orders.length)line(list,t('empty'))
 filter.onchange=()=>{for(const a of list.children)a.hidden=filter.value!=='all'&&filter.value!==a.dataset.status}
 for(const o of b.orders){
  const id=o.id,a=el(list,'article'),row=div(a,'row'),manager=b.me.role==='manager'&&o.channel==='fleet',owner=b.uid===o.owner,mine=b.uid===o.courier
  a.dataset.status=o.status
  el(row,'h3',t(o.channel)+' · '+money(o.price)+' · '+t(o.payment));el(row,'span',t(o.status),'tag')
  el(a,'small','#'+id.slice(0,8)+' · '+time(o.created)+' · '+o.zone+' · '+t(o.vehicle))
  if(o.branchName)line(a,t('branch')+' · '+o.branchName)
  if(o.from)line(a,t('pickup')+' · '+o.pickup+'  /  '+t('dropoff')+' · '+o.dropoff)
  else line(a,(o.meters/1000).toFixed(1)+' '+t('km'))
  if(o.phone||o.notes||o.item)line(a,[o.item,o.phone,o.notes].filter(Boolean).join(' · '))
  if(o.courier&&o.pay!=null)line(a,t('courier')+' · '+(b.team.find(v=>v.id===o.courier)?.name||o.courier.slice(0,8))+' · '+t('pay')+' '+money(o.pay))
  if(o.gps)mapLink(el(a,'p'),o.gps.location,t('track')+' · '+time(o.gps.seen))
  if(owner&&o.pin&&o.status!=='cancelled'){el(a,'small',t('sharepin'));el(a,'code',o.pin)}
  if(!window.offlineShow&&(owner||manager)&&['open','assigned','picked'].includes(o.status)){
   const share=button(a,'trackLink',async()=>{
    const {url}=await api('trackLink',{id})
    try{await navigator.clipboard.writeText(url)}catch{}
    notice.textContent=tr('','קישור מעקב ללקוח הועתק: ','Customer tracking link copied: ')+url
   })
   share.textContent=tr('','🔗 קישור מעקב ללקוח','🔗 Customer tracking link')
   if(!b.staff)button(a,'revokeTracking',async()=>{
    if(!confirm(t('revokeTrackingConfirm')))return
    await api('revokeTracking',{id})
    notice.textContent=t('trackingRevoked')
   })
  }
  if(o.outside&&(owner||manager))line(a,t('outsideZone')).className='zmWarn'
  else if(o.dropZone&&(owner||manager))line(a,t('dropZone')+' · '+o.dropZone)
  if(o.from&&o.to&&['open','assigned','picked'].includes(o.status))showRoute(a,o)
  if(o.scheduledFor)line(a,'🕒 '+t('scheduledFor')+' · '+time(o.scheduledFor))
  if(o.deliverBy&&['scheduled','open','assigned','picked'].includes(o.status))
   line(a,t('estimatedDelivery')+' · '+time(o.deliverBy))
  if(o.status==='scheduled'&&(owner||manager))button(a,'cancel',()=>act('cancel',{id}))
  if(o.status==='open'){
   if(manager){
    const drivers=b.team.filter(c=>c.role==='courier'&&c.available).map(c=>[c.id,c.name])
    if(drivers.length){const c=select(a,'courier',drivers);button(a,'assign',()=>act('assign',{id,courier:c.value}))}
    button(a,'auto',()=>act('auto',{id}))
   }
   button(a,'cancel',()=>act('cancel',{id}))
  }
  if(o.accepted)line(a,'✓ '+t('accepted')+' · '+time(o.accepted))
  if((manager||b.me.role==='manager'&&o.fleet&&o.fleet===b.me.org)&&o.status==='assigned'&&!o.accepted)button(a,'release',()=>act('release',{id}))
  if(o.replyBy&&!o.accepted)line(a,t('replyBy')+' · '+time(o.replyBy))
  if(mine&&o.status==='assigned'&&!o.accepted){
   for(const k of ['ack','decline'])button(a,k,()=>act(k,{id}))
  }
  if(mine&&o.accepted&&['assigned','picked'].includes(o.status)){
   const apple=el(el(a,'p'),'a','Apple Maps ↗')
   apple.href='https://maps.apple.com/directions?destination='+(o.status==='picked'?o.to:o.from).join(',')+'&mode=driving';apple.target='_blank';apple.rel='noreferrer'
   const link=el(el(a,'p'),'a',t('nav')+' · '+t(o.status==='picked'?'dropoff':'pickup'))
   link.href='https://www.google.com/maps/dir/?api=1&destination='+(o.status==='picked'?o.to:o.from).join(',');link.target='_blank';link.rel='noreferrer'
   const waze=el(a,'a','Waze ↗');waze.href='https://waze.com/ul?ll='+(o.status==='picked'?o.to:o.from).join(',')+'&navigate=yes';waze.target='_blank';waze.rel='noreferrer'
  }
  if(o.arrived)line(a,t('arrived')+' · '+time(o.arrived))
  if(mine&&o.accepted&&o.status==='assigned'&&!o.arrived)button(a,'arrive',()=>act('arrive',{id}))
  if(mine&&o.accepted&&o.status==='assigned')button(a,'pick',()=>act('pick',{id}))
  if(mine&&o.status==='picked'){
   if(o.foodCash)line(a,tr('','לגבות מהלקוח עבור העסק: ','Collect from the customer for the business: ')+money(o.foodCash))
   const pin=input(a,'pin'),cash=(o.payment==='cash'||o.foodCash)&&check(a,'collected')
   const tip=input(a,'cashTip','','number');tip.step='0.01';tip.min='0';tip.max='1000';tip.placeholder='₪ 0.00'
   const shot=input(a,'deliveryPhoto','','file');shot.accept='image/*';shot.capture='environment'
   const sig=signaturePad(id,lang);a.append(sig.box)
   if(b.rules?.signature)line(a,tr('','חתימת המקבל נדרשת','Recipient signature required'))
   button(a,'deliver',async()=>{
    const photo=shot.files?.[0]?await jpeg(shot.files[0]):undefined,signature=sig.value()
    if(b.rules?.signature&&!signature)throw Error('Signature required')
    if(!tip.reportValidity())return
    await act('deliver',{id,pin:pin.value,collected:!!cash?.checked,cashTip:Math.round(Number(tip.value)*100),...(photo?{photo}:{}),...(signature?{signature}:{})})
    sig.done()
   })
  }
  if(o.status==='delivered'){
   line(a,'✓ '+t('pinVerified')+' · '+time(o.delivered)+' · '+t('cash')+' '+money(o.cash))
   if(o.foodCash&&!manager)line(a,t('merchantCash')+' '+money(o.foodCash))
   if(o.cashTip)line(a,t('cashTip')+' '+money(o.cashTip))
   if(o.proof==='PIN+photo')button(a,'viewPhoto',async()=>{const r=await api('proof',{id});const img=el(a,'img');img.src=r.image;img.alt=t('deliveryPhoto');img.className='proofPhoto'})
   if(o.signed)btn(a,'viewSignature','צפייה בחתימה','View signature',async()=>{const r=await api('proof',{id});if(!r.signature)return;const img=el(a,'img');img.src=r.signature;img.alt=tr('','חתימת המקבל','Recipient signature');img.className='proofPhoto sigImg'})
   if(o.pendingPayment)line(a,t('paymentPending')+' · '+t(o.pendingPayment.method)+' · '+time(o.pendingPayment.at))
   if(owner&&!o.receipt&&o.payment==='unpaid'&&b.capabilities?.payments){
    for(const method of o.pendingPayment?[o.pendingPayment.method]:['card','bit'])button(a,method,async()=>{
     // Preserve this card while the payment reservation wakes the other clients.
     const editing=dirty
     dirty=true
     let session
     try{session=await api('checkout',{id:o.id,method})}
     catch(e){dirty=editing;if(!dirty)await refresh(true);throw e}
     if(!a.isConnected)return
     const link=el(a,'a',t(method)+' ↗')
     link.href=session.url;link.rel='noopener noreferrer';link.target='_blank'
     dirty=true;link.focus()
    })
   }
   // Grow card payment (production): opens Grow's secure payment page; the server confirms with Grow before marking paid.
   if(owner&&!o.receipt&&o.payment==='unpaid'&&b.capabilities?.cardPay){
    const pay=div(a,'row'),ph=input(pay,'phone','','tel');ph.placeholder='05XXXXXXXX'
    button(pay,'payCard',async()=>{const r=await api('payCard',{id,phone:ph.value});location.href=r.url})
   }
   if(o.receipt)line(a,t('received')+' · '+o.receipt.reference+' · '+time(o.receipt.at))
   if(o.refund)line(a,t('refunded')+' · '+money(o.refund.amount)+' · '+time(o.refund.at))
   else if(manager&&o.receipt?.method==='card'&&b.capabilities?.cardPay)button(a,'refundCard',async()=>{
    if(!confirm(t('refundConfirm')+' '+money(o.receipt.amount)))return
    await api('refundCard',{id});await refresh(true)
   })
   else if(manager&&o.payment==='unpaid'&&!o.pendingPayment){
    const ref=input(a,'openBalance')
    ref.placeholder=t('reference')
    button(a,'collect',()=>act('collect',{id,reference:ref.value}))
   }
   if(o.settled)line(a,t('reference')+' · '+o.settled.reference+' · '+t('net')+' '+money(o.settled.net))
   else if(manager&&!b.staff)settle(a,o)
   if(!b.staff&&o.foodCash>0&&(manager&&o.settled||owner&&b.me.role==='business'))merchantTransfer(a,o,manager)
   if(o.rating)line(a,'★ '+o.rating+'/5')
   else if(owner){const rating=select(a,'rating',['5','4','3','2','1']);button(a,'rating',()=>act('rate',{id,rating:+rating.value}))}
  }
  const history=panel(a,'history',true)
  for(const h of o.history||[])el(history,'small',t(({rate:'rating',ack:'accepted',pick:'picked',deliver:'delivered',arrive:'arrived',settle:'paidDemo',cancel:'cancelled',collect:'received'})[h.type]||h.type)+' · '+time(h.at))
  // Order chat: restaurant ↔ courier ↔ contractor. Updates live with the board.
  if(o.status!=='cancelled'&&(owner||mine||b.me.role==='manager')){
   const chat=panel(a,'chat',!(o.chat||[]).length),log=div(chat,'chatLog')
   for(const m of o.chat||[]){const x=div(log,'msg'+(m.mine?' mine':''));el(x,'b',m.name+' · '+t(m.role==='business'?'business':m.role));el(x,'span',m.text);el(x,'small',time(m.at))}
   if(!window.offlineShow&&b.admin!==true){
    const text=input(chat,'message');text.maxLength=500
    button(chat,'send',async()=>{if(!text.value.trim())return;await act('chat',{id,text:text.value})})
   }
  }
  const support=panel(a,'support',true),body=input(support,'support')
  button(support,'send',()=>act('support',{id,body:body.value}))
 }
}
function report(p,b){
 const f=panel(p,'report',true),business=b.me.role==='business'
 const merchants=b.team.filter(v=>v.role==='business')
 const merchant=merchants.length?select(f,'business',[['',t('all')],...merchants.map(v=>[v.id,v.name])]):null
 const branch=b.branches.length?select(f,'branch',[['',t('all')],...b.branches.map(v=>[v.id,v.name])]):null
 const period=select(f,'period',['all','today','week','month'])
 const date=n=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date(n))
 const today=date(Date.now()),week=new Date(Date.parse(today)-6*86400000).toISOString().slice(0,10)
 const output=div(f)
 period.onchange=()=>{
  output.replaceChildren()
  const inPeriod=at=>{
   const d=date(at)
   return {all:true,today:d===today,week:d>=week&&d<=today,month:d.slice(0,7)===today.slice(0,7)}[period.value]
  }
  const rows=b.orders.filter(o=>{
   if(merchant?.value&&merchant.value!==o.owner||branch?.value&&branch.value!==o.branch)return false
   if(o.status!=='delivered'||b.me.role==='manager'&&!o.org)return false
   return inPeriod(o.delivered)
  })
  const sums=div(output,'stats')
  const fields=[['delivered',o=>o.price],['cash',o=>o.cash],['unpaid',o=>o.price-o.cash]]
  if(b.me.role==='manager'||business)fields.push(['received',o=>o.receipt?.amount||0],['openBalance',o=>o.payment==='unpaid'&&!o.receipt?o.price:0])
  if(rows.some(o=>o.foodCash))fields.push(['merchantCash',o=>o.foodCash||0])
  if((business||b.me.role==='manager')&&rows.some(o=>o.foodCash))fields.push(
   ['transferOpen',o=>o.remittance?.state==='received'?0:o.foodCash||0],
   ['transferPaid',o=>o.remittance?.state==='received'?o.foodCash||0:0])
  if(rows.some(o=>o.cashTip))fields.push(['cashTip',o=>o.cashTip||0])
  if(!business)fields.push(['pay',o=>o.pay],['net',o=>o.settled?0:courierNet(o)])
  if(b.me.role==='manager')fields.push(['platform',o=>o.platform],['margin',o=>o.price-o.pay-o.platform])
  for(const [k,fn] of fields){
   const x=div(sums);el(x,'span',t(k));el(x,'b',money(rows.reduce((s,o)=>s+fn(o),0)))
  }
  const wages=b.me.role==='manager'&&!merchant?.value?wageReport(rows,b.plans,inPeriod):null
  if(wages){
   for(const [key,value] of [['wageCost',wages.cost],['wageDue',wages.due],['afterWages',wages.afterWages]]){
    const x=div(sums);el(x,'span',t(key));el(x,'b',money(value))
   }
  }
  if(b.me.role==='manager'){
   const pay=panel(output,'payroll',true)
   for(const c of b.team.filter(x=>x.role==='courier')){
    const jobs=rows.filter(o=>o.courier===c.id)
    const shifts=wages?.shifts.filter(s=>s.courier===c.id)||[]
    if(shifts.length)line(pay,c.name+' · '+t('wageCost')+' '+money(shifts.reduce((n,s)=>n+s.extra,0))+' · '+t('wageDue')+' '+money(shifts.reduce((n,s)=>n+(s.paid?0:s.extra),0)))
    if(jobs.length)line(pay,c.name+' · '+jobs.length+' · '+t('pay')+' '+money(jobs.reduce((n,o)=>n+o.pay,0))+' · '+t('net')+' '+money(jobs.reduce((n,o)=>n+(o.settled?0:courierNet(o)),0)))
   }
  }
  button(output,'print',()=>{
   const sheet=el(document.body,'section','','printsheet')
   heading(sheet,'statement')
   line(sheet,[b.me.name,merchant?.selectedOptions[0].textContent,branch?.selectedOptions[0].textContent,t(period.value),time(Date.now())].filter(Boolean).join(' · '))
   sheet.append(sums.cloneNode(true))
   for(const x of rows)line(sheet,[time(x.delivered),x.id,x.branchName,money(x.price),x.receipt?.reference||t(x.payment)].join(' · '))
   try{window.print()}finally{sheet.remove()}
  })
  button(output,'CSV',()=>{
   const headings=[t('orderID'),t('courierID'),t('deliveryTime')+' (UTC)',...fields.map(([k])=>t(k==='delivered'?'deliveryFees':k)+' (₪)'),...(wages?[t('planID'),t('closeTime')+' (UTC)',...['wageCost','wageDue','afterWages'].map(k=>t(k)+' (₪)')]:[])]
   const data=[headings.map(h=>'"'+h.replaceAll('"','""')+'"').join(','),
    ...rows.map(o=>[o.id,o.courier,new Date(o.delivered).toISOString(),...fields.map(([,fn])=>fn(o)/100),...(wages?['','',0,0,(o.price-o.pay-o.platform)/100]:[])].join(','))]
   if(wages)for(const s of wages.shifts)data.push(['',s.courier,'',...fields.map(()=>0),s.id,new Date(s.end).toISOString(),s.extra/100,s.paid?0:s.extra/100,-s.extra/100].join(','))
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF',data.join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download=appName+'-'+lang+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  })
 }
 if(merchant)merchant.onchange=period.onchange
 if(branch)branch.onchange=period.onchange
 period.onchange()
 if(!business){
  const shifts=panel(p,'shifts',true)
  for(const s of b.shifts)line(shifts,(b.team.find(c=>c.id===s.courier)?.name||s.courier.slice(0,8))+' · '+s.zone+' · '+time(s.start)+' — '+(s.end?time(s.end):'…'))
 }
}
function leadInbox(){
 const L=(he,en)=>tr('',he,en)
 const box=panel(root,L('פניות והצטרפות חברות','Inquiries and fleet onboarding'),true)
 const list=div(box)
 const states={new:L('חדשה','New'),contacted:L('נוצר קשר','Contacted'),closed:L('נסגרה','Closed'),invited:L('נוצרה הזמנה פרטית','Invite created'),onboarded:L('החשבון נפתח','Onboarded')}
 async function load(before){
  const result=await api('leadList',{before})
  if(!before)list.replaceChildren()
  if(!result.leads.length&&!before)line(list,L('אין פניות','No inquiries'))
  for(const row of result.leads){
   const card=el(list,'article'),c=row.contact
   el(card,'b',c.name+' · '+(c.company||c.kind)+' · '+states[row.state])
   line(card,time(row.at)+' · '+c.phone+' · '+c.email)
   if(c.message)line(card,c.message)
   if(row.state==='onboarded')continue
   const update=async(state,details={})=>{
    const res=await api('leadUpdate',{id:row.id,revision:row.revision,state,...details})
    if(!res.code)return load()
    card.replaceChildren()
    el(card,'b',details.company+' · '+details.email)
    line(card,L('קישור חד־פעמי ל־24 שעות. העבירו באופן פרטי לאיש הקשר שאומת. הקישור אינו נשלח אוטומטית.','Single-use link valid for 24 hours. Share privately with the verified contact. No message was sent.'))
    const link=input(card,L('קישור פרטי','Private link'),location.origin+'/#invite='+res.code+'&fleet=1')
    link.readOnly=true;link.autocomplete='off'
    btn(card,'dismissLink','הסתרת הקישור','Hide link',()=>load())
   }
   if(row.state==='invited'){
    btn(card,'revokeFleet','ביטול ההזמנה','Revoke invitation',()=>update('contacted'));continue
   }
   if(row.state==='closed'){btn(card,'reopenLead','פתיחה מחדש','Reopen',()=>update('new'));continue}
   if(row.state==='new')btn(card,'contacted','סימון שנוצר קשר','Mark contacted',()=>update('contacted'))
   btn(card,'closeLead','סגירת פנייה','Close inquiry',()=>update('closed'))
   if(c.kind!=='fleet')continue
   const company=input(card,L('שם החברה','Company'),c.company),email=input(card,L('דוא״ל מאומת','Verified email'),c.email,'email')
   const verify=check(card,L('אימתתי בנפרד את זהות הנציג וכתובת הדוא״ל','I independently verified the representative and email'))
   btn(card,'inviteFleet','יצירת קישור פרטי למנהל','Create private manager link',()=>update('invited',{verified:verify.checked,email:email.value,company:company.value}))
  }
  if(result.more){
   const more=btn(list,'moreLeads','הצגת פניות קודמות','Older inquiries',async()=>{await load(result.leads.at(-1).id);more.remove()})
  }
 }
 btn(box,'openLeads','טעינת פניות','Load inquiries',()=>load())
}
async function admin(){
 const b=await api('admin')
 stopListening()
 adminView=true;root.replaceChildren();exit.hidden=false;heading(root,'admin');button(root,'back',()=>{adminView=false;return refresh()})
 button(root,'refresh',admin)
 if(pilot)leadInbox()
 if(b.menuReports?.length){
  const reports=panel(root,tr('','דיווחים על תפריטים','Menu reports'))
  const reasons={content:tr('','תוכן פוגעני','Offensive content'),misleading:tr('','מידע מטעה','Misleading information'),privacy:tr('','פגיעה בפרטיות','Privacy concern')}
  for(const r of b.menuReports){
   const card=el(reports,'article')
   line(card,r.branch+' · '+time(r.at)+' · '+r.reasons.map(k=>reasons[k]).join(', '))
   const preview=div(card)
   btn(card,'reviewMenu','תצוגה למנהל','Admin preview',async()=>{
    const {items}=await api('reviewMenu',{id:r.id})
    // Keep the open preview while live updates arrive; the next explicit refresh or action clears it.
    dirty=true
    preview.replaceChildren()
    for(const item of items){
     for(const x of [item,...item.extras||[]])line(preview,x.he+' / '+x.en+' · '+money(x.price))
     if(item.img)btn(preview,'reviewPhoto','בדיקת תמונה','Inspect photo',async()=>{
      const {image}=await api('reviewMenu',{id:r.id,photo:item.img})
      const im=el(preview,'img');im.alt=item.he;im.src=image;im.className='proofPhoto'
     })
    }
   })
   const decide=(decision,he,en)=>btn(card,'menu-'+decision,he,en,async()=>{
    await api('moderateMenu',{id:r.id,revision:r.revision,decision})
    await admin()
   })
   if(r.state==='hidden')decide('restore','הסרת החסימה','Lift restriction')
   else{
    const link=el(card,'a',tr('','בדיקת התפריט','Inspect menu'))
    link.href='/pickup.html#'+r.id;link.rel='noopener';link.target='_blank'
    decide('hide','הסתרת התפריט','Hide menu')
    decide('dismiss','סגירה ללא חסימה','Dismiss report')
   }
  }
 }
 if(b.system){
  const y=b.system,m=y.monitor,box=panel(root,'systemHealth',!(m&&!m.ok))
  line(box,(m?(m.ok?'✓ ':'⚠ ')+time(m.at):'—')+' · '+tr('','זמן פעילות','Uptime')+' '+Math.round(y.uptime/3600)+'h · RAM '+y.rss+' MB · DB '+y.db+' MB · '+y.release)
  for(const c of m?.checks||[])line(box,(c.ok?'✓ ':'✗ ')+c.name+' · '+c.detail)
 }
 if(b.signups?.length){
  const box=panel(root,'signups')
  for(const x of b.signups){
   const a=el(box,'article')
   el(a,'h3',x.name+' · '+t(x.role==='courier'?'courier':'business')+(x.business?' · '+x.business:''))
   line(a,[x.email,x.phone,x.zone,x.vehicle&&t(x.vehicle)].filter(Boolean).join(' · ')+' · '+time(x.at))
   const row=div(a,'row')
   button(row,'approve',async()=>{await api('approve',{id:x.id});await admin()})
   button(row,'reject',async()=>{await api('block',{id:x.id,enabled:true});await admin()})
  }
 }
 if(b.services){
  const service=panel(root,'services',true)
  for(const key of ['routing','payments','push','sms','shiftGPS'])line(service,(key==='sms'?'SMS':t(key))+' · '+t(b.services[key]?'configured':'disabled'))
  const worker=b.services.worker
  line(service,t('worker')+' · '+t(worker.active?'running':'stopped')+(worker.heartbeat?' · '+time(worker.heartbeat):''))
  for(const item of worker.counts||[])line(service,t(item.kind==='pos'?'posQueue':'notify')+' · '+t(item.state)+' · '+item.count)
 }
 line(root,t('orders')+' '+b.totals.orders+' · '+t('platform')+' '+money(b.totals.fees))
 const audit=panel(root,'history',true)
 for(const x of b.audit)line(audit,time(x.at)+' · '+x.target+' · '+(x.plan?t('commission')+' '+x.plan.commission+'%':t(x.blocked?'block':'unblock')))
 const market=panel(root,'market',true),v=b.marketRates,g=div(market,'grid')
 const base=input(g,'base',v.base/100,'number'),rate=input(g,'rate',v.rate/100,'number'),cut=input(g,'commission',v.commission,'number')
 const zone=input(g,'zone',v.zone),surcharge=input(g,'surcharge',v.surcharge/100,'number')
 const autoOffer=check(market,tr('','הצעה בלעדית ל-60 שניות לשליח המתאים ביותר (מרחק, עומס, דירוג)','Exclusive 60 s offer to the best courier (distance, load, rating)'),!!v.autoOffer)
 button(market,'save',()=>act('marketRates',{base:Math.round(base.value*100),rate:Math.round(rate.value*100),commission:+cut.value,zone:zone.value,surcharge:Math.round(surcharge.value*100),autoOffer:autoOffer.checked}))
 const bill=panel(root,tr('','חיובים לפי חודש','Monthly billing'),true),month=input(bill,tr('','חודש','Month'),new Date().toISOString().slice(0,7),'month'),out=div(bill)
 btn(bill,'billing','הפקת דוח','Build statement',async()=>{
  const [y,mo]=month.value.split('-').map(Number),from=Date.UTC(y,mo-1,1)-7200000,to=Date.UTC(y,mo,1)-7200000
  const r=await api('billing',{from,to});out.replaceChildren()
  for(const x of r.rows)line(out,x.name+' · '+x.deliveries+' '+tr('','משלוחים','deliveries')+' · '+tr('','עמלות ','fees ')+money(x.fees)+' · '+tr('','מנוי ','plan ')+money(x.monthly)+' · '+tr('','סה״כ ','total ')+money(x.total)+(x.trial?' · '+tr('','ניסיון','trial'):'')+(x.discount?' · -'+x.discount+'%':''))
  line(out,tr('','שוק פתוח · ','Open market · ')+r.market.deliveries+' · '+money(r.market.fees))
 })
 const companies=panel(root,'manager')
 for(const c of b.companies){
  const a=el(companies,'article');line(a,c.name+' · '+c.id)
  const pl=c.plan||{},g=div(a,'grid')
  const monthly=input(g,'monthly',(pl.monthly||0)/100,'number'),commission=input(g,'commission',pl.commission||0,'number')
  const per=input(g,tr('','מחיר לכל משלוח ₪','Fee per delivery ₪'),(pl.perDelivery||0)/100,'number')
  const trial=input(g,tr('','תקופת ניסיון חינם עד','Free trial until'),day(pl.trialUntil),'date')
  const discount=input(g,tr('','הנחה %','Discount %'),pl.discount||0,'number')
  const discountUntil=input(g,tr('','הנחה עד (ריק = ללא הגבלה)','Discount until (empty = no end)'),day(pl.discountUntil),'date')
  const note=input(g,tr('','הערה פנימית','Internal note'),pl.note||'')
  if(pl.trialUntil&&Date.now()<pl.trialUntil)line(a,tr('','בתקופת ניסיון עד ','On free trial until ')+day(pl.trialUntil))
  button(a,'save',()=>act('plan',{id:c.id,monthly:Math.round(monthly.value*100),commission:+commission.value,perDelivery:Math.round(per.value*100),
   trialUntil:dayMs(trial.value),discount:+discount.value,discountUntil:dayMs(discountUntil.value),note:note.value}))
 }
 const accounts=panel(root,'team')
 for(const c of b.accounts){
  const row=div(accounts,'row'),blocked=b.blocked.includes(c.id)
  line(row,[c.name,t(c.role),c.id,c.org].join(' · '))
  button(row,blocked?'unblock':'block',()=>act('block',{id:c.id,enabled:!blocked}))
 }
 const tickets=panel(root,'support')
 for(const x of b.tickets){
  const a=el(tickets,'article');line(a,x.order+' · '+x.body);const reply=input(a,'reply')
  button(a,'reply',()=>act('resolve',{id:x.id,reply:reply.value}))
 }
 if(b.pendingPayments?.length){
  const payments=panel(root,'paymentReview')
  for(const x of b.pendingPayments){
   const row=el(payments,'article')
   line(row,time(x.at)+' · '+t(x.method)+' · '+money(x.amount))
   line(row,(x.org||t('market'))+' · '+x.id)
   line(row,t('reference')+' · '+x.key)
  }
 }
 const pending=panel(root,'settle')
 for(const o of b.merchantTransfers||[]){
  const a=el(pending,'article')
  el(a,'h3',(b.accounts.find(x=>x.id===o.owner)?.name||o.owner)+' · '+money(o.foodCash))
  line(a,o.id+' · '+time(o.delivered))
  merchantTransfer(a,o,true)
 }
 for(const x of b.pending){const a=el(pending,'article');line(a,x.id+' · '+x.courier+' · '+money(courierNet(x)));settle(a,x)}
}
async function stopNative(){
 if(shiftLocation)await shiftLocation.stop().catch(error)
}
async function backgroundControls(parent,shift){
 const block=div(parent)
 try{
  const {active}=await shiftLocation.status()
  if(!block.isConnected)return
  line(block,t(active?'sharingNow':'shiftLocationConsent'))
  button(block,active?'disableBackground':'enableBackground',async()=>{
   if(active){
    await shiftLocation.stop()
    await api('disableLocation')
   }else{
    const {locationToken}=await api('enableLocation',{shift,consent:true})
    try{
     await shiftLocation.start({origin:window.nativeOrigin||location.origin,token:locationToken,shift,lang})
    }catch{
     await api('disableLocation').catch(()=>{})
     throw Error('locationPermission')
    }
   }
   await refresh()
  })
 }catch{block.remove()}
}
function gps(m){
 if(sample)return
 if(m?.gpsStopped){sessionStorage.noGPS='1';m=null}
 if(!m?.shift)stopNative()
 if(!m?.shift&&watch!==null){navigator.geolocation.clearWatch(watch);watch=null}
 if(m?.shift&&watch===null&&navigator.geolocation&&sessionStorage.noGPS!=='1'){
  watch=navigator.geolocation.watchPosition(r=>{
   if(Date.now()-lastGPS<15000||document.hidden||sessionStorage.noGPS==='1')return
   lastGPS=Date.now();api('gps',{shift:m.shift,location:[r.coords.latitude,r.coords.longitude]}).catch(error)
  },error,{enableHighAccuracy:true,maximumAge:15000})
 }
}
function roster(root,b){
 const manager=b.me.role==='manager',now=b.serverTime
 const names=id=>b.team.find(c=>c.id===id)?.name||b.me.name
 const plans=[...b.plans].sort((a,b)=>b.start-a.start)
 if(manager){
  const issues=[]
  for(const o of b.orders.filter(o=>o.channel==='fleet'&&['open','assigned','picked'].includes(o.status))){
   const late=o.deliverBy&&now>o.deliverBy
   const opened=o.releasedAt||o.scheduledFor||o.created
   const missedReply=o.replyBy&&now>=o.replyBy
   if(late||o.status==='open'&&now-opened>=300000||missedReply){
    const since=late?o.deliverBy:missedReply?o.replyBy:opened
    issues.push('#'+o.id.slice(0,8)+' · '+t(late?'deliveryLate':missedReply?'replyLate':'waitingDispatch')+' · '+Math.ceil((now-since)/60000)+' '+t('minutes')+' · '+(o.courier?names(o.courier):o.zone))
   }
  }
  for(const x of plans){
   if(x.state==='planned'&&now>=x.start+300000)issues.push(names(x.courier)+' · '+t('missed')+' · '+time(x.start))
   if(x.state==='active'&&now>=x.until)issues.push(names(x.courier)+' · '+t('overtime')+' · '+time(x.until))
  }
  const alerts=panel(root,t('delays')+' · '+issues.length,true)
  alerts.open=issues.length>0
  for(const issue of issues)line(alerts,issue)
 }
 const box=panel(root,'calendar',true)
 line(box,t('policy'))
 if(manager){
  const drivers=b.team.filter(c=>c.role==='courier'&&!c.suspended)
  if(drivers.length){
   const grid=div(box,'grid'),who=select(grid,'courier',drivers.map(c=>[c.id,c.name]))
   const z=input(grid,'plannedZone'),start=input(grid,'begins','','datetime-local'),end=input(grid,'until','','datetime-local'),rate=input(grid,'hourly','','number')
   rate.step='.01'
   el(box,'small',Intl.DateTimeFormat().resolvedOptions().timeZone)
   button(box,'schedule',()=>act('schedule',{courier:who.value,zone:z.value,start:Date.parse(start.value),until:Date.parse(end.value),hourly:Math.round(+rate.value*100)}))
  }
 }
 line(box,t('difference')+' · '+money(plans.reduce((sum,x)=>sum+(x.paid?0:x.extra||0),0)))
 for(const x of plans){
  const card=el(box,'article')
  el(card,'h3',names(x.courier)+' · '+x.zone+' · '+t(x.state))
  line(card,time(x.start)+' — '+time(x.until)+' · '+money(x.hourly)+'/'+t('hour'))
  if(x.state==='planned'&&manager)button(card,'cancelPlan',()=>act('cancelPlan',{id:x.id}))
  if(x.state==='closed'){
   line(card,(x.ms/3600000).toFixed(2)+' '+t('hours')+' · '+t('guarantee')+' '+money(x.guarantee)+' · '+t('pay')+' '+money(x.earned)+' · '+t('difference')+' '+money(x.extra))
   if(x.paid)line(card,'✓ '+x.paid.reference+' · '+time(x.paid.at))
   else if(manager&&x.extra>0){
    const reference=input(card,'reference')
    button(card,'payPlan',()=>act('payPlan',{id:x.id,reference:reference.value}))
   }
  }
 }
}
// Links to the legal pages (Hebrew/English drafts in operations/*.html).
const LEGAL={terms:['תנאי שימוש','Terms of Use'],privacy:['מדיניות פרטיות','Privacy Policy'],'business-terms':['הסכם עסקים','Business Agreement'],'courier-terms':['הסכם שליחים','Courier Agreement'],
 'fleet-terms':['הסכם חברות משלוחים','Delivery Company Agreement'],location:['שימוש במיקום','Location data'],cookies:['עוגיות','Cookies'],cancellation:['ביטולים והחזרים','Cancellations & Refunds'],'account-deletion':['מחיקת חשבון','Account deletion'],help:['עזרה ויצירת קשר','Help & contact']}
function legalLinks(p,ids){for(const id of ids){const a=el(p,'a',tr('',...LEGAL[id]));a.href='/'+id+'.html';a.target='_blank';a.rel='noreferrer'}}
// Owner-managed staff: dispatchers (contractor) and cashiers (restaurant) act on the owner's account with limited permissions.
function staffPanel(p,role,zones=[]){
 const f=panel(p,'staff',true)
 const invites=div(f,'stack')
 api('inviteList').then(({invites:rows})=>{
  if(rows.length)el(invites,'h3',t('pendingInvites'))
  for(const r of rows){
   const item=el(invites,'article')
   line(item,[t(r.role),r.zone,t('inviteUntil')+' '+time(r.expires),'#'+r.id.slice(0,8)].filter(Boolean).join(' · '))
   button(item,'revokeInvite',async()=>{
    if(!confirm(t('revokeConfirm')+' · '+t(r.role)+' #'+r.id.slice(0,8)))return
    await api('revokeInvite',{id:r.id})
    notice.textContent=''
    item.remove()
    if(!invites.querySelector('article'))invites.replaceChildren()
   })
  }
 }).catch(error)
 line(f,t(role==='dispatcher'?'dispatcherText':'cashierText'))
 button(f,'inviteStaff',()=>act('invite',{role}))
 const active=zones.filter(z=>z.active)
 if(role==='dispatcher'&&active.length){
  const area=div(f,'stack')
  line(area,tr('تعيين ومتابعة طلبات منطقة الاستلام المحددة فقط','שיבוץ ומעקב רק באזור האיסוף הנבחר','Assign and monitor only in the selected pickup zone'))
  const zone=select(area,'zone',active.map(z=>[z.id,z.name]))
  const invite=button(area,'inviteStaff',()=>act('invite',{role:'zoneDispatcher',zoneId:zone.value}))
  invite.textContent=tr('دعوة موزّع للمنطقة','הזמנת סדרן לאזור','Invite zone dispatcher')
 }
 const list=div(f,'stack')
 api('staffList').then(r=>{for(const x of r.staff){
  const a=el(list,'article');el(a,'h3',x.name+' · '+(x.zone?t('dispatcher')+' · '+x.zone.name:t(x.role)))
  line(a,x.email+' · '+tr('','פעולות','Actions')+' '+x.actions+(x.last?' · '+time(x.last):''))
  button(a,'removeStaff',async()=>{await api('staffRemove',{id:x.id});a.remove()})
 }}).catch(error)
}
function deletionPanel(){
 const del=panel(root,'deleteAccount',true);line(del,t('deleteAccountText'));legalLinks(div(del,'legalLinks'),['account-deletion'])
 const dpw=input(del,'current','','password')
 button(del,'deleteAccount',async()=>{
  if(!confirm(t('deleteAccountText')))return
  await api('deleteAccount',{current:dpw.value})
  sessionStorage.clear();location.reload()
 }).classList.add('danger')
}
function pickupPanel(b){
 const L=(he,en)=>lang==='en'?en:he
 const states={waiting:L('ממתין לאישור','Awaiting approval'),preparing:L('בהכנה','Preparing'),ready:L('מוכן לאיסוף','Ready for pickup'),rejected:L('דחייה','Reject'),collected:L('נאסף','Collected')}
 const tickets=b.kitchen||[]
 const box=panel(root,L('מטבח · איסוף עצמי','Kitchen · Pickup')+' · '+tickets.length,true)
 box.open=!!tickets.length
 const station=select(box,L('עמדה','Station'),[['',L('כל העמדות','All stations')],...Array.from(new Set(tickets.flatMap(o=>o.lines.map(i=>i.station))),x=>[x,x])])
 const key='kitchen:'+b.uid+':'
 station.dataset.kitchen='station'
 const paper=select(box,L('נייר להדפסה','Print paper'),[['normal',L('רגיל','Standard')],['58','58 mm'],['80','80 mm']])
 paper.dataset.kitchen='paper'
 for(const [field,control] of [['station',station],['paper',paper]]){
  const value=sessionStorage.getItem(key+field)
  if(field==='station'&&value&&![...control.options].some(x=>x.value===value))el(control,'option',value).value=value
  if([...control.options].some(x=>x.value===value))control.value=value
  control.addEventListener('change',()=>sessionStorage.setItem(key+field,control.value))
 }
 if(paper.value!=='normal'||tickets.length)line(box,L('בחרו את גודל הגליל גם בחלון ההדפסה. כרטיס לעמדה אינו כולל כתובת או טלפון.','Select the same roll in the print dialog. Station slips omit the address and phone.'))
 const queue=div(box)
 paper.onchange=()=>station.onchange()
 station.onchange=()=>{
  queue.replaceChildren()
  for(const o of tickets){
   const lines=o.lines.filter(i=>!station.value||i.station===station.value)
   if(!lines.length)continue
   const card=el(queue,'article')
   el(card,'h3','#'+o.number+' · '+o.branch+' · '+states[o.state])
   line(card,time(o.created)+' · '+money(o.total)+' · '+(o.deliver?L('משלוח · תשלום לשליח','Delivery · pay the courier'):L('תשלום בדלפק','Pay at counter')))
   if(o.deliver)line(card,o.deliver.address+' · '+o.deliver.phone)
   const extra=i=>(i.extras||[]).length?' + '+i.extras.map(x=>x[lang]).join(', '):''
   for(const i of lines)line(card,i.station+' · '+i.qty+' × '+i[lang]+extra(i))
   function printTicket(split){
    const sheet=el(document.body,'section','','printsheet')
    sheet.dataset.paper=paper.value
    try{
     const stations=split?[...new Set(lines.map(i=>i.station))]:[station.value]
     for(const name of stations){
      const slip=div(sheet,'kitchenSlip')
      el(slip,'h2',o.branch+' · #'+o.number)
      line(slip,time(o.created)+' · '+L('כרטיס מטבח','Kitchen ticket'))
      el(slip,'strong',[name,o.deliver?L('משלוח','Delivery'):L('איסוף עצמי','Pickup')].filter(Boolean).join(' · '))
      for(const i of lines)if(!name||i.station===name)line(slip,(name?'':i.station+' · ')+i.qty+' × '+i[lang]+extra(i))
      if(!split&&!station.value&&o.deliver)line(slip,L('משלוח','Delivery')+' · '+o.deliver.address)
     }
     window.print()
    }finally{sheet.remove()}
   }
   button(card,'print',()=>printTicket(false))
    if(station.value&&['58','80'].includes(paper.value)){
     button(card,'exportKitchen',()=>{
      const rows=[o.branch+' · #'+o.number,time(o.created)+' · '+station.value,
       o.deliver?L('משלוח','Delivery'):L('איסוף עצמי','Pickup'),
       ...lines.map(i=>i.qty+' × '+i[lang]+extra(i))]
      const blob=kitchenRaster(rows,paper.value==='58'?384:576)
      const link=document.createElement('a')
      link.download='dakka-'+String(o.number).replace(/\D/g,'')+'-'+paper.value+'.bin'
      link.href=URL.createObjectURL(blob)
      try{link.click()}finally{setTimeout(()=>URL.revokeObjectURL(link.href),30000)}
     })
    }
   if(!station.value)button(card,'printStations',()=>printTicket(true))
   if(o.state==='ready'&&o.branchId)line(card,L('למשלוח בחרו את מספר ההזמנה בטופס המשלוח.','For delivery, select this ticket in the delivery form.'))
   if(!station.value)for(const state of ({waiting:['preparing','rejected'],preparing:['ready','rejected'],ready:o.deliver?[]:['collected']}[o.state]||[]))
    button(card,states[state],()=>act('kitchenStep',{id:o.id,state}))
  }
 }
 station.onchange()
 if(b.staff)return
 const editor=panel(root,L('תפריט דיגיטלי וקיוסק','Digital menu and kiosk'),true)
 if(!b.branches.length){line(editor,L('יש להוסיף סניף תחילה','Add a branch first'));return}
 const branch=select(editor,L('סניף לאיסוף','Pickup branch'),b.branches.map(v=>[v.id,v.name]),b.pickupMenu?.branch)
 const area=div(editor)
 function editMenu(){
 const menu=b.pickupMenus?.find(v=>v.branch===branch.value)||{}
 area.replaceChildren()
 const editor=area
 const rows=div(editor)
 function item(v={}){
  const g=div(rows,'grid')
  const he=input(g,'עברית',v.he),en=input(g,'English',v.en),price=input(g,L('מחיר ₪','Price ₪'),v.price?v.price/100:'','number')
  price.step='0.01';price.min='0.01'
  const station=input(g,L('עמדת הכנה','Kitchen station'),v.station)
  // Extras: "עברית|English|price" separated by ";"
  const extras=input(g,L('תוספות: עברית|English|מחיר ; …','Extras: Hebrew|English|price ; …'),(v.extras||[]).map(x=>x.he+'|'+x.en+'|'+x.price/100).join(' ; '))
  // Item photo (uploaded right away, small JPEG) and optional daily hours.
  let img=v.img||null
  const pic=input(g,L('תמונת מנה','Item photo'),'','file');pic.accept='image/*'
  const thumb=el(g,'img');thumb.className='menuThumb';thumb.alt='';thumb.hidden=!img
  if(img&&menu.published&&!menu.hidden)thumb.src='/menu-img/'+img
  if(img&&(!menu.published||menu.hidden)){
   const id=img
   api('menuPreview',{id}).then(r=>{if(img===id)thumb.src=r.image}).catch(()=>{if(img===id)thumb.hidden=true})
  }
  pic.onchange=async()=>{
   if(!pic.files?.[0])return
   pic.disabled=true
   try{
    const image=await smallJpeg(pic.files[0])
    const r=await api('menuImage',{image})
    img=r.id;thumb.src=image;thumb.hidden=false;dirty=true
   }catch(e){error(e)}finally{pic.disabled=false}
  }
  const hm=m=>m==null?'':String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
  const from=input(g,L('זמין משעה (ריק = כל היום)','Available from (empty = all day)'),hm(v.hours?.from),'time'),to=input(g,L('זמין עד שעה','Available until'),hm(v.hours?.to),'time')
  const mins=x=>{const [h,m]=x.split(':').map(Number);return h*60+m}
  button(g,L('הסרת שורה','Remove row'),()=>{g.remove();dirty=true})
  g.read=()=>({he:he.value,en:en.value,price:Math.round(100*Number(price.value)),station:station.value,...(img?{img}:{}),
   ...(from.value&&to.value?{hours:{from:mins(from.value),to:mins(to.value)||1440}}:{}),
   extras:extras.value.split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const [h,e,pr]=x.split('|').map(y=>(y||'').trim());return {he:h,en:e||h,price:Math.round(100*Number(pr||0))}})})
 }
 ;(menu.items?.length?menu.items:[{}]).forEach(item)
 button(editor,L('הוספת מנה','Add item'),()=>{if(rows.children.length<40)item()})
 const coupon=input(editor,L('קופון אופציונלי (A–Z, 0–9)','Optional coupon (A–Z, 0–9)'),menu.coupon)
 const percent=input(editor,L('אחוז הנחה 1–90','Discount % 1–90'),menu.percent||10,'number')
 const loyalty=check(editor,L('כרטיסיית נאמנות · 10% לאחר 5 איסופים','Loyalty card · 10% after 5 collections'),menu.loyalty)
 const delivery=check(editor,L('משלוחים ללקוחות מהתפריט','Customer delivery from the menu'),!!menu.delivery)
 const dg=div(editor,'grid'),fee=input(dg,L('דמי משלוח ללקוח ₪','Customer delivery fee ₪'),(menu.delivery?.fee??1500)/100,'number')
 const minOrder=input(dg,L('מינימום הזמנה ₪','Minimum order ₪'),(menu.delivery?.min??5000)/100,'number'),maxKm=input(dg,L('מרחק מרבי ק״מ','Max distance km'),menu.delivery?.max??8,'number')
 const publish=check(editor,L('פרסום התפריט וקבלת הזמנות','Publish menu and accept orders'),menu.published)
 button(editor,'save',()=>{
  if(rows.querySelector('input[type=file]:disabled')){
   notice.textContent=L('העלאת תמונה מתבצעת. נסו לשמור שוב בסיום.','Photo upload in progress. Save again when it finishes.')
   return
  }
  return act('saveMenu',{branch:branch.value,version:menu.version,published:publish.checked,loyalty:loyalty.checked,coupon:coupon.value,percent:+percent.value,items:Array.from(rows.children,g=>g.read()),
   delivery:delivery.checked,deliveryFee:Math.round(fee.value*100),minOrder:Math.round(minOrder.value*100),maxKm:+maxKm.value})
 })
 if(menu.hidden)line(editor,L('התפריט הוסתר לבדיקה. ניתן לערוך ולפנות אל support@dakka.co.il.','This menu is hidden for review. You can edit it and contact support@dakka.co.il.'))
 else if(menu.published){
  const link=el(editor,'a',L('פתיחת התפריט','Open menu'))
  link.href='/pickup.html#'+menu.slug;link.target='_blank';link.rel='noopener'
  const kiosk=el(editor,'a',L(' · מצב קיוסק',' · Kiosk mode'))
  kiosk.href='/pickup.html?kiosk=1#'+menu.slug;kiosk.target='_blank';kiosk.rel='noopener'
 }
 }
 let previous=branch.value,edited=false
 area.oninput=()=>{edited=true}
 area.onclick=e=>{if(e.target.closest('button'))edited=true}
 branch.onchange=()=>{
  if(edited&&!confirm(L('לעבור סניף ולוותר על השינויים שלא נשמרו?','Discard unsaved menu changes and switch branches?'))){branch.value=previous;return}
  previous=branch.value;edited=false;editMenu()
 }
 editMenu()
}
function render(b){
 if(b.pending){
  // Self-signed-up account waiting for platform approval.
  switcher.hidden=true;root.replaceChildren();exit.hidden=false
  const f=panel(root,'pendingTitle');line(f,(b.me?.name||'')+' · '+t(b.me?.role==='courier'?'courier':'business'))
  line(f,t('pendingText'));deletionPanel();return
 }
 switcher.hidden=false
 const m=b.me
 root.replaceChildren();exit.hidden=false;gps(m)
 const bar=div(root,'row');el(bar,'h1',b.admin?t('admin'):b.staff?b.staff.name+' · '+t(b.staff.role)+' · '+m.name:m.name+' · '+appName+' '+t(m.role));button(bar,'refresh',()=>refresh())
 if(b.admin)button(bar,'admin',admin)
 if(b.dispatchZone){
  el(root,'small',t('zone')+' · '+b.dispatchZone.name+' · '+t('instant'))
  fleetMap.zones=[]
  fleetMap(root,b.team,b.orders,lang,liveMap('fleet',lang))
  const drivers=b.team.filter(c=>c.available).map(c=>[c.id,c.name])
  const box=panel(root,'orders')
  line(box,String(b.orders.length)+' · '+t('courier')+' '+drivers.length)
  for(const o of b.orders){
   const a=el(box,'article')
   el(a,'h3',o.pickup+' → '+o.dropoff)
   line(a,t(o.status)+' · '+time(o.created)+' · '+(b.team.find(c=>c.id===o.courier)?.name||'—'))
   if(o.status==='open'&&drivers.length){
    const c=select(a,'courier',drivers)
    button(a,'assign',()=>act('assign',{id:o.id,courier:c.value}))
   }
   if(o.status==='assigned'&&!o.accepted)button(a,'release',()=>act('release',{id:o.id}))
  }
  deletionPanel()
  return
 }
 if(b.staff){/* staff use the owner's account: no device registration */}
 else if(window.Capacitor?.isNativePlatform?.()){
 if(window.Capacitor.getPlatform()==='android'?b.capabilities?.androidPush:b.capabilities?.push){
  // Native push. Once permission was granted, every launch re-registers silently: tokens can rotate, and the tap
  // listener must exist before a notification opened from a closed app is delivered.
  const plugin=window.Capacitor.Plugins.PushNotifications
  const register=async()=>{
   if(nativePushFor===b.uid)return
   nativePushFor=b.uid
   await plugin.removeAllListeners()
   await plugin.addListener('registration',token=>api('device',{platform:window.Capacitor.getPlatform(),lang,token:token.value}).then(()=>{sessionStorage.dakkaPush=token.value;notice.textContent='✓'}).catch(error))
   await plugin.addListener('registrationError',e=>{nativePushFor=null;error(e)})
   await plugin.addListener('pushNotificationActionPerformed',()=>refresh(true))
   await plugin.addListener('pushNotificationReceived',()=>refresh(true))
   await plugin.register()
  }
  if(nativePushFor!==b.uid)plugin.checkPermissions().then(p=>{
   if(p.receive==='granted')return register()
   button(bar,'alerts',async()=>{if((await plugin.requestPermissions()).receive!=='granted')throw Error('Permission denied');await register()})
  }).catch(error)
 }
 }
 else if(!window.offlineShow&&'PushManager' in window&&navigator.serviceWorker&&sessionStorage.dakkaWebPush!==b.uid){
  // Real Web Push: subscribe this browser/phone and register it with the server.
  const alerts=button(bar,'alerts',async()=>{
   if((await Notification.requestPermission())!=='granted')throw Error('Permission denied')
   const {publicKey}=await (await fetch('/push-key')).json()
   const reg=await navigator.serviceWorker.ready
   const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
   await api('pushSubscribe',{subscription:sub.toJSON(),lang})
   sessionStorage.dakkaWebEndpoint=sub.endpoint
   sessionStorage.dakkaWebPush=b.uid;alerts.remove();notice.textContent=tr('','✓ התראות הופעלו במכשיר הזה','✓ Notifications enabled on this device')
  })
  alerts.textContent=tr('','🔔 הפעלת התראות','🔔 Enable notifications')
 }
 else if(!window.offlineShow&&'Notification' in window&&Notification.permission==='default')button(bar,'alerts',async()=>{const result=await Notification.requestPermission();notice.textContent=result})
 el(root,'small',b.cursor?t('instant'):t('live'))
 const stats=div(root,'stats')
 for(const k of statuses.slice(0,4)){const x=div(stats);el(x,'span',t(k));el(x,'b',b.orders.filter(o=>o.status===k).length)}
 if(!b.staff&&!m.org&&['business','courier'].includes(m.role)){const j=panel(root,'join',true),c=input(j,'code');button(j,'join',()=>act('join',{code:c.value}))}
 if(b.plan)line(root,t('monthly')+' '+money(b.plan.monthly)+' · '+t('commission')+' '+b.plan.commission)
 const liveOrders=b.orders.some(o=>['open','assigned','picked'].includes(o.status))
 if(b.shop)shop(root,b,lang,act)
 if(pilot&&m.role==='business')pickupPanel(b)
 if(b.receiving?.length){
  const box=panel(root,'incoming',!b.receiving.some(o=>['assigned','open','picked'].includes(o.status)))
  for(const o of b.receiving){
   const item=el(box,'article')
   item.dataset.receiving=o.status
   const header=div(item,'row')
   el(header,'h3',o.pickup+' → '+o.dropoff)
   el(header,'span',t(o.status),'tag')
   if(o.pin){
    line(item,t('yourCode'))
    el(item,'b',o.pin,'recipientPin')
    showRoute(item,o)
   }
   if(o.delivered)line(item,'✓ '+time(o.delivered))
  }
 }
 if(m.role==='manager'){
  const couriers=b.team.filter(c=>c.role==='courier')
  const active=b.orders.filter(o=>o.channel==='fleet'&&['open','assigned','picked'].includes(o.status))
  button(bar,'projector',()=>{
   audience=stageDialog('projector')
   audience.classList.add('projector')
   div(audience,'projection')
   audience.addEventListener('close',()=>{audience=null},{once:true})
   drawAudience(state)
  })
  fleetMap.zones=b.zones
  fleetMap(root,couriers,active,lang,liveMap('fleet',lang))
  mapProvider(root,'team',couriers,active)
  drawAudience(b)
 }
 if(liveOrders&&m.role!=='courier')cards(root,b)
 if(m.role==='manager'){
  const team=div(root,'row')
  for(const c of b.team.filter(m=>m.role==='courier')){
   el(team,'span',(c.available&&c.location?'● ':'○ ')+c.name+' · '+(c.load||0)+'/'+(b.maxJobs||2)+' · '+(c.zone||'—'),'tag')
  }
  if(!b.staff){company(root,b);if(pilot)staffPanel(root,'dispatcher',b.zones)}
 }
 if(m.role==='courier'){
  if(m.suspended)line(root,t('suspended'))
  else courier(root,b)
 }else order(root,m,b.branches,b.kitchen)
 if(m.role==='business'&&!b.staff)storeStatus(root,b)
 if(!b.staff&&['business','manager'].includes(m.role))locations(root,b)
 if(!b.staff&&m.role==='business'&&!window.offlineShow)posPanel(root,{api,lang,branches:b.branches}).catch(error)
 if(!b.staff&&pilot&&m.role==='business')staffPanel(root,'cashier')
 if(pilot){
  const f=panel(root,'password',true),cur=input(f,'current','','password'),pw=input(f,'password','','password')
  f.querySelector('summary').textContent=tr('','שינוי סיסמה','Change password')
  button(f,'save',async()=>{
   await api('password',{current:cur.value,password:pw.value})
   cur.value='';pw.value=''
   nativePushFor=null
   delete sessionStorage.dakkaPush
   delete sessionStorage.dakkaWebPush
   delete sessionStorage.dakkaWebEndpoint
   await refresh()
   notice.textContent='✓'
  })
  // In-app account deletion (App Store / Google Play requirement).
  deletionPanel()
 }
 if(!window.offlineShow){const foot=div(root,'legalLinks appLegal');legalLinks(foot,['help','terms','privacy','cancellation','account-deletion'])}
 if(m.role==='courier'&&b.zones.length)line(root,t('zones')+' · '+b.zones.filter(v=>v.active).map(v=>v.name).join(', '))
 if(!b.staff&&['business','courier','manager'].includes(m.role))report(root,b)
 if(m.org&&['manager','courier'].includes(m.role))roster(root,b)
 if(m.org&&!b.staff&&['manager','courier'].includes(m.role))crewPanels(root,b,{lang,act,panel:(p,title)=>panel(p,title,true),el,money,time,error})
 if(!liveOrders||m.role==='courier')cards(root,b)
 for(const x of b.tickets){const a=panel(root,'support');line(a,x.order.slice(0,8)+' · '+x.body);if(x.reply)line(a,x.reply)}
 closeUnusedMaps()
}
let listener,retryTimer,failures=0
function stopListening(){
 clearTimeout(retryTimer)
 listener?.abort()
 listener=null
}
function reconnect(){
 stopListening()
 if(!state||adminView||document.hidden)return
 notice.textContent=t('connection')
 retryTimer=setTimeout(()=>refresh(true),Math.min(15000,1000*2**Math.min(failures++,4)))
}
async function listen(since){
 stopListening()
 if(!since||document.hidden||adminView||!state)return
 const own=listener=new AbortController()
 const timer=setTimeout(()=>{if(listener===own)reconnect()},30000)
 try{
  await api('changes',{since},own.signal)
  // Also reconcile time-dependent fields on heartbeat (stale GPS, shifts, ETA).
  if(listener===own)await refresh(true)
 }catch(e){
  if(listener===own){
   if(e.message==='Login')await refresh(true)
   else reconnect()
  }
 }finally{clearTimeout(timer)}
}
async function refresh(silent=false){
 if(adminView)return admin()
 stopListening()
 const rev=++revision
 try{
  const b=await api('board')
  if(rev!==revision||adminView)return
  failures=0
  if(notice.textContent===t('connection'))notice.textContent=''
  const before=[...(state?.orders||[]),...(state?.receiving||[])]
  const changed=silent&&state&&[...(b.orders||[]),...(b.receiving||[])].find(o=>!before.some(x=>x.id===o.id&&x.status===o.status&&x.accepted===o.accepted&&x.arrived===o.arrived))
  const offer=silent&&state&&(b.offers?.length||0)>(state.offers?.length||0)
  const incomingCart=silent&&state&&(b.shop?.requests.some(r=>!state.shop?.requests.some(old=>old.id===r.id&&old.status===r.status))||b.kitchen?.some(r=>!state.kitchen?.some(old=>old.id===r.id&&old.state===r.state)))
  if(changed||offer||incomingCart){
   const text=changed?t('orders')+' #'+changed.id.slice(0,6)+' · '+t(changed.status==='assigned'&&changed.arrived?'arrived':changed.status==='assigned'&&changed.accepted?'accepted':changed.status):offer?t('offers'):t('cartUpdate')
   notice.textContent='● '+text
   setTimeout(()=>{if(notice.textContent==='● '+text)notice.textContent=''},5500)
   if(!window.Capacitor?.isNativePlatform?.()&&!window.offlineShow&&'Notification' in window&&Notification.permission==='granted'&&navigator.serviceWorker)
    navigator.serviceWorker.ready.then(r=>r.showNotification(appName,{body:text,tag:'dakka'})).catch(error)
  }
  if(silent&&state?.me.shift&&(!b.me.shift||b.me.gpsStopped))gps(null)
  if(silent&&(root.querySelector('input:focus,select:focus,button[data-action=confirm]')||dirty)){
   if(audience)drawAudience(b)
   if(state&&(state.cursor!==b.cursor||JSON.stringify(state.orders)!==JSON.stringify(b.orders)))notice.textContent='● '+t('orders')+' · '+t('refresh')
   listen(b.cursor)
   return
  }
  if(!silent||JSON.stringify(state)!==JSON.stringify(b)){const open=silent?[...root.querySelectorAll('details')].map(x=>x.open):[]
   state=b;dirty=false;render(b)
   if(silent)root.querySelectorAll('details').forEach((x,i)=>x.open=!!open[i])}
  listen(b.cursor)
 }catch(e){
  if(rev!==revision)return
  if(e.message==='Denied'||e.message==='Login'){state=null;dirty=false}
  if(e.message==='Register first')return register()
  if(!state||['Denied','Login'].includes(e.message)){gps(null);login();if(e.message!=='Login')error(e)}
  else if(state.cursor)reconnect()
  else error(e)
 }
}
let dirty=false
root.oninput=e=>{if(e.target.tagName==='INPUT'||e.target.closest('details')||e.target.name==='orders')dirty=true}
window.addEventListener('offline',()=>{stopListening();notice.textContent=t('connection')})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)stopListening()
 else if(state&&!adminView)refresh(true)
})
window.addEventListener('online',()=>{notice.textContent=t('refresh');if(!adminView&&state)refresh(true)})
if(!window.Capacitor?.isNativePlatform?.()&&!window.offlineShow&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(e=>console.warn('Service worker unavailable',e))

exit.textContent=t('logout')
exit.onclick=async()=>{
 revision++;stopListening();gps(null)
 try{
  if(sessionStorage.dakkaPush){
   await api('removeDevice',{token:sessionStorage.dakkaPush}).catch(error)
   delete sessionStorage.dakkaPush
  }
  // A browser subscription survives tab closure. Look it up even on a new tab.
  // The server detaches only the signed-in account's matching endpoint.
  let webEndpoint=sessionStorage.dakkaWebEndpoint
  if(!window.Capacitor?.isNativePlatform?.()&&navigator.serviceWorker&&'PushManager' in window){
   try{
    const subscription=await Promise.race([
     navigator.serviceWorker.getRegistration('/').then(reg=>reg?.pushManager?.getSubscription()),
     new Promise(resolve=>setTimeout(resolve,1200))
    ])
    webEndpoint=subscription?.endpoint||webEndpoint
   }catch{}
  }
  await api('logout',{webEndpoint})
  delete sessionStorage.dakkaWebPush
  delete sessionStorage.dakkaWebEndpoint
  location.reload()
 }catch(e){notice.textContent=t('connection');reconnect()}
}
try{
 api=await connect();await refresh()
 setInterval(async()=>{
  if(!sample&&state?.me.shift&&sessionStorage.noGPS!=='1'&&!document.hidden&&Date.now()-lastGPS>60000){
   const shift=state.me.shift
   try{const location=await locationNow();if(sessionStorage.noGPS==='1'||state?.me.shift!==shift)return;await api('gps',{shift,location});lastGPS=Date.now()}catch(e){error(e)}
  }
 },30000)
 setInterval(()=>{if(state&&!state.cursor&&!document.hidden&&!adminView)refresh(true)},5000)
}catch(e){error(e)}
