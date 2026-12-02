# -*- coding: utf-8 -*-
"""Builds supabase/migrations/0113_followup_6m.sql (52 steps from content.py + the engine changes) and
tools/followup/meta-templates.json (the 26 WhatsApp templates, ready to submit through Bulldog only after Orel's OK).
Run: python3 tools/followup/build.py"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import content as C  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
WA_HEAD = 'פרסומת | MY SIDE\n'
WA_FOOT = '\n\nלהסרה השיבו "הסר"'
# Orel 2026-11-24: WhatsApp every two weeks, email every week. The other 13 WhatsApp steps stay in the flow, switched off
# (a manager can switch any of them on in "אוטומציות"). Week 26 (the closing offer) replaces week 25.
WA_ON = set(range(1, 24, 2)) | {26}


def q(s, tag='b'):
    d = '$' + tag + '$'
    assert d not in s, s
    return d + s + d


def wa_text(w):
    return WA_HEAD + w + WA_FOOT


steps, tpls = [], []
for (wk, subj, mail, wa) in C.W:
    assert len(mail) <= 6000 and len(wa_text(wa)) <= 1024, wk
    assert set(re.findall(r'\{(\w+)\}', wa)) <= {'first'}, wk
    day0 = 7 * (wk - 1)
    name = 'myside_fu_%02d' % wk
    steps.append("  ('follow6m', %d, 'mail', %d, %s, %s, null, '{}', true)" % (2 * wk - 1, (day0 + 1) * 1440, q(subj, 's'), q(mail)))
    steps.append("  ('follow6m', %d, 'wa', %d, null, %s, %s, '{first}', %s)" % (2 * wk, (day0 + 3) * 1440, q(wa_text(wa)), q(name, 't'), 'true' if wk in WA_ON else 'false'))
    tpls.append({'name': name, 'language': 'he', 'category': 'MARKETING',
                 'components': [{'type': 'BODY', 'text': wa_text(wa).replace('{first}', '{{1}}'),
                                 'example': {'bodyText': [['דנה']]}}]})

sql = open(os.path.join(HERE, 'engine.sql'), encoding='utf-8').read()
sql = sql.replace('--@@STEPS@@', ',\n'.join(steps))
open(os.path.join(ROOT, 'supabase/migrations/0113_followup_6m.sql'), 'w', encoding='utf-8').write(sql)
json.dump(tpls, open(os.path.join(HERE, 'meta-templates.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(steps), 'steps,', len(tpls), 'templates')
