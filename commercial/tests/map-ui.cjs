// Real-browser check of the live Apple maps on STAGING (real MapKit key): contractor dispatch map and order-card road route.
const fs=require('fs'),crypto=require('crypto'),{chromium}=require('playwright-core')
const base='https://staging-188-191-147-129.sslip.io',out=process.argv[3]
const [,email,password]=fs.readFileSync(process.argv[2],'utf8').match(/manager\s+(\S+@\S+)\s+(\S+)/)
const mk=()=>{let tok='';return async(action,data={})=>{const r=await fetch(base+'/api',{method:'POST',headers:{Origin:base,'Content-Type':'application/json',Authorization:tok},body:JSON.stringify({...data,action})});const j=await r.json();if(j.token)tok=j.token;if(!r.ok)throw Error(action+' '+j.error);return j}}
const run=crypto.randomBytes(3).toString('hex'),pw='Ui-'+crypto.randomBytes(9).toString('base64url')+'7'
;(async()=>{
 const M=mk();await M('login',{email,password})
 // Reuse the two test accounts between runs (signups are rate-limited).
 const keep=out+'/map-acc.json',saved=fs.existsSync(keep)?JSON.parse(fs.readFileSync(keep,'utf8')):null
 if(saved)Object.assign(globalThis,{RUN:saved.run,PW:saved.pw});else{globalThis.RUN=run;globalThis.PW=pw}
 const join=async(role,name)=>{const U=mk();if(saved){await U('login',{email:role+RUN+'@ui.test',password:PW});return U}const {code}=await M('invite',{role});await U('signupInvite',{terms:true,code,name,email:role+RUN+'@ui.test',password:PW});return U}
 const C=await join('courier','Map Courier '+RUN),B=await join('business','Map Kitchen '+RUN)
 if(!saved)fs.writeFileSync(keep,JSON.stringify({run:RUN,pw:PW}))
 await M('zonePolicy',{name:'sharon',active:true,extra:0}).catch(()=>{})
 if(!(await C('board')).me.shift)await C('start',{zone:'sharon',vehicle:'scooter',location:[32.1790,34.8760],radius:15})
 const shift=(await C('board')).me.shift;await C('gps',{shift,location:[32.1790,34.8760],at:Date.now()})
 await B('branch',{name:'Map Kitchen '+RUN,address:'Ahuza 120, Raanana',from:[32.1808,34.8743],zone:'sharon',active:true})
 const br=(await B('board')).branches.find(b=>b.name==='Map Kitchen '+RUN).id
 const q=await B('quote',{channel:'fleet',branch:br,to:[32.1780,34.9080],dropoff:'Weizmann 100, Kfar Saba',vehicle:'any',payment:'cash'})
 const {id}=await B('confirm',{id:q.id})
 const cid=(await M('board')).team.find(c=>c.name==='Map Courier '+RUN).id
 if((await M('board')).orders.find(o=>o.id===id).status==='open')await M('assign',{id,courier:cid})
 const b=await chromium.launch({channel:'chrome'})
 const shot=async(who,em,pass,file)=>{
  const page=await b.newPage({viewport:{width:1280,height:900}});const errs=[];page.on('pageerror',e=>errs.push(e.message))
  await page.goto(base);await page.locator('input[name=email]:visible').first().fill(em);await page.locator('input[name=password]:visible').first().fill(pass)
  await page.locator('button[data-action=login]').click()
  await page.waitForTimeout(4000);console.log(who,'liveMap elements:',await page.locator('.liveMap').count(),'| diagrams:',await page.locator('.liveMap').evaluateAll(x=>x.map(e=>e.offsetParent?'visible':'hidden in '+(e.closest('details')?'details':e.parentElement.className))))
    const map=page.locator('.liveMap').first();await map.waitFor({state:'attached',timeout:20000});const det=await map.evaluate(e=>{const d=e.closest('details');if(d)d.open=true;return !!d});await map.scrollIntoViewIfNeeded()
  await page.waitForFunction(()=>window.mapkit&&document.querySelector('.liveMap canvas, .liveMap .mk-map-view'),null,{timeout:25000})
  await page.waitForTimeout(6000)
  const info=await page.evaluate(()=>{const m=window.mapkit.maps.find(x=>x.element.closest('.liveMap'));return {maps:window.mapkit.maps.length,annotations:m?.annotations.length,overlays:m?.overlays.length,routePoints:m?.overlays[0]?.points?.length||0}})
  await map.screenshot({path:out+'/'+file})
  console.log(who,JSON.stringify(info),'errors:',errs.length?errs.slice(0,2):0)
  return {page,info}
 }
 const m=await shot('contractor',email,password,'map-contractor.png')
 // live update: move the courier, the same map moves the marker without reloading
 await C('gps',{shift,location:[32.1785,34.8850],at:Date.now()});await m.page.waitForTimeout(4000)
 const moved=await m.page.evaluate(()=>{const mm=window.mapkit.maps.find(x=>x.element.closest('.liveMap'));return mm.annotations.map(a=>a.coordinate.longitude.toFixed(4))})
 console.log('after GPS move, annotation longitudes:',moved.join(','),'| maps created:',await m.page.evaluate(()=>window.mapkit.maps.length))
 await shot('restaurant','business'+RUN+'@ui.test',PW,'map-restaurant.png')
 // Before accepting, the courier sees only distance and pay (addresses stay hidden), so accept first.
 await C('ack',{id})
 await shot('courier','courier'+RUN+'@ui.test',PW,'map-courier.png')
 await M('release',{id}).catch(()=>{});await M('cancel',{id}).catch(()=>{})
 await C('end',{}).catch(()=>{})
 await b.close()
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)})
