// ---- live: "לקוחות בליווי" (was "דשבורד לקוחות בליווי"; Orel 2026-11-19, financial-planning workstream, phase 1)
// Orel 2026-11-24: shorter, Snir-driven stages (the keys stayed, so every saved move and Fireberry's mapping still hold):
//   יד 2: תכנון ומימון, חיפוש נכס / מאץ׳ וסיור, משא ומתן וטיוטות, חתם וממתין למפתח
//   יד 1: ממתין לעסקה ספציפית, תכנון ומימון, בקשת רכישה וטיוטות
//   מחלצי הון: a lane of its own in both tracks, because it is the one stage that does not depend on Snir; it is left out
//   of the "stuck" alerts and of the average time in process (snir-dash.js).
// Each card shows its days in the stage (green up to 14, orange up to 30, red above: the same as לוח ספקים) and the
// suppliers the client is at right now (sup_board), so the board and the supplier board read as one.
// Three tracks, each with its stages, exactly as Orel wrote them:
//   מסלול 1 פגישת תכנון אסטרטגי: ממתין לפגישת תכנון (when it ends the client goes back to Mor for follow-up)
//   מסלול 2 בליווי יד 2: מחלץ הון / בהמתנה, ממתין לפגישת תכנון, ממתין לסיור / למאץ׳, בטיוטות חוזה, חתם וממתין למפתח
//   מסלול 3 בליווי יד 1: ממתין לעסקה ספציפית, ממתין לפגישת תכנון, בטיוטות חוזה
// Who is on the board: every client in status "נכנס לליווי" (and its next statuses: תכנון פיננסי, בטיפול שניר וספקים),
// every client with a Fireberry deal (עסקה), and every client someone put on a track here.
// Where a client stands: Fireberry's deal (type + process, read-only, lead_deals 0039) places the client by itself;
// a move made here wins until Fireberry's deal changes again (the latest change wins, like the 8 statuses).
// Stored in l.ftrk (l.trk is the demo's own supplier track, started by esign.js on signing; never touched here).
// Every move is kept in l.ftrk.hist with who / when, so phase 3 (time per stage, drop-off per stage) can be counted.
// Appended inside the demo scope by build-live.mjs: var/function only (the first render may run before these lines).
var TRK = null;
function trkS() { if (!TRK) TRK = { tab: 't2', sel: null, q: '', D: null, at: 0, busy: false, err: '', fq: '', stage: '' }; return TRK; }
var TRK_T = {
  t1: { n: 'מסלול 1', d: 'פגישת תכנון אסטרטגי', c: '#2aa7d8', st: [['wait', 'ממתין לפגישת תכנון']] },
  t2: { n: 'מסלול 2', d: 'בליווי יד 2', c: '#16936a', st: [['wait', 'תכנון ומימון'], ['tour', 'חיפוש נכס / מאץ׳ וסיור'], ['draft', 'משא ומתן וטיוטות'], ['key', 'חתם וממתין למפתח'], ['xtr', 'מחלצי הון']] },
  t3: { n: 'מסלול 3', d: 'בליווי יד 1', c: '#8f7bea', st: [['deal', 'ממתין לעסקה ספציפית'], ['wait', 'תכנון ומימון'], ['draft', 'בקשת רכישה וטיוטות'], ['xtr', 'מחלצי הון']] },
};
var TRK_END = { done: 'הסתיים', drop: 'נשר' };
var TRK_XTR = 'xtr', TRK_WARN = 14, TRK_LATE = 30;   // מחלצי הון: not on Snir's clock; days in stage: like לוח ספקים
function trkTone(st, d) { return st === TRK_XTR || d == null ? '' : d > TRK_LATE ? 'late' : d > TRK_WARN ? 'warm' : 'ok'; }
// the suppliers the client is at now (open hand-overs on לוח ספקים); loads the board once if nobody did yet
function trkSups(id) {
  if (typeof SUP === 'undefined' || typeof supLoad !== 'function') return [];
  if (!SUP.data && !SUP.loading && !SUP.err) setTimeout(supLoad, 0);
  return SUP.data && SUP.data.rows ? SUP.data.rows.filter((r) => r.lead === id && !r.closed && r.stage !== 'cancelled') : [];
}
var TRK_DONE = { t1: 'הפגישה הסתיימה, חזר למור לפולואפ', t2: 'לקוח פעיל', t3: 'רכש דירה' };   // Orel 2026-11-19: יד 2 ends at "לקוח פעיל" (after property management + tenant) = a closing for us
var TRK_WHY = ['לא רלוונטי כרגע: טיימינג', 'אין הון עצמי מספיק', 'לא קיבל אישור משכנתא', 'בחר בחברה אחרת', 'לא מצא עסקה מתאימה', 'לא עונה / התנתק', 'אחר'];
// Fireberry deal -> track + stage. Codes from Fireberry's metadata (fb_picklist, 0019): type 1 יד 1, 2 יד 2, 3 תכנון פיננסי;
// process 1 ממתין לתכנית כלכלית, 3 ממתין למאצ׳, 4 טיוטת חוזה, 5 סגר עסקה ממתין למפתח, 6 קיבל מפתח, 7 ירד מליווי, 8 STAND BY,
// 9 מועדפים, 10 עסקה ספציפית, 11 רכש פריסייל, 12 ירד מפריסייל, 13 ממתין לתכנון פיננסי בלבד, 14 בוצע תכנון פיננסי בלבד.
var TRK_FB = {
  3: { 13: 'wait', 14: 'done', 7: 'drop', 12: 'drop', '': 'wait' },
  2: { 8: 'xtr', 1: 'wait', 13: 'wait', 3: 'tour', 9: 'tour', 10: 'tour', 4: 'draft', 5: 'key', 6: 'done', 11: 'done', 14: 'done', 7: 'drop', 12: 'drop' },
  1: { 10: 'deal', 9: 'deal', 8: 'deal', 3: 'deal', 1: 'wait', 13: 'wait', 4: 'draft', 5: 'done', 6: 'done', 11: 'done', 14: 'done', 7: 'drop', 12: 'drop' },
};
var TRK_TYPE = { 1: 't3', 2: 't2', 3: 't1' };
// ---------- the client checklist per track (draft written 2026-11-19; Orel: יד 2 ends at "לקוח פעיל"; יד 1 "סגר עסקה ממתין למפתח" = bought, the key is not ours). a = ticks itself from the data
var TRK_CHK = {
  t1: [
    ['q', 'הלקוח מילא את השאלון לתוכנית עסקית', (l) => !!l.q],
    ['meet', 'נקבעה פגישת תכנון ביומן'],
    ['docs', 'נשלחה ללקוח רשימת מסמכים לפגישה: תלושי שכר, דפי בנק, דוחות הלוואות ומשכנתא, דוח פנסיה וקופות'],
    ['rec', 'נפתחה רשומה בתכנון פיננסי', (l) => fpIsRec(l)],
    ['map', 'מיפוי נכסים והתחייבויות הושלם'],
    ['goal', 'הוגדרו מטרות וחושבה תשואת מטרה שנתית'],
    ['wanted', 'שאלון WANTED מולא יחד עם הלקוח'],
    ['held', 'פגישת התכנון התקיימה'],
    ['pdf', 'סיכום התוכנית הופק ללקוח ב-PDF', (l) => !!(l.fp && l.fp.pdfAt)],
    ['mor', 'הלקוח הועבר למור לפולואפ'],
  ],
  t2: [
    ['sign', 'הסכם ליווי נחתם', (l) => fpSigned(l)],
    ['dep', 'מקדמת הליווי שולמה (5,770 ₪ + מע״מ)'],
    ['wa', 'נפתחה קבוצת וואטסאפ ללקוח'],
    ['mortg', 'אישור עקרוני למשכנתא / פגישה עם יועץ המשכנתאות'],
    ['xtr', 'חילוץ הון מנכס קיים: שמאות וייעוץ משכנתא (אם רלוונטי)'],
    ['held', 'פגישת תכנון פיננסי התקיימה'],
    ['plan', 'נבנתה תוכנית עסקה יד 2', (l) => !!(l.fp && Array.isArray(l.fp.deals) && l.fp.deals.some((d) => d.kind === 'y2'))],
    ['wanted', 'שאלון WANTED אושר מול הלקוח'],
    ['tour', 'סיור נכסים בוצע (חיפה והקריות)'],
    ['match', 'נמצא נכס מתאים (מאץ׳)'],
    ['check', 'בדיקות הנכס: שמאות, נסח טאבו, היתרים וחריגות'],
    ['draft', 'טיוטת חוזה בבדיקת עו״ד'],
    ['signed', 'חוזה רכישה נחתם'],
    ['fee', 'שכר הליווי / התיווך שולם'],
    ['ins', 'ביטוח משכנתא הוסדר'],
    ['mgmt', 'חיבור לניהול נכס ואיתור שוכר'],
    ['active', 'לקוח פעיל (סגירה)'],
  ],
  t3: [
    ['sign', 'הסכם ליווי נחתם', (l) => fpSigned(l)],
    ['dep', 'מקדמת הליווי שולמה (5,770 ₪ + מע״מ)'],
    ['held', 'פגישת תכנון פיננסי התקיימה'],
    ['plan', 'נבנתה תוכנית עסקה יד 1', (l) => !!(l.fp && Array.isArray(l.fp.deals) && l.fp.deals.some((d) => d.kind === 'y1'))],
    ['mortg', 'אישור עקרוני למשכנתא / ליווי משכנתא'],
    ['proj', 'נבחרו פרויקט ודירה'],
    ['terms', 'נבחר מסלול המימון מול היזם (למשל 15/85 או 10/90)'],
    ['req', 'בקשת רכישה נחתמה ונשלחה לעו״ד הקבוצה ולעו״ד הקבלן'],
    ['draft', 'טיוטות חוזה בבדיקת עו״ד'],
    ['signed', 'חוזה רכישה נחתם'],
    ['pay1', 'תשלום ראשון ליזם בוצע'],
    ['tax', 'דיווח מס רכישה הוגש'],
  ],
};
// the next unticked item from where the stage starts (earlier items of the checklist are history by then)
var TRK_FROM = { t1: { wait: 'q' }, t2: { wait: 'mortg', tour: 'tour', draft: 'draft', key: 'ins' }, t3: { deal: 'proj', wait: 'held', draft: 'draft' } };
function ftrkNext(l, c) {
  if (!c || c.st === TRK_XTR || TRK_END[c.st]) return null;
  const L = trkChk(l, c.t), f = (TRK_FROM[c.t] || {})[c.st], i = Math.max(0, L.findIndex((x) => x.id === f));
  return L.slice(i).find((x) => !x.on) || null;
}
// ---------- data
// Orel 1/12 "תמחוק את כל אלו משניר - תעביר אליי": l.sOff (0188) = taken off Snir's board/dashboard, handled by Orel. Managers still see them, tagged.
function trkSoff(l) { return !!(l && l.sOff && typeof l.sOff === 'object'); }
// Orel 1/12: a client in "נסגרה עסקה" (app mark or Fireberry purchase) leaves Snir's board + dashboard by itself; back if the status changes back
function trkDealDone(l) { try { return typeof ssCur === 'function' && ssCur(l) === 'deal'; } catch (_) { return false; } }
function trkPool() { if (ME && ME.id === 'yossi' && !isMgr()) return S.leads.filter((l) => !trkSoff(l) && !trkDealDone(l)); return isMgr() ? S.leads : myLeads(); }
function trkLoad(force) {
  const T = trkS();
  if (T.busy || typeof __LIVE === 'undefined' || !__LIVE.leadDeals) return;
  if (!force && T.D && Date.now() - T.at < 5 * 60e3) return;
  T.busy = true;
  __LIVE.leadDeals().then((rows) => {
    const m = new Map();
    (rows || []).forEach((r) => { if (!Array.isArray(r) || !r[0]) return; const d = { lead: r[0], id: r[1], type: String(r[2] || ''), proc: String(r[3] || ''), pname: r[4] || '', proj: r[5] || '', projName: r[6] || '', created: r[7] || '', at: r[8] || r[7] || '' };
      if (!m.has(d.lead)) m.set(d.lead, []); m.get(d.lead).push(d); });
    T.D = m; T.err = ''; T.at = Date.now();
  }).catch((e) => { T.err = String((e && e.message) || e); T.at = Date.now(); if (!T.D) T.D = new Map(); })
    .finally(() => { T.busy = false; if (cur() === 'trk') render(); });
}
// Fireberry's view: the deal that changed last among the ones that map to a track (an active one first)
function trkFb(l) {
  const T = trkS(), ds = T.D && T.D.get(l.id); if (!ds || !ds.length) return null;
  const mapped = ds.map((d) => { const t = TRK_TYPE[d.type]; if (!t) return null; const st = (TRK_FB[d.type] || {})[d.proc] || (TRK_FB[d.type] || {})[''] || TRK_T[t].st[0][0];
    return { t, st, at: d.at, src: 'fb', pname: d.pname, proc: d.proc, unmapped: !((TRK_FB[d.type] || {})[d.proc]), proj: d.projName || d.proj || '', deal: d.id }; }).filter(Boolean);
  if (!mapped.length) return null;
  const by = (a, b) => String(b.at).localeCompare(String(a.at)), act = mapped.filter((x) => !TRK_END[x.st]).sort(by);
  return act[0] || mapped.sort(by)[0];
}
function trkMine(l) { const k = l.ftrk; return k && k.t && TRK_T[k.t] ? k : null; }
// the client's place now: a move made here wins unless Fireberry's deal changed after it
function trkCur(l) {
  const m = trkMine(l), f = trkFb(l);
  if (m && (!f || String(m.at) >= String(f.at))) return { t: m.t, st: m.st, at: m.at, src: 'me', by: m.by, proj: m.proj || (f && f.proj) || '', fb: f };
  if (f) return Object.assign({}, f, { fb: f });
  return null;
}
function trkInSupport(l) { try { return ssCur(l) === 'supp'; } catch (_) { return false; } }   // status "בליווי" (24/11: נכנס לליווי / תכנון פיננסי merged into it)
function trkRows() {
  const T = trkS(), out = [];
  for (const l of trkPool()) {
    if (!l || !l.id) continue;
    const cand = l.ftrk || (T.D && T.D.has(l.id)) || l.stage === 'won' || l.mst === 'signed' || l.ss;
    if (!cand) continue;
    const c = trkCur(l);
    if (c) { out.push({ l, c }); continue; }
    if (trkInSupport(l)) out.push({ l, c: null });
  }
  return out;
}
function trkDays(at) { const t = Date.parse(at); return isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 864e5)) : null; }
function trkStName(t, st) { if (TRK_END[st]) return st === 'done' ? TRK_DONE[t] : 'נשר מהמסלול'; const s = (TRK_T[t] || { st: [] }).st.find((x) => x[0] === st); return s ? s[1] : st; }
function trkChk(l, t) { const k = (l.ftrk && l.ftrk.chk) || {}; return (TRK_CHK[t] || []).map(([id, n, a]) => { const auto = a ? !!a(l) : false, m = k[t + '.' + id]; return { id, n, auto: !!a, on: auto || !!m, m }; }); }
function trkPct(l, t) { const c = trkChk(l, t); return c.length ? Math.round(c.filter((x) => x.on).length / c.length * 100) : 0; }
// ---------- changes (each one: l.ftrk + history + a note on the client)
function trkMove(l, t, st, why) {
  const prev = trkCur(l), at = new Date().toISOString(), by = ME ? ME.id : '';
  const k = l.ftrk = Object.assign({ hist: [], chk: {} }, l.ftrk || {});
  if (!Array.isArray(k.hist)) k.hist = [];
  if (prev && prev.src === 'fb' && !k.hist.length) k.hist.push({ t: prev.t, st: prev.st, at: prev.at, by: '', src: 'fb' });   // where Fireberry had it, so the time in that stage counts
  k.t = t; k.st = st; k.at = at; k.by = by; if (why) k.why = why; else delete k.why;
  k.hist.push({ t, st, at, by, why: why || undefined });
  l.notes = l.notes || [];
  l.notes.push({ t: nowTxt(), at, x: `דשבורד לקוחות: ${TRK_T[t].n} ${TRK_T[t].d} · ${trkStName(t, st)}${why ? ' · סיבה: ' + why : ''} (${ME ? ME.name : ''})` });
  fpSave(l);
}
// מסלול 1 ends -> the client goes back to Mor: a follow-up task on the client + a note (Mor sees it when she is the client's rep)
function trkBackToMor(l) {
  trkMove(l, 't1', 'done');
  const k = l.ftrk; k.chk = k.chk || {}; k.chk['t1.mor'] = { at: new Date().toISOString(), by: ME ? ME.id : '' };
  // Orel 2026-11-25: no automatic task (task-who.js); Mor opens her own follow-up
  l.next = { d: 1, type: 'call', text: 'פולואפ אחרי פגישת תכנון אסטרטגי (מור)' }; l.done = false;
  fpSave(l);
  const r = (() => { try { return rep(l.rep); } catch (_) { return null; } })();
  toast(l.rep === 'dana' ? 'הלקוח חזר למור לפולואפ' : `הלקוח חזר לפולואפ. שימו לב: ב-Fireberry הלקוח משויך ל${r && r.name ? r.name : 'נציג אחר'}`);
}
// ---------- view
function trkMini(r) {
  const { l, c } = r, d = trkDays(c.at), p = trkPct(l, c.t), T = trkS(), tone = trkTone(c.st, d), sups = trkSups(l.id);
  return `<div class="trk-mini ${T.sel === l.id ? 'on' : ''} ${tone === 'late' ? 'trk-stuck' : ''}" role="button" tabindex="0" data-x="trksel" data-id="${esc(l.id)}">
    <span class="trk-mh"><b>${esc(l.name || '')}</b>${trkSoff(l) ? '<span class="chip" title="הוסר מהלוח של שניר">אצל אוראל</span>' : ''}${d == null ? '' : `<span class="k-n ${tone}" title="ימים בשלב">${d}</span>`}</span>
    <small>${d == null ? '' : d === 0 ? 'נכנס לשלב היום' : `${d} ימים בשלב`}${c.src === 'fb' ? ' · לפי Fireberry' : ''}</small>
    ${c.proj ? `<small>${ic('building', 12)} ${esc(c.proj)}</small>` : ''}
    ${sups.length ? `<span class="trk-sups">${sups.map((s) => `<span class="chip ${typeof supTone === 'function' ? supTone(supDays(s.sent)) : ''}" title="אצל הספק מ-${esc(String(s.sent || '').split('-').reverse().join('.'))}">${esc(supName(s.sup))} · ${supDays(s.sent)} ימ׳</span>`).join('')}</span>` : ''}
    ${(() => { const nx = ftrkNext(l, c); return nx ? `<small class="trk-next" title="הדבר הבא בצ׳ק ליסט">הבא: ${esc(nx.n)}</small>` : ''; })()}
    <span class="trk-bar"><i style="width:${p}%"></i></span>
    <span class="trk-mf"><small>צ׳ק ליסט ${p}%</small><a class="mini-open" href="#client-${esc(l.id)}" data-x="trkcard">כרטיס ←</a></span></div>`;
}
function trkBoard(rows, t) {
  const T = trkS(), def = TRK_T[t], q = T.fq.trim().toLowerCase();
  const R = rows.filter((r) => r.c && r.c.t === t && !TRK_END[r.c.st] && (!q || String(r.l.name || '').toLowerCase().includes(q) || String(r.c.proj || '').toLowerCase().includes(q)));
  // Orel 2026-11-29: each user can hide / move the columns for themselves (ly.js, scope = this screen > this board)
  const LYo = typeof lyGet === 'function' ? lyGet('trk>trkbody-' + t) : { hide: [], order: [] }, cols = typeof lyOrder === 'function' ? lyOrder(def.st.map(([k]) => 'col:' + k), LYo).map((x) => def.st.find(([k]) => 'col:' + k === x)) : def.st;
  return `<div class="trk-cols" style="--n:${def.st.length}">${cols.map(([k, n]) => { const L = R.filter((r) => r.c.st === k).sort((a, b) => String(a.c.at).localeCompare(String(b.c.at)));
    return `<div class="trk-col ${k === TRK_XTR ? 'trk-xtr' : ''} ${LYo.hide.includes('col:' + k) ? 'ly-hid' : ''}" data-ly="col:${k}" data-t="${t}" data-st="${k}"><div class="trk-col-h" style="border-color:${k === TRK_XTR ? 'var(--ink-3,#8aa)' : def.c}"><b>${esc(n)}</b><em>${L.length}</em>${k === TRK_XTR ? '<small>לא תלוי בשניר · לא נספר בזמן הממוצע</small>' : ''}</div><div class="trk-col-b">${L.map(trkMini).join('') || '<p class="sub">אין לקוחות בשלב הזה</p>'}</div></div>`; }).join('')}</div>`;
}
function trkEnded(rows) {
  const R = rows.filter((r) => r.c && TRK_END[r.c.st]).sort((a, b) => String(b.c.at).localeCompare(String(a.c.at)));
  if (!R.length) return '<div class="card"><p class="sub">עוד אין לקוחות שסיימו או נשרו</p></div>';
  return `<div class="tbl-wrap"><table><thead><tr><th>לקוח</th><th>מסלול</th><th>סיום</th><th>מתי</th><th></th></tr></thead><tbody>${R.slice(0, 300).map(({ l, c }) => `<tr><td><b>${esc(l.name || '')}</b></td><td>${TRK_T[c.t].n} · ${TRK_T[c.t].d}</td>
    <td>${c.st === 'drop' ? '<span class="chip bad">נשר</span>' : '<span class="chip ok">הסתיים</span>'} ${esc(trkStName(c.t, c.st))}${c.src === 'me' && l.ftrk && l.ftrk.why ? ' · ' + esc(l.ftrk.why) : ''}${c.src === 'fb' ? ` <small class="sub">(Fireberry: ${esc(c.pname)})</small>` : ''}</td>
    <td>${fpWhen(c.at)}</td><td><button type="button" class="btn sm glass" data-x="trksel" data-id="${esc(l.id)}">פתיחה</button></td></tr>`).join('')}</tbody></table>${R.length > 300 ? '<p class="sub">מוצגים 300 האחרונים</p>' : ''}</div>`;
}
function trkUnassigned(rows) {
  const T = trkS(), q = T.fq.trim().toLowerCase();
  const R = rows.filter((r) => !r.c && (!q || String(r.l.name || '').toLowerCase().includes(q))).sort((a, b) => String(b.l.ssAt || '').localeCompare(String(a.l.ssAt || '')));
  if (!R.length) return '<div class="card"><p class="sub">כל הלקוחות שבליווי כבר משויכים למסלול</p></div>';
  return `<div class="tbl-wrap"><table><thead><tr><th>לקוח</th><th>סטטוס</th><th>שיוך למסלול בלחיצה</th></tr></thead><tbody>${R.slice(0, 300).map(({ l }) => `<tr><td><b>${esc(l.name || '')}</b></td><td>${ssChip(l)}</td>
    <td class="trk-pick">${Object.entries(TRK_T).map(([t, d]) => `<button type="button" class="btn sm glass" data-x="trkset" data-id="${esc(l.id)}" data-t="${t}" data-st="${d.st[0][0]}">${d.n} · ${d.d}</button>`).join('')}</td></tr>`).join('')}</tbody></table>${R.length > 300 ? `<p class="sub">מוצגים 300 מתוך ${R.length}. אפשר לחפש לפי שם</p>` : ''}</div>`;
}
function trkPanel(l) {
  const c = trkCur(l);
  const head = `<div class="card-head"><div><h3>${esc(l.name || '')}</h3><p class="sub">${ssChip(l)} <a class="mini-open" href="#client-${esc(l.id)}">לכרטיס הלקוח ←</a> <a class="mini-open" href="#client-${esc(l.id)}/fin">לתכנון הפיננסי ←</a></p></div>
    <button type="button" class="btn sm glass" data-x="trksel" data-id="">סגירה</button></div>`;
  const pick = Object.entries(TRK_T).map(([t, d]) => `<div class="trk-row"><b style="color:${d.c}">${d.n} · ${d.d}</b><div class="seg" style="flex-wrap:wrap">${d.st.map(([k, n]) => `<button type="button" class="${c && c.t === t && c.st === k ? 'on' : ''}" data-x="trkset" data-id="${esc(l.id)}" data-t="${t}" data-st="${k}">${esc(n)}</button>`).join('')}</div></div>`).join('');
  if (!c) return `<div class="card trk-panel fade-in">${head}<p class="sub">הלקוח עוד לא משויך למסלול. בוחרים מסלול ושלב:</p>${pick}</div>`;
  const fb = c.fb, chk = trkChk(l, c.t), done = chk.filter((x) => x.on).length, ended = !!TRK_END[c.st];
  const where = `<p class="trk-where"><span class="chip" style="background:${TRK_T[c.t].c}22;color:${TRK_T[c.t].c}">${TRK_T[c.t].n} · ${TRK_T[c.t].d}</span> <b>${esc(trkStName(c.t, c.st))}</b>
    ${trkDays(c.at) != null ? ` · ${trkDays(c.at)} ימים` : ''} · ${c.src === 'fb' ? 'לפי Fireberry' : `עודכן כאן${c.by ? ' ע"י ' + esc(fpByName(c.by)) : ''}`}
    ${fb ? `<small class="sub" style="display:block">ב-Fireberry: ${esc(fb.pname || ('תהליך ' + fb.proc))}${fb.unmapped ? ' (שלב שלא מופה במדויק: כדאי לבדוק)' : ''}</small>` : ''}</p>`;
  const proj = c.t === 't3' ? `<div class="trk-row"><b>פרויקט</b><input class="sel" list="trkProjL" data-trkproj="${esc(l.id)}" value="${esc(c.proj || '')}" placeholder="למשל: קריית גת"><datalist id="trkProjL">${((S.pj && S.pj.projects) || []).map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></div>` : '';
  const ends = ended ? `<button type="button" class="btn sm glass" data-x="trkset" data-id="${esc(l.id)}" data-t="${c.t}" data-st="${TRK_T[c.t].st[0][0]}">החזרה למסלול</button>`
    : `${c.t === 't1' ? `<button type="button" class="btn sm brand" data-x="trkmor" data-id="${esc(l.id)}">${ic('check')}סיום הפגישה: חזרה למור לפולואפ</button>` : `<button type="button" class="btn sm brand" data-x="trkset" data-id="${esc(l.id)}" data-t="${c.t}" data-st="done">${ic('check')}${esc(TRK_DONE[c.t])}</button>`}
       <select class="sel" data-trkdrop="${esc(l.id)}"><option value="">נשר מהמסלול: סיבה…</option>${TRK_WHY.map((w) => `<option>${esc(w)}</option>`).join('')}</select>`;
  const list = `<div class="trk-chk">${chk.map((x) => `<label class="fpr-chk ${x.on ? 'ok' : ''}"><input type="checkbox" data-trkchk="${esc(l.id)}" data-k="${c.t}.${x.id}" ${x.on ? 'checked' : ''} ${x.auto && x.on && !x.m ? 'disabled' : ''}>${esc(x.n)}${x.auto && x.on && !x.m ? ' <small class="sub">(מהמערכת)</small>' : x.m ? ` <small class="sub">(${esc(fpByName(x.m.by))} ${fpWhen(x.m.at)})</small>` : ''}</label>`).join('')}</div>`;
  const H = (l.ftrk && Array.isArray(l.ftrk.hist) ? l.ftrk.hist : []).slice().reverse();
  const hist = H.length ? `<details class="trk-hist"><summary>היסטוריית שלבים (${H.length})</summary><ul>${H.map((h) => `<li>${fpWhen(h.at)} · ${TRK_T[h.t] ? TRK_T[h.t].n : ''} · ${esc(trkStName(h.t, h.st))}${h.why ? ' · ' + esc(h.why) : ''}${h.src === 'fb' ? ' (לפי Fireberry)' : h.by ? ' · ' + esc(fpByName(h.by)) : ''}</li>`).join('')}</ul></details>` : '';
  return `<div class="card trk-panel fade-in">${head}${where}
    <div class="trk-2"><div><h4>שלב</h4>${pick}${proj}<div class="acts" style="margin-top:10px;flex-wrap:wrap">${ends}</div>${hist}</div>
    <div><h4>צ׳ק ליסט · ${done}/${chk.length}</h4>${list}</div></div></div>`;
}
function vTrk() {
  const T = trkS(); trkLoad(false);
  const rows = trkRows(), act = rows.filter((r) => r.c && !TRK_END[r.c.st]), un = rows.filter((r) => !r.c).length, end = rows.filter((r) => r.c && TRK_END[r.c.st]).length;
  const sel = T.sel && S.leads.find((x) => x.id === T.sel);
  const tile = (t) => { const d = TRK_T[t], n = act.filter((r) => r.c.t === t);
    return `<button type="button" class="card trk-tile ${T.tab === t ? 'on' : ''}" data-x="trktab" data-k="${t}" style="--c:${d.c}"><span class="lbl">${d.n} · ${d.d}</span><span class="val">${n.length}</span>
      <span class="trk-tl">${d.st.map(([k, nm]) => `<span>${esc(nm)}: <b>${n.filter((r) => r.c.st === k).length}</b></span>`).join('')}</span></button>`; };
  const tabs = [['un', `ממתינים לשיוך (${un})`], ['end', `הסתיימו / נשרו (${end})`]];
  const stuck = act.filter((r) => r.c.st !== TRK_XTR && r.c.t !== 't1' && trkTone(r.c.st, trkDays(r.c.at)) === 'late').sort((a, b) => String(a.c.at).localeCompare(String(b.c.at)));
  return `<div class="head fade-in"><div><h1>לקוחות בליווי</h1><p>שלב, ספקים וצ׳ק ליסט לכל לקוח. השיבוץ הראשוני מגיע מהעסקה ב-Fireberry, וכל שינוי כאן נרשם עם תאריך ומי שינה</p></div>
    <div class="acts"><button type="button" class="btn glass" data-x="trkre">${T.busy ? 'טוען…' : 'רענון מ-Fireberry'}</button></div></div>
    ${T.err ? `<div class="card" style="border-color:#c8453f"><p class="sub">לא הצלחתי לקרוא את העסקאות מ-Fireberry (${esc(T.err)}). מוצגים רק לקוחות ששויכו כאן או שבסטטוס נכנס לליווי.</p></div>` : ''}
    ${!T.D && T.busy ? '<div class="card"><p class="sub">טוען את העסקאות מ-Fireberry…</p></div>' : ''}
    ${typeof sdSearch === 'function' ? sdSearch('trk') : ''}
    ${['t1', 't2', 't3'].includes(T.tab) && TRK_T[T.tab].st.length > 1 ? `<p class="sub trk-dnd-tip">אפשר לגרור כרטיס לקוח לעמודה אחרת והשלב מתעדכן לבד${'ontouchstart' in window ? ' (בטלפון: לוחצים על הכרטיס חצי שנייה ואז גוררים)' : ''}</p>` : ''}
    <div class="trk-tiles fade-in">${['t1', 't2', 't3'].map(tile).join('')}</div>
    ${stuck.length ? `<details class="card trk-alert fade-in"><summary><b>${ic('bolt', 15)} ${stuck.length} לקוחות תקועים מעל ${TRK_LATE} יום באותו שלב</b> <small>מחלצי הון לא נספרים. כל יום שנחסך כאן מקצר את התהליך</small></summary>
      <div class="trk-alert-l">${stuck.slice(0, 40).map((r) => `<button type="button" class="chip late" data-x="trksel" data-id="${esc(r.l.id)}">${esc(r.l.name || '')} · ${esc(trkStName(r.c.t, r.c.st))} · ${trkDays(r.c.at)} ימים</button>`).join('')}</div></details>` : ''}
    <div class="card trk-bar2"><div class="seg">${tabs.map(([k, n]) => `<button type="button" class="${T.tab === k ? 'on' : ''}" data-x="trktab" data-k="${k}">${n}</button>`).join('')}</div>
      <input class="sel fp-q" id="trkQ" type="text" dir="rtl" autocomplete="off" placeholder="חיפוש לקוח או פרויקט" value="${esc(T.fq)}"></div>
    ${sel ? trkPanel(sel) : ''}
    <div id="trkBody" data-ly="trkbody-${esc(T.tab)}">${T.tab === 'un' ? trkUnassigned(rows) : T.tab === 'end' ? trkEnded(rows) : trkBoard(rows, T.tab)}</div>`;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-x^="trk"]'); if (!t) return;
  const T = trkS(), x = t.dataset.x, l = t.dataset.id ? S.leads.find((y) => y.id === t.dataset.id) : null;
  if (x === 'trkcard') { e.stopPropagation(); return; }   // the card's own link: open the client, don't select
  if (x === 'trktab') { T.tab = t.dataset.k; render(); return; }
  if (x === 'trkre') { trkLoad(true); render(); return; }
  if (x === 'trksel') { T.sel = t.dataset.id || null; render(); if (T.sel) setTimeout(() => { const p = document.querySelector('.trk-panel'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30); return; }
  if (!l) return;
  if (x === 'trkset') { const c = trkCur(l); if (c && c.t === t.dataset.t && c.st === t.dataset.st) return; trkMove(l, t.dataset.t, t.dataset.st); if (!TRK_END[t.dataset.st]) T.tab = t.dataset.t; T.sel = l.id; render(); toast(`${first(l.name)}: ${trkStName(t.dataset.t, t.dataset.st)}`); return; }
  if (x === 'trkmor') { trkBackToMor(l); render(); }
});
document.addEventListener('change', (e) => {
  const el = e.target; if (!el || !el.dataset) return;
  const id = el.dataset.trkchk || el.dataset.trkdrop || el.dataset.trkproj; if (!id) return;
  const l = S.leads.find((y) => y.id === id); if (!l) return;
  const c = trkCur(l);
  if (el.dataset.trkchk) { const k = l.ftrk = Object.assign({ hist: [], chk: {} }, l.ftrk || {}); if (!k.t && c) { k.t = c.t; k.st = c.st; k.at = c.at; }   // keep Fireberry's place: ticking is not a move
    k.chk = k.chk || {}; const key = el.dataset.k, item = (TRK_CHK[key.split('.')[0]] || []).find((i) => i[0] === key.split('.')[1]);
    if (el.checked) k.chk[key] = { at: new Date().toISOString(), by: ME ? ME.id : '' }; else delete k.chk[key];
    l.notes = l.notes || []; l.notes.push({ t: nowTxt(), at: new Date().toISOString(), x: `צ׳ק ליסט: ${el.checked ? '✓' : 'בוטל'} ${item ? item[1] : key} (${ME ? ME.name : ''})` });
    fpSave(l); render(); return; }
  if (el.dataset.trkdrop) { if (!el.value || !c) return; trkMove(l, c.t, 'drop', el.value); render(); toast(`${first(l.name)} סומן כנשר: ${el.value}`); return; }
  if (el.dataset.trkproj) { const k = l.ftrk = Object.assign({ hist: [], chk: {} }, l.ftrk || {}); if (!k.t && c) { k.t = c.t; k.st = c.st; k.at = c.at; } k.proj = el.value.trim(); fpSave(l); render(); }
});
document.addEventListener('input', (e) => { if (e.target && e.target.id === 'trkQ') { const T = trkS(); T.fq = e.target.value; const b = document.getElementById('trkBody'); if (b) { const rows = trkRows(); b.innerHTML = T.tab === 'un' ? trkUnassigned(rows) : T.tab === 'end' ? trkEnded(rows) : trkBoard(rows, T.tab); } } });
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('trk-mini')) { e.preventDefault(); e.target.click(); } });

