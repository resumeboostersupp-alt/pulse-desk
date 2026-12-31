"""tests3-d, second program for 2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices. Written from the entries'
words in another language than the site; reads the kept charts and the price store's splits itself. No code of the site.
usage: round3d_bands.py <plain|traded> [moved|nocost|late]
 moved: the split factors turned over; nocost: no cost; late: the buy one session after the one the entry names
SIG24_CACHE, SIG24_SCRATCH, TESTS3_PARTS, TESTS3D_SECOND (scratch)"""
import array, bisect, datetime, glob, gzip, json, math, os, sys
from collections import defaultdict
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sig24/second"))
import bars
from bars import newey_west
MINE = os.environ["TESTS3D_SECOND"].rstrip("/") + "/"; os.makedirs(MINE, exist_ok=True)
mode, bad = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
key = lambda s: s.strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")
COST = 0 if bad == "nocost" else 0.005; LATE = 2 if bad == "late" else 1
DEV, HELD, END = "2024-11-29", "2024-12-02", "2026-12-01"
part = lambda a, b: "dev" if a <= DEV else "held" if a >= HELD and b <= END else None

cut = {}
if mode == "traded":
    iso = lambda n: str(datetime.date(1970, 1, 1) + datetime.timedelta(days=n))
    for f in glob.glob(os.environ["TESTS3_PARTS"].rstrip("/") + "/c5-*.json.gz"):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf"): continue
            cut[key(x["s"])] = [(d, z) for d, z in sorted((iso(n), float(z)) for n, z in zip(x["d"], x["sf"]) if z and z > 0 and z != 1) if d <= END]
spy = bars.spy(); ses = sorted(spy); at = {d: i for i, d in enumerate(ses)}
grid = {h: {ses[k]: ses[k + h] for k in range(270, len(ses) - h, h) if part(ses[k], ses[k + h])} for h in (5, 10, 20)}
moves = {h: defaultdict(list) for h in grid}; trades = {k: [] for k in ("trend", "all", "volume", "trend2")}; names = open(f"{MINE}bands-{mode}{bad or ''}.txt", "w"); used = 0

for s, b in bars.stocks():
    d, c, v = b["d"], b["c"], b["v"]; n = len(c)
    if n < 271: continue
    f = [1.0] * n
    for q, z in cut.get(key(s), []):
        for i in range(bisect.bisect_left(d, q)): f[i] *= z
    if bad == "moved": f = [1 / x for x in f]
    mid, wid, top = [None] * n, [None] * n, [None] * n
    for i in range(19, n):
        w = c[i - 19:i + 1]; m = math.fsum(w) / 20; dev = (math.fsum((x - m) ** 2 for x in w) / 20) ** 0.5; mid[i], top[i], wid[i] = m, m + 2 * dev, 4 * dev / m
    lr = [0.0] + [math.log(c[i] / c[i - 1]) for i in range(1, n)]; jump = -10 ** 6; money = 0.0
    tight = [None] * n; ok = [False] * n; swing = [0.0] * n; where = {}
    recent = []                                                   # the widths of the 250 sessions before, kept in order
    for i in range(n):
        if i and abs(c[i] / c[i - 1] - 1) > 0.3: jump = i
        money += c[i] * v[i] - (c[i - 20] * v[i - 20] if i >= 20 else 0)
        if wid[i] is not None:
            if len(recent) == 250: tight[i] = bisect.bisect_left(recent, wid[i]) / 250
            bisect.insort(recent, wid[i])
            if len(recent) > 250: recent.pop(bisect.bisect_left(recent, wid[i - 250]))
        if i < 270 or tight[i] is None or jump >= i - 270 or money / 20 < 20e6 or c[i] * f[i] < 5: continue
        r = lr[i - 19:i + 1]; m = sum(r) / 20; swing[i] = (sum((x - m) ** 2 for x in r) / 20) ** 0.5
        ok[i] = swing[i] > 0; where[d[i]] = i
        if ok[i]: names.write(f"{s}|{d[i]}\n")
    if not any(ok): continue
    used += 1; idx = {q: i for i, q in enumerate(d)}
    for h, days in grid.items():
        for day, to in days.items():
            i, j = where.get(day), idx.get(to)
            if i is None or j is None or not ok[i]: continue
            u = abs(math.log(c[j] / c[i])); moves[h][day].append((swing[i], tight[i] <= 0.2, u / (swing[i] * h ** 0.5)))
    last = dict.fromkeys(trades, -10 ** 6)
    for i in range(270, n - 11):
        if not ok[i] or not c[i] > top[i] or c[i - 1] > top[i - 1] or not any(tight[k] is not None and tight[k] <= 0.2 for k in range(i - 5, i)): continue
        a, z = i + LATE, i + LATE + 10
        if z >= n or d[a] not in spy or d[z] not in spy: continue
        up = c[i] > sum(c[i - 49:i + 1]) / 50 and d[i] in spy and d[i - 63] in spy and c[i] / c[i - 63] > spy[d[i]] / spy[d[i - 63]]
        usual = v[i - 20:i]; loud = min(usual) > 0 and v[i] >= 1.5 * sum(usual) / 20; g = c[z] / c[a] - 1 - COST - (spy[d[z]] / spy[d[a]] - 1)
        for k, yes in (("all", True), ("trend", up), ("trend2", up), ("volume", up and loud)):
            if yes and i - last[k] >= 10: last[k] = i; trades[k].append((d[i], d[z], g))
names.close()

out = {"mode": mode, "bad": bad, "stocks": used, "expansion": {}, "trades": {}}
for h in grid:
    got = {"dev": [], "held": []}; sums = {"dev": [0, 0, 0, 0], "held": [0, 0, 0, 0]}
    for day in sorted(moves[h]):
        rows = moves[h][day]; n = len(rows)
        if n < 10: continue
        p = part(day, grid[h][day]); rows = sorted(rows, key=lambda r: r[0]); D = w = 0
        for k in range(10):
            cell = [r for q, r in enumerate(rows) if 10 * q // n == k]; sq, ot = [r[2] for r in cell if r[1]], [r[2] for r in cell if not r[1]]
            if sq and ot: D += len(sq) * (sum(sq) / len(sq) - sum(ot) / len(ot)); w += len(sq); t = sums[p]; t[0] += sum(sq); t[1] += len(sq); t[2] += sum(ot); t[3] += len(ot)
        if w: got[p].append(D / w)
    out["expansion"][h] = {p: dict(zip(("D", "t"), newey_west(got[p], 2)), dates=len(got[p]), ratio=sums[p][0] / sums[p][1] / (sums[p][2] / sums[p][3])) for p in got}
def weeks(xs):
    w = defaultdict(list)
    for a, _, g in xs: w[datetime.date.fromisoformat(a).isocalendar()[:2]].append(g)
    return {k: sum(x) / len(x) for k, x in sorted(w.items())}
for name, other in (("trend", "all"), ("volume", "trend2")):
    for p in ("dev", "held"):
        a, b = ([x for x in trades[k] if part(x[0], x[1]) == p] for k in (name, other)); wa, wb = weeks(a), weeks(b); m, t = newey_west(list(wa.values()), 2); dm, dt = newey_west([x - wb[k] for k, x in wa.items() if k in wb], 2)
        out["trades"][f"{name} {p}"] = {"n": len(a), "against": len(b), "week": m, "t": t, "diff": dm, "diffT": dt}
json.dump(out, open(f"{MINE}bands-{mode}{bad or ''}.json", "w"), indent=1); print(json.dumps(out))
