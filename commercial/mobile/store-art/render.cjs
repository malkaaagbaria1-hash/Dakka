// Renders the App Store frames. y = how many CSS px of the real 390x844 screen to skip from the top.
const {chromium}=require(process.argv[3]+'/node_modules/playwright-core'),path=require('path'),dir=__dirname,out=process.argv[2]
const frames=[
 ['1','dispatch-map',0,'כל השליחים <em>על מפה אחת</em>','מיקום חי של כל שליח ומסלולי נסיעה אמיתיים ב-Apple Maps'],
 ['2','dispatch-top',168,'שליטה מלאה <em>במשמרת</em>','ממתינים, משובצים, בדרך ונמסרו · הכול מתעדכן בזמן אמת'],
 ['3','restaurant-order',95,'הזמנת שליח <em>בשניות</em>','מחיר וזמן הגעה לפי מרחק הנסיעה האמיתי, וקוד מסירה ללקוח'],
 ['4','courier-job',60,'השליח יודע <em>בדיוק לאן</em>','מסלול על המפה וניווט ב-Waze, Google Maps ו-Apple Maps'],
 ['5','tracking',0,'הלקוח רואה את <em>השליח מתקרב</em>','קישור מעקב חי, בלי לחשוף פרטים אישיים'],
 ['6','menu',0,'תפריט דיגיטלי <em>ומשלוחים</em>','איסוף עצמי או משלוח ישירות מהמסעדה, עם תוספות ומינימום הזמנה'],
]
;(async()=>{const b=await chromium.launch({channel:'chrome'})
 for(const [size,w,h] of [['6.9in',440,956],['6.7in',430,932]]){
  const page=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:3})
  for(const [n,img,y,head,sub] of frames){
   await page.goto('file:///'+dir.replace(/\\/g,'/')+'/frame.html?'+new URLSearchParams({img,y,h:head,s:sub}))
   await page.waitForTimeout(400)
   await page.screenshot({path:path.join(out,`appstore-${size}-${n}-${img}.png`)})
  }
  await page.close()}
 await b.close();console.log('rendered')})()
