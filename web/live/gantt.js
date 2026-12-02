/* ---- live: "גאנט שיווק" (Orel 2026-11-26: "אני רוצה פשוט שתכניס את הגאנט ששלחתי לך למערכת של טוהר", "אל תשנה את הגאנט",
   then "כן תעשה את הכל מהכל" on the upgrade ideas)
   1. Tohar's existing marketing Gantt (base44 app), exactly as it is: nothing copied, nothing changed. The app sends
      X-Frame-Options: DENY, so it cannot be shown inside our page; the button opens it in its own tab.
   2. "טיוטה בשפה של אור": one draft in Or's voice (fn gantt-ai, kit = ערכת הקול v3 in private.or_voice, 0130). Never posts.
   3. "הוובינר והשאלות-תשובות של החודש": the two monthly events with a countdown of steps (dates from the event date),
      kept in app_state 'gantt' (managers + office write it, 0130). Steps mirror what the old Gantt already does
      (תזכורת על שאלות ותשובות, פינת שאלות ותשובות 13:00, סגירת הקבוצות 14:00).
   4. "מהגאנט": the Gantt's own tasks, read live (fn b44, read only, 0132): this week, and for content that went up, the
      leads that entered that day + the next against the 2-day average. A link in time, not proof (said on the card). */
function gtS() { return window.__gtS || (window.__gtS = { m: 0, ai: { kind: 'pod', topic: '', busy: false, out: null, err: '' } }); }
function gtSteps() { return {
  web: [[-14, 'תאריך ולינק זום', ''], [-10, 'מצגת לוובינר (אור ושניר)', ''], [-7, 'הזמנה בקבוצות ובאינסטגרם', 'web'], [-3, 'הזמנה שנייה + סטורי', 'story'],
    [-1, 'תזכורת יום לפני', 'web_rem'], [0, 'תזכורת שעה לפני', 'web_rem'], [1, 'ההקלטה למי שלא הגיע', 'web_rec']],
  qa: [[-3, 'הודעה בקבוצות: שולחים שאלות', 'qa'], [-1, 'תזכורת על שאלות ותשובות', 'qa'], [0, 'פינת שאלות ותשובות (13:00)', ''], [0, 'סגירת הקבוצות (14:00)', '']],
}; }
function gtKinds() { return [['pod', 'הסבר על הפרק החדש (מוצ"ש)'], ['fri', 'שישי פיננסי'], ['story', 'סטורי קצר'], ['web', 'הזמנה לוובינר'], ['web_rem', 'תזכורת לוובינר'],
  ['web_rec', 'הקלטת הוובינר למי שלא הגיע'], ['qa', 'שאלות ותשובות בקבוצות'], ['guide', 'הכרזה על מדריך / מצגת']]; }
