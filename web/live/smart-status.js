// ---- live: smart statuses in the client card (Orel 2026-11-17, "שלב ב")
// One status per client, kept in our system (l.ss). Fireberry is never written: until someone sets a status here,
// the card starts from the Fireberry stage (ssFromFb). The list Orel approved:
//   ליד חדש, אין מענה, פולואפ, נוצר קשר, תיאם פגישת ייעוץ, פגישה התקיימה, הצעה נשלחה, נחתם ליווי
//   + closing with a reason: לא רלוונטי, ליד לא תקין.
// Smart parts:
//  - every status sets the next step by itself (SS_NEXT); closing closes the client's open step;
//  - "אין מענה" / "נוצר קשר" come by themselves from the client's real Voice Center calls (lead_calls, 0028);
//  - a meeting booked in the calendar moves the client to "תיאם פגישת ייעוץ";
//  - after the meeting time, the card asks "הגיע?" (yes / no / moved).
// Every change, by hand or automatic, is written to the client's notes with who / why.
// Orel 2026-11-18: as few statuses as possible, in the order of the real process (8 + one "סגור" with a reason):
//   new lead -> coordinator books the אפיון meeting -> after it: ליווי or פולואפ -> financial planning with Snir ->
//   Snir + suppliers -> contract signed (= the deal is closed). Everything else (source, unanswered tries, meeting date,
//   "before / after the meeting") is shown next to the status, never as another status.
var SS = [['new', 'ליד חדש', '#7d97a3'], ['noans', 'אין מענה', '#e0a43a'],
  ['called', 'בוצעה שיחה ראשונית', '#8a6fd1'],   // Orel 2026-11-25: before פולואפ; an answered call moves ליד חדש / אין מענה here
  ['follow', 'פולואפ', '#e07b3a'], ['booked', 'תואמה פגישה', '#2aa7d8'],   // Orel 2026-11-29: named like Fireberry 9 (was נקבעה פגישת אפיון)
  ['resched', 'תיאום מחדש', '#d4883a'],   // Orel 2026-11-29: Fireberry 24; no-show / cancelled meeting -> book again
  ['nosign', 'הגיע ולא חתם', '#c8611f'],   // Orel 2026-11-23: came to the meeting and did not sign (a meeting that took place)
  // Orel 2026-11-24: "נכנס לליווי" and "תכנון פיננסי" removed; a client who signed the support agreement is simply "בליווי"
  // (was "בטיפול שניר וספקים") until the purchase contract is signed. Where the client stands inside the support is on
  // Snir's board "לקוחות בליווי" (trk.js), not in more statuses. Old saved values map to it in SS_OLD.
  ['supp', 'הגיע וחתם', '#16936a'], ['deal', 'נסגרה עסקה', '#0d7a4e'],   // Orel 2026-11-29: renamed (was בליווי / חוזה נחתם), same keys
  // Orel 2026-11-30: two more statuses for Tamara, at the end so 1-9 keep their numbers
  ['ormeet', 'פגישה לאור', '#3b7dd8'], ['fponly', 'תכנון פיננסי בלבד', '#7a5cc7'],
  // Orel 2026-11-30: "בקשה לשת״פ" - only Tamara (and the managers) see it in the status list, the filter and bulk change
  ['collab', 'בקשה לשת״פ', '#c2407a']];
