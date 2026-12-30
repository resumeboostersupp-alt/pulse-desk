#!/usr/bin/env python3
"""cause9 worked out a second time, by code that shares nothing with src/lib/cause or scripts/cause9-state.mjs. Written from
the rules of 2026-12-30-cause9-state-when-news-lands before anything real was scored: which papers count, the states at the
close before, the move of the session, the ordinary days, like events, the p's, their correction and the words. The base's
weights are taken from the results and shown to be the best ones. Gains from the next open: a share of the events.

  python3 -I scripts/cause9-second.py rows <list dir> <extras.json> <short reports dir> <part> <parts> <rows of that part> <every nth look at like stocks>
  python3 -I scripts/cause9-second.py score <list dir> <results.json> <others.json or a number> <rows files ...>        no request
"""
import json, math, os, random, statistics, sys
from array import array
from bisect import bisect_left, bisect_right
from collections import defaultdict

KINDS = ["results", "agreement", "deal-closed", "share-sale", "chiefs", "other-news", "passive-stake", "insider-forms"]
CLOSE = ["small", "upweek", "high", "low", "quiet", "jumpy", "sold", "shorted", "mood"]
PAIRS = [("shorted", "jumpy"), ("small", "jumpy"), ("upweek", "jumpy"), ("low", "mood"), ("high", "quiet"), ("small", "shorted")]
W = 25; bad = {}
def miss(k, *x): bad.setdefault(k, []).append(x)
def lot(seed, i, b):
    m = 0xffffffff; s = (seed ^ ((i + 1) * 73856093 & m) ^ ((b + 1) * 19349663 & m)) & m; s = (s + 0x6d2b79f5) & m
    r = ((s ^ (s >> 15)) * (1 | s)) & m; r = (((r + (((r ^ (r >> 7)) * (61 | r)) & m)) & m) ^ r) & m
    return (r ^ (r >> 14)) / 4294967296
def near(x, y, by): return (x != x and y != y) or abs(x - y) <= by
def count(v, lo, hi): return bisect_right(v, hi) - bisect_left(v, lo)

