/* ליד כפול (Orel 2026-11-22: "תעשה במערכת ליד כפול, שהתנאים זה אותו מספר פלאפון. ככה המערכת תזהה").
   Same lead = same mobile number. The number is compared on its last 9 digits after dropping everything that isn't a digit
   and a leading 972, so 050-1234567, 0501234567 and +972 50 123 4567 are the same person.
   1. New lead form: a number that already exists stops the save and shows who has it, with "open the existing card" or "add anyway".
      "Add anyway" saves the lead with a note pointing at the existing one(s).
   2. Client card: a red "ליד כפול" chip, listing the other leads with the same number (click opens them).
   3. (2026-11-23) Clicking the chip compares the cards side by side; managers can merge them (lead-merge.js, 0082).
   Fireberry is never touched. */
const dupPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('972')) d = d.slice(3); return d.length >= 9 ? d.slice(-9) : ''; };
const DUP = { n: -1, map: new Map(), force: false };
function dupIndex() {
  if (DUP.n === S.leads.length) return DUP.map;
  const m = new Map(); S.leads.forEach((l) => { const k = dupPhone(l.phone); if (!k) return; const a = m.get(k); a ? a.push(l) : m.set(k, [l]); });
  DUP.map = m; DUP.n = S.leads.length; return m;
}
const dupOf = (l) => { const k = dupPhone(l && l.phone); return k ? (dupIndex().get(k) || []).filter((x) => x.id !== l.id) : []; };
const dupWho = (x) => `${esc(x.name || 'ללא שם')}${x.rep ? ' · ' + esc(rep(x.rep).name) : ''}`;
function dupChip(l) {
  const D = dupOf(l), mf = typeof lmFromChip === 'function' ? lmFromChip(l) : ''; if (!D.length) return mf;
  return mf + `<span class="chip bad dup-chip" role="button" tabindex="0" data-lead="${esc(l.id)}" title="לחיצה: השוואה עם ${D.length === 1 ? 'הליד הנוסף' : D.length + ' הלידים הנוספים'} עם אותו מספר${typeof mdCan === 'function' && mdCan() ? ' + מיזוג' : ''}">⚠️ ליד כפול${D.length > 1 ? ' ×' + (D.length + 1) : ''}</span>${D.slice(0, 3).map((x) => `<a class="chip dup-link" href="#client-${esc(x.id)}">${dupWho(x)}</a>`).join('')}${D.length > 3 ? `<span class="chip">ועוד ${D.length - 3}</span>` : ''}`;
}
// the new lead form: checked before the demo's own submit handler runs (capture phase on the form's parent)
document.getElementById('modal').addEventListener('submit', (e) => {
  if (!e.target || e.target.id !== 'leadForm') return;
  const box = document.getElementById('dupWarn'); if (box) box.remove();
  if (DUP.force) { DUP.force = false; return; }
  const k = dupPhone(document.getElementById('f-phone').value), D = k ? dupIndex().get(k) || [] : [];
  if (!D.length) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const w = document.createElement('div'); w.id = 'dupWarn'; w.className = 'dup-warn full'; w.setAttribute('role', 'alert');
  w.innerHTML = `<b>⚠️ ליד כפול: המספר הזה כבר קיים במערכת</b>${D.slice(0, 4).map((x) => `<div class="dup-row"><span>${dupWho(x)}</span><a class="btn sm glass" href="#client-${esc(x.id)}" data-dupopen="1">פתיחת הכרטיס הקיים</a></div>`).join('')}${D.length > 4 ? `<div class="dup-row">ועוד ${D.length - 4}</div>` : ''}<div class="dup-row"><button type="button" class="btn sm" data-dupadd="1">להוסיף בכל זאת</button></div>`;
  e.target.querySelector('.acts').before(w);
}, true);
document.getElementById('modal').addEventListener('click', (e) => {
  if (e.target.closest('[data-dupopen]')) { const f = document.getElementById('leadForm'); f.reset(); const b = document.getElementById('dupWarn'); if (b) b.remove(); closeModal(); return; }
  if (!e.target.closest('[data-dupadd]')) return;
  const ph = document.getElementById('f-phone').value, D = dupIndex().get(dupPhone(ph)) || [];
  DUP.force = true; DUP.pending = { phone: dupPhone(ph), ids: D.map((x) => x.id), names: D.map((x) => x.name) };
  document.getElementById('leadForm').requestSubmit();
});
// after "add anyway": the new lead gets a note naming the existing lead(s)
document.getElementById('modal').addEventListener('submit', () => { const P = DUP.pending; if (!P) return; DUP.pending = null;
  setTimeout(() => { const l = S.leads.find((x) => dupPhone(x.phone) === P.phone && !P.ids.includes(x.id)); if (!l) return;
    l.notes = l.notes || []; l.notes.push({ t: nowTxt(), x: `ליד כפול: אותו מספר טלפון כמו ${P.names.join(', ')}`, ch: 'sys' }); save(); }, 0); });
document.getElementById('cancelLead').addEventListener('click', () => { const b = document.getElementById('dupWarn'); if (b) b.remove(); });
