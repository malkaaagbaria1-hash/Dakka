# خرائط Apple في عرض دقيقة

المسار المحلي التوضيحي يعمل دون حساب Apple. يظل زر Apple Maps مخفيًا ما دامت قيمة `window.dakkaAppleToken` في `operations/apple-config.js` فارغة. عند تهيئة الرمز تظهر إمكانية فتح الخريطة، وتبدأ الطلبات الخارجية بعد اختيار الزر فقط. يتطلب ذلك اتصالًا بالإنترنت وقد يستهلك حصة من خدمة Apple. استعمل نقاطًا تجريبية بلا بيانات زبائن في هذا العرض.

## التهيئة

1. أنشئ رمز MapKit JS عامًا ومقيدًا بالأصل المخصص للعرض وفق [تعليمات Apple لإنشاء رمز الخرائط](https://developer.apple.com/documentation/mapkitjs/creating-a-maps-token). احرص على تطابق الأصل الذي يستخدمه الهاتف أيضًا. لا تضع مفتاح توقيع أو ملف p8 أو كلمة مرور في الواجهة. الرمز مرئي لكل من يستطيع فتح العرض. لا تعتمد على عمل رمز مقيد بنطاق عند فتح ملف HTML مباشرة أو استخدام عنوان LAN مختلف.
2. اضبط المتغير في ملف الإعدادات وأعد بناء الملف المستقل إن استخدمته. تأكد من أن إصدار الملف للتوزيع لا يتضمن أي رمز مخصّص لبيئة أخرى. يحمّل الزر MapKit JS 6 ومكتبتي services وfull-map. توضّح [وثائق التحميل وسياسة المحتوى](https://developer.apple.com/documentation/mapkitjs/loading-the-latest-version-of-mapkit-js) متطلبات النطاقات. يحتاج السكربت إلى نطاق cdn.apple-mapkit.com ومصادر Apple الفرعية، وتحتاج الصور والاتصالات والعمال إلى https://*.apple-mapkit.com وblob:، والإطارات إلى https://*.apple-mapkit.com. يستخدم العرض nonce من أول عنصر script يحمل هذه الخاصية عند توفره.
3. اختر الزر بعد التحقق من صلاحية مشاركة نقاط العرض التجريبية. تُعرض النقاط المتاحة، وتُحسب المسافة وزمن القيادة عند وجود نقطتي بداية ونهاية. تعرض [خدمة الاتجاهات](https://developer.apple.com/documentation/mapkitjs/directions/route) مسارًا تقديريًا ولا تغيّر سعر الطلب أو مدة التوصيل في النظام. [زمن القيادة](https://developer.apple.com/documentation/mapkitjs/route/expectedtraveltime) لا يشمل تجهيز الطلب وانتظار المطعم. لا يطلب العرض موقع الهاتف من Apple.

## تحديث النقاط

احتفظ بنفس عنصر الأب وأعد استدعاء `appleMap(parent,markers,route,lang)` لتحديث العلامات والنافذة المفتوحة. لا يتكرر طلب الاتجاهات عند تغيّر علامة السائق فقط. عند تبديل الحساب مرّر `appleMap(parent,[],null,lang)` لإغلاق النافذة ومسح الحالة. عند إغلاق النافذة يتوقف تحديثها وتُلغى طلبات الاتجاهات المعلقة.

## فحص محلي دون اتصال

نُفّذ الاختبار التالي داخل مجلد العرض باستخدام PowerShell وNode. يستبدل الواجهة والخدمة بكائنات محلية. لم يُختبر رمز حي أو نطاق فعلي أو تحميل البلاطات على الهاتف.

```powershell
@'
import assert from 'node:assert/strict'
import {appleMap} from './operations/apple.js'
let scripts=0,routes=0,frame,closed=false
const node=()=>({dataset:{},style:{},children:[],append(n){this.children.push(n);n.parentNode=this},
 setAttribute(){},showModal(){this.open=true},addEventListener(k,f){this[k+'Handler']=f},
 close(){this.open=false;this.closeHandler()},remove(){this.parentNode=null}})
globalThis.document={createElement:node,body:node(),querySelector:()=>null,
 head:{append(s){scripts++;window[s.dataset.callback]()}}}
globalThis.window={mapkit:{
 Map:class {showItems(items){frame=items} removeAnnotations(){} removeOverlay(){} destroy(){closed=true}},
 Coordinate:class {constructor(lat,lon){Object.assign(this,{lat,lon})}},
 MarkerAnnotation:class {constructor(point){this.point=point}},
 Directions:class {async route(){routes++;return {routes:[{polyline:{},distance:1250,expectedTravelTime:121}]}}}
}}
const parent=node(),route={from:[1,2],to:[3,4]},points=[{lat:1,lon:2,kind:'courier'}]
const render=()=>appleMap(parent,points,route,'en')
assert.equal(render(),undefined)
window.dakkaAppleToken='stub'
const key=render()
assert.equal(scripts,0)
await key.onclick()
assert.equal(scripts,1)
assert.match(document.body.children[0].children[1].textContent,/1.25 km.*3 min/)
points[0].lat=1.5
assert.equal(render(),key)
assert.equal(frame[0].point.lat,1.5)
assert.equal(frame.length,2)
assert.equal(routes,1)
route.to=[4,5]
render()
await new Promise(resolve=>setImmediate(resolve))
assert.equal(routes,2)
appleMap(parent,[],null,'en')
assert(closed)
console.log('PASS MapKit offline stub: opt-in, markers, ETA, route reuse, disposal')
'@ | node --no-warnings --input-type=module
```
