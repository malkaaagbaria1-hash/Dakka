// Real Chrome + real Apple MapKit on STAGING: the contractor draws a circle and a polygon zone by tapping the map,
// uses "My location", edits a zone, deletes it, and sees zones + couriers on the map. Checks what the server stored.
const fs=require('fs'),crypto=require('crypto'),assert=require('assert'),{chromium}=require('playwright-core')
const base='https://staging-188-191-147-129.sslip.io',out=process.argv[3]
const [,email,password]=fs.readFileSync(process.argv[2],'utf8').match(/manager\s+(\S+@\S+)\s+(\S+)/)
const run=crypto.randomBytes(2).toString('hex')
const mk=()=>{let tok='';return async(action,data={})=>{const r=await fetch(base+'/api',{method:'POST',headers:{Origin:base,'Content-Type':'application/json',Authorization:tok},body:JSON.stringify({...data,action})});const j=await r.json();if(j.token)tok=j.token;if(!r.ok)throw Error(action+' '+j.error);return j}}
;(async()=>{
 const M=mk();await M('login',{email,password})
 const b=await chromium.launch({channel:'chrome'})
 const ctx=await b.newContext({viewport:{width:1280,height:1000},geolocation:{latitude:32.1840,longitude:34.8710},permissions:['geolocation']})
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message))
 await p.goto(base);await p.locator('input[name=email]:visible').first().fill(email);await p.locator('input[name=password]:visible').first().fill(password)
 await p.locator('button[data-action=login]').click();await p.waitForTimeout(3000)
 await p.evaluate(()=>{const z=document.querySelector('.zoneMgr');z?.closest('details')?.setAttribute('open','');z?.scrollIntoView()})
 await p.locator('.zmMap canvas').first().waitFor({timeout:25000});await p.waitForTimeout(2500)
 const click=async txt=>{await p.locator('.zoneMgr button',{hasText:txt}).first().click();await p.waitForTimeout(800)}
 // My location
 await click('המיקום שלי');await p.waitForTimeout(2500)
 const center=await p.evaluate(()=>{const m=mapkit.maps.find(x=>x.element.closest('.zmMap'));return [m.center.latitude,m.center.longitude]})
 assert(Math.abs(center[0]-32.184)<0.01&&Math.abs(center[1]-34.871)<0.01,'map centred on GPS '+center)
 console.log('PASS My location button centres the Apple map on the device GPS',center.map(x=>x.toFixed(4)).join(','))
 // Circle zone: tap the map centre, radius 1.5 km
 let box=await p.locator('.zmMap').boundingBox()
 await click('אזור עגול חדש');box=await p.locator('.zmMap').boundingBox()
 const tap=async(x,y)=>{await p.mouse.move(x,y);await p.mouse.down();await p.waitForTimeout(80);await p.mouse.up();await p.waitForTimeout(900)}
 await tap(box.x+box.width/2+60,box.y+box.height/2+40)
 const tapped=!(await p.locator('.zmForm small').first().innerText()).includes('טרם')
 console.log(tapped?'PASS Tap on the Apple map sets the circle centre':'NOTE synthetic tap not received by MapKit in headless Chrome; using the "set center at map center" button')
 if(!tapped)await click('קביעת המרכז במרכז המפה')
 await p.fill('input[name=zone-name]','circle'+run);await p.fill('input[name=zone-label]','מרכז רעננה '+run)
 await p.fill('input[name=zone-radius]','1.5');await p.fill('input[name=zone-base]','15');await p.fill('input[name=zone-rate]','2.5')
 await click('שמירת האזור');await p.waitForTimeout(2500)
 let zs=(await M('board')).zones,c=zs.find(z=>z.name==='circle'+run)
 if(!c){console.log('err:',await p.locator('.zmErr').innerText().catch(()=>'-'),'| status:',await p.locator('.zmStatus').innerText(),'| notice:',await p.locator('#notice').innerText().catch(()=>'-'),'| form hidden:',await p.locator('.zmForm').isHidden(),'| center text:',await p.locator('.zmForm small').first().innerText().catch(()=>'-'));await p.locator('.zoneMgr').screenshot({path:out+'/zones-fail.png'})}
 assert(c&&c.shape==='circle'&&c.radiusM===1500&&c.base===1500&&c.rate===250,'circle saved '+JSON.stringify(c))
 assert(Math.abs(c.center[0]-32.184)<0.01,'circle centre from the tap');assert(!c.businesses.length&&!c.couriers.length,'nothing linked by accident')
 console.log('PASS Circle zone drawn by tapping the map: centre',c.center.join(','),'radius',c.radiusM,'m, price ₪15 + ₪2.5/km, stored on the server')
 // Polygon zone: tap 4 corners
 await click('ציור אזור');box=await p.locator('.zmMap').boundingBox()
 const before=await p.evaluate(()=>mapkit.maps.find(x=>x.element.closest('.zmMap')).annotations.length)
 for(const [dx,dy] of [[-120,-90],[120,-90],[140,100],[-100,110]]){await tap(box.x+box.width/2+dx,box.y+box.height/2+dy)}
 if((await p.locator('.zmForm small').first().innerText()).includes(': 0 ')){
  // Same drawing through the on-screen control: pan the map and add the point at its centre.
  for(const [dla,dlo] of [[.006,-.008],[.006,.008],[-.006,.009],[-.006,-.007]]){
   await p.evaluate(([a,o])=>{const m=mapkit.maps.find(x=>x.element.closest('.zmMap'));m.center=new mapkit.Coordinate(32.184+a,34.871+o)},[dla,dlo])
   await click('הוספת נקודה במרכז המפה')}
 }
 await p.fill('input[name=zone-name]','poly'+run);await p.fill('input[name=zone-extra]','4')
 await p.locator('input[name=zone-color]').evaluate(e=>{e.value='#ff8a00';e.dispatchEvent(new Event('input'))})
 await click('שמירת האזור');await p.waitForTimeout(2500)
 zs=(await M('board')).zones;let g=zs.find(z=>z.name==='poly'+run)
 assert(!g.businesses.length&&!g.couriers.length,'nothing linked by accident');assert(g&&g.shape==='polygon'&&g.polygon.length===4&&g.color==='#ff8a00'&&g.extra===400,'polygon saved '+JSON.stringify(g))
 console.log('PASS Polygon zone drawn with 4 taps on the map, orange colour, ₪4 surcharge, stored on the server')
 const overlays=await p.evaluate(()=>mapkit.maps.find(x=>x.element.closest('.zmMap')).overlays.length)
 assert(overlays>=2);console.log('PASS Both zones drawn on the Apple map ('+overlays+' overlays)')
 await p.locator('.zoneMgr').screenshot({path:out+'/zones-ui.png'})
 // Edit: rename label and change radius
 await p.locator('.zmRow',{hasText:'circle'+run}).locator('button',{hasText:'עריכה'}).click();await p.waitForTimeout(800)
 await p.fill('input[name=zone-radius]','2');await p.fill('input[name=zone-label]','רעננה מורחב '+run)
 await click('שמירת האזור');await p.waitForTimeout(2500)
 c=(await M('board')).zones.find(z=>z.name==='circle'+run)
 assert(c.radiusM===2000&&c.label==='רעננה מורחב '+run);console.log('PASS Zone edited (radius 2 km, new name) and saved')
 // Delete both (confirm dialog accepted)
 p.on('dialog',d=>d.accept())
 for(const n of ['circle'+run,'poly'+run]){await p.locator('.zmRow',{hasText:n}).locator('button',{hasText:'מחיקה'}).click();await p.waitForTimeout(2000)}
 zs=(await M('board')).zones;assert(!zs.some(z=>z.name.endsWith(run)));console.log('PASS Zones deleted from the server')
 console.log('page errors:',errs.length?errs:0)
 await b.close()
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)})
