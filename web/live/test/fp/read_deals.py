# Reads the recalculated deal workbooks. Usage: python3 -I read_deals.py <outdir>
import openpyxl, json, sys, os
out = sys.argv[1]; cases = json.load(open(os.path.join(out, 'cases.json')))
L = lambda p: openpyxl.load_workbook(os.path.join(out, 'calc', os.path.basename(p)), data_only=True)
for c in cases:
    ws = L(c['tab'])['תוכנית עסקה - יד 2']
    c['tabExp'] = {k: ws[k].value for k in 'F14 F15 C5 C7 C8 C32 C33 C34 C18 C19 C20 C22 C23 C24 C25 I8 I10 J10 K10 I11 J11 K11 I12 J12 K12 I13 J13 K13'.split()}
    ws = L(c['file'])['תוכנית עסקה']
    c['fileExp'] = {k: ws[k].value for k in 'I15 I16 C5 C7 C8 F16 F17 F18 F4 F5 F6 F8 F9 F10 F11 D31 D33 E33 F33 D34 E34 F34 D35 E35 F35 D36 E36 F36'.split()}
    ws = L(c['y1file'])[c['y1sheet']]
    if c['y1sheet'] == 'מקורי':
        m = {'C19': 'C19', 'C21': 'C21', 'C27': 'C27', 'F18': 'C31', 'F20': 'C33', 'F21': 'C34', 'F23': 'C36', 'I5': 'F5', 'I7': 'F7', 'I8': 'F8', 'I9': 'F9', 'I10': 'F10', 'I13': 'F13', 'I14': 'F14', 'I15': 'F15', 'I16': 'F16',
             'I19': 'F19', 'I21': 'F21', 'I23': 'F23', 'I24': 'F24', 'I25': 'F25', 'I26': 'F26', 'I27': 'F27', 'I28': 'F28', 'I31': 'F31', 'I32': 'F32', 'I34': 'F34', 'I35': 'F35', 'I36': 'F36'}
    else:
        m = {k: k for k in 'C19 C21 C27 F6 F8 F12 F14 F18 F20 F21 F23 F26 F27 F28 F29 F30 F31 F32 I5 I7 I8 I9 I10 I13 I14 I15 I16 I19 I21 I23 I24 I25 I26 I27 I28 I31 I32 I34 I35 I36'.split()}
    c['y1Exp'] = {ours: ws[cell].value for ours, cell in m.items()}
    c['y1Exp']['I35'] = L(c['y1file'])['irr']['C1'].value
json.dump(cases, open(os.path.join(out, 'expected.json'), 'w'), ensure_ascii=False)
print(cases[0]['y1Exp'].get('I35'), cases[1]['y1Exp'].get('I35'))
