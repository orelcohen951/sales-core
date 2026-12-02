// Builds a single self-contained index.html (JS, CSS and logo inlined) with a strict CSP.
// No CDN at runtime: the only network destination allowed is the Supabase project.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const r = await build({ entryPoints: ["src/app.js"], bundle: true, minify: true, format: "iife", target: "es2020", write: false, legalComments: "none" });
const logo = "data:image/png;base64," + readFileSync("src/logo.png").toString("base64");
const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script").split('"logo.png"').join(JSON.stringify(logo));
const css = readFileSync("src/style.css", "utf8");
const sha = (s) => "'sha256-" + createHash("sha256").update(s).digest("base64") + "'";
const SUPA = "https://xinyjqjlkxhryzzclgze.supabase.co";
const csp = [
  "default-src 'none'",
  `script-src ${sha(js)}`,
  `style-src ${sha(css)}`,
  "img-src data:",
  `connect-src ${SUPA} ${SUPA.replace("https", "wss")}`,
  "base-uri 'none'", "form-action 'none'",
].join("; ");
const html = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow">
<title>My Side · ניהול משתמשים</title>
<style>${css}</style></head>
<body><div id="app"><p class="empty">טוען…</p></div>
<script>${js}</script></body></html>`;
mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", html);
mkdirSync("site", { recursive: true });
writeFileSync("site/admin.html", html); // hosted copy
console.log("dist/index.html", (html.length / 1024).toFixed(0) + " KB");
