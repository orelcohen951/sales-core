# Reads LibreOffice-recalculated strategy workbooks into expected values. Usage: python3 -I read_strategy.py <outdir>
import openpyxl, json, sys, os
out = sys.argv[1]; cases = json.load(open(os.path.join(out, 'cases.json')))
CELLS = 'J8 J9 J10 I18 J18 I20 J20 I22 J22 J23 H23 C23 C24 C25 C26 C29 C30 C31 C33 C35 C38 C39 C40 I38 I39 I40 J38 J39 J40 B48 E48 G48 D50 E50 F50 G50 H50 D51 E51 F51 G51 H51 D52 E52 F52 G52 H52'.split()
for c in cases:
    ws = openpyxl.load_workbook(os.path.join(out, 'calc', os.path.basename(c['file'])), data_only=True)['אסטרטגיה פיננסית']
    c['exp'] = {k: ws[k].value for k in CELLS}
json.dump(cases, open(os.path.join(out, 'expected.json'), 'w'), ensure_ascii=False)
print(cases[0]['exp'])
