/* יומן צוות (Orel 2026-11-22): "תן לתמרה ולשון גישה מלאה ליומנים, שידעו מתי יש למוכרים פגישות ואז ידעו לקבוע בשעה אחרת.
   ותמשוך הכל מפיירברי שיהיה 100%".
   The calendar now draws every Fireberry appointment straight from the full mirror (cal_team, 0060): all types, every owner,
   with its real end time, exactly like Fireberry's availability view. Coordinators open the calendar on "כל הצוות".
   The client's name shows only when the viewer may see that client anyway; otherwise the slot just shows "תפוס" with its type.
   A lead's own meeting (l.meet) is dropped from the calendar when the same Fireberry appointment came from the mirror. */
// state made on first use: the demo's first render runs before this file's lines do
var CT_; function ctS() { return CT_ || (CT_ = { rows: null, from: '', to: '', at: 0, busy: false, err: '' }); }
function ctType(t) { return ({ '301': 'אפיון', '307': 'תכנון', '300': 'פגישה', '302': 'פגישה', '305': 'פגישה' })[t]; }
// 2026-11-29 (speed probe: Tohar's calendar took up to 1.25 s): one formatter for all rows, and each time converted once
// (a new Intl.DateTimeFormat per row cost ~35x more, ~250 rows on every calendar draw)
var CT_FMT, CT_ILC;   // made on first use (the first render can run before this line)
function ctIL(ts) { const M = CT_ILC || (CT_ILC = new Map()), k = String(ts), c = M.get(k); if (c !== undefined) return c && { date: c.date, time: c.time };
  const d = new Date(ts); if (isNaN(d)) { M.set(k, null); return null; }
  const F = CT_FMT || (CT_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(F.formatToParts(d).map((x) => [x.type, x.value]));
  const r = { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; if (M.size > 5000) M.clear(); M.set(k, r); return { date: r.date, time: r.time }; }
function ctWho(o) { return o === "omer" ? "michal" : o; }   // Shon books as "omer" and sells as "michal": one column
function ctRange() {   // the shown week ± a week, and today when it is close enough (home's "היום ביומן"); never over the RPC's 62 days
  const w = wkStart(calDate), to = isoAdd(w, 14), t0 = isoAdd(TODAY_ISO, -1), from = isoAdd(w, -7);
  return { from: t0 < from && (Date.parse(to) - Date.parse(t0)) / 864e5 <= 60 ? t0 : from, to }; }
function ctLoad(force) { const CT = ctS();
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.calTeam || CT.busy) return;
  const r = ctRange();
  if (!force && CT.rows && CT.from <= r.from && CT.to >= r.to && Date.now() - CT.at < 120e3) return;
  CT.busy = true;
  // 0122: + events from a connected Google calendar (Orel). Their failure never hides the Fireberry calendar
  const gb = __LIVE.gcalBusy ? __LIVE.gcalBusy(r.from, r.to).catch(() => null) : Promise.resolve(null);
  Promise.all([__LIVE.calTeam(r.from, r.to), gb]).then(([rows, g]) => { CT.rows = rows || []; if (g) CT.gb = g; CT.from = r.from; CT.to = r.to; CT.at = Date.now(); CT.err = '';
    if (['cal', 'home', 'mydash'].includes(cur()) || (typeof calBook !== 'undefined' && calBook)) render(); }, (e) => { CT.err = String(e && e.message || e); }).finally(() => { CT.busy = false; });
}
// [id, start, end, owner, coord, type, status, lead, name, linked]  (linked = on a client; 0066)
var EVC_ = null;   // evs() of this draw (build-live.mjs: cleared at render and after the current task)
function ctEvents(LM) { const CT = ctS();
  if (!CT.rows) return [];
  const out = [];
  CT.rows.forEach((x) => { const [id, st, en, ow, co, ty, stat, lid, name, linked] = x; if (String(stat) === '2') return;   // cancelled in Fireberry
    const s = ctIL(st), who = ctWho(ow); if (!s || !calP(who)) return;
    let dur = en ? Math.max(15, Math.round((Date.parse(en) - Date.parse(st)) / 6e4)) : 60, lbl = ctType(ty) || 'פגישה';
    // all-day events from a personal calendar (a day or more): a short "כל היום" line at the top of the day, not a whole blocked column
    if (dur >= 23 * 60) { s.time = '08:00'; dur = 30; lbl = 'כל היום'; }
    const lead = lid && (LM ? LM.get(lid) : S.leads.find((l) => l.id === lid));
    out.push({ id: 'f' + id, fb: String(id).toLowerCase(), fbT: ty || '', date: s.date, time: s.time, dur, who, co: co && calP(ctWho(co)) ? ctWho(co) : null,
      t: name ? `${lbl} · ${name}` : `${lbl} · תפוס`, ttl: true, k: 'meet', cl: !!(linked || lid), lid: lead ? lid : '', cf: lead && typeof confOf === 'function' ? confOf(lead) : null }); });
  // 0122 (Orel 2026-11-26 "כל מה שנקבע ביומן גוגל יקבע גם ביומן במערכת"): [id, start, end, persona, all_day, title].
  // The title comes only to the calendar's owner; everyone else gets the locked "תפוס ביומן Google". Never a meeting (k is not 'meet').
  if (typeof CK === 'object' && CK && !CK.gx) CK.gx = 'ביומן Google';
  (CT.gb || []).forEach((x) => { const [id, st, en, who, ad, title] = x;
    const s = ctIL(st); if (!s || !calP(who)) return;
    let dur = Math.max(15, Math.round((Date.parse(en) - Date.parse(st)) / 6e4)), t = title ? '📅 ' + title : '';
    if (ad || dur >= 23 * 60) {   // all-day (also several days): a "כל היום" line on each day, like Fireberry's
      const last = ctIL(Date.parse(en) - 1); let d = s.date;
      for (let i = 0; i < 31 && last && d <= last.date; i++, d = isoAdd(d, 1))
        out.push({ id: id + '_' + i, date: d, time: '08:00', dur: 30, who, t: 'כל היום' + (title ? ' · ' + title : ''), ttl: true, k: title ? 'gx' : 'g', cl: false, lid: '' });
      return; }
    out.push({ id, date: s.date, time: s.time, dur, who, t, ttl: true, k: title ? 'gx' : 'g', cl: false, lid: '' }); });
  return out;
}
