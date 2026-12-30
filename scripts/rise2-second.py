#!/usr/bin/env python3
"""rise2: version 3 of the list of big rises worked out a second time, by code that shares nothing with src/lib/rise.

Written from the register entries 2026-12-30-rise2-big-rises-list-v2 and -v3. Its trading days come from the stored rows
themselves (a weekday on which over 5% of the listings have a close), not from a holiday rule. Prints every difference.

  python3 -I scripts/rise2-second.py <closes dir> <yahoo cache dir> <list dir> <repo dir>
"""
import bisect, datetime, glob, gzip, json, os, re, sys
from array import array
from collections import Counter, defaultdict

parts, cache, lists, repo = sys.argv[1:5]
W = [1, 21, 63, 252, 756]
LINE = {1: .15, 21: .40, 63: .75, 252: 1.5, 756: 3.0}
HB = ("2023-01-01", "2024-12-31")
EPOCH = datetime.date(1970, 1, 1)
iso = lambda n: (EPOCH + datetime.timedelta(days=n)).isoformat()
num = lambda s: (datetime.date.fromisoformat(s) - EPOCH).days
def med(a):
    a = sorted(a); n = len(a); return a[n // 2] if n % 2 else (a[n // 2 - 1] + a[n // 2]) / 2

known = set()
for f in ("universe-data", "cheap-universe-data"):
    known |= {m.upper().replace("-", ".").replace("/", ".") for m in re.findall(r'\{"s":"([^"]+)"', open(f"{repo}/src/lib/{f}.ts").read().split('"markets":')[-1].split('"pruned":')[0])}
files = sorted(glob.glob(f"{parts}/c5-*.json.gz"))
def stocks_in():
    seen = set()
    for p in files:
        for x in json.load(gzip.open(p))["symbols"]:
            if x["s"] != "SPY" and (x.get("foreign") or x["src"] != "ms" or x["s"] not in known): continue
            if x["s"] in seen: continue
            seen.add(x["s"]); yield x

# the trading days, from the rows
rows, n, spy = Counter(), 0, None
for x in stocks_in():
    if x["s"] == "SPY": spy = dict(zip(x["d"], x["c"])); continue
    n += 1; rows.update(x["d"])
alive = max(rows.values())
full = [d for d in sorted(rows) if (EPOCH + datetime.timedelta(days=d)).weekday() < 5 and rows[d] > .05 * alive]
# rows of a holiday would be a weekday with few rows: none is above the line except these, which the exchange was shut on
fpos = {d: i for i, d in enumerate(full)}
lo, hi = fpos[num("2011-12-27")], fpos[num("2026-12-24")]
cal = full[lo:hi + 1]; T = len(cal); pos = {d: i for i, d in enumerate(cal)}; date = [iso(d) for d in cal]
print(f"{n} stocks, {T} trading days {date[0]} to {date[-1]}", flush=True)
cut_off = num("2026-12-01")

def yahoo(s):
    q = s.replace(".", "-"); first, best = None, {}
    for kind in ("entry-oc", "levels", "cheap-stocks", "entry-spread"):
        p = f"{cache}/{kind}-yahoo-{q}.json"
        if not os.path.exists(p): continue
        try: r = json.load(open(p))["chart"]["result"][0]
        except Exception: continue
        if not r or r["meta"]["symbol"].upper() != q: continue
        off = r["meta"].get("gmtoffset") or 0
        if first is None and r["meta"].get("firstTradeDate") is not None: first = (r["meta"]["firstTradeDate"] + off) // 86400
        ts = r.get("timestamp") or []
        if len(ts) > len(best):
            cl = r["indicators"]["quote"][0].get("close") or []
            best = {(t + off) // 86400: c for t, c in zip(ts, cl) if c and c > 0 and (t + off) // 86400 <= cut_off}
    return first, best
ysp = yahoo("SPY")[1]
sc = []
for i, d in enumerate(cal):
    if d in spy: sc.append(spy[d]); continue
    near = [e for e in reversed(cal[:i]) if e in spy][:5] + [e for e in cal[i + 1:] if e in spy][:5]
    ok = d in ysp and len(near) == 10 and all(e in ysp and abs(spy[e] / ysp[e] - 1) <= .001 for e in near)
    sc.append(ysp[d] if ok else None); print("SPY", iso(d), "second source" if ok else "none")

def same(a0, a1, b0, b1): return abs(a1 / a0 - b1 / b0) <= max(.005, .015 / min(a0, b0))
class S: __slots__ = ("s", "h", "c", "t", "n", "u", "bad")
stocks, shared = [], Counter()
def base(x):
    """own rows on trading days: position on the full calendar, close, dollars, price then"""
    P, C, V, Q = [], [], [], []
    sf = x["sf"] or [1] * len(x["d"]); one = list(sf); last = None
    where = lambda d: bisect.bisect_right(full, d) - 1
    for i, d in enumerate(x["d"]):
        if not sf[i] or sf[i] <= 0 or sf[i] == 1: continue
        if last is not None and abs(sf[i] / sf[last] - 1) <= .01 and where(d) - where(x["d"][last]) <= 25: one[last] = 1
        last = i
    f, later = 1.0, [1.0] * len(sf)
    for i in range(len(sf) - 1, -1, -1):
        later[i] = f
        if one[i] and one[i] > 0 and one[i] != 1: f *= one[i]
    for i, d in enumerate(x["d"]):
        if d not in fpos: continue
        v = x["v"][i] if x["v"] else None
        P.append(fpos[d]); C.append(x["c"][i]); V.append(x["c"][i] * v if v and v > 0 else 0); Q.append(float(f"{x['c'][i] * later[i]:.7g}"))
    sp = [(where(d), max(F, 1 / F)) for d, F in zip(x["d"], sf) if F and F > 0 and max(F, 1 / F) >= 1.1]
    return P, C, V, Q, sp
for x in stocks_in():
    if x["s"] == "SPY": continue
    P = [fpos[d] for d in x["d"] if d in fpos]
    for a, b in zip(P, P[1:]):
        if b - a - 1 >= 10: shared[a, b] += 1
ncut = Counter()
for x in stocks_in():
    if x["s"] == "SPY": continue
    P, C, V, Q, sp = base(x); first, y = yahoo(x["s"]); Y = [y.get(full[p]) for p in P]
    # days with another price and other moves
    off = [i for i in range(len(P)) if Y[i] and abs(C[i] / Y[i] - 1) > .1]
    mv = [same(C[i - 1], C[i], Y[i - 1], Y[i]) for i in off if i and Y[i - 1] and P[i] - P[i - 1] == 1]
    other = off if len(off) >= 10 and mv and sum(mv) / len(mv) < .5 else []
    if other and sum(1 for i in range(other[0]) if Y[i]) >= 20:
        drop = set(other); keep = [i for i in range(len(P)) if i not in drop]
        P, C, V, Q, Y = ([a[i] for i in keep] for a in (P, C, V, Q, Y)); other = []; ncut["wrong in between"] += 1
    def word(end):
        r = []
        for i in range(end - 1, 0, -1):
            if len(r) == 60: break
            if P[i] - P[i - 1] == 1 and Y[i] and Y[i - 1]: r.append(same(C[i - 1], C[i], Y[i - 1], Y[i]))
        return None if len(r) < 20 else "same" if sum(r) / len(r) >= .8 else "other" if sum(r) / len(r) < .5 else None
    cuts, used = {}, None
    if first is not None and P and bisect.bisect_right(full, first) - 1 - P[0] > 5:
        k = next((i for i in range(len(P)) if full[P[i]] >= first), None)
        if k:
            used = k; w = word(k); st = C[k] / C[k - 1]
            if w != "same": cuts[k] = "earlier" if P[k] - P[k - 1] - 1 >= 60 or w == "other" or max(st, 1 / st) >= 1.25 else "not settled"
    for i in range(1, len(P)):
        if P[i] - P[i - 1] - 1 >= 60 and i != used and shared[P[i - 1], P[i]] < 10:
            w = word(i)
            if w != "same": cuts[i] = "earlier" if w == "other" else "not settled"
    if other and other[-1] + 1 < len(P) and not any(k > other[-1] for k in cuts): cuts[other[-1] + 1] = "earlier"
    ncut.update(cuts.values())
    end, who = len(P), "today"
    for b in sorted(cuts, reverse=True) + [0]:
        o = S(); o.s, o.h = x["s"], who
        o.c = array('d', bytes(8 * T)); o.t = array('d', bytes(8 * T)); dv = [0.0] * T
        for i in range(b, end):
            k = P[i] - lo
            if 0 <= k < T: o.c[k], o.t[k], dv[k] = C[i], Q[i], V[i]
        o.n = array('i', bytes(4 * (T + 1)))
        for k in range(T): o.n[k + 1] = o.n[k] + (o.c[k] > 0)
        o.u = array('d', bytes(8 * T))
        for k in range(14, T):
            a = [z for z in dv[max(0, k - 19):k + 1] if z > 0]
            if len(a) >= 15: o.u[k] = med(a)
        o.bad = []
        for q in range(b + 1, end):
            g = P[q] - P[q - 1] - 1; r = C[q] / C[q - 1]; R = max(r, 1 / r); m = P[q] - lo
            if g >= 10: o.bad.append((m, "hole"))
            if R >= 1.1 * .95 and any(abs(k - P[q]) <= 2 and abs(R / F - 1) <= .05 for k, F in sp): o.bad.append((m, "split-size step"))
            if R >= 1.6:
                # the days before are looked at over the whole history, as the first reader does before it is cut
                u = [z for z in V[max(0, q - 20):q] if z > 0]
                if not V[q] or not u or V[q] < 2 * med(u): o.bad.append((m, "step without trading"))
        stocks.append(o)
        if b in cuts: end, who = b, "earlier" if who == "earlier" else cuts[b]
print(dict(ncut), len(stocks), "stretches", flush=True)

def valid(o, a, t, w): return o.c[a] > 0 and o.c[t] > 0 and (w == 1 or o.n[t] - o.n[a + 1] >= .9 * (w - 1))
def main_at(o, a): return o.t[a] >= 5 and o.u[a] >= 1e6
def band(p, m): return sum(p >= x for x in ((10, 20, 50) if m else (1, 5)))
mine = {True: {}, False: {}}; cnt = {True: defaultdict(Counter), False: defaultdict(Counter)}
for w in W:
    hot = defaultdict(list)
    for o in stocks:
        c = o.c
        for t in range(w, T):
            if c[t] > 0 and c[t - w] > 0 and sc[t] and sc[t - w] and (c[t] / c[t - w]) / (sc[t] / sc[t - w]) - 1 >= LINE[w] and valid(o, t - w, t, w): hot[t].append(o)
    nxt = {}
    for t in sorted(hot):
        a = t - w
        for m in (True, False):
            wait = [o for o in hot[t] if main_at(o, a) == m and t >= nxt.get((id(o), m), 0)]
            if not wait: continue
            touch = date[a] <= HB[1] and date[t] >= HB[0]
            pool = [o for o in stocks if valid(o, a, t, w) and main_at(o, a) == m]
            us = sorted(o.u[a] for o in pool); l3, h3 = us[len(us) // 3], us[2 * len(us) // 3]
            th = lambda o: 0 if o.u[a] < l3 else 1 if o.u[a] < h3 else 2
            groups = defaultdict(list)
            for o in pool: g = o.c[t] / o.c[a]; k = th(o); groups[k, band(o.t[a], m)].append((g, id(o))); groups[k].append((g, id(o)))
            for z in groups.values(): z.sort()
            for o in wait:
                g = o.c[t] / o.c[a]; k = th(o); p = groups[k, band(o.t[a], m)]
                if len(p) < 21: p = groups[k]
                if len(p) < 21: nxt[id(o), m] = t + w; continue
                i = bisect.bisect_left(p, (g, id(o))); c = len(p) - 1; at = lambda j: p[j + (j >= i)][0]
                md = at(c // 2) if c % 2 else (at(c // 2 - 1) + at(c // 2)) / 2
                if g / md - 1 < LINE[w]: continue
                nxt[id(o), m] = t + w
                why = next((kd for k2, kd in o.bad if a - 2 <= k2 <= t + 2), None)
                if touch:
                    if not why: cnt[m][w]["held back"] += 1
                elif why: cnt[m][w]["suspect"] += 1
                else: mine[m][o.s, w, date[a], date[t]] = (g - 1, g / md - 1, o.h)
    print(w, {("main" if m else "small"): dict(cnt[m][w]) for m in (True, False)}, flush=True)
# the second source, ticker by ticker, today's company only
for m, name in ((True, "main"), (False, "small")):
    by = defaultdict(list)
    for k, v in mine[m].items():
        if v[2] == "today": by[k[0]].append(k)
    gone = 0
    for s, ks in by.items():
        y = yahoo(s)[1]
        for k in ks:
            a, b = y.get(num(k[2])), y.get(num(k[3]))
            if a and b and abs((1 + mine[m][k][0]) / (b / a) - 1) > .05: del mine[m][k]; gone += 1
    first = {}
    for h, f in (("today", name), ("earlier", f"{name}-earlier"), ("not settled", f"{name}-not-settled")):
        for r in map(json.loads, open(f"{lists}/{f}.jsonl")): first[r["s"], r["w"], r["from"], r["to"]] = (r["gain"], r["overMatched"], h)
    a, b = set(first), set(mine[m])
    off = [k for k in a & b if first[k][2] != mine[m][k][2] or any(abs(x - y) > 1e-9 * max(1, abs(x)) for x, y in zip(first[k][:2], mine[m][k][:2]))]
    print(f"{name}: second source out {gone}; first {len(a)}, second {len(b)}, only first {len(a - b)}, only second {len(b - a)}, same rise other figures {len(off)}")
    for k in sorted(a ^ b)[:14] + off[:6]: print("  ", k, first.get(k), mine[m].get(k))
