// Keep only the current tab's drafts in memory, scoped by account.
const shopDrafts=new Map()
export function shop(parent,b,lang,act){
 const role=b.me?.role
 if(!b.shop||!['business','customer'].includes(role))return
 const merchant=role==='business'
 const locale={ar:0,he:1,en:2}[lang]??0
 const tr=(...labels)=>labels[locale]
 const {items,requests}=b.shop
 const amount=n=>'₪'+(n/100).toFixed(2)
 const menu=new Map(items.map(item=>[item.id,item]))
 const key=role+':'+(b.uid||b.me.id||b.me.name)
 if(!shopDrafts.has(key))shopDrafts.set(key,{lines:new Map(),address:'',open:false,busy:false})
 const state=shopDrafts.get(key)
 const add=(p,tag,cls,text)=>{
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text!==undefined)node.textContent=text
  p.append(node)
  return node
 }
 const action=(p,id,label,fn,cls='')=>{
  const btn=add(p,'button',cls,label)
  btn.type='button'
  btn.dataset.action=id
  btn.onclick=fn
  return btn
 }
 const panel=add(parent,'details','shopBox')
 panel.open=state.open
 panel.addEventListener('toggle',()=>{if(panel.isConnected)state.open=panel.open})
 const waiting=requests.filter(x=>x.status==='waiting').length
 const title=merchant?tr('طلبات المطعم','הזמנות מהמסעדה','Restaurant orders'):tr('اطلب من المطعم','הזמנה מהמסעדה','Order from the restaurant')
 const summary=add(panel,'summary','',title)
 const pending=tr('بانتظار المطعم','ממתין למסעדה','Awaiting restaurant')
 if(merchant||waiting)add(summary,'span','shopCount',pending+' · '+waiting)
 add(panel,'p','shopNote',tr(
  'عرض تجريبي دون دفع حقيقي. حساب الطعام لدى المطعم. يدفع الزبون للشليح نقدًا عند الاستلام رسوم التوصيل فقط. تُستخدم نقاط استلام وتسليم افتراضية للمسار.',
  'הדגמה ללא חיוב בפועל. משלמים על האוכל במסעדה. במסירה משלמים לשליח במזומן רק על המשלוח. המסלול מבוסס על נקודות איסוף ומסירה לדוגמה.',
  'Demo only. No real payment. Food is paid at the restaurant. Only the delivery fee is paid in cash to the courier on arrival. The route uses preset pickup and drop-off points.'))
 const form=add(panel,'fieldset','shopForm')
 const note=add(panel,'div','shopMessage')
 note.setAttribute('role','status')
 let sync=()=>{}
 async function submit(name,data){
  if(state.busy)return
  state.busy=true
  state.open=true
  note.textContent=''
  form.disabled=true
  try{
   await act(name,data)
   if(name==='sendCart'){
    // act() may have already rebuilt the form using the same draft rows.
    for(const line of state.lines.values()){line.qty=0;line.extra=false}
    state.address=''
   }
  }catch{
   state.display.note.textContent=tr('تعذّر تنفيذ الطلب. حدّث الصفحة وتحقّق من السجل قبل المحاولة مجددًا.','הפעולה נכשלה. יש לרענן ולבדוק את ההזמנות לפני ניסיון נוסף.','Action failed. Refresh and check the order history before retrying.')
  }finally{
   state.busy=false
   state.display.form.disabled=false
   state.display.sync()
  }
 }
 const totalLabel=tr('مجموع الطعام','סה״כ אוכל','Food total')
 if(!merchant){
  const grid=add(form,'div','shopMenu')
  const rows=items.map(item=>{
   const card=add(grid,'div','shopItem')
   const heading=add(card,'div','shopPair')
   const name=item.names[locale]
   add(heading,'b','',name)
   add(heading,'b','shopPrice',amount(item.price))
   const line=state.lines.get(item.id)||{id:item.id,qty:0,extra:false}
   state.lines.set(item.id,line)
   const choice=add(card,'label','shopAddon')
   const extra=add(choice,'input')
   extra.type='checkbox'
   extra.name='shopExtra-'+item.id
   extra.onchange=()=>{line.extra=extra.checked;sync()}
   add(choice,'span','',item.addon[locale]+' (+'+amount(item.extra)+')')
   const step=add(card,'div','shopStep')
   step.dir='ltr'
   const less=action(step,'shopMinus-'+item.id,'−',()=>{if(line.qty)line.qty--;sync()})
   less.setAttribute('aria-label',tr('تقليل','הפחתה','Remove')+' · '+name)
   const count=add(step,'output')
   const more=action(step,'shopPlus-'+item.id,'+',()=>{line.qty++;sync()})
   more.setAttribute('aria-label',tr('إضافة','הוספה','Add')+' · '+name)
   return {item,line,card,extra,count,less,more}
  })
  const label=add(form,'label','shopAddress',tr('عنوان التوصيل','כתובת למשלוח','Delivery address'))
  const address=add(label,'input')
  address.name='shopDeliveryAddress'
  address.autocomplete='off'
  address.maxLength=180
  address.placeholder=tr('الشارع، رقم البيت، المدينة','רחוב, מספר בית, עיר','Street, number, city')
  address.oninput=()=>{state.address=address.value;sync()}
  const bar=add(form,'div','shopPair')
  const sum=add(bar,'b','shopPrice')
  sum.setAttribute('aria-live','polite')
  const send=action(bar,'sendCart',tr('إرسال الطلب للمطعم','שליחה למסעדה','Send to restaurant'),()=>{
   const lines=rows.filter(r=>r.line.qty>0).map(r=>({...r.line}))
   if(lines.length&&state.address.trim())submit('sendCart',{lines,address:state.address.trim()})
  })
  sync=()=>{
   let total=0
   for(const {item,line,card,extra,count,less,more} of rows){
    total+=line.qty*(item.price+(line.extra?item.extra:0))
    card.classList.toggle('chosen',line.qty>0)
    extra.checked=line.extra
    count.textContent=line.qty
    less.disabled=!line.qty
    more.disabled=line.qty>=9
   }
   if(address.value!==state.address)address.value=state.address
   sum.textContent=totalLabel+' · '+amount(total)
   send.disabled=!total||!state.address.trim()
  }
  sync()
 }
 form.disabled=state.busy
 state.display={form,note,sync}
 const history=merchant?form:panel
 if(!merchant&&requests.length)add(history,'h3','',tr('طلباتي من المطعم','ההזמנות שלי','My restaurant orders'))
 if(merchant&&!requests.length)add(history,'p','',tr('لا توجد طلبات من الزبائن بعد.','אין עדיין הזמנות מלקוחות.','No customer orders yet.'))
 const statuses={waiting:pending,accepted:tr('مقبول · تم إنشاء التوصيل','אושר · המשלוח נוצר','Accepted · delivery created'),rejected:tr('رفض المطعم الطلب','המסעדה דחתה את ההזמנה','Declined by restaurant')}
 for(const r of [...requests].sort((a,z)=>Number(z.status==='waiting')-Number(a.status==='waiting')||z.created-a.created)){
  const card=add(history,'article','shopRequest')
  const head=add(card,'div','shopPair')
  add(head,'b','',statuses[r.status])
  add(head,'small','',new Date(r.created).toLocaleString(lang,{timeZone:'Asia/Jerusalem',dateStyle:'short',timeStyle:'short'}))
  const list=add(card,'ul')
  for(const line of r.lines){
   const item=menu.get(line.id)
   add(list,'li','',line.qty+' × '+(item?.names[locale]||line.id)+(line.extra&&item?' · '+item.addon[locale]:''))
  }
  add(card,'p','',r.address)
  add(card,'b','shopPrice',totalLabel+' · '+amount(r.total))
  if(r.order)add(card,'small','',tr('التوصيل','משלוח','Delivery')+' #'+String(r.order).slice(0,8))
  if(merchant&&r.status==='waiting'){
   const controls=add(card,'div','shopControls')
   action(controls,'acceptCart-'+r.id,tr('قبول وإنشاء توصيل','אישור ויצירת משלוח','Accept and create delivery'),()=>submit('acceptCart',{id:r.id}))
   action(controls,'rejectCart-'+r.id,tr('رفض الطلب','דחיית ההזמנה','Decline order'),()=>submit('rejectCart',{id:r.id}),'shopDecline')
  }
 }
 return panel
}
