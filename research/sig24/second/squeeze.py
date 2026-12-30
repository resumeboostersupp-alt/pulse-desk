"""sig24: squeeze-v2's history test, second implementation, from the words of 2026-12-07-squeeze-setup-history and
2026-12-07-squeeze-v2-history alone. SIG24_FINRA names the folder of kept FINRA short-interest reports.
usage: squeeze.py [lookahead|lookback|sign]   (a chance, not a trade: there is no cost to skip)
SIG24_MONTHS=site counts the 12 earlier months by the longest window, as the site does."""
import sys, os, json, glob, bisect, math
from collections import defaultdict
from bars import stocks, spy, CACHE

TARGETS = {"UP10_5": (5, 1.1), "UP25_10": (10, 1.25), "UP50_20": (20, 1.5), "DOWN10_5": (5, 0.9)}

def solve(A, b):
    n = len(b); M = [r[:] + [x] for r, x in zip(A, b)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(M[r][i])); M[i], M[p] = M[p], M[i]
        for r in range(i + 1, n):
            f = M[r][i] / M[i][i]
            if f:
                for k in range(i, n + 1): M[r][k] -= f * M[i][k]
    x = [0.0] * n
    for i in range(n - 1, -1, -1): x[i] = (M[i][n] - sum(M[i][k] * x[k] for k in range(i + 1, n))) / M[i][i]
    return x

def sig(z): return 1 / (1 + math.exp(-max(-35, min(35, z))))

def logit(cells, w=None, pen=1.0):
    """cells: {features: [rows, hits]}. Newton steps; the penalty is on every weight but the constant."""
    k = len(next(iter(cells))) + 1
    n = sum(c[0] for c in cells.values()); y = sum(c[1] for c in cells.values())
    w = w or [math.log(y / (n - y))] + [0.0] * (k - 1)
    for _ in range(50):
        g = [0.0] + [-pen * x for x in w[1:]]; H = [[0.0] * k for _ in range(k)]
        for i in range(1, k): H[i][i] = pen
        for v, (m, h) in cells.items():
            on = [(0, 1.0)] + [(i + 1, x) for i, x in enumerate(v) if x]
            p = sig(sum(w[i] * x for i, x in on)); e = h - m * p; q = m * p * (1 - p)
            for i, x in on:
                g[i] += e * x
                for j, z in on: H[i][j] += q * x * z
        d = solve(H, g); w = [a + b for a, b in zip(w, d)]
        if max(map(abs, d)) < 1e-9: break
    return w

def rows(bad=None):
    ses = sorted(spy()); at = {d: i for i, d in enumerate(ses)}
    fin, usable, prev = {}, {}, None
    for f in sorted(glob.glob(os.environ["SIG24_FINRA"].rstrip("/") + "/*.json")):
        s = os.path.basename(f)[:-5]
        i = bisect.bisect_right(ses, s) + 7            # the 8th session after settlement
        fin[s] = {k.replace(".", "-").replace("/", "-"): v for k, v in json.load(open(f))["rows"].items()}
        if i < len(ses): usable[ses[i]] = (s, prev)
        prev = s
    earn = defaultdict(set)
    for f in glob.glob(CACHE + "earnings-swing-nasdaq/*.json"):
        for r in json.load(open(f)).get("rows") or []:
            if r.get("symbol"): earn[r["symbol"].upper().replace(".", "-").replace("/", "-")].add(os.path.basename(f)[:-5])
    by = defaultdict(list)
    for s, b in stocks():
        d, o, c, v = b["d"], b["o"], b["c"], b["v"]; n = len(c); idx = {q: i for i, q in enumerate(d)}
        for day, (rep, before) in usable.items():
            t = idx.get(day)
            if t is None or t < 61 or t + 20 >= n or c[t] < 1: continue
            r = fin[rep].get(s)
            if not r or r[3] is None or not 0 <= r[3] < 999.99: continue
            if sum(c[i] * v[i] for i in range(t - 19, t + 1)) / 20 < 1e6: continue
            u = t + 1 if bad == "lookahead" else t
            back = 19 if bad == "lookback" else 20
            twice = lambda i: sum(v[i - 50:i]) > 0 and v[i] >= 2 * sum(v[i - 50:i]) / 50
            p = fin[before].get(s) if before else None
            i0 = at[day]; ahead = ses[i0 + 1:i0 + 11]
            f = [None, r[1] is not None and r[0] > r[1], bool(r[1]) and r[0] >= 1.2 * r[1], bool(p) and p[3] is not None and r[3] > p[3],
                 bool(earn.get(s) and any(q in earn[s] for q in ahead)), c[u] > sum(c[u - back + 1:u + 1]) / back,
                 any(twice(i) for i in range(max(50, u - 4), u + 1)), c[u] >= 1.1 * c[u - 5],
                 c[u] > max(c[u - back:u]) and twice(u), o[u] >= 1.1 * c[u - 1], c[u] > c[u - 1] > c[u - 2] > c[u - 3]]
            if bad == "sign": f[8] = c[u] < min(c[u - 20:u]) and twice(u); f[7] = c[u] <= 0.9 * c[u - 5]
            y = [any((c[i] >= m * c[t] if m > 1 else c[i] <= m * c[t]) for i in range(t + 1, t + h + 1)) for h, m in TARGETS.values()]
            by[day].append((r[3], f, y))
    out = []
    for day in sorted(by):
        g = by[day]
        if len(g) < 100: continue
        xs = sorted(x[0] for x in g)
        for dtc, f, y in g:
            lo, hi = bisect.bisect_left(xs, dtc), bisect.bisect_right(xs, dtc)
            rank = ((lo + hi - 1) / 2) / (len(xs) - 1)
            f = [math.floor(rank * 10 + 0.5) / 10] + [int(x) for x in f[1:]]
            out.append((day, tuple(f), round(rank + f[1] + f[5] + f[6] + f[4], 3), y))
    return out, ses

