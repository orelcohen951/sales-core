// Checks the Web Push code of supabase/functions/push-send/index.ts against independent implementations:
// the message must decrypt with the http_ece library (what web-push uses) and the VAPID token must verify.
// Run: PUSH_DEPS=<dir with node_modules/http_ece> node --experimental-strip-types tests/push/webpush.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import crypto from "node:crypto";

const src = readFileSync(new URL("../../supabase/functions/push-send/index.ts", import.meta.url), "utf8");
const part = src.slice(src.indexOf("// ---- webpush begin"), src.indexOf("// ---- webpush end"));
const dir = mkdtempSync(join(tmpdir(), "wp-")); const f = join(dir, "wp.ts"); writeFileSync(f, part);
const wp = await import(f);
const ece = createRequire(join(process.env.PUSH_DEPS || ".", "x.js"))("http_ece");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// a "browser" subscription
const ua = crypto.createECDH("prime256v1"); ua.generateKeys();
const authSecret = crypto.randomBytes(16);
const sub = { p256dh: wp.b64u(ua.getPublicKey()), auth: wp.b64u(authSecret) };
const msg = JSON.stringify({ title: "🆕 ליד חדש: דני לוי", body: "מקור: פייסבוק", url: "/#client-FB-1" });
const body = await wp.encryptPayload(sub.p256dh, sub.auth, new TextEncoder().encode(msg));
const plain = ece.decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: ua, authSecret });
ok(plain.toString("utf8") === msg, "message decrypts with http_ece (aes128gcm) and Hebrew survives");
ok(body.length < 4096, "fits one record (" + body.length + " bytes)");

// VAPID
const k = await wp.makeVapidKeys();
ok(wp.unb64u(k.pub).length === 65 && /^[A-Za-z0-9_-]{87}$/.test(k.pub), "public key = 65-byte point, base64url 87 chars (DB check accepts it)");
const h = await wp.vapidHeader("https://web.push.apple.com/QWERTY", k.pub, k.priv, "https://myside-live.pages.dev");
const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
ok(!!m && m[4] === k.pub, "header shape: vapid t=<jwt>, k=<pub>");
const claims = JSON.parse(Buffer.from(m[2], "base64url").toString());
ok(claims.aud === "https://web.push.apple.com" && claims.sub === "https://myside-live.pages.dev" && claims.exp > Date.now() / 1000, "claims aud/sub/exp");
const pubKey = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: k.priv.x, y: k.priv.y }, format: "jwk" });
const good = crypto.verify("sha256", Buffer.from(m[1] + "." + m[2]), { key: pubKey, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url"));
ok(good, "ES256 signature verifies");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
