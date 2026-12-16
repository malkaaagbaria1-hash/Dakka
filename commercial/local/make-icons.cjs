'use strict'
// Renders the Dakka app icons from operations/favicon.svg with local Chrome.
// Usage: node local/make-icons.cjs   (needs playwright-core + Google Chrome)
const fs=require('node:fs'),path=require('node:path')
const {chromium}=require('playwright-core')
const ops=path.resolve(__dirname,'../operations'),store=path.resolve(__dirname,'../store/icons')
const mark=fs.readFileSync(path.join(ops,'favicon.svg'),'utf8')
// scale = share of the canvas used by the mark; maskable/adaptive icons need a safe zone (~62%).
const targets=[
 [path.join(ops,'icon-192.png'),192,.74,true],
 [path.join(ops,'icon-512.png'),512,.74,true],
 [path.join(ops,'icon-maskable-512.png'),512,.6,false],
 [path.join(ops,'apple-touch-icon.png'),180,.7,false],
 [path.join(store,'app-store-1024.png'),1024,.66,false],
 [path.join(store,'google-play-512.png'),512,.66,false],
 [path.join(store,'android-adaptive-foreground-432.png'),432,.56,false,true]
]
;(async()=>{
 fs.mkdirSync(store,{recursive:true})
 const browser=await chromium.launch({channel:'chrome',headless:true})
 const page=await browser.newPage()
 for(const [file,size,scale,rounded,transparent] of targets){
  await page.setViewportSize({width:size,height:size})
  const bg=transparent?'transparent':'radial-gradient(circle at 70% 18%,#2a1b4d 0,transparent 55%),radial-gradient(circle at 15% 90%,#1d3310 0,transparent 50%),#0B0B0B'
  await page.setContent('<html><body style="margin:0;background:transparent"><div style="width:'+size+'px;height:'+size+'px;display:grid;place-items:center;background:'+bg+';border-radius:'+(rounded?size*.22:0)+'px"><div style="width:'+size*scale+'px;height:'+size*scale+'px">'+mark.replace('<svg ','<svg width="100%" height="100%" ')+'</div></div></body></html>')
  await page.screenshot({path:file,omitBackground:true})
  console.log('wrote',path.relative(process.cwd(),file))
 }
 await browser.close()
})().catch(e=>{console.error(e);process.exitCode=1})
