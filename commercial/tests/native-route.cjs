const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm')
const code=fs.readFileSync('operations/app.js','utf8')
const route=code.slice(code.indexOf('function nativeRoute('),code.indexOf('function showRoute('))
const test=require('node:test')
function ui(platform,available,show,offline=false){
 const parent=[],window={offlineShow:offline,Capacitor:{getPlatform:()=>platform,isPluginAvailable:name=>available&&name==='DakkaRoute',Plugins:{DakkaRoute:{show}}}}
 const el=(p,tag,textContent)=>{const b={tag,textContent,dataset:{}};p.push(b);return b}
 const render=vm.runInNewContext(route+';nativeRoute',{window,lang:'en',el})
 return (from=[32,34],to=[32.1,34.1])=>{render(parent,from,to);return parent}
}
test('no native button on Android, web, old iOS, offline or invalid coordinates',()=>{
 for(const p of ['android','web'])assert.equal(ui(p,true)().length,0)
 assert.equal(ui('ios',false)().length,0)
 assert.equal(ui('ios',true,null,true)().length,0)
 for(const at of [[91,35],[32,181],[NaN,0],null,[30]])assert.equal(ui('ios',true)(at).length,0)
})
test('one request, coordinates and language only, no identifiers',async()=>{
 const calls=[]
 const [button]=ui('ios',true,async args=>calls.push(JSON.stringify(args)))()
 await Promise.all([button.onclick(),button.onclick()])
 assert.deepEqual(calls,[JSON.stringify({a:32,b:34,c:32.1,d:34.1,lang:'en'})])
 assert.equal(button.disabled,false)
})
test('native failure leaves retry available without exposing errors',async()=>{
 const [button]=ui('ios',true,async()=>{throw Error('not for display')})()
 await button.onclick()
 assert.equal(button.textContent,'Route unavailable. Try again')
 assert.equal(button.disabled,false)
})
