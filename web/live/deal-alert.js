// Closed deals for invoicing (Orel 2026-11-19, team meeting item 2; 0043). Every support deal that closes (and every
// apartment contract) lands here with name, ID number and amount, and as a phone push to Orel + Tohar (push_config.deal_to).
// The list sits in the bell (🔔) popup, right under the phone switch, and stays until someone presses "הופקה חשבונית".
// Only the people in deal_to (and admins) get it from the server; for everyone else the box is never drawn.
const DEALS = { st: null, busy: false, msg: '' };
function dealLoad() {
  if (typeof __LIVE === 'undefined' || !__LIVE.dealList) return Promise.resolve();
  return __LIVE.dealList().then((r) => { DEALS.st = r; }, () => { DEALS.st = null; });
}
function dealMoney(n) { const v = Number(n || 0); return v.toLocaleString('he-IL', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
function dealWhen(t) { try { return new Date(t).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } }
function dealHtml() {
  const st = DEALS.st; if (!st || !st.allowed) return '';
  const items = st.items || [], open = items.filter((x) => !x.done), done = items.filter((x) => x.done);
  const row = (x) => `<div class="deal-i${x.done ? ' done' : ''}">
    <button type="button" class="deal-n" data-client="${esc(x.lead)}" data-tab="overview"><b>${esc(x.name)}</b><small>${x.kind === 'agr' ? 'הסכם ליווי' : 'חוזה דירה'} · ${esc(dealWhen(x.at))}${x.rep ? ' · ' + esc(x.rep) : ''}</small></button>
    <div class="deal-f"><span>ת.ז: <b>${x.idn ? esc(x.idn) : '<em>חסרה בכרטיס</em>'}</b></span><span>${dealMoney(x.amount)} ₪ + מע"מ = <b>${dealMoney(x.total)} ₪</b></span></div>
    ${x.done ? `<small>${x.how === 'cancelled' ? 'בוטל' : 'הופקה חשבונית ✓'} <button type="button" class="linkb" data-deal="open" data-id="${x.id}">החזרה</button></small>`
      : `<div class="push-b"><button type="button" class="btn pri" data-deal="invoiced" data-id="${x.id}">הופקה חשבונית ✓</button><button type="button" class="btn" data-deal="cancelled" data-id="${x.id}">לא עסקה</button></div>`}
  </div>`;
  return `<div class="deal-box"><div class="push-l">🧾 עסקאות לחשבונית${open.length ? ` <span class="deal-c">${open.length}</span>` : ''}</div>
    ${open.map(row).join('') || '<small>אין עסקאות שמחכות לחשבונית ✓</small>'}${done.slice(0, 5).map(row).join('')}
    ${DEALS.msg ? `<small>${esc(DEALS.msg)}</small>` : ''}</div>`;
}
function dealBox(pop) {
  if (!pop) return;
  const draw = () => {
    const old = pop.querySelector('.deal-box'); if (old) old.remove();
    const html = dealHtml(); if (!html) return;
    const after = pop.querySelector('.push-box') || pop.querySelector('.np-h'); if (after) after.insertAdjacentHTML('afterend', html);
  };
  draw();
  if (!pop.hidden) dealLoad().then(draw);
}
function dealDraw() { const pop = document.getElementById('notifPop'); if (pop && !pop.hidden) dealBox(pop); }
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-deal]'); if (!b) return;
  e.stopPropagation();
  if (DEALS.busy) return;
  DEALS.busy = true; DEALS.msg = 'שומר…'; dealDraw();
  __LIVE.dealMark(Number(b.dataset.id), b.dataset.deal)
    .then(() => { DEALS.msg = ''; }, (x) => { DEALS.msg = 'לא נשמר: ' + String((x && x.message) || x).slice(0, 80); })
    .finally(() => { DEALS.busy = false; dealDraw(); });
}, true);
