'use strict'
// No external credentials, network calls or real charges.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {check}=require('../deploy/grow-check.cjs')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dakka-check-'))
const config=fields=>fs.writeFileSync(path.join(dir,'grow.json'),JSON.stringify({userId:'synthetic',pageCode:'fixture',...fields}))
const env={DAKKA_SECRETS_DIR:dir}
let count=0,sum='1.00',paid=true,host='sandbox.meshulam.co.il'
async function fixture(url,options){
 count++
 assert.equal(options.redirect,'error')
 assert.equal(new URL(url).origin,'https://sandbox.meshulam.co.il')
 const form=options.body
 let data
 if(url.endsWith('/createPaymentProcess')){
  assert.equal(form.get('sum'),'1.00')
  for(const f of ['successUrl','cancelUrl','notifyUrl'])assert.equal(new URL(form.get(f)).origin,'https://staging-188-191-147-129.sslip.io')
  data={processId:String(count),processToken:'test'+count,url:'https://'+host+'/checkout/'+count}
 }else{
  assert(url.endsWith('/getPaymentProcessInfo'))
  assert.equal(form.get('processToken'),'test'+form.get('processId'))
  data=paid?{transactionId:'fixture',sum,statusCode:'2'}:{}
 }
 return Response.json({status:1,data})
}
;(async()=>{
 const run=(ref,e=env)=>check(ref?['verify',ref]:['create'],e,fixture)
 for(const sandbox of [undefined,false,'true','false',1]){
  config({sandbox})
  await assert.rejects(run(),/configuration/)
 }
 config({sandbox:true})
 await assert.rejects(run(null,{...env,DAKKA_GROW_BASE:'https://example.invalid'}),/environment/)
 await assert.rejects(run(null,{...env,DAKKA_PUBLIC_ORIGIN:'https://dakka.co.il'}),/environment/)
 await assert.rejects(run('../unrelated'),/reference/)
 assert.equal(count,0)
 const [a,b]=await Promise.all([run(),run()])
 assert.notEqual(a.ref,b.ref)
 for(const {ref} of [a,b]){
  const file=path.join(dir,'grow-checks',ref+'.url.txt')
  assert(!fs.readFileSync(file,'utf8').includes('processToken'))
  assert.deepEqual(await run(ref),{paid:true})
 }
 paid=false
 assert.deepEqual(await run(a.ref),{paid:false})
 paid=true
 for(sum of ['1.01','0.99','unknown','1.004','0.999'])await assert.rejects(run(b.ref),/amount/)
 host='example.invalid'
 await assert.rejects(run(),/checkout origin/)
 config({sandbox:true,userId:'different'})
 await assert.rejects(run(a.ref),/record/)
 console.log('PASS sandbox-only hosts, redirect refusal, parallel references, tenant change, exact payment and pending fixtures')
})().catch(e=>{console.error(e);process.exitCode=1})
