"""sig24: the Under $10 arms A and B, second implementation, from the words of 2026-12-02-cheap-stock-jump alone.
usage: cheap.py [lookahead|lookback|sign]   (the rule charges no cost, so there is no skipped-cost mistake to plant)"""
import sys, json, random, statistics
from collections import defaultdict
from bars import stocks

def run(bad=None):
    group = defaultdict(list)          # day -> [(20-session return, symbol, position)]
    keep, breakout = {}, defaultdict(list)
    back = 19 if bad == "lookback" else 20
    for s, b in stocks():
        d, c, v = b["d"], b["c"], b["v"]
        n = len(c)
        if n < 63: continue
        dv = [a * w for a, w in zip(c, v)]
        cum = [0.0]
        for x in dv: cum.append(cum[-1] + x)
        out = {}
        for t in range(20, n):
            usual = (cum[t] - cum[t - 20]) / 20
            if not (1 <= c[t] < 10 and usual >= 1e6): continue
            if t + 20 < n:
                w = c[t + 1:t + 21]
                out[t] = (max(w) >= 1.3 * c[t] * (1 - 1e-12), min(w) <= 0.7 * c[t] * (1 + 1e-12), c[t + 20] / c[t] - 1)
            u = min(t + 1, n - 1) if bad == "lookahead" else t
            r = c[u] / c[u - back] - 1
            group[d[t]].append((-r if bad == "sign" else r, s, t))
            if t >= 62 and c[u] >= max(c[u - 62:u + 1]) and dv[u] >= 3 * (cum[u] - cum[u - 20]) / 20: breakout[s].append(t)
        if out: keep[s] = (d, out)
    top = defaultdict(list)
    for day, g in group.items():
        g.sort(key=lambda x: (-x[0], x[1]))
        for _, s, t in g[:len(g) // 10]: top[s].append(t)
    base = defaultdict(lambda: [0, 0, 0, 0.0])
    for s, (d, out) in keep.items():
        for t, o in out.items():
            m = base[d[t]]; m[0] += 1; m[1] += o[0]; m[2] += o[1]; m[3] += o[2]
    days = sorted(base); cut = days[len(days) // 2]
    res = {"cut": cut, "from": days[0], "to": days[-1]}
    for arm, flags in (("A", breakout), ("B", top)):
        F = []
        for s, ts in flags.items():
            nxt = -1
            for t in sorted(ts):
                if t >= nxt:
                    nxt = t + 20
                    if s in keep and t in keep[s][1]: F.append((keep[s][0][t],) + keep[s][1][t])
        row = {}
        for half, ok in (("first", lambda q: q < cut), ("second", lambda q: q >= cut), ("whole", lambda q: True)):
            f = [x for x in F if ok(x[0])]; b = [(q, m) for q, m in base.items() if ok(q)]
            by = defaultdict(lambda: [0, 0, 0.0, 0, 0, 0.0])
            for q, j, dr, r in f: m = by[q[:7]]; m[0] += 1; m[1] += j; m[2] += r
            for q, k in b: m = by[q[:7]]; m[3] += k[0]; m[4] += k[1]; m[5] += k[3]
            months = list(by.values()); rng = random.Random(24)
            def gaps(ms):
                n, j, r, N, J, R = (sum(m[i] for m in ms) for i in range(6))
                return (j / n - J / N, r / n - R / N) if n and N else None
            boot = [g for g in (gaps(rng.choices(months, k=len(months))) for _ in range(400)) if g]
            ex, rx = gaps(months)
            row[half] = {"n": len(f), "jumps": sum(x[1] for x in f), "drops": sum(x[2] for x in f), "avg": round(sum(x[3] for x in f) / len(f), 6),
                         "baseN": sum(m[0] for _, m in b), "baseJumps": sum(m[1] for _, m in b), "baseDrops": sum(m[2] for _, m in b),
                         "excess": round(ex, 6), "z": round(ex / statistics.stdev(g[0] for g in boot), 2), "months": len(months)}
        res[arm] = row
    return res

if __name__ == "__main__":
    print(json.dumps(run(sys.argv[1] if len(sys.argv) > 1 else None), indent=1))
