// Sales Core web app: boot, login (+2FA), shell and router.
import { h, clear, toast, errMsg, input, field, setTZ } from './ui.js';
import { app, can, me, applyBranding, go } from './app.js';
import { supabaseApi } from './api-supabase.js';
import { demoApi } from './api-demo.js';
import { leadsView, newLeadDialog } from './views/leads.js';
import { cardView } from './views/card.js';
import { boardView } from './views/board.js';
import { calendarView } from './views/calendar.js';
import { tasksView } from './views/tasks.js';
import { dashboardView } from './views/dashboard.js';
import { settingsView } from './views/settings.js';
import { bookingPage } from './views/booking.js';
import { searchBox } from './views/search.js';

const BOOT = window.__SC || {};
const root = () => document.getElementById('app');

async function boot() {
  app.api = BOOT.demo ? demoApi(BOOT.demo) : supabaseApi(BOOT);
  const hash = location.hash.slice(2).split('/');
  let branding = {};
  try { branding = (await app.api.branding()) || {}; applyBranding(branding); } catch { /* offline login still works */ }

  if (hash[0] === 'book') return bookingPage(root(), hash[1]);

  // Invite / password-recovery links land here with a session already set.
  if (/type=(invite|recovery)/.test(location.hash)) return setPasswordScreen(branding);

  const session = await app.api.session();
  if (!session) return loginScreen(branding);
  return afterLogin(branding);
}

function brandHead(b) {
  return h('div', { class: 'brand-head' },
    b.logo_url ? h('img', { src: b.logo_url, alt: '', class: 'logo' }) : h('div', { class: 'logo-txt' }, (b.short_name || b.business_name || 'CRM').slice(0, 2)),
    h('h1', null, b.business_name || 'מערכת מכירות'));
}

function loginScreen(b) {
  const email = input({ type: 'email', autocomplete: 'username', required: true, dir: 'ltr' });
  const pw = input({ type: 'password', autocomplete: 'current-password', required: true, dir: 'ltr' });
  const msg = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'auth-card', onsubmit: async e => {
    e.preventDefault(); msg.textContent = '';
    try { await app.api.signIn(email.value.trim(), pw.value); await afterLogin(b); }
    catch (er) { msg.textContent = /invalid/i.test(errMsg(er)) ? 'מייל או סיסמה שגויים' : errMsg(er); }
  } }, brandHead(b), field('מייל', email), field('סיסמה', pw), msg,
    h('button', { class: 'btn primary wide', type: 'submit' }, 'כניסה'),
    h('button', { class: 'link', type: 'button', onclick: async () => {
      if (!email.value) { msg.textContent = 'כתבו קודם את המייל'; return; }
      try { await app.api.resetPassword(email.value.trim()); toast('נשלח מייל לאיפוס סיסמה'); } catch (er) { msg.textContent = errMsg(er); }
    } }, 'שכחתי סיסמה'));
  clear(root(), h('main', { class: 'auth' }, form));
  email.focus();
}

function setPasswordScreen(b) {
  const p1 = input({ type: 'password', autocomplete: 'new-password', minlength: 12, dir: 'ltr' });
  const p2 = input({ type: 'password', autocomplete: 'new-password', dir: 'ltr' });
  const msg = h('p', { class: 'err', role: 'alert' });
  clear(root(), h('main', { class: 'auth' }, h('form', { class: 'auth-card', onsubmit: async e => {
    e.preventDefault();
    if (p1.value.length < 12) { msg.textContent = 'לפחות 12 תווים'; return; }
    if (p1.value !== p2.value) { msg.textContent = 'הסיסמאות לא זהות'; return; }
    try { await app.api.setPassword(p1.value); history.replaceState(null, '', location.pathname); await afterLogin(b); }
    catch (er) { msg.textContent = errMsg(er); }
  } }, brandHead(b), h('p', null, 'ברוכים הבאים! בחרו סיסמה (לפחות 12 תווים).'), field('סיסמה חדשה', p1), field('שוב', p2), msg,
    h('button', { class: 'btn primary wide' }, 'שמירה והמשך'))));
}

