// Builds the live app: the demo (live/demo-source.html) 1:1, with only the data/login/AI layer swapped.
// Every patch must match exactly once, so a demo update that moves code fails the build instead of silently breaking.
// Output: dist/MySide-Live.html — one self-contained file, strict CSP, no CDN at runtime.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

const SUPA = "https://xinyjqjlkxhryzzclgze.supabase.co";
const src = readFileSync("live/demo-source.html", "utf8");
const nm = (p) => readFileSync("node_modules/" + p, "utf8");

function once(text, from, to, label) {
  const n = text.split(from).length - 1;
  if (n !== 1) throw new Error(`patch "${label}" matched ${n} times`);
  return text.replace(from, () => to);
}

// ---------------------------------------------------------------- split the demo
const sOpen = "<script>\n(()=>{\n", sClose = "\n})();\n</script>\n</body></html>";
const a = src.indexOf(sOpen), b = src.lastIndexOf(sClose);
if (a < 0 || b < 0) throw new Error("demo script not found");
let head = src.slice(0, a);
let js = src.slice(a + sOpen.length, b);

// ---------------------------------------------------------------- HTML patches
// fonts: inline the same families (Rubik 500/600/700, IBM Plex Sans Hebrew 400/500/600) instead of Google Fonts
const font = (fam, file, w) => `@font-face{font-family:"${fam}";font-style:normal;font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${readFileSync("node_modules/" + file).toString("base64")}) format("woff2")}`;
const fonts = [
  ...[500, 600, 700].flatMap((w) => ["hebrew", "latin"].map((s) => font("Rubik", `@fontsource/rubik/files/rubik-${s}-${w}-normal.woff2`, w))),
  ...[400, 500, 600].flatMap((w) => ["hebrew", "latin"].map((s) => font("IBM Plex Sans Hebrew", `@fontsource/ibm-plex-sans-hebrew/files/ibm-plex-sans-hebrew-${s}-${w}-normal.woff2`, w))),
].join("\n");
head = once(head, '<link rel="preconnect" href="https://fonts.googleapis.com">\n', "", "preconnect 1");
head = once(head, '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n', "", "preconnect 2");
head = once(head, '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Rubik:wght@500;600;700&family=IBM+Plex+Sans+Hebrew:wght@400;500;600&display=swap">\n', `<style>${fonts}</style>\n`, "google fonts");
head = once(head, '<script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>', "", "xlsx cdn");
// login card: the demo's username/1234 fields are replaced at runtime by live.js (email, password, TOTP)
head = once(head, `<p style="margin-bottom:8px">משתמשי הדגמה (סיסמה לכולם: 1234)</p>`, ``, "demo users hint");
head = once(head, `<div class="login-note">זו כניסת הדגמה בתוך הדפדפן. בגרסה האמיתית הכניסה תהיה מאובטחת מול שרת, עם סיסמאות מוצפנות והרשאות לפי תפקיד.</div>`, ``, "demo login note");
// login card extras used by the TOTP setup step
head = once(head, "</style>\n\n<div class=\"sea\"", `.login-card ol.login-steps{margin:0;padding-inline-start:20px;display:grid;gap:4px;text-align:start}.login-card .login-qr{width:180px;height:180px;margin:4px auto;background:#fff;padding:8px;border-radius:12px}.login-card details{font-size:13px}.login-card code{word-break:break-all}\n</style>\n\n<div class="sea"`, "login css");

// phone layout layer (layout only): live/mobile.css after the demo's CSS
head = once(head, '<div class="sea"', `<style>${readFileSync("live/mobile.css", "utf8")}</style>\n<div class="sea"`, "mobile css");
// מצב פגישה (Orel 2026-11-17): header button that hides the side menu and internal data during a client meeting
head = once(head, '<div class="sea"', `<style>${readFileSync("live/meet-mode.css", "utf8")}</style>\n<div class="sea"`, "meet mode css");
head = once(head, '<div class="top-actions">', '<div class="top-actions">\n        <button type="button" class="meet-btn" id="meetBtn" aria-pressed="false"></button>', "meet mode button");

// side menu: the "demo version" box is obsolete now that real data is live (Orel 2026-11-17). Logout stays;
// reset/full buttons stay in the DOM (hidden) so their manager-only handlers below still bind.
head = once(head, `<div class="side-foot">
      <b>גרסת הדגמה</b>
      הנתונים כאן לדוגמה עד שנייבא את הנתונים מ-Fireberry.
      <div class="row"><button type="button" id="resetBtn">התחלה נקייה</button><button type="button" id="fullBtn">נתונים מלאים</button></div>
      <div class="row"><button type="button" class="logout" id="logoutBtn">יציאה</button></div>
    </div>`, `<div class="side-foot" style="background:none;border:0;padding:4px 12px">
      <div class="row" style="display:none"><button type="button" id="resetBtn">התחלה נקייה</button><button type="button" id="fullBtn">נתונים מלאים</button></div>
      <div class="row"><button type="button" class="logout" id="logoutBtn">יציאה</button></div>
    </div>`, "remove demo box");

// ---------------------------------------------------------------- JS patches (data layer, login, AI, CSP)
js = once(js, "try{S=JSON.parse(localStorage.getItem('myside-demo-v4'))}catch(e){}\nif(!S||S.v!==3)S=fresh();", "S=__LIVE.load(fresh);", "load S");
js = once(js, "const save=()=>{try{localStorage.setItem('myside-demo-v4',JSON.stringify(S))}catch(e){}};", "const save=()=>__LIVE.save(S);", "save S");
js = once(js, "try{const u=sessionStorage.getItem('myside-user');if(u&&USERS.some(x=>x.id===u))ME=user(u)}catch(e){}", "if(__LIVE.me&&USERS.some(x=>x.id===__LIVE.me))ME=user(__LIVE.me);", "restore ME");
// simulated activity is recomputed on every load (same numbers for everyone) and never stored as real events
js = once(js, "if(R()<.12)ev.push({t:'ref',u,d:day})}\n  });\n  return ev;", "if(R()<.12)ev.push({t:'ref',u,d:day})}\n  });\n  ev.forEach(e=>e.sim=1);return ev;", "mark sim events");
js = once(js, "$('#logoutBtn').addEventListener('click',()=>{ME=null;try{sessionStorage.removeItem('myside-user')}catch(_){}closeDrawer();showLogin()});", "$('#logoutBtn').addEventListener('click',()=>{closeDrawer();__LIVE.logout()});", "logout");
js = once(js, "function showLogin(){$('#app').hidden=true;$('#login').hidden=false;$('#lu').value='';$('#lp').value='';$('#lerr').textContent=''}", "function showLogin(){__LIVE.logout()}", "showLogin");
js = once(js, "$('#demoUsers').innerHTML=", "if($('#demoUsers'))$('#demoUsers').innerHTML=", "demo users list");
js = once(js, "$('#loginForm').addEventListener('submit',e=>{e.preventDefault();const nm=$('#lu').value.trim().toLowerCase(),u=nm&&USERS.find(x=>x.user===nm);", "false&&$('#loginForm').addEventListener('submit',e=>{e.preventDefault();const nm=$('#lu').value.trim().toLowerCase(),u=nm&&USERS.find(x=>x.user===nm);", "demo login handler");
// shared data: only a manager may wipe or reload the sample data
js = once(js, "$('#resetBtn').addEventListener('click',()=>{S=fresh();", "$('#resetBtn').addEventListener('click',()=>{if(!isMgr()){toast('רק מנהל יכול לאפס את הנתונים');return}S=fresh();", "reset guard");
js = once(js, "$('#fullBtn').addEventListener('click',()=>{S=fresh();", "$('#fullBtn').addEventListener('click',()=>{if(!isMgr()){toast('רק מנהל יכול לטעון נתונים');return}S=fresh();", "full guard");
// AI plan reading: through the server function, the key is a server secret
js = once(js, "pjAK=()=>{try{return localStorage.getItem(PJ_AK)||''}catch(_){return ''}}", "pjAK=()=>'server'", "AI key");
js = once(js, "r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':pjAK(),'anthropic-version':'2026-10-21','anthropic-beta':'server-side-fallback-2026-07-01','anthropic-dangerous-direct-browser-access':'true'},", "r=await __LIVE.aiFetch({", "AI fetch");
// AI not switched on yet on the server (no key): say so, instead of "no internet"
js = once(js, "if(r.status===401||r.status===403)throw {code:'bad_key'};if(!r.ok)throw {code:'api_'+r.status};", "if(r.status===401||r.status===403)throw {code:'bad_key'};if(r.status===503)throw {code:'not_granted'};if(!r.ok)throw {code:'api_'+r.status};", "AI not configured");
// Orel 2026-11-15: a manager can delete a project in "פרויקטים ודירות" (the server also blocks non-managers, migration 0005)
js = once(js, "return `<a class=\"card pj-card\" href=\"#proj-${p.id}\"><div class=\"pj-cover\">${pjCover(p)}",
  "return `<a class=\"card pj-card\" href=\"#proj-${p.id}\"><div class=\"pj-cover\">${pjCover(p)}${mgr?`<button type=\"button\" class=\"pj-del\" data-x=\"projdel\" data-id=\"${esc(p.id)}\" title=\"מחיקת הפרויקט\" aria-label=\"מחיקת הפרויקט ${esc(p.name)}\">${ic('x',16)}</button>`:''}", "project delete button");
js = once(js, "if(x==='projlt'){pjListTab=t.dataset.t;render()}",
  "if(x==='projlt'){pjListTab=t.dataset.t;render()}\n    if(x==='projdel'){e.preventDefault();e.stopPropagation();if(!isMgr()||!p)return;if(!confirm('למחוק את הפרויקט \"'+p.name+'\"?\\nהפרויקט, הדגמים, המחירון והסיורים שלו יימחקו לכל הצוות. אי אפשר לבטל.'))return;const st=pjS();st.projects=st.projects.filter(q=>q.id!==p.id);const sh=st.shares||{};Object.keys(sh).forEach(k=>{if(sh[k]&&sh[k].pid===p.id)delete sh[k]});delete pjSel[p.id];save();toast('הפרויקט \"'+p.name+'\" נמחק');if(location.hash.startsWith('#proj-'+p.id))location.hash='projects';else render();return}", "project delete handler");
head = once(head, ".pj-badge{position:absolute;top:12px;inset-inline-start:12px}",
  ".pj-badge{position:absolute;top:12px;inset-inline-start:12px}.pj-del{position:absolute;bottom:10px;inset-inline-end:10px;z-index:2;width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:50%;background:rgba(6,38,49,.72);color:#fff;cursor:pointer}.pj-del:hover,.pj-del:focus-visible{background:#c0392b}", "project delete css");
// Orel 2026-11-15: the live system never invents leads. The demo's simulated incoming leads are removed.
js = once(js, "setInterval(liveLead,70000);setTimeout(liveLead,25000);", "/* live system: no simulated incoming leads */", "no simulated leads");
// Orel 2026-11-15: a lead with no seller/coordinator (none in Fireberry) shows "מנהל מערכת" (Orel 22:51), not the first user (אוראל)
js = once(js, "const user=id=>USERS.find(u=>u.id===id)||USERS[0];", "const __NOONE={id:null,user:'',name:'מנהל מערכת',role:'none',c:'#c8cdd2'};const __XU={};const user=id=>(id==null||id==='')?__NOONE:typeof id==='string'&&id.startsWith('x:')?(__XU[id]||(__XU[id]={id,user:'',name:id.slice(2),role:'none',c:'#9aa5ab'})):(USERS.find(u=>u.id===id)||USERS[0]);", "unassigned shows as unassigned");
// Orel 2026-11-15: manager bulk tool in "לקוחות ולידים": tick / select all filtered, then assign seller, coordinator or stage.
// Only our system; Fireberry is never written. Bulk stage change records a note per lead but does not fire automations.
js = once(js, "const list=base.filter(l=>(f.stage==='all'||l.stage===f.stage)&&(f.source==='all'||l.source===f.source)&&",
  "const list=base.filter(l=>(f.stage==='all'||l.stage===f.stage)&&(f.source==='all'||l.source===f.source)&&(!f.who||f.who==='all'||(f.who==='none'?(!l.rep&&!l.coord):(l.rep===f.who||l.coord===f.who)))&&", "bulk: people filter");
js = once(js, "<div class=\"tbl-wrap fade-in\"><table><thead><tr><th>לקוח</th><th>שלב</th><th>סטטוס</th><th>מוכר</th>",
  "${isMgr()?blkBar(list):''}<div class=\"tbl-wrap fade-in\"><table><thead><tr>${isMgr()?`<th class=\"blk-cb\"><input type=\"checkbox\" data-blk=\"all\" aria-label=\"בחר הכל\" ${list.length&&list.every(l=>BLK.has(l.id))?'checked':''}></th>`:''}<th>לקוח</th><th>שלב</th><th>סטטוס</th><th>${isMgr()?'מוכר / מתאם':'מוכר'}</th>", "bulk: header");
js = once(js, "${list.map(l=>{const r=rep(l.rep);return `<tr data-lead=\"${l.id}\">",
  "${list.map(l=>{const r=rep(l.rep);return `<tr data-lead=\"${l.id}\">${isMgr()?`<td class=\"blk-cb\"><input type=\"checkbox\" data-blk=\"${l.id}\" aria-label=\"סמן את ${esc(l.name)}\" ${BLK.has(l.id)?'checked':''}></td>`:''}", "bulk: row checkbox");
js = once(js, "${mstChip(l)}</div></td><td>${r.name}</td>",
  "${mstChip(l)}</div></td><td>${r.name}${isMgr()&&l.coord?`<small class=\"blk-co\">מתאם: ${esc(user(l.coord).name)}</small>`:''}</td>", "bulk: coordinator in row");
js = once(js, "e.target.closest('.stg-sel,.proc-sel'))return;", "e.target.closest('.stg-sel,.proc-sel,.blk-cb,.blk-bar'))return;", "bulk: clicks don't open the lead");
js += `
const BLK=new Set();let BLKLIST=[];
// Orel 2026-11-22: "סמן מספר מסוים, נגיד 322" + split half-half without ticking one by one.
// N = the first N in the current list order, skipping leads already updated in this session (so 370 to A, then the next 370 to B).
let BLKN='';const BLKDONE=new Set();
const blkLeft=()=>BLKLIST.filter(id=>!BLKDONE.has(id));
async function blkHand(ls,to){
  if(!confirm('להוריד '+ls.length+' לידים אל '+user(to).name+' להתקשר?\\nכל ליד יקבל סטטוס "ליד חדש" ומשימת שיחה להיום, ויופיע אצלו/ה למעלה ב"לטפל עכשיו". נשלחת התראה אחת לטלפון. שום דבר לא משתנה ב-Fireberry.'))return;
  const ids=ls.map(l=>l.id);let n=0;
  try{for(let i=0;i<ids.length;i+=500){const r=await __LIVE.leadAssign(ids.slice(i,i+500),to,true);n+=r.n||0;
    (r.leads||[]).forEach(x=>{const l=S.leads.find(y=>y.id===x.id);if(!l)return;Object.assign(l,x.patch||{});delete l.ssWhy;
      if(x.note){l.notes=l.notes||[];l.notes.push(x.note)}__LIVE.leadSynced(l);BLKDONE.add(l.id);BLK.delete(l.id)})}}
  catch(e){const m=String((e&&e.message)||e||'');toast((n?n+' לידים הועברו, השאר לא: ':'')+(/forbidden|42501/.test(m)?'רק מנהל יכול להעביר לידים':/fetch|network/i.test(m)?'אין חיבור לשרת. נסו שוב.':'ההעברה לא נשמרה. נסו שוב.'));render();return}
  render();toast(n+' לידים הועברו אל '+user(to).name+' להתקשר'+(blkLeft().length?' · '+blkLeft().length+' עוד לא חולקו':''));
}
function blkPick(n){n=Math.max(0,Math.floor(+n||0));const ids=blkLeft();BLK.clear();ids.slice(0,n).forEach(id=>BLK.add(id));
  if(n>ids.length)toast('נשארו רק '+ids.length+' לידים שעוד לא עודכנו, כולם סומנו');render()}
function blkBar(list){
  BLKLIST=list.map(l=>l.id);
  const f=leadFilter,n=BLK.size,opt=(a,v)=>a.map(u=>'<option value="'+u.id+'"'+(v===u.id?' selected':'')+'>'+esc(u.name)+(u.role==='coord'&&u.alt?' (מתאם)':u.alt?' (מוכר)':'')+'</option>').join('');
  return '<div class="blk-bar fade-in" role="region" aria-label="פעולות על כמה לידים">'
   +'<select class="sel" id="blk-who" aria-label="סינון לפי איש צוות"><option value="all">כל הצוות</option><option value="none"'+(f.who==='none'?' selected':'')+'>מנהל מערכת (בלי שיוך)</option>'+opt(USERS.filter(u=>u.role!=='manager'),f.who)+'</select>'
   +'<button type="button" class="btn glass" data-blkx="all">בחר הכל ('+list.length+')</button>'
   +'<span class="blk-cnt"><input type="number" class="inp" id="blk-num" min="1" max="'+list.length+'" inputmode="numeric" placeholder="כמה?" value="'+(BLKN||'')+'" aria-label="כמה לידים לסמן"><button type="button" class="btn glass" data-blkx="num">סמן</button><button type="button" class="btn glass" data-blkx="half" title="ממלא חצי מהלידים שעוד לא חולקו">חצי</button></span>'
   +(n?'<button type="button" class="btn glass" data-blkx="none">נקה</button>':'')
   +'<b class="blk-n">'+n+' מסומנים</b>'
   +'<select class="sel" id="blk-rep" aria-label="מוכר"><option value="">מוכר: ללא שינוי</option><option value="-">מנהל מערכת</option>'+opt(REPS)+'</select>'
   +'<select class="sel" id="blk-coord" aria-label="מתאם"><option value="">מתאם: ללא שינוי</option><option value="-">מנהל מערכת</option>'+opt(COORDS)+'</select>'
   +'<select class="sel" id="blk-stage" aria-label="סטטוס"><option value="">סטטוס: ללא שינוי</option>'+STAGES.map(x=>'<option value="'+x.id+'">'+x.name+'</option>').join('')+'</select>'
   +'<button type="button" class="btn dark" data-blkx="apply"'+(n?'':' disabled')+'>החל על '+n+'</button></div>';
}
document.addEventListener('change',e=>{
  const t=e.target;if(!t||!isMgr())return;
  if(t.dataset&&t.dataset.blk){const ids=t.dataset.blk==='all'?BLKLIST:[t.dataset.blk];
    ids.forEach(id=>t.checked?BLK.add(id):BLK.delete(id));render();return}
  if(t.id==='blk-who'){leadFilter.who=t.value;render()}
});
document.addEventListener('input',e=>{if(e.target&&e.target.id==='blk-num')BLKN=e.target.value});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target&&e.target.id==='blk-num'){e.preventDefault();const b=document.querySelector('[data-blkx="num"]');if(b)b.click()}});
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-blkx]');if(!b||!isMgr())return;
  const x=b.dataset.blkx;
  if(x==='all'){BLKLIST.forEach(id=>BLK.add(id));render();return}
  if(x==='none'){BLK.clear();render();return}
  if(x==='num'){const v=$('#blk-num').value;if(!(+v>0)){toast('כתבו כמה לידים לסמן');return}BLKN=String(Math.floor(+v));blkPick(BLKN);return}
  if(x==='half'){const h=Math.ceil(blkLeft().length/2);BLKN=String(h);blkPick(h);return}
  if(x==='apply'){
    const r=$('#blk-rep').value,c=$('#blk-coord').value,st=$('#blk-stage').value;
    if(!r&&!c&&!st){toast('בחרו מוכר, מתאם או סטטוס');return}
    const ls=S.leads.filter(l=>BLK.has(l.id));
    // Orel 2026-11-22 "תוריד להם את הלידים להתקשר": one person + status "ליד חדש" (or no change) = a real hand-over (0064 lead_assign):
    // status ליד חדש, a first call today, "לטפל עכשיו" on their dashboard, one push. Kept against the Fireberry sync like any hand-over.
    const one=r&&c?'':(r||c);
    if(one&&one!=='-'&&(!st||st==='new')&&typeof __LIVE!=='undefined'&&__LIVE.leadAssign&&__LIVE.canAssign&&__LIVE.canAssign()){blkHand(ls,one);return}
    if(!confirm('לעדכן '+ls.length+' לידים?'+(r?'\\nמוכר: '+(r==='-'?'מנהל מערכת':user(r).name):'')+(c?'\\nמתאם: '+(c==='-'?'מנהל מערכת':user(c).name):'')+(st?'\\nסטטוס: '+stg(st).name:'')))return;
    ls.forEach(l=>{const msg=[];
      if(r){l.rep=r==='-'?null:r;msg.push('מוכר: '+rep(l.rep).name)}
      if(c){l.coord=c==='-'?null:c;msg.push('מתאם: '+user(l.coord).name)}
      if(st&&l.stage!==st){msg.push('הועבר מ"'+stg(l.stage).name+'" ל"'+stg(st).name+'"');l.stage=st;l.touch=0.05}
      if(msg.length)l.notes.push({t:'עכשיו',x:'עדכון קבוצתי ('+ME.name+'): '+msg.join(', ')})});
    ls.forEach(l=>BLKDONE.add(l.id));BLK.clear();save();render();toast('עודכנו '+ls.length+' לידים'+(blkLeft().length?' · '+blkLeft().length+' עוד לא עודכנו':''));
  }
});
`;
head = once(head, ".pj-badge{position:absolute;top:12px;inset-inline-start:12px}",
  ".pj-badge{position:absolute;top:12px;inset-inline-start:12px}.blk-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px;padding:10px 12px;border-radius:14px;background:#f2f8fa}.blk-bar .sel{max-width:190px}.blk-n{margin-inline-start:4px}.blk-cnt{display:inline-flex;gap:6px;align-items:center}.blk-cnt .inp{width:86px;min-height:38px;padding:6px 10px;border:1px solid #d5e0e4;border-radius:12px;background:#fff;font:inherit;text-align:center}.blk-cb{width:34px;text-align:center}.blk-cb input{width:18px;height:18px;cursor:pointer}.blk-co{display:block;color:#6b7c85;font-size:12px}", "bulk css");
// Orel 2026-11-15: closed end-columns 9 "לא רלוונטי", 10 "ליד לא תקין", 11 "לא רלוונטי אחרי פגישה" (incl. נפל מליווי).
// Closed like "נחתם ליווי": not counted as an open lead, not in today's work.
js = once(js, "{id:'proposal',name:'7. הצעה נשלחה'},{id:'won',name:'8. נחתם ליווי'}", "{id:'proposal',name:'7. הצעה נשלחה'},{id:'won',name:'8. נחתם ליווי'},{id:'lost',name:'9. לא רלוונטי'},{id:'invalid',name:'10. ליד לא תקין'},{id:'lostmeet',name:'11. לא רלוונטי אחרי פגישה'}", "closed stages");
{ const n = js.split("l.stage!=='won'").length - 1, m = js.split("x.stage!=='won'").length - 1;
  if (n < 20 || m !== 2) throw new Error(`closed stage: expected 20+ and 2, got ${n}+${m}`);
  js = js.split("l.stage!=='won'").join("!['won','lost','invalid','lostmeet'].includes(l.stage)").split("x.stage!=='won'").join("!['won','lost','invalid','lostmeet'].includes(x.stage)"); }
