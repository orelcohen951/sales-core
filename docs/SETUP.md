# הקמת עסק חדש על Sales Core

## מה צריך לפני
- חשבון Supabase (ארגון בתשלום מומלץ, לגיבויים) ו-Personal Access Token.
- חשבון Cloudflare (לאתר) עם API Token שמותר לו Pages.
- Node 20 ומעלה.

## שלב 1: קובץ ההגדרות של העסק
- מעתיקים את `businesses/example-clinic.json` ל-`businesses/<שם-העסק>.json` ומשנים:
  - `business`: שם, צבעים, לוגו, מייל שולח.
  - `roles`: תפקידים והרשאות. חייב להיות תפקיד `admin`.
  - `stages`: שלבי המכירה, לפחות שלב "פתוח", שלב "won" ושלב "lost".
  - `custom_fields`: השדות של העסק בכרטיס לקוח, ומאיזה שלב כל שדה חובה.
  - `sources`, `lost_reasons`, `products`, `routing`, `templates`, `automations`, `targets`.
  - `admin` + `users`: מי מקבל הזמנה במייל.
- אסור לשים בקובץ מפתחות או סיסמאות. הכלי עוצר אם הוא מזהה משהו שנראה כמו סוד.
- בדיקה: `node tools/new-business.mjs validate businesses/<slug>.json`

## שלב 2: ניסיון על המחשב (לא חובה)
- `node tools/new-business.mjs local businesses/<slug>.json` יוצר בסיס נתונים מקומי עם ההגדרות.
- `node web/build.mjs --demo businesses/<slug>.json --out web/dist/demo` מראה את המערכת עם נתונים לדוגמה, בלי שרת. טוב להצגה ללקוח לפני שמקימים.

## שלב 3: הקמה אמיתית
- משתני סביבה (רק בטרמינל, לא בקבצים):
  - `SUPABASE_ACCESS_TOKEN`, `SUPABASE_ORG_ID`
  - `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
  - לא חובה, לפי החיבורים: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `RESEND_API_KEY`, `LEAD_INTAKE_SECRET`
- קודם ריצת ניסיון: `node tools/new-business.mjs deploy businesses/<slug>.json --dry-run`
- ואז: `node tools/new-business.mjs deploy businesses/<slug>.json`
- הכלי: יוצר פרויקט Supabase, מריץ מיגרציות, מכניס הגדרות, נועל הרשמה ומדליק 2FA, מזמין את המשתמשים, שומר סודות, מעלה פונקציות, בונה ומעלה את האתר.
- אם משהו נכשל באמצע, מריצים את אותה פקודה שוב והיא ממשיכה מאותו שלב.
- סיסמת מסד הנתונים מודפסת פעם אחת. שומרים אותה במנהל סיסמאות.

## שלב 4: אחרי ההקמה
- Supabase Dashboard ← Integrations ← Cron: להוסיף הרצה כל 5 דקות של הפונקציה `automation-runner` (עם service role).
- במערכת, הגדרות ← חיבורים: להדליק וואטסאפ/מייל במצב בדיקה (מספר פנימי), לבדוק, ורק אז לכבות את מצב הבדיקה.
- הגדרות ← תבניות ואוטומציות: להדליק כל אוטומציה בנפרד.
- טפסים ודפי נחיתה שולחים לידים ל-`https://<ref>.supabase.co/functions/v1/lead-intake` עם כותרת `x-intake-secret`.

## מה לא מעתיקים לעולם בין עסקים
- נתוני לקוחות, הקלטות, קבצים וחוזים.
- מפתחות, טוקנים וסיסמאות. כל עסק מקבל משלו.
- מספרי טלפון ומיילים של עסק אחר.
