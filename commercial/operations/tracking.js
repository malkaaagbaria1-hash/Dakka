// Local vector sketch. Only the optional Maps link leaves this page.
export function tracking(parent,o,lang){
 const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180
 if(!valid(o?.from)||!valid(o?.to))return
 const labels={
  ar:['مسار توضيحي','استلام','تسليم','موقع افتراضي للسائق','افتح في خرائط Google'],
  he:['תרשים מסלול להמחשה','איסוף','מסירה','מיקום שליח מדומה','פתיחה במפות Google'],
  en:['Route illustration','Pickup','Drop-off','Simulated courier','Open in Google Maps']
 }[lang]||['Route illustration','Pickup','Drop-off','Simulated courier','Open in Google Maps']
 const gps=valid(o.gps?.location)&&['assigned','picked'].includes(o.status)?o.gps.location:null
 const add=(parent,tag,cls,text)=>{
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text)node.textContent=text
  parent.appendChild(node)
  return node
 }
 const box=add(parent,'figure','routeSketch')
 const head=add(box,'figcaption','routeSketchHead')
 add(head,'strong','',labels[0])
 const link=add(head,'a','',labels[4]+' ↗')
 link.href='https://www.google.com/maps/dir/?api=1&origin='+encodeURIComponent(o.from.join(','))+'&destination='+encodeURIComponent(o.to.join(','))
 link.target='_blank'
 link.rel='noopener noreferrer nofollow'
 link.referrerPolicy='no-referrer'
 const svg=(tag,attrs,owner=canvas)=>{
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [name,value] of Object.entries(attrs))n.setAttribute(name,value)
  owner.appendChild(n)
  return n
 }
 const canvas=svg('svg',{viewBox:'0 0 520 212',role:'img','aria-label':labels[0]+' · '+labels.slice(1,gps?4:3).join(' · ')},box)
 const blocks=svg('g',{transform:'rotate(-15 260 106)'})
 for(let row=-2;row<8;row++){
  for(let col=-2;col<10;col++){
   const green=(row*7+col*13)%17===0
   const x=col*67+(row%2)*15,y=row*38
   svg('rect',{x,y,width:61,height:32,rx:5,fill:green?'#20382b':'#212331',stroke:green?'#2b4937':'#292b3a'},blocks)
   if(!green)svg('path',{d:'M'+(x+22)+' '+y+'v32m0-14h39',stroke:'#191b24','stroke-width':2},blocks)
  }
 }
 const roads='M-20 125 Q88 111 166 119 T337 82 T550 61 M97 -20 L137 113 Q147 153 221 222 M398 -20 Q423 74 386 117 T393 230'
 for(const [stroke,width] of [['#131722',14],['#383948',9],['#242635',5]])svg('path',{d:roads,fill:'none',stroke,'stroke-width':width})
 const points=[o.from,o.to,...(gps?[gps]:[])]
 const xs=points.map(p=>p[1]),ys=points.map(p=>p[0])
 const project=(x,list,start,size)=>{
  const lo=Math.min(...list),span=Math.max(...list)-lo
  return Math.round(start+size*(span<0.000001?.5:(x-lo)/span))
 }
 const [a,b,c]=points.map(([y,x])=>[project(x,xs,54,412),project(y,ys,169,-126)])
 const near=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<41
 if(near(a,b)){a[0]-=23;b[0]+=23}
 const segment=(p,q,color,style='')=>{
  const [x,y]=p,[tx,ty]=q
  const mid=(x+tx)/2,turn=(Math.abs(ty-y)<30?y+(y>105?-34:34):(y+ty)/2)
  const d=Math.abs(tx-x)>80?
   'M'+p+' C'+[mid,y]+' '+[x,turn]+' '+[mid,turn]+' S'+[mid,ty]+' '+q:
   'M'+p+' C'+[x+(x>260?-56:56),y]+' '+[tx,turn]+' '+q
  const common={d,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'}
  svg('path',{...common,stroke:'#0e1118','stroke-width':10})
  svg('path',{...common,stroke:color,'stroke-width':4,...(style?{'stroke-dasharray':style}:{})})
 }
 if(c&&o.status==='picked'){
  if(!near(a,c))segment(a,c,'#a3ff12')
  if(!near(b,c))segment(c,b,'#bf9fff','6 7')
 }else{
  segment(a,b,o.status==='delivered'?'#a3ff12':'#bf9fff',o.status==='delivered'?'':'6 7')
  if(c&&!near(a,c))segment(c,a,'#a3ff12')
 }
 for(const [point,color,path] of [[a,'#a3ff12','M-8 6V-3L0-9 8-3V6H-8ZM-3 6V0H3V6'],[b,'#bf9fff','M-7 8V-8H7L4-3 7 2H-7']]){
  const marker=svg('g',{transform:'translate('+point+')'})
  svg('circle',{r:18,fill:color,stroke:'#10131c','stroke-width':4},marker)
  svg('path',{d:path,fill:'none',stroke:'#12141f','stroke-width':2.2,'stroke-linejoin':'round','stroke-linecap':'round'},marker)
 }
 if(c){
  if(near(c,a)||near(c,b))c[1]+=c[1]>106?-44:44
  const marker=svg('g',{transform:'translate('+c+')'})
  svg('circle',{r:24,class:'routeSketchPulse',fill:'#fff'},marker)
  svg('circle',{r:15,fill:'#10131c',stroke:'white','stroke-width':3},marker)
  svg('path',{d:'M-8 1L8-8 1 9-1 3Z',fill:'white'},marker)
 }
 const legend=add(box,'div','routeSketchKey')
 for(let i=1;i<=(gps?3:2);i++)add(legend,'span','',labels[i])
 return box
}
