// Public order tracking. The link carries a signed order reference; the server returns status, ETA and live courier position only.
const $=s=>document.querySelector(s)
let lang=localStorage.language==='en'?'en':'he'
const L={he:{tag:'מעקב משלוח',open:'ההזמנה התקבלה',assigned:'שליח שובץ',picked:'בדרך אליך',delivered:'נמסר',cancelled:'בוטל',eta:'זמן משוער',min:'דק׳',gone:'הקישור אינו תקף',nav:'פתיחה ב-Apple Maps',privacy:'מיקום השליח מוצג רק בזמן שהמשלוח בדרך. לא מוצגים פרטים אישיים.',live:'מיקום עדכני',dest:'כתובת המסירה'},
 en:{tag:'Delivery tracking',open:'Order received',assigned:'Courier assigned',picked:'On the way',delivered:'Delivered',cancelled:'Cancelled',eta:'Estimated',min:'min',gone:'This link is not valid',nav:'Open in Apple Maps',privacy:'The courier location is shown only while your order is on the way. No personal details are shown.',live:'Live location',dest:'Drop-off'}}
let token=location.hash.slice(1)
let map,kit,pins=[]
function texts(){
 const t=L[lang];document.documentElement.lang=lang;document.documentElement.dir=lang==='en'?'ltr':'rtl'
 $('#tag').textContent=t.tag;$('#lang').textContent=lang==='en'?'עברית':'EN';$('#privacy').textContent=t.privacy;$('#nav').textContent=t.nav
 for(const li of document.querySelectorAll('#steps li'))li.textContent=t[li.dataset.s]
}
$('#lang').onclick=()=>{lang=lang==='en'?'he':'en';localStorage.language=lang;texts();refresh()}
async function loadKit(){
 if(kit!==undefined)return kit
 kit=null
 try{
  const r=await fetch('/mapkit-token',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)return null
  const {token:mk}=await r.json();if(!mk)return null
  await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='https://cdn.apple-mapkit.com/mk/6/mapkit.core.js';s.crossOrigin='anonymous'
   const timeout=setTimeout(fail,10000)
   window.dakkaTrackReady=()=>{clearTimeout(timeout);ok()};Object.assign(s.dataset,{callback:'dakkaTrackReady',token:mk,language:lang,libraries:'map,annotations'});s.onerror=fail;document.head.append(s)})
  kit=window.mapkit
 }catch{kit=null}
 return kit
}
async function draw(d,revision){
 if(!d.courier){$('#map').hidden=true;return}
 const k=await loadKit(),box=$('#map')
 if(revision!==generation)return
 if(!k){box.hidden=true;return}
 box.hidden=false
 if(!map)map=new k.Map(box,{showsUserLocationControl:false})
 if(pins.length)map.removeAnnotations(pins)
 pins=[]
 if(d.courier)pins.push(new k.MarkerAnnotation(new k.Coordinate(...d.courier),{title:L[lang].live,color:'#71c400',glyphText:'🛵'}))
 map.showItems(pins,{animate:true,padding:new k.Padding(40,40,40,40)})
}
let timer,generation=0,request
function clearLocation(){
 $('#nav').hidden=true;$('#nav').removeAttribute('href');$('#map').hidden=true
 if(map&&pins.length){try{map.removeAnnotations(pins)}catch{}pins=[]}
}
function unavailable(permanent){
 clearLocation()
 $('#state').textContent=permanent?L[lang].gone:lang==='he'?'החיבור אבד. מנסה להתחבר מחדש…':'Connection lost. Reconnecting…'
 $('#steps').hidden=true;$('#eta').textContent=''
}
async function tick(revision,signal){
 const t=L[lang]
 if(!/^[\w-]{8,64}\.[\w-]{22}$/.test(token)){unavailable(true);return false}
 const r=await fetch('/track-data',{headers:{'X-Dakka-Track':token},signal,cache:'no-store',redirect:'error'})
 if(revision!==generation)return false
 if(!r.ok){const permanent=[401,403,404,410].includes(r.status);unavailable(permanent);return !permanent}
 const d=await r.json(),order=['open','assigned','picked','delivered']
 if(revision!==generation)return false
 $('#steps').hidden=false
 $('#state').textContent=d.status==='scheduled'?(lang==='he'?'מתוזמן':'Scheduled'):t[d.status]||d.status
 for(const li of document.querySelectorAll('#steps li'))li.className=order.indexOf(li.dataset.s)<=order.indexOf(d.status)?'done':''
 const left=['delivered','cancelled','scheduled'].includes(d.status)||!d.deliverBy?null:Math.ceil((d.deliverBy-(d.serverTime||Date.now()))/60000)
 $('#eta').textContent=left===null?'':left>0?t.eta+': '+left+' '+t.min:lang==='he'?'זמן המסירה המשוער עבר':'Past the estimated delivery time'
 if(d.status==='scheduled'&&d.scheduledFor)$('#eta').textContent=new Date(d.scheduledFor).toLocaleString(lang,{timeZone:'Asia/Jerusalem'})
 const nav=$('#nav');nav.hidden=!d.courier;if(d.courier)nav.href='https://maps.apple.com/?ll='+d.courier.join(',');else nav.removeAttribute('href')
 if(!d.courier)clearLocation()
 else draw(d,revision).catch(()=>{if(revision===generation)$('#map').hidden=true})
 return !['delivered','cancelled'].includes(d.status)
}
async function refresh(){
 clearTimeout(timer);request?.abort()
 const revision=++generation
 if(document.hidden){clearLocation();return}
 const current=request=new AbortController()
 const timeout=setTimeout(()=>current.abort(),10000)
 let again=true
 try{again=await tick(revision,current.signal)}
 catch{if(revision===generation)unavailable(false)}
 finally{clearTimeout(timeout)}
 if(again&&revision===generation)timer=setTimeout(refresh,5000)
}
texts()
document.addEventListener('visibilitychange',refresh)
window.addEventListener('hashchange',()=>{
 token=location.hash.slice(1)
 clearLocation();$('#eta').textContent='';$('#state').textContent='…';$('#steps').hidden=true
 refresh()
})
window.addEventListener('online',refresh)
window.addEventListener('offline',()=>{generation++;request?.abort();clearTimeout(timer);unavailable(false);timer=setTimeout(refresh,5000)})
refresh()
