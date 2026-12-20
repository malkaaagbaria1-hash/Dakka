// Native app push registration (Capacitor shell) against the real web app and a local sample server.
// A stubbed Capacitor bridge records plugin calls, so this checks the app logic, not Apple/Google delivery
// (that needs a physical phone). Checks:
// 1. permission already granted → the app registers silently on launch and sends the token to the server;
// 2. permission not yet granted → an "alerts" button, which asks permission and then registers;
// 3. a notification tap or foreground notification triggers a board refresh;
// 4. the registered device is removed on logout.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto'),{spawn,execFileSync}=require('node:child_process')
const {chromium}=require('playwright-core')
const host='127.0.0.1',port='4198',origin='http://'+host+':'+port
function stub(granted,platform){
 return `(()=>{const calls=[],listeners={};let perm=${JSON.stringify(granted?'granted':'prompt')}
 window.__push={calls,listeners,fire:(n,v)=>(listeners[n]||[]).forEach(f=>f(v))}
 const PushNotifications={
  checkPermissions:async()=>{calls.push('check');return {receive:perm}},
  requestPermissions:async()=>{calls.push('request');perm='granted';return {receive:perm}},
  removeAllListeners:async()=>{calls.push('removeAll');for(const k in listeners)delete listeners[k]},
  addListener:async(n,f)=>{(listeners[n]||=[]).push(f);return {remove(){}}},
  register:async()=>{calls.push('register');setTimeout(()=>window.__push.fire('registration',{value:'tok-${platform}-'+Math.random().toString(36).slice(2)}),50)}}
 window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>${JSON.stringify(platform)},
  Plugins:{PushNotifications,Geolocation:{checkPermissions:async()=>({location:'granted'}),requestPermissions:async()=>({location:'granted'}),
   getCurrentPosition:async()=>({coords:{latitude:32.08,longitude:34.78,accuracy:10},timestamp:Date.now()}),watchPosition:async()=>'w',clearWatch:async()=>{}}}}})()`
}
;(async()=>{
 // Device registration is disabled in the demo server, so this uses a pilot server in a temporary folder.
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-push-')),keys=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-push-keys-'))
 const env={PATH:process.env.PATH,PORT:port,BIND:host,DAKKA_PUBLIC_ORIGIN:origin,DAKKA_DATA_DIR:dir,DAKKA_SECRETS_DIR:keys}
 const server=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:root,env,stdio:['ignore','pipe','inherit']})
 const call=async(action,data={},token='')=>{const r=await fetch(origin+'/api',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Authorization:token},body:JSON.stringify({...data,action})});const j=await r.json();if(!r.ok)throw Error(action+' '+j.error);return j}
 const browser=await chromium.launch({channel:'chrome'})
 try{
  await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('server start')),10000);server.stdout.on('data',c=>{if(c.toString().includes(port)){clearTimeout(t);ok()}})})
  const managerEmail='push-m@example.test',mp=execFileSync(process.execPath,['local/pilot-admin.cjs','add-manager','Push Fleet',managerEmail],{cwd:root,env}).toString().match(/\S+@\S+\s+(\S+)/)[1]
  const M=(await call('login',{email:managerEmail,password:mp})).token
  const accounts={}
  for(const role of ['courier','business']){const {code}=await call('invite',{role},M),email='push-'+role+'@example.test',password='Push'+crypto.randomBytes(8).toString('base64url')+'7'
   await call('signupInvite',{code,email,password,name:role,terms:true});accounts[role]={email,password}}
  for(const [granted,platform,role] of [[true,'ios','courier'],[false,'android','business']]){
   const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})
   await ctx.addInitScript(stub(granted,platform))
   await ctx.addInitScript(()=>{
    let active=false
    const install=()=>{
     window.Capacitor.Plugins.ShiftLocation={
      status:async()=>({active}),
      start:async({token,origin,shift})=>{
       if(!/^gps_[\w-]{43}$/.test(token)||origin!==location.origin||!shift)throw Error('Wrong shift configuration')
       active=true
      },
      stop:async()=>{active=false}
     }
    }
    if(window.Capacitor)install()
    else document.addEventListener('DOMContentLoaded',install,{once:true})
   })
   const api=[]
   // The sample server has no APNs/FCM keys; advertise native push so the app takes the native path.
   await ctx.route(origin+'/api',async route=>{
    const body=JSON.parse(route.request().postData()||'{}');api.push(body)
    const r=await route.fetch();let j=await r.json()
    if(body.action==='board'&&j.capabilities)j={...j,capabilities:{...j.capabilities,push:true,androidPush:true}}
    await route.fulfill({response:r,json:j})
   })
   const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message))
   await p.goto(origin)
   await p.locator('input[name=email]').first().fill(accounts[role].email);await p.locator('input[name=password]').first().fill(accounts[role].password)
   await p.locator('[data-action="login"]').first().click();await p.locator('.stats').first().waitFor()
   if(!granted){
    await p.waitForTimeout(800)
    assert(!api.some(x=>x.action==='device'),'no registration before the user agrees')
    await p.locator('[data-action="alerts"]').first().click()
   }
   await p.waitForFunction(()=>window.__push.calls.includes('register'),null,{timeout:8000})
   const device=await (async()=>{for(let i=0;i<40;i++){const d=api.find(x=>x.action==='device');if(d)return d;await p.waitForTimeout(100)}})()
   assert(device&&device.platform===platform&&/^tok-/.test(device.token),'token sent to the server')
   const calls=await p.evaluate(()=>window.__push.calls)
   assert.equal(calls.filter(c=>c==='register').length,1,'registered once despite live board refreshes')
   if(granted)assert(!calls.includes('request'),'no permission prompt when already granted')
   const before=api.filter(x=>x.action==='board').length
   await p.evaluate(()=>window.__push.fire('pushNotificationActionPerformed',{notification:{}}))
   await p.waitForFunction(()=>true);for(let i=0;i<30&&api.filter(x=>x.action==='board').length===before;i++)await p.waitForTimeout(100)
   assert(api.filter(x=>x.action==='board').length>before,'notification tap refreshes the board')
   if(role==='courier'){
    const action=name=>p.locator('[data-action="'+name+'"]').first()
    await p.locator('input[name=zone]').first().fill('sharon')
    await action('start').click()
    await action('enableBackground').waitFor({timeout:6000})
    assert(!api.some(x=>x.action==='enableLocation'))
    await action('enableBackground').click()
    await action('disableBackground').waitFor({timeout:6000})
    assert(api.some(x=>x.action==='enableLocation'&&x.consent===true))
    await action('disableBackground').click()
    await action('enableBackground').waitFor({timeout:6000})
    assert(api.some(x=>x.action==='disableLocation'))
    await action('end').click()
    await action('start').waitFor({timeout:6000})
    console.log('PASS courier shift background opt-in, explicit consent, disable and shift end')
   }
   const change=p.locator('details').filter({has:p.locator('input[name=current]')}).filter({has:p.locator('[data-action=save]')}).last()
   await change.locator('summary').first().click({timeout:4000})
   await change.locator('input[name=current]').fill(accounts[role].password,{timeout:4000})
   await change.locator('input[name=password]').fill('Dk'+crypto.randomBytes(14).toString('base64url')+'7',{timeout:4000})
   await change.locator('[data-action=save]').click({timeout:4000})
   await p.waitForFunction(()=>window.__push.calls.filter(c=>c==='register').length===2&&sessionStorage.dakkaPush,null,{timeout:7000})
   const activeDevice=api.filter(x=>x.action==='device').at(-1)
   assert(activeDevice.token!==device.token)
   assert.equal((await p.evaluate(()=>window.__push.calls)).filter(c=>c==='request').length,granted?0:1)
   console.log('PASS '+platform+' re-registers this device after password rotation without a second permission prompt')
   await p.locator('#exit, [data-action="exit"]').first().click().catch(()=>{})
   for(let i=0;i<30&&!api.some(x=>x.action==='removeDevice');i++)await p.waitForTimeout(100)
   assert(api.some(x=>x.action==='removeDevice'&&x.token===activeDevice.token),'device removed on logout: '+api.slice(-4).map(x=>x.action))
   assert.deepEqual(errors,[])
   console.log(`PASS ${platform}: ${granted?'silent re-registration on launch':'button → permission → registration'}, tap refreshes, logout removes the device`)
   await ctx.unrouteAll({behavior:'ignoreErrors'});await ctx.close()
  }
  const web=await browser.newContext({serviceWorkers:'block'})
  await web.addInitScript(()=>{
   const sub={endpoint:'https://fcm.googleapis.com/local-test',toJSON(){return {endpoint:this.endpoint,keys:{auth:'a'.repeat(20),p256dh:'b'.repeat(87)}}}}
   const reg={pushManager:{subscribe:async()=>sub,getSubscription:async()=>sub}}
   Object.defineProperty(navigator,'serviceWorker',{value:{ready:Promise.resolve(reg),register:async()=>reg,getRegistration:async()=>reg}})
   Notification.requestPermission=async()=>'granted'
  })
  const tab=await web.newPage()
  tab.setDefaultTimeout(6000)
  await tab.goto(origin)
  for(let pass=0;pass<2;pass++){
   await tab.locator('input[name=email]').first().fill(managerEmail)
   await tab.locator('input[name=password]').first().fill(mp)
   await tab.locator('[data-action=login]').first().click()
   const alerts=tab.locator('[data-action=alerts]').first()
   await alerts.click()
   await alerts.waitFor({state:'detached'})
   assert.equal((await call('pushStatus',{},M)).subscriptions,1)
   if(pass===0)await tab.evaluate(()=>{delete sessionStorage.dakkaWebEndpoint})
   else await tab.evaluate(()=>{navigator.serviceWorker.getRegistration=async()=>{throw Error('unavailable')}})
   await tab.locator('#exit').click()
   await tab.locator('input[name=email]').first().waitFor()
   assert.equal((await call('pushStatus',{},M)).subscriptions,0)
   assert(await tab.evaluate(()=>!sessionStorage.dakkaWebPush&&!sessionStorage.dakkaWebEndpoint))
  }
  await web.close()
  console.log('PASS shared browser logout, subscription lookup, storage fallback and repeat opt-in')
  console.log('native push checks passed')
 }finally{await browser.close();server.kill();await new Promise(r=>setTimeout(r,300));fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(keys,{recursive:true,force:true})}
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)})