function ssCollabOk() { try { return (typeof isMgr === 'function' && isMgr()) || (!!ME && ME.id === 'shiran'); } catch (_) { return false; } }
function ssVis(x) { return !x || x[0] !== 'collab' || ssCollabOk(); }
var SS_CLOSE = [['lost', 'סגור', '#6f8a92']];
var SS_REASONS = {
  lost: ['לא רלוונטי: אין הון עצמי מספיק', 'לא רלוונטי: לא בזמן הנכון', 'לא רלוונטי: בחר בחברה אחרת', 'לא רלוונטי: לא מעוניין בליווי', 'לא רלוונטי: לא מעוניין בעסקה', 'לא רלוונטי: לא מעוניין בנדל״ן', 'לא רלוונטי: דירה למגורים',   // Orel 29-30/11: last three added (+ ליד לא תקין: דובאי)
    'לא רלוונטי: לא עונה אחרי הרבה ניסיונות', 'לא רלוונטי: מחפש משהו שאנחנו לא נותנים', 'לא רלוונטי אחרי פגישה', 'נפל מליווי',
    'ליד לא תקין: מספר שגוי', 'ליד לא תקין: ליד כפול', 'ליד לא תקין: השאיר פרטים בטעות', 'ליד לא תקין: דובאי', 'אחר'],
  // Orel 2026-11-30: why a client who came to the meeting did not sign (status 6, optional: "בלי סיבה" stays one tap away)
  nosign: ['פחד', 'מחכה לעסקה ספציפית ללא מקדמה', 'לא מעוניין בעסקה', 'טיימינג', 'רוצה לעשות לבד ללא ליווי', 'בחר בליווי משקיעים אחר', 'יקר'],
};
var SS_NEXT = { new: [0, 'call', 'שיחה ראשונה'], noans: [1, 'call', 'ניסיון נוסף + וואטסאפ'], called: [1, 'call', 'שיחת המשך: לקבוע פגישת אפיון'], follow: [2, 'call', 'פולואפ'],
  booked: [2, 'meeting', 'פגישת אפיון'], resched: [0, 'call', 'לתאם פגישה מחדש'], nosign: [1, 'call', 'פולואפ אחרי פגישה: למה לא חתם'], 
  supp: [1, 'meeting', 'לקבוע פגישת תכנון פיננסי אצל שניר'], deal: [7, 'call', 'שיחת שימור והפניות'],
  ormeet: [1, 'meeting', 'פגישה עם אור'], fponly: [1, 'meeting', 'פגישת תכנון פיננסי אצל שניר'], collab: [2, 'call', 'מעקב בקשה לשת״פ'] };
