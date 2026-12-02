/* ---- one simple tile for the whole system (see ui-tile.css) ----
   uiTile(): builds a tile in the agreed look. uiTileWire(): every .card.kpi with secondary lines gets a "פרטים"
   button that opens them in place (the tile's own click, if any, still works). Nothing is removed from any screen. */
/* pace, three states in every screen (Orel 2026-11-23: "בקצב, מתחת לקצב או מעל הקצב בהכל, ורק מתחת לקצב יהיה אדום").
   a = actual so far, exp = where the target says we should be today. On pace = within 10% of exp, or equal to exp rounded
   (the number shown as "צריך היום"); above / below = beyond that. Only below is red. */
function paceState(a,exp){if(exp==null||!(+exp>0))return null;a=+a||0;exp=+exp;const r=Math.round(exp);
  if(a<exp*.9&&a<r)return {k:'down',cls:'bad',chip:'late',chg:'down',i:'▼',t:'מתחת לקצב'};
  if(a>exp*1.1&&a>r)return {k:'up',cls:'ok',chip:'ok',chg:'up',i:'▲',t:'מעל הקצב'};
  return {k:'on',cls:'pon',chip:'pon',chg:'pon',i:'✓',t:'בקצב'}}
function paceChip(ps){return ps?`<span class="chip ${ps.chip}">${ps.i} ${ps.t}</span>`:''}
function uiTile(o){const n=v=>typeof v==='number'?v.toLocaleString('he-IL'):v;
  const has=o.target!=null&&+o.target>0,pct=has?Math.max(0,Math.min(100,Math.round((+o.raw||0)/+o.target*100))):0;
  return `<div class="card kpi ut ${o.cls||''}"${o.attrs?' '+o.attrs:''}><div class="lbl">${o.title}</div><div class="val">${n(o.value)}</div>`
    +(has?`<div class="ut-of">מתוך יעד ${n(+o.target)}</div><div class="ut-bar" role="img" aria-label="${pct}% מהיעד"><i class="${o.tone||''}" style="width:${pct}%"></i>${o.pace!=null?`<b style="inset-inline-start:${Math.min(100,o.pace)}%" title="איפה צריך להיות היום"></b>`:''}</div>`:'')
    +(o.chip?`<span class="chg ${o.chipTone||'flat'}">${o.chip}</span>`:'')
    +(o.details?`<div class="hint">${o.details}</div>`:'')+`</div>`}
function uiTileWire(root){(root||document).querySelectorAll('#view .card.kpi:not([data-ut])').forEach(t=>{t.dataset.ut='1';
  const h=[...t.querySelectorAll(':scope>.hint,:scope>.sub')].filter(x=>x.textContent.trim());if(!h.length)return;
  const b=document.createElement('button');b.type='button';b.className='ut-more';b.textContent='פרטים';b.setAttribute('aria-expanded','false');t.appendChild(b)})}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('.ut-more');if(!b)return;e.preventDefault();e.stopPropagation();
  const t=b.closest('.card.kpi'),o=t.classList.toggle('ut-open');b.setAttribute('aria-expanded',String(o))},true);
(function(){let q=0;const run=()=>{q=0;uiTileWire()};new MutationObserver(()=>{if(!q)q=requestAnimationFrame(run)}).observe(document.documentElement,{childList:true,subtree:true});run()})();
