// Dedicated synthetic company. No real recipients, card processing or external email.
'use strict'
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs')
const {spawn,execFileSync}=require('node:child_process'),path=require('node:path'),os=require('node:os')
const staging=process.argv[2]==='--staging'
const root=path.resolve(__dirname,'..')
const origin=staging?'https://staging-188-191-147-129.sslip.io':'http://127.0.0.1:4398'
const run=crypto.randomBytes(6).toString('hex')
const pass=()=>crypto.randomBytes(22).toString('base64url')+'D7'
function client(){
 let token=''
 return async(action,data={},expected=200)=>{
  const res=await fetch(origin+'/api',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
   headers:{Origin:origin,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify({action,...data})})
  const j=await res.json()
  if(res.status!==expected)throw Error(action+' expected '+expected+' got '+res.status+' '+String(j.error||'').slice(0,60))
  if(j.token)token=j.token
  return j
 }
}
let child
async function browserDispatch(email,password){
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:375,height:812}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(7000)
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
  await page.goto(origin)
  await page.locator('input[name=email]:visible').first().fill(email)
  await page.locator('input[name=password]:visible').first().fill(password)
  const button=a=>page.locator('button[data-action='+a+']').first()
  await button('login').click()
  await button('assign').waitFor()
  for(const a of ['settle','claim','inviteStaff','workload','billing'])assert.equal(await button(a).count(),0)
  for(const a of ['assign','release']){
   const pending=page.waitForResponse(r=>r.url()===origin+'/api'&&r.request().postDataJSON()?.action===a)
   await button(a).click()
   assert.equal((await pending).status(),200)
  }
  await button('assign').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS restricted dispatcher in mobile Chrome, manual assignment and release')
 }finally{await browser.close()}
}
async function main(){
 let account
 if(staging){
  const health=await (await fetch(origin+'/healthz',{redirect:'error'})).json()
  assert(health.ok&&health.mode==='pilot'&&!health.fcm&&!health.apns&&health.apple)
  account=fs.readFileSync(process.argv[3],'utf8')
 }else{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-fleet-'))
  const env={...process.env,PORT:'4398',DAKKA_DATA_DIR:dir,DAKKA_PUBLIC_ORIGIN:origin,DAKKA_SECRETS_DIR:dir}
  account=execFileSync(process.execPath,['local/pilot-admin.cjs','setup','admin@local.test'],{cwd:root,env}).toString()
  child=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:root,env,stdio:['ignore','pipe','ignore']})
  await new Promise((ok,no)=>{
   const timer=setTimeout(()=>no(Error('Startup timeout')),12000)
   child.on('exit',()=>{clearTimeout(timer);no(Error('Isolated startup failed'))})
   child.stdout.on('data',b=>{if(String(b).includes(origin)){clearTimeout(timer);ok()}})
  })
 }
 const [,email,password]=account.match(/Platform admin\s+(\S+@\S+)\s+(\S+)/)
 const admin=client(),fleet=client(),kitchen=client(),rider=client(),buyer=client()
 await admin('login',{email,password})
 const details={company:'QA '+run,kind:'fleet',name:'Synthetic manager',phone:'0500000000',email:'qa-'+run+'@staging.test'}
 await buyer('contactRequest',details)
 const row=(await admin('leadList')).leads.find(x=>x.contact.email===details.email)
 assert(row&&row.state==='new')
 const {code}=await admin('leadUpdate',{id:row.id,revision:row.revision,state:'invited',verified:true,...details})
 await fleet('signupInvite',{name:details.name,email:details.email,code,terms:true,fleetTerms:true,password:pass()})
 assert.equal((await fleet('board')).me.role,'manager')
 for(const [actor,role] of [[kitchen,'business'],[rider,'courier']]){
  const invitation=await fleet('invite',{role})
  await actor('signupInvite',{code:invitation.code,name:role+' '+run,email:role+'-'+run+'@staging.test',terms:true,password:pass()})
 }
 console.log('PASS inquiry, verified contractor invite, own company, restaurant and courier accounts')
 const from=[32.1802,34.8773],to=[32.1905,34.8751],zone='sharon'
 const policy={zone,center:from,radiusM:5000,minOrder:5000,extra:0}
 const {id:zoneId}=await fleet('zonePolicy',policy)
 const limited=client(),outside=client(),zonePassword=pass()
 const other=(await fleet('zonePolicy',{...policy,zone:'other',center:[32.5,34.9]})).id
 await kitchen('invite',{role:'zoneDispatcher',zoneId},403)
 await fleet('invite',{role:'zoneDispatcher',zoneId:'unknown'},403)
 for(const [actor,area] of [[limited,zoneId],[outside,other]]){
  const {code}=await fleet('invite',{role:'zoneDispatcher',zoneId:area})
  await actor('signupInvite',{terms:true,code,name:'Dispatch',email:area+'@staging.test',password:actor===limited?zonePassword:pass()})
 }
 const branch=(await kitchen('branch',{name:'QA branch',zone,address:'Ahuza 100',from,active:true})).id
 const {slug:menu}=await kitchen('saveMenu',{branch,published:true,delivery:true,deliveryFee:1200,minOrder:2000,maxKm:6,items:[{he:'מרק',en:'Soup',station:'Hot',price:3000}]})
 const view=await buyer('viewMenu',{menu})
 const req={menu,terms:true,revision:view.revision,mode:'delivery',to,address:'HaPalmach 8',phone:'0500000000',receipt:crypto.randomUUID(),lines:[{id:view.items[0].id,qty:1}]}
 await buyer('pickupQuote',req,400)
 req.lines[0].qty=2
 const priced=await buyer('pickupQuote',req)
 assert.equal(priced.total,7200)
 const submit=()=>buyer('pickupOrder',{...req,total:priced.total})
 const [a,b]=await Promise.all([submit(),submit()])
 assert.equal(a.number,b.number)
 const tickets=(await kitchen('board')).kitchen
 assert.equal(tickets.length,1)
 const ticket=tickets[0]
 for(const state of ['preparing','ready'])await kitchen('kitchenStep',{id:ticket.id,state})
 await rider('start',{zone,location:from,vehicle:'scooter',radius:15})
 const driver=await rider('board')
 const quote=await kitchen('quote',{channel:'fleet',branch,kitchenTicket:ticket.id,vehicle:'any'})
 if(staging)assert.equal(quote.distanceSource,'road')
 const {id}=await kitchen('confirm',{id:quote.id})
 const board=await limited('board')
 assert.equal(board.dispatchZone.name,zone)
 assert.deepEqual(board.team.map(x=>x.id),[driver.uid])
 assert.deepEqual(board.orders.map(x=>x.id),[id])
 for(const k of ['pay','price','pin','foodCash','notes','phone','receipt','owner'])assert(!(k in board.orders[0]))
 for(const k of ['plan','shifts','adjustments','marketPool','rules'])assert(!(k in board))
 const unrelated=await outside('board')
 assert.deepEqual(unrelated.team,[]);assert.deepEqual(unrelated.orders,[])
 for(const action of ['settle','claim','auto','staffList','chat','proof','zonePolicy'])await limited(action,{id},403)
 await outside('release',{id},400)
 if(board.orders[0].status==='assigned')await limited('release',{id})
 await outside('assign',{id,courier:driver.uid},400)
 if(!staging)await browserDispatch(zoneId+'@staging.test',zonePassword)
 await limited('assign',{id,courier:driver.uid})
 await fleet('zonePolicy',{...policy,id:zoneId,active:false})
 await limited('board',{},400)
 await fleet('zonePolicy',{...policy,id:zoneId})
 const who=(await fleet('staffList')).staff.find(x=>x.zone.id===zoneId)
 await fleet('staffRemove',{id:who.id})
 await limited('board',{},401)
 console.log('PASS zone dispatch visibility, permitted assignment, cross-zone denial, financial privacy, inactive zone and revocation')
 await rider('ack',{id});await rider('pick',{id})
 const order=(await kitchen('board')).orders.find(o=>o.id===id)
 assert.equal(order.foodCash,7200)
 await rider('deliver',{id,pin:order.pin},400)
 await rider('deliver',{id,pin:order.pin,collected:true,cashTip:500})
 assert.equal((await buyer('pickupStatus',{receipt:req.receipt})).state,'delivered')
 await fleet('settle',{id,reference:'SYNTHETIC-'+run})
 const done=(await fleet('board')).orders.find(o=>o.id===id)
 assert.equal(done.cashTip,500)
 assert.equal(done.settled.net,done.pay-7200)
 await rider('end',{shift:driver.me.shift})
 console.log('PASS zone minimum, duplicate checkout, kitchen, dispatch, delivery PIN, merchant cash, separate tip, settlement and shift end')
}
main().catch(e=>{console.error('FAIL',e.message);process.exitCode=1}).finally(()=>child?.kill())
