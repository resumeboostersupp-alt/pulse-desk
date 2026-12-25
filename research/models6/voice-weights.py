# models6 item 3 (2026-12-25): inverse-variance voice weights against wx-ens-v1's equal mean, from one stored copy of the
# estimates table (ndjson, the read-only backup route's rows). Usage: python3 voice-weights.py <estimates.ndjson>
import json,sys,collections,math,datetime,re
rows=[json.loads(l) for l in open(sys.argv[1])]
Phi=lambda z: 0.5*(1+math.erf(z/math.sqrt(2)))
def chances(rg,x,s):
  return [ (Phi(((c['hi']+0.5)-x)/s) if c['hi'] is not None else 1.0) - (Phi(((c['lo']-0.5)-x)/s) if c['lo'] is not None else 0.0) for c in rg]
d2=datetime.date.fromisoformat
F=collections.defaultdict(dict)
for r in rows:
  if r['kind']!='weather-fwd': continue
  st,v=r['subject'].split('|'); F[(st,v)][r['slot'][:10]]=r
def past(st,v,D,made):
  ms=[]
  for D2,r2 in F[(st,v)].items():
    k=(d2(D)-d2(D2)).days; o=r2.get('outcome') or {}
    if 2<=k<=22 and r2.get('graded_at') and r2['graded_at']<made and o.get('reading') is not None and r2['detail'].get('center') is not None:
      ms.append(o['reading']-r2['detail']['center'])
  if len(ms)<7: return None
  m=sum(ms)/len(ms); var=sum((x-m)**2 for x in ms)/(len(ms)-1); return m,var,sum(x*x for x in ms)/len(ms)
# our stored chances (first crowd row 14-16Z on the fwd write date) -> fitted spread, as models3 g1brier
byt=collections.defaultdict(list)
for r in rows:
  d=r['detail'] or {}
  if r['kind']=='crowd' and d.get('group')=='Weather': byt[r['subject']].append(r)
def oursfor(rg,made):
  out=[]
  for c in rg:
    rs=[r for r in byt.get(c['ticker'],[]) if r['made_at'][:10]==made[:10] and int(r['made_at'][11:13]) in (14,15,16)]
    if not rs: return None
    out.append(sorted(rs,key=lambda r:r['made_at'])[0]['detail'].get('ours'))
  return None if any(p is None for p in out) else out
def fit(rg,p):
  best=None
  for s10 in range(10,80):
    s=s10/10
    for c10 in range(-300,1300,2):
      c=c10/10
      q=chances(rg,c,s); e=sum((a-b)**2 for a,b in zip(p,q))
      if best is None or e<best[0]: best=(e,c,s)
  return best
S=[]
for (st,v),byd in F.items():
  if v!='crowd': continue
  for D,r in byd.items():
    o=r.get('outcome') or {}; y=o.get('reading')
    if y is None: continue
    rec={'st':st,'D':D,'kind':r['detail'].get('kind'),'y':y,'rg':r['detail']['ranges']}
    ok=True
    for vv in ('nbm','hrrr','nws'):
      r2=F[(st,vv)].get(D)
      if not r2 or r2['detail'].get('center') is None: ok=False; break
      p=past(st,vv,D,r2['made_at'])
      if not p: ok=False; break
      m,var,mse=p
      if vv=='nws': rec[vv]=r2['detail']['center']; rec[vv+'_e']=mse
      else: rec[vv]=r2['detail']['center']+m; rec[vv+'_e']=var
    if not ok: continue
    if max(rec[k] for k in ('nbm','hrrr','nws'))-min(rec[k] for k in ('nbm','hrrr','nws'))>12: continue
    p=oursfor(rec['rg'],r['made_at'])
    if p is None: continue
    yy=[1 if (c['lo'] is None or y>=c['lo']) and (c['hi'] is None or y<=c['hi']) else 0 for c in rec['rg']]
    if sum(yy)!=1: continue
    e,c,s=fit(rec['rg'],p); rec['s']=s; rec['yy']=yy; rec['oursB']=sum((a-b)**2 for a,b in zip(p,yy))
    rec['priceB']=sum(((cc.get('crowd') or 0)-b)**2 for cc,b in zip(rec['rg'],yy))
    S.append(rec)
print('station-days',len(S),'dates',len(set(x['D'] for x in S)),min(x['D'] for x in S),max(x['D'] for x in S))
def eq(x): return (x['nbm']+x['hrrr']+x['nws'])/3
def ivw(x):
  w={k:1/max(x[k+'_e'],0.25) for k in ('nbm','hrrr','nws')}; return sum(w[k]*x[k] for k in w)/sum(w.values())
ds=sorted(set(x['D'] for x in S)); h=len(ds)//2
halves={'first':set(ds[:h]),'second':set(ds[h:]),'all':set(ds)}
def B(x,c): return sum((a-b)**2 for a,b in zip(chances(x['rg'],c,x['s']),x['yy']))
for name,H in halves.items():
  L=[x for x in S if x['D'] in H]
  mae_e=sum(abs(eq(x)-x['y']) for x in L)/len(L); mae_i=sum(abs(ivw(x)-x['y']) for x in L)/len(L)
  be=sum(B(x,eq(x)) for x in L)/len(L); bi=sum(B(x,ivw(x)) for x in L)/len(L)
  # t by date cluster on Brier difference
  by=collections.defaultdict(float)
  for x in L: by[x['D']]+=B(x,eq(x))-B(x,ivw(x))
  n=len(L); mdiff=(be-bi); G=len(by)
  var=sum((v-mdiff*sum(1 for x in L if x['D']==k))**2 for k,v in by.items())/(n*n)*G/(G-1)
  print(f"{name:6s} n={len(L)} dates={len(H)} MAE eq {mae_e:.3f} ivw {mae_i:.3f} | Brier/stday eq {be:.4f} ivw {bi:.4f} gain {mdiff:+.4f} t {mdiff/math.sqrt(var):.2f} | ours {sum(x['oursB'] for x in L)/n:.4f} price {sum(x['priceB'] for x in L)/n:.4f}")
w=collections.defaultdict(list)
for x in S:
  t=sum(1/max(x[k+'_e'],0.25) for k in ('nbm','hrrr','nws'))
  for k in ('nbm','hrrr','nws'): w[k].append(1/max(x[k+'_e'],0.25)/t)
print('mean weights',{k:round(sum(v)/len(v),3) for k,v in w.items()})
