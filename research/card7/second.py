# card7, second program, written apart from history.mjs from the words of the register entry alone. Standard library only.
#   python3 -I second.py <file.csv> <out folder> fit-margin|fit-total|judge|power
import csv, datetime, itertools, json, math, sys
from collections import defaultdict, deque

SAME = {'NJN': 'BRK', 'SEA': 'OKC', 'CHA': 'CHO', 'CHH': 'CHO', 'NOH': 'NOP', 'NOK': 'NOP', 'VAN': 'MEM'}

def read(path):
    pairs = defaultdict(list)
    with open(path, newline='') as fh:
        for x in csv.DictReader(fh):
            year = int(x['date'][:4])
            if x['date'] < '2003-07-01' or year in (2023, 2024): continue
            pairs[x['date'], tuple(sorted((x['team1'], x['team2'])))].append(x)
    games = []
    for (date, _), two in pairs.items():
        assert len(two) == 2
        a, b = two
        assert (a['score1'], a['score2']) == (b['score2'], b['score1']) and a['neutral'] == b['neutral']
        flat = a['neutral'] == '1'
        if flat: a, b = sorted(two, key=lambda q: q['team1'])
        else:
            assert {a['is_home'], b['is_home']} == {'0', '1'}
            if a['is_home'] == '0': a, b = b, a
        d = datetime.date.fromisoformat(date).toordinal()
        games.append((d, date, int(a['season']), SAME.get(a['team1'], a['team1']), SAME.get(b['team1'], b['team1']), flat, int(a['score1']), int(b['score1']), a['team1'], b['team1']))
    games.sort(key=lambda g: g[0])
    return [list(v) for _, v in itertools.groupby(games, key=lambda g: g[0])]

class Ratings:
    """Margin and total ratings; a team is [margin, total, season, last day, games]."""
    def __init__(s, K, S, C, B, J, T, A):
        s.K, s.S, s.C, s.B, s.J, s.T, s.A = K, S, C, B, J, T, A
        s.H, s.L, s.V, s.W, s.team, s.day = 3.0, 190.0, 144.0, 324.0, {}, None
    def get(s, name, season):
        if name not in s.team: return (0.0, 0.0, None, 0)
        r, d, was, last, n = s.team[name]
        k = season - was
        return (r * s.S ** k, d * s.T ** k, last, n) if k else (r, d, last, n)
    def new_day(s, d):
        if s.day is not None and d - s.day > 200:
            for t in s.team.values(): t[4] = 0
    def expect(s, g):
        h, a = s.get(g[3], g[2]), s.get(g[4], g[2])
        m = h[0] - a[0]
        if not g[5]: m += s.H
        if a[2] == g[0] - 1: m += s.B
        if h[2] == g[0] - 1: m -= s.B
        return m, s.L + h[1] + a[1], min(h[3], a[3]), h, a
    def learn(s, day, views):
        dH = dL = dV = dW = 0.0
        for g, (m, t, _, h, a) in zip(day, views):
            e, f = g[6] - g[7] - m, g[6] + g[7] - t
            step = s.K * min(s.C, max(-s.C, e))
            s.team[g[3]] = [h[0] + step, h[1] + s.J * f, g[2], g[0], h[3] + 1]
            s.team[g[4]] = [a[0] - step, a[1] + s.J * f, g[2], g[0], a[3] + 1]
            if not g[5]: dH += .002 * e
            dL += s.A * f; dV += (e * e - s.V) / 800; dW += (f * f - s.W) / 800
        s.H += dH; s.L += dL; s.V += dV; s.W += dW; s.day = day[0][0]

def miss(days, args, total):
    w, out, n = Ratings(*args), 0.0, 0
    for day in days:
        if day[0][2] > 2017: break
        w.new_day(day[0][0])
        v = [w.expect(g) for g in day]
        if day[0][2] >= 2009:
            for g, x in zip(day, v):
                if not g[5] and x[2] >= 10: out += (g[6] + g[7] - x[1] if total else g[6] - g[7] - x[0]) ** 2; n += 1
        w.learn(day, v)
    return out / n, n

def Phi(x): return .5 * math.erfc(-x / math.sqrt(2))
def loss(p, y): p = min(.99, max(.01, p)); return -math.log(p if y else 1 - p)

path, out, what = sys.argv[1:4]
days = read(path)
if what == 'fit-margin':
    best = None
    for K in (.03, .04, .05, .06, .07, .08):
        for S in (.5, .6, .7, .8):
            for C in (15, 20, 30, 100):
                for B in (0, .75, 1.5, 2.25):
                    m, n = miss(days, (K, S, C, B, 0, 1, 0), False)
                    if best is None or m < best[0]: best = (m, n, dict(K=K, S=S, C=C, B=B))
    json.dump(dict(mse=best[0], games=best[1], fit=best[2]), open(out + '/fit-margin-py.json', 'w')); print(best); sys.exit()
if what == 'fit-total':
    best = None
    for J in (.02, .03, .04, .05, .06):
        for T in (.3, .5, .7):
            for A in (.003, .006, .01, .02):
                m, n = miss(days, (0, 1, 100, 0, J, T, A), True)
                if best is None or m < best[0]: best = (m, n, dict(J=J, T=T, A=A))
    json.dump(dict(mse=best[0], games=best[1], fit=best[2]), open(out + '/fit-total-py.json', 'w')); print(best); sys.exit()

