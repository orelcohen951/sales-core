/* ---------- השאלון ללקוח = טופס Fillout "שאלון לפני פגישה" (Orel 2026-11-23) ----------
   Orel: "קח מפה את השאלות ותעדכן את השאלון אצלנו שיהיה זהה" (forms.fillout.com/t/fTpb387eZDus).
   Same questions, wording (word for word, incl. the form's own spelling), order, answer options and required flags.
   Fillout types -> ours: ShortAnswer/Email/Phone = 'short' (one line), LongAnswer = 'text', MultipleChoice = 'one',
   MultiSelect = 'many', OpinionScale 1-5 / 0-10 = 'one' with the numbers as the options.
   The section titles of the form (פרטים אישיים / שאלות קצרות / מידע פיננסי + their line) show above their first question.
   Appended inside the demo scope by build-live.mjs, BEFORE q-steps.js (one question per page stays as is).
   Old answers are never touched: an answer whose question is not in the list any more is still shown in the card. */
const FO_QS=[{"k": "agegrp", "h": "קצת עליך", "hp": "כמה שאלות קצרות כדי שנכיר אותך ונגיע לפגישה מוכנים", "q": "גיל", "t": "one", "req": true, "o": [["u25", "עד 25"], ["26_35", "26-35"], ["36_45", "36-45"], ["46_55", "46-55"], ["56p", "56 ומעלה"]]}, {"k": "work2", "q": "מה מצבך התעסוקתי?", "t": "one", "req": true, "o": [["emp", "שכיר/ה"], ["self", "עצמאי/ת"], ["both", "שכיר/ה וגם עצמאי/ת"], ["none", "לא עובד/ת כרגע"]]}, {"k": "came_from", "q": "איך הגעת אלינו?", "t": "one", "req": true, "o": [["or_ig", "האינסטגרם של אור דמרי"], ["ad", "פרסומת בפייסבוק או באינסטגרם"], ["podcast", "פודקאסט או יוטיוב"], ["friend", "המלצה מחבר או בן משפחה"], ["google", "חיפוש בגוגל"], ["tiktok", "טיקטוק"], ["other", "אחר"]]}, {"k": "drive", "h": "מה הניע אותך", "q": "מה הניע אותך לחקור את עולם הנדל\"ן?", "t": "one", "req": true, "o": [["income", "שאיפה להגדיל את ההכנסה החודשית"], ["curious", "סקרנות טבעית כלפי עולם ההשקעות"], ["indep", "חתירה לעצמאות כלכלית"], ["future", "בניית עתיד פיננסי יציב למשפחה"]]}, {"k": "goal", "q": "מה המטרה שלך?", "t": "one", "req": true, "o": [["equity", "להגדיל את ההון העצמי בעזרת עסקאות נדל\"ן"], ["cash", "לייצר הכנסה שוטפת מנדל\"ן"], ["home", "לקנות בעתיד בית מגורים"]]}, {"k": "know_lvl", "h": "רמת ידע", "q": "איך היית מגדיר/ה את רמת הידע שלך בהשקעות נדל\"ן?", "t": "one", "req": true, "o": [["new", "אני רק מתחיל/ה להתעניין"], ["little", "קראתי ושמעתי קצת"], ["good", "יש לי ידע טוב, אבל עוד לא השקעתי"], ["invested", "כבר השקעתי בנדל\"ן"]]}, {"k": "hh_income", "h": "התמונה הפיננסית", "hp": "השאלות האלו עוזרות ליועץ הפיננסי וליועץ המשכנתאות להגיע לפגישה עם תוכנית אמיתית בשבילך", "q": "מה ההכנסה החודשית נטו של משק הבית (כולל בן/בת זוג)?", "t": "one", "req": true, "o": [["u10", "עד 10,000 ש\"ח"], ["10_15", "10,000-15,000 ש\"ח"], ["15_25", "15,000-25,000 ש\"ח"], ["25_40", "25,000-40,000 ש\"ח"], ["40p", "מעל 40,000 ש\"ח"]]}, {"k": "left", "q": "כמה נשאר לכם בסוף החודש אחרי כל ההוצאות?", "t": "one", "req": true, "o": [["0", "כמעט כלום"], ["u2", "עד 2,000 ש\"ח"], ["2_5", "2,000-5,000 ש\"ח"], ["5_10", "5,000-10,000 ש\"ח"], ["10p", "מעל 10,000 ש\"ח"]]}, {"k": "equity_r", "q": "כמה הון עצמי הצלחת לחסוך עד היום?", "t": "one", "req": true, "o": [["u100", "עד 100 אלף ש\"ח"], ["100_250", "100-250 אלף ש\"ח"], ["250_500", "250-500 אלף ש\"ח"], ["500_1m", "500 אלף עד מיליון ש\"ח"], ["1mp", "מעל מיליון ש\"ח"]]}, {"k": "loans", "q": "כמה אתם מחזירים בחודש על הלוואות קיימות (כולל משכנתא ורכב)?", "t": "one", "req": true, "o": [["none", "אין הלוואות"], ["u2", "עד 2,000 ש\"ח"], ["2_5", "2,000-5,000 ש\"ח"], ["5p", "מעל 5,000 ש\"ח"]]}, {"k": "apts_r", "q": "כמה דירות יש בבעלותך?", "t": "one", "req": true, "o": [["0", "0"], ["1", "1"], ["2", "2"], ["3p", "3 ומעלה"]]}, {"k": "checks3", "q": "האם חזרו לך צ'קים או הוראות קבע ב-3 השנים האחרונות?", "t": "one", "req": true, "o": [["no", "לא"], ["yes", "כן"], ["unsure", "לא בטוח/ה"]]}, {"k": "p5k", "h": "הרגש", "q": "אנחנו מאמינים שכסף הוא אמצעי ולא מטרה.\nהיינו שמחים לשמוע:\nמה היית עושה עם הכנסה פסיבית של 5,000 ש\"ח כל חודש?", "t": "text", "req": true}, {"k": "indep", "q": "בסולם של 1 עד 5, עד כמה חשובה לך עצמאות פיננסית?", "t": "one", "req": true, "o": [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"]]}, {"k": "proud", "q": "מה ההישג הפיננסי שאת/ה הכי גאה בו עד היום?", "t": "text", "req": true}, {"k": "fear", "q": "מהו החשש הכי גדול שלך לגבי השקעות בנדל\"ן?", "t": "one", "req": true, "o": [["loss", "הפסד כספי"], ["know", "אני מרגיש/ה שאין לי מספיק ידע כדי להתחיל"], ["alone", "קשה לי לסמוך על החלטה גדולה כזו לבד"], ["manage", "לא רוצה להסתבך עם ניהול נכס ובירוקרטיה"], ["other", "אחר"]]}, {"k": "regret", "q": "בסולם של 1 עד 5, עד כמה את/ה מודאג/ת שבעוד כמה שנים תצטער/י שלא פעלת היום לשיפור המצב הכלכלי שלך?", "t": "one", "req": true, "o": [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"]]}, {"k": "decl1", "h": "לפני שנפגשים", "q": "ידוע לי כי הליווי הניתן במסגרת התהליך הוא אישי ומותאם לצרכים שלי, ומקיף את כל שלבי העסקה מקצה לקצה — החל מגיבוש האסטרטגיה והיערכות מוקדמת, דרך איתור נכס אסטרטגי שמותאם לצרכים האישיים של המשקיע ובניית פתרונות מימון ומשכנתא, ובמידת הצורך גם טיפול בהשכרה, ועד לשלב מימוש הנכס ומכירתו.", "t": "one", "req": true, "o": [["yes", "כן, זה בול מה שחיפשתי"], ["ask", "יש לי שאלות על זה, אשמח שנדבר בפגישה"]]}, {"k": "decl2", "q": "ברור לי כי תהליך איתור הנכסים יתבצע על בסיס התאמה מלאה לנתונים הכלכליים האישיים שלי, כפי שינותחו יחד עם מומחה הנדל\"ן של החברה. בחינת העסקאות תיעשה לפי יכולת ההחזר ויכולת המינוף שלי, כאשר שיקולים כמו אזור הנכס, המראה שלו או עלויות נלוות כגון תיווך ושמאות אינם מהווים גורם מכריע בקבלת ההחלטה. הקריטריון המרכזי הוא הכדאיות הכלכלית והרווח נטו לאחר כלל ההוצאות, כפי שיוצגו בתוכנית העסקית שתיבנה עבורי בהתאם לנכסים שיימצאו.", "t": "one", "req": true, "o": [["yes", "כן, זה בול מה שחיפשתי"], ["ask", "יש לי שאלות על זה, אשמח שנדבר בפגישה"]]}, {"k": "more", "q": "יש משהו שחשוב לך שנדע לפני הפגישה? (לא חובה)", "t": "text", "req": false}];
const FO_TXT={title:'שאלון לפני פגישה',sub:'מטרת השאלון היא לתת מעט מידע ליועץ פיננסי בכדי להכין את הפגישה מראש',done:'תודה רבה!',doneSub:'שמחים לקחת חלק במסע שלך!'};
const FO_VER='order-4';   // Orel 2026-11-25: new order (about you, drive, knowledge, finances, emotion) + came_from, know_lvl, 2 declarations; order-4: decide removed (Orel 25/11), saved list is it when its first key is agegrp
const foClone=(x)=>JSON.parse(JSON.stringify(x));
const foIsNew=(list)=>Array.isArray(list)&&list.length&&list[0].k==='agegrp';
// default = the Fillout form ("חזרה לשאלון המקורי" in the editor goes back to it too)
DEFQS.length=0;FO_QS.forEach(q=>DEFQS.push(foClone(q)));
if(typeof QT==='object')QT.short='תשובה קצרה';
// the saved list (app_state 'qs', manager only) still holds the old 21 questions: use the Fillout list instead,
// and a manager's session saves it once so everyone gets it from the database
{const _aq=applyQS;applyQS=function(){
  if(S&&S.qs&&!foIsNew(S.qs)){if(typeof isMgr==='function'&&isMgr()){S.qs_old=S.qs_old||S.qs;S.qs=foClone(FO_QS);S.qsVer=FO_VER;setTimeout(()=>{try{save()}catch(_){}},0)}else{QS.length=0;FO_QS.forEach(q=>QS.push(foClone(q)));return}}
  return _aq.apply(this,arguments)}}
try{applyQS()}catch(_){}

// money typed in words/numbers ("450,000", "450 אלף", "חצי מיליון", "1.2 מיליון") -> number (only for the business plan math)
function foMoney(v){const s=String(v==null?'':v).replace(/[,\s₪]/g,' ');if(/חצי\s*מי?ליון/.test(s))return 500000;
  const m=s.replace(/ /g,'').match(/\d+(\.\d+)?/);if(!m)return 0;let n=parseFloat(m[0]);
  if(/מי?ליון|m\b/i.test(s)&&n<100)n*=1e6;else if(/אלף|k\b|K/.test(s)&&n<100000)n*=1000;return Math.round(n)}
// ---------- business plan from the Fillout answers, precise (Orel 2026-11-26 "איך אנחנו מדייקים את זה") ----------
// Every number says where it came from: the client's answer (a range -> its middle, plus the low/high case), or a stated assumption.
// A missing answer is flagged and never counted as 0. Purchase tax = the real brackets (rashut hamisim, 2026, frozen at the 2025 values).
const FOP={rate:.05,years:25,dti:.35,other:.035,yld:{cash:.038,equity:.028,home:.033}};
const FO_EQ={u100:[0,70000,100000],'100_250':[100000,175000,250000],'250_500':[250000,375000,500000],'500_1m':[500000,750000,1000000],'1mp':[1000000,1200000,1500000]};
const FO_HI={u10:[7000,8000,10000],'10_15':[10000,12500,15000],'15_25':[15000,20000,25000],'25_40':[25000,32000,40000],'40p':[40000,45000,55000]};
const FO_LO={none:[0,0,0],u2:[0,1000,2000],'2_5':[2000,3500,5000],'5p':[5000,6000,8000]};
function foTax(P,add){const B=add?[[6055070,.08],[Infinity,.1]]:[[1978745,0],[2347040,.035],[6055070,.05],[20183565,.08],[Infinity,.1]];
  let t=0,lo=0;for(const [hi,r] of B){if(P>lo)t+=(Math.min(P,hi)-lo)*r;lo=hi}return Math.round(t)}
function foCap(E,I,O,add){const ltv=add?.5:.75,r=FOP.rate/12,n=FOP.years*12,ann=(1-Math.pow(1+r,-n))/r;
  const need=(P)=>P*(1-ltv)+foTax(P,add)+P*FOP.other;
  let lo=0,hi=3e7;for(let i=0;i<60;i++){const m=(lo+hi)/2;if(need(m)<=E)lo=m;else hi=m}const capE=lo;
  const maxPay=Math.max(0,I*FOP.dti-O),capI=maxPay*ann/ltv;
  return {P:Math.max(0,Math.floor(Math.min(capE,capI)/10000)*10000),capE,capI,maxPay,ltv,ann}}
function foPlan(a){
  const q=(k)=>(QS.find(x=>x.k===k)||{q:k}).q,lbl=(k)=>{const x=QS.find(y=>y.k===k);return x?foAns(x,a[k]):String(a[k]||'')};
  const miss=[],eq=FO_EQ[a.equity_r],hi=FO_HI[a.hh_income],lo=FO_LO[a.loans];
  if(!eq)miss.push('הון עצמי');if(!hi)miss.push('הכנסה חודשית');if(!lo)miss.push('הלוואות קיימות');if(a.apts_r==null||a.apts_r==='')miss.push('כמה דירות בבעלות');
  const apts=a.apts_r==='3p'?3:+a.apts_r||0,add=apts>=1,ltv=add?.5:.75,goal=a.goal;
  const flags=[],src=[];
  if(!eq||!hi){
    flags.push('חסרות תשובות ל: '+miss.join(', ')+'. אי אפשר לחשב כוח קנייה בלי הון והכנסה, לברר בפגישה');
    return {fo:1,ok:false,miss,flags,P:0,M:0,ltv,pay:0,rent:0,cf:0,taxAmt:0,costsAmt:0,limit:'',strat:'',y:0,src}}
  const O=lo||[0,0,0],c=foCap(eq[1],hi[1],O[1],add),cLo=foCap(eq[0],hi[0],O[2],add),cHi=foCap(eq[2],hi[2],O[0],add);
  const P=c.P,M=Math.round(P*ltv),r=FOP.rate/12,pay=M?Math.round(M*r/(1-Math.pow(1+r,-FOP.years*12))):0;
  const y=FOP.yld[goal]||.033,rent=Math.round(P*y/12),cf=rent-pay,tax=foTax(P,add),other=Math.round(P*FOP.other);
  const limit=c.capI<c.capE?'יכולת ההחזר החודשי (הכנסה פחות הלוואות)':'ההון העצמי';
  let strat=goal==='cash'?'דירה מניבה (יד 2) עם תשואה גבוהה מהממוצע בעיר עם ביקוש לשכירות'
    :goal==='equity'?'עסקה שמשביחה הון: פריסייל עם תשלומים מדורגים או התחדשות עירונית'
    :goal==='home'?'השקעה שבונה הון לקראת בית מגורים בעתיד, בלי לנעול את כל ההון לטווח ארוך':'שילוב: דירה מניבה עכשיו, ובהמשך פריסייל שמשביח';
  // where each number came from
  src.push(`הון עצמי: ענה "${lbl('equity_r')}", חושב לפי ${fmt(eq[1])}`);
  src.push(`הכנסה נטו: ענה "${lbl('hh_income')}", חושב לפי ${fmt(hi[1])}`);
  src.push(lo?`הלוואות קיימות: ענה "${lbl('loans')}", חושב לפי ${fmt(O[1])} בחודש`:'הלוואות קיימות: לא ענה, חושב כאילו אין (לברר!)');
  src.push(`דירות בבעלות: ${a.apts_r==null||a.apts_r===''?'לא ענה, חושב כדירה יחידה':lbl('apts_r')+(add?', לכן הקנייה היא דירה נוספת: מימון עד 50% ומס רכישה 8%':', לכן דירה יחידה: מימון עד 75% ופטור ממס רכישה עד 1,978,745 ₪')}`);
  src.push(`הנחות: ריבית ${(FOP.rate*100).toFixed(1)}% ל-${FOP.years} שנה, החזר עד ${Math.round(FOP.dti*100)}% מההכנסה נטו פחות הלוואות קיימות (עד ${fmt(c.maxPay)} בחודש), עלויות נלוות ${(FOP.other*100).toFixed(1)}% (עו"ד, שמאי, תיווך, יועץ משכנתא), תשואה ברוטו ${(y*100).toFixed(1)}% (ממוצע, לא נכס מסוים)`);
  // what to check in the meeting
  if(miss.length)flags.push('חסרות תשובות ל: '+miss.join(', ')+'. החישוב משוער יותר, לברר בפגישה');
  if(a.checks3==='yes')flags.push('ענה שחזרו לו צ\'קים או הוראות קבע ב-3 השנים האחרונות: הבנק עלול לסרב או להקטין משכנתא. לבדוק עם שורש לפני שמציגים עסקה');
  if(a.checks3==='unsure')flags.push('לא בטוח אם חזרו לו צ\'קים: לבקש דוח נתוני אשראי לפני הפגישה עם שורש');
  if(add)flags.push(`דירה נוספת: מס רכישה 8% (${fmt(tax)} על ${fmt(P)}) ומימון עד 50%. אם ימכור את הדירה הקיימת תוך 18 חודשים (24 בדירה מקבלן), ייתכן שזו "דירה חלופית" עם מס נמוך בהרבה`);
  if(c.capI<c.capE)flags.push(`ההון מספיק לכ-${fmt(Math.floor(c.capE/10000)*10000)}, אבל יכולת ההחזר מגבילה ל-${fmt(P)}: לבדוק עם שורש הכנסה מדויקת והלוואות שאפשר לסגור`);
  if(a.loans==='5p')flags.push('מחזיר מעל 5,000 ₪ בחודש על הלוואות: לברר סכום מדויק, זה משנה את כוח הקנייה הכי הרבה');
  if(a.left==='0'||a.left==='u2')flags.push('נשאר לו מעט בסוף החודש: לבנות כרית ביטחון לפני שנכנסים לתזרים שלילי');
  if(a.work2==='self'||a.work2==='both')flags.push('עצמאי: הבנק בדרך כלל מבקש שומות ודוחות של השנתיים האחרונות, להכין מראש');
  if(goal==='home')flags.push('המטרה שלו "לקנות בעתיד בית מגורים": לברר מתי, כי זה משפיע על מס רכישה, מימון ואורך ההשקעה');
  if(cf<0)flags.push(`תזרים שלילי של כ-${fmt(-cf)} בחודש לפי התשואה הממוצעת: להראות עסקה עם תשואה גבוהה יותר או להקטין משכנתא`);
  if(a.decide==='partner_out'||a.decide==='family')flags.push('ההחלטה משותפת והשותף לא מגיע: לנסות להביא גם אותו לפגישה');
  return {fo:1,ok:true,P,M,ltv,pay,rent,cf,taxAmt:tax,costsAmt:tax+other,otherAmt:other,limit,strat,flags,y,src,E:eq[1],eqLbl:lbl('equity_r'),
    range:[cLo.P,cHi.P],need:Math.round(P*(1-ltv))+tax+other,add,miss}}
{const _bp=bizPlan;bizPlan=function(a){a=a||{};if(!('fo_name' in a)&&!('proud' in a)&&!('equity_r' in a)&&!('hh_income' in a))return _bp(a);return foPlan(a)}}
{const _ph=planHtml;planHtml=function(l){if(!l||!l.q||!l.q.a)return _ph.apply(this,arguments);const b=bizPlan(l.q.a);if(!b||!b.fo)return _ph.apply(this,arguments);
  const head=`<div class="card-head"><div><h3>תוכנית עסקית ראשונית</h3><p class="sub">נבנתה אוטומטית מהשאלון · ${esc(l.q.at||'')} · הערכה להכנה לפגישה, לא ייעוץ פיננסי. המספרים הסופיים אחרי פגישה עם שורש</p></div><span class="chip ${b.ok&&!b.miss.length?'ok':'warm'}">${b.ok?(b.miss.length?'חסרות תשובות':'מוכן לפגישה'):'חסר מידע'}</span></div>`;
  const flags=b.flags.length?`<div style="margin-top:14px"><span class="lbl-s">לשים לב בפגישה</span>${b.flags.map(f=>`<div class="flag">${ic('clock',14)}${esc(f)}</div>`).join('')}</div>`:'';
  const rest=(()=>{const h=_ph.apply(this,[l]),k=h.indexOf('<div class="card"><div class="card-head"><div><h3>מה הלקוח ענה');return k<0?'':h.slice(k,h.length-'</div>'.length)})();
  const wrap=(x)=>`<div class="grid g-main" style="align-items:start">${x}${rest}</div>`;
  if(!b.ok)return wrap(`<div class="card">${head}${flags}</div>`);
  const rg=b.range[0]===b.range[1]?'':`<span>טווח לפי התשובות: ${fmt(b.range[0])} עד ${fmt(b.range[1])}</span>`;
  return wrap(`<div class="card fo-plan">${head}
    <div class="plan-hero"><div><small>כוח קנייה משוער</small><b>${fmt(b.P)}</b><span>מוגבל בעיקר לפי ${esc(b.limit)}</span>${rg}</div>
     <div><small>משכנתא (${Math.round(b.ltv*100)}% מימון)</small><b>${fmt(b.M)}</b><span>החזר משוער ${fmt(b.pay)} בחודש (${(FOP.rate*100).toFixed(1)}%, ${FOP.years} שנה)</span></div>
     <div><small>שכירות משוערת</small><b>${fmt(b.rent)}</b><span>לפי תשואה ממוצעת של ${(b.y*100).toFixed(1)}%</span></div>
     <div class="${b.cf<0?'neg':''}"><small>תזרים חודשי</small><b>${b.cf<0?'-':''}${fmt(Math.abs(b.cf))}</b><span>שכירות פחות החזר</span></div></div>
    <div class="nudge good" style="margin-top:14px">${ic('target',16)}<span><b>כיוון מומלץ:</b> ${esc(b.strat)}.</span></div>
    <div class="plan-costs"><span>הון עצמי לפי השאלון <b>${esc(b.eqLbl)}</b> (חושב ${fmt(b.E)})</span><span>מס רכישה (${b.add?'דירה נוספת':'דירה יחידה'}) <b>${fmt(b.taxAmt)}</b></span><span>עלויות נלוות אחרות <b>${fmt(b.otherAmt)}</b></span><span>הון נדרש לעסקה <b>${fmt(b.need)}</b></span></div>
    ${flags}
    <details class="fo-det fo-src" style="margin-top:12px"><summary>על מה החישוב מבוסס</summary><ul>${b.src.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></details></div>`)}}

// render: one-line answers, the form's section titles, Fillout's title / thank-you text, name + phone filled from the card
function foPatch(root,l){const f=root&&root.querySelector('#qForm');
  if(!f){const ok=root&&root.querySelector('.pub-card.center .big-ok');if(ok&&l){const c=ok.closest('.pub-card'),h=c.querySelector('h2'),p=c.querySelector('p');if(h)h.textContent=FO_TXT.done;if(p)p.textContent=FO_TXT.doneSub}return}
  if(f.dataset.foOn)return;f.dataset.foOn='1';
  const h2=f.querySelector('h2'),sub=f.querySelector(':scope > .sub');if(h2)h2.textContent=FO_TXT.title;if(sub)sub.textContent=FO_TXT.sub;
  const fs=[...f.querySelectorAll('fieldset.qq')];
  QS.forEach((q,i)=>{const el=fs[i];if(!el)return;
    if(q.t==='short'){const ta=el.querySelector('textarea');if(ta){const inp=document.createElement('input');inp.name=q.k;inp.type=q.it||'text';inp.className='fo-in';
      if(q.it==='tel'||q.im)inp.inputMode=q.it==='tel'?'tel':q.im;if(q.it==='email')inp.autocomplete='email';if(q.k==='fo_name')inp.autocomplete='name';if(q.it==='tel')inp.autocomplete='tel';
      if(q.req)inp.required=true;inp.dir=q.it==='email'||q.it==='tel'?'ltr':'rtl';
      const pre=l&&l.id!=='preview'?(q.k==='fo_name'?l.name:q.k==='fo_phone'?l.phone:q.k==='fo_email'?l.email:''):'';if(pre)inp.value=pre;
      ta.replaceWith(inp)}}
    if(q.t==='many'&&q.req)el.dataset.req='1';
    if(q.h){const d=document.createElement('div');d.className='q-sec fo-sec';d.innerHTML=`<b>${esc(q.h)}</b>${q.hp?`<span>${esc(q.hp)}</span>`:''}${q.hn?`<em>${esc(q.hn)}</em>`:''}`;el.before(d)}
    el.classList.add('fo-q')});
  // the old template put a WANTED title before the first 'wanted' question; the Fillout list has none
}
{const _sp=showPublic;showPublic=function(h0,target,preview){try{applyQS()}catch(_){}
  // the demo's renderer knows num / text / options: a one-line answer is drawn as text here, foPatch makes it one line
  const sh=QS.filter(q=>q.t==='short');sh.forEach(q=>q.t='text');let r;try{r=_sp.apply(this,arguments)}finally{sh.forEach(q=>q.t='short')}
  const h=h0||location.hash.slice(1);
  if(h.startsWith('q-')){const id=h.slice(2),l=id==='preview'?{id:'preview'}:S.leads.find(x=>x.id===id);try{foPatch(target||$('#pub'),l)}catch(_){}}return r}}
if(isPub()&&location.hash.startsWith('#q-')){const id=location.hash.slice(3);try{foPatch($('#pub'),S.leads.find(x=>x.id===id))}catch(_){}}

// answer -> text for the card (scale answers are numbers, "many" are lists)
function foAns(q,v){if(v==null||v===''||(Array.isArray(v)&&!v.length))return '—';if(q.t==='short'||q.t==='text'||q.t==='num')return String(v);
  return [].concat(v).map(x=>((q.o||[]).find(y=>y[0]===x)||[x,x])[1]).join(', ')}
// questions that were removed from the form: their old answers still show, in Hebrew (Orel 2026-11-26 "למה מופיעות תשובות באנגלית")
// the earlier lists are kept in the database (app_state qs_emo2 / qs_fillout / qs_old, everyone can read them): look the key up there
function foOldQ(k){if(typeof S==='object'&&S)for(const n of ['qs_emo2','qs_fillout','qs_old']){const l=S[n];if(Array.isArray(l)){const q=l.find(x=>x&&x.k===k);if(q)return q}}return FO_OLDQ[k]}
const FO_OLDQ={decide:{q:'מי מקבל/ת איתך את ההחלטה?',t:'one',o:[['me','רק אני'],['partner_in','אני ובן/בת הזוג, והוא/היא יגיע/ו לפגישה'],['partner_out','אני ובן/בת הזוג, בלי להגיע לפגישה'],['family','אני והמשפחה']]}};
function foSecs(a){const out=[];let cur={h:'',items:[]};out.push(cur);
  QS.forEach(q=>{if(q.h){cur={h:q.h,items:[]};out.push(cur)}cur.items.push(`<div class="fo-a"><small>${esc(q.q)}</small><b>${esc(foAns(q,a[q.k]))}</b></div>`)});
  const known=new Set(QS.map(q=>q.k)),old=Object.keys(a||{}).filter(k=>!known.has(k)&&a[k]!==''&&a[k]!=null&&!(Array.isArray(a[k])&&!a[k].length));
  if(old.length)out.push({h:'תשובות משאלון קודם',items:old.map(k=>{const oq=foOldQ(k);return `<div class="fo-a"><small>${esc(oq?oq.q:k)}</small><b>${esc(oq?foAns(oq,a[k]):[].concat(a[k]).join(', '))}</b></div>`})});
  return out.filter(s=>s.items.length).map(s=>`${s.h?`<span class="lbl-s fo-h">${esc(s.h)}</span>`:''}<div class="fo-qa">${s.items.join('')}</div>`).join('')}
// client card: Orel 2026-11-23 "שלקוח מסיים לענות על שאלון אני רוצה לראות מה הוא ענה" -> every answer, in the form's order
const foLinkBtn=(l)=>typeof __LIVE!=='undefined'&&__LIVE.qLink?`<button type="button" class="btn glass sm" data-x="foqlink" data-id="${esc(l.id)}">🔗 העתקת קישור לשאלון</button>`:'';
// 0141 (Orel 2026-11-26 "אם מישהו התחיל למלא את השאלון ולא עד הסוף יהיה לי תיעוד על זה"): the page saves the answers so far
// (q_partial). The card loads them once per client per minute and shows them under "התחיל ולא סיים".
var FOP_=null;function foPS(){return FOP_||(FOP_=new Map())}
function foPart(l){const M=foPS(),c=M.get(l.id);if(c&&(c.busy||Date.now()-c.at<60e3))return c.row;
  if(typeof __LIVE==='undefined'||!__LIVE.qPart)return null;
  M.set(l.id,{busy:true,at:Date.now(),row:c?c.row:null});
  __LIVE.qPart(l.id).then(r=>{M.set(l.id,{at:Date.now(),row:r&&!r.done_at&&r.answers&&Object.keys(r.answers).length?r:null});if(!c||JSON.stringify(c.row)!==JSON.stringify(M.get(l.id).row))try{render()}catch(_){}},
    ()=>M.set(l.id,{at:Date.now(),row:c?c.row:null}));
  return c?c.row:null}
function foWhen(ts){const d=new Date(ts);if(isNaN(d))return '';return d.toLocaleString('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})}
function foPartHtml(l){const r=foPart(l);if(!r)return '';const a=r.answers||{},n=QS.filter(q=>{const v=a[q.k];return v!=null&&v!==''&&!(Array.isArray(v)&&!v.length)}).length,N=QS.length;
  const pct=N?Math.round(n/N*100):0;
  return `<div class="fo-part"><div class="row" style="justify-content:space-between"><b>📝 התחיל ולא סיים: ענה על ${n} מתוך ${N} שאלות (${pct}%)</b><span class="fine">עודכן ${esc(foWhen(r.at))}${r.step?` · הגיע לשאלה ${r.step}`:''}</span></div>
   <details class="fo-det"><summary>מה הוא כבר ענה</summary>${foSecs(Object.fromEntries(Object.entries(a).filter(([k,v])=>v!=null&&v!=='')))}</details></div>`}
{const _qm=qMini;qMini=function(l){if(!l)return _qm.apply(this,arguments);
  if(!l.q||!l.q.a){const pt=foPartHtml(l);return `<div class="card fade-in qm"><div class="card-head"><div><h3>שאלון לפני הפגישה</h3><p class="sub keep">הלקוח ממלא מהקישור האישי בוואטסאפ, בלי התחברות. כשהוא מסיים, התשובות מופיעות כאן ותקבלו התראה. גם אם עצר באמצע, מה שכבר ענה נשמר כאן.</p></div><span class="chip warm">${pt?'מולא חלקית':'לא מולא'}</span></div>
   ${pt}<div class="row">${foLinkBtn(l)}<button type="button" class="btn glass sm" data-x="openq" data-id="${esc(l.id)}">מילוי יחד עם הלקוח</button></div></div>`}
  return `<div class="card fade-in qm"><div class="card-head"><div><h3>מה הלקוח ענה בשאלון</h3><p class="sub keep">מולא ${esc(l.q.at||'')}</p></div><span class="chip ok">✓ מולא</span></div>
   <details class="fo-det" open><summary>כל התשובות (${QS.filter(q=>{const v=l.q.a[q.k];return v!=null&&v!==''&&!(Array.isArray(v)&&!v.length)}).length} מתוך ${QS.length})</summary>${foSecs(l.q.a)}</details>
   <div class="row" style="margin-top:8px"><button type="button" class="mini-open" data-x="ctab" data-t="plan">התוכנית העסקית ←</button>${l.q.src==='link'?'<span class="fine">מולא מהקישור בוואטסאפ</span>':''}</div></div>`}}

// when the client sends it: besides the seller (the demo already tells l.rep), the managers get it in the bell too
document.addEventListener('submit',e=>{const fm=e.target;if(!fm||fm.id!=='qForm'||fm.dataset.id==='preview')return;
  const l=S.leads.find(x=>x.id===fm.dataset.id);if(!l||!l.q||l.q.foTold)return;l.q.foTold=1;
  const to=USERS.filter(u=>u.role==='manager'&&u.id!==l.rep).map(u=>u.id);
  if(to.length){notify(to,`📝 ${l.name} סיים/ה את השאלון לפני הפגישה. התשובות בכרטיס`,l.id,'overview');try{save()}catch(_){}}});

// "העתקת קישור לשאלון": the client's personal signed link (30 days) to paste in WhatsApp
document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-x="foqlink"]');if(!b)return;e.preventDefault();e.stopPropagation();
  if(typeof __LIVE==='undefined'||!__LIVE.qLink)return;b.disabled=true;
  try{const u=await __LIVE.qLink(b.dataset.id);if(!u)throw new Error('no link');
    try{await navigator.clipboard.writeText(u);toast('הקישור לשאלון הועתק. אפשר להדביק בוואטסאפ ללקוח')}catch(_){let i=b.parentNode.querySelector('.fo-link');if(!i){i=document.createElement('input');i.className='sel fo-link';i.readOnly=true;i.dir='ltr';b.parentNode.append(i)}i.value=u;i.select();toast('הקישור מופיע ליד הכפתור: מעתיקים ושולחים ללקוח')}}
  catch(_){toast('לא הצלחנו להביא את הקישור. נסו שוב')}finally{b.disabled=false}},true);
