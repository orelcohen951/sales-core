/* ---- live: לוח ספקים (Orel 2026-11-17: "the most organized it can be") ----
   Which client is at which supplier, since when, in what stage, who is the client's seller, and the whole history of each hand-over.
   Kept in our own tables (Fireberry has no reliable field for it): sup_board / sup_assign / sup_set / sup_save_supplier / sup_clients (0027).
   Managers and Snir change it; a seller sees their own clients read-only. Every parked client counts under Snir (Orel's rule). */
var SUP={data:null,loading:false,err:'',add:null,edit:null,dir:false,newSup:null,found:null,showClosed:false};
var SUP_KIND=[['lawyer','עורכי דין'],['mortgage','משכנתאות'],['mortgage_complex','משכנתאות מורכבות'],['property','ניהול נכס'],['insurance','ביטוח משכנתא'],['other','אחר']];
// Orel 2026-11-25: an accountant is not part of our service at all: accountant suppliers and their hand-overs are never shown
var SUP_OUT=['accountant'];
function supClean(d){if(!d||!d.suppliers)return d;const out=new Set(d.suppliers.filter(s=>SUP_OUT.includes(s.kind)).map(s=>s.id));return Object.assign({},d,{suppliers:d.suppliers.filter(s=>!out.has(s.id)),rows:(d.rows||[]).filter(r=>!out.has(r.sup))})}
var SUP_STAGE=[['sent','נשלח לספק','warm'],['working','בטיפול אצל הספק',''],['wait_client','ממתין ללקוח','warm'],['wait_us','ממתין לנו','late'],['done','הסתיים','ok'],['cancelled','בוטל','']];
// days at the supplier: up to 14 fine, 15-30 orange, over 30 red (a working assumption, shown on the screen; Orel can change it)
var SUP_WARN=14,SUP_LATE=30;
function supKind(k){return (SUP_KIND.find(x=>x[0]===k)||[k,k])[1]}
function supStage(s){return SUP_STAGE.find(x=>x[0]===s)||[s,s,'']}
function supDays(t){return t?Math.max(0,Math.floor((Date.now()-Date.parse(t))/864e5)):null}
function supTone(d){return d==null?'':d>SUP_LATE?'late':d>SUP_WARN?'warm':'ok'}
function supName(id){const s=SUP.data&&SUP.data.suppliers.find(x=>x.id===id);return s?s.name:'—'}
function supKindOf(id){const s=SUP.data&&SUP.data.suppliers.find(x=>x.id===id);return s?s.kind:'other'}
function supProc(v){return v?(kPick('process',v)||({1:'התחלת תהליך - ממתין לתכנית כלכלית',3:'בתהליך - ממתין לסיור',4:'בתהליך - ממתין למאצ׳',5:'בתהליך - טיוטת חוזה',6:'בתהליך - סגר עסקה ממתין למפתח',7:'קיבל מפתח',8:'ירד מליווי',9:'Stand By',10:'מועדפים',11:'עסקה ספציפית'})[v]||'סטטוס '+esc(v)):'אין סטטוס תהליך'}
function supLoad(){if(SUP.loading)return;SUP.loading=true;SUP.err='';
  __LIVE.supBoard().then(d=>{SUP.data=supClean(d)},e=>{SUP.err=String(e&&e.message||e)}).finally(()=>{SUP.loading=false;if(['suppliers','mydash','leads','newleads','client'].includes(cur()))render()})}
