async function vcDecode(b64){
  const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
  const txt=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(txt)))].map(b=>b.toString(16).padStart(2,'0')).join('');
  const lines=txt.split('\n'); const D=lines.shift().split(',');
  const T={1:'Incoming Call',4:'Extension Outgoing',10:'Click2Call leg2'};
  const reps=['','תמרה סלולר','שוהם נייד','שניר עיני נייד','מור ארץ קדושה סלולר חדש','רוין','סיום שיחה עם הודעה','עסק my side','ממתין לחיוג'];
  const NON=new Set([6,7,8]);
  const dec=v=>v.startsWith('#')?D[+v.slice(1)]:v;
  const base=Date.UTC(2026,10,1); let s=0; const seen={}; const rows=[];
  for(const l of lines){
    const [t,ds,c,g,d,dur,ri,a]=l.split('|'); s+=+ds;
    const at=new Date(base+s*1000).toISOString().slice(0,19).replace('T',' ');
    const r={type_name:T[t],at_local:at,dial_status:a==='A'?'ANSWER':'NOANSWER',caller:dec(c),target:dec(g),did:dec(d),duration:+dur,
      rep_name:NON.has(+ri)?'':reps[+ri],queue:NON.has(+ri)?reps[+ri]:''};
    const key=[at,r.type_name,r.caller,r.target,r.did,dur].join('|'); seen[key]=(seen[key]||0)+1;
    const h=[...new Uint8Array(await crypto.subtle.digest('SHA-1',new TextEncoder().encode(key)))].map(b=>b.toString(16).padStart(2,'0')).join('');
    r.call_id='XL-'+h.slice(0,20)+(seen[key]>1?'-'+seen[key]:'');
    rows.push(r);
  }
  return {sha,rows};
}
if (typeof module!=='undefined') module.exports=vcDecode;
