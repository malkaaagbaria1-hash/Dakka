// Isolated browser preview. Only local UI files replace responses. Apple and the
// staging origin provide real SDK, authorization, road directions and map tiles.
const {chromium}=require('playwright-core')
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const mode=process.argv[3]||'preview'
assert(['preview','stage','live'].includes(mode))
const origin=mode==='live'?'https://dakka.co.il':'https://staging-188-191-147-129.sslip.io'
async function main(){
 const out=process.argv[2]
 assert(out&&fs.statSync(out).isDirectory())
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  for(const [width,height,lang] of [[1440,960,'he'],[412,880,'en']]){
   const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:2,serviceWorkers:'block'})
   const errors=[],hosts=new Set(),hits=new Set()
   let tiles=0
   page.on('pageerror',e=>errors.push(e.name))
   page.on('response',r=>{
    const url=new URL(r.url())
    if(/apple-mapkit\.com$|apple\.com$/.test(url.hostname)){
     hosts.add(url.hostname)
     if(r.ok()&&/tile/i.test(url.hostname+url.pathname))tiles++
    }
   })
   if(mode==='preview')await page.route(origin+'/**',async route=>{
    const file=new URL(route.request().url()).pathname.slice(1)
    if(['apple.js','site.js','app.js','stage.css'].includes(file)){
     hits.add(file)
     return route.fulfill({path:path.resolve('operations',file),contentType:file.endsWith('.js')?'text/javascript':'text/css'})
    }
    return route.continue()
   })
   await page.addInitScript(l=>localStorage.setItem('language',l),lang)
   try{
    await page.goto(origin,{waitUntil:'domcontentloaded',timeout:25000})
    const board=page.locator('.portal .s-board')
    await board.scrollIntoViewIfNeeded({timeout:12000})
    await page.waitForSelector('.sb-area canvas',{timeout:25000})
    await page.waitForFunction(()=>window.mapkit.maps.some(m=>m.element.closest('.sb-area')&&m.annotations.length===2&&m.overlays.length===1&&m.overlays[0].points.length>2),null,{timeout:30000})
    await page.waitForFunction(()=>document.querySelector('.sb-area canvas')?.width>100,null,{timeout:8000})
    await page.waitForTimeout(2600)
    assert.equal(hits.size,mode==='preview'?4:0)
    assert.equal(await page.locator('html').getAttribute('lang'),lang)
    assert.deepEqual(errors,[])
    assert(tiles>0)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    await board.screenshot({path:path.join(out,'apple-board-'+width+'.png')})
    await page.locator('.portal').screenshot({path:path.join(out,'apple-landing-'+width+'.png')})
    console.log('PASS',width,await page.locator('html').getAttribute('lang'),tiles,'tile responses, 2 annotations and 1 road overlay')
   }catch(e){
    console.log('check',width,e.name,e.message.split('\n')[0].split('https:')[0].slice(0,95),errors,[...hits],[...hosts],tiles)
    console.log(await page.evaluate(()=>({board:!!document.querySelector('.s-board'),sdk:!!window.mapkit,token:!!window.dakkaAppleToken,maps:window.mapkit?.maps?.map(m=>[m.annotations.length,m.overlays.length])})).catch(()=>null))
    throw Error('Preview not verified')
   }finally{await page.close()}
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.name);process.exitCode=1})
