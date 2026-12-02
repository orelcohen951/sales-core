// Public self-booking page (no login): #/book/<token>. Shows only free slots.
import { h, clear, input, field, fmtDay, fmtTime, errMsg, setTZ } from '../ui.js';
import { app, applyBranding } from '../app.js';

export async function bookingPage(root, token) {
  const info = await app.api.bookingInfo(token).catch(() => null);
  if (!info) { clear(root, h('main', { class: 'auth' }, h('div', { class: 'auth-card' }, h('p', null, 'הקישור לא פעיל.')))); return; }
  applyBranding({ colors: info.colors, business_name: info.business });
  setTZ('Asia/Jerusalem');
  let from = new Date().toISOString().slice(0, 10), picked = null;
  const slotsBox = h('div', { class: 'slots' });
  const name = input({ autocomplete: 'name' }), phone = input({ type: 'tel', dir: 'ltr', autocomplete: 'tel' }), email = input({ type: 'email', dir: 'ltr', autocomplete: 'email' });
  const msg = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'book-form', hidden: true, onsubmit: async e => {
    e.preventDefault(); msg.textContent = '';
    try {
      await app.api.book(token, name.value, phone.value, email.value || null, picked);
      clear(card, h('div', { class: 'done' }, h('h2', null, 'נקבע! ✓'), h('p', null, `${fmtDay(picked)} בשעה ${fmtTime(picked)} עם ${info.with}.`)));
    } catch (er) { msg.textContent = errMsg(er); loadSlots(); }
  } }, h('p', { class: 'picked' }), field('שם מלא', name), field('טלפון', phone), field('מייל (לא חובה)', email), msg, h('button', { class: 'btn primary wide' }, 'אישור הפגישה'));

  async function loadSlots() {
    clear(slotsBox, h('p', { class: 'muted' }, 'טוען שעות פנויות…'));
    const rows = await app.api.bookingSlots(token, from, 14);
    const byDay = {};
    rows.forEach(r => (byDay[fmtDay(r.starts_at)] ||= []).push(r.starts_at));
    clear(slotsBox, Object.keys(byDay).length ? Object.entries(byDay).map(([d, list]) => h('div', { class: 'slot-day' }, h('h3', null, d),
      h('div', { class: 'slot-row' }, list.map(s => h('button', { class: 'slot' + (s === picked ? ' on' : ''), type: 'button', onclick: ev => {
        picked = s; form.hidden = false; form.querySelector('.picked').textContent = `נבחר: ${fmtDay(s)} ${fmtTime(s)}`;
        slotsBox.querySelectorAll('.slot').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); name.focus();
      } }, fmtTime(s)))))) : h('p', { class: 'muted' }, 'אין שעות פנויות בשבועיים הקרובים'),
      h('button', { class: 'link', type: 'button', onclick: () => { const d = new Date(from); d.setDate(d.getDate() + 14); from = d.toISOString().slice(0, 10); loadSlots(); } }, 'שבועיים הבאים ←'));
  }
  const card = h('div', { class: 'auth-card book' },
    info.logo_url ? h('img', { src: info.logo_url, alt: '', class: 'logo' }) : null,
    h('h1', null, info.title), h('p', { class: 'muted' }, `${info.business} · עם ${info.with} · ${info.slot_minutes} דקות`), slotsBox, form);
  clear(root, h('main', { class: 'auth' }, card));
  loadSlots();
}
