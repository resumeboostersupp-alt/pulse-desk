# card7: do the two programs agree? python3 -I agree.py <out folder> <judge|power>
import json, sys
o, w = sys.argv[1:3]
rd = lambda f: {l.split(' ')[0]: [float(x) for x in l.split(' ')[1:]] for l in open(f)}
a, b = rd(f'{o}/{w}-rows-ts.txt'), rd(f'{o}/{w}-rows-py.txt')
assert a.keys() == b.keys(), (len(a), len(b), list(a.keys() ^ b.keys())[:3])
most = [max(abs(a[k][i] - b[k][i]) for k in a) for i in range(4)]
x, y = json.load(open(f'{o}/{w}-ts.json')), json.load(open(f'{o}/{w}-py.json'))
assert x['fit'] == y['fit'] and x['skipped'] == y['skipped'], (x['fit'], y['fit'])
same = [p['passes'] == q['passes'] for p, q in zip(x['kinds'], y['kinds'])]
gains = max(abs(p['vs'][k]['mean'] - q['vs'][k]['mean']) for p, q in zip(x['kinds'], y['kinds']) for k in ('share', 'plain'))
ts = max(abs(p['vs'][k]['t'] - q['vs'][k]['t']) for p, q in zip(x['kinds'], y['kinds']) for k in ('share', 'plain'))
print(json.dumps(dict(rows=len(a), sameFit=True, sameAnswers=all(same), mostApart=dict(ours=most[0], share=most[1], plain=most[2], came=most[3]), gains=gains, t=ts)))
