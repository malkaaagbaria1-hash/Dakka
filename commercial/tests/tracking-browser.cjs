'use strict'
// Chrome with the real tracking page and controlled network responses, never an external provider.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const path=require('node:path')
const origin='https://tracking.test'
const token='synthetic-order.'+'a'.repeat(22)
async function main(){
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:360,height:760},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(9500)
  let mode='picked',calls=0
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url())
   if(url.origin!==origin||url.search){errors.push('Unexpected external or query request');return route.abort()}
   if(['/track.html','/track.js','/track-page.css','/favicon.svg'].includes(url.pathname))
    return route.fulfill({path:path.join(__dirname,'../operations',url.pathname)})
   if(url.pathname==='/mapkit-token')return route.fulfill({json:{configured:false}})
   if(url.pathname!=='/track-data')return route.abort()
   calls++
   if(req.headers()['x-dakka-track']!==token)errors.push('Wrong tracking header')
   if(mode==='offline')return route.fulfill({status:503,body:''})
   if(mode==='revoked')return route.fulfill({status:404,body:''})
   return route.fulfill({json:{status:mode,serverTime:1000000,deliverBy:800000,courier:mode==='picked'?[32.18,34.87]:null}})
  })
  const nav=page.locator('#nav'),state=page.locator('#state')
  await page.goto(origin+'/track.html#'+token)
  await nav.waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'),'he')
  assert.match(await page.locator('#eta').textContent(),/עבר/)
  mode='offline'
  await page.locator('#lang').click()
  await page.getByText(/Reconnecting/).waitFor()
  assert.equal(await nav.getAttribute('href'),null)
  assert(!(await nav.isVisible())&&!(await page.locator('#steps').isVisible()))
  mode='picked'
  await nav.waitFor()
  assert.equal(await state.textContent(),'On the way')
  assert.match(await page.locator('#eta').textContent(),/Past the estimated/)
  mode='revoked'
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await page.getByText('This link is not valid').waitFor()
  assert.equal(await nav.getAttribute('href'),null)
  assert.equal(await page.locator('#eta').textContent(),'')
  assert(calls>=4)
  assert.deepEqual(errors,[])
  console.log('PASS tracking header, Hebrew and English overdue status, transient recovery, stale position removal and revocation')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