// Orel 2026-11-15 ("186 meetings today"): a meeting-stage lead with no meeting record counted as "today" through the demo's
// next-step fallback. A lead from Fireberry counts only by its real meeting date.
{ const a = "(l.meet?l.meet.date===TODAY_ISO:l.next.d===0)", n = js.split(a).length - 1;
  if (n !== 4) throw new Error("meet today: expected 4, got " + n);
  js = js.split(a).join("(l.meet?l.meet.date===TODAY_ISO:(!l.fb&&l.next.d===0))"); }
head = once(head, ".blk-bar{", ".s-lost,.s-invalid,.s-lostmeet{background:#f1f2f4!important;color:#5d6770!important}.blk-bar{", "closed stage colors");
// Live data is ~12,000 leads (all of Fireberry). The demo drew every lead on every screen (8-10 s). Same screens, same order,
// but long lists draw the first rows with "הצג עוד", and scores are computed once per sort.
{ const a = "sort((a,b)=>score(b)-score(a))", n = js.split(a).length - 1; if (n < 5) throw new Error("score sort: " + n);
  js = js.split(a).join("sort(scoreCmp())"); }
js = once(js, "sort((a,b)=>S.aiSorted?score(b.l)-score(a.l):0)", "sort(S.aiSorted?(()=>{const c=scoreCmp();return (a,b)=>c(a.l,b.l)})():tkCmp)", "tasks2: cached score sort");
js = once(js, "${ls.map(x=>`<div class=\"task ", "${ls.slice(0,TSHOW).map(x=>`<div class=\"task ", "tasks2: first rows");
js = once(js, "'<div class=\"empty\" style=\"padding:12px\">אין משימות</div>'}</div>`}).join('')}</div>`;\n}\nfunction setStatus",
  "'<div class=\"empty\" style=\"padding:12px\">אין משימות</div>'}${ls.length>TSHOW?`<button type=\"button\" class=\"btn glass more-row\" data-x=\"tshow\">הצג עוד (${ls.length-TSHOW})</button>`:''}</div>`}).join('')}</div>`;\n}\nfunction setStatus", "tasks2: show more");
// a closed lead's finished next step from more than a week ago is history, not today's work
js = once(js, "const out=[];L.forEach(l=>{if(!['won','lost','invalid','lostmeet'].includes(l.stage)||l.next.d<=1)out.push(", "const out=[];L.forEach(l=>{if((!['won','lost','invalid','lostmeet'].includes(l.stage)||l.next.d<=1)&&!(l.done&&l.next.d<-7))out.push(", "tasks: no old finished steps");
js = once(js, "sort((a,b)=>S.aiSorted?score(b)-score(a):0)", "sort(S.aiSorted?scoreCmp():()=>0)", "tasks: cached score sort");
js = once(js, "${list.map(l=>{const r=rep(l.rep);return `<tr data-lead", "${list.slice(0,LSHOW).map(l=>{const r=rep(l.rep);return `<tr data-lead", "leads: first rows");
js = once(js, "אין לידים שמתאימים לסינון</td></tr>`}\n  </tbody></table></div>`;",
  "אין לידים שמתאימים לסינון</td></tr>`}\n  </tbody></table></div>${list.length>LSHOW?`<div class=\"more-row\"><button type=\"button\" class=\"btn glass\" data-x=\"lshow\">הצג עוד (מוצגים ${LSHOW} מתוך ${list.length})</button></div>`:''}`;", "leads: show more");
js = once(js, "${ls.map(l=>{const s=score(l),h=heat(s),r=rep(l.rep);return `<div class=\"kc\"", "${ls.slice(0,80).map(l=>{const s=score(l),h=heat(s),r=rep(l.rep);return `<div class=\"kc\"", "pipeline: first cards");
js = once(js, "'<div class=\"empty\" style=\"padding:16px;font-size:12px\">גררו לכאן</div>'}",
  "'<div class=\"empty\" style=\"padding:16px;font-size:12px\">גררו לכאן</div>'}${ls.length>80?`<div class=\"more-note\">ועוד ${ls.length-80} · הרשימה המלאה ב\"לקוחות ולידים\"</div>`:''}", "pipeline: more note");
js = once(js, "${ls.map(l=>`<div class=\"task ", "${ls.slice(0,TSHOW).map(l=>`<div class=\"task ", "tasks: first rows");
js = once(js, "'<div class=\"empty\" style=\"padding:12px\">אין משימות</div>'}</div>`}).join('')}</div>`;\n}\nfunction vQueue",
  "'<div class=\"empty\" style=\"padding:12px\">אין משימות</div>'}${ls.length>TSHOW?`<button type=\"button\" class=\"btn glass more-row\" data-x=\"tshow\">הצג עוד (${ls.length-TSHOW})</button>`:''}</div>`}).join('')}</div>`;\n}\nfunction vQueue", "tasks: show more");
