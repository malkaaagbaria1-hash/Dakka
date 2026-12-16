// Delivery-company money and time tools, built on real server data:
// cash held by couriers, courier bonuses/deductions, shift attendance, and time-of-day pricing rules.
export function crewPanels(root,b,x){
 const {lang,act,panel,el,money,time}=x,t=(he,en)=>lang==='en'?en:he
 const manager=b.me.role==='manager',couriers=b.team.filter(c=>c.role==='courier')
 const name=id=>couriers.find(c=>c.id===id)?.name||(id===b.uid?b.me.name:id.slice(0,6))
 const sel=(parent,label,opts,value='')=>{const l=el(parent,'label',label);const s=el(l,'select');for(const [v,txt] of opts){const o=el(s,'option',txt);o.value=v}if(value)s.value=value;return s}
 const inp=(parent,label,type='text',value='')=>{const l=el(parent,'label',label);const i=el(l,'input');i.type=type;i.value=value;return i}
 const go=(parent,label,fn,cls='')=>{const btn=el(parent,'button',label,cls);btn.type='button'
  btn.onclick=async()=>{btn.disabled=true;try{await fn()}catch(e){x.error(e)}finally{btn.disabled=false}};return btn}

 // 1. Cash held by couriers: cash collected on delivered orders that are not settled yet.
 if(manager){
  const held=new Map()
  for(const o of b.orders)if(o.org&&o.status==='delivered'&&!o.settled&&o.courier&&(o.cash||o.foodCash)){
   const v=held.get(o.courier)||{cash:0,food:0,n:0};v.cash+=o.cash||0;v.food+=o.foodCash||0;v.n++;held.set(o.courier,v)}
  const total=[...held.values()].reduce((n,v)=>n+v.cash+v.food,0)
  const box=panel(root,t('מזומן אצל שליחים','Cash held by couriers')+' · '+money(total),true)
  el(box,'p',t('מזומן שנגבה במשלוחים שנמסרו ועדיין לא הוסדרו. הסדרת משלוח (בדוח ההסדרים) מאפסת אותו.','Cash collected on delivered orders that are not settled yet. Settling an order clears it.'),'muted')
  if(!held.size)el(box,'p',t('אין מזומן פתוח','No open cash'))
  for(const [id,v] of [...held].sort((a,c)=>c[1].cash+c[1].food-a[1].cash-a[1].food)){
   const row=el(box,'article')
   el(row,'b',name(id)+' · '+money(v.cash+v.food))
   el(row,'p',t('דמי משלוח במזומן: ','Delivery fees in cash: ')+money(v.cash)+(v.food?' · '+t('תשלום על אוכל: ','Food payment: ')+money(v.food):'')+' · '+v.n+t(' משלוחים',' deliveries'))
  }
 }

 // 2. Bonuses and deductions.
 const adj=b.adjustments||[]
 if(manager||adj.length){
  const sum=adj.filter(a=>!a.settled).reduce((n,a)=>n+a.amount,0)
  const box=panel(root,t('בונוסים וניכויים','Bonuses and deductions')+' · '+(sum<0?'-':'')+money(Math.abs(sum)),true)
  if(manager&&couriers.length){
   const g=el(box,'div','','grid')
   const who=sel(g,t('שליח','Courier'),couriers.map(c=>[c.id,c.name]))
   const kind=sel(g,t('סוג','Type'),[['bonus',t('בונוס (+)','Bonus (+)')],['deduct',t('ניכוי (−)','Deduction (−)')]])
   const amount=inp(g,t('סכום ₪','Amount ₪'),'number');amount.min='0.5';amount.step='0.5';amount.name='adjAmount'
   const reason=inp(g,t('סיבה','Reason'));reason.maxLength=80;reason.name='adjReason'
   go(box,t('הוספה','Add'),async()=>{
    const v=Math.round(+amount.value*100);if(!(v>0))throw Error('Invalid amount')
    await act('payAdjust',{courier:who.value,amount:kind.value==='bonus'?v:-v,reason:reason.value.trim()||'-'})
   })
  }
  for(const a of adj){
   const row=el(box,'article')
   el(row,'b',(a.amount>0?'+':'−')+money(Math.abs(a.amount))+' · '+(manager?name(a.courier)+' · ':'')+a.reason)
   el(row,'p',time(a.at)+(a.settled?' · ✓ '+t('שולם','Paid')+' '+time(a.settled.at):' · '+t('פתוח','Open')))
   if(manager&&!a.settled){
    go(row,t('סימון כשולם','Mark as paid'),()=>act('payAdjust',{settle:a.id,reference:'-'}))
    go(row,t('ביטול','Remove'),()=>act('payAdjust',{remove:a.id}),'zmBtn')
   }
  }
 }

 // 3. Attendance: hours on shift per courier, from real shift start/end times.
 const shifts=b.shifts||[]
 if(shifts.length){
  const box=panel(root,t('נוכחות ושעות משמרת','Attendance and shift hours'),true)
  const day=n=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date(n))
  const today=day(Date.now()),weekStart=day(Date.now()-6*86400000)
  const per=new Map(),now=b.serverTime||Date.now()
  for(const s of shifts){
   const end=s.end||now,ms=Math.max(0,end-s.start),d=day(s.start),v=per.get(s.courier)||{today:0,week:0,month:0,count:0,open:false}
   if(d===today)v.today+=ms
   if(d>=weekStart)v.week+=ms
   if(d.slice(0,7)===today.slice(0,7))v.month+=ms
   v.count++;if(!s.end)v.open=true;per.set(s.courier,v)
  }
  const hrs=ms=>(ms/3600000).toFixed(1)+t(' ש׳',' h')
  const table=el(box,'table','','crewTable'),head=el(table,'tr')
  for(const h of [t('שליח','Courier'),t('היום','Today'),t('7 ימים','7 days'),t('החודש','This month'),t('משמרות','Shifts')])el(head,'th',h)
  for(const [id,v] of per){
   const r=el(table,'tr')
   el(r,'td',name(id)+(v.open?' ●':''));el(r,'td',hrs(v.today));el(r,'td',hrs(v.week));el(r,'td',hrs(v.month));el(r,'td',String(v.count))
  }
  el(box,'p',t('● = במשמרת עכשיו. השעות מחושבות משעות הפתיחה והסגירה של המשמרות בפועל.','● = on shift now. Hours come from the actual shift start and end times.'),'muted')
 }

 // 4. Time-of-day pricing (manager).
 if(manager){
  const rules=structuredClone(b.timeRules||[])
  const box=panel(root,t('תמחור לפי שעות וימים','Pricing by hours and days')+' · '+rules.length,true)
  el(box,'p',t('תוספת למחיר המשלוח בשעות מסוימות (למשל לילה או שישי בערב). חלה לפי שעון ישראל בזמן האיסוף.','A surcharge on the delivery price at certain hours (e.g. nights or Friday evening). Applies by Israel time at pickup.'),'muted')
  const days=lang==='en'?['Sun','Mon','Tue','Wed','Thu','Fri','Sat']:['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳']
  const hm=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
  const list=el(box,'div')
  const draw=()=>{
   list.replaceChildren()
   rules.forEach((r,i)=>{
    const row=el(list,'article')
    el(row,'b',r.label+' · '+r.days.map(d=>days[d]).join(' ')+' · '+hm(r.from)+'–'+hm(r.to))
    el(row,'p',[r.extra?'+'+money(r.extra):'',r.percent?'+'+r.percent+'%':''].filter(Boolean).join(' '))
    go(row,t('הסרה','Remove'),async()=>{rules.splice(i,1);await act('timePricing',{rules})},'zmBtn')
   })
  }
  draw()
  if(rules.length<8){
   const g=el(box,'div','','grid')
   const label=inp(g,t('שם הכלל','Rule name'),'text',t('לילה','Night'));label.maxLength=40;label.name='trLabel'
   const from=inp(g,t('משעה','From'),'time','22:00');from.name='trFrom'
   const to=inp(g,t('עד שעה','Until'),'time','06:00');to.name='trTo'
   const extra=inp(g,t('תוספת ₪','Surcharge ₪'),'number','5');extra.min='0';extra.step='0.5';extra.name='trExtra'
   const pct=inp(g,t('תוספת %','Surcharge %'),'number','0');pct.min='0';pct.max='100';pct.name='trPercent'
   const dayBox=el(box,'div','','zmTools'),ticks=days.map((d,i)=>{const l=el(dayBox,'label',null,'zmCheck');const c=el(l,'input');c.type='checkbox';c.checked=true;c.value=i;el(l,'span',' '+d);return c})
   const mins=v=>{const [h,m]=v.split(':').map(Number);return h*60+m}
   go(box,t('הוספת כלל','Add rule'),async()=>{
    let f=mins(from.value),u=mins(to.value);if(u===0)u=1440
    rules.push({label:label.value.trim()||'-',days:ticks.filter(c=>c.checked).map(c=>+c.value),from:f,to:u,extra:Math.round(+extra.value*100),percent:+pct.value||0})
    await act('timePricing',{rules})
   })
  }
 }
}
