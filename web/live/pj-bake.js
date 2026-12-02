// Orel 2026-11-28: realistic apartment tour ("סיור ריאליסטי"), baked in Blender (tools/tour-bake: real furniture, Cycles light).
// Orel 2026-12-01 ("תכניס את בלנדר לכל הסיורי תלת מימד"; card: bake here for every existing apartment type):
// every type of the real projects is baked ahead of time and stored in the public Storage bucket pj-tours/<project>-<type>/
// (migration 0196). The 3D tour of such a type gets the "סיור ריאליסטי" button; a type without a baked tour keeps the live tour only.
// No server call, no background build. Viewer: three r128 + GLTFLoader, no WebAssembly because of the CSP.
// Orel 2026-11-28 (decision card): wall colour and kitchen counter pickers in the viewer.
// PJB_READY: "<project id>:<type id>" -> bake version (bumped when a type is baked again, so browsers fetch the new files)
const PJB_READY = {"rayk1:3D":1,"rayk1:3A":1,"rayk1:3B":1,"rayk1:3C":1,"psk1:T1":1,"psk1:T2":1,"psk1:T3":1,"psk1:T4":1};
const PJB_FILES = ['apartment.glb', 'lm_arch.webp', 'lm_ceil.webp', 'lm_furn.webp', 'sky.jpg', 'meta.json'];
const pjbBase = () => (typeof __LIVE !== 'undefined' && __LIVE && __LIVE.tourBase) || 'https://xinyjqjlkxhryzzclgze.supabase.co/storage/v1/object/public/pj-tours/';
const pjbKey = (p, t) => (p && t && p.id && t.id) ? p.id + ':' + t.id : '';

// called from pjMountTour (build-live.mjs patch) after the live tour is created
function pjbMount(host, p, t, o) {
  const key = pjbKey(p, t);
  if (o.noRec || !key || !PJB_READY[key]) return;
  const put = () => {
    const tools = host.querySelector('.pj-tools');
    if (!tools) return false;
    if (tools.querySelector('[data-t="bake"]')) return true;
    const b = document.createElement('button'); b.type = 'button'; b.dataset.t = 'bake'; b.className = 'real pill pjb-btn';
    b.innerHTML = `${ic('spark', 16)}<span>סיור ריאליסטי</span>`;
    b.onclick = (e) => { e.stopPropagation(); pjbOpen(key, t.name || ''); };
    tools.prepend(b); host._pjbBtn = b; return true;
  };
  let n = 0; const iv = setInterval(() => { if (put() || ++n > 60 || !host.isConnected) clearInterval(iv); }, 250);
}

const PJB_WALLS = [['לבן חם', 0xefebe3], ['לבן', 0xf7f7f5], ['אפור בהיר', 0xc9c8c4], ['ירוק מרווה', 0xaebba0], ['תכלת', 0xaabfcc], ['טרקוטה', 0xd29a7c]];
const PJB_TOPS = [['שיש לבן', 'map', 0xffffff, 0.2], ['שיש כהה', 'map', 0x34312e, 0.18], ['קיסר אפור', null, 0x9b9893, 0.35], ['בז׳ חול', null, 0xd5c5aa, 0.35], ['לבן חלק', null, 0xeeeeea, 0.3]];

