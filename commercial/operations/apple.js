// MapKit JS 6 is loaded once, only when a viewer chooses Apple Maps.
let appleLoading
export async function editBoundary(center,original,lang){
 const kit=await loadAppleKit(window.dakkaAppleToken,lang)
 const t=(he,en)=>lang==='en'?en:he,points=original.slice()
 const dialog=document.createElement('dialog')
 dialog.className='stageDialog'
 dialog.style.width='min(94vw,820px)'
 const add=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;dialog.append(n);return n}
 add('h2',t('אזור משלוח לסניף','Branch delivery area'))
 add('p',t('הזיזו את המפה והוסיפו 3–64 נקודות לפי הסדר במרכז המפה. לאחר האישור שמרו את הסניף.','Move the map and add 3–64 points in sequence at its center. Save the branch after applying.'))
 const holder=add('div'),canvas=document.createElement('div'),crosshair=document.createElement('strong')
 holder.style.position='relative'
 canvas.style.height='min(45vh,400px)'
 crosshair.textContent='+'
 crosshair.style.cssText='position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:32px;color:#16131f;text-shadow:0 0 3px white;pointer-events:none'
 holder.append(canvas,crosshair)
 const count=add('p')
 document.body.append(dialog)
 dialog.showModal()
 let map,overlay,result
 try{
  map=new kit.Map(canvas,{region:new kit.CoordinateRegion(new kit.Coordinate(...center),new kit.CoordinateSpan(.08,.08))})
  const control=(he,en,fn)=>{const b=add('button',t(he,en));b.onclick=fn;return b}
  const plus=control('הוספת נקודה','Add point',()=>{const c=map.center;points.push([c.latitude,c.longitude]);draw()})
  const undo=control('ביטול נקודה','Undo point',()=>{points.pop();draw()})
  control('ללא הגבלה','Remove boundary',()=>{points.length=0;draw()})
  const apply=control('אישור','Apply',()=>{result=points;dialog.close()})
  control('ביטול','Cancel',()=>dialog.close())
  function draw(){
   count.textContent=points.length+' / 64'
   apply.disabled=points.length>0&&points.length<3
   plus.disabled=points.length>=64;undo.disabled=!points.length
   if(overlay)map.removeOverlay(overlay)
   map.removeAnnotations(map.annotations)
   const coords=points.map(p=>new kit.Coordinate(...p))
   if(coords.length)map.addAnnotations(coords.map((c,i)=>new kit.MarkerAnnotation(c,{glyphText:String(i+1),color:'#7446ce'})))
   overlay=coords.length>=3?new kit.PolygonOverlay(coords,{style:new kit.Style({strokeColor:'#7446ce',fillColor:'#7446ce',fillOpacity:.2,lineWidth:3})}):null
   if(overlay)map.addOverlay(overlay)
  }
  draw()
  if(overlay)map.showItems([overlay],{animate:false})
  await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
  return result
 }finally{map?.destroy();dialog.remove()}
}
const appleViews=new WeakMap()
export function loadAppleKit(token,lang){
 if(appleLoading)return appleLoading
 appleLoading=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  const callback='dakkaAppleReady'+Date.now()
  const timer=setTimeout(()=>finish(false),15000)
  function finish(ok){
   clearTimeout(timer)
   delete window[callback]
   script.onerror=null
   if(ok&&window.mapkit?.Map&&window.mapkit?.Directions)resolve(window.mapkit)
   else {script.remove();reject(Error('Apple Maps unavailable'))}
  }
  window[callback]=()=>finish(true)
  script.onerror=()=>finish(false)
  script.async=true
  script.crossOrigin='anonymous'
  const nonce=document.querySelector('script[nonce]')?.nonce
  if(nonce)script.nonce=nonce
  Object.assign(script.dataset,{callback,token,language:lang,libraries:'services,full-map'})
  script.src='https://cdn.apple-mapkit.com/mk/6/mapkit.core.js'
  document.head.append(script)
 }).catch(error=>{appleLoading=null;throw error})
 return appleLoading
}

