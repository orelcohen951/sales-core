/* ---- live: "השכר שלי" on real data (Orel 2026-11-21: "לכולם חוץ מטוהר") ----
   The demo's pay screen (vPay, coordPay, payCoach, the "מה אם?" simulator) stays 1:1. Only its inputs change:
   for a meeting coordinator (Tamara shiran, Shon omer) M(id) of this month is built from their own Fireberry meetings
   (__LIVE.myKpis -> my_kpis, 0026; the server returns only the person's own rows, or any one person for a manager).
     תיאומים        = meetings this person set this month (created this month), any type but תכנון פיננסי (307)
     פגישות שהגיעו  = their meetings that took place this month: status התקיימה / פולואפ / הגיע וחתם / הגיע ולא חתם
     עסקאות מתיאום  = of those, "הגיע וחתם" (signed a support agreement); a ZOOM meeting (305) counts as "עסקה דרך זום"
     שעות           = 166 planned (Excel); the person or a manager can update the month's hours any time (pay_hours, 0056)
   Sellers (Mor, Snir, Shon as a seller): the demo's seller model is a made-up placeholder. Until Orel gives the real one
   (S.pay.seller.real), their pay screen says so instead of showing invented numbers, and Shon's opens his coordinator pay. */
var PAYL={k:{},at:{},busy:{},err:{},hrs:null,hrsBusy:false};
var PAY_HELD=['1','8','9','10'];
function paySellerOk(){return !!(S.pay&&S.pay.seller&&S.pay.seller.real)}
// Orel 2026-11-21: no pay model is final yet, for anyone. The team sees "בהכנה" (+ their hours) until a manager publishes
// the model of their role (S.pay.coord.real / S.pay.seller.real, the "פרסום לעובדים" button). Managers see the calculation as a draft.
function payPublished(role){return role==='coord'?!!(S.pay&&S.pay.coord&&S.pay.coord.real):paySellerOk()}
function payVisible(u){u=u||ME;return !!u&&u.role!=='manager'}   // everyone but managers (Orel 21/11: Tamara, Shon, Mor, Snir)
// whose hours: Shon is one person with two personas, his hours are kept once, under his coordinator persona
function payHrsId(id){const u=user(id);return u.role==='seller'&&u.alt?u.alt:id}
// may this login load this persona's numbers? managers: anyone; a team member: only their own personas
function payMine(id){return !!ME&&(id===ME.id||id===ME.alt)}
function payCanLoad(id){return isMgr()||payMine(id)}
function payLoad(id,force){
  if(PAYL.busy[id]||!payCanLoad(id))return;
  if(!force&&PAYL.k[id]&&Date.now()-PAYL.at[id]<120000)return;
  PAYL.busy[id]=true;delete PAYL.err[id];
  const m0=TODAY_ISO.slice(0,8)+'01';
  payLoadHrs();
  __LIVE.myKpis(m0,TODAY_ISO,isMgr()?id:null).then(d=>{PAYL.k[id]=payCount(d,id);PAYL.at[id]=Date.now()},e=>{PAYL.err[id]=String(e&&e.message||e)})
   .finally(()=>{PAYL.busy[id]=false;payRedraw()})}
function payLoadHrs(){if(PAYL.hrs==null&&!PAYL.hrsBusy){PAYL.hrsBusy=true;__LIVE.payHours(MONTH_KEY).then(h=>{PAYL.hrs=h||{}},()=>{PAYL.hrs={}}).finally(()=>{PAYL.hrsBusy=false;payRedraw()})}}
function payRedraw(){if(['pay','team','mydash','goal'].includes(cur())){sim=null;render()}}
function payCount(D,id){const m0=TODAY_ISO.slice(0,8)+'01',now=Date.now(),inM=t=>{const d=kDay(t);return d>=m0&&d<=TODAY_ISO};
  const M=(D&&D.meets||[]).filter(m=>m.coord===id&&m.atype!=='307');
  const set=M.filter(m=>inM(m.created)),held=M.filter(m=>m.start&&inM(m.start)&&Date.parse(m.start)<=now&&PAY_HELD.includes(m.status));
  const won=held.filter(m=>m.status==='9');
  return {coordinated:set.length,attended:held.length,deals:won.filter(m=>m.atype!=='305').length,zoom:won.filter(m=>m.atype==='305').length,
    rows:{set,held,won}}}
