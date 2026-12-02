import json,datetime,collections,gzip,base64,hashlib
R=json.load(open('rows.json'))
R.sort(key=lambda x:x['at_local'])
T={'Incoming Call':1,'Extension Outgoing':4,'Click2Call leg2':10}
reps=['','תמרה סלולר','שוהם נייד','שניר עיני נייד','מור ארץ קדושה סלולר חדש','רוין','סיום שיחה עם הודעה','עסק my side','ממתין לחיוג']
base=datetime.datetime(2026,11,1)
cnt=collections.Counter()
for x in R:
  for k in ('caller','target','did'): cnt[x[k]]+=1
D=[n for n,c in cnt.most_common() if c>=3 and n]
idx={n:i for i,n in enumerate(D)}
def enc(n): return ('#%d'%idx[n]) if n in idx else n
L=[','.join(D)]; prev=0
for x in R:
  s=int((datetime.datetime.strptime(x['at_local'],'%Y-%m-%d %H:%M:%S')-base).total_seconds())
  ri=reps.index(x['rep_name'] or x['queue'])
  L.append('|'.join(map(str,[T[x['type_name']],s-prev,enc(x['caller']),enc(x['target']),enc(x['did']),x['duration'],ri,'A' if x['dial_status']=='ANSWER' else ''])))
  prev=s
t='\n'.join(L).encode()
b=base64.b64encode(gzip.compress(t,9,mtime=0)).decode()
print(len(D),len(t),len(b),hashlib.sha256(t).hexdigest())
open('all.b64','w').write(b)
# expected checks
print('rows',len(R),'answered',sum(x['dial_status']=='ANSWER' for x in R),'talk',sum(x['duration'] for x in R))
