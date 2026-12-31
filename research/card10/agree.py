# card10: do the two programs agree? python3 -I agree.py <out folder> <try|judge>. It fails when a chance is over 0.000001 apart.
import json, sys
o, w = sys.argv[1:3]
rd = lambda f: {l.split(' ')[0]: [float(x) for x in l.split(' ')[1:]] for l in open(f)}
a, b = rd(f'{o}/{w}-rows-ts.txt'), rd(f'{o}/{w}-rows-py.txt')
assert a.keys() == b.keys(), (len(a), len(b), sorted(a.keys() ^ b.keys())[:3])
most = [max(abs(a[k][i] - b[k][i]) for k in a) for i in range(4)]
x, y = json.load(open(f'{o}/{w}-ts.json')), json.load(open(f'{o}/{w}-py.json'))
assert x['fit'] == y['fit'] and x['skipped'] == y['skipped'], (x['fit'], y['fit'], x['skipped'], y['skipped'])
assert max(most) <= 1e-6, most
assert all(p['passes'] == q['passes'] and p['games'] == q['games'] for p, q in zip(x['kinds'], y['kinds']))
far = lambda f, g: max(abs(f(p) - g(q)) for p, q in zip(x['kinds'], y['kinds']))
r = dict(rows=len(a), sameFit=True, samePasses=True, mostApart=dict(ours=most[0], share=most[1], plain=most[2], came=most[3]), t=far(lambda p: p['vs']['share']['t'], lambda q: q['t']), tPlain=far(lambda p: p['vs']['plain']['t'], lambda q: q['tPlain']), gap=far(lambda p: p['meanGap'], lambda q: q['meanGap']), howSure=far(lambda p: p['howSure'], lambda q: q['howSure']))
assert max(r['t'], r['tPlain']) < 1e-3 and max(r['gap'], r['howSure']) < 1e-5, r
json.dump(r, open(f'{o}/{w}-agree.json', 'w')); print(json.dumps(r))
