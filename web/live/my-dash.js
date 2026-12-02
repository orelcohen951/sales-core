/* ---- live: "הדשבורד שלי" - the personal home screen each team member lands on after login (Orel 2026-11-17) ----
   Real numbers only, the logged-in person's own Fireberry rows (my_kpis RPC, 0026; filtered on the server by persona).
   Reuses the manager KPI renderers (mgr-kpi.js) on that data, so every number means exactly what it means on the manager's
   "מדדי צוות" screen and opens to the records behind it. Managers (Orel, Or, Tohar) keep the manager home.
   What each one sees (Orel's picks, 17.11):
     Tamara / Shon : "handle now" list, meetings they set, the call center's month vs. the Fireberry telemeeting targets (whole center)
     Mor           : meetings today + tomorrow, her meetings with statuses and reasons, conversion to a support agreement (no targets)
     Snir          : meetings today + tomorrow, planning meetings (type 307) apart from first meetings, supplier board (no targets) */
var MD={data:null,agr:null,as:'shiran',center:null,coord:'',range:'week',loading:false,err:'',at:0,timer:null};
var MD_TYPE={'301':'אפיון ראשונית','307':'תכנון פיננסי','305':'ZOOM','302':'FOLLOWUP','100':'כללית'};
function mdIso(d){return KPI_DAY.format(d)}
function mdWeekStart(){const d=new Date(TODAY_ISO+'T12:00:00');d.setDate(d.getDate()-d.getDay());return mdIso(d)}   // Sunday
function mdMonthStart(){return TODAY_ISO.slice(0,8)+'01'}
function mdFrom(r){return r==='day'?TODAY_ISO:r==='week'?mdWeekStart():mdMonthStart()}
// whose dashboard: your own, or (managers) the team member picked at the top
function mdWho(){return isMgr()?MD.as:ME.id}
function mdRole(){return user(mdWho()).role}
function mdLoad(){if(MD.loading)return;MD.loading=true;MD.err='';
  const from=[mdWeekStart(),mdMonthStart()].sort()[0];   // month + week loaded once; the range buttons only filter
  // Mor (Orel 23.11): support agreements = the company count, like the home tile and the team table (falls back to her own meetings)
  const agr=mdWho()==='dana'&&__LIVE.myAgr?__LIVE.myAgr(mdMonthStart(),TODAY_ISO,isMgr()?MD.as:null).catch(()=>null):null;
  Promise.all([__LIVE.myKpis(from,TODAY_ISO,isMgr()?MD.as:null),mdRole()==='coord'||mdWho()==='michal'?__LIVE.centerMonth().catch(()=>null):null,agr])
   .then(([d,c,a])=>{MD.data=d;MD.center=c;MD.agr=a;MD.at=Date.now()},e=>{MD.err=String(e&&e.message||e)})
   .finally(()=>{MD.loading=false;if(cur()==='mydash')render()})}
// run a KPI renderer on a subset of my meetings (Snir: planning meetings apart from first meetings)
function mdWithMeets(keep,html){const D=KPI.data,all=D.meets;D.meets=all.filter(keep);try{return html()}finally{D.meets=all}}
function mdHm(t){return new Date(t).toLocaleTimeString('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'})}
function mdUpcoming(id){const D=KPI.data,now=Date.now(),t1=new Date(TODAY_ISO+'T12:00:00');t1.setDate(t1.getDate()+1);const tom=mdIso(t1);
  const L=(D.meets||[]).filter(m=>m.seller===id&&m.start&&[TODAY_ISO,tom].includes(kDay(m.start))&&!['2','11'].includes(m.status)).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
  const day=m=>kDay(m.start)===TODAY_ISO?'היום':'מחר';
  return `<h2 class="sec-t" style="margin-top:0">${ic('cal',16)} הפגישות שלי היום ומחר</h2><div class="card" style="margin-bottom:14px">${L.length?kList(L,[['מתי',m=>day(m)+' '+mdHm(m.start)+(Date.parse(m.start)<now&&m.status==='3'?' <span class="chip late">לעדכן סטטוס</span>':'')],['לקוח',m=>kLead(m.lead,m.name)],['סוג',m=>esc(MD_TYPE[m.atype]||kPick('meet_type',m.atype)||'—')],['תיאם/ה',m=>kWho(m.coord)],['סטטוס',m=>kMst(m.status)],['מקור',m=>esc(m.src||'—')]]):'<div class="more-note">אין פגישות היום ומחר בפיירברי.</div>'}</div>`}
