/* ---- live: AI call review (ca_list RPC, migration 0021). Orel 2026-11-26 (0137): every team member sees the review of
   their OWN calls and recorded meetings here ("הסקירות שלי", to learn from it); managers see everyone. ----
   Every call with a Voice Center transcript is read by our own AI (edge function call-ai): a summary note goes to the
   client's card, and the full review (outcome, talk share, facts, next step, objections, red flags) shows here.
   Score: criteria 'v1' approved by Orel 2026-11-17, computed by call-ai from the AI's per-criterion marks (with quote and
   time). Only screening calls (שיחת תיאום) get a score; other calls show "—". Nothing here is simulated. */
var CA={from:'',to:'',who:'all',out:'all',rows:null,mrs:null,loading:false,err:'',at:0};
function caMgr(){return !!(ME&&ME.role==='manager'&&!ME.office)}
function caDefFrom(){if(caMgr())return TODAY_ISO;const d=new Date(TODAY_ISO+'T12:00:00');d.setDate(d.getDate()-29);return d.toISOString().slice(0,10)}
var CA_OUT={booked:['נקבעה פגישה','ok'],continue:['ממשיכים (מועד לא נסגר)','ok'],warm:['חימום','warm'],not_relevant:['לא רלוונטי','late'],
  callback:['ביקש לחזור אליו',''],other:['שיחה אחרת',''],no_conversation:['לא התקיימה שיחה',''],merged:['שיחה שנותקה (סוכמה עם ההמשך)','']};
var CA_FACT=[['age','גיל'],['occupation','עיסוק'],['residence','מגורים'],['family','משפחה'],['spouse','בן/בת זוג'],['decision_makers','מי מחליט'],['blockers','מה יכול לתקוע'],['looking_for','מה הוא מחפש'],['income','הכנסות'],['expenses_savings','הוצאות וחיסכון'],
  ['liquid_money','כסף נזיל'],['existing_property','נדל"ן קיים'],['liabilities','התחייבויות'],['equity_to_invest','הון להשקעה'],['equity_source','מקור ההון'],
  ['source_of_lead','איך הגיע אלינו'],['client_goal','מטרת הלקוח']];
var CA_CRIT={A1:'ביקש רשות וקבע מסגרת זמן',A2:'הכיר את הלקוח (גיל, עיסוק, מגורים, משפחה)',A3:'איך הגעת אלינו + הצגת מיי סייד',
  B1:'כמה זמן מתעניין בנדל"ן',B2:'מה מנע עד היום',B3:'מה השתנה עכשיו',B4:'האם קיבל החלטה להשקיע',B5:'שאלת החובה: כמה חשובות לך השקעות נדל"ן',B6:'החלטה ברורה ועקבית, בלי פגישה מלאכותית',
  C1:'טמפלט ההיתכנות',C2:'שיקף אפשרויות כשלא ידע איפה הכסף',C3:'בן/בת זוג ומגיעים יחד',D1:'מטרת הלקוח במילים שלו',D2:'הסביר את שני חלקי הפגישה',D3:'יצר יוקרה, שאלון כתנאי',
  E1:'הציע שני מועדים',E2:'גילוי נאות + "מאשר"',E3:'פיקדון 199 ₪ ב-Bit',E4:'שאלון, בלי שאלון אין פגישה',W1:'הבין מה חסר כדי להחליט',W2:'שלח תוכן (פודקאסט / קהילה)',W3:'שיחה חוזרת בתאריך ושעה',
  N1:'סיים בכבוד, בלי פגישה מלאכותית',N2:'הסיבה נאמרה בבירור',F1:'הקשבה: מדבר עד 50%',F2:'שאלות פתוחות ודיבור טבעי',F3:'טיפול בהתנגדויות',F4:'שימוש בתיעוד מהעבר'};