js = once(js, "$('#lq').addEventListener('input',e=>{leadFilter.q=e.target.value;rerender()})", "$('#lq').addEventListener('input',e=>{leadFilter.q=e.target.value;clearTimeout(LQ_T);LQ_T=setTimeout(()=>{if(cur()==='leads')rerender()},220)})", "leads filter: redraw after typing pauses");
js = once(js, "${q.map(l=>leadLi(l,", "${q.slice(0,TSHOW).map(l=>leadLi(l,", "queue: first rows");
js = once(js, "${met.map(l=>leadLi(l,", "${met.slice(0,TSHOW).map(l=>leadLi(l,", "queue meetings: first rows");
js += `
// 2026-11-29 (Mor: typing and screens are heavy on her computer): 60 rows first (was 200; "הצג עוד" adds more),
// and the leads filter redraws once the typing pauses instead of on every letter
let LSHOW=60,TSHOW=100,LQ_T=0;
function scoreCmp(){const m=new Map(),g=l=>{let v=m.get(l);if(v===undefined){v=score(l);m.set(l,v)}return v};return (a,b)=>g(b)-g(a)}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-x="lshow"],[data-x="tshow"]');if(!b)return;
  if(b.dataset.x==='lshow')LSHOW+=500;else TSHOW+=200;render()});
`;
head = once(head, ".blk-bar{", ".more-row{display:flex;justify-content:center;margin:12px auto}.more-note{padding:10px;font-size:12px;color:#6b7c85;text-align:center}.blk-bar{", "show more css");
// analytics screens on real Fireberry facts (managers; __LIVE.fba from the fb_analytics RPC). Without it they keep the demo logic.
js = once(js, "const anaSum=days=>{", "const anaSum=days=>{if(FBA)return fbSum(days);", "ana: sum");
// data screen: pick any month since 1.5.26 (FBA), instead of only "last month"
js = once(js, "<div class=\"seg\" role=\"tablist\">${[['today','היום'],['week','השבוע'],['month','החודש'],['prev',PREV_NAME]]", "${FBA?fbMonthPick():''}<div class=\"seg\" role=\"tablist\">${(FBA?[['today','היום'],['week','השבוע'],['month','החודש']]:[['today','היום'],['week','השבוע'],['month','החודש'],['prev',PREV_NAME]])", "ana: month picker");
js = once(js, "const RN={today:'היום',week:'השבוע',month:MONTH_NAME+' עד היום',prev:PREV_NAME+' (חודש מלא)'};", "const RN={today:'היום',week:'השבוע',month:MONTH_NAME+' עד היום',prev:PREV_NAME+' (חודש מלא)'};if(/^m:/.test(anaRange))RN[anaRange]=fbMonthLabel(anaRange)+(anaRange.slice(2)===TODAY_ISO.slice(0,7)?' עד היום':' (חודש מלא)');", "ana: month label");
js = once(js, "<h3>לפי עובד</h3><p class=\"sub\">${anaRange==='prev'?PREV_NAME:MONTH_NAME+' עד היום'}</p>", "<h3>לפי עובד</h3><p class=\"sub\">${RN[anaRange]||MONTH_NAME+' עד היום'}</p>", "ana: per person label");
js = once(js, "*(anaRange==='prev'?1:T.days/WD_TOTAL)", "*(anaRange==='prev'||/^m:/.test(anaRange)?1:T.days/WD_TOTAL)", "ana: spend month");
js = once(js, "function anaDays(r){", "function anaDays(r){if(FBA)return fbDays(r);", "ana: days");
js = once(js, "function anaCompare(r){", "function anaCompare(r){if(FBA)return fbCompare(r);", "ana: compare");
js = once(js, "function srcQuality(){", "function srcQuality(){if(FBA)return fbQualityRows(null);", "quality: rows");
js = once(js, "function vQuality(){", "function vQuality(){if(FBA)return fbVQuality();", "quality: screen");
js = once(js, " · כל מה שקרה במערכת, יום אחרי יום.", " · ${T.fb?'נתוני אמת מפיירברי לפי תאריך הפעולה, עודכן '+fbAt():'כל מה שקרה במערכת, יום אחרי יום'}.", "ana: subtitle");
js = once(js, "const steps=[[", "const steps=T.fb?[['לידים נכנסו',T.c.leads,null],['נוצר קשר',T.c.contacted,70],['תואמה פגישה',T.c.meet,35],['הגיעו לפגישה',T.c.arrived,60],['נרשמו לליווי',T.c.enrolled,45],['סגרו דירה',T.c.closed,60]]:[[", "ana: cohort funnel");
js = once(js, "l2s=pc(T.signed,T.leads)", "l2s=T.fb?pc(T.c.enrolled,T.c.leads):pc(T.signed,T.leads)", "ana: lead to signed");
js = once(js, "האחוז הוא ההמרה מהשלב הקודם. בסוגריים: יעד בריא לשלב.", "${T.fb?'הלידים שנכנסו בתקופה ומה קרה איתם עד היום. ':''}האחוז הוא ההמרה מהשלב הקודם. בסוגריים: יעד בריא לשלב.", "ana: funnel sub");
js = once(js, "f[1]/Math.max(1,T.leads)", "f[1]/Math.max(1,steps[0][1])", "ana: funnel width");
js = once(js, "<span>הגיעו ולא נרשמו</span><small>${pf(100-enrR)}</small>", "<span>הגיעו ולא נרשמו</span><small>${pf(Math.max(0,100-enrR))}</small>", "ana: attended not enrolled pct");
js = once(js, "${T.attended-T.enrolled}", "${Math.max(0,T.attended-T.enrolled)}", "ana: attended not enrolled");
js = once(js, "<span>לא הגיעו בלי להודיע</span>", "<span>${T.fb?'פגישות שעברו בלי עדכון סטטוס':'לא הגיעו בלי להודיע'}</span>", "ana: noshow label");
js = once(js, "${T.noshow} לא הגיעו`", "${T.noshow} ${T.fb?'בלי עדכון':'לא הגיעו'}`", "ana: noshow hint");
js = once(js, "${T.noshow?`<div class=\"nudge\">", "${T.noshow&&!T.fb?`<div class=\"nudge\">", "ana: noshow nudge");
js = once(js, "'trophy',T.signed,'חתמו בסוף'", "'trophy',T.signed,T.fb?'סגרו דירה':'חתמו בסוף'", "ana: closed kpi");
js = once(js, "${T.dealCancel} ביטלו אחרי חתימה", "${T.dealCancel} ${T.fb?'נפלו מליווי':'ביטלו אחרי חתימה'}", "ana: dropped hint");
js = once(js, "<span>ביטלו אחרי חתימה</span>", "<span>${T.fb?'נפלו מליווי':'ביטלו אחרי חתימה'}</span>", "ana: dropped label");
js = once(js, "const srcRows=Object.entries(ANA_SRC)", "const srcRows=T.fb?T.src.slice(0,12).map(x=>({s:{name:esc(FBA.S[x.i]),c:fbColor(x.i)},ld:x.ld,sch:x.sch,att:x.att,sg:x.sg,show:pc(x.att,x.sch),l2s:pc(x.sg,x.ld)})):Object.entries(ANA_SRC)", "ana: sources");
js = once(js, "const coordRows=COORDS.map(u=>{const m=M(u.id,anaRange===", "const coordRows=COORDS.map(u=>{if(T.fb){const q=fbU(T,u.id).c;return {u,a:q.a,b:q.b,c:q.c}}const m=M(u.id,anaRange===", "ana: coordinators");
js = once(js, "const sellRows=REPS.filter(u=>u.role==='seller').map(u=>{", "const sellRows=REPS.filter(u=>u.role==='seller').map(u=>{if(T.fb){const q=fbU(T,u.id).s;return {u,a:q.a,c:q.c}}", "ana: sellers");
js = once(js, "<td>${fmt(r.revenue)}</td>", "<td>${r.revenue==null?'—':fmt(r.revenue)}</td>", "ana: journal revenue");
js = once(js, "<h2 class=\"sec-t\">מדדים נוספים שהעסק צריך</h2>", "${T.fb?fbExtra(T):''}<div style=\"${T.fb?'display:none':''}\"><h2 class=\"sec-t\">מדדים נוספים שהעסק צריך</h2>", "ana: extra open");
js = once(js, "</div>\n  <div class=\"grid g-2 stagger\" style=\"margin-top:16px\">\n   <div class=\"card\"><div class=\"card-head\"><div><h3>המרה לפי מקור</h3>", "</div></div>\n  <div class=\"grid g-2 stagger\" style=\"margin-top:16px\">\n   <div class=\"card\"><div class=\"card-head\"><div><h3>המרה לפי מקור</h3>", "ana: extra close");
// fast login: leads arrive without their full note history; a lead's notes load when its card or deal page opens
js = once(js, "const hist=[...l.notes.slice().reverse(),{t:touchTxt(l.touch),x:'מגע אחרון עם '+r.name},{t:l.created===0?'היום':'לפני '+l.created+' ימים',x:'הליד נכנס מ'+src(l.source).name}];", "const hist=leadHist(l,r);", "notes: drawer history helper");
js = once(js, "function openLead(id){\n  const l=S.leads.find(x=>x.id===id);if(!l)return;", "function openLead(id){\n  const l=S.leads.find(x=>x.id===id);if(!l)return;__LIVE.notes(l,()=>{const d=$('#drawer');if(d.dataset.id!==id||!d.classList.contains('open'))return;const t=d.querySelectorAll('.tl');if(t.length)t[t.length-1].innerHTML=leadHist(l,rep(l.rep)).map(x=>`<div>${esc(x.x)}<small>${x.t}</small></div>`).join('')});", "notes: drawer load");
js = once(js, "function vDeal(id){\n  const l=S.leads.find(x=>x.id===id);if(!l)return `<div class=\"empty\">העסקה לא נמצאה</div>`;", "function vDeal(id){\n  const l=S.leads.find(x=>x.id===id);if(!l)return `<div class=\"empty\">העסקה לא נמצאה</div>`;__LIVE.notes(l,()=>{if(location.hash.includes(id))render()});", "notes: deal page load");
// one place for all of a client's notes: the notes card lists every note (Fireberry, team, system), newest first
js = once(js, 'function notesCard(l){const N=l.cnotes||[];', "function notesCard(l){const N=l.cnotes||[];__LIVE.notes(l,()=>{const h=document.getElementById('cnHist');if(h&&h.dataset.id===l.id)h.outerHTML=cnHist(l);const c=document.getElementById('cnCount');if(c&&c.dataset.id===l.id)c.textContent=cnCount(l)+' הערות'});", "notes card: load all notes");
js = once(js, '${N.length?`<span class="chip">${N.length} הערות</span>`:\'\'}</div>\n   ${callBox(l)}', "<span class=\"chip\" id=\"cnCount\" data-id=\"${l.id}\">${cnCount(l)} הערות</span></div>\n   ${callBox(l)}", "notes card: count");
js = once(js, '${N.length?`<div class="cn-list">${N.slice().reverse().map(n=>`<div class="cn-i ${n.key?\'key\':\'\'}"><div class="cn-h"><b>${esc(n.by)}</b>${n.mood?`<span>${moodTxt(n.mood)}</span>`:\'\'}${n.key?\'<span>📌 דגש</span>\':\'\'}<small>${esc(n.at)}</small></div><p>${esc(n.text)}</p></div>`).join(\'\')}</div>`:\'\'}</div>`;', "${cnHist(l)}</div>`;", "notes card: full history");
js += "\n" + readFileSync("live/notes-card.js", "utf8");
// client card reorganised for ease of use (Orel 2026-11-17): new header with quick actions + overview in a work column
// and a side column of sections that open and close. Same cards and buttons; only the arrangement changes (client-card.js).
{
  const a0 = "  const head=`<div class=\"head fade-in\"><div><button type=\"button\" class=\"btn sm glass\" data-x=\"back\"";
  const z0 = "  if(cTab==='timeline')body=`<div class=\"card\"><div class=\"card-head\"><div><h3>ציר זמן מלא";
  const a = js.indexOf(a0), z = js.indexOf(z0);
  if (a < 0 || z < a || js.indexOf(a0, a + 1) >= 0 || js.indexOf(z0, z + 1) >= 0) throw new Error("patch \"client card\" region not found once");
  const old = js.slice(a, z);
  for (const k of ["hoMini(l)", "fbCard(l)", "confCard(l)", "prodCard(l)", "qMini(l)", "notesCard(l)", "trackCard(l)", "wantCard(l)", "leadTasksBlock(l)", "leadStatusBlock(l)", "keyStrip(l)", "timelineHtml(l,5)"]) if (!old.includes(k)) throw new Error("client card: demo no longer has " + k);
  js = js.slice(0, a) + "  const head=ccHead(l,tabs);\n  let body='';\n  if(cTab==='overview')body=ccOverview(l);\n" + js.slice(z);
}
js += "\n" + readFileSync("live/client-card.js", "utf8");
// copy buttons next to the phone and each client detail + "העתקת פרטים" for all of them (Orel 2026-11-30)
js += "\n" + readFileSync("live/cc-copy.js", "utf8");
// change the client's name from the card header, for the whole team (Orel 2026-12-01, 0185 lead_rename)
js += "\n" + readFileSync("live/lead-rename.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/lead-rename.css", "utf8")}</style>\n<div class="sea"`, "lead rename css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/cc-copy.css", "utf8")}</style>\n<div class="sea"`, "client card copy css");
// 0094 six-month follow-up: consent for mailings (spam law) in the client card side column
js += "\n" + readFileSync("live/followup.js", "utf8");
// previous / next lead arrows at the top-left of the client card, following the list it was opened from (Orel 2026-11-23)
js += "\n" + readFileSync("live/client-nav.js", "utf8");
// smart statuses (Orel 2026-11-17, שלב ב): one status in our system, next step per status, closing with a reason,
// automatic "אין מענה" / "נוצר קשר" from the client's real Voice Center calls (lead_calls, 0028), "הגיע?" after the meeting
js += "\n" + readFileSync("live/smart-status.js", "utf8");
// the notes panel's "last call" was simulated in the demo; it now shows the client's real last Voice Center call
js = once(js, "function callBox(l){const c=lastCall(l);", "function callBox(l){const c=ssLastCall(l);", "call box: real call");
js = once(js, "<small>${c.at} · ${c.len} דק׳ · ${esc(c.who)} · ההקלטה נשמרה</small>", "<small>${c}</small>", "call box: real call text");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/client-card.css", "utf8")}</style>\n<div class="sea"`, "client card css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/client-nav.css", "utf8")}</style>\n<div class="sea"`, "client nav css");
// side menu in titled groups (מדדים, אוטומציות, ...); the demo's flat menu with "עוד כלים" stays in the code, unused
js = once(js, "function renderNav(cur){", "function renderNavDemo(cur){", "nav: grouped menu");
js += "\n" + readFileSync("live/nav-groups.js", "utf8");
js += "\n" + readFileSync("live/meet-mode.js", "utf8");
js += "\nfunction leadHist(l,r){return [...l.notes.slice().reverse(),{t:touchTxt(l.touch),x:'מגע אחרון עם '+r.name},{t:l.created===0?'היום':'לפני '+l.created+' ימים',x:'הליד נכנס מ'+src(l.source).name}]}\n";
js += "\n" + readFileSync("live/fb-analytics.js", "utf8");
// manager KPIs per team member + live status feed (managers only; __LIVE.mgrKpis / __LIVE.mgrFeed RPCs)
js = once(js, "{id:'home',name:'הבית',ic:'home',grp:'ראשי'},", "{id:'home',name:'הבית',ic:'home',grp:'ראשי'},{id:'kpi',name:'מדדי צוות',ic:'spark',grp:'ראשי'},{id:'targets',name:'לוח בקרה ויעדים',ic:'target',grp:'ביצועי צוות'},", "kpi: nav");
js = once(js, "const R={finplan:vFinPlan,", "const R={kpi:vKpi,targets:vTargets,finplan:vFinPlan,", "kpi: route");
// company dashboard (Fireberry's 13 tiles) + company targets (managers only; __LIVE.companyDash / setCompanyTarget, 0017)
js += "\n" + readFileSync("live/company-dash.js", "utf8");
head = once(head, ".more-row{", ".cd-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:14px}.cd-tile{display:flex;flex-direction:column;align-items:center;gap:4px;padding:22px 10px 14px;background:#fff;border:1px solid #e6e7e8;border-radius:10px;cursor:pointer;font:inherit;color:#676767;text-align:center;min-width:0}.cd-tile:hover,.cd-tile.on{border-color:#3166ff;box-shadow:0 2px 10px rgba(49,102,255,.12)}.cd-tile:focus-visible{outline:2px solid #3166ff;outline-offset:2px}.cd-n{font-family:var(--f-display);font-weight:700;font-size:40px;line-height:1.05;font-variant-numeric:tabular-nums}.cd-name{font-weight:700;font-size:17px;color:#555}.cd-sub{font-size:14px;color:#676767}.cd-when{margin-top:14px;font-size:13px;color:#2457c5}.cd-list{margin-top:14px}.cd-ms{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}.cd-m{cursor:pointer;display:grid;gap:6px;border:2px solid transparent}.cd-m.on{border-color:var(--teal,#0d6b62)}.cd-m:focus-visible{outline:2px solid #0d6b62;outline-offset:2px}.cd-m-h{display:flex;justify-content:space-between;gap:8px;font-weight:700;color:#04161d}.cd-m-h small{font-weight:400;color:#6b7c85}.cd-m-v{font-family:var(--f-display);font-weight:700;font-size:38px;line-height:1;font-variant-numeric:tabular-nums}.cd-m-v.ok{color:var(--good)}.cd-m-v.bad{color:var(--bad)}.cd-m-t,.cd-m-l{font-size:13px;color:#3a5560}.cd-m-t input{width:90px;font:inherit;padding:4px 6px;border-radius:8px;border:1px solid rgba(10,36,48,.2);color-scheme:light}.linkbtn{background:none;border:0;color:#2457c5;cursor:pointer;font:inherit;text-decoration:underline;padding:0}.cd-chart{width:100%;height:auto;margin-top:6px}.cd-bar:hover rect+rect{opacity:.8}.cd-bd td.cd-up{color:var(--good);font-weight:700}.cd-bd td.cd-dn{color:var(--bad);font-weight:700}.cd-bd tr.cd-now td{background:rgba(13,107,98,.06)}.cd-bd tr.cd-sum td{font-weight:700;border-top:2px solid rgba(10,36,48,.12)}.cd-bd th,.cd-bd td{text-align:center}.ana-month{display:inline-flex;align-items:center;gap:6px;margin-inline-end:10px;font-size:14px;color:var(--ink-2,#3a5560)}.ana-month select{font:inherit;padding:7px 10px;border-radius:999px;border:1px solid rgba(10,36,48,.18);background:#fff;color:#04161d;color-scheme:light}.ana-month.on select{background:#04161d;color:#fff;border-color:#04161d}.cd-cell{background:none;border:0;padding:2px 8px;border-radius:6px;font:inherit;color:inherit;cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}.cd-cell:hover,.cd-cell.on{background:rgba(13,107,98,.12)}.cd-cell:focus-visible{outline:2px solid #0d6b62}.cd-dd td,.cd-dd th{white-space:nowrap}.cd-bd th:first-child,.cd-bd td:first-child{text-align:start;white-space:nowrap}@media(max-width:1200px){.cd-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:640px){.cd-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.cd-n{font-size:32px}.cd-name{font-size:15px}}.more-row{", "targets: css");
// control room: "חתימות" = apartments bought this month (יד 1 + יד 2) from the verified Fireberry deals (cdSig, company-dash.js),
// revenue = Orel's definition (2026-11-17): support agreements × 5,770 + apartments bought × 24,000, before VAT (cdSig)
// home header (both home screens): real numbers for managers (cdHome, company-dash.js), the system's own otherwise
js = once(js, "function vHomeS(){\n  const T=anaSum(anaDays('month')),L=S.leads,open=L.filter(l=>!['won','lost','invalid','lostmeet'].includes(l.stage)&&!l.done);\n  const newToday=L.filter(l=>(l.created||0)===0).length,meetToday=L.filter(l=>l.stage==='meeting'&&(l.meet?l.meet.date===TODAY_ISO:(!l.fb&&l.next.d===0))).length,teamT=REPS.reduce((a,u)=>a+getTarget(u.id),0);", "function vHomeS(){\n  const T=anaSum(anaDays('month')),L=S.leads,open=L.filter(l=>!['won','lost','invalid','lostmeet'].includes(l.stage)&&!l.done);\n  let newToday=L.filter(l=>(l.created||0)===0).length,meetToday=L.filter(l=>l.stage==='meeting'&&(l.meet?l.meet.date===TODAY_ISO:(!l.fb&&l.next.d===0))).length,teamT=REPS.reduce((a,u)=>a+getTarget(u.id),0);\n  const HR=typeof cdHome==='function'?cdHome():null;if(HR){newToday=HR.newToday;meetToday=HR.meetToday;T.net=HR.sig;teamT=HR.sigT}", "home: real header");
js = once(js, "  const newToday=L.filter(l=>(l.created||0)===0).length,meetToday=L.filter(l=>l.stage==='meeting'&&(l.meet?l.meet.date===TODAY_ISO:(!l.fb&&l.next.d===0))).length;\n  const teamT=REPS.reduce((a,u)=>a+getTarget(u.id),0),revPct", "  let newToday=L.filter(l=>(l.created||0)===0).length,meetToday=L.filter(l=>l.stage==='meeting'&&(l.meet?l.meet.date===TODAY_ISO:(!l.fb&&l.next.d===0))).length;\n  let teamT=REPS.reduce((a,u)=>a+getTarget(u.id),0);const HR=typeof cdHome==='function'?cdHome():null;if(HR){newToday=HR.newToday;meetToday=HR.meetToday;T.net=HR.sig;teamT=HR.sigT}\n  const revPct", "home(mgr): real header");
js = once(js, "  <div class=\"big4 big3 stagger\">\n   <button type=\"button\" class=\"b4\" data-go=\"leads\"><b>${newToday}</b><span>לידים חדשים היום</span></button>", "  <div class=\"big4 ${HR?'':'big3 '}stagger\">\n   <button type=\"button\" class=\"b4\" data-go=\"leads\"><b>${newToday}</b><span>לידים חדשים היום</span></button>", "home: 4 tiles");
js = once(js, "<span>חתימות החודש</span><i class=\"b4-bar\"><em style=\"width:${Math.min(100,T.net/Math.max(1,teamT)*100)}%\"></em></i></button>\n  </div>", "<span>נסגרו החודש</span><i class=\"b4-bar\"><em style=\"width:${Math.min(100,T.net/Math.max(1,teamT)*100)}%\"></em></i></button>${cdAgrTile(HR)}\n  </div>", "home: agreements tile");
js = once(js, "<span>חתימות החודש מול היעד</span><i class=\"b4-bar\"><em style=\"width:${Math.min(100,T.net/Math.max(1,teamT)*100)}%\"></em></i></button>", "<span>נסגרו החודש מול היעד</span><i class=\"b4-bar\"><em style=\"width:${Math.min(100,T.net/Math.max(1,teamT)*100)}%\"></em></i></button>${cdAgrTile(HR)}", "home(mgr): agreements tile");
js = once(js, "  <div class=\"big4 stagger\">\n   <button type=\"button\" class=\"b4\" data-go=\"leads\">", "  <div class=\"big4 ${HR?'big5 ':''}stagger\">\n   <button type=\"button\" class=\"b4\" data-go=\"leads\">", "home(mgr): 5 tiles");
head = once(head, ".big3 .b4.money b small{", ".big5{grid-template-columns:repeat(5,minmax(0,1fr))}@media (max-width:1100px){.big5{grid-template-columns:repeat(3,minmax(0,1fr))}}@media (max-width:860px){.big5{grid-template-columns:repeat(2,minmax(0,1fr))}}.big3 .b4.money b small{", "home: big5 css");
js = once(js, "function vControl(){\n  const T=anaSum(anaDays('month')),P=anaSum(anaCompare('month'));", "function vControl(){\n  const T=anaSum(anaDays('month')),P=anaSum(anaCompare('month'));const CSG=FBA?cdSig():null;if(CSG){T.net=CSG.cur;T.revenue=CSG.rev;P.revenue=CSG.revPrev}", "control: deals");
js = once(js, "paceRev=Math.round(T.revenue/Math.max(.5,WD_DONE-.5)*WD_TOTAL)", "paceRev=CSG?Math.round(CSG.revPace):Math.round(T.revenue/Math.max(.5,WD_DONE-.5)*WD_TOTAL)", "control: revenue pace");
js = once(js, "paceSig=Math.round(T.net/Math.max(.5,WD_DONE-.5)*WD_TOTAL)", "paceSig=CSG?Math.round(CSG.pace):Math.round(T.net/Math.max(.5,WD_DONE-.5)*WD_TOTAL)", "control: deals pace");
js = once(js, "${chgChip(T.signed,P.signed)}<div class=\"ic\">${ic('trophy',18)}</div><div class=\"val\">${T.net}<small", "${CSG?chgChip(CSG.cur,CSG.prev):chgChip(T.signed,P.signed)}<div class=\"ic\">${ic('trophy',18)}</div><div class=\"val\">${T.net}<small", "control: deals chip");
js = once(js, "<div class=\"hint\">צפי לסוף החודש: ${paceSig}</div>", "<div class=\"hint\">${CSG?`יד 1: ${CSG.y1} · יד 2: ${CSG.y2} · `:''}צפי לסוף החודש: ${paceSig}${CSG?` · ממוצע חודשי (6 חודשים): ${cdFmt(CSG.avg6)}`:''}</div>", "control: deals hint");
js = once(js, "<div class=\"val\">${fmt(T.revenue)}</div><div class=\"lbl\">הכנסות החודש</div><div class=\"hint\">צפי ${fmt(paceRev)}", "<div class=\"val\">${T.revenue==null?'—':fmt(T.revenue)}</div><div class=\"lbl\">הכנסות החודש</div><div class=\"hint\">${T.revenue==null?'ממתין להגדרת מקור ההכנסות':'צפי '+fmt(paceRev)+(CSG?' · כולל מע״מ: '+fmt(Math.round(T.revenue*(1+CD_VAT))):'')}", "control: revenue");
js = once(js, "${T.net} חתימות נטו ו-${fmt(T.revenue)} הכנסות עד היום. בקצב הזה נסגור את החודש עם כ-${paceSig} חתימות ו-${fmt(paceRev)} (${Math.round(paceRev/tgt*100)}% מהיעד).", "${CSG?`${T.net} עסקאות (יד 1: ${CSG.y1}, יד 2: ${CSG.y2}) עד היום. בקצב הזה נסגור את החודש עם כ-${paceSig} עסקאות, מול ממוצע חודשי של ${cdFmt(CSG.avg6)}. הכנסות עד היום ${fmt(T.revenue)} לפני מע״מ (הסכמי ליווי ${fmt(CD_PRICE.agr)}, סגירות ${fmt(CD_PRICE.deal)}), צפי לסוף החודש ${fmt(paceRev)} (${Math.round(paceRev/tgt*100)}% מהיעד).`:`${T.net} חתימות נטו ו-${fmt(T.revenue)} הכנסות עד היום. בקצב הזה נסגור את החודש עם כ-${paceSig} חתימות ו-${fmt(paceRev)} (${Math.round(paceRev/tgt*100)}% מהיעד).`}", "control: brief");
// today's meetings (Orel 2026-11-22, "לפי הפגישות היום זה של מור + שניר"): a Fireberry meeting sits in the calendar under the person
// the meeting is WITH (meet.with: Mor / Snir), not under the lead's owner; cancelled ones (2 / 11) are left out.
// The home tile "פגישות היום" counts exactly the calendar's meetings of today (first + planning) and names who has them.
js = once(js, "S.leads.forEach((l,i)=>{if(l.meet&&l.meet.date)out.push({id:'m'+l.id,date:l.meet.date,time:l.meet.time||'17:30',dur:l.meet.dur||60,who:l.rep,", "S.leads.forEach((l,i)=>{if(l.meet&&l.meet.date&&['2','11'].includes(String(l.meet.fbStatus||'')))return;if(l.meet&&l.meet.date)out.push({id:'m'+l.id,date:l.meet.date,time:l.meet.time||'17:30',dur:l.meet.dur||60,who:l.meet.with&&calP(l.meet.with)?l.meet.with:l.rep,", "cal: meeting under its seller");
js = once(js, "function calToday(){", "function meetsToday(){const E=evs().filter(e=>e.date===TODAY_ISO&&e.k==='meet'&&calP(e.who)&&(e.lid||e.cl)&&(!e.fbT||['301','307'].includes(e.fbT))),by={};E.forEach(e=>{const n=calP(e.who).n;by[n]=(by[n]||0)+1});return {n:E.length,who:Object.entries(by).map(([n,c])=>c>1?n+' '+c:n).join(' + ')}}\nfunction calToday(){", "home: meetsToday");
const twice = (text, from, to, label) => { const n = text.split(from).length - 1; if (n !== 2) throw new Error(`patch "${label}" matched ${n} times`); return text.split(from).join(to); };
js = twice(js, "<button type=\"button\" class=\"b4\" data-go=\"cal\"><b>${meetToday}</b><span>פגישות היום</span></button>", "<button type=\"button\" class=\"b4\" data-go=\"cal\"><b>${MT.n}</b><span>פגישות היום${MT.who?`<small class=\"b4-who\">אצל ${esc(MT.who)}</small>`:''}</span></button>", "home: meet tiles");
js = twice(js, "if(HR){newToday=HR.newToday;meetToday=HR.meetToday;T.net=HR.sig;teamT=HR.sigT}", "if(HR){newToday=HR.newToday;meetToday=HR.meetToday;T.net=HR.sig;teamT=HR.sigT}const MT=meetsToday();", "home: MT");
// the calendar shows the whole evening and night (Orel 2026-11-22: "היומן 24/7, הצוות עושה פגישות ב-20 או 21 בערב"):
// the grid runs until midnight and starts at 08:00, or earlier when something is booked earlier that day / week
js = once(js, "const H0=9,H1=21,PX=50;", "let H0=8,H1=24,PX=50;", "cal: 24h range");
js = once(js, "function calGrid(){const cols=calCols(),E=evs(),now=new Date(),nm=now.getHours()*60+now.getMinutes();", "function calGrid(){const cols=calCols(),E=evs(),now=new Date(),nm=now.getHours()*60+now.getMinutes();H1=24;H0=Math.min(8,...E.filter(e=>cols.some(c=>c.date===e.date&&c.ids.includes(e.who))).map(e=>Math.floor(tm(e.time)/60)));", "cal: start hour");
js = once(js, "hh=Math.max(22,e.dur/60*PX-3);if(top<0||top>(H1-H0)*PX)return '';", "hh=Math.max(22,Math.min(e.dur,H1*60-tm(e.time))/60*PX-3);if(top<0||top>=(H1-H0)*PX)return '';", "cal: clip at midnight");
// seller vs coordinator (Orel 2026-11-22: "יש להבדיל בין המתאמים בפגישות או מוכרים"): a meeting says who holds it (עם מור / שניר)
// and, apart from that, who booked it (תיאום: תמרה / שון), in the calendar and in "היום ביומן" on the home screen
js = once(js, "who:l.meet.with&&calP(l.meet.with)?l.meet.with:l.rep,", "who:l.meet.with&&calP(l.meet.with)?l.meet.with:l.rep,co:l.meet.coord&&calP(l.meet.coord)?l.meet.coord:null,", "cal: coordinator on the event");
js = once(js, "function meetsToday(){", "const calRoles=(e,seller)=>e.k!=='meet'?(seller?esc((calP(e.who)||{n:''}).n):''):[seller?'עם '+esc((calP(e.who)||{n:''}).n):'',e.co?'תיאום: '+esc(calP(e.co).n):''].filter(Boolean).join(' · ');\nfunction meetsToday(){", "cal: roles helper");
js = once(js, "${c.ids.length>1&&calMode==='week'?`<small>${e.allTeam?'כל הצוות':esc((calP(e.who)||{n:''}).n)}</small>`:''}</button>", "${e.allTeam&&c.ids.length>1&&calMode==='week'?'<small>כל הצוות</small>':calRoles(e,c.ids.length>1&&calMode==='week')?`<small>${calRoles(e,c.ids.length>1&&calMode==='week')}</small>`:''}</button>", "cal: roles in grid");
js = once(js, "${mine?'':`<small>${esc((calP(e.who)||{n:''}).n)}</small>`}</button>", "${calRoles(e,!mine)?`<small>${calRoles(e,!mine)}</small>`:''}</button>", "cal: roles in today card");
// team calendar (Orel 2026-11-22, 0060): every Fireberry appointment from the mirror (cal_team), coordinators see the whole team
js += "\n" + readFileSync("live/cal-team.js", "utf8");
js = once(js, "else out.push(e)});return out}", "else out.push(e)});{const LM=new Map(S.leads.map(x=>[x.id,x])),F=ctEvents(LM);if(F.length){const ids=new Set(F.map(e=>e.fb));for(let i=out.length-1;i>=0;i--){const l=out[i].k==='meet'&&out[i].lid&&LM.get(out[i].lid);if(l&&l.meet&&l.meet.fbId&&ids.has(String(l.meet.fbId).toLowerCase()))out.splice(i,1)}out.push(...F)}}return out}", "cal: team events from the mirror");
js = once(js, "function vCal(){", "function vCal(){ctLoad();", "cal: load team events");
js = once(js, "function calToday(){", "function calToday(){ctLoad();", "cal: load team events (home)");
js = twice(js, "calWho||(isMgr()?'all':ME.id)", "calWho||(isMgr()||ME.role==='coord'?'all':ME.id)", "cal: coordinators see the whole team");
head = once(head, ".big5{grid-template-columns:repeat(5,minmax(0,1fr))}@media (max-width:1100px)", ".b4-who{display:block;font-size:12px;font-weight:500;opacity:.8;margin-top:2px}.big5{grid-template-columns:repeat(5,minmax(0,1fr))}@media (max-width:1100px)", "home: b4-who css");
js += "\n" + readFileSync("live/mgr-kpi.js", "utf8");
// "דוח לאור" (Orel 2026-11-17): real numbers only, day / week / month, Fireberry (company_dash) + Voice Center talk time
js = once(js, "{id:'weekly',name:'דוח שבועי לאור',", "{id:'weekly',name:'דוח לאור',", "or report: nav name");
js = once(js, "weekly:vWeekly,", "weekly:()=>FBA&&isMgr()?vOrReport():vWeekly(),", "or report: route");
js += "\n" + readFileSync("live/or-report.js", "utf8");
// "הדשבורד שלי" (Orel 2026-11-17): personal home per team member, own data only (__LIVE.myKpis -> my_kpis, 0026). First screen after login.
js = once(js, "{id:'me',name:'הבית שלי',ic:'home',grp:'ראשי'},{id:'cal',name:'יומן',ic:'cal',grp:'ראשי'},{id:'leads',", "{id:'mydash',name:'הדשבורד שלי',ic:'spark',grp:'ראשי'},{id:'me',name:'הבית שלי',ic:'home',grp:'ראשי'},{id:'cal',name:'יומן',ic:'cal',grp:'ראשי'},{id:'leads',", "my dash: seller nav");
js = once(js, "{id:'me',name:'הבית שלי',ic:'home',grp:'ראשי'},{id:'cal',name:'יומן',ic:'cal',grp:'ראשי'},{id:'queue',", "{id:'mydash',name:'הדשבורד שלי',ic:'spark',grp:'ראשי'},{id:'me',name:'הבית שלי',ic:'home',grp:'ראשי'},{id:'cal',name:'יומן',ic:'cal',grp:'ראשי'},{id:'queue',", "my dash: coord nav");
js = once(js, "const BNAV={manager:['home','cal','journey','leads'],seller:['me','cal','leads','tasks'],coord:['me','cal','queue','tasks']};", "const BNAV={manager:['home','cal','journey','leads'],seller:['mydash','cal','leads','tasks'],coord:['mydash','cal','queue','tasks']};", "my dash: bottom nav");
js = once(js, "const R={kpi:vKpi,", "const R={mydash:vMyDash,kpi:vKpi,", "my dash: route");
// lean menus by role (nav-groups.js): Snir's planning role is marked fp:1; routing allows only the screens of one's menu
js = once(js, " {id:'yossi',user:'snir',name:'שניר',role:'seller',c:'#2aa7d8'},", " {id:'yossi',user:'snir',name:'שניר',role:'seller',c:'#2aa7d8',fp:1},", "users: snir planning role");
js = once(js, "const ok=VIEWS[ME.role].some(v=>v.id===h)||(isMgr()&&h==='pay');", "const ok=(VIEWS[ME.role].some(v=>v.id===h)&&navAllowed(h))||(isMgr()&&h==='pay');", "nav: route guard");
// Tohar (secretary + operations): manager persona, same view as Orel and Or
js = once(js, " {id:'or',user:'or',name:'אור דמרי',role:'manager',c:'#9fd3c7'},\n", " {id:'or',user:'or',name:'אור דמרי',role:'manager',c:'#9fd3c7'},\n {id:'tohar',user:'tohar',name:'טוהר סעדיה',role:'manager',c:'#e8c39e',office:1},\n", "users: tohar");
// Orel 2026-11-22: Tohar = office manager (server role 'office', 0058). She keeps the manager persona for seeing all clients,
// but gets her own menu (nav-groups.js 'office'), no pay screen, no reset / full data / project delete / PowerDoc linking,
// and no financial-planning or questionnaire tabs in the client card. The server enforces the data side.
js = once(js, "const isMgr=()=>ME&&ME.role==='manager';", "const isMgr=()=>ME&&ME.role==='manager';const isOffice=()=>!!(ME&&ME.office);const isFullMgr=()=>isMgr()&&!isOffice();", "office: helpers");
js = once(js, "const ok=(VIEWS[ME.role].some(v=>v.id===h)&&navAllowed(h))||(isMgr()&&h==='pay');return ok?h:VIEWS[ME.role][0].id}", "const ok=(VIEWS[ME.role].some(v=>v.id===h)&&navAllowed(h))||(isFullMgr()&&h==='pay');return ok?h:navFirst()}", "office: route fallback");
js = once(js, "if(!isMgr()){toast('רק מנהל יכול לאפס את הנתונים');return}", "if(!isFullMgr()){toast('רק מנהל יכול לאפס את הנתונים');return}", "office: reset guard");
js = once(js, "if(!isMgr()){toast('רק מנהל יכול לטעון נתונים');return}", "if(!isFullMgr()){toast('רק מנהל יכול לטעון נתונים');return}", "office: full guard");
js = once(js, "if(x==='projdel'){e.preventDefault();e.stopPropagation();if(!isMgr()||!p)return;", "if(x==='projdel'){e.preventDefault();e.stopPropagation();if(!isFullMgr()||!p)return;", "office: project delete");
js = once(js, "const tabs=`<div class=\"ctabs\" role=\"tablist\">${CTABS.map(", "if(isOffice()&&officeHideTabs().includes(cTab))cTab='overview';const tabs=`<div class=\"ctabs\" role=\"tablist\">${CTABS.filter(([k])=>!(isOffice()&&officeHideTabs().includes(k))).map(", "office: client tabs");
js = once(js, "function bottomNav(curv){const v=VIEWS[ME.role],ids=BNAV[ME.role];", "function bottomNav(curv){const v=VIEWS[ME.role],ids=isOffice()?['cal','leads','contracts','trk']:BNAV[ME.role];", "office: bottom nav");
// Orel 2026-11-22 ("הלקוחות ולידים אצלו הוא צריך לראות כמו אצלנו, פשוט רק את הלידים שמחוברים אליו"): coordinators get the
// managers' clients list screen (Orel 11:08: without new leads). Same screens; myLeads() and the server (RLS) keep it to the leads they coordinate.
js = once(js, "{id:'queue',name:'לידים להתקשר',ic:'phone',grp:'ראשי'},", "{id:'queue',name:'לידים להתקשר',ic:'phone',grp:'ראשי'},{id:'leads',name:'הלקוחות והלידים שלי',ic:'users',grp:'ראשי'},", "coord: leads screens");
js = once(js, "coord:['mydash','cal','queue','tasks']};", "coord:['mydash','cal','leads','tasks']};", "coord: bottom nav leads (no לידים להתקשר, Orel 2026-11-22)");
js = once(js, "if(ME.role==='coord'){location.hash='queue';return}", "if(ME.role==='coord'){location.hash='leads';return}", "coord: search goes to their leads");
// לוח ספקים (0027): managers get it as a screen; Snir has it inside his dashboard
js = once(js, "{id:'deals',name:'לקוחות בליווי',ic:'wallet',grp:'עוד'},{id:'demand',", "{id:'deals',name:'לקוחות בליווי',ic:'wallet',grp:'עוד'},{id:'suppliers',name:'לוח ספקים',ic:'users',grp:'עוד'},{id:'mydash',name:'דשבורד לפי עובד',ic:'spark',grp:'עוד'},{id:'demand',", "suppliers: nav");
js = once(js, "const R={mydash:vMyDash,", "const R={suppliers:vSuppliers,mydash:vMyDash,", "suppliers: route");
js += "\n" + readFileSync("live/suppliers.js", "utf8");
// "Meta: קמפיינים" (Orel 2026-11-18): Meta campaigns / ad sets / ads with real numbers next to the CRM (meta_report, 0032), managers only
js = once(js, "{id:'marketing',name:'עלות לחתימה',ic:'coin',grp:'עוד'},", "{id:'marketing',name:'עלות לחתימה',ic:'coin',grp:'עוד'},{id:'meta',name:'Meta: קמפיינים',ic:'trend',grp:'עוד'},", "meta: nav");
js = once(js, "marketing:vMarketing,", "marketing:vMarketingLive,meta:vMeta,", "meta: route + real cost per signing");
js += "\n" + readFileSync("live/meta-ads.js", "utf8");
js += "\n" + readFileSync("live/ig-boost.js", "utf8");
js += "\n" + readFileSync("live/campaign-weekly.js", "utf8");   // weekly cost per signing report on the Meta screen (0150)
head = once(head, ".more-row{", ".kwk summary{cursor:pointer;list-style:none}.kwk summary::-webkit-details-marker{display:none}.kwk-l{list-style:none;margin:8px 0;padding:0;display:grid;gap:8px}.kwk-u{padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.02);border-inline-start:4px solid #9aa9b0}.kwk-u.up,.kwk-u.restart{border-inline-start-color:#18a058}.kwk-u.down{border-inline-start-color:#d64545}.kwk-u.map{border-inline-start-color:#e0a100}.kwk-uh{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.kwk-u p{margin:4px 0 0;font-size:14px;line-height:1.55;color:#3a5560}.kwk-ai{color:#0d6b62!important}.kwk-n{display:grid;gap:2px;margin-top:6px;font-size:12.5px;color:#6b7c85}.kwk-sum{margin:6px 0 10px;padding-inline-start:20px;line-height:1.6}.kwk-w{font-size:13.5px;color:#3a5560}.more-row{", "kwk css");   // boosts + followers section on the Meta screen (0074)
head = once(head, ".more-row{", `${readFileSync("live/ig-boost.css", "utf8").trim()}.more-row{`, "ig boost css");
head = once(head, ".more-row{", ".ma-tbl td,.ma-tbl th{white-space:nowrap;vertical-align:top}.ma-camp,.ma-set{cursor:pointer}.ma-camp td{background:rgba(13,107,98,.04)}.ma-camp:hover td{background:rgba(13,107,98,.09)}.ma-cn{white-space:normal!important;min-width:230px;max-width:340px}.ma-cn small{display:block;color:#6b7c85;font-weight:400;margin-top:2px}.ma-set td:first-child{padding-inline-start:28px}.ma-ad td:first-child{padding-inline-start:52px}.ma-ad td{font-size:13px}.ma-tog{display:inline-block;width:14px;color:#0d6b62}.ma-nm{display:flex;gap:8px;align-items:center;white-space:normal;min-width:220px}.ma-nm small{display:block;color:#6b7c85}.ma-h{margin:24px 0 10px;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}.ma-h small{font-weight:400;color:#6b7c85;font-size:13px}.ma-f{display:block;color:#6b7c85;font-size:11.5px;font-weight:400;margin-top:1px}.ma-mute{color:#6b7c85}.ma-nl{white-space:normal!important;font-size:13px}.ma-d{font-size:11.5px;font-weight:600;color:#6b7c85;white-space:nowrap}.ma-d.up{color:var(--good)}.ma-d.down{color:var(--bad)}.kpi .val .ma-d{font-size:13px;margin-inline-start:4px}.ma-sub td{background:rgba(42,167,216,.05)}.ma-tot td{background:rgba(0,0,0,.035);border-top:2px solid rgba(0,0,0,.12)}.ma-map td{background:rgba(42,167,216,.06);white-space:normal!important;font-size:13px}.ma-srcs{display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 6px}.ma-x{border:0;background:none;cursor:pointer;font-size:15px;line-height:1;padding:0 2px;color:inherit}.ma-src{max-width:240px;font-size:13px;padding:5px 8px}.ma-alert{background:rgba(200,40,40,.08);border-color:rgba(200,40,40,.35);margin-bottom:14px}.ma-bad{color:var(--bad)}.ma-ok{font-size:13px;color:var(--good);margin:6px 0 2px;display:flex;gap:6px;align-items:center}.ma-wait p{margin:8px 0;color:#3a5560}.ma-defs{margin-top:18px}.ma-defs summary{cursor:pointer}.ma-defs p{margin:8px 0;color:#3a5560;font-size:14px;line-height:1.6}.ma-runs{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}.ma-run{border:1px solid rgba(0,0,0,.08);border-radius:14px;padding:12px 14px;background:var(--card,#fff);border-inline-start:5px solid #18a058}.ma-run.boost{border-inline-start-color:#2aa7d8}.ma-run-h{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12.5px}.ma-run-n{display:block;margin:8px 0 6px;line-height:1.35;font-size:14.5px}.ma-run-k{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:13px;color:#3a5560}.ma-run-k b{color:inherit;font-weight:700}.ma-run-v{margin-top:8px;font-size:12.5px;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}.ma-run-v small{color:#6b7c85}.ma-stuck,.ma-idle{margin:10px 0;font-size:14px}.ma-stuck summary,.ma-idle summary{cursor:pointer}.ma-stuck ul,.ma-idle ul{margin:6px 0;padding-inline-start:20px;columns:2;column-gap:28px}.ma-stuck li,.ma-idle li{margin:3px 0;break-inside:avoid}.g-3{grid-template-columns:repeat(3,minmax(0,1fr))}.ma-kpis .hint{line-height:1.5}.ma-fb{margin:18px 0 6px}.ma-fb-h{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px}.ma-fb-h h3{margin:0}.ma-bench{font-size:13px;color:#3a5560;background:rgba(0,0,0,.03);border-radius:10px;padding:8px 12px;margin:6px 0 10px;line-height:1.6}.ma-fbl{list-style:none;margin:0;padding:0;display:grid;gap:8px}.ma-fbl li{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.02);border-inline-start:4px solid #9aa9b0}.ma-fbl li.bad{border-inline-start-color:#d64545}.ma-fbl li.warn{border-inline-start-color:#e0a100}.ma-fbl li.good{border-inline-start-color:#18a058}.ma-fbl p{margin:3px 0 0;font-size:14px;line-height:1.55;color:#3a5560}.ma-fbi{font-size:15px;line-height:1.4}.ma-todo{font-weight:600;color:#0d6b62!important}.ma-cmp{margin:14px 0;padding:14px 16px}.ma-cmp .ma-tbl td:first-child{white-space:normal!important;min-width:180px}.ma-cmp-n{font-size:13px;margin:10px 0 0;line-height:1.6}.ma-cmp-m{margin:4px 0 8px}.ma-cmp-b{font-weight:700}@media(max-width:760px){.g-3{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.ma-stuck ul,.ma-idle ul{columns:1}.ma-run-k{grid-template-columns:1fr 1fr}}.more-row{", "meta: css");
head = once(head, ".more-row{", ".sup-bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:14px 0}.sup-bar small{color:#6b7c85}.sup-cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;align-items:start;margin-bottom:14px}.sup-col{background:rgba(255,255,255,.6);color:#04161d;border-radius:14px;padding:10px;display:grid;gap:8px}.sup-ch{display:flex;justify-content:space-between;align-items:center;gap:8px}.sup-card{background:#fff;border:1px solid rgba(10,36,48,.1);border-radius:12px;padding:10px;display:grid;gap:4px;font-size:14px;color:#04161d}.sup-closed{opacity:.6}.sup-h{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700}.sup-l small{color:#3a5560}.sup-note{background:rgba(10,36,48,.04);border-radius:8px;padding:4px 8px;font-size:13px}.sup-due-late{color:var(--bad);font-weight:700}.sup-log{font-size:13px}.sup-log>div{padding:2px 0}.sup-form,.sup-add{display:grid;gap:8px;margin-top:6px}.sup-form label,.sup-add label{display:grid;gap:3px;font-size:13px;color:#3a5560}.sup-form input,.sup-form select,.sup-add input,.sup-add select{font:inherit;padding:7px 9px;border-radius:10px;border:1px solid rgba(10,36,48,.2);background:#fff;color:#04161d;color-scheme:light}.sup-acts{display:flex;gap:8px;flex-wrap:wrap}.sup-found{display:flex;flex-wrap:wrap;gap:6px}.sup-found .chip{cursor:pointer;border:0}.sup-add{margin-bottom:14px;max-width:560px}.sup-dir{margin-bottom:14px}.sup-dir summary{cursor:pointer;padding:4px 0}.sup-dk{padding:6px 0;border-bottom:1px solid rgba(10,36,48,.06)}.sup-ds{padding:2px 12px;font-size:14px}.md-menu summary{cursor:pointer}.md-menu-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-top:10px}.md-menu-g .nav-label{color:#3a5560;font-weight:700;padding:0 0 4px}.md-menu-i{display:flex;gap:6px;align-items:center;padding:3px 0;font-size:14px;color:#04161d}.more-row{", "suppliers: css");
js += "\n" + readFileSync("live/my-dash.js", "utf8");
// "לידים חדשים" (Orel 2026-11-18): every lead from 15/11/2026 on, newest first; leads that arrive after login are added
// while the screen is open (__LIVE.freshLeads). Managers' menu, under "לקוחות ומכירות" next to the leads list.
js = once(js, "{id:'leads',name:'לקוחות ולידים',ic:'users',grp:'ראשי'}", "{id:'leads',name:'לקוחות ולידים',ic:'users',grp:'ראשי'},{id:'newleads',name:'לידים חדשים',ic:'bolt',grp:'ראשי'}", "new leads: nav");
js = once(js, "suppliers:vSuppliers,mydash:vMyDash,", "suppliers:vSuppliers,newleads:vNewLeads,mydash:vMyDash,", "new leads: route");
js += "\n" + readFileSync("live/new-leads.js", "utf8");
// "עדכון אחרון" column in לקוחות ולידים (Orel 2026-11-23), sortable from its header (nlUpdCell in new-leads.js)
js = once(js, "<th>הצעד הבא</th><th></th></tr></thead><tbody>\n  ${list.slice(0,LSHOW).map(l=>{const r=rep(l.rep);return `<tr data-lead", "<th>הצעד הבא</th><th>עדכון אחרון</th><th></th></tr></thead><tbody>\n  ${list.slice(0,LSHOW).map(l=>{const r=rep(l.rep);return `<tr data-lead", "leads: last update header");
js = once(js, "<td class=\"td-card\"><button type=\"button\" class=\"mini-open\" data-client=\"${l.id}\">כרטיס לקוח ←</button></td></tr>`}).join('')||`<tr><td colspan=\"6\" class=\"empty\">אין לידים שמתאימים לסינון</td></tr>`}", "${nlUpdCell(l)}<td class=\"td-card\"><button type=\"button\" class=\"mini-open\" data-client=\"${l.id}\">כרטיס לקוח ←</button></td></tr>`}).join('')||`<tr><td colspan=\"8\" class=\"empty\">אין לידים שמתאימים לסינון</td></tr>`}", "leads: last update cell");
// "החייאת לידים" on real data (Orel 2026-11-20, CRM audit item 4 + stuck leads): replaces the demo's simulated screen.
// A work list only (no sending, no Fireberry writes); call history from __LIVE.reviveCalls (revive_calls, 0052, managers).
js = once(js, "function vReactivate(){", "function vReactivateDemo(){", "revive: screen");
js += "\n" + readFileSync("live/revive.js", "utf8");
head = once(head, ".more-row{", ".rv-t{cursor:pointer;font:inherit;color:inherit;text-align:inherit;border:1px solid transparent}.rv-t[aria-pressed=true]{outline:2px solid var(--brand,#0d6b62);outline-offset:-2px}.rv-tiles{grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}.rv-how{margin:14px 0;padding:12px 14px;font-size:15px}.rv-more{display:flex;justify-content:center;margin:12px 0}.rv-blast{margin:0 0 14px;padding:14px;display:grid;gap:10px}.rv-blast .sub{margin:0}.rv-b-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.rv-b-samples{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}.rv-b-samples small{display:block;color:var(--ink-3,#556d76);margin-bottom:4px}.rv-b-per{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.rv-b-hist summary{cursor:pointer}.rv-tpl{display:grid;gap:8px;padding:10px 0;border-bottom:1px solid rgba(10,36,48,.08)}.rv-tpl .sub{margin:0}.rv-tpl-txt{width:100%;box-sizing:border-box;font:inherit;font-size:15px;line-height:1.6;padding:10px 12px;border-radius:12px;border:1px solid rgba(10,36,48,.18);background:var(--surface,#fff);color:inherit;resize:vertical}.rv-tpl details summary{cursor:pointer}.rv-b-h{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(10,36,48,.08);font-size:14px}.more-row{", "revive: css");
head = once(head, ".more-row{", "tr.nl-day td{background:rgba(13,107,98,.07);color:#04161d;font-size:14px;padding:8px 12px}tr.nl-day:hover td{background:rgba(13,107,98,.07)}.more-row{", "new leads: css");
head = once(head, ".more-row{", "#orPrint{display:none}@media print{html.or-printing{color-scheme:light!important;background:#fff!important}body.or-printing>*:not(#orPrint){display:none!important}body.or-printing #orPrint{display:block!important}body.or-printing{background:#fff!important}}.more-row{", "or report: pdf css");
// AI call review (managers only; __LIVE.callAi -> ca_list, 0021): the demo's simulated "סקירת שיחות AI" is replaced by real reviews
js = once(js, "function vInsights(){", "function vInsightsDemo(){", "call ai: screen");
js += "\n" + readFileSync("live/call-ai.js", "utf8");
// digital signing through PowerDoc (Orel 2026-11-17; 0034 + edge function powerdoc): linked agreements are sent and
// signed in PowerDoc, the signed PDF comes back to the card; unlinked agreements keep the demo's flow
js = once(js, "function contractRow(l,c,withName){", "function contractRowDemo(l,c,withName){", "esign: demo row");
js = once(js, "if(meta.gen){const f=findContract(meta.gen);", "if(meta.pd){esViewDoc(l,meta,box);return}if(meta.gen){const f=findContract(meta.gen);", "esign: documents tab opens the real signed PDF");
js = once(js, "function contractsHtml(l){\n  const opts=tplList();", "function contractsHtml(l){\n  const opts=tplList();esSync(l);setTimeout(esToggle,0);", "esign: sync on open");
js = once(js, "<div id=\"ctPreview\"></div></div>\n   <div class=\"card\"><div class=\"card-head\"><div><h3>הסכמים של", "${esSendBox(l)}<div id=\"ctPreview\"></div></div>\n   <div class=\"card\"><div class=\"card-head\"><div><h3>הסכמים של", "esign: send box");
js = once(js, "const sig=all.filter(x=>x.c.status==='signed').length;", "esSortAll(all);const sig=all.filter(x=>x.c.status==='signed').length;", "esign: agreements newest first");
js = once(js, "<div class=\"card fade-in\"><div class=\"card-head\"><div><h3>כל ההסכמים</h3>", "${esTrackTiles(all)}<div class=\"card fade-in\"><div class=\"card-head\"><div><h3>כל ההסכמים</h3>", "esign: sent/opened/signed tiles");
js += "\n" + readFileSync("live/esign.js", "utf8");
head = once(head, ".more-row{", ".es-box{margin-top:14px;padding:12px 14px;border-radius:14px;border:1px dashed rgba(13,107,98,.35);background:rgba(13,107,98,.04);display:grid;gap:8px}.es-h{display:flex;align-items:center;gap:6px;color:var(--teal,#0d6b62)}.es-box .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.es-box .sel{background:#fff;color:#04161d;color-scheme:light;max-width:100%}.es-tiles{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.es-steps{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;margin:5px 0 3px;font-size:12.5px}.es-st{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;background:rgba(10,36,48,.05);color:var(--ink-3)}.es-st.on{background:rgba(13,107,98,.1);color:var(--teal,#0d6b62);font-weight:600}.es-st.x{background:rgba(190,60,60,.1);color:#9b2c2c}.es-st i{font-style:normal;font-weight:400;opacity:.85}.es-ln{width:12px;height:1px;background:rgba(10,36,48,.2)}.ct-row .who small.es-hint{display:block;color:#9a5b00;font-weight:600;margin-top:2px}.es-admin{margin-top:16px;display:grid;gap:12px}.es-t{display:grid;gap:8px;padding:10px 0;border-top:1px solid rgba(10,36,48,.08)}.es-t-h{display:flex;gap:8px;align-items:center}.es-t .sel{background:#fff;color:#04161d;color-scheme:light;max-width:100%}.es-f{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}.es-f label{display:grid;gap:4px;font-size:13px}.more-row{", "esign: css");
// one simple tile for the whole system (Orel 2026-11-18): title, big number, "מתוך יעד" + thin bar, one chip; details on click
js += "\n" + readFileSync("live/ui-tile.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/ui-tile.css", "utf8")}</style>\n<div class="sea"`, "ui tile css");
// pace: three states (מעל הקצב / בקצב / מתחת לקצב, only below is red; Orel 2026-11-23, paceState in ui-tile.js): targets card on the pay-model screen
js = once(js, "pr=proj(a)/t*100,ok=pct>=TIME_PCT*0.95;", "pr=proj(a)/t*100,ps=paceState(a,t*TIME_PCT/100);", "pace targets card calc");
js = once(js, "<td><span class=\"chip ${ok?'ok':'late'}\">${ok?'בקצב':'מתחת לקצב'}</span></td></tr>`}).join('')}</tbody></table></div>", "<td>${paceChip(ps)}</td></tr>`}).join('')}</tbody></table></div>", "pace targets card chip");
// sort every list table by clicking a column header (Orel 2026-11-23)
js += "\n" + readFileSync("live/tbl-sort.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/tbl-sort.css", "utf8")}</style>\n<div class="sea"`, "table sort css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/list-layout.css", "utf8")}</style>\n<div class="sea"`, "list layout css");
// ליווי פיננסי: the screen starts empty; a record opens only on purpose ("חדש" + client search, or the client card's button)
js = once(js, "function vFinPlan(){", "function vFinPlanDemo(){", "fin plan: screen");
js = once(js, "if(cTab==='fin')body=fpTab(l);", "if(cTab==='fin')body=fpIsRec(l)?fpRecord(l):fpStart(l);", "fin plan: client tab");
// WhatsApp log in the client card (Orel 2026-11-17/18): Bulldog messages by phone (0029, __LIVE.leadWa); new tab after "ציר זמן"
js = once(js, "if(cTab==='fin')body=fpIsRec(l)?fpRecord(l):fpStart(l);", "if(cTab==='fin')body=fpIsRec(l)?fpRecord(l):fpStart(l);\n  if(cTab==='wa')body=waTab(l);", "whatsapp: client tab");
js += "\n" + readFileSync("live/wa-tab.js", "utf8");
js += "\n" + readFileSync("live/lead-agent.js", "utf8");   // 0149 WhatsApp agent for new leads (automations tab + draft in the WA tab)
head = once(head, '<div class="sea"', `<style>${readFileSync("live/lead-agent.css", "utf8")}</style>\n<div class="sea"`, "lead agent css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/wa-tab.css", "utf8")}</style>\n<div class="sea"`, "whatsapp css");
// phone push for new leads (Orel 2026-11-19; 0039 + push-send + site/sw.js): switch at the top of the bell popup
js = once(js, "pop.hidden=!pop.hidden;n.forEach(x=>x.read=true);save();bellDot();", "pop.hidden=!pop.hidden;n.forEach(x=>x.read=true);save();bellDot();pushBox(pop);dealBox(pop);", "push: bell box");
js += "\n" + readFileSync("live/push.js", "utf8");
// "הגיע?" about an hour after each meeting (Orel 2026-11-20; 0041 meet_due / meet_mark): card at the bottom + top of the bell
js = once(js, "pop.hidden=!pop.hidden;n.forEach(x=>x.read=true);save();bellDot();pushBox(pop);", "pop.hidden=!pop.hidden;n.forEach(x=>x.read=true);save();bellDot();pushBox(pop);mcBell(pop);", "meet check: bell");
js += "\n" + readFileSync("live/meet-check.js", "utf8");
head = once(head, ".np-h{", `${readFileSync("live/meet-check.css", "utf8").trim()}.np-h{`, "meet check: css");
// client asked on WhatsApp to postpone / cancel a meeting (Orel 2026-11-23; 0073 resched_due / resched_done): card + top of the bell
js = once(js, "bellDot();pushBox(pop);mcBell(pop);", "bellDot();pushBox(pop);mcBell(pop);rsBell(pop);", "resched: bell");
js += "\n" + readFileSync("live/resched.js", "utf8");
head = once(head, ".np-h{", ".rs-q{font-size:13.5px;line-height:1.45;padding:6px 10px;border-radius:10px;background:#f4f8f8;border-inline-start:3px solid #e0a43a;white-space:pre-wrap;word-break:break-word}.rs-box{border-color:rgba(224,164,58,.6)}body.meet .rs-box{display:none}.np-h{", "resched: css");
// closed deals for invoicing (Orel 2026-11-19; 0043): list in the bell popup under the phone switch, push to Orel + Tohar
js += "\n" + readFileSync("live/deal-alert.js", "utf8");
head = once(head, ".np-h{", ".deal-box{display:grid;gap:8px;margin:0 6px 8px;padding:10px 12px;border-radius:12px;background:#fff7e6;color:#04161d;border:1px solid rgba(200,140,20,.35);font-size:14px;position:relative;z-index:1}.deal-box small{color:inherit;opacity:.8}.deal-c{display:inline-block;min-width:20px;padding:0 6px;border-radius:10px;background:#c0392b;color:#fff;font-size:12px;text-align:center}.deal-i{display:grid;gap:6px;padding:8px 0;border-top:1px solid rgba(0,0,0,.08)}.deal-i.done{opacity:.6}.deal-n{all:unset;cursor:pointer;display:grid}.deal-n small{font-size:12.5px}.deal-f{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13.5px}.deal-f em{color:#c0392b;font-style:normal}.linkb{all:unset;cursor:pointer;text-decoration:underline;margin-inline-start:6px}.np-h{", "deals: css");
head = once(head, ".np-h{", ".push-box{display:grid;gap:8px;margin:0 6px 8px;padding:10px 12px;border-radius:12px;background:#eaf5f2;color:#04161d;border:1px solid rgba(13,107,98,.3);font-size:14px;position:relative;z-index:1}.push-b{display:flex;gap:8px;flex-wrap:wrap}.push-box small{color:inherit;opacity:.8}.np-h{", "push: css");
head = once(head, '<meta name="theme-color"', '<link rel="manifest" href="/manifest.json">\n<meta name="theme-color"', "push: manifest link");
js = js.split("ליווי פיננסי").join("תכנון פיננסי");   // Orel 2026-11-17: the screen, the client tab and the buttons are called this
js = once(js, "l.fp=Object.assign(pjFP(p,f,u),{sup:{},ready:false,sent:false});", "l.fp=Object.assign(pjFP(p,f,u),{sup:{},ready:false,sent:false,rec:(l.fp&&l.fp.rec)||{at:new Date().toISOString(),by:ME?ME.id:''}});", "fin plan: from project");
// Real project "שער העיר · פרשקובסקי" (Orel 2026-11-17): data in live/pj-psk-data.js, copied from the project's Drive folder.
// The demo's building model is one tower with floors 1..N; this project shows real floors (p.f0), real unit names (p.names)
// and the developer's floor step in ₪ (p.fpAbs). Projects without these fields render exactly as before.
js = once(js, "const pjUnitName=(p,f,u)=>`${f}${String.fromCharCode(65+u)}`;",
  "const pjFl=(p,f)=>p&&p.f0?f+p.f0-1:f;const pjUnitName=(p,f,u)=>(p&&p.names&&p.names[f+'-'+u])||`${pjFl(p,f)}${String.fromCharCode(65+u)}`;", "pj real floor + unit names");
{ const a = "קומה ${f}", n = js.split(a).length - 1; if (n !== 11) throw new Error("pj floor labels: expected 11, got " + n);
  js = js.split(a).join("קומה ${pjFl(p,f)}"); }
