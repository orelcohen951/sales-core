// Checks the worker of supabase/functions/gcal/index.ts against a fake database and a fake Google.
// Run: node --experimental-strip-types tests/gcal/work.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const src = readFileSync(new URL("../../supabase/functions/gcal/index.ts", import.meta.url), "utf8")
  .replace(/^import .*jsr:.*$/m, "const createClient = () => null;");
const dir = mkdtempSync(join(tmpdir(), "gc-")); const f = join(dir, "gc.ts"); writeFileSync(f, src);
globalThis.Deno = { env: { get: (k) => ({ GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", SUPABASE_URL: "https://x" })[k] } };
const { work, read, busyItems } = await import(f);
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

function fakeDb(claim) { const db = { done: null, rpc: async (n, a) => n === "gcal_claim" ? { data: claim } : (db.done = a.p, { data: a.p.length }) }; return db; }
function fakeGoogle(rules) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, body: init.body ? String(init.body) : "", auth: init.headers?.authorization });
    for (const [re, m, st, body] of rules) if (re.test(String(url)) && (!m || m === init.method)) return new Response(body ?? "{}", { status: st });
    return new Response("{}", { status: 200 });
  };
  f.calls = calls; return f;
}
const body = { summary: "פגישה", start: { dateTime: "2026-11-27T10:00:00", timeZone: "Asia/Jerusalem" } };
const accts = { u1: { tok: "r1", cal: "primary" }, u2: { tok: "r2", cal: "primary" } };

{ // new event: token once per user, insert with fixed id, nobody emailed
  const g = fakeGoogle([[/oauth2.googleapis.com\/token/, "POST", 200, '{"access_token":"A"}']]);
  const db = fakeDb({ items: [{ meet: "m1", user: "u1", op: "put", ev: "msabc", body, hash: "h" }, { meet: "m2", user: "u1", op: "put", ev: "msdef", body, hash: "h2" }], accts, revoke: [] });
  await work(db, g);
  const ins = g.calls.filter((c) => c.method === "POST" && c.url.includes("/calendar/v3/"));
  ok(g.calls.filter((c) => c.url.includes("/token")).length === 1, "one token refresh per person");
  ok(ins.length === 2 && JSON.parse(ins[0].body).id === "msabc" && ins[0].url.includes("sendUpdates=all") && ins[0].auth === "Bearer A", "insert with fixed id (emails only reach attendees)");
  ok(db.done.every((x) => x.ok === true) && db.done[0].hash === "h", "reported ok with hash");
}
{ // already exists (409) -> patch
  const g = fakeGoogle([[/token/, "POST", 200, '{"access_token":"A"}'], [/\/events\?/, "POST", 409]]);
  const db = fakeDb({ items: [{ meet: "m1", user: "u1", op: "put", ev: "msabc", body, hash: "h" }], accts, revoke: [] });
  await work(db, g);
  ok(g.calls.some((c) => c.method === "PATCH" && c.url.includes("/events/msabc")) && db.done[0].ok, "409 -> patch");
}
{ // delete; 404 counts as done
  const g = fakeGoogle([[/token/, "POST", 200, '{"access_token":"A"}'], [/\/events\/msabc/, "DELETE", 404]]);
  const db = fakeDb({ items: [{ meet: "m1", user: "u1", op: "del", ev: "msabc" }], accts, revoke: [] });
  await work(db, g);
  ok(db.done[0].ok === true && db.done[0].op === "del", "delete (already gone) = done");
}
{ // revoked token: marked, the other person still synced
  const g = fakeGoogle([[/token/, "POST", 400, '{"error":"invalid_grant"}']]);
  const g2 = async (url, init) => (String(init.body || "").includes("r2") ? new Response('{"access_token":"B"}') : g(url, init));
  const db = fakeDb({ items: [{ meet: "m1", user: "u1", op: "put", ev: "a", body }, { meet: "m1", user: "u2", op: "put", ev: "a", body }], accts, revoke: [] });
  await work(db, g2);
  ok(db.done[0].revoked === true && db.done[1].ok === true, "revoked person marked, other one synced");
}
{ // Google error -> reported, not ok
  const g = fakeGoogle([[/token/, "POST", 200, '{"access_token":"A"}'], [/\/events\?/, "POST", 500, "boom"]]);
  const db = fakeDb({ items: [{ meet: "m1", user: "u1", op: "put", ev: "a", body }], accts, revoke: [] });
  await work(db, g);
  ok(db.done[0].ok === false && db.done[0].err.startsWith("500"), "error reported for retry");
}
{ // disconnected tokens revoked at Google
  const g = fakeGoogle([]);
  await work(fakeDb({ items: [], accts: {}, revoke: ["old1"] }), g);
  ok(g.calls.length === 1 && g.calls[0].url.includes("/revoke?token=old1"), "old token revoked");
}

