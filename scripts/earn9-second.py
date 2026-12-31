# earn9: the rule of register 2026-12-31-earn9-trends-across-companies written a second time, from the entry's words, on the same
# readings. Usage: python3 -I scripts/earn9-second.py <dir> <day>. Exact whole-number counting; must agree with cells.json.
import json, sys, datetime as D
from fractions import Fraction as F
from math import comb
folder, today = sys.argv[1], D.date.fromisoformat(sys.argv[2])
KINDS = ["cash-low", "sales-slower", "gross-better", "shares-fewer", "shares-more"]
rows, theirs = json.load(open(folder + "/readings.json")), json.load(open(folder + "/cells.json"))["cells"]
number = lambda q: 4 * int(q[:4]) + int(q[5]) - 1
last_day = lambda n: D.date(n // 4 + (n % 4 == 3), (3 * (n % 4) + 3) % 12 + 1, 1) - D.timedelta(1)
seen = {k: {} for k in range(5)}  # kind -> quarter -> company -> (day, shows)
for i, c in enumerate(rows):
    for q, _, kinds in c["r"]:
        for k, day, shows in kinds: seen[k].setdefault(number(q), {})[i] = (D.date.fromisoformat(day), shows)
where = [c["industry"] for c in rows]
at = lambda k, n, day: {i: s for i, (d, s) in seen[k].get(n, {}).items() if d <= day}
closed = lambda d: d.year in (2023, 2024) or d.year < 2012
mine = {}
for n in sorted({n for k in seen for n in seen[k]}):
    now = min(today, last_day(n) + D.timedelta(75)); lag = (now - last_day(n)).days; then = last_day(n - 4) + D.timedelta(lag)
    if lag <= 0 or closed(now) or closed(then): continue
    quarter = []
    for k in range(5):
        a, b, before = at(k, n, now), at(k, n - 4, then), at(k, n - 1, now); both = a.keys() & b.keys()
        N, M, B, up, down = len(a), sum(a.values()), len(both), sum(a[i] > b[i] for i in both), sum(a[i] < b[i] for i in both)
        for ind in sorted({where[i] for i in a}):
            A, Y, P = [[i for i in s if where[i] == ind] for s in (a, b, before)]; T = [i for i in both if where[i] == ind]
            if len(A) < 15 or len(T) < 15 or 2 * sum(i in a for i in P) < len(P): continue
            m, y, s = sum(a[i] for i in A), sum(b[i] for i in Y), sum(a[i] - b[i] for i in T)
            p1 = F(sum(comb(M, j) * comb(N - M, len(A) - j) for j in range(m, len(A) + 1)), comb(N, len(A)))
            t = len(T); p2 = F(sum(comb(up, u) * comb(down, v) * comb(B - up - down, t - u - v) for u in range(t + 1) for v in range(t - u + 1) if u - v >= s), comb(B, t))
            sh = lambda p, q: F(p, q) if q else F(0)
            x, x0, o, o0 = sh(m, len(A)), sh(y, len(Y)), sh(M - m, N - len(A)), sh(sum(b.values()) - y, len(b) - len(Y)); ten = F(1, 10)
            quarter.append([max(p1, p2), m >= 5 and x >= 2 * ten and x - x0 >= ten and x - o >= ten and (x - x0) - (o - o0) >= ten, (f"{n // 4}Q{n % 4 + 1}", KINDS[k], ind)])
    quarter.sort(key=lambda c: c[0]); open_ = True
    for i, (p, size, key) in enumerate(quarter):
        open_ = open_ and p <= F(5, 100) / (len(quarter) - i); mine[key] = (float(p), size, open_ and size)
other = {(c["quarter"], c["kind"], c["industry"]): (c["p"], c["size"], c["line"]) for c in theirs}
bad = [k for k in mine.keys() | other.keys() if k not in mine or k not in other or abs(mine[k][0] - other[k][0]) > 1e-9 or mine[k][1:] != other[k][1:]]
print(json.dumps({"cells": len(mine), "theirs": len(other), "lines": sum(v[2] for v in mine.values()), "differ": len(bad), "first": bad[:5]}))
sys.exit(1 if bad else 0)