var CA_SEC={A:'א. פתיחה וחיבור',B:'ב. סינון עקרוני',C:'ג. היתכנות כלכלית',D:'ד. ערך ויוקרה',E:'ה. סגירה טכנית',W:'מסלול חימום',N:'מסלול לא רלוונטי',F:'ו. איכות השיחה'};
var CA_ST={done:['בוצע','var(--good)'],partial:['חלקי','var(--warn)'],not_done:['לא בוצע','var(--bad)'],na:['לא רלוונטי','var(--muted)'],manager:['לבדיקת מנהל','var(--muted)']};
var CA_PATH={continue:'ממשיכים',warm:'חימום',not_relevant:'לא רלוונטי'};
function caScoreCls(x){return x==null?'':x>=80?'ok':x>=60?'warm':'late'}
function caCrit(R){const D=R.score_detail;if(!D)return '<div class="more-note" style="text-align:start;padding:0">השיחה נותחה לפני שהקריטריונים אושרו. הציון יתווסף אוטומטית.</div>';
  if(!D.scorable)return '<div class="more-note" style="text-align:start;padding:0">אין ציון: זו לא שיחת תיאום וסינון (או שלא הגיעו בה להחלטה).</div>';
  let last='';const rows=(D.items||[]).map(x=>{const sec=x.id[0],st=CA_ST[x.st]||[x.st,''];const h=sec!==last?`<div class="lbl-s" style="margin-top:6px">${esc(CA_SEC[sec]||sec)}</div>`:'';last=sec;
    return h+`<div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><span style="min-width:62px;color:${st[1]};font-weight:600">${st[0]}</span><span>${esc(CA_CRIT[x.id]||x.id)}</span><small>${x.pts==null?'':`${+(+x.pts).toFixed(1)}/${x.max}`}</small>${x.q?`<small class="more-note" style="padding:0">"${esc(x.q)}"${x.at?` (${esc(x.at)})`:''}</small>`:''}</div>`}).join('');
  return `<div>${D.rubric==='v1'?caCritOld(D):''}<div class="lbl-s">ציון לפי הקריטריונים · מסלול ${esc(CA_PATH[D.path]||D.path)} · ${+(+D.got).toFixed(1)} מתוך ${D.max} נקודות</div>${rows}</div>`}
function caCritOld(D){return '<div class="more-note" style="text-align:start;padding:0">השיחה צוינה בגרסה הקודמת של הקריטריונים. הציון המעודכן (ה-AI מחליט על כל סעיף) יתעדכן אוטומטית בדקות הקרובות.</div>'}
var CA_PPL=[['all','כולם'],['shiran','תמרה'],['omer','שון'],['dana','מור'],['yossi','שניר']];
function caWho(p){return p==='michal'?'omer':p}
function caLoad(){if(CA.loading)return;CA.loading=true;CA.err='';
  if(!CA.to)CA.to=TODAY_ISO;if(!CA.from)CA.from=caDefFrom();
  Promise.all([__LIVE.callAi(CA.from,CA.to),__LIVE.mrScores?__LIVE.mrScores(CA.from,CA.to).catch(()=>[]):[]]).then(([r,m])=>{CA.rows=r;CA.mrs=m||[];CA.at=Date.now()},e=>{CA.err=String(e&&e.message||e)}).finally(()=>{CA.loading=false;if(cur()==='insights')render()})}
