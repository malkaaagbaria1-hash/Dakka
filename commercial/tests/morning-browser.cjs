const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
async function main(){
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  const action=k=>page.locator('[data-action="'+k+'"]').first().click()
  const logout=async()=>{await page.locator('#exit').click();await page.locator('.quick').waitFor()}
  await page.goto(pathToFileURL('Dakka-Presentation.html').href)
  for(const [sender,driver] of [['business','Driver • Fleet'],['customer','Driver • Market']]){
   await action(sender);await action('quote')
   if(sender==='customer')await page.locator('[name=consent]').check()
   await action('confirm')
   const pin=await page.locator('code').first().innerText()
   await logout();await action(driver);await action(sender==='business'?'ack':'accept')
   await action('pick');await page.locator('[name=pin]').first().fill(pin)
   await page.locator('[name=collected]').first().check();await action('deliver')
   await page.locator('[data-status=delivered]').first().waitFor()
   await logout()
  }
  await action('manager')
  for(const [lang,text] of [['he','יתרת החברה אחרי השלמות שכר'],['en','Fleet share after top-ups']]){
   if(lang!=='he')await page.locator('#lang').selectOption(lang)
   await page.getByText(text,{exact:true}).first().waitFor({state:'attached'})
   assert((await page.title()).startsWith({ar:'دقيقة',he:'דקה',en:'Dakka'}[lang]))
   assert.equal(await page.locator('[data-status=delivered]').count(),1)
  }
  assert.deepEqual(errors,[])
  console.log('PASS Chrome mobile viewport, fleet + market delivery, isolated manager report in he/en')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
