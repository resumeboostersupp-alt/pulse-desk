#!/usr/bin/env python3
"""cause5 worked out a second time, by code that shares nothing with src/lib/cause or scripts/cause5-content.mjs. Written from
the rules of 2026-12-30-cause5-what-the-results-said before anything real was scored: which paper counts by the clock, the ten
values and their sides, the move, what followed from the next open, the gaps held against the base, the p's, their correction,
the words and the one rule. Which sessions are results days, and the base's readings, were made again by cause9-second.py.

  python3 -I scripts/cause5-second.py rows <list dir> <papers dir> <part> <parts> <rows of that part> <every nth look at like stocks>
  python3 -I scripts/cause5-second.py score <list dir> <results.json> <others.json or a number> <rows files ...>        no request
"""
import gzip, json, math, os, statistics, sys
from array import array
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

W = 27; NY = ZoneInfo("America/New_York"); nan = math.nan; bad = {}
TEN = ["sales", "pace", "profit", "margin", "raised", "cash", "debt", "shares", "tone", "last"]
PAIRS = [("sales", "profit"), ("profit", "pace"), ("profit", "raised"), ("pace", "cash"), ("profit", "last")]
def miss(k, *x): bad.setdefault(k, []).append(x)
def near(x, y, by): return (x != x and y != y) or abs(x - y) <= by
def utc(day, h, m=0): return datetime(int(day[:4]), int(day[5:7]), int(day[8:10]), h, m, tzinfo=NY).timestamp()
def stamp(s): return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
def name(s): return str(s or "").upper().replace("-", ".").replace("/", ".")
def val(x): return nan if x is None else float(x)
def load(files):
    out = []
    for f in files: a = array("d"); a.frombytes(open(f, "rb").read()); out += [a[k:k + W] for k in range(0, len(a), W)]
    return sorted(out, key=lambda r: (r[1], r[0]))

