/* משימות: רק הצוות פותח, ואפשר לפתוח משימה לחבר צוות אחר (Orel 2026-11-25: "תפסיק לפתוח משימות לבד לאנשים תן להם
   הם שיעשו את זה" / "כל האוטומטיות" / "ושהם יוכלו לעשות משימה אחד לשני").
   - Nothing in the app adds a task by itself any more (status changes, automation steps, the client journey, the
     questionnaire, meeting confirmation, client requests, Snir -> Mor, Mark's board): build-live.mjs, trk.js, y2.js, live.js.
     The database does the same for its own writers (0110). Tasks that already exist stay.
   - The add-task form has "למי": me (default) or anyone on the team. t.who = their persona, t.by = who set it.
   - A task with t.who is that person's: it shows in their tasks screen, badge, calendar and reminder, and the server
     lets them open the client (data.tw, 0110). A task without t.who belongs, as before, to whoever owns the client.
   Mark is not in the list: his tasks live on his own board (y2_tasks). */
function tkTeam() { return [['shiran', 'תמרה'], ['omer', 'שון'], ['dana', 'מור'], ['yossi', 'שניר'], ['tohar', 'טוהר'], ['orel', 'אוראל'], ['or', 'אור']]; }   // functions, not vars: the first render runs before this file's vars are set
// Shon is 'omer' (coordinator) and 'michal' (sales): one person, stored as 'omer' (the server persona)
function tkP(id) { return id === 'michal' ? 'omer' : id; }
function tkMe() { return ME ? [ME.id, ME.alt].filter(Boolean).map(tkP) : []; }
function tkName(id) { const r = tkTeam().find((x) => x[0] === tkP(id)); return r ? r[1] : id; }
// Orel 2026-11-26 ("תעשה אופציה שאפשר לעשות משימות לכמה אנשים במקביל"): "למי" takes several people. Each one gets
// their own copy of the task (same text and time, t.grp shared), so each marks it done for themselves.
function tkWhoPicker(id) {
  const me = tkMe()[0], dw = (tkDraft()[id] || {}).who;
  return `<details class="tk-who" id="nt-who-${id}"><summary class="sel" aria-label="למי המשימה">${dw && dw.length ? (dw.length > 2 ? dw.length + ' אנשים' : tkWhoNames(dw)) : 'לי'}</summary><div class="tk-who-l">${tkTeam().map(([v, n]) =>
    `<label><input type="checkbox" name="nt-who-${id}" value="${v}"${(dw ? dw.includes(v) : v === me) ? ' checked' : ''}> ${v === me ? 'לי' : n}</label>`).join('')}</div></details>`;
}
// the people ticked (personas); null = nobody (toast says so)
// Orel 2026-11-30 ("אצל תמרה זה מקפיץ כל משימה פעמיים"): the quick view (#drawer) keeps its HTML after it closes, so after
// "כניסה לכרטיס לקוח מלא" the same client's form was on the page twice and "לי" was counted twice -> two copies of the task.
// Read only the form that is in use (not a closed drawer), and never the same person twice.
function tkWhoList(id) {
  const all = [...document.querySelectorAll(`input[name="nt-who-${id}"]`)];
  const inDr = (x) => !!x.closest('#drawer'), drOpen = !!document.querySelector('#drawer.open');
  const box = all.find((x) => (drOpen ? inDr(x) : !inDr(x))) || all[0], form = box && box.closest('details');
  const v = [...new Set((form ? [...form.querySelectorAll('input:checked')] : []).map((x) => x.value))].filter((x) => tkTeam().some((r) => r[0] === x));
  if (!v.length) { toast('בחרו למי המשימה'); return null; }
  return v;
}
function tkWhoNames(list) { const me = tkMe(); return list.map((w) => (me.includes(w) ? 'לי' : tkName(w))).join(', '); }
document.addEventListener('change', (e) => {
  const c = e.target; if (!c || !c.name || !/^nt-who-/.test(c.name)) return;
  const d = c.closest('details'), sm = d && d.querySelector('summary'); if (!sm) return;
  const v = [...d.querySelectorAll('input:checked')].map((x) => x.value);
  sm.textContent = !v.length ? 'למי?' : v.length > 2 ? v.length + ' אנשים' : tkWhoNames(v);
});
// is this task in my lists? a manager keeps seeing everyone's, as before
function tkShow(l, t) {
  if (!t) return false;
  if (t.who) return isMgr() || tkMe().includes(tkP(t.who));
  return !(TKX_ && TKX_.has(l));   // no "who": the client's owner (a client that is only here for my task does not bring its other tasks)
}
var TKX_ = new WeakSet();
// my leads + the clients where someone gave me a task
function tkLeads() {
  const L = myLeads(); if (isMgr()) return L;
  const me = tkMe(), have = new Set(L); TKX_ = new WeakSet();
  const X = S.leads.filter((l) => !have.has(l) && (l.tasks || []).some((t) => t && t.who && me.includes(tkP(t.who))));
  X.forEach((l) => TKX_.add(l));
  return L.concat(X);
}
// owner of a task for the calendar / reminder: who it is for, else who set it
function tkOwner(t) { return t && (t.who ? tkP(t.who) : t.by); }
function tkWhoTxt(t) { return t && t.who && !tkMe().includes(tkP(t.who)) ? ` · ל${esc(tkName(t.who))}` : t && t.who && t.by && tkP(t.by) !== tkP(t.who) ? ` · מ${esc(tkName(t.by))}` : ''; }

