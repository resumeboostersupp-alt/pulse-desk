#!/usr/bin/env python3
"""rise3 item b worked out a second time, by code that shares nothing with src/lib/rise: the merged results days, the
like stocks, every outcome and the t of every judged cell. Written from the register entries. Prints the differences.

  python3 -I scripts/rise3-second.py <list dir> <round3-results.json>      about two minutes, three processes
  python3 -I scripts/rise3-second.py <list dir> <round4-results.json> <part.json>      rise4: one kind of news, both horizons, against its part
"""
import bisect, json, math, sys
from array import array
from collections import defaultdict
from multiprocessing import get_context

D, RES = sys.argv[1], sys.argv[2]
B = json.load(open(f"{D}/board.json")); days, syms, sector, spy = B["days"], B["syms"], B["sector"], B["spy"]
T, N = len(days), len(syms)
OJ = json.load(open(f"{D}/opens.json")); spyo, doubts = OJ["spy"], OJ["doubts"]
EV = json.load(open(f"{D}/events.json"))["events"]
def load(i):
    """closes, prices then, dollars, opens of stock i"""
    def rd(path, code, off, n):
        a = array(code); f = open(path, "rb"); f.seek(off); a.frombytes(f.read(n * a.itemsize)); f.close(); return a
    b = f"{D}/board.bin"
    return rd(b, "d", i * T * 8, T), rd(b, "f", N * T * 8 + i * T * 4, T), rd(b, "f", N * T * 12 + i * T * 4, T), rd(f"{D}/opens.bin", "d", i * T * 8, T)

def merged(s):
    k = EV.get(s, {}); cal, fil = k.get("results-calendar", []), k.get("results", [])
    taken, z = set(), []
    for d in cal:
        c = sorted((abs(e - d), e) for e in fil if abs(e - d) <= 10)
        if not c: z.append((d - 1, d + 1, "?")); continue
        e = c[0][1]; taken.add(e)
        z.append((d, d + 1, "night") if e == d + 1 else (e - 1, e + 1, "day" if e == d else "?"))
    z += [(e - 1, e + 1, "?") for e in fil if e not in taken]
    keep = []
    for x in sorted(z, key=lambda q: (q[0], q[1])):
        if x[0] >= 0 and (not keep or x[0] - keep[-1][0] > 20): keep.append(x)
    return keep

def shut(a, t): return days[a] <= "2024-12-31" and days[t] >= "2023-01-01"
def cost(p, dv): return max(.005, .01 if p < 5 else 0, .01 if not dv >= 5e6 else .0075 if dv < 2e7 else 0)

# what a study counts as events, which sessions bar a like stock, and its horizons; rise4 puts its own in
events_of = lambda i: merged(syms[i])
barred = lambda i, x: [z[0] + 1 for z in x]
HS = (1, 5, 21, 63)

def work(ids):
    """one sector: its stocks' events with like stocks and outcomes"""
    P = {i: load(i) for i in ids}; res = {i: events_of(i) for i in ids}; first = {i: barred(i, res[i]) for i in ids}
    bad = {i: sorted(bisect.bisect_left(days, z["day"]) for z in doubts.get(syms[i], [])) for i in ids}
    memo = {}
    def swing(i, a):
        v = memo.get((i, a))
        if v is None:
            c = P[i][0]; r = [math.log(c[t] / c[t - 1]) for t in range(max(1, a - 59), a + 1) if c[t] > 0 and c[t - 1] > 0]
            v = math.nan
            if len(r) >= 40:
                m = math.fsum(r) / len(r); q = math.fsum((x - m) ** 2 for x in r) / (len(r) - 1); v = .5 * math.log(q) if q > 0 else -math.inf
            memo[(i, a)] = v
        return v
    def trades(i, a): c, p, d, _ = P[i]; return c[a] > 0 and p[a] >= 5 and d[a] >= 1e6
    def doubt(i, a, t): k = bisect.bisect_left(bad[i], a - 2); return k < len(bad[i]) and bad[i][k] <= t + 2
    byday = defaultdict(list)
    for i in ids:
        for x in res[i]: byday[x[0]].append((i, x))
    out = []
    for a in sorted(byday):
        memo.clear(); can = [j for j in ids if trades(j, a)]
        for i, (_, e, when) in byday[a]:
            if e >= T or shut(a, e) or not trades(i, a): continue
            like = None; v = swing(i, a)
            if sector[i] and sector[i] != "not stated" and math.isfinite(v):
                ld = math.log(P[i][2][a]); near = []
                for j in can:
                    if j == i: continue
                    x = abs(math.log(P[j][2][a]) - ld) / math.log(3)
                    if x > 2: continue
                    k = bisect.bisect_left(first[j], a + 1 - 20)
                    if k < len(first[j]) and first[j][k] <= a + 21: continue
                    y = abs(swing(j, a) - v) / math.log(1.5)
                    if y <= 2: near.append((x + y, syms[j], j, max(x, y)))
                near.sort(); tight = [z for z in near if z[3] <= 1]; use = tight if len(tight) >= 3 else near
                if len(use) >= 3: like = [z[2] for z in use[:5]]
            c, p, d, o = P[i]
            if not (o[e] > 0 and spyo[e] and spy[a]): out.append((i, a, e, when, like and [syms[j] for j in like], None, {})); continue
            q = a - 63; prior = (c[a] / c[q]) / (spy[a] / spy[q]) - 1 if q >= 0 and c[q] > 0 and spy[q] else None
            facts = ((o[e] / c[a]) / (spyo[e] / spy[a]) - 1, prior, p[a], d[a]); got = {}
            for h in HS:
                t = e + h - 1
                if t >= T or days[t] > "2026-12-14" or shut(a, t) or not c[t] > 0 or not spy[t] or doubt(i, a, t): continue
                g = [P[j][0][t] / P[j][3][e] - 1 for j in like or [] if P[j][0][t] > 0 and P[j][3][e] > 0 and not doubt(j, a, t)]
                got[h] = (c[t] / o[e] - 1, spy[t] / spyo[e] - 1, math.fsum(g) / len(g) if len(g) >= 3 else None)
            out.append((i, a, e, when, like and [syms[j] for j in like], facts, got))
    return out

