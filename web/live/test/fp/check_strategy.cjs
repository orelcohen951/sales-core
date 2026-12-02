// Compares fp-calc.js (fpsCalc) with LibreOffice's recalculation of Orel's Excel, cell by cell.
// Usage: node check_strategy.cjs <expected.json>
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = {}; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../fp-calc.js'), 'utf8'), ctx);
const cases = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let bad = 0, n = 0;
for (const c of cases) {
  const s = ctx.fpsFill(JSON.parse(JSON.stringify(c.inp))), o = ctx.fpsCalc(s);
  const got = { ...o, I38: o.xfPay[0], I39: o.xfPay[1], I40: o.xfPay[2], J38: o.xfInt[0], J39: o.xfInt[1], J40: o.xfInt[2] };
  o.rk.forEach((r, i) => { for (const k of 'DEFGH') got[k + (50 + i)] = r[k]; });
  for (const [cell, want] of Object.entries(c.exp)) {
    n++; const g = got[cell];
    const err = typeof want === 'string' && want.startsWith('#');
    const ok = err ? !Number.isFinite(g) : Number.isFinite(g) && Math.abs(g - want) <= 1e-6 * Math.max(1, Math.abs(want));
    if (!ok) { bad++; if (bad < 25) console.log(path.basename(c.file), cell, 'excel=', want, 'ours=', g); }
  }
}
console.log(`${n - bad}/${n} cells match`); process.exit(bad ? 1 : 0);