export function appleMap(parent,markers,route,lang){
 const token=window.dakkaAppleToken,previous=appleViews.get(parent)
 if(typeof token!=='string'||!token.trim()||/PRIVATE KEY/.test(token)){previous?.dispose();return}
 const valid=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180
 const colors={pickup:'#398600',dropoff:'#7446ce',courier:'#171721'}
 const locations=markers.filter(p=>p&&valid(p.lat,p.lon)&&Object.hasOwn(colors,p.kind))
 const hasRoute=[route?.from,route?.to].every(p=>Array.isArray(p)&&p.length===2&&valid(...p))
 if(!locations.length&&!hasRoute){previous?.dispose();return}
 const trip=hasRoute?{from:[...route.from],to:[...route.to]}:null
 if(previous)return previous.update(locations,trip)
 const locale=['ar','he','en'].includes(lang)?lang:'en'
 const [open,close,loading,failed,noRoute,units,minutes,estimate]={
  ar:['عرض النقاط على Apple Maps','إغلاق','جارٍ تحميل الخريطة…','تعذّر تحميل خرائط Apple','المسار غير متاح','كم','دقيقة','تقدير بالسيارة'],
  he:['הצגת הנקודות ב-Apple Maps','סגירה','המפה בטעינה…','טעינת המפה נכשלה','המסלול אינו זמין','ק״מ','דקות','הערכת נסיעה ברכב'],
  en:['Show points in Apple Maps','Close','Loading map…','Apple Maps unavailable','Route unavailable','km','min','Driving estimate']
 }[locale]
 function add(host,name,text=''){
  const node=document.createElement(name)
  node.textContent=text
  host.append(node)
  return node
 }
 const button=add(parent,'button',open)
 button.type='button'
 button.dataset.action='appleMap'
 let points=locations,currentTrip=trip,refreshMap=null,activeDialog=null
 appleViews.set(parent,{
  update(newPoints,newTrip){
   points=newPoints
   currentTrip=newTrip
   if(button.parentNode!==parent)parent.append(button)
   refreshMap?.().catch(()=>activeDialog?.close())
   return button
  },
  dispose(){
   activeDialog?.close()
   button.remove()
   appleViews.delete(parent)
  }
 })
 button.onclick=async()=>{
  if(activeDialog)return
  const dialog=add(document.body,'dialog')
  activeDialog=dialog
  dialog.className='stageDialog'
  dialog.setAttribute('aria-label','Apple Maps')
  dialog.style.width='min(94vw,820px)'
  const top=add(dialog,'div')
  top.className='row'
  add(top,'h2','Apple Maps')
  const exit=add(top,'button',close)
  exit.type='button'
  exit.onclick=()=>dialog.close()
  const summary=add(dialog,'p',loading)
  summary.setAttribute('role','status')
  const canvas=add(dialog,'div')
  canvas.style.height='min(55vh,480px)'
  canvas.style.width='100%'
  let map,abort,routeKey,pinKey,pins=[],line
  dialog.addEventListener('close',()=>{
   activeDialog=null
   refreshMap=null
   abort?.abort()
   map?.destroy()
   dialog.remove()
  },{once:true})
  dialog.showModal()
  try{
   const kit=await loadAppleKit(token.trim(),locale)
   if(!dialog.open)return
   map=new kit.Map(canvas,{showsUserLocation:false,showsUserLocationControl:false})
   const frame=()=>{
    if(pins.length||line)map.showItems(line?[...pins,line]:pins,{animate:false})
   }
   refreshMap=async()=>{
    const routeID=JSON.stringify(currentTrip)
    const pinID=JSON.stringify(points.map(({lat,lon,title,kind})=>[lat,lon,title,kind]))
    if(pinID===pinKey&&routeID===routeKey)return
    const changed=routeID!==routeKey
    if(changed){
     abort?.abort()
     if(line)map.removeOverlay(line)
     line=null
     routeKey=routeID
    }
    if(pinKey!==pinID){
     if(pins.length)map.removeAnnotations(pins)
     pins=points.map(p=>new kit.MarkerAnnotation(new kit.Coordinate(p.lat,p.lon),
      {title:String(p.title||''),color:colors[p.kind]}))
     pinKey=pinID
    }
    frame()
    summary.hidden=!currentTrip
    if(!currentTrip||!changed)return
    summary.textContent=loading
    const controller=new AbortController()
    abort=controller
    const timer=setTimeout(()=>controller.abort(),15000)
    try{
     const result=await new kit.Directions().route({origin:new kit.Coordinate(...currentTrip.from),
      destination:new kit.Coordinate(...currentTrip.to),signal:controller.signal})
     if(!dialog.open||controller!==abort)return
     const best=result.routes?.[0]
     if(!best?.polyline||!Number.isFinite(best.distance)||!Number.isFinite(best.expectedTravelTime)||
        best.distance<0||best.expectedTravelTime<0)throw Error('No route')
     line=best.polyline
     frame()
     const distance=(best.distance/1000).toLocaleString(locale,{maximumFractionDigits:2})
     const duration=Math.ceil(best.expectedTravelTime/60).toLocaleString(locale)
     summary.textContent=[estimate,distance+' '+units,duration+' '+minutes].join(' · ')
    }catch{if(dialog.open&&controller===abort)summary.textContent=noRoute}
    finally{clearTimeout(timer)}
   }
   await refreshMap()
  }catch{
   if(dialog.open)summary.textContent=map?noRoute:failed
  }
 }
 return button
}