function pjbOpen(key, title) {
  const ov = document.createElement('div'); ov.className = 'pjb'; ov.dir = 'rtl';
  ov.innerHTML = `<canvas class="pjb-c"></canvas>
    <div class="pjb-top"><div class="pjb-modes" role="toolbar"><button type="button" data-m="walk">הליכה</button><button type="button" data-m="tour">סיור אוטומטי</button><button type="button" data-m="doll">מבט על</button></div>
    <button type="button" class="pjb-x" aria-label="סגירה">✕</button></div>
    <div class="pjb-room"></div>
    <div class="pjb-pick" hidden><button type="button" class="pjb-pt">צבע קירות ושיש</button><div class="pjb-pp" hidden>
      <div class="pjb-row"><b>צבע קירות</b><span class="pjb-nm" data-n="w"></span></div><div class="pjb-sw" data-g="w">${PJB_WALLS.map((w, i) => `<button type="button" data-i="${i}" title="${w[0]}" aria-label="${w[0]}" style="background:#${w[1].toString(16).padStart(6, '0')}"></button>`).join('')}</div>
      <div class="pjb-row"><b>שיש במטבח</b><span class="pjb-nm" data-n="k"></span></div><div class="pjb-sw" data-g="k">${PJB_TOPS.map((w, i) => `<button type="button" data-i="${i}" title="${w[0]}" aria-label="${w[0]}" class="${w[1] ? 'vein' : ''}" style="background-color:#${w[2].toString(16).padStart(6, '0')}"></button>`).join('')}</div>
    </div></div>
    <div class="pjb-hint"></div>
    <div class="pjb-fade"></div>
    <div class="pjb-load"><div class="pjb-msg">טוען את הדירה…</div><div class="pjb-bar"><i></i></div><div class="pjb-sub"></div></div>`;
  document.body.appendChild(ov);
  let closed = false, view = null;
  const close = () => { closed = true; if (view) view.dispose(); ov.remove(); removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', esc); ov.querySelector('.pjb-x').onclick = close;
  const dir = pjbBase() + key.replace(':', '-') + '/', v = '?v=' + PJB_READY[key];
  view = pjbView(ov, { status: 'ready', files: Object.fromEntries(PJB_FILES.map((n) => [n, dir + n + v])) }, () => closed);
}

function pjbView(ov, r, isClosed) {
  const T = THREE, cv = ov.querySelector('.pjb-c'), $o = (s) => ov.querySelector(s);
  const bar = $o('.pjb-bar i'); $o('.pjb-bar').classList.remove('busy');
  const urls = [], dead = { v: false }, EYE = 1.6;
  const names = Object.keys(r.files);
  let got = 0;
  const blob = (n) => fetch(r.files[n]).then((x) => { if (!x.ok) throw new Error('file ' + n); return x.blob(); })
    .then((b) => { got++; bar.style.width = Math.round(got / names.length * 100) + '%'; const u = URL.createObjectURL(b); urls.push(u); return u; });
  const B = {}; let rend = null;
  Promise.all(names.map((n) => blob(n).then((u) => { B[n] = u; }))).then(() => fetch(B['meta.json']).then((x) => x.json())).then((meta) => {
    if (isClosed() || dead.v) return;
    rend = start(meta);
  }).catch((e) => { console.error(e); if (!isClosed()) $o('.pjb-msg').textContent = 'לא הצלחנו לטעון את הסיור. נסו שוב.'; });

  function start(META) {
    const LM = +META.lm_scale || 4;   // lightmap PNG = irradiance / lm_scale (tools/tour-bake/pipeline.sh)
    const renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.45;   // r128 ACES divides by 0.6 inside
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(70, 1, 0.05, 2000);
    const ROOMS = META.rooms.map((q) => [q.n, q.x, q.y, q.w, q.h]);
    const [BX0, BZ0, BX1, BZ1] = META.bounds, BCX = (BX0 + BX1) / 2, BCZ = (BZ0 + BZ1) / 2, SPAN = Math.max(BX1 - BX0, BZ1 - BZ0);
    const roomAt = (x, z) => { const q = ROOMS.find((q) => x >= q[1] && x <= q[1] + q[3] && z >= q[2] && z <= q[2] + q[4]); return q ? q[0] : ''; };
    const inside = (x, z) => roomAt(x, z) !== '' && x > BX0 + 0.15 && x < BX1 - 0.15 && z > BZ0 + 0.15 && z < BZ1 - 0.15;
    const tl = new T.TextureLoader();
    // no mipmaps: smaller mip levels blend each UV island with its empty border and draw dark dashes along wall joints
    const lmTex = (n) => { const x = tl.load(B[n]); x.flipY = false; x.encoding = T.sRGBEncoding; x.generateMipmaps = false; x.minFilter = T.LinearFilter; return x; };
    const lms = { Arch: lmTex('lm_arch.webp'), Ceiling: lmTex('lm_ceil.webp'), Furn: lmTex('lm_furn.webp') };
    let env = null, sky = null; const mats = [];
    if (B['sky.jpg']) sky = tl.load(B['sky.jpg'], (x) => { x.mapping = T.EquirectangularReflectionMapping; x.encoding = T.sRGBEncoding;
      const pm = new T.PMREMGenerator(renderer); env = pm.fromEquirectangular(x).texture; pm.dispose(); mats.forEach((m) => { m.envMap = env; m.needsUpdate = true; }); if (mode !== 'doll') scene.background = x; });
    const walkT = [], ceil = [], blockers = [], walls = [], tops = [];
    new T.GLTFLoader().load(B['apartment.glb'], (g) => {
      if (dead.v) return;
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        let p = o, grp = ''; while (p) { if (['Arch', 'Ceiling', 'Furn', 'Glass', 'Context'].includes(p.name)) { grp = p.name; break; } p = p.parent; }
        if (lms[grp]) {
          const m = o.material.clone(); m.lightMap = lms[grp]; m.lightMapIntensity = LM;
          m.envMapIntensity = /Marble|Glass|Steel|Mirror|Black_Glass/.test(m.name) ? 0.6 : 0.12; m.envMap = env;
          if (m.emissive && m.name.startsWith('Lamp')) m.emissiveIntensity = 1.6;
          o.material = m; mats.push(m);
          if (/^Wall_Paint/.test(m.name)) walls.push(m);
          if (/^Marble/.test(m.name)) tops.push({ m, map: m.map });
          if (grp === 'Ceiling') ceil.push(o);
          if (grp === 'Arch') { walkT.push(o); blockers.push(o); }
          if (grp === 'Furn') blockers.push(o);
        } else if (grp === 'Glass') {
          o.material = new T.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.1, depthWrite: false });
          mats.push(o.material); o.renderOrder = 2;
        }
      });
      scene.add(g.scene);
      $o('.pjb-load').classList.add('done'); $o('.pjb-pick').hidden = false;
      setTop(0); setMode('walk');
      ov.dataset.ready = '1';
    }, undefined, (e) => { console.error(e); $o('.pjb-msg').textContent = 'לא הצלחנו לטעון את הסיור. נסו שוב.'; });

    // pickers (the light stays baked; only the surface colour changes)
    const tint = (hex) => new T.Color(hex).convertSRGBToLinear();
    function mark(g, i, n) { ov.querySelectorAll(`.pjb-sw[data-g="${g}"] button`).forEach((b) => b.classList.toggle('on', +b.dataset.i === i)); $o(`.pjb-nm[data-n="${g}"]`).textContent = n; }
    function setWall(i) { const w = PJB_WALLS[i]; walls.forEach((m) => m.color.copy(tint(w[1]))); mark('w', i, w[0]); }
    function setTop(i) { const k = PJB_TOPS[i]; tops.forEach((t) => { t.m.map = k[1] ? t.map : null; t.m.color.copy(tint(k[2])); t.m.roughness = k[3]; t.m.needsUpdate = true; }); mark('k', i, k[0]); }
    ov.querySelectorAll('.pjb-sw').forEach((s) => s.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; (s.dataset.g === 'w' ? setWall : setTop)(+b.dataset.i); }));
    $o('.pjb-pt').onclick = () => { const pp = $o('.pjb-pp'); pp.hidden = !pp.hidden; };

    // controls: walk (drag to look, tap the floor to go), auto tour (photo stops with fades), dollhouse (orbit)
    const look = (x, z, lx, lz) => Math.atan2(-(lx - x), -(lz - z));
    let mode = 'walk', yaw = look(META.start[0], META.start[1], META.look[0], META.look[1]), pitch = -0.05, walkTo = null, tourT = 0;
    const pos = new T.Vector3(META.start[0], EYE, META.start[1]);
    const orb = { th: 0.6, ph: 0.85, r: SPAN * 1.7 };
    const HINT = { walk: 'גוררים כדי להסתכל · נוגעים ברצפה כדי ללכת', tour: 'סיור בכל החדרים · נגיעה במסך עוצרת', doll: 'גוררים כדי לסובב · צובטים או גוללים כדי להתקרב' };
    const STOPS = (META.stops || []).map((s) => [...s.p, s.pan == null ? 0.3 : s.pan]), STOP = 6.5, FADE = 0.7, TOUR = Math.max(1, STOPS.length) * STOP;
    const fade = $o('.pjb-fade'), hint = $o('.pjb-hint'), roomEl = $o('.pjb-room');
    function setMode(m) {
      mode = m; ov.querySelectorAll('.pjb-modes button').forEach((b) => b.classList.toggle('on', b.dataset.m === m)); hint.textContent = HINT[m];
      ceil.forEach((o) => { o.visible = m !== 'doll'; });
      scene.background = m === 'doll' ? new T.Color(0xe9eeee) : (sky && sky.image ? sky : null); walkTo = null;
      if (m === 'tour') tourT = 0; else fade.style.opacity = '0';
      if (m === 'walk' && cam.position.y > 3) { pos.set(META.start[0], EYE, META.start[1]); yaw = look(META.start[0], META.start[1], META.look[0], META.look[1]); pitch = -0.05; }
    }
    ov.querySelector('.pjb-modes').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); });
    const ptr = new Map(); let drag = null, pinch = 0;
    cv.addEventListener('pointerdown', (e) => {
      if (mode === 'tour') setMode('walk');
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId);
      if (ptr.size === 1) drag = { x: e.clientX, y: e.clientY, yaw, pitch, th: orb.th, ph: orb.ph, moved: 0 };
      if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); drag = null; }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptr.size === 2 && mode === 'doll') { const [a, b] = [...ptr.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) orb.r = Math.max(5, Math.min(SPAN * 3, orb.r * pinch / d)); pinch = d; return; }
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
      if (mode === 'walk') { yaw = drag.yaw + dx * 0.0042; pitch = Math.max(-1.1, Math.min(1.1, drag.pitch + dy * 0.0035)); }
      else if (mode === 'doll') { orb.th = drag.th - dx * 0.006; orb.ph = Math.max(0.25, Math.min(1.35, drag.ph - dy * 0.005)); }
    });
    const up = (e) => { if (drag && drag.moved < 6 && mode === 'walk' && ptr.size === 1) tap(e); ptr.delete(e.pointerId); if (ptr.size < 2) pinch = 0; if (!ptr.size) drag = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); if (mode === 'doll') orb.r = Math.max(5, Math.min(SPAN * 3, orb.r * (1 + e.deltaY * 0.001))); }, { passive: false });
    const ray = new T.Raycaster();
    function tap(e) {
      const q = cv.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - q.left) / q.width * 2 - 1, -(e.clientY - q.top) / q.height * 2 + 1), cam);
      const h = ray.intersectObjects(walkT, false).find((h) => h.point.y < 0.2);
      if (h && inside(h.point.x, h.point.z)) walkTo = new T.Vector3(h.point.x, EYE, h.point.z);
    }
    const keys = {}; const kd = (e) => { const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { keys[k] = e.type === 'keydown'; e.preventDefault(); } };
    addEventListener('keydown', kd); addEventListener('keyup', kd);
    const blocked = (dir, d) => { ray.set(new T.Vector3(pos.x, 0.6, pos.z), dir); ray.far = d + 0.25; return ray.intersectObjects(blockers, false).length > 0; };
    function resize() { const w = ov.clientWidth, h = ov.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 80 : 68; cam.updateProjectionMatrix(); }
    addEventListener('resize', resize); resize();
    let last = performance.now(), lastRoom = '';
    renderer.setAnimationLoop((now) => {
      const dt = Math.min((now - last) / 1000, 0.05); last = now;
      if (mode === 'walk') {
        const f = new T.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), rt = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), mv = new T.Vector3();
        if (keys.w || keys.arrowup) mv.add(f); if (keys.s || keys.arrowdown) mv.sub(f); if (keys.d) mv.add(rt); if (keys.a) mv.sub(rt);
        if (keys.arrowleft) yaw += dt * 1.6; if (keys.arrowright) yaw -= dt * 1.6;
        if (mv.lengthSq()) { walkTo = null; mv.normalize(); const s = 1.6 * dt; if (!blocked(mv, s)) { const n = pos.clone().addScaledVector(mv, s); if (inside(n.x, n.z)) pos.copy(n); } }
        if (walkTo) { const d = walkTo.clone().sub(pos); if (d.length() < 0.05) walkTo = null; else pos.addScaledVector(d, Math.min(1, dt * 2.4)); }
        cam.position.copy(pos); cam.rotation.set(pitch, yaw, 0, 'YXZ');
      } else if (mode === 'tour') {
        tourT = Math.min(1, tourT + dt / TOUR);
        const fr = tourT * STOPS.length, k = Math.min(STOPS.length - 1, Math.floor(fr)), u = fr - k, s = STOPS[k];
        if (s) {
          pos.set(s[0], EYE, s[1]); yaw = look(s[0], s[1], s[2], s[3]) + s[4] * Math.sin((u - 0.5) * Math.PI); pitch = -0.08;
          cam.position.copy(pos); cam.rotation.set(pitch, yaw, 0, 'YXZ');
          const fu = FADE / STOP, edge = Math.min(k === 0 ? 1 : u / fu, k === STOPS.length - 1 ? 1 : (1 - u) / fu);
          fade.style.opacity = String(Math.max(0, 1 - Math.min(1, edge)));
        }
        if (tourT >= 1) setMode('walk');
      } else {
        cam.position.set(BCX + orb.r * Math.sin(orb.ph) * Math.sin(orb.th), orb.r * Math.cos(orb.ph), BCZ + orb.r * Math.sin(orb.ph) * Math.cos(orb.th));
        cam.lookAt(BCX, 0, BCZ);
      }
      const rn = mode === 'doll' ? '' : roomAt(cam.position.x, cam.position.z);
      if (rn !== lastRoom) { lastRoom = rn; roomEl.textContent = rn; roomEl.classList.toggle('show', !!rn); }
      renderer.render(scene, cam);
    });
    window.__pjbView = { scene, setMode, setWall, setTop, setView: (x, z, yw, pt) => { pos.set(x, EYE, z); yaw = yw; pitch = pt; mode = 'walk'; } };   // used by the tests
    return { renderer, scene, cleanup: () => { removeEventListener('resize', resize); removeEventListener('keydown', kd); removeEventListener('keyup', kd); } };
  }
  return { dispose() {
    dead.v = true;
    if (rend) {
      rend.renderer.setAnimationLoop(null); rend.cleanup();
      rend.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? [].concat(o.material) : []; ms.forEach((m) => { Object.values(m).forEach((v) => { if (v && v.isTexture) v.dispose(); }); m.dispose(); }); });
      rend.renderer.dispose(); try { rend.renderer.forceContextLoss(); } catch (e) { /* already lost */ }
    }
    urls.forEach((u) => URL.revokeObjectURL(u)); delete window.__pjbView;
  } };
}
