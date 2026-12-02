// WhatsApp tab in the client card (Orel 2026-11-17/18). Messages come from Bulldog (0029, wa-bulldog Edge Function),
// matched to the client by phone, from every connected line (shared company number + each person's own number).
// "שליחה" sends through Bulldog (Edge Function wa-send, 0032) from the company number; "פתיחה בווטסאפ" stays as a fallback.
SOURCES.push({ id: 'wa', name: 'וואטסאפ', c: '#1fa855' });
CTABS.splice(2, 0, ['wa', 'ווטסאפ']);
const WA = {};
function waLoad(l) {
  const c = WA[l.id];
  if (c && (c.busy || Date.now() - c.at < 2500)) return;
  WA[l.id] = Object.assign(c || { msgs: null }, { busy: true, at: Date.now() });
  __LIVE.leadWa(l.id).then((m) => {
    const before = JSON.stringify(WA[l.id].msgs);
    WA[l.id] = { msgs: Array.isArray(m) ? m : [], at: Date.now() };
    if (cTab === 'wa' && location.hash.startsWith('#client-' + l.id) && before !== JSON.stringify(WA[l.id].msgs)) render();
  }, () => { WA[l.id] = { msgs: (c && c.msgs) || [], at: Date.now(), err: 1 }; if (cTab === 'wa') render(); });
}
function waIntl(p) { const d = String(p || '').replace(/[^0-9]/g, '').replace(/^(00)?972/, '').replace(/^0+/, ''); return d ? '972' + d : ''; }
function waDay(iso) { const d = new Date(iso), t = new Date(); const k = (x) => x.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  return k(d) === k(t) ? 'היום' : d.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'numeric' }); }
function waTime(iso) { return new Date(iso).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }); }
const WA_KIND = { image: '🖼️ תמונה', document: '📄 מסמך', audio: '🎤 הקלטה', video: '🎬 וידאו', sticker: 'מדבקה', location: '📍 מיקום', other: 'קובץ' };
function waTab(l) {
  waLoad(l);
  const c = WA[l.id], M = (c && c.msgs) || null, ph = waIntl(l.phone);
  let day = '', rows = '';
  if (M) for (const m of M) {
    const d = waDay(m.at);
    if (d !== day) { day = d; rows += `<div class="wa-day">${esc(d)}</div>`; }
    const who = m.dir === 'out' ? (m.agent || 'My Side') : '';   // Orel 2026-11-18: name only, no number; automatic/unnamed = My Side
    const media = m.kind && m.kind !== 'text' ? `<div class="wa-media">${m.media ? `<a href="${esc(m.media)}" target="_blank" rel="noopener noreferrer">${WA_KIND[m.kind] || 'קובץ'}</a>` : (WA_KIND[m.kind] || 'קובץ')}</div>` : '';
    rows += `<div class="wa-m ${m.dir}">${who ? `<div class="wa-who">${esc(who)}</div>` : ''}${media}${m.body ? `<div class="wa-b">${esc(m.body)}</div>` : ''}<div class="wa-t">${waTime(m.at)}${m.dir === 'out' ? (m.status === 'read' ? ' <i class="rd">✓✓</i>' : m.status === 'delivered' ? ' ✓✓' : ' ✓') : ''}</div></div>`;
  }
  const lastIn = M && M.filter((m) => m.dir === 'in').pop(), open = lastIn && Date.now() - new Date(lastIn.at) < 24 * 3600e3;
  // we already wrote after the client's last message (e.g. the opener) in the last 24h: wait for the answer, don't offer it again
  const lastOut = M && M.filter((m) => m.dir === 'out').pop(), waiting = !open && lastOut && (!lastIn || new Date(lastOut.at) > new Date(lastIn.at)) && Date.now() - new Date(lastOut.at) < 24 * 3600e3;
  const dup = l.waDupOf ? `<div class="wa-dup">הלקוח הזה נכנס גם מ-Fireberry. <a href="#client-${esc(l.waDupOf)}">לכרטיס מ-Fireberry</a></div>` : '';
  return `<div class="card wa-card">${dup}
   <div class="wa-bar"><div><b>${esc(l.name)}</b> · ${esc(l.phone || 'אין טלפון')}</div>${M && M.length ? `<span class="wa-win ${open ? 'on' : ''}">${open ? '● הלקוח כתב ב-24 השעות האחרונות' : 'הלקוח לא כתב ב-24 השעות האחרונות'}</span>` : ''}</div>
   <div class="wa-msgs" id="waMsgs">${!M ? '<div class="wa-empty">טוען הודעות…</div>' : M.length ? rows : `<div class="wa-empty">${c && c.err ? 'לא הצלחנו לטעון את ההודעות. נסו שוב בעוד רגע.' : 'אין עדיין הודעות ווטסאפ עם הלקוח במספרים שמחוברים ל-Bulldog.'}</div>`}</div>
   ${ph && M && !open ? `<div class="wa-open"><div><b>הלקוח לא כתב ב-24 השעות האחרונות</b>, ולכן ווטסאפ לא מעביר הודעה חופשית. שלחו קודם הודעת פתיחה קצרה (מאושרת ע"י מטא). ברגע שהלקוח עונה, אפשר לכתוב רגיל.</div>
    <div class="wa-open-prev">היי ${esc(waFirst(l.name) || 'שם הלקוח')}, כאן ${esc(waFirst((typeof __LIVE !== 'undefined' && __LIVE && __LIVE.profile && __LIVE.profile.full_name) || '') || 'השם שלך')} מ-My Side 👋<br>רציתי לדבר איתך לגבי ההשקעה בנדל"ן.<br>נוח לך עכשיו, או שעדיף בזמן אחר?</div>
    ${waiting ? `<div class="wa-open-wait">✓ כבר נשלחה ללקוח הודעה. מחכים שיענה, ואז אפשר לכתוב רגיל. <button class="btn" id="waOpen" data-id="${esc(l.id)}">לשלוח הודעת פתיחה שוב</button></div>` : `<div class="wa-open-btns"><button class="btn pri wa-send" id="waOpen" data-id="${esc(l.id)}">פתיחת שיחה</button><button class="btn" id="waHi" data-id="${esc(l.id)}" data-hi="1">שליחת "היי, מה שלומך?"</button></div>`}</div>` : ''}
   ${typeof lagBox === 'function' ? lagBox(l) : ''}
   <div class="wa-compose"><textarea id="waTxt" data-ph="${ph}" rows="2" placeholder="כתוב הודעה ל${esc(l.name)}…"></textarea>
    <div class="wa-btns">${ph ? `<button class="btn pri wa-send" id="waSend" data-id="${esc(l.id)}">שליחה</button><a class="btn wa-go" id="waGo" href="https://wa.me/${ph}" target="_blank" rel="noopener noreferrer">פתיחה בווטסאפ</a>` : ''}</div></div>
   <small class="wa-note" id="waNote">${ph ? 'ההודעה נשלחת מהמספר של החברה בבולדוג, עם השם שלך. Ctrl+Enter לשליחה.' : 'אין טלפון ללקוח, אי אפשר לשלוח.'}</small>
  </div>`;
}
document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'waTxt') { const a = document.getElementById('waGo'); if (a) a.href = 'https://wa.me/' + e.target.dataset.ph + (e.target.value.trim() ? '?text=' + encodeURIComponent(e.target.value) : ''); }
});
// keep the newest message in view, and refresh every few seconds while the tab is open (Orel: instant)
new MutationObserver(() => { const b = document.getElementById('waMsgs'); if (b && !b.dataset.s) { b.dataset.s = 1; b.scrollTop = b.scrollHeight; } }).observe(document.body, { childList: true, subtree: true });
setInterval(() => { if (cTab === 'wa' && !document.hidden) { const id = (location.hash.match(/^#client-([^/]+)/) || [])[1]; const l = id && S.leads.find((x) => x.id === id); if (l) waLoad(l); } }, 3e3);
// send from the dashboard (Orel 2026-11-18)
const WA_ERR = { rate_limited: 'יותר מדי הודעות בדקה האחרונה. נסו שוב בעוד רגע.', no_phone: 'אין טלפון תקין ללקוח.', not_on_whatsapp: 'למספר הזה אין ווטסאפ.',
  window_closed: 'הלקוח לא כתב ב-24 השעות האחרונות, אז ווטסאפ לא מעביר הודעה חופשית. לחצו "פתיחת שיחה".',
  tpl_pending: 'ההודעה הזו עוד ממתינה לאישור של מטא. נסו שוב מאוחר יותר.',
  forbidden: 'אין לך הרשאה לשלוח ללקוח הזה.', not_configured: 'השליחה עדיין לא הופעלה בשרת.', bulldog_auth: 'בולדוג דחה את החיבור. צריך לבדוק את המפתח.', too_long: 'ההודעה ארוכה מדי.' };
async function waDoSend() {
  try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (_) { /* no notifications */ }
  const t = document.getElementById('waTxt'), b = document.getElementById('waSend'), n = document.getElementById('waNote');
  if (!t || !b || b.disabled) return;
  const text = t.value.trim(); if (!text) { t.focus(); return; }
  const id = b.dataset.id; b.disabled = true; b.textContent = 'שולח…';
  try {
    await __LIVE.waSend(id, text);
    t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true }));
    if (WA[id]) WA[id].at = 0;
    const l = S.leads.find((x) => x.id === id); if (l) waLoad(l);
    if (n) n.textContent = 'נשלח ✓';
  } catch (e) {
    if (n) n.textContent = WA_ERR[e && e.message] || 'השליחה נכשלה. נסו שוב, או השתמשו ב"פתיחה בווטסאפ".';
  } finally { b.disabled = false; b.textContent = 'שליחה'; }
}
document.addEventListener('click', (e) => { if (e.target && e.target.id === 'waSend') waDoSend(); });
// "פתיחת שיחה" (Orel 2026-11-23): the Meta-approved opener template, so the client can answer and the 24h window opens
function waFirst(n) { const s = String(n || '').trim(); return /^משפחת /.test(s) ? s : s.split(/\s+/)[0] || ''; }
async function waDoOpen(b) {
  const hi = b.dataset.hi === '1', label = b.textContent;
  const n = document.getElementById('waNote');
  if (b.disabled) return;
  b.disabled = true; b.textContent = 'שולח…';
  try {
    await __LIVE.waSend(b.dataset.id, '', hi ? 'hi' : true);
    const id = b.dataset.id; if (WA[id]) WA[id].at = 0;
    const l = S.leads.find((x) => x.id === id); if (l) waLoad(l);
    if (n) n.textContent = 'הודעת הפתיחה נשלחה ✓ כשהלקוח יענה, אפשר לכתוב רגיל.';
    b.textContent = 'נשלח ✓';
  } catch (e) {
    if (n) n.textContent = WA_ERR[e && e.message] || 'השליחה נכשלה. נסו שוב, או השתמשו ב"פתיחה בווטסאפ".';
    b.disabled = false; b.textContent = label;
  }
}
document.addEventListener('click', (e) => { if (e.target && (e.target.id === 'waOpen' || e.target.id === 'waHi')) waDoOpen(e.target); });
document.addEventListener('keydown', (e) => { if (e.target && e.target.id === 'waTxt' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); waDoSend(); } });
// alert the person who wrote to the client the moment the client answers (Orel 2026-11-18; 0033 wa_my_alerts)
(function () {
  const KEY = 'myside-wa-since';
  let since = null, busy = false;
  function load() { try { const v = localStorage.getItem(KEY); return v && Date.now() - new Date(v) < 864e5 ? v : null; } catch (_) { return null; } }
  function keep(v) { since = v; try { localStorage.setItem(KEY, v); } catch (_) { /* private mode */ } }
  async function tick() {
    if (busy || !ME || typeof __LIVE === 'undefined' || !__LIVE.waAlerts) return;
    busy = true;
    try {
      if (!since) since = load() || new Date(Date.now() - 60e3).toISOString();
      const r = await __LIVE.waAlerts(since), items = (r && r.items) || [];
      for (const m of items) {
        S.notifs = S.notifs || [];
        if (S.notifs.some((x) => x.waid === m.id)) continue;
        const what = m.body || (WA_KIND[m.kind] || 'הודעה');
        // 0037: every incoming message, with why I hear about it (reply to me / my lead / manager) and whether it opened a new lead
        const head = m.isNew ? `🆕 ליד חדש מווטסאפ: ${m.name}` : m.why === 'reply' || !m.why ? `${m.name} ענה לך בווטסאפ` : `הודעת ווטסאפ מ${m.name}`;
        const text = `${m.isNew ? '' : '💬 '}${head}: ${what}`;
        if (typeof nfOn === 'function' && !nfOn('wa')) continue;   // 0138: turned off in ההתראות שלי
        S.notifs.unshift({ id: newId(), to: ME.id, text, lead: m.lead || '', tab: 'wa', at: nowTxt(), read: false, waid: m.id });
        toast(text);
        try {
          if (window.Notification && Notification.permission === 'granted') {
            const n = new Notification(head, { body: what, tag: 'wa-' + m.id, lang: 'he', dir: 'rtl' });
            n.onclick = () => { window.focus(); if (m.lead) location.hash = 'client-' + m.lead; n.close(); };
          }
        } catch (_) { /* notifications blocked */ }
        if (m.lead && WA[m.lead]) WA[m.lead].at = 0;
      }
      if (items.length) { save(); if (typeof bellDot === 'function') bellDot(); }
      // a new WhatsApp lead: bring it in now (the "לידים חדשים" screen and the lists show it without waiting for the minute poll)
      if (items.some((m) => m.lead && !S.leads.some((l) => l.id === m.lead)) && typeof nlFetch === 'function') nlFetch();
      keep(items.length ? items[items.length - 1].ts : (r && r.now) || since);
    } catch (_) { /* try again next tick */ } finally { busy = false; }
  }
  setInterval(() => { if (!document.hidden) tick(); }, 5e3);
  setInterval(() => { if (document.hidden) tick(); }, 20e3);
})();
