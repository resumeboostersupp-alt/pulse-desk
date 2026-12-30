"""sig24: one finished day of the swing setups, rebuilt from the closes and volumes the site held that evening.
The gap setup needs opens, which are not kept, so it is not rebuilt.
usage: swing_day.py <held bars> <day> <recorded days json> [lookback|sign|lookahead]"""
import sys, json, pickle

HOLD = {"P": 5, "V": 15, "G": 10, "M": 5, "RS": 20}
bars, day, days = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3])); bad = sys.argv[4] if len(sys.argv) > 4 else None
bench, S = pickle.load(open(bars, "rb"))
B = {b.get("day", b.get("t")): b.get("close", b.get("c")) for b in bench}
rec = {(r[0], r[1]) for r in days[day]["rows"]}
mean = lambda x: sum(x) / len(x)
got, seen = set(), set()
for s, b in S.items():
    if b["kind"] not in ("stock", "adr") or day not in b["d"]: continue
    t = b["d"].index(day) - (bad == "lookahead"); d, c, v = b["d"], b["c"], b["v"]
    if t < 270 or any(x is None for x in c[t - 270:t + 1]): continue
    seen.add(s)
    traded = [a * w for a, w in zip(c[t - 19:t + 1], v[t - 19:t + 1]) if w]      # the newest sessions' volumes are often not kept
    if c[t] < 5 or not traded or mean(traded) < 20e6: continue
    L = 150 if bad == "lookback" else 200
    g, g1 = c[t] - c[t - 1], c[t - 1] - c[t - 2]; up = max(g, 0) + max(g1, 0); dn = max(-g, 0) + max(-g1, 0)
    if up + dn and 100 * up / (up + dn) < 10 and c[t] > mean(c[t - L + 1:t + 1]) and mean(c[t - 49:t + 1]) > mean(c[t - L + 1:t + 1]): got.add((s, "P"))
    def wide(i): w = c[i - 19:i + 1]; m = mean(w); return 4 * mean([(x - m) ** 2 for x in w]) ** .5 / m
    m20 = mean(c[t - 19:t + 1]); vb = mean([x or 0 for x in v[t - 50:t]])
    if c[t] > m20 * (1 + wide(t) / 2) and (v[t] or 0) >= 1.5 * vb > 0:
        p = [wide(i) for i in range(t - 250, t)]; q = sorted(p); k = .2 * 249; i = int(k)
        if min(p[-5:]) <= q[i] + (q[i + 1] - q[i]) * (k - i): got.add((s, "V"))
    x = c[t] / c[t - 5] - B[d[t]] / B[d[t - 5]] if d[t - 5] in B else 0
    if (x >= .15 if bad == "sign" else x <= -.15): got.add((s, "M"))
    if d[t - 63] in B and c[t] / c[t - 63] - B[d[t]] / B[d[t - 63]] >= .3 and c[t] >= max(c[t - 19:t + 1]) and c[t] > mean(c[t - 49:t + 1]): got.add((s, "RS"))
def busy(s, f):            # an earlier recorded trade, bought at the close after its day, that no later close has ended yet
    b = S[s]
    for q, x in days.items():
        if q >= day or q not in b["d"]: continue
        for r in x["rows"]:
            if r[0] != s or r[1] != f: continue
            i = b["d"].index(q) + 1; t = b["d"].index(day)
            if i >= t: return q
            E = b["c"][i]
            if t - i < HOLD[f] and all(E - 2 * r[3] < z < E + 3 * r[3] for z in b["c"][i + 1:t + 1]): return q
for f in ("P", "V", "M", "RS"):
    r = {s for s, k in rec if k == f}; here = {s for s, k in got if k == f}; free = {s for s in here if not busy(s, f)}
    print(f, "recorded", len(r), "of them with held bars", len(r & seen), "| rebuilt", len(here), "still open", len(here) - len(free), "| both", len(r & here), "| recorded only", sorted((r & seen) - here)[:12], "| rebuilt only", sorted(free - r)[:12])