js = once(js, "<div class=\"n\">קומה<b>${String(f).padStart(2,'0')}</b></div>", "<div class=\"n\">קומה<b>${String(pjFl(p,f)).padStart(2,'0')}</b></div>", "pj tower floor label");
js = once(js, "<td><b>${pjUnitName(p,f,u)}</b></td><td>${f}</td>", "<td><b>${pjUnitName(p,f,u)}</b></td><td>${pjFl(p,f)}</td>", "pj price list floor");
js = once(js, "<div class=\"val\">${pjM(p.ppsqm)}</div><div class=\"lbl\">מחיר בסיס למ״ר</div><div class=\"hint\">+${p.fp}% לכל קומה</div>",
  "${p.fpAbs?`<div class=\"val\">${pjM(p.fpAbs)}</div><div class=\"lbl\">הבדל בין קומות</div><div class=\"hint\">מחיר לכל דירה לפי מחירון היזם</div>`:`<div class=\"val\">${pjM(p.ppsqm)}</div><div class=\"lbl\">מחיר בסיס למ״ר</div><div class=\"hint\">+${p.fp}% לכל קומה</div>`}", "pj price KPI");
{ const a = "${p.floors} קומות · ${p.floors*p.perFloor} דירות", n = js.split(a).length - 1; if (n !== 2) throw new Error("pj floors text: expected 2, got " + n);
  js = js.split(a).join("${p.floorsLbl||p.floors+' קומות · '+p.floors*p.perFloor+' דירות'}"); }
