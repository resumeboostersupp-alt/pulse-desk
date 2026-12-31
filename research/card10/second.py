"""card10 (register 2026-12-31-card10-mlb-before-start-history), second program, written apart from the first: its own reader, its own fit,
its own way of leaning the shares (Newton's steps, not halving). Standard library only.
  python3 -I second.py <gameinfo.csv> <out folder> fit|try|judge"""
import csv, json, sys
from collections import defaultdict, deque
from datetime import date
from itertools import product
from math import exp, log, sqrt

SRC, OUT, WHAT = sys.argv[1:4]
SITE = dict(ANA="LAA", CHA="CWS", CHN="CHC", KCA="KC", LAN="LAD", NYA="NYY", NYN="NYM", SDN="SD", SFN="SF", SLN="STL", TBA="TB", WAS="WSH", MON="WSH", FLO="MIA", OAK="ATH")
seven = star = 0
G = []  # (ordinal, year, home, away, park, home runs, away runs), in the file's order within a day
with open(SRC, newline="", encoding="latin-1") as fh:
    for row in csv.DictReader(fh):
        ymd = row["date"]; y = int(ymd[:4])
        if y < 2003 or y in (2023, 2024): continue
        if row["gametype"] == "allstar": star += 1; continue
        if row["innings"] == "7": seven += 1; continue
        G.append((date(y, int(ymd[4:6]), int(ymd[6:])).toordinal(), y, SITE.get(row["hometeam"], row["hometeam"]), SITE.get(row["visteam"], row["visteam"]), row["site"], int(row["hruns"]), int(row["vruns"])))
G.sort(key=lambda g: g[0])
DAYS = []
for g in G:
    if not DAYS or DAYS[-1][0][0] != g[0]: DAYS.append([])
    DAYS[-1].append(g)
TEAMS = sorted({g[2] for g in G} | {g[3] for g in G}); ID = {t: i for i, t in enumerate(TEAMS)}

class Book:
    """The state of the ratings, held in plain lists."""
    def __init__(s, K, S, C, B, J, T, Q, A):
        s.p = (K, S, C, B, J, T, Q, A); n = len(TEAMS)
        s.r = [0.0] * n; s.d = [0.0] * n; s.yr = [None] * n; s.on = [None] * n; s.n = [0] * n
        s.park = defaultdict(float); s.H = 0.15; s.L = 9.0; s.last = None; s.past = deque(maxlen=2430)
    def open(s, day, year):
        """Before the first game of a day: carry the ratings over the winter, and forget the counts after a hole."""
        _, S, _, _, _, T, _, _ = s.p
        if s.last is not None and day - s.last > 200: s.n = [0] * len(s.n)
        s.today = {}
        return S, T
    def side(s, i, year):
        if s.yr[i] is None: return 0.0, 0.0
        k = year - s.yr[i]
        return (s.r[i] * s.p[1] ** k, s.d[i] * s.p[5] ** k) if k > 0 else (s.r[i], s.d[i])
    def view(s, g):
        day, year, h, a, park = g[:5]; h = ID[h]; a = ID[a]; rh, dh = s.side(h, year); ra, da = s.side(a, year)
        return rh - ra + s.p[3] * ((s.on[a] == day - 1) - (s.on[h] == day - 1)), dh + da + s.park.get(park, 0.0), min(s.n[h], s.n[a])
    def take(s, games, seen):
        K, S, C, B, J, T, Q, A = s.p; day, year = games[0][:2]; H, L = s.H, s.L; dr = defaultdict(float); dd = defaultdict(float); dn = defaultdict(int); dp = defaultdict(float); addH = addL = 0.0
        for g, (gap, tot, n) in zip(games, seen):
            h, a = ID[g[2]], ID[g[3]]; m = g[5] - g[6]; t = g[5] + g[6]; e = m - H - gap; f = t - L - tot; c = C if e > C else -C if e < -C else e
            dr[h] += K * c; dr[a] -= K * c
            for i in (h, a): dd[i] += J * f; dn[i] += 1
            dp[g[4]] += Q * f; addH += .0005 * e; addL += A * f
            if n >= 10 and year != 2020: s.past.append((m, t - L))
        for i in dn:
            x, y = s.side(i, year); s.r[i] = x + dr[i]; s.d[i] = y + dd[i]; s.yr[i] = year; s.on[i] = day; s.n[i] += dn[i]
        for k, v in dp.items(): s.park[k] += v
        s.H += addH; s.L += addL; s.last = day

def misses(par, first, final):
    b = Book(*par); sm = st = 0.0; n = 0
    for games in DAYS:
        day, year = games[0][:2]
        if year > final: break
        b.open(day, year); seen = [b.view(g) for g in games]
        if year >= first:
            for g, (gap, tot, k) in zip(games, seen):
                if k >= 10: sm += (g[5] - g[6] - b.H - gap) ** 2; st += (g[5] + g[6] - b.L - tot) ** 2; n += 1
        b.take(games, seen)
    return sm / n, st / n, n

