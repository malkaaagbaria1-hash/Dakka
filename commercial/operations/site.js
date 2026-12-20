// Public product site (pilot/production home page). Hebrew default, English second. No Arabic.
// Honest by design: no invented customers, logos, statistics or testimonials; features not live yet are labelled "soon".
export function siteSections(host,{lang,api,onLogin,openMap,hero,nativeRoute}){
 const T=(he,en)=>lang==='en'?en:he
 const h=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e}
 const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
 const site=h('div','site');host.append(site)
 const soon=`<span class="soon">${T('בקרוב','Soon')}</span>`
 const ico={
  fleet:'<path d="M5 17h2m10 0h2M3 13l2-6h10l4 6v4H3z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  store:'<path d="M4 9l2-5h12l2 5M4 9v11h16V9M4 9h16M9 20v-6h6v6"/>',
  courier:'<circle cx="12" cy="6" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3"/>',
  market:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  pos:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h2m2 0h2m2 0h0M8 15h2m2 0h2"/>',
  card:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  map:'<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14m6-12v14"/>',
  bolt:'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  chart:'<path d="M4 20V10m6 10V4m6 16v-7m4 7H2"/>',
  shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
 }
 const icon=k=>`<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ico[k]}</svg>`

 // 1. Audiences
 const aud=h('section','s-aud');site.append(aud)
 aud.append(h('h2',null,T('מערכת אחת לכל שרשרת המשלוח','One system for the whole delivery chain')))
 aud.append(h('p','s-sub',T('חברות משלוחים, מסעדות ושליחים עובדים על אותו לוח בזמן אמת — עם צי פרטי, עם שליחים עצמאיים מהשוק הפתוח, או עם שניהם.','Delivery companies, restaurants and couriers work on the same live board — with a private fleet, independent couriers from the open market, or both.')))
 const tabs=h('div','s-tabs'),panes=h('div','s-panes');aud.append(tabs,panes)
 const groups=[
  ['fleet',T('חברות משלוחים','Delivery companies'),T('ניהול צי, שיבוץ ותשלומים במקום אחד','Fleet, dispatch and pay in one place'),[
   T('שיבוץ אוטומטי לפי מרחק, עומס וסוג רכב — או ידני בלחיצה','Auto-dispatch by distance, load and vehicle — or manual in one tap'),
   T('כמה משלוחים במקביל לשליח (1–4) ומסלול איסוף-מסירה מסודר','Several jobs per courier (1–4) with ordered pickup/drop-off route'),
   T('מפת Apple חיה עם כל השליחים וההזמנות','Live Apple map with every courier and order'),
   T('משמרות, אזורים, תעריפים, שכר ועמלות','Shifts, zones, rates, wages and commissions'),
   T('הזמנת מסעדות ושליחים בקישור אישי, ובידוד מלא בין חברות','Invite restaurants and couriers by link; full isolation between companies'),
   T('התחשבנות, דוחות CSV והדפסה','Settlements, CSV reports and print sheets')]],
  ['store',T('מסעדות ועסקים','Restaurants & businesses'),T('הזמנת שליח בשניות, גם ישירות מהקופה','Order a courier in seconds, even straight from the POS'),[
   T('מחיר וזמן הגעה לפני אישור — לפי מרחק נסיעה אמיתי','Price and ETA before confirming — by real road distance'),
   T('חיבור לקופה: הזמנות נכנסות ומשובצות אוטומטית','POS connection: orders arrive and are dispatched automatically'),
   T('קישור מעקב ללקוח, בלי אפליקציה ובלי חשיפת פרטים','Customer tracking link — no app, no personal data exposed'),
   T('סניפים, אזורי משלוח והגדרות זמן הכנה','Branches, delivery zones and prep-time settings'),
   T('מסירה עם קוד ללקוח והוכחת מסירה','PIN hand-off and proof of delivery'),
   T('קבלות, דוחות והיסטוריית הזמנות','Receipts, reports and order history')]],
  ['courier',T('שליחים','Couriers'),T('אפליקציה פשוטה לעבודה בכביש','A simple app built for the road'),[
   T('התראה על משלוח חדש — קבלה או דחייה','New-job alert — accept or decline'),
   T('ניווט ב-Apple Maps בלחיצה','One-tap navigation in Apple Maps'),
   T('שיתוף מיקום רק בזמן משמרת, באישורך','Location shared only during your shift, with your consent'),
   T('אישור איסוף ומסירה עם קוד','Pickup and PIN-confirmed delivery'),
   T('רווחים, משמרות והיסטוריה','Earnings, shifts and history'),
   T('עבודה בצי של חברה או כעצמאי בשוק הפתוח','Work for a company fleet or independently in the open market')]]
 ]
 groups.forEach(([k,name,tag,items],i)=>{
  const b=h('button','s-tab'+(i?'':' on'),icon(k)+`<span>${name}</span>`);b.type='button';b.setAttribute('aria-selected',!i)
  const p=h('div','s-pane'+(i?'':' on'),`<h3>${tag}</h3><ul>${items.map(x=>`<li>${x}</li>`).join('')}</ul>`)
  b.onclick=()=>{tabs.querySelectorAll('.s-tab').forEach(x=>{x.classList.remove('on');x.setAttribute('aria-selected','false')});panes.querySelectorAll('.s-pane').forEach(x=>x.classList.remove('on'));b.classList.add('on');b.setAttribute('aria-selected','true');p.classList.add('on')}
  tabs.append(b);panes.append(p)
 })

 // 2. Live operations showcase (public landmarks only, never customer locations)
 const ops=h('section','s-ops');site.append(ops)
 const opsText=h('div','s-ops-text',`<span class="s-eyebrow">${T('לוח בקרה חי','Live control board')}</span>
  <h2>${T('רואים הכול. בזמן אמת.','See everything. Live.')}</h2>
  <p>${T('כל הזמנה, כל שליח וכל עיכוב — על מפה אחת. שינוי במסעדה מופיע אצל השליח ואצל המנהל תוך שבריר שנייה.','Every order, courier and delay on one map. A change at the restaurant reaches the courier and the manager in a fraction of a second.')}</p>
  <ul class="s-checks"><li>${T('מפות Apple אמיתיות, חיפוש כתובות בעברית','Real Apple Maps with Hebrew address search')}</li><li>${T('זמני הגעה לפי כבישים, לא קו אווירי','ETAs by road, not straight line')}</li><li>${T('סנכרון מיידי בין מחשב לטלפונים','Instant sync between desktop and phones')}</li></ul>`)
 const board=h('div','s-board','',)
 const head=h('div','sb-top')
 head.append(h('b','',T('מסלול לדוגמה · תל אביב','Sample route · Tel Aviv')),h('span','sb-live','Apple Maps'))
 const area=h('div','sb-area'),status=h('p','sb-status',T('המפה בטעינה…','Loading map…'))
 status.setAttribute('role','status')
 area.append(status)
 const pickup=T('כיכר הבימה','Habima Square'),drop=T('כיכר דיזנגוף','Dizengoff Square')
 const legend=h('div','sb-legend')
 legend.append(h('span','sb-origin',pickup),h('span','sb-destination',drop))
 board.append(head,area,legend)
 const from=[32.07275,34.77911],to=[32.07785,34.77409]
 nativeRoute?.(board,from,to)
 const unavailable=()=>{
  status.textContent=T('המפה אינה זמינה כעת','Map currently unavailable')
  const link=h('a','',T('פתיחת המסלול במפות Apple','Open route in Apple Maps'))
  link.href='https://maps.apple.com/?saddr='+from.join(',')+'&daddr='+to.join(',')+'&dirflg=d'
  link.target='_blank';link.rel='noopener noreferrer'
  area.replaceChildren(status,link)
 }
 Promise.resolve(window.dakkaAppleReady).then(()=>{
  if(!board.isConnected)return
  const view=openMap?.('public-landing',lang)
  if(!view)return unavailable()
  view.onfail=unavailable
  area.replaceChildren(view.box)
  view.update({points:[{key:'start',title:pickup,kind:'pickup',at:from,glyph:'A'},{key:'end',title:drop,kind:'destination',at:to,glyph:'B'}],route:{from,to}})
 }).catch(unavailable)
 if(hero){
  const phones=h('div','devices')
  phones.setAttribute('aria-hidden','true')
  phones.append(...hero.childNodes)
  hero.removeAttribute('aria-hidden')
  hero.className='route-preview'
  hero.append(board)
  ops.append(opsText,phones)
 }else ops.append(opsText,board)

 // 3. Product modules
 const mods=h('section','s-mods');site.append(mods)
 mods.append(h('h2',null,T('כל מה שצריך כדי להפעיל משלוחים','Everything you need to run delivery')))
 const grid=h('div','s-grid');mods.append(grid)
 for(const [k,title,text,tag] of [
  ['bolt',T('שיבוץ חכם','Smart dispatch'),T('הצעה לשליח המתאים ביותר לפי מרחק, עומס וזמן תגובה. אם השליח לא מגיב — עוברים לבא בתור.','Offers each job to the best courier by distance, load and response time; moves on if they don’t reply.')],
  ['market',T('שוק פתוח של דקה','Dakka open market'),T('אין שליח פנוי בצי? המשלוח מוצע לשליחים עצמאיים באזור, במחיר ידוע מראש.','No free fleet courier? The job is offered to independent couriers nearby at an upfront price.')],
  ['pos',T('חיבור לקופה','POS connection'),T('ממשק API מאובטח (חתימת HMAC) — הזמנות נכנסות אוטומטית, ללא כפילויות, עם עדכון סטטוס חזרה לקופה.','Signed (HMAC) API — orders arrive automatically, de-duplicated, with status sent back to the POS.')],
  ['map',T('מפות ומעקב','Maps & tracking'),T('Apple Maps, מסלולים, זמני הגעה ודף מעקב ללקוח עם מיקום השליח בזמן אמת.','Apple Maps, routes, ETAs and a customer tracking page with the courier’s live position.')],
  ['bell',T('התראות','Notifications'),T('התראות דחיפה לשליח, למסעדה ולמנהל — בכל שלב בהזמנה.','Push alerts to couriers, restaurants and managers at every order step.')],
  ['chart',T('כספים ודוחות','Finance & reports'),T('תעריפים, שכר שליחים, עמלות, מזומן שנגבה והתחשבנות לכל תקופה.','Rates, courier pay, commissions, collected cash and settlements per period.')],
  ['card',T('סליקת אשראי','Card payments'),T('תשלום בכרטיס אשראי בהזמנה ובחשבונית — בהטמעה מול ספק סליקה ישראלי.','Card payment at order time with invoicing — being integrated with an Israeli acquirer.'),soon],
  ['shield',T('אבטחה ופרטיות','Security & privacy'),T('הפרדה מלאה בין חברות, הצפנה, הגבלת ניסיונות כניסה, ומיקום רק בזמן משמרת.','Full company isolation, encryption, login throttling, and location only during shifts.')]
 ]){
  grid.append(h('article','s-card',`<div class="s-ico">${icon(k)}</div><h3>${title}${tag||''}</h3><p>${text}</p>`))
 }

 // 4. POS + payments detail band
 const band=h('section','s-band');site.append(band)
 band.innerHTML=`<div><span class="s-eyebrow">${T('חיבור לקופה','POS connection')}</span><h2>${T('ההזמנה נכנסת מהקופה — השליח כבר בדרך','The order leaves the POS — the courier is already on the way')}</h2>
  <ol class="s-flow"><li><b>1</b>${T('הקופה שולחת הזמנה (כתובת, טלפון, סכום, זמן הכנה)','POS sends the order (address, phone, total, prep time)')}</li><li><b>2</b>${T('דקה מאמתת חתימה, מונעת כפילויות ומחשבת מחיר לפי כביש','Dakka verifies the signature, blocks duplicates, prices by road')}</li><li><b>3</b>${T('שיבוץ אוטומטי לפי הגדרות המסעדה','Auto-dispatch by the restaurant’s settings')}</li><li><b>4</b>${T('סטטוס חוזר לקופה: שובץ, נאסף, נמסר','Status returns to the POS: assigned, picked up, delivered')}</li></ol>
  <p class="s-note">${T('כל קופה שתומכת ב-Webhook מתחברת כבר היום. חיבורים ייעודיים לספקי קופות נפתחים מול כל ספק בנפרד.','Any POS that supports webhooks connects today. Dedicated connectors are opened with each POS vendor individually.')}</p></div>
 <div><span class="s-eyebrow">${T('תשלומים','Payments')}</span><h2>${T('מזומן היום, אשראי בקרוב','Cash today, cards soon')}</h2>
  <ul class="s-checks"><li>${T('גביית מזומן עם אישור השליח והתחשבנות מול החברה','Cash collection confirmed by the courier, settled with the company')}</li><li>${T('קבלות והתחשבנות תקופתית','Receipts and periodic settlements')}</li><li>${T('סליקת אשראי וחשבוניות אוטומטיות','Card clearing and automatic invoices')} ${soon}</li></ul></div>`

 // 5. Apps
 const apps=h('section','s-apps');site.append(apps)
 apps.append(h('h2',null,T('אפליקציות לכל תפקיד','An app for every role')))
 apps.append(h('p','s-sub',T('עובד כבר עכשיו מהדפדפן בכל טלפון — מוסיפים למסך הבית ומתחילים. אפליקציות iOS ו-Android בהכנה לחנויות.','Works today in any phone browser — add to home screen and start. iOS and Android apps are being prepared for the stores.')))
 const appRow=h('div','s-approw');apps.append(appRow)
 for(const [k,name,desc] of [['fleet',T('דקה ניהול','Dakka Manage'),T('לחברות משלוחים ומנהלי צי','For delivery companies and fleet managers')],['store',T('דקה עסקים','Dakka Business'),T('למסעדות, חנויות וסניפים','For restaurants, shops and branches')],['courier',T('דקה שליח','Dakka Courier'),T('לשליחי צי ולשליחים עצמאיים','For fleet and independent couriers')]]){
  appRow.append(h('div','s-app',`<div class="s-ico">${icon(k)}</div><b>${name}</b><small>${desc}</small><div class="s-stores"><span class="ok">${T('דפדפן / PWA · זמין','Browser / PWA · Live')}</span><span>App Store ${soon}</span><span>Google Play ${soon}</span></div>`))
 }

 // 6. Steps
 const steps=h('section','s-steps');site.append(steps)
 steps.append(h('h2',null,T('מתחילים תוך יום','Live within a day')))
 const sl=h('ol','s-steplist');steps.append(sl)
 for(const [a,b] of [[T('פותחים חשבון לחברה','Open a company account'),T('אנחנו פותחים לכם חשבון מנהל מאובטח.','We open a secure manager account for you.')],[T('מזמינים מסעדות ושליחים','Invite restaurants and couriers'),T('קישור הזמנה אישי לכל אחד — הם נרשמים לבד.','A personal invite link for each — they sign up themselves.')],[T('מגדירים ומפעילים','Configure and go'),T('אזורים, תעריפים, חיבור לקופה — ויוצאים לדרך.','Zones, rates, POS connection — and you’re live.')]])sl.append(h('li',null,`<b>${a}</b><span>${b}</span>`))

 // 7. FAQ
 const faq=h('section','s-faq');site.append(faq)
 faq.append(h('h2',null,T('שאלות נפוצות','Questions')))
 for(const [q,a] of [
  [T('מה זה השוק הפתוח?','What is the open market?'),T('מאגר שליחים עצמאיים שמקבלים משלוחים באזור שלהם. עסק יכול לעבוד רק עם הצי שלו, רק עם השוק, או עם שניהם.','A pool of independent couriers who take jobs in their area. A business can use only its fleet, only the market, or both.')],
  [T('צריך להחליף קופה?','Do I need a new POS?'),T('לא. כל קופה שיכולה לשלוח Webhook מתחברת דרך עמוד "חיבור לקופה". אפשר גם להזין הזמנות ידנית.','No. Any POS that can send a webhook connects via the POS page. Orders can also be entered manually.')],
  [T('האם המיקום של השליח נשמר כל הזמן?','Is the courier always tracked?'),T('לא. המיקום משותף רק בזמן משמרת פעילה ובאישור השליח, ולקוח רואה אותו רק בזמן שהמשלוח בדרך אליו.','No. Location is shared only during an active shift with consent, and customers see it only while their delivery is on the way.')],
  [T('איפה הנתונים נשמרים?','Where is data stored?'),T('בשרת ייעודי בישראל, עם גיבוי יומי והצפנה בתעבורה.','On a dedicated server in Israel, with daily backups and encryption in transit.')],
  [T('יש אפליקציה בחנויות?','Is there a store app?'),T('כרגע עובדים מהדפדפן (מוסיפים למסך הבית). אפליקציות iOS ו-Android בהכנה.','Today it runs in the browser (add to home screen). iOS and Android apps are in preparation.')]
 ])faq.append(h('details',null,`<summary>${q}</summary><p>${a}</p>`))

 // 8. Contact form (stored on the server; no third parties)
 const contact=h('section','s-contact');site.append(contact)
 contact.innerHTML=`<div><h2>${T('רוצים להפעיל את דקה?','Want to run on Dakka?')}</h2><p>${T('השאירו פרטים ונחזור אליכם לפתיחת חשבון והדגמה.','Leave your details and we’ll get back to open an account and show you around.')}</p>
  <button type="button" class="s-login">${T('כבר יש לכם חשבון? כניסה','Already have an account? Sign in')}</button></div>`
 const form=h('form','s-form');contact.append(form)
 form.innerHTML=`<label>${T('שם מלא','Full name')}<input name="name" required maxlength="80" autocomplete="name"></label>
  <label>${T('טלפון','Phone')}<input name="phone" required maxlength="20" inputmode="tel" autocomplete="tel"></label>
  <label>${T('אימייל','Email')}<input name="email" type="email" maxlength="120" autocomplete="email"></label>
  <label>${T('שם העסק','Business name')}<input name="company" maxlength="80" autocomplete="organization"></label>
  <label>${T('סוג','Type')}<select name="kind">${[['fleet',T('חברת משלוחים','Delivery company')],['restaurant',T('מסעדה / עסק','Restaurant / business')],['courier',T('שליח','Courier')],['other',T('אחר','Other')]].map(([v,l])=>`<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
  <label class="wide">${T('הודעה','Message')}<textarea name="message" maxlength="1000" rows="3"></textarea></label>
  <button class="wide" type="submit">${T('שליחה','Send')}</button><p class="s-msg wide" role="status"></p>`
 contact.querySelector('.s-login').onclick=onLogin
 form.onsubmit=async e=>{
  e.preventDefault();const msg=form.querySelector('.s-msg'),btn=form.querySelector('button[type=submit]')
  const d=Object.fromEntries(new FormData(form));btn.disabled=true
  try{await api('contactRequest',d);form.reset();msg.textContent=T('תודה! נחזור אליכם בהקדם.','Thanks! We’ll be in touch soon.')}
  catch{msg.textContent=T('לא נשלח. בדקו שם וטלפון ונסו שוב.','Not sent. Check name and phone and try again.')}
  finally{btn.disabled=false}
 }

 // 9. Footer
 const foot=h('footer','s-foot');site.append(foot)
 foot.innerHTML=`<b>${T('דקה','Dakka')}</b><span>${T('פלטפורמת משלוחים לחברות, מסעדות ושליחים · ישראל','Delivery platform for companies, restaurants and couriers · Israel')}</span><nav class="s-legal"><a href="/help.html" target="_blank" rel="noreferrer">${T('עזרה ויצירת קשר','Help & contact')}</a><a href="/terms.html" target="_blank" rel="noreferrer">${T('תנאי שימוש','Terms')}</a><a href="/privacy.html" target="_blank" rel="noreferrer">${T('פרטיות','Privacy')}</a><a href="/business-terms.html" target="_blank" rel="noreferrer">${T('הסכם עסקים','Business agreement')}</a><a href="/courier-terms.html" target="_blank" rel="noreferrer">${T('הסכם שליחים','Courier agreement')}</a><a href="/fleet-terms.html" target="_blank" rel="noreferrer">${T('הסכם חברות משלוחים','Delivery companies')}</a><a href="/cancellation.html" target="_blank" rel="noreferrer">${T('ביטולים והחזרים','Cancellations')}</a><a href="/location.html" target="_blank" rel="noreferrer">${T('מיקום','Location data')}</a><a href="/cookies.html" target="_blank" rel="noreferrer">${T('עוגיות','Cookies')}</a><a href="/account-deletion.html" target="_blank" rel="noreferrer">${T('מחיקת חשבון','Delete account')}</a></nav>`
 return site
}
