// copied from web/live/demo-source.html for offline tests (do not edit here)
const PJ_HUB={living:1,kitchen:1,hall:1};
const PJ_LAY={
 r3:[{n:'מרפסת',k:'balc',x:0,y:0,w:5.5,h:2},{n:'סלון ופינת אוכל',k:'living',x:0,y:2,w:5.5,h:5},{n:'מטבח',k:'kitchen',x:5.5,y:2,w:4.5,h:3},{n:'מבואה',k:'hall',x:5.5,y:5,w:4.5,h:2},{n:'חדר הורים',k:'master',x:0,y:7,w:3.8,h:3.6},{n:'חדר רחצה',k:'bath',x:3.8,y:7,w:1.7,h:3.6},{n:'ממ״ד',k:'mamad',x:5.5,y:7,w:4.5,h:3.6}],
 r4:[{n:'מרפסת',k:'balc',x:0,y:0,w:6.5,h:2},{n:'סלון ופינת אוכל',k:'living',x:0,y:2,w:6.5,h:5.5},{n:'מטבח',k:'kitchen',x:6.5,y:2,w:5.5,h:3.5},{n:'מבואה',k:'hall',x:6.5,y:5.5,w:5.5,h:2},{n:'חדר הורים',k:'master',x:0,y:7.5,w:4.2,h:4},{n:'חדר רחצה',k:'bath',x:4.2,y:7.5,w:2.3,h:2},{n:'מקלחת הורים',k:'bath',en:1,x:4.2,y:9.5,w:2.3,h:2},{n:'ממ״ד',k:'mamad',x:6.5,y:7.5,w:2.8,h:4},{n:'חדר ילדים',k:'bed',x:9.3,y:7.5,w:2.7,h:4}],
 r5:[{n:'מרפסת',k:'balc',x:0,y:0,w:8,h:2.2},{n:'סלון ופינת אוכל',k:'living',x:0,y:2.2,w:8,h:5.8},{n:'מטבח',k:'kitchen',x:8,y:2.2,w:6,h:3.8},{n:'מבואה',k:'hall',x:8,y:6,w:6,h:2},{n:'חדר הורים',k:'master',x:0,y:8,w:4.5,h:4},{n:'חדר רחצה',k:'bath',x:4.5,y:8,w:2,h:2},{n:'מקלחת הורים',k:'bath',en:1,x:4.5,y:10,w:2,h:2},{n:'חדר ילדים',k:'bed',x:6.5,y:8,w:2.6,h:4},{n:'ממ״ד',k:'mamad',x:9.1,y:8,w:2.4,h:4},{n:'חדר עבודה',k:'bed',x:11.5,y:8,w:2.5,h:4}]};
