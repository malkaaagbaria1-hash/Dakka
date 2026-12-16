// Delivery-zone manager on Apple Maps (MapKit JS): draw circle or polygon zones, name, color, price,
// link restaurants and couriers, coverage policy, "my location", and live couriers with their status.
// One persistent instance: the app re-renders often, so the map and the zone being edited survive re-renders.
import {loadAppleKit} from './apple.js'

let inst=null
const COLORS=['#71c400','#7446ce','#ff8a00','#00a3ff','#ff3b6b','#14b8a6','#eab308','#9ca3af']

export function zoneManager(parent,b,opts){
 if(!inst)inst=create(opts)
 inst.opts=opts
 parent.append(inst.root)
 inst.update(b)
 return inst.root
}

function create(opts){
 const lang=opts.lang==='en'?'en':'he',t=(he,en)=>lang==='en'?en:he
 const h=(tag,parent,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;parent?.append(n);return n}
 const root=h('section',null,null,'zoneMgr')
 root.dir=lang==='en'?'ltr':'rtl'
 const head=h('div',root,null,'zmHead')
 h('h3',head,t('אזורי חלוקה על המפה','Delivery zones on the map'))
 const cov=h('label',head,t('הזמנה מחוץ לאזורים: ','Order outside the zones: '),'zmCov')
 const covSel=h('select',cov);covSel.name='coverage'
 for(const [v,he,en] of [['warn','אזהרה לקבלן','Warn the contractor'],['block','חסימה','Block']])h('option',covSel,t(he,en)).value=v
 covSel.onchange=()=>inst.opts.act('coverage',{mode:covSel.value})
 const tools=h('div',root,null,'zmTools')
 const btn=(he,en,fn,cls='')=>{const x=h('button',tools,t(he,en),'zmBtn '+cls);x.type='button';x.onclick=fn;return x}
 btn('📍 המיקום שלי','📍 My location',locate)
 btn('◯ אזור עגול חדש','◯ New circle zone',()=>startEdit({shape:'circle'}))
 btn('⬠ ציור אזור (מצולע)','⬠ Draw zone (polygon)',()=>startEdit({shape:'polygon'}))
 const hint=h('p',root,'','zmHint')
 const canvas=h('div',root,null,'zmMap')
 const status=h('p',root,'','zmStatus');status.setAttribute('role','status')
 const legend=h('div',root,null,'zmLegend')
 for(const [c,he,en] of [['#71c400','שליח זמין','Courier available'],['#ff8a00','שליח במשלוח','Courier on a job'],['#9ca3af','בהפסקה / לא זמין','Paused / unavailable']]){
  const s=h('span',legend);const d=h('i',s);d.style.background=c;h('span',s,' '+t(he,en))
 }
 const list=h('div',root,null,'zmList')
 const form=h('div',root,null,'zmForm');form.hidden=true

 let kit=null,map=null,data=null,editing=null,zoneOverlays=[],courierPins=new Map(),draft={overlay:null,pins:[]},youPin=null,framed=false

 async function ensureMap(){
  if(map)return map
  kit=await loadAppleKit(window.dakkaAppleToken.trim(),lang)
  map=new kit.Map(canvas,{showsMapTypeControl:false,isRotationEnabled:false,colorScheme:kit.Map.ColorSchemes?.Dark})
  map.addEventListener('single-tap',e=>{if(editing)mark(map.convertPointOnPageToCoordinate(e.pointOnPage))})
  // Tapping the "my location" pin while drawing marks that spot instead of just selecting the pin.
  map.addEventListener('select',e=>{if(editing&&e.annotation===youPin){mark(youPin.coordinate);map.selectedAnnotation=null}})
  return map
 }
 async function locate(){
  status.textContent=t('מאתר מיקום…','Finding your location…')
  try{
   const p=await inst.opts.locationNow()
   await ensureMap()
   if(youPin)map.removeAnnotation(youPin)
   youPin=new kit.MarkerAnnotation(new kit.Coordinate(...p),{title:t('המיקום שלי','My location'),color:'#00a3ff',glyphText:'●'})
   map.addAnnotation(youPin)
   map.setRegionAnimated(new kit.CoordinateRegion(new kit.Coordinate(...p),new kit.CoordinateSpan(.03,.03)))
   status.textContent=t('המפה במיקום הנוכחי שלך','Map centred on your location')
   if(editing?.shape==='circle'&&!editing.center){editing.center=p;drawDraft();syncForm()}
  }catch{status.textContent=t('לא ניתן לקבל מיקום. בדקו את הרשאת המיקום.','Location unavailable. Check the location permission.')}
 }
 const style=(color,on=true)=>new kit.Style({strokeColor:color,fillColor:color,fillOpacity:on?.18:.06,lineWidth:on?3:2,lineDash:on?[]:[6,6]})
 function mark(c){
  const p=[+c.latitude.toFixed(6),+c.longitude.toFixed(6)]
  if(editing.shape==='circle')editing.center=p
  else{if((editing.polygon||[]).length>=64)return;editing.polygon=[...(editing.polygon||[]),p]}
  drawDraft();syncForm()
 }
 function shapeOverlay(z,color,on){
  if(z.shape==='polygon'&&z.polygon?.length>=3)return new kit.PolygonOverlay(z.polygon.map(p=>new kit.Coordinate(...p)),{style:style(color,on)})
  if(z.center&&(z.radiusM||z.radius))return new kit.CircleOverlay(new kit.Coordinate(...z.center),z.radiusM||z.radius*1000,{style:style(color,on)})
  return null
 }
 function drawZones(){
  if(!map)return
  if(zoneOverlays.length)map.removeOverlays(zoneOverlays)
  zoneOverlays=[]
  for(const z of data.zones){
   if(editing?.id===z.id)continue
   const o=shapeOverlay(z,z.color||'#7446ce',z.active!==false)
   if(o){o.data={id:z.id};zoneOverlays.push(o)}
  }
  if(zoneOverlays.length)map.addOverlays(zoneOverlays)
 }
 function drawCouriers(){
  if(!map)return
  const seen=new Set()
  for(const c of data.team.filter(x=>x.role==='courier'&&Array.isArray(x.location))){
   seen.add(c.id)
   const state=!c.available?'off':(c.load||0)>0?'busy':'free'
   const color={free:'#71c400',busy:'#ff8a00',off:'#9ca3af'}[state]
   const title=c.name+' · '+t({free:'זמין',busy:'במשלוח',off:'לא זמין'}[state],{free:'Available',busy:'On a job',off:'Unavailable'}[state])+(c.load?' · '+c.load:'')+(c.zone?' · '+c.zone:'')
   const coord=new kit.Coordinate(...c.location),pin=courierPins.get(c.id)
   if(pin){pin.coordinate=coord;pin.color=color;pin.title=title}
   else{const n=new kit.MarkerAnnotation(coord,{title,color,glyphText:'🛵'});courierPins.set(c.id,n);map.addAnnotation(n)}
  }
  for(const [id,pin] of courierPins)if(!seen.has(id)){map.removeAnnotation(pin);courierPins.delete(id)}
 }
 function drawDraft(){
  if(!map)return
  if(draft.overlay)map.removeOverlay(draft.overlay)
  if(draft.pins.length)map.removeAnnotations(draft.pins)
  draft={overlay:null,pins:[]}
  if(!editing)return
  const color=editing.color||'#71c400'
  if(editing.shape==='circle'&&editing.center){
   const pin=new kit.MarkerAnnotation(new kit.Coordinate(...editing.center),{color,glyphText:'◎',draggable:true,title:t('מרכז','Center')})
   pin.addEventListener('drag-end',()=>{editing.center=[+pin.coordinate.latitude.toFixed(6),+pin.coordinate.longitude.toFixed(6)];drawDraft();syncForm()})
   draft.pins.push(pin)
   draft.overlay=shapeOverlay({...editing,radiusM:editing.radiusM||1000},color,true)
  }
  if(editing.shape==='polygon'){
   (editing.polygon||[]).forEach((p,i)=>{
    const pin=new kit.MarkerAnnotation(new kit.Coordinate(...p),{color,glyphText:String(i+1),draggable:true})
    pin.addEventListener('drag-end',()=>{editing.polygon[i]=[+pin.coordinate.latitude.toFixed(6),+pin.coordinate.longitude.toFixed(6)];drawDraft()})
    draft.pins.push(pin)
   })
   if(editing.polygon?.length>=3)draft.overlay=shapeOverlay(editing,color,true)
   else if(editing.polygon?.length===2)draft.overlay=new kit.PolylineOverlay(editing.polygon.map(p=>new kit.Coordinate(...p)),{style:new kit.Style({strokeColor:color,lineWidth:3})})
  }
  if(draft.overlay)map.addOverlay(draft.overlay)
  if(draft.pins.length)map.addAnnotations(draft.pins)
 }
 function frame(){
  if(!map||framed)return
  const items=[...zoneOverlays,...courierPins.values()]
  if(items.length){map.showItems(items,{animate:false,padding:new kit.Padding(40,40,40,40)});framed=true}
 }
 function hintText(){
  if(!editing){hint.textContent=t('בחרו אזור לעריכה, או צרו אזור חדש. הקישו על המפה כדי לסמן.','Pick a zone to edit or create a new one. Tap the map to mark it.');return}
  hint.textContent=editing.shape==='circle'
   ?t('הקישו על המפה כדי לקבוע את מרכז האזור (אפשר לגרור), וקבעו רדיוס בק״מ.','Tap the map to set the zone center (drag to move) and set the radius in km.')
   :t('הקישו על המפה כדי להוסיף נקודות לגבול האזור (3–64). אפשר לגרור כל נקודה.','Tap the map to add boundary points (3–64). Drag any point to adjust.')
 }
 // ---- list of zones
 function drawList(){
  list.replaceChildren()
  if(!data.zones.length)h('p',list,t('עדיין אין אזורים. צרו אזור עגול או ציירו מצולע על המפה.','No zones yet. Create a circle or draw a polygon on the map.'))
  for(const z of data.zones){
   const row=h('article',list,null,'zmRow'+(z.active===false?' zmOff':''))
   const dot=h('i',row,null,'zmDot');dot.style.background=z.color||'#7446ce'
   const txt=h('div',row,null,'zmTxt')
   h('b',txt,(z.label||z.name)+(z.label?' ('+z.name+')':''))
   const money=v=>'₪'+(v/100).toFixed(2)
   const price=[z.base!=null?t('בסיס ','Base ')+money(z.base):'',z.rate!=null?money(z.rate)+t(' לק״מ',' per km'):'',z.extra?t('תוספת ','Surcharge ')+money(z.extra):''].filter(Boolean).join(' · ')||t('מחיר החברה','Company price')
   h('small',txt,(z.shape==='polygon'?t('מצולע','Polygon')+' · '+(z.polygon?.length||0)+t(' נקודות',' points'):t('עגול','Circle')+' · '+((z.radiusM||z.radius*1000)/1000).toFixed(1)+t(' ק״מ',' km'))+' · '+price)
   const links=[(z.businesses||[]).length?(z.businesses.length+t(' מסעדות',' restaurants')):'',(z.couriers||[]).length?(z.couriers.length+t(' שליחים',' couriers')):''].filter(Boolean).join(' · ')
   if(links)h('small',txt,links)
   if(z.active===false)h('small',txt,t('מושבת','Disabled'))
   const act=h('div',row,null,'zmAct')
   const e=h('button',act,t('עריכה','Edit'),'zmBtn');e.type='button';e.onclick=()=>startEdit(structuredClone(z))
   const d=h('button',act,t('מחיקה','Delete'),'zmBtn zmDanger');d.type='button'
   d.onclick=async()=>{if(!confirm(t('למחוק את האזור "','Delete zone "')+(z.label||z.name)+'"?'))return;await inst.opts.act('zoneDelete',{id:z.id})}
  }
 }
 // ---- editor form
 let fields={}
 function startEdit(z){
  editing={color:COLORS[data.zones.length%COLORS.length],active:true,businesses:[],couriers:[],...z}
  if(editing.shape==='circle'&&!editing.radiusM)editing.radiusM=(editing.radius||2)*1000
  buildForm();hintText();ensureMap().then(()=>{drawZones();drawDraft();
   if(draft.overlay)map.showItems([draft.overlay],{animate:true,padding:new kit.Padding(40,40,40,40)})}).catch(()=>{})
  // Keep the map on screen while drawing (the form opens below it).
  canvas.scrollIntoView({block:'nearest'})
 }
 function stopEdit(){editing=null;form.hidden=true;hintText();drawDraft();drawZones()}
 function buildForm(){
  form.replaceChildren();form.hidden=false;fields={}
  h('h4',form,editing.id?t('עריכת אזור','Edit zone'):t('אזור חדש','New zone'))
  const g=h('div',form,null,'grid')
  const field=(k,he,en,type='text',v='')=>{const l=h('label',g,t(he,en));const i=h('input',l);i.type=type;i.value=v??'';i.name='zone-'+k;fields[k]=i;return i}
  field('name','שם האזור (מזהה)','Zone name (ID)','text',editing.name||'')
  field('label','שם לתצוגה','Display name','text',editing.label||'')
  const col=field('color','צבע','Color','color',editing.color);col.oninput=()=>{editing.color=col.value;drawDraft()}
  const here=h('button',form,editing.shape==='circle'?t('⊕ קביעת המרכז במרכז המפה','⊕ Set center at map center'):t('⊕ הוספת נקודה במרכז המפה','⊕ Add point at map center'),'zmBtn');here.type='button'
  here.onclick=()=>{if(map)mark(map.center)}
  if(editing.shape==='circle'){
   const r=field('radius','רדיוס (ק״מ)','Radius (km)','number',(editing.radiusM/1000).toFixed(1));r.step='0.1';r.min='0.2';r.max='100'
   r.oninput=()=>{const v=+r.value;if(v>=.2&&v<=100){editing.radiusM=Math.round(v*1000);drawDraft()}}
   fields.center=h('small',form,'')
  }else{
   fields.points=h('small',form,'')
   const row=h('div',form,null,'zmTools')
   const u=h('button',row,t('ביטול נקודה אחרונה','Undo last point'),'zmBtn');u.type='button';u.onclick=()=>{editing.polygon=(editing.polygon||[]).slice(0,-1);drawDraft();syncForm()}
   const c=h('button',row,t('ניקוי הגבול','Clear boundary'),'zmBtn');c.type='button';c.onclick=()=>{editing.polygon=[];drawDraft();syncForm()}
  }
  const money=v=>v==null?'':(v/100).toFixed(2)
  const base=field('base','מחיר בסיס לאזור ₪ (ריק = מחיר החברה)','Zone base price ₪ (empty = company price)','number',money(editing.base));base.step='0.5';base.min='0'
  const rate=field('rate','מחיר לק״מ ₪ (ריק = מחיר החברה)','Price per km ₪ (empty = company price)','number',money(editing.rate));rate.step='0.1';rate.min='0'
  const extra=field('extra','תוספת קבועה לאזור ₪','Fixed zone surcharge ₪','number',money(editing.extra||0));extra.step='0.5';extra.min='0'
  const minimum=field('minOrder','מינימום הזמנה למשלוח מהתפריט ₪','Minimum menu delivery subtotal ₪','number',money(editing.minOrder||0));minimum.step='0.01';minimum.min='0';minimum.max='5000'
  const actL=h('label',form,null,'zmCheck');const act=h('input',actL);act.type='checkbox';act.checked=editing.active!==false;h('span',actL,' '+t('אזור פעיל','Zone active'));fields.active=act
  const pick=(title,role,key)=>{
   const people=data.team.filter(x=>x.role===role)
   const box=h('fieldset',form,null,'zmPick');h('legend',box,title)
   if(!people.length){h('small',box,t('אין עדיין בחברה','None in the company yet'));return}
   h('small',box,role==='business'?t('מסעדה מסומנת תשלח משלוחים רק לאזורים שלה. ללא סימון: כל האזורים.','A ticked restaurant delivers only into its zones. None ticked: all zones.')
    :t('שליח מסומן יוכל לפתוח משמרת רק באזורים שלו. ללא סימון: כל האזורים.','A ticked courier can start shifts only in their zones. None ticked: all zones.'))
   for(const m of people){const l=h('label',box,null,'zmCheck');const i=h('input',l);i.type='checkbox';i.value=m.id;i.checked=(editing[key]||[]).includes(m.id);i.dataset.k=key;h('span',l,' '+m.name)}
  }
  pick(t('מסעדות שמשלחות לאזור','Restaurants delivering into this zone'),'business','businesses')
  pick(t('שליחים שעובדים באזור','Couriers working in this zone'),'courier','couriers')
  const err=h('p',form,'','zmErr')
  const row=h('div',form,null,'zmTools')
  const save=h('button',row,t('שמירת האזור','Save zone'),'zmBtn zmMain');save.type='button'
  const cancel=h('button',row,t('ביטול','Cancel'),'zmBtn');cancel.type='button';cancel.onclick=stopEdit
  save.onclick=async()=>{
   err.textContent=''
   const num=(i,opt)=>i.value===''?(opt?null:0):Math.round(+i.value*100)
   const name=fields.name.value.trim()
   if(!name){err.textContent=t('חסר שם לאזור','Zone name is missing');return}
   if(editing.shape==='circle'&&!editing.center){err.textContent=t('הקישו על המפה כדי לקבוע מרכז','Tap the map to set the center');return}
   if(editing.shape==='polygon'&&(editing.polygon||[]).length<3){err.textContent=t('נדרשות לפחות 3 נקודות','At least 3 points are needed');return}
   const ticked=k=>[...form.querySelectorAll('input[data-k='+k+']:checked')].map(i=>i.value)
   const payload={id:editing.id||'',zone:name,label:fields.label.value.trim(),color:editing.color,shape:editing.shape,
    ...(editing.shape==='circle'?{center:editing.center,radiusM:editing.radiusM}:{polygon:editing.polygon}),
    base:num(fields.base,true),rate:num(fields.rate,true),extra:num(fields.extra),minOrder:num(fields.minOrder),active:fields.active.checked,
    businesses:ticked('businesses'),couriers:ticked('couriers')}
   save.disabled=true
   try{await inst.opts.act('zonePolicy',payload);status.textContent=t('האזור נשמר ✓','Zone saved ✓');stopEdit()}
   catch(e){err.textContent=inst.opts.errorText(e)}
   finally{save.disabled=false}
  }
  syncForm()
 }
 function syncForm(){
  if(!editing)return
  if(fields.center)fields.center.textContent=editing.center?t('מרכז: ','Center: ')+editing.center.map(x=>x.toFixed(5)).join(', '):t('טרם נבחר מרכז: הקישו על המפה','No center yet: tap the map')
  if(fields.points)fields.points.textContent=t('נקודות: ','Points: ')+(editing.polygon||[]).length+' / 64'
 }
 hintText()
 return {root,opts,async update(b){
  data={zones:b.zones||[],team:b.team||[]}
  covSel.value=b.coverage||'warn'
  drawList()
  try{await ensureMap();drawZones();drawCouriers();drawDraft();frame()}
  catch{status.textContent=t('טעינת Apple Maps נכשלה','Apple Maps failed to load')}
 }}
}