G = {"all": lambda m, r, p, d: True, "down10": lambda m, r, p, d: m <= -.1, "down3": lambda m, r, p, d: -.1 < m <= -.03, "flat": lambda m, r, p, d: -.03 < m < .03, "up3": lambda m, r, p, d: .03 <= m < .1, "up10": lambda m, r, p, d: m >= .1,
     "small": lambda m, r, p, d: d < 1e7, "middle": lambda m, r, p, d: 1e7 <= d < 1e8, "large": lambda m, r, p, d: d >= 1e8, "under10": lambda m, r, p, d: p < 10, "over10": lambda m, r, p, d: p >= 10,
     "ranUp": lambda m, r, p, d: r is not None and r >= .2, "ranFlat": lambda m, r, p, d: r is not None and -.2 < r < .2, "ranDown": lambda m, r, p, d: r is not None and r <= -.2}
def tstat(x, mo, lag):
    n = len(x); m = math.fsum(x) / n; s = defaultdict(float)
    for v, k in zip(x, mo): s[k] += v - m
    q = math.fsum(v * v for v in s.values()) + 2 * math.fsum((1 - l / (lag + 1)) * v * s[k + l] for l in range(1, lag + 1) for k, v in list(s.items()) if k + l in s)
    return m, m / (math.sqrt(q * len(s) / (len(s) - 1)) / n)