YEARS = defaultdict(lambda: ([0] * 61, [0] * 61))
for g in G:
    YEARS[g[1]][0][min(60, max(0, g[5] - g[6] + 30))] += 1; YEARS[g[1]][1][min(60, g[5] + g[6])] += 1
def shares(year):
    use = sorted((y for y in YEARS if y < year and y != 2020), reverse=True)[:3]
    return [[sum(YEARS[y][k][i] for y in use) for i in range(61)] for k in (0, 1)]
def bent(n, first, want):
    """Shares n at first, first + 1, ... bent by exp(u k) until their mean is `want`."""
    pts = [(k + first, c) for k, c in enumerate(n) if c]; u = 0.0
    for _ in range(60):
        w = [c * exp(u * k) for k, c in pts]; s = sum(w); m = sum(x * k for x, (k, _) in zip(w, pts)) / s; v = sum(x * k * k for x, (k, _) in zip(w, pts)) / s - m * m
        step = (want - m) / v; u += step
        if abs(step) < 1e-14: break
    w = [c * exp(u * k) for k, c in pts]; s = sum(w)
    return [(k, x / s) for x, (k, _) in zip(w, pts)]
def win(p): return sum(x for k, x in p if k > 0) / sum(x for k, x in p if k)
def bent_to_win(n, want):
    lo, hi = -.5, .5
    for _ in range(55):
        u = (lo + hi) / 2; up = sum(c * exp(u * (k - 30)) for k, c in enumerate(n) if k > 30); down = sum(c * exp(u * (k - 30)) for k, c in enumerate(n) if k < 30)
        if up / (up + down) < want: lo = u
        else: hi = u
    w = [(k - 30, c * exp(u * (k - 30))) for k, c in enumerate(n) if c]; s = sum(x for _, x in w)
    return [(k, x / s) for k, x in w]
def answers(m, t):
    return [win(m), sum(x for k, x in m if k > 1.5), sum(x for k, x in m if k < -1.5)] + [sum(x for k, x in t if k > l) for l in (7.5, 8.5, 9.5)]
def truth(g):
    m = g[5] - g[6]; t = g[5] + g[6]
    return [None if m == 0 else m > 0, m > 1.5, m < -1.5, t > 7.5, t > 8.5, t > 9.5]
def ll(p, y): p = min(.99, max(.01, p)); return -log(p if y else 1 - p)
KIND = ["winner", "spread", "spread", "total", "total", "total"]
PULL = [.5, .6, .7, .8, .9, 1, 1.1, 1.2]

if WHAT == "fit":
    best = min(((misses((K, S, C, B, .004, .5, .004, .001), 2010, 2016)[0], i, (K, S, C, B)) for i, (K, S, C, B) in enumerate(product((.004, .006, .008, .012, .016, .024), (.4, .5, .6, .7, .8), (4, 6, 8, 100), (0, .05, .1, .2)))))
    bt = min(((misses((.008, .6, 100, 0, J, T, Q, A), 2010, 2016)[1], i, (J, T, Q, A)) for i, (J, T, Q, A) in enumerate(product((.002, .003, .004, .006, .009, .014), (.3, .5, .7, .9), (.002, .004, .008, .016), (.0005, .001, .002)))))
    par = best[2] + bt[2]; b = Book(*par); la = [0.0] * 8; lb = [0.0] * 8; n = 0; sh = {}
    for games in DAYS:
        day, year = games[0][:2]
        if year > 2016: break
        b.open(day, year); seen = [b.view(g) for g in games]
        if year >= 2010:
            nm, nt = sh.setdefault(year, None) or sh.__setitem__(year, shares(year)) or sh[year]
            for g, (gap, tot, k) in zip(games, seen):
                if k < 10: continue
                n += 1; y = truth(g)
                for i, v in enumerate(PULL):
                    q = answers(bent(nm, -30, b.H + v * gap), bent(nt, 0, b.L + v * tot))
                    x = [ll(p, o) for p, o in zip(q[:3], y[:3]) if o is not None]; la[i] += sum(x) / len(x); lb[i] += sum(ll(p, o) for p, o in zip(q[3:], y[3:])) / 3
        b.take(games, seen)
    f = dict(zip("KSCBJTQA", par)); f["a"] = PULL[la.index(min(la))]; f["b"] = PULL[lb.index(min(lb))]
    json.dump(dict(fit=f, games=n, mseMargin=best[0], mseTotal=bt[0], rowA=[x / n for x in la], rowB=[x / n for x in lb]), open(f"{OUT}/fit-py.json", "w"), indent=1); print(f); sys.exit()

