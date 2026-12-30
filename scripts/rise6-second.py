#!/usr/bin/env python3
"""rise6 worked out a second time, by code that shares nothing with src/lib/rise. Written from the register entry
2026-12-30-rise6-long-slow-winners and the like-stock rule of 2026-12-30-rise2-matched-controls-and-power.
Every stock at every start: its figures, its ten marks, its three years; every winner's like stocks. Prints the differences.

  python3 -I scripts/rise6-second.py <list dir> <figures dir> <rows.json of scripts/rise6-accounts.mjs look>      no request
"""
import bisect, glob, gzip, json, math, sys
from array import array
from datetime import date

D, F, ROWS = sys.argv[1:4]
B = json.load(open(f"{D}/board.json")); days, syms, sector, spy = B["days"], B["syms"], B["sector"], [x or 0 for x in B["spy"]]
T, N = len(days), len(syms)
def whole(code, off):
    a = array(code)
    with open(f"{D}/board.bin", "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q = whole("d", 0), whole("f", N * T * 8), whole("f", N * T * 12)
BAD = json.load(open(f"{D}/opens.json"))["doubts"]
KEYS = "share_chg_12m accruals gross_prof asset_growth sue_xbrl fscore interest_cover debt_assets shares_out ttm_ni ttm_cfo ttm_rev equity".split()
FILED = {}
for path in sorted(glob.glob(f"{F}/fh-*.jsonl.gz")):
    for line in gzip.open(path, "rt"):
        j = json.loads(line)
        if j["symbol"] and j["rows"]: FILED[j["symbol"].upper().replace("-", ".").replace("/", ".")] = [dict(zip(KEYS, r[3]), filed=r[0], end=r[1], at=r[2], heads=(r[4] if len(r) > 4 else {})) for r in j["rows"]]
def day(s): return date.fromisoformat(s)
def year_before(s):
    y, m = int(s[:4]) - 1, int(s[5:7]); n = date(y + (m == 12), m % 12 + 1, 1).toordinal() - 1
    return date.fromordinal(n)
def shares_then(i, d):
    k = max(0, bisect.bisect_right(days, d) - 1)
    while k < T:
        if C[i * T + k] > 0: return P[i * T + k] / C[i * T + k]
        k += 1
    return 1.0
def sales(r):
    v = [z for z in [r["ttm_rev"], *r["heads"].values()] if z is not None]
    s = max(v) if v else 0
    return s if s > 0 and not s < (r["ttm_ni"] or 0) and not s < (r["ttm_cfo"] or 0) else None
def first(rs, f):
    for r in rs:
        v = f(r)
        if v is not None: return v
def figures(i, d):
    rs = [r for r in FILED.get(syms[i], []) if r["filed"] < d]
    if not rs: return None
    end = max(r["end"] for r in rs)
    if end > d or (day(d) - day(end)).days > 200: return None
    want = year_before(end); olds = {}
    for r in rs: olds.setdefault(r["end"], abs((day(r["end"]) - want).days))
    old_end = min(olds, key=lambda e: olds[e]); now = [r for r in rs if r["end"] == end]; old = [r for r in rs if r["end"] == old_end] if olds[old_end] <= 20 else []
    def issued(r):
        if r["share_chg_12m"] is None or not r["at"]: return None
        k = shares_then(i, year_before(r["at"]).isoformat()) / shares_then(i, r["at"])
        return math.exp(r["share_chg_12m"]) / (1 if abs(math.log(k)) < .04 else k) - 1
    s, s0, n, n0 = first(now, sales), first(old, sales), first(now, lambda r: r["ttm_ni"]), first(old, lambda r: r["ttm_ni"])
    return dict(filed=now[0]["filed"], end=end, sales=s, salesGrowth=s / s0 - 1 if s and s0 else None, profit=n, profitBefore=n0, cash=first(now, lambda r: r["ttm_cfo"]), margin=n / s if s and n is not None else None, marginBefore=n0 / s0 if s0 and n0 is not None else None, shareChange=first(now, issued), debt=first(now, lambda r: r["debt_assets"]))
def marks(f):
    q = lambda v, t: None if v is None else t(v)
    m = dict(sales10=q(f["salesGrowth"], lambda v: v >= .1), profit=q(f["profit"], lambda v: v > 0), cash=q(f["cash"], lambda v: v > 0), shares=q(f["shareChange"], lambda v: v <= .02))
    four = list(m.values()); m["four"] = False if False in four else None if None in four else True
    m["sales25"] = q(f["salesGrowth"], lambda v: v >= .25); m["turned"] = None if f["profit"] is None or f["profitBefore"] is None else f["profit"] > 0 >= f["profitBefore"]
    m["margin10"] = q(f["margin"], lambda v: v >= .1); m["marginUp"] = None if f["margin"] is None or f["marginBefore"] is None else f["margin"] > f["marginBefore"]; m["debt30"] = q(f["debt"], lambda v: v < .3)
    return m
def path(i, a):
    c = C[i * T:(i + 1) * T]; ends = [a]
    for k in (252, 504, 756):
        e = next((t for t in range(a + k, a + k - 5, -1) if c[t] > 0 and spy[t] > 0), None)
        if e is None: return None
        ends.append(e)
    x = [(t, math.log(c[t] / spy[t])) for t in range(a, ends[3] + 1) if c[t] > 0 and spy[t] > 0]
    if len(x) - 1 < .9 * 756: return None
    at = dict(x); lead = at[ends[3]] - at[a]
    slow = lead >= math.log(1.5) and all(at[ends[k + 1]] > at[ends[k]] for k in range(3)) and max(q[1] - p[1] for p, q in zip(x, x[1:])) <= lead / 4
    return lead, c[ends[3]] / c[a] - 1, slow
def sessions(d): return bisect.bisect_left(days, d)
def main_list(i, a): return C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
def swing(i, a):
    c = i * T; r = [math.log(C[c + t] / C[c + t - 1]) for t in range(max(1, a - 59), a + 1) if C[c + t] > 0 and C[c + t - 1] > 0]
    if len(r) < 40: return math.nan
    m = math.fsum(r) / len(r); return math.sqrt(math.fsum((v - m) ** 2 for v in r) / (len(r) - 1))

J = json.load(open(ROWS)); theirs = {(y, s): (f, slow, lead, growth, mk) for y, s, f, slow, lead, growth, mk in J["all"]}; pairs = {(y, s): like for y, s, like in J["pairs"]}
off, n, seen, matched = [], 0, set(), 0
same = lambda a, b: (a is None and b is None) or (a is not None and b is not None and (a == b if isinstance(a, (str, bool)) else abs(a - b) <= 1e-7 * max(1, abs(a), abs(b))))
for y in range(2013, 2020):  # the seven starts of the register entry, not those the first program used
    a = max(t for t in range(T) if days[t].startswith(f"{y}-06")); here = {}
    for i in range(N):
        if not main_list(i, a): continue
        if any(a - 2 <= sessions(z["day"]) <= a + 758 for z in BAD.get(syms[i], [])): continue
        p = path(i, a); f = figures(i, days[a])
        if not p or not f: continue
        mk = marks(f); here[i] = p[2]; n += 1; seen.add((y, syms[i])); t = theirs.get((y, syms[i]))
        if not t: off.append((y, syms[i], "only here")); continue
        for k, v in f.items():
            if not same(v, t[0][k]): off.append((y, syms[i], k, v, t[0][k]))
        if mk != t[4]: off.append((y, syms[i], "marks", mk, t[4]))
        if p[2] != t[1] or not same(p[0], t[2]) or not same(p[1], t[3]): off.append((y, syms[i], "path", p, t[1:4]))
    sw = {i: swing(i, a) for i in here}
    for i in [k for k, slow in here.items() if slow]:
        if not sector[i] or sector[i] == "not stated" or not sw[i] > 0: like = None
        else:
            near = []
            for j, slow in here.items():
                if slow or sector[j] != sector[i] or not sw[j] > 0: continue
                u, v = abs(math.log(Q[j * T + a] / Q[i * T + a])) / math.log(3), abs(math.log(sw[j] / sw[i])) / math.log(1.5)
                if u <= 2 and v <= 2: near.append((u + v, syms[j], max(u, v)))
            near.sort(); tight = [z for z in near if z[2] <= 1]; use = tight if len(tight) >= 3 else near
            like = [z[1] for z in use[:5]] if len(use) >= 3 else None
        matched += like is not None
        if like != pairs.get((y, syms[i])): off.append((y, syms[i], "like stocks", like, pairs.get((y, syms[i]))))
off += [(*k, "only there") for k in theirs if k not in seen]
print(f"{n} stocks at their starts and {matched} winners with like stocks; {len(off)} differences")
for z in off[:25]: print(z)