def rows(D, PD, part, parts, FILE, nth):
    B = json.load(open(f"{D}/board.json")); days, syms = B["days"], B["syms"]; T, N = len(days), len(syms); spy = [x or nan for x in B["spy"]]
    def whole(f, code, off):
        a = array(code)
        with open(f, "rb") as h: h.seek(off); a.frombytes(h.read(N * T * a.itemsize))
        return a
    C, P, Q = whole(f"{D}/board.bin", "d", 0), whole(f"{D}/board.bin", "f", N * T * 8), whole(f"{D}/board.bin", "f", N * T * 12); O = whole(f"{D}/opens.bin", "d", 0)
    oj = json.load(open(f"{D}/opens.json")); spyO = [x or nan for x in oj["spy"]]; ev = json.load(open(f"{D}/events.json"))["events"]; doubt = [[bisect_left(days, z["day"]) for z in oj["doubts"].get(s, [])] for s in syms]
    OPEN = bisect_left(days, "2025-01-01"); SHUT = bisect_left(days, "2023-01-01"); LAST = bisect_right(days, "2026-12-01") - 1; at = {s: i for i, s in enumerate(syms)}
    paper, words, sales, table, who = defaultdict(list), defaultdict(list), defaultdict(list), defaultdict(dict), {}
    def lines(p): return (l for f in sorted(os.listdir(PD)) if f.startswith(p) and f.endswith(".gz") for l in gzip.open(f"{PD}/{f}", "rt") if l.strip())
    for l in lines("fl-"):
        r = json.loads(l); i = at.get(name(r["symbol"]))
        if i is None or not r.get("accepted_at"): continue
        who[str(r["cik"])] = i; f = r["f"]; t = stamp(r["accepted_at"])
        if r["kind"] == "pr": words[i].append((t, f.get("guidance"), f.get("pr_net_tone")))
        elif r["kind"] == "periodic" and r["form"] in ("10-Q", "10-K"): paper[i].append((t, r["filed"], f.get("xbrl_end") or r.get("report_date") or "", f))
    for l in lines("fh-"):
        r = json.loads(l); i = at.get(name(r["symbol"]))
        if i is None: continue
        for z in r["rows"]:
            k = z[3]; s = max([x for x in [k[11], *(z[4] if len(z) == 5 else {}).values()] if x is not None], default=0)
            if s > 0 and s >= max(k[9] or 0, k[10] or 0) and k[9] is not None: table[i][(z[0], z[1])] = k[9] / s
    for l in lines("rg-"):
        for c in json.loads(l):
            i = who.get(str(c[1]))
            if i is not None and i % parts == part:
                for r in c[3]: sales[i].append((utc(r[0][:10], int(r[0][11:13]), int(r[0][14:16])) + int(r[0][17:19]), r if r[1] == "ok" else None))
    def pick(v, a, b):
        z = None
        for x in v:
            if a <= x[0] < b and (z is None or x[0] > z[0]): z = x
        return z
    def split(i, d1, d2):
        def f(d):
            t = max(0, bisect_right(days, d) - 1)
            while t < T and not C[i * T + t] > 0: t += 1
            return P[i * T + t] / C[i * T + t] if t < T else 1
        x = f(d1) / f(d2); return x if abs(math.log(x)) >= .04 else 1
    memo = {}
    def sw(j, a):
        if (j, a) not in memo:
            r = [math.log(C[j * T + t] / C[j * T + t - 1]) for t in range(max(1, a - 59), a + 1) if C[j * T + t] > 0 and C[j * T + t - 1] > 0]; memo[(j, a)] = statistics.stdev(r) if len(r) >= 40 else nan
        return memo[(j, a)]
    main = lambda j, a: C[j * T + a] > 0 and P[j * T + a] >= 5 and Q[j * T + a] >= 1e6
    kinds = ["results", "agreement", "deal-closed", "share-sale", "chiefs", "other-news", "passive-stake", "insider-forms"]; pset = [{t for k in kinds for t in ev.get(s, {}).get(k, [])} for s in syms]
    mine = load([FILE]); looks = 0
    for n, z in enumerate(mine):
        i, e = int(z[0]), int(z[1]); a = e - 1; c = C[i * T:(i + 1) * T]; lo = utc(days[OPEN], 0) if a >= OPEN else 0; shut, bell, end = utc(days[a], 16), utc(days[e], 9, 30), utc(days[e], 16); v = [nan] * 10; D1 = 86400
        old = lambda x, t: pick(x, max(lo, t - 200 * D1), t - 60 * D1 + .001)
        p, r, s = pick(paper[i], shut, bell), pick(words[i], shut, end), pick(sales[i], shut, bell); s0 = old(sales[i], bell)
        if s and s[1]:
            v[0] = val(s[1][4]); g = s[1][3]
            if s0 and g and None not in (g[0], g[2]) and g[0] != g[2]: v[1] = g[0] - g[2]
        if p:
            f = p[3]; u = f.get("sue_xbrl"); v[2] = nan if u is None else float((u > 0) - (u < 0)); p0 = old(paper[i], p[0])
            if p0:
                h = p0[3]; v[3] = table[i].get((p[1], p[2]), nan) - table[i].get((p0[1], p0[2]), nan); v[5] = val(h.get("accruals")) - val(f.get("accruals")); v[6] = val(f.get("debt_assets")) - val(h.get("debt_assets"))
                if f.get("shares_out") and h.get("shares_out") and f.get("shares_at") and h.get("shares_at") and p[2] > p0[2]: v[7] = f["shares_out"] / h["shares_out"] / split(i, h["shares_at"], f["shares_at"]) - 1
        if r:
            v[4] = {"RAISED": 1.0, "CUT": 0.0}.get(r[1], -1.0); r0 = old(words[i], r[0])
            if r0: v[8] = val(r[2]) - val(r0[2])
        res = [t for t in RES(ev, syms[i]) if t < e]
        over = lambda t: c[t] / c[t - 1] / (spy[t] / spy[t - 1]) - 1
        if res and res[-1] - 1 >= (OPEN if a >= OPEN else 0) and e - res[-1] <= 130: v[9] = over(res[-1])
        for k in range(10):
            if not near(z[7 + k], v[k], 1e-9): miss("value " + TEN[k], syms[i], days[e], z[7 + k], v[k])
        if not near(z[17], val(s0[1][4]) if s0 and s0[1] else nan, 1e-9): miss("past growth", syms[i], days[e])
        m = over(e)
        if not near(z[18], m, 1e-9): miss("the move", syms[i], days[e])
        w = math.log(O[i * T + e] / c[a] / (spyO[e] / spy[a])) / math.log(1 + m) if abs(m) >= .15 and O[i * T + e] > 0 else nan
        if not near(z[19], w, 1e-7): miss("its part by the open", syms[i], days[e])
        use = None
        if n % nth == 0:
            looks += 1; d, near5 = math.log(Q[i * T + a]), []; sec = B["sector"][i]
            for j in range(N) if sec and sec != "not stated" else ():
                if j == i or B["sector"][j] != sec or not main(j, a) or e in pset[j] or a in pset[j]: continue
                x = abs(math.log(Q[j * T + a]) - d) / math.log(3)
                if x > 2: continue
                y = abs(math.log(sw(j, a) or nan) - math.log(sw(i, a))) / math.log(1.5)
                if y <= 2: near5.append((x + y, syms[j], max(x, y), j))
            near5.sort(); tight = [q for q in near5 if q[2] <= 1]; use = tight if len(tight) >= 3 else near5; use = [q[3] for q in use[:5]] if len(use) >= 3 else []
        for k, h in enumerate((1, 5, 21)):
            y = e + h; s1 = l1 = nan
            if y <= LAST and not (e < SHUT <= y) and not any(e < q <= y + 1 for q in doubt[i]) and O[i * T + e + 1] > 0 and c[y] > 0:
                g = c[y] / O[i * T + e + 1] - 1; s1 = g - (spy[y] / spyO[e + 1] - 1)
                if use is not None:
                    q = [C[j * T + y] / O[j * T + e + 1] - 1 for j in use if O[j * T + e + 1] > 0 and C[j * T + y] > 0 and not any(a <= f <= y + 1 for f in doubt[j])]; l1 = g - sum(q) / len(q) if len(q) >= 3 else nan
            if not near(z[20 + 2 * k], s1, 1e-9): miss("over SPY from the next open", syms[i], days[e], h)
            if use is not None and not near(z[21 + 2 * k], l1, 1e-9): miss("over like stocks from the next open", syms[i], days[e], h, z[21 + 2 * k], l1)
    print(part, len(mine), "rows made again,", looks, "looks at like stocks; differences:", {k: (len(v), v[:2]) for k, v in bad.items()} or "none")

