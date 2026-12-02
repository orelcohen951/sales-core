# Random inputs for the "אסטרטגיה פיננסית" sheet -> N workbooks for LibreOffice to recalculate.
# Usage: python3 -I gen_strategy.py <source.xlsx> <outdir> <n>
import openpyxl, random, json, sys, os
src, out, N = sys.argv[1], sys.argv[2], int(sys.argv[3])
os.makedirs(out, exist_ok=True)
cases = []
for k in range(N):
    R = random.Random(k)
    wb = openpyxl.load_workbook(src); ws = wb['אסטרטגיה פיננסית']
    m = lambda a, b: R.choice([0, round(R.uniform(a, b))]) if k % 3 == 0 else round(R.uniform(a, b))
    inp = {'startY': R.choice([2026, 2027, 2028]), 'endY': R.choice([2030, 2035, 2037, 2045]), 'passive': m(0, 40000), 'home': m(0, 3e6), 'grow': m(0, 2e6),
           'assets': [], 'net': m(0, 40000), 'rentInc': m(0, 10000), 'save': m(0, 10000), 'invest': m(0, 5000), 'liab': [], 'homeG': R.choice([0.03, 0.04, 0.05]),
           'homeLtv': R.choice([0.25, 0.5, 0.7]), 'xf': [], 'risk': [R.choice([0.02, 0.03]), R.choice([0.05, 0.06]), R.choice([0.08, 0.09, 0.1])]}
    for i in range(18):
        r = 5 + i
        liq = R.choice(['נזיל', 'לא נזיל']) if k % 4 == 1 else ws[f'F{r}'].value
        g = m(0, 900000); h = m(0, 900000) if r < 21 else 0
        ws[f'F{r}'] = liq; ws[f'G{r}'] = g
        if r < 21: ws[f'H{r}'] = h
        inp['assets'].append({'liq': liq, 'g': g, 'h': h})
    for i in range(5):
        r = 29 + i; a = {'amt': m(0, 1e6), 'rate': R.choice([0.03, 0.05]), 'yrs': R.choice([5, 20]), 'pay': m(0, 6000), 'refi': R.choice(['כן', 'לא'])}
        ws[f'F{r}'], ws[f'G{r}'], ws[f'H{r}'], ws[f'I{r}'], ws[f'J{r}'] = a['amt'], a['rate'], a['yrs'], a['pay'], a['refi']; inp['liab'].append(a)
    for i in range(3):
        r = 38 + i; a = {'amt': m(0, 1e6), 'rate': R.choice([0.04, 0.06, 0.07, 0]), 'yrs': R.choice([7, 10, 30])}
        ws[f'F{r}'], ws[f'G{r}'], ws[f'H{r}'] = a['amt'], a['rate'], str(a['yrs']); inp['xf'].append(a)
    for c, key in [('C4', 'startY'), ('C5', 'endY'), ('C6', 'passive'), ('C7', 'home'), ('C8', 'grow'), ('J4', 'net'), ('J5', 'rentInc'), ('J6', 'save'), ('J7', 'invest'), ('C32', 'homeG'), ('C34', 'homeLtv')]:
        ws[c] = inp[key]
    for i in range(3): ws[f'C{50+i}'] = inp['risk'][i]
    p = os.path.join(out, f's{k}.xlsx'); wb.save(p); cases.append({'file': p, 'inp': inp})
json.dump(cases, open(os.path.join(out, 'cases.json'), 'w'), ensure_ascii=False)
