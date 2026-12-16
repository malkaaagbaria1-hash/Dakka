'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {chromium}=require('playwright-core')
const root=path.resolve(__dirname,'..'),out=path.join(root,'evidence')
const origin='http://127.0.0.1:4195'
const roles=['business','Driver • Fleet 02','Driver • Fleet','customer','Driver • Market','manager','admin']
const errors=[],results=[]
async function exercise(browser,lang,width,labels){
 const ctx=await browser.newContext({viewport:{width,height:width===320?700:900},isMobile:width===320,hasTouch:width===320,serviceWorkers:'block'})
 const p=await ctx.newPage()
 let screen=lang+'-'+width
 const t=k=>labels[k][['ar','he','en'].indexOf(lang)]
 const click=k=>p.locator('[data-action="'+k+'"]').first().click()
 p.setDefaultTimeout(5000)
 p.on('pageerror',e=>errors.push(screen+' '+e.message))
 p.on('response',r=>{
  if(r.status()<400)return
  if(r.status()===401&&r.url()===origin+'/api'&&r.request().postDataJSON()?.action==='board')return
  errors.push(screen+' '+r.status()+' '+r.url())
 })
 await ctx.route('**/*',route=>{
  if(new URL(route.request().url()).origin===origin)return route.continue()
  errors.push(screen+' external request blocked')
  return route.abort()
 })
 async function check(name){
  screen=lang+'-'+width+'-'+name
  const snapshot=await p.evaluate(({lang,width})=>{
   const failures=[],texts=new Set(),html=document.documentElement
   if(html.lang!==lang||html.dir!==(lang==='en'?'ltr':'rtl'))failures.push('language/direction')
   if(innerWidth!==width||html.scrollWidth>width+1)failures.push('page width '+html.scrollWidth+' vs '+width)
   const notice=document.querySelector('#notice').innerText.trim()
   if(notice)failures.push('notice '+notice)
   const start=document.querySelector('dialog[open]')||document.body
   if(/[\u0600-\u06ff]/.test(start.innerText))failures.push('Arabic text visible')
   for(const el of start.querySelectorAll('[hidden]'))if(el.checkVisibility())failures.push('visible hidden element '+el.tagName)
   const luminosity=value=>{
    const [r,g,b]=value.match(/[0-9.]+/g).slice(0,3).map(x=>x/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
    return 0.2126*r+0.7152*g+0.0722*b
   }
   for(const el of start.querySelectorAll('.stats div>b')){
    if(!el.checkVisibility())continue
    const a=luminosity(getComputedStyle(el).color),b=luminosity(getComputedStyle(el.parentElement).backgroundColor)
    if((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)<3)failures.push('low contrast '+el.parentElement.innerText)
   }
   for(const el of start.querySelectorAll('button,summary,h1,h2,h3,p,small,li,label,select,a,.tag,.stats span,dialog,article,section')){
    if(!el.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true})||!el.getClientRects().length)continue
    const text=(el.tagName==='SELECT'?el.selectedOptions[0]?.textContent:el.innerText)?.trim()||''
    const title=el.tagName+' '+text.slice(0,60)
    if(el.matches('button,summary,h1,h2,h3,label,li,select,a,.tag,.stats span')&&!text&&!el.getAttribute('aria-label'))failures.push('empty '+title)
    if(/\b(undefined|null|NaN)\b|\[object Object\]|�/.test(text))failures.push('invalid '+title)
    if(lang!=='en'&&text!=='CSV'&&/^[a-zA-Z]+$/.test(text))failures.push('untranslated '+title)
    if(el.scrollWidth>el.clientWidth+2&&el.clientWidth>0)failures.push('overflow '+title+' '+el.scrollWidth+'/'+el.clientWidth)
    if(!el.matches('article,section,dialog')&&text)texts.add(text)
   }
   if(start.tagName==='DIALOG'&&start.scrollWidth>start.clientWidth+1)failures.push('dialog overflow')
   return {failures,texts:[...texts]}
  },{lang,width})
  results.push({screen,...snapshot})
  errors.push(...snapshot.failures.map(f=>screen+' '+f))
  if(lang==='he'&&['login','guide','manager','admin-panel'].includes(name))
   await p.screenshot({path:path.join(out,screen+'.png'),fullPage:name!=='guide'})
 }
 try{
  await p.addInitScript(value=>localStorage.language=value,lang==='he'?'ar':lang)
  await p.goto(origin)
  await p.locator('.quick').waitFor()
  assert.deepEqual(await p.locator('#lang option').evaluateAll(xs=>xs.map(x=>x.value)),['he','en'])
  assert.equal(await p.title(),t('appName')+' · '+t('tagline'))
  await check('login')
  await click('walkthrough')
  const dialog=p.locator('dialog[open]')
  await dialog.waitFor()
  assert.equal(await dialog.locator('h2').innerText(),t('walkthrough'))
  assert.deepEqual(await dialog.locator('li').allTextContents(),[1,2,3,4,5].map(i=>t('demo'+i)))
  assert.equal(await dialog.locator('p').innerText(),t('demoLimits'))
  await check('guide')
  await dialog.locator('button').click()
  await dialog.waitFor({state:'detached'})
  for(const role of roles){
   const name=role==='Driver • Fleet'?'driver':role==='Driver • Market'?'independent':role
   await click(role)
   await p.locator('#app>.stats').waitFor()
   assert.equal(await p.locator('.stage select').getAttribute('aria-label'),t('switchRole'))
   assert.deepEqual(await p.locator('#app>.stats span').allTextContents(),['open','assigned','picked','delivered'].map(t))
   await check(name)
   await p.locator('details').evaluateAll(nodes=>nodes.forEach(el=>el.open=true))
   await check(name+'-expanded')
   if(role==='admin'){
    await click('admin')
    await p.locator('[data-action=back]').waitFor()
    await check('admin-panel')
   }
   await p.locator('#exit').click()
   await p.locator('.quick').waitFor()
  }
 }catch(e){errors.push(screen+' '+e.message)}finally{await ctx.close()}
}
async function main(){
 fs.mkdirSync(out,{recursive:true})
 const {labels}=await import('../operations/lang.js')
 assert(Object.values(labels).every(row=>row.length===3&&row.every(x=>x.trim())))
 const server=spawn(process.execPath,['local/server.cjs'],{cwd:root,env:{...process.env,PORT:'4195'},stdio:['ignore','pipe','inherit']})
 let browser
 try{
  let ready=false
  for await(const data of server.stdout){if(data.toString().includes(origin)){ready=true;break}}
  assert(ready,'Temporary server failed to start')
  browser=await chromium.launch({channel:'chrome',headless:true})
  for(const lang of ['he','en'])await Promise.all([320,1440].map(width=>exercise(browser,lang,width,labels)))
 }finally{
  if(browser)await browser.close()
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'close');server.kill();await done}
  fs.writeFileSync(path.join(out,'screens.json'),JSON.stringify({errors,results},null,2))
 }
 console.log(results.length+' screen states, '+Object.keys(labels).length+' trilingual labels, '+errors.length+' failures')
 if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
}
main().catch(e=>{console.error(e);process.exitCode=1})
