/* Click2Call דרך וויס סנטר (Orel 2026-11-22: "אני רוצה לחבר את click 2 call למערכת").
   Every phone link in a client card ("שיחה" and the number itself) now asks Voice Center to ring the user's own extension
   first; when they answer, Voice Center dials the client. The call is recorded and pushed back like any other call.
   1. Who has an extension: c2c_me (0065). A user with no extension (Orel, Or) keeps the plain tel: link.
   2. The browser sends only the lead id; the server (vc-click2call) checks access and picks the number and the extension.
   3. If Voice Center refuses (extension offline etc.) the user sees why, and the next press on the same number dials normally. */
const C2C = { ext: undefined, busy: 0, plain: '' };
const c2cDigits = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); return d.length >= 9 ? d.slice(-9) : ''; };
async function c2cLoad() { try { C2C.ext = await __LIVE.c2cMe(); } catch (e) { C2C.ext = null; } }
c2cLoad();
function c2cLead(num) {
  const k = c2cDigits(num); if (!k) return null;
  const m = /^#client-(.+)$/.exec(location.hash || '');
  if (m) { const l = S.leads.find((x) => String(x.id) === decodeURIComponent(m[1])); if (l && c2cDigits(l.phone) === k) return l; }
  return S.leads.find((x) => c2cDigits(x.phone) === k) || null;
}
const C2C_ERR = {
  ext_offline: 'השלוחה שלך בוויס סנטר לא מחוברת כרגע. פתח את האפליקציה של וויס סנטר ונסה שוב',
  ext_blocked: 'השלוחה שלך חסומה ל-Click2Call בוויס סנטר',
  no_phone: 'אין מספר טלפון תקין לליד הזה',
  no_extension: 'לא מוגדרת לך שלוחה בוויס סנטר',
  rate_limited: 'יותר מדי חיוגים בדקה האחרונה. חכה רגע ונסה שוב',
  not_configured: 'החיבור לוויס סנטר עוד לא הוגדר',
};
document.addEventListener('click', async (e) => {
  const a = e.target && e.target.closest && e.target.closest('a[href^="tel:"]');
  if (!a || !C2C.ext || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const num = a.getAttribute('href').slice(4), k = c2cDigits(num);
  if (C2C.plain && C2C.plain === k) { C2C.plain = ''; return; }   // second press after a failure: normal dial
  const l = c2cLead(num); if (!l) return;
  e.preventDefault(); e.stopPropagation();
  if (Date.now() - C2C.busy < 5000) return;
  C2C.busy = Date.now();
  toast('📞 מחייג דרך וויס סנטר…');
  try {
    await __LIVE.c2cCall(l.id);
    toast('📞 הטלפון שלך מצלצל עכשיו. ענה, והשיחה ל' + (l.name || 'לקוח') + ' תצא מיד');
  } catch (err) {
    const m = String(err && err.message || '');
    C2C.plain = k; C2C.busy = 0;
    toast((C2C_ERR[m] || 'וויס סנטר לא הצליח לחייג') + '. לחיצה נוספת תחייג רגיל');
  }
}, true);