js = once(js, "PJ_SAMPLE_RENDERS.map(r=>({...r}));save()}return S.pj}",
  "PJ_SAMPLE_RENDERS.map(r=>({...r}));save()}if(!S.pj.psk1&&typeof PJ_PSK!=='undefined'){S.pj.psk1=1;if(!S.pj.projects.some(x=>x.id===PJ_PSK.id))S.pj.projects.unshift(pjClone(PJ_PSK));save()}return S.pj}", "pj seed real project");
{ const a = ">${String.fromCharCode(65+u)}</button>`", n = js.split(a).length - 1; if (n !== 2) throw new Error("pj unit letters: expected 2, got " + n);
  js = js.split(a).join(">${p.names?pjUnitName(p,f,u).replace('-',''):String.fromCharCode(65+u)}</button>`"); }
js = once(js, `<rect x="150" y="112" width="100" height="16" rx="4" fill="#0a2430" opacity=".75"/><text x="200" y="124" text-anchor="middle" font-size="10" fill="#fff" font-family="Rubik">מעליות ומדרגות</text></svg>`,
  "${p.bldNames?`<text x=\"200\" y=\"125\" text-anchor=\"middle\" font-size=\"11\" fill=\"#0a2430\" font-family=\"Rubik\" font-weight=\"600\">למעלה בניין A (מזרחי) · למטה בניין B (מערבי)</text>`:`<rect x=\"150\" y=\"112\" width=\"100\" height=\"16\" rx=\"4\" fill=\"#0a2430\" opacity=\".75\"/><text x=\"200\" y=\"124\" text-anchor=\"middle\" font-size=\"10\" fill=\"#fff\" font-family=\"Rubik\">מעליות ומדרגות</text>`}</svg>", "pj floor svg buildings");
js = once(js, "rent=o.rent||Math.round(t.rent*(1+(f-1)*.004)/50)*50", "rent=o.rent||(p.real?t.rent:Math.round(t.rent*(1+(f-1)*.004)/50)*50)", "pj real rent from the spec");
// Orel 2026-11-17: no pessimistic/realistic/optimistic scenarios in פרויקטים ודירות (tab, price-list bar and its 3 columns)
js = once(js, "['scen','trend','פסימי · ריאלי · אופטימי'],", "", "pj no scenarios 1");
js = once(js, "${pjScBar(p)}<div class=\"card\"><div class=\"card-head\"><div><h3>המחירון המלא</h3>", "<div class=\"card\"><div class=\"card-head\"><div><h3>המחירון המלא</h3>", "pj no scenarios 2");
js = once(js, "${(()=>{const fc=fpCalc(pjFP(p,f,u)),s2=fc.sc[scI];return `<td class=\"pj-sccol ${fc.cfM<0?'neg':''}\">${fpN(fc.cfM)}</td><td class=\"pj-sccol\">${fpPc(s2.roeY)}</td><td>${fpK(s2.profit)}</td>`})()}", "", "pj no scenarios 3");
js = once(js, "<th>תזרים חודשי</th><th>תשואה שנתית (${PJ_SCN[scI][1]})</th><th>רווח ב-${pjScS().years} שנים</th>", "", "pj no scenarios 4");
js = once(js, "<b id=\"pjv-${k}\">${val}${suf}</b>", "<span class=\"pj-num\"><input type=\"number\" inputmode=\"decimal\" id=\"pjn-${k}\" value=\"${val}\" step=\"any\" min=\"0\" data-x=\"projcalcn\" data-id=\"${p.id}\" data-k=\"${k}\" aria-label=\"${lbl}\"><i>${suf.trim()}</i></span>", "pj typed numbers 1");
js += "\ndocument.addEventListener('input',e=>{const t=e.target;if(!t.matches)return;if(t.matches('input[type=range][data-x=\"projcalc\"]')){const n=document.getElementById('pjn-'+t.dataset.k);if(n)n.value=t.value;return}if(!t.matches('[data-x=\"projcalcn\"]'))return;const v=parseFloat(String(t.value).replace(',','.'));if(!isFinite(v)||v<0)return;const P=pjGet(t.dataset.id);if(!P)return;P.calc={...(P.calc||{}),[t.dataset.k]:v};const r=t.closest('label')&&t.closest('label').querySelector('input[type=range]');if(r)r.value=v;clearTimeout(window._pjnT)});\ndocument.addEventListener('change',e=>{const t=e.target;if(!t.matches||!t.matches('[data-x=\"projcalcn\"]'))return;const v=parseFloat(String(t.value).replace(',','.'));if(!isFinite(v)||v<0){t.value=(pjGet(t.dataset.id).calc||{})[t.dataset.k]??t.defaultValue;return}save();const y=scrollY;render();window.scrollTo(0,y)});\ndocument.addEventListener('keydown',e=>{const t=e.target;if(e.key==='Enter'&&t.matches&&t.matches('[data-x=\"projcalcn\"]')){e.preventDefault();t.blur()}});\n";
head = once(head, ".pj-sl input[type=range]{grid-column", ".pj-num{display:inline-flex;align-items:center;gap:4px}.pj-num input{width:96px;padding:5px 8px;border:1px solid var(--line,rgba(10,36,48,.18));border-radius:9px;font:inherit;font-size:15px;font-weight:600;font-family:var(--f-display);text-align:center;background:#fff;color:#04161d;font-variant-numeric:tabular-nums;-moz-appearance:textfield}.pj-num input::-webkit-inner-spin-button,.pj-num input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}.pj-num input:focus{outline:2px solid #1c9a8a;outline-offset:1px}.pj-num i{font-style:normal;color:var(--ink-2);font-size:13px;min-width:14px}.pj-pres .pj-num input{background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.25)}.pj-sl input[type=range]{grid-column", "pj typed numbers css");
js = once(js, "'yield','scen','map'", "'yield','map'", "pj no scenarios 5");
js = once(js, "const eqPct=o.buyer==='first'?Math.max(25,o.eq):o.buyer==='upgrade'?Math.max(30,o.eq):Math.max(50,o.eq);", "const eqPct=Math.min(100,Math.max(0,+o.eq||0));", "pj equity 0-100 calc");
js = once(js, "sl('eq','הון עצמי',o.buyer==='invest'?50:25,80,5,", "sl('eq','הון עצמי',0,100,1,", "pj equity 0-100 slider");
js = once(js, "if(t.dataset.v==='invest'&&(p.calc.eq||0)<50)p.calc.eq=50;", "", "pj equity 0-100 buyer");
js = once(js, "M.eq/(c.eqPct/100)", "M.eq/(Math.max(1,c.eqPct)/100)", "pj equity 0-100 map1");
js = once(js, "M.goal/(c.eqPct/100)", "M.goal/(Math.max(1,c.eqPct)/100)", "pj equity 0-100 map2");
js = once(js, "const pjSoldPct=p=>{const v=Object.values(p.status);return v.length?v.filter(x=>x!=='av').length/v.length*100:0};", "const pjSoldPct=p=>{const v=Object.values(p.status).filter(x=>x!=='na');return v.length?v.filter(x=>x!=='av').length/v.length*100:0};const pjNA=p=>Object.values(p.status).filter(x=>x==='na').length;", "pj na soldpct");
js = once(js, ".filter(x=>x!=='av').length,next", ".filter(x=>x!=='av'&&x!=='na').length,next", "pj na tier");
js = once(js, "const pjStChip=s=>s==='av'?'<span class=\"chip ok\">זמינה</span>':s==='res'?'<span class=\"chip warm\">שמורה</span>':'<span class=\"chip\">נמכרה</span>';", "const pjStChip=s=>s==='av'?'<span class=\"chip ok\">זמינה</span>':s==='res'?'<span class=\"chip warm\">שמורה</span>':s==='na'?'<span class=\"chip\" style=\"opacity:.6\">לא בשיווק שלנו</span>':'<span class=\"chip\">נמכרה</span>';", "pj na chip");
js = once(js, "st==='res'?'שמורה':'נמכרה'", "st==='res'?'שמורה':st==='na'?'לא בשיווק שלנו':'נמכרה'", "pj na title");
js = once(js, "${pjAvail(p)} דירות זמינות · ${Math.round(pjSoldPct(p))}% כבר נמכרו או שמורות</p>", "${pjAvail(p)} דירות זמינות · ${Math.round(pjSoldPct(p))}% כבר נמכרו או שמורות${pjNA(p)?` · ${pjNA(p)} לא בשיווק שלנו`:''}</p>", "pj na sub");
js = once(js, "<span><i style=\"background:rgba(255,255,255,.25)\"></i>נמכרה</span></div></div>`}", "<span><i style=\"background:rgba(255,255,255,.25)\"></i>נמכרה</span>${pjNA(p)?'<span><i style=\"background:rgba(255,255,255,.05);border:1px dashed rgba(255,255,255,.4)\"></i>לא בשיווק שלנו</span>':''}</div></div>`}", "pj na legend");
js = once(js, "tot=p.floors*p.perFloor,c=pjCalc", "tot=Object.values(p.status).filter(x=>x!=='na').length||p.floors*p.perFloor,c=pjCalc", "pj na card total");
js = once(js, ":st==='res'?`<button type=\"button\" class=\"btn glass\" data-x=\"projst\" data-id=\"${p.id}\" data-k=\"${k}\" data-s=\"av\">שחרור שריון</button>", ":st==='na'?(isMgr()?`<button type=\"button\" class=\"btn glass\" data-x=\"projst\" data-id=\"${p.id}\" data-k=\"${k}\" data-s=\"av\">החזרה לשיווק</button>`:''):st==='res'?`<button type=\"button\" class=\"btn glass\" data-x=\"projst\" data-id=\"${p.id}\" data-k=\"${k}\" data-s=\"av\">שחרור שריון</button>", "pj na building btn");
js = once(js, "t.dataset.s==='sold'?'הדירה סומנה כנמכרה. המחירון התעדכן':'השריון שוחרר'", "t.dataset.s==='sold'?'הדירה סומנה כנמכרה. המחירון התעדכן':t.dataset.s==='na'?'הדירה הוצאה מהשיווק':'הדירה זמינה למכירה'", "pj na toast");
js = once(js, "S.pj.projects.unshift(pjClone(PJ_PSK));save()}return S.pj}", "S.pj.projects.unshift(pjClone(PJ_PSK));save()}if(!S.pj.psk1na&&typeof PJ_PSK!=='undefined'){S.pj.psk1na=1;const q=S.pj.projects.find(x=>x.id===PJ_PSK.id);if(q)Object.entries(PJ_PSK.status).forEach(([k,v])=>{if(v==='na'&&q.status[k]==='av')q.status[k]='na'});save()}return S.pj}", "pj na migrate");
head = once(head, ".pj-u.sold{", ".pj-u.na{background:rgba(255,255,255,.03);color:rgba(255,255,255,.28);border:1px dashed rgba(255,255,255,.22);box-shadow:none}.pj-u.sold{", "pj na css");
js = once(js, "p.status[ff+'-'+uu]==='res'?'שמורה':'נמכרה'", "p.status[ff+'-'+uu]==='res'?'שמורה':p.status[ff+'-'+uu]==='na'?'לא בשיווק שלנו':'נמכרה'", "pj na picker");
js = once(js, "<button type=\"button\" class=\"btn brand\" data-x=\"projquote\" data-id=\"${p.id}\">${ic('doc')}הצעת מחיר ללקוח</button>", "${st==='na'?'':`<button type=\"button\" class=\"btn brand\" data-x=\"projquote\" data-id=\"${p.id}\">${ic('doc')}הצעת מחיר ללקוח</button>`}", "pj na no quote");
js = once(js, "actions:p.status[key]==='sold'?[]:", "actions:p.status[key]==='sold'||p.status[key]==='na'?[]:", "pj na tour actions");
js += "\n" + readFileSync("live/pj-psk-data.js", "utf8");
// Real project "רייק טירת הכרמל" (Orel 2026-11-29): data in live/pj-rayk-data.js, copied from the Drive folder "רייק טירת הכרמל 2.0".
// Seeded once like psk1. Types 4A/5A have no apartment plan in the folder (rooms: []), so their tour shows a short note instead.
js = once(js, "q.status[k]='na'});save()}return S.pj}", "q.status[k]='na'});save()}if(!S.pj.rayk1&&typeof PJ_RAYK!=='undefined'){S.pj.rayk1=1;if(!S.pj.projects.some(x=>x.id===PJ_RAYK.id))S.pj.projects.unshift(pjClone(PJ_RAYK));save()}return S.pj}", "pj seed rayk");
js = once(js, "pjMountTour(host,p,f,u,o={}){if(!host)return null;const t=pjType(p,u);", "pjMountTour(host,p,f,u,o={}){if(!host)return null;const t=pjType(p,u);if(!Array.isArray(t.rooms)||t.rooms.length<2){host.innerHTML='<div style=\"display:grid;place-items:center;min-height:220px;padding:24px;text-align:center;color:#fff;opacity:.8\">אין תוכנית דירה לדגם הזה בחומרי הפרויקט, ולכן אין עדיין סיור.</div>';return null}", "pj tour: type without plan");
js += "\n" + readFileSync("live/pj-rayk-data.js", "utf8");
// Orel 2026-12-01: the Rayk price list shows only the 11 units in his price list; units marked 'na' (not ours) are left out of the table
js = once(js, "for(let u=0;u<p.perFloor;u++){const t=pjType(p,u),k=f+'-'+u,st=p.status[k],pr=pjPrice(p,f,u)", "for(let u=0;u<p.perFloor;u++){const t=pjType(p,u),k=f+'-'+u,st=p.status[k];if(st==='na'&&p.id==='rayk1')continue;const pr=pjPrice(p,f,u)", "pj rayk prices hide na");
// Orel 2026-12-01 "מה שלא בשיווק שלנו פשוט תוציא לגמרי": in Rayk, units marked 'na' are not shown at all (tower, floor pins, picker,
// type filters, counts). Columns / floors with no unit of ours are dropped; an 'na' unit in a shown column leaves an empty slot.
js = once(js, "const pjAvail=p=>", "const pjVis=p=>p.id==='rayk1';const pjCols=p=>Array.from({length:p.perFloor},(_,u)=>u).filter(u=>!pjVis(p)||Array.from({length:p.floors},(_,i)=>p.status[(i+1)+'-'+u]).some(s=>s&&s!=='na'));const pjFlOn=(p,f)=>!pjVis(p)||Array.from({length:p.perFloor},(_,u)=>p.status[f+'-'+u]).some(s=>s&&s!=='na');const pjCnt=p=>pjVis(p)?Object.values(p.status).filter(x=>x!=='na').length:p.floors*p.perFloor;const pjTypesOn=p=>p.types.filter(t=>!pjVis(p)||pjCols(p).some(u=>pjType(p,u).id===t.id));const pjAvail=p=>", "rayk hide na: helpers");
js = once(js, "const pjNA=p=>Object.values", "const pjNA=p=>pjVis(p)?0:Object.values", "rayk hide na: no na count");
js = once(js, "const rows=Array.from({length:p.floors},(_,i)=>p.floors-i).map(f=>{", "const rows=Array.from({length:p.floors},(_,i)=>p.floors-i).filter(f=>pjFlOn(p,f)).map(f=>{", "rayk hide na: tower floors");
js = once(js, "<div class=\"us\">${Array.from({length:p.perFloor},(_,u)=>{const st=p.status[f+'-'+u],t=pjType(p,u),dim=", "<div class=\"us\">${pjCols(p).map(u=>{const st=p.status[f+'-'+u],t=pjType(p,u);if(st==='na'&&pjVis(p))return '<span class=\"pj-u\" style=\"visibility:hidden\" aria-hidden=\"true\"></span>';const dim=", "rayk hide na: tower units");
js = once(js, "class=\"${F.rooms==='all'?'on':''}\">כל הדירות</button>${p.types.map(t=>", "class=\"${F.rooms==='all'?'on':''}\">כל הדירות</button>${pjTypesOn(p).map(t=>", "rayk hide na: type filters");
js = once(js, "Array.from({length:p.perFloor},(_,uu)=>`<option value=\"${ff}-${uu}\"", "Array.from({length:p.perFloor},(_,uu)=>pjVis(p)&&p.status[ff+'-'+uu]==='na'?'':`<option value=\"${ff}-${uu}\"", "rayk hide na: picker");
js = once(js, "${pins.map((q,u)=>{const st=p.status[f+'-'+u];return `<button type=\"button\" class=\"pj-pin", "${pins.map((q,u)=>{const st=p.status[f+'-'+u];if(st==='na'&&pjVis(p))return '';return `<button type=\"button\" class=\"pj-pin", "rayk hide na: floor pins");
{ const a = "${p.floorsLbl||p.floors+' קומות · '+p.floors*p.perFloor+' דירות'}", n = js.split(a).length - 1; if (n !== 2) throw new Error("rayk hide na: floors label expected 2, got " + n);
  js = js.split(a).join("${pjVis(p)?'בניין 3 · קומות 4-10 · '+pjCnt(p)+' דירות · 3 חדרים 80+20':(p.floorsLbl||p.floors+' קומות · '+p.floors*p.perFloor+' דירות')}"); }
js = once(js, " · ${p.types.map(x=>x.name).join(', ')}</p>", " · ${pjTypesOn(p).map(x=>x.name).join(', ')}</p>", "rayk hide na: slide types");
// L-shaped rooms: two rectangles with the same g are one room (open between them); the part (p:1) takes no door of its own
js = once(js, "if(!c.length)return;let pick;", "if(!c.length)return;let pick;if(A.p&&A.g){pick=c.filter(x=>R[x.k].g===A.g).sort((a,b)=>b.len-a.len)[0];if(pick){door[i]=pick.s;return}}", "pjAnalyze L part door");
js = once(js, "if(!PJ_HUB[R[k].k]&&!(door[k]&&real.has(door[k])))door[k]=sh", "if(!PJ_HUB[R[k].k]&&!R[k].p&&!(door[k]&&real.has(door[k])))door[k]=sh", "pjAnalyze L part real door");
js = once(js, "if(PJ_HUB[A.k]&&PJ_HUB[B.k])s.t='open';", "if((PJ_HUB[A.k]&&PJ_HUB[B.k])||(A.g&&A.g===B.g))s.t='open';", "pjAnalyze L open");
js = once(js, "function pjPlanSVG(t,o={}){const R=t.rooms,", "function pjPlanSVG(t,o={}){if(!Array.isArray(t.rooms)||!t.rooms.length)return '<div class=\"sub\" style=\"padding:12px\">אין תוכנית דירה לדגם הזה</div>';const R=t.rooms,", "pj plan svg: type without plan");
js = once(js, "function pjTypeEditor(p,t,ti,draft){const has=!!t.plan,R=t.rooms;let vb;if(has){", "function pjTypeEditor(p,t,ti,draft){const has=!!t.plan,R=t.rooms;let vb;if(!has&&!R.length){vb='0 0 10 10'}else if(has){", "pj type editor: type without plan");
// Orel 2026-11-29 (precision): 1,595,000 showed as "1.59 מיליון"; prices under 10M now keep 3 decimals (1.595), trailing zeros dropped
js = once(js, "(a/1e6).toFixed(a>=1e7?1:2).replace(/\\.?0+$/,'')+' מיליון ₪'", "(a/1e6).toFixed(a>=1e7?1:3).replace(/\\.?0+$/,'')+' מיליון ₪'", "pjM 3 decimals");


