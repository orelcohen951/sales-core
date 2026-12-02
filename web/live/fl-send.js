// ---- live: personal "אופניים, רכב, מטוס" PDF for the client (Orel 2026-12-01: "ותן להם אופציה לשלוח pdf של האופניים רכב מטוס
// בצורה אישית ללקוח"). The agent opens it from the client's goals card (flGoals) or the flight screen: a one-page A4 summary
// with the client's own numbers is drawn on a canvas (no library: the CSP allows no CDN), wrapped in a small PDF, previewed,
// and then downloaded and/or sent by the Edge Function fl-pdf (official Bulldog line + email, test mode = Orel only, 0194).
// Appended inside the demo scope by build-live.mjs (var/function only). Names start with fsd to stay clear of the demo's.
var FSD = null;   // { id, url, blob, mode, hasEmail, hasPhone, busy, msg }
function fsdOk() { return typeof __LIVE !== 'undefined' && !!__LIVE.flPdf; }
function fsdBtn(l) { return l && l.flight && flReady(flNorm(l)) ? `<button type="button" class="btn sm brand" data-fsdopen="${esc(l.id)}">${ic('doc', 14)}PDF אישי ללקוח</button>` : ''; }

// ---------- drawing (A4 at 150 dpi)
var FSD_W = 1240, FSD_H = 1754, FSD_M = 80;
var FSD_FB = '"IBM Plex Sans Hebrew", Rubik, Arial, sans-serif', FSD_FD = 'Rubik, "IBM Plex Sans Hebrew", Arial, sans-serif';
function fsdFont(c, w, px, d) { c.font = `${w} ${px}px ${d ? FSD_FD : FSD_FB}`; }
function fsdRR(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
// right-aligned RTL text with word wrap; returns the y under the last line
function fsdText(c, s, xr, y, maxW, lh) {
  const words = String(s).split(' '); let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW && line) { c.fillText(line, xr, y); y += lh; line = w; } else line = t; }
  if (line) { c.fillText(line, xr, y); y += lh; }
  return y;
}
function fsdTiles(c, y, items, cols) {
  cols = cols || 3; const gap = 14, w = (FSD_W - 2 * FSD_M - gap * (cols - 1)) / cols, h = 92;
  items.forEach(([k, v, hi], i) => {
    const col = i % cols, row = Math.floor(i / cols), x = FSD_W - FSD_M - (col + 1) * w - col * gap, yy = y + row * (h + gap);
    fsdRR(c, x, yy, w, h, 16); c.fillStyle = hi ? '#e3f3f0' : '#f3f6f7'; c.fill();
    c.fillStyle = '#5b6e74'; fsdFont(c, 500, 22); c.fillText(k, x + w - 20, yy + 34);
    c.fillStyle = hi ? '#0d6b62' : '#04161d'; fsdFont(c, 700, cols > 3 ? 30 : 32, 1); c.fillText(String(v), x + w - 20, yy + 76);
  });
  return y + Math.ceil(items.length / cols) * (h + gap) - gap;
}
function fsdHead(c, y, t) { c.fillStyle = '#04161d'; fsdFont(c, 700, 34, 1); c.fillText(t, FSD_W - FSD_M, y); c.fillStyle = '#0d6b62'; c.fillRect(FSD_W - FSD_M - 70, y + 14, 70, 5); return y + 40; }
async function fsdImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }

async function fsdDraw(l) {
  const F = flNorm(l), C = flCalc(F), V = C.V, plane = V[3], bike = V[1], car = V[2];
  try { await Promise.all(['400 24px "IBM Plex Sans Hebrew"', '500 24px "IBM Plex Sans Hebrew"', '600 24px "IBM Plex Sans Hebrew"', '700 34px Rubik', '600 34px Rubik'].map((f) => document.fonts.load(f, 'אבג'))); } catch (_) { /* system font */ }
  const cv = document.createElement('canvas'); cv.width = FSD_W; cv.height = FSD_H;
  const c = cv.getContext('2d'); c.direction = 'rtl'; c.textAlign = 'right'; c.textBaseline = 'alphabetic';
  c.fillStyle = '#fff'; c.fillRect(0, 0, FSD_W, FSD_H);
  const R = FSD_W - FSD_M, inner = FSD_W - 2 * FSD_M;

  // header band
  const g = c.createLinearGradient(0, 0, FSD_W, 0); g.addColorStop(0, '#0d3b45'); g.addColorStop(1, '#04161d');
  c.fillStyle = g; c.fillRect(0, 0, FSD_W, 240);
  const logo = typeof PJ_LOGO !== 'undefined' ? await fsdImg(PJ_LOGO) : null;
  if (logo) { const h = 96, w = logo.width / logo.height * h; c.drawImage(logo, FSD_M, 72, w, h); }
  c.fillStyle = '#fff'; fsdFont(c, 700, 54, 1); c.fillText('ברגל, אופניים, רכב או מטוס?', R, 100);
  c.fillStyle = '#bfe6df'; fsdFont(c, 600, 34, 1); c.fillText('הסיכום האישי של ' + (l.name || ''), R, 154);
  c.fillStyle = 'rgba(255,255,255,.72)'; fsdFont(c, 400, 24);
  c.fillText(`${new Date().toLocaleDateString('he-IL')} · הוכן עבורך ע״י ${ME && ME.name ? ME.name : 'הצוות'} מצוות My Side`, R, 200);

  // 1 + 2
  let y = 306;
  y = fsdHead(c, y, '1. איפה אתה היום');
  y = fsdTiles(c, y, [['גיל היום', F.age], ['הון ראשוני', flMoney(F.cap)], ['הכנסה חודשית', flMoney(F.inc)], ['הוצאה חודשית', flMoney(F.exp)], ['חיסכון חודשי', flMoney(C.save), 1]], 5);
  y += 50;
  y = fsdHead(c, y, '2. לאן אתה רוצה להגיע');
  y = fsdTiles(c, y, [['יעד הכנסה חודשית', flMoney(F.tInc)], ['מתוכו מעבודה', flMoney(F.tWork)], ['הכנסה נדרשת מנדל״ן', flMoney(C.reInc)],
    ['הון המטרה', flMoney(C.goal), 1], ['זמן רצוי', `${F.years} שנים (גיל ${Math.floor(F.age + F.years)})`], ['המרחק מהון המטרה', flMoney(C.gap)]]);

  // 3. the race
  y += 50;
  y = fsdHead(c, y, `3. כמה זמן לוקח להגיע ל-${flMoney(C.goal)}`);
  const maxM = Math.max(...V.map((x) => (isFinite(x.m) ? x.m : 0)), 12), ref = isFinite(plane.m) ? Math.max(1, plane.m) : maxM;
  const prog = (x) => (C.goal <= F.cap ? 1 : Math.max(0, Math.min(1, (x.fv(ref) - F.cap) / (C.goal - F.cap))));
  const rowH = 96;
  V.forEach((x, i) => {
    const yy = y + i * (rowH + 10), on = x.k === 'plane';
    fsdRR(c, FSD_M, yy, inner, rowH, 18); c.fillStyle = on ? '#e3f3f0' : '#f6f8f9'; c.fill();
    if (on) { c.strokeStyle = '#0d6b62'; c.lineWidth = 3; c.stroke(); }
    c.fillStyle = '#04161d'; fsdFont(c, 700, 30, 1); c.fillText(`${x.e} ${x.n}`, R - 24, yy + 42);
    c.fillStyle = '#5b6e74'; fsdFont(c, 400, 21);
    c.fillText(`${x.d.replace(' (והחיסכון החודשי בשוק ההון)', '')} · ${x.r ? x.r + '% בשנה' : 'בלי תשואה'}`, R - 24, yy + 76);
    // track (right = start, left = flag)
    const tx0 = FSD_M + 300, tx1 = R - 330, tw = tx1 - tx0, ty = yy + rowH / 2;
    c.strokeStyle = '#d5dfe2'; c.lineWidth = 6; c.setLineDash([2, 12]); c.lineCap = 'round'; c.beginPath(); c.moveTo(tx1, ty); c.lineTo(tx0, ty); c.stroke(); c.setLineDash([]);
    const p = prog(x), px = tx1 - Math.min(p, .93) * tw;
    c.strokeStyle = x.c; c.lineWidth = 6; c.beginPath(); c.moveTo(tx1, ty); c.lineTo(px, ty); c.stroke();
    c.textAlign = 'center'; fsdFont(c, 400, 40); c.fillText(x.e, px, ty + 14); c.fillText('🏁', tx0 - 30, ty + 14); c.textAlign = 'right';
    // result (left side)
    c.fillStyle = on ? '#0d6b62' : '#04161d'; fsdFont(c, 700, 34, 1);
    c.fillText(isFinite(x.m) ? 'בגיל ' + Math.floor(F.age + x.m / 12) : 'לא מגיעים', FSD_M + 230, yy + 44);
    c.fillStyle = '#5b6e74'; fsdFont(c, 400, 21); c.fillText(isFinite(x.m) ? 'בעוד ' + flYears(x.m) : 'גם לא ב-60 שנה', FSD_M + 230, yy + 76);
  });
  y += 4 * (rowH + 10) + 10;

  // the plane line
  const saved = isFinite(V[0].m) && isFinite(plane.m) ? V[0].m - plane.m : null;
  const vs = [saved != null && saved > 0 && `ב-${flYears(saved)} לעומת ההליכה ברגל`, isFinite(plane.m) && isFinite(bike.m) && bike.m > plane.m && `ב-${flYears(bike.m - plane.m)} לעומת האופניים`, isFinite(plane.m) && isFinite(car.m) && car.m > plane.m && `ב-${flYears(car.m - plane.m)} לעומת הרכב`].filter(Boolean);
  if (vs.length) {
    const t = `המטוס מקצר לך את הדרך ${vs.length > 1 ? vs.slice(0, -1).join(', ') + ' ו' + vs[vs.length - 1] : vs[0]}.`;
    fsdFont(c, 600, 28); const lines = Math.ceil((c.measureText(t).width + 40) / (inner - 60)) || 1, h = 30 + lines * 40;
    fsdRR(c, FSD_M, y, inner, h, 18); c.fillStyle = '#0d6b62'; c.fill();
    c.fillStyle = '#fff'; fsdText(c, '✈️ ' + t, R - 30, y + 44, inner - 60, 40); y += h + 18;
  }
  c.fillStyle = '#04161d'; fsdFont(c, 400, 24);
  y = fsdText(c, `כדי להגיע ב-${F.years} שנים ברגל (חיסכון בלבד) צריך לחסוך ${flMoney(C.need)} בחודש${C.addNeed ? `, כלומר עוד ${flMoney(C.addNeed)} על מה שנחסך היום` : ''}.`, R, y + 10, inner, 34);

  // 4. which plane
  y += 30;
  y = fsdHead(c, y, '4. איזה מטוס מתאים לך');
  const max = flMaxPrice(F.cap || 0, F.buyer), kind = { invest: 'דירה להשקעה', first: 'דירה ראשונה', upgrade: 'משפרי דיור' }[F.buyer] || '';
  c.fillStyle = '#04161d'; fsdFont(c, 400, 26);
  y = fsdText(c, `עם הון של ${flMoney(F.cap)} אפשר לקנות ${kind ? kind + ' ' : ''}עד כ-${flMoney(max)}, כולל מס רכישה, עורך דין וליווי. ביד ראשונה (פרויקטים) וביד שנייה (חיפה והקריות).`, R, y + 8, inner, 38);

  // footer
  const tx = [F.txCg && 'מס רווחי הון', F.txSh && 'מס שבח', F.txLev && 'היטל השבחה', F.txBuy && 'מס רכישה', F.txFix && F.fixM && `עלויות נוספות ${flMoney(F.fixM)}`].filter(Boolean);
  let fy = Math.max(y + 60, FSD_H - 150);
  c.strokeStyle = '#e1e8ea'; c.lineWidth = 2; c.beginPath(); c.moveTo(FSD_M, fy - 30); c.lineTo(R, fy - 30); c.stroke();
  c.fillStyle = '#6b7c82'; fsdFont(c, 400, 20);
  fy = fsdText(c, `ההנחות: אופניים ${F.rBike}%, רכב ${F.rCar}%, מטוס ${F.rPlane}% בשנה על ההון (במטוס החיסכון החודשי בשוק ההון), שיעור משיכה ${F.wd}%. ${tx.length ? 'בחישוב: ' + tx.join(', ') + '.' : 'בלי מיסים ועלויות בחישוב.'}`, R, fy, inner, 30);
  fy = fsdText(c, 'החישוב להמחשה בלבד, לפי הנתונים שמסרת בפגישה, ואינו ייעוץ השקעות או התחייבות לתשואה.', R, fy, inner, 30);
  c.fillStyle = '#0d6b62'; fsdFont(c, 600, 22); c.fillText('MY SIDE ליווי משקיעי נדל״ן · מעל 417 משקיעים שליווינו · דוד סחרוב 3, ראשון לציון', R, fy + 14);
  return cv;
}

