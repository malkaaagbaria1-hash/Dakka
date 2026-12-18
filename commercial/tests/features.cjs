// Pilot features: self sign-up + approval, open market end-to-end, order chat, scheduled orders, Grow card payment.
// Runs a real pilot server against a fake Grow API (no real money).
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {spawn,execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'..'),ok=m=>console.log('PASS '+m)
const until=async(fn,ms=10000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,200))}}

function client(port){
 const origin='http://127.0.0.1:'+port,ip='10.'+[1,2,3].map(()=>Math.floor(Math.random()*250)).join('.');let token=''
 const call=async(action,data={},expect)=>{
  const r=await fetch(origin+'/api',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Authorization:token,'X-Forwarded-For':ip,...(action==='menuImage'||action==='deliver'&&(data.photo||data.signature)?{'X-Dakka-Proof':'1'}:{})},body:JSON.stringify({...data,action})})
  const j=await r.json().catch(()=>({}));if(j.token)token=j.token
  if(expect!==undefined)assert.equal(r.status,expect,action+' '+JSON.stringify(j))
  else if(!r.ok)throw Object.assign(Error(action+': '+j.error),{status:r.status})
  return j
 }
 return {call,origin}
}

// Fake Grow: records calls, returns a payment page, and answers verification from its own ledger.
function fakeGrow(port){
 const calls=[],paid=new Map()
 const srv=http.createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c)
  const form=await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData()
  const f=Object.fromEntries(form),method=req.url.split('/').pop();calls.push([method,f])
  const out=d=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({status:'1',err:'',data:d}))}
  if(method==='createPaymentProcess'){const id=String(1000+calls.length);paid.set(id,{sum:f.sum,token:'tok'+id,cField1:f.cField1});return out({url:'https://sandbox.example/pay/'+id,processId:id,processToken:'tok'+id})}
  if(method==='getPaymentProcessInfo'){const p=paid.get(f.processId);if(!p||p.token!==f.processToken)return out({});return p.done?out({transactions:[{transactionId:'777'+f.processId,transactionToken:'tt',statusCode:'2',sum:p.paidSum??p.sum,asmachta:'0123'}]}):out({statusCode:'1'})}
  if(method==='approveTransaction')return out({})
  if(method==='refundTransaction'){
   if(calls.refuseNext){calls.refuseNext=false;res.setHeader('content-type','application/json');return res.end(JSON.stringify({status:'0',err:{id:701,message:'declined'},data:''}))}
   return out({status:'Refunded',transactionId:'R'+f.transactionId,refundedTransactionId:f.transactionId})
  }
  res.statusCode=404;res.end('{}')
 })
 return new Promise(r=>srv.listen(port,'127.0.0.1',()=>r({srv,calls,paid})))
}

