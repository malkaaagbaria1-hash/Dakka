const assert=require('node:assert/strict'),fs=require('node:fs')
const pages=['terms','privacy','business-terms','fleet-terms','courier-terms','help','location','cookies','account-deletion','cancellation']
for(const page of pages){
 const html=fs.readFileSync('operations/'+page+'.html','utf8')
 assert(html.includes('dir="rtl" lang="he"')&&html.includes('<section lang="en">'),page)
 if(page!=='help')assert(html.includes('Draft for legal review'),page)
 for(const [,file] of html.matchAll(/href="\/([^"#?]+\.html)"/g))assert(fs.existsSync('operations/'+file),file)
 assert(!/[\u0600-\u06ff]/.test(html),page)
}
console.log('PASS ten Hebrew/English legal and help pages, draft notices and local page links')