function pjAnalyze(rooms,ops){
  const E=.06,R=rooms.map((r,i)=>({...r,i}));
  const edges=r=>[{o:'h',c:r.y,a:r.x,b:r.x+r.w,s:'N'},{o:'h',c:r.y+r.h,a:r.x,b:r.x+r.w,s:'S'},{o:'v',c:r.x,a:r.y,b:r.y+r.h,s:'W'},{o:'v',c:r.x+r.w,a:r.y,b:r.y+r.h,s:'E'}];
  const opp={N:'S',S:'N',W:'E',E:'W'},shared=[];
  R.forEach((A,i)=>R.forEach((B,j)=>{if(j<=i)return;edges(A).forEach(ea=>edges(B).forEach(eb=>{if(ea.o!==eb.o||eb.s!==opp[ea.s]||Math.abs(ea.c-eb.c)>E)return;
    const a=Math.max(ea.a,eb.a),b=Math.min(ea.b,eb.b);if(b-a>.08)shared.push({o:ea.o,c:(ea.c+eb.c)/2,a,b,i,j,si:ea.s,sj:eb.s})}))}));
  const ext=[];
  R.forEach((A,i)=>edges(A).forEach(e=>{let segs=[[e.a,e.b]];shared.filter(s=>(s.i===i&&s.si===e.s)||(s.j===i&&s.sj===e.s)).forEach(s=>{segs=segs.flatMap(([a,b])=>{const o=[];if(s.a>a+.02)o.push([a,Math.min(b,s.a)]);if(s.b<b-.02)o.push([Math.max(a,s.b),b]);return s.b<=a||s.a>=b?[[a,b]]:o})});
    segs.forEach(([a,b])=>{if(b-a>.08)ext.push({o:e.o,c:e.c,a,b,i,s:e.s})})}));
  // door targets: hubs first (largest overlap), ensuite baths to the master bedroom
  const adj=i=>shared.filter(s=>s.i===i||s.j===i).map(s=>({s,k:s.i===i?s.j:s.i,len:s.b-s.a}));
  const door={};
  R.forEach((A,i)=>{if(PJ_HUB[A.k])return;const c=adj(i).filter(x=>x.len>=.75);if(!c.length)return;let pick;
    if(A.k==='balc')pick=c.filter(x=>R[x.k].k==='living').sort((a,b)=>b.len-a.len)[0]||c.filter(x=>PJ_HUB[R[x.k].k]).sort((a,b)=>b.len-a.len)[0];
    else if(A.en)pick=c.find(x=>R[x.k].k==='master');
    if(!pick)pick=c.filter(x=>PJ_HUB[R[x.k].k]).sort((a,b)=>b.len-a.len)[0];
    if(!pick)pick=c.filter(x=>R[x.k].k!=='balc'&&R[x.k].k!=='bath').sort((a,b)=>b.len-a.len)[0]||c.sort((a,b)=>b.len-a.len)[0];
    if(pick)door[i]=pick.s});
  // real doors and windows read from the plan win over the rules above
  const near=(e,p,tol)=>{const along=e.o==='h'?p.x:p.y,across=e.o==='h'?p.y:p.x;return Math.abs(across-e.c)<tol&&along>e.a-.1&&along<e.b+.1?along:null};
  const PD=ops&&Array.isArray(ops.doors)&&ops.doors.length?ops.doors:null,PW=ops&&Array.isArray(ops.wins)&&ops.wins.length?ops.wins:null,real=new Set();
  if(PD){PD.forEach(p=>{let best=null,bd=.6;shared.forEach(sh=>{if(PJ_HUB[R[sh.i].k]&&PJ_HUB[R[sh.j].k])return;const al=near(sh,p,bd);if(al==null)return;const d=Math.abs((sh.o==='h'?p.y:p.x)-sh.c);if(d<bd){bd=d;best={sh,al}}});
      if(best){const sh=best.sh,hw=Math.min(.45,(sh.b-sh.a-.2)/2);sh.dm=Math.max(sh.a+.1+hw,Math.min(sh.b-.1-hw,best.al));real.add(sh);[sh.i,sh.j].forEach(k=>{if(!PJ_HUB[R[k].k]&&!(door[k]&&real.has(door[k])))door[k]=sh})}});}
  shared.forEach(s=>{const A=R[s.i],B=R[s.j];
    if(PJ_HUB[A.k]&&PJ_HUB[B.k])s.t='open';
    else if((A.k==='balc'||B.k==='balc')&&(door[s.i]===s||door[s.j]===s))s.t='glass';
    else s.t=(door[s.i]===s||door[s.j]===s||real.has(s))?'door':'wall'});
  ext.forEach(e=>{const k=R[e.i].k;e.t=k==='balc'?'rail':(['living','kitchen','bed','master','mamad'].includes(k)&&e.b-e.a>=1.6)?'win':(k==='bath'&&e.b-e.a>=1.2?'swin':'wall')});
  if(PW)ext.forEach(e=>{const k=R[e.i].k;if(k==='balc')return;const hits=PW.map(p=>({p,al:near(e,p,.6)})).filter(h=>h.al!=null);if(!hits.length){e.t='wall';return}
    const h=hits[0],L=e.b-e.a;e.t=k==='bath'?'swin':'win';e.ww=Math.max(.5,Math.min(L-.2,+h.p.w||(k==='bath'?.7:1.6)));e.wm=Math.max(e.a+.1+e.ww/2,Math.min(e.b-.1-e.ww/2,h.al))});
  return {R,shared,ext,door};
}

module.exports={pjAnalyze,PJ_LAY};
