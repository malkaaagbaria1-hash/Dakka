// Generates the legal pages (Hebrew first, English second) into operations/*.html.
// DRAFTS for legal review — every page says so. Run: node local/build-legal.cjs
const fs=require('node:fs'),path=require('node:path')
const UPDATED='17.12.2026 · 2026-12-17-draft-4'
const CO={he:'[שם החברה / העוסק המפעיל]',en:'[Operating company / business name]',id:'[ח.פ. / ע.מ.]',addr:'[כתובת רשומה]',addrEn:'[Registered address]'}
const MAIL={info:'info@dakka.co.il',support:'support@dakka.co.il',business:'business@dakka.co.il'}
const PAGES=[
 ['terms','תנאי שימוש','Terms of Use'],
 ['privacy','מדיניות פרטיות','Privacy Policy'],
 ['business-terms','הסכם עסקים ומסעדות','Business & Restaurant Agreement'],
 ['courier-terms','הסכם שליחים עצמאיים','Independent Courier Agreement'],
 ['fleet-terms','הסכם חברות משלוחים','Delivery Company Agreement'],
 ['location','מידע על שימוש במיקום','Location Data Disclosure'],
 ['cookies','מדיניות עוגיות ואחסון','Cookies & Storage Policy'],
 ['cancellation','ביטולים והחזרים','Cancellations & Refunds'],
 ['account-deletion','מחיקת חשבון','Account Deletion'],
 ['help','עזרה, הצטרפות ויצירת קשר','Help, joining & contact']
]
const m=a=>`<a href="mailto:${a}">${a}</a>`
// [heading, paragraphs or list items] — strings starting with "• " become list items
const DOCS={
terms:{he:[
 ['איסוף עצמי וקיוסק',`הסניף מפרסם את התפריט והמחיר. הסכום לאחר קופון מוצג לפני השליחה. ההזמנה ממתינה לאישור העסק, והתשלום מתבצע בדלפק. לשאלות על אלרגנים, שינויים וביטול יש לפנות לסניף. [להשלים פרטי קשר וזכויות ביטול לפני הפעלה].`],
 ['מי אנחנו',`דקה ("הפלטפורמה") היא מערכת טכנולוגית לניהול ושיבוץ משלוחים, המופעלת על ידי ${CO.he}, ${CO.id}, ${CO.addr} ("המפעיל"). הפלטפורמה מחברת בין חברות משלוחים (קבלנים), מסעדות ועסקים, שליחים ולקוחות.`],
 ['מה דקה עושה ומה לא',`• דקה מספקת תוכנה: קבלת הזמנות, תמחור, שיבוץ, מעקב, צ'אט, דוחות וחיבור לקופות.`,`• בערוץ "חברת משלוחים" — המשלוח מבוצע על ידי חברת המשלוחים ושליחיה, והיא האחראית לביצוע.`,`• בשוק הפתוח — המשלוח מבוצע על ידי שליח עצמאי, שהוא נותן השירות לעסק. דקה איננה מעסיקה את השליחים ואיננה צד לעסקת המכר בין העסק ללקוח.`],
 ['חשבון ואבטחה',`• יש למסור פרטים נכונים ולשמור על סודיות הסיסמה. פעולות שבוצעו בחשבון יוחסו לבעל החשבון.`,`• חשבונות עצמאיים (מסעדה/שליח) נפתחים לאחר אישור המפעיל. המפעיל רשאי לסרב, להשעות או לסגור חשבון בשל הפרה, סיכון בטיחותי, הונאה או דרישת דין.`,`• עובדים (סדרן, עובד קופה) פועלים בהרשאות שקבע בעל החשבון, ובעל החשבון אחראי לפעולותיהם.`],
 ['שימוש מותר',`• אין להשתמש בפלטפורמה למשלוח פריטים אסורים על פי דין, נשק, סמים, חומרים מסוכנים או פריטים הדורשים רישיון — ללא היתר מתאים.`,`• אין לנסות לעקוף מנגנוני אבטחה, להעמיס על המערכת, לאסוף מידע על משתמשים אחרים או להתחזות.`,`• שליחים: יש לציית לחוקי התעבורה. אין להשתמש באפליקציה בזמן נהיגה — רק בעצירה בטוחה.`],
 ['מחירים ותשלומים',`מחיר המשלוח מוצג לפני אישור ההזמנה. בשוק הפתוח ההזמנה נשלחת רק לאחר אישור מפורש של המחיר. תנאי תשלום, עמלות ומנויים מפורטים בהסכם העסקים ובהסכם השליחים. תשלום בכרטיס אשראי מתבצע בעמוד מאובטח של ספק סליקה מורשה; דקה איננה שומרת פרטי כרטיס.`],
 ['מיקום ונתונים',`איסוף ושימוש במידע מתוארים ב<a href="/privacy.html">מדיניות הפרטיות</a>. מיקום שליח נאסף רק בזמן משמרת פעילה ולאחר הסכמה.`],
 ['זמינות ואחריות',`הפלטפורמה ניתנת "כמות שהיא" (AS IS). איננו מתחייבים לזמינות רציפה ללא תקלות, אך אנו מגבים נתונים מדי יום ומנטרים את המערכת. במידה המרבית המותרת בדין, המפעיל לא יישא בנזק עקיף או תוצאתי, ואחריותו הכוללת מוגבלת לסכום ששולם לו בגין השירות בשלושת החודשים שקדמו לאירוע. אין באמור כדי להגביל אחריות שלא ניתן להגביל לפי דין.`],
 ['ביטולים',`ראו <a href="/cancellation.html">מדיניות ביטולים והחזרים</a>.`],
 ['שינויים',`נעדכן תנאים אלה מעת לעת. שינוי מהותי יפורסם באתר ובאפליקציה לפחות 14 יום לפני כניסתו לתוקף, למעט שינוי הנדרש על פי דין.`],
 ['דין וסמכות שיפוט',`על תנאים אלה יחול הדין הישראלי. סמכות השיפוט הבלעדית — לבתי המשפט המוסמכים ב[עיר], בכפוף לדין החל על צרכנים.`],
 ['יצירת קשר',`כללי: ${m(MAIL.info)} · תמיכה: ${m(MAIL.support)} · עסקים: ${m(MAIL.business)}`]
],en:[
 ['Who we are',`Dakka (the "Platform") is a delivery management and dispatch system operated by ${CO.en}, ${CO.id}, ${CO.addrEn} (the "Operator"). It connects delivery companies (contractors), restaurants and businesses, couriers and customers.`],
 ['What Dakka does and does not do',`• Dakka provides software: order intake, pricing, dispatch, tracking, chat, reports and POS connections.`,`• Delivery-company channel: the delivery is performed by the delivery company and its couriers, who are responsible for it.`,`• Open market: the delivery is performed by an independent courier who provides the service to the business. Dakka does not employ couriers and is not a party to the sale between the business and its customer.`],
 ['Pickup and kiosk',`The branch publishes the menu and prices. You see the total after discounts before submitting. Orders require business approval. Pay at the counter. Contact the branch about allergens, changes or cancellation. [Complete branch contact details and cancellation rights before launch].`],
 ['Account and security',`• Provide accurate details and keep your password secret. Actions taken in your account are attributed to you.`,`• Independent accounts (restaurant/courier) are opened after Operator approval. The Operator may refuse, suspend or close an account for breach, safety risk, fraud or legal requirement.`,`• Staff (dispatcher, cashier) act within permissions set by the account owner, who is responsible for their actions.`],
 ['Acceptable use',`• No delivery of items prohibited by law, weapons, drugs, hazardous materials or licensed goods without the required permit.`,`• No attempts to bypass security, overload the system, harvest other users' data or impersonate others.`,`• Couriers must obey traffic law and use the app only when safely stopped.`],
 ['Prices and payments',`The delivery price is shown before an order is confirmed. On the open market an order is sent only after explicit price approval. Payment terms, fees and plans are set out in the business and courier agreements. Card payments are processed on a licensed payment provider's secure page; Dakka does not store card details.`],
 ['Location and data',`See the <a href="/privacy.html">Privacy Policy</a>. Courier location is collected only during an active shift and with consent.`],
 ['Availability and liability',`The Platform is provided "as is". We do not guarantee uninterrupted service, but back up data daily and monitor the system. To the maximum extent permitted by law, the Operator is not liable for indirect or consequential damage, and its total liability is limited to the fees paid to it for the service in the three months before the event. Nothing limits liability that cannot be limited by law.`],
 ['Cancellations',`See <a href="/cancellation.html">Cancellations & Refunds</a>.`],
 ['Changes',`We may update these terms. Material changes are published on the site and in the app at least 14 days before they take effect, unless required sooner by law.`],
 ['Law and jurisdiction',`Israeli law applies. Exclusive jurisdiction: the competent courts in [city], subject to consumer law.`],
 ['Contact',`General: ${m(MAIL.info)} · Support: ${m(MAIL.support)} · Business: ${m(MAIL.business)}`]
]},
privacy:{he:[
 ['תמונות, חתימות ותשלומים במזומן',`תמונות מנות בתפריט פעיל שפורסם זמינות לציבור. בעת המסירה ייתכן שתידרש תמונת הוכחה או חתימה על המסך. הראיות נשמרות עם מזהה ההזמנה, זמן ומיקום השליח אם זמין. הן נגישות לפי הרשאות לעסק, לשליח המטפל, למנהל המשלוח ולמנהל המערכת. אין לצלם מסמכי זהות או פרטי כרטיסים. תשלום במזומן עבור העסק וטיפ במזומן שדווח על ידי השליח נרשמים בנפרד.`],
 ['בחירת כתובת למשלוח',`ניתן להזין כתובת או לצרף מיקום חד־פעמי מהמכשיר לצורך בדיקת אזור השירות, תמחור ומסירה. בהזמנה נשמרים פרטי היעד ומספר הטלפון. פרטי ההזמנה נגישים לצוות המטפל לפי תפקידו.`],
 ['כרטיסיית נאמנות',`בהצטרפות מרצון נשמר מזהה בדפדפן ומזהה מגובב בשרת לצורך צבירת חותמות ומימוש הנחה. ראו <a href="/cookies.html">אחסון במכשיר</a>.`],
 ['כללי',`מדיניות זו מתארת כיצד ${CO.he} ("אנחנו") אוסף, משתמש ושומר מידע בפלטפורמת דקה — באתר, באפליקציות ובממשקי החיבור. המדיניות נכתבה בהתאם לחוק הגנת הפרטיות, התשמ"א-1981 ותיקוניו, ותעודכן לאחר בדיקה משפטית.`],
 ['איזה מידע נאסף',`• פרטי חשבון: שם, אימייל, טלפון, תפקיד, שם העסק, אזור פעילות, סוג רכב (לשליחים).`,`• פרטי הזמנה: כתובות איסוף ומסירה, שם וטלפון הנמען, הערות, פריטים וסכומים שהגיעו מהקופה.`,`• מיקום שליח: רק בזמן משמרת פעילה ולאחר אישור הרשאה. באפליקציה ניתן לאשר מיקום ברקע כדי שהמעקב ימשיך כשהמסך כבוי — רק עד סיום המשמרת.`,`• הודעות צ'אט בין הצדדים להזמנה.`,`• נתוני תשלום: אם הופעלה סליקה, מזינים את פרטי הכרטיס בעמוד של Grow. לצורך בדיקת תשלום והחזר נשמרים הסכום, סטטוס העסקה, מזהים ואסימונים של ספק הסליקה. קישור לתשלום ממתין נשמר לצורך חזרה לתשלום.`,`• נתונים טכניים: כתובת IP, סוג מכשיר, אסימון התראות, יומני אבטחה (כניסות שגויות, חסימות).`],
 ['למה משתמשים במידע',`• ביצוע משלוחים: תמחור, שיבוץ, ניווט, מעקב וקוד מסירה.`,`• התראות על הזמנות ועדכונים.`,`• חשבונות, דוחות, התחשבנות ועמלות.`,`• אבטחה, מניעת הונאה ושיפור השירות.`,`• עמידה בדרישות דין (למשל שמירת רשומות חשבונאיות).`,`איננו מוכרים מידע אישי ואיננו משתמשים בו לפרסום ממוקד או למעקב בין אתרים ואפליקציות.`],
 ['עם מי המידע משותף',`• בין הצדדים להזמנה, במידה הנדרשת: העסק רואה את מיקום השליח בזמן משלוח; השליח רואה את כתובת המסירה ופרטי הקשר.`,`• כל מי שמחזיק בקישור מעקב תקף יכול לראות את מצב ההזמנה ובמהלך המשלוח גם את מיקום השליח כשהוא זמין. שתפו את הקישור רק עם הנמען. אם הקישור נחשף לאחרים, בקשו מהעסק להחליף אותו. הקישור הישן יפסיק לפעול.`,`• עסק יכול להוריד כרטיס עמדה למטבח הכולל את הסניף, מספר ההזמנה, השעה, העמדה והפריטים. הקובץ נשמר במכשיר של העסק.`,`• ספקי שירות הפועלים מטעמנו: אחסון השרת (Kamatera, ישראל), Apple (מפות, ניווט, התראות iOS), Google (התראות Android), Grow (סליקה), ספק הקופה שחיברתם.`,`• רשויות — כאשר נדרש על פי דין.`],
 ['איפה המידע נשמר וכמה זמן',`• שרת היישום בישראל. החיבור מוצפן (HTTPS) וסיסמאות נשמרות כגיבוב (scrypt). גיבויי שרת נשמרים כ־14 יום. במחשב הניהול נשמרים עד 30 עותקים אחרונים, גם מעבר ל־30 יום.`,`• בהזמנת איסוף נשמרים פריטים, סכומים, זמני פעולה, אישור תנאים ומצב ההזמנה. מזהה למעקב נשמר בדפדפן בלשונית הנוכחית.`,`• [לקבוע תקופות שמירה ומחיקה להזמנות, מיקום, צ׳אט, גיבויים ותיעוד כספי].`],
 ['הזכויות שלכם',`• לעיין במידע עליכם, לבקש לתקן או למחוק אותו (סעיפים 13–14 לחוק הגנת הפרטיות).`,`• לבטל הסכמה להתראות או למיקום בכל עת דרך הגדרות המכשיר; ללא מיקום לא ניתן לבצע משמרת כשליח.`,`• למחוק את החשבון מתוך האפליקציה — ראו <a href="/account-deletion.html">מחיקת חשבון</a>.`,`פניות: ${m(MAIL.support)}. נשיב תוך 30 יום.`],
 ['קטינים',`השירות מיועד לבני 18 ומעלה. שליחים — בהתאם לגיל ולרישיון הנדרשים לפי דין.`],
 ['אבטחת מידע',`אנו נוקטים אמצעים סבירים: הפרדה מלאה בין חברות, הרשאות לפי תפקיד, הגבלת ניסיונות כניסה, ניטור, חומת אש, עדכוני אבטחה וגיבויים. אף מערכת אינה חסינה לחלוטין; במקרה של אירוע אבטחה חמור נפעל כנדרש בדין ונעדכן את הנפגעים.`],
 ['שינויים ויצירת קשר',`נעדכן מדיניות זו מעת לעת ונציין את תאריך העדכון. האחראי על הגנת המידע: [שם], ${m(MAIL.support)}.`]
],en:[
 ['General',`This policy explains how ${CO.en} ("we") collects, uses and keeps information on the Dakka platform — website, apps and integrations. It is written with the Israeli Protection of Privacy Law, 5741-1981 and its amendments in mind, and will be updated after legal review.`],
 ['Photos, signatures and cash records',`Item photos in an active published menu are public. A delivery may require a proof photo or an on-screen signature. Evidence is stored with the order identifier, time and courier location if available. The merchant, assigned courier, responsible dispatcher and platform administrator can access it according to their permissions. Avoid capturing identity documents or card details. Cash for the merchant and direct cash tips reported by couriers are recorded separately.`],
 ['Destination selection',`You can enter an address or attach a one-time device location to check service coverage, pricing and delivery. The order stores the destination and phone number. Staff access depends on their role.`],
 ['Loyalty card',`If you opt in, the browser stores a card identifier and the server stores a hashed identifier to count stamps and redeem discounts. See <a href="/cookies.html">device storage</a>.`],
 ['Information we collect',`• Account: name, email, phone, role, business name, area, vehicle type (couriers).`,`• Orders: pickup and drop-off addresses, recipient name and phone, notes, items and amounts received from the POS.`,`• Courier location: only during an active shift and after permission. The app may use background location so tracking continues with the screen off — only until the shift ends.`,`• Chat messages between the parties to an order.`,`• Payments: when enabled, customers enter card details on Grow’s checkout page. To verify payments and process refunds, we store the amount, payment status, provider identifiers and tokens. A pending checkout link is stored so the customer can resume payment.`,`• Technical: IP address, device type, push token, security logs (failed logins, blocks).`],
 ['How we use it',`• To perform deliveries: pricing, dispatch, navigation, tracking and delivery PIN.`,`• Notifications about orders.`,`• Accounts, reports, settlement and fees.`,`• Security, fraud prevention and service improvement.`,`• Legal obligations (e.g. accounting records).`,`We do not sell personal data and do not use it for targeted advertising or cross-app tracking.`],
 ['Sharing',`• Between the parties to an order, as needed: the business sees the courier's location during the delivery; the courier sees the drop-off address and contact.`,`• Anyone with a valid tracking link can see order status and, during delivery, the courier’s location when available. Share the link only with the intended recipient. If it is exposed, ask the merchant to replace it. The previous link will stop working.`,`• A merchant can download a kitchen station file with the branch, order number, time, station and items. The file stays on the merchant’s device.`,`• Service providers acting for us: server hosting (Kamatera, Israel), Apple (maps, routing, iOS notifications), Google (Android notifications), Grow (payments), the POS provider you connected.`,`• Authorities — when required by law.`],
 ['Storage and retention',`• The application server is in Israel. Connections use HTTPS and passwords are hashed with scrypt. Server backups are retained for about 14 days. The operator’s computer retains up to 30 recent copies, which can span more than 30 days.`,`• Pickup orders record items, amounts, timestamps, consent and status. A receipt identifier is stored in the current browser tab.`,`• [Set and implement retention periods for orders, location, chats, backups and financial records].`],
 ['Your rights',`• Access, correct or delete your data (sections 13–14 of the Privacy Law).`,`• Withdraw consent to notifications or location at any time in device settings; a courier shift requires location.`,`• Delete your account in the app — see <a href="/account-deletion.html">Account Deletion</a>.`,`Requests: ${m(MAIL.support)}. We reply within 30 days.`],
 ['Minors',`The service is for users aged 18+. Couriers must meet the age and licence requirements of the law.`],
 ['Security',`We use reasonable measures: full separation between companies, role-based permissions, login throttling, monitoring, firewall, security updates and backups. No system is perfectly secure; in a serious incident we will act as required by law and inform those affected.`],
 ['Changes and contact',`We update this policy from time to time and show the date. Data protection contact: [name], ${m(MAIL.support)}.`]
]},
'business-terms':{he:[
 ['הצדדים',`הסכם זה בין ${CO.he} ("המפעיל") לבין עסק או מסעדה המשתמשים בדקה ("העסק"). ההסכם משלים את <a href="/terms.html">תנאי השימוש</a>.`],
 ['שני מסלולי עבודה',`• דרך חברת משלוחים: העסק מצטרף בהזמנה של חברת משלוחים. המחיר, השיבוץ והתשלום נקבעים מול חברת המשלוחים, ודקה משמשת ככלי עבודה משותף.`,`• עסק עצמאי בשוק הפתוח: העסק נרשם בעצמו ומאושר על ידי המפעיל. כל הזמנה מוצגת עם מחיר מראש ונשלחת רק לאחר אישור; שליח עצמאי באזור מקבל את ההצעה.`],
 ['התחייבויות העסק',`• למסור כתובות ופרטי נמען נכונים, ולהכין את ההזמנה בזמן שהוצהר.`,`• לארוז את המשלוח באופן בטוח, ולסמן פריטים רגישים (שתייה חמה, אלכוהול — בכפוף לבדיקת גיל בעת המסירה).`,`• לא לשלוח פריטים אסורים או מסוכנים.`,`• לקבל מהלקוח הסכמה למסירת פרטיו לשליח לצורך המשלוח.`,`• עובדי העסק שקיבלו גישה (עובד קופה) פועלים על אחריות העסק.`],
 ['חיבור לקופה',`חיבור קופה או ערוץ הזמנות נעשה במפתח חתימה ייחודי. בעסק עצמאי ניתן להגדיר מחיר משלוח מרבי לאישור אוטומטי; הזמנה מעל המחיר נדחית ומתועדת. העסק אחראי לשמירת המפתח בסוד ולהחלפתו אם נחשף.`],
 ['מחירים, עמלות ותשלום',`• בשוק הפתוח: העסק משלם את מחיר המשלוח שאושר. [עמלת פלטפורמה: __% / מנוי חודשי: __ ₪ — להשלמה].`,`• תשלום במזומן מהלקוח: השליח גובה ומאשר בעת המסירה; ההתחשבנות מתועדת בדוחות.`,`• תשלום בכרטיס: דרך עמוד הסליקה המאובטח של Grow, לאחר הפעלת החשבון מול Grow.`,`• חשבוניות יופקו [על ידי המפעיל / חברת המשלוחים — להשלמה].`],
 ['אחריות לנזק ואובדן',`[להשלמה משפטית: אחריות לנזק למשלוח, אובדן, איחור, תקרת פיצוי, אופן הגשת תלונה]. תלונות מוגשות דרך "תמיכה" בהזמנה או ל-${m(MAIL.support)} תוך 48 שעות.`],
 ['סיום',`כל צד רשאי לסיים בהודעה מראש של 14 יום. המפעיל רשאי להשעות מיד במקרה של הפרה, הונאה או סיכון. התחייבויות כספיות שנצברו נשארות בתוקף.`],
 ['יצירת קשר',`${m(MAIL.business)}`]
],en:[
 ['Parties',`This agreement is between ${CO.en} (the "Operator") and a business or restaurant using Dakka (the "Business"). It supplements the <a href="/terms.html">Terms of Use</a>.`],
 ['Two ways of working',`• Through a delivery company: the Business joins by a delivery company's invitation. Price, dispatch and payment are agreed with that company; Dakka is the shared work tool.`,`• Independent, on the open market: the Business signs up and is approved by the Operator. Every order shows its price up front and is sent only after approval; an independent courier nearby receives the offer.`],
 ['Business obligations',`• Provide correct addresses and recipient details and have the order ready on time.`,`• Pack safely and flag sensitive items (hot drinks; alcohol — subject to age check at hand-over).`,`• Do not send prohibited or dangerous items.`,`• Obtain the customer's consent to share their details with the courier for the delivery.`,`• Staff given access (cashier) act on the Business's responsibility.`],
 ['POS connection',`POS/ordering-channel connections use a unique signing secret. Independent businesses set a maximum auto-approved delivery price; orders above it are refused and logged. The Business must keep the secret confidential and rotate it if exposed.`],
 ['Prices, fees and payment',`• Open market: the Business pays the approved delivery price. [Platform fee: __% / monthly plan: ₪__ — to complete].`,`• Cash from the customer: the courier collects and confirms at delivery; settlement appears in reports.`,`• Card: via Grow's secure payment page once the account is activated with Grow.`,`• Invoices are issued by [the Operator / the delivery company — to complete].`],
 ['Damage and loss',`[For legal completion: liability for damage, loss, delay, compensation cap, complaint process]. Complaints via "Support" on the order or ${m(MAIL.support)} within 48 hours.`],
 ['Termination',`Either party may terminate with 14 days' notice. The Operator may suspend immediately for breach, fraud or risk. Accrued payment obligations survive.`],
 ['Contact',`${m(MAIL.business)}`]
]},
'courier-terms':{he:[
 ['מעמד השליח',`הסכם זה חל על שליחים עצמאיים בשוק הפתוח של דקה. השליח הוא נותן שירות עצמאי (עוסק פטור/מורשה) ואינו עובד של המפעיל או של העסקים. השליח בוחר אם ומתי לפתוח משמרת ואילו הצעות לקבל. [לבדיקה משפטית: עמידה בדיני עבודה ומבחני העסקה.] שליחים של חברת משלוחים כפופים להסכם שלהם מול החברה.`],
 ['דרישות',`• גיל 18 ומעלה, רישיון נהיגה בתוקף לסוג הרכב, ביטוח חובה וצד ג' בתוקף.`,`• רישום כעוסק ודיווח לרשויות המס וביטוח לאומי באחריות השליח.`,`• מכשיר עם אפליקציית דקה ואישור מיקום בזמן משמרת.`],
 ['ביצוע משלוח',`• קבלת הצעה מחייבת הגעה לאיסוף בזמן סביר ומסירה בקוד המסירה (PIN) של הלקוח.`,`• איסור על פתיחת האריזה, על שימוש בפרטי הלקוח לכל מטרה אחרת ועל יצירת קשר שלא לצורך המשלוח.`,`• בטיחות: ציות לחוקי התעבורה, שימוש באפליקציה רק בעצירה בטוחה, ציוד מגן.`,`• אלכוהול: מסירה רק לבגיר לאחר בדיקת תעודה.`],
 ['תמורה ותשלום',`• התמורה לכל משלוח מוצגת לפני הקבלה.`,`• מזומן שנגבה מהלקוח מתקזז מול התמורה בדוח ההתחשבנות.`,`• [מועדי תשלום, אמצעי תשלום, עמלת פלטפורמה — להשלמה].`,`• השליח מפיק חשבונית/קבלה כנדרש בדין.`],
 ['מיקום ופרטיות',`המיקום נשלח רק בזמן משמרת ומשמש לשיבוץ ולמעקב הלקוח. בסיום המשמרת השליחה נעצרת. פרטים ב<a href="/privacy.html">מדיניות הפרטיות</a>.`],
 ['השעיה וסיום',`המפעיל רשאי להשעות שליח במקרה של תלונות חוזרות, הונאה, מסירה ללא PIN, פגיעה בבטיחות או הפרת חוק. השליח רשאי להפסיק להשתמש בשירות בכל עת ולמחוק את החשבון.`],
 ['יצירת קשר',`${m(MAIL.support)}`]
],en:[
 ['Courier status',`This agreement applies to independent couriers on the Dakka open market. The courier is an independent service provider (registered business) and not an employee of the Operator or of the businesses. The courier chooses whether and when to start a shift and which offers to accept. [Legal review: employment-law tests.] Couriers of a delivery company are governed by their agreement with that company.`],
 ['Requirements',`• Age 18+, a valid licence for the vehicle, valid compulsory and third-party insurance.`,`• Registration as a business and reporting to the tax authority and National Insurance are the courier's responsibility.`,`• A device with the Dakka app and location permission during shifts.`],
 ['Performing a delivery',`• Accepting an offer means arriving for pickup in reasonable time and delivering with the customer's PIN.`,`• Do not open packages, use customer details for any other purpose, or contact customers beyond the delivery.`,`• Safety: obey traffic law, use the app only when safely stopped, wear protective gear.`,`• Alcohol: hand over only to an adult after ID check.`],
 ['Pay',`• The pay for each delivery is shown before acceptance.`,`• Cash collected from customers is offset against pay in the settlement report.`,`• [Payment dates, method, platform fee — to complete].`,`• The courier issues invoices/receipts as required by law.`],
 ['Location and privacy',`Location is sent only during a shift and is used for dispatch and customer tracking. Ending the shift stops it. See the <a href="/privacy.html">Privacy Policy</a>.`],
 ['Suspension and termination',`The Operator may suspend a courier for repeated complaints, fraud, delivery without PIN, safety violations or breach of law. The courier may stop using the service at any time and delete the account.`],
 ['Contact',`${m(MAIL.support)}`]
]},
cancellation:{he:[
 ['ביטול משלוח על ידי העסק',`• הזמנה מתוזמנת או הזמנה שעדיין לא שובץ לה שליח — ניתן לבטל ללא עלות, מתוך ההזמנה או מהקופה.`,`• לאחר ששליח שובץ ובדרך לאיסוף — [דמי ביטול: __ ₪ / חלק ממחיר המשלוח — להשלמה].`,`• לאחר איסוף — לא ניתן לבטל דרך המערכת; יש לפנות לתמיכה.`],
 ['ביטול על ידי שליח',`שליח רשאי לשחרר הזמנה לפני האיסוף; ההזמנה חוזרת לשיבוץ אוטומטית. שחרורים חוזרים עלולים להביא להשעיה.`],
 ['החזרים',`• תשלום בכרטיס עבור משלוח שלא בוצע מסיבה התלויה בנו או בשליח — יוחזר במלואו לאמצעי התשלום המקורי תוך 14 יום.`,`• משלוח שבוצע חלקית, באיחור או עם נזק — ייבדק לגופו לאחר פנייה דרך "תמיכה" בהזמנה או ל-${m(MAIL.support)} תוך 48 שעות.`,`• מנוי חודשי: ניתן לבטל בכל עת; הביטול ייכנס לתוקף בסוף תקופת החיוב. [החזר יחסי — להשלמה בהתאם לחוק הגנת הצרכן].`],
 ['לקוחות קצה',`ביטול או החזר על המוצר עצמו (אוכל, סחורה) הוא באחריות העסק שמכר אותו, בהתאם למדיניות העסק ולחוק הגנת הצרכן, התשמ"א-1981.`],
 ['יצירת קשר',`${m(MAIL.support)}`]
],en:[
 ['Cancellation by the business',`• A scheduled order or one with no courier assigned yet can be cancelled free of charge, in the order or from the POS.`,`• After a courier is assigned and on the way — [cancellation fee: ₪__ / part of the delivery price — to complete].`,`• After pickup — cannot be cancelled in the system; contact support.`],
 ['Cancellation by a courier',`A courier may release an order before pickup; it returns to dispatch automatically. Repeated releases may lead to suspension.`],
 ['Refunds',`• A card payment for a delivery not performed for a reason attributable to us or the courier is refunded in full to the original method within 14 days.`,`• Partial, late or damaged deliveries are reviewed case by case after a request via "Support" on the order or ${m(MAIL.support)} within 48 hours.`,`• Monthly plans can be cancelled at any time, effective at the end of the billing period. [Pro-rata refund — to complete per consumer law].`],
 ['End customers',`Cancellation or refund of the product itself (food, goods) is the responsibility of the business that sold it, under its policy and the Consumer Protection Law, 5741-1981.`],
 ['Contact',`${m(MAIL.support)}`]
]},
'fleet-terms':{he:[
 ['הצדדים והשירות',`הסכם זה בין ${CO.he} ("המפעיל") לבין חברת משלוחים / קבלן משלוחים ("החברה") המשתמשת בדקה לניהול הצי שלה. דקה מספקת תוכנה בלבד; החברה היא נותנת שירות המשלוח ללקוחותיה ואחראית לשליחיה.`],
 ['מה החברה מקבלת',`• לוח בקרה חי, מפת צי, שיבוץ אוטומטי וידני, משמרות, אזורים ותמחור לכל עסק, חיבור קופות, דוחות, התחשבנות ושליחים, הזמנות מתוזמנות, צ'אט והתראות.`,`• חשבונות עובדים (סדרן) עם הרשאות מוגבלות.`,`• הפרדה מלאה: חברה אחרת אינה יכולה לראות את הזמנותיה, עסקיה או שליחיה.`],
 ['אחריות החברה',`• לגייס ולהכשיר שליחים, לוודא רישיונות, ביטוחים ועמידה בדיני עבודה / התקשרות מול השליחים.`,`• לקבוע מחירים מול העסקים ולהפיק להם חשבוניות.`,`• לטפל בתלונות לקוחות ועסקים, ובנזקים או אובדן במשלוחים שביצעה.`,`• לשמור על סודיות סיסמאות ומפתחות קופה, ולהסיר גישה של עובדים שעזבו.`],
 ['מנוי ועמלות',`[להשלמה: מחיר מנוי חודשי, עמלה לכל משלוח, תקופת ניסיון, אמצעי תשלום, הצמדה ומע"מ]. המנוי ניתן לביטול בהודעה של 30 יום.`],
 ['נתונים',`החברה היא "בעל השליטה" במידע על לקוחותיה ושליחיה; המפעיל מעבד את המידע עבורה לצורך מתן השירות בלבד. [להשלמה: הסכם עיבוד מידע לפי תקנות הגנת הפרטיות (אבטחת מידע), התשע"ז-2017]. ניתן לבקש ייצוא נתונים בעת סיום ההתקשרות.`],
 ['זמינות ותמיכה',`גיבוי יומי, ניטור כל 5 דקות והפעלה מחדש אוטומטית. [להשלמה: זמני תגובה לתקלות, SLA, פיצוי]. תמיכה: ${m(MAIL.support)}.`],
 ['סיום',`כל צד רשאי לסיים בהודעה של 30 יום. המפעיל רשאי להשעות מיד במקרה של הפרה מהותית, הונאה או סיכון בטיחותי.`],
 ['יצירת קשר',`${m(MAIL.business)}`]
],en:[
 ['Parties and service',`This agreement is between ${CO.en} (the "Operator") and a delivery company / contractor (the "Company") using Dakka to run its fleet. Dakka provides software only; the Company provides the delivery service to its clients and is responsible for its couriers.`],
 ['What the Company gets',`• Live board, fleet map, automatic and manual dispatch, shifts, zones and per-business pricing, POS connections, reports, courier settlement, scheduled orders, chat and notifications.`,`• Staff accounts (dispatcher) with limited permissions.`,`• Full separation: no other company can see its orders, businesses or couriers.`],
 ['Company responsibilities',`• Recruit and train couriers; ensure licences, insurance and compliance with employment / contracting law.`,`• Set prices with businesses and invoice them.`,`• Handle customer and business complaints, damage and loss in its deliveries.`,`• Keep passwords and POS secrets confidential and remove access of staff who leave.`],
 ['Plan and fees',`[To complete: monthly fee, per-delivery fee, trial, payment method, indexation and VAT]. The plan can be cancelled with 30 days' notice.`],
 ['Data',`The Company is the controller of its clients' and couriers' data; the Operator processes it on the Company's behalf only to provide the service. [To complete: data processing agreement under the Privacy Protection (Data Security) Regulations, 2017]. A data export can be requested at termination.`],
 ['Availability and support',`Daily backups, monitoring every 5 minutes and automatic restart. [To complete: response times, SLA, credits]. Support: ${m(MAIL.support)}.`],
 ['Termination',`Either party may terminate with 30 days' notice. The Operator may suspend immediately for material breach, fraud or safety risk.`],
 ['Contact',`${m(MAIL.business)}`]
]},
location:{he:[
 ['מי משתף מיקום',`מעקב רציף מיועד לשליחים במשמרת פעילה בלבד. אפשר לבחור מיקום חד־פעמי לצורך הזמנה או מיקום המפה בעת הגדרת אזור. היעד שנבחר נשמר בהזמנה.`],
 ['מתי',`• המיקום נשלח מרגע לחיצה על "התחלת משמרת" ועד "סיום משמרת".`,`• באפליקציה ניתן לאשר מיקום "תמיד" (ברקע), כדי שהמעקב ימשיך כשהמסך כבוי או כשעוברים לאפליקציית ניווט. בזמן זה מוצגת התראה קבועה (Android) או חיווי מיקום (iPhone).`,`• בסיום המשמרת, ביציאה מהחשבון או בביטול ההרשאה — השליחה נעצרת מיד.`],
 ['למה',`• שיבוץ לשליח הקרוב ביותר וחישוב זמן הגעה.`,`• הצגת מיקום השליח לעסק ולחברה בזמן המשלוח.`,`• דף מעקב ללקוח — מיקום השליח בלבד, רק בזמן שהמשלוח בדרך אליו, ללא שם או טלפון.`],
 ['מה לא',`איננו משתמשים במיקום לפרסום, איננו מוכרים אותו, ואיננו אוספים מיקום מחוץ למשמרת.`],
 ['שליטה',`ניתן לבטל הרשאת מיקום בהגדרות המכשיר בכל עת. ללא מיקום אי אפשר לקבל הצעות משלוח. פרטים נוספים ב<a href="/privacy.html">מדיניות הפרטיות</a>.`]
],en:[
 ['Who shares location',`Continuous tracking applies only to couriers on active shifts. A user can also choose a one-time device location for an order or to center the zone editor map. The selected destination is saved with the order.`],
 ['When',`• Location is sent from "Start shift" until "End shift".`,`• In the app you may allow location "Always" (background) so tracking continues with the screen off or while using a navigation app. A persistent notification (Android) or location indicator (iPhone) is shown meanwhile.`,`• Ending the shift, signing out or revoking permission stops it immediately.`],
 ['Why',`• Dispatch to the nearest courier and ETA calculation.`,`• Showing the courier's position to the business and company during the delivery.`,`• Customer tracking page — courier position only, only while the delivery is on its way, without name or phone.`],
 ['What we never do',`We do not use location for advertising, do not sell it, and do not collect it outside shifts.`],
 ['Control',`You can revoke location permission in device settings at any time. Without location you cannot receive delivery offers. More in the <a href="/privacy.html">Privacy Policy</a>.`]
]},
cookies:{he:[
 ['הזמנות איסוף',`מזהה ההזמנה נשמר בלשונית לצורך בדיקת מצב. כרטיסיית נאמנות נשמרת רק לבקשתכם בדפדפן האישי. מזהה מגובב מקשר בין הזמנות לכרטיסייה בשרת. ניקוי האחסון המקומי עלול לגרום לאובדן הגישה לחותמות. אין להשתמש בכרטיסייה במכשיר משותף.`],
 ['בקצרה',`דקה אינה משתמשת בעוגיות פרסום, מעקב או ניתוח של צד שלישי.`],
 ['מה נשמר במכשיר',`• אסימון כניסה (session) — כדי להישאר מחובר. נמחק ביציאה, ותוקפו 12 שעות.`,`• העדפת שפה ותצוגה.`,`• קובצי האתר במטמון (Service Worker) — לטעינה מהירה ולעבודה בקליטה חלשה.`,`• מנוי להתראות (אם אישרתם).`,`כל אלה הכרחיים לפעולת השירות, ולכן אינם דורשים הסכמה נפרדת. [לבדיקה משפטית].`],
 ['צד שלישי',`מפות Apple נטענות מ-Apple בעת הצגת מפה, ועמוד הסליקה של Grow נפתח בעת תשלום — לכל אחד מהם מדיניות משלו.`],
 ['מחיקה',`ניתן למחוק נתוני אתר בהגדרות הדפדפן. היציאה מהחשבון מוחקת את אסימון הכניסה.`]
],en:[
 ['Pickup orders',`This tab stores the receipt for status checks. If you opt in, a loyalty card stays in your browser and a hashed identifier links pickup orders to that card on the server. Clearing local storage may lose access to stamps. Avoid using a loyalty card on a shared device.`],
 ['In short',`Dakka uses no third-party advertising, tracking or analytics cookies.`],
 ['What is stored on your device',`• A sign-in token (session) to keep you signed in. Removed at sign-out; valid 12 hours.`,`• Language and display preference.`,`• Cached site files (Service Worker) for fast loading and weak reception.`,`• Your notification subscription (if you allowed it).`,`All are strictly necessary for the service and need no separate consent. [Legal review].`],
 ['Third parties',`Apple Maps loads from Apple when a map is shown, and Grow's payment page opens when you pay — each has its own policy.`],
 ['Removal',`Clear site data in your browser settings. Signing out removes the sign-in token.`]
]},
help:{he:[
 ['יצירת קשר ותמיכה',`• תמיכה טכנית ובעיות בהזמנה: ${m(MAIL.support)} — או כפתור "תמיכה" בתוך ההזמנה.`,`• עסקים, חברות משלוחים ושיתופי פעולה: ${m(MAIL.business)}`,`• כללי: ${m(MAIL.info)}`,`• טופס פנייה: <a href="/#contact">בדף הבית</a>. נחזור אליכם ביום העסקים הבא.`],
 ['הצטרפות — מסעדה או עסק עצמאי',`• בדף הבית ← "הצטרפות עצמאית" ← סוג חשבון "מסעדה / עסק עצמאי".`,`• ממלאים שם, שם העסק, טלפון, אזור (למשל "רעננה"), אימייל וסיסמה, ומאשרים את <a href="/terms.html">התנאים</a> ואת <a href="/business-terms.html">הסכם העסקים</a>.`,`• לאחר אישור (בדרך כלל באותו יום): מוסיפים סניף עם כתובת, ומזמינים שליח — המחיר מוצג מראש.`,`• רוצים לקבל הזמנות ישירות מהקופה? "חיבור לקופה" במסך העסק.`],
 ['הצטרפות — שליח עצמאי',`• "הצטרפות עצמאית" ← "שליח עצמאי", בוחרים סוג רכב ואזור פעילות.`,`• לאחר אישור: "התחלת משמרת" ← מאשרים מיקום ← הצעות באזור יופיעו עם התמורה מראש.`,`• המסירה ללקוח מתבצעת עם קוד PIN שהלקוח מקבל. ראו <a href="/courier-terms.html">הסכם השליחים</a>.`],
 ['הצטרפות — חברת משלוחים',`פנו ל-${m(MAIL.business)}. אנחנו פותחים חשבון מנהל, ומשם מזמינים מסעדות ושליחים בקישורי הצטרפות אישיים (תוקף 24 שעות, לשימוש חד-פעמי). ראו <a href="/fleet-terms.html">הסכם חברות המשלוחים</a>.`],
 ['שאלות נפוצות',`• <b>כמה זה עולה?</b> בשוק הפתוח המחיר מחושב לפי מרחק נסיעה בכביש ומוצג לפני האישור. לחברות משלוחים — מנוי חודשי לפי הסכם.`,`• <b>איך הלקוח עוקב?</b> העסק שולח קישור מעקב; הלקוח רואה סטטוס ומיקום שליח, בלי פרטים אישיים.`,`• <b>אפשר להזמין מראש?</b> כן — עד 7 ימים קדימה. ההזמנה נשלחת לשליחים כחצי שעה לפני האיסוף.`,`• <b>אפשר לבטל?</b> כן, כל עוד לא שובץ שליח. ראו <a href="/cancellation.html">ביטולים והחזרים</a>.`,`• <b>אפשר לתת גישה לעובדים?</b> כן — "צוות והרשאות": סדרן לחברה, עובד קופה למסעדה, עם הרשאות מוגבלות.`,`• <b>איזה קופות נתמכות?</b> כל קופה או ערוץ הזמנות שיכול לשלוח Webhook, כולל מיפוי שדות מותאם. חיבור ישיר ל-Tabit — בתהליך מול הספק.`,`• <b>תשלום באשראי?</b> דרך Grow — יופעל לאחר השלמת ההתקשרות מול Grow.`,`• <b>איך מוחקים חשבון?</b> <a href="/account-deletion.html">מחיקת חשבון</a>.`]
],en:[
 ['Contact and support',`• Technical support and order problems: ${m(MAIL.support)} — or the "Support" button inside the order.`,`• Businesses, delivery companies and partnerships: ${m(MAIL.business)}`,`• General: ${m(MAIL.info)}`,`• Contact form: <a href="/#contact">on the home page</a>. We reply the next business day.`],
 ['Joining — independent restaurant or business',`• Home page → "Independent sign-up" → account type "Restaurant / independent business".`,`• Enter name, business name, phone, area (e.g. "Ra'anana"), email and password, and accept the <a href="/terms.html">terms</a> and the <a href="/business-terms.html">business agreement</a>.`,`• After approval (usually the same day): add a branch with its address and order a courier — the price is shown up front.`,`• Want orders straight from your POS? "POS connection" in the business screen.`],
 ['Joining — independent courier',`• "Independent sign-up" → "Independent courier", choose vehicle and area.`,`• After approval: "Start shift" → allow location → offers nearby appear with the pay shown up front.`,`• Hand-over uses the customer's PIN code. See the <a href="/courier-terms.html">courier agreement</a>.`],
 ['Joining — delivery company',`Write to ${m(MAIL.business)}. We open a manager account; from there you invite restaurants and couriers with personal, single-use links (24 hours). See the <a href="/fleet-terms.html">delivery company agreement</a>.`],
 ['FAQ',`• <b>What does it cost?</b> On the open market the price is based on road distance and shown before you confirm. Delivery companies pay a monthly plan by agreement.`,`• <b>How does the customer track?</b> The business sends a tracking link; the customer sees status and courier position, no personal details.`,`• <b>Can I schedule?</b> Yes — up to 7 days ahead. The order goes to couriers about 30 minutes before pickup.`,`• <b>Can I cancel?</b> Yes, until a courier is assigned. See <a href="/cancellation.html">Cancellations & Refunds</a>.`,`• <b>Can staff get access?</b> Yes — "Staff & permissions": dispatcher for companies, cashier for restaurants, with limited permissions.`,`• <b>Which POS systems?</b> Any POS or ordering channel that can send a webhook, including custom field mapping. A direct Tabit connection is in progress with the vendor.`,`• <b>Card payments?</b> Through Grow — enabled once the Grow agreement is complete.`,`• <b>How do I delete my account?</b> <a href="/account-deletion.html">Account Deletion</a>.`]
]},
'account-deletion':{he:[
 ['מחיקה מתוך האפליקציה',`• היכנסו לחשבון ← "מחיקת חשבון" (בתחתית המסך) ← הזינו את הסיסמה ← אישור.`,`• המחיקה מיידית: הכניסה נחסמת, כל החיבורים במכשירים מנותקים, והתראות ומיקום מופסקים.`,`• אי אפשר למחוק חשבון כשיש משלוח פעיל (שליח במשמרת עם משלוח, או עסק עם הזמנה פתוחה/מתוזמנת) — יש לסיים או לבטל קודם.`],
 ['מה נמחק ומה נשמר',`הפרופיל מוחלף, הגישה נחסמת ופרטי ההרשמה, אסימוני ההתראות וחיבורי הקופה מוסרים. כתובות, פרטי קשר, הודעות, סניפים, רשומות כספיות וגיבויים עשויים להישאר במערכות אחרות. [לקבוע נוהל צמצום ומחיקה ולוחות זמנים לפני השקה].`],
 ['בקשה ללא גישה לאפליקציה',`ניתן לשלוח בקשה ל-${m(MAIL.support)} מכתובת האימייל הרשומה בחשבון. נאמת את הזהות ונבצע את המחיקה תוך 30 יום.`],
 ['עובדים וחברות',`בעל חשבון יכול להסיר עובד (סדרן/קופה) מ"צוות והרשאות" — הגישה נחסמת מיד. חברת משלוחים יכולה להשבית שליח שלה.`]
],en:[
 ['Delete in the app',`• Sign in → "Delete account" (bottom of the screen) → enter your password → confirm.`,`• Deletion is immediate: sign-in is blocked, all device sessions end, notifications and location stop.`,`• An account cannot be deleted during an active delivery (courier with a job, or business with an open/scheduled order) — finish or cancel first.`],
 ['What is deleted and kept',`The profile is replaced, access is blocked and signup details, push tokens and POS connections are removed. Other records and backups may retain addresses, contact details, messages, branches and financial records. [Define and implement redaction and retention schedules before launch].`],
 ['Request without app access',`Email ${m(MAIL.support)} from the account's registered address. We verify identity and delete within 30 days.`],
 ['Staff and companies',`Account owners can remove staff (dispatcher/cashier) in "Staff & permissions" — access ends immediately. Delivery companies can disable their couriers.`]
]}
}
const css=`body{margin:0;background:#0B0B0B;color:#e9e6f2;font:16px/1.7 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}main{max-width:780px;margin:0 auto;padding:28px 16px 64px}
h1{color:#A3FF12;font-size:28px;margin:.4em 0}h2{color:#C9B8FF;font-size:19px;margin-top:26px}a{color:#A3FF12}p,li{color:#cfcadb}
nav{display:flex;flex-wrap:wrap;gap:8px 14px;font-size:14px;border-bottom:1px solid #31273e;padding-bottom:12px}nav a{text-decoration:none;color:#C9B8FF}nav a[aria-current]{color:#A3FF12;font-weight:700}
section[lang=en]{direction:ltr;border-top:1px solid #31273e;margin-top:44px;padding-top:10px}.note{background:#191826;border:1px solid #8a6a1f;border-radius:12px;padding:10px 14px;color:#ffcf66}.meta{color:#8d86a3;font-size:14px}`
const render=(parts)=>parts.map(([h,...body])=>{
 const items=body.filter(x=>x.startsWith('• ')),paras=body.filter(x=>!x.startsWith('• '))
 return `<h2>${h}</h2>`+(items.length?'<ul>'+items.map(x=>'<li>'+x.slice(2)+'</li>').join('')+'</ul>':'')+paras.map(x=>'<p>'+x+'</p>').join('')
}).join('\n')
for(const [id,he,en] of PAGES){
 const nav=lang=>'<nav>'+PAGES.map(([p,h,e])=>`<a href="/${p}.html"${p===id?' aria-current="page"':''}>${lang==='he'?h:e}</a>`).join('')+'<a href="/">'+(lang==='he'?'לדף הבית':'Home')+'</a></nav>'
 const html=`<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>דקה · ${he} · Dakka ${en}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>${css}</style></head>
<body><main>
${nav('he')}
${id==='help'?'':'<p class="note">טיוטה לבדיקה משפטית — טרם אושרה על ידי עורך דין. יש להשלים את הפרטים בסוגריים מרובעים. · Draft for legal review — not yet approved by a lawyer.</p>\n'}
<h1>${he} — דקה</h1><p class="meta">עדכון אחרון: ${UPDATED}</p>
${render(DOCS[id].he)}
<section lang="en">
<h1>${en} — Dakka</h1><p class="meta">Last updated: ${UPDATED}</p>
${render(DOCS[id].en)}
${nav('en')}
</section>
</main></body></html>
`
 fs.writeFileSync(path.join(__dirname,'..','operations',id+'.html'),html)
}
console.log('legal pages:',PAGES.map(p=>p[0]+'.html').join(', '))
