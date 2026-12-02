// Orel 2026-11-29 ("ב-1.12 זה צריך להתאפס"): every month/day counter is computed from the day the page was opened
// (TODAY_ISO, set once). A screen left open past midnight (Israel time) kept yesterday / last month until a reload.
// Now: once a minute, when the Israel day changed, the page reloads by itself, but only while nobody is typing
// (no focused field) and the tab is visible, so a half-written note is never lost. Server counters (il_day) already
// switch at midnight Israel time.
// same clock as TODAY_ISO (the device's day, Israel for the whole team), so a phone abroad never loops on reloads
function drIlDay() { try { return iso(new Date()); } catch (e) { return ''; } }
function drBusy() {
  const a = document.activeElement;
  return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable));
}
function drTick() {
  const d = drIlDay();
  if (!d || typeof TODAY_ISO !== 'string' || d === TODAY_ISO) return;
  if (document.visibilityState !== 'visible' || drBusy()) return;
  location.reload();
}
setInterval(drTick, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(drTick, 1500); });
