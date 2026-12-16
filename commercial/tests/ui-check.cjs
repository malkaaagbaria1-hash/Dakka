const fs=require('fs'),os=require('os'),path=require('path'),{spawn,execFileSync}=require('child_process'),assert=require('assert/strict')
const root=path.resolve(__dirname,'..'),out=process.argv[2]||os.tmpdir()
;(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-ui-'))
 const env={...process.env,DAKKA_DATA_DIR:dir,PORT:'4393',DAKKA_PUBLIC_ORIGIN:'http://127.0.0.1:4393'}
 const adm=a=>execFileSync(process.execPath,['local/pilot-admin.cjs',...a],{cwd:root,env}).toString()
 const aPw=/@\S+\s+(\S+)/.exec(adm(['setup','root@ui.test']))[1],mPw=/@\S+\s+(\S+)/.exec(adm(['add-manager','UI Fleet','boss@ui.test']))[1]
 const child=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:root,env});let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d)
 const o='http://127.0.0.1:4393'
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',headless:true})
 try{
  for(let i=0;i<50&&!/127\.0\.0\.1/.test(log);i++)await new Promise(r=>setTimeout(r,200))
  const errs=[]
  async function login(email,pw,name){
   const page=await browser.newPage({viewport:{width:1280,height:1800}});page.on('pageerror',e=>errs.push(name+': '+e.message))
   await page.goto(o);await page.locator('input[name=email]:visible').first().fill(email);await page.locator('input[name=password]:visible').first().fill(pw)
   await page.locator('button[data-action=login]').click();await page.waitForTimeout(1500);return page
  }
  const m=await login('boss@ui.test',mPw,'manager')
  for(const d of await m.locator('details').all())await d.evaluate(x=>x.open=true)
  for(const txt of ['מצב עומס','תבניות שכר לשליחים','שוק Dakka הפתוח','זמן תגובה לשליח'])await m.getByText(txt).first().waitFor({timeout:4000})
  await m.locator('[data-action=workload]').click();await m.waitForTimeout(800)
  await m.screenshot({path:out+'/manager.png',fullPage:true})
  const a=await login('root@ui.test',aPw,'admin')
  await a.locator('button[data-action=admin]').first().click();await a.waitForTimeout(1200)
  for(const d of await a.locator('details').all())await d.evaluate(x=>x.open=true)
  await a.screenshot({path:out+'/admin.png',fullPage:true});for(const txt of ['מחיר לכל משלוח ₪','תקופת ניסיון חינם עד','חיובים לפי חודש'])await a.getByText(txt).first().waitFor({timeout:4000})
  await a.locator('[data-action=billing]').click();await a.getByText('UI Fleet ·').first().waitFor({timeout:4000})
  await a.screenshot({path:out+'/admin.png',fullPage:true})
  // Customer delivery + extras on the public menu page
  let tok='';const api=async(action,data={})=>{const r=await fetch(o+'/api',{method:'POST',headers:{Origin:o,'Content-Type':'application/json',Authorization:tok,'X-Forwarded-For':'10.9.9.9'},body:JSON.stringify({...data,action})});const j=await r.json();if(j.token)tok=j.token;if(!r.ok)throw Error(action+' '+j.error);return j}
  await api('login',{email:'boss@ui.test',password:mPw});const {code}=await api('invite',{role:'business'});tok=''
  await api('signupInvite',{terms:true,code,name:'UI Pizza',email:'pz@ui.test',password:'Pizza-2026-xx'})
  const br=await api('branch',{name:'UI Branch',address:'Ahuza 50',zone:'sharon',from:[32.18,34.87],active:true})
  const {slug}=await api('saveMenu',{branch:br.id,published:true,delivery:true,deliveryFee:1500,minOrder:3000,maxKm:8,items:[{he:'פיצה',en:'Pizza',price:4000,station:'Oven',extras:[{he:'זיתים',en:'Olives',price:500}]}]})
  const g=await browser.newPage({viewport:{width:390,height:1400}});g.on('pageerror',e=>errs.push('pickup: '+e.message))
  await g.context().grantPermissions(['geolocation'],{origin:o});await g.context().setGeolocation({latitude:32.19,longitude:34.88})
  await g.goto(o+'/pickup.html#'+slug);await g.getByText('+ זיתים').waitFor()
  await g.locator('input[type=number]').first().fill('1');await g.getByText('+ זיתים').click()
  await g.locator('select').first().selectOption('delivery')
  await g.getByLabel('כתובת למשלוח').fill('Herzl 9');await g.getByLabel('טלפון').fill('050-7654321')
  await g.getByText('שימוש במיקום שלי').click();await g.getByText('המיקום נשמר').waitFor()
  await g.locator('input[type=checkbox]').last().check()
  await g.getByText('בדיקת מחיר').click();await g.getByText('לתשלום לשליח (כולל משלוח) ₪60.00').waitFor()
  await g.getByText('אישור ההזמנה').click();await g.waitForTimeout(1500)
  await g.screenshot({path:out+'/pickup.png',fullPage:true})
  const k=(await api('board')).kitchen[0];assert.equal(k.deliver.address,'Herzl 9');assert.equal(k.total,6000);assert.equal(k.lines[0].extras[0].en,'Olives')
  assert.deepEqual(errs,[]);console.log('UI OK: manager workload/templates/market/rules, admin pricing+billing render without errors')
 }finally{await browser.close();child.kill()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