// my meetings this week / this month at a glance (Mor, Snir)
function mdWeek(id,keep){const D=KPI.data,now=Date.now(),w0=mdWeekStart(),m0=mdMonthStart(),M=(D.meets||[]).filter(m=>m.seller===id&&(!keep||keep(m)));
  const inW=m=>kDay(m.start)>=w0,inM=m=>kDay(m.start)>=m0,past=m=>Date.parse(m.start)<=now,res=m=>['8','9','10','1'].includes(m.status);
  const wk=M.filter(inW),wkUp=wk.filter(m=>!past(m)&&m.status==='3'),wkHeld=wk.filter(m=>past(m)&&res(m)),mo=M.filter(m=>inM(m)&&past(m)&&res(m)),won=mo.filter(m=>m.status==='9');
  return `<div class="grid g-4 stagger" style="margin-bottom:14px">${kKpi(wk.length,'פגישות השבוע',`${wkHeld.length} התקיימו · ${wkUp.length} עוד לפניי`)}${kKpi(mo.length,'התקיימו החודש','')}${MD.agr&&id==='dana'&&!keep?kKpi(MD.agr.total,'הסכמי ליווי החודש',`כמו בדשבורד החברה · ${(MD.agr.own||[]).length} מהם בבעלותך`):kKpi(won.length,'חתמו על הסכם ליווי החודש','סטטוס "הגיע וחתם"')}${kKpi(kPct(won.length,mo.length),'המרה להסכם ליווי החודש',`${won.length} מתוך ${mo.length} שהתקיימו`)}</div>`}
// The call center's month against the Fireberry telemeeting board (Orel: the targets are for the whole center, Mor and Snir have none).
function mdTele(){const C=MD.center;if(!C)return `<div class="more-note">יעדי המוקד לא נטענו. לחצו רענון.</div>`;const t=(typeof TELE_T!=='undefined'?TELE_T:{callsM:1500,setM:140,heldM:50});
  const d=new Date(TODAY_ISO+'T12:00:00'),dim=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),pace=Math.round(d.getDate()/dim*100);
  const row=(n,v,g,mine)=>{v=+v||0;const p=Math.min(100,Math.round(v/g*100)),need=Math.round(g*d.getDate()/dim),ps=paceState(v,g*d.getDate()/dim);return uiTile({title:n,value:v,raw:v,target:g,pace:pace,tone:ps?ps.cls:'',chip:ps?ps.i+' '+ps.t:'',chipTone:ps?ps.chg:'flat',details:`${p}% מהיעד · בקצב היום צריך ${need.toLocaleString('he-IL')}${mine!=null?` · שלי: ${mine}`:''}`})};
  const m0=mdMonthStart(),mine=(KPI.data.meets||[]).filter(m=>m.coord===MD.coord&&kDay(m.created)>=m0&&(!m.atype||m.atype==='301')).length;
  return `<h2 class="sec-t">${ic('target',16)} המוקד החודש מול היעד</h2><div class="card tele-t" style="margin-bottom:14px"><div class="grid g-4" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
    ${row('שיחות יוצאות של המוקד (Voice Center)',C.dials,t.callsM)}${row('פגישות אפיון שנקבעו',C.m_set,t.setM,mine)}${row('פגישות אפיון שהתקיימו',C.m_held,t.heldM)}</div>
    <p class="fine-s">יעדי לוח הטלמיטינג בפיירברי, לכל המוקד ביחד (תמרה ושון). פגישות מסוג "פגישת אפיון ראשונית", כמו בלוח הבקרה. הקו הדק מראה איפה צריך להיות היום.</p></div>`}
