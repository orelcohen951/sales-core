// Builds web/site/q.html (the client questionnaire page, 0076) from q.shell.html + q.js, with the script's hash in the CSP.
// Run from web/: node q-page/build-q.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const js = readFileSync("q-page/q.js", "utf8");
if (/<\/script/i.test(js)) throw new Error("script tag inside q.js");
const sha = "'sha256-" + createHash("sha256").update(js).digest("base64") + "'";
let html = readFileSync("q-page/q.shell.html", "utf8");
const n = html.split("__JS__").length - 1;
if (n !== 1) throw new Error("__JS__ placeholder count " + n);
html = html.replace(/script-src 'sha256-[^']+'/, () => "script-src " + sha).replace("__JS__", () => js);
writeFileSync("site/q.html", html);
console.log("site/q.html", (html.length / 1024).toFixed(1) + " KB", sha);
