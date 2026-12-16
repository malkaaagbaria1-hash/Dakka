# דקה — הקמת שרת הייצור (VPS)

## 1. מה לקנות (את זה אתה עושה)
**ההמלצה: Kamatera, מרכז נתונים בתל אביב.** השהיה נמוכה לטלפונים בישראל, והנתונים נשמרים בישראל.

- הרשמה (כולל ניסיון חינם ל-30 יום): https://www.kamatera.com/free-trial/
- בעת יצירת השרת בוחרים:
  - Zone: **Israel – Tel Aviv**
  - OS: **Ubuntu 24.04 LTS**
  - CPU: **Type A, 1 vCPU**
  - RAM: **2 GB** (1 GB מספיק להתחלה; 2 GB מומלץ)
  - Disk: **20–30 GB SSD**
  - Daily Backup: **מומלץ לסמן**
- המחיר הבסיסי שמופיע באתר שלהם: **4$ לחודש** (1 vCPU / 1 GB / 20 GB). עם 2 GB המחיר גבוה יותר — המחיר הסופי מוצג במסך ההזמנה; לאשר רק אחרי שראית אותו.
- **חלופה:** DigitalOcean, שרת Basic ב-6$ לחודש, אזור Frankfurt (ללא מרכז נתונים בישראל).
- **Hetzner:** כרגע מציג "unavailable" ביצירת שרתים, ואין לו אזור בישראל.

**דומיין** (בערך 60–100 ₪ לשנה, דרך רשם מוסמך של ISOC-IL), למשל `dakka.co.il`. מגדירים רשומת DNS:
`dakka.co.il  A  <כתובת ה-IP של השרת>`

## 2. התקנה ראשונה (מהמחשב שלך, PowerShell, מתוך תיקיית Dakka)
```powershell
.\deploy\deploy.ps1 -Server root@<IP> -Install -Domain dakka.co.il -Email <האימייל שלך>
```
הפקודה מבצעת:
- התקנה של Node 24, Caddy (HTTPS אוטומטי מ-Let's Encrypt), חומת אש, fail2ban ועדכוני אבטחה אוטומטיים.
- הרשמה של שירות מוגן תחת משתמש נפרד.
- הגדרת גיבוי יומי ב-03:15, עם שמירה ל-14 יום.
- הרצת כל הבדיקות, ורק אם עברו — העלאה והפעלה עם בדיקת תקינות, וחזרה אוטומטית לגרסה הקודמת אם משהו נכשל.

## 3. חשבונות ראשונים (על השרת, פעם אחת)
```bash
ssh root@<IP>
cd /opt/dakka/current
sudo -u dakka env $(cat /etc/dakka/env | xargs) node local/pilot-admin.cjs setup <האימייל שלך>
sudo -u dakka env $(cat /etc/dakka/env | xargs) node local/pilot-admin.cjs add-manager "שם הקבלן" manager@company.co.il
```
הסיסמאות מוצגות פעם אחת. הקבלן נכנס לכתובת `https://dakka.co.il`, ו**מעמוד הצוות** שולח קישורי הצטרפות למסעדות ולשליחים.

## 4. עדכון גרסה
```powershell
.\deploy\deploy.ps1 -Server root@<IP>
```

## 5. מפתחות (Apple, APNs, FCM) — בלי להעביר אותם בצ׳אט
שמים את הקבצים בתיקייה `Dakka\local\secrets\` במחשב שלך, ואז מריצים:
```powershell
.\deploy\deploy.ps1 -Server root@<IP> -Secrets
```
הקבצים מועתקים ל-`/etc/dakka/secrets`, נגישים רק לשירות.

| קובץ | מה הוא מפעיל |
|---|---|
| `apple.json` + `AuthKey_XXXX.p8` | Apple Maps (מפה, חיפוש כתובות, ETA, גיאוקוד) |
| `apns.json` + אותו p8 או מפתח נפרד | התראות לאפליקציית iOS |
| `fcm-service-account.json` | התראות לאפליקציית Android |

תבנית `apns.json`: `{"teamId":"XXXXXXXXXX","keyId":"YYYYYYYYYY","keyFile":"AuthKey_YYYYYYYYYY.p8","bundleId":"app.dakka.delivery","production":false}`

## 6. בדיקה ושחזור
- מצב השרת: `https://dakka.co.il/healthz`
- גיבויים: `/var/lib/dakka/backups/`
- שחזור:
  1. `systemctl stop dakka`
  2. מעתיקים את קובץ הגיבוי ל-`/var/lib/dakka/dakka.sqlite`
  3. `chown dakka:dakka /var/lib/dakka/dakka.sqlite`
  4. `systemctl start dakka`
- לוגים: `journalctl -u dakka -f`
