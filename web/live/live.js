// Live adapter for the 1:1 port of the demo (MySide-Sales.html).
// The demo UI runs unchanged. This file only replaces what must change for a real, secure system:
//   1. login: email + password + mandatory TOTP against Supabase (in the demo's own login card)
//   2. data: S is loaded from / saved to Supabase tables guarded by row level security, instead of localStorage
//   3. AI plan reading goes through a server function; the API key never reaches the browser
// All authorization is enforced by the database. The UI only reflects it.
import { createClient } from "@supabase/supabase-js";
import PDF_WORKER from "pdfjs-dist/build/pdf.worker.min.js?raw";
import { mobileTables } from "./mobile.js";

const SUPABASE_URL = "https://xinyjqjlkxhryzzclgze.supabase.co";
const SUPABASE_KEY = "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0"; // publishable: safe in browser, RLS protects data
const IDLE_MINUTES = 30;
const PAGE = 500; // Data API max rows per request
const LOCAL_KEYS = new Set(["leads", "events", "simDays"]); // not stored as state keys

// "צפייה כמו עובד" (Orel 2026-11-22): a manager sees the whole system exactly as a team member sees it (menu, dashboard,
// leads, calendar). While it is on NOTHING is written: only read-only (stable) RPCs, GET reads and sign-in calls go out;
// every insert / update / delete, any other RPC and every edge function (WhatsApp, PowerDoc, Click2Call, AI) is refused here.
let vaOn = null;   // the team member's persona id while a manager views as them
let vaBlockAt = 0, vaUserAt = 0;   // last refused save / last click or key (screens also save by themselves on open: no toast for those)
["pointerdown", "keydown"].forEach((t) => document.addEventListener(t, () => { vaUserAt = Date.now(); }, true));
function vaRefusedSave() { vaBlockAt = Date.now(); if (vaBlockAt - vaUserAt < 2000) warn("מצב צפייה: השינוי לא נשמר"); }
const VA_READ = new Set(["app_lead_notes", "dev_list", "fb_files_of", "lf_list", "app_leads_page", "auto_admin", "auto_my_alerts", "auto_tpls", "c2c_me", "ca_list", "cal_team",
  "center_month", "company_dash", "company_dash_falls", "company_dash_rows", "deal_list", "es_linked", "es_templates_list", "fb_analytics",
  "lead_bought", "lead_calls", "lead_deals", "lead_wa", "meet_due", "meta_report", "meta_report2", "mgr_feed", "mgr_kpis", "my_kpis", "my_profile",
  "pay_hours_get", "push_status", "revive_blasts", "revive_calls", "revive_tpls", "sup_board", "sup_clients", "vc_last_calls", "vc_metrics",
  "q_link_for", "fp_dash", "wa_my_alerts", "y2_board", "y2_find_clients", "y2_share_list", "wg_admin", "ho_admin", "gv_admin", "lead_merge_map", "lead_search", "mr_cfg", "mr_list", "mb_me", "mb_get", "mr_scores", "mr_digest", "mkt_consent_get", "my_goal", "kwk_list", "kwk_preview", "team_meet_list", "gcal_me", "gcal_busy_range", "notif_get", "my_ui_get", "la_admin", "la_lead", "lead_find", "lead_view", "collect_list", "work_me", "work_month"]);
// read-only edge-function calls that stay allowed while a manager views as someone (Orel 2026-11-29: Tohar's "מהגאנט" card)
const VA_READ_FN = { b44: ["list"] };
function vaReadFn(u, init) {
  const fn = u.slice((SUPABASE_URL + "/functions/v1/").length).split(/[/?#]/)[0], ok = VA_READ_FN[fn];
  if (!ok) return false;
  let a = ""; try { a = JSON.parse(String((init && init.body) || "{}")).action || ""; } catch (_) { return false; }
  return ok.includes(a);
}
function vaBlocked(url, init) {
  if (!vaOn) return false;
  const req = typeof Request !== "undefined" && url instanceof Request;
  const u = String(req ? url.url : url), m = String((init && init.method) || (req ? url.method : "GET")).toUpperCase();
  if (!u.startsWith(SUPABASE_URL) || u.startsWith(SUPABASE_URL + "/auth/v1/")) return false;
  if (u.startsWith(SUPABASE_URL + "/functions/v1/")) return !vaReadFn(u, init);
  const rpc = u.match(/\/rest\/v1\/rpc\/([a-z0-9_]+)/);
  if (rpc) return !VA_READ.has(rpc[1]);
  return m !== "GET" && m !== "HEAD";
}
function guardedFetch(url, init) {
  if (vaBlocked(url, init)) {
    warn("מצב צפייה: שום שינוי לא נשמר");
    return Promise.resolve(new Response(JSON.stringify({ message: "מצב צפייה בלבד: שום שינוי לא נשמר", code: "VIEWAS" }), { status: 403, headers: { "content-type": "application/json" } }));
  }
  return fetch(url, init);
}

// "מכשיר מהימן" (Orel 2026-11-24, made permanent 2026-11-26: "ברגע שבן אדם שם את הקוד מהאפליקציה של גוגל הוא יוכל להיכנס
// קבוע אוטומטי מבלי לבקש קוד שוב"): after one FULL login (password + 2FA code) the signed-in session (already aal2) moves
// from sessionStorage to localStorage and stays there with no end date, so this browser opens straight into the system.
// 2FA itself stays on: a new device/browser, "יציאה" on this device, or a manager disconnecting the device in admin.html
// (0127 mgr_revoke_device deletes the server session) asks for password + code again.
// REM_KEY holds when the device became trusted (ms). Old 30-day values from PR #119 are simply kept: any value = trusted.
const REM_KEY = "myside-remember";
const remAt = () => { try { return +localStorage.getItem(REM_KEY) || 0; } catch (_) { return 0; } };
const remOn = () => remAt() > 0;
// security audit 2026-11-30 (M3): a trusted device stays trusted for REM_DAYS, then asks for password + 2FA again;
// on a trusted device the idle logout is REM_IDLE_HOURS instead of IDLE_MINUTES.
const REM_DAYS = 30, REM_IDLE_HOURS = 12;
if (remAt() && Date.now() - remAt() > REM_DAYS * 864e5) { try { localStorage.removeItem(REM_KEY); for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k); } catch (_) {} }
const authStore = {   // a remembered computer keeps the session in localStorage (also while expired, so it can be revoked)
  getItem: (k) => { try { return (remAt() ? localStorage : sessionStorage).getItem(k); } catch (_) { return null; } },
  setItem: (k, v) => { try { (remAt() ? localStorage : sessionStorage).setItem(k, v); } catch (_) {} },
  removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) {} },
};
function rememberComputer() {   // called only right after the 2FA code was accepted
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("sb-")) { localStorage.setItem(k, sessionStorage.getItem(k)); sessionStorage.removeItem(k); }
    localStorage.setItem(REM_KEY, String(Date.now()));
  } catch (_) {}
}
function forgetComputer() { try { localStorage.removeItem(REM_KEY); for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k); } catch (_) {} }

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  global: { fetch: (...a) => guardedFetch(...a) },
  auth: { persistSession: true, storage: authStore, autoRefreshToken: true, detectSessionInUrl: true },
});
const $ = (s) => document.querySelector(s);

// pdf.js worker from an inlined copy (no CDN)
try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([PDF_WORKER], { type: "text/javascript" })); } catch (_) {}

// ---------------------------------------------------------------- small UI helpers (login card)
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
function heError(e) {
  const m = String(e?.message || e || "");
  if (/Invalid login credentials/i.test(m)) return "האימייל או הסיסמה לא נכונים.";
  if (/Invalid TOTP|invalid.*code|expired/i.test(m)) return "הקוד שגוי או שפג תוקפו. נסו שוב עם הקוד הנוכחי מהאפליקציה.";
  if (e?.code === "insufficient_aal" || /AAL2/i.test(m)) return "קודם צריך את הקוד מאפליקציית האימות. רעננו את הדף ונסו שוב.";
  if (e?.code === "same_password" || /different from the old/i.test(m)) return "זו הסיסמה הקודמת. בחרו סיסמה אחרת.";
  if (/pwned|known|guess|breach/i.test(m)) return "הסיסמה הזו מופיעה ברשימות של סיסמאות שדלפו ברשת. בחרו סיסמה אחרת.";
  if (e?.code === "weak_password" || /weak|at least|characters/i.test(m)) return "הסיסמה קצרה מדי: לפחות 8 תווים.";
  if (/rate limit|too many/i.test(m)) return "יותר מדי ניסיונות. המתינו כמה דקות.";
  if (/fetch|network/i.test(m)) return "אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.";
  return "משהו השתבש. נסו שוב.";
}
const form = $("#loginForm");
const logo = form.querySelector("img");
const title = form.querySelector("h1");
const sub = form.querySelector("p");
let onSubmit = null;
form.addEventListener("submit", (e) => { e.preventDefault(); if (onSubmit) onSubmit(); });
function card(h1, p, ...kids) {
  title.textContent = h1; sub.textContent = p;
  form.replaceChildren(logo, title, sub, ...kids);
  $("#app").hidden = true; $("#pub").hidden = true; $("#login").hidden = false;
}
const errBox = () => el("div", { class: "login-err", role: "alert" });
const field = (label, attrs) => { const i = el("input", { required: true, dir: "ltr", ...attrs }); return [el("label", { for: attrs.id }, label, i), i]; };
const signOutBtn = () => el("button", { type: "button", class: "btn glass", onclick: () => logout() }, "יציאה");

// ---------------------------------------------------------------- idle logout
let idleTimer;
function armIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(() => logout("idle"), remOn() ? REM_IDLE_HOURS * 3600 * 1000 : IDLE_MINUTES * 60 * 1000); }
["click", "keydown", "mousemove", "touchstart"].forEach((ev) => window.addEventListener(ev, () => { if (started) armIdle(); }, { passive: true }));

