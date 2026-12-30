# algo29, the second program (register 2026-12-30-algo29-score-chance-history), written apart from history.mjs and in another
# way: whole tables of end scores instead of sums over lists. It works the inputs out again from the reduced files (NHL:
# everything; NFL: everything but the frozen game model's margin, handed over by the first program), then the table, the mix,
# the overtime shares and the chances. g, K, s are taken from the first program and checked against their neighbours on every
# seventh fit game; the stretch is fitted again.
#   python3 -I research/algo29/second.py <NFL|NHL> <dir> <out dir> <season,season,...|check> [--made-up]
import csv, gzip, io, json, math, sys
from collections import defaultdict
L, DIR, OUT, WHAT = sys.argv[1:5]; MADE = '--made-up' in sys.argv; NFL = L == 'NFL'
tag = L.lower() + ('-made-up' if MADE else ''); first = json.load(open(f'{OUT}/{tag}-ts.json')); handed = json.load(open(f'{OUT}/{tag}-games.json'))
FIT = first['seasons']['fit']; CH = first['seasons']['choose']; AS = first['seasons']['aside']
MIN = [5*i for i in range(1, 12)] + [58]
SPR, TOT = ([3.5, 6.5, 9.5, 13.5], [37.5, 41.5, 44.5, 47.5, 51.5]) if NFL else ([1.5, 2.5], [4.5, 5.5, 6.5, 7.5])
ASK = [('winner', 1, 0)] + [('spread', s, x) for x in SPR for s in (1, -1)] + [('total', 0, x) for x in TOT]
CUT = [-15, -9, -4, -1, 0, 3, 8, 14] if NFL else [-3, -2, -1, 0, 1, 2]   # a lead at or below the cut falls in its column
col = lambda d: next((i for i, c in enumerate(CUT) if d <= c), len(CUT))
MOVE = ({'STL': 'LA', 'SD': 'LAC', 'OAK': 'LV'} if NFL else {'ATL': 'WPG', 'PHX': 'UTA', 'ARI': 'UTA'})
last_year = max(g[1] for g in handed)

