// Specs for every apartment type of the real projects (Orel 2026-12-01: Blender in all 3D tours).
//   node tools/tour-bake/mkspecs-projects.cjs <out_dir>  ->  <out_dir>/<project>-<type>.json, then pipeline.sh on each.
// Same analysis as the app (pjAnalyze copied from demo-source.html at run time) plus fixes the real plans need:
// wall-thick gaps between rooms closed, every room reachable from the entrance, and per-plan data fixes checked on the plan image.
const fs=require('fs');const src=fs.readFileSync(__dirname+'/../../web/live/demo-source.html','utf8');
const grab=(name)=>{const i=src.indexOf(name);let d=0,j=src.indexOf('{',i);for(let k=j;k<src.length;k++){if(src[k]=='{')d++;else if(src[k]=='}'){d--;if(!d)return src.slice(i,k+1)}}};
const hub=src.match(/const PJ_HUB=[^;]+;/)[0];
const pjAnalyze=new Function(hub+grab('function pjAnalyze(')+';return pjAnalyze')();
// plans measured as interior sizes leave a wall-thick gap between rooms (no shared edge -> no door, no route);
// move facing edges with a 6-32 cm gap to the middle (= wall centerline), as on the Rayk plans
// every room must be reachable from the entrance hubs; a room that is not gets a door on its longest shared
// edge with a reachable room (hubs first). Real plans: a plan door near the en-suite took the master's only door.
function connect(spec){const R=spec.rooms,S=spec.shared,HUB={living:1,kitchen:1,hall:1};
 for(let it=0;it<R.length;it++){const reach=new Set(R.map((r,i)=>HUB[r.k]?i:-1).filter(i=>i>=0));let grew=true;
  while(grew){grew=false;for(const sh of S){if(sh.t==='wall')continue;if(reach.has(sh.i)!==reach.has(sh.j)){reach.add(sh.i);reach.add(sh.j);grew=true}}}
  const un=R.map((r,i)=>i).filter(i=>!reach.has(i)&&R[i].k!=='balc');if(!un.length)return;
  let best=null;for(const i of un)for(const sh of S){if(sh.t!=='wall')continue;const o=sh.i===i?sh.j:sh.j===i?sh.i:-1;if(o<0||!reach.has(o)||R[o].k==='balc')continue;
   const L=sh.b-sh.a;if(L<.75)continue;const sc=L+(HUB[R[o].k]?10:0);if(!best||sc>best.sc)best={sh,sc,i}}
  if(!best){console.error('UNREACHABLE',un.map(i=>R[i].n).join(','));return}
  best.sh.t='door';best.sh.dm=null;const k=S.indexOf(best.sh);if(spec.door[best.i]==null)spec.door[best.i]=k;console.error('ADDED DOOR',R[best.i].n)}}
function closeGaps(rooms0){const R=rooms0.map(r=>({...r}));const G=.32,MIN=.06;
 const bad=()=>{for(let i=0;i<R.length;i++)for(let j=i+1;j<R.length;j++){const A=R[i],B=R[j];const ox=Math.min(A.x+A.w,B.x+B.w)-Math.max(A.x,B.x),oy=Math.min(A.y+A.h,B.y+B.h)-Math.max(A.y,B.y);if(ox>.02&&oy>.02)return true}return false};
 for(let pass=0;pass<3;pass++){for(let i=0;i<R.length;i++)for(let j=0;j<R.length;j++){if(i===j)continue;const A=R[i],B=R[j];
  for(const ax of ['x','y']){const ay=ax==='x'?'y':'x',aw=ax==='x'?'w':'h',ah=ax==='x'?'h':'w';
   const g=B[ax]-(A[ax]+A[aw]),ov=Math.min(A[ay]+A[ah],B[ay]+B[ah])-Math.max(A[ay],B[ay]);
   if(!(g>MIN&&g<=G&&ov>.3))continue;
   const sv=[A[aw],B[ax],B[aw]],e0=A[ax]+A[aw],e1=B[ax];
   // meet in the middle; if that overlaps a third room, let only one of them grow across the gap
   for(const m of [e0+g/2,e0,e1]){A[aw]=m-A[ax];B[aw]=e1+sv[2]-m;B[ax]=m;if(!bad())break;A[aw]=sv[0];B[ax]=sv[1];B[aw]=sv[2]}}}}
 return R}
for(const [f,v] of [[__dirname+'/../../web/live/pj-rayk-data.js','PJ_RAYK'],[__dirname+'/../../web/live/pj-psk-data.js','PJ_PSK']]){
 const o=new Function(fs.readFileSync(f,'utf8')+';return '+v)();
 for(const t of o.types){if(!t.rooms||t.rooms.length<2)continue;// data fixes for the tour only (checked against the plan image 1/12): T3 "חדר ארונות" is the corridor in front of the master door
const fix={'psk1-T3':{11:{n:'מסדרון',k:'hall'}}}[o.id+'-'+t.id]||{};
const rooms=closeGaps(t.rooms.map((r,i)=>fix[i]?{...r,...fix[i]}:r));const A=pjAnalyze(rooms,t.ops);
  const spec={v:1,rooms:A.R.map(r=>({n:r.n,k:r.k,x:r.x,y:r.y,w:r.w,h:r.h,en:r.en?1:0})),
  shared:A.shared.map(s=>({o:s.o,c:s.c,a:s.a,b:s.b,i:s.i,j:s.j,si:s.si,sj:s.sj,t:s.t,dm:s.dm??null})),
  ext:A.ext.map(e=>({o:e.o,c:e.c,a:e.a,b:e.b,i:e.i,s:e.s,t:e.t,ww:e.ww??null,wm:e.wm??null})),
  door:Object.fromEntries(Object.entries(A.door).map(([i,s])=>[i,A.shared.indexOf(s)])),north:+t.north||0,style:'modern',floor:5};
  // T3: the kitchen counter wall runs along the corridor (plan image), not an opening
  if(o.id==='psk1'&&t.id==='T3')spec.shared.forEach(sh=>{if((sh.i===3&&sh.j===11)||(sh.i===11&&sh.j===3))sh.t='wall'});
  connect(spec);
  fs.writeFileSync((process.argv[2]||'specs')+`/${o.id}-${t.id}.json`,JSON.stringify(spec));console.log(o.id,t.id,t.rooms.length,'rooms')}}