def RES(ev, s, memo={}):
    """results sessions as the company told them: one in 20 sessions, none where the calendar shows them out days before"""
    if s not in memo:
        e = ev.get(s, {}); cal = sorted(e.get("results-calendar", [])); hit = lambda a, b: bisect_right(cal, b) > bisect_left(cal, a); out, last = [], -10 ** 9
        for t in sorted(e.get("results", [])):
            if t - last <= 20: continue
            last = t
            if hit(t - 10, t - 2) and not hit(t - 1, t + 1): continue
            out.append(t)
        memo[s] = out
    return memo[s]

def tail2(t, df):       # two-sided t, by adding up the curve on u = 1/x
    if t == 0 or t != t: return 1.0
    k = math.exp(math.lgamma((df + 1) / 2) - math.lgamma(df / 2)) / math.sqrt(df * math.pi); n = 2000; hi = 1 / abs(t); h = hi / n
    f = lambda u: 0.0 if u == 0 else (1 + 1 / (u * u * df)) ** (-(df + 1) / 2) / (u * u)
    return min(1.0, 2 * k * h / 3 * sum((1 if j in (0, n) else 4 if j % 2 else 2) * f(j * h) for j in range(n + 1)))
def ols(M, b):         # by Gram and Schmidt's way on the normal equations: a column that adds nothing is dropped
    n = len(b); A = [list(r) + [x] for r, x in zip(M, b)]; used = []
    for c in range(n):
        if A[c][c] <= 1e-9 * max(1e-12, M[c][c]): continue
        used.append(c); p = A[c][c]; A[c] = [x / p for x in A[c]]
        for r in range(n):
            if r != c and A[r][c]: q = A[r][c]; A[r] = [x - q * y for x, y in zip(A[r], A[c])]
    return [A[c][n] if c in used else 0.0 for c in range(n)]
