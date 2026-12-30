# algo29: adds the second program's parts up and sets its answers beside the first's. python3 -I agree.py <out dir> <tag> <choose|aside>
import glob, json, math, sys
OUT, tag, part = sys.argv[1:4]; t = json.load(open(f'{OUT}/{tag}-ts.json')); want = t['seasons'][part]; first = t['chosen' if part == 'choose' else 'aside']
res = [r for f in glob.glob(f'{OUT}/{tag}-py-*.json') for r in json.load(open(f)) if r[1] in want]; out = {}
for k in ('winner', 'spread', 'total'):
    v = [(r[1], r[2][k]) for r in res if k in r[2]]; ans = {}; worst = 0
    for j, o in ((1, 'before'), (2, 'pace')):
        d = [x[j] - x[0] for _, x in v]; m = sum(d)/len(d); sd = math.sqrt(sum((x - m)**2 for x in d)/(len(d) - 1)); by = {y: sum(x[j] - x[0] for a, x in v if a == y)/sum(1 for a, _ in v if a == y) for y in want}
        ans[o] = dict(gain=round(m, 5), t=round(m/(sd/math.sqrt(len(d))), 2), allSeasons=all(x > 0 for x in by.values())); worst = max(worst, abs(m - first[k]['against'][o]['gain']))
    band = [[0, 0, 0, set()] for _ in range(10)]
    for r in res:
        for p, y in r[2].get(k, [0, 0, 0, []])[3]: b = band[min(9, int(p*10))]; b[0] += 1; b[1] += p; b[2] += y; b[3].add(r[0])
    n = sum(b[0] for b in band); gap = sum(abs(b[1] - b[2]) for b in band)/n; top = max(abs(b[1] - b[2])/b[0] for b in band if len(b[3]) >= 100)
    better = all(a['t'] >= 3 and a['allSeasons'] for a in ans.values()); cal = top <= .06 and gap <= .025
    out[k] = dict(games=len(v), rows=n, loss=round(sum(x[0] for _, x in v)/len(v), 5), against=ans, meanGap=round(gap, 4), worstGap=round(top, 4), better=better, calibrated=cal, passes=better and cal)
    print(k, out[k], '| first:', first[k]['games'], first[k]['rows'], first[k]['loss'], first[k]['meanGap'], first[k]['worstGap'], first[k]['passes'], '| largest difference in a gain', round(worst, 6), '| same answer', first[k]['passes'] == out[k]['passes'])
json.dump(out, open(f'{OUT}/{tag}-py-{part}.sum', 'w'))
