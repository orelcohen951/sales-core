// Compares fp2Calc / fp1Calc with LibreOffice's recalculation of Orel's deal-plan sheets. Usage: node check_deals.cjs <expected.json>
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = {}; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../fp-calc.js'), 'utf8'), ctx);
const cases = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let bad = 0, n = 0, skip = 0;
const cmp = (tag, cell, want, g) => {
  if (want == null) { skip++; return; }
  n++; const err = typeof want === 'string' && want.startsWith('#'), str = typeof want === 'string' && !err;
  const ok = err ? !Number.isFinite(g) : str ? want === g : Number.isFinite(g) && Math.abs(g - want) <= 1e-6 * Math.max(1, Math.abs(want));
  if (!ok) { bad++; if (bad < 30) console.log(tag, cell, 'excel=', want, 'ours=', g); }
};
for (const c of cases) {
  const F = { ...c.y2 }; if (F.support === undefined) F.support = null; if (F.broker === undefined) F.broker = null; F.mgmt = 'כלול בליווי';
  for (const v of ['tab', 'file']) {
    const G = { ...F }; if (v === 'file') { G.margin = 0; G.mortAdvice = 0; G.appraisal2 = 0; G.otherCost = 0; } else G.extract = 0;
    const o = ctx.fp2Calc(G, { v }), s = o.sc;
    const got = v === 'tab'
      ? { F14: o.support, F15: o.broker, C5: o.related, C7: o.equity, C8: o.mort, C32: o.pay, C33: o.int, C34: o.prin, C18: o.rentT, C19: o.intT, C20: o.prinT, C22: o.payT, C23: o.cfT, C24: o.cfM, C25: o.cfProfit, I8: o.total,
          I10: s[0].sale, J10: s[1].sale, K10: s[2].sale, I11: s[0].profit, J11: s[1].profit, K11: s[2].profit, I12: s[0].roe, J12: s[1].roe, K12: s[2].roe, I13: s[0].roeY, J13: s[1].roeY, K13: s[2].roeY }
      : { I15: o.support, I16: o.broker, C5: o.related, C7: o.equity, C8: o.mort, F16: o.pay, F17: o.int, F18: o.prin, F4: o.rentT, F5: o.intT, F6: o.prinT, F8: o.payT, F9: o.cfT, F10: o.cfM, F11: o.cfProfit, D31: o.total,
          D33: s[0].sale, E33: s[1].sale, F33: s[2].sale, D34: s[0].profit, E34: s[1].profit, F34: s[2].profit, D35: s[0].roe, E35: s[1].roe, F35: s[2].roe, D36: s[0].roeY, E36: s[1].roeY, F36: s[2].roeY };
    for (const [cell, want] of Object.entries(c[v + 'Exp'])) cmp(path.basename(c[v]), cell, want, got[cell]);
  }
  const y = ctx.fp1Calc(c.y1, {}), gy = { ...y, C19: y.tax };
  for (const [cell, want] of Object.entries(c.y1Exp)) cmp(path.basename(c.y1file) + ' ' + c.y1sheet, cell, want, gy[cell]);
}
console.log(`${n - bad}/${n} cells match` + (skip ? ` (${skip} empty in Excel, not compared)` : '')); process.exit(bad ? 1 : 0);
