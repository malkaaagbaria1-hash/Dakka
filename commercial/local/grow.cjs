'use strict'
// Grow (Meshulam) card payments — "light server" API, form-data over HTTPS.
// Docs: https://developers.grow.business/reference  (createPaymentProcess, getPaymentProcessInfo, approveTransaction, refundTransaction)
// Config: <secrets>/grow.json  {"userId":"...","pageCode":"...","sandbox":true}   (never commit, never zip)
// Security: Grow's server notification is NOT signed. We never trust it alone: every notification is confirmed by calling
// getPaymentProcessInfo with the processId+processToken we stored when creating the payment, and the paid sum must match.
const fs=require('node:fs'),path=require('node:path')

function loadConfig(env=process.env,root=path.resolve(__dirname,'..')){
 const dir=env.DAKKA_SECRETS_DIR||path.join(root,'local/secrets'),file=path.join(dir,'grow.json')
 if(!fs.existsSync(file))return null
 const c=JSON.parse(fs.readFileSync(file,'utf8'))
 if(!c.userId||!c.pageCode)throw Error('grow.json needs userId and pageCode')
 if(c.sandbox!==undefined&&typeof c.sandbox!=='boolean')throw Error('Invalid sandbox setting')
 if(env.DAKKA_GROW_BASE&&(c.sandbox!==true||!/^http:\/\/127\.0\.0\.1:\d+\/api\/light\/server\/1\.0$/.test(env.DAKKA_GROW_BASE)))throw Error('Invalid fixture endpoint')
 const base=env.DAKKA_GROW_BASE||(c.sandbox===false?'https://secure.meshulam.co.il/api/light/server/1.0':'https://sandbox.meshulam.co.il/api/light/server/1.0')
 return {userId:String(c.userId),pageCode:String(c.pageCode),sandbox:c.sandbox!==false,base}
}

// Grow rejects special characters in parameters: keep letters (incl. Hebrew), digits, spaces and a few separators.
const plain=(s,n=100)=>String(s??'').replace(/[^\p{L}\p{N} .,#:\-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,n)

// Grow requires pageField[fullName] with at least two names. Single-word business names get a neutral suffix.
function payerName(name){const n=plain(name,60);return n.split(' ').filter(Boolean).length>=2?n:((n||'Dakka')+' Business').slice(0,60)}
// Grow requires pageField[phone] to be a valid Israeli mobile number.
const israeliMobile=p=>/^05\d{8}$/.test(String(p).replace(/[^\d]/g,'').replace(/^9725/,'05'))

function grow(config,{fetchImpl=fetch}={}){
 async function call(method,fields){
  const form=new FormData()
  for(const [k,v] of Object.entries(fields))if(v!==undefined&&v!==null&&v!=='')form.append(k,String(v))
  const r=await fetchImpl(config.base+'/'+method,{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(15000)})
  const text=await r.text();let j
  try{j=JSON.parse(text)}catch{throw Error('Grow '+method+' '+r.status+' non-JSON')}
  if(!r.ok||String(j.status)!=='1')throw Object.assign(Error('Grow '+method+' failed'),{declined:r.ok&&String(j.status)==='0'})
  return j.data||{}
 }
 return {
  sandbox:config.sandbox,
  async createPayment({sum,description,fullName,phone,email,key,orderId,successUrl,cancelUrl,notifyUrl}){
   const d=await call('createPaymentProcess',{pageCode:config.pageCode,userId:config.userId,sum:(sum/100).toFixed(2),successUrl,cancelUrl,notifyUrl,
    description:plain(description),'pageField[fullName]':payerName(fullName),'pageField[phone]':String(phone).replace(/[^\d]/g,''),'pageField[email]':email||undefined,
    chargeType:1,paymentNum:1,cField1:key,cField2:orderId})
   const url=d.url||d.paymentUrl,processId=d.processId,processToken=d.processToken
   if(!url||!processId||!processToken)throw Error('Grow createPaymentProcess: unexpected response')
   const page=new URL(url)
   if(page.protocol!=='https:'||page.username||page.password||page.port||
     page.hostname!==new URL(config.base).hostname&&!(config.sandbox&&config.base.startsWith('http://127.0.0.1:')&&page.hostname==='sandbox.example'))throw Error('Unexpected checkout origin')
   return {url,processId:String(processId),processToken:String(processToken)}
  },
  // Returns {paid, sum, transactionId, transactionToken, asmachta, raw} after asking Grow directly.
  async verify(processId,processToken){
   const d=await call('getPaymentProcessInfo',{pageCode:config.pageCode,processId,processToken})
   const list=[d,...(Array.isArray(d.transactions)?d.transactions:[]),...(Array.isArray(d.transaction)?d.transaction:[])]
   const approved=list.filter(x=>x&&x.transactionId&&String(x.statusCode)==='2')
   const t=approved[0]
   if(approved.some(x=>String(x.transactionId)!==String(t.transactionId)||!/^\d+(?:\.\d{1,2})?$/.test(String(x.sum))||Number(x.sum)!==Number(t.sum)||!Number.isSafeInteger(Math.round(Number(x.sum)*100))))throw Error('Ambiguous payment amount or reference')
   return t?{paid:true,sum:Math.round(Number(t.sum)*100),transactionId:String(t.transactionId),transactionToken:String(t.transactionToken||''),asmachta:String(t.asmachta||''),raw:t}:{paid:false}
  },
  approve(n){
   const f=['transactionId','transactionToken','transactionTypeId','paymentType','sum','firstPaymentSum','periodicalPaymentSum','paymentsNum','allPaymentsNum','paymentDate','asmachta','description','fullName','payerPhone','payerEmail','cardSuffix','cardType','cardTypeCode','cardBrand','cardBrandCode','cardExp','processId','processToken']
   return call('approveTransaction',{pageCode:config.pageCode,...Object.fromEntries(f.map(k=>[k,n[k]]))})
  },
  refund({transactionId,transactionToken,sum}){return call('refundTransaction',{userId:config.userId,pageCode:config.pageCode,transactionId,transactionToken,refundSum:(sum/100).toFixed(2)})}
 }
}

// Grow's notification may arrive as form fields (data[x] or flat) or JSON. Normalise to a flat object.
function parseNotify(raw,contentType=''){
 let o={}
 if(/json/.test(contentType)||/^\s*\{/.test(raw)){try{o=JSON.parse(raw)}catch{}}
 else for(const [k,v] of new URLSearchParams(raw)){const m=/^data\[(\w+)\](?:\[(\w+)\])?$/.exec(k);if(m){if(m[2]){(o.data??={})[m[1]]??={};o.data[m[1]][m[2]]=v}else (o.data??={})[m[1]]=v}else o[k]=v}
 const d=o.data&&typeof o.data==='object'?o.data:o
 return {...d,cField1:d.cField1||d.customFields?.cField1||'',cField2:d.cField2||d.customFields?.cField2||''}
}

module.exports={loadConfig,grow,parseNotify,plain,payerName,israeliMobile}