// Orel 2026-11-21 (final): no daily report. The month's hours start at the planned 166; the person (or a manager) can
// update the month's number whenever they want (pay_hours, 0056). To date = that number × the share of working days passed.
function payMonthHours(id){const h=PAYL.hrs&&PAYL.hrs[payHrsId(id)];return h==null?S.pay.coord.plannedHours:+h}
function payHrsSet(id){const h=PAYL.hrs&&PAYL.hrs[payHrsId(id)];return h!=null}
function payReady(id){return !!PAYL.k[id]}
// M(id) of this month for a coordinator, from the real counts (null -> the demo's own M)
function payReal(id,month){
  if(!PAYL||month!==MONTH_KEY||user(id).role!=='coord')return null;
  const k=PAYL.k[id];if(!k)payLoad(id);
  const hours=Math.round(payMonthHours(id)*WD_DONE/WD_TOTAL*10)/10;
  return {hours,coordinated:k?k.coordinated:0,attended:k?k.attended:0,deals:k?k.deals:0,zoom:k?k.zoom:0,bonus:0,target:getTarget(id,month),_id:id}}
function payPlannedHours(id){return payMonthHours(id)}
// before vPay draws: sellers wait for the real model; coordinators wait for their numbers
function payRoute(id){const u=user(id);return u.role==='seller'&&!paySellerOk()&&u.alt&&(isMgr()||payPublished('coord'))?u.alt:id}
function payGate(id){const u=user(id);
  const head=t=>`<div class="head fade-in"><div><h1>${payMine(id)?'השכר שלי':'השכר של '+esc(u.name)}</h1><p>${t}</p></div>${isMgr()?`<div class="acts"><select class="sel" id="payWho" aria-label="עובד">${USERS.filter(x=>x.role!=='manager').map(x=>`<option value="${x.id}" ${x.id===id?'selected':''}>${x.name}${x.alt?' ('+(x.role==='coord'?'מתאם':'מכירות')+')':''}</option>`).join('')}</select></div>`:''}</div>`;
  if(u.role==='seller'&&!paySellerOk()||!isMgr()&&!payPublished(u.role)){payLoadHrs();return head('מודל השכר')+`<div class="nudge fade-in" style="margin-bottom:16px">${ic('wallet',16)}<span>מודל השכר ${payMine(id)?'שלך':'של '+esc(u.name)} עוד בהכנה. ברגע שיפורסם, כאן יופיעו הצפי לסוף החודש והקצב שלך מול היעד, לפי הנתונים האמיתיים מפיירברי. בינתיים אפשר כבר לעדכן את שעות העבודה של החודש.</span></div>`+payHrsBox(id)}
  if(u.role==='coord'){if(typeof PAY_TICK!=='undefined'&&!PAY_TICK&&cur()==='pay')payTick();if(PAYL.err[id]&&!PAYL.k[id])return head('')+`<div class="nudge">הנתונים לא נטענו (${esc(PAYL.err[id])}). <button type="button" class="btn sm glass" data-payx="reload">נסו שוב</button></div>`;
    if(!payReady(id)){payLoad(id);return head('טוען את הנתונים מפיירברי…')}}
  return null}
