# algo29: the second program for our chance before the start, written apart from prestart.mjs. No code of the site is used.
# python3 -I research/algo29/prestart2.py <out dir> [--made-up]   (the frozen numbers come from <tag>-ts.json)
import json, math, sys
OUT = sys.argv[1]; MADE = '-made-up' if '--made-up' in sys.argv else ''
first = {(k['league'], k['kind']): k for k in json.load(open(f'{OUT}/prestart{MADE}-ts.json'))['kinds']}
def pmf(mean, mix, top=150):                       # the count of scores is Poisson; add up its convolutions one by one
    rate = mean/sum(v*q for v, q in mix); out = [0.]*top; cur = [1.] + [0.]*(top - 1); w = math.exp(-rate); n = 0
    while n < rate + 12*math.sqrt(rate) + 12:
        for i, x in enumerate(cur): out[i] += w*x
        nxt = [0.]*top
        for i, x in enumerate(cur):
            if x:
                for v, q in mix:
                    if i + v < top: nxt[i + v] += x*q
        cur = nxt; n += 1; w *= rate/n
    return out
for L, aside, S, T in (('NFL', (2022, 2023, 2024, 2025), (3.5, 6.5, 9.5, 13.5), (37.5, 41.5, 44.5, 47.5, 51.5)), ('NHL', (2023, 2024, 2025, 2026), (1.5, 2.5), (4.5, 5.5, 6.5, 7.5))):
    fit = json.load(open(f'{OUT}/{L.lower()}-ts.json'))['fit']; G = json.load(open(f'{OUT}/{L.lower()}{MADE}-games.json')); mix = [tuple(x) for x in fit['mix']]
    top = 150 if L == 'NFL' else 40
    Q = {'winner': [lambda m, t: None if m == 0 else m > 0], 'spread': [f for s in S for f in ((lambda m, t, s=s: m > s), (lambda m, t, s=s: -m > s))], 'total': [(lambda m, t, s=s: t > s) for s in T]}
    kept = {}
    def side(e):
        key = round(e, 5)
        if key not in kept:
            m = fit['avg']*(e/fit['avg'])**fit['g']; parts = [pmf(m*(1 + d*fit['s']), mix, top) for d in ((-1, 0, 1) if fit['s'] else (0,))]
            kept[key] = parts[0] if len(parts) == 1 else [(a + 4*b + c)/6 for a, b, c in zip(*parts)]
        return kept[key]
    base = {k: [(lambda ys: sum(ys)/len(ys))([y for g in G if 2012 <= g[1] <= 2019 for y in [f(g[4] - g[5], g[4] + g[5])] if y is not None]) for f in fs] for k, fs in Q.items()}
    ll = lambda p, y: -math.log(min(.99, max(.01, p if y else 1 - p)))
    acc = {k: ([], [[0, 0., 0, set()] for _ in range(10)]) for k in Q}
    for g in G:
        if g[1] not in aside: continue
        h, a = side(g[2]), side(g[3]); joint = {}
        for i, x in enumerate(h):
            if x < 1e-11: continue
            for j, y in enumerate(a):
                p = x*y
                if p < 1e-13: continue
                for u, v, w in ([(0, 0, 1.)] if i != j else [(e['home'], e['away'], e['share']) for e in fit['extra']]):
                    key = (i + u - j - v, i + j + u + v); joint[key] = joint.get(key, 0) + p*w
        m, t = g[4] - g[5], g[4] + g[5]
        for k, fs in Q.items():
            ours = []; plain = []
            for f, b in zip(fs, base[k]):
                y = f(m, t)
                if y is None: continue
                p = sum(w for (mm, tt), w in joint.items() if f(mm, tt)); ours.append(ll(p, y)); plain.append(ll(b, y)); c = acc[k][1][min(9, int(p*10))]; c[0] += 1; c[1] += p; c[2] += y; c[3].add(g[0])
            if ours: acc[k][0].append((g[1], sum(ours)/len(ours), sum(plain)/len(plain)))
    for k, (per, band) in acc.items():
        d = [b - a for _, a, b in per]; m = sum(d)/len(d); t = m/math.sqrt(sum((x - m)**2 for x in d)/(len(d) - 1)/len(d)); n = sum(b[0] for b in band)
        by = [sum(b - a for y, a, b in per if y == s)/sum(1 for y, _, _ in per if y == s) for s in aside]
        gap = sum(abs(b[1] - b[2]) for b in band)/n; worst = max(abs(b[1] - b[2])/b[0] for b in band if len(b[3]) >= 100); ok = t >= 3 and min(by) > 0 and gap <= .025 and worst <= .06; f = first[L, k]
        print(L, k, len(per), n, round(sum(a for _, a, _ in per)/len(per), 5), round(m, 5), 't', round(t, 2), round(gap, 4), round(worst, 4), ok, '| first', f['games'], f['rows'], f['loss'], f['gain'], f['t'], f['meanGap'], f['worstGap'], f['passes'], '| same answer', ok == f['passes'])