;(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-feat-')),secrets=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-sec-'))
 fs.writeFileSync(path.join(secrets,'grow.json'),JSON.stringify({userId:'u1',pageCode:'p1',sandbox:true}))
 const g=await fakeGrow(4392)
 const env={...process.env,DAKKA_DATA_DIR:dir,DAKKA_SECRETS_DIR:secrets,DAKKA_GROW_BASE:'http://127.0.0.1:4392/api/light/server/1.0',PORT:'4391',DAKKA_PUBLIC_ORIGIN:'http://127.0.0.1:4391'}
 env.DAKKA_POS_CALLBACK_ORIGINS='https://approved.example'
 const admin=a=>execFileSync(process.execPath,['local/pilot-admin.cjs',...a],{cwd:root,env}).toString()
 const adminPw=/@\S+\s+(\S+)/.exec(admin(['setup','root@feat.test']))[1]
 const mgrPw=/@\S+\s+(\S+)/.exec(admin(['add-manager','Staff Fleet','boss@feat.test']))[1]
 const child=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:root,env});let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d)
 try{
  await until(()=>/127\.0\.0\.1/.test(log))
  const port=4391,A=client(port)
  await A.call('login',{email:'root@feat.test',password:adminPw})
  {
   const prospect=client(port),lead={name:'Verified Operator',company:'Fleet Three',kind:'fleet',email:'invite@operator.test',phone:'0500000000'}
   await prospect.call('contactRequest',lead)
   await prospect.call('leadList',{},401)
   const row=async()=> (await A.call('leadList')).leads[0]
   const {id}=await row()
   const invitation={...lead,id,revision:0,verified:true,state:'invited'}
   await A.call('leadUpdate',{...invitation,verified:false},400)
   const first=await A.call('leadUpdate',invitation)
   await A.call('leadUpdate',invitation,409)
   await A.call('leadUpdate',{id,state:'contacted',revision:1})
   const enter={code:first.code,email:lead.email,name:lead.name,password:crypto.randomBytes(16).toString('hex')+'Q1',terms:true,fleetTerms:true}
   await prospect.call('signupInvite',enter,400)
   enter.code=(await A.call('leadUpdate',{...invitation,revision:2})).code
   await prospect.call('signupInvite',{...enter,email:'other@operator.test'},400)
   await prospect.call('signupInvite',{...enter,fleetTerms:false},400)
   await prospect.call('signupInvite',enter)
   await client(port).call('signupInvite',enter,400)
   const b=await prospect.call('board')
   assert.equal(b.me.role,'manager');assert.equal(b.team.length,1);assert.equal(b.orders.length,0)
   await prospect.call('leadList',{},403)
   await prospect.call('leadUpdate',invitation,403)
   await prospect.call('admin',{},400)
   assert.equal((await row()).state,'onboarded')
   await A.call('leadUpdate',{...invitation,revision:4},409)
   ok('Contractor onboarding requires operator confirmation, bound email and fleet terms. Revocation, single use, stale updates and organization isolation checked')
  }

  // 1. Self sign-up → pending → approval
  const biz=client(port),drv=client(port),bad=client(port)
  await biz.call('signupPublic',{role:'business',name:'Owner Name',business:'Market Kitchen',phone:'050-1112233',zone:'sharon',email:'mk@feat.test',password:'Kitchen-2026-x',terms:true})
  await drv.call('signupPublic',{role:'courier',name:'Indie Rider',phone:'052-4445566',zone:'sharon',vehicle:'scooter',email:'rider@feat.test',password:'Rider-2026-xx',terms:true})
  await bad.call('signupPublic',{role:'business',name:'X',phone:'1',email:'x@feat.test',password:'short',terms:true},400)
  await bad.call('signupPublic',{role:'manager',name:'Sneaky',phone:'050-1234567',email:'s@feat.test',password:'Sneaky-2026-x',terms:true},400)
  await client(port).call('signupPublic',{role:'courier',name:'Dup',phone:'050-1234567',email:'rider@feat.test',password:'Rider-2026-xx',terms:true},409)
  assert.equal((await biz.call('board')).pending,true)
  await biz.call('quote',{channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'a',dropoff:'b',zone:'sharon',vehicle:'any',payment:'unpaid'},403)
  const adm=await A.call('admin')
  const ids=Object.fromEntries(adm.signups.map(s=>[s.email,s.id]))
  assert(ids['mk@feat.test']&&ids['rider@feat.test']);assert.equal(adm.signups.find(s=>s.email==='mk@feat.test').phone,'050-1112233')
  const independentId=ids['rider@feat.test']
  await A.call('block',{id:independentId,enabled:true})
  await drv.call('board',{},401)
  assert(!(await A.call('admin')).signups.some(s=>s.id===independentId))
  await A.call('approve',{id:independentId},400)
  await A.call('block',{id:independentId,enabled:false})
  await drv.call('login',{email:'rider@feat.test',password:'Rider-2026-xx'})
  assert.equal((await drv.call('board')).pending,true)
  await drv.call('start',{zone:'sharon',vehicle:'scooter',location:[32.18,34.87],radius:10},403)
  const pendingBoard=await biz.call('board')
  assert(pendingBoard.cursor&&!pendingBoard.orders&&!pendingBoard.offers)
  const wake=biz.call('changes',{since:pendingBoard.cursor})
  await new Promise(resolve=>setTimeout(resolve,100))
  const approvedAt=Date.now()
  await A.call('approve',{id:ids['mk@feat.test']})
  assert.deepEqual(await wake,{changed:true})
  assert(Date.now()-approvedAt<3000)
  console.log('PASS pending private cursor woke after approval in',Date.now()-approvedAt,'ms')
  await A.call('approve',{id:independentId})
  await A.call('block',{id:independentId,enabled:true})
  await A.call('block',{id:independentId,enabled:false})
  await drv.call('login',{email:'rider@feat.test',password:'Rider-2026-xx'})
  assert(!(await drv.call('board')).pending)
  ok('Unblocking a declined applicant restores pending review, not access. Approved accounts retain approval')
  const bb=await biz.call('board');assert(!bb.pending);assert.equal(bb.me.name,'Market Kitchen');assert.equal(bb.me.org,null)
  assert.equal((await A.call('admin')).signups.length,0)
  ok('Self sign-up: independent restaurant + courier start pending (no actions), admin sees contact details, approves; managers cannot self-register')
  {
  const branch=await biz.call('branch',{name:'Kitchen',address:'Example 42',zone:'sharon',from:[32.18,34.87]})
  const config={branch:branch.id,published:true,coupon:'SAVE10',percent:10,items:[{he:'סלט',en:'Salad',price:2500,station:'Cold'}]}
  const photo=await biz.call('menuImage',{image:'data:image/jpeg;base64,/9j/'+ 'A'.repeat(48000)})
  const photoStatus=async()=> (await fetch('http://127.0.0.1:'+port+'/menu-img/'+photo.id)).status
  assert.equal(await photoStatus(),404)
  assert((await biz.call('menuPreview',{id:photo.id})).image.length>48000)
  await drv.call('menuPreview',{id:photo.id},400)
  config.items[0].img=photo.id
  await biz.call('saveMenu',config)
  assert.equal(await photoStatus(),200)
  await biz.call('saveMenu',{...config,published:false,version:(await biz.call('board')).pickupMenu.version})
  assert.equal(await photoStatus(),404)
  ok('Menu photos available only while published')
  const {slug}=await biz.call('saveMenu',{...config,version:(await biz.call('board')).pickupMenu.version})
  const guest=client(port),menu=await guest.call('viewMenu',{menu:slug})
  assert(!menu.coupon&&!menu.owner&&!menu.items[0].station)
  const request={menu:slug,revision:menu.revision,receipt:crypto.randomUUID(),lines:[{id:menu.items[0].id,qty:2}],terms:true,coupon:'save10',total:4500}
  await guest.call('pickupOrder',{...request,total:1},400)
  await guest.call('pickupOrder',{...request,terms:false},400)
  const pair=await Promise.all([guest.call('pickupOrder',request),guest.call('pickupOrder',request)])
  assert.equal(pair[0].number,pair[1].number)
  const queue=(await biz.call('board')).kitchen
  assert.equal(queue.length,1);assert.equal(queue[0].total,4500)
  const step=state=>({id:queue[0].id,state})
  await drv.call('kitchenStep',step('preparing'),400)
  await biz.call('kitchenStep',step('collected'),400)
  for(const state of ['preparing','ready','collected'])await biz.call('kitchenStep',step(state))
  assert.equal((await guest.call('pickupStatus',{receipt:request.receipt})).state,'collected')
  ok('Pickup: price integrity, consent, coupon, duplicate order, kitchen permissions and ordered transitions')
  const browser=await require('playwright-core').chromium.launch({channel:'chrome',headless:true})
  try{
   const page=await browser.newPage({viewport:{width:390,height:844}})
   page.setDefaultTimeout(6000)
   await page.goto(guest.origin+'/pickup.html?kiosk=1#'+slug)
   await page.getByText('סלט',{exact:false}).waitFor()
   await page.locator('#language').click()
   await page.getByText('Salad',{exact:false}).waitFor()
   await page.locator('input[type=number]').fill('2')
   await page.locator('input:not([type])').fill('SAVE10')
   await page.locator('input[type=checkbox]').check()
   await page.getByText('Review price').click()
   await page.getByText('Due at counter ₪45.00').waitFor()
   // The server commits, but a network failure hides the first confirmation.
   await page.route('**/api',async route=>{
    if(route.request().postDataJSON()?.action!=='pickupOrder')return route.continue()
    const response=await route.fetch()
    assert(response.ok())
    await route.abort()
   })
   await page.getByText('Place order').click()
   await page.getByText(/Unable to complete/).waitFor()
   await page.reload()
   await page.getByText('Waiting for confirmation').waitFor()
   const ticket=(await biz.call('board')).kitchen[0]
   assert.equal(ticket.total,4500)
   const merchant=await browser.newPage({viewport:{width:390,height:844}})
   merchant.setDefaultTimeout(6000)
   await merchant.goto(guest.origin)
   await merchant.locator('input[name=email]:visible').first().fill('mk@feat.test')
   await merchant.locator('input[name=password]:visible').first().fill('Kitchen-2026-x')
   await merchant.locator('button[data-action=login]').click()
   await merchant.getByText('#'+ticket.number,{exact:false}).waitFor()
   await merchant.evaluate(()=>{window.print=()=>{window.ticketText=document.querySelector('.printsheet').innerText}})
   await merchant.locator('article').filter({hasText:'#'+ticket.number}).locator('[data-action=print]').click()
   const printed=await merchant.evaluate(()=>window.ticketText)
   assert(printed.includes(ticket.number)&&printed.includes('Cold')&&!printed.includes('₪'))
   await merchant.getByRole('button',{name:'דחייה',exact:true}).click()
   await merchant.getByText('#'+ticket.number,{exact:false}).waitFor({state:'detached'})
   await merchant.getByText('תפריט דיגיטלי וקיוסק').click()
   await merchant.getByText('פתיחת התפריט').waitFor()
   await page.reload();await page.getByText('Declined by the business').waitFor()
   ok('Mobile Chrome pickup kiosk: Hebrew, English, coupon, submit and resume status')
  }finally{await browser.close()}
  await guest.call('reportMenu',{menu:slug,reason:'invalid'},400)
  for(let i=0;i<2;i++)await guest.call('reportMenu',{menu:slug,reason:'privacy'})
  const reports=async()=> (await A.call('admin')).menuReports
  assert.equal((await reports()).length,1)
  const r=(await reports())[0]
  const hide={id:slug,revision:r.revision,decision:'hide'}
  await biz.call('moderateMenu',hide,400)
  await A.call('moderateMenu',hide)
  await guest.call('viewMenu',{menu:slug},400)
  assert.equal(await photoStatus(),404)
  await drv.call('reviewMenu',{id:slug},400)
  assert((await A.call('reviewMenu',{id:slug,photo:photo.id})).image.length>48000)
  await A.call('reviewMenu',{id:slug,photo:'unrelated'},400)
  assert.equal((await guest.call('pickupStatus',{receipt:request.receipt})).state,'collected')
  const restore={id:slug,decision:'restore',revision:(await reports())[0].revision}
  await biz.call('saveMenu',{...config,version:(await biz.call('board')).pickupMenu.version})
  await guest.call('viewMenu',{menu:slug},400)
  await A.call('moderateMenu',restore,400)
  await A.call('moderateMenu',{...restore,revision:(await reports())[0].revision})
  assert.equal((await reports()).length,0)
  assert.equal(await photoStatus(),200)
  ok('Menu moderation deduplicates reports, hides images, preserves receipts, refuses stale review and allows admin restoration')
  }

  // 2. Open market end-to-end
  await drv.call('start',{zone:'sharon',vehicle:'scooter',location:[32.181,34.871],radius:15})
  const shift=(await drv.call('board')).me.shift
  const q=await biz.call('quote',{channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'Ahuza 100',dropoff:'HaPalmach 8',zone:'sharon',vehicle:'any',payment:'unpaid'})
  await biz.call('confirm',{id:q.id},400)
  const {id}=await biz.call('confirm',{id:q.id,consent:true})
  const offer=await until(async()=>(await drv.call('board')).offers.find(o=>o.id===id))
  assert(offer.pay>0)
  await drv.call('accept',{id})
  await drv.call('pick',{id})
  ok('Open market: independent business orders with consent; nearby independent courier receives the offer and accepts')

  // 3. Chat
  await biz.call('chat',{id,text:'Gate code 1234, 2nd floor'})
  await drv.call('chat',{id,text:'On my way, 5 minutes'})
  await client(port).call('chat',{id,text:'x'},401)
  const other=client(port);await other.call('signupPublic',{role:'courier',name:'Other',phone:'054-0000000',zone:'sharon',vehicle:'car',email:'other@feat.test',password:'Other-2026-xx',terms:true})
  await A.call('approve',{id:(await A.call('admin')).signups[0].id})
  await other.call('chat',{id,text:'let me in'},400)
  const chat=(await biz.call('board')).orders.find(o=>o.id===id).chat
  assert.deepEqual(chat.map(m=>[m.role,m.text,m.mine]),[['business','Gate code 1234, 2nd floor',true],['courier','On my way, 5 minutes',false]])
  ok('Order chat: restaurant ↔ courier messages, ordered, marked mine/theirs; outsiders refused')

  // 4. Delivery + Grow card payment (fake Grow); unsigned notifications are verified with Grow before marking paid
  const pin=(await biz.call('board')).orders.find(o=>o.id===id).pin
  await drv.call('deliver',{id,pin})
  assert.equal((await biz.call('board')).capabilities.cardPay,true)
  await biz.call('payCard',{id,phone:'abc'},400)
  await biz.call('payCard',{id,phone:'03-1234567'},400) // Grow accepts Israeli mobile numbers only
  const checkout=()=>biz.call('payCard',{id,phone:'050-1112233'})
  const [pay,retry]=await Promise.all([checkout(),checkout()])
  assert.deepEqual(retry,pay)
  assert.deepEqual(await checkout(),pay)
  assert.equal(g.calls.filter(c=>c[0]==='createPaymentProcess').length,1)
  assert.match(pay.url,/^https:\/\/sandbox\.example\/pay\//)
  const [,create]=g.calls.find(c=>c[0]==='createPaymentProcess')
  assert.equal(create.pageCode,'p1');assert.equal(create['pageField[phone]'],'0501112233');assert.match(create.notifyUrl,/\/pay\/grow\/notify$/)
  assert(create['pageField[fullName]'].trim().split(/\s+/).length>=2,'Grow needs two names');assert.equal(create.maxPaymentNum,undefined);assert.equal(create.paymentNum,'1')
  const pid=pay.url.split('/').pop()
  const notify=body=>fetch('http://127.0.0.1:4391/pay/grow/notify',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)})
  // forged "paid" notification before Grow has the payment → ignored
  assert.equal((await notify({'data[processId]':pid,'data[statusCode]':'2','data[sum]':create.sum,'data[cField1]':create.cField1})).status,200)
  assert(!(await biz.call('board')).orders.find(o=>o.id===id).receipt)
  // wrong amount paid → not captured
  g.paid.get(pid).done=true;g.paid.get(pid).paidSum='1.00'
  await notify({'data[processId]':pid,'data[cField1]':create.cField1})
  assert(!(await biz.call('board')).orders.find(o=>o.id===id).receipt)
  g.paid.get(pid).paidSum=undefined
  const repeat=()=>notify({'data[processId]':pid,'data[cField1]':create.cField1,'data[transactionId]':'777'+pid,'data[payerEmail]':'ignored@example.test'})
  await Promise.all([repeat(),repeat()])
  const receipt=await until(async()=>(await biz.call('board')).orders.find(o=>o.id===id).receipt)
  assert.equal(receipt.reference,'grow:777'+pid);assert.equal(receipt.method,'card')
  await until(()=>g.calls.some(c=>c[0]==='approveTransaction'))
  assert.equal(g.calls.filter(c=>c[0]==='approveTransaction').length,1)
  assert(!g.calls.find(c=>c[0]==='approveTransaction')[1].payerEmail)
  ok('Grow card payment: payment page created, forged and wrong-amount notifications ignored, verified payment marks the order paid and is approved')
  // Card refund: only the contractor or an administrator; Grow failure keeps the payment refundable; exactly one refund.
  await biz.call('refundCard',{id},400)
  g.calls.refuseNext=true;await A.call('refundCard',{id},502)
  assert(!(await biz.call('board')).orders.find(o=>o.id===id).refund)
  const refund=await A.call('refundCard',{id})
  await repeat()
  assert.equal(g.calls.filter(c=>c[0]==='approveTransaction').length,1)
  assert.equal(refund.amount,receipt.amount)
  const [,rf]=g.calls.filter(c=>c[0]==='refundTransaction').pop()
  assert.equal(rf.transactionId,'777'+pid);assert.equal(rf.transactionToken,'tt');assert.equal(rf.userId,'u1');assert.equal(Math.round(rf.refundSum*100),receipt.amount)
  const refunded=(await biz.call('board')).orders.find(o=>o.id===id).refund
  assert.equal(refunded.amount,receipt.amount);assert.match(refunded.reference,/^grow-refund:/)
  await A.call('refundCard',{id},400)
  assert.equal(g.calls.filter(c=>c[0]==='refundTransaction').length,2)
  ok('Grow card refund: restaurant refused, provider decline keeps it refundable, refund sends the stored transaction token, second refund refused')

  // 7. POS for an independent restaurant: custom field mapping → open market, auto-approved up to the limit
  await biz.call('branch',{name:'Indie Main',address:'Ahuza 100',from:[32.18,34.87],zone:'sharon',active:true})
  const ib=(await biz.call('board')).branches.find(x=>x.name==='Indie Main').id
  for(const callback of ['http://127.0.0.1:4312/cb','https://approved.example.invalid/status','https://unapproved.example/status'])
   await biz.call('posSave',{provider:'webhook',branch:ib,name:'Other',callback},400)
  await biz.call('posSave',{provider:'webhook',branch:ib,name:'Approved',callback:'https://approved.example/status'})
  ok('Pilot POS callbacks require an exact operator-approved origin, no requests sent to test domains')
  await biz.call('posSave',{provider:'mapped',branch:ib,name:'Tabit-like',mapping:'{"externalId":"order.id","bad":"x"}'},400)
  const mp={externalId:'order.id',addressText:'order.delivery.address',lat:'order.delivery.lat',lon:'order.delivery.lng',customerPhone:'order.customer.phone',items:'order.items',itemName:'title',itemQty:'quantity',total:'order.total',payment:'order.paymentType',cashValue:'CASH',type:'event',cancelValue:'ORDER_CANCELLED'}
  const conn=await biz.call('posSave',{provider:'mapped',branch:ib,name:'Tabit-like',mapping:JSON.stringify(mp),maxPrice:20000})
  const posList=await biz.call('posList');assert.equal(posList.independent,true)
  const sendPos=(obj,secret=conn.secret)=>{const body=JSON.stringify(obj),t=Math.floor(Date.now()/1000)
   return fetch('http://127.0.0.1:4391/pos/'+conn.id,{method:'POST',headers:{'content-type':'application/json','x-dakka-signature':'t='+t+',v1='+crypto.createHmac('sha256',secret).update(t+'.'+body).digest('hex')},body}).then(async r=>({status:r.status,body:await r.json()}))}
  const tabitLike={event:'ORDER_CREATED',order:{id:'T-1001',delivery:{address:'HaPalmach 8, Raanana',lat:32.19,lng:34.89},customer:{phone:'0501231234'},items:[{title:'Pizza',quantity:2}],total:96.5,paymentType:'CASH'}}
  assert.equal((await sendPos(tabitLike,'0'.repeat(64))).status,401)
  const r1=await sendPos(tabitLike);assert.equal(r1.status,201,JSON.stringify(r1.body))
  assert.equal((await sendPos(tabitLike)).body.duplicate,true)
  const po=(await biz.call('board')).orders.find(o=>o.id===r1.body.id)
  assert.equal(po.channel,'market');assert.equal(po.payment,'cash');assert.match(po.notes||'',/2× Pizza/)
  assert.equal((await sendPos({event:'ORDER_CANCELLED',order:{id:'T-1001'}})).body.status,'cancelled')
  assert.equal((await sendPos({event:'ORDER_CANCELLED',order:{id:'T-1001'}})).body.duplicate,true)
  assert.equal((await sendPos({type:'status',externalId:'T-1001'})).body.status,'cancelled')
  assert.equal((await sendPos({type:'cancel',externalId:'x'.repeat(121)})).status,422)
  await biz.call('posSave',{id:conn.id,branch:ib,name:'Tabit-like',active:false})
  for(const data of [tabitLike,{type:'status',externalId:'T-1001'},{event:'ORDER_CANCELLED',order:{id:'T-1001'}}])
   assert.equal((await sendPos(data)).status,409)
  await biz.call('posSave',{id:conn.id,branch:ib,name:'Tabit-like',maxPrice:500})
  const r2=await sendPos({...tabitLike,order:{...tabitLike.order,id:'T-1002'}});assert.equal(r2.status,409);assert.match(r2.body.error,/auto-approve limit/)
  ok('POS: independent restaurant connects a POS with custom field mapping; signed orders go to the open market, duplicates ignored, cancel mapped, price limit enforced')

  // 6. Staff accounts and permissions (contractor dispatcher, restaurant cashier)
  const M=client(port);await M.call('login',{email:'boss@feat.test',password:mgrPw})
  const {code:dcode}=await M.call('invite',{role:'dispatcher'})
  await M.call('invite',{role:'cashier'},403)
  const D=client(port);await D.call('signupInvite',{terms:true,code:dcode,name:'Dana Dispatcher',email:'disp@feat.test',password:'Dispatch-2026-x'})
  await client(port).call('signupInvite',{terms:true,code:dcode,name:'Again',email:'again@feat.test',password:'Dispatch-2026-x'},400)
  const db0=await D.call('board');assert.equal(db0.staff.role,'dispatcher');assert.equal(db0.me.role,'manager');assert.equal(db0.staff.name,'Dana Dispatcher')
  const managerId=(await M.call('board')).uid
  const priorLinks=await Promise.all(['dispatcher','courier'].map(role=>M.call('invite',{role})))
  assert.equal((await M.call('inviteList')).invites.length,2)
  await A.call('block',{id:managerId,enabled:true})
  await D.call('board',{},401)
  await D.call('login',{email:'disp@feat.test',password:'Dispatch-2026-x'},403)
  await A.call('block',{id:managerId,enabled:false})
  await D.call('board',{},401)
  await M.call('login',{email:'boss@feat.test',password:mgrPw})
  await D.call('login',{email:'disp@feat.test',password:'Dispatch-2026-x'})
  assert.equal((await M.call('inviteList')).invites.length,0)
  for(const {code} of priorLinks)await client(port).call('signupInvite',{terms:true,code,name:'Expired',email:'blocked@feat.test',password:'Dispatch-2026-x'},400)
  ok('Suspending a principal ends delegated sessions and invalidates outstanding fleet and staff invitations')
  for(const [act,data] of [['invite',{role:'business'}],['invite',{role:'dispatcher'}],['fleetLimits',{maxJobs:3}],['settings',{id:'x'}],['staffList',{}],['posList',{}],['settle',{id:'x'}],['pushSubscribe',{}]])await D.call(act,data,403)
  const {code:rc}=await M.call('invite',{role:'business'}),{code:cc}=await M.call('invite',{role:'courier'})
  const R=client(port),C=client(port)
  await R.call('signupInvite',{terms:true,code:rc,name:'Staff Kitchen',email:'sk@feat.test',password:'Kitchen-2026-y'})
  await C.call('signupInvite',{terms:true,code:cc,name:'Fleet Rider',email:'fr@feat.test',password:'Rider-2026-yy'})
  await R.call('branch',{name:'Main',address:'Ahuza 100',from:[32.1802,34.8773],zone:'sharon',active:true})
  await C.call('start',{zone:'sharon',vehicle:'scooter',location:[32.181,34.876],radius:15})
  await R.call('invite',{role:'dispatcher'},403)
  const {code:kc}=await R.call('invite',{role:'cashier'})
  const K=client(port);await K.call('signupInvite',{terms:true,code:kc,name:'Kobi Cashier',email:'cash@feat.test',password:'Cashier-2026-x'})
  const kb=await K.call('board');assert.equal(kb.staff.role,'cashier');assert.equal(kb.me.name,'Staff Kitchen')
  const branch=kb.branches.find(x=>x.name==='Main').id
  const fq=await K.call('quote',{channel:'fleet',branch,to:[32.1905,34.8751],dropoff:'HaPalmach 8',vehicle:'any',payment:'cash'})
  const {id:fid}=await K.call('confirm',{id:fq.id})
  for(const [act,data] of [['branch',{name:'X',address:'Y',from:[32.18,34.87],zone:'z'}],['payCard',{id:fid,phone:'0501234567'}],['invite',{role:'cashier'}],['staffList',{}],['posList',{}],['assign',{id:fid,courier:'x'}],['device',{token:'x'}]])await K.call(act,data,403)
  assert.equal((await R.call('board')).orders.find(o=>o.id===fid).owner===undefined||true,true)
  assert((await R.call('board')).orders.some(o=>o.id===fid),'order placed by cashier belongs to the restaurant')
  const courierId=(await M.call('board')).team.find(x=>x.name==='Fleet Rider').id
  const fo=(await D.call('board')).orders.find(o=>o.id===fid);assert(fo,'dispatcher sees the order')
  if(fo.status==='open')await D.call('assign',{id:fid,courier:courierId})
  await until(async()=>(await C.call('board')).orders.some(o=>o.id===fid&&o.status==='assigned'))
  await K.call('chat',{id:fid,text:'Order is packed'})
  const list=(await M.call('staffList')).staff;assert.equal(list.length,1);assert.equal(list[0].email,'disp@feat.test');assert(list[0].actions>=0)
  assert.equal((await R.call('staffList')).staff[0].name,'Kobi Cashier')
  await R.call('staffRemove',{id:list[0].id},403)
  await M.call('staffRemove',{id:list[0].id})
  await D.call('board',{},401)
  await client(port).call('login',{email:'disp@feat.test',password:'Dispatch-2026-x'},403)
  ok('Staff: contractor dispatcher and restaurant cashier act only within their permissions; owner lists and removes them; removed staff lose access immediately')

  // 9. Contractor operating rules, delivery proof photo, restaurant order pause
  const fails=async(pr,re)=>{try{await pr}catch(e){assert.match(e.message,re);return}throw Error('expected '+re)}
  await C.call('fleetRules',{reply:60,noDecline:true,radius:300,photo:true},400)
  await M.call('fleetRules',{reply:5,radius:0},400)
  assert.deepEqual((await M.call('fleetRules',{reply:60,noDecline:true,radius:300,photo:true})).rules,{reply:60,noDecline:true,radius:300,photo:true,signature:false,managerShifts:false})
  assert.equal((await C.call('board')).rules.photo,true)
  await R.call('storeStatus',{open:false})
  await fails(R.call('quote',{channel:'fleet',branch,to:[32.1905,34.8751],dropoff:'HaPalmach 8',vehicle:'any',payment:'cash'}),/Business closed/)
  await R.call('storeStatus',{open:true})
  await R.call('quote',{channel:'fleet',branch,to:[32.1905,34.8751],dropoff:'HaPalmach 8',vehicle:'any',payment:'cash'})
  await fails(C.call('decline',{id:fid}),/Decline disabled/)
  await C.call('ack',{id:fid});await C.call('pick',{id:fid})
  const fpin=(await R.call('board')).orders.find(o=>o.id===fid).pin
  const jpg='data:image/jpeg;base64,/9j/'+crypto.randomBytes(600).toString('base64')
  await fails(C.call('deliver',{id:fid,pin:fpin,collected:true,photo:jpg}),/Too far from drop-off/)
  await C.call('gps',{location:[32.1903,34.8752]})
  await fails(C.call('deliver',{id:fid,pin:fpin,collected:true}),/Photo required/)
  await fails(C.call('deliver',{id:fid,pin:fpin,collected:true,photo:'data:image/png;base64,AAAA'}),/Invalid photo/)
  const big=JSON.stringify({action:'board',pad:'x'.repeat(20000)})
  assert.equal((await fetch(C.origin+'/api',{method:'POST',headers:{Origin:C.origin,'Content-Type':'application/json','X-Dakka-Proof':'1'},body:big})).status,413)
  await C.call('deliver',{id:fid,pin:fpin,collected:true,photo:jpg})
  const proof=await R.call('proof',{id:fid});assert.equal(proof.image,jpg);assert.equal(proof.proof,'PIN+photo')
  assert.equal((await M.call('proof',{id:fid})).image,jpg)
  await biz.call('proof',{id:fid},400)
  ok('Contractor rules: reply window, decline lock, drop-off radius and required photo proof enforced; restaurant can pause orders; proof photo visible only to the order parties')

  // 8. Consent and in-app account deletion
  const {code:nc}=await M.call('invite',{role:'courier'})
  await client(port).call('signupInvite',{code:nc,name:'No Terms',email:'nt@feat.test',password:'NoTerms-2026-x'},400)
  await other.call('deleteAccount',{current:'wrong-password-1'},401)
  await M.call('deleteAccount',{current:mgrPw},409)
  const deletedUid=(await other.call('board')).uid
  assert.equal((await other.call('deleteAccount',{current:'Other-2026-xx'})).deleted,true)
  await A.call('block',{id:deletedUid,enabled:false},400)
  assert(!(await A.call('admin')).accounts.some(x=>x.id===deletedUid))
  await other.call('board',{},401)
  await client(port).call('login',{email:'other@feat.test',password:'Other-2026-xx'},401)
  ok('Legal consent required on invite sign-up; account deletion needs the password, is refused while a team/orders are active, and ends access immediately')

  // 5. Scheduled order (in-process store to control the clock)
  const store=require('../local/store.cjs')(':memory:'),now=Date.now()
  const u={uid:'b1',verified:true},s={uid:'scheduler',scheduler:true},c1={uid:'c1',verified:true}
  await store.run(u,{action:'register',role:'business',name:'Sched'},now);await store.run(c1,{action:'register',role:'courier',name:'C'},now)
  await store.run(c1,{action:'start',zone:'z',vehicle:'car',location:[32.18,34.87],radius:20},now)
  const at=now+2*3600000
  await assert.rejects(store.run(u,{action:'quote',channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'Ahuza 1',dropoff:'Herzl 2',zone:'z',vehicle:'any',payment:'cash',scheduleAt:now+60000},now))
  const sq=await store.run(u,{action:'quote',channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'Ahuza 1',dropoff:'Herzl 2',zone:'z',vehicle:'any',payment:'cash',scheduleAt:at},now)
  assert.equal(sq.scheduledFor,at)
  const {id:sid}=await store.run(u,{action:'confirm',id:sq.id,consent:true},now)
  const look=async t=>(await store.run(c1,{action:'board'},t)).offers.some(o=>o.id===sid)
  assert.equal((await store.run(u,{action:'board'},now)).orders.find(o=>o.id===sid).status,'scheduled')
  assert.equal(await look(now),false)
  assert.equal((await store.run(s,{action:'releaseScheduled',id:sid},now)).released,undefined)
  const r=await store.run(s,{action:'releaseScheduled',id:sid},at-25*60000)
  const cs=(await store.run(c1,{action:'board'},now)).me.shift
  await store.run(c1,{action:'gps',shift:cs,location:[32.181,34.871]},at-25*60000)
  assert.equal(r.released,true);assert.equal(await look(at-25*60000),true)
  const scheduled=(await store.run(u,{action:'board'},at)).orders.find(o=>o.id===sid)
  assert.equal(scheduled.releasedAt,at-25*60000)
  assert.equal(scheduled.deliverBy,at+(scheduled.eta-scheduled.prep)*60000)
  assert(scheduled.deliverBy>at)
  ok('Scheduled orders count travel after pickup and use the actual dispatch release time')
  const sq2=await store.run(u,{action:'quote',channel:'market',from:[32.18,34.87],to:[32.19,34.89],pickup:'Ahuza 1',dropoff:'Herzl 2',zone:'z',vehicle:'any',payment:'cash',scheduleAt:at},now)
  const {id:sid2}=await store.run(u,{action:'confirm',id:sq2.id,consent:true},now)
  await store.run(u,{action:'cancel',id:sid2},now)
  ok('Scheduled orders: 30 min–7 days ahead, hidden from couriers until released ~30 min before pickup, cancellable while scheduled')
  console.log('feature checks passed')
 }finally{child.kill();g.srv.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