js += "\n" + readFileSync("live/fin-plan.js", "utf8") + "\n" + readFileSync("live/fp-calc.js", "utf8") + "\n" + readFileSync("live/fp-record.js", "utf8") + "\n" + readFileSync("live/fp-pdf.js", "utf8");
// תכנון פיננסי phase 2 (Orel 2026-11-19): PDF for the client (fp-pdf.js) prints only #fpPrint
head = once(head, ".more-row{", "#fpPrint{display:none}@media print{html.fp-printing{color-scheme:light!important;background:#fff!important}body.fp-printing>*:not(#fpPrint){display:none!important}body.fp-printing #fpPrint{display:block!important}body.fp-printing{background:#fff!important}}.more-row{", "fp pdf css");
head = once(head, ".more-row{", ".fpr-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.fpr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;align-items:start}.fpr-wide{grid-column:1/-1}.fpr-card h4{margin:14px 0 6px;font-size:14px;color:var(--ink-2,#3a5560)}.fpr-r{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:5px 0;border-bottom:1px dashed rgba(10,36,48,.08);flex-wrap:wrap}.fpr-r>span{flex:1 1 160px;font-size:14px}.fpr-cell{display:inline-flex;align-items:center;gap:4px}.fpr-cell i{font-style:normal;font-size:12px;color:#6b7c85}.fpr-in{width:130px;padding:6px 8px;font:inherit;text-align:left;color-scheme:light}.fpr-in.fpr-t{width:100%;max-width:420px;text-align:right}select.fpr-in{width:auto;text-align:right}.fpr-o{font-variant-numeric:tabular-nums}.fpr-o.t{color:#04161d;font-size:15px}.fpr-o.big{font-size:20px;color:var(--teal,#0d6b62)}.fpr-tbl td,.fpr-tbl th{white-space:nowrap}.fpr-tbl .fpr-in{width:120px}.fpr-sum td{font-weight:700}.fpr-sub th{font-size:12px;font-weight:400;color:#6b7c85}.fpr-2,.fpr-3{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.fpr-auto{display:block;width:100%;text-align:left;font-size:12px;color:#6b7c85}.fpr-chk{display:flex;gap:8px;align-items:center;padding:4px 0}.fpr-name{margin-bottom:16px}.fp-q{-webkit-appearance:none;appearance:none;width:100%;max-width:460px;height:44px;padding:0 14px;border-radius:12px;border:1px solid rgba(10,36,48,.25);background:#fff !important;color:#04161d !important;-webkit-text-fill-color:#04161d;caret-color:#04161d;font:inherit;font-size:16px;text-align:right;color-scheme:light}.fp-q::placeholder{color:#6b7c85;-webkit-text-fill-color:#6b7c85}.fp-q:focus{outline:2px solid #0d6b62;outline-offset:1px}.fpr-in{background:#fff;color:#04161d;-webkit-text-fill-color:#04161d}.fpr-fix{font-size:11px;padding:1px 7px;background:var(--warn-bg,#fff4e0);color:var(--warn,#a86a00);cursor:help}@media(max-width:640px){.fpr-grid{grid-template-columns:1fr}.fpr-in{width:110px}}.more-row{", "fin plan: css");
head = once(head, ".more-row{", ".k-grid{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:16px;align-items:start}.k-side{position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto}.k-feed{display:grid;gap:8px}.k-ev{padding:8px 10px;border-radius:12px;background:rgba(10,36,48,.04);font-size:13px;display:grid;gap:2px}.k-ev-h{display:flex;justify-content:space-between;gap:8px}.k-ev small,.k-row summary small{color:#6b7c85}.k-row{border-bottom:1px solid rgba(10,36,48,.08)}.k-row:last-child{border-bottom:0}.k-row summary{display:flex;align-items:center;gap:10px;padding:10px 4px;cursor:pointer;flex-wrap:wrap}.k-n{min-width:40px;text-align:center;font-weight:700;font-size:18px;padding:2px 8px;border-radius:10px;background:rgba(10,36,48,.06)}.k-n.ok{background:var(--good-bg);color:var(--good)}.k-n.warm{background:var(--warn-bg);color:var(--warn)}.k-n.late{background:var(--bad-bg);color:var(--bad)}.k-sub{font-size:13px;padding:2px 54px 2px 4px;color:#3a5560}.k-range{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.k-range input{font:inherit;padding:6px 8px;border-radius:10px;border:1px solid rgba(10,36,48,.15);background:#fff;color:#0a2430;color-scheme:light}.k-idle{border:2px solid transparent}.k-idle-ok{border-color:var(--good)}.k-idle-ok .val{color:var(--good)}.k-idle-warm{border-color:var(--warn)}.k-idle-warm .val{color:var(--warn)}.k-idle-late{border-color:var(--bad);background:var(--bad-bg)}.k-idle-late .val{color:var(--bad)}.k-idle-off .val{color:#6b7c85}@media(max-width:1100px){.k-grid{grid-template-columns:1fr}.k-side{position:static;max-height:none}}.more-row{", "kpi: css");
// "אופניים, רכב, מטוס" (Orel 2026-11-17): Mor's discovery-meeting flow from Orel's goals sheet, with a personal price quote (flight.js)
js = once(js, "const ICONS={", "const ICONS={\n plane:'<path d=\"M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z\"/>',", "flight: icon");
js = once(js, "{id:'leads',name:'לקוחות ולידים',ic:'users',grp:'ראשי'},", "{id:'leads',name:'לקוחות ולידים',ic:'users',grp:'ראשי'},{id:'flight',name:'אופניים, רכב, מטוס',ic:'plane',grp:'ראשי'},", "flight: manager nav");
js = once(js, "{id:'leads',name:'הלקוחות שלי',ic:'users',grp:'ראשי'},", "{id:'leads',name:'הלקוחות שלי',ic:'users',grp:'ראשי'},{id:'flight',name:'אופניים, רכב, מטוס',ic:'plane',grp:'ראשי'},", "flight: seller nav");
js = once(js, "const R={suppliers:vSuppliers,", "const R={flight:vFlight,suppliers:vSuppliers,", "flight: route");
js += "\n" + readFileSync("live/flight.js", "utf8");
// personal "אופניים, רכב, מטוס" PDF to the client (Orel 2026-12-01, fl-send.js + Edge Function fl-pdf, 0194)
js += "\n" + readFileSync("live/fl-send.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/fl-send.css", "utf8")}</style>\n<div class="sea"`, "fl send css");
// "דשבורד לקוחות בליווי" (Orel 2026-11-19, financial-planning workstream phase 1): 3 tracks, stages, checklists (trk.js)
js = once(js, "const R={flight:vFlight,", "const R={trk:vTrk,flight:vFlight,", "trk: route");
{ const X = "{id:'deals',name:'לקוחות בליווי',ic:'wallet',grp:'עוד'}", n = js.split(X).length - 1;
  if (n !== 2) throw new Error(`patch "trk: nav" matched ${n} times`);
  // Orel 2026-11-24: the board is now just "לקוחות בליווי"; the demo's old screen of that name keeps a distinct name (managers only)
  js = js.split(X).join("{id:'trk',name:'לקוחות בליווי',ic:'kanban',grp:'עוד'}," + X.replace("'לקוחות בליווי'", "'לקוחות בליווי (תצוגה ישנה)'")); }
js += "\n" + readFileSync("live/trk.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/trk.css", "utf8")}</style>\n<div class="sea"`, "trk css");
// Snir's two dashboards + client search (Orel 2026-11-24, snir-dash.js; Fireberry deals via fp_dash 0099)
js += "\n" + readFileSync("live/snir-dash.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/snir-dash.css", "utf8")}</style>\n<div class="sea"`, "snir dash css");
// digital purchase request (Orel 2026-11-19, financial-planning phase 5): developer purchase-request forms as agreements
// in the contracts tab; every field optional (empty = the client fills it); signing one skips the support onboarding
js = once(js, "else if(k==='B')h+=`<p class=\"ct-b\">• ${sub(s)}</p>`;", "else if(k==='B')h+=`<p class=\"ct-b\">• ${sub(s)}</p>`;\n    else if(k==='N')h+=`<h3 class=\"ct-h\">${sub(s)}</h3>`;\n    else if(k==='I')h+=`<p class=\"ct-b\">${sub(s)}</p>`;", "prq: numbered heading + sub clause");
js = once(js, "{id:'general',name:'הסכם ליווי כללי (עדכני יוני 2026)',kind:'fixed',title:TPL_FIXED.general[0][1]},", "{id:'general',name:'הסכם ליווי כללי (עדכני יוני 2026)',kind:'fixed',title:TPL_FIXED.general[0][1]},\n  ...(typeof PRQ_NAMES==='object'?Object.keys(PRQ_NAMES).map(id=>({id,name:PRQ_NAMES[id],kind:'fixed',title:TPL_FIXED[id][0][1]})):[]),", "prq: in the agreements list");
js = once(js, "<select id=\"ctTpl\" class=\"sel\" style=\"width:100%;background:#fff;margin-bottom:12px\">${opts.map(t=>`<option value=\"${t.id}\">", "<select id=\"ctTpl\" class=\"sel\" style=\"width:100%;background:#fff;margin-bottom:12px\">${opts.map(t=>`<option value=\"${t.id}\" ${t.id===PRQ.sel?'selected':''}>", "prq: keep the chosen agreement");
js = once(js, "<div class=\"deal-form\">${pfIn(l,'idn','ת.ז / ח.פ','text','ימולא ע\"י הלקוח אם ריק')}${pfIn(l,'email','מייל','email')}${pfIn(l,'address','כתובת')}</div>", "<div class=\"deal-form\">${pfIn(l,'idn','ת.ז / ח.פ','text','ימולא ע\"י הלקוח אם ריק')}${pfIn(l,'email','מייל','email')}${pfIn(l,'address','כתובת')}</div>${prqForm(l)}", "prq: form");
js = once(js, "function contractsHtml(l){\n  const opts=tplList();esSync(l);setTimeout(esToggle,0);", "function contractsHtml(l){\n  const opts=tplList();esSync(l);setTimeout(()=>{esToggle();prqToggle()},0);", "prq: toggle on open");
js = once(js, "renderTpl(tid,contractFields(l),true)", "renderTpl(tid,{...contractFields(l),...prqFields(l,tid)},true)", "prq: preview");
js = once(js, "const c={id:'C'+newId(),tpl:tid,title:t.name,fields:contractFields(l),status:'sent'", "const c={id:'C'+newId(),tpl:tid,title:t.name,fields:{...contractFields(l),...prqFields(l,tid)},status:'sent'", "prq: demo send");
js = once(js, "  d.steps[0]=true;\n  l.notes.push({t:nowTxt(),x:`${sig.name} חתם/ה על ${c.title}`,ch:'sign',auto:'חוזים'});", "  if(prqIs(c.tpl)){prqSigned(l,c);return}\n  d.steps[0]=true;\n  l.notes.push({t:nowTxt(),x:`${sig.name} חתם/ה על ${c.title}`,ch:'sign',auto:'חוזים'});", "prq: demo signing skips onboarding");
js += "\n" + readFileSync("live/purchase-req.js", "utf8");
head = once(head, ".more-row{", ".prq-box{margin-top:14px;padding:12px 14px;border-radius:14px;border:1px dashed rgba(13,107,98,.35);background:rgba(13,107,98,.04);display:grid;gap:10px}.prq-g>b{display:block;font-size:13px;margin-bottom:6px;color:var(--teal,#0d6b62)}.prq-sum{font-size:13.5px}.more-row{", "prq css");
// "ניתוח כדאיות לפרויקט" (Orel 2026-11-18): project feasibility score 0-100 across 7 axes + red flags + deal calculator (fz.js; seed = אב-גד חולון)
js += "\n" + readFileSync("live/fz-data.js", "utf8") + "\n" + readFileSync("live/fz.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/fz.css", "utf8")}</style>\n<div class="sea"`, "feasibility css");
head = once(head, ".more-row{", ".fl-g{margin-bottom:16px}.fl-gk{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.fl-gv{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:12px}.fl-gv>div{background:rgba(10,36,48,.05);border-radius:12px;padding:8px 10px;display:grid;gap:2px}.fl-gv>div.on{background:rgba(13,107,98,.12);outline:1px solid rgba(13,107,98,.35)}.fl-gv b{font-family:var(--f-display);font-size:17px}.fl-gv>div.on b{color:#0d6b62}.fl-gv small{color:#6b7c85;font-size:12px}@media(max-width:700px){.fl-gv{grid-template-columns:1fr 1fr}}.fl-top{gap:16px;margin-bottom:16px;align-items:start}#flRes{display:grid;gap:16px}.fl-tx{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;margin-top:14px;padding:12px;border-radius:14px;background:rgba(10,36,48,.04)}.fl-tx>b{grid-column:1/-1}.fl-chk{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:10px;background:#fff;color:#04161d;cursor:pointer}.fl-chk input[type=checkbox]{width:18px;height:18px;margin-top:2px;flex:none}.fl-chk small{display:block;color:#6b7c85;font-size:12px}.fl-chk input[type=text]{width:56px;font:inherit;font-size:12px;padding:1px 4px;border:1px solid rgba(10,36,48,.2);border-radius:6px;color-scheme:light;text-align:center}.fl-lock{display:flex;gap:12px;align-items:center;color:#3a5560;border:2px dashed rgba(10,36,48,.15);background:rgba(255,255,255,.5)}.fl-cl{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}.fl-cl small{color:#6b7c85}.fl-hits{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.fl-hits .chip{cursor:pointer;border:0;font:inherit}.fl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-top:10px}.fl-f{display:grid;gap:4px;font-size:13px;color:#3a5560}.fl-in{display:flex;align-items:center;gap:6px;height:46px;padding:0 12px;border-radius:12px;border:1px solid rgba(10,36,48,.18);background:#fff}.fl-in input{border:0;background:none;font:inherit;font-size:17px;width:100%;min-width:0;color:#04161d;-webkit-text-fill-color:#04161d;color-scheme:light;text-align:right}.fl-in input:focus{outline:none}.fl-in:focus-within{outline:2px solid #0d6b62;outline-offset:1px}.fl-in i{font-style:normal;color:#6b7c85}.fl-f.calc .fl-in{background:rgba(13,107,98,.07);border-color:transparent}.fl-f.calc output{font-family:var(--f-display);font-weight:700;font-size:18px;color:#0d6b62}.fl-race{border-radius:20px;padding:12px 16px;background:linear-gradient(180deg,#e9f6f7,#d6ecef);color:#04161d}.fl-rr{display:grid;grid-template-columns:170px minmax(0,1fr) 170px;gap:12px;align-items:center;margin:10px 0}.fl-rr b{font-family:var(--f-display);font-size:17px}.fl-rr small{display:block;font-size:12px;color:#3a5560}.fl-track{position:relative;height:46px;border-radius:12px;background:rgba(10,36,48,.07);overflow:hidden}.fl-track:before{content:'';position:absolute;inset:auto 8px 50% 8px;border-top:2px dashed rgba(10,36,48,.18)}.fl-flag{position:absolute;left:6px;top:9px;font-size:20px}.fl-veh{position:absolute;top:5px;font-size:28px;transform:scaleX(-1);transition:right .6s ease}.fl-t{text-align:left}.fl-t .fl-age{display:block;font-size:22px}.fl-t .fl-y{display:block;font-size:14px;color:#3a5560}.fl-plane .fl-t b{color:#0d6b62;font-size:24px}.fl-need{margin:14px 0 0;font-size:15px}.fl-need svg{vertical-align:-2px;margin-inline-end:4px}.fl-asm{margin-top:12px}.fl-asm summary{cursor:pointer;color:#3a5560}.fl-planes{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin-top:6px}.fl-pl{background:rgba(10,36,48,.04);border-radius:14px;padding:12px 14px;display:grid;gap:10px;align-content:start}.fl-pl h4{margin:0;font-size:16px}.fl-pl p{margin:0}.fl-proj{display:grid;gap:6px}.fl-ph{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}.fl-ph small{color:#6b7c85}.fl-u{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 10px;background:#fff;border-radius:10px;color:#04161d}.fl-u span{flex:1 1 180px}@media(max-width:700px){.fl-rr{grid-template-columns:minmax(0,1fr) auto;row-gap:4px}.fl-rr>.fl-track{grid-column:1/-1;order:3}.fl-grid{grid-template-columns:1fr 1fr}}.more-row{", "flight: css");
js = "var FBA=__LIVE.fba||null;\n" + js;   // var: hoisted, so the patched functions can test it from the first render

head = once(head, '<span class="demo-chip">נתוני דוגמה · Fireberry עוד לא מחובר</span>', '<span class="demo-chip">מסונכרן עם Fireberry (קריאה בלבד)</span>', "header chip");
// the exact Fireberry source name (69 of them) wherever a lead's source is shown; the 6 categories stay for grouping
js = js.split("src(l.source).name").join("srcN(l)");
js += "\nfunction srcN(l){return l&&l.fb&&l.fb.srcName?esc(l.fb.srcName):src(l.source).name}\n";
// inline handler -> delegated (CSP forbids inline handlers)
js = once(js, `onclick="window.print()"`, `data-live-print`, "print button");

// 8 statuses (Orel 2026-11-18, smart-status.js): the clients list shows ONE status per client instead of the stage list +
// "טרם טופל" + the meeting chip; the pills, the filter and the bulk update use the same 8 + "סגור"
js = once(js, "function vLeads(){\n  const f=leadFilter,q=(f.q||'').trim(),base=myLeads();\n  const list=base.filter(l=>(f.stage==='all'||l.stage===f.stage)&&",
  "function vLeads(){\n  const f=leadFilter,q=(f.q||'').trim(),base=myLeads();if(f.stage!=='all'&&!SS.concat(SS_CLOSE).some(x=>x[0]===f.stage))f.stage='all';const SC=new Map(base.map(l=>[l.id,ssCur(l)]));\n  const list=base.filter(l=>(f.stage==='all'||SC.get(l.id)===f.stage)&&", "ss: leads filter");
js = once(js, "  const cnt=id=>base.filter(l=>id==='all'||l.stage===id).length;\n  return `<div class=\"head fade-in\"><div><h1>${isMgr()?'לקוחות ולידים'",
  "  const CN={};SC.forEach(v=>{CN[v]=(CN[v]||0)+1});const cnt=id=>id==='all'?base.length:(CN[id]||0);\n  return `<div class=\"head fade-in\"><div><h1>${isMgr()?'לקוחות ולידים'", "ss: leads counts");
js = once(js, "<em>${cnt('all')}</em></button>${STAGES.map(s=>`<button type=\"button\" data-s=\"${s.id}\" class=\"${f.stage===s.id?'on':''}\">${s.name} <em>${cnt(s.id)}</em></button>`).join('')}</div>\n  </div>\n  ${isMgr()?blkBar(list):''}",
  "<em>${cnt('all')}</em></button>${SS.concat(SS_CLOSE).map((s,i)=>!ssVis(s)&&f.stage!==s[0]?'':`<button type=\"button\" data-s=\"${s[0]}\" class=\"${f.stage===s[0]?'on':''}\">${i<SS.length?(i+1)+'. ':''}${s[1]} <em>${cnt(s[0])}</em></button>`).join('')}</div>\n  </div>\n  ${isMgr()?blkBar(list):''}", "ss: leads pills");
// Orel 2026-11-24: Snir's "הלקוחות שלי (מכירות)" = only clients who are not in support yet (those are on his board "לקוחות בליווי")
js = once(js, "base=myLeads();if(f.stage!=='all'&&!SS.concat(SS_CLOSE).some(x=>x[0]===f.stage))f.stage='all';",
  "base=navSalesOnly()?myLeads().filter(l=>!['supp','deal'].includes(ssCur(l))):myLeads();if(f.stage!=='all'&&!SS.concat(SS_CLOSE).some(x=>x[0]===f.stage))f.stage='all';", "snir: sales clients only");
js = once(js, "<h1>${isMgr()?'לקוחות ולידים':'הלקוחות שלי'}</h1>", "<h1>${isMgr()?'לקוחות ולידים':navSalesOnly()?'לקוחות שעוד לא בליווי':'הלקוחות שלי'}</h1>", "snir: sales clients title");
// Orel 2026-11-18: clients who came to a meeting in the past are a mailing list ("הגיע לפגישה בעבר" filter)
js = once(js, "  const list=base.filter(l=>(f.stage==='all'||SC.get(l.id)===f.stage)&&", "  const list=base.filter(l=>(!f.met||ssAfterMeet(l))&&(f.stage==='all'||SC.get(l.id)===f.stage)&&", "ss: met filter");
js = once(js, "<option value=\"all\">כל המקורות</option>${SOURCES.map(s=>`<option value=\"${s.id}\" ${f.source===s.id?'selected':''}>${s.name}</option>`).join('')}</select>\n   <div class=\"pills\"><button type=\"button\" data-s=\"all\"", "<option value=\"all\">כל המקורות</option>${SOURCES.map(s=>`<option value=\"${s.id}\" ${f.source===s.id?'selected':''}>${s.name}</option>`).join('')}</select>\n   <button type=\"button\" class=\"btn ${f.met?'dark':'glass'}\" data-x=\"lmet\" aria-pressed=\"${!!f.met}\">הגיע לפגישה בעבר${f.met?` (${list.length})`:''}</button>\n   <div class=\"pills\"><button type=\"button\" data-s=\"all\"", "ss: met button");
js += "\ndocument.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-x=\"lmet\"]');if(!b)return;e.stopImmediatePropagation();leadFilter.met=!leadFilter.met;render()},true);\n";
js = once(js, "<th>לקוח</th><th>שלב</th><th>סטטוס</th><th>${isMgr()?'מוכר / מתאם':'מוכר'}</th>", "<th>לקוח</th><th>סטטוס</th><th>${isMgr()?'מוכר / מתאם':'מוכר'}</th>", "ss: leads header");
{ const a = js.indexOf("   <td><select class=\"stg-sel s-${l.stage}\" data-stg=\"${l.id}\""), b = js.indexOf("<td><div class=\"st-col\">${statChip(l)}${mstChip(l)}</div></td>", a);
  if (a < 0 || b < 0 || b - a > 900) throw new Error("ss: leads cell");
  js = js.slice(0, a) + "   <td>${ssChip(l)}</td>" + js.slice(b + "<td><div class=\"st-col\">${statChip(l)}${mstChip(l)}</div></td>".length); }
js = once(js, "+'<select class=\"sel\" id=\"blk-stage\" aria-label=\"סטטוס\"><option value=\"\">סטטוס: ללא שינוי</option>'+STAGES.map(x=>'<option value=\"'+x.id+'\">'+x.name+'</option>').join('')+'</select>'",
  "+'<select class=\"sel\" id=\"blk-stage\" aria-label=\"סטטוס\"><option value=\"\">סטטוס: ללא שינוי</option>'+SS.map((x,i)=>!ssVis(x)?'':'<option value=\"'+x[0]+'\">'+(i+1)+'. '+x[1]+'</option>').join('')+'</select>'", "ss: bulk options");
js = once(js, "(st?'\\nסטטוס: '+stg(st).name:'')", "(st?'\\nסטטוס: '+ssInfo(st)[1]:'')", "ss: bulk confirm");
js = once(js, "      if(st&&l.stage!==st){msg.push('הועבר מ\"'+stg(l.stage).name+'\" ל\"'+stg(st).name+'\"');l.stage=st;l.touch=0.05}",
  "      if(st&&ssCur(l)!==st){msg.push('סטטוס: '+ssInfo(ssCur(l))[1]+' ← '+ssInfo(st)[1]);ssSet(l,st,'עדכון קבוצתי ('+ME.name+')')}", "ss: bulk apply");
