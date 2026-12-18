// Store screenshots from the real app (pilot server, sample accounts created for the shots only).
const fs=require('fs'),os=require('os'),path=require('path'),{spawn,execFileSync}=require('child_process')
const root=path.resolve(__dirname,'..'),out=process.argv[2],offline=process.argv[3]==='--offline'
let child,browser
;(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-shots-'))
 if(!out||fs.existsSync(out)&&fs.readdirSync(out).length)throw Error('Use a new screenshot folder')
 fs.mkdirSync(out,{recursive:true})
 const env={...process.env,DAKKA_DATA_DIR:dir,PORT:'4394',DAKKA_PUBLIC_ORIGIN:'http://127.0.0.1:4394',DAKKA_SECRETS_DIR:offline?path.join(dir,'no-credentials'):process.argv[3]}
 const adm=a=>execFileSync(process.execPath,['local/pilot-admin.cjs',...a],{cwd:root,env}).toString()
 adm(['setup','root@shots.test']);const mPw=/@\S+\s+(\S+)/.exec(adm(['add-manager','Dakka Express','boss@shots.test']))[1]
 child=spawn(process.execPath,['local/server.cjs','--pilot'],{cwd:root,env});let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d)
 const o='http://127.0.0.1:4394'
 for(let i=0;i<50&&!/127\.0\.0\.1/.test(log);i++)await new Promise(r=>setTimeout(r,200))
 const mk=()=>{let tok='';return async(action,data={})=>{const r=await fetch(o+'/api',{method:'POST',headers:{Origin:o,'Content-Type':'application/json',Authorization:tok,'X-Forwarded-For':'10.8.'+Math.floor(Math.random()*200)+'.1'},body:JSON.stringify({...data,action})});const j=await r.json();if(j.token)tok=j.token;if(!r.ok)throw Error(action+' '+j.error);return j}}
 const M=mk(),R=mk(),C=mk(),C2=mk()
 await M('login',{email:'boss@shots.test',password:mPw})
 const pw={R:'Kitchen-2026-shot',C:'Rider-2026-shot1',C2:'Rider-2026-shot2'}
 for(const [api,role,name,email,p] of [[R,'business','פיצה הכרמל','r@shots.test',pw.R],[C,'courier','יואב לוי','c@shots.test',pw.C],[C2,'courier','נועה כהן','c2@shots.test',pw.C2]]){
  const {code}=await M('invite',{role});await api('signupInvite',{terms:true,code,name,email,password:p})
 }
 const br=await R('branch',{name:'פיצה הכרמל · רעננה',address:'אחוזה 120, רעננה',zone:'sharon',from:[32.1848,34.8713],active:true})
 await C('start',{zone:'sharon',vehicle:'scooter',location:[32.1835,34.8702],radius:15})
 await C2('start',{zone:'sharon',vehicle:'car',location:[32.1781,34.8820],radius:15})
 const order=async(to,dropoff,item)=>{const q=await R('quote',{channel:'fleet',branch:br.id,to,dropoff,vehicle:'any',payment:'unpaid',item,phone:'',notes:''});return (await R('confirm',{id:q.id})).id}
 const id1=await order([32.1912,34.8790],'הרצל 14, רעננה','2 פיצות משפחתיות')
 const id2=await order([32.1770,34.8890],'ויצמן 8, רעננה','מגש אישי')
 await order([32.1730,34.8650],'אחוזה 45, רעננה','פיצה + שתייה')
 await M('assign',{id:id1,courier:(await M('board')).team.find(x=>x.name==='יואב לוי').id})
 await C('ack',{id:id1});await C('arrive',{id:id1});await C('pick',{id:id1})
 await M('assign',{id:id2,courier:(await M('board')).team.find(x=>x.name==='נועה כהן').id})
 const {slug}=await R('saveMenu',{branch:br.id,published:true,delivery:true,deliveryFee:1500,minOrder:5000,maxKm:8,items:[
  {he:'פיצה מרגריטה',en:'Margherita',price:5200,station:'תנור',extras:[{he:'זיתים',en:'Olives',price:500},{he:'פטריות',en:'Mushrooms',price:500}]},
  {he:'פיצה ירקות',en:'Veggie',price:5900,station:'תנור',extras:[{he:'גבינה בולגרית',en:'Feta',price:700}]},
  {he:'סלט יווני',en:'Greek salad',price:3800,station:'קר'},{he:'לימונענע',en:'Lemonade',price:1400,station:'בר'}]})
 const track=(await R('trackLink',{id:id1})).url
 const {chromium}=require('playwright-core')
 browser=await chromium.launch({channel:'chrome',headless:true})
 if(offline){
  for(const [platform,width,height] of [['ios',440,956],['android',360,640]]){
   for(const [name,login,url] of [['menu',null,o+'/pickup.html#'+slug],['merchant',['r@shots.test',pw.R],o],['courier',['c@shots.test',pw.C],o],['dispatch',['boss@shots.test',mPw],o]]){
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale:'he-IL',serviceWorkers:'block'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.name))
    await page.route('**/*',r=>new URL(r.request().url()).origin===o?r.continue():r.abort())
    await page.goto(url)
    if(login){
     await page.locator('input[name=email]:visible').first().fill(login[0])
     await page.locator('input[name=password]:visible').first().fill(login[1])
     await page.locator('button[data-action=login]').first().click()
     await page.locator('#exit:visible').waitFor({timeout:8000})
    }else await page.getByText('פיצה מרגריטה',{exact:false}).first().waitFor({timeout:8000})
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(1000)
    const safe=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
     ![...document.querySelectorAll('input')].some(x=>['password','email','pin'].includes(x.name)&&x.value&&x.offsetWidth)&&
     ![...document.querySelectorAll('code')].some(x=>x.offsetWidth&&x.getBoundingClientRect().top<innerHeight))
    if(!safe||errors.length)throw Error('Review screenshot '+platform+' '+name)
    const data=await page.screenshot({path:path.join(out,platform+'-'+name+'.png')})
    if(data.readUInt32BE(16)!==width*3||data.readUInt32BE(20)!==height*3)throw Error('Unexpected viewport')
    console.log('PASS browser draft',platform,name,width*3,height*3)
    await page.close()
   }
  }
  return
 }
 const sizes={ios:{width:430,height:932,deviceScaleFactor:3},android:{width:360,height:640,deviceScaleFactor:3}}

 const vp={width:390,height:844}
 async function shot(name,url,login,prep,clip){
  const page=await browser.newPage({viewport:vp,deviceScaleFactor:3,isMobile:true,hasTouch:true,geolocation:{latitude:32.1835,longitude:34.8702},permissions:['geolocation'],locale:'he-IL'})
  page.on('pageerror',e=>console.log('PAGEERR',name,e.message))
  await page.goto(url)
  if(login){await page.locator('input[name=email]:visible').first().fill(login[0]);await page.locator('input[name=password]:visible').first().fill(login[1]);await page.locator('button[data-action=login]').click();await page.waitForTimeout(3000)}
  if(prep)await prep(page)
  await page.waitForTimeout(5000)
  await page.screenshot({path:path.join(out,'raw-'+name+'.png')})
  console.log('shot',name,'mapkit maps:',await page.evaluate(()=>window.mapkit?.maps?.length||0))
  await page.close()
 }
 const toMap=sel=>async p=>{await p.evaluate(s=>{const e=document.querySelector(s);e?.scrollIntoView({block:'center'})},sel);await p.waitForTimeout(1200);await p.waitForFunction(()=>!window.dakkaAppleToken||window.mapkit?.maps?.length,null,{timeout:20000}).catch(()=>console.log('no mapkit'));await p.waitForTimeout(3500)}
 const card=(re)=>async p=>{await p.evaluate(r=>{const a=[...document.querySelectorAll('article')].find(x=>new RegExp(r).test(x.textContent));const m=a?.querySelector('.liveMap');(m||a)?.scrollIntoView({block:'center'})},re);await p.waitForTimeout(1500);await p.waitForFunction(()=>window.mapkit?.maps?.length,null,{timeout:20000}).catch(()=>console.log('no mapkit'));await p.waitForTimeout(3500)}
 await shot('dispatch-top',o,['boss@shots.test',mPw])
 await shot('dispatch-map',o,['boss@shots.test',mPw],toMap('.fmPanel'))
 await shot('restaurant-order',o,['r@shots.test',pw.R],card('ויצמן'))
 await shot('courier-job',o,['c@shots.test',pw.C],card('הרצל'))
 await shot('tracking',track,null,async p=>{await p.waitForTimeout(6000)})
 await shot('menu',o+'/pickup.html#'+slug)
 await shot('restaurant-form',o,['r@shots.test',pw.R],async p=>{await p.evaluate(()=>document.querySelector('details[data-panel=order], details')?.scrollIntoView({block:'start'}))})
 console.log('raw done')
})().catch(e=>{console.error(e.message.slice(0,160));process.exitCode=1}).finally(async()=>{child?.kill();await browser?.close()})
