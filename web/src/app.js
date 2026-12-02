// My Side live app: secure login (password + mandatory TOTP), client list by permission,
// audited client card, notes, manager export, admin user management.
// All authorization is enforced in the database (RLS + audited functions). The UI only reflects it.
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://xinyjqjlkxhryzzclgze.supabase.co";
const SUPABASE_KEY = "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0"; // publishable: safe in browser, RLS protects data
const IDLE_MINUTES = 30;

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, storage: window.sessionStorage, autoRefreshToken: true, detectSessionInUrl: true },
});

const $ = (s) => document.querySelector(s);
const app = $("#app");
// who each login is inside the sales center (the demo's users). Shon has two: seller + coordinator.
const PERSONAS = [["orel", "אוראל (מנהל)"], ["or", "אור דמרי (מנהל)"], ["dana", "מור (מכירות)"], ["yossi", "שניר (מכירות + ליווי פיננסי)"], ["michal", "שון (מכירות)"], ["omer", "שון (מתאם)"], ["shiran", "תמרה (מתאמת)"]];
const ROLE_HE = { admin: "אדמין", manager: "מנהל", office: "מנהלת משרד", sales: "איש מכירות", coordinator: "מתאמת", finance: "מתכנן פיננסי" };

// ---------- safe DOM helper (no innerHTML with data) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
function screen(...kids) { app.replaceChildren(...kids); }
function msg(text, kind = "err") { return h("p", { class: `msg ${kind}`, role: kind === "err" ? "alert" : "status" }, text); }
function heError(e) {
  const m = String(e?.message || e || "");
  if (/Invalid login credentials/i.test(m)) return "אימייל או סיסמה שגויים.";
  if (/Invalid TOTP|invalid.*code|expired/i.test(m)) return "הקוד שגוי או שפג תוקפו. נסה שוב עם הקוד הנוכחי מהאפליקציה.";
  if (/not allowed|permission|denied/i.test(m)) return "אין לך הרשאה לפעולה הזו.";
  if (/weak|password/i.test(m)) return "הסיסמה חלשה מדי: לפחות 12 תווים, אותיות גדולות וקטנות באנגלית וספרות.";
  if (/rate limit|too many/i.test(m)) return "יותר מדי ניסיונות. המתן כמה דקות.";
  return "משהו השתבש. נסה שוב.";
}
const fmtDate = (d) => (d ? new Date(d).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : "");
function brand() { return h("img", { src: "logo.png", alt: "My Side", class: "logo" }); }

// ---------- idle logout ----------
let idleTimer;
function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => { await sb.auth.signOut({ scope: "local" }); route("idle"); }, IDLE_MINUTES * 60 * 1000);
}
["click", "keydown", "mousemove", "touchstart"].forEach((ev) => window.addEventListener(ev, armIdle, { passive: true }));

// ---------- router ----------
let busy = false;
async function route(reason) {
  if (busy) return; busy = true;
  try {
    const hash = new URLSearchParams(location.hash.slice(1));
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return loginScreen(reason === "idle" ? "נותקת אחרי חוסר פעילות. היכנס מחדש." : null);
    if (hash.get("type") === "invite" || hash.get("type") === "recovery" || reason === "recovery") return setPasswordScreen();
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.currentLevel !== "aal2") {
      const { data: f } = await sb.auth.mfa.listFactors();
      const totp = (f?.totp || []).find((x) => x.status === "verified");
      return totp ? challengeScreen(totp.id) : enrollScreen();
    }
    const { data: me, error } = await sb.rpc("my_profile");
    if (error || !me) return screen(card(brand(), msg("לא נמצא פרופיל משתמש. פנה לאדמין.")), logoutBtn());
    if (!me.active) return pendingScreen(me);
    armIdle();
    return mainScreen(me);
  } finally { busy = false; }
}
sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") setTimeout(() => route("recovery")); });

function card(...kids) { return h("main", { class: "card" }, ...kids); }
function logoutBtn() { return h("button", { class: "link", onclick: async () => { await sb.auth.signOut({ scope: "local" }); location.hash = ""; route(); } }, "יציאה"); }

