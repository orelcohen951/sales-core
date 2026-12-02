// 0148: the brief's business plan (supabase/functions/meet-brief foPlan) must give the SAME numbers and flags as the client
// card (web/live/q-fillout.js foPlan). Also checks the prompt builder on a sample bundle.
// Run: node --experimental-strip-types tests/meet-brief/plan-parity.cjs
const fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..', '..');
const card = fs.readFileSync(path.join(root, 'web/live/q-fillout.js'), 'utf8');
const pick = (re) => { const m = card.match(re); if (!m) throw new Error('not found ' + re); return m[0]; };
const FO_QS = JSON.parse(pick(/const FO_QS=(\[.*?\]);\n/s).replace(/^const FO_QS=/, '').replace(/;\n$/, ''));
const mathSrc = card.slice(card.indexOf('const FOP='), card.indexOf('{const _bp=bizPlan'));
const ansSrc = pick(/function foAns\(q,v\)\{[^\n]*\n[^\n]*\n/);
const fmt = (n) => '₪' + Math.round(n).toLocaleString('he-IL');
const cardPlan = new Function('QS', 'fmt', mathSrc + ansSrc + 'return foPlan;')(FO_QS, fmt);

let ts = fs.readFileSync(path.join(root, 'supabase/functions/meet-brief/index.ts'), 'utf8');
ts = ts.replace(/^import .*$/m, ''); ts = ts.slice(0, ts.indexOf('Deno.serve('));
const tmp = path.join(os.tmpdir(), 'mb-' + process.pid + '.mts'); fs.writeFileSync(tmp, ts);

(async () => {
  const S = await import(tmp);
  const opts = (k) => (FO_QS.find((q) => q.k === k) || { o: [] }).o.map((x) => x[0]);
  const K = { equity_r: [...opts('equity_r'), undefined], hh_income: [...opts('hh_income'), undefined], loans: [...opts('loans'), undefined],
    apts_r: [...opts('apts_r'), undefined], goal: [...opts('goal'), undefined], checks3: ['yes', 'unsure', 'no'], left: ['0', 'u2', undefined], work2: ['self', 'emp'] };
  let n = 0, bad = 0;
  for (let i = 0; i < 3000; i++) {
    const a = {}; for (const [k, vs] of Object.entries(K)) { const v = vs[(i * 7919 + k.length * 104729 + i * i * 31) % vs.length]; if (v !== undefined) a[k] = v; }
    for (const k of Object.keys(K)) if (Math.random() < .5) { const vs = K[k]; const v = vs[Math.floor(Math.random() * vs.length)]; if (v === undefined) delete a[k]; else a[k] = v; }
    const x = cardPlan(a), y = S.foPlan(a, FO_QS); n++;
    const keys = ['ok', 'P', 'M', 'pay', 'rent', 'cf', 'taxAmt', 'otherAmt', 'need', 'limit', 'strat', 'eqLbl'];
    const diff = (x.ok ? keys : ['ok']).filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
    if (JSON.stringify(x.flags) !== JSON.stringify(y.flags)) diff.push('flags');
    if (x.ok && JSON.stringify(x.src) !== JSON.stringify(y.src)) diff.push('src');
    if (x.ok && JSON.stringify(x.range) !== JSON.stringify(y.range)) diff.push('range');
    if (diff.length) { bad++; if (bad < 4) console.log('DIFF', diff, JSON.stringify(a)); }
  }
  console.log(`plan parity: ${n - bad}/${n} same`);
  // prompt on a sample bundle
  const p = S.buildPrompt({ atype: '307', meet_at: new Date().toISOString(), owner_name: 'שניר',
    lead: { name: 'משה דבש', stage: 'won', rep: 'מור', coord: 'תמרה', signed: true },
    q: { a: { equity_r: '250_500', hh_income: '15_25', loans: 'none', apts_r: '0', goal: 'cash', decide: 'partner_in' }, at: '20.11.2026' }, qs: FO_QS, qs_more: [],
    notes: [{ t: '20.11.2026', who: 'תמרה', ch: 'ai', x: 'סיכום AI של שיחה: חושש מריבית' }],
    wa: [{ at: new Date().toISOString(), who: 'הלקוח', x: 'היי' }], meets: [{ at: new Date().toISOString(), atype: '301', st: '9', with: 'מור' }] });
  const ok = [p.plan && p.plan.ok, /תכנון פיננסי/.test(p.text), /כוח קנייה משוער ₪/.test(p.text), /חושש מריבית/.test(p.text), /הגיע וחתם/.test(p.text), p.n.calls === 1, p.n.wa === 1, /מי מקבל\/ת איתך את ההחלטה\?: אני ובן\/בת הזוג, והוא\/היא יגיע\/ו לפגישה/.test(p.text), !/partner_in/.test(p.text)];
  console.log('prompt checks:', ok.every(Boolean) ? 'ok' : 'FAIL ' + JSON.stringify(ok));
  const none = S.buildPrompt({ lead: { name: 'x' }, notes: [], wa: [], meets: [] });
  console.log('empty bundle:', /לא מילא/.test(none.text) && none.plan === null ? 'ok' : 'FAIL');
  fs.unlinkSync(tmp);
  process.exit(bad || !ok.every(Boolean) ? 1 : 0);
})();
