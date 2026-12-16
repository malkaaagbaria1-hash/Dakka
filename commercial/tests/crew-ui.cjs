// Real Chrome on STAGING: contractor adds a time-of-day price rule and a courier bonus from the UI;
// courier signs with the finger (pointer drawing) and delivers; contractor opens the signature; panels render.
const fs=require('fs'),assert=require('assert'),{chromium}=require('playwright-core')
const base='https://staging-188-191-147-129.sslip.io',out=process.argv[3]
const [,email,password]=fs.readFileSync(process.argv[2],'utf8').match(/manager\s+(\S+@\S+)\s+(\S+)/)
const {run:RUN,pw:PW}=JSON.parse(fs.readFileSync(out+'/map-acc.json','utf8'))
const mk=()=>{let tok='';return async(action,data={})=>{const r=await fetch(base+'/api',{method:'POST',headers:{Origin:base,'Content-Type':'application/json',Authorization:tok},body:JSON.stringify({...data,action})});const j=await r.json();if(j.token)tok=j.token;if(!r.ok)throw Error(action+' '+j.error);return j}}
const ok=m=>console.log('PASS '+m)
;(async()=>{
 const M=mk(),C=mk(),B=mk()
 await M('login',{email,password});await C('login',{email:'courier'+RUN+'@ui.test',password:PW});await B('login',{email:'business'+RUN+'@ui.test',password:PW})
 const board=await M('board'),rules0={reply:120,radius:0,noDecline:false,photo:false,...(board.rules||{})}
 const cid=board.team.find(c=>c.name==='Map Courier '+RUN).id
 // Finish deliveries left by earlier map tests (the courier may be at the jobs limit), and clean up earlier test data.
 await M('fleetRules',{...rules0,signature:false})
 await M('timePricing',{rules:(board.timeRules||[]).filter(r=>!r.label.startsWith('UI test '))})
 for(const x of (await M('board')).adjustments.filter(a=>a.reason.startsWith('UI bonus ')&&!a.settled))await M('payAdjust',{remove:x.id})
 const pins0=new Map((await B('board')).orders.map(o=>[o.id,o.pin]))
 for(const o of (await C('board')).orders.filter(o=>['assigned','picked'].includes(o.status))){
  if(o.status==='assigned'){if(!o.accepted)await C('ack',{id:o.id});await C('pick',{id:o.id})}
  await C('deliver',{id:o.id,pin:pins0.get(o.id),collected:true})
 }
 const b=await chromium.launch({channel:'chrome'})
 const login=async(em,pw,vp)=>{const p=await b.newPage({viewport:vp,hasTouch:vp.width<500});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.errs=errs
  await p.goto(base);await p.locator('input[name=email]:visible').first().fill(em);await p.locator('input[name=password]:visible').first().fill(pw)
  await p.locator('button[data-action=login]').click();await p.waitForTimeout(3500);return p}
 const openPanel=async(p,text)=>{await p.locator('details > summary',{hasText:text}).first().click();await p.waitForTimeout(400)}
 const clickIn=async(p,panelText,btnText)=>{await p.locator('details',{has:p.locator('summary',{hasText:panelText})}).locator('button',{hasText:btnText}).first().click();await p.waitForTimeout(2500)}
 // 1. Contractor: time rule + bonus through the UI.
 const m=await login(email,password,{width:1280,height:950})
 await openPanel(m,'תמחור לפי שעות')
 await m.fill('input[name=trLabel]','UI test '+RUN);await m.fill('input[name=trFrom]','00:00');await m.fill('input[name=trTo]','23:59');await m.fill('input[name=trExtra]','3')
 await clickIn(m,'תמחור לפי שעות','הוספת כלל')
 let tr=(await M('board')).timeRules;assert(tr.some(r=>r.label==='UI test '+RUN&&r.extra===300&&r.days.length===7))
 const q=await B('quote',{channel:'fleet',from:[32.1808,34.8743],to:[32.1880,34.8790],pickup:'Ahuza 120',dropoff:'Test',zone:'sharon',vehicle:'any',payment:'unpaid'})
 assert(q.timeRule&&q.timeRule.includes('UI test '+RUN),'quote shows the time rule '+q.timeRule)
 ok('Time-of-day rule added from the contractor screen; the next quote includes it ('+q.timeRule+')')
 await openPanel(m,'בונוסים וניכויים')
 const adjBox=m.locator('details',{has:m.locator('summary',{hasText:'בונוסים וניכויים'})})
 await adjBox.locator('select').first().selectOption(cid)
 await m.fill('input[name=adjAmount]','12.5');await m.fill('input[name=adjReason]','UI bonus '+RUN)
 await clickIn(m,'בונוסים וניכויים','הוספה')
 const adj=(await C('board')).adjustments.find(a=>a.reason==='UI bonus '+RUN);assert(adj&&adj.amount===1250)
 ok('Courier bonus ₪12.50 added from the contractor screen and visible to the courier')
 // 2. Signature required: courier draws with the finger and delivers.
 await M('fleetRules',{...rules0,signature:true})
 const {id}=await B('confirm',{id:q.id})
 {const sh=(await C('board')).me.shift;await C('gps',{shift:sh,location:[32.1800,34.8750],at:Date.now()})}
 if((await M('board')).orders.find(o=>o.id===id).status==='open')await M('assign',{id,courier:cid})
 await C('ack',{id});await C('pick',{id})
 const pin=(await B('board')).orders.find(o=>o.id===id).pin
 const c=await login('courier'+RUN+'@ui.test',PW,{width:390,height:844})
 const card=c.locator('article',{has:c.locator('canvas.sigPad')}).first()
 await card.scrollIntoViewIfNeeded()
 await card.locator('input').first().fill(pin)
 await card.locator('button[data-action=deliver]').click();await c.waitForTimeout(1500)
 assert.equal((await M('board')).orders.find(o=>o.id===id).status,'picked','blocked without signature')
 const pad=await card.locator('canvas.sigPad').boundingBox()
 await c.mouse.move(pad.x+30,pad.y+pad.height*0.7);await c.mouse.down()
 for(let i=1;i<=24;i++)await c.mouse.move(pad.x+30+i*12,pad.y+pad.height*(0.7-0.4*Math.sin(i/4)))
 await c.mouse.up()
 await card.locator('input').first().fill(pin)
 await card.screenshot({path:out+'/sign-courier.png'})
 await card.locator('button[data-action=deliver]').click();await c.waitForTimeout(3000)
 const done=(await M('board')).orders.find(o=>o.id===id)
 assert.equal(done.status,'delivered');assert.equal(done.signed,true)
 const proof=await B('proof',{id});assert(proof.signature.startsWith('data:image/png;base64,'))
 ok('Courier phone screen: delivery refused without a signature, then signed with the finger and delivered; signature stored ('+Math.round(proof.signature.length/1024)+' KB)')
 // 3. Contractor opens the signature and sees the panels.
 await m.reload();await m.waitForTimeout(3500)
 const sig=m.locator('article',{hasText:id.slice(0,8)}).locator('button',{hasText:'צפייה בחתימה'}).first()
 if(await sig.count()){await sig.click();await m.waitForTimeout(1500);assert(await m.locator('img.sigImg').count()>0);ok('Contractor opens the recipient signature on the order card')}
 else console.log('NOTE order card not on the first screen; signature checked through the API above')
 for(const t of ['מזומן אצל שליחים','בונוסים וניכויים','נוכחות ושעות משמרת','תמחור לפי שעות'])assert(await m.locator('summary',{hasText:t}).count()>0,t)
 await openPanel(m,'נוכחות ושעות משמרת')
 await m.locator('details',{has:m.locator('summary',{hasText:'נוכחות ושעות משמרת'})}).screenshot({path:out+'/attendance.png'})
 ok('Contractor panels render: cash held by couriers, bonuses/deductions, attendance, pricing by hours')
 console.log('page errors:',[...m.errs,...c.errs].length?[...m.errs,...c.errs]:0)
 // Clean up the test rule, the open bonus and the signature requirement.
 await M('timePricing',{rules:tr.filter(r=>r.label!=='UI test '+RUN)})
 await M('payAdjust',{remove:adj.id});await M('fleetRules',{...rules0,signature:false})
 await b.close()
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)})