def kinds(part):
    """rise4: one kind of company news, its windows, like stocks, outcomes and every judged cell"""
    global events_of, barred, HS
    J = json.load(open(part)); R = json.load(open(RES)); kind = J["kind"]; since = json.load(open(f"{D}/events.json"))["filings"]; y19 = next(t for t, d in enumerate(days) if d >= "2019-01-01"); worst = 0; cells = 0
    parts = {"alone": lambda w, m, d: not w, "results": lambda w, m, d: w, "up": lambda w, m, d: not w and m >= .03, "flat": lambda w, m, d: not w and -.03 < m < .03, "down": lambda w, m, d: not w and m <= -.03, "small": lambda w, m, d: not w and d < 1e7, "large": lambda w, m, d: not w and d >= 1e7}
    by = defaultdict(list)
    for i, s in enumerate(sector): by[s or "none"].append(i)
    for h in (21, 63):
        def pick(i):
            k = EV.get(syms[i], {}); rep = set(k.get("results", [])) | set(k.get("results-calendar", [])); out = []; free = 1
            for e in sorted(k.get(kind, [])):
                if e < max(free, y19): continue
                free = e + h
                if e + h < T and not shut(e - 1, e + h): out.append((e - 1, e + 1, bool({e - 1, e, e + 1} & rep)))
            return out
        events_of, HS = pick, (h,)
        barred = lambda i, _: list(range(since.get(syms[i], T))) + [e for e in sorted(EV.get(syms[i], {}).get(kind, [])) if e >= since.get(syms[i], T)]
        with get_context("fork").Pool(3) as pool: ev = [x for z in pool.imap_unordered(work, sorted(by.values(), key=len, reverse=True)) for x in z]
        theirs = {(q["s"], q["e"]): q for q in J["h"][str(h)]["rows"] if q["o"]}; diff = defaultdict(int); rows = []
        for i, a, e, w, like, f, got in ev:
            if h not in got: continue
            q = theirs.pop((syms[i], a + 1), None); r, sp, l = got[h]
            if q is None: diff["only here"] += 1; continue
            diff["same event"] += 1
            if like != (q["ids"] or None): diff["other like stocks"] += 1
            if w != q["withResults"] or max(abs(r - q["r"]), abs(sp - q["spy"]), abs(f[0] - q["move"])) > 1e-9 or (l is None) != (q["like"] is None) or (l is not None and abs(l - q["like"]) > 1e-9): diff["another figure"] += 1
            if l is not None: rows.append((w, f, r - l, int(days[e][:4]) * 12 + int(days[e][5:7])))
        diff["only there"] = len(theirs); print(kind, h, dict(diff))
        s = sorted(z[2] for z in rows); lo, hi = s[math.floor(len(s) * .005)], s[math.ceil(len(s) * .995) - 1]; lag = 2 if h == 21 else 4
        for name, inn in parts.items():
            k = [z for z in rows if inn(z[0], z[1][0], z[1][3])]; v = [min(hi, max(lo, z[2])) for z in k]; mo = [z[3] for z in k]
            m, t = tstat(v, mo, lag); _, tb = tstat([x - cost(z[1][2], z[1][3]) for x, z in zip(v, k)], mo, lag); c = next(q for q in R["cells"] if (q["kind"], q["group"], q["h"]) == (kind, name, h))
            off = max(abs(m - c["overLike"]), abs(t - c["tAvoid"]), abs(tb - c["tBuy"])); worst = max(worst, off); cells += 1
            if len(k) != c["n"] or off > 1e-6: print("DIFFERS", name, h, len(k), c["n"], m, c["overLike"], t, c["tAvoid"])
    print(kind, "judged cells compared:", cells, "largest difference", worst)

if __name__ == "__main__" and len(sys.argv) > 3: kinds(sys.argv[3])
elif __name__ == "__main__":
    by = defaultdict(list)
    for i, s in enumerate(sector): by[s or "none"].append(i)
    with get_context("fork").Pool(3) as pool: ev = [x for z in pool.imap_unordered(work, sorted(by.values(), key=len, reverse=True)) for x in z]
    theirs = {(r["s"], r["base"]): r for r in map(json.loads, open(f"{D}/after-results.jsonl"))}
    W = {"night": "after the close", "day": "before or during the day", "?": "not known"}
    diff = defaultdict(int)
    for i, a, e, when, like, f, _ in ev:
        r = theirs.pop((syms[i], days[a]), None)
        if r is None: diff["only here"] += 1; continue
        diff["same event"] += 1
        if r["entry"] != days[e] or r["when"] != W[when]: diff["another entry"] += 1
        if (r["like"] or None) != like: diff["other like stocks"] += 1
        if (f is None) != ("move" not in r) or (f and abs(f[0] - r["move"]) > 1e-9): diff["another move"] += 1
    diff["only there"] = len(theirs); print(dict(diff))
    R = json.load(open(RES)); worst = 0
    for h in (21, 63):
        rows = [(f, g[h], days[e]) for _, _, e, _, _, f, g in ev if f and h in g and g[h][2] is not None]
        x = [g[0] - g[2] for _, g, _ in rows]; s = sorted(x); lo, hi = s[math.floor(len(s) * .005)], s[math.ceil(len(s) * .995) - 1]
        for name, inn in G.items():
            k = [z for z, r in enumerate(rows) if inn(*r[0])]; mo = [int(rows[z][2][:4]) * 12 + int(rows[z][2][5:7]) for z in k]; v = [min(hi, max(lo, x[z])) for z in k]; co = [cost(rows[z][0][2], rows[z][0][3]) for z in k]; lag = 2 if h == 21 else 4
            m, t = tstat(v, mo, lag); _, tb = tstat([p - q for p, q in zip(v, co)], mo, lag); c = next(q for q in R["cells"] if q["group"] == name and q["h"] == h)
            off = max(abs(m - c["overLike"]), abs(t - c["tAvoid"]), abs(tb - c["tBuy"])); worst = max(worst, off)
            if len(k) != c["n"] or off > 1e-6: print("DIFFERS", name, h, len(k), c["n"], m, c["overLike"], t, c["tAvoid"], tb, c["tBuy"])
    print("judged cells compared: 28, largest difference", worst)