def run(bad=None):
    site = os.environ.get("SIG24_MONTHS") == "site"
    R, ses = rows(bad); at = {d: i for i, d in enumerate(ses)}
    months = sorted({r[0][:7] for r in R}); res = {"rows": len(R), "from": R[0][0], "to": R[-1][0]}
    for ti, (name, (h, _)) in enumerate(TARGETS.items()):
        data = [(r[0][:7], ses[at[r[0]] + h], r[1], r[2], r[3][ti], r[0]) for r in R]
        # words: 12 earlier months whose windows have ended; the site counts them by the 20-session window for every target
        ends = {r[0]: ses[at[r[0]] + (20 if site else h)] for r in R}
        cells, one, n, k = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0]), 0, 0
        order = sorted(range(len(data)), key=lambda i: data[i][1]); ptr = 0; w = w1 = None
        gains, cal, seen = [], defaultdict(lambda: [0, 0]), 0
        bm = defaultdict(list)
        for x in data: bm[x[0]].append(x)
        for M in months:
            while ptr < len(order) and data[order[ptr]][1] < M + "-01":
                _, _, v, s, y, _ = data[order[ptr]]; ptr += 1
                for q in (cells[v], one[(s,)]): q[0] += 1; q[1] += y
                n += 1; k += y
            if len({m for m in months if m < M and any(ends[x[5]] < M + "-01" for x in bm[m][:1])}) < 12: continue
            w = logit(cells, w); w1 = logit(one, w1, 1e-6); base = k / n; a = [0.0] * 3
            memo = {}
            for _, _, v, s, y, _ in bm[M]:
                p = memo.get(v)
                if p is None: p = memo[v] = sig(w[0] + sum(q * z for q, z in zip(w[1:], v)))
                p1 = sig(w1[0] + w1[1] * s)
                a[0] += (p - y) ** 2; a[1] += (p1 - y) ** 2; a[2] += (base - y) ** 2
                q = cal[(round(math.log(p / (1 - p)), 3),)]; q[0] += 1; q[1] += y
            m = len(bm[M]); seen += m; gains.append(((a[1] - a[0]) / m, (a[2] - a[0]) / m))
        def mt(xs):
            u = sum(xs) / len(xs); s = (sum((x - u) ** 2 for x in xs) / (len(xs) - 1)) ** 0.5
            return round(u, 6), round(u / (s / len(xs) ** 0.5), 3)
        res[name] = {"predictions": seen, "months": len(gains), "overV1": mt([g[0] for g in gains]), "overBase": mt([g[1] for g in gains]),
                     "slope": round(logit(cal, None, 1e-9)[1], 3), "lastFit": [round(x, 4) for x in w]}
    return res

if __name__ == "__main__":
    print(json.dumps(run(sys.argv[1] if len(sys.argv) > 1 else None)))