// Orel 2026-11-26 ("אני שמה לשבוע הבא, מחזיר כל הזמן להיום"): the screen redraws on its own (sync every 30 s, new data),
// and the add-task form came back with today's date. What was typed or picked is kept per client until the task is added.
var TKD_ = null;
function tkDraft() { return TKD_ || (TKD_ = {}); }
function tkDraftClear(id) { delete tkDraft()[id]; }
function tkDraftSet(el) {
  const m = el && el.id ? /^nt-(text|type|date|time)-(.+)$/.exec(el.id) : el && el.name ? /^nt-(who)-(.+)$/.exec(el.name) : null; if (!m) return;
  const d = tkDraft()[m[2]] = tkDraft()[m[2]] || {};
  if (m[1] === 'who') d.who = [...document.querySelectorAll(`input[name="nt-who-${m[2]}"]:checked`)].map((x) => x.value);
  else d[m[1]] = el.value;
}
document.addEventListener('input', (e) => tkDraftSet(e.target), true);
document.addEventListener('change', (e) => tkDraftSet(e.target), true);
// after a redraw: put back the text and the type (date, hour and "למי" are drawn from the draft already)
function tkDraftFill() {
  Object.entries(tkDraft()).forEach(([id, d]) => {
    const t = document.getElementById('nt-text-' + id), y = document.getElementById('nt-type-' + id);
    if (t && d.text != null && t.value !== d.text && document.activeElement !== t) t.value = d.text;
    if (y && d.type && y.value !== d.type) y.value = d.type;
  });
}
var TKF_ = 0;
new MutationObserver(() => { if (!TKF_) TKF_ = requestAnimationFrame(() => { TKF_ = 0; try { tkDraftFill(); } catch (_) {} }); })
  .observe(document.body, { childList: true, subtree: true });

// Orel 2026-12-01 ("אז תרשום לי על מי זה"): every task in the client card says whose it is, also when it is mine.
// Whose = t.who (the person it was given to); a task without "who" belongs to the client's owner (as in tkShow).
function tkOwnId(l, t) { return t && t.who ? tkP(t.who) : l && l.rep ? tkP(l.rep) : t && t.by ? tkP(t.by) : ''; }
function tkOwnName(l, t) {
  const o = tkOwnId(l, t); if (!o) return '';
  const r = tkTeam().find((x) => x[0] === o); if (r) return r[1];
  const u = typeof USERS !== 'undefined' && USERS.find((x) => x.id === o);
  return u ? String(u.name).split(' ')[0] : o;
}
function tkOwnTxt(l, t) {
  const n = tkOwnName(l, t); if (!n) return '';
  const by = t && t.who && t.by && tkP(t.by) !== tkP(t.who) ? ` · מ${esc(tkName(t.by))}` : '';
  return ` · באחריות ${esc(n)}${by}`;
}