function supErr(e){const m=String(e&&e.message||e);toast(m.includes('already open')?'הלקוח כבר פתוח אצל הספק הזה':m.includes('date')?'תאריך לא תקין':m.includes('forbidden')?'אין הרשאה לשנות את לוח הספקים':'השמירה נכשלה: '+m)}
function supCard(r){const st=supStage(r.stage),d=supDays(r.sent),sd=supDays(r.stageAt),late=r.due&&r.due<TODAY_ISO&&!r.closed;
  const ed=SUP.edit===r.id;
  return `<div class="sup-card ${r.closed?'sup-closed':''}">
    <div class="sup-h">${kLead(r.lead,r.name)}<span class="k-n ${r.closed?'':supTone(d)}" title="ימים אצל הספק">${d==null?'—':d}</span></div>
    <div class="sup-l"><b>${esc(supName(r.sup))}</b> · <span class="chip ${st[2]}">${st[1]}</span>${sd!=null&&r.stage!=='sent'&&!r.closed?` <small>${sd} ימים בשלב</small>`:''}</div>
    <div class="sup-l"><small>נשלח ${kDate(r.sent)} · איש מכירות: ${kWho(r.rep)} · ${supProc(r.process)}</small></div>
    ${r.due?`<div class="sup-l"><small class="${late?'sup-due-late':''}">הספק התחייב עד ${esc(r.due.split('-').reverse().join('.'))}${late?' · עבר!':''}</small></div>`:''}
    ${r.note?`<div class="sup-l sup-note">${esc(r.note)}</div>`:''}
    ${r.log&&r.log.length>1?`<details class="sup-log"><summary>היסטוריה (${r.log.length})</summary>${r.log.slice().reverse().map(g=>`<div><small>${kWhen(g[0])}</small> ${g[1]?esc(supStage(g[1])[1])+' ← ':''}<b>${esc(supStage(g[2])[1])}</b>${g[3]?' · '+esc(g[3]):''}${g[4]?` <small>(${esc(g[4])})</small>`:''}</div>`).join('')}</details>`:''}
    ${SUP.data.edit?(ed?`<div class="sup-form"><label>שלב <select data-sup-f="stage">${SUP_STAGE.map(s=>`<option value="${s[0]}" ${s[0]===r.stage?'selected':''}>${s[1]}</option>`).join('')}</select></label>
       <label>הספק התחייב עד <input type="date" data-sup-f="due" value="${esc(r.due||'')}"></label><label>הערה <input type="text" maxlength="500" data-sup-f="note" value="${esc(r.note||'')}"></label>
       <div class="sup-acts"><button type="button" class="btn primary" data-sup="save" data-id="${r.id}">שמירה</button><button type="button" class="btn" data-sup="cancel">ביטול</button></div></div>`
      :`<button type="button" class="linkbtn" data-sup="edit" data-id="${r.id}">עדכון שלב / הערה</button>`):''}
  </div>`}
