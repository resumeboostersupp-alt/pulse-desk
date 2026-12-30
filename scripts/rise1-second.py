#!/usr/bin/env python3
"""rise1: the big-rises list worked out a second time, by code that shares nothing with src/lib/rise/rises.ts or bars.ts.

Written from the register entry 2026-12-30-rise1-big-rises-list alone: stock by stock, looking for the days whose gain
over SPY reaches the line first, and working out the like stocks only for those. Reads the kept parts and the site's two
stock lists; prints counts and every difference from the first list.

  python3 -I scripts/rise1-second.py <closes dir> <list dir> <repo dir>
"""
import bisect, datetime, glob, gzip, json, re, sys
from array import array
from collections import Counter, defaultdict

parts, lists, repo = sys.argv[1:4]
W = [1, 21, 63, 252, 756]
LINE = {1: .15, 21: .40, 63: .75, 252: 1.5, 756: 3.0}
HB = ("2023-01-01", "2024-12-31")
EPOCH = datetime.date(1970, 1, 1)
iso = lambda n: (EPOCH + datetime.timedelta(days=n)).isoformat()

known = set()
for f in ("universe-data", "cheap-universe-data"):
    known |= {m.upper().replace("-", ".").replace("/", ".") for m in re.findall(r'\{"s":"([^"]+)"', open(f"{repo}/src/lib/{f}.ts").read().split('"markets":')[-1].split('"pruned":')[0])}

files = sorted(glob.glob(f"{parts}/c5-*.json.gz"))
def symbols(p): return json.load(gzip.open(p))["symbols"]
# SPY first, for the calendar; then the stocks part by part, so the raw rows are never all in memory
spy = next(x for p in files if b'"s":"SPY"' in gzip.open(p).read() for x in symbols(p) if x["s"] == "SPY")
SHUT = {"2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09",
        # holidays on which the store has a stray SPY row all the same
        "2023-11-23", "2024-03-29", "2026-12-25"}
cal = [n for n in spy["d"] if iso(n) not in SHUT]
pos = {n: i for i, n in enumerate(cal)}
date = [iso(n) for n in cal]
sc = [c for n, c in zip(spy["d"], spy["c"]) if n in pos]
T = len(cal)
# SPY's own rows lack these five sessions, on which stocks do have bars. Windows run on SPY's rows; holes and the
# distance to a split are measured in real sessions, so they need the full calendar.
full = sorted(cal + [(datetime.date.fromisoformat(d) - EPOCH).days for d in ("2026-04-07", "2026-04-08", "2026-06-09", "2026-06-10", "2026-06-15")])
fpos = {n: i for i, n in enumerate(full)}
F_OF = [fpos[n] for n in cal]

