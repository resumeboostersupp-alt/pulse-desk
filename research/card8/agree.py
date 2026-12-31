# card8: do the two programs agree? python3 -I agree.py <out folder>
import json, sys
o = sys.argv[1]; rd = lambda f: {l.split(' ')[0]: l.split() for l in open(f)}
a, b, x, y, w = rd(f'{o}/rows-ts.txt'), rd(f'{o}/rows-py.txt'), json.load(open(f'{o}/fit-ts.json')), json.load(open(f'{o}/fit-py.json')), json.load(open(f'{o}/walk-ts.json'))
assert a.keys() == b.keys(), list(a.keys() ^ b.keys())[:4]
assert x['fit'] == y['fit'] and x['fitGames'] == y['fitGames'], (x['fit'], y['fit'])
assert all(a[k][3] == b[k][3] for k in a)
e = y['end']; end = max([abs(w['H'] - e['H']), abs(w['L'] - e['L'])] + [abs(w['teams'][t][k] - e[k][t]) for t in e['r'] for k in 'rd'] + [abs(sum(p[i] for p in w['past']) - e['pastSum'][i]) for i in (0, 1)])
assert set(w['teams']) == set(e['r']) and len(w['past']) == e['past']
r = dict(rows=len(a), sameFit=True, mostApart=dict(ours=max(abs(float(a[k][1]) - float(b[k][1])) for k in a), share=max(abs(float(a[k][2]) - float(b[k][2])) for k in a)), losses=max(abs(p['loss'][n] - q[m]) for p, q in zip(x['kinds'], y['kinds']) for n, m in (('ours', 'ours'), ('plain', 'plain'))), gaps=max(abs(p['meanGap'] - q['meanGap']) for p, q in zip(x['kinds'], y['kinds'])), endOfTheFile=end)
json.dump(r, open(f'{o}/agree.json', 'w')); print(json.dumps(r))