// ---------- screens: auth ----------
function loginScreen(note) {
  const email = h("input", { type: "email", id: "email", autocomplete: "username", required: true, dir: "ltr" });
  const pw = h("input", { type: "password", id: "pw", autocomplete: "current-password", required: true, dir: "ltr" });
  const out = h("div");
  const form = h("form", { onsubmit: async (e) => {
      e.preventDefault(); out.replaceChildren();
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      pw.value = "";
      if (error) return out.append(msg(heError(error)));
      route();
    } },
    h("label", { for: "email" }, "אימייל"), email,
    h("label", { for: "pw" }, "סיסמה"), pw,
    h("button", { type: "submit" }, "כניסה"));
  const forgot = h("button", { class: "link", onclick: async () => {
      out.replaceChildren();
      if (!email.value) return out.append(msg("הקלד אימייל ואז לחץ שוב."));
      await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname });
      out.append(msg("אם האימייל קיים במערכת, נשלח אליו קישור לאיפוס.", "ok"));
    } }, "שכחתי סיסמה");
  screen(card(brand(), h("h1", {}, "כניסה למערכת"), note && msg(note, "ok"), form, out, forgot,
    h("p", { class: "fine" }, "הכניסה מוגנת באימות דו-שלבי. אין הרשמה עצמית: משתמשים חדשים מוזמנים על ידי אדמין.")));
  email.focus();
}

function codeInput() {
  return h("input", { inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6}", maxlength: "6", required: true, dir: "ltr", class: "code", id: "code" });
}

function challengeScreen(factorId) {
  const code = codeInput(); const out = h("div");
  screen(card(brand(), h("h1", {}, "אימות דו-שלבי"), h("p", {}, "הקלד את הקוד בן 6 הספרות מאפליקציית האימות."),
    h("form", { onsubmit: async (e) => {
        e.preventDefault(); out.replaceChildren();
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: code.value.trim() });
        code.value = "";
        if (error) return out.append(msg(heError(error)));
        route();
      } }, h("label", { for: "code" }, "קוד"), code, h("button", { type: "submit" }, "אימות")),
    out, logoutBtn()));
  code.focus();
}

async function enrollScreen() {
  const out = h("div");
  // remove stale unverified factors so enrollment can restart cleanly
  const { data: f } = await sb.auth.mfa.listFactors();
  for (const x of f?.all || []) if (x.status !== "verified") await sb.auth.mfa.unenroll({ factorId: x.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "My Side" });
  if (error) return screen(card(brand(), msg(heError(error)), logoutBtn()));
  const code = codeInput();
  screen(card(brand(), h("h1", {}, "הגדרת אימות דו-שלבי"),
    h("ol", {},
      h("li", {}, "פתח אפליקציית אימות בטלפון (Google Authenticator, Microsoft Authenticator או 1Password)."),
      h("li", {}, "סרוק את הקוד:"),
    ),
    h("img", { src: data.totp.qr_code, alt: "QR לאימות דו-שלבי", class: "qr" }),
    h("details", {}, h("summary", {}, "לא מצליח לסרוק? הקלדה ידנית"), h("code", { dir: "ltr" }, data.totp.secret)),
    h("p", {}, "3. הקלד את הקוד שמופיע באפליקציה:"),
    h("form", { onsubmit: async (e) => {
        e.preventDefault(); out.replaceChildren();
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code: code.value.trim() });
        code.value = "";
        if (error) return out.append(msg(heError(error)));
        route();
      } }, h("label", { for: "code" }, "קוד"), code, h("button", { type: "submit" }, "הפעלה")),
    out, logoutBtn()));
}

function setPasswordScreen() {
  const pw = h("input", { type: "password", id: "np", autocomplete: "new-password", required: true, minlength: "12", dir: "ltr" });
  const pw2 = h("input", { type: "password", id: "np2", autocomplete: "new-password", required: true, minlength: "12", dir: "ltr" });
  const out = h("div");
  screen(card(brand(), h("h1", {}, "בחירת סיסמה"),
    h("p", { class: "fine" }, "לפחות 12 תווים, עם אותיות גדולות וקטנות באנגלית וספרות."),
    h("form", { onsubmit: async (e) => {
        e.preventDefault(); out.replaceChildren();
        if (pw.value !== pw2.value) return out.append(msg("הסיסמאות לא זהות."));
        const { error } = await sb.auth.updateUser({ password: pw.value });
        pw.value = pw2.value = "";
        if (error) return out.append(msg(heError(error)));
        history.replaceState(null, "", location.pathname);
        route();
      } }, h("label", { for: "np" }, "סיסמה חדשה"), pw, h("label", { for: "np2" }, "שוב"), pw2, h("button", { type: "submit" }, "שמירה")),
    out));
}

