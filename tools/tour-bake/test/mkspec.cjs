// node mkspec.cjs r4 > spec.json  — builds the same spec the app sends (see web/live/pj-bake.js specOf)
const {pjAnalyze,PJ_LAY}=require('./analyze.cjs');
const key=process.argv[2]||'r4';
const rooms=PJ_LAY[key];const A=pjAnalyze(rooms,null);
const spec={v:1,rooms:A.R.map(r=>({n:r.n,k:r.k,x:r.x,y:r.y,w:r.w,h:r.h,en:r.en?1:0})),
 shared:A.shared.map(s=>({o:s.o,c:s.c,a:s.a,b:s.b,i:s.i,j:s.j,si:s.si,sj:s.sj,t:s.t,dm:s.dm??null})),
 ext:A.ext.map(e=>({o:e.o,c:e.c,a:e.a,b:e.b,i:e.i,s:e.s,t:e.t,ww:e.ww??null,wm:e.wm??null})),
 door:Object.fromEntries(Object.entries(A.door).map(([i,s])=>[i,A.shared.indexOf(s)])),north:0,style:'modern',floor:6};
console.log(JSON.stringify(spec));
