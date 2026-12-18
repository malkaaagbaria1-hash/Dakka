// Button crawl: every role in the in-memory sample server, every visible button on the board (collapsed panels
// opened), clicked once on a fresh board. Findings: uncaught page errors, HTTP 5xx, or the generic
// "could not complete the request" notice, which means an error without a specific explanation.
// Expected validation messages for empty forms are not findings. Logout and account deletion are skipped.
const path=require('node:path'),{spawn}=require('node:child_process'),{chromium}=require('playwright-core')
const host='127.0.0.1',port='4196',origin='http://'+host+':'+port
const roles=['business','Driver • Fleet','Driver • Market','customer','manager','admin']
const skip=new Set(['exit','deleteAccount','logout','he','en','ar','language'])
const generic=['לא ניתן להשלים את הבקשה','Could not complete the request']
;(async()=>{
 const server=spawn(process.execPath,['local/server.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:port,BIND:host},stdio:['ignore','pipe','inherit']})
 const browser=await chromium.launch({channel:'chrome'})
 const findings=[];let clicked=0
 try{
  await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('server start')),10000);server.stdout.on('data',c=>{if(c.toString().includes(port)){clearTimeout(t);ok()}})})
  for(const role of roles){
   const ctx=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'})
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const p=await ctx.newPage();p.setDefaultTimeout(6000)
   let current=''
   p.on('pageerror',e=>findings.push(`${role} ${current}: page error ${e.message}`))
   p.on('dialog',d=>d.dismiss().catch(()=>{}))
   p.on('response',r=>{if(r.status()>=500)findings.push(`${role} ${current}: HTTP ${r.status()} ${r.url()}`)})
   const enter=async()=>{
    await p.goto(origin);await p.locator('.quick, .stats').first().waitFor()
    if(!await p.locator('.quick').count()){await p.waitForTimeout(400);return}
    const b=p.locator(`.quick [data-action="${role}"], .quick button:has-text("${role}")`).first()
    if(await b.count())await b.click();else await p.locator(`[data-action="${role}"]`).first().click()
    await p.locator('.stats, main h2').first().waitFor();await p.waitForTimeout(600)
   }
   const openAll=()=>p.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true))
   await enter();await openAll()
   const actions=await p.evaluate(()=>[...document.querySelectorAll('#app [data-action]')].filter(b=>b.offsetParent&&!b.disabled).map(b=>b.dataset.action))
   const unique=[...new Set(actions)].filter(a=>!skip.has(a))
   for(const action of unique){
    current=action
    try{
     await enter();await openAll()
     const b=p.locator(`#app [data-action="${action}"]`).first()
     if(!await b.count()||!await b.isVisible()||await b.isDisabled())continue
     await b.click({timeout:4000});clicked++
     await p.waitForTimeout(900)
     const notice=(await p.locator('#notice').textContent().catch(()=>''))||''
     if(generic.some(g=>notice.includes(g)))findings.push(`${role} ${action}: generic error notice`)
    }catch(e){findings.push(`${role} ${action}: ${e.message.split('\n')[0]}`)}
   }
   console.log(`${role}: ${unique.length} distinct buttons`)
   await ctx.unrouteAll({behavior:'ignoreErrors'});await ctx.close()
  }
  console.log(`clicked ${clicked} buttons`)
  if(findings.length){console.log(findings.join('\n'));process.exitCode=1}else console.log('button checks passed')
 }finally{await browser.close();server.kill()}
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)})