function pendingScreen(me) {
  screen(card(brand(), h("h1", {}, `שלום ${me.full_name}`),
    msg("החשבון שלך עדיין לא הופעל. אדמין צריך לאשר אותו ולהגדיר לך תפקיד.", "ok"), logoutBtn()));
}

// ---------- main app ----------
let ME;
async function mainScreen(me) {
  ME = me;
  const tabs = [["clients", "לקוחות"]];
  if (me.role === "admin") tabs.push(["users", "משתמשים"], ["fireberry", "Fireberry"], ["audit", "יומן ביקורת"]);
  const nav = h("nav", { class: "tabs" }, tabs.map(([k, t]) => h("button", { "data-tab": k, onclick: () => show(k) }, t)));
  const body = h("section", { id: "body" });
  screen(h("header", { class: "top" }, brand(),
      h("div", { class: "who" }, h("strong", {}, me.full_name), " · ", ROLE_HE[me.role] || me.role), logoutBtn()),
    nav, body);
  async function show(k) {
    nav.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.tab === k));
    body.replaceChildren(h("p", { class: "fine" }, "טוען…"));
    if (k === "clients") await clientsView(body);
    if (k === "users") await usersView(body);
    if (k === "audit") await auditView(body);
    if (k === "fireberry") await fireberryView(body);
  }
  show("clients");
}

async function clientsView(body) {
  const { data, error } = await sb.from("clients")
    .select("id, full_name, phone, lead_stage, process_status, city, owner_id")
    .order("full_name").limit(500);
  if (error) return body.replaceChildren(msg(heError(error)));
  const q = h("input", { type: "search", placeholder: "חיפוש לפי שם או טלפון", class: "search" });
  const tbody = h("tbody");
  const render = () => {
    const t = q.value.trim();
    tbody.replaceChildren(...data.filter((c) => !t || c.full_name.includes(t) || (c.phone || "").includes(t)).map((c) =>
      h("tr", { tabindex: "0", onclick: () => clientCard(body, c.id), onkeydown: (e) => e.key === "Enter" && clientCard(body, c.id) },
        h("td", {}, c.full_name), h("td", { dir: "ltr" }, c.phone || ""), h("td", {}, c.lead_stage || ""), h("td", {}, c.process_status || ""), h("td", {}, c.city || ""))));
  };
  q.addEventListener("input", render);
  const tools = h("div", { class: "tools" }, q, h("span", { class: "fine" }, `${data.length} לקוחות שמותר לך לראות`));
  if (ME.role === "admin" || ME.role === "manager") tools.append(h("button", { class: "secondary", onclick: exportCsv }, "ייצוא (נרשם ביומן)"));
  body.replaceChildren(tools,
    data.length ? h("table", {}, h("thead", {}, h("tr", {}, ["שם", "טלפון", "שלב ליד", "סטטוס תהליך", "עיר"].map((x) => h("th", {}, x)))), tbody)
                : h("p", { class: "empty" }, "אין לקוחות להצגה. הנתונים מ-Fireberry עוד לא חוברו."));
  render();
}