def med(a):
    a = sorted(a); n = len(a); return a[n // 2] if n % 2 else (a[n // 2 - 1] + a[n // 2]) / 2

class S: __slots__ = ("s", "c", "t", "n", "u", "bad")
def build(x):
    o = S(); o.s = x["s"]
    f = 1.0; later = [1.0] * len(x["d"])
    for i in range(len(x["d"]) - 1, -1, -1):
        later[i] = f
        if x["sf"][i] and x["sf"][i] != 1: f *= x["sf"][i]
    o.c = array('d', bytes(8 * T)); o.t = array('d', bytes(8 * T)); dv = [0.0] * T
    kept, kc, kv = [], [], []                   # the stock's own days on the full calendar, for the doubts
    for i, n in enumerate(x["d"]):
        v = x["v"][i] if x["v"] else None
        if n in fpos: kept.append(fpos[n]); kc.append(x["c"][i]); kv.append(x["c"][i] * v if v and v > 0 else 0)
        k = pos.get(n)
        if k is None: continue
        o.c[k] = x["c"][i]; o.t[k] = float(f"{x['c'][i] * later[i]:.7g}")
        if v and v > 0: dv[k] = x["c"][i] * v
    o.n = array('i', bytes(4 * (T + 1)))
    for k in range(T): o.n[k + 1] = o.n[k] + (o.c[k] > 0)
    o.u = array('d', bytes(8 * T))
    for k in range(14, T):
        a = [z for z in dv[max(0, k - 19):k + 1] if z > 0]
        if len(a) >= 15: o.u[k] = med(a)
    sp = []
    for i, n in enumerate(x["d"]):
        F = x["sf"][i]
        if F and F > 0 and max(F, 1 / F) >= 1.1:
            sp.append((bisect.bisect_right(full, n) - 1, max(F, 1 / F)))
    o.bad = []                                  # (session, kind)
    for q in range(1, len(kept)):
        a, b = kept[q - 1], kept[q]
        if b - a - 1 >= 10: o.bad.append((b, "hole"))
        r = kc[q] / kc[q - 1]; R = max(r, 1 / r)
        if R >= 1.1 * .95 and any(abs(k - b) <= 2 and abs(R / F - 1) <= .05 for k, F in sp): o.bad.append((b, "split-size step"))
        if R >= 1.6:
            u = [z for z in kv[max(0, q - 20):q] if z > 0]
            if not kv[q] or not u or kv[q] < 2 * med(u): o.bad.append((b, "step without trading"))
    return o
stocks, seen = [], set()
for p in files:
    for x in symbols(p):
        if x["s"] == "SPY" or x.get("foreign") or x["src"] != "ms" or x["s"] not in known or x["s"] in seen: continue
        seen.add(x["s"]); stocks.append(build(x))
stocks.sort(key=lambda o: o.s)
print(f"{len(stocks)} stocks, {T} sessions {date[0]} to {date[-1]}", flush=True)

def valid(o, a, t, w): return o.c[a] > 0 and o.c[t] > 0 and (w == 1 or o.n[t] - o.n[a + 1] >= .9 * (w - 1))
def main_at(o, a): return o.t[a] >= 5 and o.u[a] >= 1e6
def band(p, m): return sum(p >= x for x in ((10, 20, 50) if m else (1, 5)))

mine = {True: {}, False: {}}
cnt = {True: defaultdict(Counter), False: defaultdict(Counter)}
for w in W:
    hot = defaultdict(list)
    for o in stocks:
        for t in range(w, T):
            if o.c[t - w] > 0 and o.c[t] > 0 and (o.c[t] / o.c[t - w]) / (sc[t] / sc[t - w]) - 1 >= LINE[w] and valid(o, t - w, t, w): hot[t].append(o)
    nxt, nxs = {}, {}
    for t in sorted(hot):
        a = t - w; spg = sc[t] / sc[a]
        for m in (True, False):
            hs = [o for o in hot[t] if main_at(o, a) == m]
            if not hs: continue
            wait = [o for o in hs if t >= nxt.get((o.s, m), 0)]
            touch = date[a] <= HB[1] and date[t] >= HB[0]
            for o in hs:
                if t >= nxs.get((o.s, m), 0):
                    nxs[o.s, m] = t + w
                    if not touch: cnt[m][w]["over SPY"] += 1
            if not wait: continue
            pool = [o for o in stocks if main_at(o, a) == m and valid(o, a, t, w)]
            us = sorted(o.u[a] for o in pool); lo, hi = us[len(us) // 3], us[2 * len(us) // 3]
            th = lambda o: 0 if o.u[a] < lo else 1 if o.u[a] < hi else 2
            groups = defaultdict(list)
            for o in pool:
                g = o.c[t] / o.c[a]; k = th(o)
                groups[k, band(o.t[a], m)].append((g, o.s)); groups[k].append((g, o.s))
            for z in groups.values(): z.sort()
            for o in wait:
                g = o.c[t] / o.c[a]; k = th(o)
                p = groups[k, band(o.t[a], m)]
                if len(p) - 1 < 20: p = groups[k]
                if len(p) - 1 < 20:
                    nxt[o.s, m] = t + w
                    if not touch: cnt[m][w]["no match"] += 1
                    continue
                i = bisect.bisect_left(p, (g, o.s)); n = len(p) - 1     # the middle of p without its own row
                at = lambda j: p[j + (j >= i)][0]
                md = at(n // 2) if n % 2 else (at(n // 2 - 1) + at(n // 2)) / 2
                if g / md - 1 < LINE[w]: continue
                nxt[o.s, m] = t + w
                why = next((kd for k2, kd in o.bad if F_OF[a] - 2 <= k2 <= F_OF[t] + 2), None)
                if touch:
                    if not why: cnt[m][w]["held back"] += 1
                elif why: cnt[m][w]["suspect"] += 1
                else:
                    cnt[m][w]["rises"] += 1; mine[m][o.s, w, date[a], date[t]] = (g - 1, g / md - 1)
    print(w, {("main" if m else "small"): dict(cnt[m][w]) for m in (True, False)}, flush=True)

for m, name in ((True, "main"), (False, "small")):
    first = {(r["s"], r["w"], r["from"], r["to"]): (r["gain"], r["overMatched"]) for r in map(json.loads, open(f"{lists}/{name}.jsonl"))}
    a, b = set(first), set(mine[m])
    off = [k for k in a & b if any(abs(x - y) > 1e-9 * max(1, abs(x)) for x, y in zip(first[k], mine[m][k]))]
    print(f"{name}: first {len(a)}, second {len(b)}, only first {len(a - b)}, only second {len(b - a)}, same rise other figures {len(off)}")
    for k in sorted(a ^ b)[:12] + off[:5]: print("  ", k, first.get(k), mine[m].get(k))