// client automations that really send through Bulldog (Orel 2026-11-18, 0036): the "אוטומציות" screen becomes the live engine;
// the demo's flows stay below it, closed
js = once(js, "automations:vFlows,", "automations:vAutoLive,", "auto-wa: route");
js += "\n" + readFileSync("live/auto-wa.js", "utf8");
js += "\n" + readFileSync("live/wa-group.js", "utf8");   // 0047: WhatsApp group for clients entering support
js += "\n" + readFileSync("live/handoff.js", "utf8");    // 0096: hand-overs to Shoresh + the mortgage-insurance agent
head = once(head, '<div class="sea"', `<style>${readFileSync("live/auto-wa.css", "utf8")}</style>\n<div class="sea"`, "auto-wa css");
// שאלון: שאלה אחת בכל עמוד + כמה אחוז נשאר (Orel 2026-11-18). Layout layer over the demo's #qForm; questions, names and saving stay 1:1
js += "\n" + readFileSync("live/q-fillout.js", "utf8");   // 0076: the questionnaire = the Fillout form, before q-steps (one question per page)
js += "\n" + readFileSync("live/q-steps.js", "utf8");
js += "\n" + readFileSync("live/display.js", "utf8");
// ליד כפול = אותו מספר טלפון (Orel 2026-11-22): warning in the new lead form + chip on the client card
js += "\n" + readFileSync("live/dup-lead.js", "utf8");
// managers delete data with a confirmation + recycle bin (Orel 2026-11-22, 0059): delete buttons, סל מחזור screen
js = once(js, "{id:'roadmap',name:'השדרוגים',ic:'bolt',grp:'עוד'}", "{id:'roadmap',name:'השדרוגים',ic:'bolt',grp:'עוד'},{id:'trash',name:'סל מחזור',ic:'x',grp:'עוד'}", "delete: nav");
js = once(js, "const R={", "const R={trash:vTrash,", "delete: route");
js += "\n" + readFileSync("live/mgr-del.js", "utf8");
// the team asks to delete a lead = it goes to Orel with a notification (Orel 2026-11-29, 0160); after mgr-del
js += "\n" + readFileSync("live/del-req.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/del-req.css", "utf8")}</style>\n<div class="sea"`, "delete request css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/mgr-del.css", "utf8")}</style>\n<div class="sea"`, "delete css");
// ליד כפול: click = compare the cards, managers merge them (Orel 2026-11-23, 0082 mgr_merge); after dup-lead + mgr-del
js += "\n" + readFileSync("live/lead-merge.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/lead-merge.css", "utf8")}</style>\n<div class="sea"`, "merge css");
// managers hand leads to the team as "ליד חדש" (Orel 2026-11-22, 0064 lead_assign); the team's "לטפל עכשיו" = those leads
js += "\n" + readFileSync("live/lead-assign.js", "utf8");
// רענון בלי טעינה + "נכנס לכם ליד חדש" (Orel 2026-11-24): after every screen that polls __LIVE.freshLeads
js += "\n" + readFileSync("live/live-sync.js", "utf8");
// "יש גרסה חדשה, לחצו לרענון" (Orel 2026-11-25): compares <meta name="myside-build"> with /version.json
js += "\n" + readFileSync("live/app-ver.js", "utf8");
// speed probe (Orel 2026-11-29): slow moments per screen on each person's own computer -> perf_log (0152)
js += "\n" + readFileSync("live/perf-probe.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/live-sync.css", "utf8")}</style>\n<div class="sea"`, "live sync css");
head = once(head, '<button class="ibtn" type="button" id="bellBtn"', '<button class="ibtn" type="button" id="syncBtn" title="רענון נתונים בלי לטעון את הדף" aria-label="רענון נתונים"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M3 21v-5h5"/></svg></button><button class="ibtn" type="button" id="bellBtn"', "live sync button");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/lead-assign.css", "utf8")}</style>\n<div class="sea"`, "lead assign css");
head = once(head, '<div class="sea"', `<style>.dup-warn{grid-column:1/-1;display:grid;gap:8px;padding:12px 14px;border-radius:12px;background:#fdecea;border:1px solid #e8a39b;color:#7a1d12}.dup-warn .dup-row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.dup-chip{font-weight:600}a.dup-link{text-decoration:none;cursor:pointer}</style>\n<div class="sea"`, "dup lead css");   // evening mode / density / text size (Orel 2026-11-20)
head = once(head, '<div class="sea"', `<style>${readFileSync("live/q-steps.css", "utf8")}</style>\n<div class="sea"`, "q-steps css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/q-fillout.css", "utf8")}</style>\n<div class="sea"`, "q-fillout css");
// צד הלקוח (Orel 2026-11-20 "שתכניס את כל האוטומציות הכל כולל הכל"): every message the client gets, in journey order
js = once(js, "clientview:vClientView,", "clientview:vClientJourney,", "client journey: route");
// "השכר שלי" on real data for the team except Tohar (Orel 2026-11-21, pay-live.js): coordinators' M(id) of this month
// comes from their own Fireberry meetings; hours = 166 planned until a manager enters the real hours (pay_hours, 0056);
// the made-up seller model is not shown until Orel's real one is in (S.pay.seller.real); last month's demo row is gone.
js = once(js, "function M(id,month=MONTH_KEY){\n  const ev=", "function M(id,month=MONTH_KEY){\n  {const PR_=typeof payReal==='function'?payReal(id,month):null;if(PR_)return PR_}\n  const ev=", "pay: real M");
js = once(js, "function projCoord(m){return {hours:S.pay.coord.plannedHours,", "function projCoord(m){return {hours:m._id?payPlannedHours(m._id):S.pay.coord.plannedHours,", "pay: planned hours");
js = once(js, "function vPay(id){\n  id=id||ME.id;const u=user(id)", "function vPay(id){\n  id=payRoute(id||ME.id);{const g=payGate(id);if(g!=null)return g}const u=user(id)", "pay: gate");
js = once(js, "<h1>${id===ME.id?'השכר שלי':'השכר של '+u.name}</h1>", "<h1>${payMine(id)?'השכר שלי':'השכר של '+u.name}</h1>", "pay: my heading");
js = once(js, "  ${u.alt?(()=>{const o=user(u.alt),ob=blocks(o.id);", "  ${u.alt&&paySellerOk()?(()=>{const o=user(u.alt),ob=blocks(o.id);", "pay: two roles only with a real seller model");
js = once(js, "const hist=isC&&S.oct[id]?coordPay(S.oct[id]):null;", "const hist=null;", "pay: no demo last month");
js = once(js, "  ${payCoach(id)}<div class=\"pay-hero stagger\">", "  ${payHoursCard(id)}${payCoach(id)}<div class=\"pay-hero stagger\">", "pay: hours + source card");
js += "\n" + readFileSync("live/pay-live.js", "utf8");
// Orel 2026-11-23: "צוות ושכר" table: one row per person, each against their own target on real Fireberry data (team-live.js)
js += "\n" + readFileSync("live/team-live.js", "utf8");
js = once(js, "team:vTeam,", "team:vTeamLive,", "team: real targets");
// Orel 2026-11-25: "היעד שלי" replaces "השכר שלי" for the team, no money (goal-live.js, my_goal 0126); 'pay' stays in VIEWS but
// is off their menus, so the route guard (navAllowed) sends #pay to their first screen
js += "\n" + readFileSync("live/goal-live.js", "utf8");
{ const X = "{id:'pay',name:'השכר שלי',ic:'wallet',grp:'ראשי'},"; if (js.split(X).length !== 3) throw new Error("goal: pay views");
  js = js.split(X).join(X + "{id:'goal',name:'היעד שלי',ic:'target',grp:'ראשי'},"); }
js = once(js, "const R={", "const R={goal:vGoal,", "goal: route");
// Orel 2026-11-26: Tohar's marketing Gantt (base44 app) as-is, opened from her menu (gantt.js); the app refuses frames
js += "\n" + readFileSync("live/gantt.js", "utf8");
js += "\n" + readFileSync("live/cj-data.js", "utf8") + "\n" + readFileSync("live/cj-our.js", "utf8") + "\n" + readFileSync("live/client-journey.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/client-journey.css", "utf8")}</style>\n<div class="sea"`, "client journey css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/view-as.css", "utf8")}</style>\n<div class="sea"`, "view-as css");
// Orel 2026-11-20 "ים שקט": eye-comfort layer for long sessions (tokens + shell surfaces only). Must stay the LAST css injected before .sea.
head = once(head, '<div class="sea"', `<style>${readFileSync("live/comfort.css", "utf8")}</style>\n<div class="sea"`, "comfort css");
// Orel 2026-11-20: personal display choices (evening mode, density, text size): header button + panel (display.js)
head = once(head, '<button type="button" class="meet-btn" id="meetBtn" aria-pressed="false"></button>', '<button type="button" class="meet-btn" id="meetBtn" aria-pressed="false"></button>\n        <button type="button" class="ibtn ui-btn" id="uiBtn" title="תצוגה: מצב ערב, צפיפות וגודל טקסט" aria-label="תצוגה: מצב ערב, צפיפות וגודל טקסט" aria-haspopup="dialog" aria-expanded="false"></button>', "display button");
// Orel 2026-11-22: Click2Call through Voice Center from every phone link in a client card (c2c.js, 0065, fn vc-click2call)
js += "\n" + readFileSync("live/c2c.js", "utf8");
// Orel 2026-11-22: booking card in 3 clicks, free slots only, saved in OUR system only (not Fireberry), WhatsApp from us
// (book-meet.js replaces calBookCard / calOk; 0068 app_meets, meet_book, flow mbook)
js += "\n" + readFileSync("live/book-meet.js", "utf8");
// Google Calendar (Orel 2026-11-25; 0120 + Edge Function gcal): meetings booked here go to the seller's calendar + Orel's. Box at the top of the bell
js = once(js, "bellDot();pushBox(pop);mcBell(pop);rsBell(pop);dealBox(pop);", "bellDot();pushBox(pop);gcBox(pop);mcBell(pop);rsBell(pop);dealBox(pop);", "gcal: bell");
js += "\n" + readFileSync("live/gcal.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/book-meet.css", "utf8")}</style>\n<div class="sea"`, "booking css");
// Orel 2026-11-22 ("תעשה משימות עם טווח פתוח תאריך ושעה פשוט עדיף"): a task takes any date and hour (task-time.js).
// t.at = the real moment; day/late/sort/calendar/reminder read it. Old and automation tasks keep their t.d.
js += "\n" + readFileSync("live/task-time.js", "utf8");
js = once(js, "<select id=\"nt-d-${l.id}\" class=\"sel\">${DAYTXT_OPTS.map(o=>`<option value=\"${o[0]}\">${o[1]}</option>`).join('')}</select>", "${tkPicker(l.id)}", "tasks: date + time picker");
js = once(js, "<div class=\"t-meta\">${dayTxt(t.d)}${t.main?' · פעולה הבאה':''}</div>", "<div class=\"t-meta\"><span class=\"${tkLate(t)?'tk-late':''}\">${tkWhen(t)}</span>${t.main?' · פעולה הבאה':''}</div>", "tasks: card shows date + hour");
js = once(js, "l.tasks.push({id:newId(),text:tx,type:$('#nt-type-'+id).value,d:+$('#nt-d-'+id).value,done:false});", "const tkw=tkRead(id);if(!tkw)return;l.tasks.push({id:newId(),text:tx,type:$('#nt-type-'+id).value,...tkw,done:false});tkDirty();", "tasks: add with date + hour");
js = once(js, "toast('המשימה נוספה')}", "toast((tkx.length>1?'נוספו '+tkx.length+' משימות ('+tkWhoNames(tkx)+')':'המשימה נוספה')+' · '+tkWhen(l.tasks[l.tasks.length-1]))}", "tasks: added toast");
js = once(js, "toast('המשימה עודכנה')}", "tkDirty();toast('המשימה עודכנה')}", "tasks: done clears calendar cache");
js = once(js, "(l.tasks||[]).forEach(t=>out.push({l,main:false,id:t.id,text:t.text,type:t.type,d:t.d,done:t.done}))", "(l.tasks||[]).forEach(t=>out.push({l,main:false,id:t.id,text:t.text,type:t.type,d:tkD(t),t:tkT(t),at:t.at,done:t.done}))", "tasks: day from the real date");
js = once(js, "<div class=\"t-txt\">${esc(x.text)}</div>", "<div class=\"t-txt\">${esc(x.text)}${x.at?` <span class=\"chip tk-h ${tkLate(x)?'late':''}\">${tkWhen(x)}</span>`:''}</div>", "tasks screen: date + hour");
js = once(js, "out.push(...F)}}return out}", "out.push(...F)}}out.push(...tkEvents());return out}", "cal: timed tasks");
// Orel 2026-11-26: "המשימות שלי ביומן" tick in the calendar bar, per user (task-time.js ctkBox)
js = once(js, "data-x=\"calwho\" data-w=\"${p.id}\"><i style=\"background:${calC(p.id)}\"></i>${p.n}</button>`).join('')}</div></div>", "data-x=\"calwho\" data-w=\"${p.id}\"><i style=\"background:${calC(p.id)}\"></i>${p.n}</button>`).join('')}</div>${ctkBox()}</div>", "cal: my tasks tick");
js = once(js, "function busy(who,date,t,dur){dur=dur||60;return evs().some(e=>e.who===who&&", "function busy(who,date,t,dur){dur=dur||60;return evs().some(e=>e.k!=='task'&&e.who===who&&", "cal: a task does not block booking");
// Orel 2026-11-24 (Tamara): "קביעת פגישה" opened after about a minute. evs() walks every lead and every team-calendar row,
// and the booking card asked it ~150 times per draw (each free-slot check). Now it is built once per draw and reused.
js = once(js, "function evs(){const out=[],TT=", "function evs(){if(EVC_)return EVC_;const v=evs0();EVC_=v;queueMicrotask(()=>{EVC_=null});return v}\nfunction evs0(){const out=[],TT=", "cal: evs once per draw");
js = once(js, "function render(){if(!ME)return;", "function render(){EVC_=null;if(!ME)return;", "cal: evs fresh each render");
js = once(js, "const CK={meet:'פגישת ייעוץ',", "const CK={task:'משימה',meet:'פגישת ייעוץ',", "cal: task label");
// ישיבות פנימיות (Orel 2026-11-26: "תפתח ביומן אופציה לקבוע פגישה עם כמה אנשים במקביל משלנו", "ותן גם אופציה לתת שם לכל פגישה.
// שיהיה סוג פגישה"): team-meet.js + 0130. Own table (app_team_meets), k 'imeet' in the calendar, never counted as a meeting.
js += "\n" + readFileSync("live/team-meet.js", "utf8");
// Orel 2026-11-26 "שיהיה אפשר להיכנס לתוך פגישה ולראות את הפרטים שלה": meet-detail.js (after book-meet.js + team-meet.js)
js += "\n" + readFileSync("live/meet-detail.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/meet-detail.css", "utf8")}</style>\n<div class="sea"`, "meet detail css");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/team-meet.css", "utf8")}</style>\n<div class="sea"`, "team meet css");
js = once(js, "{id:'or',n:'אור דמרי',r:'בעלים'}];", "{id:'or',n:'אור דמרי',r:'בעלים'},{id:'tohar',n:'טוהר',r:'מנהלת משרד',c:'#8a6fd1'}];", "team meet: Tohar in the calendar");
js = once(js, "const CK={task:'משימה',", "const CK={imeet:'ישיבה פנימית',task:'משימה',", "team meet: label");
js = once(js, "function vCal(){ctLoad();", "function vCal(){ctLoad();imtLoad();", "team meet: load (cal)");
js = once(js, "function calToday(){ctLoad();", "function calToday(){ctLoad();imtLoad();", "team meet: load (home)");
js = once(js, "<button type=\"button\" class=\"btn dark\" data-x=\"calbook\">${ic('plus')}קביעת פגישה</button>", "<button type=\"button\" class=\"btn glass tm-new\" data-x=\"imtnew\">${ic('plus')}ישיבה פנימית</button><button type=\"button\" class=\"btn dark\" data-x=\"calbook\">${ic('plus')}קביעת פגישה</button>", "team meet: button");
js = once(js, "${gBar()}${calBookCard()}", "${gBar()}${imtCard()}${calBookCard()}", "team meet: card");
js = once(js, "${['meet','plan','tour','call','team'].map(k=>", "${['meet','plan','tour','call','imeet'].map(k=>", "team meet: legend");
// never a meeting: not in "today N meetings", once per meeting in "היום ביומן", participants' names on the event
js = once(js, "(who==='all'?calP(e.who):e.who===who)&&e.k!=='g').length", "(who==='all'?calP(e.who):e.who===who)&&e.k!=='g'&&e.k!=='imeet').length", "team meet: not counted in the calendar head");
js = once(js, "E=evs().filter(e=>e.date===TODAY_ISO&&e.k!=='g'&&(mine?e.who===mine:calP(e.who)))", "E=imtDedupe(evs().filter(e=>e.date===TODAY_ISO&&e.k!=='g'&&(mine?e.who===mine:calP(e.who))))", "team meet: once in today card");
js = once(js, "const calRoles=(e,seller)=>e.k!=='meet'?", "const calRoles=(e,seller)=>e.k==='imeet'?esc(e.gn||''):e.k!=='meet'?", "team meet: names on the event");
js = once(js, "${e.allTeam&&c.ids.length>1&&calMode==='week'?'<small>כל הצוות</small>'", "${e.allTeam&&c.ids.length>1&&calMode==='week'?`<small>${e.gn?esc(e.gn):'כל הצוות'}</small>`", "team meet: names in the week grid");
head = once(head, ".add-task .sel{", ".add-task{grid-template-columns:96px minmax(128px,1fr) 104px auto}.add-task input[id^=\"nt-text-\"]{grid-column:1/-1}.tk-late{color:#c2410c;font-weight:600}.chip.tk-h{font-size:11px;margin-inline-start:4px}.cal-tk{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;padding:4px 10px;border-radius:999px;border:1px solid var(--line,#d0dbe0);white-space:nowrap}.cal-tk input{width:16px;height:16px;accent-color:#0b8a7a}.cal-e.k-task{border-right-style:dotted;opacity:.92}.tk-rem{position:fixed;inset-inline:12px;bottom:calc(16px + env(safe-area-inset-bottom));max-width:520px;margin:0 auto;z-index:9999;display:none;align-items:center;gap:8px;padding:12px 14px;border-radius:14px;background:#0a2430;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.25)}.tk-rem.show{display:flex}.tk-rem span{flex:1;min-width:0}.tk-rem .ibtn{color:#fff}@media (max-width:560px){.add-task input[type=\"date\"],.add-task input[type=\"time\"]{grid-column:auto}}.add-task .sel{", "tasks: picker + reminder css");
// Orel 2026-11-24 ("לגבי משימה צעד הבא - בוא נבטל את זה. וניתן להם לקבוע משימות"): no "next step" on any screen,
// only real tasks (no-next.js). l.next stays as data for the stages, the calendar and the automations.
js += "\n" + readFileSync("live/no-next.js", "utf8");
{ const i = js.indexOf("out.push({l,main:true,"); if (i < 0 || js.indexOf("out.push({l,main:true,", i + 1) >= 0) throw new Error("no-next: allTasks main not found once");
  const a = js.lastIndexOf("L.forEach(l=>{", i) + "L.forEach(l=>{".length, b = js.indexOf("});", i) + 3, seg = js.slice(a, b);
  if (a < 20 || i - a > 200 || !seg.startsWith("if(")) throw new Error("no-next: allTasks main segment " + seg.slice(0, 80));
  js = js.slice(0, a) + js.slice(b); }
js = once(js, "const ts=[{id:'main',text:l.next.text,type:l.next.type,d:l.next.d,done:l.done,main:true},...(l.tasks||[])];", "const ts=[...(l.tasks||[])];", "no-next: lead tasks block");
{ const a = "<td>${l.done?'<span class=\"chip ok\">בוצע</span>':`<span class=\"chip ${l.next.d<0?'late':l.next.d===0?'warm':''}\">${dayTxt(l.next.d)}</span> ${esc(l.next.text)}`}</td>", n = js.split(a).length - 1;
  if (n < 1) throw new Error("no-next: leads table cell not found"); js = js.split(a).join("<td>${nxCell(l)}</td>"); }
{ const a = "<th>הצעד הבא</th>", n = js.split(a).length - 1; if (n < 1) throw new Error("no-next: leads table head not found"); js = js.split(a).join("<th>משימה הבאה</th>"); }
js = once(js, "${!l.done&&l.next.d<=0&&st.id!=='won'?`<div class=\"t-meta\"><span class=\"chip ${l.next.d<0?'late':'warm'}\">${dayTxt(l.next.d)}</span>${esc(l.next.text)}</div>`:''}", "${st.id!=='won'?nxMeta(l):''}", "no-next: pipeline card");
{ const a = "today=L.filter(l=>!l.done&&l.next.d<=0).sort((a,b)=>a.next.d-b.next.d).slice(0,5)", n = js.split(a).length - 1;
  if (n < 1) throw new Error("no-next: today list not found"); js = js.split(a).join("today=L.filter(l=>{const t=nxT(l);return t&&tkD(t)<=0}).sort((a,b)=>tkD(nxT(a))-tkD(nxT(b))).slice(0,5)"); }
{ const a = "leadLi(l,`<span class=\"chip ${l.next.d<0?'late':'warm'}\">${dayTxt(l.next.d)}</span>`,l.next.text)", n = js.split(a).length - 1;
  if (n < 1) throw new Error("no-next: today item not found"); js = js.split(a).join("leadLi(l,`<span class=\"chip ${tkLate(nxT(l))?'late':'warm'}\">${tkWhen(nxT(l))}</span>`,nxT(l).text)"); }
js = once(js, "tasks:L.filter(l=>!l.done&&l.next.d<=0).length,", "tasks:myLeads().reduce((a,l)=>a+(l.tasks||[]).filter(t=>t&&!t.done&&tkD(t)<=0).length,0),", "no-next: nav badge counts open tasks for today/late");
js = once(js, "`• הצעד הבא: ${l.next&&l.next.text?l.next.text:'לחזור אליו תוך יומיים'}`", "`• הצעד הבא: ${nxT(l)?nxT(l).text:'לחזור אליו תוך יומיים'}`", "no-next: call summary");
// Orel 2026-11-23: manager home tiles in the order לידים, פגישות, כניסות לליווי, סגירות, each opens its records (home-dd.js).
// Both home screens: the old tiles stay as they were for anyone without the company numbers (HR null).
js += "\n" + readFileSync("live/home-dd.js", "utf8");
js = once(js, "${newToday} לידים חדשים, ${meetToday} פגישות", "${newToday} לידים חדשים, ${MT.n} פגישות", "home: greeting uses the tile's meetings");
head = once(head, ".big5{grid-template-columns:repeat(5,minmax(0,1fr))}", ".b4.on{outline:2px solid #0e7490;outline-offset:2px}.b4 .b4-who+.b4-who{margin-top:2px}#hdDD{margin-top:16px}.big5{grid-template-columns:repeat(5,minmax(0,1fr))}", "home tiles: open tile css");
{ const A = '<button type="button" class="b4" data-go="leads"><b>${newToday}</b>', Z = '${cdAgrTile(HR)}', END = '\n  </div>';
  let n = 0, from = 0;
  for (;;) { const i = js.indexOf(A, from); if (i < 0) break; const j = js.indexOf(Z, i); if (j < 0 || j - i > 1500) throw new Error('home tiles: end not found');
    const block = js.slice(i, j), rep = '${HR?hdTiles(HR,MT):`' + block + '`}';
    js = js.slice(0, i) + rep + js.slice(j + Z.length);
    const k = js.indexOf(END, i + rep.length); if (k < 0 || k - (i + rep.length) > 600) throw new Error('home tiles: close not found');
    js = js.slice(0, k + END.length) + "${HR?hdList():''}" + js.slice(k + END.length); from = k; n++; }
  if (n !== 2) throw new Error('home tiles: matched ' + n + ' times'); }
