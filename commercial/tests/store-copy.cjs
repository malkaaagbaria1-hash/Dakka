'use strict'
// Validate local drafts and emit only customer-facing text. Never upload.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const doc = fs.readFileSync(path.join(__dirname,'../mobile/STORE-LISTING.md'),'utf8').replaceAll('\r','')
function section(start, end) {
  const from = doc.indexOf(start)
  const to = doc.indexOf(end, from + start.length)
  assert(from >= 0 && to > from, 'Missing section ' + start)
  return doc.slice(from + start.length,to).trim()
}
const drafts = {}
for (const lang of ['HE','EN']) {
  const he = lang === 'HE'
  const localized = row => row.replaceAll(': `',' `').split(lang + ' `')[1]?.split('`')[0]
  const fields = {
    name: section('| App name (≤30) | `','`'),
    subtitle: localized(section('| Subtitle','\n')),
    promotionalText: section('**Promotional text (iOS, ≤170)**','**Description, Hebrew**').split('\n').find(x=>x.startsWith(lang+': '))?.slice(4),
    description: he ? section('**Description, Hebrew**','**Description, English**') : section('**Description, English**','**Keywords'),
    keywords: localized(section('**Keywords','**What'))
  }
  for (const [field,limit] of Object.entries({name:30,subtitle:30,promotionalText:170,description:4000,keywords:100})) {
    const value = fields[field]
    assert(value && value.length <= limit && !/[\uFFFD`]|https?:|@|TODO|\[.*\]/i.test(value), lang+' '+field)
    if(field !== 'name') assert.equal(/[א-ת]/.test(value),he)
  }
  assert(fields.description.includes('Apple Maps'))
  assert.equal(new Set(fields.keywords.split(',')).size,fields.keywords.split(',').length)
  drafts[lang] = fields
}
if(require.main === module) console.log(JSON.stringify(drafts,null,2))
