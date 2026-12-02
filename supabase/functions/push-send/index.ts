// Phone push notifications (Web Push) for new leads. Supabase Edge Function (Deno). Migration 0039.
// Rules:
//   1. Who may run it: the lead trigger / the 1-minute schedule only (x-sync-secret = vault 'push_cron_secret',
//      checked in the database). Deploy with "Verify JWT" OFF; the secret check replaces it.
//   2. The database decides everything (push_claim): what to send, to which devices. This function only encrypts each
//      message for each device and hands it to that device's push service (Apple / Google / Mozilla), then reports
//      back (push_done). Devices are limited to those push services by the database (push_endpoint_ok).
//   3. The VAPID key pair is generated here on the very first run and stored in the database (private.push_keys).
//      No secret has to be typed anywhere.
//   4. Standards: RFC 8291 (aes128gcm message encryption), RFC 8292 (VAPID), RFC 8030 (push protocol).
import { createClient } from "jsr:@supabase/supabase-js@2";

// ---- webpush begin (WebCrypto only; tested in tests/push/webpush.test.mjs)
const enc = new TextEncoder();
export function b64u(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64u(s: string): Uint8Array {
  const t = s.replace(/-/g, "+").replace(/_/g, "/"); const p = t + "===".slice((t.length + 3) % 4);
  const bin = atob(p); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function cat(...a: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0;
  for (const x of a) { out.set(x, o); o += x.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

export async function makeVapidKeys(): Promise<{ pub: string; priv: JsonWebKey }> {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  return { pub: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)), priv: await crypto.subtle.exportKey("jwk", kp.privateKey) };
}

export async function vapidHeader(endpoint: string, pub: string, priv: JsonWebKey, subject: string): Promise<string> {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));  // r||s (64 bytes)
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`;
}

// RFC 8291: one aes128gcm record, the whole payload
export async function encryptPayload(p256dh: string, auth: string, plain: Uint8Array): Promise<Uint8Array> {
  const uaPub = unb64u(p256dh), secret = unb64u(auth);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(secret, shared);
  const ikm = await hmac(prkKey, cat(enc.encode("WebPush: info\0"), uaPub, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(plain, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);   // record size 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

export async function sendPush(sub: { endpoint: string; p256dh: string; auth: string }, payload: unknown,
                               keys: { pub: string; priv: JsonWebKey }, subject: string, opts: { ttl?: number; topic?: string } = {}) {
  const body = await encryptPayload(sub.p256dh, sub.auth, enc.encode(JSON.stringify(payload)));
  const headers: Record<string, string> = {
    "content-type": "application/octet-stream", "content-encoding": "aes128gcm",
    ttl: String(opts.ttl ?? 1800), urgency: "high",
    authorization: await vapidHeader(sub.endpoint, keys.pub, keys.priv, subject),
  };
  if (opts.topic) headers.topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  return fetch(sub.endpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(15_000) });
}
// ---- webpush end

const SUBJECT = "https://myside-live.pages.dev";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

if (typeof Deno !== "undefined") Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("push_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });

  // the key pair: made once, here, and kept in the database
  let { data: keys } = await db.rpc("push_keys_get");
  if (!keys?.pub) {
    const k = await makeVapidKeys();
    const r = await db.rpc("push_keys_set", { p_pub: k.pub, p_priv: k.priv });
    if (r.error) return json(500, { error: "keys" });
    keys = r.data;
    console.log(JSON.stringify({ keys: "created" }));
  }

  const { data: claim, error } = await db.rpc("push_claim");
  if (error) { console.log(JSON.stringify({ claim_error: error.code })); return json(500, { error: "claim" }); }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  if (!items.length) return json(200, { sent: 0 });

  const report: any[] = [];
  let ok = 0, bad = 0;
  for (const it of items) {
    const sent: any[] = [];
    const payload = { title: String(it.title ?? "My Side"), body: String(it.body ?? ""), url: String(it.url ?? "/"), tag: String(it.tag ?? "") };
    for (const sub of (Array.isArray(it.subs) ? it.subs : [])) {
      try {
        const r = await sendPush(sub, payload, keys, SUBJECT, { topic: payload.tag });
        const txt = r.ok ? "" : (await r.text()).slice(0, 150);
        sent.push({ sub: sub.id, status: r.status, err: txt });
        r.ok ? ok++ : bad++;
        if (!r.ok) console.log(JSON.stringify({ push_status: r.status, host: new URL(sub.endpoint).host, err: txt }));
      } catch (e) {
        sent.push({ sub: sub.id, status: 0, err: String((e as Error)?.name ?? e).slice(0, 60) }); bad++;
      }
    }
    report.push({ qids: it.qids, sent });
  }
  const d = await db.rpc("push_done", { p: report });
  return json(200, { sent: ok, failed: bad, done: d.data ?? null });
});
