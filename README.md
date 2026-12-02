# My Side: מערכת מכירות חיה ומאובטחת

שכבת עבודה ותצוגה מעל Fireberry. **Fireberry הוא מקור האמת**, והמערכת רק קוראת ממנו.

- `supabase/migrations/`: מסד הנתונים, הרשאות לפי שורה, יומן ביקורת
- `supabase/functions/fireberry-sync/`: סנכרון בקריאה בלבד מ-Fireberry (כבוי כברירת מחדל)
- `tests/`: 32 בדיקות אבטחה על Postgres מקומי עם נתוני דוגמה
- `web/`: האפליקציה (עברית, RTL). `npm ci && node build.mjs` בונה קובץ אחד `web/dist/index.html` עם CSP קשיח, בלי CDN
- `docs/`: רשימת בדיקת אבטחה ומדריך הקמה

**כלל ברזל:** אין נתוני לקוחות אמיתיים עד שכל רשימת הבדיקה מסומנת. אסור לשמור סודות (מפתחות, טוקנים, סיסמאות) במאגר.

## הרצת הבדיקות
```bash
createdb myside_test
psql -d myside_test -f tests/00_supabase_shim.sql
psql -d myside_test -f supabase/migrations/0001_secure_core.sql
psql -d myside_test -f tests/01_seed_sample.sql
python3 tests/run_security_tests.py "dbname=myside_test"
```
