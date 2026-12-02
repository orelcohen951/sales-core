/* ---- live: analytics on real Fireberry facts (FBA from the fb_analytics RPC, managers only) ----
   L rows: [created day, source index, flags, enrolled day, closed day, dropped day]
   flags: 1 contacted, 2 meeting, 4 arrived, 8 enrolled, 16 closed (סגר דירה), 32 dropped (נפל מליווי), 64 invalid, 128 not relevant
   M rows: [meeting day, Fireberry meeting status, seller, coordinator]; 1 held, 9 held+signed, 10 held+not signed, 2 cancelled, 3 set */
var FB_COLORS=['#2aa7d8','#0d6b62','#e58f6b','#7a6fd0','#d4a72c','#3c8d5a','#c75b8e','#5b7c99','#9c6b3f','#4fb3a5','#b5543c','#6f8a92'];
var qRange='all';
function fbColor(i){return FB_COLORS[i%FB_COLORS.length]}
function fbAt(){try{return new Date(FBA.at).toLocaleString('he-IL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})}catch(_){return ''}}
function fbRange(a,b){const o=[],d=new Date(a+'T00:00'),e=new Date(b+'T00:00');while(d<=e){o.push(iso(d));d.setDate(d.getDate()+1)}return o}
function fbAdd(s,n){const d=new Date(s+'T00:00');d.setDate(d.getDate()+n);return iso(d)}
// every calendar day (leads also come in on Friday and Saturday)
// 'm:YYYY-MM' = one whole month (this month: up to today), from the month picker
function fbMonthDays(r){const ym=r.slice(2),[yy,mm]=ym.split('-').map(Number),last=iso(new Date(yy,mm,0));return fbRange(ym+'-01',last<TODAY_ISO?last:TODAY_ISO)}
function fbMonthLabel(r){const n=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'][+r.slice(7,9)-1];return n+' '+r.slice(2,6)}
// months for the picker: 1.5.26 (start of the verified data) up to last month, newest first
function fbMonths(){const o=[];let d=new Date(TODAY.getFullYear(),TODAY.getMonth()-1,1);while(iso(d)>='2026-05-01'){o.push('m:'+iso(d).slice(0,7));d=new Date(d.getFullYear(),d.getMonth()-1,1)}return o}
function fbDays(r){const y=TODAY.getFullYear(),m=TODAY.getMonth();
  if(r&&r.startsWith('m:'))return fbMonthDays(r);
  if(r==='today')return [TODAY_ISO];
  if(r==='week')return fbRange(weekStart,TODAY_ISO);
  if(r==='prev')return fbRange(iso(new Date(y,m-1,1)),iso(new Date(y,m,0)));
  if(r==='90')return fbRange(fbAdd(TODAY_ISO,-89),TODAY_ISO);
  if(r==='all')return null;
  return fbRange(iso(new Date(y,m,1)),TODAY_ISO)}
function fbCompare(r){const y=TODAY.getFullYear(),m=TODAY.getMonth();
  if(r&&r.startsWith('m:')){const [yy,mm]=r.slice(2).split('-').map(Number);return fbRange(iso(new Date(yy,mm-2,1)),iso(new Date(yy,mm-1,0)))}
  if(r==='today')return [fbAdd(TODAY_ISO,-1)];
  if(r==='week'){const n=fbDays('week').length;return fbRange(fbAdd(weekStart,-7),fbAdd(weekStart,n-8))}
  if(r==='prev')return fbRange(iso(new Date(y,m-2,1)),iso(new Date(y,m-1,0)));
  if(r==='all')return [];
  const last=new Date(y,m,0).getDate();return fbRange(iso(new Date(y,m-1,1)),iso(new Date(y,m-1,Math.min(TODAY.getDate(),last))))}
function fbU(T,id){return T.U[id]||{c:{a:0,b:0,c:0},s:{a:0,b:0,c:0}}}
function fbSum(days){let T0v=false;
  const set=days?new Set(days):null,inR=d=>!!d&&(!set||set.has(d)),by={};
  const row=d=>by[d]||(by[d]={day:d,leads:0,contacted:0,calls:0,scheduled:0,attended:0,cancelled:0,noshow:0,enrolled:0,signed:0,dealCancel:0,revenue:null,speed:0,cycle:0});
  (days||[]).forEach(row);
  const c={leads:0,contacted:0,meet:0,arrived:0,enrolled:0,closed:0,dropped:0,invalid:0,notrel:0},src={},U={};let cyS=0,cyN=0;
  FBA.L.forEach(x=>{const cd=x[0],si=x[1],f=x[2],ed=x[3],cl=x[4],dd=x[5];
    if(inR(cd)){const r=row(cd);r.leads++;if(f&1)r.contacted++;
      c.leads++;if(f&1)c.contacted++;if(f&2)c.meet++;if(f&4)c.arrived++;if(f&8)c.enrolled++;if(f&16)c.closed++;if(f&32)c.dropped++;if(f&64)c.invalid++;if(f&128)c.notrel++;
      const s=src[si]||(src[si]={i:si,ld:0,inv:0,nr:0,ct:0,sch:0,att:0,sg:0,cl:0});s.ld++;if(f&1)s.ct++;if(f&64)s.inv++;if(f&128)s.nr++;if(f&2)s.sch++;if(f&4)s.att++;if(f&8)s.sg++;if(f&16)s.cl++}
    if(inR(ed)){row(ed).enrolled++;const a=Date.parse(ed),b=Date.parse(cd);if(a>=b){cyS+=(a-b)/864e5;cyN++}}
    if(inR(cl))row(cl).signed++;
    if(inR(dd))row(dd).dealCancel++});
  FBA.M.forEach(x=>{const d=x[0],st=x[1];if(!inR(d))return;const r=row(d),held=st==='1'||st==='9'||st==='10';
    r.scheduled++;if(held)r.attended++;if(st==='2')r.cancelled++;if(st==='3'&&d<TODAY_ISO)r.noshow++;
    [[x[2],'s'],[x[3],'c']].forEach(([u,k])=>{if(!u)return;const q=U[u]||(U[u]={c:{a:0,b:0,c:0},s:{a:0,b:0,c:0}});q[k].a++;if(held)q[k].b++;if(st==='9')q[k].c++})});
  T0v=fbVerified(by,inR,row,U);
  // revenue before VAT (Orel's definition, company-dash.js CD_PRICE): support agreement 5,770 + apartment bought 24,000
  if(T0v&&typeof CD_PRICE!=='undefined')Object.values(by).forEach(r=>r.revenue=r.enrolled*CD_PRICE.agr+r.signed*CD_PRICE.deal);
  const T={fb:1,v:T0v,days:days?days.length:0,calls:0,speed:0,revenue:null,c,U};
  T.rows=Object.values(by).sort((a,b)=>a.day<b.day?-1:1);
  ['leads','contacted','scheduled','attended','cancelled','noshow','enrolled','signed','dealCancel'].forEach(k=>T[k]=T.rows.reduce((a,r)=>a+r[k],0));
  if(T0v&&typeof CD_PRICE!=='undefined')T.revenue=T.rows.reduce((a,r)=>a+(r.revenue||0),0);
  T.cycle=cyN?Math.round(cyS/cyN):0;T.net=T.enrolled-T.dealCancel;
  T.src=Object.values(src).sort((a,b)=>b.ld-a.ld);
  return T}
// meetings, support agreements and apartments bought: the same verified Fireberry data as the dashboard tiles
// (company_dash: type-301 meetings, deals 1016), so every screen shows the same numbers.
// scheduled = meetings created (booked) that day; attended / cancelled / not updated = by the meeting's own date;
// enrolled = support agreements (deal created, linked meeting "הגיע וחתם"); signed = apartments bought (יד 1 + יד 2, not dropped)
function fbVerified(by,inR,row,U){
  const D=(typeof cdDataNow==='function')?cdDataNow():null;if(!D||!D.mp||!D.days)return false;
  const ks=['scheduled','attended','cancelled','noshow','enrolled','signed'];
  // the FBA meeting counts above are replaced, not added to
  Object.values(by).forEach(r=>ks.forEach(k=>r[k]=0));
  Object.keys(U).forEach(k=>delete U[k]);
  const add=(d,k,n)=>{if(d&&inR(d))row(d)[k]+=n};
  const ag=D.days.agr||{};for(const d in ag)add(d,'enrolled',ag[d]);
  ['y1all','y2all'].forEach(h=>{const o=D.days[h]||{};for(const d in o)add(d,'signed',o[d])});
  const q=(u)=>U[u]||(U[u]={c:{a:0,b:0,c:0},s:{a:0,b:0,c:0}});
  D.mp.forEach(([dc,ds,st,seller,coord])=>{const held=st==='8'||st==='9'||st==='10';
    if(dc&&inR(dc)){row(dc).scheduled++;if(coord)q(coord).c.a++}
    if(ds&&inR(ds)){const r=row(ds);if(held)r.attended++;if(st==='2')r.cancelled++;if(st==='3'&&ds<TODAY_ISO)r.noshow++;
      if(coord){if(held)q(coord).c.b++;if(st==='9')q(coord).c.c++}
      if(seller){q(seller).s.a++;if(st==='9')q(seller).s.c++}}});
  return true}
function fbMonthPick(){const ms=fbMonths(),on=/^m:/.test(anaRange);
  return `<label class="ana-month${on?' on':''}"><span>חודש:</span><select data-anam="1" aria-label="בחירת חודש">${on?'':'<option value="">בחירת חודש…</option>'}${ms.map(m=>`<option value="${m}"${m===anaRange?' selected':''}>${fbMonthLabel(m)}</option>`).join('')}</select></label>`}
document.addEventListener('change',e=>{const t=e.target;if(t&&t.dataset&&t.dataset.anam&&t.value){anaRange=t.value;if(typeof CD!=='undefined'&&CD)CD.dd=null;render()}});
function fbExtra(T){const K2=(i,v,l,h)=>`<div class="card kpi"><div class="ic">${ic(i,18)}</div><div class="val">${v}</div><div class="lbl">${l}</div><div class="hint">${h}</div></div>`;
  return `<h2 class="sec-t">מדדים נוספים</h2><div class="grid g-4 stagger">
   ${K2('log',T.cycle?T.cycle+' ימים':'—','זמן מליד להרשמה','ממוצע, מהיום שהליד נכנס ועד שנרשם לליווי')}
   ${K2('target',pf(pc(T.c.contacted,T.c.leads)),'שיעור יצירת קשר',`${T.c.leads-T.c.contacted} לידים נשארו "חדש" או "לא תקין"`)}
   ${K2('filter',pf(pc(T.c.invalid,T.c.leads)),'לידים לא תקינים',`${T.c.invalid} מתוך ${T.c.leads} · ועוד ${T.c.notrel} לא רלוונטיים`)}
   ${K2('trophy',T.net,'נרשמו נטו','נרשמו לליווי בתקופה, פחות מי שנפל מליווי')}</div>${typeof CD!=='undefined'&&typeof cdAnaCompare==='function'?cdAnaCompare(/^m:/.test(anaRange)?anaRange.slice(2):null):''}`}
// grade = real conversion against the average of the same period: 60% signing rate, 40% arrival rate
function fbQualityRows(days){const T=fbSum(days),t=T.c,aS=pc(t.enrolled,t.leads),aA=pc(t.arrived,t.leads);
  const rows=T.src.map(x=>{const sr=pc(x.sg,x.ld),ar=pc(x.att,x.ld),idx=(aS?sr/aS:0)*.6+(aA?ar/aA:0)*.4,ok=x.ld>=10;
    const grade=!ok?['—','']:idx>=1.3?['A','ok']:idx>=.9?['B','warm']:idx>=.5?['C','']:['D','late'];
    const name=String(FBA.S[x.i]??'');
    return {...x,name,sr,ar,ir:pc(x.inv+x.nr,x.ld),idx,ok,grade,
      // the shape other screens read (weekly report, marketing portal)
      s:{name:esc(name),c:fbColor(x.i)},n:x.ld,good:0,mid:0,bad:0,r:0,meet:x.att,signed:x.sg,eq:0,score:Math.round(idx*50),cost:0}});
  const big=rows.filter(r=>r.ok).sort((a,b)=>b.idx-a.idx||b.ld-a.ld);
  return big.concat(rows.filter(r=>!r.ok))}
function fbVQuality(){const days=fbDays(qRange),T=fbSum(days),t=T.c,Q=fbQualityRows(days),G=Q.filter(x=>x.ok),small=Q.filter(x=>!x.ok);
  const best=G[0],worst=G.filter(x=>x.ld>=20).slice(-1)[0]||G[G.length-1];
  const RQ=[['all','כל הזמן'],['90','3 חודשים'],['prev',PREV_NAME],['month',MONTH_NAME]];
  const fb=`משוב לקמפיינרים מ-My Side (${TODAY.toLocaleDateString('he-IL')}, ${RQ.find(r=>r[0]===qRange)[1]}):\n`+G.map(x=>`${x.name}: ציון ${x.grade[0]} · ${x.ld} לידים · ${pf(x.ir)} לא תקינים/לא רלוונטיים · ${pf(x.ar)} הגיעו לפגישה · ${pf(x.sr)} נרשמו לליווי`).join('\n')+(best&&worst?`\nלהגדיל: ${best.name}. לבדוק: ${worst.name}.`:'');
  return `<div class="head fade-in"><div><h1>איכות לידים לפי מקור</h1><p>לפי מה שקרה בפועל עם כל ליד בפיירברי, עודכן ${fbAt()}. הציון משווה כל מקור לממוצע: A הרבה מעליו, D הרבה מתחתיו.</p></div>
   <div class="acts"><div class="seg" role="tablist">${RQ.map(([k,n])=>`<button type="button" data-x="qrange" data-r2="${k}" class="${k===qRange?'on':''}">${n}</button>`).join('')}</div><button class="btn brand" data-x="lqsend">${ic('chat')}שליחת משוב לקמפיינרים</button></div></div>
  <div class="card brief fade-in"><div class="card-head" style="margin-bottom:8px"><div><h3>${ic('spark',16)} בשורה אחת</h3></div></div><ol>
   <li>${esc(`ממוצע: מתוך ${t.leads} לידים, ${pf(pc(t.arrived,t.leads))} הגיעו לפגישה ו-${pf(pc(t.enrolled,t.leads))} נרשמו לליווי. ${pf(pc(t.invalid+t.notrel,t.leads))} לא תקינים או לא רלוונטיים.`)}</li>
   ${best?`<li>${esc(`הכי טוב: ${best.name} (ציון ${best.grade[0]}): ${pf(best.ar)} הגיעו לפגישה ו-${pf(best.sr)} נרשמו, מתוך ${best.ld} לידים.`)}</li>`:''}
   ${worst&&worst!==best?`<li>${esc(`הכי חלש: ${worst.name} (ציון ${worst.grade[0]}): ${pf(worst.sr)} נרשמו ו-${pf(worst.ir)} לא תקינים או לא רלוונטיים, מתוך ${worst.ld} לידים. כדאי לבדוק את הקהל או המודעה.`)}</li>`:''}</ol></div>
  <div class="q-grid stagger" style="margin-top:16px">${G.map(x=>{const en=pc(x.sg,x.ld),at=pc(Math.max(0,x.att-x.sg),x.ld),bd=pc(x.inv+x.nr,x.ld);
    return `<div class="card qs"><div class="qs-h"><span class="grade ${x.grade[1]}">${x.grade[0]}</span><div><b>${esc(x.name)}</b><small>${x.ld} לידים · ${pf(pc(x.ct,x.ld))} נוצר קשר</small></div></div>
    <div class="qs-bar" title="נרשמו · הגיעו ולא נרשמו · לא תקין או לא רלוונטי"><span class="g" style="width:${en}%"></span><span class="m" style="width:${at}%"></span><span class="b" style="width:${bd}%"></span></div>
    <div class="qs-leg"><span>✅ ${x.sg} נרשמו</span><span>🤝 ${Math.max(0,x.att-x.sg)} הגיעו ולא נרשמו</span><span>⛔ ${x.inv+x.nr} לא תקין/רלוונטי</span></div>
    <div class="qs-k"><div><b>${pf(x.ar)}</b><small>הגיעו לפגישה</small></div><div><b>${pf(x.sr)}</b><small>נרשמו לליווי</small></div></div></div>`}).join('')||'<div class="empty">אין לידים בתקופה הזו</div>'}</div>
  ${small.length?`<p class="sub" style="margin-top:12px">מקורות עם פחות מ-10 לידים בתקופה (בלי ציון, מעט מדי נתונים): ${small.map(x=>`${esc(x.name)} (${x.ld} לידים, ${x.sg} נרשמו)`).join(' · ')}</p>`:''}
  <textarea class="msg" id="lqMsg" style="margin-top:16px" aria-label="נוסח המשוב">${esc(fb)}</textarea>`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-x="qrange"]');if(!b)return;qRange=b.dataset.r2;render()});