let loggingOut = false;
async function logout(reason) {
  if (loggingOut) return; loggingOut = true;
  try { await flush(); } catch (_) {}
  // local: ends only this computer's session (also on the server); the person's other remembered computers stay signed in
  try { await sb.auth.signOut({ scope: "local" }); } catch (_) {}
  forgetComputer();
  try { sessionStorage.removeItem("myside-user"); if (reason) sessionStorage.setItem("myside-note", reason); } catch (_) {}
  location.replace(location.pathname);
}

// ---------------------------------------------------------------- auth flow
let started = false;
async function route() {
  const hash = new URLSearchParams(location.hash.slice(1));
  // personal invite link from the admin page (#th=<token hash>&tt=invite|recovery): the one-time token is used only when the
  // person presses the button, so a WhatsApp / mail link preview that opens the URL cannot burn it (Tohar 2026-11-23)
  if (hash.get("th")) return joinStep(hash.get("th"), hash.get("tt") === "recovery" ? "recovery" : "invite");
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { forgetComputer(); return loginStep(); }
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  // Tohar 2026-11-26: Supabase lets a user who already has 2FA change the password only after the 2FA code
  // (insufficient_aal). So on a reset link: the code first, then the new password (codeStep -> route -> passwordStep).
  if (hash.get("type") === "invite" || hash.get("type") === "recovery") {
    if (aal.currentLevel !== "aal2") {
      const { data: f } = await sb.auth.mfa.listFactors();
      const totp = (f?.totp || []).find((x) => x.status === "verified");
      if (totp) return codeStep(totp.id);
    }
    return passwordStep();
  }
  if (aal.currentLevel !== "aal2") {
    const { data: f } = await sb.auth.mfa.listFactors();
    const totp = (f?.totp || []).find((x) => x.status === "verified");
    return totp ? codeStep(totp.id) : enrollStep();
  }
  const { data: me, error } = await sb.rpc("my_profile");
  if (error || !me) return card("כניסה למרכז המכירות", "לא נמצא פרופיל משתמש. פנו למנהל המערכת.", signOutBtn());
  if (!me.active) return card(`שלום ${me.full_name}`, "החשבון שלכם עוד לא הופעל. מנהל המערכת צריך לאשר אותו.", signOutBtn());
  const personas = me.app_users || [];
  if (!personas.length) return card(`שלום ${me.full_name}`, "החשבון עוד לא שויך לתפקיד במרכז המכירות. פנו למנהל המערכת.", signOutBtn());
  let pick = null; try { pick = sessionStorage.getItem("myside-user"); } catch (_) {}
  LIVE.me = personas.includes(pick) ? pick : personas[0];
  LIVE.profile = me;
  card("כניסה למרכז המכירות", "טוען את הנתונים…");
  try { await loadAll(); } catch (e) { return card("כניסה למרכז המכירות", "לא הצלחנו לטעון את הנתונים. נסו לרענן.", errBox(), signOutBtn()); }
  started = true; armIdle();
  window.__demoMain(LIVE);
  mobileTables();
}

function loginStep() {
  let note = null; try { note = sessionStorage.getItem("myside-note"); sessionStorage.removeItem("myside-note"); } catch (_) {}
  const [l1, email] = field("אימייל", { id: "lu", type: "email", autocomplete: "username" });
  const [l2, pw] = field("סיסמה", { id: "lp", type: "password", autocomplete: "current-password" });
  const err = errBox(); if (note === "idle") err.textContent = remOn() ? "נותקתם אחרי 12 שעות בלי פעילות. היכנסו שוב." : "נותקתם אחרי 30 דקות בלי פעילות. היכנסו שוב.";
  if (note === "revoked") err.textContent = "החיבור במכשיר הזה הסתיים (למשל מנהל ניתק אותו). היכנסו שוב עם סיסמה וקוד.";
  const forgot = el("button", { type: "button", class: "qbtn", onclick: async () => {
    if (!email.value) { err.textContent = "הקלידו אימייל ואז לחצו שוב."; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname });
    if (error && /rate limit|too many|seconds/i.test(error.message || "")) { err.textContent = heError(error); return; }
    forgotStep(email.value.trim());
  } }, "שכחתי סיסמה");
  card("כניסה למרכז המכירות", "כל משתמש רואה את הדשבורד, הלידים והשכר שלו", l1, l2, err,
    el("button", { class: "btn brand", type: "submit" }, "כניסה"), forgot,
    el("div", { class: "login-note" }, "כניסה מאובטחת מול השרת, עם אימות דו-שלבי והרשאות לפי תפקיד. אין הרשמה עצמית."));
  onSubmit = async () => {
    err.textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
    pw.value = "";
    if (error) { err.textContent = heError(error); return; }
    route();
  };
  email.focus();
}

// Orel 2026-11-26: "שכחתי סיסמה" -> a code arrives in the mail, the person types it here and sets a new password by
// themselves (then the 2FA code as usual, then the new password: route -> codeStep -> passwordStep)
function forgotStep(addr) {
  const [l, code] = field("הקוד מהמייל", { id: "fc", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "10" });
  const err = errBox();
  card("איפוס סיסמה", `אם ${addr} רשום במערכת, נשלח אליו עכשיו מייל עם קוד. הקלידו אותו כאן (הקוד תקף ל-15 דקות).`, l, err,
    el("button", { class: "btn brand", type: "submit" }, "המשך"),
    el("button", { type: "button", class: "qbtn", onclick: () => loginStep() }, "חזרה לכניסה"));
  onSubmit = async () => {
    err.textContent = "";
    const { error } = await sb.auth.verifyOtp({ email: addr, token: code.value.replace(/\D/g, ""), type: "recovery" });
    code.value = "";
    if (error) { err.textContent = heError(error); return; }
    history.replaceState(null, "", location.pathname + "#type=recovery");
    route();
  };
  code.focus();
}

const rememberBox = () => {
  const i = el("input", { type: "checkbox", id: "lrem", checked: true, style: "width:18px;height:18px;min-height:0;margin:0;padding:0;flex:none;accent-color:#4fd1c5" });
  return [el("label", { for: "lrem", class: "login-rem", style: "display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:8px;cursor:pointer;font-size:14px;margin:2px 0 6px;text-align:start" }, i, "לזכור את המכשיר הזה (לא לבקש סיסמה וקוד שוב)"), i];
};
const codeField = () => field("קוד בן 6 ספרות", { id: "lc", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6}", maxlength: "6" });

function codeStep(factorId) {
  const [l, code] = codeField(); const err = errBox(); const [lr, rem] = rememberBox();
  card("אימות דו-שלבי", "הקלידו את הקוד מאפליקציית האימות בטלפון", l, lr, err, el("button", { class: "btn brand", type: "submit" }, "אימות"), signOutBtn());
  onSubmit = async () => {
    err.textContent = "";
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: code.value.trim() });
    code.value = "";
    if (error) { err.textContent = heError(error); return; }
    if (rem.checked) rememberComputer();
    route();
  };
  code.focus();
}

async function enrollStep() {
  const { data: f } = await sb.auth.mfa.listFactors();
  for (const x of f?.all || []) if (x.status !== "verified") await sb.auth.mfa.unenroll({ factorId: x.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "My Side" });
  if (error) return card("הגדרת אימות דו-שלבי", heError(error), signOutBtn());
  const [l, code] = codeField(); const err = errBox(); const [lr, rem] = rememberBox();
  card("הגדרת אימות דו-שלבי", "פעם אחת בלבד: מחברים אפליקציית אימות לחשבון",
    el("ol", { class: "login-steps" },
      el("li", {}, "מתקינים בטלפון את Google Authenticator."),
      el("li", {}, "באפליקציה לוחצים + ואז \"סריקת קוד QR\", וסורקים:")),
    el("img", { src: data.totp.qr_code, alt: "קוד QR לאימות דו-שלבי", class: "login-qr" }),
    el("details", {}, el("summary", {}, "לא מצליחים לסרוק? הקלדה ידנית"), el("code", { dir: "ltr" }, data.totp.secret)),
    l, lr, err, el("button", { class: "btn brand", type: "submit" }, "הפעלה"), signOutBtn());
  onSubmit = async () => {
    err.textContent = "";
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code: code.value.trim() });
    code.value = "";
    if (error) { err.textContent = heError(error); return; }
    if (rem.checked) rememberComputer();
    route();
  };
}

function joinStep(th, tt) {
  const err = errBox();
  card("יצירת חשבון במערכת My Side", "לחצו על הכפתור כדי ליצור את החשבון שלכם. אחר כך תבחרו סיסמה ותגדירו אימות דו־שלבי.", err, el("button", { class: "btn brand", type: "submit" }, "יצירת החשבון שלי"));
  onSubmit = async () => {
    err.textContent = "";
    const { error } = await sb.auth.verifyOtp({ token_hash: th, type: tt });
    if (error) { err.textContent = "הקישור כבר נוצל או שפג תוקפו (הוא תקף 15 דקות). בקשו מהמנהל קישור חדש."; return; }
    history.replaceState(null, "", location.pathname + "#type=" + tt);
    route();
  };
}

function passwordStep() {
  const [l1, pw] = field("סיסמה חדשה", { id: "np", type: "password", autocomplete: "new-password", minlength: "8" });
  const [l2, pw2] = field("שוב את אותה סיסמה", { id: "np2", type: "password", autocomplete: "new-password", minlength: "8" });
  const err = errBox();
  card("בחירת סיסמה", "לפחות 8 תווים. אפשר אותיות, מספרים וסימנים, בלי חובה לשלב", l1, l2, err, el("button", { class: "btn brand", type: "submit" }, "שמירה"));
  onSubmit = async () => {
    err.textContent = "";
    if (pw.value !== pw2.value) { err.textContent = "הסיסמאות לא זהות."; return; }
    const { error } = await sb.auth.updateUser({ password: pw.value });
    pw.value = pw2.value = "";
    if (error) { err.textContent = heError(error); return; }
    history.replaceState(null, "", location.pathname);
    route();
  };
}

