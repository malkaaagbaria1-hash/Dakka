'use strict'
require('node:fs').mkdirSync('evidence',{recursive:true})
const {chromium}=require('playwright-core')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const path=require('node:path'),assert=require('node:assert/strict')
const host='127.0.0.1',port='4193',origin='http://'+host+':'+port
const action=(p,key)=>p.locator('[data-action="'+key+'"]').first().click()
const wait=(p,s)=>p.locator(s).first().waitFor()
const timings=[],errors=[]
async function check(p,stage){
 const [page,width]=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
 if(page>width+1)errors.push(stage+' overflows: '+page+' > '+width)
}
async function login(browser,key,width){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'})
 await ctx.route('**/*',route=>{
  if(new URL(route.request().url()).origin===origin)return route.continue()
  errors.push('External request from '+key)
  return route.abort()
 })
 const p=await ctx.newPage()
 p.setDefaultTimeout(9000)
 p.on('pageerror',e=>errors.push(key+' '+e.message))
 await p.goto(origin)
 await wait(p,'.quick')
 assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--lime').trim()),'#a3ff12')
 if(key==='manager'){
  await p.setViewportSize({width:1440,height:1000})
  await p.screenshot({path:path.resolve(__dirname,'../evidence/desktop-home.png'),fullPage:true})
  await p.setViewportSize({width,height:844})
 }
 await check(p,key+' login')
 await action(p,key);await wait(p,'.stats')
 await check(p,key+' board')
 return p
}
async function order(sender,driver,manager,recipient){
 const market=!manager,channel=market?'market':'fleet'
 await action(sender,'quote')
 if(market)await sender.locator('[name=consent]').check()
 const start=performance.now()
 await action(sender,'confirm')
 const pin=await sender.locator('code').first().innerText()
 assert.match(pin,/^\d{6}$/)
 const accept=market?'accept':'ack'
 await wait(driver,'[data-action='+accept+']')
 if(manager)await wait(manager,'[data-status=assigned]')
 const offerMs=Math.round(performance.now()-start)
 assert.equal(await driver.locator('code').count(),0)
 if(recipient){
  await wait(recipient,'[data-receiving=assigned] .recipientPin')
  assert.equal(await recipient.locator('.recipientPin').first().innerText(),pin)
  await check(recipient,'recipient assigned')
 }
 await action(driver,accept);await action(driver,'pick')
 await wait(sender,'[data-status=picked]')
 const marker='[data-status=picked] .routeSketchPulse'
 if(recipient)await wait(recipient,'[data-receiving=picked] .routeSketchPulse')
 await wait(sender,marker)
 const initial=await sender.locator(marker).first().evaluate(n=>n.parentNode.getAttribute('transform'))
 await sender.waitForFunction(({selector,initial})=>{
  const pos=document.querySelector(selector)?.parentNode.getAttribute('transform')
  return !!pos&&pos!==initial
 },{selector:marker,initial})
 await check(sender,channel+' moving courier')
 if(manager){
  await action(manager,'projector')
  await wait(manager,'dialog.projector .fmJob')
  assert(!(await manager.locator('dialog.projector').innerText()).includes(pin))
  await manager.keyboard.press('Escape')
  await manager.waitForFunction(({selector,initial})=>{
   const pos=document.querySelector(selector)?.parentNode.getAttribute('transform')
   return !!pos&&pos!==initial
  },{selector:marker,initial})
  await manager.setViewportSize({width:1366,height:1400})
  await action(manager,'refresh')
  await wait(manager,marker)
  await manager.locator('[data-status=picked]').first().evaluate(el=>el.scrollIntoView({block:'center'}))
  await manager.locator('[data-status=picked]').first().screenshot({path:path.resolve(__dirname,'../evidence/desktop-order.png')})
  await manager.setViewportSize({width:390,height:844})
 }
 await driver.locator('[name=pin]').first().fill(pin)
 await driver.locator('[name=collected]').first().check()
 await check(driver,channel+' picked')
 const finish=performance.now()
 await action(driver,'deliver')
 const recipients=manager?[manager,driver,sender]:[driver,sender]
 await Promise.all(recipients.map(p=>wait(p,'[data-status=delivered]')))
 const deliveredMs=Math.round(performance.now()-finish)
 assert.equal(await sender.locator('.routeSketchPulse').count(),0)
 if(recipient){
  await recipient.locator('[data-receiving=delivered]').waitFor({state:'attached'})
  assert.equal(await recipient.locator('.recipientPin,.routeSketchPulse').count(),0)
 }
 timings.push({channel,offerMs,deliveredMs})
 await Promise.all(recipients.map(p=>check(p,channel+' delivered')))
}
async function settle(page,reference){
 const card=page.locator('article').filter({has:page.locator('[data-action=settle]')}).first()
 await card.locator('[name=reference]').fill(reference)
 await card.locator('[data-action=settle]').click()
 await page.locator('[data-action=settle]').waitFor({state:'detached'})
}
async function main(){
 const server=spawn(process.execPath,['local/server.cjs'],{cwd:path.resolve(__dirname,'..'),
  env:{...process.env,PORT:port,BIND:host},stdio:['ignore','pipe','inherit']})
 let browser
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Server startup timed out')),10000)
   server.once('error',reject)
   server.once('close',()=>{clearTimeout(timer);reject(Error('Server exited before listening'))})
   server.stdout.on('data',chunk=>{if(chunk.toString().includes(port)){clearTimeout(timer);resolve()}})
  })
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']})
  const [manager,business,driver,customer,independent,admin]=await Promise.all(
   ['manager','business','Driver • Fleet','customer','Driver • Market','admin'].map((key,i)=>login(browser,key,[390,360,375,390,412,360][i])))
  await order(business,driver,manager,customer)
  await settle(manager,'FLEET-101')
  await manager.getByText('FLEET-101',{exact:false}).first().waitFor()
  await order(customer,independent)
  assert.equal(await manager.locator('[data-status=delivered]').count(),1)
  await action(admin,'admin')
  await wait(admin,'[data-action=back]')
  await check(admin,'Super Admin')
  await settle(admin,'MARKET-201')
  await wait(admin,'[data-action=back]')
  await customer.locator('.shopBox summary').click()
  await action(customer,'shopPlus-pita');await action(customer,'shopPlus-pita');await action(customer,'shopMinus-pita')
  await customer.locator('[name=shopExtra-pita]').check()
  await customer.locator('[name=shopDeliveryAddress]').fill('Test 17')
  await action(customer,'sendCart')
  await customer.locator('.shopRequest').first().waitFor()
  assert.equal(await customer.locator('[name=shopDeliveryAddress]').inputValue(),'')
  await business.locator('.shopBox summary').click()
  await business.locator('[data-action^=acceptCart-]').first().click()
  await wait(customer,'[data-receiving=assigned] .recipientPin')
  await wait(driver,'[data-action=ack]')
  await wait(manager,'[data-status=assigned]')
  await check(customer,'menu receipt')
  await check(business,'merchant response')
  for(const lang of ['en','he']){
   await manager.locator('#lang').selectOption(lang)
   await wait(manager,'html[lang="'+lang+'"] [data-status=delivered]')
   assert.equal(await manager.locator('html').getAttribute('dir'),lang==='en'?'ltr':'rtl')
   await check(manager,lang+' manager')
  }
  console.log(timings)
  assert.deepEqual(errors,[])
  for(const t of timings)assert(t.offerMs<3500&&t.deliveredMs<3500,'Slow update in '+t.channel)
  console.log('PASS six isolated mobile sessions, two live deliveries, PIN, settlements, Hebrew/English and overflow')
 }finally{
  await browser?.close()
  if(server.exitCode===null&&server.signalCode===null){
   const closed=once(server,'close')
   server.kill();await closed
  }
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