// Orel 2026-11-22: "צפייה כמו עובד": a manager sees the whole system as a team member sees it, read only (view-as.js; writes refused in live.js)
js += "\n" + readFileSync("live/view-as.js", "utf8");
// Orel 2026-11-24: search anything -> client card, in the top bar and on the home screen (gsearch.js, server notes search 0092)
js += "\n" + readFileSync("live/gsearch.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/gsearch.css", "utf8")}</style>\n<div class="sea"`, "gsearch css");
head = once(head, '<input id="q" placeholder="חיפוש ליד, טלפון או מטרה..." autocomplete="off">', '<input id="q" type="search" dir="rtl" enterkeyhint="search" spellcheck="false" placeholder="חיפוש לקוח: שם, טלפון, מייל, מזהה..." autocomplete="off">', "gsearch: top placeholder");
js = once(js, "$('#q').addEventListener('input',e=>{leadFilter={stage:'all',source:'all',q:e.target.value};if(ME.role==='coord'){location.hash='leads';return}if(cur()!=='leads')location.hash='leads';else rerender()});", "gsBind($('#q'));", "gsearch: top bar");
js = once(js, "(!q||[l.name,l.phone,l.goal,rep(l.rep).name,srcN(l)].join(' ').includes(q))", "(!q||gsHit(l,q)||[l.name,l.phone,l.goal,rep(l.rep).name,srcN(l)].join(' ').includes(q))", "gsearch: clients list filter");
js = once(js, "bindView(c);countUp();bellDot();", "bindView(c);gsHome(c);countUp();bellDot();", "gsearch: home box");
// Orel 2026-11-30: Fireberry files of Snir's clients in the client card, סקירה > notes card, download only (fb-files.js, 0171, fn fb-files)
js += "\n" + readFileSync("live/fb-files.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/fb-files.css", "utf8")}</style>\n<div class="sea"`, "fb files css");
js = once(js, "${cnHist(l)}</div>`;", "${cnHist(l)}${typeof fbfBox==='function'?fbfBox(l):''}</div>`;", "fb files: in the notes card");
// Orel 2026-11-30: upload files to the client in סקירה, two ways (file picker + drag-and-drop), right under the Fireberry files (lead-files.js, 0174)
js += "\n" + readFileSync("live/lead-files.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/lead-files.css", "utf8")}</style>\n<div class="sea"`, "client files upload css");
js = once(js, "${typeof fbfBox==='function'?fbfBox(l):''}</div>`;", "${typeof fbfBox==='function'?fbfBox(l):''}${typeof dphBox==='function'?dphBox({lead:l.id}):''}</div>`;", "client files upload: in the notes card");
// Orel 2026-11-24: meeting recording with the client's consent -> transcript -> AI summary note + Or's daily digest (meet-rec.js, 0094, fn meet-ai)
js += "\n" + readFileSync("live/meet-rec.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/meet-rec.css", "utf8")}</style>\n<div class="sea"`, "meet rec css");
js = once(js, "rsBell(pop);dealBox(pop);", "rsBell(pop);dealBox(pop);mrDigBox(pop);", "meet rec: digest in the bell");
// Orel 2026-11-27 (agent 1): pre-meeting brief for Mor / Snir, button in the client card header (meet-brief.js, 0148, fn meet-brief). Starts OFF.
js += "\n" + readFileSync("live/meet-brief.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/meet-brief.css", "utf8")}</style>\n<div class="sea"`, "meet brief css");
// Orel 2026-11-28 + 2026-12-01: realistic tour baked in Blender for every apartment type (pj-bake.js, files in Storage pj-tours, 0196):
// a "סיור ריאליסטי" button in the 3D tour of every baked type, full-screen viewer with wall colour and counter pickers.
js += "\n" + readFileSync("live/pj-bake.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/pj-bake.css", "utf8")}</style>\n<div class="sea"`, "pj bake css");
js = once(js, "onReal:rs.length?()=>{pjViewMode='real';pjMountTour(host,p,f,u,o)}:null});host._tour=tr;", "onReal:rs.length?()=>{pjViewMode='real';pjMountTour(host,p,f,u,o)}:null});host._tour=tr;try{pjbMount(host,p,t,o)}catch(_){}", "pj bake: button in the tour");
// "דשבורד מארק" + "נכסים יד 2" + "לקוחות ומאצ׳ים" (Orel 2026-11-24: Mark and Snir on one board; y2.js, 0100, fn y2-ai).
// Mark is a new app role 'field' (persona 'mark'): his own menu, no access to the leads table, an abbreviated client file only.
js = once(js, " {id:'tohar',user:'tohar',name:'טוהר סעדיה',role:'manager',c:'#e8c39e',office:1},\n", " {id:'tohar',user:'tohar',name:'טוהר סעדיה',role:'manager',c:'#e8c39e',office:1},\n {id:'mark',user:'mark',name:'מארק',role:'field',c:'#e58f6b'},\n", "users: mark");
js = once(js, "const RL={seller:'מוכר',coord:'מתאם',manager:'מנהל'};", "const RL={seller:'מוכר',coord:'מתאם',manager:'מנהל',field:'שטח'};", "roles: field label");
js = once(js, "const ROLE={manager:'מנהל מערך מכירות',seller:'איש/אשת מכירות',coord:'מתאם/ת פגישות'};", "const ROLE={manager:'מנהל מערך מכירות',seller:'איש/אשת מכירות',coord:'מתאם/ת פגישות',field:'איתור עסקאות יד 2 וסיורים'};", "roles: field title");
js = once(js, "const VIEWS={\n manager:[", "const VIEWS={\n field:[{id:'y2dash',name:'הדשבורד שלי',ic:'home',grp:'ראשי'},{id:'cal',name:'יומן',ic:'cal',grp:'ראשי'},{id:'y2props',name:'נכסים יד 2',ic:'building',grp:'ראשי'},{id:'y2clients',name:'לקוחות ומאצ׳ים',ic:'users',grp:'ראשי'}],\n manager:[", "views: field");
js = once(js, "const BNAV={", "const BNAV={field:['y2dash','y2props','y2clients','cal'],", "bottom nav: field");
js = once(js, "const R={", "const R={y2dash:vY2Dash,y2props:vY2Props,y2clients:vY2Clients,", "y2: routes");
js += "\n" + readFileSync("live/y2.js", "utf8");
// Orel 2026-11-25 ("שיהיה אצלו הכל מהכל"): field mode, Snir's CMA checklist, pinui-binui Excel, tours + tasks in the calendar, task alerts (y2-field.js, 0125).
js += "\n" + readFileSync("live/y2-field.js", "utf8");
// Orel 2026-12-02: the required property spec for Mark (general + פינוי בינוי + דירה מחולקת), slots for videos / tabu / contract (y2-spec.js, 0199).
js += "\n" + readFileSync("live/y2-spec.js", "utf8");
// Orel 2026-12-02 round 2: missing filter + counter, auto yield, pinui-binui 30-day reminder, AI tabu reader, client property page (y2-plus.js, 0200).
js += "\n" + readFileSync("live/y2-plus.js", "utf8");
// Orel 2026-11-30: Nona (bookkeeping) gets an account that is ONLY for collecting money: app role 'collect' (persona 'nona', 0162),
// one screen "יתרות לגבייה" (collect.js). No leads, no client cards, no search, no sales screens. Managers see the screen too.
js = once(js, " {id:'mark',user:'mark',name:'מארק',role:'field',c:'#e58f6b'},\n", " {id:'mark',user:'mark',name:'מארק',role:'field',c:'#e58f6b'},\n {id:'nona',user:'nona',name:'נונה',role:'collect',c:'#ef7a5a'},\n", "users: nona");
js = once(js, "const RL={seller:'מוכר',coord:'מתאם',manager:'מנהל',field:'שטח'};", "const RL={seller:'מוכר',coord:'מתאם',manager:'מנהל',field:'שטח',collect:'גבייה'};", "roles: collect label");
js = once(js, "field:'איתור עסקאות יד 2 וסיורים'};", "field:'איתור עסקאות יד 2 וסיורים',collect:'גבייה והנהלת חשבונות'};", "roles: collect title");
js = once(js, "const VIEWS={\n field:[", "const VIEWS={\n collect:[{id:'collect',name:'יתרות לגבייה',ic:'coin',grp:'ראשי'}],\n field:[", "views: collect");
js = once(js, "{id:'import',name:'ייבוא מ-Fireberry',ic:'upload',grp:'עוד'},", "{id:'collect',name:'יתרות לגבייה',ic:'coin',grp:'עוד'},{id:'import',name:'ייבוא מ-Fireberry',ic:'upload',grp:'עוד'},", "views: collect for managers");
js = once(js, "const BNAV={field:", "const BNAV={collect:['collect'],field:", "bottom nav: collect");
js = once(js, "const R={y2dash:vY2Dash,", "const R={collect:vCollect,y2dash:vY2Dash,", "collect: route");
// Orel 2026-12-02: "תפתח לשון דשבורד אחד לאחד כמו של מארק שיהיה לו רק את זה": Shon gets Mark's exact y2 board and nothing else.
// New persona 'shon', role 'field' (0204); his login moves off the coordinator persona 'omer'.
js = once(js, " {id:'nona',user:'nona',name:'נונה',role:'collect',c:'#ef7a5a'},\n", " {id:'nona',user:'nona',name:'נונה',role:'collect',c:'#ef7a5a'},\n {id:'shon',user:'shon',name:'שון',role:'field',c:'#7fb3e0'},\n", "users: shon (field)");
js += "\n" + readFileSync("live/collect.js", "utf8");
js += "\n" + readFileSync("live/dev-collect.js", "utf8");   // 0187 גבייה מקבלן (Orel 1/12)
// Orel 2026-12-01: "מוצרים בעסקה" always on every client card, for everyone (was only proposal / won / signed, so e.g. שחף וונונו
// had none and nobody knew what to collect)
js = once(js, "function prodCard(l){if(!(['proposal','won'].includes(l.stage)||isSigned(l)))return '';", "function prodCard(l){", "prodCard: always");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/collect.css", "utf8")}</style>\n<div class="sea"`, "collect css");
// Orel 2026-11-30: שעון נוכחות. Tamara + Mor: header button "תחילת עבודה / סיום עבודה"; "שעות עבודה" (#hours) for Orel/Or
// (corrections) and Nona (read only, + month-end summary in the bell). Hours only, no pay. wk-clock.js, 0170.
js = once(js, "{id:'collect',name:'יתרות לגבייה',ic:'coin',grp:'עוד'},", "{id:'collect',name:'יתרות לגבייה',ic:'coin',grp:'עוד'},{id:'hours',name:'שעות עבודה',ic:'clock',grp:'עוד'},", "views: hours for managers");
js = once(js, "collect:[{id:'collect',name:'יתרות לגבייה',ic:'coin',grp:'ראשי'}],", "collect:[{id:'collect',name:'יתרות לגבייה',ic:'coin',grp:'ראשי'},{id:'hours',name:'שעות עבודה',ic:'clock',grp:'ראשי'}],", "views: hours for nona");
js = once(js, "const BNAV={collect:['collect'],", "const BNAV={collect:['collect','hours'],", "bottom nav: hours for nona");
js = once(js, "const R={collect:vCollect,", "const R={hours:vHours,collect:vCollect,", "hours: route");
js += "\n" + readFileSync("live/wk-clock.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/wk.css", "utf8")}</style>\n<div class="sea"`, "work clock css");
js = once(js, "out.push(...F)}}out.push(...tkEvents());return out}", "out.push(...F)}}out.push(...tkEvents());if(typeof y2Events==='function')out.push(...y2Events());return out}", "cal: y2 tours + tasks");
js = once(js, "if(typeof y2Events==='function')out.push(...y2Events());return out}", "if(typeof y2Events==='function')out.push(...y2Events());out.push(...imtEvents());return out}", "team meet: events");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/y2.css", "utf8")}</style>\n<div class="sea"`, "y2 css");
// Orel 2026-11-25 ("תפסיק לפתוח משימות לבד לאנשים תן להם הם שיעשו את זה" / "כל האוטומטיות" / "ושהם יוכלו לעשות משימה אחד לשני"):
// nothing adds a task by itself any more, and a task can be for someone else on the team (task-who.js; server 0110).
js += "\n" + readFileSync("live/task-who.js", "utf8");
js = once(js, "l.tasks.push({id:newId(),text:'ניסיון חוזר: אין מענה',type:'call',d:1,done:false});return 'נפתחה משימת ניסיון חוזר. הרצף האוטומטי כבר רץ'}", "return 'הסטטוס עודכן. צריך לחזור אליו? פתחו משימה בכרטיס'}", "no auto task: no answer");
js = once(js, "if(s==='callback'){l.tasks=l.tasks||[];l.tasks.push({id:newId(),text:'לחזור ללקוח כפי שביקש',type:'call',d:1,done:false});return 'נפתחה משימה לחזור מחר'}", "if(s==='callback'){return 'הסטטוס עודכן. פתחו משימה עם המועד שהלקוח ביקש'}", "no auto task: callback");
js = once(js, "if(s==='notnow'){l.tasks=l.tasks||[];l.tasks.push({id:newId(),text:'לבדוק שוב אם הזמן מתאים',type:'wa',d:30,done:false});return 'תזכורת נקבעה לעוד 30 יום'}", "if(s==='notnow'){return 'הסטטוס עודכן. רוצים תזכורת? פתחו משימה בכרטיס'}", "no auto task: not now");
js = once(js, "if(s.ch==='task'){const d=s.w<0?Math.max(0,(l.meet?Math.round((new Date(l.meet.date)-TODAY)/864e5):1)-1):Math.ceil(s.w/1440);l.tasks.push({id:newId(),text:x,type:'call',d,done:false,flow:f.id});n++;return}", "if(s.ch==='task'){return}", "no auto task: automation steps");
js = once(js, "if(ch==='task'){l.tasks.push({id:newId(),text:x,type:'call',d:0,done:false,flow:'trk'})}else l.notes.push(", "if(ch==='task'){}else l.notes.push(", "no auto task: client journey steps");
js = once(js, "toast('המסלול נפתח והאחראי קיבל משימה')", "toast('המסלול נפתח')", "no auto task: journey toast");
js = once(js, "l.tasks=l.tasks||[];l.tasks.push({id:newId(),text:'לעבור על התוכנית העסקית לפני הפגישה',type:'meeting',d:0,done:false});", "", "no auto task: questionnaire");
js = once(js, "l.tasks=l.tasks||[];l.tasks.push({id:newId(),text:'תמרה: שיחה חוזרת לליד ישן',type:'call',d:0,done:false})", "", "no auto task: old leads to Tamara");
js = once(js, "toast(`${n} לידים עברו לתמרה עם משימת שיחה`)", "toast(`${n} לידים עברו לתמרה`)", "no auto task: old leads toast");
js = once(js, "l.tasks.push({id:newId(),text:`לתאם מחדש פגישה עם ${l.name}`,type:'call',d:0,done:false});notify([l.coord||'shiran',l.rep],`${l.name} ביקש/ה לשנות פגישה. נוספה משימה לתאם מחדש`", "notify([l.coord||'shiran',l.rep],`${l.name} ביקש/ה לשנות פגישה. כדאי לתאם מחדש`", "no auto task: confirmation no");
js = once(js, "'אין תשובה לאישור הגעה 3 שעות לפני. נפתחה משימה לתמרה להתקשר'", "'אין תשובה לאישור הגעה 3 שעות לפני. כדאי להתקשר'", "no auto task: confirmation none note");
js = once(js, "l.tasks.push({id:newId(),text:`להתקשר ל${l.name} לאשר הגעה`,type:'call',d:0,done:false});", "", "no auto task: confirmation none");
// "למי": the add-task form, the task's owner in the lists, the badge
js = once(js, "${tkPicker(l.id)}", "${tkPicker(l.id)}${tkWhoPicker(l.id)}", "task who: picker");
js = once(js, "l.tasks.push({id:newId(),text:tx,type:$('#nt-type-'+id).value,...tkw,done:false});", "const tkx=tkWhoList(id);if(!tkx)return;const tkg=tkx.length>1?'g'+newId():'';tkx.forEach(w=>l.tasks.push({id:newId(),text:tx,type:$('#nt-type-'+id).value,...tkw,who:w,...(tkg?{grp:tkg}:{}),done:false}));tkDraftClear(id);", "task who: saved (one copy per person, Orel 2026-11-26)");
js = once(js, "l.notes.push({t:'עכשיו',x:'נוספה משימה: '+tx});", "l.notes.push({t:'עכשיו',x:'נוספה משימה'+(tkx.length>1||!tkMe().includes(tkx[0])?' ל'+tkWhoNames(tkx).replace('לי','אני'):'')+': '+tx});", "task who: note");
js = once(js, "(l.tasks||[]).forEach(t=>out.push({l,main:false,id:t.id,text:t.text,type:t.type,d:tkD(t),t:tkT(t),at:t.at,done:t.done}))", "(l.tasks||[]).forEach(t=>tkShow(l,t)&&out.push({l,main:false,id:t.id,text:t.text,type:t.type,d:tkD(t),t:tkT(t),at:t.at,who:t.who,by:t.by,done:t.done}))", "task who: tasks list");
js = once(js, "const items=allTasks(myLeads());", "const items=allTasks(tkLeads());", "task who: my tasks + tasks given to me");
js = once(js, "<div class=\"t-txt\">${esc(x.text)}${x.at?", "<div class=\"t-txt\">${esc(x.text)}${tkWhoTxt(x)?` <span class=\"chip tk-h\">${tkWhoTxt(x).slice(3)}</span>`:''}${x.at?", "task who: tasks screen chip");
js = once(js, "<span class=\"${tkLate(t)?'tk-late':''}\">${tkWhen(t)}</span>${t.main?' · פעולה הבאה':''}", "<span class=\"${tkLate(t)?'tk-late':''}\">${tkWhen(t)}</span>${tkWhoTxt(t)}${t.main?' · פעולה הבאה':''}", "task who: client card");
js = once(js, "tasks:myLeads().reduce((a,l)=>a+(l.tasks||[]).filter(t=>t&&!t.done&&tkD(t)<=0).length,0),", "tasks:tkLeads().reduce((a,l)=>a+(l.tasks||[]).filter(t=>t&&!t.done&&tkD(t)<=0&&tkShow(l,t)).length,0),", "task who: nav badge");
// Orel 2026-11-26 ("תמרה אומרת שלא עובד"): the quick card (drawer, opened from task lists / home) gets "שינוי מנהל לקוח" too
js = once(js, "    ${quickBar(l)}\n    <div class=\"kv\">", "    ${quickBar(l)}\n    ${typeof laLeadBtn==='function'?laLeadBtn(l,'btn sm glass dr-la'):''}\n    <div class=\"kv\">", "owner change: quick card button");
// Orel 2026-11-26 ("המשימות לא עוברות לשבוע הבא - של תמרה"): an existing task's date can be changed (task-move.js)
js += "\n" + readFileSync("live/task-move.js", "utf8");
js = once(js, "<span class=\"${tkLate(t)?'tk-late':''}\">${tkWhen(t)}</span>${tkWhoTxt(t)}", "${tkMvChip(l.id,t,tkLate(t)?'tk-late':'')}${tkOwnTxt(l,t)}", "task move: client card (Orel 2026-12-01: always whose)");
js = once(js, "${x.at?` <span class=\"chip tk-h ${tkLate(x)?'late':''}\">${tkWhen(x)}</span>`:''}", "${x.main?'':' '+tkMvChip(x.l.id,x,'chip tk-h'+(tkLate(x)?' late':''))}", "task move: tasks screen");
head = once(head, '<div class="sea"', `<style>.tk-mv{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}.chip.tk-mv{padding:2px 8px;background:var(--glass,rgba(0,0,0,.05))}.tk-mvf{display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px}.tk-mvf .sel{width:auto;min-width:0;padding:4px 8px}</style>\n<div class="sea"`, "task move css");
head = once(head, ".add-task{grid-template-columns:96px minmax(128px,1fr) 104px auto}", ".add-task{grid-template-columns:96px minmax(128px,1fr) 104px 110px auto}.tk-who{position:relative}.tk-who>summary{list-style:none;cursor:pointer;display:flex;align-items:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tk-who>summary::-webkit-details-marker{display:none}.tk-who-l{position:absolute;z-index:30;inset-inline-start:0;top:calc(100% + 4px);background:var(--card-strong);color:var(--ink);border:1px solid var(--card-line);border-radius:10px;padding:6px 10px;display:grid;gap:4px;min-width:130px;box-shadow:0 6px 20px rgba(0,0,0,.12)}.tk-who-l label{display:flex;gap:6px;align-items:center;font-size:13px;cursor:pointer}html[data-ui-theme=night] .tk-who-l{background:#14282e;color:#e6f0f2;border-color:rgba(255,255,255,.12)}", "task who: form grid + multi pick");
// ההתראות שלי (Orel 2026-11-26; 0138): every person turns each notification kind on/off; box in the bell opens the list
js += "\n" + readFileSync("live/notif.js", "utf8");
js = once(js, "rsBell(pop);dealBox(pop);mrDigBox(pop);", "rsBell(pop);dealBox(pop);mrDigBox(pop);nfBox(pop);", "notif center: bell");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/notif.css", "utf8")}</style>\n<div class="sea"`, "notif center css");
// התאמת תצוגה (Orel 2026-11-29): every user hides / moves sections, tiles and board columns of their own screens (ly.js, user_ui.layout 0154)
js += "\n" + readFileSync("live/ly.js", "utf8");
js = once(js, "bindView(c);gsHome(c);countUp();", "bindView(c);gsHome(c);lyApply(c);countUp();", "layout: apply after render");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/ly.css", "utf8")}</style>\n<div class="sea"`, "layout css");
// Orel 2026-11-29 ("כולם רואים את כולם"): any team member finds and opens any client card read only; lists stay "mine" (see-all.js, 0157)
js += "\n" + readFileSync("live/see-all.js", "utf8");
head = once(head, '<div class="sea"', `<style>${readFileSync("live/see-all.css", "utf8")}</style>\n<div class="sea"`, "see-all css");
js = once(js, "(isMgr()||myLeads().some(l=>l.id===clientId()))", "(isMgr()||myLeads().some(l=>l.id===clientId())||S.leads.some(l=>l._ext&&l.id===clientId()))", "see-all: open a borrowed card");
js = once(js, "bindView(c);gsHome(c);lyApply(c);", "bindView(c);gsHome(c);lyApply(c);saMark();", "see-all: banner after render");
// 0193 (Orel 1/12 "שתמרה מתאמת למישהו פגישה תן לו גישה לכרטיס"): a client whose meeting was set with me (data.mw, kept by the
// server) is one of mine: in my lists, search and card (opens and saves normally; RLS allows it)
js = once(js, "if(ME.role==='coord')return S.leads.filter(l=>l.coord===ME.id);\n  return S.leads.filter(l=>l.rep===ME.id);",
  "const mwM=l=>Array.isArray(l.mw)&&l.mw.includes(ME.id);\n  if(ME.role==='coord')return S.leads.filter(l=>l.coord===ME.id||mwM(l));\n  return S.leads.filter(l=>l.rep===ME.id||mwM(l));", "meet-with: my leads");
// Orel 2026-11-29: month/day counters switch at midnight Israel time even when the screen stays open (day-roll.js)
js += "\n" + readFileSync("live/day-roll.js", "utf8");
// 2026-11-23: two appended files must never define the same top-level function: the later one silently wins
// (mgr-del.js's mdLoad replaced my-dash.js's, so every personal dashboard stayed on "טוען את הנתונים שלך…")
{ const seen = new Map();
  for (const f of readdirSync("live").filter((x) => x.endsWith(".js"))) {
    for (const n of new Set([...readFileSync("live/" + f, "utf8").matchAll(/^(?:async )?function ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]))) {
      if (seen.has(n)) throw new Error(`function ${n} defined in both live/${seen.get(n)} and live/${f}`);
      seen.set(n, f); } } }
const demo = `window.__demoMain=(__LIVE)=>{\n${js}\n};`.replace(/<\/script/gi, "<\\/script");

// ---------------------------------------------------------------- adapter bundle
const raw = { name: "raw", setup(b) {
  b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: new URL("../node_modules/" + a.path.replace(/\?raw$/, ""), import.meta.url).pathname, namespace: "raw" }));
  b.onLoad({ filter: /.*/, namespace: "raw" }, (a) => ({ contents: readFileSync(a.path, "utf8"), loader: "text" }));
} };
const r = await build({ entryPoints: ["live/live.js"], bundle: true, minify: !process.env.NOMIN, format: "iife", target: "es2020", write: false, legalComments: "none", plugins: [raw] });
const adapter = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const libs = [nm("three/build/three.min.js"), nm("three/examples/js/loaders/GLTFLoader.js"), nm("pdfjs-dist/build/pdf.min.js"), nm("xlsx/dist/xlsx.full.min.js")].map((s) => s.replace(/<\/script/gi, "<\\/script"));
const scripts = [...libs, demo, adapter];
const sha = (s) => "'sha256-" + createHash("sha256").update(s).digest("base64") + "'";
const csp = [
  "default-src 'none'",
  `script-src ${scripts.map(sha).join(" ")}`,
  "style-src 'unsafe-inline'",          // the demo builds its screens with style="" attributes; scripts stay strict
  "font-src data:",
  "img-src data: blob:",
  "media-src blob:",
  "worker-src blob: 'self'",            // 'self' = /sw.js (phone push, 0039)
  "manifest-src 'self'",
  `connect-src ${SUPA} ${SUPA.replace("https", "wss")} 'self' data: blob:`,   // 'self' = /version.json (app-ver.js)
  "base-uri 'none'", "form-action 'none'", "object-src 'none'", "frame-src 'none'",
].join("; ");

head = once(head, '<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="referrer" content="no-referrer">\n<meta name="robots" content="noindex,nofollow">`, "csp");
// build id: changes whenever anything in the page changes; app-ver.js compares it with /version.json
const BUILD_V = createHash("sha1").update(head + scripts.join("")).digest("hex").slice(0, 12);
head = once(head, '<meta name="referrer" content="no-referrer">', `<meta name="referrer" content="no-referrer">\n<meta name="myside-build" content="${BUILD_V}">`, "build id meta");
const html = head + scripts.map((s) => `<script>${s}</script>\n`).join("") + "</body></html>";
mkdirSync("dist", { recursive: true });
writeFileSync("dist/MySide-Live.html", html);
mkdirSync("site", { recursive: true });
writeFileSync("site/index.html", html); // hosted copy (Cloudflare Pages serves web/site)
writeFileSync("site/version.json", JSON.stringify({ v: BUILD_V }) + "\n");   // upload together with index.html
console.log("dist/MySide-Live.html", (html.length / 1024 / 1024).toFixed(2) + " MB");
