// Run from the repository root with node tests/legacy-feed.cjs.
const assert=require('node:assert/strict')
const html=require('node:fs').readFileSync('public/index.html','utf8')
function section(a,b){
  const start=html.indexOf(a),end=html.indexOf(b,start)
  assert(start>=0&&end>start)
  return html.slice(start,end)
}
// Exercise the shipped subscription, radius filter and controls with synthetic snapshots.
const fixture=`
const ROLE='drv',me='driver',myPos={lat:32,lng:35},RADIUS_CHOICES=[0,15],radius=15
const $=id=>document.getElementById(id),T=k=>k
const validCoord=()=>true,slackKm=()=>1,stillCovered=()=>true,distKm=(_,p)=>p.distance
const rows=[['new',1],['legacy',8],['far',30],['unknown',null]].map(([id,distance])=>({
  id,status:'open',fromGeo:distance===null?null:{distance}
}))
let all=[],active=0
function subscribe(list,mode){
  active++
  onOpenData(list,{mode,docs:mode==='all'?100:1})
  return ()=>active--
}
const api={listenNear:()=>subscribe(rows.slice(0,1),'near'),listen:()=>subscribe(rows,'all')}
${section('let includeLegacy=false','function render(){')}
${section('function renderNear(){','let leafletLoading=')}
function render(){
  refreshOpenFeed(false)
  ${section("let open=ROLE==='drv'?",'// Smart Feed:')}
  $('results').textContent=open.map(x=>x.id).join(',')
  renderNear()
}
onOpenData=(list,meta)=>{all=list;openMeta=meta}
refreshOpenFeed(true)
render()
`
module.exports=fixture
if(require.main===module){
  let button,warning
  const bar={set innerHTML(_){button=warning=null},querySelector:()=>button||null,
    insertBefore:b=>{button=b},append:w=>{warning=w}}
  const results={}
  const context={document:{getElementById:id=>id==='near'?bar:results,
    createElement:()=>({style:{},setAttribute(k,v){this[k]=v},focus(){}})}}
  const vm=require('node:vm')
  vm.runInNewContext(fixture,context)
  for(const enabled of [false,true,false,true,false]){
    assert.equal(results.textContent,enabled?'new,legacy':'new')
    assert.equal(button['aria-pressed'],String(enabled))
    assert.equal(Boolean(warning),enabled)
    assert.equal(vm.runInNewContext('active',context),1)
    button.onclick()
  }
  console.log('Legacy feed toggle, local distance, cap warning and listener cleanup passed')
}