// Address search in Israel through MapKit JS (needs a token). Returns [{label, lat, lon}].
export async function searchAddress(query,lang){
 const token=window.dakkaAppleToken
 if(typeof token!=='string'||!token.trim()||String(query).trim().length<3)return []
 const kit=await loadAppleKit(token.trim(),['he','en'].includes(lang)?lang:'he')
 const search=new kit.Search({language:lang==='en'?'en':'he',limitToCountries:'IL',region:new kit.CoordinateRegion(new kit.Coordinate(31.5,34.9),new kit.CoordinateSpan(4,2))})
 return new Promise(resolve=>{
  search.search(String(query),(error,data)=>{
   if(error||!data?.places)return resolve([])
   resolve(data.places.slice(0,6).map(p=>({label:p.formattedAddress||p.name,lat:p.coordinate.latitude,lon:p.coordinate.longitude})))
  })
 })
}

// Inline live Apple map (MapKit JS) for the dispatch screen and order cards.
// One map per id, kept across re-renders, created only when it scrolls into view (each new map counts as a MapKit map view).
// Road routes come from MapKit Directions and are cached per pickup→drop-off pair.
const liveViews=new Map(),roadCache=new Map()
export function liveMap(id,lang){
 const token=window.dakkaAppleToken
 if(typeof token!=='string'||!token.trim()||/PRIVATE KEY/.test(token))return null
 const old=liveViews.get(id)
 if(old)return old.failed?null:old
 const locale=['he','en'].includes(lang)?lang:'he'
 const box=document.createElement('div')
 box.className='liveMap'
 box.setAttribute('role','region')
 box.setAttribute('aria-label','Apple Maps')
 const colors={destination:'#398600',courier:'#71c400',courierBusy:'#ff8a00',courierOff:'#9ca3af',pickup:'#7446ce',drop:'#171721'}
 let kit=null,map=null,data=null,marks=new Map(),line=null,lineKey='',framed='',started=false,zoneKey='',zoneLayers=[]
 const view={box,failed:false,update(next){data=next;if(map)paint()},destroy(){io.disconnect();map?.destroy();liveViews.delete(id)}}
 liveViews.set(id,view)
 const io=new IntersectionObserver(entries=>{
  if(started||!entries.some(e=>e.isIntersecting))return
  started=true;io.disconnect()
  loadAppleKit(token.trim(),locale).then(k=>{
   if(liveViews.get(id)!==view||!box.isConnected)return
   kit=k
   map=new k.Map(box,{showsUserLocationControl:false,showsMapTypeControl:false,isRotationEnabled:false,colorScheme:k.Map.ColorSchemes?.Dark})
   if(data)paint()
  }).catch(()=>{view.failed=true;view.onfail?.()})
 },{rootMargin:'200px'})
 io.observe(box)
 function paint(){
  const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)
  const wanted=new Map()
  for(const m of data.points||[])if(valid(m.at))wanted.set(m.key,m)
  for(const [key,a] of marks)if(!wanted.has(key)){map.removeAnnotation(a);marks.delete(key)}
  for(const [key,m] of wanted){
   const c=new kit.Coordinate(m.at[0],m.at[1]),a=marks.get(key)
   if(a){a.coordinate=c;a.title=m.title||'';a.glyphText=m.glyph||'';a.color=colors[m.kind]||'#171721'}
   else{const n=new kit.MarkerAnnotation(c,{title:m.title||'',color:colors[m.kind]||'#171721',glyphText:m.glyph||''});marks.set(key,n);map.addAnnotation(n)}
  }
  // Delivery zones under the markers (redrawn only when a zone changes).
  const zk=JSON.stringify((data.zones||[]).map(z=>[z.id,z.version]))
  if(zk!==zoneKey){
   zoneKey=zk
   if(zoneLayers.length)map.removeOverlays(zoneLayers)
   zoneLayers=(data.zones||[]).filter(z=>z.active!==false).map(z=>{
    const st=new kit.Style({strokeColor:z.color||'#7446ce',fillColor:z.color||'#7446ce',fillOpacity:.1,lineWidth:2})
    return z.shape==='polygon'&&z.polygon?.length>=3?new kit.PolygonOverlay(z.polygon.map(p=>new kit.Coordinate(...p)),{style:st})
     :z.center?new kit.CircleOverlay(new kit.Coordinate(...z.center),z.radiusM||z.radius*1000,{style:st}):null}).filter(Boolean)
   if(zoneLayers.length)map.addOverlays(zoneLayers)
  }
  const ids=[...wanted.keys()].sort().join('|')
  // Re-frame only when the set of points changes, so a manager who pans the map is not pulled back on every GPS update.
  if(ids!==framed&&marks.size){framed=ids;map.showItems([...marks.values(),...(line?[line]:[])],{animate:true,padding:new kit.Padding(48,48,48,48)})}
  const r=data.route,key=r&&valid(r.from)&&valid(r.to)?r.from.join()+'>'+r.to.join():''
  if(key===lineKey)return
  lineKey=key
  if(line){map.removeOverlay(line);line=null}
  if(!key)return
  const draw=poly=>{if(liveViews.get(id)!==view||lineKey!==key||!poly)return;line=new kit.PolylineOverlay(poly.points,{style:new kit.Style({lineWidth:5,strokeColor:'#a6ff1a',strokeOpacity:.9,lineCap:'round'})});map.addOverlay(line);map.showItems([...marks.values(),line],{animate:true,padding:new kit.Padding(48,48,48,48)})}
  if(roadCache.has(key))return draw(roadCache.get(key))
  new kit.Directions().route({origin:new kit.Coordinate(...r.from),destination:new kit.Coordinate(...r.to),transportType:kit.Directions.Transport.Automobile},(err,res)=>{
   const poly=!err&&res?.routes?.[0]?.polyline
   if(poly){roadCache.set(key,poly);draw(poly)}
  })
 }
 return view
}
export function pruneLiveMaps(){for(const [,v] of liveViews)if(!v.box.isConnected)v.destroy()}
