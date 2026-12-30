#!/usr/bin/env python3
"""rise8 worked out a second time, by code that shares nothing with src/lib/rise. Written from the register entry
2026-12-30-rise8-stocks-that-moved-with-it: the 20 like movers of a stock at a close and whether they rose as a group, for a
fixed share of the rises, their ordinary days and like stocks. The groups by lot are not remade (another lot is another draw).

  python3 -I scripts/rise8-second.py <list dir> <rows.jsonl of rise8-themes.mjs mark> <every nth row>      no request
"""
import json, math, re, statistics, sys
from array import array
from bisect import bisect_right

D, ROWS, NTH = sys.argv[1], sys.argv[2], int(sys.argv[3])
B = json.load(open(f"{D}/board.json")); days, syms, spy = B["days"], B["syms"], [x or 0 for x in B["spy"]]
T, N = len(days), len(syms); at = {d: t for t, d in enumerate(days)}; row = {s: i for i, s in enumerate(syms)}
def whole(code, off):
    a = array(code)
    with open(f"{D}/board.bin", "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q = whole("d", 0), whole("f", N * T * 8), whole("f", N * T * 12)
S0 = at[next(d for d in days if d >= "2017-09-01")]          # 60 + 250 sessions before the first rise of 2019
closed = [days[t][:4] in ("2023", "2024") or (t > 0 and days[t - 1][:4] in ("2023", "2024")) for t in range(T)]
main_at = lambda i, a: C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
ind, name = {}, {}
for path in ("src/lib/universe-data.ts", "src/lib/cheap-universe-data.ts"):
    for m in re.finditer(r'\{\s*"?s"?:\s*"([^"]+)"(.*?)\}', open(path).read()):
        s = m[1].upper().replace("-", ".").replace("/", "."); g = re.search(r'"?ind"?:\s*"([^"]*)"', m[2]); n = re.search(r'"?n"?:\s*"([^"]*)"', m[2])
        ind.setdefault(s, (g[1].strip() if g else "") or None); name.setdefault(s, n[1] if n else s)
def firm(s):
    n = name.get(s, s).lower(); k = re.search(r"\b(class|common|capital|ordinary|american deposit|depositar|series|ads\b|adr\b)", n)
    return " ".join(re.findall(r"[a-z0-9]+", n[:k.start()] if k else n)) or s
firms = [firm(s) for s in syms]
R = [r for r in map(json.loads, open(ROWS)) if r["bare"] and r["k"] // 4 % NTH == 0]
looks = [(r["s"], r["to"], r["me"]) for r in R] + [(r["s"], o["d"], o["look"]) for r in R for o in r["ordinary"][:1] if o["bare"]] + [(o["s"], r["to"], o["look"]) for r in R for o in r["like"][:1]]
need = set()
for _, d, _ in looks: need.update(range(max(S0, at[d] - 250), at[d] + 1))
# swing: spread of the open log moves among the last 60 sessions, 40 at least
swing = []
for i in range(N):
    o, sw, win = i * T, array("d", [math.nan]) * T, []
    for t in range(S0, T):
        p, q = C[o + t - 1], C[o + t]
        if p > 0 and q > 0 and not closed[t]: win.append((t, math.log(q / p)))
        while win and win[0][0] <= t - 60: win.pop(0)
        if len(win) >= 40 and (t + 1) in need:
            v = [z[1] for z in win]; m = math.fsum(v) / len(v); sw[t] = math.sqrt(math.fsum((z - m) ** 2 for z in v) / (len(v) - 1))
    swing.append(sw)
move, group, centre = [array("d", [math.nan]) * T for _ in range(N)], [bytearray(b"\xff" * T) for _ in range(N)], {}
for t in sorted(need):
    if closed[t] or not spy[t - 1] or not spy[t]: continue
    live = [i for i in range(N) if swing[i][t - 1] > 0]; ranked = sorted(swing[i][t - 1] for i in live if main_at(i, t - 1))
    if len(ranked) < 50: continue
    cuts = [ranked[k * len(ranked) // 5] for k in (1, 2, 3, 4)]; f = {i: bisect_right(cuts, swing[i][t - 1]) for i in live}
    g = {i: C[i * T + t] / C[i * T + t - 1] / (spy[t] / spy[t - 1]) - 1 for i in live if C[i * T + t] > 0 and C[i * T + t - 1] > 0}
    mid = [statistics.median([g[i] for i in g if f[i] == k and main_at(i, t - 1)]) for k in range(5)]; centre[t] = mid
    for i in live: group[i][t] = f[i]
    for i, v in g.items(): move[i][t] = max(-3, min(3, (v - mid[f[i]]) / swing[i][t - 1]))
def like(i, a, skip=None):
    mine = [(t, move[i][t]) for t in range(a - 249, a + 1) if move[i][t] == move[i][t]]
    if len(mine) < 100: return None
    out = []
    for j in range(N):
        if j == i or firms[j] == firms[i] or not main_at(j, a) or (skip and ind.get(syms[j]) == skip): continue
        m = move[j]; z = [(p, m[t]) for t, p in mine if m[t] == m[t]]; n = len(z)
        if n < 100: continue
        ax = sum(p for p, _ in z) / n; ay = sum(q for _, q in z) / n; xx = yy = xy = 0.0
        for p, q in z: p -= ax; q -= ay; xx += p * p; yy += q * q; xy += p * q
        if xx > 0 and yy > 0: out.append((xy / math.sqrt(xx * yy), j))
    out.sort(key=lambda z: -z[0]); return [j for _, j in out[:20]] if len(out) >= 20 else None
def together(ids, t):
    g = [(C[j * T + t] / C[j * T + t - 1] / (spy[t] / spy[t - 1]) - 1, group[j][t]) for j in ids if C[j * T + t] > 0 and C[j * T + t - 1] > 0 and group[j][t] < 5]
    return None if len(g) < 15 else (statistics.median([v for v, _ in g]), statistics.median([v - centre[t][k] for v, k in g]))
bad, measured = {}, 0
def miss(k, *x): bad.setdefault(k, []).append(x)
for s, d, z in looks:
    i, t = row[s], at[d]; ids = like(i, t - 1); r = together(ids, t) if ids else None
    if (r is None) != (z is None): miss("measured or not", s, d); continue
    if r is None: continue
    measured += 1
    if abs(r[0] - z["over"]) > 1e-5 or abs(r[1] - z["clear"]) > 1e-5: miss("middle moves", s, d, r, z["over"], z["clear"])
    if (r[0] >= .03 and r[1] >= .03) != z["theme"]: miss("group", s, d)
    if "ids" in z and [syms[j] for j in ids] != z["ids"]: miss("like movers", s, d, set(syms[j] for j in ids) ^ set(z["ids"]))
    if measured % 4 == 0:
        o = like(i, t - 1, ind.get(s)); q = together(o, t) if o else None
        if (None if q is None else q[0] >= .03 and q[1] >= .03) != z["outside"]: miss("own industry left out", s, d)
print(len(looks), "looks,", measured, "measured, groups", sum(1 for *_, z in looks if z and z["theme"]), "; differences:", {k: (len(v), v[:3]) for k, v in bad.items()} or "none")
