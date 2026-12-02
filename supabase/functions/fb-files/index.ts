// Fireberry files for Snir's clients (Orel 2026-11-30: "תמשוך קבצים מהפיירברי - רק ללקוחות של שניר.
// שים אותם בסקירה בהערות אופציה להוריד את הקבצים שלו").
// READ-ONLY on Fireberry. Fireberry keeps a record's files as notes (notetype 'file'); its own record screen lists them
// with POST /api/v2/record/1/<id>/stream {filters:["file"]} (a read). The file itself sits on c.fireberry.com.
// Called only from the database with the fb sync secret (vault fb_cron_secret), like fireberry-final:
//   {mode:"list"}                    Snir's clients (fb_files_snir_ids, 0171) -> file list into public.fb_files (new only)
//   {mode:"pull", limit?, noVideo?}  copy files not yet copied into the PRIVATE bucket fb-files (a batch per call)
//   {mode:"count"}                   how many listed / copied / failed
import { createClient } from "jsr:@supabase/supabase-js@2";

const FB = "https://api.fireberry.com";
const CDN = "https://c.fireberry.com/file/";
const GUID = /^[0-9a-fA-F-]{36}$/;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function stream(id: string, page: number) {
  if (!GUID.test(id)) throw new Error("bad id");
  const token = (Deno.env.get("FIREBERRY_TOKEN") ?? "").trim();
  if (!token) throw new Error("no_token");
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${FB}/api/v2/record/1/${id}/stream`, { method: "POST",
      headers: { tokenid: token, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ page, pageSize: 50, filters: ["file"] }) });
    if (res.status === 429) { await sleep(1500 * (i + 1)); continue; }
    if (!res.ok) throw new Error(`fireberry_${res.status}`);
    return (await res.json()) as any[];
  }
  throw new Error("fireberry_rate_limited");
}

// Israel wall time without zone -> timestamptz (winter +02)
const ilTime = (s: unknown) => { const t = String(s ?? ""); return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(t) ? t.replace(" ", "T") + "+02:00" : null; };
const ext = (name: string, type: string) =>
  (String(type || "").toLowerCase().match(/^[a-z0-9]{1,6}$/)?.[0]) || (name.toLowerCase().match(/\.([a-z0-9]{1,6})$/)?.[1]) || "bin";
const MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", png: "image/png",
  heic: "image/heic", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", csv: "text/csv", txt: "text/plain" };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret");
  if (!s) return json(403, { error: "forbidden" });
  const { data: ok } = await db.rpc("fb_check_cron", { s });
  if (ok !== true) return json(403, { error: "forbidden" });
  let body: any = {}; try { body = (await req.json()) ?? {}; } catch { body = {}; }

  try {
    if (body.mode === "list") {
      const { data: ids, error } = await db.rpc("fb_files_snir_ids");
      if (error) return json(500, { error: "db_ids", msg: error.message.slice(0, 200) });
      let clients = 0, withFiles = 0; const errs: string[] = []; const rows: any[] = [];
      for (const lid of (ids ?? []) as string[]) {
        const acc = String(lid).slice(3); clients++; let n = 0;
        try {
          for (let pg = 1; pg <= 20; pg++) {
            const a = await stream(acc, pg);
            for (const x of a) {
              const url = String(x.fileurl ?? "");
              if (!url.startsWith(CDN) || !x.noteid) continue;
              rows.push({ note_id: String(x.noteid).toLowerCase(), lead_id: lid, name: String(x.filename || "קובץ").slice(0, 200),
                ftype: String(x.filetype ?? "").toLowerCase().slice(0, 10), size_mb: Number(x.filesize) || null, fb_created: ilTime(x.createdon), url });
              n++;
            }
            if (a.length < 50) break;
          }
        } catch (e) { errs.push(acc + ":" + (e as Error).message); }
        if (n) withFiles++;
        await sleep(120);
      }
      for (let i = 0; i < rows.length; i += 200) {
        const { error: e2 } = await db.from("fb_files").upsert(rows.slice(i, i + 200), { onConflict: "note_id", ignoreDuplicates: true });
        if (e2) return json(500, { error: "db_insert", msg: e2.message.slice(0, 200) });
      }
      return json(200, { clients, withFiles, files: rows.length, mb: +rows.reduce((t, r) => t + (r.size_mb || 0), 0).toFixed(1), errors: errs.slice(0, 20), errorCount: errs.length });
    }

    if (body.mode === "pull") {
      const limit = Math.min(Math.max(Number(body.limit) || 40, 1), 150);
      let q = db.from("fb_files").select("note_id, lead_id, name, ftype, url").is("path", null).is("err", null).order("added_at").limit(limit);
      if (body.noVideo) q = q.not("ftype", "in", "(mp4,mov)");
      const { data: todo, error } = await q;
      if (error) return json(500, { error: "db_read", msg: error.message.slice(0, 200) });
      let done = 0, failed = 0, bytes = 0; const t0 = Date.now();
      for (const f of (todo ?? []) as any[]) {
        if (Date.now() - t0 > 110_000) break;     // stay inside the time limit; the next call continues
        if (!String(f.url).startsWith(CDN)) continue;
        try {
          const res = await fetch(encodeURI(f.url));
          if (!res.ok) throw new Error("http_" + res.status);
          const buf = new Uint8Array(await res.arrayBuffer());
          const e = ext(f.name, f.ftype);
          const path = `${f.lead_id}/${f.note_id}.${e}`;
          const { error: up } = await db.storage.from("fb-files").upload(path, buf, { contentType: MIME[e] ?? "application/octet-stream", upsert: true });
          if (up) throw new Error("up_" + up.message.slice(0, 80));
          const { error: ue } = await db.from("fb_files").update({ path, bytes: buf.byteLength, pulled_at: new Date().toISOString() }).eq("note_id", f.note_id);
          if (ue) throw new Error("db_" + ue.message.slice(0, 80));
          done++; bytes += buf.byteLength;
        } catch (e) {
          failed++;
          await db.from("fb_files").update({ err: (e as Error).message.slice(0, 200) }).eq("note_id", f.note_id);
        }
      }
      const { count: left } = await db.from("fb_files").select("note_id", { count: "exact", head: true }).is("path", null).is("err", null);
      return json(200, { done, failed, mb: +(bytes / 1048576).toFixed(1), left });
    }

    if (body.mode === "count") {
      const c = async (f: (q: any) => any) => (await f(db.from("fb_files").select("note_id", { count: "exact", head: true }))).count;
      return json(200, { listed: await c((q) => q), copied: await c((q) => q.not("path", "is", null)), failed: await c((q) => q.not("err", "is", null)) });
    }
    return json(400, { error: "mode" });
  } catch (e) { return json(500, { error: String((e as Error).message).slice(0, 200) }); }
});
