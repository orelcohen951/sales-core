/* ---- live: סוכן ווטסאפ ללידים חדשים (Orel 2026-11-27, migration 0149 + Edge Function lead-agent).
   A tab on the automations screen (managers): the mode (admin: כבוי / טיוטות; "חי" only from the SQL editor), the questions,
   the FAQ answers (managers edit, only the admin approves; live uses approved answers only), and every draft the agent wrote,
   next to what the client wrote. In the client card's WhatsApp tab: the newest draft, with "העתקה לתיבה" (a person sends it).
   Appended inside the demo scope by build-live.mjs: var/function only. */
var LAG = { d: null, loading: false, err: '', edit: null, card: {} };
var LAG_MODE = [['off', 'כבוי', 'הסוכן לא רץ ולא רושם כלום'], ['draft', 'טיוטות בלבד', 'על כל הודעה של ליד הסוכן כותב טיוטה כאן ובכרטיס. שום דבר לא נשלח ללקוח'], ['live', 'חי', 'התשובות נשלחות ללקוחות. מופעל רק ע"י אוראל מעורך ה-SQL']];
var LAG_ST = { wait: ['ממתין', ''], work: ['בעבודה', 'warm'], draft: ['טיוטה', ''], ready: ['נשלח עכשיו', 'warm'], sent: ['נשלח', 'ok'], skip: ['דולג', ''], fail: ['נכשל', 'late'] };
var LAG_SKIP = { client: 'לקוח פעיל', human: 'איש צוות כבר עונה', handed: 'כבר הועבר', stopped: 'נעצר', optout: 'ביקש הסרה', window: 'עברו 24 שעות', daily_cap: 'תקרה יומית', max_replies: 'הגיע למקסימום תשובות', stage: 'לא ליד חדש', no_lead: 'אין כרטיס' };
var LAG_Q = { goal: 'מטרה', experience: 'ניסיון', capital: 'הון עצמי', partner: 'בן/בת זוג' };
function lagLoad() {
  if (LAG.loading || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.lagAdmin) return;
  LAG.loading = true; LAG.err = '';
  __LIVE.lagAdmin().then((d) => { LAG.d = d; }, (e) => { LAG.err = String(e && e.message || e); })
    .finally(() => { LAG.loading = false; if (cur() === 'automations' && AW.tab === 'agent') render(); });
}
function lagAns(a) {
  const k = Object.keys(a || {}).filter((x) => String(a[x] || '').trim());
  return k.length ? `<div class="lag-ans">${k.map((x) => `<span><b>${esc(LAG_Q[x] || x)}:</b> ${esc(a[x])}</span>`).join('')}</div>` : '';
}
function lagWhen(t) { const d = new Date(t); return d.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' }) + ' ' + d.toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }); }
function vLeadAgent() {
  if (!LAG.d && !LAG.err) lagLoad();
  if (LAG.err) return `<div class="card"><p>לא הצלחתי לטעון את הסוכן: ${esc(LAG.err)}</p><button class="btn" data-lag="reload">ניסיון נוסף</button></div>`;
  if (!LAG.d) return '<div class="card"><p>טוען…</p></div>';
  const d = LAG.d, c = d.cfg, st = d.stats || {}, m = LAG_MODE.find((x) => x[0] === c.mode) || LAG_MODE[0];
  const cost = ((+st.tin30 || 0) * 4 + (+st.tout30 || 0) * 20) / 1e6;
  const modeBtns = LAG_MODE.filter((x) => x[0] !== 'live').map((x) => `<button type="button" class="btn ${x[0] === c.mode ? 'primary' : 'glass'}" data-lag="mode" data-m="${x[0]}" ${d.admin && c.mode !== 'live' ? '' : 'disabled'}>${x[1]}</button>`).join('')
    + (c.mode === 'live' ? '<span class="chip ok">חי</span>' : '');
  const top = `<div class="card lag-top"><div><h3>סוכן ווטסאפ ללידים חדשים</h3>
      <p class="sub">כשליד חדש כותב לנו בווטסאפ, הסוכן עונה בתוך דקה וחצי ומחמם אותו לשיחה עם תמרה: שואל עד 4 שאלות קצרות, עונה רק מהתשובות שאושרו כאן, ומעביר לתמרה עם סיכום. הוא לא קובע פגישות ולא שולח קישורים: תמרה קובעת בשיחה. עונה רק למי שכתב לנו (בתוך 24 שעות), לא ללקוח פעיל, ולא כשאיש צוות כבר עונה בצ׳אט.</p>
      <div class="aw-modes">${modeBtns}</div><p class="sub"><b>${m[1]}:</b> ${m[2]}</p></div>
    <div class="lag-stats"><div><b>${+st.drafts7 || 0}</b><span>טיוטות ב-7 ימים</span></div><div><b>${+st.sent7 || 0}</b><span>נשלחו</span></div><div><b>${+st.hand7 || 0}</b><span>הועברו לתמרה</span></div><div><b>$${cost.toFixed(2)}</b><span>עלות AI ב-30 יום</span></div></div></div>`;
  const qs = (c.questions || []).map((q, i) => `<label>שאלה ${i + 1} <input type="text" maxlength="300" data-lag-q="${esc(q.k)}" value="${esc(q.q)}" ${d.admin ? '' : 'disabled'}></label>`).join('');
  const qCard = `<div class="card lag-q"><h3>השאלות של הסוכן ${c.questionsOk ? '<span class="chip ok">מאושר</span>' : '<span class="chip warm">ממתין לאישור של אוראל</span>'}</h3>
      <p class="sub">הסוכן שואל אותן לפי הסדר, אחת בכל הודעה, ומדלג על מה שהלקוח כבר סיפר.</p>${qs}
      ${d.admin ? `<div class="sup-acts"><button class="btn primary" data-lag="qok">שמירה ואישור</button></div>` : ''}</div>`;
  const faq = (d.faq || []).map((f) => LAG.edit === f.id
    ? `<div class="lag-f edit"><label>שאלה <input type="text" maxlength="300" id="lagFq" value="${esc(f.q)}"></label><label>התשובה שהסוכן מותר לתת <textarea rows="3" maxlength="1500" id="lagFa">${esc(f.a)}</textarea></label>
        <div class="sup-acts">${d.admin ? `<button class="btn primary" data-lag="fsave" data-id="${f.id}" data-ok="1">שמירה ואישור</button>` : ''}<button class="btn ${d.admin ? '' : 'primary'}" data-lag="fsave" data-id="${f.id}">שמירה${d.admin ? ' בלי אישור' : ''}</button><button class="btn" data-lag="fcancel">ביטול</button><button class="btn" data-lag="fdel" data-id="${f.id}">מחיקה</button></div></div>`
    : `<div class="lag-f ${f.on ? '' : 'off'}"><div><b>${esc(f.q)}</b> ${f.ok ? '<span class="chip ok">מאושר</span>' : '<span class="chip warm">לא מאושר</span>'}${f.on ? '' : ' <span class="chip">כבוי</span>'}</div><div class="lag-a">${esc(f.a)}</div>
        <div class="sup-acts">${d.admin && !f.ok ? `<button class="btn primary" data-lag="fok" data-id="${f.id}">אישור</button>` : ''}<button class="btn" data-lag="fedit" data-id="${f.id}">עריכה</button><button class="btn" data-lag="fon" data-id="${f.id}">${f.on ? 'כיבוי' : 'הפעלה'}</button></div></div>`).join('');
  const faqCard = `<div class="card lag-faq"><h3>תשובות לשאלות נפוצות</h3><p class="sub">הסוכן עונה רק מכאן. בטיוטות הוא משתמש גם בתשובות שעוד לא אושרו (כדי שתראו איך זה נשמע), במצב חי רק במאושרות. תשובה שנערכה צריכה אישור מחדש. שאלה שאין לה תשובה כאן עוברת לתמרה.</p>
      ${faq}${LAG.edit === 'new' ? `<div class="lag-f edit"><label>שאלה <input type="text" maxlength="300" id="lagFq"></label><label>התשובה <textarea rows="3" maxlength="1500" id="lagFa"></textarea></label>
        <div class="sup-acts"><button class="btn primary" data-lag="fsave" data-id="">הוספה</button><button class="btn" data-lag="fcancel">ביטול</button></div></div>` : `<div class="sup-acts"><button class="btn" data-lag="fnew">+ תשובה חדשה</button></div>`}</div>`;
  const runs = (d.runs || []).map((x) => {
    const s = LAG_ST[x.st] || [x.st, ''];
    return `<div class="li lag-run"><div class="lag-rh"><b class="click" data-client="${esc(x.lead)}">${esc(x.name || x.lead)}</b>${x.kind === 'revive' ? ' <span class="chip">ענה לפולואפ</span>' : ''} <span class="chip ${s[1]}">${s[0]}</span>${x.st === 'skip' ? ` <small>${esc(LAG_SKIP[x.skip] || x.skip)}</small>` : ''}${x.handoff ? ' <span class="chip ok">מעביר לתמרה</span>' : ''}${x.human ? ' <span class="chip late">צריך איש צוות</span>' : ''} <small>${lagWhen(x.at)}</small></div>
      ${x.in ? `<div class="lag-in"><small>הלקוח כתב:</small> ${esc(x.in)}</div>` : ''}
      ${x.reply ? `<div class="lag-out"><small>${x.st === 'sent' ? 'הסוכן ענה:' : 'הסוכן היה עונה:'}</small> ${esc(x.reply).replace(/\n/g, '<br>')}</div>` : ''}
      ${lagAns(x.answers)}${x.summary ? `<div class="lag-sum"><small>סיכום לתמרה:</small> ${esc(x.summary)}</div>` : ''}${x.why ? `<div class="lag-why"><small>למה:</small> ${esc(x.why)}</div>` : ''}${x.err ? `<div class="lag-why">שגיאה: ${esc(x.err)}</div>` : ''}</div>`;
  }).join('');
  const runsCard = `<div class="card"><h3>מה הסוכן כתב</h3><div class="list">${runs || '<p>עוד אין טיוטות. אחרי שמפעילים "טיוטות בלבד", כל הודעה חדשה של ליד תופיע כאן.</p>'}</div><div class="sup-acts"><button class="btn" data-lag="reload">רענון</button></div></div>`;
  return top + qCard + faqCard + runsCard;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-lag]');
  if (!b) return;
  const a = b.dataset.lag, d = LAG.d, f = d && (d.faq || []).find((x) => String(x.id) === b.dataset.id);
  try {
    if (a === 'copy') {   // the WhatsApp tab: put the draft in the box, a person reads and sends it
      const t = document.getElementById('waTxt'), x = LAG.card[b.dataset.id];
      if (t && x && x.d) { t.value = x.d.reply; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); }
      return;
    }
    if (cur() !== 'automations') return;
    if (a === 'reload') { LAG.err = ''; LAG.d = null; lagLoad(); render(); return; }
    if (a === 'mode') {
      if (b.dataset.m === 'draft' && !confirm('להפעיל טיוטות? הסוכן יכתוב טיוטה על כל הודעה של ליד חדש. שום דבר לא יישלח ללקוחות.')) return;
      await __LIVE.lagSetMode(b.dataset.m); toast('הסוכן: ' + LAG_MODE.find((x) => x[0] === b.dataset.m)[1]); LAG.d = null; lagLoad(); return;
    }
    if (a === 'qok') {
      const qs = [...document.querySelectorAll('[data-lag-q]')].map((i) => ({ k: i.dataset.lagQ, q: i.value.trim() }));
      await __LIVE.lagQSave(qs, true); toast('השאלות נשמרו ואושרו'); LAG.d = null; lagLoad(); return;
    }
    if (a === 'fnew') { LAG.edit = 'new'; render(); return; }
    if (a === 'fedit') { LAG.edit = f ? f.id : null; render(); return; }
    if (a === 'fcancel') { LAG.edit = null; render(); return; }
    if (a === 'fok' && f) { await __LIVE.lagFaqSave({ id: f.id, q: f.q, a: f.a, ok: true }); toast('התשובה אושרה'); }
    else if (a === 'fon' && f) { await __LIVE.lagFaqSave({ id: f.id, q: f.q, a: f.a, on: !f.on, ok: f.ok }); }
    else if (a === 'fdel' && f) { if (!confirm('למחוק את התשובה?')) return; await __LIVE.lagFaqSave({ id: f.id, del: true }); }
    else if (a === 'fsave') {
      const q = ($('#lagFq') || {}).value || '', t = ($('#lagFa') || {}).value || '';
      await __LIVE.lagFaqSave({ id: b.dataset.id || null, q: q.trim(), a: t.trim(), ok: b.dataset.ok === '1' }); toast('נשמר');
    } else return;
    LAG.edit = null; LAG.d = null; lagLoad();
  } catch (err) {
    const m = String(err && err.message || err);
    toast(m.includes('forbidden') ? 'אין הרשאה לפעולה הזו' : m.includes('bad_text') ? 'שאלה או תשובה ריקה או ארוכה מדי' : m.includes('bad_questions') ? 'שאלה ריקה או ארוכה מדי' : 'הפעולה נכשלה: ' + m);
  }
});
// the client card's WhatsApp tab: the newest draft (or what the agent sent), refreshed every 20 seconds while open
function lagBox(l) {
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.lagLead) return '';
  const c = LAG.card[l.id];
  if (!c || (!c.busy && Date.now() - c.at > 20e3)) {
    LAG.card[l.id] = Object.assign(c || { d: null }, { busy: true, at: Date.now() });
    __LIVE.lagLead(l.id).then((x) => {
      const before = JSON.stringify(LAG.card[l.id].d);
      LAG.card[l.id] = { d: x || null, at: Date.now() };
      if (cTab === 'wa' && location.hash.startsWith('#client-' + l.id) && before !== JSON.stringify(x || null)) render();
    }, () => { LAG.card[l.id] = { d: (c && c.d) || null, at: Date.now() }; });
  }
  const x = c && c.d;
  if (!x || !x.reply && !x.summary) return '';
  const sent = x.st === 'sent';
  return `<div class="lag-box"><div><b>🤖 ${sent ? 'הסוכן ענה' : 'טיוטה של הסוכן'}</b> <small>${lagWhen(x.at)}${sent ? '' : ' · לא נשלח ללקוח'}</small>${x.handoff ? ' <span class="chip ok">מוכן לשיחה</span>' : ''}${x.human ? ' <span class="chip late">צריך איש צוות</span>' : ''}</div>
    ${x.reply ? `<div class="lag-out">${esc(x.reply).replace(/\n/g, '<br>')}</div>` : ''}${lagAns(x.answers)}${x.summary ? `<div class="lag-sum"><small>סיכום:</small> ${esc(x.summary)}</div>` : ''}
    ${!sent && x.reply ? `<button type="button" class="btn" data-lag="copy" data-id="${esc(l.id)}">העתקה לתיבה</button>` : ''}</div>`;
}
