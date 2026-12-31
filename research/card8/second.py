# card8, second program, written apart from fit.mjs from the words of the register entry alone. Standard library only.
#   python3 -I second.py <games.csv[.gz]> <out folder>
import collections, csv, gzip, itertools, json, math, sys
path, out = sys.argv[1:3]
SAME = {'STL': 'LA', 'SD': 'LAC', 'OAK': 'LV'}
G = collections.namedtuple('G', 'key season week h a flat hp ap fit name')
games = []
with (gzip.open if path.endswith('.gz') else open)(path, 'rt', newline='') as fh:
    for x in csv.DictReader(fh):
        s, y = int(x['season']), x['gameday'][:4]
        if s < 2006 or y in ('2023', '2024') or x['home_score'] in ('', 'NA'): continue
        flat = {'Home': False, 'Neutral': True}[x['location']]
        games.append(G((s, int(x['week'])), s, int(x['week']), SAME.get(x['home_team'], x['home_team']), SAME.get(x['away_team'], x['away_team']), flat, int(x['home_score']), int(x['away_score']), not flat and s in (2020, 2021, 2022) and x['gameday'] < '2023', f"{s}-{x['week']}-{x['away_team']}-{x['home_team']}"))
games.sort(key=lambda g: (g.key, g.name.split('-')[3]))
weeks = [list(v) for _, v in itertools.groupby(games, key=lambda g: g.key)]
nM, nT = collections.Counter(), collections.Counter()
for g in games:
    if 2012 <= g.season <= 2019: nM[abs(g.hp - g.ap)] += 1; nT[g.hp + g.ap] += 1

def walk(K, S, C, J, T, A, last=2022, shares=False):
    r, d, H, L, past, rows = {}, {}, 2.5, 45.0, collections.deque(maxlen=800), []
    for wk in weeks:
        if wk[0].season > last: break
        now = wk[0].season; dH = dL = 0.0; new = []
        for g in wk:
            (rh, sh), (ra, sa), (th, _), (ta, _) = r.get(g.h, (0, now)), r.get(g.a, (0, now)), d.get(g.h, (0, 0)), d.get(g.a, (0, 0))
            rh *= S ** (now - sh); ra *= S ** (now - sa); th *= T ** (now - sh); ta *= T ** (now - sa)
            edge = 0 if g.flat else H
            if g.fit: rows.append((g, edge, rh - ra, L, th + ta, plain(past, L) if shares else None))
            e, f = g.hp - g.ap - edge - rh + ra, g.hp + g.ap - L - th - ta
            step = K * max(-C, min(C, e))
            new += [(g.h, rh + step, th + J * f), (g.a, ra - step, ta + J * f)]
            if not g.flat: dH += .002 * e; past_new.append((g.hp - g.ap, g.hp + g.ap - L))
            dL += A * f
        for t, x, y in new: r[t] = (x, now); d[t] = (y, now)
        H += dH; L += dL; past.extend(past_new); past_new.clear()
    return rows, (H, L, r, d, past)
past_new = []
SPREAD = [(s, l) for l in (3.5, 6.5, 9.5, 13.5) for s in (1, -1)]
TOTAL = (37.5, 41.5, 44.5, 47.5, 51.5)
def plain(past, L):
    P = list(past); N = len(P); un = [m for m, _ in P if m]
    return [sum(m > 0 for m in un) / len(un)] + [sum(s * m > l for m, _ in P) / N for s, l in SPREAD] + [sum(t > l - L for _, t in P) / N for l in TOTAL]

def lean(tab, mean, g):
    """tab: (point, count). Newton's steps for the lean u at which the mean is right."""
    base = [(k, n * math.exp(-g * k * k)) for k, n in tab]; u = 0.0
    for _ in range(50):
        w = [(k, n * math.exp(u * k)) for k, n in base]; z = sum(x for _, x in w); mu = sum(k * x for k, x in w) / z; v = sum(k * k * x for k, x in w) / z - mu * mu
        u -= max(-.05, min(.05, (mu - mean) / v))
        if abs(mu - mean) < 1e-12: break
    return [(k, x / z) for k, x in w]
