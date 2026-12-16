'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const project=read('DakkaMap.xcodeproj/project.pbxproj')
const ids=[...project.matchAll(/^\s*([A-F0-9]{24}) = \{isa = /gm)].map(x=>x[1])
assert.equal(ids.length,24)
assert.equal(new Set(ids).size,ids.length)
for(const id of project.match(/[A-F0-9]{24}/g))assert(ids.includes(id))
for(const file of ['DakkaMapApp.swift','Room.swift','Info.plist']){
 assert(project.includes('path = '+file+';'))
 assert(read('DakkaMap/'+file).length>100)
}
const plist=read('DakkaMap/Info.plist'),room=read('DakkaMap/Room.swift'),ui=read('DakkaMap/DakkaMapApp.swift')
assert(!plist.includes('NSAllowsArbitraryLoads'))
assert(plist.includes('NSLocalNetworkUsageDescription'))
assert(project.includes('developmentRegion = he;')&&project.includes('knownRegions = (he,en,Base,);'))
assert(!project.includes('Archived')&&!project.includes('ar.lproj'))
assert(!/[\u0600-\u06ff]/.test(ui+plist))
assert(ui.includes('private var lang: MapLanguage = .he'))
assert(ui.includes('lang == .he ? .rightToLeft : .leftToRight'))
assert(ui.indexOf('.tag(MapLanguage.he)')<ui.indexOf('.tag(MapLanguage.en)'))
const archive=JSON.parse(read('Archived/ar.json'))
const strings=[...ui.matchAll(/var (\w+): String \{ self == .he \? "([^"]+)" : "([^"]+)" \}/g)]
assert.equal(strings.length,26)
for(const [,key,he,en] of strings){
 assert(/[\u0590-\u05ff]/.test(he)&&/[A-Za-z]/.test(en)&&/[\u0600-\u06ff]/.test(archive[key]),key)
 assert.deepEqual(he.match(/%[.@0-9f]+/g),en.match(/%[.@0-9f]+/g))
}
for(const language of ['he','en']){
 const file=language+'.lproj/InfoPlist.strings'
 assert(project.includes(file))
 assert(read('DakkaMap/'+file).includes('NSLocalNetworkUsageDescription'))
}
for(const field of ['mapSnapshot','X-Room','Origin','application/json','completionHandler(nil)'])assert(room.includes(field))
for(const field of ['MapPolyline','MKDirections','openMaps','VNDetectBarcodesRequest','RoomClient.read'])assert(ui.includes(field))
console.log('PASS static Xcode project references and expected integration strings. Native build not tested.')