async function clientCard(body, id) {
  const { data: c, error } = await sb.rpc("open_client", { cid: id });
  if (error) return body.replaceChildren(msg(heError(error)));
  const fin = h("div");
  const acts = h("ul", { class: "acts" });
  const note = h("textarea", { maxlength: "4000", rows: "3", placeholder: "הערה, שיחה או צעד הבא" });
  const kind = h("select", {}, [["note", "הערה"], ["call", "שיחה"], ["next_step", "צעד הבא"], ["task", "משימה"]].map(([v, t]) => h("option", { value: v }, t)));
  const due = h("input", { type: "datetime-local" });
  const out = h("div");
  async function loadActs() {
    const { data } = await sb.from("activities").select("kind, body, due_at, created_at").eq("client_id", id).order("created_at", { ascending: false }).limit(50);
    acts.replaceChildren(...(data || []).map((a) => h("li", {}, h("span", { class: "tag" }, a.kind), " ", a.body, " ", h("span", { class: "fine" }, fmtDate(a.created_at), a.due_at ? ` · עד ${fmtDate(a.due_at)}` : ""))));
  }
  body.replaceChildren(
    h("button", { class: "link", onclick: () => clientsView(body) }, "→ חזרה לרשימה"),
    h("h2", {}, c.full_name),
    h("dl", { class: "kv" },
      [["טלפון", c.phone], ["אימייל", c.email], ["שלב ליד", c.lead_stage], ["סטטוס תהליך", c.process_status], ["מקור", c.source], ["עיר", c.city], ["עודכן ב-Fireberry", fmtDate(c.fireberry_updated_at)]]
        .flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v || "—")])),
    h("button", { class: "secondary", onclick: async () => {
        fin.replaceChildren();
        const { data, error } = await sb.rpc("get_client_financials", { cid: id });
        if (error) return fin.append(msg(heError(error)));
        if (!data) return fin.append(h("p", { class: "fine" }, "אין נתונים פיננסיים."));
        fin.append(h("dl", { class: "kv" }, [["הכנסה חודשית", data.monthly_income], ["הון עצמי", data.equity], ["אישור משכנתא", data.mortgage_approval], ["הערות", data.notes]]
          .flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v == null ? "—" : typeof v === "number" ? v.toLocaleString("he-IL") : v)])));
      } }, "הצג נתונים פיננסיים (נרשם ביומן)"), fin,
    h("h3", {}, "פעילות"),
    h("form", { class: "row", onsubmit: async (e) => {
        e.preventDefault(); out.replaceChildren();
        if (!note.value.trim()) return;
        const { error } = await sb.from("activities").insert({ client_id: id, kind: kind.value, body: note.value.trim(), due_at: due.value ? new Date(due.value).toISOString() : null });
        if (error) return out.append(msg(heError(error)));
        note.value = ""; due.value = ""; loadActs();
      } }, kind, note, due, h("button", { type: "submit" }, "הוספה")),
    out, acts);
  loadActs();
}