def solve2(a, b, c, d, e): det = a*c - b*b; return (d*c - b*e)/det, (a*e - b*d)/det
def inputs():
    if MADE: return [dict(id=g[0], y=g[1], bh=g[2], ba=g[3], fh=g[4], fa=g[5], rh=g[6], ra=g[7], st=g[8]) for g in handed]
    margin = {g[0]: g[9] for g in handed}; G = []; ev = defaultdict(list)
    if NFL:
        for r in csv.DictReader(io.TextIOWrapper(gzip.open(f'{DIR}/nfl/games.csv.gz'), encoding='utf8')):
            if int(r['season']) <= last_year and r['home_score'] not in ('', 'NA'):
                G.append((r['gameday'], (int(r['gametime'].replace(':', '')) if ':' in r['gametime'] else 0), r['game_id'], int(r['season']), r['home_team'], r['away_team'], int(r['home_score']), int(r['away_score'])))
        for y in sorted({g[1] for g in handed}):
            for r in csv.DictReader(open(f'{DIR}/nfl/scores_{y}.csv')): ev[r['game_id']].append(((60 if int(r['qtr']) < 5 else 200) - int(r['left'])/60, int(r['home']), int(r['away']), int(r['qtr']) < 5))
    else:
        for y in range(2010, last_year + 1):
            for r in csv.DictReader(open(f'{DIR}/nhl/schedule_{y}.csv', encoding='utf8')):
                if r['game_type'] in 'RP' and r['game_state'] in ('OFF', 'FINAL'): G.append((r['game_date'], r['game_time'], r['game_id'], y, r['home_team_abbr'], r['away_team_abbr'], int(r['home_score']), int(r['away_score'])))
        for y in sorted({g[1] for g in handed}):
            for r in csv.DictReader(open(f'{DIR}/nhl/goals_{y}.csv')):
                if r['type'] != 'SO':
                    m, s = r['time'].split(':'); p = int(r['period']); ev[r['game_id']].append(((p - 1)*20 + int(m) + int(s)/60, int(r['home']), int(r['away']), p < 4))
    G.sort(); tot = []; team = defaultdict(list); elo = {}; now = None; feat = {}
    keep = 500 if NFL else 1300
    for d, t, i, y, h, a, x, z in G:
        h, a = MOVE.get(h, h), MOVE.get(a, a)
        if now is not None and y != now:
            for k in elo: elo[k] = 1500 + .7*(elo[k] - 1500)
        now = y; eh, ea = elo.get(h, 1500), elo.get(a, 1500)
        if len(tot) >= 100:
            use = tot[-keep:]; avg = sum(use)/len(use); dev = 0
            for q in (h, a):
                w = [.9**k for k in range(len(team[q][-16:]))]; dev += (sum(u*v for u, v in zip(w, team[q][::-1])) + 8*avg)/(sum(w) + 8) - avg
            feat[i] = (avg, dev, (eh - ea)/100, y, x, z)
        exp = 1/(1 + 10**(-(eh - ea + 33)/400)); got = 1 if x > z else 0 if x < z else .5
        elo[h], elo[a] = eh + 8*(got - exp), ea - 8*(got - exp); tot.append(x + z); team[h].append(x + z); team[a].append(x + z)
    fr = [f for f in feat.values() if f[3] in FIT]
    w = sum(f[1]*(f[4] + f[5] - f[0]) for f in fr)/sum(f[1]**2 for f in fr)
    if not NFL: c0, c1 = solve2(len(fr), sum(f[2] for f in fr), sum(f[2]**2 for f in fr), sum(f[4] - f[5] for f in fr), sum(f[2]*(f[4] - f[5]) for f in fr))
    out = []
    want = {g[0] for g in handed}
    for i, (avg, dev, gap, y, x, z) in feat.items():
        if i not in want: continue
        m = margin[i] if NFL else c0 + c1*gap; T = avg + w*dev; lo = .15*avg
        e = sorted(ev[i], key=lambda q: (q[0], q[1] + q[2])); reg = [q for q in e if q[3]]; r = reg[-1] if reg else (0, 0, 0)
        out.append(dict(id=i, y=y, bh=max(lo, (T + m)/2), ba=max(lo, (T - m)/2), fh=x, fa=z, rh=r[1], ra=r[2], st=[(q[0], q[1], q[2]) for q in reg]))
    return out

games = inputs()
def score(g, m):
    h = a = 0
    for t, x, z in g['st']:
        if t <= m + 1e-4: h, a = x, z
    return h, a
fitg = [g for g in games if g['y'] in FIT]; A = sum(g['bh'] + g['ba'] for g in fitg)/2/len(fitg); C = len(CUT) + 1
tab = {}; whole = {0: 1.0, 60: 0.0}
for m in MIN:
    c = [[0, 0., 0.] for _ in range(C)]
    for g in fitg:
        h, a = score(g, m)
        for own, oth, end, b in ((h, a, g['rh'], g['bh']), (a, h, g['ra'], g['ba'])): k = c[col(own - oth)]; k[0] += 1; k[1] += end - own; k[2] += b
    whole[m] = sum(k[1] for k in c)/sum(k[2] for k in c); tab[m] = [k[1]/k[2] if k[0] >= 200 else whole[m] for k in c]
tab[0] = [1.]*C; tab[60] = [0.]*C; K0 = [0] + MIN + [60]
def line(f, t):
    for lo, hi in zip(K0, K0[1:]):
        if t <= hi: return f(lo) + (f(hi) - f(lo))*(t - lo)/(hi - lo)
if NFL:
    cnt = defaultdict(int)
    for g in fitg:
        ph = pa = 0; run = []
        for t, h, a in g['st']:
            s, v = ('h', h - ph) if h != ph else ('a', a - pa)
            if v > 0:
                if run and run[-1][0] == s and run[-1][1] == 6 and v <= 2: run[-1][1] += v
                else: run.append([s, v])
            ph, pa = h, a
        for s, v in run:
            if v in (2, 3, 6, 7, 8): cnt[v] += 1
    n = sum(cnt.values()); mix = [(v, cnt[v]/n) for v in sorted(cnt)]
