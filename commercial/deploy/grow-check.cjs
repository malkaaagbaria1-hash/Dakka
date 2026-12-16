// Grow SANDBOX connectivity check (no real money). Run on the server or locally after placing the sandbox
// credentials in <secrets>/grow.json: {"userId":"…","pageCode":"…","sandbox":true}
//   node deploy/grow-check.cjs create            → creates a ₪1 sandbox payment page and prints its URL
//   node deploy/grow-check.cjs verify <processId> → asks Grow whether that payment was completed
// Pay on the printed page with a Grow sandbox test card (see Grow's testing-environment page). Never prints secrets.
// Refuses to run when grow.json says "sandbox":false. Bit, Apple Pay and Google Pay have no sandbox: do not use them here.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const growLib=require('../local/grow.cjs')
;(async()=>{
 const [mode,arg]=process.argv.slice(2)
 const config=growLib.loadConfig()
 if(!config)throw Error('grow.json not found in DAKKA_SECRETS_DIR or local/secrets')
 if(!config.sandbox)throw Error('grow.json is not a sandbox configuration; this tool only runs against the sandbox')
 const g=growLib.grow(config)
 const state=path.join(os.tmpdir(),'dakka-grow-check.json')
 if(mode==='create'){
  const origin=process.env.DAKKA_PUBLIC_ORIGIN||'https://staging-188-191-147-129.sslip.io'
  const p=await g.createPayment({sum:100,description:'Dakka sandbox check',fullName:'Dakka Test',phone:'0501234567',
   key:'check-'+Date.now(),orderId:'sandbox-check',successUrl:origin+'/#paid',cancelUrl:origin+'/',notifyUrl:origin+'/pay/grow/notify'})
  fs.writeFileSync(state,JSON.stringify({processId:p.processId,processToken:p.processToken}),{mode:0o600})
  console.log('Sandbox payment page:',p.url)
  console.log('Then run: node deploy/grow-check.cjs verify',p.processId)
 }else if(mode==='verify'){
  const s=JSON.parse(fs.readFileSync(state,'utf8'))
  if(arg&&arg!==s.processId)throw Error('Unknown processId; run create first')
  const v=await g.verify(s.processId,s.processToken)
  console.log(v.paid?`PAID ₪${(v.sum/100).toFixed(2)} transaction ${v.transactionId} asmachta ${v.asmachta}`:'NOT PAID yet')
  process.exitCode=v.paid?0:2
 }else{console.log('Usage: node deploy/grow-check.cjs create | verify <processId>');process.exitCode=1}
})().catch(e=>{console.error('Grow check failed:',e.message);process.exitCode=1})
