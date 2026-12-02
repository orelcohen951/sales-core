/* ---------- שאלון: שאלה אחת בכל עמוד + אחוז שנשאר (Orel 2026-11-18) ----------
   Layout only. The demo's #qForm is rendered 1:1 (same questions, names and submit handler);
   this layer shows one fieldset at a time, adds a progress bar and next/back buttons,
   and checks required answers itself (hidden fields can't use the browser's "required"). */
const QSTEP={};// per lead: {i: current step, v: {name: value|[values]}} so a re-render keeps the answers
function qsMount(root){
  const f=root&&root.querySelector('#qForm');if(!f||f.dataset.qsOn)return;f.dataset.qsOn='1';f.classList.add('qs-on');f.noValidate=true;
  const fs=[...f.querySelectorAll('fieldset.qq')];if(!fs.length)return;
  fs.forEach(el=>{const prev=el.previousElementSibling;if(prev&&prev.classList.contains('q-sec')){el.prepend(prev);prev.classList.add('qs-sec')}
    el.querySelectorAll('[required]').forEach(x=>{x.removeAttribute('required');el.dataset.req='1'})});
  const sub=f.querySelector('button[type=submit]'),intro=f.querySelector('.sub');
  const bar=document.createElement('div');bar.className='qs-prog';bar.innerHTML='<div class="qs-prog-t"><b class="qs-n"></b><span class="qs-left"></span></div><div class="qs-track"><i></i></div>';
  (intro||f.querySelector('h2')).after(bar);
  const nav=document.createElement('div');nav.className='qs-nav';nav.innerHTML='<button type="button" class="btn brand big qs-next">הבא</button><button type="button" class="btn glass qs-back">הקודם</button>';
  sub.before(nav);nav.prepend(sub);
  const st=QSTEP[f.dataset.id]||(QSTEP[f.dataset.id]={i:0,v:{}});
  Object.entries(st.v).forEach(([k,v])=>{[].concat(v).forEach(val=>{f.querySelectorAll(`[name="${CSS.escape(k)}"]`).forEach(x=>{if(x.type==='radio'||x.type==='checkbox'){if(x.value===val)x.checked=true}else x.value=val})})});
  qsShow(f,Math.min(st.i,fs.length-1),true);
}
function qsSteps(f){return [...f.querySelectorAll('fieldset.qq')]}
function qsAnswered(el){const ins=[...el.querySelectorAll('input,textarea')];
  return ins.some(x=>(x.type==='radio'||x.type==='checkbox')?x.checked:String(x.value).trim()!=='')}
function qsSave(f){const st=QSTEP[f.dataset.id];if(!st)return;const fd=new FormData(f),v={};
  for(const [k,val] of fd.entries()){v[k]=k in v?[].concat(v[k],val):val}st.v=v}
function qsShow(f,i,first){const fs=qsSteps(f),n=fs.length,st=QSTEP[f.dataset.id];st.i=i;
  fs.forEach((el,j)=>el.classList.toggle('qs-cur',j===i));
  const left=Math.round((n-i)/n*100);
  f.querySelector('.qs-n').textContent=`שאלה ${i+1} מתוך ${n}`;
  f.querySelector('.qs-left').textContent=`נשארו ${left}% לסיום`;
  f.querySelector('.qs-track i').style.width=Math.round(i/n*100)+'%';
  const intro=f.querySelector(':scope > .sub');if(intro)intro.hidden=i>0;
  f.querySelector('.qs-back').hidden=i===0;
  const last=i===n-1;f.querySelector('.qs-next').hidden=last;f.querySelector('button[type=submit]').hidden=!last;
  const err=f.querySelector('.qs-err');if(err)err.remove();
  if(!first){const top=f.closest('.pub');if(top&&!f.closest('.ph-pub'))window.scrollTo({top:0,behavior:'smooth'});
    const inp=fs[i].querySelector('input[type=number],textarea');if(inp&&matchMedia('(hover:hover)').matches)inp.focus({preventScroll:true})}
}
function qsErr(f,el){let e=el.querySelector('.qs-err');if(!e){e=document.createElement('p');e.className='qs-err';el.append(e)}e.textContent='צריך לענות על השאלה הזו כדי להמשיך'}
function qsNext(f){const fs=qsSteps(f),i=QSTEP[f.dataset.id].i;
  if(fs[i].dataset.req&&!qsAnswered(fs[i])){qsErr(f,fs[i]);return}
  qsSave(f);if(i<fs.length-1)qsShow(f,i+1)}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('.qs-next,.qs-back');if(!b)return;const f=b.closest('#qForm');if(!f||!QSTEP[f.dataset.id])return;
  e.preventDefault();if(b.classList.contains('qs-next'))qsNext(f);else{qsSave(f);qsShow(f,Math.max(0,QSTEP[f.dataset.id].i-1))}});
// one-answer questions move on by themselves right after the tap
document.addEventListener('change',e=>{const t=e.target,f=t&&t.closest&&t.closest('form.qs-on');if(!f||!QSTEP[f.dataset.id])return;qsSave(f);
  const el=t.closest('fieldset.qq');const er=el&&el.querySelector('.qs-err');if(er)er.remove();
  if(t.type==='radio'&&el&&el.classList.contains('qs-cur')){const fs=qsSteps(f),i=fs.indexOf(el);if(i<fs.length-1)setTimeout(()=>{if(QSTEP[f.dataset.id].i===i)qsShow(f,i+1)},280)}});
document.addEventListener('input',e=>{const f=e.target&&e.target.closest&&e.target.closest('form.qs-on');if(f&&QSTEP[f.dataset.id])qsSave(f)});
// Enter in a number field = "next"; the final submit only goes through when every required answer is there
document.addEventListener('submit',e=>{const f=e.target;if(!f||f.id!=='qForm'||!f.classList.contains('qs-on'))return;const fs=qsSteps(f),st=QSTEP[f.dataset.id];
  if(st.i<fs.length-1&&!f.dataset.qsAll){e.preventDefault();e.stopImmediatePropagation();qsNext(f);return}
  const miss=fs.findIndex(el=>el.dataset.req&&!qsAnswered(el));
  if(miss>=0){e.preventDefault();e.stopImmediatePropagation();qsShow(f,miss);qsErr(f,fs[miss]);return}
  qsSave(f);delete QSTEP[f.dataset.id]},true);
{const _qsp=showPublic;showPublic=function(h0,target,preview){const r=_qsp.apply(this,arguments);
  const h=h0||location.hash.slice(1);if(h.startsWith('q-'))qsMount(target||$('#pub'));return r}}
// a scripted fill (the guided demo tour) fills every field and calls requestSubmit from any step: let it through
{const _rs=HTMLFormElement.prototype.requestSubmit;if(_rs)HTMLFormElement.prototype.requestSubmit=function(){if(this.id==='qForm'&&this.classList.contains('qs-on')){this.dataset.qsAll='1';qsSave(this)}return _rs.apply(this,arguments)}}
// the page may already show the questionnaire (opened straight from the link) before this layer loaded
if(isPub()&&location.hash.startsWith('#q-'))qsMount($('#pub'));