fit = {**json.load(open(out + '/fit-margin-py.json'))['fit'], **json.load(open(out + '/fit-total-py.json'))['fit']}
w = Ratings(**fit)
recent = deque(maxlen=2460)              # home margin, total less the level of its day
elo, eV, eW, tens = {}, 144.0, 324.0, defaultdict(lambda: deque(maxlen=10))
SPREAD = [(1, 3.5), (1, 7.5), (1, 11.5), (-1, 3.5), (-1, 7.5)]
rows, skipped = [], dict(neutral=0, tooFew=0)
def strength(t, season):
    if t not in elo: return 1500.0
    e, was = elo[t]
    return 1500 + (e - 1500) * .75 ** (season - was)
for day in days:
    season = day[0][2]
    if what == 'power' and season > 2017: break
    w.new_day(day[0][0])
    views, mid = [w.expect(g) for g in day], math.floor(w.L) + .5
    N, sm, st = len(recent), math.sqrt(w.V), math.sqrt(w.W)
    share = None
    elos = [(strength(g[3], season), strength(g[4], season)) for g in day]
    tenof = [((sum(tens[g[3]]) / len(tens[g[3]]) + sum(tens[g[4]]) / len(tens[g[4]])) / 2 if tens[g[3]] and tens[g[4]] else None) for g in day]
    for g, (m, t, n, _, _), (eh, ea), ten in zip(day, views, elos, tenof):
        if not (season > 2017 if what == 'judge' else 2009 <= season <= 2017): continue
        if g[5]: skipped['neutral'] += 1; continue
        if n < 10: skipped['tooFew'] += 1; continue
        if share is None:
            share = dict(winner=[sum(a > 0 for a, _ in recent) / N], spread=[sum(s * a > l for a, _ in recent) / N for s, l in SPREAD], total=[sum(b > mid + o - w.L for _, b in recent) / N for o in (-16, -8, 0, 8, 16)])
        gap, act, tot = eh - ea + 100, g[6] - g[7], g[6] + g[7]
        name = f'{g[1]}|{g[9]}|{g[8]}'
        part = f'{season-1}-{season%100:02d}' if season <= 2022 else 'from Oct 2022'
        put = lambda kind, i, p, q, y: rows.append((name, part, kind, i, p, share[kind][i], q, y))
        put('winner', 0, Phi(m / sm), 1 / (1 + 10 ** (-gap / 400)), act > 0)
        for i, (s, l) in enumerate(SPREAD): put('spread', i, Phi((s * m - l) / sm), Phi((s * gap / 28 - l) / math.sqrt(eV)), s * act > l)
        for i, o in enumerate((-16, -8, 0, 8, 16)): put('total', i, Phi((t - mid - o) / st), Phi((ten - mid - o) / math.sqrt(eW)), tot > mid + o)
    v0, w0 = eV, eW
    for g, (eh, ea), ten in zip(day, elos, tenof):
        gap, act, tot = eh - ea + (0 if g[5] else 100), g[6] - g[7], g[6] + g[7]
        up = 20 * ((act > 0) - 1 / (1 + 10 ** (-gap / 400)))
        elo[g[3]], elo[g[4]] = (eh + up, season), (ea - up, season)
        eV += ((act - gap / 28) ** 2 - v0) / 800
        if ten is not None: eW += ((tot - ten) ** 2 - w0) / 800
        tens[g[3]].append(tot); tens[g[4]].append(tot)
        if not g[5]: recent.append((act, tot - w.L))
    w.learn(day, views)

def gain(sel, col):
    by = defaultdict(list)
    for r in sel: by[r[0]].append(loss(r[col], r[7]) - loss(r[4], r[7]))
    game = {k: sum(v) / len(v) for k, v in by.items()}
    m = sum(game.values()) / len(game)
    d = defaultdict(float)
    for k, v in game.items(): d[k[:10]] += v - m
    G = len(d)
    return m, m / (math.sqrt(sum(x * x for x in d.values()) * G / (G - 1)) / len(game)), len(game), G
ans = dict(fit=fit, skipped=skipped, kinds=[])
for kind in ('winner', 'spread', 'total'):
    sel = [r for r in rows if r[2] == kind]; vs = {}
    for name, col in (('share', 5), ('plain', 6)):
        m, t, n, G = gain(sel, col)
        vs[name] = dict(mean=m, t=t, games=n, days=G, byPart={p: gain([r for r in sel if r[1] == p], col)[0] for p in dict.fromkeys(r[1] for r in sel)})
    cells = [[r for r in sel if min(9, int(r[4] * 10)) == k] for k in range(10)]
    off = [(abs(sum(r[4] for r in c) / len(c) - sum(r[7] for r in c) / len(c)) if c else 0, len({r[0] for r in c}), len(c)) for c in cells]
    worst, gap = max(o for o, n, _ in off if n >= 200), sum(o * c for o, _, c in off) / len(sel)
    ok = all(v['t'] >= 3 and min(v['byPart'].values()) > 0 for v in vs.values()) and worst <= .06 and gap <= .025
    ans['kinds'].append(dict(kind=kind, passes=ok, vs=vs, worst=worst, meanGap=gap))
    print(kind, 'PASSES' if ok else 'does not pass', {k: (round(v['mean'], 6), round(v['t'], 3), v['games']) for k, v in vs.items()}, round(worst, 6), round(gap, 6))
json.dump(ans, open(f'{out}/{what}-py.json', 'w'), indent=1)
with open(f'{out}/{what}-rows-py.txt', 'w') as fh:
    for r in rows: fh.write(f'{r[0]}|{r[2]}{r[3]} {r[4]:.9f} {r[5]:.9f} {r[6]:.9f} {int(r[7])}\n')
