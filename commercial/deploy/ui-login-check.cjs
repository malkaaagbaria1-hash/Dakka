// Signs in through the REAL login form on https://dakka.co.il in Chrome (as a phone), using the
// email/password passed in environment variables, so the password is never printed or saved.
// Prints UI-LOGIN-OK or UI-LOGIN-FAILED. Usage: node ui-login-check.cjs <path-to-playwright-core>
const {chromium}=require(process.argv[2])
;(async()=>{
 const email=process.env.DAKKA_UI_EMAIL,pw=process.env.DAKKA_UI_PW
 const b=await chromium.launch({channel:'chrome',args:['--host-resolver-rules=MAP dakka.co.il 188.191.147.129']})
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 let status=''
 p.on('response',r=>{if(r.url().endsWith('/api')&&r.request().postData()?.includes('"login"'))status=String(r.status())})
 await p.goto('https://dakka.co.il/')
 await p.locator('input[name=email]:visible').first().fill(email)
 await p.locator('input[name=password]:visible').first().fill(pw)
 await p.locator('button[data-action=login]').click();await p.waitForTimeout(3500)
 const inside=await p.locator('#exit:not([hidden]), button[data-action=logout]').count()>0
 console.log(status==='200'&&inside?'UI-LOGIN-OK':'UI-LOGIN-FAILED (server '+status+')')
 await b.close()
})().catch(e=>{console.log('UI-LOGIN-FAILED '+e.message);process.exit(1)})
