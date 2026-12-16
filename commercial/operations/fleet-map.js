// Offline schematic, with a local north-up projection. No provider data or network calls.
// live: optional inline Apple map from apple.js liveMap(); without it (no Apple key, or MapKit failed) the offline schematic is drawn.
export function fleetMap(parent,couriers,orders,lang,live=null){
 const words={
  ar:['خريطة التوزيع','محاكاة توضيحية · ليست خريطة طرق','الشليحيم','الاستلام','التسليم','الطلبات النشطة','بلا شليح','متاح','غير متاح','كم','دقيقة','الاتجاهات في خرائط Apple','لا توجد طلبات نشطة','بانتظار التعيين','بانتظار الاستلام','في الطريق','الموقع غير متاح','طلب','الوجهة','المطعم'],
  he:['מפת שיבוץ','הדמיה בלבד · ללא מסלולי כביש','שליחים','איסוף','מסירה','משלוחים פעילים','ללא שליח','זמין','לא זמין','ק״מ','דק׳','ניווט במפות Apple','אין משלוחים פעילים','ממתין לשיבוץ','ממתין לאיסוף','בדרך','מיקום לא זמין','משלוח','יעד','מסעדה'],
  en:['Dispatch map','Simulation · not a road map','Couriers','Pickup','Drop-off','Active orders','Unassigned','Available','Unavailable','km','min','Directions in Apple Maps','No active orders','Open','Awaiting pickup','En route','Location unavailable','Order','Destination','Restaurant']
 }[lang]||[]
 const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180
 const team=couriers.filter(c=>valid(c.location))
 const jobs=orders.filter(o=>['open','assigned','picked'].includes(o.status))
 const people=new Map(couriers.map(c=>[c.id,c]))
 const add=(p,name,cls,text)=>{
  const e=document.createElement(name)
  if(cls)e.className=cls
  if(text!=null)e.textContent=text
  p.append(e)
  return e
 }
 const panel=add(parent,'section','fmPanel')
 panel.dir=lang==='en'?'ltr':'rtl'
 const header=add(panel,'div','fmHeader')
 add(header,'h2','',words[0])
 const badge=add(header,'span','fmDemo',words[1])
 const liveText={ar:'Apple Maps · مواقع حية',he:'Apple Maps · מיקומים חיים',en:'Apple Maps · live positions'}[lang]||'Apple Maps'
 const layout=add(panel,'div','fmLayout')
 const view=add(layout,'div','fmView')
 const canvas=document.createElementNS('http://www.w3.org/2000/svg','svg')
 canvas.setAttribute('role','group')
 canvas.setAttribute('aria-label',words[0]+' · '+words[1])
 view.append(canvas)
 const key=add(view,'div','fmKey')
 for(const [name,style] of [[words[2]+' · '+team.length,'courier'],[words[3],'pickup'],[words[4],'drop']])add(key,'span',style,name)
 const detail=add(view,'div','fmDetail')
 detail.setAttribute('aria-live','polite')
 const crew=add(view,'div','fmCrew')
 crew.hidden=!team.length
 const side=add(layout,'div','fmSide')
 add(side,'h3','',words[5]+' · '+jobs.length)
 const list=add(side,'div','fmList')
 if(!jobs.length)add(list,'p','',words[12])
 const buttons=[]
 const code=i=>String(i+1).padStart(2,'0')
 const status=o=>words[{open:13,assigned:14,picked:15}[o.status]]
 const metrics=o=>[Number.isFinite(o.meters)?(o.meters/1000).toFixed(1)+' '+words[9]:'',Number.isFinite(o.eta)?o.eta+' '+words[10]:''].filter(Boolean).join(' · ')
 const owner=o=>people.get(o.courier)?.name||words[6]
 let selected=jobs.findIndex(o=>o.id===fleetMap.focused)
 if(selected<0)selected=jobs.length?0:-1
 jobs.forEach((o,i)=>{
  const b=add(list,'button','fmJob')
  b.type='button'
  add(b,'span','fmIndex',code(i))
  const label=add(b,'span','fmLabel')
  add(label,'b','',owner(o))
  add(label,'small','',status(o))
  add(label,'small','',metrics(o))
  b.title=words[17]+' '+o.id
  b.onclick=()=>focus(i)
  buttons.push(b)
 })
 function focus(i){
  selected=i
  fleetMap.focused=jobs[i].id
  draw()
  buttons[i].focus({preventScroll:true})
  list.scrollTop=buttons[i].offsetTop-list.firstElementChild.offsetTop
 }
 function draw(){
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)))
  canvas.replaceChildren()
  detail.replaceChildren()
  crew.replaceChildren()
  const job=jobs[selected]
  team.forEach((c,k)=>{
   const i=c.id===job?.courier?selected:jobs.findIndex(o=>o.courier===c.id)
   const chip=add(crew,i<0?'span':'button','fmMember')
   add(chip,'b','',String.fromCharCode(65+k%26)+(k<26?'':Math.floor(k/26)))
   add(chip,'span','',c.name+' · '+(i<0?words[c.available?7:8]:words[17]+' '+code(i)))
   if(i>=0){chip.type='button';chip.onclick=()=>focus(i)}
  })
  if(job){
   const text=add(detail,'div')
   add(text,'b','',words[17]+' '+code(selected)+' · '+owner(job))
   add(text,'small','',status(job)+' · '+metrics(job))
   const target=job.status==='picked'?job.to:job.from
   if(valid(target)){
    const link=add(detail,'a','',words[11]+' · '+words[job.status==='picked'?18:19]+' ↗')
    link.target='_blank'
    link.rel='noopener noreferrer nofollow'
    link.referrerPolicy='no-referrer'
    link.href='https://maps.apple.com/?dirflg=d&daddr='+encodeURIComponent(target.join(','))
   }else add(detail,'small','',words[16])
  }else detail.hidden=true
  if(live&&!live.failed){
   badge.textContent=liveText;badge.classList.add('fmLive')
   if(canvas.isConnected)canvas.replaceWith(live.box)
   else if(!live.box.isConnected)view.prepend(live.box)
   const points=[]
   const st=c=>!c.available?['courierOff',words[8]]:(c.load||0)>0?['courierBusy',status(jobs.find(o=>o.courier===c.id)||{status:'assigned'})]:['courier',words[7]]
   team.forEach((c,k)=>points.push({key:'c'+c.id,at:c.location,kind:st(c)[0],glyph:String.fromCharCode(65+k%26),title:c.name+' · '+st(c)[1]}))
   jobs.forEach((o,i)=>{points.push({key:'p'+o.id,at:o.from,kind:'pickup',glyph:code(i),title:words[3]+' '+code(i)});points.push({key:'d'+o.id,at:o.to,kind:'drop',glyph:code(i),title:words[4]+' '+code(i)})})
   live.update({points,route:job?{from:job.from,to:job.to}:null,zones:fleetMap.zones||[]})
   live.onfail=()=>{live=null;badge.textContent=words[1];badge.classList.remove('fmLive');if(panel.isConnected){view.querySelector('.liveMap')?.replaceWith(canvas);draw()}}
   return
  }
  const narrow=matchMedia('(max-width:600px)').matches
  const w=narrow?360:760,h=Math.max(narrow?322:350,Math.ceil((jobs.length*2+team.length)*2200/w))
  canvas.setAttribute('viewBox','0 0 '+w+' '+h)
  const svg=(tag,attrs,container=canvas,text)=>{
   const e=document.createElementNS(canvas.namespaceURI,tag)
   for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v)
   if(text!=null)e.textContent=text
   container.append(e)
   return e
  }
  const grid=svg('g',{transform:'rotate(-13 '+w/2+' '+h/2+')','aria-hidden':'true'})
  for(let y=-120;y<h+130;y+=48)for(let x=-140;x<w+140;x+=75){
   const park=(x*3+y)%13===0
   svg('rect',{x:x+((y+120)/48%2)*22,y,width:68,height:41,rx:6,fill:park?'#20352e':'#212533',stroke:park?'#29413a':'#282c3b'},grid)
  }
  const road='M-20 '+h*.72+' Q'+w*.3+' '+h*.76+' '+w*.5+' '+h*.45+' T'+(w+30)+' '+h*.3+' M'+w*.26+' -30 L'+w*.38+' '+h*.55+' Q'+w*.43+' '+h*.79+' '+w*.7+' '+(h+20)
  for(const [size,color] of [[14,'#131622'],[8,'#383c4b'],[4,'#262937']])svg('path',{d:road,fill:'none',stroke:color,'stroke-width':size})
  const points=[...team.map(c=>c.location),...jobs.flatMap(o=>[o.from,o.to])].filter(valid)
  if(!points.length){
   svg('text',{x:w/2,y:h/2,'text-anchor':'middle',fill:'#ecebf4'},canvas,words[16])
   return
  }
  const bounds=k=>[Math.min(...points.map(p=>p[k])),Math.max(...points.map(p=>p[k]))]
  const [south,north]=bounds(0),[west,east]=bounds(1)
  const cos=Math.cos((south+north)*Math.PI/360)
  const scale=Math.min((h-126)/Math.max(.003,north-south),(w-126)/Math.max(.003,(east-west)*cos))
  const project=p=>[w/2+(p[1]-(east+west)/2)*cos*scale,h/2+((south+north)/2-p[0])*scale]
  const used=[]
  function place(p){
   if(!valid(p))return null
   const [x,y]=project(p)
   for(let k=0;k<2000;k++){
    const r=14*Math.sqrt(k),angle=k*2.4
    const a=x+r*Math.cos(angle),b=y+r*Math.sin(angle)
    if(a<24||b<24||a>w-24||b>h-24||used.some(([u,v])=>Math.hypot(a-u,b-v)<42))continue
    used.push([a,b])
    if(k)svg('path',{d:'M'+[x,y]+' L'+[a,b],stroke:'#9299ab','stroke-dasharray':'2 4'})
    return [a,b]
   }
   return [x,y]
  }
  const drivers=new Map(team.map(c=>[c.id,place(c.location)]))
  const routes=jobs.map((o,i)=>({o,i,a:place(o.from),b:place(o.to),c:drivers.get(o.courier)}))
  routes.sort((a,b)=>Number(a.i===selected)-Number(b.i===selected))
  for(const {o,i,a,b,c} of routes){
   const line=(p,q,color,dash)=>{
    if(!p||!q)return
    const bend=Math.min(34,Math.hypot(p[0]-q[0],p[1]-q[1])*.18)
    const d='M'+p+' Q'+[(p[0]+q[0])/2,Math.max(12,(p[1]+q[1])/2-bend)]+' '+q
    if(i===selected)svg('path',{d,fill:'none',stroke:'#0d1019','stroke-width':9})
    svg('path',{d,fill:'none',stroke:color,'stroke-width':i===selected?4:2,opacity:i===selected?1:.55,'stroke-dasharray':dash?'5 7':'none','stroke-linecap':'round'})
   }
   if(o.status==='picked'&&c){line(a,c,'#acff48');line(c,b,'#cfadff',true)}
   else{line(c,a,'#acff48',true);line(a,b,'#cfadff',o.status==='open')}
  }
  function marker(p,i,label,kind,caption){
   if(!p)return
   const g=svg('g',{transform:'translate('+p+')',class:'fmPin '+kind,'aria-label':label})
   svg('title',{},g,label)
   if(i>=0){
    g.setAttribute('tabindex','0');g.setAttribute('role','button')
    g.onclick=()=>focus(i)
    g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();focus(i)}}
    if(i===selected)svg('circle',{r:20,fill:'none',stroke:'white',opacity:.6,'stroke-width':1.5},g)
   }
   const shape={stroke:'#11131c','stroke-width':2.5}
   if(kind==='pickup')svg('rect',{x:-15,y:-15,width:30,height:30,rx:7,fill:'#ceafff',...shape},g)
   else svg('circle',{r:16,fill:kind==='courier'?'#a3ff12':'#fff',...shape},g)
   svg('text',{x:0,y:5,'text-anchor':'middle',fill:'#15151f','font-size':13,'font-weight':800},g,caption)
  }
  for(const {i,a,b} of routes){
   marker(a,i,words[3]+' '+code(i),'pickup',code(i))
   marker(b,i,words[4]+' '+code(i),'drop',code(i))
  }
  for(const [k,c] of team.entries()){
   const i=c.id===job?.courier?selected:jobs.findIndex(o=>o.courier===c.id)
   marker(drivers.get(c.id),i,c.name+' · '+words[c.available?7:8],'courier',String.fromCharCode(65+k%26)+(k<26?'':Math.floor(k/26)))
  }
 }
 draw()
 return panel
}