else: mix = [(1, 1.)]
lev = [g['fh'] - g['fa'] for g in fitg if g['rh'] == g['ra']]; q = lambda f: sum(map(f, lev))/len(lev)
over = [(3, 0, q(lambda m: 0 < m <= 3)), (6, 0, q(lambda m: m > 3)), (0, 3, q(lambda m: -3 <= m < 0)), (0, 6, q(lambda m: m < -3)), (0, 0, q(lambda m: m == 0))] if NFL else [(1, 0, q(lambda m: m > 0)), (0, 1, q(lambda m: m < 0))]
each = sum(v*p for v, p in mix)
memo = {}
def pts(mean, upto=0):   # number of scores first, then their values, by repeated folding
    TOP = max(upto, int(2.3*mean) + (90 if NFL else 30)); key = (round(mean, 9), TOP)
    if key in memo: return memo[key]
    lam = mean/each; out = [0.]*(TOP + 1); one = [0.]*(TOP + 1); one[0] = 1.; w = math.exp(-lam); n = 0; left = 1.
    while True:
        for i, x in enumerate(one):
            if x: out[i] += w*x
        left -= w; n += 1
        if (n > lam and left < 1e-13): break
        w *= lam/n; nxt = [0.]*(TOP + 1)
        for i, x in enumerate(one):
            if x > 1e-16:
                for v, p in mix:
                    if i + v <= TOP: nxt[i + v] += x*p
        one = nxt
    if len(memo) > 60000: memo.clear()
    memo[key] = out; return out
def spread3(mean, s): 
    if not s: return pts(mean)
    t = int(2.3*mean*(1 + s)) + (90 if NFL else 30); a, b, c = pts(mean*(1 - s), t), pts(mean, t), pts(mean*(1 + s), t); return [x/6 + y*2/3 + z/6 for x, y, z in zip(a, b, c)]
def asks(h, a, ph, pa):
    # P(home margin > k), through running sums of the away side
    cum = [0.]
    for x in pa: cum.append(cum[-1] + x)
    top = cum[-1]
    below = lambda n: cum[max(0, min(len(cum) - 1, n))]          # away points left < n
    ties = [(x, i) for i, x in ((i, ph[i]*pa[i + h - a]) for i in range(len(ph)) if 0 <= i + h - a < len(pa)) if x > 0]
    tie = sum(x for x, _ in ties); r = []
    for kind, side, k in ASK:
        if kind == 'total':
            need = math.floor(k) + 1 - h - a   # points still needed
            p = sum(x*(top - below(need - i)) for i, x in enumerate(ph) if x > 0)
            for x, i in ties:
                was = 2*(h + i) > k
                for eh, ea, sh in over: p += x*sh*((2*(h + i) + eh + ea > k) - was)
        elif side == 1:
            f = math.floor(k); p = sum(x*below(h + i - a - f) for i, x in enumerate(ph) if x > 0) + tie*sum(sh for eh, ea, sh in over if eh - ea > k)
        else:
            f = math.floor(k); p = sum(x*(top - below(h + i - a + f + 1)) for i, x in enumerate(ph) if x > 0) + tie*sum(sh for eh, ea, sh in over if ea - eh > k)
        r.append(p)
    return r
def left(g, m, h, a, gg, K):
    R = line(lambda k: whole[k], m); o = []
    for own, oth, b in ((h, a, g['bh']), (a, h, g['ba'])):
        e = A*(b/A)**gg; o.append(line(lambda k: tab[k][col(own - oth)], m)*e*(1 if K is None else (own + K)/(e*(1 - R) + K)))
    return o
def ours(g, m, gg, K, s, st=None): h, a = st or score(g, m); x, z = left(g, m, h, a, gg, K); return asks(h, a, spread3(x, s), spread3(z, s))
def true(g):
    d = g['fh'] - g['fa']; return [(None if d == 0 else d > 0) if k == 'winner' else g['fh'] + g['fa'] > x if k == 'total' else s*d > x for k, s, x in ASK]
