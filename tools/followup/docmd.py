import sys, json
sys.path.insert(0, '.')
from content import W, MONTHS, OFFERS
PREFIX = 'פרסומת | '
def month(w):
    for a,b,t in MONTHS:
        if a<=w<=b: return t
# s2 map
s2 = ['## מפת 26 השבועות', '', 'שישה חודשים, נושא לכל חודש, והצעה בסוף כל חודש. ההצעות לא "רק היום": פגישת אפיון ללא עלות, תכנון פיננסי, או העסקה שפתוחה באותו רגע (קישור אחד שמתעדכן בהגדרות, כך שההצעה אף פעם לא מיושנת).', '']
for a,b,t in MONTHS:
    s2.append(f'- **{t}** (שבועות {a}-{b})')
    for w in W:
        if a<=w[0]<=b:
            s2.append(f'    - שבוע {w[0]}: {w[1].split(": ",1)[1]}' + (f' · הצעה: {OFFERS[w[0]]}' if w[0] in OFFERS else ''))
s3 = ['## 26 המיילים', '', f'כל מייל יוצא ביום הראשון של השבוע. לנושא מתווסף אוטומטית "{PREFIX.strip()}" (חובה לפי החוק), ובתחתית: השם והכתובת של החברה, הסתייגות "המידע כללי בלבד", וקישור הסרה בלחיצה.', '']
s4 = ['## 26 הודעות הוואטסאפ', '', 'כל הודעה יוצאת ביום הרביעי של השבוע, ממספר בולדוג. כי הלקוח בדרך כלל לא כתב לנו ב-24 השעות האחרונות, כל הודעה היא תבנית שמטא צריך לאשר (myside_fu_01 עד myside_fu_26). בראש כל הודעה "פרסומת | MY SIDE" ובסופה "להסרה השיבו הסר".', '']
def md(t):
    out=[]
    for line in t.split('\n'):
        line=line.replace('{first}','[שם]').replace('{book_link}','[קישור לקביעת פגישה]').replace('{deal_link}','[קישור לעסקה הפתוחה]').replace('{podcast_link}','[קישור לפודקאסט]')
        out.append(line if line.strip() else '')
    # bold *x* -> **x**
    import re
    s='\n'.join(out)
    s=re.sub(r'(?<!\*)\*([^*\n]+)\*(?!\*)', r'**\1**', s)
    return s
for w,subj,mail,wa in W:
    s3.append(f'### שבוע {w} · {subj}')
    s3.append('')
    s3.append(md(mail).replace('\n','  \n').replace('  \n  \n','\n\n'))
    s3.append('')
    s4.append(f'**שבוע {w}** (myside_fu_{w:02d})')
    s4.append('')
    s4.append(md(wa).replace('\n','  \n').replace('  \n  \n','\n\n'))
    s4.append('')
json.dump({'s2':'\n'.join(s2),'s3':'\n'.join(s3),'s4':'\n'.join(s4)}, open('/tmp/claude-0/fu/doc.json','w'), ensure_ascii=False)
print(len('\n'.join(s3)), len('\n'.join(s4)))