// "איפה אני מול הקצב" (Orel 2026-11-21): under / on / above pace, the month-end pay, the working days left.
// Pace = meetings that took place so far against the month's target × the share of working days passed (on pace = paceState in ui-tile.js: ±10%, or equal to the rounded number).
// Redraws by itself when Fireberry changes (a status update) and every day (days left).
function payPace(id){const u=user(id);if(u.role!=='coord'||!payReady(id))return '';
  const m=M(id),T=m.target||S.pay.coord.target,a=m.attended,exp=T*WD_DONE/WD_TOTAL,left=Math.max(0,WD_TOTAL-WD_DONE);
  const pr=coordPay(projCoord(m)),ps=paceState(a,exp),st=a>=T?['ok','✓ היעד הושג','🎉']:!ps||ps.k==='on'?['pon','✓ בקצב','👍']:ps.k==='up'?['ok','▲ מעל הקצב','🚀']:['late','▼ מתחת לקצב','⚠️'];
  const need=Math.max(0,T-a),per=left?Math.ceil(need/left*10)/10:need,gap=Math.round(a-exp);
  const forT=coordPay({...projCoord(m),attended:Math.max(T,m.attended)}).total;
  return `<div class="card fade-in" style="margin-bottom:16px"><div class="card-head"><div><h3>${st[2]} ${payMine(id)?'איפה אני':'איפה '+esc(u.name.split(' ')[0])} מול הקצב</h3><p class="sub">נשארו <b>${left}</b> ימי עבודה עד סוף ${MONTH_NAME} · מתעדכן לבד עם כל שינוי סטטוס בפיירברי</p></div><span class="chip ${st[0]}" style="font-size:15px;padding:6px 14px">${st[1]}</span></div>
    <div class="grid g-4">${kKpi(a+' / '+T,'פגישות שהגיעו מול היעד',`בקצב היום צריך ${Math.round(exp)}${gap?` · ${gap>0?'+'+gap+' מעל':Math.abs(gap)+' מתחת'}`:''}`)}${kKpi(fmt(pr.total),'צפי שכר לסוף החודש','אם תמשיכ/י באותו קצב')}${kKpi(need?per:'✓',need?'פגישות שמגיעות ביום כדי לעמוד ביעד':'היעד כבר הושג',need?`עוד ${need} עד היעד`:'')}${kKpi(fmt(forT),'שכר אם עומדים ביעד',forT>pr.total?`+${fmt(forT-pr.total)} מעל הצפי`:'')}</div></div>`}
// where the numbers come from (everyone) + the month's hours (the person themself, or a manager)
function payHoursCard(id){const u=user(id);if(u.role!=='coord')return '';const k=PAYL.k[id],P=S.pay.coord,mh=payMonthHours(id);
  const src=k?`<div class="more-note" style="margin-bottom:12px">הנתונים מפיירברי, ${MONTH_NAME} עד היום${PAYL.at[id]?' · עודכן '+kWhen(PAYL.at[id]):''}: ${k.coordinated} פגישות שתואמו, ${k.attended} התקיימו (התקיימה / פולואפ / הגיע וחתם / הגיע ולא חתם), ${k.deals+k.zoom} "הגיע וחתם"${k.zoom?` (מתוכן ${k.zoom} בזום)`:''}. שעות: ${mh} בחודש${payHrsSet(id)?' (עודכן ידנית)':' (מתוכנן)'}, ${Math.round(mh*WD_DONE/WD_TOTAL*10)/10} עד היום. <button type="button" class="linkbtn" data-payx="reload">רענון</button></div>`:'';
  const pub=payPublished('coord'),draft=isMgr()?`<div class="nudge ${pub?'good':''} fade-in" style="margin-bottom:16px">${ic(pub?'check':'eye',16)}<span>${pub?'המודל של המתאמים מפורסם: תמרה ושון רואים את המסך הזה.':'<b>טיוטה.</b> רק מנהלים רואים את החישוב. תמרה ושון רואים "המודל בהכנה" עד שתפרסם.'}</span><button type="button" class="btn sm ${pub?'glass':'dark'}" data-payx="pub" data-v="${pub?0:1}" style="margin-inline-start:auto">${pub?'הסתרה מהעובדים':'פרסום לעובדים'}</button></div>`:'';
  return draft+payPace(id)+src+payHrsBox(id)}
