// Tiny DOM helpers. All text goes through textContent, so user data is never parsed as HTML.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const clear = (el, ...children) => { el.replaceChildren(); append(el, children); return el; };

export function toast(msg, kind = 'ok') {
  const box = document.getElementById('toasts') || document.body.appendChild(h('div', { id: 'toasts' }));
  const t = h('div', { class: `toast ${kind}`, role: kind === 'err' ? 'alert' : 'status' }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), kind === 'err' ? 6000 : 2800);
  setTimeout(() => t.remove(), kind === 'err' ? 6600 : 3400);
}
export const errMsg = e => (e && (e.message || e.error_description || e.error)) || String(e);
export async function guard(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(errMsg(e), 'err'); throw e; }
}

export function modal(title, body, actions = []) {
  return new Promise(resolve => {
    const close = v => { back.remove(); document.removeEventListener('keydown', esc); resolve(v); };
    const esc = e => { if (e.key === 'Escape') close(null); };
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'icon', 'aria-label': 'סגור', onclick: () => close(null) }, '✕')),
      h('div', { class: 'modal-body' }, body),
      actions.length ? h('div', { class: 'modal-foot' }, actions.map(a =>
        h('button', { class: a.primary ? 'btn primary' : a.danger ? 'btn danger' : 'btn', onclick: async () => {
          if (!a.run) return close(a.value ?? null);
          try { const v = await a.run(); if (v !== false) close(v ?? true); } catch (e) { toast(errMsg(e), 'err'); }
        } }, a.label))) : null);
    const back = h('div', { class: 'modal-back', onclick: e => { if (e.target === back) close(null); } }, box);
    document.body.append(back);
    document.addEventListener('keydown', esc);
    setTimeout(() => (box.querySelector('input,select,textarea') || box.querySelector('button.primary'))?.focus(), 30);
  });
}
export const confirmBox = (title, text, label = 'אישור', danger = false) =>
  modal(title, h('p', null, text), [{ label: 'ביטול' }, { label, primary: !danger, danger, value: true }]);

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
}
export const input = (attrs) => h('input', { type: 'text', ...attrs });
export function select(options, value, attrs = {}) {
  return h('select', attrs, options.map(o => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: v, selected: String(v) === String(value ?? '') }, l);
  }));
}

export function chip(label, color) {
  return h('span', { class: 'chip', style: { '--c': color || '#8899AA' } }, label);
}

// Dates in the business time zone
let TZ = 'Asia/Jerusalem';
export const setTZ = tz => { TZ = tz || TZ; };
export const getTZ = () => TZ;
export const fmtDate = d => d ? new Date(d).toLocaleDateString('he-IL', { timeZone: TZ, day: 'numeric', month: 'numeric', year: '2-digit' }) : '';
export const fmtTime = d => d ? new Date(d).toLocaleTimeString('he-IL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '';
export const fmtDT = d => d ? `${fmtDate(d)} ${fmtTime(d)}` : '';
export const fmtDay = d => new Date(d).toLocaleDateString('he-IL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric' });
export function fmtMoney(n, cur = 'ILS') {
  return new Intl.NumberFormat('he-IL', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n || 0);
}
// "YYYY-MM-DDTHH:mm" in TZ  <->  Date
export function toLocalInput(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function fromLocalInput(s) {
  // interpret s as wall time in TZ
  const guess = new Date(s + 'Z');
  const off = new Date(toLocalInput(guess) + 'Z') - guess;
  return new Date(guess - off);
}
export const monthKey = (d = new Date()) => toLocalInput(d).slice(0, 7);
export const timeAgo = d => {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'עכשיו'; if (m < 60) return `לפני ${m} דק׳`;
  const hr = Math.round(m / 60); if (hr < 24) return `לפני ${hr} שע׳`;
  const dd = Math.round(hr / 24); return dd < 30 ? `לפני ${dd} ימים` : fmtDate(d);
};
export const slugKey = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
