/* מדד מהירות (Orel 2026-11-29, Mor: "the system is heavy on her computer"): a quiet probe of what is slow on each
   person's own computer. Counts slow moments per screen (long tasks over 50 ms, clicks/keys that took 200 ms or more
   to show, each screen draw) plus the computer itself (cores, memory, browser, display mode). Every 5 minutes, and when
   the tab is hidden, one small row goes to perf_log (0152; only managers read it). No client data is ever sent.
   Without 0152 the insert fails quietly. */
const PPROBE = { s: {}, n: 0, t0: Date.now(), sentAt: Date.now(), first: null };
function ppScreen() { try { return (typeof ME !== 'undefined' && ME) ? cur() : 'login'; } catch (_) { return '?'; } }
function ppAdd(kind, ms) {
  const k = kind + ':' + ppScreen(), r = PPROBE.s[k] || (PPROBE.s[k] = { n: 0, ms: 0, max: 0 });
  r.n++; r.ms += ms; if (ms > r.max) r.max = ms; PPROBE.n++;
}
try { new PerformanceObserver((l) => l.getEntries().forEach((e) => ppAdd('long', Math.round(e.duration)))).observe({ type: 'longtask', buffered: true }); } catch (_) {}
try { new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.duration >= 200) ppAdd('ev-' + e.name, Math.round(e.duration)); }))
  .observe({ type: 'event', durationThreshold: 200, buffered: true }); } catch (_) {}
// every screen draw (render is a plain binding in this scope: the wrapper keeps every caller on the same name)
{ const r0 = render;
  render = function () { const t = performance.now(); try { return r0.apply(this, arguments); }
    finally { const ms = Math.round(performance.now() - t); ppAdd('draw', ms); if (PPROBE.first === null && typeof ME !== 'undefined' && ME) PPROBE.first = Math.round(performance.now()); } }; }
function ppSend(force) {
  if (!PPROBE.n || typeof __LIVE === 'undefined' || !__LIVE.perfLog || __LIVE.viewAs) return;
  if (!force && Date.now() - PPROBE.sentAt < 5 * 60e3) return;
  const nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {}, H = document.documentElement.dataset, mem = performance.memory;
  const row = { v: 1, from: new Date(PPROBE.t0).toISOString(), screens: PPROBE.s,
    dev: { cores: navigator.hardwareConcurrency || null, memGB: navigator.deviceMemory || null, ua: navigator.userAgent.slice(0, 160), w: innerWidth, h: innerHeight, dpr: devicePixelRatio,
      theme: H.uiTheme || null, density: H.uiDensity || null, text: H.uiText || null, heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null },
    load: { dcl: Math.round(nav.domContentLoadedEventEnd || 0), firstScreen: PPROBE.first }, leads: (S && S.leads && S.leads.length) || 0 };
  PPROBE.s = {}; PPROBE.n = 0; PPROBE.t0 = PPROBE.sentAt = Date.now();
  __LIVE.perfLog(row);
}
setInterval(() => ppSend(false), 60e3);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') ppSend(true); });
