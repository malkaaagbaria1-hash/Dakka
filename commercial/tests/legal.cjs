const assert=require('node:assert/strict'),fs=require('node:fs')
const pages=['terms','privacy','business-terms','fleet-terms','courier-terms','help','location','cookies','account-deletion','cancellation']
for(const page of pages){
 const html=fs.readFileSync('operations/'+page+'.html','utf8')
 const version=fs.readFileSync('local/server.cjs','utf8').match(/const LEGAL_VERSION='([^']+)'/)[1]
 assert(html.includes(version)&&fs.readFileSync('functions/operations.js','utf8').includes("consent:'"+version+"'"))
 if(page==='privacy')assert(html.includes('on-screen signature')&&html.includes('חתימה על המסך'))
 assert(html.includes('dir="rtl" lang="he"')&&html.includes('<section lang="en">'),page)
 if(page!=='help')assert(html.includes('Draft for legal review'),page)
 for(const [,file] of html.matchAll(/href="\/([^"#?]+\.html)"/g))assert(fs.existsSync('operations/'+file),file)
 assert(!/[\u0600-\u06ff]/.test(html),page)
}
console.log('PASS ten Hebrew/English legal and help pages, draft notices and local page links')
