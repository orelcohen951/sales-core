/* ---- live: manager KPIs per team member + live status feed (managers only; mgr_kpis / mgr_feed RPCs) ----
   Every number is a count of real Fireberry records (synced every 5 minutes). Each number opens to the exact leads,
   meetings or calls behind it, and a lead name opens its card. Nothing is estimated: missing data says so. */
var KPI={from:'2026-11-15',to:'',tab:'shiran',data:null,feed:null,loading:false,err:'',fwho:'all',timer:null,at:0,vc:null,vcErr:''};
var KPI_DAY=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'});
function kDay(t){if(!t)return '';const d=new Date(t);return isNaN(d)?'':KPI_DAY.format(d)}
function kWhen(t){if(!t)return '—';const d=new Date(t);return isNaN(d)?'—':d.toLocaleString('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})}
function kDate(t){if(!t)return '—';const d=new Date(t);return isNaN(d)?'—':d.toLocaleDateString('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric'})}
function kWho(p){if(!p)return 'לא משויך';if(String(p).startsWith('x:'))return esc(String(p).slice(2));const u=USERS.find(x=>x.id===p);return u?esc(u.name):esc(p)}
function kPick(f,v){const P=KPI.data&&KPI.data.P||{};return v&&P[f]&&P[f][v]?esc(String(P[f][v]).trim()):''}
function kSt(v){const S2=KPI.data&&KPI.data.ST||{};return v?esc(String(S2[v]||('סטטוס '+v)).replace(/[^\p{L}\p{N}\s'״׳\-]/gu,'').trim()):'—'}
function kMst(v){return kPick('meet_status',v)||(v?'סטטוס '+esc(v):'—')}
function kInR(t){const d=kDay(t);return !!d&&d>=KPI.from&&d<=KPI.to}
function kDur(s){s=Math.round(s||0);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return h?`${h}:${String(m).padStart(2,'0')} שע׳`:`${m}:${String(x).padStart(2,'0')} דק׳`}
function kLead(id,name){return `<a href="#" data-k="open" data-id="${esc(id)}">${esc(name||'ללא שם')}</a>`}
// why a lead was not booked / is in follow-up: the reason fields the team fills in Fireberry
function kReason(l){return [kPick('reason_first',l.rFirst),kPick('reason_notrel',l.rNotrel),kPick('reason_notrel2',l.rNotrel2),kPick('reason_invalid',l.rInvalid)].filter(Boolean).join(' · ')}
// answered = the lead moved past "חדש", except leads closed only because they never answered
var K_NOANS_CLOSE=l=>(l.status==='50'&&l.rInvalid==='1')||(l.status==='10'&&l.rNotrel2==='12');
var K_BOOKED=l=>['9','51','52','53'].includes(l.status);
var K_FOLLOW=l=>['8','24','37'].includes(l.status);
function kList(rows,cols){if(!rows.length)return `<div class="more-note">אין</div>`;
  return `<div class="tbl-wrap flat"><table class="tight"><thead><tr>${cols.map(c=>`<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>`<td>${c[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`}
function kRow(label,rows,cols,hint,cls,pre){return `<details class="k-row"><summary><span class="k-n ${cls||''}">${rows.length}</span><span>${label}</span>${hint?`<small>${hint}</small>`:''}</summary>${pre||''}${kList(rows,cols)}</details>`}
function kReasons(rows,fn){const m={};rows.forEach(r=>{const k=fn(r)||'לא מולאה סיבה בפיירברי';(m[k]=m[k]||[]).push(r)});
  return Object.entries(m).sort((a,b)=>b[1].length-a[1].length)}
function kKpi(v,l,h){return `<div class="card kpi"><div class="val">${v}</div><div class="lbl">${l}</div>${h?`<div class="hint">${h}</div>`:''}</div>`}
function kPct(a,b){return b?Math.round(a*100/b)+'%':'—'}
// tile with a visible % chip (Orel 23.11: "תמיד תשים לי אחוזי המרה"); the hint still opens under "פרטים"
function kKpiC(v,l,c,h){return `<div class="card kpi"><div class="val">${v}</div><div class="lbl">${l}</div>${c?`<span class="chg flat">${c}</span>`:''}${h?`<div class="hint">${h}</div>`:''}</div>`}
// lead -> meeting conversion (Orel 23.11, fixed after "לא מדויק"): NEW meetings the coordinator booked in the range (the lead's
// first meeting, before signing; field "מתאם/ת" on the meeting; linked to a lead) divided by the leads assigned to her in the range.
// Every meeting she booked counts for her, also for an older lead or a lead not assigned to her. Follow-up meetings are shown, not in the %.

// who made the call: Fireberry's owner, or the "מבצע השיחה" line name when no owner is set (Voice Center line names, checked 2026-11-17)
var K_LINE={'תמרה אוחנה':'shiran','שניר עיני נייד':'yossi','מור ארץ קדושה':'dana','שון נייד':'michal'};
function kCallOwner(c){return c[1]||K_LINE[String(c[6]||'').trim()]||null}
function kCalls(owner){const D=KPI.data,al=owner==='omer'||owner==='michal'?['omer','michal']:[owner];return (D.calls||[]).filter(c=>al.includes(kCallOwner(c)))}
// talk time comes from Voice Center's own call records (public.vc_metrics, per Israel day and persona; talk = seconds of answered calls).
// Fireberry's call stamps are NOT used for time: there an answered call averages 2-3 seconds (the extension leg only).
// All of Shon's calls sit under 'omer' in Voice Center (one line), so his coordinator and seller tabs show the same calls.
function kDur(sec){const m=Math.round((sec||0)/60);return m>=60?`${Math.floor(m/60)}:${String(m%60).padStart(2,'0')} שע׳`:`${m} דק׳`}
// 'all' = the whole call center: every row of a real persona; unmapped lines ('x:<line name>', e.g. רוין, IVR) stay out of the team numbers
var K_PEOPLE=[['shiran','תמרה'],['omer','שון'],['yossi','שניר'],['dana','מור']];
function kVcIn(owner,who){if(!who||String(who).startsWith('x:'))return false;if(owner==='all')return true;return (owner==='omer'||owner==='michal'?['omer','michal']:[owner]).includes(who)}
function kCallBlock(owner){
  if(!Array.isArray(KPI.vc))return `<div class="nudge">${ic('phone',16)} נתוני השיחות מ-Voice Center לא נטענו${KPI.vcErr?` (${esc(KPI.vcErr)})`:''}. לחצו רענון.</div>`;
  const by={};KPI.vc.filter(r=>kVcIn(owner,r.who)&&r.day>=KPI.from&&r.day<=KPI.to).forEach(r=>{const x=by[r.day]||(by[r.day]={d:r.day,dials:0,ans:0,talk:0,inc:0,missed:0});
    x.dials+=+r.dials||0;x.ans+=+r.answered||0;x.talk+=+r.talk||0;x.inc+=+r.incoming||0;x.missed+=+r.missed||0});
  const days=Object.values(by).filter(x=>x.dials||x.inc).sort((a,b)=>a.d<b.d?1:-1);
  if(!days.length)return `<div class="more-note">אין שיחות ב-Voice Center על הקו שלו/ה בתקופה הזו.</div>`;
  const S=k=>days.reduce((t,x)=>t+x[k],0),talk=S('talk'),dials=S('dials'),ans=S('ans'),inc=S('inc'),missed=S('missed'),n=days.length;
  const today=days.some(x=>x.d===TODAY_ISO);
  return `<div class="grid g-4">${kKpi(kDur(talk/n),'זמן שיחה ממוצע ליום',`${kDur(talk)} בסך הכול · ${n} ימים עם שיחות${today?' (כולל היום, שעוד לא נגמר)':''}`)}
     ${kKpi(dials,'שיחות יוצאות',`${Math.round(dials/n)} ביום בממוצע`)}
     ${kKpi(kPct(ans,dials),'יוצאות שנענו',`${ans} מתוך ${dials}`)}
     ${kKpi(ans?kDur(talk/ans):'—','ממוצע לשיחה שנענתה','')}</div>
   <div class="more-note" style="margin-top:6px">נכנסות: ${inc} · לא נענו מהן: ${missed} · המקור: רישום השיחות של Voice Center, מתעדכן בזמן אמת.</div>
   ${owner==='all'?kPerPerson():''}
   <details class="k-row"><summary><span class="k-n">${n}</span><span>יום אחרי יום</span></summary>${kList(days,[['יום',r=>esc(r.d.split('-').reverse().join('.'))],['זמן שיחה',r=>kDur(r.talk)],['יוצאות',r=>r.dials],['נענו',r=>r.ans],['נכנסות',r=>r.inc],['לא נענו',r=>r.missed]])}</details>`}

function kPerPerson(){const R=K_PEOPLE.map(([id,nm])=>{const rs=KPI.vc.filter(r=>kVcIn(id==='omer'?'omer':id,r.who)&&r.day>=KPI.from&&r.day<=KPI.to);
    const S=k=>rs.reduce((t,r)=>t+(+r[k]||0),0),days=new Set(rs.filter(r=>+r.dials||+r.incoming).map(r=>r.day)).size;
    return {nm,talk:S('talk'),dials:S('dials'),ans:S('answered'),inc:S('incoming'),days}}).filter(r=>r.dials||r.inc);
  return `<details class="k-row" open><summary><span class="k-n">${R.length}</span><span>לפי אנשים</span></summary>${kList(R,[['מי',r=>esc(r.nm)],['זמן שיחה',r=>kDur(r.talk)],['ממוצע ליום',r=>r.days?kDur(r.talk/r.days):'—'],['יוצאות',r=>r.dials],['נענו',r=>r.ans],['נכנסות',r=>r.inc]])}</details>`}
// "how long since the last outgoing call" - meeting coordinators only (Tamara, Shon), per Orel 17.11.
// Resets on every outgoing call (answered or not). Voice Center reports a call when it ends.
// Working hours assumed Sun-Thu 09:00-19:00 Israel; outside them the timer greys out instead of turning red.
var K_IDLE=[['shiran','תמרה'],['omer','שון']];
var KPI_HM=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
function kWorkHours(t){const p=KPI_HM.formatToParts(new Date(t)),g=k=>(p.find(x=>x.type===k)||{}).value;const wd=g('weekday'),h=+g('hour');return !['Fri','Sat'].includes(wd)&&h>=9&&h<19}
function kAgo(ms){if(ms<0)ms=0;const m=Math.floor(ms/6e4);if(m<60)return m+' דק׳';const h=Math.floor(m/60);if(h<24)return h+':'+String(m%60).padStart(2,'0')+' שע׳';return Math.floor(h/24)+' ימים'}
function kIdleTone(t){const now=Date.now();if(!t)return 'k-idle-off';if(!kWorkHours(now))return 'k-idle-off';const m=(now-Date.parse(t))/6e4;return m<15?'k-idle-ok':m<30?'k-idle-warm':'k-idle-late'}
function kIdle(ids){const L=KPI.last;if(!Array.isArray(L))return `<div class="more-note">זמן מהשיחה האחרונה לא נטען. לחצו רענון.</div>`;
  const rows=K_IDLE.filter(([id])=>ids.includes(id)).map(([id,nm])=>{const r=L.find(x=>x.who===id)||{};return {id,nm,out:r.out||null,ans:r.ans||null,n:r.outToday||0}});
  return `<div class="grid g-4">${rows.map(r=>`<div class="card kpi k-idle ${kIdleTone(r.out)}" data-since="${esc(r.out||'')}"><div class="val" data-ago>${r.out?kAgo(Date.now()-Date.parse(r.out)):'—'}</div>
     <div class="lbl">${esc(r.nm)}: בלי שיחה יוצאת</div><div class="hint">שיחה יוצאת אחרונה ${r.out?kWhen(r.out):'—'} · ${r.n} יוצאות היום${r.ans?` · נענתה אחרונה ${kWhen(r.ans)}`:''}</div></div>`).join('')}</div>
   <div class="more-note" style="margin-top:6px">מתאפס בכל שיחה יוצאת (גם אם לא נענתה). Voice Center מעדכן כשהשיחה מסתיימת. בשעות העבודה (א׳-ה׳ 9:00-19:00): ירוק עד 15 דק׳, כתום עד 30, אדום מעל 30.</div>`}
function kIdleTick(){document.querySelectorAll('.k-idle[data-since]').forEach(el=>{const t=el.dataset.since;if(!t)return;const v=el.querySelector('[data-ago]');if(v)v.textContent=kAgo(Date.now()-Date.parse(t));
  el.classList.remove('k-idle-ok','k-idle-warm','k-idle-late','k-idle-off');el.classList.add(kIdleTone(t))})}
setInterval(kIdleTick,15000);
// new vs follow-up meeting (Orel 18.11): follow-up = the lead already had an earlier meeting, or had already signed when it was booked
function kIsFollow(m){return (+m.prior||0)>0||(!!m.signedAt&&Date.parse(m.signedAt)<=Date.parse(m.created||m.start))}
// Orel 30/11: "לידים שנכנסו" opens first with a funnel per lead source (מקור הגעה). Per lead (each counted once):
//   ענה לתמרה = answered: the client's status in the app is past ליד חדש / אין מענה (Fireberry is retired, so the app status wins);
//     closed (סגור) counts only if not closed for never answering; a lead not in the app uses the "ענו" tile's Fireberry rule
//   נפגש עם מור = a meeting of the lead with Mor (seller 'dana') that took place (meeting status 8/9/10, incl. "הגיע?" in the app, 0144)
//   נסגר עם מור = a meeting with Mor ended "הגיע וחתם" (9) = signed the support agreement at Mor's meeting
//   התחיל ליווי = the client's status now is 8 "הגיע וחתם" or 9 "נסגרה עסקה" (or any meeting ended signed)
//   סגר = status 9 "נסגרה עסקה" (a purchase contract / Fireberry 51)
function kAppSt(id){try{const l=typeof S!=='undefined'&&S.leads&&S.leads.find(x=>x.id===id);return l&&typeof ssCur==='function'?ssCur(l):''}catch(_){return ''}}
function kAppWhy(id){try{const l=S.leads.find(x=>x.id===id);return l&&typeof ssWhy==='function'?String(ssWhy(l)||''):''}catch(_){return ''}}
// Orel 30/11: "אם זה פייסבוק אז שתהיה לי אופציה לראות מאיזה קמפיין". A Fireberry source that is mapped to a Meta campaign
// (meta_source_map, set on the Meta screen) is a Facebook lead. Those sources fold into one "פייסבוק" row that opens
// per campaign (name from meta_campaigns, via meta_report2 'sources' + 'campaigns'). Loaded once per range, read only.
function kCampLoad(){if(typeof __LIVE==='undefined'||!__LIVE.metaReport)return;const key=KPI.from+'|'+KPI.to;if(KPI.mr&&KPI.mr.key===key)return;
  KPI.mr={key,loading:true,map:null};const d=new Date(KPI.from+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-60);
  __LIVE.metaReport(d.toISOString().slice(0,10),KPI.to||TODAY_ISO).then(r=>{if(!KPI.mr||KPI.mr.key!==key)return;const cn={};(r&&r.campaigns||[]).forEach(c=>cn[c.id]=c.name);
    const map={};(r&&r.sources||[]).forEach(x=>{const n=String(x.name||'').trim();if(!n)return;const ids=[...new Set(x.campaigns||[])];map[n]=ids.map(id=>String(cn[id]||('קמפיין '+id)).replace(/^\s*MY SIDE\s*\|\|\s*/i,'').replace(/\s*\|\|\s*/g,' · ').trim()).join(' / ')});
    KPI.mr={key,map}},e=>{if(KPI.mr&&KPI.mr.key===key)KPI.mr={key,map:null,err:String(e&&e.message||e)}}).finally(()=>{
    const el=document.querySelector('.k-srcf');if(el&&KPI.srcL&&cur()==='kpi'){const open=el.querySelector('[data-k="fbx"][aria-expanded="true"]');el.outerHTML=kSrcFunnel(KPI.srcL);if(open)kFbx(document.querySelector('.k-srcf [data-k="fbx"]'))}})}
function kFbx(b){if(!b)return;const on=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',on);b.querySelector('.k-arr').textContent=on?'▾':'▸';
  b.closest('table').querySelectorAll('tr.k-fbc').forEach(r=>r.style.display=on?'':'none')}
function kSrcFunnel(L){const D=KPI.data,now=Date.now(),by={};KPI.srcL=L;kCampLoad();
  const MR=KPI.mr||{},FB=MR.map||null;
  (D.meets||[]).forEach(m=>{if(!m.lead)return;const x=by[m.lead]||(by[m.lead]={mor:0,morSig:0,sig:0});const took=['8','9','10'].includes(String(m.status))&&Date.parse(m.start)<=now;
    if(String(m.status)==='9')x.sig=1;if(m.seller==='dana'&&took){x.mor=1;if(String(m.status)==='9')x.morSig=1}});
  const z=k=>({src:k,n:0,ans:0,mor:0,morSig:0,supp:0,deal:0,pages:{}}),F=['n','ans','mor','morSig','supp','deal'];
  const SR={},CR={},T=z('סה״כ'),FBR=z('פייסבוק (קמפיינים ממומנים)');
  L.forEach(l=>{const k=String(l.src||'').trim()||'לא מולא מקור',camp=FB&&FB[k],m=by[l.id]||{},st=kAppSt(l.id);
    const fbAns=l.status!=='6'&&!K_NOANS_CLOSE(l),why=st==='lost'?kAppWhy(l.id):'',ans=!st?fbAns:['new','noans'].includes(st)?false:st==='lost'?fbAns&&!/לא עונה|לא ענה|מספר שגוי/.test(why):true;
    const v={n:1,ans:ans?1:0,mor:m.mor||0,morSig:m.morSig||0,deal:st==='deal'||String(l.status)==='51'?1:0};v.supp=v.deal||st==='supp'||m.sig?1:0;
    const add=r=>F.forEach(f=>r[f]+=v[f]);add(T);
    if(camp){add(FBR);const r=CR[camp]||(CR[camp]=z(camp));add(r);r.pages[k]=(r.pages[k]||0)+1}else add(SR[k]||(SR[k]=z(k)))});
  const ord=(a,b)=>b.n-a.n||b.deal-a.deal||b.supp-a.supp,rows=Object.values(SR),camps=Object.values(CR).sort(ord);
  if(FBR.n)rows.push(FBR);rows.sort(ord);
  const c=(r,f)=>r[f]?`<b>${r[f]}</b>${f!=='n'&&r.n?`<br><small class="sub">${kPct(r[f],r.n)}</small>`:''}`:'<span class="sub">0</span>';
  const H=[['מקור הגעה','src'],['מספר לידים','n'],['ענה לתמרה','ans'],['נפגש עם מור','mor'],['נסגר עם מור','morSig'],['התחיל ליווי','supp'],['סגר','deal']];
  const td=(x,ex)=>`<td style="padding-inline:6px${ex||''}">${x}</td>`;
  const fbHead=r=>`<button type="button" data-k="fbx" aria-expanded="false" style="all:unset;cursor:pointer;color:var(--accent,#1a7f8e);font-weight:700"><span class="k-arr">▸</span> ${esc(r.src)}</button><br><small class="sub">לחצו לפירוט לפי קמפיין · ${camps.length} קמפיינים</small>`;
  const campRow=r=>`<tr class="k-fbc" style="display:none;background:rgba(26,127,142,.06)">${H.map(h=>h[1]==='src'?td(`<span style="padding-inline-start:14px;display:block">${esc(r.src)}<br><small class="sub">${Object.entries(r.pages).sort((a,b)=>b[1]-a[1]).map(([p,n])=>esc(p)+': '+n).join(' · ')}</small></span>`,';white-space:normal;font-size:.92em'):td(c(r,h[1]))).join('')}</tr>`;
  const body=rows.map(r=>r===FBR?`<tr>${H.map(h=>h[1]==='src'?td(fbHead(r),';white-space:normal;min-width:190px'):td(c(r,h[1]))).join('')}</tr>${camps.map(campRow).join('')}`
    :`<tr>${H.map(h=>h[1]==='src'?td(esc(r.src),';white-space:normal'):td(c(r,h[1]))).join('')}</tr>`).join('');
  const st=MR.loading?' · טוען את הקמפיינים מפייסבוק…':MR.err?' · הקמפיינים מפייסבוק לא נטענו ('+esc(MR.err)+')':'';
  return `<div class="k-srcf"><div class="more-note" style="padding:6px 0;text-align:start">לפי מקור הגעה · כל ליד נספר פעם אחת · האחוז מתוך הלידים של אותו מקור${st}</div>
   <div class="tbl-wrap flat"><table class="tight" style="min-width:0;width:100%"><thead><tr>${H.map(h=>`<th style="white-space:normal;padding-inline:6px">${h[0]}</th>`).join('')}</tr></thead><tbody>
   ${body}
   <tr style="font-weight:700">${H.map(h=>td(h[1]==='src'?T.src:c(T,h[1]))).join('')}</tr></tbody></table></div>
   <div class="more-note" style="padding:4px 0 10px;text-align:start">פייסבוק = מקורות שמחוברים לקמפיין במסך Meta · ענה לתמרה = הסטטוס עבר את "ליד חדש" / "אין מענה" (סגור נספר רק אם לא נסגר כי לא ענה) · נפגש עם מור = פגישה עם מור שהתקיימה · נסגר עם מור = פגישה עם מור שהסתיימה "הגיע וחתם" · התחיל ליווי = סטטוס 8 הגיע וחתם או 9 · סגר = סטטוס 9 נסגרה עסקה</div>
   <div class="more-note" style="padding:0 0 6px;text-align:start"><b>כל הלידים</b></div></div>`}
function kTeam(){const D=KPI.data,now=Date.now();
  const L=D.leads.filter(l=>kInR(l.created)),ans=L.filter(l=>l.status!=='6'&&!K_NOANS_CLOSE(l)),noA=L.filter(l=>l.status==='6');
  const booked=D.meets.filter(m=>kInR(m.created)),bNew=booked.filter(m=>!kIsFollow(m)),bFol=booked.filter(kIsFollow),ms=D.meets.filter(m=>kInR(m.start)&&Date.parse(m.start)<=now);
  const g=st=>ms.filter(m=>st.includes(m.status)),won=g(['9']),lost=g(['10']),fol=g(['8']);
  const LC=[['ליד',l=>kLead(l.id,l.name)],['נכנס',l=>kWhen(l.created)],['מתאם/ת',l=>kWho(l.coord)],['סטטוס',l=>kSt(l.status)]];
  const MC=[['ליד',m=>kLead(m.lead,m.name)],['פגישה',m=>kWhen(m.start)],['מתאם/ת',m=>kWho(m.coord)],['איש מכירות',m=>kWho(m.seller)],['סטטוס',m=>kMst(m.status)]];
  const MB=[['ליד',m=>kLead(m.lead,m.name)],['נקבעה',m=>kWhen(m.created)],['על ידי',m=>kWho(m.createdBy)],['הפגישה',m=>kWhen(m.start)],['איש מכירות',m=>kWho(m.seller)],['למה המשך',m=>kIsFollow(m)?((+m.prior>0?'פגישה '+(+m.prior+1)+' של הליד':'')+(m.signedAt&&Date.parse(m.signedAt)<=Date.parse(m.created||m.start)?(+m.prior>0?' · ':'')+'חתם '+kDate(m.signedAt):'')):'—']];
  const nb=id=>bNew.filter(m=>m.lead&&m.coord===id),nSh=nb('shiran'),nOm=nb('omer'),nAll=bNew.filter(m=>m.lead),nOth=nAll.length-nSh.length-nOm.length,Lsh=L.filter(l=>l.coord==='shiran'),Lom=L.filter(l=>l.coord==='omer');
  return `<h2 class="sec-t">אחוז המרה: לידים → פגישות חדשות</h2><div class="grid g-4 stagger">${kKpiC(kPct(nAll.length,L.length),'כל המוקד',`${nAll.length} פגישות חדשות מתוך ${L.length} לידים`,'כל הפגישות החדשות שנקבעו בטווח (פגישה ראשונה של הליד, מקושרת לליד), חלקי כל הלידים שנכנסו בטווח')}${kKpiC(kPct(nSh.length,Lsh.length),'תמרה',`${nSh.length} מתוך ${Lsh.length} לידים`,'פגישות חדשות שתמרה קבעה, חלקי הלידים ששויכו אליה')}${kKpiC(kPct(nOm.length,Lom.length),'שון',`${nOm.length} מתוך ${Lom.length} לידים`,'פגישות חדשות ששון קבע, חלקי הלידים ששויכו אליו')}${kKpiC(nOth,'פגישות חדשות שקבעו אחרים','','אנשי המכירות או בלי מתאם/ת בפגישה. ביחד: '+nSh.length+' + '+nOm.length+' + '+nOth+' = '+nAll.length)}</div>
   <h2 class="sec-t">כל המוקד: לידים ופגישות</h2><div class="grid g-4 stagger">${kKpi(L.length,'לידים שנכנסו','כולל לידים שעוד לא שויכו')}${kKpi(ans.length,'ענו',kPct(ans.length,L.length))}${kKpi(bNew.length,'פגישות חדשות שנקבעו','פגישה ראשונה של הליד, לפני חתימה')}${kKpi(bFol.length,'פגישות המשך שנקבעו','ללקוח שכבר נפגש או כבר חתם')}${kKpiC(won.length,'הגיעו וחתמו',kPct(won.length,ms.length)+' מהפגישות שהיו',kPct(won.length,won.length+lost.length+fol.length)+' מהפגישות עם תוצאה')}</div>
   <div class="card" style="margin-top:12px">${kRow('לידים שנכנסו',L,LC,'לחצו: פירוט לפי מקור הגעה','',kSrcFunnel(L))}${kRow('לא ענו עדיין',noA,LC,'','late')}${kRow('פגישות חדשות שנקבעו',bNew,MB,'פגישה ראשונה של הליד, לפני חתימה','ok')}${kRow('פגישות המשך שנקבעו',bFol,MB,'ללקוח שכבר הייתה פגישה קודמת או שכבר חתם')}${kRow('הגיעו וחתמו',won,MC,'','ok')}${kRow('הגיעו ולא חתמו',lost,MC,'','late')}${kRow('פולואפ',fol,MC,'','warm')}</div>`}
function kCoord(id){const D=KPI.data,now=Date.now();
  const mine=D.leads.filter(l=>l.coord===id&&kInR(l.created)),un=D.leads.filter(l=>!l.coord&&kInR(l.created));
  const ansd=mine.filter(l=>l.status!=='6'&&!K_NOANS_CLOSE(l)),noA=mine.filter(l=>l.status==='6'),closedNA=mine.filter(K_NOANS_CLOSE);
  const calls=D.calls||[],callsTo=lid=>calls.filter(c=>c[5]===lid);
  const tries=l=>{const n=/^\d+$/.test(l.noans||'')?+l.noans:0;return n};
  const att=noA.map(l=>({...l,tries:tries(l),calls:callsTo(l.id).length,hrs:Math.floor((now-Date.parse(l.created))/36e5)}));
  const untouched=att.filter(l=>!l.tries&&!l.calls&&!l.notes),touched=att.filter(l=>l.tries||l.calls||l.notes);
  const booked=ansd.filter(K_BOOKED),follow=ansd.filter(K_FOLLOW),notB=ansd.filter(l=>!K_BOOKED(l)&&!K_FOLLOW(l));
  const meets=D.meets.filter(m=>m.lead&&m.coord===id&&kInR(m.created)),lead=m=>m.created&&m.start?(Date.parse(m.start)-Date.parse(m.created))/864e5:null;
  const lt=meets.map(lead).filter(x=>x!=null&&x>=0).sort((a,b)=>a-b),avg=lt.length?lt.reduce((a,b)=>a+b,0)/lt.length:null,med=lt.length?lt[Math.floor((lt.length-1)/2)]:null;
  const camp=m=>[esc(m.src||''),m.camp?kPick('campaign',m.camp)||'':''].filter(Boolean).join(' · ')||'—';
  const LC=[['ליד',l=>kLead(l.id,l.name)],['נכנס',l=>kWhen(l.created)],['סטטוס',l=>kSt(l.status)],['מקור',l=>esc(l.src||'—')]];
  const LR=[...LC,['סיבה',l=>kReason(l)||'<span class="chip late">לא מולאה</span>']];
  const LA=[['ליד',l=>kLead(l.id,l.name)],['נכנס לפני',l=>l.hrs<48?l.hrs+' שעות':Math.floor(l.hrs/24)+' ימים'],['מונה אין מענה',l=>l.tries||'0'],['שיחות אליו',l=>D.callsSynced?l.calls:'—'],['הערות',l=>l.notes||0],['פעולה אחרונה',l=>kWhen(l.lastNote)]];
  const srcAgg=kReasons(meets,m=>camp(m));
  const mineIds=new Set(mine.map(l=>l.id)),mNew=meets.filter(m=>!kIsFollow(m)),mFol=meets.filter(kIsFollow),nMine=mNew.filter(m=>mineIds.has(m.lead)),nOld=mNew.length-nMine.length;
  const LD=id=>D.leads.find(l=>l.id===id),why=m=>{const l=LD(m.lead);return mineIds.has(m.lead)?'ליד שקיבלה בטווח':l&&l.coord&&l.coord!==id?'ליד של '+kWho(l.coord):l&&!l.coord?'ליד לא משויך':'ליד מלפני הטווח'+(l&&l.created?' ('+kDate(l.created)+')':'')};
  const MN=[['ליד',m=>kLead(m.lead,m.name)],['נקבעה',m=>kWhen(m.created)],['הפגישה',m=>kWhen(m.start)],['עם',m=>kWho(m.seller)],['סטטוס',m=>kMst(m.status)],['הליד',why]];
  return `<h2 class="sec-t" style="margin-top:0">אחוז המרה: לידים שקיבלה → פגישות שקבעה</h2><div class="grid g-4 stagger">
    ${kKpiC(kPct(mNew.length,mine.length),'המרה ליד → פגישה',`${mNew.length} פגישות חדשות מתוך ${mine.length} לידים`,'פגישות חדשות שהיא קבעה בטווח, חלקי הלידים ששויכו אליה בטווח. כל פגישה שהיא קבעה נספרת לה, גם לליד ותיק או לא משויך')}
    ${kKpiC(mNew.length,'פגישות חדשות שקבעה',`${nMine.length} מלידים של הטווח · ${nOld} מלידים אחרים`,'פגישה ראשונה של הליד, לפני חתימה, מקושרת לליד')}
    ${kKpiC(mFol.length,'פגישות המשך שקבעה','לא בתוך האחוז','ללקוח שכבר הייתה לו פגישה או שכבר חתם')}</div>
   <div class="card" style="margin-top:12px">${kRow('פגישות חדשות שקבעה',mNew,MN,'בתוך האחוז','ok')}${kRow('פגישות המשך שקבעה',mFol,MN,'לא בתוך האחוז')}</div>
   <div class="grid g-4 stagger" style="margin-top:14px">
    ${kKpi(mine.length,'לידים שקיבלה',`נכנסו ${KPI.from.split('-').reverse().join('.')}–${KPI.to.split('-').reverse().join('.')} ושויכו אליה בפיירברי`)}
    ${kKpiC(ansd.length,'ענו לה',kPct(ansd.length,mine.length)+' מהלידים','')}
    ${kKpi(noA.length,'עוד לא ענו',`${untouched.length} בלי אף ניסיון רשום`)}
    ${kKpiC(meets.length,'פגישות שקבעה',`${mNew.length} חדשות · ${mFol.length} המשך`,avg==null?'אין עדיין תאריך קביעה':`בממוצע ${avg.toFixed(1)} ימים קדימה`)}</div>
   <h2 class="sec-t">לידים שקיבלה</h2><div class="card">
    ${kRow('ענו לה',ansd,LC)}
    ${kRow('עוד לא ענו (סטטוס חדש)',att,LA,'מה נעשה כדי לתפוס אותם','warm')}
    ${kRow('נסגרו כי לא ענו אף פעם',closedNA,LR,'ליד לא תקין "לא ענה מעולם" או לא רלוונטי "לא ענה המון פעמים"')}
    ${un.length?kRow('לידים שנכנסו בלי מתאמת משויכת',un,LC,'לא נספרים אצל אף אחד','late'):''}</div>
   <h2 class="sec-t">האם היא עושה סיסטם על מי שלא ענה</h2><div class="card">
    <div class="grid g-4">${kKpi(kPct(touched.length,att.length),'קיבלו לפחות ניסיון אחד',`${touched.length} מתוך ${att.length} · מונה אין מענה, שיחה או הערה`)}${kKpi(att.length?(att.reduce((a,l)=>a+l.tries,0)/att.length).toFixed(1):'—','ניסיונות בממוצע לליד','לפי מונה "אין מענה מס׳" בפיירברי')}${kKpi(att.filter(l=>l.tries>=3).length,'עם 3 ניסיונות ומעלה','')}${kKpi(untouched.length,'בלי אף ניסיון','לטפל עכשיו')}</div>
    ${kRow('בלי אף ניסיון רשום',untouched,LA,'אין מונה, אין שיחה ואין הערה','late')}</div>
   <h2 class="sec-t">מה קרה עם מי שענה</h2><div class="card">
    ${kRow('קבעו פגישה',booked,LC,'','ok')}
    ${kRow('נשארו בפולואפ',follow,LR,'הסיבה מהשדה "סיבה שירות ראשוני"','warm')}
    ${kReasons(follow,kReason).map(([r,x])=>`<div class="k-sub">${esc(r)}: <b>${x.length}</b></div>`).join('')}
    ${kRow('לא קבעו פגישה',notB,LR,'הסיבה משדות "סיבת אי רלוונטיות" / "סיבה לא רלוונטי" / "סיבת ליד לא תקין"','late')}
    ${kReasons(notB,kReason).map(([r,x])=>`<div class="k-sub">${esc(r)}: <b>${x.length}</b></div>`).join('')}</div>
   <h2 class="sec-t">פגישות שקבעה: כמה זמן קדימה ומאיזה קמפיין</h2><div class="card">
    <div class="grid g-4">${kKpi(meets.length,'פגישות שנקבעו','לפי תאריך הקביעה בפיירברי')}${kKpi(avg==null?'—':avg.toFixed(1)+' ימים','זמן ממוצע מהקביעה לפגישה','כמה שפחות')}${kKpi(med==null?'—':med.toFixed(1)+' ימים','חציון','')}${kKpi(lt.filter(x=>x<=2).length,'נקבעו ל-48 השעות הקרובות','')}</div>
    ${kRow('כל הפגישות שקבעה',meets,[['ליד',m=>kLead(m.lead,m.name)],['נקבעה',m=>kWhen(m.created)],['הפגישה',m=>kWhen(m.start)],['ימים קדימה',m=>{const x=lead(m);return x==null?'—':x.toFixed(1)}],['עם',m=>kWho(m.seller)],['סטטוס',m=>kMst(m.status)],['מקור / קמפיין',camp]])}
    ${srcAgg.map(([r,x])=>`<div class="k-sub">${r}: <b>${x.length}</b></div>`).join('')}</div>
`}

function kSeller(id){const D=KPI.data,now=Date.now();
  const ms=D.meets.filter(m=>m.seller===id&&kInR(m.start)&&Date.parse(m.start)<=now);
  const g=st=>ms.filter(m=>st.includes(m.status));
  const won=g(['9']),lost=g(['10']),fol=g(['8']),held=g(['1']),canc=g(['2']),resch=g(['11']),open=g(['3']);
  const MC=[['ליד',m=>kLead(m.lead,m.name)],['פגישה',m=>kWhen(m.start)],['מתאם/ת',m=>kWho(m.coord)],['סטטוס',m=>kMst(m.status)],['מקור',m=>esc(m.src||'—')]];
  const MR=[...MC,['סיבה',m=>kPick('reason_nobuy',m.noBuy)||'<span class="chip late">לא מולאה</span>']];
  const RB=rows=>kReasons(rows,m=>kPick('reason_nobuy',m.noBuy)).map(([r,x])=>`<div class="k-sub">${esc(r)}: <b>${x.length}</b></div>`).join('');
  const met=won.length+lost.length+fol.length+held.length;
  // Orel 2026-11-26: "אני רוצה אחוז המרה" for Mor, Snir and Shon, like the coordinators' tile. Conversion = signed (9) out of the
  // meetings that took place (9/10/8/1); cancelled, reschedule and past "נקבעה" are left out. Statuses already include the
  // app's "הגיע?" answers (0144, private.meet_st via meet_facts_all).
  const conv=`<h2 class="sec-t" style="margin-top:0">אחוז המרה: פגישות שהתקיימו → הגיע וחתם</h2><div class="grid g-4 stagger">
    ${kKpiC(kPct(won.length,met),'אחוז המרה',`${won.length} חתמו מתוך ${met} פגישות שהתקיימו`,'הגיע וחתם, חלקי הפגישות שהתקיימו (המשיכו, לא המשיכו, פולואפ, התקיימה בלי תוצאה). לא כולל בוטלו, לתאם מחדש ופגישות שעדיין "נקבעה". כולל תשובות "הגיע?" מהמערכת')}
    ${kKpiC(met,'פגישות שהתקיימו',kPct(met,ms.length)+' מהפגישות שקיבל/ה',`${canc.length} בוטלו · ${resch.length} לתאם מחדש · ${open.length} עדיין "נקבעה"`)}</div>`;
  return conv+`<div class="grid g-4 stagger" style="margin-top:14px">${kKpi(ms.length,'פגישות שקיבל/ה',`פגישות שמועדן ${KPI.from.split('-').reverse().join('.')}–היום`)}${kKpiC(won.length,'המשיכו (הגיע וחתם)',kPct(won.length,ms.length)+' מהפגישות',`${won.length} מתוך ${ms.length} פגישות שקיבל/ה · ${kPct(won.length,met)} מהפגישות שהתקיימו`)}${kKpiC(lost.length,'לא המשיכו',kPct(lost.length,ms.length)+' מהפגישות',`${kPct(lost.length,met)} מהפגישות שהתקיימו`)}${kKpiC(fol.length,'פולואפ',kPct(fol.length,ms.length)+' מהפגישות',`${kPct(fol.length,met)} מהפגישות שהתקיימו`)}</div>
   <div class="card" style="margin-top:12px">
    ${kRow('המשיכו (הגיע וחתם)',won,MC,'','ok')}
    ${kRow('לא המשיכו (הגיע ולא חתם)',lost,MR,'הסיבה מהשדה "סיבת אי רכישה" בפגישה','late')}${RB(lost)}
    ${kRow('פולואפ',fol,MR,'הסיבה מהשדה "סיבת אי רכישה" בפגישה','warm')}${RB(fol)}
    ${kRow('התקיימה בלי תוצאה',held,MC,'סטטוס "התקיימה" בלי חתם/לא חתם')}
    ${kRow('בוטלו',canc,[...MC,['סיבת ביטול',m=>kPick('reason_cancel',m.cancel)||'—']])}
    ${kRow('לתאם מחדש',resch,MC)}
    ${kRow('עברה ועדיין "נקבעה"',open,MC,'הפגישה עברה ולא עודכן סטטוס בפיירברי','late')}</div>`}

// Orel 2026-11-24: "לקוחות בתהליך פעיל" -> לקוחות בליווי / מחלצי הון. מחלץ הון = the client's stage on the board "לקוחות בליווי"
// (trk.js, our stage, Orel's pick); those clients are left out of the average time (it does not depend on Snir).
function kXtr(id){try{if(typeof trkLoad==='function')trkLoad(false);const l=S.leads.find(x=>x.id===id),c=l&&trkCur(l);return !!(c&&c.st===TRK_XTR)}catch(_){return false}}
function kShelf(){const D=KPI.data,now=Date.now(),ACT=['1','3','4','5','6','9','10','11'];
  const rows=(D.process||[]).filter(p=>ACT.includes(p.process)).map(p=>({...p,xtr:kXtr(p.id),days:p.start?Math.floor((now-Date.parse(p.start))/864e5):null,stDays:p.stageSince?Math.floor((now-Date.parse(p.stageSince))/864e5):null}));
  const by=kReasons(rows,p=>p.xtr?'מחלצי הון':kPick('process',p.process)),withD=rows.filter(p=>p.days!=null&&!p.xtr),avg=withD.length?Math.round(withD.reduce((a,p)=>a+p.days,0)/withD.length):null,nX=rows.filter(p=>p.xtr).length;
  const log=D.logSince?kDate(D.logSince):'היום';
  const PC=[['לקוח',p=>kLead(p.id,p.name)],['שלב',p=>kPick('process',p.process)||'—'],['בתהליך',p=>p.days==null?'אין תאריך התחלה':p.days+' ימים'],['בשלב הנוכחי',p=>p.stDays==null?`לפני ${log}`:p.stDays+' ימים'],['איש מכירות',p=>kWho(p.rep)]];
  return `<h2 class="sec-t">זמן חנייה אצל ספקים: באחריות שניר (כל הלקוחות בתהליך)</h2><div class="card">
    <div class="grid g-4">${kKpi(rows.length-nX,'לקוחות בליווי',`ועוד <b>${nX}</b> מחלצי הון (לפי השלב בלוח "לקוחות בליווי"). סטטוס תהליך בפיירברי, בלי "קיבל מפתח" ו"ירד מליווי"`)}${kKpi(avg==null?'—':avg+' ימים','זמן ממוצע בתהליך',`מ"תאריך תחילת תהליך ליווי" · ${withD.length} לקוחות עם תאריך · בלי מחלצי הון`)}${kKpi(rows.filter(p=>p.days>90).length,'מעל 90 יום','')}${kKpi(log,'זמן בכל שלב נמדד מ','כל מעבר שלב נרשם מאז')}</div>
    ${by.map(([st,x])=>{const d=x.filter(p=>p.days!=null);return kRow(st,x.sort((a,b)=>(b.days||0)-(a.days||0)),PC,d.length?`ממוצע ${Math.round(d.reduce((a,p)=>a+p.days,0)/d.length)} ימים בתהליך`:'')}).join('')}
    <div class="more-note">כל שלבי התהליך הפעילים נספרים אצל שניר, כי הוא זה שדוחף מול הספקים (החלטת אורל, 17.11).</div></div>`}

function kFeed(){const F=KPI.feed;if(!F)return `<div class="more-note">טוען…</div>`;
  const who=e=>e.kind.startsWith('meet')?[e.seller,e.mcoord]:[e.coord,e.rep];
  const L=KPI.fwho==='all'?F:F.filter(e=>who(e).includes(KPI.fwho)||(KPI.fwho==='shon'&&(who(e).includes('omer')||who(e).includes('michal'))));
  const txt=e=>{
    if(e.kind==='status'){const r=kReason(e);return `סטטוס: ${e.from?kSt(e.from)+' ← ':''}<b>${kSt(e.to)}</b>${r?` · <small>${r}</small>`:''}`}
    if(e.kind==='meet_new')return `נקבעה פגישה ל-<b>${kWhen(e.mstart)}</b>`;
    if(e.kind==='meet_status'){const r=kPick('reason_nobuy',e.noBuy)||kPick('reason_cancel',e.cancel);return `פגישה: ${kMst(e.from)} ← <b>${kMst(e.to)}</b>${r?` · <small>${r}</small>`:''}`}
    if(e.kind==='process')return `תהליך: ${kPick('process',e.from)||'—'} ← <b>${kPick('process',e.to)||'—'}</b>`;
    if(e.kind==='noans')return `אין מענה: ${esc(e.from||'0')} ← <b>${esc(e.to||'0')}</b>`;
    return esc(e.kind)};
  const people=[['all','כולם'],['shiran','תמרה'],['dana','מור'],['yossi','שניר'],['shon','שון']];
  return `<div class="seg" style="flex-wrap:wrap;margin-bottom:8px">${people.map(p=>`<button type="button" data-k="fwho" data-v="${p[0]}" class="${KPI.fwho===p[0]?'on':''}">${p[1]}</button>`).join('')}</div>
   <div class="k-feed">${L.length?L.map(e=>`<div class="k-ev"><div class="k-ev-h">${kLead(e.lead,e.name)}<small>${kWhen(e.at)}</small></div><div>${txt(e)}</div><small>${who(e).filter(Boolean).map(kWho).join(' · ')||'לא משויך'}</small></div>`).join(''):'<div class="more-note">אין עדכונים</div>'}</div>`}

function kLoad(){if(KPI.loading)return;KPI.loading=true;KPI.err='';
  if(!KPI.to)KPI.to=TODAY_ISO;
  Promise.all([__LIVE.mgrKpis(KPI.from,KPI.to),__LIVE.mgrFeed(KPI.from,400),__LIVE.vcMetrics(KPI.from,KPI.to).then(v=>{KPI.vcErr='';return v},e=>{KPI.vcErr=String(e&&e.message||e);return null}),__LIVE.vcLastCalls().catch(()=>null)]).then(([d,f,v,lc])=>{KPI.data=d;KPI.feed=f;KPI.vc=v;KPI.last=lc;KPI.at=Date.now()},e=>{KPI.err=String(e&&e.message||e)}).finally(()=>{KPI.loading=false;if(cur()==='kpi')render()})}
function vKpi(){if(!KPI.to)KPI.to=TODAY_ISO;
  if(!KPI.data&&!KPI.loading&&!KPI.err)kLoad();
  clearInterval(KPI.timer);KPI.timer=setInterval(()=>{if(cur()!=='kpi'){clearInterval(KPI.timer);return}if(document.querySelector('.k-row[open]'))return;kLoad()},60000);
  const tabs=[['all','כל המוקד'],['shiran','תמרה · מתאמת פגישות'],['dana','מור · פגישות מכירה'],['yossi','שניר · תכנון פיננסי וסגירה'],['shon','שון · מתאם + פגישות']];
  const D=KPI.data;
  const body=KPI.err?`<div class="nudge">הנתונים לא נטענו (${esc(KPI.err)}). רק מנהל עם אימות דו-שלבי רואה את המסך הזה.</div>`:!D?`<div class="more-note">טוען נתוני אמת מפיירברי…</div>`:
    (['all','shiran','shon'].includes(KPI.tab)?`<h2 class="sec-t" style="margin-top:0">${ic('clock',16)} כמה זמן בלי שיחה יוצאת</h2><div class="card" style="margin-bottom:14px">${kIdle(KPI.tab==='all'?['shiran','omer']:KPI.tab==='shon'?['omer']:['shiran'])}</div>`:'')+
    `<h2 class="sec-t" style="margin-top:0">${ic('phone',16)} זמן שיחה ושיחות (Voice Center)</h2><div class="card" style="margin-bottom:14px">${kCallBlock(KPI.tab==='shon'?'omer':KPI.tab)}</div>`+(
    KPI.tab==='all'?kTeam():KPI.tab==='shiran'?kCoord('shiran'):KPI.tab==='dana'?kSeller('dana'):KPI.tab==='yossi'?kSeller('yossi')+kShelf():
    `<h2 class="sec-t">כמתאם פגישות</h2>${kCoord('omer')}<h2 class="sec-t">כאיש מכירות בפגישות</h2>${kSeller('michal')}`);
  return `<div class="head fade-in"><div><h1>מדדי צוות</h1><p>נתוני אמת מפיירברי (מסונכרן כל 5 דקות, קריאה בלבד)${KPI.at?' · נטען '+kWhen(KPI.at):''}. לחיצה על מספר פותחת את הרשומות שמאחוריו.</p></div>
    <div class="acts k-range"><label>מתאריך <input type="date" data-k="from" value="${KPI.from}"></label><label>עד <input type="date" data-k="to" value="${KPI.to}"></label><button class="btn" data-k="reload">${ic('log')}רענון</button></div></div>
   <div class="k-grid"><div class="k-main"><div class="seg" style="flex-wrap:wrap;margin-bottom:12px">${tabs.map(t=>`<button type="button" data-k="tab" data-v="${t[0]}" class="${KPI.tab===t[0]?'on':''}">${t[1]}</button>`).join('')}</div>${body}</div>
   <aside class="k-side card"><div class="card-head"><div><h3>${ic('bolt',16)} כל עדכוני הסטטוס</h3><p class="more-note" style="padding:0;text-align:start">כל שינוי בלידים, בפגישות ובתהליך, של כולם. מתרענן כל דקה.</p></div></div>${kFeed()}</aside></div>`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-k]');if(!b||b.tagName==='INPUT')return;const k=b.dataset.k;
  if(k==='open'){e.preventDefault();if(S.leads.some(l=>l.id===b.dataset.id))openLead(b.dataset.id);else toast('הליד הזה לא נמצא במערכת');return}
  if(k==='fbx'){e.preventDefault();kFbx(b);return}
  if(k==='tab'){KPI.tab=b.dataset.v;render();return}
  if(k==='fwho'){KPI.fwho=b.dataset.v;render();return}
  if(k==='reload'){KPI.data=null;KPI.feed=null;kLoad();render()}});
document.addEventListener('change',e=>{const t=e.target;if(!t.dataset||!t.dataset.k)return;
  if((t.dataset.k==='from'||t.dataset.k==='to')&&/^\d{4}-\d{2}-\d{2}$/.test(t.value)){KPI[t.dataset.k]=t.value;KPI.data=null;KPI.feed=null;kLoad();render()}});