function supAddForm(){const A=SUP.add,S2=SUP.data.suppliers.filter(s=>s.active);
  return `<div class="card sup-add"><h3>שיוך לקוח לספק</h3>
    <label>לקוח <input type="text" maxlength="60" data-sup-q placeholder="שם הלקוח (רק לקוחות עם סטטוס תהליך או שחתמו)" value="${esc(A.q||'')}"></label>
    ${A.lead?`<div class="sup-l">נבחר: <b>${esc(A.leadName||'')}</b> <button type="button" class="linkbtn" data-sup="unpick">החלפה</button></div>`:
      (SUP.found?`<div class="sup-found">${SUP.found.length?SUP.found.map(c=>`<button type="button" class="chip" data-sup="pick" data-id="${esc(c.id)}" data-n="${esc(c.name)}">${esc(c.name||'ללא שם')} · ${supProc(c.process)}</button>`).join(''):'<small>לא נמצאו לקוחות</small>'}</div>`:'')}
    <label>ספק <select data-sup-a="sup"><option value="">בחרו ספק…</option>${SUP_KIND.map(k=>{const L=S2.filter(s=>s.kind===k[0]);return L.length?`<optgroup label="${k[1]}">${L.map(s=>`<option value="${s.id}" ${A.sup===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</optgroup>`:''}).join('')}</select></label>
    <label>נשלח לספק בתאריך <input type="date" data-sup-a="sent" max="${TODAY_ISO}" value="${esc(A.sent||TODAY_ISO)}"></label>
    <label>הספק התחייב עד (לא חובה) <input type="date" data-sup-a="due" value="${esc(A.due||'')}"></label>
    <label>הערה <input type="text" maxlength="500" data-sup-a="note" value="${esc(A.note||'')}"></label>
    <div class="sup-acts"><button type="button" class="btn primary" data-sup="assign">שיוך</button><button type="button" class="btn" data-sup="addclose">ביטול</button></div></div>`}
function supDir(){const D=SUP.data,N=SUP.newSup;
  return `<details class="card sup-dir" ${SUP.dir?'open':''}><summary data-sup="dir"><b>ספר ספקים</b> <small>(${D.suppliers.filter(s=>s.active).length} פעילים)</small></summary>
    ${SUP_KIND.map(k=>{const L=D.suppliers.filter(s=>s.kind===k[0]);return L.length?`<div class="sup-dk"><b>${k[1]}</b>${L.map(s=>`<div class="sup-ds ${s.active?'':'sup-closed'}">${esc(s.name)}${s.contact?` <small>· ${esc(s.contact)}</small>`:''}${s.note?` <small>· ${esc(s.note)}</small>`:''}${D.edit?` <button type="button" class="linkbtn" data-sup="toggle" data-id="${s.id}">${s.active?'השבתה':'הפעלה'}</button>`:''}</div>`).join('')}</div>`:''}).join('')}
    ${D.edit?(N?`<div class="sup-form"><label>סוג <select data-sup-n="kind">${SUP_KIND.map(k=>`<option value="${k[0]}" ${N.kind===k[0]?'selected':''}>${k[1]}</option>`).join('')}</select></label>
      <label>שם <input type="text" maxlength="80" data-sup-n="name" value="${esc(N.name||'')}"></label><label>אנשי קשר (שמות בלבד) <input type="text" maxlength="160" data-sup-n="contact" value="${esc(N.contact||'')}"></label>
      <label>הערה <input type="text" maxlength="300" data-sup-n="note" value="${esc(N.note||'')}"></label>
      <div class="sup-acts"><button type="button" class="btn primary" data-sup="supsave">הוספה</button><button type="button" class="btn" data-sup="supcancel">ביטול</button></div></div>`
      :`<button type="button" class="btn" data-sup="supnew">${ic('plus',15)} ספק חדש</button>`):''}</details>`}
function supBoard(){
  if(!SUP.data&&!SUP.loading&&!SUP.err)supLoad();
  if(SUP.err)return `<div class="nudge">לוח הספקים לא נטען (${esc(SUP.err)}).</div>`;
  if(!SUP.data)return `<div class="more-note">טוען את לוח הספקים…</div>`;
  const D=SUP.data,open=D.rows.filter(r=>!r.closed),closed=D.rows.filter(r=>r.closed);
  const days=open.map(r=>supDays(r.sent)).filter(x=>x!=null),dueLate=open.filter(r=>r.due&&r.due<TODAY_ISO);
  const kinds=SUP_KIND.filter(k=>k[0]!=='other'||open.some(r=>supKindOf(r.sup)==='other'));
  return `<div class="grid g-4 stagger">${kKpi(open.length,'לקוחות אצל ספקים כרגע',`${new Set(open.map(r=>r.lead)).size} לקוחות שונים`)}${kKpi(days.length?Math.round(days.reduce((a,b)=>a+b,0)/days.length)+' ימים':'—','זמן ממוצע אצל ספק','מיום השליחה')}${kKpi(days.filter(d=>d>SUP_LATE).length,`מעל ${SUP_LATE} יום`,`${days.filter(d=>d>SUP_WARN&&d<=SUP_LATE).length} בין ${SUP_WARN+1} ל-${SUP_LATE}`)}${kKpi(dueLate.length,'עברו את התאריך שהספק התחייב','')}</div>
   <div class="sup-bar">${D.edit&&!SUP.add?`<button type="button" class="btn primary" data-sup="add">${ic('plus',15)} שיוך לקוח לספק</button>`:''}<small>אחראי על כל הלקוחות שאצל ספקים: שניר (החלטת אורל). ירוק עד ${SUP_WARN} ימים, כתום עד ${SUP_LATE}, אדום מעל.</small></div>
   ${SUP.add?supAddForm():''}
   <div class="sup-cols">${kinds.map(k=>{const L=open.filter(r=>supKindOf(r.sup)===k[0]).sort((a,b)=>Date.parse(a.sent)-Date.parse(b.sent));
     return `<div class="sup-col"><div class="sup-ch"><b>${k[1]}</b><span class="k-n">${L.length}</span></div>${L.length?L.map(supCard).join(''):'<div class="more-note">אין לקוחות כרגע</div>'}</div>`}).join('')}</div>
   ${closed.length?`<details class="card sup-dir" ${SUP.showClosed?'open':''}><summary data-sup="closed"><b>נסגרו ב-60 הימים האחרונים</b> <small>(${closed.length})</small></summary><div class="sup-cols">${closed.map(supCard).join('')}</div></details>`:''}
   ${supDir()}`}
function vSuppliers(){
  if(!SUP||!KPI_DAY){setTimeout(()=>{if(cur()==='suppliers')render()},0);return `<div class="more-note">טוען…</div>`}
  return `<div class="head fade-in"><div><h1>לוח ספקים</h1><p>איזה לקוח נמצא אצל איזה ספק, מאז מתי, באיזה שלב ומי איש המכירות שלו. כל שינוי נשמר בהיסטוריה.</p></div><div class="acts"><button class="btn" data-sup="reload">${ic('log')}רענון</button></div></div>${supBoard()}`}
function supVal(sel){const el=document.querySelector(sel);return el?el.value:''}
var supQT=null;
document.addEventListener('input',e=>{const t=e.target;if(!t.matches)return;
  if(t.matches('[data-sup-q]')){SUP.add.q=t.value;clearTimeout(supQT);supQT=setTimeout(()=>{__LIVE.supClients(t.value.trim()).then(r=>{SUP.found=r;const pos=t.selectionStart;render();const n=document.querySelector('[data-sup-q]');if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(_){}}},supErr)},300);return}
  if(t.matches('[data-sup-a]')&&SUP.add)SUP.add[t.dataset.supA]=t.value;
  if(t.matches('[data-sup-n]')&&SUP.newSup)SUP.newSup[t.dataset.supN]=t.value});
document.addEventListener('change',e=>{const t=e.target;if(!t.matches)return;
  if(t.matches('[data-sup-a]')&&SUP.add)SUP.add[t.dataset.supA]=t.value;
  if(t.matches('[data-sup-n]')&&SUP.newSup)SUP.newSup[t.dataset.supN]=t.value});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-sup]');if(!b)return;const k=b.dataset.sup;
  if(k==='dir'){e.preventDefault();SUP.dir=!SUP.dir;render();return}
  if(k==='closed'){e.preventDefault();SUP.showClosed=!SUP.showClosed;render();return}
  if(k==='reload'){SUP.data=null;supLoad();render();return}
  if(k==='add'){SUP.add={sent:TODAY_ISO};SUP.found=null;render();return}
  if(k==='addclose'){SUP.add=null;SUP.found=null;render();return}
  if(k==='pick'){SUP.add.lead=b.dataset.id;SUP.add.leadName=b.dataset.n;render();return}
  if(k==='unpick'){SUP.add.lead=null;render();return}
  if(k==='assign'){const A=SUP.add;if(!A.lead)return toast('בחרו לקוח');if(!A.sup)return toast('בחרו ספק');
    __LIVE.supAssign(A.lead,A.sup,A.sent||null,A.due||null,A.note||'').then(()=>{toast('הלקוח שויך ל'+supName(A.sup));SUP.add=null;SUP.found=null;SUP.data=null;supLoad()},supErr);return}
  if(k==='edit'){SUP.edit=b.dataset.id;render();return}
  if(k==='cancel'){SUP.edit=null;render();return}
  if(k==='save'){const id=b.dataset.id;__LIVE.supSet(id,supVal('[data-sup-f="stage"]'),supVal('[data-sup-f="due"]')||null,supVal('[data-sup-f="note"]')).then(()=>{toast('נשמר');SUP.edit=null;SUP.data=null;supLoad()},supErr);return}
  if(k==='supnew'){SUP.newSup={kind:'lawyer'};SUP.dir=true;render();return}
  if(k==='supcancel'){SUP.newSup=null;render();return}
  if(k==='supsave'){const N=SUP.newSup;if(!N.name||!N.name.trim())return toast('כתבו שם ספק');
    __LIVE.supSave(null,N.kind,N.name,N.contact||'',N.note||'',true).then(()=>{toast('הספק נוסף');SUP.newSup=null;SUP.data=null;supLoad()},supErr);return}
  if(k==='toggle'){const s=SUP.data.suppliers.find(x=>x.id===b.dataset.id);if(!s)return;
    __LIVE.supSave(s.id,s.kind,s.name,s.contact||'',s.note||'',!s.active).then(()=>{SUP.data=null;supLoad()},supErr)}});
