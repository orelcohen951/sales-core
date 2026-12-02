# Random inputs for the deal-plan sheets (Yad 2 'tab' + 'file', Yad 1 'presale' + 'original') -> workbooks to recalc.
# Usage: python3 -I gen_deals.py <fp.xlsx> <yad2.xlsx> <yad1.xlsx> <outdir> <n>
import openpyxl, random, json, sys, os
fpx, y2x, y1x, out, N = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5])
os.makedirs(out, exist_ok=True); cases = []
def xlfn(wb):   # Excel keeps newer functions as _xlfn.X inside the file; LibreOffice only knows them by that name
    for ws in wb:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith('=') and 'IFS(' in c.value and '_xlfn.' not in c.value:
                    c.value = c.value.replace('IFS(', '_xlfn.IFS(')
    return wb
for k in range(N):
    R = random.Random(1000 + k); u = lambda a, b: round(R.uniform(a, b))
    # ---- yad 2, both versions share the inputs
    F = {'price': u(6e5, 3e6), 'market': u(6e5, 3.3e6), 'ltv': R.choice([0, .5, .7, .75]), 'years': R.choice([3, 6, 7, 10]), 'rent': u(1500, 9000),
         'term': R.choice([15, 20, 25, 30]), 'per100': R.choice([480, 530, 600]), 'lawyer': u(3000, 9000), 'tabu': u(500, 2000), 'courier': u(0, 500),
         'appraiser': u(2000, 5000), 'tabufile': u(0, 100), 'deposit': R.choice([6808.6, 0, 5000]), 'margin': u(0, 20000), 'extract': u(0, 9000),
         'mortAdvice': u(0, 9000), 'appraisal2': u(0, 4000), 'otherCost': u(0, 5000), 'city': u(0, 200), 'tenant': u(0, 5000),
         'renGen': u(0, 80000), 'renX': u(0, 20000), 'ac': u(0, 9000), 'boiler': u(0, 5000), 'door': u(0, 5000), 'windows': u(0, 9000), 'ptax': u(0, 150000),
         'gP': R.choice([.01, .02, .03]), 'gR': R.choice([.04, .05]), 'gO': R.choice([.06, .07, .08])}
    if k % 3 == 0: F['support'] = u(15000, 40000)
    if k % 4 == 0: F['broker'] = u(15000, 40000)
    wb = xlfn(openpyxl.load_workbook(fpx)); ws = wb['תוכנית עסקה - יד 2']
    for c, key in [('C3', 'price'), ('C4', 'market'), ('C6', 'ltv'), ('C10', 'years'), ('C17', 'rent'), ('C30', 'term'), ('C31', 'per100'), ('F4', 'lawyer'), ('F5', 'tabu'), ('F6', 'courier'),
                   ('F9', 'appraiser'), ('F10', 'tabufile'), ('F13', 'deposit'), ('F16', 'margin'), ('F19', 'mortAdvice'), ('F20', 'appraisal2'), ('F21', 'otherCost'), ('F24', 'city'),
                   ('F28', 'tenant'), ('F31', 'renGen'), ('F32', 'renX'), ('F33', 'ac'), ('F34', 'boiler'), ('F35', 'door'), ('F36', 'windows'), ('F39', 'ptax'), ('I4', 'gP'), ('J4', 'gR'), ('K4', 'gO')]:
        ws[c] = F[key]
    if 'support' in F: ws['F14'] = F['support']
    if 'broker' in F: ws['F15'] = F['broker']
    p1 = os.path.join(out, f't{k}.xlsx'); wb.save(p1)
    wb = xlfn(openpyxl.load_workbook(y2x)); ws = wb['תוכנית עסקה']
    for c, key in [('C3', 'price'), ('C4', 'market'), ('C6', 'ltv'), ('C10', 'years'), ('F3', 'rent'), ('F14', 'term'), ('F15', 'per100'), ('I5', 'lawyer'), ('I6', 'tabu'), ('I7', 'courier'),
                   ('I10', 'appraiser'), ('I11', 'tabufile'), ('I14', 'deposit'), ('I17', 'extract'), ('I20', 'city'), ('I24', 'tenant'),
                   ('I27', 'renGen'), ('I28', 'renX'), ('I29', 'ac'), ('I30', 'boiler'), ('I31', 'door'), ('I32', 'windows'), ('I35', 'ptax'), ('D27', 'gP'), ('E27', 'gR'), ('F27', 'gO')]:
        ws[c] = F[key]
    if 'support' in F: ws['I15'] = F['support']
    if 'broker' in F: ws['I16'] = F['broker']
    p2 = os.path.join(out, f'f{k}.xlsx'); wb.save(p2)
    # ---- yad 1
    G = {'price': u(9e5, 4e6), 'market': u(9e5, 4.4e6), 'growth': R.choice([.02, .03, .05]), 'type': R.choice(['יחידה', 'חליפית', 'להשקעה']), 'eqPermit': R.choice([0, .07, .1, .2]),
         'yPermit': R.choice([0, 1, 1.5, 2]), 'eqAfter': R.choice([0, .03, .1]), 'yOcc': R.choice([2, 3.5, 4]), 'support': u(30000, 60000), 'lawyer': u(3000, 6000), 'devLawyer': u(0, 9000),
         'notary': u(0, 500), 'mortAdv': u(0, 6000), 'installs': u(0, 20000), 'regs': u(0, 6000), 'ltv': R.choice([.5, .6, .75]), 'rate': R.choice([.04, .05, .055]),
         'rent': u(2500, 9000), 'months': R.choice([12, 24, 30, 36])}
    sheet = 'תוכנית עסקה - פריסייל' if k % 2 == 0 else 'מקורי'
    wb = openpyxl.load_workbook(y1x); ws = wb[sheet]
    base = [('C5', 'price'), ('C6', 'market'), ('C7', 'growth'), ('C8', 'type'), ('C9', 'eqPermit'), ('C10', 'yPermit'), ('C11', 'eqAfter'), ('C12', 'yOcc'), ('C16', 'support'), ('C17', 'lawyer'),
            ('C18', 'devLawyer'), ('C20', 'notary'), ('C24', 'mortAdv'), ('C25', 'installs'), ('C26', 'regs')]
    if sheet == 'מקורי':
        G.update({'xf1': 0, 'xf1r': 0, 'xf2': 0, 'xf2r': 0}); base += [('C30', 'ltv'), ('C32', 'rate'), ('C35', 'rent'), ('F22', 'months')]
    else:
        G.update({'xf1': u(0, 3e5), 'xf1r': R.choice([0, .04, .06]), 'xf2': u(0, 2e5), 'xf2r': R.choice([0, .05])})
        base += [('F5', 'xf1'), ('F7', 'xf1r'), ('F11', 'xf2'), ('F13', 'xf2r'), ('F17', 'ltv'), ('F19', 'rate'), ('F22', 'rent'), ('I22', 'months')]
    for c, key in base: ws[c] = G[key]
    # IRR check without SEQUENCE (LibreOffice 24.2 lacks it): the same monthly cash flow, one row per month, in a helper sheet
    o = sheet == 'מקורי'; q = "'" + sheet + "'!"
    eq0, eqP, eqO, cf, sale, mort, prin = ('F7', 'F13', 'F21', 'C36', 'F23', 'C31', 'F26') if o else ('I7', 'I13', 'I21', 'F23', 'I23', 'F18', 'I26')
    T = round((G['yPermit'] + G['yOcc'] + G['months'] / 12) * 12); h = wb.create_sheet('irr')
    for t in range(T + 1):
        h[f'A{t+1}'] = (f"=IF({t}=0,-{q}{eq0},0)+IF({t}=ROUND({q}C10*12,0),-{q}{eqP},0)+IF({t}=ROUND({q}C13*12,0),-{q}{eqO},0)"
                        f"+IF(AND({t}>ROUND({q}C13*12,0),{t}<={T}),{q}{cf},0)+IF({t}={T},{q}{sale}-{q}{mort}+{q}{prin},0)")
    h['C1'] = f'=(1+IRR(A1:A{T+1},0.01))^12-1'
    p3 = os.path.join(out, f'y{k}.xlsx'); wb.save(p3)
    cases.append({'y2': F, 'tab': p1, 'file': p2, 'y1': G, 'y1sheet': sheet, 'y1file': p3})
json.dump(cases, open(os.path.join(out, 'cases.json'), 'w'), ensure_ascii=False)
