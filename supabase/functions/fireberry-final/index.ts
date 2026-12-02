// Final move off Fireberry (Orel 2026-11-26: "אנחנו מסיימים לעבוד עם פיירברי" / "אל תפספס אף אחד").
// Separate from fireberry-sync so the live 30-second sync is not touched. READ-ONLY on Fireberry (same allowlist idea:
// only POST /api/v3/query). Called only from the database with the sync secret (vault), like fireberry-sync's cron.
//   {part:"accounts"}             every account vs the app: status, rep, coord (full lists, nothing written)
//   {part:"tasks"}                every task (object 10): counts per person / status / where it hangs, nothing written
//   {part:"tasks", apply:true}    + adds them to the clients' tasks via fb_apply_tasks (0141), new ones only
import { createClient } from "jsr:@supabase/supabase-js@2";

const FB = "https://api.fireberry.com";
const str = (v: unknown, max = 200) => (v == null ? "" : String(v).slice(0, max));
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function query(body: unknown) {
  const token = (Deno.env.get("FIREBERRY_TOKEN") ?? "").trim();
  if (!token) throw new Error("no_token");
  for (let i = 0; i < 4; i++) {
    const res = await fetch(FB + "/api/v3/query", { method: "POST", headers: { tokenid: token, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 1500 * (i + 1))); continue; }
    if (!res.ok) throw new Error(`fireberry_${res.status}`);
    return res.json();
  }
  throw new Error("fireberry_rate_limited");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret");
  if (!s) return json(403, { error: "forbidden" });
  const { data: ok } = await db.rpc("fb_check_cron", { s });
  if (ok !== true) return json(403, { error: "forbidden" });
  let body: any = {}; try { body = (await req.json()) ?? {}; } catch { body = {}; }
  const { data: cfg } = await db.from("fb_sync_config").select("*").eq("id", 1).single();
  if (!cfg) return json(500, { error: "no_config" });

  const userName = new Map<string, string>(((cfg.discovered?.users ?? []) as any[]).map((u) => [String(u.id).toLowerCase(), String(u.name)]));
  const who = (id: unknown) => { const k = str(id, 64).toLowerCase(); return k ? cfg.user_map?.[k] ?? null : null; };
  const whoX = (id: unknown) => { const w = who(id); if (w) return w; const k = str(id, 64).toLowerCase(); const nm = k ? userName.get(k) : "";
    return nm && nm !== "Admin Admin" ? "x:" + nm.trim().slice(0, 60) : null; };
  const lidOf = (v: unknown) => { const x = str(v, 64).toUpperCase(); return /^[A-Z0-9-]{1,64}$/.test(x) ? "FB-" + x : null; };
  const clean = (t: unknown) => str(t, 20000).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

  try {
    if (body.part === "accounts") {
      const F = cfg.fields ?? {};
      const app = new Map<string, any>();
      for (let from = 0; ; from += 2000) {
        const { data, error } = await db.rpc("fb_verify_snapshot", { p_from: from, p_n: 2000 });
        if (error) return json(500, { error: "db_" + (error.code ?? "read") });
        const rows = (data ?? []) as any[]; rows.forEach((r) => app.set(r.id, r)); if (rows.length < 2000) break;
      }
      const asg = new Set<string>();   // filled in SQL afterwards (service_role cannot read app_leads directly)
      const out: Record<string, any[]> = { missing: [], status: [], rep: [], coord: [] };
      const byStatus: Record<string, number> = {}, byRep: Record<string, number> = {}, byCoord: Record<string, number> = {};
      let seen = 0, changed = 0; const fbIds = new Set<string>();
      for (let n = 1; n <= 80; n++) {
        const r = await query({ objectType: 1, fields: ["accountid", F.status, F.rep, F.coord, F.owner, "modifiedon", "createdon"].map((name) => ({ name })),
          orderBy: [{ name: "createdon", order: "desc" }], pageNumber: n, pageSize: 500 });
        const rows = (r?.data ?? []) as any[];
        for (const x of rows) {
          const id = lidOf(x.accountid); if (!id || fbIds.has(id)) continue; fbIds.add(id); seen++;
          const st = str(x[F.status], 10), rep0 = whoX(x[F.rep]), c0 = whoX(x[F.coord]), coord0 = c0 === "michal" ? "omer" : c0, own = whoX(x[F.owner]);
          let rep = rep0, coord = coord0;
          if (!rep && !coord && own) { if (["shiran", "omer"].includes(own)) coord = own; else rep = own; }
          inc(byStatus, st || "-"); inc(byRep, rep ?? "-"); inc(byCoord, coord ?? "-");
          const a = app.get(id); if (!a) { out.missing.push({ id, status: st, created: str(x.createdon, 16) }); continue; }
          if (a.modifiedAt !== str(x.modifiedon, 40)) changed++;
          if (String(a.status ?? "") !== st) out.status.push({ id, app: a.status, fb: st });
          if (String(a.rep ?? "") !== String(rep ?? "")) out.rep.push({ id, app: a.rep, fb: rep, asg: asg.has(id) });
          if (String(a.coord ?? "") !== String(coord ?? "")) out.coord.push({ id, app: a.coord, fb: coord, asg: asg.has(id) });
        }
        if (r?.isLastPage || !rows.length) break;
      }
      const onlyApp = [...app.keys()].filter((k) => k.startsWith("FB-") && !fbIds.has(k));
      return json(200, { seen, inApp: app.size, changedSince: changed, byStatus, byRep, byCoord, onlyInApp: onlyApp.length, onlyAppIds: onlyApp.slice(0, 60), ...out });
    }

    // ---- tasks. The person a task is for ("מבצע" = ownerid) -> their login. Shon logs in as omer; Tohar and Mark (two
    // Fireberry users) have logins the lead mapping never needed. Anyone else keeps their Fireberry name (managers see those).
    const TP: Record<string, string> = { "09797c4c-6ee3-409f-8a68-bbadbcd57357": "tohar", "c6029b1e-b3d9-4674-b089-6daac1dea7f2": "mark",
      "9c3ba760-472f-4405-a679-e4b49452d2e3": "mark" };
    const tp = (id: unknown) => { const k = str(id, 64).toLowerCase(); if (!k) return null; const w = TP[k] ?? who(k); if (w) return w === "michal" ? "omer" : w;
      const nm = userName.get(k); return nm && nm !== "Admin Admin" ? "x:" + nm.trim().slice(0, 60) : null; };
    const ilToday = new Date(Date.now() + 2 * 36e5).toISOString().slice(0, 10);   // Israel winter time (UTC+2)
    const dd = (a: string) => Math.round((Date.parse(a.slice(0, 10)) - Date.parse(ilToday)) / 864e5);
    const fields = ["taskid", "subject", "description", "scheduledend", "statuscode", "ownerid", "createdby", "objectid", "objecttypecode",
      "createdon", "modifiedon", "tasktypecode", "pcfsystemfield342", "pcfsystemfield344"];
    const all: any[] = []; let pages = 0;
    for (let n = 1; n <= 200; n++) {
      const r = await query({ objectType: 10, fields: fields.map((name) => ({ name })), orderBy: [{ name: "createdon", order: "desc" }], pageNumber: n, pageSize: 500 });
      const rows = (r?.data ?? []) as any[]; all.push(...rows); pages = n; if (r?.isLastPage || !rows.length) break;
    }
    const seenT = new Set<string>(); let dup = 0;
    const rows = all.filter((x) => { const k = str(x.taskid ?? x._id, 64).toLowerCase(); if (!k || seenT.has(k)) { dup++; return false; } seenT.add(k); return true; });
    const accIds = [...new Set(rows.filter((x) => String(x.objecttypecode ?? "") === "1").map((x) => lidOf(x.objectid)).filter(Boolean) as string[])];
    const inApp = new Set<string>();
    // service_role has no direct grant on app_leads: the ids come from the same read-only snapshot RPC the verify uses
    const want = new Set(accIds);
    for (let from = 0; ; from += 2000) {
      const { data, error } = await db.rpc("fb_verify_snapshot", { p_from: from, p_n: 2000 });
      if (error) return json(500, { error: "db_" + (error.code ?? "read") });
      const rs = (data ?? []) as any[]; rs.forEach((r) => { if (want.has(r.id)) inApp.add(r.id); }); if (rs.length < 2000) break;
    }
    const sum = { pages, total: all.length, unique: rows.length, dup, open: 0, done: 0, noOwner: 0,
      byOwner: {} as Record<string, { open: number; done: number }>, byObj: {} as Record<string, number>, byYear: {} as Record<string, number>,
      noLead: [] as any[], leadNotInApp: [] as any[] };
    const put: any[] = [];
    // date range (Orel 26/11 on the old tasks): body.from / body.to = YYYY-MM-DD on the day the task was opened (Fireberry local);
    // body.openAll = every open task comes regardless of the range
    const ymd = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : "");
    const rFrom = ymd(body.from), rTo = ymd(body.to); let outOfRange = 0, notTeam = 0;
    for (const x of rows) {
      const tid = str(x.taskid ?? x._id, 64).toLowerCase(), done = str(x.statuscode, 4) === "10";
      const cday = str(x.createdon, 10);
      if (((rFrom && cday < rFrom) || (rTo && cday > rTo)) && !(body.openAll === true && !done)) { outOfRange++; continue; }
      const owner = tp(x.ownerid), oname = userName.get(str(x.ownerid, 64).toLowerCase()) ?? (str(x.ownerid, 64) || "-");
      // Orel 26/11 "מי שלא בצוות לא מעניין": teamOnly = only tasks of people with a login here
      if (body.teamOnly === true && (!owner || owner.startsWith("x:"))) { notTeam++; continue; }
      const otc = String(x.objecttypecode ?? "-"); inc(sum.byObj, otc); inc(sum.byYear, str(x.createdon, 4) || "-");
      done ? sum.done++ : sum.open++;
      const b = (sum.byOwner[oname.trim() + " -> " + (owner ?? "?")] ??= { open: 0, done: 0 }); done ? b.done++ : b.open++;
      if (!owner) sum.noOwner++;
      const brief = { task: tid, subject: str(x.subject, 80), owner: oname, at: str(x.scheduledend, 16), done, otc, obj: str(x.objectid, 64) };
      if (otc !== "1") { sum.noLead.push(brief); continue; }
      const lid = lidOf(x.objectid); if (!lid || !inApp.has(lid)) { sum.leadNotInApp.push(brief); continue; }
      const at = (str(x.scheduledend, 40) || str(x.createdon, 40)).slice(0, 16), desc = clean(x.description), subj = str(x.subject, 300).trim();
      const text = (subj && desc && !desc.startsWith(subj) ? subj + " · " + desc : subj || desc || "משימה מפיירברי").slice(0, 600);
      const t: Record<string, unknown> = { id: "fb-" + tid, text, type: str(x.tasktypecode, 4) === "5" ? "mail" : "call", at, d: at ? dd(at) : 0, done,
        fb: { id: tid, created: str(x.createdon, 16), createdBy: userName.get(str(x.createdby, 64).toLowerCase()) ?? "", owner: oname, modified: str(x.modifiedon, 16) } };
      if (owner) { t.by = owner; t.who = owner; }
      if (done) { t.doneAt = str(x.pcfsystemfield342, 16); t.doneBy = userName.get(str(x.pcfsystemfield344, 64).toLowerCase()) ?? ""; }
      // Orel's choice (card 26/11): a task already done goes to the client's history (notes, loaded when the card opens),
      // so login stays light; doneAs "tasks" keeps it as a done task instead
      if (done && body.doneAs !== "tasks") {
        const w = String(t.doneAt || at), by2 = String(t.doneBy || oname.trim());
        put.push({ lid, n: { t: w.length >= 16 ? `${w.slice(8, 10)}.${w.slice(5, 7)}.${w.slice(0, 4)} ${w.slice(11, 16)}` : w,
          x: `✓ משימה שהושלמה (פיירברי)${by2 && by2 !== "Admin Admin" ? " · " + by2 : ""}: ${text}${at ? " · יעד " + at.slice(8, 10) + "." + at.slice(5, 7) + "." + at.slice(0, 4) : ""}`,
          ch: "fb", fbId: "task-" + tid, at: w } });
      } else put.push({ lid, t });
    }
    let applied: Record<string, number> | null = null;
    if (body.apply === true) {
      applied = {};
      for (let i = 0; i < put.length; i += 400) {
        const { data, error } = await db.rpc("fb_apply_tasks", { p: put.slice(i, i + 400) });
        if (error) return json(500, { error: "db_" + (error.code ?? "error"), msg: str(error.message, 160), doneRows: i, applied });
        for (const [k, v] of Object.entries((data ?? {}) as Record<string, number>)) applied[k] = (applied[k] ?? 0) + (Number(v) || 0);
      }
    }
    const toAppByWho: Record<string, number> = {}; put.forEach((p) => inc(toAppByWho, p.n ? "history" : String(p.t.who ?? "?") + (p.t.done ? ":done" : ":open")));
    console.log(JSON.stringify({ part: "tasks", total: sum.total, toApp: put.length, applied }));
    return json(200, { ...sum, range: { from: rFrom, to: rTo, openAll: body.openAll === true, outOfRange, notTeam }, toApp: put.length, toAppByWho, applied });
  } catch (e) { return json(502, { error: String(e).replace(/[^a-z_0-9 :]/gi, "").slice(0, 120) }); }
});