def rows(D, EX, SI, part, parts, FILE, nth):
    B = json.load(open(f"{D}/board.json")); days, syms = B["days"], B["syms"]; T, N = len(days), len(syms); spy = [x or math.nan for x in B["spy"]]
    def whole(f, code, off):
        a = array(code)
        with open(f, "rb") as h: h.seek(off); a.frombytes(h.read(N * T * a.itemsize))
        return a
    C, P, Q = whole(f"{D}/board.bin", "d", 0), whole(f"{D}/board.bin", "f", N * T * 8), whole(f"{D}/board.bin", "f", N * T * 12); O = whole(f"{D}/opens.bin", "d", 0)
    oj = json.load(open(f"{D}/opens.json")); spyO = [x or math.nan for x in oj["spy"]]; ej = json.load(open(f"{D}/events.json")); shares = json.load(open(EX))["shares"]
    # sessions are trading days in a row, so a doubt's day is its place on the calendar
    at = {d: t for t, d in enumerate(days)}; doubt = [sorted(bisect_left(days, z["day"]) for z in oj["doubts"].get(s, [])) for s in syms]
    OPEN = bisect_left(days, "2025-01-01"); SHUT = bisect_left(days, "2023-01-01"); START = bisect_left(days, "2019-01-01"); LAST = bisect_right(days, "2026-12-01") - 1
    short = defaultdict(list)
    for f in sorted(os.listdir(SI)):
        if len(f) == 15 and f.endswith(".json"):
            j = json.load(open(f"{SI}/{f}")); t = bisect_left(days, j["date"])
            if t < T:
                for s, x in j["rows"].items(): short[s.upper().replace("-", ".").replace("/", ".").replace(" ", ".")].append((t, x[0]))
    papers = [sorted({t for k in KINDS for t in ej["events"].get(s, {}).get(k, [])}) for s in syms]; pset = [set(v) for v in papers]
    raw = array("d"); raw.frombytes(open(FILE, "rb").read()); theirs = {tuple(int(v) for v in raw[k:k + 3]): raw[k:k + W] for k in range(0, len(raw), W)}; seen = set(); looks = 0; tried = 0
    def swing(j, a):
        r = [math.log(C[j * T + t] / C[j * T + t - 1]) for t in range(max(1, a - 59), a + 1) if C[j * T + t] > 0 and C[j * T + t - 1] > 0]
        return statistics.stdev(r) if len(r) >= 40 else math.nan
    memo = {}
    def sw(j, a):
        if (j, a) not in memo: memo[(j, a)] = swing(j, a)
        return memo[(j, a)]
    main = lambda j, a: C[j * T + a] > 0 and P[j * T + a] >= 5 and Q[j * T + a] >= 1e6
    for i in range(part, N, parts):
        s, o = syms[i], i * T; c = C[o:o + T]; p = P[o:o + T]; q = Q[o:o + T]; e = ej["events"].get(s, {}); since = max(START, ej["filings"][s]) if s in ej["filings"] else math.inf
        cal = sorted(e.get("results-calendar", [])); res = sorted(e.get("results", [])); mask = defaultdict(int)
        for k, name in enumerate(KINDS):
            for t in e.get(name, []): mask[t] |= 1 << k
        R, last = [], -10 ** 9
        for t in res:
            if t - last <= 20: continue
            last = t
            if count(cal, t - 10, t - 2) and not count(cal, t - 1, t + 1): continue
            R.append(t)
        X, last = [], -10 ** 9
        for t in papers[i]:
            if mask[t] & 1 or count(res, t - 1, t + 1) or count(cal, t - 1, t + 1) or t - last < 5: continue
            last = t; X.append(t)
        counts = [(k, on, n * p[on] / c[on]) for k, on, n in shares.get(s, []) if n > 0 and 0 <= on < T and c[on] > 0 and p[on] > 0]
        si = [(t, n * p[t] / c[t] if c[t] > 0 and p[t] > 0 else None) for t, n in short.get(s, [])]
        # how far from the last results sessions' closes before them
        jobs = [(0, t) for t in R] + [(1, t) for t in X]
        for b in range((T + 1) // 2):
            t = 2 * b + int(lot(20261230, i, b) * 2)
            if t < T and since <= t - 64 and not ({t - 1, t, t + 1} & pset[i]) and not count(cal, t - 1, t + 1): jobs.append((2, t))
        for g, t in jobs:
            a = t - 1
            if t < START or a < 63 or t > LAST or (a - 63 < OPEN and t >= SHUT) or not main(i, a) or not c[t] > 0 or any(a - 65 <= w <= t + 1 for w in doubt[i]): continue
            if not (c[a - 21] > 0 and c[a - 63] > 0): continue
            v = sw(i, a)
            if not v > 0: continue
            lo = OPEN if a >= OPEN else 0; st = dict.fromkeys(CLOSE, -1)
            k = [z for z in counts if z[0] <= a and z[0] >= lo and z[1] >= lo]; n = None
            if k:
                k.sort(key=lambda z: z[:2]); z = k[-1]
                if a - z[0] <= 130: n = z[2]
                y = [w for w in k if w[1] < z[1]]
                if y and a - z[0] < 63: r = z[2] / y[-1][2] - 1; st["sold"] = -1 if r > 2 or r < -.5 else int(r >= .05)
            if n: st["small"] = int(n * c[a] < 5e8)
            if a - 5 >= lo and c[a - 5] > 0: st["upweek"] = int(c[a] / c[a - 5] - 1 >= .1)
            if a - 249 >= lo:
                y = [x for x in c[a - 249:a + 1] if x > 0]
                if len(y) >= 225: st["high"] = int(c[a] >= .95 * max(y)); st["low"] = int(c[a] <= 1.1 * min(y))
            if a - 41 >= max(lo, since): st["quiet"] = int(count(papers[i], a - 41, a) == 0)
            m = []
            for r in reversed(res[:bisect_right(res, a)]):
                if len(m) == 4 or r <= lo or a - r > 260: break
                if c[r] > 0 and c[r - 1] > 0: m.append(abs(c[r] / c[r - 1] / (spy[r] / spy[r - 1]) - 1))
            if len(m) >= 2: st["jumpy"] = int(sum(m) / len(m) >= .1)
            f = [z for z in si if z[0] >= lo and z[0] + 8 <= a]
            if n and f and a - f[-1][0] <= 23 and f[-1][1] is not None: st["shorted"] = int(f[-1][1] / n >= .1)
            if a - 63 >= lo: st["mood"] = int(spy[a] / spy[a - 63] - 1 <= -.05)
            move = c[t] / c[a] / (spy[t] / spy[a]) - 1; mine = [math.log(v), math.log(c[a] / c[a - 21]), math.log(c[a] / c[a - 63]), math.log(p[a]), math.log(q[a])]; seen.add((g, i, t)); z = theirs.get((g, i, t))
            if z is None: miss("a day only here", g, s, days[t]); continue
            if int(z[3]) != (mask[t] if g < 2 else 0): miss("kinds", s, days[t])
            if not all(near(x, y, 1e-5) for x, y in zip(z[4:9], mine)): miss("readings", s, days[t], list(z[4:9]), mine)
            if [int(x) for x in z[9:18]] != [st[k] for k in CLOSE]: miss("states", g, s, days[t], list(z[9:18]), st)
            if not near(z[18], move, 1e-9): miss("the move", s, days[t], z[18], move)
            if abs(move) >= .15 and not near(z[19], math.log(O[o + t] / c[a] / (spyO[t] / spy[a])) / math.log(1 + move) if O[o + t] > 0 else math.nan, 1e-7): miss("its part by the open", s, days[t])
            if g < 2: tried += 1
            if g < 2 and tried % nth == 0:
                looks += 1; d, near5 = math.log(q[a]), []; sec = B["sector"][i]
                if sec and sec != "not stated":
                    for j in range(N):
                        if j == i or B["sector"][j] != sec or not main(j, a): continue
                        x = abs(math.log(Q[j * T + a]) - d) / math.log(3)
                        if x > 2 or t in pset[j] or a in pset[j]: continue
                        u = sw(j, a)
                        if not u > 0: continue
                        y = abs(math.log(u) - math.log(v)) / math.log(1.5)
                        if y <= 2: near5.append((x + y, syms[j], max(x, y), j))
                near5.sort(); tight = [w for w in near5 if w[2] <= 1]; use = tight if len(tight) >= 3 else near5; use = [w[3] for w in use[:5]] if len(use) >= 3 else []
                for h, x in ((5, 20), (21, 22)):
                    y = t + h; ans = (math.nan, math.nan)
                    if y <= LAST and not (t < SHUT <= y) and not any(t < w <= y + 1 for w in doubt[i]) and O[o + t + 1] > 0 and c[y] > 0:
                        r = c[y] / O[o + t + 1] - 1; w = [C[j * T + y] / O[j * T + t + 1] - 1 for j in use if O[j * T + t + 1] > 0 and C[j * T + y] > 0 and not any(a <= f <= y + 1 for f in doubt[j])]
                        ans = (r - (spy[y] / spyO[t + 1] - 1), r - sum(w) / len(w) if len(w) >= 3 else math.nan)
                    if not (near(z[x], ans[0], 1e-9) and near(z[x + 1], ans[1], 1e-9)): miss("from the next open", s, days[t], h, list(z[x:x + 2]), ans)
    if len(seen) != len(theirs): miss("days", len(theirs), len(seen), list(set(theirs) - seen)[:3])
    print(part, len(seen), "rows made again,", looks, "looks from the next open; differences:", {k: (len(v), v[:2]) for k, v in bad.items()} or "none")

def tail(t, df):       # two-sided, by adding up the curve
    if t == 0: return 1.0
    # beyond t, on u = 1/x, so that a small p keeps its digits
    k = math.exp(math.lgamma((df + 1) / 2) - math.lgamma(df / 2)) / math.sqrt(df * math.pi); n = 2000; hi = 1 / abs(t); h = hi / n
    f = lambda u: 0.0 if u == 0 else (1 + 1 / (u * u * df)) ** (-(df + 1) / 2) / (u * u)
    return 2 * k * h / 3 * sum((1 if j in (0, n) else 4 if j % 2 else 2) * f(j * h) for j in range(n + 1))
def score(D, RES, OTH, files):
    B = json.load(open(f"{D}/board.json")); days = B["days"]; OPEN = bisect_left(days, "2025-01-01"); R = json.load(open(RES)); allr = []
    others = [1.0] * int(OTH) if OTH.isdigit() else json.load(open(OTH))
    for f in files: a = array("d"); a.frombytes(open(f, "rb").read()); allr += [a[k:k + W] for k in range(0, len(a), W)]
    allr.sort(key=lambda r: (r[2], r[1])); mon = [int(d[:4]) * 12 + int(d[5:7]) - 1 for d in days]; cells = {}
    ordinary = [r for r in allr if r[0] == 2]
    for g, name in enumerate(("results", "papers")):
        G = R["groups"][name]; E = [r for r in allr if r[0] == g]; n = len(E); scale = [[float(x) for x in v] for v in G["base"]["scale"]]
        if n != G["all"]["events"]: miss("events", name, n)
        mine = [(statistics.fmean(r[4 + k] for r in E), statistics.pstdev([r[4 + k] for r in E])) for k in range(5)]
        if any(abs(x - y) > 1e-9 * max(1, abs(y)) for p, q in zip(mine, scale) for x, y in zip(p, q)): miss("scale", name)
        def terms(r): z = [max(-4, min(4, (r[4 + k] - scale[k][0]) / scale[k][1])) for k in range(5)]; return [1.0, *z, *(v * v for v in z), *([float(int(r[3]) >> k & 1) for k in range(1, 8)] if g else [])]
        X = [terms(r) for r in E]; late = [int(r[2] >= OPEN) for r in E]; month = [mon[int(r[2])] for r in E]; quarter = [m // 3 for m in month]; stock = [int(r[1]) for r in E]
        y = {"rises": [int(r[18] >= .15) for r in E], "falls": [int(r[18] <= -.15) for r in E]}; w = {k: [[float(x) for x in v] for v in G["base"]["weights"][k]] for k in y}; p = {}
        if abs(1000 * sum(y["rises"]) / n - G["all"]["rises"]) > 1e-4 or abs(1000 * sum(y["falls"]) / n - G["all"]["falls"]) > 1e-4: miss("all events", name)
        ch = lambda w, x: 1 / (1 + math.exp(-sum(a * b for a, b in zip(w, x))))
        for k in y:
            for v in (0, 1):
                gr = [0.0] * len(X[0]); hits = 0
                for x, t, l in zip(X, y[k], late):
                    if l == v:
                        e = t - ch(w[k][v], x); hits += t
                        for j, q in enumerate(x): gr[j] += e * q
                if max(abs(q) for q in gr) > 1e-3 * math.sqrt(max(hits, 1)): miss("weights are not the best ones", name, k, v, gr)
            p[k] = [ch(w[k][1 - l], x) for x, l in zip(X, late)]
        both = [a + b for a, b in zip(p["rises"], p["falls"])]; lean = [math.log(a / b) for a, b in zip(p["rises"], p["falls"])]
        def bands(v):
            by, out = defaultdict(list), [0] * n
            for r, q in enumerate(quarter): by[q].append(r)
            for z in by.values():
                for k, r in enumerate(sorted(z, key=lambda r: v[r])): out[r] = k * 10 // len(z)
            return out
        bu, bd, bb = bands(p["rises"]), bands(p["falls"]), bands(both); by = defaultdict(list)
        for q, v in zip(quarter, lean): by[q].append(v)
        cut = {q: sorted(v, reverse=True)[math.ceil(len(v) * .2) - 1] for q, v in by.items()}
        F = {k: [int(r[9 + j]) for r in E] for j, k in enumerate(CLOSE)}; F["lean"] = [int(v >= cut[q]) for v, q in zip(lean, quarter)]; Fo = {k: [int(r[9 + j]) for r in ordinary] for j, k in enumerate(CLOSE)}; Fo["lean"] = []
        for r in ordinary:
            q = mon[int(r[2])] // 3
            if q not in cut: Fo["lean"].append(-1); continue
            x = terms(r); l = 1 - int(r[2] >= OPEN); Fo["lean"].append(int(math.log(ch(w["rises"][l], x) / ch(w["falls"][l], x)) >= cut[q]))
        if g == 0:
            for a, b in PAIRS:
                for f in (F, Fo): f[f"{a}+{b}"] = [-1 if x < 0 or z < 0 else x * z for x, z in zip(f[a], f[b])]
        def side(f, y, p, cell, keep=None):
            t = defaultdict(lambda: [0, 0, 0.0, 0, 0, 0.0]); part = [0.0] * n; use = [r for r in range(n) if f[r] >= 0 and (keep is None or late[r] == keep)]
            for r in use: z = t[cell[r]]; k = 0 if f[r] else 3; z[k] += 1; z[k + 1] += y[r]; z[k + 2] += p[r]
            ok = {c for c, z in t.items() if z[0] and z[3]}; seen = sum(t[c][1] for c in ok); like = sum(t[c][4] * t[c][2] / t[c][5] for c in ok)
            for r in use:
                if cell[r] in ok:
                    z = t[cell[r]]; k = z[4] / z[5]
                    if f[r]: part[r] = (y[r] / seen if seen else math.nan) - (k * p[r] / like if like else math.nan)
                    else: part[r] = -(z[2] / z[5]) * (y[r] - k * p[r]) / like if like else math.nan
            return seen, like, part
        def pof(log, part):
            out = 0
            for group in (month, stock):
                s = defaultdict(float)
                for x, k in zip(part, group):
                    if x: s[k] += x
                m = len(s); v = sum(x * x for x in s.values()) * m / (m - 1) if m > 2 else 0
                out = max(out, tail(log / math.sqrt(v), m - 1) if v > 0 and math.isfinite(log) else 1)
            return out
        if set(F) != set(G["states"]): miss("states judged", name)
        for k, f in F.items():
            c = G["states"][k]; cu = [(q, b) for q, b in zip(quarter, bb if k == "lean" else bu)]; cd = [(q, b) for q, b in zip(quarter, bb if k == "lean" else bd)]
            if k == "mood": cu, cd = list(zip(late, bu)), list(zip(late, bd))
            pu, pd = (both, both) if k == "lean" else (p["rises"], p["falls"]); U, V = side(f, y["rises"], pu, cu), side(f, y["falls"], pd, cd); ratio = lambda a: a[0] / a[1] if a[1] else math.nan
            L, M = ratio(U), ratio(V); lg = lambda x: math.log(x) if x > 0 else -math.inf; ps = [pof(lg(L), U[2]), pof(lg(M), V[2]), pof(lg(L) - lg(M), [a - b for a, b in zip(U[2], V[2])])]
            parts = [(ratio(side(f, y["rises"], pu, cu, v)), ratio(side(f, y["falls"], pd, cd, v))) for v in (0, 1)]
            own = defaultdict(lambda: [0, 0, 0])
            for r, x in zip(ordinary, Fo[k]):
                if x == 1: z = own[int(r[1])]; z[0] += 1; z[1] += r[18] >= .15; z[2] += r[18] <= -.15
            per = defaultdict(lambda: [0, 0, 0.0, 0.0])
            for r in range(n):
                z = own.get(stock[r])
                if f[r] == 1 and z and z[0] >= 20: w2 = per[stock[r]]; w2[0] += y["rises"][r]; w2[1] += y["falls"][r]; w2[2] += z[1] / z[0]; w2[3] += z[2] / z[0]
            S = list(per.values()); t4 = lambda v: (sum(z[0] for z in v), sum(z[1] for z in v), sum(z[2] for z in v), sum(z[3] for z in v)); til = lambda z: z[0] * z[3] / (z[1] * z[2]) if z[1] and z[2] else math.inf
            rng = random.Random(k); draws = sorted(til(t4([S[int(rng.random() * len(S))] for _ in S])) for _ in range(1000)) if S else [0, math.inf]; lo, hi = draws[int(len(draws) * .025)], draws[int(len(draws) * .975)]
            for what, a, b, tol in (("there", sum(x == 1 for x in f), c["there"], 0), ("rises", U[0], c["rises"], 0), ("like rises", U[1], c["likeRises"], 1e-4 * max(1, U[1])), ("falls", V[0], c["falls"], 0), ("like falls", V[1], c["likeFalls"], 1e-4 * max(1, V[1])), *((("p", "fall p", "tilt p")[j], ps[j], c[("p", "fallP", "tiltP")[j]], 1e-4) for j in range(3)), ("own tilt", til(t4(S)) if S else 0, c["own"]["tilt"] if S else 0, 1e-3)):
                if b is None or (isinstance(a, float) and not math.isfinite(a)): continue
                if abs(a - b) > tol: miss(what, name, k, a, b)
            cells[(name, k)] = (U, V, L, M, parts, ps, lo, hi)
    flat = sorted([(q, key, j) for key, z in cells.items() for j, q in enumerate(z[5])] + [(q, None, 0) for q in others], key=lambda z: z[0]); m = len(flat); low = 1.0; adj = {}
    for k in range(m - 1, -1, -1):
        low = min(low, flat[k][0] * m / (k + 1))
        if flat[k][1]: adj[flat[k][1:]] = low
    for (name, k), (U, V, L, M, parts, ps, lo, hi) in cells.items():
        c = R["groups"][name]["states"][k]; q = [adj[((name, k), j)] for j in range(3)]; few = U[1] < 100 or V[1] < 100; word = "too few to tell" if few else "adds nothing we can measure"
        if U[1] >= 30 and V[1] >= 30:
            T = [a / b if b else math.inf for a, b in parts]
            if q[2] <= .05 and L / M >= 1.25 and min(T) >= 1.1 and lo > 1: word = "tilts to rises"
            elif q[2] <= .05 and L / M <= .8 and max(T) <= 1 / 1.1 and hi < 1: word = "tilts to falls"
            elif q[0] <= .05 and q[1] <= .05 and L <= .8 and M <= .8 and max(max(z) for z in parts) <= 1 / 1.1: word = "fewer of both"
            else:
                u = q[0] <= .05 and L >= 1.25 and min(z[0] for z in parts) >= 1.1; d = q[1] <= .05 and M >= 1.25 and min(z[1] for z in parts) >= 1.1
                word = "more of both" if u and d else "more rises" if u else "more falls" if d else word
        else: word = "too few to tell"
        if any(abs(a - c[b]) > 2e-4 for a, b in zip(q, ("q", "fallQ", "tiltQ"))): miss("corrected p", name, k, q, [c["q"], c["fallQ"], c["tiltQ"]])
        if word != c["word"]: miss("word", name, k, word, c["word"], (lo, hi), c["own"])
    print(len(cells), "cells made again; differences:", {k: (len(v), v[:3]) for k, v in bad.items()} or "none")

if sys.argv[1] == "rows": rows(*sys.argv[2:5], int(sys.argv[5]), int(sys.argv[6]), sys.argv[7], int(sys.argv[8]))
else: score(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:])