function caDur(s){s=Math.round(s||0);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')} דק׳`}
function caPct(x){return x==null?'—':Math.round(x*100)+'%'}
function caOne(r){const R=r.r||{},F=R.facts||{},o=CA_OUT[r.out]||[r.out||'—',''];
  const facts=CA_FACT.filter(f=>F[f[0]]).map(f=>`<div><b>${f[1]}:</b> ${esc(F[f[0]])}</div>`).join('');
  const obj=(R.objections||[]).map(x=>`<div>${esc(x.text)} · <small>${x.handled==='yes'?'טופלה':x.handled==='partly'?'טופלה חלקית':'לא טופלה'}</small>${x.quote?`<div class="more-note" style="text-align:start;padding:2px 0">"${esc(x.quote)}"</div>`:''}</div>`).join('');
  const KND={commitment:'התחייבות ללקוח',unrealistic:'ציפייה לא ריאלית',compliance:'דגל אדום',attention:'לתשומת לב'};
  const flags=(R.red_flags||[]).map(x=>`<div class="nudge" style="margin:4px 0">${x.kind?`<b>${esc(KND[x.kind]||'')}:</b> `:''}${esc(x.text)}${x.quote?` · "${esc(x.quote)}"`:''}${x.at?` <small>(${esc(x.at)})</small>`:''}</div>`).join('');
  const share=r.share==null?'':` · ${kWho(caWho(r.who))} דיבר/ה ${caPct(r.share)} מהזמן`;
  return `<details class="k-row"><summary><span class="k-n ${caScoreCls(r.score)}">${r.score==null?'—':r.score}</span><span>${r.lead?kLead(r.lead,r.name):'<span>לקוח לא זוהה</span>'}</span>
     <span class="chip" style="font-size:12px">${esc(o[0])}</span><small>${kWhen(r.at)} · ${kWho(caWho(r.who))} · ${caDur(r.dur)}${share}</small>${(R.red_flags||[]).length?`<span class="chip" style="font-size:12px;background:var(--bad-bg);color:var(--bad)">${R.red_flags.length} דגלים אדומים</span>`:''}</summary>
   <div style="padding:6px 4px 14px;display:grid;gap:10px">
    ${r.st==='error'?`<div class="nudge">הניתוח נכשל (${esc(r.err||'')}). ינוסה שוב אוטומטית.</div>`:''}
    ${r.sum?`<div><div class="lbl-s">הסיכום שנכתב בכרטיס הלקוח</div><p style="white-space:pre-wrap;margin:4px 0 0">${esc(r.sum)}</p></div>`:''}
    ${R.outcome_reason?`<div><b>סיבה:</b> ${esc(R.outcome_reason)}</div>`:''}
    ${R.next_step&&R.next_step.text?`<div><b>הצעד הבא:</b> ${esc(R.next_step.text)}${R.next_step.when?` · ${esc(R.next_step.when)}`:''}</div>`:''}
    ${facts?`<div><div class="lbl-s">מה הלקוח סיפר</div>${facts}</div>`:''}
    ${obj?`<div><div class="lbl-s">התנגדויות</div>${obj}</div>`:''}
    ${flags?`<div><div class="lbl-s">דגלים אדומים</div>${flags}</div>`:''}
    ${caCrit(R)}
    <div class="more-note" style="text-align:start;padding:0">איכות התמלול: ${R.quality==='good'?'טובה':R.quality==='partial'?'חלקית':R.quality==='poor'?'חלשה':'—'}. "לא רלוונטי" לא נספר בציון. ה-AI מחליט לבד על כל סעיף.</div>
   </div></details>`}
function caMeet(x){const sc=x.sd&&x.sd.max>0?Math.round(x.sd.got/x.sd.max*100):x.score;
  return `<div class="k-row" style="display:block"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="k-n ${caScoreCls(sc)}">${sc==null?'—':sc}</span><span>${x.lead?kLead(x.lead,x.name):'<span>לקוח לא זוהה</span>'}</span>
    <span class="chip" style="font-size:12px">${esc((typeof MR_KIND!=='undefined'&&MR_KIND[x.kind])||'פגישה')}</span><small>${kWhen(x.at)} · ${esc(x.by||'')}${x.secs?' · '+caDur(x.secs):''}</small></div>${typeof mrScoreBox==='function'?mrScoreBox(x):''}</div>`}
function vInsights(){if(!CA.to)CA.to=TODAY_ISO;if(!CA.from)CA.from=caDefFrom();const mgr=caMgr();
  if(!CA.rows&&!CA.loading&&!CA.err)caLoad();
  const all=(CA.rows||[]).filter(r=>r.st!=='queued'),mine=all.filter(r=>CA.who==='all'||caWho(r.who)===CA.who);
  const done=mine.filter(r=>r.st==='done'),rows=done.filter(r=>CA.out==='all'||r.out===CA.out);
  const cnt=k=>done.filter(r=>r.out===k).length,sh=done.filter(r=>r.share!=null),avgSh=sh.length?sh.reduce((t,r)=>t+ +r.share,0)/sh.length:null;
  const scd=done.filter(r=>r.score!=null),avgSc=scd.length?Math.round(scd.reduce((t,r)=>t+ +r.score,0)/scd.length):null;
  const flags=done.reduce((t,r)=>t+((r.r&&r.r.red_flags)||[]).length,0);
  const body=CA.err?`<div class="nudge">הנתונים לא נטענו (${esc(CA.err)}). נסו לרענן.</div>`:!CA.rows?`<div class="more-note">טוען…</div>`:
   `<div class="grid g-4" style="margin-bottom:14px">${kKpi(avgSc==null?'—':avgSc,'ציון ממוצע',`${scd.length} שיחות תיאום עם ציון · ${done.length} נותחו · ${mine.length-done.length} בלי שיחה של ממש או נכשלו`)}
     ${kKpi(caPct(avgSh),'חלק הדיבור של איש הצוות','ממוצע. מתחת ל-50% = הקשבה טובה')}
     ${kKpi(cnt('booked'),'נקבעה פגישה',`חימום: ${cnt('warm')} · לא רלוונטי: ${cnt('not_relevant')}`)}
     ${kKpi(flags,'דגלים אדומים','הבטחת תשואה, זום, מחיר שגוי ועוד')}</div>
    <div class="seg" style="flex-wrap:wrap;margin-bottom:10px">${[['all','כל התוצאות']].concat(Object.entries(CA_OUT).filter(e=>e[0]!=='no_conversation'&&e[0]!=='merged').map(e=>[e[0],e[1][0]])).map(t=>`<button type="button" data-ca="out" data-v="${t[0]}" class="${CA.out===t[0]?'on':''}">${t[1]}</button>`).join('')}</div>
    <div class="card">${rows.length?rows.map(caOne).join(''):'<div class="more-note">אין שיחות שנותחו בטווח הזה</div>'}</div>
    ${(()=>{const M=(CA.mrs||[]).filter(x=>CA.who==='all'||caWho(x.who)===CA.who);
      return `<div class="card" style="margin-top:14px"><div class="card-head"><div><h3>${ic('mic',16)} פגישות מוקלטות עם ציון</h3><small>${mgr?'פגישה ראשונה ותכנון פיננסי, לפי המחוונים שאושרו':'הפגישות שהקלטת, לפי המחוונים שאושרו. פותחים סעיף ורואים מה עבד ומה לשפר'}</small></div></div>
       ${M.length?M.map(caMeet).join(''):'<div class="more-note">אין פגישות מוקלטות עם ציון בטווח הזה</div>'}</div>`})()}`;
  return `<div class="head fade-in"><div><h1>${mgr?'סקירת שיחות AI':'הסקירות שלי'}</h1><p>${mgr?'כל שיחה מוקלטת נקראת על ידי ה-AI שלנו מתוך התמלול של Voice Center. שיחות תיאום מקבלות ציון לפי הקריטריונים שאושרו. הסיכום נכתב אוטומטית בהערות של כרטיס הלקוח (רק במערכת שלנו).':'כאן רואים את הסקירה של ה-AI על השיחות והפגישות שלך: הציון, מה עבד ומה אפשר לשפר, עם ציטוט מהשיחה. רק את/ה והמנהלים רואים את זה.'}${CA.at?' · נטען '+kWhen(CA.at):''}</p></div>
    <div class="acts k-range"><label>מתאריך <input type="date" data-ca="from" value="${CA.from}"></label><label>עד <input type="date" data-ca="to" value="${CA.to}"></label><button class="btn" data-ca="reload">${ic('log')}רענון</button></div></div>
   ${mgr?`<div class="seg" style="flex-wrap:wrap;margin-bottom:12px">${CA_PPL.map(p=>`<button type="button" data-ca="who" data-v="${p[0]}" class="${CA.who===p[0]?'on':''}">${p[1]}</button>`).join('')}</div>`:''}${body}`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-ca]');if(!b||b.tagName==='INPUT')return;const k=b.dataset.ca;
  if(k==='who'||k==='out'){CA[k]=b.dataset.v;render();return}
  if(k==='reload'){CA.rows=null;caLoad();render()}});
document.addEventListener('change',e=>{const t=e.target;if(!t.dataset||!t.dataset.ca)return;
  if((t.dataset.ca==='from'||t.dataset.ca==='to')&&/^\d{4}-\d{2}-\d{2}$/.test(t.value)){CA[t.dataset.ca]=t.value;CA.rows=null;caLoad();render()}});
// Orel 2026-11-26: the review screen in the team's menus too (seller, seller_fp, coord), only their own calls and meetings (0137)
(function(){[['seller','הסקירות שלי'],['coord','הסקירות שלי']].forEach(([role,name])=>{const v=VIEWS[role];if(v&&!v.some(x=>x.id==='insights'))v.push({id:'insights',name,ic:'spark',grp:'ראשי'})});
  if(typeof R!=='undefined'&&!R.insights)R.insights=vInsights})();