var SS_EARLY = ['new', 'noans', 'called', 'follow', 'resched', 'nosign'];
var SS_OLD = { contact: 'called', held: 'follow', offer: 'follow', won: 'supp', invalid: 'lost', support: 'supp', finplan: 'supp' };   // statuses saved before 18/11 (and before 24/11)
var SS_CALLS = {};   // lead id -> { at: ms, calls: [...] } (this browser session only)
var SS_AFTER = ['held', 'nosign', 'follow', 'noshow', 'cancel'];
var SS_CAME = ['held', 'nosign'];   // Fireberry meeting results where the client came and did not sign -> "הגיע ולא חתם"   // Fireberry meeting results that leave the client in follow-up
// Fireberry's view of the client, in the 8 statuses. The meeting's result counts when it is newer than the client's
// last status change (meetOrder in live.js); a meeting older than that is history.
function ssMeetNew(l) { return !!l.mst && (typeof __LIVE === 'undefined' || !__LIVE.meetOrder || __LIVE.meetOrder(l) !== 'older'); }
function ssMeetRecent(l) { return !!(l.meet && l.meet.date && ssDays(l.meet.date) >= -14); }
function ssFromFb(l) {
  const fs = String((l.fb && l.fb.status) || ''), mst = ssMeetNew(l) ? l.mst : null;
  if (fs === '51') return 'deal';                     // סגר דירה
  if (fs === '52') return 'lost';                     // נפל מליווי
  let s;
  if (['lost', 'lostmeet', 'invalid'].includes(l.stage)) s = 'lost';
  else if (l.stage === 'won' || mst === 'signed') s = 'supp';
  // booked = a meeting that is still ahead, or took place in the last 14 days and waits for "הגיע?". Fireberry keeps ~730
  // clients in "פגישת ייעוץ" whose meeting was months ago or never set (checked 18/11): they are follow-ups, not bookings.
  else if ((mst === 'set' || (l.stage === 'meeting' && !mst)) && ssMeetRecent(l)) s = 'booked';
  else if (SS_CAME.includes(mst)) s = 'nosign';
  else if (fs === '24' || ['noshow', 'cancel'].includes(mst)) s = 'resched';   // Orel 2026-11-29: תיאום מחדש
  else if (l.stage === 'meeting' || l.stage === 'proposal' || SS_AFTER.includes(mst)) s = 'follow';
  else if (fs === '8') s = 'called';             // Fireberry status 8 = "בוצעה שיחה ראשונית" (was shown as פולואפ until 25/11)
  else s = { new: 'new', noanswer: 'noans' }[l.stage] || 'follow';
  return s;
}
function ssFbWhy(l) {
  if (String((l.fb && l.fb.status) || '') === '52') return 'נפל מליווי';
  return { lostmeet: 'לא רלוונטי אחרי פגישה', invalid: 'ליד לא תקין', lost: 'לא רלוונטי' }[l.stage] || '';
}
// Orel 2026-11-17: the team keeps changing statuses in Fireberry too, so the latest change wins. ssFb remembers the
// Fireberry status at the moment our status was set; if Fireberry has moved since, the card follows Fireberry.
function ssFbKey(l) { return String((l.fb && l.fb.status) || l.stage || ''); }
// Orel 2026-11-26 (Tamara 14 "אין מענה" in Fireberry, 12 here): Fireberry keeps status 6 while the coordinator logs more
// no-answer tries there, so the status alone never "moved". l.noAt (0131) = when Fireberry's "אין מענה מס׳" last went up;
// newer than what our status is based on (l.ssEv: the answered call's time, else l.ssAt) -> Fireberry is newer and wins.
function ssEvAt(l) { return l.ssEv || l.ssAt || ''; }
function ssNoAtNewer(l) {
  if (!l.ss || !l.noAt || l.stage !== 'noanswer' || !['new', 'called', 'follow', 'resched', 'nosign', 'lost'].includes(SS_OLD[l.ss] || l.ss)) return false;
  const a = Date.parse(l.noAt), b = Date.parse(ssEvAt(l));
  return !isNaN(a) && (isNaN(b) || a > b);
}
function ssFbMoved(l) { return !!l.ss && ((l.ssFb != null && l.ssFb !== ssFbKey(l)) || ssNoAtNewer(l)); }
// stage 2 (Orel 2026-11-18): a client with an open hand-over in לוח ספקים is "בטיפול שניר וספקים" by itself
// (sup_board; each person sees the clients the server lets them see). Not saved: the board is the source.
var SS_SUP_AT = 0;
function ssSupOpen(id) {
  if (typeof SUP === 'undefined' || typeof supLoad !== 'function') return false;
  if ((!SUP.data && !SUP.err && !SUP.loading) || (SUP.data && Date.now() - SS_SUP_AT > 5 * 60e3 && !SUP.loading)) { SS_SUP_AT = Date.now(); setTimeout(supLoad, 0); }
  return !!(SUP.data && SUP.data.rows && SUP.data.rows.some((r) => r.lead === id && !r.closed && r.stage !== 'cancelled'));
}
// stage 3 (Orel 2026-11-18): "חוזה נחתם" = a Fireberry deal with a purchase date that did not drop (lead_bought, 0029)
var SS_BUY = { map: null, at: 0, busy: false, err: 0 };
function ssBought(id) {
  if (typeof __LIVE === 'undefined' || !__LIVE.leadBought) return null;
  if (!SS_BUY.busy && (!SS_BUY.map ? Date.now() - SS_BUY.at > (SS_BUY.err ? 5 * 60e3 : 0) : Date.now() - SS_BUY.at > 5 * 60e3)) {
    SS_BUY.busy = true; SS_BUY.at = Date.now();
    __LIVE.leadBought().then((rows) => { SS_BUY.map = new Map(rows); SS_BUY.err = 0; }, () => { SS_BUY.err = 1; })
      .finally(() => { SS_BUY.busy = false; if (SS_BUY.map && ['leads', 'newleads', 'client'].includes(cur())) render(); });
  }
  return SS_BUY.map ? SS_BUY.map.get(id) || null : null;
}
function ssCur(l) {
  if (ssBought(l.id)) return 'deal';
  const s = l.ss && !ssFbMoved(l) ? SS_OLD[l.ss] || l.ss : ssFromFb(l);
  return s !== 'deal' && s !== 'lost' && ssSupOpen(l.id) ? 'supp' : s;
}
function ssWhy(l) { return l.ss && !ssFbMoved(l) ? (l.ssWhy || (l.ss === 'invalid' ? 'ליד לא תקין' : '')) : ssFbWhy(l); }
// "פולואפ" says whether the client already had the אפיון meeting
function ssAfterMeet(l) { return !!(l.attended || (l.stage === 'meeting' && !l.ss && !ssMeetRecent(l) && !['noshow', 'cancel'].includes(l.mst)) || (l.fb && l.fb.arrivedAt) || ['held', 'nosign', 'follow', 'signed'].includes(l.mst)); }
// Orel 2026-11-26: "אין מענה" can be picked with its attempt number (1-8; 29/11 Orel: "תעשה סטטוס גם של 7 ו 8", Fireberry already goes up to 8). The picked number shows until Fireberry's
// counter ("אין מענה מס׳", l.noN) or the real calls go past what they were at the moment of the pick, then the higher wins.
var SS_NA_MAX = 8;
function ssNaAuto(l) { return Math.max(+l.noN || 0, ssNa((SS_CALLS[l.id] || {}).calls)); }
function ssNaCount(l) {
  const auto = ssNaAuto(l);
  if (!l.ssNa || ssCur(l) !== 'noans') return auto;
  return auto > (+l.ssNaBase || 0) ? Math.max(l.ssNa, auto) : l.ssNa;
}
function ssNaTxt(n) { return n === 1 ? 'ניסיון 1' : n + ' ניסיונות'; }
function ssLabel(l, cur) {
  cur = cur || ssCur(l);
  const w = ssWhy(l), na = cur === 'noans' ? ssNaCount(l) : 0;
  return ssInfo(cur)[1] + (cur === 'follow' ? (ssAfterMeet(l) ? ' · אחרי פגישה' : ' · לפני פגישה') : '') + (cur === 'noans' && na ? ' · ' + ssNaTxt(na) : '') + ((cur === 'lost' || cur === 'nosign') && w ? ' · ' + w : '') + (cur === 'deal' && ssBought(l.id) ? ' · ' + ssBought(l.id).split('-').reverse().join('/') : '');
}
// one chip for lists: the status, its owner's colour, and the meeting date while one is booked
function ssChip(l) {
  const cur = ssCur(l), inf = ssInfo(cur), m = cur === 'booked' && l.meet && l.meet.date ? ' · ' + l.meet.date.split('-').reverse().slice(0, 2).join('/') : '';
  return `<span class="chip ss-chip" style="background:${inf[2]}22;color:${inf[2]};border:1px solid ${inf[2]}55"><i style="background:${inf[2]}"></i>${SS.findIndex((x) => x[0] === cur) + 1 || ''}${SS.some((x) => x[0] === cur) ? '. ' : ''}${esc(ssLabel(l, cur))}${m}</span>`;
}
function ssInfo(id) { return SS.concat(SS_CLOSE).find((x) => x[0] === id) || SS[0]; }
function ssDays(date) { return Math.round((new Date(date + 'T00:00') - new Date(TODAY_ISO + 'T00:00')) / 864e5); }
function ssSet(l, id, why, reason, na, ev) {
  const prev = ssCur(l);
  l.ss = id; l.ssAt = new Date().toISOString(); l.ssFb = ssFbKey(l);
  if (ev) l.ssEv = ev; else delete l.ssEv;   // what the status is based on, when it is older than now (a call's time)
  if (reason) l.ssWhy = reason; else delete l.ssWhy;
  if (id === 'noans' && na) { l.ssNa = na; l.ssNaBase = ssNaAuto(l); } else { delete l.ssNa; delete l.ssNaBase; }
  l.touch = 0.05;
  l.notes = l.notes || [];
  l.notes.push({ t: nowTxt(), at: l.ssAt, x: 'סטטוס: ' + ssInfo(id)[1] + (id === 'noans' && na ? ' · ניסיון ' + na : '') + (reason ? ' · סיבה: ' + reason : '') + ' (' + (why || (ME ? ME.name : '')) + ')' });
  if (id === 'lost') l.done = true;
  else {
    const n = SS_NEXT[id];
    if (id === 'booked' && l.meet) l.next = { d: Math.max(0, ssDays(l.meet.date)), type: 'meeting', text: 'פגישת ייעוץ' };
    else if (n) l.next = { d: n[0], type: n[1], text: n[2] };
    l.done = false;
  }
  if (prev === 'noans' && id !== 'noans' && typeof stopFlow === 'function') stopFlow('noans', l, 'הסטטוס השתנה ל' + ssInfo(id)[1]);
}
function ssIso(at) { const t = Date.parse(at); return isNaN(t) ? null : new Date(t).toISOString(); }
function ssHhmm(at) { try { return new Date(at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } }
// unanswered outgoing calls since the last answered call (newest first list)
// Orel 2026-11-17: an unanswered attempt counts only if it rang 20 seconds or more
var SS_MIN_RING = 20;
function ssTry(c) { return c.dir === 'out' && !c.ans && (+c.ring || 0) >= SS_MIN_RING; }
function ssNa(calls) { let n = 0; for (const c of calls || []) { if (c.ans) break; if (ssTry(c)) n++; } return n; }
function ssMeetPassed(l) {
  if (!l.meet || !l.meet.date) return false;
  const hm = /^\d\d:\d\d$/.test(l.meet.time || '') ? l.meet.time : '23:59';
  let off = '+02:00';   // Israel: +2 in winter, +3 in summer
  try { const z = new Date(l.meet.date + 'T12:00:00Z').toLocaleString('en-US', { timeZone: 'Asia/Jerusalem', timeZoneName: 'shortOffset' }).match(/GMT([+-]\d+)/); if (z) off = (z[1][0]) + String(Math.abs(+z[1])).padStart(2, '0') + ':00'; } catch (_) {}
  const t = new Date(l.meet.date + 'T' + hm + ':00' + off);
  return Date.now() - t.getTime() > 30 * 60e3;
}
// the automatic rules; returns true when the status changed
function ssAuto(l) {
  if (l.ss && l.ssFb == null) { l.ssFb = ssFbKey(l); return true; }   // set before this rule existed
  if (ssFbMoved(l)) {
    const na = ssNoAtNewer(l) && !(l.ssFb != null && l.ssFb !== ssFbKey(l));
    ssSet(l, ssFromFb(l), na ? 'עודכן ב-Fireberry: אין מענה מס׳ ' + (l.noN || (l.fb && l.fb.noans) || '') : 'עודכן ב-Fireberry', null, null, na ? l.noAt : null);
    return true;
  }
  const cur = ssCur(l);
  if (SS_EARLY.includes(cur) && futMeet(l)) { ssSet(l, 'booked', 'אוטומטי: נקבעה פגישה ' + meetTxt(l)); return true; }
  if (cur === 'booked' && l.ss && ssMeetNew(l) && l.mst === 'signed') { ssSet(l, 'supp', 'אוטומטי: הגיע וחתם לפי Fireberry'); return true; }
  if (cur === 'booked' && l.ss && ssMeetNew(l) && SS_AFTER.includes(l.mst)) { ssSet(l, SS_CAME.includes(l.mst) ? 'nosign' : ['noshow', 'cancel'].includes(l.mst) ? 'resched' : 'follow', 'אוטומטי: לפי תוצאת הפגישה ב-Fireberry'); return true; }
  const c = SS_CALLS[l.id];
  if (!c || !c.calls.length) return false;
  const since = l.ssAt || '', fresh = c.calls.filter((x) => !since || x.at > since);
  if (!fresh.length) return false;
  const last = fresh.find((x) => x.ans || ssTry(x));   // short rings (under 20 s) are ignored
  if (!last) return false;
  if (last.ans && last.sec > 0 && ['new', 'noans'].includes(cur)) { ssSet(l, 'called', 'אוטומטי: שיחה נענתה ב-' + ssHhmm(last.at), null, null, ssIso(last.at)); return true; }
  if (!last.ans && cur === 'new') { ssSet(l, 'noans', 'אוטומטי: חיוג של ' + last.ring + ' שניות בלי מענה, ' + ssHhmm(last.at), null, null, ssIso(last.at)); return true; }
  return false;
}
function ssLoadCalls(l) {
  const c = SS_CALLS[l.id];
  if (c && (c.busy || Date.now() - c.at < 60e3)) return;
  SS_CALLS[l.id] = Object.assign(c || { calls: [] }, { busy: true, at: Date.now() });
  __LIVE.leadCalls(l.id).then((calls) => {
    const before = JSON.stringify(SS_CALLS[l.id].calls);
    SS_CALLS[l.id] = { calls: Array.isArray(calls) ? calls : [], at: Date.now() };
    const changed = ssAuto(l);
    if (changed) save();
    const onCard = location.hash === '#client-' + l.id || location.hash.startsWith('#client-' + l.id + '/');
    if (onCard && (changed || before !== JSON.stringify(SS_CALLS[l.id].calls))) render();
  }, () => { SS_CALLS[l.id] = { calls: (c && c.calls) || [], at: Date.now(), err: 1 }; });
}
// the real last call (replaces the demo's simulated one in the notes panel)
function ssLastCall(l) {
  const c = SS_CALLS[l.id], x = c && c.calls[0];
  if (!x) return c ? 'אין עדיין שיחות מ-Voice Center ללקוח' : 'טוען שיחות מ-Voice Center…';
  return ssHhmm(x.at) + ' · ' + (x.ans ? Math.floor(x.sec / 60) + ':' + String(x.sec % 60).padStart(2, '0') + ' דק׳' : 'לא נענתה' + (x.ring ? ' (צלצל ' + x.ring + ' שנ׳)' : '')) + ' · ' + esc(x.who ? user(x.who).name : 'לא משויך') + (x.dir === 'in' ? ' · שיחה נכנסת' : '');
}
// header: one status button; the list opens on tap
function ssHead(l) {
  const cur = ssCur(l), inf = ssInfo(cur), fb = l.ss && ssFromFb(l) !== cur ? ssInfo(ssFromFb(l))[1] : '';
  const row = (x, i) => `<button type="button" class="ss-o ${x[0] === cur ? 'on' : ''}" style="--c:${x[2]}" data-ccss="${x[0]}" data-id="${l.id}">${i != null ? `<i>${i + 1}</i>` : ''}<span>${x[1]}</span>${x[0] === cur ? '<b>✓</b>' : ''}</button>`;
  return `<details class="cc-dd ss-dd"><summary class="cc-stsel" style="--c:${inf[2]}"><span>סטטוס</span><b>${esc(ssLabel(l, cur))}</b><em aria-hidden="true">▾</em></summary>
   <div class="cc-pop ss-pop">${SS.map((x, i) => !ssVis(x) && x[0] !== cur ? '' : x[0] === 'noans' ? ssNaRow(l, x, i, cur) : x[0] === 'nosign' ? ssNsRow(l, x, i, cur) : row(x, i)).join('')}<div class="ss-sep">סגירה (בחרו סיבה)</div>
    ${SS_CLOSE.map((x) => `<details class="ss-close"><summary class="ss-o ${x[0] === cur ? 'on' : ''}" style="--c:${x[2]}"><span>${x[1]}</span>${x[0] === cur ? '<b>✓</b>' : '<em>▾</em>'}</summary><div class="ss-rs">${SS_REASONS[x[0]].map((r) => `<button type="button" data-ccreason="${x[0]}" data-r="${esc(r)}" data-id="${l.id}">${esc(r)}</button>`).join('')}</div></details>`).join('')}
   </div></details>${fb ? `<small class="ss-fb">ב-Fireberry: ${fb}${ccFbUrl(l) ? ` · <a href="${ccFbUrl(l)}" target="_blank" rel="noopener">פתיחה</a>` : ''}</small>` : ''}`;
}
// "אין מענה" in the list: tap opens the attempt numbers (the plain status stays one tap away for who doesn't know the number)
function ssNaRow(l, x, i, cur) {
  const on = x[0] === cur, n = on ? ssNaCount(l) : 0;
  return `<details class="ss-close ss-na" ${on ? 'open' : ''}><summary class="ss-o ${on ? 'on' : ''}" style="--c:${x[2]}"><i>${i + 1}</i><span>${x[1]}${n ? ' · ' + ssNaTxt(n) : ''}</span>${on ? '<b>✓</b>' : '<em>▾</em>'}</summary><div class="ss-rs"><small>מספר ניסיון:</small>${Array.from({ length: SS_NA_MAX }, (_, k) => k + 1).map((k) => `<button type="button" class="${on && n === k ? 'on' : ''}" data-ccna="${k}" data-id="${l.id}">${k}</button>`).join('')}${on ? '' : `<button type="button" data-ccss="noans" data-id="${l.id}">בלי מספר</button>`}</div></details>`;
}
// "הגיע ולא חתם" in the list: tap opens the reasons (Orel 30/11); the plain status stays one tap away
function ssNsRow(l, x, i, cur) {
  const on = x[0] === cur, w = on ? ssWhy(l) : '';
  return `<details class="ss-close ss-ns" ${on ? 'open' : ''}><summary class="ss-o ${on ? 'on' : ''}" style="--c:${x[2]}"><i>${i + 1}</i><span>${x[1]}${w ? ' · ' + esc(w) : ''}</span>${on ? '<b>✓</b>' : '<em>▾</em>'}</summary><div class="ss-rs"><small>למה לא חתם:</small>${SS_REASONS.nosign.map((r) => `<button type="button" class="${on && w === r ? 'on' : ''}" data-ccreason="nosign" data-r="${esc(r)}" data-id="${l.id}">${esc(r)}</button>`).join('')}${on ? '' : `<button type="button" data-ccss="nosign" data-id="${l.id}">בלי סיבה</button>`}</div></details>`;
}
// "הגיע?" after the meeting time
function ssAsk(l) {
  if (ssCur(l) !== 'booked' || !ssMeetPassed(l)) return '';
  return `<div class="ss-ask"><span>${ic('cal', 16)} הפגישה הייתה ${esc(meetTxt(l))}. <b>הגיע?</b></span><div><button type="button" class="ss-yes" data-ccmeet="yes" data-id="${l.id}">הגיע וחתם: נכנס לליווי</button><button type="button" data-ccmeet="fu" data-id="${l.id}">הגיע ולא חתם</button><button type="button" data-ccmeet="fup" data-id="${l.id}">הגיע, פולואפ</button><button type="button" data-ccmeet="no" data-id="${l.id}">לא הגיע</button><button type="button" data-ccmeet="moved" data-id="${l.id}">נדחתה</button></div></div>`;
}
document.addEventListener('click', (e) => {
  const s = e.target.closest('[data-ccss],[data-ccreason],[data-ccmeet],[data-ccna]');
  if (!s) return;
  const l = S.leads.find((x) => x.id === s.dataset.id);
  if (!l) return;
  const book = () => { calBook = { k: 'meet', who: '', date: '', time: '', title: '', lid: l.id, fixed: true }; render(); scrollTo({ top: 0, behavior: 'smooth' }); };
  if (s.dataset.ccss) {
    const id = s.dataset.ccss;
    if (id === ssCur(l)) { s.closest('details').open = false; return; }
    if (id === 'booked' && !futMeet(l)) { book(); toast('בוחרים מועד ביומן, והסטטוס יתעדכן לבד'); return; }
    ssSet(l, id); save(); render(); toast('סטטוס: ' + ssInfo(id)[1]);
    return;
  }
  if (s.dataset.ccna) {
    const n = +s.dataset.ccna;
    if (ssCur(l) === 'noans' && ssNaCount(l) === n) { s.closest('details.ss-dd').open = false; return; }
    ssSet(l, 'noans', null, null, n); save(); render(); toast('סטטוס: אין מענה · ' + ssNaTxt(n));
    return;
  }
  if (s.dataset.ccreason) { ssSet(l, s.dataset.ccreason, null, s.dataset.r); save(); render(); toast(ssInfo(s.dataset.ccreason)[1] + ': ' + s.dataset.r); return; }
  const m = s.dataset.ccmeet;
  if (m === 'yes') { l.attended = true; ssSet(l, 'support', 'הגיע וחתם, סימן ' + ME.name); save(); render(); toast('מעולה, סומן הגיע וחתם'); }
  if (m === 'fu') { l.attended = true; ssSet(l, 'nosign', 'הגיע לפגישה ולא חתם, סימן ' + ME.name); save(); render(); toast('סומן: הגיע ולא חתם'); }
  if (m === 'fup') { l.attended = true; ssSet(l, 'follow', 'הגיע לפגישה, ממשיך לפולואפ, סימן ' + ME.name); l.next = { d: 2, type: 'call', text: 'פולואפ אחרי פגישה' }; save(); render(); toast('סומן: הגיע, עבר לפולואפ'); }
  if (m === 'no') { ssSet(l, 'resched', 'לא הגיע לפגישה, סימן ' + ME.name); l.next = { d: 0, type: 'call', text: 'לקבוע פגישה מחדש' }; l.noshow = (l.noshow || 0) + 1; save(); render(); toast('נפתחה משימה: לקבוע פגישה מחדש'); }
  if (m === 'moved') { book(); toast('בוחרים מועד חדש ביומן'); }
});
document.addEventListener('click', (e) => { document.querySelectorAll('details.ss-dd[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