mTab = [(k, nM[abs(k)] / (2 if k else 1)) for k in range(-max(nM), max(nM) + 1) if nM[abs(k)]]
tTab = [(k - 45, nT[k]) for k in sorted(nT)]
def m_chances(mean, g):
    P = lean(mTab, mean, g); up, dn = sum(p for k, p in P if k > 0), sum(p for k, p in P if k < 0)
    return [up / (up + dn)] + [sum(p for k, p in P if s * k > l) for s, l in SPREAD]
def t_chances(mean, g):
    P = lean(tTab, mean - 45, g); return [sum(p for k, p in P if k + 45 > l) for l in TOTAL]
def loss(p, y): p = min(.99, max(.01, p)); return -math.log(p if y else 1 - p)
def truth(g):
    m, t = g.hp - g.ap, g.hp + g.ap
    return [None if m == 0 else m > 0] + [s * m > l for s, l in SPREAD], [t > l for l in TOTAL]

best = None
for K, S, C in itertools.product((.04, .06, .08, .1, .12), (.4, .5, .6, .7, .8), (14, 21, 28, 100)):
    R, _ = walk(K, S, C, 0, 1, 0); v = sum((g.hp - g.ap - e - x) ** 2 for g, e, x, *_ in R) / len(R)
    if best is None or v < best[0]: best = (v, K, S, C)
tot = None
for J, T, A in itertools.product((.02, .03, .04, .06, .08), (.3, .5, .7), (.003, .006, .01, .02)):
    R, _ = walk(0, 1, 1, J, T, A); v = sum((g.hp + g.ap - L - x) ** 2 for g, _, _, L, x, _ in R) / len(R)
    if tot is None or v < tot[0]: tot = (v, J, T, A)
R, _ = walk(*best[1:], *tot[1:], shares=True); Y = [truth(g) for g, *_ in R]
def pick(pulls, f, which, mid):
    b = None
    for a in pulls:
        for i in range(16):
            g, s = i / 10000, 0.0
            for row, y in zip(R, Y):
                q = [loss(p, o) for p, o in zip(f(mid(row, a), g), y[which]) if o is not None]; s += sum(q) / len(q)
            if b is None or s / len(R) < b[0] - 1e-13: b = (s / len(R), a, g)
    return b
a = pick([round(.5 + .05 * i, 2) for i in range(15)], m_chances, 0, lambda r, p: r[1] + p * r[2])
b = pick([round(.2 + .1 * i, 1) for i in range(11)], t_chances, 1, lambda r, p: r[3] + p * r[4])
fit = dict(K=best[1], S=best[2], C=best[3], J=tot[1], T=tot[2], A=tot[3], a=a[1], ga=a[2], b=b[1], gb=b[2])
_, (H, L, rr, dd, past) = walk(*best[1:], *tot[1:], last=9999)
kinds = []
ours = [m_chances(r[1] + fit['a'] * r[2], fit['ga']) + t_chances(r[3] + fit['b'] * r[4], fit['gb']) for r in R]; Z = [m + t for m, t in Y]
for kind, ix in (('winner', [0]), ('spread', range(1, 9)), ('total', range(9, 14))):
    use = [i for i in range(len(R)) if Z[i][ix[0]] is not None]
    f = lambda P: sum(sum(loss(P[i][j], Z[i][j]) for j in ix) / len(ix) for i in use) / len(use)
    cell = collections.defaultdict(float)
    for i in use:
        for j in ix: cell[min(9, int(ours[i][j] * 10))] += ours[i][j] - Z[i][j]
    kinds.append(dict(kind=kind, games=len(use), ours=f(ours), plain=f([r[5] for r in R]), meanGap=sum(map(abs, cell.values())) / len(use) / len(ix)))
json.dump(dict(fit=fit, fitGames=len(R), kinds=kinds, end=dict(H=H, L=L, r={k: v[0] for k, v in rr.items()}, d={k: v[0] for k, v in dd.items()}, past=len(past), pastSum=[sum(m for m, _ in past), sum(t for _, t in past)])), open(out + '/fit-py.json', 'w'), indent=1)
with open(out + '/rows-py.txt', 'w') as fh:
    for r, p, z in zip(R, ours, Z):
        for j in range(14): fh.write(f"{r[0].name}|{j} {p[j]:.9f} {r[5][j]:.9f} {'-' if z[j] is None else int(z[j])}\n")
print(json.dumps(fit), len(R)); [print(k) for k in kinds]