// ---------- canvas -> PDF (one JPEG per A4 page)
function fsdPdf(jpegs) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const add = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; add(`${n} 0 obj\n`); body(); add('\nendobj\n'); };
  const n = jpegs.length, kids = jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => add(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
  jpegs.forEach((j, i) => {
    const p = 3 + i * 3, im = p + 1, ct = p + 2, cs = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    obj(p, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
    obj(im, () => { add(`<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.b.length} >>\nstream\n`); add(j.b); add('\nendstream'); });
    obj(ct, () => add(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
  });
  const total = 3 + n * 3, xref = len;
  add(`xref\n0 ${total}\n0000000000 65535 f \n` + offs.slice(1, total).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  add(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
async function fsdJpeg(cv) {
  const b = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.9));
  return { w: cv.width, h: cv.height, b: new Uint8Array(await b.arrayBuffer()) };
}
function fsdB64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); }); }

// ---------- dialog
function fsdClose() { if (FSD && FSD.url) URL.revokeObjectURL(FSD.url); FSD = null; document.querySelectorAll('.fsd-ov').forEach((x) => x.remove()); }
function fsdPaint() {
  const ov = document.querySelector('.fsd-ov'); if (!ov || !FSD) return;
  const l = S.leads.find((x) => x.id === FSD.id); if (!l) return;
  const nm = esc(first(l.name || '')), D = FSD;
  const mode = D.mode === 'test' ? `<div class="nudge fsd-warn fsd-mode"><span><b>מצב בדיקה:</b> השליחה תגיע רק לאוראל, לא ל${nm}.</span></div>`
    : D.mode === 'off' ? `<div class="nudge fsd-warn fsd-mode"><span>השליחה ללקוחות כבויה כרגע. אפשר להוריד את הקובץ.</span></div>` : '';
  ov.querySelector('.fsd-box').innerHTML = `<div class="fsd-h"><div><h3>PDF אישי ל${nm}</h3><p class="sub">ברגל, אופניים, רכב או מטוס, עם המספרים של ${nm}</p></div><button type="button" class="btn sm glass" data-fsd="x" aria-label="סגירה">✕</button></div>
   <div class="fsd-pv">${D.url ? `<img src="${D.url}" alt="תצוגה מקדימה של ה-PDF">` : '<p class="sub">מכין את הקובץ…</p>'}</div>
   ${D.mode == null ? '' : mode}
   <div class="fsd-via">
    <label class="fl-chk"><input type="checkbox" data-fsdv="wa"${D.hasPhone ? (D.wa ? ' checked' : '') : ' disabled'}><span><b>וואטסאפ</b><small>${D.hasPhone ? 'מהקו הרשמי, עם קישור לקובץ' : 'אין טלפון בכרטיס'}</small></span></label>
    <label class="fl-chk"><input type="checkbox" data-fsdv="mail"${D.hasEmail ? (D.mail ? ' checked' : '') : ' disabled'}><span><b>מייל</b><small>${D.hasEmail ? esc(l.email || 'המייל שבכרטיס') + ', הקובץ מצורף' : 'אין מייל בכרטיס'}</small></span></label>
   </div>
   ${D.msg ? `<div class="nudge ${D.msgOk ? 'good' : 'fsd-warn'} fsd-msg"><span>${D.msg}</span></div>` : ''}
   <div class="fsd-acts"><button type="button" class="btn brand" data-fsd="send"${D.busy || !D.url || D.mode === 'off' || D.mode == null || !(D.wa || D.mail) ? ' disabled' : ''}>${D.busy ? 'שולח…' : 'שליחה ל' + nm}</button>
    <button type="button" class="btn glass" data-fsd="dl"${D.url ? '' : ' disabled'}>הורדה</button></div>`;
}
async function fsdOpen(id) {
  const l = S.leads.find((x) => x.id === id); if (!l || !l.flight) return;
  fsdClose();
  FSD = { id, url: '', blob: null, mode: null, hasEmail: false, hasPhone: false, wa: true, mail: false, busy: false, msg: '' };
  const ov = document.createElement('div'); ov.className = 'fsd-ov'; ov.innerHTML = '<div class="fsd-box" role="dialog" aria-modal="true"></div>';
  document.body.appendChild(ov); fsdPaint();
  if (fsdOk()) __LIVE.flPdf({ lead: id, act: 'mode' }).then((r) => { if (!FSD || FSD.id !== id) return; FSD.mode = r.mode; FSD.hasEmail = !!r.hasEmail; FSD.hasPhone = !!r.hasPhone; FSD.wa = FSD.hasPhone; FSD.mail = !FSD.hasPhone && FSD.hasEmail; fsdPaint(); },
    (e) => { if (!FSD) return; FSD.mode = 'off'; FSD.msg = 'לא הצלחתי לבדוק את השליחה (' + esc(String(e.message || e)) + '). אפשר להוריד את הקובץ.'; fsdPaint(); });
  else { FSD.mode = 'off'; }
  try {
    const cv = await fsdDraw(l), blob = fsdPdf([await fsdJpeg(cv)]);
    if (!FSD || FSD.id !== id) return;
    FSD.blob = blob; FSD.url = cv.toDataURL('image/jpeg', 0.7); fsdPaint();
  } catch (e) { if (FSD) { FSD.msg = 'לא הצלחתי להכין את הקובץ.'; fsdPaint(); } }
}
var FSD_ERR = {
  window_closed: 'הוואטסאפ לא נשלח: הלקוח לא כתב ב-24 השעות האחרונות, ולכן וואטסאפ חוסם הודעה חופשית. שלחו קודם "פתיחת שיחה" מכרטיס הלקוח, וכשיענה שלחו שוב.',
  not_on_whatsapp: 'הוואטסאפ לא נשלח: המספר לא רשום בוואטסאפ.', no_phone: 'הוואטסאפ לא נשלח: אין טלפון.', no_email: 'המייל לא נשלח: אין כתובת מייל תקינה.',
  bulldog_auth: 'הוואטסאפ לא נשלח: בעיית חיבור לקו הרשמי. לפנות לאוראל.', not_configured: 'השליחה עוד לא מוגדרת. לפנות לאוראל.',
};
async function fsdSend() {
  const D = FSD; if (!D || D.busy || !D.blob) return;
  const l = S.leads.find((x) => x.id === D.id); if (!l) return;
  const via = [D.wa && 'wa', D.mail && 'mail'].filter(Boolean); if (!via.length) return;
  D.busy = true; D.msg = ''; fsdPaint();
  try {
    const r = await __LIVE.flPdf({ lead: D.id, via, pdf: await fsdB64(D.blob) });
    const ok = [], bad = [];
    if (r.wa) (r.wa === 'ok' ? ok.push('בוואטסאפ') : bad.push(FSD_ERR[r.wa] || 'הוואטסאפ לא נשלח (' + esc(r.wa) + ').'));
    if (r.mail) (r.mail === 'ok' ? ok.push('במייל') : bad.push(FSD_ERR[r.mail] || 'המייל לא נשלח (' + esc(r.mail) + ').'));
    D.msgOk = !!ok.length && !bad.length;
    D.msg = (ok.length ? `נשלח ${ok.join(' ו')}${r.mode === 'test' ? ' לאוראל (מצב בדיקה)' : ' ל' + esc(first(l.name || ''))}. הקובץ נשמר גם בקבצים של הלקוח. ` : '') + bad.join(' ');
    if (ok.length && r.mode !== 'test') {
      l.notes = l.notes || []; l.notes.push({ t: 'עכשיו', x: `נשלח ללקוח PDF אישי של אופניים, רכב, מטוס ${ok.join(' ו')} (${ME ? ME.name : ''})` });
      if (__LIVE.saveLead) __LIVE.saveLead(S, l);
    }
    if (ok.length) toast(r.mode === 'test' ? 'ה-PDF נשלח לאוראל (בדיקה)' : 'ה-PDF נשלח ללקוח');
  } catch (e) {
    const m = String(e.message || e);
    D.msgOk = false; D.msg = m === 'rate_limited' ? 'יותר מדי שליחות בדקה האחרונה. לנסות שוב עוד רגע.' : m === 'forbidden' ? 'אין הרשאה לשלוח ללקוח הזה.' : m === 'off' ? 'השליחה ללקוחות כבויה כרגע.' : 'השליחה נכשלה (' + esc(m) + ').';
  }
  D.busy = false; fsdPaint();
}
function fsdDownload() {
  const D = FSD; if (!D || !D.blob) return; const l = S.leads.find((x) => x.id === D.id);
  const a = document.createElement('a'); a.href = URL.createObjectURL(D.blob); a.download = `אופניים רכב מטוס - ${l ? l.name : ''}.pdf`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
document.addEventListener('click', (e) => {
  const o = e.target.closest && e.target.closest('[data-fsdopen]'); if (o) { e.preventDefault(); fsdOpen(o.dataset.fsdopen); return; }
  if (e.target.classList && e.target.classList.contains('fsd-ov')) { fsdClose(); return; }
  const b = e.target.closest && e.target.closest('[data-fsd]'); if (!b) return;
  if (b.dataset.fsd === 'x') fsdClose(); else if (b.dataset.fsd === 'send') fsdSend(); else if (b.dataset.fsd === 'dl') fsdDownload();
});
document.addEventListener('change', (e) => { const t = e.target; if (t && t.dataset && t.dataset.fsdv && FSD) { FSD[t.dataset.fsdv] = t.checked; fsdPaint(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && FSD) fsdClose(); });
