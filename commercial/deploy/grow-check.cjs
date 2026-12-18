'use strict'
// Sandbox operator CLI. Use an access-controlled secrets directory and test cards only.
// Store the checkout URL there too, since it can contain a payment session identifier.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const growLib=require('../local/grow.cjs')
const origin='https://staging-188-191-147-129.sslip.io'
const base='https://sandbox.meshulam.co.il/api/light/server/1.0'
async function check([mode,arg],env,request=fetch){
 if(env.DAKKA_GROW_BASE||env.DAKKA_PUBLIC_ORIGIN&&env.DAKKA_PUBLIC_ORIGIN!==origin)throw Error('environment')
 if(!env.DAKKA_SECRETS_DIR||!path.isAbsolute(env.DAKKA_SECRETS_DIR))throw Error('directory')
 const root=fs.realpathSync(env.DAKKA_SECRETS_DIR)
 const cfg=JSON.parse(fs.readFileSync(path.join(root,'grow.json'),'utf8'))
 if(cfg.sandbox!==true||!cfg.userId||!cfg.pageCode)throw Error('configuration')
 const g=growLib.grow({userId:cfg.userId,pageCode:cfg.pageCode,sandbox:true,base},{
  fetchImpl:(url,opts)=>request(url,{...opts,redirect:'error'})
 })
 const dir=path.join(root,'grow-checks')
 if(!fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700})
 const stat=fs.lstatSync(dir)
 if(!stat.isDirectory()||process.platform!=='win32'&&(stat.uid!==process.getuid()||(stat.mode&0o077)))throw Error('directory')
 const owner=crypto.createHash('sha256').update(JSON.stringify([cfg.userId,cfg.pageCode])).digest('hex')
 if(mode==='create'){
  const ref=crypto.randomUUID()
  const p=await g.createPayment({sum:100,description:'Dakka sandbox check',fullName:'Dakka Test',phone:'0501234567',
   key:'check-'+ref,orderId:'sandbox-check',successUrl:origin+'/#paid',cancelUrl:origin+'/',notifyUrl:origin+'/pay/grow/notify'})
  const page=new URL(p.url)
  if(page.origin!==new URL(base).origin||page.username||page.password)throw Error('checkout origin')
  fs.writeFileSync(path.join(dir,ref+'.json'),JSON.stringify({owner,processId:p.processId,processToken:p.processToken}),{mode:0o600,flag:'wx'})
  fs.writeFileSync(path.join(dir,ref+'.url.txt'),page.href,{mode:0o600,flag:'wx'})
  return {ref}
 }else if(mode==='verify'){
  if(!/^[0-9a-f-]{36}$/.test(arg))throw Error('reference')
  const file=path.join(dir,arg+'.json')
  if(!fs.lstatSync(file).isFile())throw Error('record')
  const s=JSON.parse(fs.readFileSync(file,'utf8'))
  if(s.owner!==owner||!s.processId||!s.processToken)throw Error('record')
  const v=await g.verify(s.processId,s.processToken)
  if(v.paid){
   const rows=[v.raw,...[v.raw.transactions,v.raw.transaction].filter(Array.isArray).flat()]
   const approved=rows.filter(t=>t&&t.transactionId&&String(t.statusCode)==='2')
   if(v.sum!==100||!approved.length||approved.some(t=>String(t.transactionId)!==v.transactionId||!/^1(?:\.0{1,2})?$/.test(String(t.sum))))throw Error('amount')
  }
  return {paid:v.paid}
 }
 throw Error('usage')
}
module.exports={check}
if(require.main===module)check(process.argv.slice(2),process.env).then(({ref,paid})=>{
 if(ref)console.log('Private checkout file in grow-checks/'+ref+'.url.txt\nThen run node deploy/grow-check.cjs verify '+ref)
 else {console.log(paid?'Sandbox ILS 1.00 verified':'Sandbox payment pending');process.exitCode=paid?0:2}
}).catch(()=>{console.error('Sandbox check failed. Check the private configuration, reference, sandbox response and exact amount.');process.exitCode=1})
