import openpyxl, re, json, hashlib, collections, sys
src = sys.argv[1]; out = sys.argv[2]
ws = openpyxl.load_workbook(src).worksheets[0]
rows = list(ws.iter_rows(min_row=3))
lab_re = re.compile(r'^\s*(\d+)?\s*\(?\s*(.+?)\s*-\s*(\d{6,})\s*\)?\s*$')
def num(s):
    s = re.sub(r'\D', '', str(s or ''))
    return s
def split_party(v):
    """returns (number, label)"""
    v = str(v or '').strip()
    m = re.match(r'^(\d+)\s*\((.+?)\s*-\s*(\d+)\s*\)$', v)
    if m: return m.group(1), re.sub(r'\s+', ' ', m.group(2)).strip()
    m = re.match(r'^(.+?)\s*-\s*(\d{6,})$', v)
    if m and not m.group(1).strip().isdigit(): return m.group(2), re.sub(r'\s+', ' ', m.group(1)).strip()
    if re.fullmatch(r'[\d+]+', v): return num(v), None
    return None, (re.sub(r'\s+', ' ', v).strip() or None)
NON_AGENT = {'סיום שיחה עם הודעה', 'עסק my side', 'ממתין לחיוג', 'לא חייג'}
seen = collections.Counter(); out_rows = []
for r in rows:
    v = [c.value for c in r[:9]]
    if not v[0]: continue
    d, t = str(v[0]).split(' ')
    dd, mm, yy = d.split('/')
    at_local = f'{yy}-{mm}-{dd} {t}'
    typ = str(v[2]).strip()
    h, m_, s = [int(x) for x in str(v[8] or '00:00:00').split(':')]
    dur = h*3600 + m_*60 + s
    cn, cl = split_party(v[4]); tn, tl = split_party(v[5])
    out_dir = typ in ('Click2Call leg2', 'Extension Outgoing', 'Click2Call leg1')
    rep = cl if out_dir else tl
    agent = rep is not None and rep not in NON_AGENT
    status = 'ANSWER' if (dur > 0 and (out_dir or agent)) else 'NOANSWER'
    link = r[7].hyperlink.target if r[7].hyperlink else ''
    cid = None
    if link:
        m = re.search(r'/PlayRecord/([0-9a-z]{20,40})-vc', link)
        if m: cid = m.group(1)
    if not cid:
        key = '|'.join(str(x) for x in [at_local, typ, v[3], v[4], v[5], dur])
        seen[key] += 1
        cid = 'XL-' + hashlib.sha1(key.encode()).hexdigest()[:20] + ('' if seen[key] == 1 else f'-{seen[key]}')
    out_rows.append(dict(call_id=cid, type_name=typ, at_local=at_local, dial_status=status,
        caller=cn or '', target=tn or '', did=num(v[3]), duration=dur,
        rep_name=(rep if agent else '') or '', queue=(rep if (rep and not agent) else '') or '',
        record_url=link if link.startswith('https://cpanel.voicenter.co.il/') else '',
        price=round(float(v[1] or 0))))
json.dump(out_rows, open(out, 'w'), ensure_ascii=False)
C = collections.Counter
print('rows', len(out_rows), 'unique ids', len({(x['call_id'], x['type_name']) for x in out_rows}))
print('types', C(x['type_name'] for x in out_rows))
print('reps', C(x['rep_name'] for x in out_rows))
print('queue', C(x['queue'] for x in out_rows))
print('status', C(x['dial_status'] for x in out_rows), 'rec', sum(1 for x in out_rows if x['record_url']))
print('talk', sum(x['duration'] for x in out_rows), 'price', C(x['price'] for x in out_rows).most_common(5))
print('no caller', sum(1 for x in out_rows if not x['caller']), 'no target', sum(1 for x in out_rows if not x['target']))
print([x for x in out_rows if x['at_local'].startswith('2026-11-17 11:23')])
