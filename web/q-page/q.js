
(function () {
  // 0076: the client's questionnaire (= the Fillout form "שאלון לפני פגישה"), one question per page with % left.
  // Built into q.html by tools/build-q.mjs (the CSP carries this script's hash).
  var FN = "https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/q";
  var T = { title: "שאלון לפני פגישה", sub: "מטרת השאלון היא לתת מעט מידע ליועץ פיננסי בכדי להכין את הפגישה מראש", start: "התחלה", done: "תודה רבה!", doneSub: "שמחים לקחת חלק במסע שלך!" };
  var qs = new URLSearchParams(location.search), L = qs.get("l") || "", S = qs.get("s") || "";
  var app = document.getElementById("app"), hi = document.getElementById("hi"), sub = document.getElementById("sub");
  var Q = [], A = {}, i = -1, busy = false, KEY = "myside-q-" + L;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function keep() { try { sessionStorage.setItem(KEY, JSON.stringify({ a: A, i: i })); } catch (_) { /* private mode */ } partSoon(); }
  // 0141 (Orel 2026-11-26): what was answered so far is saved for the team after every answer, so a client who stops in
  // the middle still leaves their answers in the card. Same function as the full send, marked "_part": no alerts, nothing required.
  var pT = 0, pSent = "", fin = false;
  function partBody() { var out = {}; Q.forEach(function (q) { if (has(q)) out[q.k] = Array.isArray(A[q.k]) ? A[q.k] : String(A[q.k]).trim(); });
    if (!Object.keys(out).length) return ""; out._part = 1; out._i = Math.max(0, i); return JSON.stringify({ l: L, s: S, a: out }); }
  function partNow(leaving) { clearTimeout(pT); pT = 0; if (fin || busy || !Q.length) return; var b = partBody(); if (!b || b === pSent) return; pSent = b;
    try { fetch(FN, { method: "POST", headers: { "content-type": "text/plain;charset=UTF-8" }, body: b, keepalive: !!leaving }).catch(function () { pSent = ""; }); } catch (_) { pSent = ""; } }
  function partSoon() { if (fin || !Q.length) return; clearTimeout(pT); pT = setTimeout(function () { partNow(false); }, 1500); }
  addEventListener("pagehide", function () { partNow(true); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") partNow(true); });
  function fail(title, text) { hi.textContent = title; sub.textContent = ""; app.innerHTML = '<div class="card msg"><div class="big">🙂</div><p>' + esc(text) + "</p></div>"; }
  function has(q) { var v = A[q.k]; return Array.isArray(v) ? v.length > 0 : String(v == null ? "" : v).trim() !== ""; }
  function scale(q) { return (q.o || []).length > 2 && (q.o || []).every(function (o) { return /^\d+$/.test(o[0]) && o[0] === o[1]; }); }

  function cover(first) {
    hi.textContent = T.title; sub.textContent = T.sub;
    app.innerHTML = '<div class="card msg">' + "<h2>שלום" + (first ? " " + esc(first) : "") + " 👋</h2>" + "<p>" + esc(T.sub) + '</p><div class="nav"><button type="button" class="go" id="start">' + esc(T.start) + "</button></div></div>";
    document.getElementById("start").onclick = function () { show(0); };
  }
  function secOf(n) { var q = Q[n]; return q && q.h ? '<div class="sec"><b>' + esc(q.h) + "</b>" + (q.hp ? "<span>" + esc(q.hp) + "</span>" : "") + (q.hn ? "<em>" + esc(q.hn) + "</em>" : "") + "</div>" : ""; }

  function show(n, err) {
    i = n; keep(); var q = Q[n], N = Q.length, last = n === N - 1;
    var left = Math.round((N - n) / N * 100);
    var h = '<div class="prog"><b>שאלה ' + (n + 1) + " מתוך " + N + "</b><span>נשארו " + left + '% לסיום</span></div><div class="track"><i style="width:' + Math.round(n / N * 100) + '%"></i></div>';
    h += '<div class="card">' + secOf(n) + '<p class="qt" id="qt">' + esc(q.q) + (q.req ? '<span class="rq" aria-label="חובה">*</span>' : "") + "</p>";
    if (q.t === "one" || q.t === "many") {
      var multi = q.t === "many", cur = [].concat(A[q.k] || []);
      h += '<div class="opts' + (scale(q) ? " scale" : "") + '" role="group" aria-labelledby="qt">';
      (q.o || []).forEach(function (o) { var on = cur.indexOf(o[0]) >= 0; h += '<button type="button" class="opt' + (multi ? " multi" : "") + '" data-v="' + esc(o[0]) + '" aria-pressed="' + on + '">' + (scale(q) ? "" : '<span class="box"></span>') + "<span>" + esc(o[1]) + "</span></button>"; });
      h += "</div>";
    } else if (q.t === "text") {
      h += '<textarea class="in" id="in" rows="4" aria-labelledby="qt" maxlength="3000">' + esc(A[q.k] || "") + "</textarea>";
    } else {
      var type = q.it === "email" ? "email" : q.it === "tel" ? "tel" : "text", im = q.it === "tel" ? "tel" : q.it === "email" ? "email" : (q.im || (q.t === "num" ? "numeric" : "text"));
      var ac = q.k === "fo_name" ? "name" : q.it === "tel" ? "tel" : q.it === "email" ? "email" : "off";
      h += '<input class="in" id="in" type="' + type + '" inputmode="' + im + '" autocomplete="' + ac + '" maxlength="300" aria-labelledby="qt"' + (type !== "text" ? ' dir="ltr"' : "") + ' value="' + esc(A[q.k] || "") + '">';
    }
    if (err) h += '<p class="err" role="alert">' + esc(err) + "</p>";
    h += '<div class="nav">' + (n > 0 ? '<button type="button" class="back" id="back">הקודם</button>' : "") + '<button type="button" class="go" id="next">' + (last ? "שליחה" : "הבא") + "</button></div></div>";
    hi.textContent = T.title; sub.textContent = n === 0 ? T.sub : "";
    app.innerHTML = h; window.scrollTo(0, 0);
    app.querySelectorAll(".opt").forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute("data-v");
        if (q.t === "many") { var c = [].concat(A[q.k] || []), at = c.indexOf(v); if (at >= 0) c.splice(at, 1); else c.push(v); A[q.k] = c; keep(); show(n); return; }
        A[q.k] = v; keep(); show(n);
        if (!last) setTimeout(function () { if (i === n) next(); }, 260);
      };
    });
    var inp = document.getElementById("in");
    if (inp) {
      inp.oninput = function () { A[q.k] = inp.value; keep(); };
      if (inp.tagName === "INPUT") inp.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); next(); } };
      if (matchMedia("(hover:hover)").matches) inp.focus();
    }
    var bk = document.getElementById("back"); if (bk) bk.onclick = function () { show(n - 1); };
    document.getElementById("next").onclick = next;
  }
  function next() {
    var q = Q[i];
    if (q.req && !has(q)) { show(i, "צריך לענות על השאלה הזו כדי להמשיך"); return; }
    if (q.it === "email" && has(q) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(A[q.k]).trim())) { show(i, "כתובת המייל לא נראית תקינה"); return; }
    if (i < Q.length - 1) show(i + 1); else send();
  }
  function done() {
    fin = true; clearTimeout(pT);
    try { sessionStorage.removeItem(KEY); } catch (_) { /* private mode */ }
    hi.textContent = T.done; sub.textContent = "";
    app.innerHTML = '<div class="card msg"><div class="big">✅</div><h2>' + esc(T.done) + "</h2><p>" + esc(T.doneSub) + "</p></div>";
  }
  function send() {
    if (busy) return; busy = true; clearTimeout(pT);
    var g = document.getElementById("next"); g.disabled = true; g.textContent = "שולחים…";
    var out = {}; Q.forEach(function (q) { if (has(q)) out[q.k] = Array.isArray(A[q.k]) ? A[q.k] : String(A[q.k]).trim(); });
    fetch(FN, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ l: L, s: S, a: out }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        busy = false;
        if (j && j.ok) { done(); return; }
        if (j && (j.error === "missing" || j.error === "bad_answer" || j.error === "too_long") && j.k) {
          var at = -1; Q.forEach(function (q, n) { if (q.k === j.k && at < 0) at = n; });
          if (at >= 0) { show(at, j.error === "too_long" ? "התשובה ארוכה מדי" : "צריך לענות על השאלה הזו כדי להמשיך"); return; }
        }
        if (j && j.error === "expired") { fail("הקישור כבר לא בתוקף", "אפשר לענות לנו בוואטסאפ, ונשלח קישור חדש."); return; }
        if (j && j.error === "too_many") { fail("קיבלנו כבר את התשובות", "לשינוי נוסף אפשר לענות לנו בוואטסאפ."); return; }
        fail("השליחה לא הצליחה", "אפשר לנסות שוב בעוד רגע, או לענות לנו בוואטסאפ.");
      })
      .catch(function () { busy = false; var b = document.getElementById("next"); if (b) { b.disabled = false; b.textContent = "שליחה"; } sub.textContent = "השליחה לא הצליחה. בודקים את החיבור ולוחצים שוב."; });
  }
  function load() {
    fetch(FN + "?l=" + encodeURIComponent(L) + "&s=" + encodeURIComponent(S), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.error === "expired") { fail("הקישור כבר לא בתוקף", "אפשר לענות לנו בוואטסאפ, ונשלח קישור חדש."); return; }
        if (!j || !j.ok) { fail("הקישור לא תקין", "אפשר לענות לנו בוואטסאפ, ונשלח קישור נכון."); return; }
        Q = (j.qs || []).filter(function (q) { return q && q.k && q.q; });
        if (!Q.length) { fail("השאלון עוד לא מוכן", "אפשר לענות לנו בוואטסאפ."); return; }
        if (j.done) { done(); return; }
        try { var sv = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (sv && sv.a) { A = sv.a; if (sv.i >= 0 && sv.i < Q.length) { show(sv.i); return; } } } catch (_) { /* nothing kept */ }
        cover(j.first);
      })
      .catch(function () { fail("משהו לא נטען", "אפשר לנסות שוב בעוד רגע, או לענות לנו בוואטסאפ."); });
  }
  if (!L || !S) fail("הקישור לא תקין", "אפשר לענות לנו בוואטסאפ, ונשלח קישור נכון.");
  else load();
})();
