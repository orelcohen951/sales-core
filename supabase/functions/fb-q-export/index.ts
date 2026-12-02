// One-off READ-ONLY export of questionnaire answers from Fireberry (Orel 2026-11-24: "לייצא את כל השאלון, את כל הדאטה של כולם מהפיירברי").
// Only POST /api/v3/query (read-only search) can be reached. Nothing is ever written to Fireberry or to our database.
// Caller: SQL (net.http_post) with the vault cron secret, checked by fb_check_cron, same as fireberry-sync.
// Body: { page: 1, pages: 4 } -> scans accounts pages page..page+pages-1 (500 each) and returns only the rows
// where at least one questionnaire field is filled, with the questionnaire fields only.
import { createClient } from "jsr:@supabase/supabase-js@2";

const FB = "https://api.fireberry.com";
const BASE = ["accountid", "accountname", "telephone1", "emailaddress1", "createdon", "statuscode", "originatingleadcode", "pcfsystemfield414", "pcfsystemfield413"];
const QF = [
  // before-meeting questionnaire (Fillout) + first questionnaire
  "pcfsystemfield445", "pcfsystemfield446", "pcfsystemfield461", "pcfsystemfield462", "pcfsystemfield463",
  "pcfsystemfield402", "pcfsystemfield403", "pcfsystemfield404", "pcfsystemfield431", "pcfsystemfield433", "pcfsystemfield434",
  "pcfsystemfield435", "pcfsystemfield436", "pcfsystemfield437", "pcfsystemfield438", "pcfsystemfield439", "pcfsystemfield440",
  "pcfsystemfield441", "pcfsystemfield442", "pcfsystemfield443", "pcfsystemfield444", "pcfsystemfield527", "pcfsystemfield528", "pcfsystemfield529",
  // profile fields the forms may fill
  "pcfsystemfield381", "pcfsystemfield260", "pcfsystemfield37", "pcfsystemfield39", "pcfsystemfield41", "pcfsystemfield27", "pcfsystemfield29",
  "pcfsystemfield31", "pcfsystemfield33", "pcfsystemfield35", "pcfsystemfield43", "pcfsystemfield49", "pcfsystemfield516", "pcfsystemfield23",
  "pcfsystemfield393", "pcfsystemfield392", "pcfsystemfield465", "pcfsystemfield466",
  // WANTED
  "pcfsystemfield531", "pcfsystemfield532", "pcfsystemfield533", "pcfsystemfield534", "pcfsystemfield535", "pcfsystemfield536", "pcfsystemfield537",
  "pcfsystemfield538", "pcfsystemfield541",
  // end-of-process survey + feedback
  "pcfsystemfield486", "pcfsystemfield487", "pcfsystemfield488", "pcfsystemfield489", "pcfsystemfield490", "pcfsystemfield491", "pcfsystemfield492",
  "pcfsystemfield493", "pcfsystemfield494", "pcfsystemfield514", "pcfsystemfield515",
];
const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret");
  if (!s) return json(403, { error: "forbidden" });
  const { data: ok } = await db.rpc("fb_check_cron", { s });
  if (ok !== true) return json(403, { error: "forbidden" });
  let b: any = {}; try { b = await req.json(); } catch { b = {}; }
  const page = Math.max(1, Math.min(60, parseInt(b.page) || 1)), pages = Math.max(1, Math.min(8, parseInt(b.pages) || 1));
  const token = (Deno.env.get("FIREBERRY_TOKEN") ?? "").trim();
  const out: any[] = []; let scanned = 0, last = false, keys: string[] = [];
  for (let n = page; n < page + pages; n++) {
    const r = await fetch(FB + "/api/v3/query", { method: "POST", headers: { tokenid: token, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ objectType: 1, fields: [...BASE, ...QF].map((name) => ({ name })), orderBy: [{ name: "createdon", order: "desc" }], pageNumber: n, pageSize: 500 }) });
    if (!r.ok) return json(502, { error: "fireberry_" + r.status, page: n, text: (await r.text()).slice(0, 300) });
    const j = await r.json(); const rows = (j?.data?.Data ?? j?.data ?? []) as any[]; scanned += rows.length;
    if (rows[0] && !keys.length) keys = Object.keys(rows[0]);
    for (const x of rows) {
      const filled = Object.entries(x).filter(([k, v]) => QF.some((q) => k === q || k.startsWith(q + "_") || k === q + "name") && v !== null && v !== "" && v !== false && v !== 0);
      if (filled.length) { const o: any = {}; for (const [k, v] of Object.entries(x)) if (v !== null && v !== "") o[k] = v; out.push(o); }
    }
    last = !!(j?.data?.IsLastPage ?? j?.isLastPage ?? rows.length < 500);
    if (last || !rows.length) break;
  }
  return json(200, { page, pages, scanned, last, keys, rows: out });
});
