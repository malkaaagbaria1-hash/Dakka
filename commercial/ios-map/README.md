# דקה · מפת ההדגמה ל־iPhone

בפתיחה הראשונה שפת הממשק היא עברית מימין לשמאל. הבחירה השנייה היא English משמאל לימין. האפליקציה זוכרת את הבחירה, וניתן לשנות אותה גם בזמן צפייה במפה. שם היישום במסך הבית ובקשת הגישה לרשת המקומית נקבעים לפי שפת המערכת של iOS. התרגום לערבית נשמר בקובץ `Archived/ar.json` מחוץ ליישום.

1. פתחו את `DakkaMap.xcodeproj` ב־Xcode 15 ומעלה ב־Mac ובחרו יעד iPhone עם iOS 17 ומעלה. לשימוש במכשיר אמיתי בחרו צוות חתימה ומזהה יישום פנוי.
2. הפעילו `node local/server.cjs --lan` מתיקיית Dakka-Presentation במחשב ההדגמה ופתחו בדפדפן את הכתובת המקומית שמוצגת. פתחו את אפשרות חיבור הטלפונים.
3. חברו את הטלפון לאותה רשת פרטית. בחרו תמונת QR או הדביקו את הקישור המלא עם רכיב `#room=`. אשרו גישה לרשת המקומית.
4. צרו משלוח במסך המסעדה, אשרו את המשימה במסך שליח החברה וסמנו איסוף. המפה מציגה את מיקום השליח המדומה ומתעדכנת כל שלוש שניות בזמן שהיישום פעיל.
5. בחרו משלוח כדי להציג את נקודות האיסוף והמסירה. חישוב מסלול ופתיחה במפות משתמשים בשירותי Apple. אין צורך במפתח של Google או Firebase.

החיבור לשרת מתבצע ב־HTTP מקומי ללא הצפנה. השתמשו רק בנתוני דוגמה ברשת פרטית מהימנה. אל תשתפו את קישור החדר. אחרי הפעלה מחדש של השרת יש להתחבר מחדש באמצעות הקוד החדש.

## Dakka · iPhone demo map

Hebrew is the default. Choose English in the top selector for left-to-right controls. The app remembers this preference. iOS determines the Home Screen name and local network permission text using its system language settings. The Arabic translation is archived outside the app target.

Open `DakkaMap.xcodeproj` in Xcode 15 or later on macOS. Select iOS 17 or later and configure signing for a physical iPhone. Start `node local/server.cjs --lan` from Dakka-Presentation, open the desktop phone pairing panel, and connect the phone to the same private Wi-Fi. Import a QR image or paste the complete room URL, including the fragment. Grant local network access. Create a fleet delivery and accept it as the fleet driver. The app polls for simulated positions every three seconds in the foreground. Choose a delivery to see its endpoints and optionally request Apple driving directions.

Use only synthetic data. The local HTTP link grants room access and is unencrypted. Reconnect with a fresh link after restarting the server. Map tiles and directions may require Apple services. See [MapKit](https://developer.apple.com/documentation/mapkit/map), [MKDirections](https://developer.apple.com/documentation/mapkit/mkdirections) and [local network access](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking).

Run `node check.cjs` for static checks of Xcode references, 26 Hebrew and English labels, the archived translations and room request fields. These checks passed on Windows. Native compilation, signing, rendering, device pairing and Apple routing require verification on macOS and iPhone.

```sh
xcodebuild -project DakkaMap.xcodeproj -target DakkaMap -sdk iphonesimulator -configuration Debug CODE_SIGNING_ALLOWED=NO build
```