function payHrsBox(id){const u=user(id),P=S.pay.coord,hid=payHrsId(id),mh=payMonthHours(id);
  if(!isMgr()&&!payMine(id))return '';
  const inp='font:inherit;padding:7px 9px;border-radius:10px;border:1px solid rgba(10,36,48,.2);background:#fff;color:#04161d;color-scheme:light';
  return `<div class="card fade-in" style="margin-bottom:16px"><div class="card-head"><div><h3>${ic('clock',16)} שעות עבודה ב${MONTH_NAME}</h3><p class="sub">מתחיל ב-${P.plannedHours} שעות מתוכננות. אפשר לעדכן בכל רגע${u.role==='coord'?' והצפי משתנה מיד (₪'+P.hourly+' לשעה)':''}.</p></div><b style="font-family:var(--f-display);font-size:20px">${mh} שעות</b></div>
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><input type="number" id="payHrs" min="0" max="400" step="0.5" value="${payHrsSet(id)?mh:''}" placeholder="${P.plannedHours}" style="width:110px;${inp}" aria-label="שעות עבודה החודש">
    <button type="button" class="btn sm dark" data-payx="hrs" data-id="${hid}">עדכון</button>${payHrsSet(id)?`<button type="button" class="btn sm glass" data-payx="hrs0" data-id="${hid}">חזרה ל-${P.plannedHours}</button>`:''}<span id="payHrsMsg" class="sub"></span></div></div>`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-payx]');if(!b)return;const x=b.dataset.payx;
  if(x==='pub'){if(!isMgr())return;S.pay.coord.real=b.dataset.v==='1'?1:0;save();render();toast(S.pay.coord.real?'המודל פורסם לתמרה ושון':'המודל הוסתר מהעובדים');return}
  if(x==='reload'){PAYL.hrs=null;Object.keys(PAYL.k).forEach(k=>delete PAYL.at[k]);const id=payRoute(typeof payOf!=='undefined'&&payOf||ME.id);delete PAYL.err[id];payLoad(id,true);render();return}
  if(x==='hrs'||x==='hrs0'){const id=b.dataset.id,msg=$('#payHrsMsg');let v=null;
    if(x==='hrs'){const t=String(($('#payHrs')||{}).value||'').trim();if(t){v=Number(t);if(!isFinite(v)||v<0||v>400){if(msg)msg.textContent='מספר שעות בין 0 ל-400';return}}}
    b.disabled=true;if(msg)msg.textContent='שומר…';
    __LIVE.setPayHours(id,MONTH_KEY,v).then(()=>{PAYL.hrs=PAYL.hrs||{};if(v==null)delete PAYL.hrs[id];else PAYL.hrs[id]=v;sim=null;render();toast(v==null?'חזרה ל-'+S.pay.coord.plannedHours+' שעות':'עודכן: '+v+' שעות')},err=>{b.disabled=false;if(msg)msg.textContent='לא נשמר: '+(err&&err.message||err)})}});
// live updates while the pay screen is open: Fireberry numbers every minute (redraw only when they changed), days left at midnight
var PAY_TICK=null;
function payTick(){clearInterval(PAY_TICK);PAY_TICK=setInterval(()=>{if(cur()!=='pay'){clearInterval(PAY_TICK);PAY_TICK=null;return}
  if(KPI_DAY.format(new Date())!==TODAY_ISO){location.reload();return}
  const id=payRoute(typeof payOf!=='undefined'&&payOf||ME.id);if(user(id).role!=='coord'||!payCanLoad(id))return;
  const before=JSON.stringify(PAYL.k[id]&&[PAYL.k[id].coordinated,PAYL.k[id].attended,PAYL.k[id].deals,PAYL.k[id].zoom]);
  __LIVE.myKpis(TODAY_ISO.slice(0,8)+'01',TODAY_ISO,isMgr()?id:null).then(d=>{const n=payCount(d,id);PAYL.k[id]=n;PAYL.at[id]=Date.now();
    const busy=document.activeElement&&/^(payHrs|s-)/.test(document.activeElement.id||'');
    if(!busy&&before!==JSON.stringify([n.coordinated,n.attended,n.deals,n.zoom])&&cur()==='pay'){sim=null;render()}},()=>{})},60000)}