async function mfaGate(b) {
  const st = await app.api.mfaState();
  if (st.current === 'aal2') return true;
  return new Promise(resolve => {
    const code = input({ inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, dir: 'ltr', class: 'code' });
    const msg = h('p', { class: 'err', role: 'alert' });
    const card = h('form', { class: 'auth-card' }, brandHead(b));
    let factorId = st.factor?.id;
    const verify = async e => {
      e.preventDefault();
      try { await app.api.mfaVerify(factorId, code.value.trim()); resolve(true); }
      catch { msg.textContent = 'הקוד שגוי או שפג תוקפו'; code.select(); }
    };
    card.addEventListener('submit', verify);
    const show = (...nodes) => { card.append(...nodes, field('קוד בן 6 ספרות', code), msg, h('button', { class: 'btn primary wide' }, 'אימות'),
      h('button', { class: 'link', type: 'button', onclick: () => app.api.signOut().then(() => location.reload()) }, 'יציאה')); code.focus(); };
    clear(root(), h('main', { class: 'auth' }, card));
    if (factorId) show(h('p', null, 'פתחו את אפליקציית האימות והקלידו את הקוד.'));
    else app.api.mfaEnroll().then(f => {
      factorId = f.id;
      show(h('p', null, 'הגנה דו-שלבית: סרקו את הקוד באפליקציית אימות (Google Authenticator / Microsoft Authenticator) והקלידו את הקוד שמופיע.'),
        f.qr ? h('img', { src: f.qr, alt: 'QR', class: 'qr' }) : null,
        h('small', { class: 'hint', dir: 'ltr' }, f.secret));
    }).catch(er => { msg.textContent = errMsg(er); card.append(msg); });
  });
}

async function afterLogin(b) {
  if (b.require_mfa !== false) await mfaGate(b);
  clear(root(), h('div', { class: 'loading' }, 'טוען…'));
  try { app.cfg = await app.api.loadConfig(); }
  catch (e) { clear(root(), h('main', { class: 'auth' }, h('div', { class: 'auth-card' }, h('p', { class: 'err' }, errMsg(e)),
    h('button', { class: 'btn', onclick: () => app.api.signOut().then(() => location.reload()) }, 'יציאה')))); return; }
  if (!app.cfg.me) { clear(root(), h('main', { class: 'auth' }, h('div', { class: 'auth-card' }, h('p', null, 'המשתמש לא פעיל. פנו למנהל המערכת.'),
    h('button', { class: 'btn', onclick: () => app.api.signOut().then(() => location.reload()) }, 'יציאה')))); return; }
  applyBranding(app.cfg.settings);
  setTZ(app.cfg.settings.timezone);
  shell();
  window.addEventListener('hashchange', render);
  render();
}

const NAV = [
  ['dashboard', 'בית', '◧'], ['leads', 'לקוחות', '☰'], ['board', 'לוח שלבים', '▥'], ['calendar', 'יומן', '▦'], ['tasks', 'משימות', '✓'],
];

function shell() {
  const s = app.cfg.settings;
  const navItems = [...NAV, ...(can('manage_settings') || can('manage_users') ? [['settings', 'הגדרות', '⚙']] : [])];
  const link = ([k, l, i]) => h('a', { href: '#/' + k, class: 'nav-' + k, dataset: { k } }, h('span', { class: 'ic', 'aria-hidden': 'true' }, i), h('span', null, l));
  clear(root(),
    h('header', { class: 'top' },
      h('a', { class: 'brand', href: '#/dashboard' }, s.logo_url ? h('img', { src: s.logo_url, alt: '' }) : h('span', { class: 'logo-txt sm' }, s.short_name.slice(0, 2)), h('span', null, s.short_name)),
      searchBox(),
      h('button', { class: 'btn primary', onclick: () => newLeadDialog() }, '+ ליד'),
      h('div', { class: 'me' }, h('span', { class: 'who' }, me().full_name, h('small', null, me().role_label)),
        h('button', { class: 'link', onclick: () => app.api.signOut().then(() => location.reload()) }, 'יציאה'))),
    h('nav', { class: 'side', 'aria-label': 'ניווט' }, navItems.map(link)),
    h('nav', { class: 'tabbar', 'aria-label': 'ניווט' }, navItems.map(link)),
    h('main', { id: 'view', class: 'view', tabindex: '-1' }),
    app.api.kind === 'demo' ? h('div', { class: 'demo-flag' }, 'מצב הדגמה · נתונים לדוגמה') : null);
}

async function render() {
  const [name = 'dashboard', ...args] = location.hash.replace(/^#\/?/, '').split('/');
  app.route = [name, ...args];
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.k === (name === 'lead' ? 'leads' : name)));
  const view = document.getElementById('view');
  if (!view) return;
  clear(view, h('div', { class: 'loading' }, 'טוען…'));
  try {
    const views = { dashboard: dashboardView, leads: leadsView, lead: cardView, board: boardView, calendar: calendarView, tasks: tasksView, settings: settingsView };
    await (views[name] || dashboardView)(view, ...args);
  } catch (e) { clear(view, h('p', { class: 'err' }, errMsg(e))); console.error(e); }
  view.focus({ preventScroll: true });
}
export const rerender = render;

boot().catch(e => { clear(root(), h('p', { class: 'err' }, errMsg(e))); console.error(e); });
export { go };