// ---------- drag a client card to another column = the stage changes (Orel 2026-11-29). Same move as the stage buttons:
// trkMove() keeps the history, writes a note on the client and saves. Mouse: drag right away. Touch: hold ~0.4 s, then drag
// (a quick swipe still scrolls). Not while editing the view, not in "צפייה כמו עובד" (read only).
var TRK_DRAG = null, TRK_SWALLOW = 0;
function trkDragClean() {
  const D = TRK_DRAG; TRK_DRAG = null; if (!D) return;
  clearTimeout(D.timer); cancelAnimationFrame(D.raf || 0);
  if (D.ghost) D.ghost.remove();
  if (D.m) D.m.classList.remove('trk-dragging');
  document.querySelectorAll('.trk-col.over').forEach((c) => c.classList.remove('over'));
  document.body.classList.remove('trk-drag-on');
}
function trkDragStart() {
  const D = TRK_DRAG; if (!D || D.on) return;
  D.on = true; const r = D.m.getBoundingClientRect();
  const g = D.ghost = D.m.cloneNode(true); g.classList.add('trk-ghost'); g.removeAttribute('data-x'); g.style.width = r.width + 'px';
  D.dx = D.x - r.left; D.dy = D.y - r.top; g.style.left = (D.x - D.dx) + 'px'; g.style.top = (D.y - D.dy) + 'px';
  document.body.appendChild(g); D.m.classList.add('trk-dragging'); document.body.classList.add('trk-drag-on');
  try { if (D.touch && navigator.vibrate) navigator.vibrate(15); } catch (_) {}
  const tick = () => { if (TRK_DRAG !== D) return;   // scroll the columns / the page while the card is held near an edge
    const box = D.m.closest('.trk-cols'), W = window.innerWidth, H = window.innerHeight;
    if (box) { const b = box.getBoundingClientRect(); if (D.x < b.left + 50) box.scrollLeft -= 14; else if (D.x > b.right - 50) box.scrollLeft += 14; }
    if (D.y < 70) window.scrollBy(0, -12); else if (D.y > H - 70) window.scrollBy(0, 12);
    void W; trkDragOver(); D.raf = requestAnimationFrame(tick); };
  D.raf = requestAnimationFrame(tick);
}
function trkDragOver() {
  const D = TRK_DRAG; if (!D || !D.on) return null;
  const el = document.elementFromPoint(D.x, D.y), col = el && el.closest ? el.closest('.trk-col') : null;
  document.querySelectorAll('.trk-col.over').forEach((c) => { if (c !== col) c.classList.remove('over'); });
  const ok = col && col.dataset.t === D.t && col.dataset.st !== D.from ? col : null;
  if (ok) ok.classList.add('over');
  return ok;
}
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const m = e.target && e.target.closest ? e.target.closest('.trk-mini') : null;
  if (!m || e.target.closest('a,input,select,textarea,label') || (typeof LY_ !== 'undefined' && LY_ && LY_.edit) || (typeof VA !== 'undefined' && VA && VA.on)) return;
  const col = m.closest('.trk-col'); if (!col) return;
  trkDragClean();
  TRK_DRAG = { m, id: m.dataset.id, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', on: false, timer: 0, from: col.dataset.st, t: col.dataset.t };
  if (TRK_DRAG.touch) TRK_DRAG.timer = setTimeout(trkDragStart, 400);
});
document.addEventListener('pointermove', (e) => {
  const D = TRK_DRAG; if (!D) return;
  D.x = e.clientX; D.y = e.clientY;
  const far = Math.hypot(D.x - D.x0, D.y - D.y0);
  if (!D.on) { if (D.touch) { if (far > 10) trkDragClean(); } else if (far > 6) trkDragStart(); return; }
  e.preventDefault();
  D.ghost.style.left = (D.x - D.dx) + 'px'; D.ghost.style.top = (D.y - D.dy) + 'px';
});
document.addEventListener('touchmove', (e) => { if (TRK_DRAG && TRK_DRAG.on) e.preventDefault(); }, { passive: false });
document.addEventListener('pointerup', () => {
  const D = TRK_DRAG; if (!D) return;
  if (!D.on) { trkDragClean(); return; }
  const col = trkDragOver(); TRK_SWALLOW = Date.now(); trkDragClean();
  if (col) trkDrop(D.id, col.dataset.t, col.dataset.st);
});
document.addEventListener('pointercancel', trkDragClean);
document.addEventListener('click', (e) => { if (Date.now() - TRK_SWALLOW < 450 && e.target.closest && e.target.closest('.trk-mini,.trk-col')) { e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('contextmenu', (e) => { if (TRK_DRAG && e.target.closest && e.target.closest('.trk-mini')) e.preventDefault(); });
function trkDrop(id, t, st) {
  const l = S.leads.find((y) => y.id === id); if (!l || !TRK_T[t]) return;
  const c = trkCur(l); if (c && c.t === t && c.st === st) return;
  const from = c ? trkStName(c.t, c.st) : '';
  trkMove(l, t, st); render();
  toast(`${first(l.name)}: ${from ? from + ' ← ' : ''}${trkStName(t, st)}`);
}
