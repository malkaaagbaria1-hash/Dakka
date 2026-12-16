'use strict'
const {chromium}=require('playwright-core')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),port='4194',desktop='http://127.0.0.1:'+port
const action=(p,key)=>p.locator('[data-action="'+key+'"]').first().click()
const wait=(p,s)=>p.locator(s).first().waitFor()
const results=[]
const pass=label=>{results.push('PASS '+label);console.log(results.at(-1))}

// Read clean rendered modules directly. The short IPv4 links use QR versions 4/5,
// byte mode, M correction, two equal data blocks. No camera or online decoder.
function decode(m){
 const n=m.length
 assert([33,37].includes(n))
 const format=m.slice(n-5).reduce((v,row,i)=>v|(row[8]<<i),0) ^ (0x5412>>10)
 assert.equal(format>>3,0)
 const bits=[]
 let up=true
 for(let x=n-1;x>0;x-=2){
  if(x===6)x--
  for(let i=0;i<n;i++){
   const r=up?n-1-i:i
   for(const c of [x,x-1]){
    if(r===6||c===6||(r<9&&c<9)||(r<9&&c>=n-8)||(r>=n-8&&c<9)||
       (Math.abs(r-n+7)<=2&&Math.abs(c-n+7)<=2))continue
    const b=[(r+c)%2,r%2,c%3,(r+c)%3,((r>>1)+Math.floor(c/3))%2,
     r*c%2+r*c%3,(r*c%2+r*c%3)%2,(r*c%3+(r+c)%2)%2][format]
    bits.push(m[r][c]^(b===0?1:0))
   }
  }
  up=!up
 }
 const data=[]
 for(let block=0;block<2;block++)for(let i=0;i<(n===33?32:43);i++){
  const at=16*i+block*8
  data.push(...bits.slice(at,at+8))
 }
 const read=k=>data.splice(0,k).reduce((a,b)=>a*2+b,0)
 assert.equal(read(4),4)
 return String.fromCharCode(...Array.from({length:read(8)},()=>read(8)))
}
async function main(){
 const server=spawn(process.execPath,['local/server.cjs','--lan'],{cwd:root,
  env:{...process.env,PORT:port},stdio:['ignore','pipe','inherit'],windowsHide:true})
 let browser
 try{
  await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('No private network on port 4194')),12000)
   server.once('error',reject)
   server.once('exit',()=>{clearTimeout(timeout);reject(Error('LAN test server exited'))})
   server.stdout.on('data',chunk=>{if(chunk.toString().includes('Scan the QR')){clearTimeout(timeout);resolve()}})
  })
  const {phoneURL}=await (await fetch(desktop+'/join.json')).json()
  const lan=new URL(phoneURL)
  assert(lan.port===port&&lan.protocol==='http:'&&Object.values(require('node:os').networkInterfaces()).flat()
   .some(a=>!a.internal&&a.address===lan.hostname))
  const room=new URLSearchParams(lan.hash.slice(1)).get('room')
  assert(room&&room.length>=24)
  const api=(key,origin=lan.origin)=>fetch(lan.origin+'/api',{method:'POST',
   headers:{Origin:origin,'X-Room':key},body:JSON.stringify({action:'board'})})
  for(const asset of ['join.svg','join.json'])assert.equal((await fetch(lan.origin+'/'+asset)).status,404)
  for(const key of ['','wrong'])assert.equal((await api(key)).status,403)
  assert.equal((await api(room,desktop)).status,403)
  assert.equal((await api(room)).status,401)
  const snapshot=async key=>fetch(lan.origin+'/api',{method:'POST',headers:{Origin:lan.origin,'X-Room':key,'Content-Type':'application/json'},body:JSON.stringify({action:'mapSnapshot'})})
  assert.equal((await snapshot('wrong')).status,403)
  assert.equal((await (await snapshot(room)).json()).couriers.length,2)
  pass('Desktop-only invitation, denied missing/wrong room, mismatched origin and missing session')
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--no-proxy-server']})
  const errors=[]
  async function open(url,mobile){
   const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1360,height:960},
    isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',permissions:[]})
   await ctx.route('**/*',route=>{
    if(new URL(route.request().url()).origin!==new URL(url).origin){errors.push('external request');return route.abort()}
    return route.continue()
   })
   const p=await ctx.newPage()
   p.on('pageerror',e=>errors.push(e.name))
   p.setDefaultTimeout(10000)
   await p.goto(url)
   await wait(p,'.quick')
   return p
  }
  const business=await open(desktop,false)
  await action(business,'phones')
  const image=business.locator('dialog img')
  await image.waitFor()
  const matrix=await image.evaluate(async img=>{
   await img.decode()
   const svg=await (await fetch(img.src)).text()
   const n=+svg.match(/viewBox="0 0 (\d+)/)[1]
   const canvas=document.createElement('canvas')
   canvas.width=canvas.height=n*8
   const ctx=canvas.getContext('2d')
   ctx.drawImage(img,0,0,n*8,n*8)
   const pixels=ctx.getImageData(0,0,n*8,n*8).data
   return Array.from({length:n-8},(_,r)=>Array.from({length:n-8},(_,c)=>pixels[4*((r*8+36)*n*8+c*8+36)]<128?1:0))
  })
  const decoded=decode(matrix)
  assert(decoded===phoneURL,'QR differs from join.json')
  pass('Offline QR decode from rendered pixels matches join.json exactly')
  await business.keyboard.press('Escape')
  const driver=await open(decoded,true)
  assert(driver.url()===lan.origin+'/')
  assert.equal(await driver.locator('[data-action=phones]').count(),0)
  await action(business,'business')
  await action(driver,'Driver • Fleet')
  await wait(driver,'.stats')
  await driver.reload()
  await wait(driver,'.stats')
  pass('Mobile viewport joined via QR using physical network interface, fragment removed, session survives reload')
  await action(business,'quote')
  await action(business,'confirm')
  await wait(driver,'[data-action=ack]')
  await driver.waitForFunction(()=>document.querySelector('#notice').textContent.includes('●'))
  assert.equal(await driver.locator('code').count(),0)
  const pin=await business.locator('code').first().innerText()
  pass('Desktop merchant assignment triggers in-app notification, PIN hidden from courier')
  await business.context().setOffline(true)
  await business.waitForFunction(()=>!navigator.onLine)
  await action(driver,'ack')
  await action(driver,'pick')
  await wait(driver,'[data-status=picked]')
  const snap=await (await snapshot(room)).json()
  assert.equal(snap.orders[0].status,'picked')
  assert.equal(snap.couriers.find(c=>c.id===snap.orders[0].courier).name,'Driver 01')
  assert(!JSON.stringify(snap).includes(pin)&&!('phone' in snap.orders[0]))
  pass('MapKit snapshot restricted to room, two courier locations, assignment, no PIN/contact')
  assert.equal(await business.locator('[data-status=picked]').count(),0)
  await business.context().setOffline(false)
  await wait(business,'[data-status=picked]')
  await driver.locator('[name=pin]').first().fill(pin)
  await driver.locator('[name=collected]').first().check()
  await action(driver,'deliver')
  await wait(business,'[data-status=delivered]')
  await wait(driver,'[data-status=delivered]')
  assert.deepEqual(errors,[])
  pass('Offline merchant resyncs after pickup, delivery visible on both contexts without external requests')
  fs.writeFileSync(path.join(root,'evidence/lan.txt'),results.join('\n')+'\nChrome contexts on one computer, simulated data only. No physical phone tested.\n')
 }finally{
  await browser?.close()
  if(server.exitCode===null&&server.signalCode===null){const end=once(server,'close');server.kill();await end}
 }
}
main().catch(e=>{console.error(String(e.stack).replace(/#room=[\w-]+/g,'#room=[redacted]'));process.exitCode=1})