def logit(X, y):
    w = [0.0] * len(X[0])
    for _ in range(60):
        g = [-1e-6 * q for q in w]; H = [[1e-6 * (i == j) for j in range(len(w))] for i in range(len(w))]
        for x, t in zip(X, y):
            p = 1 / (1 + math.exp(-sum(a * b for a, b in zip(w, x)))); v = p * (1 - p)
            for i, xi in enumerate(x):
                if xi:
                    g[i] += (t - p) * xi
                    for j, xj in enumerate(x): H[i][j] += v * xi * xj
        d = ols(H, g); w = [a + b for a, b in zip(w, d)]
        if max(map(abs, d)) < 1e-10: break
    return w
prob = lambda w, x: 1 / (1 + math.exp(-sum(a * b for a, b in zip(w, x))))

def score(D, RESULT, OTH, files):
    days = json.load(open(f"{D}/board.json"))["days"]; OPEN = bisect_left(days, "2025-01-01"); R = json.load(open(RESULT)); E = load(files); others = [1.0] * int(OTH) if OTH.isdigit() else json.load(open(OTH))
    mon = [int(d[:4]) * 12 + int(d[5:7]) - 1 for d in days]; month = [mon[int(r[1])] for r in E]; late = [r[1] >= OPEN for r in E]; stock = [r[0] for r in E]; move = [r[18] for r in E]
    def s3(v, good, badly): return nan if v != v else 1 if good(v) else -1 if badly(v) else 0
    rule = [(lambda v: v >= .2, lambda v: v < 0), (lambda v: v >= .05, lambda v: v <= -.05), (lambda v: v > 0, lambda v: v < 0), (lambda v: v >= .01, lambda v: v <= -.01), (lambda v: v == 1, lambda v: v == -1), (lambda v: v >= .01, lambda v: v <= -.01), (lambda v: v <= -.02, lambda v: v >= .02), (lambda v: v <= -.01, lambda v: v >= .02), (lambda v: v >= .15, lambda v: v <= -.15), (lambda v: v >= .1, lambda v: v <= -.1)]
    F = {k: [s3(r[7 + j], *rule[j]) for r in E] for j, k in enumerate(TEN)}
    for a, b in PAIRS: F[f"{a}+{b}"] = [nan if x != x or y != y else x if x == y else 0 for x, y in zip(F[a], F[b])]
    def clipper(v): s = sorted(x for x in v if x == x); lo, hi = s[int(len(s) * .005)], s[math.ceil(len(s) * .995) - 1]; return lambda x: min(hi, max(lo, x))
    cm = clipper(move); cl = [clipper([r[21 + 2 * k] for r in E]) for k in range(3)]
    def base(ix):
        z = [(statistics.fmean(E[r][2 + k] for r in ix), statistics.pstdev([E[r][2 + k] for r in ix]) or 1) for k in range(5)]; out = []
        for r in ix: q = [max(-4, min(4, (E[r][2 + k] - z[k][0]) / z[k][1])) for k in range(5)]; g = E[r][17]; out.append(q + [x * x for x in q] + [float(g >= .2), float(g < 0), float(g != g)])
        return out
    def gap(ix, y, f):
        if len(ix) < 30: return nan, 1.0
        X = base(ix); cols = [[float(f[r] == 1) for r in ix], [y[r] for r in ix]] + [list(c) for c in zip(*X)]; g = [month[r] // 3 for r in ix]
        for c in cols:
            t = defaultdict(list)
            for v, q in zip(c, g): t[q].append(v)
            t = {q: sum(v) / len(v) for q, v in t.items()}
            for k, q in enumerate(g): c[k] -= t[q]
        dot = lambda a, b: sum(p * q for p, q in zip(a, b)); Z = cols[2:]; M = [[dot(a, b) for b in Z] for a in Z]; left = []
        for c in cols[:2]: w = ols(M, [dot(a, c) for a in Z]); left.append([v - sum(q * a[k] for q, a in zip(w, Z)) for k, v in enumerate(c)])
        ss = dot(left[0], left[0])
        if not ss > 1e-9 * len(ix): return nan, 1.0
        b = dot(*left) / ss; ps = []
        for of in (month, stock):
            t = defaultdict(float)
            for r, p, q in zip(ix, *left): t[of[r]] += p * (q - b * p)
            if len(t) < 3: return nan, 1.0
            v = sum(x * x for x in t.values()) * len(t) / (len(t) - 1); ps.append(tail2(b / (math.sqrt(v) / ss), len(t) - 1) if v > 0 else 1.0)
        return b, max(ps)
    def monthly(ix, x, lag):
        n = len(ix); m = sum(x) / n; u = defaultdict(float)
        for r, q in zip(ix, x): u[month[r]] += q - m
        v = sum(a * a + sum(2 * (1 - l / (lag + 1)) * a * u.get(k + l, 0.0) for l in range(1, lag + 1)) for k, a in list(u.items())); G = len(u)
        return (m, m / (math.sqrt(v * G / (G - 1)) / n)) if v > 0 and G > 1 else (m, nan)
    up1 = lambda t: 1.0 if t != t else math.erfc(t / math.sqrt(2)) / 2
    def after(ix, k):
        ix = [r for r in ix if E[r][21 + 2 * k] == E[r][21 + 2 * k]]; x = [cl[k](E[r][21 + 2 * k]) - E[r][26] for r in ix]
        if not ix: return 0, nan, nan, 1.0, [nan, nan]
        m, t = monthly(ix, x, 2 if k == 2 else 1); part = [[q for r, q in zip(ix, x) if late[r] == v] for v in (False, True)]
        return len(ix), 100 * statistics.fmean(cl[k](E[r][21 + 2 * k]) for r in ix), 100 * m, up1(t), [100 * sum(p) / len(p) if p else nan for p in part]
    def same(what, a, b, tol=2e-4):
        b = nan if b is None else b
        if not near(a, b, tol * max(1, abs(b))): miss(what, a, b)
    big = [abs(m) >= .15 for m in move]; rose = [100.0 * (m > 0) for m in move]; mv = [100 * cm(m) for m in move]; P = {}; cells = {}; early = {}
    if list(F) != list(R["features"]): miss("features judged")
    if len(E) != R["all"]["n"] or sum(big) != R["all"]["big"]: miss("days")
    for name_, f in F.items():
        c = R["features"][name_]; K = [r for r in range(len(E)) if f[r] in (1, -1)]; G = [r for r in K if big[r]]; cell = {}
        for what, ix, y, key in (("big", G, rose, "rose"), ("day", K, mv, "mean")):
            b, p = gap(ix, y, f); parts = [gap([r for r in ix if late[r] == v], y, f) for v in (False, True)]; P[(name_, what)] = p; cell[what] = (b, [x[0] for x in parts])
            if what == "big": early[name_] = (*parts[0], min(sum(1 for r in ix if not late[r] and f[r] == s) for s in (1, -1)))
            same(f"{name_} {what} gap", b, c[what]["gap"]); same(f"{name_} {what} p", math.log(max(p, 1e-300)), math.log(max(c[what]["p"], 1e-5)) if p >= 1e-3 else math.log(max(p, 1e-300)), 2e-2)
            for x, y2 in zip(parts, c[what]["parts"]): same(f"{name_} {what} stretch", x[0], y2)
            for s, z in ((1, "better"), (-1, "worse")): q = [y[r] for r in ix if f[r] == s]; same(f"{name_} {what} {z}", sum(q) / len(q), c[what][z][key]); same(f"{name_} {what} {z} n", len(q), c[what][z]["n"], 0)
        cell["left"] = []; K1 = [r for r in K if f[r] == 1]; hs = [k for k in range(3) if k < 2 or not ("raised" in name_ or "tone" in name_)]
        if [x["h"] for x in c["left"]] != [(1, 5, 21)[k] for k in hs]: miss("horizons read", name_)
        for k, x in zip(hs, c["left"]): z = after(K1, k); P[(name_, "left", k)] = z[3]; cell["left"].append((k, z)); [same(f"{name_} left {k} {w}", a, x[w]) for w, a in (("n", z[0]), ("overLike", z[1]), ("afterCosts", z[2]), ("p", z[3]))]
        cells[name_] = cell
    # the rule
    U = [k for k in TEN if early[k][1] <= .05 and abs(early[k][0]) >= 10 and early[k][2] >= 50]; rr = R["rule"]
    if [x["id"] for x in (rr or {"features": []})["features"]] != U: miss("the rule's features", U)
    elif rr:
        knows = [any(F[k][r] == F[k][r] for k in U) for r in range(len(E))]; row = lambda r: [1.0] + [F[k][r] if F[k][r] == F[k][r] else 0.0 for k in U]
        learn = [r for r in range(len(E)) if big[r] and knows[r] and not late[r]]; tried = [r for r in range(len(E)) if big[r] and knows[r] and late[r]]; w = logit([row(r) for r in learn], [move[r] > 0 for r in learn])
        for a, x in zip(w[1:], rr["features"]): same("weight " + x["id"], a, x["weight"])
        right = [float((prob(w, row(r)) > .5) == (move[r] > 0)) for r in tried]; ups = sum(move[r] > 0 for r in tried); sd = 2 * ups >= len(tried); com = [float((move[r] > 0) == sd) for r in tried]; both = learn + tried; X = [[1.0] + x for x in base(both)]; w0 = logit(X[:len(learn)], [move[r] > 0 for r in learn]); bs = [float((prob(w0, x) > .5) == (move[r] > 0)) for x, r in zip(X[len(learn):], tried)]
        for a, b in ((len(learn), "learnedOn"), (len(tried), "triedOn"), (100 * statistics.fmean(right), "right"), (100 * statistics.fmean(com), "commoner"), (100 * statistics.fmean(bs), "baseAndPastGrowth")): same("rule " + b, a, rr[b])
        m, t = monthly(tried, [a - b for a, b in zip(right, com)], 0); P[("rule",)] = up1(t); same("rule p", up1(t), rr["overCommoner"]["p"]); al = [r for r in range(len(E)) if knows[r]]; er = sorted((prob(w, row(r)) for r in al if not late[r]), reverse=True); cut = er[math.ceil(len(er) * .2) - 1]; best = [r for r in al if late[r] and prob(w, row(r)) >= cut - 1e-12]
        same("best fifth", len(best), rr["bestFifth"]["days"], 0)
        for k in (0, 1): z = after(best, k); P[("best", k)] = z[3]; same(f"best fifth left {k}", z[2], rr["bestFifth"]["left"][k]["afterCosts"])
    flat = sorted([(p, k) for k, p in P.items()] + [(p, ()) for p in others], key=lambda z: z[0]); low = 1.0; adj = {}
    for k in range(len(flat) - 1, -1, -1): low = min(low, flat[k][0] * len(flat) / (k + 1)); adj[flat[k][1]] = low
    if len(P) != R["family"]["own"]: miss("tries counted", len(P), R["family"]["own"])
    def way(g, parts, q, line, each): return 0 if q > .05 else 1 if g >= line and min(parts) >= each else -1 if g <= -line and max(parts) <= -each else 0
    for n, z in cells.items():
        c = R["features"][n]; few = lambda k, m: min(c[k]["better"]["n"], c[k]["worse"]["n"]) < m
        a = "too few to tell" if few("big", 100) else {1: "tells them apart", -1: "tells them apart, the other way round", 0: "does not tell them apart clearly"}[way(*z["big"], adj[(n, "big")], 10, 5)]
        d = "too few to tell" if few("day", 300) else {1: "moves the average", -1: "moves the average the other way", 0: "does not move it clearly"}[way(*z["day"], adj[(n, "day")], 1, .5)]
        if a != c["big"]["word"] or d != c["day"]["word"]: miss("word", n, a, d, c["big"]["word"], c["day"]["word"])
        for (k, x), y in zip(z["left"], c["left"]):
            q = adj[(n, "left", k)]; same(f"{n} left q", q, y["q"], 1e-3); l = "too few to tell" if x[0] < 300 else "something was left" if q <= .05 and x[2] > 0 and min(x[4]) > 0 else "nothing left that pays"
            if l != y["word"]: miss("word", n, k, l, y["word"])
    print(len(P), "tries made again; differences:", {k: (len(v), v[:3]) for k, v in bad.items()} or "none")

if sys.argv[1] == "rows": rows(sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6], int(sys.argv[7]))
else: score(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:])