// ---------------------------------------------------------------- data layer
// leads without their full note history (that comes per lead when its card opens): a few big pages instead of 80 MB
async function allLeads() {
  const out = [];
  for (let after = ""; ;) {
    const { data, error } = await sb.rpc("app_leads_page", { p_after: after, p_n: 3000 });
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("leads page");
    data.forEach(([id, d]) => out.push({ id, data: d }));
    if (data.length < 3000) return out;
    after = data[data.length - 1][0];
  }
}
async function all(table, cols, order) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select(cols).range(from, from + PAGE - 1);
    if (order) q = q.order(order);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

// The demo keeps time as "days from now" (next step, created) and "hours since" (last touch). In the live system those
// numbers were true at _ts; bring them to today (Israel calendar days) so "today", "late" and "new today" stay correct.
const IL_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" });   // one formatter: building one per lead cost ~1.6 s at login
const ilDay = (t) => IL_DAY.format(new Date(t));
const dayDiff = (a, b) => Math.round((Date.parse(ilDay(b)) - Date.parse(ilDay(a))) / 864e5);
// Orel 2026-11-18: Fireberry keeps the client's status and the meeting's status in two places, and the team sometimes
// updates only the meeting. "newer" = the meeting was booked / took place after the client's last status change, so its
// result is the current truth; "older" = the client's status changed after it (e.g. came back later as a new lead).
function meetOrder(l) {
  if (!l || !l.meet || !l.mst || !l.fb) return null;
  const m = l.meet, ref = String(l.fb.statusChangedAt || l.fb.createdAt || "").slice(0, 16);
  const at = [String(m.fbCreated || "").slice(0, 16), m.date ? m.date + "T" + (m.time || "00:00") : ""].filter(Boolean).sort().pop() || "";
  if (!ref || !at) return null;
  return at >= ref ? "newer" : "older";
}
// Orel 2026-11-24 ("לגבי משימה צעד הבא - בוא נבטל את זה. וניתן להם לקבוע משימות"): the screens no longer show the
// "next step" (l.next stays as data: stage logic, the calendar and the automations read it). What a client asked for
// that only an automation wrote there (Instagram / WhatsApp / "ביקש..." / a new meeting time) becomes a real task, once
// per text: l._nx keeps the last text that was turned into a task. The database does the same for its own writers (0090).
const NX_ASK = /ביקש|באינסטגרם|מאינסטגרם|מווטסאפ|מועד חדש|פגישה חדשה/;
function nxToTask(l) {
  return;   // Orel 2026-11-25 ("תפסיק לפתוח משימות לבד"): off, the team opens its own tasks (task-who.js, 0110)
  const n = l && l.next, tx = n && typeof n.text === "string" ? n.text.trim() : "";
  if (!tx || l.done || l._nx === tx || !NX_ASK.test(tx)) return;
  if (!Array.isArray(l.tasks)) l.tasks = [];
  if (l._nx === undefined && l.tasks.some((t) => t && t.text === tx)) { l._nx = tx; return; }   // turned into a task already (24/11 SQL)
  l.tasks.push({ id: "nx" + Date.now().toString(36), text: tx, type: ["call", "wa", "meeting", "mail"].includes(n.type) ? n.type : "call", d: typeof n.d === "number" ? Math.max(0, n.d) : 0, done: false });
  l._nx = tx;
}
function ageLead(l, now = Date.now()) {
  if (!l || typeof l !== "object") return;
  if (!l.next || typeof l.next !== "object") l.next = { d: 0, type: "call", text: "" };   // every screen reads l.next.d
  if (!Array.isArray(l.notes)) l.notes = [];
  // 2026-11-23 (Orel, "לידים חדשים" stopped opening): Instagram / Meta cards made on the server (0072 ig_take, IG-/ML-)
  // carry "created" as epoch milliseconds, while every screen reads it as "days ago". Keep the real time in createdAt
  // and turn created into days, so dates stay valid (an epoch here made the new-leads screen throw).
  if (typeof l.created === "number" && l.created > 1e11) {
    if (!l.createdAt) l.createdAt = new Date(l.created).toISOString();
    l.created = Math.max(0, dayDiff(l.created, now));
  } else if (typeof l.created === "number" && !Number.isFinite(l.created)) l.created = 0;
  const ts = Number(l._ts);
  if (ts > 0 && ts < now) {
    const d = dayDiff(ts, now);
    if (d > 0) {
      if (l.next && typeof l.next.d === "number") l.next.d -= d;
      // extra tasks kept as "days from now" age the same way (a task with a real date, t.at, is computed from it: task-time.js)
      if (Array.isArray(l.tasks)) l.tasks.forEach((t) => { if (t && !t.at && typeof t.d === "number") t.d -= d; });
      if (typeof l.created === "number") l.created += d;
    }
    if (typeof l.touch === "number") l.touch += (now - ts) / 36e5;
  }
  l._ts = now;
}
let DB = null;
const notesReq = new Set();  // leads whose full notes were asked for
// notes that came from the server; any other note object without a time is new (written here) and gets one, so the
// server keeps all notes in true time order (Fireberry's and ours together)
const knownNotes = new WeakSet();
const knowNotes = (arr) => Array.isArray(arr) && arr.forEach((n) => n && typeof n === "object" && knownNotes.add(n));               // what the server has, as JSON strings, to diff against
const dbEvents = new Map();  // event object -> server id
async function loadAll() {
  LIVE.loadedAt = Date.now();
  const [state, leads, events, fba, cdash] = await Promise.all([
    all("app_state", "key,data"), allLeads(), all("app_events", "id,data", "id"),
    // managers + office manager (marketing screens, 0058): real Fireberry facts for the analytics screens (null = screens fall back to the system's own events)
    isManager() || LIVE.profile?.role === "office" ? sb.rpc("fb_analytics").then((r) => (r.error || !r.data?.L?.length ? null : r.data), () => null) : null,
    // managers: the company dashboard numbers (Fireberry deals and meetings), so the control room counts deals the same way
    isManager() ? sb.rpc("company_dash").then((r) => (r.error || !r.data?.days ? null : r.data), () => null) : null,
  ]);
  LIVE.fba = fba;
  LIVE.cdash = cdash;
  // the baseline is taken AFTER ageing: bringing the day counters to today is not a change, so a login no longer rewrites
  // every lead (it did: ~12,000 updates per login). A lead that really changes is saved with its aged values and new _ts.
  leads.forEach((r) => ageLead(r.data));
  DB = { state: new Map(state.map((r) => [r.key, JSON.stringify(r.data)])), leads: new Map(leads.map((r) => [r.id, JSON.stringify(r.data)])) };
  leads.forEach((r) => knowNotes(r.data && r.data.notes));
  LIVE.seeded = state.length > 0;
  LIVE.raw = { state, leads, events };
}

