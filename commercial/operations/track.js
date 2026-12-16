// Public order tracking. The link carries a signed order reference; the server returns status, ETA and live courier position only.
const $=s=>document.querySelector(s)
let lang=localStorage.language==='en'?'en':'he'
const L={he:{tag:'מעקב משלוח',open:'ההזמנה התקבלה',assigned:'שליח שובץ',picked:'בדרך אליך',delivered:'נמסר',cancelled:'בוטל',eta:'זמן משוער',min:'דק׳',gone:'הקישור אינו תקף',nav:'פתיחה ב-Apple Maps',privacy:'מיקום השליח מוצג רק בזמן שהמשלוח בדרך. לא מוצגים פרטים אישיים.',live:'מיקום עדכני',dest:'כתובת המסירה'},
 en:{tag:'Delivery tracking',open:'Order received',assigned:'Courier assigned',picked:'On the way',delivered:'Delivered',cancelled:'Cancelled',eta:'Estimated',min:'min',gone:'This link is not valid',nav:'Open in Apple Maps',privacy:'The courier location is shown only while your order is on the way. No personal details are shown.',live:'Live location',dest:'Drop-off'}}
const token=location.hash.slice(1)
let map,kit,pins=[]
function texts(){
 const t=L[lang];document.documentElement.lang=lang;document.documentElement.dir=lang==='en'?'ltr':'rtl'
 $('#tag').textContent=t.tag;$('#lang').textContent=lang==='en'?'עברית':'EN';$('#privacy').textContent=t.privacy;$('#nav').textContent=t.nav
 for(const li of document.querySelectorAll('#steps li'))li.textContent=t[li.dataset.s]
}
$('#lang').onclick=()=>{lang=lang==='en'?'he':'en';localStorage.language=lang;texts();tick()}
async function loadKit(){
 if(kit!==undefined)return kit
 kit=null
 try{
  const r=await fetch('/mapkit-token',{cache:'no-store'});if(!r.ok)return null
  const {token:mk}=await r.json();if(!mk)return null
  await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='https://cdn.apple-mapkit.com/mk/6/mapkit.core.js';s.crossOrigin='anonymous'
   window.dakkaTrackReady=ok;Object.assign(s.dataset,{callback:'dakkaTrackReady',token:mk,language:lang,libraries:'map,annotations'});s.onerror=fail;document.head.append(s)})
  kit=window.mapkit
 }catch{kit=null}
 return kit
}
async function draw(d){
 if(!d.courier){$('#map').hidden=true;return}
 const k=await loadKit(),box=$('#map')
 if(!k){box.hidden=true;return}
 box.hidden=false
 if(!map)map=new k.Map(box,{showsUserLocationControl:false})
 if(pins.length)map.removeAnnotations(pins)
 pins=[]
 if(d.courier)pins.push(new k.MarkerAnnotation(new k.Coordinate(...d.courier),{title:L[lang].live,color:'#71c400',glyphText:'🛵'}))
 map.showItems(pins,{animate:true,padding:new k.Padding(40,40,40,40)})
}
async function tick(){
 const t=L[lang]
 const r=await fetch('/track-data?t='+encodeURIComponent(token),{cache:'no-store'}).catch(()=>null)
 if(!r?.ok){$('#state').textContent=t.gone;$('#steps').hidden=true;return false}
 const d=await r.json(),order=['open','assigned','picked','delivered']
 $('#state').textContent=d.status==='scheduled'?(lang==='he'?'מתוזמן':'Scheduled'):t[d.status]||d.status
 for(const li of document.querySelectorAll('#steps li'))li.className=order.indexOf(li.dataset.s)<=order.indexOf(d.status)?'done':''
 const left=['delivered','cancelled','scheduled'].includes(d.status)?null:Math.max(1,Math.round(((d.scheduledFor||d.created)+d.eta*60000-Date.now())/60000))
 $('#eta').textContent=left?t.eta+': '+left+' '+t.min:''
 if(d.status==='scheduled'&&d.scheduledFor)$('#eta').textContent=new Date(d.scheduledFor).toLocaleString(lang,{timeZone:'Asia/Jerusalem'})
 const nav=$('#nav');nav.hidden=!d.courier;if(d.courier)nav.href='https://maps.apple.com/?ll='+d.courier.join(',');else nav.removeAttribute('href')
 await draw(d)
 return !['delivered','cancelled'].includes(d.status)
}
texts()
;(async function loop(){if(await tick())setTimeout(loop,5000)})()