function gtCan() { return !!ME && ME.role === 'manager'; }   // managers and the office manager (Tohar: role manager + office)
function gtYmd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function gtDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function gtNice(s) { const d = gtDay(s); return `${['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`; }
function gtMonthKey(off) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + off); return gtYmd(d).slice(0, 7); }
function gtEv(mk, k) { if (!S.gantt || typeof S.gantt !== 'object') S.gantt = {}; const E = S.gantt.ev || (S.gantt.ev = {}); const M_ = E[mk] || (E[mk] = {}); return M_[k] || (M_[k] = { date: '', link: '', done: {} }); }
function gtEvPeek(mk, k) { const E = S.gantt && S.gantt.ev; return (E && E[mk] && E[mk][k]) || { date: '', link: '', done: {} }; }
function vGantt() {
  return `<div class="head fade-in"><div><h1>גאנט שיווק</h1><p>הגאנט של השיווק כמו שהוא, טיוטות בשפה של אור, והוובינר והשאלות-תשובות של החודש.</p></div>
    <div class="acts"><a class="btn primary" href="https://myside-marketing-flow.base44.app/" target="_blank" rel="noopener">${ic('link')}פתיחת הגאנט</a></div></div>
  <p class="sub fade-in" style="margin:-6px 4px 16px">הגאנט נפתח בלשונית משלו. בפעם הראשונה מתחברים אליו עם המשתמש שלו.</p>
  <div class="grid g-2 fade-in" style="align-items:start">${gtAiCard()}${gtEvCard()}</div>
  <div class="fade-in" style="margin-top:16px">${gtB44Card()}</div>${gtPop()}`;
}
// ---- 2. a draft in Or's voice
function gtAiCard() {
  const A = gtS().ai, can = gtCan();
  const o = A.out;
  return `<div class="card"><div class="card-head"><div><h3>✍️ טיוטה בשפה של אור</h3><p class="sub">כותבים על מה התוכן, Claude כותב טיוטה לפי ערכת הקול של אור ונותן ציון התאמה. שום דבר לא נשלח לבד.</p></div></div>
    <label class="sub" style="display:block;margin-bottom:4px">מה כותבים</label>
    <select class="sel" data-gtai="kind" style="width:100%;margin-bottom:10px"${can ? '' : ' disabled'}>${gtKinds().map(([k, n]) => `<option value="${k}"${A.kind === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
    <label class="sub" style="display:block;margin-bottom:4px">על מה (שם הפרק, הנושא, 2-3 נקודות, לינק)</label>
    <textarea class="sel" rows="5" data-gtai="topic" style="width:100%" placeholder="לדוגמה: פרק 57 עם שניר על מס רכישה למשקיעים. נקודות: מתי משלמים, מדרגות, טעות נפוצה. לינק: ..."${can ? '' : ' disabled'}>${esc(A.topic)}</textarea>
    <div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn primary" data-gtx="ai"${can && !A.busy ? '' : ' disabled'}>${A.busy ? 'כותב…' : ic('spark') + 'כתוב טיוטה'}</button>${o ? '<button type="button" class="btn glass" data-gtx="copy">' + ic('copy') + 'העתקה</button>' : ''}</div>
    ${A.err ? `<div class="nudge" style="margin-top:10px">${esc(A.err)}</div>` : ''}
    ${o ? `<div style="margin-top:12px"><div class="row" style="gap:8px;margin-bottom:6px"><span class="chip ${o.score >= 90 ? 'ok' : o.score >= 75 ? 'pon' : 'late'}">התאמה לקול של אור: ${o.score}%</span></div>
      <textarea class="sel" rows="10" id="gtDraft" style="width:100%;line-height:1.6">${esc(o.draft)}</textarea>
      ${(o.missing || []).length ? `<p class="sub" style="margin-top:6px">חסר ל-100%: ${o.missing.map(esc).join(' · ')}</p>` : ''}</div>` : ''}</div>`;
}
function gtAiErr(e) {
  const m = String(e && e.message || e);
  return { rate_limited: 'יותר מדי בקשות בשעה האחרונה. נסו שוב עוד מעט.', no_voice_kit: 'ערכת הקול של אור עוד לא נטענה למערכת.', unauthorized: 'אין הרשאה (צריך כניסה עם אימות דו-שלבי).', not_configured: 'מפתח ה-AI לא מוגדר בשרת.' }[m] || 'הטיוטה לא נכתבה (' + m + '). נסו שוב.';
}
// ---- 3. this month's webinar + Q&A countdown
function gtEvCard() {
  const g = gtS(), mk = gtMonthKey(g.m), can = gtCan(), today = gtYmd(new Date());
  const [y, m] = mk.split('-').map(Number), mName = new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
  const block = (k, title) => {
    const E = gtEvPeek(mk, k);
    const steps = gtSteps()[k].map(([off, name, ai], i) => {
      if (!E.date) return '';
      const d = gtDay(E.date); d.setDate(d.getDate() + off); const ds = gtYmd(d), done = !!(E.done || {})[i];
      const st = done ? '' : ds < today ? '<span class="chip late">באיחור</span>' : ds === today ? '<span class="chip pon">היום</span>' : '';
      return `<div class="row" style="gap:8px;padding:6px 0;border-top:1px solid rgba(10,36,48,.06);flex-wrap:nowrap"><label style="display:flex;gap:8px;align-items:center;flex:1;cursor:pointer"><input type="checkbox" data-gtdone="${k}:${i}"${done ? ' checked' : ''}${can ? '' : ' disabled'}><span style="${done ? 'text-decoration:line-through;color:var(--ink-2)' : ''}"><b style="font-weight:600">${gtNice(ds)}</b> · ${esc(name)}</span></label>${st}${ai && can && !done ? `<button type="button" class="btn sm glass" data-gtx="draft" data-k="${ai}" data-t="${esc(title + ' · ' + name + (E.link ? ' · לינק: ' + E.link : ''))}" data-d="${gtNice(E.date)}">${ic('spark')}טיוטה</button>` : ''}</div>`;
    }).join('');
    return `<div style="margin-top:12px"><b>${title}</b>
      <div class="row" style="gap:8px;margin:6px 0"><input type="date" class="sel" data-gtev="${k}:date" value="${esc(E.date)}"${can ? '' : ' disabled'} aria-label="תאריך ${title}">${k === 'web' ? `<input class="sel" data-gtev="web:link" value="${esc(E.link)}" placeholder="לינק לזום"${can ? '' : ' disabled'} style="flex:1;min-width:140px">` : ''}</div>
      ${E.date ? steps : '<p class="sub">בוחרים תאריך, והשלבים עם התאריכים שלהם יופיעו כאן.</p>'}</div>`;
  };
  return `<div class="card"><div class="card-head"><div><h3>📅 וובינר ושאלות ותשובות · ${mName}</h3><p class="sub">ספירה לאחור לכל אחד מהם. מה שעבר את התאריך ולא סומן מופיע באדום.</p></div>
      <div class="row" style="gap:6px"><button type="button" class="btn sm glass" data-gtx="m-"${g.m <= 0 ? ' disabled' : ''}>→</button><button type="button" class="btn sm glass" data-gtx="m+"${g.m >= 3 ? ' disabled' : ''}>←</button></div></div>
    ${block('web', 'וובינר זום · אור ושניר')}${block('qa', 'שאלות ותשובות בקבוצות הווטסאפ')}</div>`;
}
// ---- 4. the Gantt's tasks (read live from base44) and the leads around what went up
function gtB44() {
  const g = gtS(), B = g.b44 || (g.b44 = { busy: false, err: '', tasks: null, at: 0 });
  if (!B.busy && (!B.tasks && !B.err || Date.now() - B.at > 5 * 60e3) && typeof __LIVE !== 'undefined' && __LIVE && __LIVE.b44List) {
    B.busy = true; B.at = Date.now();
    __LIVE.b44List().then((t) => { B.tasks = t; B.err = ''; }, (e) => { B.err = String(e && e.message || e); })
      .finally(() => { B.busy = false; if (cur() === 'gantt') render(); });
  }
  return B;
}
var GT_IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
var GT_HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function gtIlDay(iso) { const t = Date.parse(iso); return Number.isFinite(t) ? GT_IL.format(new Date(t)) : ''; }
function gtPlus(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function gtStChip(t) {
  if (t.status === 'published' || t.done) return '<span class="chip ok">עלה</span>';
  if (Date.parse(t.at) < Date.now() - 36e5) return '<span class="chip late">עוד לא עלה</span>';
  return t.status === 'in_progress' ? '<span class="chip pon">בתהליך</span>' : '<span class="chip">מתוכנן</span>';
}
// organic = the channel itself is content (not a campaign, Google, the site or a referral). Fireberry source name, or the
// in-system card's own source (ig / wa = an Instagram or WhatsApp message).
function gtOrganic(l) {
  const n = String((l && l.fb && l.fb.srcName) || '').trim();
  if (n) return /אורגני|פודקאסט|קהיל/.test(n);
  return ['ig', 'wa', 'instagram', 'whatsapp'].includes(String((l && l.source) || '').toLowerCase());
}
// Orel 2026-11-30: click "X לידים" -> a window with those leads; a name opens the client card
function gtPop() {
  const g = gtS(), t = g.pop && (g.upMap || []).find((x) => x.k === g.pop); if (!t) return '';
  const rows = t.ls.slice().sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, l]) => `<tr><td style="white-space:nowrap">${gtNice(k.slice(0, 10))} ${k.slice(11, 16)}</td>
    <td><a href="#" data-gtx="lead" data-id="${esc(l.id)}"><b>${esc(l.name || 'ללא שם')}</b></a></td><td class="sub">${esc(typeof nlSrc === 'function' ? nlSrc(l) : (l.fb && l.fb.srcName) || l.source || '')}</td></tr>`).join('');
  return `<div data-gtx="popx" style="position:fixed;inset:0;background:rgba(10,36,48,.35);z-index:900;display:flex;align-items:center;justify-content:center;padding:16px">
    <div class="card" role="dialog" aria-modal="true" style="max-width:560px;width:100%;max-height:80vh;overflow:auto;margin:0">
      <div class="card-head"><div><h3>${t.ls.length === 1 ? 'ליד 1' : t.ls.length + ' לידים'} אחרי הפרסום</h3><p class="sub">${gtNice(t.day)} ${t.k.slice(11)} · ${esc(t.title)}</p></div><button type="button" class="btn ghost" data-gtx="popclose">סגירה</button></div>
      <p class="sub" style="margin:0 0 8px">לידים מערוצים אורגניים שנכנסו ב-24 השעות אחרי הפרסום. לחיצה על שם פותחת את כרטיס הלקוח.</p>
      <div class="tbl-wrap flat"><table class="tight"><thead><tr><th>נכנס</th><th>שם</th><th>מקור</th></tr></thead><tbody>${rows}</tbody></table></div></div></div>`;
}
function gtB44Card() {
  const B = gtB44(), head = `<div class="card-head"><div><h3>🔗 מהגאנט: השבוע, ומה התוכן הביא</h3><p class="sub">נקרא ישר מהגאנט של טוהר (רק קריאה, שום דבר לא משתנה שם). מתעדכן כל כמה דקות.</p></div></div>`;
  if (!B.tasks) return `<div class="card">${head}<p class="sub">${B.err ? (B.err === 'not_configured' ? 'החיבור לגאנט עוד לא הוגדר בשרת.' : 'הגאנט לא נקרא כרגע (' + esc(B.err) + ').') : 'קורא את הגאנט…'}</p></div>`;
  const today = GT_IL.format(new Date()), to7 = gtPlus(today, 6), from30 = gtPlus(today, -30);
  const T = B.tasks.filter((t) => !t.idea && t.at).map((t) => Object.assign({ day: gtIlDay(t.at) }, t)).sort((a, b) => (a.at < b.at ? -1 : 1));
  const week = T.filter((t) => t.day >= today && t.day <= to7);
  // Orel 2026-11-30 ("תדייק זה לא נכון"): only leads from organic channels (Instagram, WhatsApp, the community, the podcast);
  // campaign / Google / site / referral leads are not content. Each lead counts once, for the LAST published post before it,
  // and only within 24 hours of that post (exact time, Israel). The bar = organic leads per 24h over the last 35 days.
  const nowK = today + 'T' + GT_HM.format(new Date()), lo35 = gtPlus(today, -35) + 'T' + nowK.slice(11);
  const up = T.filter((t) => (t.status === 'published' || t.done) && t.day >= from30).map((t) => Object.assign({ k: t.day + 'T' + GT_HM.format(new Date(t.at)), c: 0, ls: [] }, t)).filter((t) => t.k <= nowK);
  let n = 0;
  (typeof myLeads === 'function' ? myLeads() : []).concat(gtS().testLeads || []).forEach((l) => {   // testLeads: e2e only
    if (!gtOrganic(l)) return;
    const w = typeof nlEntry === 'function' ? nlEntry(l) : null; if (!w || !w.time) return;
    const k = w.day + 'T' + w.time; if (k < lo35 || k > nowK) return; n++;
    let best = null; up.forEach((t) => { if (t.k <= k && (!best || t.k > best.k)) best = t; });
    if (best && k < gtPlus(best.k.slice(0, 10), 1) + best.k.slice(10)) { best.c++; best.ls.push([k, l]); }
  });
  const avg = n / 35;
  up.reverse();
  gtS().upMap = up;
  const row = (t, right) => `<div class="row" style="gap:8px;padding:7px 0;border-top:1px solid rgba(10,36,48,.06);flex-wrap:nowrap"><span style="min-width:92px"><b style="font-weight:600">${gtNice(t.day)}</b> ${GT_HM.format(new Date(t.at))}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(t.title)}">${esc(t.title)}${t.who ? ' <span class="sub">· ' + esc(t.who) + '</span>' : ''}</span>${right}</div>`;
  const wk = week.length ? week.map((t) => row(t, gtStChip(t))).join('') : '<p class="sub">אין פרסומים מתוכננים בשבוע הקרוב.</p>';
  const ld = up.length ? up.map((t) => { const c = t.c, hi = avg > 0 && c >= avg * 1.3, part = gtPlus(t.day, 1) + t.k.slice(10) > nowK;
    const lab = `${c === 1 ? 'ליד 1' : c + ' לידים'}${hi ? ' ↑' : ''}${part ? ' · עד עכשיו' : ''}`;
    return row(t, c ? `<button type="button" class="chip ${hi ? 'ok' : ''}" data-gtx="leads" data-k="${esc(t.k)}" title="לחיצה: אילו לידים נכנסו" style="cursor:pointer;border:0;font:inherit;text-decoration:underline dotted">${lab}</button>` : `<span class="chip" title="לידים מערוצים אורגניים ב-24 השעות אחרי הפרסום (עד הפרסום הבא)">${lab}</span>`); }).join('') : '<p class="sub">אין עדיין תוכן שסומן "פורסם" ב-30 הימים האחרונים.</p>';
  return `<div class="card">${head}<div class="grid g-2" style="align-items:start;gap:18px">
    <div><b>השבוע בגאנט (${week.length})</b>${wk}</div>
    <div><b>מה התוכן הביא · 30 יום</b><p class="sub" style="margin:4px 0 2px">רק לידים מערוצים אורגניים (אינסטגרם, וואטסאפ, קהילה, פודקאסט), ב-24 השעות אחרי הפרסום. כל ליד נספר פעם אחת, לפרסום האחרון שלפניו. לידים מקמפיינים, גוגל והאתר לא נספרים. בממוצע נכנסים ${avg.toFixed(1)} לידים אורגניים ביממה, ↑ = לפחות 30% מעל. זה קשר בזמן, לא הוכחה.</p>${ld}</div></div></div>`;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur() === 'gantt' && gtS().pop) { gtS().pop = null; render(); } });