c1 = lambda p: min(.99, max(.01, p)); ll = lambda p, y: -math.log(c1(p) if y else 1 - c1(p))
f1 = first['fit']; G0, KK, SS = f1['g'], f1['K'], f1['s']
def stretch(p, c): p = min(1 - 1e-9, max(1e-9, p)); return 1/(1 + ((1 - p)/p)**c)
if WHAT == 'check':
    near = [(gg, K, s) for gg in {G0} | {x for x in (.6, .8, 1, 1.2) if abs(x - G0) < .21} for K in [KK] for s in [SS]]
    ks = [7, 14, 28, 56, None] if NFL else [1, 2, 4, 8, None]; i = ks.index(KK); near += [(G0, ks[j], SS) for j in (i - 1, i + 1) if 0 <= j < 5]; near += [(G0, KK, s) for s in (0, .2, .4, .6) if abs(s - SS) < .21 and s != SS]
    res = []
    for gg, K, s in near:
        t = defaultdict(lambda: [0., 0])
        for g in fitg[::7]:
            y = true(g)
            for m in MIN:
                h, a = score(g, m)
                for (k, sd, x), p, v in zip(ASK, ours(g, m, gg, K, s, (h, a)), y):
                    if v is None or (k == 'total' and h + a > x): continue
                    t[k][0] += ll(p, v); t[k][1] += 1
        res.append((sum(a/b for a, b in t.values())/3, gg, K, s))
    res.sort(key=lambda r: r[0]); print('neighbours, best first', [(round(r[0], 6),) + r[1:] for r in res])
    acc = {k: [] for k in ('winner', 'spread', 'total')}
    for g in games:
        if g['y'] in CH:
            y = true(g)
            for m in MIN:
                h, a = score(g, m)
                for (k, sd, x), p, v in zip(ASK, ours(g, m, G0, KK, SS, (h, a)), y):
                    if v is not None and not (k == 'total' and h + a > x): acc[k].append((p, v))
    for k, v in acc.items():
        best = min((sum(ll(stretch(p, c/100), y) for p, y in v), c/100) for c in range(int(f1['stretch'][k]*100) - 4, int(f1['stretch'][k]*100) + 6))
        print('stretch', k, 'second', best[1], 'first', f1['stretch'][k])
    d = [abs(tab[m][j] - f1['r'][i + 1][j]) for i, m in enumerate(MIN) for j in range(C)]; print('table: largest difference', max(d), 'mix', max(abs(p - q[1]) for (v, p), q in zip(mix, f1['mix'])), 'avg', A - f1['avg'], 'extra', [round(x[2], 6) for x in over], [x['share'] for x in f1['extra']])
    by = {g[0]: g for g in handed}; print('before: largest difference', max(max(abs(g['bh'] - by[g['id']][2]), abs(g['ba'] - by[g['id']][3])) for g in games), 'games', len(games), len(handed)); sys.exit()
res = []
for g in games:
    if str(g['y']) not in WHAT.split(','): continue
    y = true(g); was = asks(0, 0, *[spread3(A*(b/A)**G0, SS) for b in (g['bh'], g['ba'])]); per = {}
    for m in MIN:
        h, a = score(g, m); p = [stretch(x, f1['stretch'][k[0]]) for x, k in zip(ours(g, m, G0, KK, SS, (h, a)), ASK)]
        lo = left(g, m, h, a, G0, None); pc = asks(h, a, *[pts(max(o/m*(60 - m), .1*f)) for o, f in ((h, lo[0]), (a, lo[1]))])
        for (k, sd, x), p1, p2, p3, v in zip(ASK, p, was, pc, y):
            if v is None or (k == 'total' and h + a > x): continue
            c = per.setdefault(k, [0, 0, 0, 0, []]); c[0] += ll(p1, v); c[1] += ll(p2, v); c[2] += ll(p3, v); c[3] += 1; c[4].append((round(p1, 5), int(v)))
    res.append((g['id'], g['y'], {k: [c[0]/c[3], c[1]/c[3], c[2]/c[3], c[4]] for k, c in per.items()}))
json.dump(res, open(f'{OUT}/{tag}-py-{WHAT.replace(",", "_")}.json', 'w')); print(tag, WHAT, len(res), 'games')
