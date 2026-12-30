#!/usr/bin/env python3
"""rise7's score worked out a second time, by code that shares nothing with src/lib/buytest: which rises, the next open, the
like stocks at the close of the day of the rise, the results before costs. Written from the register entry
2026-12-30-rise7-after-rises-with-no-cause and the like-stock rule of 2026-12-30-rise2-matched-controls-and-power.

  python3 -I scripts/rise7-after-second.py <list dir> <rows main> <counts.json> <score.json> <calls.json>      no request
"""
import json, math, sys
from array import array
from collections import defaultdict
D, ROWS, COUNTS, SCORE, CALLS = sys.argv[1:6]
B = json.load(open(f"{D}/board.json")); days, syms, sector, spy = B["days"], B["syms"], B["sector"], [x or 0 for x in B["spy"]]
T, N = len(days), len(syms); at = {d: t for t, d in enumerate(days)}; row = {s: i for i, s in enumerate(syms)}
def whole(path, code, off):
    a = array(code)
    with open(path, "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q = whole(f"{D}/board.bin", "d", 0), whole(f"{D}/board.bin", "f", N * T * 8), whole(f"{D}/board.bin", "f", N * T * 12)
O = whole(f"{D}/opens.bin", "d", 0); X = json.load(open(f"{D}/opens.json")); spyO = [x or 0 for x in X["spy"]]
place = lambda d: at[d] if d in at else next((t for t, x in enumerate(days) if x >= d), -1)
BAD = {row[s]: [place(z["day"]) for z in v] for s, v in X["doubts"].items() if s in row}   # stored doubts: a like stock with one near is left out
got = set(json.load(open(COUNTS))["main"]["windows"]["1"]["joined"]) - {"later"}
R = [r for r in map(json.loads, open(ROWS)) if r["w"] == 1 and not r["early"] and r["held"] and not r["news"] and not got & set(r["joins"])]
rises = {(r["s"], at[r["to"]]) for r in R}
def swing(i, a):
    m = [math.log(C[i * T + t] / C[i * T + t - 1]) for t in range(max(1, a - 59), a + 1) if C[i * T + t] > 0 and C[i * T + t - 1] > 0]
    if len(m) < 40: return None
    u = sum(m) / len(m); v = math.sqrt(sum((x - u) ** 2 for x in m) / (len(m) - 1)); return math.log(v) if v > 0 else None
ok = lambda i, a: C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
def like(i, a):
    v, d, out = swing(i, a), math.log(Q[i * T + a]), []
    for j in range(N):
        if j == i or sector[j] != sector[i] or not ok(j, a): continue
        x = abs(math.log(Q[j * T + a]) - d) / math.log(3)
        if x > 2: continue
        w = swing(j, a)
        if w is None: continue
        y = abs(w - v) / math.log(1.5)
        if y <= 2: out.append((x + y, syms[j], j, max(x, y)))
    out.sort(); tight = [z for z in out if z[3] <= 1]
    return [z[2] for z in (tight if len(tight) >= 3 else out)[:5]]
K = json.load(open(CALLS)); score = {str(c["h"]): c for c in json.load(open(SCORE))["cells"]}; memo = {}
for h, rows in K.items():
    n = int(h); far = strange = likeFar = checked = 0; by = defaultdict(list)
    for r in rows:
        i, t = row[r["s"]], r["t"]; e, z = t + 1, t + n
        if (r["s"], t) not in rises: strange += 1
        if days[t] <= "2024-12-31" and days[z] >= "2023-01-01": strange += 1
        by[t].append(r["b"] - r["l"])
        if not (O[i * T + e] > 0 and C[i * T + z] > 0): continue   # bought or sold late: the bench's own rule, looked at by its own second program
        if abs(C[i * T + z] / O[i * T + e] - 1 - r["b"]) > 1e-9 or abs(spy[z] / spyO[e] - 1 - r["m"]) > 1e-9: far += 1
        if (i, t) not in memo: memo[i, t] = like(i, t)
        # a like stock with no trade on the last day counts with its last close before it, as the bench's rules say
        end = lambda j: next(k for k in range(z, t, -1) if C[j * T + k] > 0 or k == t + 1)
        g = [C[j * T + end(j)] / O[j * T + e] - 1 for j in memo[i, t] if O[j * T + e] > 0 and C[j * T + end(j)] > 0 and not any(t - 2 <= q <= z + 2 for q in BAD.get(j, ()))]; checked += 1
        if len(g) >= 3 and abs(sum(g) / len(g) - r["l"]) > 1e-9: likeFar += 1
    mean = sum(sum(v) / len(v) for v in by.values()) / len(by); c = score[h]
    print(h, "trades", len(rows), "own result differs", far, "| like stocks' mean differs", likeFar, "of", checked, "| not of the group", strange, "| mean lead", round(mean, 6), "against", c["overLike"], "| days", len(by), c["days"], "| fell", round(sum(r["b"] < 0 for r in rows) / len(rows), 6), c["fell"])
