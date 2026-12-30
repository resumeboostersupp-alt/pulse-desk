#!/usr/bin/env python3
"""rise9 worked out a second time, by code that shares nothing with src/lib/rise. Written from the register entry
2026-12-30-rise9-before-the-rise: the draw, what was seen at each close, what followed, the like days and the words.
The base's weights are not fitted again: they are taken from the results and shown to be the best ones (at the best fit the
sum of what was missed is nought for every term). The 20 like movers are remade for a share of the days.

  python3 -I scripts/rise9-second.py <list dir> <events dir> <extras.json> <days dir> <results.json> <days-*.bin joined> <every nth like look>    no request
"""
import glob, gzip, json, math, random, re, statistics, sys
from array import array
from bisect import bisect_left, bisect_right, insort
from datetime import date

D, EV, EX, FD, RES, BIN, NTH = sys.argv[1:7] + [int(sys.argv[7])]
B = json.load(open(f"{D}/board.json")); days, syms, spy = B["days"], B["syms"], [x or math.nan for x in B["spy"]]
T, N = len(days), len(syms)
def whole(code, off):
    a = array(code)
    with open(f"{D}/board.bin", "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q = whole("d", 0), whole("f", N * T * 8), whole("f", N * T * 12)
R = json.load(open(RES)); bad = {}
def miss(k, *x): bad.setdefault(k, []).append(x)
HS, OUT = (1, 5, 21, 63), 1.15
shut = [d[:4] in ("2023", "2024") for d in days]; OPEN = next(t for t, d in enumerate(days) if d >= "2025-01-01"); LAST = bisect_right(days, "2026-12-01") - 1; SEEN19 = bisect_left(days, "2019-01-01"); FIT = bisect_right(days, "2019-12-31") - 1
firstShut = shut.index(True)
def lot(seed, i, b):
    m = 0xffffffff; s = (seed ^ ((i + 1) * 73856093 & m) ^ ((b + 1) * 19349663 & m)) & m; s = (s + 0x6d2b79f5) & m
    r = ((s ^ (s >> 15)) * (1 | s)) & m; r = (((r + (((r ^ (r >> 7)) * (61 | r)) & m)) & m) ^ r) & m
    return (r ^ (r >> 14)) / 4294967296
ev = json.load(open(f"{EV}/events.json")); shares = json.load(open(EX))["shares"]; doubts = json.load(open(f"{D}/opens.json"))["doubts"]
no = [date.fromisoformat(d).toordinal() - 719163 for d in days]; f4 = {}
for f in sorted(glob.glob(f"{FD}/days-*.json.gz")):
    j = json.load(gzip.open(f)); assert j["clock"] == "right"
    for s in j["symbols"]: f4[s["s"]] = sorted(t for t in (bisect_left(no, n) for n in s["f4"] if n >= no[0]) if t < T)
rows = []       # i, a, five readings, six conditions (like left out), up, down
inside = lambda s, lo, hi: bisect_right(s, hi) - bisect_left(s, lo)
for i in range(N):
    o, s = i * T, syms[i]; c = C[o:o + T]; have = [0]
    for x in c: have.append(have[-1] + (x > 0))
    n1 = [0] * (T + 1); s1 = [0.0] * (T + 1); s2 = [0.0] * (T + 1); base = None
    for t in range(1, T):       # running sums restart every 200 sessions' worth of nothing: plain sums of centred moves are exact enough
        r = math.log(c[t] / c[t - 1]) if c[t] > 0 and c[t - 1] > 0 else None
        n1[t + 1] = n1[t] + (r is not None); s1[t + 1] = s1[t] + (r or 0); s2[t + 1] = s2[t] + (r * r if r else 0)
    first = next((t for t in range(T) if c[t] > 0), T); e = ev["events"].get(s, {}); since = max(SEEN19, ev["filings"][s]) if s in ev["filings"] else None
    res, act, frm = sorted(e.get("results", [])), sorted(e.get("activist", [])), f4.get(s, []); wrong = [bisect_left(days, z["day"]) for z in doubts.get(s, [])]
    cnt = [(k, on, n * P[o + on] / c[on]) for k, on, n in shares.get(s, []) if n > 0 and 0 <= on < T and c[on] > 0 and P[o + on] > 0]
    for b in range((T + 4) // 5):
        a = 5 * b + int(lot(20260109, i, b) * 5)
        if a < 63 or a + 63 > LAST or not (c[a] > 0 and P[o + a] >= 5 and Q[o + a] >= 1e6): continue
        if a + 63 >= firstShut and a - 63 < OPEN: continue
        if a <= FIT < a + 63 or have[a + 64] - have[a + 1] < .9 * 63 or any(a - 65 <= w <= a + 65 for w in wrong): continue
        if not (c[a - 21] > 0 and c[a - 63] > 0): continue
        n = n1[a + 1] - n1[a - 59]
        if n < 40: continue
        m = s1[a + 1] - s1[a - 59]; v = (s2[a + 1] - s2[a - 59] - m * m / n) / (n - 1)
        if v <= 0: continue
        lo = OPEN if a >= OPEN else 0; held = since is not None and since <= a - 63; k = bisect_right(res, a); last = res[k - 1] if k else -1
        known = held and last >= max(lo, a - 99); r5 = int(a - last <= 4) if known else -1; due = int(58 <= a - last <= 62) if known else -1
        ins = int(inside(frm, a - 9, a) >= 3) if held and a - 20 >= lo else -1; ac = int(inside(act, a - 20, a) > 0) if held and a - 20 >= lo else -1
        z = sorted(q for q in cnt if q[0] <= a and q[0] >= lo and q[1] >= lo); sold = -1
        if z:
            y = [q for q in z if q[1] < z[-1][1]]
            if y and a - z[-1][0] < 63: g = z[-1][2] / y[-1][2] - 1; sold = -1 if g > 2 or g < -.5 else int(g >= .05)
        fresh = 0 if first <= 5 or (a >= OPEN and first < firstShut) else int(a - first < 250) if a < OPEN or first >= OPEN else (0 if a - OPEN >= 250 else -1)
        up = next((k for k in range(1, 64) if c[a + k] > 0 and c[a + k] / c[a] - 1 >= .15), 0); dn = next((k for k in range(1, 64) if c[a + k] > 0 and c[a + k] / c[a] - 1 <= -.15), 0)
        rows.append((a, i, (math.log(math.sqrt(v)), math.log(c[a] / c[a - 21]), math.log(c[a] / c[a - 63]), math.log(P[o + a]), math.log(Q[o + a])), (r5, due, ins, ac, sold, fresh), up, dn))
rows.sort(key=lambda r: r[:2]); print(len(rows), "days drawn", flush=True)
first14 = array("d"); first14.frombytes(open(BIN, "rb").read()); theirs = {(int(first14[k + 1]), int(first14[k])): first14[k:k + 14] for k in range(0, len(first14), 14)}
if len(theirs) != len(rows): miss("days", len(theirs), len(rows))
for r in rows:
    q = theirs.get(r[:2])
    if q is None: miss("a day only here", syms[r[1]], days[r[0]]); continue
    if any(abs(x - y) > 1e-5 for x, y in zip(q[2:7], r[2])): miss("readings", syms[r[1]], days[r[0]], list(q[2:7]), r[2])
    if tuple(int(x) for x in q[8:14]) != r[3]: miss("conditions", syms[r[1]], days[r[0]], tuple(q[8:14]), r[3])
old, now = [r for r in rows if r[0] <= FIT], [r for r in rows if r[0] > FIT]
mean = [math.fsum(r[2][k] for r in old) / len(old) for k in range(5)]; sd = [math.sqrt(math.fsum((r[2][k] - mean[k]) ** 2 for r in old) / (len(old) - 1)) for k in range(5)]
def terms(x): z = [max(-4, min(4, (v - m) / s)) for v, m, s in zip(x, mean, sd)]; return [1.0, *z, *(v * v for v in z)]
def chance(w, x): return 1 / (1 + math.exp(-sum(p * q for p, q in zip(w, x))))
to, tn = [terms(r[2]) for r in old], [terms(r[2]) for r in now]
month = [int(days[r[0]][:4]) * 12 + int(days[r[0]][5:7]) - 1 for r in now]; cells = {}
def tail(t, df):       # two-sided, by adding up the curve
    if t == 0: return 1
    k = math.exp(math.lgamma((df + 1) / 2) - math.lgamma(df / 2)) / math.sqrt(df * math.pi); n = 4000; h = abs(t) / n
    return 1 - 2 * h / 3 * k * sum((1 if j in (0, n) else 4 if j % 2 else 2) * (1 + (j * h) ** 2 / df) ** (-(df + 1) / 2) for j in range(n + 1))
like = [theirs[r[:2]][7] if r[:2] in theirs else -1 for r in now]
flags = {"like": like, **{k: [r[3][j] for r in now] for j, k in enumerate(("results", "due", "insiders", "activist", "sold", "fresh"))}}
def tally(flag, y, p, band, group):
    cell = {}
    for f, v, q, m, b, g in zip(flag, y, p, month, band, group):
        if f < 0: continue
        z = cell.setdefault((m, b), [0, 0, 0.0, 0, 0, 0.0, g]); k = 0 if f else 3; z[k] += 1; z[k + 1] += v; z[k + 2] += q
    by = {}
    for n, s, q, n0, s0, q0, g in cell.values():
        if n and n0: z = by.setdefault(g, [0, 0, 0.0]); z[0] += n; z[1] += s; z[2] += s0 * q / q0
    return by
def lift(by): l = sum(z[2] for z in by.values()); return sum(z[1] for z in by.values()) / l if l else math.nan
def pof(by):
    l, G = lift(by), len(by)
    if G < 3 or not l > 0: return 1
    s = math.sqrt(sum((z[1] - l * z[2]) ** 2 for z in by.values()) * G / (G - 1)) / sum(z[2] for z in by.values()); return tail((l - 1) / s, G - 1) if s else 1
TOL = .2   # of a day: the results keep the weights to five decimals, which moves a day or two over the edge of a twentieth
far = lambda x, y, by: not (x != x and y is None) and not abs(x - (y if y is not None else math.nan)) <= by
for h in HS:
    side = {}
    for way, col in (("up", 4), ("down", 5)):
        w = R["weights"][str(h)][way]; g = [0.0] * 11; hits = 0
        for r, x in zip(old, to):
            y = 0 < r[col] <= h; e = y - chance(w, x); hits += y
            for k in range(11): g[k] += e * x[k]
        if max(abs(v) for v in g) > 0.02 * math.sqrt(max(hits, 1)): miss("weights are not the best ones", h, way, g)
        p = [chance(w, x) for x in tn]; y = [int(0 < r[col] <= h) for r in now]; by, band = {}, [0] * len(now)
        for r, m in enumerate(month): by.setdefault(m, []).append(r)
        for v in by.values():
            for k, r in enumerate(sorted(v, key=lambda r: p[r])): band[r] = k * 20 // len(v)
        side[way] = (y, p, band)
        if far(1000 * sum(y) / len(y), R["base"][str(h)]["all"]["rises" if way == "up" else "falls"], 2e-4): miss("the base", h, way)
    group = month if h <= 5 else [m // 3 for m in month]
    for k, flag in flags.items():
        c = R["signs"][k]["at"][str(h)]; up, dn = (tally(flag, *side[w], group) for w in ("up", "down"))
        for name, a, b, tol in (("n", sum(z[0] for z in up.values()), c["n"], 0), ("rises", sum(z[1] for z in up.values()), c["rises"], 0), ("like rises", sum(z[2] for z in up.values()), c["likeRises"], TOL), ("falls", sum(z[1] for z in dn.values()), c["falls"], 0), ("like falls", sum(z[2] for z in dn.values()), c["likeFalls"], TOL), ("p", pof(up), c["p"], 3e-3), ("fall p", pof(dn), c["fallP"], 3e-3)):
            if far(a, b, tol): miss(name, k, h, a, b)
        parts = [[lift(tally([f if (r[0] >= OPEN) == v else -1 for f, r in zip(flag, now)], *side[w], group)) for v in (False, True)] for w in ("up", "down")]
        rng = random.Random(f"{k}{h}"); g = sorted(up); tilt = []
        for _ in range(2000):
            q = [g[int(rng.random() * len(g))] for _ in g]; a, b, x, y = sum(up[z][1] for z in q), sum(up[z][2] for z in q), sum(dn.get(z, (0, 0, 0))[1] for z in q), sum(dn.get(z, (0, 0, 0))[2] for z in q); tilt.append(a / b * y / x if x and b else 1e9)
        low = sorted(tilt)[50] if tilt else math.nan; line = 0.05 / 28
        more = lambda l, p, v: l >= 1.25 and p < line and all(x >= 1.1 for x in v)
        U, W = more(lift(up), pof(up), parts[0]), more(lift(dn), pof(dn), parts[1])
        word = "too few to tell" if sum(z[2] for z in up.values()) < 100 else "points to a rise" if U and lift(up) / lift(dn) >= 1.15 and low > 1 else "a bigger move, not a direction" if U or W else "adds nothing we can measure"
        cells[(k, h)] = word
        if word != c["word"]: miss("word", k, h, word, c["word"], "low end", low, c["tiltFrom"])
print(len(old), "fitted,", len(now), "examined,", len(cells), "cells; differences:", {k: (len(v), v[:3]) for k, v in bad.items()} or "none", flush=True)

# the 20 like movers and their week, for every nth day that has an answer
bad.clear(); looks = [r for r, f in zip(now, like)][::NTH]
name = {}
for path in ("src/lib/universe-data.ts", "src/lib/cheap-universe-data.ts"):
    for m in re.finditer(r'\{\s*"?s"?:\s*"([^"]+)"(.*?)\}', open(path).read()):
        s = m[1].upper().replace("-", ".").replace("/", "."); n = re.search(r'"?n"?:\s*"([^"]*)"', m[2]); name.setdefault(s, n[1] if n else s)
def firm(s):
    n = name.get(s, s).lower(); k = re.search(r"\b(class|common|capital|ordinary|american deposit|depositar|series|ads\b|adr\b)", n)
    return " ".join(re.findall(r"[a-z0-9]+", n[:k.start()] if k else n)) or s
firms = [firm(s) for s in syms]; closed = [shut[t] or (t > 0 and shut[t - 1]) for t in range(T)]; main_at = lambda i, a: C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
need = set()
for r in looks: need.update(range(r[0] - 5 - 249, r[0] - 3))
S0 = min(need) - 61; swing = []
for i in range(N):
    o, sw, win, sx, sq = i * T, array("d", [math.nan]) * T, [], 0.0, 0.0
    for t in range(max(1, S0), T):
        p, q = C[o + t - 1], C[o + t]
        if p > 0 and q > 0 and not closed[t]: v = math.log(q / p); win.append((t, v)); sx += v; sq += v * v
        while win and win[0][0] <= t - 60: v = win.pop(0)[1]; sx -= v; sq -= v * v
        if len(win) >= 40: sw[t] = math.sqrt(max(0, (sq - sx * sx / len(win)) / (len(win) - 1)))
    swing.append(sw)
move, fifth = [array("d", [math.nan]) * T for _ in range(N)], [bytearray(b"\xff" * T) for _ in range(N)]
for t in sorted(need):
    if t < 1 or closed[t] or not spy[t] / spy[t - 1] > 0: continue
    live = [i for i in range(N) if swing[i][t - 1] > 0]; rank = sorted(swing[i][t - 1] for i in live if main_at(i, t - 1))
    if len(rank) < 50: continue
    cuts = [rank[k * len(rank) // 5] for k in (1, 2, 3, 4)]; mids = [[] for _ in range(5)]; g = {}
    for i in live:
        k = fifth[i][t] = bisect_right(cuts, swing[i][t - 1]); x, y = C[i * T + t], C[i * T + t - 1]
        if x > 0 and y > 0:
            g[i] = x / y / (spy[t] / spy[t - 1]) - 1
            if main_at(i, t - 1): mids[k].append(g[i])
    mid = [statistics.median(v) for v in mids]
    for i, v in g.items(): move[i][t] = max(-3, min(3, (v - mid[fifth[i][t]]) / swing[i][t - 1]))
found = 0
for a, i, *_ in looks:
    w = a - 5; mine = [(t, move[i][t]) for t in range(max(1, w - 249), w + 1) if move[i][t] == move[i][t]]; mineSaid = theirs.get((a, i)); ans = -1
    if len(mine) >= 100 and not (a >= OPEN and w <= OPEN):
        near = []
        for j in range(N):
            if j == i or firms[j] == firms[i] or not main_at(j, w): continue
            m = move[j]; z = [(p, m[t]) for t, p in mine if m[t] == m[t]]; n = len(z)
            if n < 100: continue
            ax = sum(p for p, _ in z) / n; ay = sum(q for _, q in z) / n; xx = yy = xy = 0.0
            for p, q in z: p -= ax; q -= ay; xx += p * p; yy += q * q; xy += p * q
            if xx > 0 and yy > 0: near.append((xy / math.sqrt(xx * yy), j))
        near.sort(key=lambda z: -z[0])
        if len(near) >= 20:
            up = spy[a] / spy[w]; week = lambda j: C[j * T + a] / C[j * T + w] / up - 1 if C[j * T + a] > 0 and C[j * T + w] > 0 else None
            mids = [statistics.median(v) if v else math.nan for v in ([x for x in map(week, [j for j in range(N) if fifth[j][w + 1] == k and main_at(j, w)]) if x is not None] for k in range(5))]
            v = [(week(j), fifth[j][w + 1]) for _, j in near[:20]]; v = [z for z in v if z[0] is not None and z[1] < 5]
            if len(v) >= 15: ans = int(statistics.median([x for x, _ in v]) >= .05 and statistics.median([x - mids[k] for x, k in v]) >= .05)
    found += ans == 1
    if mineSaid is None or int(mineSaid[7]) != ans: miss("like movers", syms[i], days[a], ans, mineSaid and mineSaid[7])
print(len(looks), "looks at the like movers,", found, "there; differences:", {k: (len(v), v[:3]) for k, v in bad.items()} or "none")
