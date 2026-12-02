// ---- live: "תצוגה" (Orel 2026-11-20, for 10/10 comfort). One header button opens a small panel with three personal
// choices, remembered on this device only: color mode (יום / ערב / אוטומטי לפי השעה), density (נוח / דחוס) and text size
// (רגיל / גדול). Applied as data-ui-* attributes on <html>; the look itself is in comfort.css.
// Evening mode: the app has hundreds of hand-written light colors across many screens, so instead of re-coloring each
// screen by hand, every stylesheet is read once and an evening copy of its color rules is generated (light surfaces ->
// deep sea, dark text -> soft light text, dark tints -> light tints). Brand/mid colors stay. New <style> tags added later
// by other modules are converted too. Nothing changes for day mode: the generated rules only match html[data-ui-theme=night].
(function () {
  const KEY = 'myside-ui';
  const H = document.documentElement;
  const DEF = { theme: 'day', density: 'comfy', text: 'normal' };
  const get = () => { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) { return Object.assign({}, DEF); } };
  const put = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (_) {} };
  const nightHour = () => { const h = new Date().getHours(); return h >= 18 || h < 7; };

  // ---------------------------------------------------------------- color mapping
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function parse(s) {
    s = s.trim().toLowerCase();
    if (s === 'white') return [255, 255, 255, 1];
    if (s === 'black') return [0, 0, 0, 1];
    let m = s.match(/^#([0-9a-f]{3,8})$/);
    if (m) { let h = m[1]; if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1]; }
    m = s.match(/^rgba?\(([^)]+)\)$/);
    if (m) { const q = m[1].split(/[\s,/]+/).filter(Boolean), p = q.slice(0, 3).map(parseFloat);
      if (p.length < 3 || p.some(isNaN)) return null;
      const a = q[3] == null ? 1 : q[3].endsWith('%') ? parseFloat(q[3]) / 100 : parseFloat(q[3]); return [p[0], p[1], p[2], isNaN(a) ? 1 : a]; }
    return null;
  }
  function hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
    return [h, s, l]; }
  function rgb(h, s, l) { if (!s) return [l, l, l].map((x) => Math.round(x * 255));
    const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((x) => Math.round(x * 255)); }
  const SEA_H = 192 / 360;
  const out = (c, a) => a >= 1 ? `rgb(${c.join(',')})` : `rgba(${c.join(',')},${+a.toFixed(3)})`;
  // surfaces: light -> deep sea (keeps a hint of the original hue), dark tint -> light tint, selected dark -> lifted sea
  function bg(s) { const c = parse(s); if (!c) return s; const [r, g, b, a] = c; if (a === 0) return s; let [h, sa, l] = hsl(r, g, b);
    if (l >= .55) { if (a < .5) return out([255, 255, 255], clamp(a * .09, .02, .06));
      const hh = sa < .25 ? SEA_H : h, ss = sa < .25 ? .28 : clamp(sa * .45, .15, .4), ll = clamp(.105 + (1 - l) * .55, .105, .3);
      return out(rgb(hh, ss, ll), a < .85 ? clamp(a + .1, 0, 1) : a); }
    if (l < .3) { if (a < .5) return out([226, 240, 243], clamp(a * 1.25, .04, .4));
      return out(rgb(sa < .1 ? SEA_H : h, clamp(sa, .25, .45), .3), a); }
    return out(rgb(h, clamp(sa * .85, 0, 1), clamp(l * .92, 0, 1)), a); }
  // text: dark -> soft light (never pure white), light text stays
  function fg(s) { const c = parse(s); if (!c) return s; const [r, g, b, a] = c; const [h, sa, l] = hsl(r, g, b);
    if (l >= .62) return s;
    return out(rgb(h, clamp(sa, 0, .5), clamp(.9 - l * .36, .7, .9)), a < 1 ? clamp(a + .15, 0, 1) : a); }
  function line(s) { const c = parse(s); if (!c) return s; const [r, g, b, a] = c; const [h, sa, l] = hsl(r, g, b);
    if (l >= .6) return out([255, 255, 255], a < .5 ? clamp(a * .25, .05, .12) : .13);
    if (l < .3) return out([226, 240, 243], clamp(a * 1.3, .1, .3));
    return s; }
  const COL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b|\bblack\b/g;
  const swap = (v, fn) => v.replace(COL, (m) => fn(m));
  const PROPS = [['background-color', bg], ['background-image', bg], ['color', fg], ['fill', fg], ['stroke', line],
    ['border-top-color', line], ['border-right-color', line], ['border-bottom-color', line], ['border-left-color', line],
    ['outline-color', line], ['caret-color', fg], ['text-decoration-color', fg], ['-webkit-text-fill-color', fg]];
  const PRE = 'html[data-ui-theme=night]';
  function scope(sel) { // naive top-level comma split (parentheses aware)
    const parts = []; let d = 0, cur = '';
    for (const ch of sel) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { parts.push(cur); cur = ''; } else cur += ch; }
    parts.push(cur);
    return parts.map((p) => { p = p.trim(); if (!p) return '';
      if (/^(:root|html)\b/.test(p)) return p.replace(/^(:root|html)/, PRE);
      return PRE + ' ' + p; }).filter(Boolean).join(',');
  }
  // a shorthand written with var() (e.g. background:var(--btn)) has empty longhands in the CSSOM: copy the shorthand itself
  const SHORT = [['background', bg, ['background-color', 'background-image']], ['border', line, ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color']],
    ['border-color', line, ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color']], ['border-top', line, ['border-top-color']], ['border-right', line, ['border-right-color']],
    ['border-bottom', line, ['border-bottom-color']], ['border-left', line, ['border-left-color']], ['border-inline-start', line, []], ['border-inline-end', line, []], ['border-block-start', line, []], ['border-block-end', line, []], ['outline', line, ['outline-color']]];
  function varOf(v) { const i = v.indexOf('var('); let d = 0, j = i; for (; j < v.length; j++) { if (v[j] === '(') d++; else if (v[j] === ')' && !--d) break; } return v.slice(i, j + 1); }
  function convRule(r) {
    const st = r.style; let body = ''; const skip = new Set();
    for (const [p, fn, longs] of SHORT) { const v = st.getPropertyValue(p); if (!v || !/var\(/.test(v)) continue;
      const imp = st.getPropertyPriority(p) ? '!important' : '';
      // copy only the color part: copying the whole shorthand would also re-set widths/positions with the higher specificity
      if (p === 'background') { body += /gradient\(/.test(v) ? `background-image:${swap(v.match(/[a-z-]*gradient\(.*\)/)[0], fn)}${imp};` : `background-color:${varOf(v)}${imp};`; }
      else { const c = varOf(v); const side = p.replace(/^border-?|^outline/, ''); const tgt = p === 'outline' ? 'outline-color' : side && side !== 'color' ? `border-${side}-color` : 'border-color'; body += `${tgt}:${c}${imp};`; }
      longs.forEach((x) => skip.add(x)); }
    for (const [p, fn] of PROPS) { if (skip.has(p)) continue; const v = st.getPropertyValue(p); if (!v) continue;
      if (/^(inherit|initial|unset|currentcolor|transparent|none)$/i.test(v.trim())) { if (p !== 'background-image') body += `${p}:${v}${st.getPropertyPriority(p) ? '!important' : ''};`; continue; }
      if (p === 'background-image' && !/gradient/.test(v)) continue;
      const nv = /var\(/.test(v) && !COL.test(v) ? v : swap(v, fn); COL.lastIndex = 0;
      body += `${p}:${nv}${st.getPropertyPriority(p) ? '!important' : ''};`; }
    return body ? `${scope(r.selectorText)}{${body}}` : '';
  }
  function convList(rules) { let o = '';
    for (const r of rules) {
      if (r.type === 1) { if (r.selectorText && !/data-ui-theme/.test(r.selectorText)) o += convRule(r); }
      else if (r.type === 4) { const inner = convList(r.cssRules); if (inner) o += `@media ${r.conditionText || r.media.mediaText}{${inner}}`; }
      else if (r.cssRules && r.cssRules.length && r.type !== 7) { const inner = convList(r.cssRules); if (inner && r.conditionText) o += `@supports ${r.conditionText}{${inner}}`; }
    } return o; }
  const done = new WeakSet(); let night = null;
  function build() {
    if (!night) { night = document.createElement('style'); night.id = 'uiNight'; night.dataset.ui = 'night'; document.head.appendChild(night); }
    let css = '';
    for (const sh of [...document.styleSheets]) { const n = sh.ownerNode; if (!n || n === night || done.has(n) || n.dataset.ui === 'night') continue;
      let rules; try { rules = sh.cssRules; } catch (_) { continue; } done.add(n); css += convList(rules); }
    if (css) night.textContent += css;
  }
  // other modules add <style> tags at run time: convert those too (only while evening mode is in use)
  new MutationObserver((ms) => { if (H.dataset.uiTheme !== 'night') return;
    if (ms.some((m) => [...m.addedNodes].some((x) => x.nodeName === 'STYLE' && x !== night))) build(); })
    .observe(document.documentElement, { childList: true, subtree: true });

  // ---------------------------------------------------------------- apply + panel
  let autoT = 0;
  function apply() {
    const o = get(), th = o.theme === 'auto' ? (nightHour() ? 'night' : 'day') : o.theme;
    if (th === 'night') build();
    H.dataset.uiTheme = th; H.dataset.uiDensity = o.density; H.dataset.uiText = o.text;
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = th === 'night' ? '#0b1a1f' : '#0a3d50';
    clearInterval(autoT); if (o.theme === 'auto') autoT = setInterval(apply, 5 * 60 * 1000);
    paint();
  }
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const GROUPS = [
    ['theme', 'מצב צבעים', [['day', 'יום', 'בהיר ושקט'], ['night', 'ערב', 'כהה ורך לשעות מאוחרות'], ['auto', 'אוטומטי', 'ערב מ-18:00 עד 07:00']]],
    ['density', 'צפיפות', [['comfy', 'נוח', 'מרווח, קל לסריקה'], ['compact', 'דחוס', 'יותר שורות במסך']]],
    ['text', 'גודל טקסט', [['normal', 'רגיל', ''], ['large', 'גדול', 'קל יותר לקריאה']]],
  ];
  function panel() {
    const o = get();
    return `<div class="uip-h"><b>תצוגה</b><button type="button" class="uip-x" data-uix="close" aria-label="סגירה">×</button></div>`
      + GROUPS.map(([k, t, opts]) => `<div class="uip-g" role="radiogroup" aria-label="${t}"><small>${t}</small><div class="uip-o">`
        + opts.map(([v, n, d]) => `<button type="button" role="radio" aria-checked="${o[k] === v}" class="${o[k] === v ? 'on' : ''}" data-uik="${k}" data-uiv="${v}"><b>${n}</b>${d ? `<span>${d}</span>` : ''}</button>`).join('')
        + '</div></div>').join('')
      + '<p class="uip-f">נשמר רק במכשיר הזה. כל אחד בצוות בוחר לעצמו.</p>';
  }
  function paint() {
    const b = document.getElementById('uiBtn'); if (b) { b.innerHTML = H.dataset.uiTheme === 'night' ? MOON : ICON; }
    const p = document.getElementById('uiPop'); if (p && !p.hidden) p.innerHTML = panel();
  }
  function ensure() {
    let p = document.getElementById('uiPop');
    if (!p) { p = document.createElement('div'); p.id = 'uiPop'; p.className = 'ui-pop'; p.hidden = true; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'הגדרות תצוגה'); document.body.appendChild(p); }
    return p;
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('#uiBtn,[data-uik],[data-uix],#uiPop');
    const p = ensure();
    if (!t) { if (!p.hidden) { p.hidden = true; const b = document.getElementById('uiBtn'); if (b) b.setAttribute('aria-expanded', 'false'); } return; }
    if (t.id === 'uiBtn') { p.hidden = !p.hidden; t.setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) { p.innerHTML = panel(); const f = p.querySelector('.on'); if (f) f.focus(); } return; }
    if (t.dataset.uix) { p.hidden = true; return; }
    if (t.dataset.uik) { const o = get(); o[t.dataset.uik] = t.dataset.uiv; put(o); apply(); const f = p.querySelector(`[data-uik="${t.dataset.uik}"].on`); if (f) f.focus(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const p = document.getElementById('uiPop'); if (p && !p.hidden) { p.hidden = true; const b = document.getElementById('uiBtn'); if (b) b.focus(); } } });
  apply();
})();