async function exportCsv() {
  const { data, error } = await sb.rpc("export_clients", { max_rows: 500 });
  if (error) return alertBox(heError(error));
  const cols = ["full_name", "phone", "email", "lead_stage", "process_status", "source", "city"];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`; // CSV-injection safe
  const csv = "﻿" + [cols.join(","), ...data.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
  const a = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `myside-clients-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function alertBox(t) { const b = $("#body"); b && b.prepend(msg(t)); }

async function usersView(body) {
  const { data, error } = await sb.from("profiles").select("id, full_name, email, role, active, app_users, created_at").order("created_at");
  if (error) return body.replaceChildren(msg(heError(error)));
  const out = h("div");
  body.replaceChildren(
    h("p", { class: "fine" }, "הזמנת עובד חדש: מקלידים את המייל שלו ולוחצים \"צור קישור הזמנה\". לא נשלח מייל: מעתיקים את ההודעה ושולחים לו בווטסאפ. העובד יופיע כאן כלא-פעיל עד שתפעיל אותו."),
    inviteBox(),
    out,
    devicesBox(),
    h("table", {}, h("thead", {}, h("tr", {}, ["שם", "אימייל", "תפקיד", "פעיל", "מי במרכז המכירות", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, data.map((u) => {
        const role = h("select", { "aria-label": "תפקיד" }, Object.entries(ROLE_HE).map(([v, t]) => h("option", { value: v, selected: v === u.role }, t)));
        const active = h("input", { type: "checkbox", checked: u.active, "aria-label": "פעיל" });
        const self = u.id === ME.id;
        if (self) { role.disabled = true; active.disabled = true; }
        const pick = new Set(u.app_users || []);
        const personas = h("div", { class: "row" }, PERSONAS.map(([v, t]) => h("label", { class: "fine" },
          h("input", { type: "checkbox", checked: pick.has(v), onchange: (e) => e.target.checked ? pick.add(v) : pick.delete(v) }), " ", t)));
        return h("tr", {}, h("td", {}, u.full_name), h("td", { dir: "ltr" }, u.email || ""), h("td", {}, role), h("td", {}, active), h("td", {}, personas),
          h("td", {}, h("button", { class: "secondary", onclick: async () => {
              out.replaceChildren();
              if (!self) {
                const { error } = await sb.rpc("admin_set_user", { target: u.id, new_role: role.value, is_active: active.checked });
                if (error) return out.append(msg(heError(error)));
              }
              const { error } = await sb.rpc("admin_set_personas", { target: u.id, personas: [...pick] });
              out.append(error ? msg(/already belongs/.test(error.message) ? "המשתמש הזה במרכז המכירות כבר משויך לעובד אחר." : /manager persona/.test(error.message) ? "אוראל ואור דורשים תפקיד מנהל או אדמין." : heError(error)) : msg(`עודכן: ${u.full_name}`, "ok"));
            } }, "שמירה")));
      }))));
}

// "מכשירים מחוברים" (Orel 2026-11-26): after password + Google Authenticator code a browser stays signed in for good.
// Each such device is listed here; "ניתוק" deletes its server session (0127), so it needs password + code again (within 1 hour).
function deviceName(ua) {
  ua = ua || "";
  const os = /iPhone/.test(ua) ? "אייפון" : /iPad/.test(ua) ? "אייפד" : /Android/.test(ua) ? "אנדרואיד" : /Windows/.test(ua) ? "מחשב Windows" : /Mac OS X|Macintosh/.test(ua) ? "מחשב Mac" : "מכשיר";
  const br = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${os} · ${br}` : os;
}
function devicesBox() {
  const wrap = h("section", { class: "devices" }, h("h3", {}, "מכשירים מחוברים"), h("p", { class: "empty" }, "טוען…"));
  async function load() {
    const { data, error } = await sb.rpc("mgr_devices");
    const head = [h("h3", {}, "מכשירים מחוברים"),
      h("p", { class: "fine" }, "כל מכשיר שנכנס פעם אחת עם סיסמה וקוד מ-Google Authenticator נשאר מחובר קבוע. \"ניתוק\" מחייב באותו מכשיר סיסמה וקוד מחדש (תוך שעה לכל היותר). מתאים לטלפון שאבד או לעובד שעזב.")];
    if (error) return wrap.replaceChildren(...head, msg(heError(error)));
    const res = h("div");
    const act = async (fn, args, done) => { res.replaceChildren(); const { error } = await sb.rpc(fn, args); if (error) return res.append(msg(heError(error))); res.append(msg(done, "ok")); load(); };
    const byUser = new Map(); for (const d of data || []) { if (!byUser.has(d.user_id)) byUser.set(d.user_id, []); byUser.get(d.user_id).push(d); }
    wrap.replaceChildren(...head, res, (data || []).length ? h("table", {}, h("thead", {}, h("tr", {}, ["עובד", "מכשיר", "נכנס עם קוד", "פעילות אחרונה", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, [...byUser.values()].flatMap((list) => list.map((d, i) => h("tr", {},
        h("td", {}, i ? "" : d.full_name, i || list.length < 2 ? null : h("div", {}, h("button", { class: "link", onclick: () => act("mgr_revoke_user_devices", { target: d.user_id }, `כל המכשירים של ${d.full_name} נותקו`) }, `לנתק את כל ${list.length} המכשירים`))),
        h("td", {}, deviceName(d.device), d.is_current ? " (המכשיר הזה)" : ""),
        h("td", {}, fmtDate(d.signed_in_at)), h("td", {}, fmtDate(d.last_seen)),
        h("td", {}, d.is_current ? "" : h("button", { class: "secondary", onclick: () => act("mgr_revoke_device", { sid: d.session_id }, `${deviceName(d.device)} של ${d.full_name} נותק`) }, "ניתוק"))))))) : h("p", { class: "empty" }, "אין מכשירים מחוברים."));
  }
  load();
  return wrap;
}

function inviteBox() {
  const email = h("input", { type: "email", dir: "ltr", placeholder: "name@gmail.com", "aria-label": "מייל העובד" });
  const res = h("div");
  return h("form", { class: "row", onsubmit: async (e) => {
      e.preventDefault(); res.replaceChildren();
      const { data, error } = await sb.functions.invoke("invite-link", { body: { email: email.value.trim() } });
      if (error || !data?.link) return res.append(msg("לא הצלחנו ליצור קישור. בדקו את המייל ונסו שוב."));
      const text = `היי 👋 פתחנו מערכת מכירות חדשה ואני מצרף אותך.\nלוחצים על הקישור ← בוחרים סיסמה ← סורקים QR ב-Google Authenticator ← מקלידים את הקוד וזהו.\n${data.link}\n🔒 הקישור אישי וחד-פעמי, לא להעביר לאף אחד. נתקעת? תכתוב לי.`;
      const box = h("textarea", { rows: 6, readonly: true, dir: "rtl", class: "invite-text" }); box.value = text;
      res.append(box, h("button", { type: "button", class: "secondary", onclick: async () => { try { await navigator.clipboard.writeText(text); res.append(msg("הועתק. עכשיו מדביקים בווטסאפ של העובד.", "ok")); } catch (_) { box.select(); } } }, "העתקת ההודעה"));
    } }, email, h("button", { type: "submit" }, "צור קישור הזמנה"), res);
}

async function auditView(body) {
  const { data, error } = await sb.from("audit_log").select("at, actor_id, action, table_name, record_id").order("at", { ascending: false }).limit(200);
  if (error) return body.replaceChildren(msg(heError(error)));
  const { data: people } = await sb.from("profiles").select("id, full_name");
  const name = Object.fromEntries((people || []).map((p) => [p.id, p.full_name]));
  body.replaceChildren(h("p", { class: "fine" }, "200 הפעולות האחרונות. היומן נעול למחיקה ולעריכה."),
    h("table", {}, h("thead", {}, h("tr", {}, ["מתי", "מי", "פעולה", "טבלה", "רשומה"].map((x) => h("th", {}, x)))),
      h("tbody", {}, data.map((r) => h("tr", {}, h("td", {}, fmtDate(r.at)), h("td", {}, r.actor_id ? (name[r.actor_id] || r.actor_id.slice(0, 8)) : "סנכרון"), h("td", {}, r.action), h("td", {}, r.table_name || ""), h("td", { dir: "ltr", class: "fine" }, (r.record_id || "").slice(0, 8)))))));
}

route();

// ---------- Fireberry (read-only sync; the edge function can only READ from Fireberry) ----------
const STAGE_HE = [["new", "חדש"], ["noanswer", "אין מענה"], ["follow", "פולואפ"], ["contact", "נוצר קשר"], ["qualify", "בירור צרכים"], ["meeting", "פגישה"], ["proposal", "הצעה"], ["won", "נסגר"], ["lost", "לא רלוונטי"], ["invalid", "ליד לא תקין"], ["lostmeet", "לא רלוונטי אחרי פגישה"]];
const SOURCE_HE = [["fb", "פייסבוק"], ["google", "גוגל"], ["ig", "אינסטגרם"], ["ref", "הפניה"], ["web", "אתר"], ["webinar", "וובינר"]];
async function fbCall(mode) {
  const { data, error } = await sb.functions.invoke("fireberry-sync", { body: { mode } });
  if (error) { let t = ""; try { t = (await error.context.json()).error; } catch {} throw new Error(t || error.message); }
  return data;
}
const FB_ERR = { no_token: "המפתח של Fireberry עוד לא נשמר ב-Supabase.", fireberry_auth_401: "Fireberry דחה את המפתח (401). כדאי להעתיק אותו שוב.", fireberry_auth_403: "למשתמש אין הרשאה (403).", fireberry_rate_limited: "Fireberry ביקש להאט. נסה שוב בעוד דקה.", unauthorized: "צריך להיות אדמין עם אימות דו-שלבי." };
async function fireberryView(body) {
  const { data: cfg, error } = await sb.from("fb_sync_config").select("*").eq("id", 1).single();
  if (error) return body.replaceChildren(msg(heError(error)));
  const out = h("div");
  const say = (t, kind) => out.replaceChildren(msg(t, kind));
  const fail = (e) => { const k = String(e.message || e).replace(/^blocked.*/, "blocked"); say(FB_ERR[k] || ("שגיאה: " + k)); };
  const d = cfg.discovered;
  const sel = (opts, cur) => h("select", {}, h("option", { value: "" }, "—"), opts.map(([v, t]) => h("option", { value: v, ...(cur === v ? { selected: "" } : {}) }, t)));
  const maps = { stage: {}, source: {}, user: {} };
  const rows = (list, kind, opts, cur) => list.map((x) => { const s = sel(opts, cur[x.value ?? x.id]); maps[kind][x.value ?? x.id] = s;
    return h("tr", {}, h("td", {}, x.name || x.value || x.id), h("td", {}, s)); });
  const table = (title, head, trs) => trs.length ? [h("h3", {}, title), h("table", {}, h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), h("tbody", {}, trs))] : [];
  const collect = (kind) => Object.fromEntries(Object.entries(maps[kind]).filter(([, s]) => s.value).map(([k, s]) => [k, s.value]));
  async function saveCfg(enabled) {
    const { error } = await sb.rpc("admin_fb_config", { p_enabled: enabled, p_first_run_max: cfg.first_run_max, p_fields: cfg.fields,
      p_stage_map: collect("stage"), p_source_map: collect("source"), p_user_map: collect("user") });
    if (error) throw new Error(heError(error));
  }
  const btn = (t, fn, cls = "") => h("button", { class: cls, onclick: async (e) => { e.target.disabled = true; try { await fn(); } catch (x) { fail(x); } e.target.disabled = false; } }, t);
  body.replaceChildren(
    h("p", { class: "fine" }, "חיבור חד-כיווני מ-Fireberry לליד במערכת. הקוד מורשה רק לקרוא: חיפוש, רשימת שדות, ערכי סטטוס ושמות משתמשים. שום דבר לא נכתב ל-Fireberry."),
    h("p", {}, "מצב: ", h("strong", {}, cfg.enabled ? "סנכרון פעיל" : "סנכרון כבוי"),
      cfg.cursor_at ? ` · סונכרן עד ${fmtDate(cfg.cursor_at)}` : " · עוד לא נמשכו לידים",
      d ? ` · בדיקת חיבור אחרונה ${fmtDate(d.at)} (${d.fieldCount} שדות, ${(d.users || []).length} משתמשים)` : ""),
    h("div", { class: "tools" },
      btn("בדיקת חיבור (מבנה בלבד)", async () => { say("בודק…", "ok"); await fbCall("discover"); fireberryView(body); }),
      d ? btn("שמירת מיפוי", async () => { await saveCfg(cfg.enabled); say("נשמר.", "ok"); }, "secondary") : "",
      d ? btn(cfg.enabled ? "כיבוי סנכרון" : (cfg.cursor_at ? "הפעלת סנכרון" : `הפעלה ומשיכת ${cfg.first_run_max} לידים לבדיקה`), async () => {
        await saveCfg(!cfg.enabled);
        if (!cfg.enabled) { say("מושך…", "ok"); const r = await fbCall("sync"); say(`נמשכו ${r.fetched} · חדשים ${r.inserted} · עודכנו ${r.updated}`, "ok"); }
        setTimeout(() => fireberryView(body), 1500);
      }) : "",
      d && cfg.enabled ? btn("סנכרון עכשיו", async () => { say("מושך…", "ok"); const r = await fbCall("sync"); say(`נמשכו ${r.fetched} · חדשים ${r.inserted} · עודכנו ${r.updated}`, "ok"); }, "secondary") : ""),
    out,
    ...(d ? [
      ...table("סטטוס ב-Fireberry ← שלב במערכת", ["סטטוס", "שלב"], rows(d.picks?.status || [], "stage", STAGE_HE, cfg.stage_map || {})),
      ...table("מקור ב-Fireberry ← מקור במערכת", ["מקור", "מקור"], rows(d.picks?.source || [], "source", SOURCE_HE, cfg.source_map || {})),
      ...table("משתמש ב-Fireberry ← מי במרכז המכירות", ["משתמש", "תפקיד"], rows(d.users || [], "user", PERSONAS, cfg.user_map || {})),
    ] : []));
}