// (until 2026-11-22) "לטפל עכשיו": every open lead of mine; Orel 22.11 replaced it with the leads a manager hands over (lead-assign.js laMine)
// kept as the fallback only: (status חדש / בוצעה שיחה ראשונית / תיאום מחדש), whatever its date
function mdNow(coord){const O=(KPI.data.open||[]).filter(l=>l.coord===coord),now=Date.now(),n=l=>/^\d+$/.test(l.noans||'')?+l.noans:0;
  const age=l=>{const h=Math.floor((now-Date.parse(l.created))/36e5);return h<48?h+' שעות':Math.floor(h/24)+' ימים'};
  const last=l=>{const t=[l.lastCall,l.lastNote].filter(Boolean).sort().pop();return t?kWhen(t):'—'};
  const fresh=O.filter(l=>l.status==='6'&&!n(l)&&!l.calls&&!l.notes).sort((a,b)=>Date.parse(b.created)-Date.parse(a.created));
  const noans=O.filter(l=>l.status==='6'&&!fresh.includes(l)).sort((a,b)=>n(a)-n(b)||Date.parse(b.created)-Date.parse(a.created));
  const fol=O.filter(l=>l.status!=='6').sort((a,b)=>Date.parse(a.changed||a.created)-Date.parse(b.changed||b.created));
  const C=[['ליד',l=>kLead(l.id,l.name)],['נכנס לפני',age],['מונה אין מענה',l=>n(l)],['שיחות',l=>l.calls||0],['פעולה אחרונה',last],['מקור',l=>esc(l.src||'—')]];
  return `<h2 class="sec-t" style="margin-top:0">${ic('bolt',16)} לטפל עכשיו</h2><div class="card" style="margin-bottom:14px">
    ${kRow('חדשים בלי אף ניסיון',fresh,C,'אין מונה, אין שיחה ואין הערה','late')}
    ${kRow('חדשים באין מענה',noans,C,'ממוינים מהכי מעט ניסיונות','warm')}
    ${kRow('פולואפ ותיאום מחדש',fol,[...C,['סטטוס',l=>kSt(l.status)],['סיבה',l=>kPick('reason_first',l.rFirst)||'—']],'הוותיקים למעלה')}
    <div class="more-note">כל הלידים הפתוחים שמשויכים אליך בפיירברי, מכל תאריך. מתעדכן כל 5 דקות.</div></div>`}