{ // reading Google into our calendar (0122): skips ours, cancelled, free time, birthdays; all-day kept as a date
  const evs = [
    { id: "a1", status: "confirmed", summary: "רופא", start: { dateTime: "2026-11-27T10:00:00+02:00" }, end: { dateTime: "2026-11-27T11:00:00+02:00" } },
    { id: "ms" + "0".repeat(32), status: "confirmed", summary: "ours", start: { dateTime: "2026-11-27T12:00:00+02:00" }, end: { dateTime: "2026-11-27T13:00:00+02:00" } },
    { id: "a2", status: "cancelled", start: { dateTime: "2026-11-27T12:00:00+02:00" }, end: { dateTime: "2026-11-27T13:00:00+02:00" } },
    { id: "a3", status: "confirmed", transparency: "transparent", start: { dateTime: "2026-11-27T14:00:00+02:00" }, end: { dateTime: "2026-11-27T15:00:00+02:00" } },
    { id: "a4", status: "confirmed", eventType: "birthday", start: { date: "2026-11-28" }, end: { date: "2026-11-29" } },
    { id: "a5", status: "confirmed", summary: "חופש", start: { date: "2026-11-30" }, end: { date: "2026-12-01" } },
  ];
  const b = busyItems(evs);
  ok(b.map((x) => x.id).join(",") === "a1,a5" && b[1].ad === true && b[1].s === "2026-11-30" && b[0].t === "רופא", "busy items: only real busy time, ours skipped");
  const g = fakeGoogle([[/token/, "POST", 200, '{"access_token":"A"}'], [/\/events\?/, null, 200, JSON.stringify({ items: evs })]]);
  const db = { put: null, rpc: async (n, a) => n === "gcal_read_claim" ? { data: { u1: { tok: "r1", cal: "primary" } } } : (db.put = a.p, { data: 1 }) };
  await read(db, g);
  const lst = g.calls.find((c) => c.url.includes("/events?"));
  ok(lst && !lst.method && lst.url.includes("singleEvents=true") && lst.auth === "Bearer A", "lists events (GET only, never writes)");
  ok(db.put && db.put[0].ok === true && db.put[0].items.length === 2, "hands 2 events to gcal_read_put");
  ok(!g.calls.some((c) => c.method && c.method !== "POST"), "no PATCH/DELETE when reading");
}
{ // Google says 500 -> keep the old rows (ok false); revoked -> marked
  const g = fakeGoogle([[/token/, "POST", 200, '{"access_token":"A"}'], [/\/events\?/, null, 500]]);
  const db = { put: null, rpc: async (n, a) => n === "gcal_read_claim" ? { data: { u1: { tok: "r1" } } } : (db.put = a.p, { data: 1 }) };
  await read(db, g);
  ok(db.put[0].ok === false && !db.put[0].items, "failed read keeps old rows");
  const g2 = fakeGoogle([[/token/, "POST", 400, '{"error":"invalid_grant"}']]);
  await read(db, g2);
  ok(db.put[0].revoked === true, "revoked token marked");
}
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
