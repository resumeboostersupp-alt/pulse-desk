# bp3 (beat the price round 3, 2026-12-26): props-book coverage on an export of the estimates table, COUNTS ONLY.
# Reads crowd Props rows' subject, made_at and due_at and props-book rows' detail.ticker and detail.bookAt.
# Never reads hit, outcome or graded_at of any row. Usage: python3 research/bp3/coverage.py <estimates.ndjson>
import json,sys,collections
crowd={}; book=collections.defaultdict(list); made=collections.Counter()
for l in open(sys.argv[1]):
    r=json.loads(l); d=r.get('detail') or {}
    if r['kind']=='crowd' and d.get('group')=='Props':
        made[r['made_at'][11:13]]+=1
        c=crowd.get(r['subject'])
        if c is None or r['made_at']>c[0]: crowd[r['subject']]=(r['made_at'],r['due_at'])
    elif r['kind']=='props-book' and d.get('ticker'):
        book['-'.join(d['ticker'].split('-')[:3])].append(d['bookAt'])
pl=lambda t:'-'.join(t.split('-')[:3])
n=collections.Counter(); per=collections.defaultdict(collections.Counter)
for t,(m,due) in crowd.items():
    bs=book.get(pl(t),[])
    k='before' if any(b<m.replace('+00:00','Z') for b in bs) else ('after-only' if bs else 'none')
    n[k]+=1; per[due[:10]][k]+=1
print(dict(n)); print('crowd write hours',sorted(made.items()))
for d in sorted(per): print(d,dict(per[d]))