// 2026-11-30 (Orel): "לידים שנכנסו היום" on the coordinator's dashboard. Every lead whose entry day (Fireberry "נוצר בתאריך",
// or the inquiry day of a returning lead, nlEntry in new-leads.js) is today in Israel, whatever its status is now, so a lead
// that already moved on (no answer, follow-up, meeting set) stays on the list until midnight. Built from the loaded leads
// (S.leads), which live-sync.js refreshes from the server every 30 seconds; this screen redraws every minute.
function mdTodayLeads(coord){
  if(typeof nlEntry!=='function')return '';
  const t=nlToday(),pool=isMgr()?S.leads.filter(l=>l.coord===coord):myLeads();
  const L=pool.map(l=>[l,nlEntry(l)]).filter(([,w])=>w&&w.day===t).sort((a,b)=>a[1].key<b[1].key?1:a[1].key>b[1].key?-1:0);
  const moved=L.filter(([l])=>(typeof ssCur==='function'?ssCur(l):'new')!=='new').length;
  return `<h2 class="sec-t" style="margin-top:0">${ic('bolt',16)} לידים שנכנסו היום <small style="font-weight:400">${nlDate(t)}</small></h2><div class="card md-today" style="margin-bottom:14px">
    <div class="grid g-4">${kKpi(L.length,'נכנסו היום','מתאפס בחצות')}${kKpi(moved,'כבר עברו סטטוס','נשארים ברשימה')}${kKpi(L.length-moved,'עדיין ליד חדש','')}</div>
    ${L.length?`<div class="tbl-wrap"><table><thead><tr><th>נכנס</th><th>לקוח</th><th>מקור</th><th>סטטוס עכשיו</th><th>יועץ</th><th></th></tr></thead><tbody>
    ${L.map(([l,w])=>`<tr data-client="${esc(l.id)}"><td>${w.time||'—'}</td>
     <td><div class="nm"><span class="ava" style="background:${src(l.source).c}33">${initials(l.name)}</span><div><b>${esc(l.name)}</b>${nlRet(l)?' <span class="chip">פנייה חוזרת</span>':''}<small>${esc(l.phone||'')}</small></div></div></td>
     <td>${esc(nlSrc(l))}</td><td>${ssChip(l)}</td><td>${l.rep?esc(rep(l.rep).name):'—'}</td>
     <td class="td-card"><button type="button" class="mini-open" data-client="${esc(l.id)}">כרטיס לקוח ←</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="more-note">עוד לא נכנסו לידים היום.</div>'}
    <div class="more-note">כל ליד שנכנס היום נשאר כאן גם אחרי שינוי סטטוס. לידים חדשים מפיירברי נוספים לבד תוך כדקה.</div></div>`}
// meetings I set in the chosen range: how far ahead, with whom, from which source
function mdSet(coord){const D=KPI.data,L=(D.meets||[]).filter(m=>m.coord===coord&&kInR(m.created)).sort((a,b)=>Date.parse(b.created)-Date.parse(a.created));
  const ahead=m=>m.created&&m.start?(Date.parse(m.start)-Date.parse(m.created))/864e5:null,lt=L.map(ahead).filter(x=>x!=null&&x>=0),avg=lt.length?lt.reduce((a,b)=>a+b,0)/lt.length:null;
  const up=(D.meets||[]).filter(m=>m.coord===coord&&m.start&&Date.parse(m.start)>Date.now()&&m.status==='3').sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
  const C=[['ליד',m=>kLead(m.lead,m.name)],['נקבעה',m=>kWhen(m.created)],['הפגישה',m=>kWhen(m.start)],['ימים קדימה',m=>{const x=ahead(m);return x==null?'—':x.toFixed(1)}],['עם',m=>kWho(m.seller)],['סטטוס',m=>kMst(m.status)],['מקור',m=>esc(m.src||'—')]];
  return `<h2 class="sec-t">${ic('cal',16)} פגישות שקבעתי</h2><div class="card" style="margin-bottom:14px">
    <div class="grid g-4">${kKpi(L.length,'פגישות שקבעתי',MD.range==='day'?'היום':MD.range==='week'?'השבוע':'החודש')}${kKpi(avg==null?'—':avg.toFixed(1)+' ימים','בממוצע קדימה','כמה שפחות')}${kKpi(lt.filter(x=>x<=2).length,'ל-48 השעות הקרובות','')}${kKpi(up.length,'עתידיות שקבעתי','ב-8 הימים הקרובים')}</div>
    ${kRow('כל הפגישות שקבעתי',L,C,'','ok')}${kReasons(L,m=>m.src||'—').map(([r,x])=>`<div class="k-sub">${esc(r)}: <b>${x.length}</b></div>`).join('')}
    ${kRow('עתידיות שקבעתי',up,C)}</div>`}
function mdBody(){const id=mdWho(),D=KPI.data,LA=typeof laMine==='function'?laMine(id):'';
  if(MD.err)return `<div class="nudge">הנתונים לא נטענו (${esc(MD.err)}). נסו לרענן.</div>`;
  if(!D)return LA+`<div class="more-note">טוען את הנתונים שלך מפיירברי…</div>`;
  if(mdRole()==='coord'||id==='michal'){const c=MD.coord=id==='michal'?'omer':id;   // Shon: one person, two personas
    return mdTodayLeads(c)+(LA||mdNow(c))+mdSet(c)+mdTele()+((D.meets||[]).some(m=>m.seller==='michal')?`<h2 class="sec-t">הפגישות שלי כאיש מכירות</h2>${kSeller('michal')}`:'')}
  // Snir (Orel 2026-11-24): two dashboards. First the financial planner's (snir-dash.js: clients in support, drafts, signed
  // agreements, יד 1 / יד 2, closings vs his target, conversion per quarter, time per track, the supplier board), then the
  // sales rep's: his first / Zoom meetings and their conversion to a support agreement, like Mor's.
  if(id==='yossi'){const plan=m=>m.atype==='307';
    return LA+sdSearch('md')+`<div class="sd-band"><h2 class="sec-t" style="margin-top:0">${ic('wallet',16)} דשבורד מתכנן פיננסי</h2><small>לקוחות בליווי וסגירות</small></div>${sdPlanner(id)}
     <h2 class="sec-t">${ic('cal',16)} פגישות תכנון פיננסי</h2>${mdWeek(id,plan)}
     <div class="sd-band"><h2 class="sec-t">${ic('trophy',16)} דשבורד נציג מכירות</h2><small>פגישות אפיון וזום, והמרה להסכם ליווי</small></div>
     ${mdUpcoming(id)}${mdWeek(id,m=>!plan(m))}${mdWithMeets(m=>!plan(m),()=>kSeller(id))}`}
  return LA+mdUpcoming(id)+`<h2 class="sec-t">${ic('trophy',16)} הפגישות שלי והמרה להסכם ליווי</h2>${mdWeek(id)}${kSeller(id)}`}
// managers: the side menu this team member sees (same groups and order as their real menu, nav-groups.js)
function mdMenu(){const r=mdRole(),u=user(mdWho());
  return `<details class="card md-menu" open style="margin-bottom:14px"><summary><b>${ic('kanban',15)} התפריט ש${esc(u.name.split(' ')[0])} רואה</b> <small>(${navGroups(r,u).reduce((n,g)=>n+g[1].length,0)} מסכים · יומן ומשימות נפתחים מכפתורים בדשבורד)</small></summary>
    <div class="md-menu-g">${navGroups(r,u).map(([g,items])=>`<div><div class="nav-label">${esc(g)}</div>${items.map(v=>`<div class="md-menu-i">${ic(v.ic,15)} ${esc(v.name)}</div>`).join('')}</div>`).join('')}</div>
    ${u.alt?`<div class="more-note">יש לו גם כפתור "עבור לתפקיד ${r==='coord'?'מכירות':'מתאם'}" שמחליף לתפריט השני.</div>`:''}</details>`}
function vMyDash(){
  // the first render runs before the appended files (mgr-kpi.js, this file) have set their vars: draw again right after
  if(!KPI||!MD||!KPI_DAY||!SUP){setTimeout(()=>{if(cur()==='mydash')render()},0);return `<div class="more-note">טוען…</div>`}
  if(!MD.data&&!MD.loading&&!MD.err)mdLoad();
  // the KPI renderers read KPI.data / KPI.from / KPI.to: lend them this screen's data while drawing, then put the manager screen's back
  const keep=[KPI.data,KPI.from,KPI.to];KPI.data=MD.data;KPI.to=TODAY_ISO;KPI.from=mdFrom(MD.range);
  clearInterval(MD.timer);MD.timer=setInterval(()=>{if(cur()!=='mydash'){clearInterval(MD.timer);return}if(document.querySelector('.k-row[open],.sup-form,.sup-add'))return;mdLoad()},60000);
  const R=[['day','היום'],['week','השבוע'],['month','החודש']];
  return `<div class="head fade-in"><div><h1>${isMgr()?'הדשבורד של '+esc(user(mdWho()).name):'שלום '+esc(ME.name.split(' ')[0])}</h1><p>${isMgr()?'בדיוק מה שהעובד רואה אחרי הכניסה':'הנתונים שלך בלבד'}, מפיירברי${MD.at?' · עודכן '+kWhen(MD.at):''}. לחיצה על מספר פותחת את הלקוחות שמאחוריו.</p></div>
    <div class="acts">${isMgr()?`<div class="seg">${[['shiran','תמרה'],['omer','שון'],['dana','מור'],['yossi','שניר']].map(p=>`<button type="button" data-md="as" data-v="${p[0]}" class="${MD.as===p[0]?'on':''}">${p[1]}</button>`).join('')}</div>`:''}<div class="seg">${R.map(r=>`<button type="button" data-md="range" data-v="${r[0]}" class="${MD.range===r[0]?'on':''}">${r[1]}</button>`).join('')}</div>${typeof payVisible==='function'&&payVisible(user(mdWho()))?(isMgr()?`<button type="button" class="btn" data-payof="${mdWho()==='michal'&&!paySellerOk()?'omer':mdWho()}">${ic('wallet')}השכר של ${esc(user(mdWho()).name.split(' ')[0])}</button>`:`<a class="btn" href="#goal">${ic('target')}היעד שלי</a>`):''}<a class="btn" href="#cal">${ic('cal')}יומן</a><a class="btn" href="#tasks">${ic('tasks')}משימות להיום</a><button class="btn" data-md="reload">${ic('log')}רענון</button></div></div>
   ${typeof vaPicker==='function'?vaPicker():''}
   ${isMgr()?mdMenu():''}
   ${(()=>{try{return mdBody()}finally{[KPI.data,KPI.from,KPI.to]=keep}})()}`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-md]');if(!b)return;
  if(b.dataset.md==='range'){MD.range=b.dataset.v;render();return}
  if(b.dataset.md==='as'){MD.as=b.dataset.v;MD.data=null;MD.agr=null;MD.center=null;MD.err='';mdLoad();render();return}
  if(b.dataset.md==='reload'){MD.data=null;SUP.data=null;mdLoad();if(typeof sdLoad==='function'&&mdWho()==='yossi'){sdLoad(true);trkLoad(true)}render()}});