const LEAD_EV = [];
function leadEvent(d, prevJson) {
  try {
    if (!d || !d.id || LEAD_EV.length > 200) return;
    if (prevJson == null) { LEAD_EV.push({ kind: "new", id: d.id }); return; }
    const was = JSON.parse(prevJson), a = String((was && was.inqAt) || ""), b = String(d.inqAt || "");
    if (b && b > a) LEAD_EV.push({ kind: "back", id: d.id });
  } catch (_) { /* never block a refresh */ }
}
const LIVE = {
  me: null, profile: null, seeded: false, raw: null, fba: null, cdash: null,
  // called by the demo instead of reading localStorage. fresh = the demo's own default-state builder
  load(fresh) {
    const { state, leads, events } = LIVE.raw; LIVE.raw = null;
    let S;
    if (LIVE.seeded) {
      S = Object.fromEntries(state.map((r) => [r.key, r.data]));
      S.v = 3;
    } else {
      S = fresh();                            // first run: the demo's sample data, saved by a manager
      if (!isManager()) S.leads = [];         // others never get leads they are not allowed to see
    }
    if (LIVE.seeded || !isManager()) S.leads = leads.map((r) => r.data).sort((a, b) => (a._ord ?? 0) - (b._ord ?? 0));
    const ev = events.map((r) => { dbEvents.set(r.data, r.id); return r.data; });
    S.events = LIVE.seeded ? ev : (S.events || []).concat(ev);
    S.simDays = [];
    return S;
  },
  // a lead's full notes, once, when its card opens. cb redraws what shows them
  notes(l, cb) {
    if (!l || !l._nP || l._nAll || notesReq.has(l.id) || !DB) return;
    const id = l.id;
    notesReq.add(id);
    sb.rpc("app_lead_notes", { p_id: id }).then(({ data, error }) => {
      if (error || !Array.isArray(data)) { notesReq.delete(id); return; }
      const clean = DB.leads.get(id) === JSON.stringify(l);       // nothing unsaved on this lead
      const key = (n) => (n && n.fbId ? "f:" + n.fbId : n && n.tv ? "t:" + n.tv : JSON.stringify(n));
      const seen = new Map();
      data.forEach((n) => { const k = key(n); seen.set(k, (seen.get(k) || 0) + 1); });
      const extra = (l.notes || []).filter((n) => { const k = key(n), c = seen.get(k) || 0; if (c) { seen.set(k, c - 1); return false; } return true; });
      knowNotes(data);
      l.notes = data.concat(extra);
      l._nAll = 1;
      if (clean) DB.leads.set(id, JSON.stringify(l));
      try { cb && cb(); } catch (e) { console.warn("[live] notes redraw", e); }
    }, () => notesReq.delete(id));
  },
  meetOrder,
  // manager KPIs + live status feed (server checks manager + 2FA)
  async mgrKpis(from, to) { const { data, error } = await sb.rpc("mgr_kpis", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data; },
  // supplier board (0027; managers + Snir edit, a seller reads own clients)
  async supBoard() { const { data, error } = await sb.rpc("sup_board"); if (error) throw new Error(error.message); return data; },
  async supClients(q) { const { data, error } = await sb.rpc("sup_clients", { p_q: q || "" }); if (error) throw new Error(error.message); return data || []; },
  async supAssign(lead, sup, sent, due, note) { const { error } = await sb.rpc("sup_assign", { p_lead: lead, p_supplier: sup, p_sent: sent, p_due: due, p_note: note }); if (error) throw new Error(error.message); },
  async supSet(id, stage, due, note) { const { error } = await sb.rpc("sup_set", { p_id: id, p_stage: stage, p_due: due, p_note: note }); if (error) throw new Error(error.message); },
  // "נכסים יד 2" + "דשבורד מארק" (0100): one board for Mark and Snir; every write is an RPC, documents go to the private bucket y2-docs
  async y2Board() { const { data, error } = await sb.rpc("y2_board"); if (error) throw new Error(error.message); return data; },
  async y2Find(q) { const { data, error } = await sb.rpc("y2_find_clients", { p_q: q || "" }); if (error) throw new Error(error.message); return data || []; },
  async y2Rpc(fn, args) { if (!/^y2_(prop_save|prop_spec|share_make|share_list|prop_loc|doc_add|doc_del|client_save|match_save|task_save|task_done|task_postpone|msg|cfg_set)$/.test(fn)) throw new Error("bad rpc"); const { data, error } = await sb.rpc(fn, args || {}); if (error) throw new Error(error.message); return data; },
  async y2Upload(path, file) { const { error } = await sb.storage.from("y2-docs").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false }); if (error) throw new Error(error.message); },
  // 0171: Fireberry files of a client (Snir's clients), private bucket fb-files, 60-second signed link
  async fbFiles(lead) { const { data, error } = await sb.rpc("fb_files_of", { p_id: lead }); if (error) throw new Error(error.message); return data || []; },
  // 0174: files uploaded to a client (סקירה), private bucket lead-files: slot -> upload -> done
  async dphList(lead, alert) { const { data, error } = await sb.rpc("lf_list", { p_lead: lead || null, p_alert: alert == null ? null : alert }); if (error) throw new Error(error.message); return data || { items: [] }; },
  async dphSlot(lead, name, mime, bytes) { const { data, error } = await sb.rpc("lf_slot", { p_lead: lead, p_name: name || "", p_mime: mime, p_bytes: bytes }); if (error) throw new Error(error.message); return data; },
  async dphPut(path, file, mime) { const { error } = await sb.storage.from("lead-files").upload(path, file, { contentType: mime, upsert: false }); if (error) throw new Error(error.message); },
  async dphDone(id) { const { error } = await sb.rpc("lf_done", { p_id: id }); if (error) throw new Error(error.message); },
  async dphDel(id) { const { error } = await sb.rpc("lf_del", { p_id: id }); if (error) throw new Error(error.message); },
  async dphBlob(path) { const { data, error } = await sb.storage.from("lead-files").download(path); if (error) throw new Error(error.message); return data; },
  async fbFileUrl(path, name) { const { data, error } = await sb.storage.from("fb-files").createSignedUrl(path, 60, { download: name || true }); if (error) throw new Error(error.message); return data.signedUrl; },
  async y2DocUrl(path) { const { data, error } = await sb.storage.from("y2-docs").createSignedUrl(path, 600); if (error) throw new Error(error.message); return data.signedUrl; },
  async y2DocBlob(path) { const { data, error } = await sb.storage.from("y2-docs").download(path); if (error) throw new Error(error.message); return data; },
  // 0200: the client's property page: 30-day signed links for the photos / videos in the snapshot; WhatsApp from the official line (fn y2-share)
  async y2DocUrls(paths, secs) { const { data, error } = await sb.storage.from("y2-docs").createSignedUrls(paths, secs); if (error) throw new Error(error.message); return (data || []).map((x) => x.signedUrl || ""); },
  async y2ShareWa(body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/y2-share", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (r.status === 404 && !j.error) throw new Error("y2share_404");
    if (!r.ok && j.error) throw new Error(j.error);
    return j;
  },
  async y2DocRemove(path) { const { error } = await sb.storage.from("y2-docs").remove([path]); if (error) throw new Error(error.message); },
  async y2Ai(body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/y2-ai", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok || j.error || !j.ok) throw new Error(j.error || "y2ai_" + r.status);
    return j.out;
  },
  // "טיוטה בשפה של אור" on the גאנט שיווק screen (fn gantt-ai, 0130): returns { draft, score, missing }
  async ganttAi(body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/gantt-ai", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok || j.error || !j.ok) throw new Error(j.error || "ganttai_" + r.status);
    return j;
  },
  // "מהגאנט" on the גאנט שיווק screen (fn b44, 0132): Tohar's base44 Gantt tasks, read only
  async b44List() {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/b44", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify({ action: "list" }),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok || j.error || !j.ok) throw new Error(j.error || "b44_" + r.status);
    return j.tasks || [];
  },
  async supSave(id, kind, name, contact, note, active) { const { data, error } = await sb.rpc("sup_save_supplier", { p_id: id, p_kind: kind, p_name: name, p_contact: contact, p_note: note, p_active: active }); if (error) throw new Error(error.message); return data; },
  // the call center's month (counts only) against the telemeeting targets
  async centerMonth() { const { data, error } = await sb.rpc("center_month"); if (error) throw new Error(error.message); return data; },
  // personal dashboard: the logged-in person's own Fireberry rows (0026; server filters by persona)
  // "השכר שלי" (0056): the month's hours per persona (166 planned until the person or a manager updates it)
  // "היעד שלי" (0126): company-wide counts only (כניסות לליווי, סגירות) for the team's own targets
  async myGoal(from, to) { const { data, error } = await sb.rpc("my_goal", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data || {}; },
  async payHours(month) { const { data, error } = await sb.rpc("pay_hours_get", { p_month: month }); if (error) throw new Error(error.message); return data || {}; },
  async setPayHours(persona, month, hours) { const { error } = await sb.rpc("pay_hours_set", { p_persona: persona, p_month: month, p_hours: hours }); if (error) throw new Error(error.message); },
  async gcalBusy(from, to) { const { data, error } = await sb.rpc("gcal_busy_range", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data; },   // 0122
  async calTeam(from, to) { const { data, error } = await sb.rpc("cal_team", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data; },   // 0060
  // 0077: company-wide support agreements this month (as the home tile / team table) + the ones I own
  async myAgr(from, to, as) { const { data, error } = await sb.rpc("my_agr", { p_from: from, p_to: to, p_as: as || vaOn || null }); if (error) throw new Error(error.message); return data; },
  async myKpis(from, to, as) { const { data, error } = await sb.rpc("my_kpis", { p_from: from, p_to: to, p_as: as || vaOn || null }); if (error) throw new Error(error.message); return data; },
  // 8 statuses, stage 3 (0029): clients who bought an apartment per Fireberry's deals -> [[lead, day], ...]
  // דשבורד לקוחות בליווי (0039): every Fireberry deal of the clients I may see -> [[lead, deal, type, process, pname, project, projName, created, changed, owner], ...]
  async leadDeals() { const { data, error } = await sb.rpc("lead_deals"); if (error) throw new Error(error.message); return data || []; },
  // Snir's planner dashboard (0099): every יד 1 / יד 2 deal -> [deal, lead, dtype, process, created, bought, owner, meet status, meet seller, name]
  async fpDash() { const { data, error } = await sb.rpc("fp_dash"); if (error) throw new Error(error.message); return data || []; },
  async leadBought() { const { data, error } = await sb.rpc("lead_bought"); if (error) throw new Error(error.message); return data || []; },
  // client automations (0036): screen for managers, mode for admin, team alerts for everyone
  async lagAdmin() { const { data, error } = await sb.rpc("la_admin"); if (error) throw new Error(error.message); return data; },   // 0149 WhatsApp agent
  async lagSetMode(m) { const { data, error } = await sb.rpc("la_set_mode", { p_mode: m }); if (error) throw new Error(error.message); return data; },
  async lagFaqSave(p) { const { data, error } = await sb.rpc("la_faq_save", { p }); if (error) throw new Error(error.message); return data; },
  async lagQSave(q, ok) { const { data, error } = await sb.rpc("la_questions_save", { p_questions: q, p_ok: !!ok }); if (error) throw new Error(error.message); return data; },
  async lagLead(id) { const { data, error } = await sb.rpc("la_lead", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async autoAdmin() { const { data, error } = await sb.rpc("auto_admin"); if (error) throw new Error(error.message); return data; },
  async autoSetMode(m, ph) { const { data, error } = await sb.rpc("auto_set_mode", { p_mode: m, p_test_phone: ph || null }); if (error) throw new Error(error.message); return data; },
  async autoSetFlow(f, on) { const { error } = await sb.rpc("auto_set_flow", { p_flow: f, p_on: on }); if (error) throw new Error(error.message); },
  async autoTpls() { const { data, error } = await sb.rpc("auto_tpls"); if (error) throw new Error(error.message); return data; },
  async autoSetTpl(f, n, t, v) { const { error } = await sb.rpc("auto_set_tpl", { p_flow: f, p_n: n, p_tpl: t, p_vars: v }); if (error) throw new Error(error.message); },
  async autoSetStep(f, n, w, b, on) { const { error } = await sb.rpc("auto_set_step", { p_flow: f, p_n: n, p_wait: w, p_body: b, p_on: on }); if (error) throw new Error(error.message); },
  // 0094 follow-up: marketing consent per client (spam law) + a manager adds a client to the six-month follow-up
  async consentGet(lead) { const { data, error } = await sb.rpc("mkt_consent_get", { p_lead: lead }); if (error) throw new Error(error.message); return data; },
  async consentSet(lead, wa, mail, src, note) { const { data, error } = await sb.rpc("mkt_consent_set", { p_lead: lead, p_wa: wa, p_mail: mail, p_src: src, p_note: note || "" }); if (error) throw new Error(error.message); return data; },
  async fuEnroll(lead) { const { data, error } = await sb.rpc("fu_enroll", { p_lead: lead }); if (error) throw new Error(error.message); return data; },
  async autoSetVars(v) { const { error } = await sb.rpc("auto_set_vars", { p: v }); if (error) throw new Error(error.message); },
  // WhatsApp group for clients entering support (0047): screen + settings for managers, mode for admin
  async wgAdmin() { const { data, error } = await sb.rpc("wg_admin"); if (error) throw new Error(error.message); return data; },
  async wgSet(p) { const { error } = await sb.rpc("wg_set", { p }); if (error) throw new Error(error.message); },
  async wgSetGrpPhone(ph) { const { data, error } = await sb.rpc("wg_set_grp_phone", { p_phone: ph || null }); if (error) throw new Error(error.message); return data; },
  async wgSetMode(m, ph) { const { data, error } = await sb.rpc("wg_set_mode", { p_mode: m, p_test_phone: ph || null }); if (error) throw new Error(error.message); return data; },
  // 0095: videos into the support group: list + queue for managers, on/off for admin
  async gvAdmin() { const { data, error } = await sb.rpc("gv_admin"); if (error) throw new Error(error.message); return data; },
  async gvSetSteps(p) { const { error } = await sb.rpc("gv_set_steps", { p }); if (error) throw new Error(error.message); },
  async gvSetOn(on) { const { data, error } = await sb.rpc("gv_set_on", { p_on: !!on }); if (error) throw new Error(error.message); return data; },
  async hoAdmin() { const { data, error } = await sb.rpc("ho_admin"); if (error) throw new Error(error.message); return data; },
  async hoSet(p) { const { error } = await sb.rpc("ho_set", { p }); if (error) throw new Error(error.message); },
  async hoSetMode(m, ph, sh, ins) { const { data, error } = await sb.rpc("ho_set_mode", { p_mode: m, p_test_phone: ph || null, p_sh: sh, p_ins: ins }); if (error) throw new Error(error.message); return data; },
  async hoPaid(id) { const { data, error } = await sb.rpc("ho_paid", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async hoQueue(lead, kind) { const { data, error } = await sb.rpc("ho_queue", { p_lead: lead, p_kind: kind }); if (error) throw new Error(error.message); return data; },
  async wgQueue(lead) { const { data, error } = await sb.rpc("wg_queue", { p_lead: lead }); if (error) throw new Error(error.message); return data; },
  // 0076: the client's personal questionnaire link (30 days), for the "copy link" button in the client card
  // 0141: what a client answered so far in a questionnaire they did not finish (RLS: only who may see the client)
  async qPart(lead) { const { data, error } = await sb.from("q_partial").select("answers,n_ans,n_q,step,started_at,at,done_at").eq("lead", lead).maybeSingle(); if (error) throw new Error(error.message); return data || null; },
  async uiGet() { const { data, error } = await sb.rpc("my_ui_get"); if (error) throw new Error(error.message); return data || {}; },
  async uiSet(k, v) { const { data, error } = await sb.rpc("my_ui_set", { p_key: k, p_val: v }); if (error) throw new Error(error.message); return data || {}; },
  async qLink(lead) { const { data, error } = await sb.rpc("q_link_for", { p_lead: lead }); if (error) throw new Error(error.message); return data || ""; },
  async autoAlerts(since) { const { data, error } = await sb.rpc("auto_my_alerts", { p_since: since }); if (error) throw new Error(error.message); return data || { items: [] }; },
  // phone push for new leads (0039): status/key, register this device, remove it, send myself a test
  async pushStatus() { const { data, error } = await sb.rpc("push_status"); if (error) throw new Error(error.message); return data || {}; },
  async pushSubscribe(j, ua) { const { data, error } = await sb.rpc("push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: ua || "" }); if (error) throw new Error(error.message); return data; },
  async pushUnsubscribe(ep) { const { data, error } = await sb.rpc("push_unsubscribe", { p_endpoint: ep }); if (error) throw new Error(error.message); return data; },
  // ההתראות שלי (0138): my switches (or, for a manager, anyone's) and saving them
  async notifGet(u) { const { data, error } = await sb.rpc("notif_get", { p_user: u || null }); if (error) throw new Error(error.message); return data || null; },
  async notifSet(u, prefs, pre, qOn, qFrom, qTo) { const { data, error } = await sb.rpc("notif_set", { p_user: u || null, p_prefs: prefs || null, p_pre: pre == null ? null : pre, p_q_on: qOn == null ? null : qOn, p_q_from: qFrom == null ? null : qFrom, p_q_to: qTo == null ? null : qTo }); if (error) throw new Error(error.message); return data; },
  async pushTest() { const { data, error } = await sb.rpc("push_test"); if (error) throw new Error(error.message); return data; },
  // "הגיע?" an hour after a meeting (0041): meetings waiting for an answer, and the answer
  async meetDue() { const { data, error } = await sb.rpc("meet_due"); if (error) throw new Error(error.message); return data || { items: [] }; },
  async reschedDue() { const { data, error } = await sb.rpc("resched_due"); if (error) throw new Error(error.message); return data || { items: [] }; },
  async reschedDone(id, how) { const { data, error } = await sb.rpc("resched_done", { p_id: id, p_how: how }); if (error) throw new Error(error.message); return data; },
  async meetMark(id, a) { const { data, error } = await sb.rpc("meet_mark", { p_id: id, p_answer: a }); if (error) throw new Error(error.message); return data; },
  // closed deals for invoicing (0043): the list (Orel + Tohar + admins) and "הופקה חשבונית"
  // meeting recordings (0095): consent + start, upload one audio part to the private bucket, finish, list, transcript, Or's digest
  async mrCfg() { const { data, error } = await sb.rpc("mr_cfg"); if (error) throw new Error(error.message); return data || {}; },
  async mrStart(lead, kind, consent, mime) { const { data, error } = await sb.rpc("mr_start", { p_lead: lead, p_kind: kind, p_consent: consent, p_mime: mime || "" }); if (error) throw new Error(error.message); return data; },
  async mrPart(id, n, blob, secs) {
    const { error } = await sb.storage.from("meet-rec").upload(id + "/" + String(n).padStart(4, "0"), blob, { contentType: (blob.type || "audio/webm").split(";")[0], upsert: false });
    if (error && !/exists|Duplicate/i.test(error.message || "")) throw new Error(error.message);
    const r = await sb.rpc("mr_part", { p_id: id, p_n: n, p_secs: secs }); if (r.error) throw new Error(r.error.message); },
  async mrFinish(id, parts, secs, cancel) { const { data, error } = await sb.rpc("mr_finish", { p_id: id, p_parts: parts, p_secs: secs, p_cancel: !!cancel }); if (error) throw new Error(error.message); return data; },
  async mrScores(from, to) { const { data, error } = await sb.rpc("mr_scores", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data || []; },
  // pre-meeting brief (0148): who may use it, the client's latest brief, build one now
  async mbMe() { const { data, error } = await sb.rpc("mb_me"); if (error) throw new Error(error.message); return data || {}; },
  async mbGet(lead) { const { data, error } = await sb.rpc("mb_get", { p_lead: lead }); if (error) throw new Error(error.message); return data || null; },
  async mbRequest(lead) { const { data, error } = await sb.rpc("mb_request", { p_lead: lead }); if (error) throw new Error(error.message); return data || {}; },
  async mrList(lead) { const { data, error } = await sb.rpc("mr_list", { p_lead: lead }); if (error) throw new Error(error.message); return data || []; },
  async mrTranscript(id) { const { data, error } = await sb.rpc("mr_transcript", { p_id: id }); if (error) throw new Error(error.message); return data || {}; },
  async mrDigest(day) { const { data, error } = await sb.rpc("mr_digest", { p_day: day }); if (error) throw new Error(error.message); return data || {}; },
  async dealList() { const { data, error } = await sb.rpc("deal_list"); if (error) throw new Error(error.message); return data || {}; },
  async dealMark(id, how) { const { data, error } = await sb.rpc("deal_mark", { p_id: id, p_how: how }); if (error) throw new Error(error.message); return data; },
  async waAlerts(since) { const { data, error } = await sb.rpc("wa_my_alerts", { p_since: since }); if (error) throw new Error(error.message); return data || { items: [] }; },
  async leadWa(id) { const { data, error } = await sb.rpc("lead_wa", { p_id: id }); if (error) throw new Error(error.message); return data || []; },
  // search by note text (0092): server side, RLS keeps it to the leads this user may see
  // 0157 (Orel 29/11 "כולם רואים את כולם"): any team member finds and opens (read only) any client; lists stay "mine"
  // 0162 "יתרות לגבייה" (Nona, collect role; managers + office too): closed deals, payments in person only
  async collectList() { const { data, error } = await sb.rpc("collect_list"); if (error) throw new Error(error.message); return data || { items: [] }; },
  async collectPay(id, amount, method, on, note) { const { data, error } = await sb.rpc("collect_pay", { p_alert: id, p_amount: amount, p_method: method, p_on: on, p_note: note || null }); if (error) throw new Error(error.message); return data; },
  // 0170 שעון נוכחות (Tamara + Mor clock in/out; Orel/Or + Nona see the month). Hours only, no pay.
  async workMe() { const { data, error } = await sb.rpc("work_me"); if (error) throw new Error(error.message); return data || { can: false }; },
  async workStart() { const { data, error } = await sb.rpc("work_start"); if (error) throw new Error(error.message); return data; },
  async workStop(end) { const { data, error } = await sb.rpc("work_stop", { p_end: end || null }); if (error) throw new Error(error.message); return data; },
  async workMonth(m) { const { data, error } = await sb.rpc("work_month", { p_month: m || null }); if (error) throw new Error(error.message); return data || { people: [] }; },
  async workFix(id, s, e, note) { const { data, error } = await sb.rpc("work_fix", { p_id: id, p_start: s, p_end: e, p_note: note || null }); if (error) throw new Error(error.message); return data; },
  async workAdd(p, s, e, note) { const { data, error } = await sb.rpc("work_add", { p_persona: p, p_start: s, p_end: e, p_note: note || null }); if (error) throw new Error(error.message); return data; },
  async workReport(day, s, e, id) { const { data, error } = await sb.rpc("work_report", { p_day: day, p_start: s, p_end: e, p_id: id || null }); if (error) throw new Error(error.message); return data; },
  async workIn(day, s) { const { data, error } = await sb.rpc("work_in", { p_day: day, p_start: s }); if (error) throw new Error(error.message); return data; },
  async workOut(e) { const { data, error } = await sb.rpc("work_out", { p_end: e }); if (error) throw new Error(error.message); return data; },
  async workUnreport(id) { const { data, error } = await sb.rpc("work_unreport", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async workDel(id) { const { data, error } = await sb.rpc("work_del", { p_id: id }); if (error) throw new Error(error.message); return data; },
  // 0187 "גבייה מקבלן": developer fees per deal + project settings + payments from the developer
  async devList() { const { data, error } = await sb.rpc("dev_list"); if (error) throw new Error(error.message); return data || { items: [], projects: [], cands: [] }; },
  async devFeeSave(p) { const { data, error } = await sb.rpc("dev_fee_save", { p }); if (error) throw new Error(error.message); return data; },
  async devFeeCancel(id, on) { const { data, error } = await sb.rpc("dev_fee_cancel", { p_id: id, p_on: !!on }); if (error) throw new Error(error.message); return data; },
  async devPay(id, amount, method, on, note) { const { data, error } = await sb.rpc("dev_pay", { p_fee: id, p_amount: amount, p_method: method, p_on: on, p_note: note || null }); if (error) throw new Error(error.message); return data; },
  async devVoid(id) { const { data, error } = await sb.rpc("dev_void", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async devProjSave(p) { const { data, error } = await sb.rpc("dev_project_save", { p }); if (error) throw new Error(error.message); return data; },
  async collectVoid(id) { const { data, error } = await sb.rpc("collect_void", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async leadFind(q) { const { data, error } = await sb.rpc("lead_find", { p_q: q }); if (error) throw new Error(error.message); return Array.isArray(data) ? data : []; },
  async leadView(id) {
    const { data, error } = await sb.rpc("lead_view", { p_id: id }); if (error) throw new Error(error.message);
    if (!data || typeof data !== "object") return null;
    ageLead(data); data._ext = 1; data._nAll = 1; delete data._nP;
    extBase(data);
    return data;
  },
  // 0185 (Orel 1/12 "שכולם יוכלו לשנות את השם של הלקוח"): rename any client the person can open (server checks who)
  async leadRename(id, name) {
    if (vaOn) throw new Error("view_as");
    const { data, error } = await sb.rpc("lead_rename", { p_id: id, p_name: name }); if (error) throw new Error(error.message);
    const b = EXT_BASE.get(id); if (b && data && data.name) b.name = JSON.stringify(data.name);
    return data;
  },
  // 0169 (Orel 30/11): Tamara may change every client. A borrowed card is saved key by key through lead_save_ext.
  canEditAll: () => extEdit(),
  extDirty: (l) => !!(l && l._ext && extEdit() && extDiff(l)),
  async leadSearch(q) { const { data, error } = await sb.rpc("lead_search", { p_q: q, p_n: 20 }); if (error) throw new Error(error.message); return Array.isArray(data) ? data : []; },
  async leadCalls(id) { const { data, error } = await sb.rpc("lead_calls", { p_id: id }); if (error) throw new Error(error.message); return data || []; },
  // "החייאת לידים" (0052): per lead last outgoing / answered call and count, managers only
  async reviveCalls() { const { data, error } = await sb.rpc("revive_calls"); if (error) throw new Error(error.message); return data || {}; },
  // "החייאת לידים" blast (0053): dry run / enroll in the automation engine / history / stop (managers, 2FA)
  async reviveBlast(grp, ids, perDay, dry) { const { data, error } = await sb.rpc("revive_blast", { p_grp: grp, p_ids: ids, p_per_day: perDay, p_dry: dry }); if (error) throw new Error(error.message); return data || {}; },
  async reviveBlasts() { const { data, error } = await sb.rpc("revive_blasts"); if (error) throw new Error(error.message); return data || []; },
  async reviveTpls() { const { data, error } = await sb.rpc("revive_tpls"); if (error) throw new Error(error.message); return data || {}; },
  // edited blast text -> new template for Meta review (0055; Bulldog key stays on the server)
  async reviveTpl(action, grp, text) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/revive-tpl", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify({ action, grp, text }),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error(j.error || "tpl_" + r.status);
    return j;
  },
  async reviveBlastStop(id) { const { data, error } = await sb.rpc("revive_blast_stop", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async vcLastCalls() { const { data, error } = await sb.rpc("vc_last_calls"); if (error) throw new Error(error.message); return data || []; },
  async vcMetrics(from, to) { const { data, error } = await sb.rpc("vc_metrics", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data || []; },
  // company dashboard + targets (0017; server checks manager + 2FA)
  async igBoosts(from, to) { const { data, error } = await sb.rpc("ig_boosts", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data; },   // 0074
  async metaReport(from, to) {   // v2 (0070) with per-campaign Fireberry funnel; the 0061 report until 0070 is applied
    const r2 = await sb.rpc("meta_report2", { p_from: from, p_to: to }); if (!r2.error) return r2.data;
    if (!/meta_report2|function|schema cache/i.test(r2.error.message || "")) throw new Error(r2.error.message);
    const { data, error } = await sb.rpc("meta_report", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data; },
  // weekly campaign report (0150; server checks manager + 2FA; read only)
  async kwkList(n) { const { data, error } = await sb.rpc("kwk_list", { p_n: n || 4 }); if (error) throw new Error(error.message); return data; },
  async kwkPreview(to) { const { data, error } = await sb.rpc("kwk_preview", { p_to: to || null }); if (error) throw new Error(error.message); return data; },
  async setMetaSources(campaign, sources) { const { error } = await sb.rpc("set_meta_sources", { p_campaign: campaign, p_sources: sources }); if (error) throw new Error(error.message); },
  async setMetaSource(campaign, source) { const { error } = await sb.rpc("set_meta_source", { p_campaign: campaign, p_source: source }); if (error) throw new Error(error.message); },
  async companyDash() { const { data, error } = await sb.rpc("company_dash"); if (error) throw new Error(error.message); return data; },
  async setCompanyTarget(metric, monthly) { const { error } = await sb.rpc("set_company_target", { p_metric: metric, p_monthly: monthly }); if (error) throw new Error(error.message); },
  // "נשירה מליווי": the deals that entered support since 1.5.26 and what happened to each (0030; manager + 2FA)
  async companyDashFalls() { const { data, error } = await sb.rpc("company_dash_falls"); if (error) throw new Error(error.message); return data || []; },
  async companyDashRows(key, from, to) { const { data, error } = await sb.rpc("company_dash_rows", { p_key: key, p_from: from, p_to: to }); if (error) throw new Error(error.message); return data || []; },
  // AI call review (0021; server checks manager + 2FA)
  async callAi(from, to) { const { data, error } = await sb.rpc("ca_list", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data || []; },
  async mgrFeed(from, n) { const { data, error } = await sb.rpc("mgr_feed", { p_from: from, p_limit: n }); if (error) throw new Error(error.message); return data || []; },
  // digital signing through PowerDoc (0034 + edge function powerdoc; keys stay on the server)
  async esLinked() { const { data, error } = await sb.rpc("es_linked"); if (error) throw new Error(error.message); return data || []; },
  async esTemplates() { const { data, error } = await sb.rpc("es_templates_list"); if (error) throw new Error(error.message); return data || []; },
  async esTemplateSet(tpl, form, name, fmap) { const { error } = await sb.rpc("es_template_set", { p_tpl: tpl, p_form: form, p_name: name, p_fmap: fmap }); if (error) throw new Error(error.message); },
  async esContracts(id) { const { data, error } = await sb.from("app_leads").select("contracts:data->contracts").eq("id", id).maybeSingle(); if (error) throw new Error(error.message); return (data && data.contracts) || []; },
  async esCall(body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/powerdoc", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await r.json(); } catch (_) { /* empty */ }
    if (!r.ok) { const e = new Error(j.error || ("http " + r.status)); e.info = j; throw e; }
    return j;
  },
  async flushNow() { clearTimeout(saveTimer); await flush(); },
  // managers delete data rows (0059): server copies to the recycle bin first; nothing is written to Fireberry
  canDelete: () => isManager(),
  async mgrDelete(kind, lead, key, item, extra) {
    clearTimeout(saveTimer); await flush();
    const { data, error } = await sb.rpc("mgr_delete", { p_kind: kind, p_lead: lead, p_key: key ?? null, p_item: item ?? null, p_extra: extra ?? null });
    if (error) throw new Error(error.message);
    if (kind === "lead") DB.leads.delete(lead);
    if (data && data.data) ageLead(data.data);
    return data;
  },
  // merge two cards of the same person (0082; everyone since 0093, own cards only unless manager): drop is folded into keep on the server; undo from the recycle bin
  async mgrMerge(keep, drop) {
    clearTimeout(saveTimer); await flush();
    const { data, error } = await sb.rpc("mgr_merge", { p_keep: keep, p_drop: drop });
    if (error) throw new Error(error.message);
    DB.leads.delete(drop);
    if (data && data.data) ageLead(data.data);
    return data;
  },
  async mergeMap() { const { data, error } = await sb.rpc("lead_merge_map"); if (error) throw new Error(error.message); return data || []; },
  // after a delete / restore inside a lead: what the browser now holds is what the server has
  leadSynced(l) { if (DB && l && l.id) { knowNotes(l.notes); DB.leads.set(l.id, JSON.stringify(l)); } },
  // managers hand leads to a team member as "ליד חדש" (0064): rep/coord + status on the server, never in Fireberry
  canAssign: () => isManager(),
  async leadAssign(ids, to, fresh = true) {
    clearTimeout(saveTimer); await flush();
    const { data, error } = await sb.rpc("lead_assign", { p_ids: ids, p_to: to, p_fresh: !!fresh });
    if (error) throw new Error(error.message);
    return data || { n: 0, leads: [] };
  },
  // the team "deletes" a lead = it goes to Orel with a notification (0160); managers give it back. Never in Fireberry.
  async leadDelRequest(id, why) {
    clearTimeout(saveTimer); await flush();
    const { data, error } = await sb.rpc("lead_del_request", { p_id: id, p_why: why || null });
    if (error) throw new Error(error.message);
    DB.leads.delete(id);
    return data;
  },
  async leadDelReturn(id) {
    clearTimeout(saveTimer); await flush();
    const { data, error } = await sb.rpc("lead_del_return", { p_id: id });
    if (error) throw new Error(error.message);
    if (data && data.data) ageLead(data.data);
    return data;
  },
  async mgrRestore(id) {
    clearTimeout(saveTimer); await flush();
    const { data, error } = await sb.rpc("mgr_restore", { p_id: id });
    if (error) throw new Error(error.message);
    if (data && data.data) ageLead(data.data);
    return data;
  },
  async mgrTrash() {
    const { data, error } = await sb.from("app_trash").select("id,kind,lead_id,label,deleted_by_name,deleted_at,restored_at").order("deleted_at", { ascending: false }).limit(300);
    if (error) throw new Error(error.message);
    return data || [];
  },
  // "לידים חדשים": leads that reached the server after login (the Fireberry sync adds them every 5 minutes).
  // Only rows this browser does not hold yet; each one gets its baseline, so adding it to S.leads is not a change to save.
  // local (optional, 2026-11-19): id -> lead on screen. A lead that changed on the server since the last check (e.g. the
  // Fireberry sync: new owner, status, updated time) is returned too, but only when it has nothing unsaved here.
  async freshLeads(have, local) {
    const since = new Date((LIVE.freshAt || LIVE.loadedAt || Date.now()) - 10 * 60e3).toISOString(), started = Date.now();
    const ids = [], seenAt = LIVE.freshSeen || (LIVE.freshSeen = new Map());
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from("app_leads").select("id,updated_at").gt("updated_at", since).order("id").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      data.forEach((r) => {
        if (!have.has(r.id) && !DB.leads.has(r.id)) { ids.push(r.id); return; }
        const l = local && local.get(r.id);
        if (l && seenAt.get(r.id) !== r.updated_at && DB.leads.get(r.id) === JSON.stringify(l)) { ids.push(r.id); seenAt.set(r.id, r.updated_at); }
      });
      if (data.length < PAGE) break;
    }
    const out = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await sb.from("app_leads").select("id,data").in("id", ids.slice(i, i + 100));
      if (error) throw new Error(error.message);
      data.forEach((r) => {
        if (!r || !r.data || typeof r.data !== "object") return;
        const l = local && local.get(r.id);
        if (DB.leads.has(r.id) && !(l && DB.leads.get(r.id) === JSON.stringify(l))) return;   // new to us, or clean here
        try {   // one odd row must not fail the whole check
          leadEvent(r.data, DB.leads.get(r.id));
          ageLead(r.data);
          DB.leads.set(r.id, JSON.stringify(r.data));
          knowNotes(r.data.notes);
          out.push(r.data);
        } catch (e) { console.warn("[live] fresh lead skipped", r.id, e); }
      });
    }
    LIVE.freshAt = started;
    return out;
  },
  // "נכנס לכם ליד חדש" (Orel 2026-11-24): leads that reached this browser since the last look, whichever check brought them
  // (live-sync.js, new leads screen, my dashboard). kind 'new' = first time here, 'back' = a new inquiry from an existing card.
  takeLeadEvents() { const out = LEAD_EV.splice(0); return out; },
  myPersonas: () => (LIVE.profile && LIVE.profile.app_users) || [],
  // view-as: the screens keep working on the local copy, but nothing is queued for the server (leaving reloads the page)
  get viewAs() { return vaOn; },
  get viewAsBlockedAt() { return vaBlockAt; },
  async viewAsStart(id) { if (!isManager()) throw new Error("managers only"); await this.flushNow(); vaOn = id; },
  viewAsEnd() { pending = null; pendingLeads = null; clearTimeout(saveTimer); location.reload(); },
  save(S) { if (vaOn) { vaRefusedSave(); return; } pending = S; pendingLeads = null; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 250); },
  // a change that touches only this one lead (תכנון פיננסי record): the next save compares only this lead instead of all
  // ~12k (that full compare blocked typing for ~0.5 s). If a full save is already waiting, it stays a full save.
  saveLead(S, l) {
    if (vaOn) { vaRefusedSave(); return; }
    if (!pending) { pending = S; pendingLeads = new Set(); }
    if (pendingLeads) pendingLeads.add(l);
    clearTimeout(saveTimer); saveTimer = setTimeout(flush, 250);
  },
  logout,
  // speed probe rows (perf-probe.js, 0152): one small row per person every few minutes; failures are ignored
  perfLog(data) { if (vaOn || !LIVE.profile) return; try { sb.from("perf_log").insert({ data }).then(() => {}, () => {}); } catch (_) {} },
  // WhatsApp send through Bulldog (key stays on the server; the server picks the phone from the lead)
  async waSend(id, text, opener) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/wa-send", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(opener ? { lead: id, opener: opener === 'hi' ? 'hi' : true } : { lead: id, text }),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error(j.error || "send_" + r.status);
    return j;
  },
  // personal "אופניים, רכב, מטוס" PDF (0194): {lead, act:"mode"} or {lead, via, pdf}; the server picks phone/email and the test mode
  async flPdf(body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/fl-pdf", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error(j.error || "send_" + r.status);
    return j;
  },
  // Click2Call through Voice Center (0065): the server picks the number and the caller's extension
  // book a meeting in our system only (0068): the server checks access and free time again and saves it in app_meets
  async meetBook(b) {
    const { data, error } = await sb.rpc("meet_book", { p_lead: b.lead, p_type: b.type, p_owner: b.owner, p_date: b.date, p_time: b.time, p_dur: b.dur, p_zoom: !!b.zoom });
    if (error) { const m = String(error.message || ""); throw new Error(["busy", "has_meeting", "bad_time", "bad_owner", "bad_type", "rate_limited", "forbidden"].find((k) => m.includes(k)) || "error"); }
    return data;
  },
  // 0163: optional guest email -> Google invite from the seller's (or Orel's) calendar. '' clears it
  async meetGuest(id, email) {
    const { data, error } = await sb.rpc("meet_guest", { p_id: id, p_email: email || "" });
    if (error) { const m = String(error.message || ""); throw new Error(["bad_email", "rate_limited", "forbidden"].find((k) => m.includes(k)) || "error"); }
    return data;
  },
  // internal team meetings (0130): own table, never a client meeting, never counted; Google for each participant
  async teamMeetList(from, to) { const { data, error } = await sb.rpc("team_meet_list", { p_from: from, p_to: to }); if (error) throw new Error(error.message); return data; },
  async teamMeetBook(b) {
    const { data, error } = await sb.rpc("team_meet_book", { p_kind: b.kind, p_title: b.title, p_date: b.date, p_time: b.time, p_dur: b.dur, p_who: b.who, p_zoom: !!b.zoom, p_note: b.note || null });
    if (error) { const m = String(error.message || ""); throw new Error(["bad_time", "bad_who", "bad_kind", "rate_limited", "forbidden"].find((k) => m.includes(k)) || "error"); }
    return data;
  },
  // 0164: emails outside the office for an internal meeting -> Google invite (from whoever booked it, or Orel)
  async teamMeetGuests(id, emails) {
    const { data, error } = await sb.rpc("team_meet_guests", { p_id: id, p_emails: emails || [] });
    if (error) { const m = String(error.message || ""); throw new Error(["bad_email", "too_many", "rate_limited", "forbidden"].find((k) => m.includes(k)) || "error"); }
    return data;
  },
  // 0175: a recurring internal meeting (one row per occurrence, one recurring Google event)
  async teamMeetBookSeries(b) {
    const { data, error } = await sb.rpc("team_meet_book_series", { p_kind: b.kind, p_title: b.title, p_date: b.date, p_time: b.time, p_dur: b.dur, p_who: b.who, p_zoom: !!b.zoom, p_note: b.note || null, p_freq: b.freq, p_until: b.until });
    if (error) { const m = String(error.message || ""); throw new Error(["bad_time", "bad_until", "bad_freq", "bad_who", "bad_kind", "rate_limited", "forbidden"].find((k) => m.includes(k)) || "error"); }
    return data;
  },
  async teamMeetCancelSeries(id) { const { data, error } = await sb.rpc("team_meet_cancel_series", { p_id: id }); if (error) throw new Error(error.message); return data; },
  async teamMeetCancel(id) { const { error } = await sb.rpc("team_meet_cancel", { p_id: id }); if (error) throw new Error(error.message); return true; },
  async meetCancel(id) { const { error } = await sb.rpc("meet_cancel", { p_id: id }); if (error) throw new Error(error.message); return true; },
  // 0140: move a meeting booked here (same row: Google Calendar and the WhatsApp reminder follow it; notify = new details message)
  async meetMove(b) { const { data, error } = await sb.rpc("meet_move", { p_id: b.id, p_date: b.date, p_time: b.time, p_dur: b.dur, p_owner: b.owner || null, p_notify: !!b.notify }); if (error) throw new Error(error.message); return data; },
  // Google Calendar (0113 + Edge Function gcal): status, connect (Google consent page), disconnect
  async gcalMe() { const { data, error } = await sb.rpc("gcal_me"); if (error) return null; return data || null; },
  async gcal(action) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/gcal", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify({ action }),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error(j.error || "gcal_" + r.status);
    return j;
  },
  async c2cMe() { const { data, error } = await sb.rpc("c2c_me"); if (error) return null; return data || null; },
  async c2cCall(id) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/vc-click2call", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify({ lead: id }),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) throw new Error(j.error || "c2c_" + r.status);
    return j;
  },
  // AI for the feasibility screen (fz-ai): project files and web research, key stays on the server
  async fzAi(body) {
    const { data: { session } } = await sb.auth.getSession();
    const r = await guardedFetch(SUPABASE_URL + "/functions/v1/fz-ai", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok || j.error || !j.ok) throw new Error(j.error || "fzai_" + r.status);   // the server streams: errors come inside a 200
    return j.out;
  },
  // AI plan reading through the server (key stays on the server)
  async aiFetch(init) {
    const { data: { session } } = await sb.auth.getSession();
    return guardedFetch(SUPABASE_URL + "/functions/v1/ai-plan", {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, authorization: "Bearer " + (session?.access_token || "") },
      body: init.body,
    });
  },
};
const isManager = () => ["admin", "manager"].includes(LIVE.profile?.role);

let pending = null, pendingLeads = null, saveTimer = null, saving = null, warned = 0;
function warn(text) {
  if (Date.now() - warned < 4000) return; warned = Date.now();
  const t = $("#toast"); if (!t) return;
  t.textContent = text; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 3500);
}
function errText(e) {
  const m = String(e?.message || e?.code || e || "");
  if (/row-level security|permission|42501/i.test(m)) return "השינוי לא נשמר: אין לך הרשאה לשנות את זה.";
  if (/fetch|network/i.test(m)) return "השינוי לא נשמר: אין חיבור לשרת. בדקו את האינטרנט.";
  return "השינוי לא נשמר בשרת. נסו שוב.";
}

async function flush(now) {
  if (saving) { await saving; }
  if (!pending) return;
  const S = pending, only = pendingLeads; pending = null; pendingLeads = null;
  saving = push(S, only, now).catch((e) => { console.warn("[live] save failed", e); warn(errText(e)); }).finally(() => { saving = null; });
  await saving;
}

async function inBatches(items, fn, n = 8) {
  for (let i = 0; i < items.length; i += n) await Promise.all(items.slice(i, i + n).map(fn));
}

// 2026-11-29 (Mor: "the system is slow"): a full save compares every lead (~12k JSON.stringify, ~0.3 s on a fast PC,
// over 1 s on an older phone) and froze every click that saves. The compare now gives the browser a turn every ~8 ms,
// so taps and typing stay smooth; the result is the same. pagehide still saves in one go (no time to wait).
const yieldTurn = () => (globalThis.scheduler && typeof scheduler.yield === "function") ? scheduler.yield()
  : new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
// ---- 0169: borrowed cards (lead_view) that Tamara may change. EXT_BASE = what the server had, per key, when it opened.
const EDIT_ALL = ["shiran"];   // = private.edit_all_personas() on the server (the server decides; this only shows it)
const EXT_SKIP = new Set(["_ext", "_nAll", "_nP", "id", "rep", "coord", "tw", "asg", "delreq", "sOff", "fb", "fbx"]);
const EXT_BASE = new Map();
function extEdit() { return !vaOn && ((LIVE.profile && LIVE.profile.app_users) || []).some((p) => EDIT_ALL.includes(p)); }
function extBase(l) { const b = {}; Object.keys(l).forEach((k) => { if (!EXT_SKIP.has(k)) b[k] = JSON.stringify(l[k]); }); EXT_BASE.set(l.id, b); }
function extDiff(l) {
  const b = EXT_BASE.get(l.id); if (!b) return null;
  const set = {}, del = []; let n = 0;
  Object.keys(l).forEach((k) => { if (EXT_SKIP.has(k)) return; const j = JSON.stringify(l[k]); if (j !== undefined && j !== b[k]) { set[k] = l[k]; n++; } });
  Object.keys(b).forEach((k) => { if (!(k in l) || l[k] === undefined) { del.push(k); n++; } });
  return n ? { set, del } : null;
}
async function extSave(l, errors) {
  const d = extDiff(l); if (!d) return;
  const { data, error } = await sb.rpc("lead_save_ext", { p_id: l.id, p_set: d.set, p_del: d.del });
  if (error) { errors.push(error); return; }
  const b = EXT_BASE.get(l.id) || {};
  Object.keys(d.set).forEach((k) => { b[k] = JSON.stringify(d.set[k]); }); d.del.forEach((k) => { delete b[k]; });
  // a task she gave herself makes the client hers to see (data.tw): from now on it is an ordinary client in her lists
  const tw = data && Array.isArray(data.tw) ? data.tw : [];
  if (tw.some((p) => ((LIVE.profile && LIVE.profile.app_users) || []).includes(p))) {
    l.tw = tw; delete l._ext; EXT_BASE.delete(l.id); DB.leads.set(l.id, JSON.stringify(l));
  }
}
async function push(S, only, now) {
  const errors = [];
  const run = async (p) => { const { error } = await p; if (error) errors.push(error); return !error; };
  // lead-only save: just those leads, and only when each one is an existing row (else the full path places/inserts it)
  if (only && [...only].some((l) => !l || !l.id || l._ord == null || !DB.leads.has(l.id))) only = null;

  // ---- leads
  const seen = new Set(), up = [], had = new Set(DB.leads.keys()), extUp = [];
  const L = only ? [...only] : (S.leads || []).slice();
  let t0 = performance.now();
  for (let i = 0; i < L.length; i++) {
    if (!now && performance.now() - t0 > 8) { await yieldTurn(); t0 = performance.now(); }
    const l = L[i];
    if (l && l._ext && extEdit()) { extUp.push(l); continue; }   // 0169: Tamara changes any client, key by key
    if (!l || !l.id || l._ext) continue;           // another person's client opened read only (0157): never saved from here
    if (l._ord == null) {                          // new lead: place it where the demo put it
      const prev = L[i - 1]?._ord, next = L.slice(i + 1).find((x) => x._ord != null)?._ord;
      l._ord = prev == null ? (next == null ? i : next - 1) : next == null ? prev + 1 : (prev + next) / 2;
    }
    seen.add(l.id);
    nxToTask(l);
    if (Array.isArray(l.notes)) for (const n of l.notes) {
      if (n && typeof n === "object" && !knownNotes.has(n)) { if (!n.at) n.at = new Date().toISOString(); knownNotes.add(n); }
    }
    const j = JSON.stringify(l);
    if (DB.leads.get(l.id) !== j) up.push({ id: l.id, data: l, j });
  }
  // new rows: batch insert. existing rows: update only the data column (users may not rename ids)
  const ins = up.filter((x) => !DB.leads.has(x.id)), upd = up.filter((x) => DB.leads.has(x.id));
  for (let i = 0; i < ins.length; i += 200) {
    const chunk = ins.slice(i, i + 200);
    if (await run(sb.from("app_leads").insert(chunk.map(({ id, data }) => ({ id, data })))))
      chunk.forEach((x) => DB.leads.set(x.id, x.j));
  }
  await inBatches(upd, (x) => run(sb.from("app_leads").update({ data: x.data }).eq("id", x.id)).then((ok) => ok && DB.leads.set(x.id, x.j)));
  for (const l of extUp) await extSave(l, errors);
  if (only) { if (errors.length) throw errors[0]; return; }
  // a lead counts as removed only if it was here when the save started and is not on the screen now either
  // (the compare yields, so a sync may have added a lead meanwhile)
  const onScreen = new Set((S.leads || []).map((l) => l && l.id));
  const gone = [...DB.leads.keys()].filter((id) => had.has(id) && !seen.has(id) && !onScreen.has(id));
  if (gone.length && isManager()) {
    for (let i = 0; i < gone.length; i += 200) {
      const chunk = gone.slice(i, i + 200);
      if (await run(sb.from("app_leads").delete().in("id", chunk))) chunk.forEach((id) => DB.leads.delete(id));
    }
  }

  // ---- other state keys
  const keys = Object.keys(S).filter((k) => !LOCAL_KEYS.has(k));
  const changed = keys.map((k) => [k, JSON.stringify(S[k] ?? null)]).filter(([k, j]) => DB.state.get(k) !== j);
  const sIns = changed.filter(([k]) => !DB.state.has(k)), sUpd = changed.filter(([k]) => DB.state.has(k));
  if (sIns.length) {
    const rows = sIns.map(([key, j]) => ({ key, data: JSON.parse(j) }));
    if (await run(sb.from("app_state").insert(rows))) sIns.forEach(([k, j]) => DB.state.set(k, j));
    else await inBatches(sIns, ([key, j]) => run(sb.from("app_state").insert({ key, data: JSON.parse(j) })).then((ok) => ok && DB.state.set(key, j)));
  }
  await inBatches(sUpd, ([key, j]) => run(sb.from("app_state").update({ data: JSON.parse(j) }).eq("key", key)).then((ok) => ok && DB.state.set(key, j)));
  const removed = [...DB.state.keys()].filter((k) => !(k in S));
  if (removed.length && isManager() && await run(sb.from("app_state").delete().in("key", removed))) removed.forEach((k) => DB.state.delete(k));

  // ---- events: insert real (non-simulated) new ones; a manager's reset removes the old ones
  const evs = S.events || [];
  const fresh = evs.filter((e) => e && !e.sim && !dbEvents.has(e));
  if (fresh.length) {
    const { data, error } = await sb.from("app_events").insert(fresh.map((e) => ({ data: e }))).select("id");
    if (error) errors.push(error); else fresh.forEach((e, i) => dbEvents.set(e, data[i].id));
  }
  if (isManager()) {
    const live = new Set(evs);
    const stale = [...dbEvents].filter(([e]) => !live.has(e)).map(([e, id]) => [e, id]);
    for (let i = 0; i < stale.length; i += 200) {
      const chunk = stale.slice(i, i + 200);
      if (await run(sb.from("app_events").delete().in("id", chunk.map((x) => x[1])))) chunk.forEach(([e]) => dbEvents.delete(e));
    }
  }
  if (errors.length) throw errors[0];
}

window.addEventListener("pagehide", () => { if (pending) flush(true); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && pending) flush(true); });
document.addEventListener("click", (e) => { if (e.target.closest("[data-live-print]")) window.print(); });

// the server session was deleted (manager disconnected this device) or can no longer be refreshed: back to the login screen
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT" && started && !loggingOut) setTimeout(() => logout("revoked")); });
route().catch((e) => { console.error(e); card("כניסה למרכז המכירות", heError(e), signOutBtn()); });