document.addEventListener('click', (e) => {
  if (cur() !== 'gantt') return;
  const b = e.target.closest && e.target.closest('[data-gtx]'); if (!b) return;
  const g = gtS(), A = g.ai, x = b.dataset.gtx;
  if (x === 'leads') { g.pop = b.dataset.k; render(); return; }
  if (x === 'popclose' || (x === 'popx' && e.target === b)) { g.pop = null; render(); return; }
  if (x === 'lead') { e.preventDefault(); const id = b.dataset.id; g.pop = null; render(); if (S.leads.some((l) => l.id === id)) openLead(id); else toast('הליד הזה לא נמצא במערכת'); return; }
  if (x === 'popx') return;
  if (x === 'm-') { g.m = Math.max(0, g.m - 1); render(); return; }
  if (x === 'm+') { g.m = Math.min(3, g.m + 1); render(); return; }
  if (x === 'copy') { const ta = document.getElementById('gtDraft'); if (!ta) return; try { navigator.clipboard.writeText(ta.value).then(() => toast('הטיוטה הועתקה'), () => { ta.select(); toast('סימנתי את הטיוטה, אפשר להעתיק'); }); } catch (_) { ta.select(); toast('סימנתי את הטיוטה, אפשר להעתיק'); } return; }
  if (x === 'draft') { A.kind = b.dataset.k; A.topic = b.dataset.t + '\nתאריך: ' + b.dataset.d + '\n'; A.out = null; A.err = ''; render(); const t = document.querySelector('[data-gtai="topic"]'); if (t) { t.focus(); t.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return; }
  if (x === 'ai') {
    if (!gtCan() || A.busy) return;
    if (!A.topic.trim()) { A.err = 'כתבו קודם על מה התוכן (נושא, פרק או נקודות).'; render(); return; }
    if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.ganttAi) { A.err = 'זמין רק במערכת החיה.'; render(); return; }
    A.busy = true; A.err = ''; A.out = null; render();
    __LIVE.ganttAi({ kind: A.kind, topic: A.topic }).then((r) => { A.out = { draft: r.draft, score: r.score, missing: r.missing || [] }; }, (er) => { A.err = gtAiErr(er); })
      .finally(() => { A.busy = false; if (cur() === 'gantt') render(); });
  }
});
document.addEventListener('input', (e) => { const t = e.target; if (t && t.dataset && t.dataset.gtai === 'topic') gtS().ai.topic = t.value; });
document.addEventListener('change', (e) => {
  if (cur() !== 'gantt') return; const t = e.target, g = gtS();
  if (t.dataset.gtai === 'kind') { g.ai.kind = t.value; return; }
  if (!gtCan()) return;
  const mk = gtMonthKey(g.m);
  if (t.dataset.gtev) { const [k, f] = t.dataset.gtev.split(':'); const E = gtEv(mk, k); E[f] = t.value.trim(); if (f === 'date') E.done = {}; save(); render(); return; }
  if (t.dataset.gtdone) { const [k, i] = t.dataset.gtdone.split(':'); const E = gtEv(mk, k); E.done = E.done || {}; if (t.checked) E.done[i] = { by: ME.name || '', at: new Date().toISOString() }; else delete E.done[i]; save(); render(); }
});
(function () {
  const v = VIEWS.manager; if (v && !v.some((x) => x.id === 'gantt')) v.push({ id: 'gantt', name: 'גאנט שיווק', ic: 'cal', grp: 'ראשי' });
  R.gantt = vGantt;
})();
