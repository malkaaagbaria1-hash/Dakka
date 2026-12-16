const {chromium}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const read=name=>fs.readFileSync(path.resolve(__dirname,'../operations',name),'utf8')
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({serviceWorkers:'block'})
  const failures=[]
  page.on('pageerror',e=>failures.push(e.message))
  await page.route('**/*',r=>{failures.push(r.request().url());return r.abort()})
  await page.setContent('<main></main>')
  for(const name of ['style.css','presentation.css','fleet-map.css'])await page.addStyleTag({content:read(name)})
  await page.addScriptTag({content:read('fleet-map.js').replace('export function','function')})
  for(const width of [320,1440])for(const lang of ['ar','he','en']){
   await page.setViewportSize({width,height:820})
   const result=await page.evaluate(lang=>{
    const root=document.querySelector('main')
    root.replaceChildren()
    document.documentElement.lang=lang
    document.documentElement.dir=lang==='en'?'ltr':'rtl'
    const from=[32.18,34.87],to=[32.19,34.89]
    const team=[1,2,3].map(id=>({id,name:'Courier '+id,available:true,location:from}))
    const jobs=['open','assigned','picked','delivered'].map((status,i)=>({id:'job-'+i,from,to,status,courier:i||null,meters:1560,eta:18}))
    const panel=fleetMap(root,team,jobs,lang)
    const pts=[...panel.querySelectorAll('.fmPin')].map(el=>el.transform.baseVal[0].matrix)
    return [document.documentElement.scrollWidth-innerWidth,pts.length,pts.every((p,i)=>pts.every((q,j)=>i===j||Math.hypot(p.e-q.e,p.f-q.f)>40))]
   },lang)
   assert.deepEqual(result,[0,9,true])
   assert.equal(await page.locator('.fmJob').count(),3)
   await page.locator('.fmJob').nth(2).click()
   assert.equal(await page.locator('.fmJob').nth(2).getAttribute('aria-pressed'),'true')
   const link=()=>page.locator('.fmDetail a').getAttribute('href')
   assert.equal(new URL(await link()).searchParams.get('daddr'),'32.19,34.89')
   await page.locator('.fmPin.pickup').first().click()
   assert.equal(new URL(await link()).searchParams.get('daddr'),'32.18,34.87')
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
  }
  assert.deepEqual(failures,[])
  console.log('PASS fleet schematic in ar/he/en, 320/1440px, coincident points, selection and Apple destination without requests')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