f = json.load(open(f"{OUT}/fit-py.json"))["fit"]; b = Book(*(f[k] for k in "KSCBJTQA"))
PARTS = [2017, 2018, 2019, 2021, 2022] if WHAT == "judge" else list(range(2010, 2017)); SCORE = set(PARTS) | ({2025, 2026} if WHAT == "judge" else set())
elo = {}; tens = defaultdict(lambda: deque(maxlen=81)); few = 0; sh = {}; rows = []
def E(t, y):
    e, s = elo.get(t, (0.0, y)); return e * (2 / 3) ** max(0, y - s)
for games in DAYS:
    day, year = games[0][:2]
    if WHAT != "judge" and year > 2016: break
    b.open(day, year); seen = [b.view(g) for g in games]; gaps = [E(g[2], year) - E(g[3], year) + 24 for g in games]
    if year in SCORE:
        if year not in sh: sh[year] = shares(year)
        nm, nt = sh[year]; past = b.past; np = len(past); wins = [m for m, _ in past if m]
        plain = [sum(m > 0 for m in wins) / len(wins), sum(m > 1.5 for m, _ in past) / np, sum(m < -1.5 for m, _ in past) / np] + [sum(t > l - b.L for _, t in past) / np for l in (7.5, 8.5, 9.5)] if np else [.5] * 6
        for j, (g, (gap, tot, k), eg) in enumerate(zip(games, seen, gaps)):
            if k < 10: few += 1; continue
            ours = answers(bent(nm, -30, b.H + f["a"] * gap), bent(nt, 0, b.L + f["b"] * tot)); pw = 1 / (1 + 10 ** (-eg / 400)); z = tens[g[4]]
            other = answers(bent_to_win(nm, pw), bent(nt, 0, b.L + sum(z) / (81 + len(z)))); other[0] = pw
            for i, y in enumerate(truth(g)):
                if y is not None: rows.append((day, f"{date.fromordinal(day)}|{g[3]}|{g[2]}|{j}", year, i, ours[i], plain[i], other[i], y))
    for g, eg in zip(games, gaps):
        m = g[5] - g[6]; s = 4 * ((1 if m > 0 else 0 if m < 0 else .5) - 1 / (1 + 10 ** (-eg / 400)))
        for t, x in ((g[2], s), (g[3], -s)): elo[t] = (E(t, year) + x, year)
        tens[g[4]].append(g[5] + g[6] - b.L)
    b.take(games, seen)

def gain(rs, c):
    by = defaultdict(list)
    for r in rs: by[r[0], r[1]].append(ll(r[c], r[7]) - ll(r[4], r[7]))
    d = [(k[0], sum(v) / len(v)) for k, v in by.items()]; m = sum(x for _, x in d) / len(d); s = defaultdict(float)
    for k, x in d: s[k] += x - m
    return m, m / (sqrt(sum(x * x for x in s.values()) * len(s) / (len(s) - 1)) / len(d)), len(d)
kinds = []
for kind in ("winner", "spread", "total"):
    rs = [r for r in rows if KIND[r[3]] == kind and r[2] in PARTS]; m, t, n = gain(rs, 5); m2, t2, _ = gain(rs, 6); cells = [[0, 0.0, 0, set()] for _ in range(10)]
    for r in rs: c = cells[min(9, int(r[4] * 10))]; c[0] += 1; c[1] += r[4]; c[2] += r[7]; c[3].add(r[1])
    worst = max(abs(c[1] - c[2]) / c[0] for c in cells if len(c[3]) >= 200); gap = sum(abs(c[1] - c[2]) for c in cells) / len(rs)
    sure = sum((r[4] - r[5]) * (r[7] - r[5]) for r in rs) / sum((r[4] - r[5]) ** 2 for r in rs); parts = {p: gain([r for r in rs if r[2] == p], 5)[0] for p in PARTS}
    kinds.append(dict(kind=kind, games=n, gain=m, t=t, overPlain=m2, tPlain=t2, worst=worst, meanGap=gap, howSure=sure, parts=parts, passes=t >= 3 and all(x > 0 for x in parts.values()) and worst <= .05 and gap <= .02 and .75 <= sure <= 1.25))
json.dump(dict(fit=f, skipped=dict(sevenInnings=seven, allStar=star, tooFew=few), kinds=kinds, end=dict(H=b.H, L=b.L, r={t: b.r[ID[t]] for t in TEAMS}, d={t: b.d[ID[t]] for t in TEAMS}, park=dict(b.park))), open(f"{OUT}/{WHAT}-py.json", "w"), indent=1)
with open(f"{OUT}/{WHAT}-rows-py.txt", "w") as o:
    for r in rows: o.write(f"{r[1]}|{KIND[r[3]]}{r[3]} {r[4]:.9f} {r[5]:.9f} {r[6]:.9f} {int(r[7])}\n")
