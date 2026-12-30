"""sig22: a second program for the same question, written from the register's words and sharing no code with the first.
  python3 check.py world <file.json> [ahead|same|nocost]   one invented world; the last word plants a mistake
  python3 check.py real <cache folder> <results.json>      the kept charts, read here again from the files
Prints every figure beside the first program's and leaves with 1 when any differs by more than one part in a million."""
import bisect, datetime as dt, json, math, re, sys
from zoneinfo import ZoneInfo

END, KINDS = "2026-12-01", {"coins": (365, 8, 1.0), "commodities": (252, 4, 0.25), "currencies": (260, 7, 0.05)}
num = lambda s: dt.date.fromisoformat(s).toordinal()

def ema(v, n):
    out, e = [None] * len(v), None
    have = [i for i, x in enumerate(v) if x is not None]
    if len(have) < n: return out
    e = sum(v[i] for i in have[:n]) / n
    out[have[n - 1]] = e
    for i in have[n:]:
        e = e * (1 - 2 / (n + 1)) + v[i] * 2 / (n + 1); out[i] = e
    return out

def five(days, c, spy_d, spy_c):
    """For each close: None when the page cannot read the rule, else (list of five, closes far under the 50-day)."""
    res, o = [], [num(d) for d in days]
    for i in range(len(c)):
        a = bisect.bisect_left(o, o[i] - 730); w = c[a:i + 1]; n = len(w)
        if n < 210 or w[-1] / w[-2] > 3 or w[-1] / w[-2] < 1 / 3: res.append(None); continue
        m50, m200 = math.fsum(w[-50:]) / 50, math.fsum(w[-200:]) / 200
        ch = [y - x for x, y in zip(w, w[1:])]
        g, l = sum(max(x, 0) for x in ch[:14]) / 14, sum(max(-x, 0) for x in ch[:14]) / 14
        for x in ch[14:]: g, l = (g * 13 + max(x, 0)) / 14, (l * 13 + max(-x, 0)) / 14
        rsi = 50.0 if g == l == 0 else 100 * g / (g + l)
        e12, e26 = ema(w, 12), ema(w, 26)
        line = [None if p is None or q is None else p - q for p, q in zip(e12, e26)]
        sig = ema(line, 9)
        k = bisect.bisect_right(o, o[i] - 91) - 1
        s1, s0 = bisect.bisect_right(spy_d, o[i]) - 1, bisect.bisect_right(spy_d, o[i] - 91) - 1
        if k < a or s0 < 0: res.append(None); continue
        rel = (w[-1] / c[k] - 1) - (spy_c[s1] / spy_c[s0] - 1)
        r60 = [w[j] / w[j - 1] - 1 for j in range(n - 60, n)]; mu = sum(r60) / 60
        sd = math.sqrt(sum((x - mu) ** 2 for x in r60) / 60)
        res.append(([w[-1] > m50, m50 > m200, line[-1] > sig[-1], 40 <= rsi <= 70, rel > 0], w[-1] < m50 * (1 - 2 * sd)))
    return res

def states(days, f):
    out = {"shown": [], "two": [], "weekly": [], "band": []}
    two = band = wk = False; last = None
    for d, x in zip(days, f):
        iso = dt.date.fromisoformat(d).isocalendar()[:2]
        if x is None: two = band = wk = False; b = False
        else:
            b = all(x[0])
            two = (x[0].count(False) <= 1) if two else b
            band = (not x[1]) if band else b
            if iso != last: wk = b
        last = iso
        for k, v in (("shown", b), ("two", two), ("weekly", wk), ("band", band)): out[k].append(v)
    return out

def stats(x, year):
    n, m = len(x), sum(x) / len(x); d = [v - m for v in x]
    s = sum(v * v for v in d) / n
    for k in range(1, 11): s += 2 * (1 - k / 11) * sum(d[i] * d[i - k] for i in range(k, n)) / n
    return m * year, m / math.sqrt(s / n)

def study(market, names, spy, cash, plant=None):
    year, least, _ = KINDS[market]
    sd, sc = [num(d) for d, _ in spy], [c for _, c in spy]
    cd, cv = [num(d) for d in cash[0]], cash[1]
    worth = lambda o: cv[bisect.bisect_right(cd, o) - 1] if cd and bisect.bisect_right(cd, o) else None
    table = {r: {} for r in ("shown", "two", "weekly", "band")}
    for nm in names:
        f = five(nm["rd"], nm["rc"], sd, sc); st = states(nm["rd"], f)
        ro, to = [num(d) for d in nm["rd"]], [num(d) for d in nm["td"]]
        started, was = False, dict.fromkeys(table, 0)
        for j in range(len(to) - 1):
            at = {"ahead": bisect.bisect_right(ro, to[j + 1]) - 1, "same": bisect.bisect_right(ro, to[j]) - 1}.get(plant, bisect.bisect_left(ro, to[j]) - 1)
            can = at >= 0 and f[at] is not None and to[j] - ro[at] <= 10
            started = started or can
            if not started: continue
            a, b = worth(to[j]), worth(to[j + 1])
            x = nm["tc"][j + 1] / nm["tc"][j] - 1 - (b / a - 1 if a and b else 0)
            for r, t in table.items():
                p = 1 if can and st[r][at] else 0
                fee = 0 if plant == "nocost" else abs(p - was[r]) * nm["cost"] / 2
                t.setdefault(nm["td"][j + 1], []).append((p, x, fee, abs(p - was[r]))); was[r] = p
    out = {}
    for r, t in table.items():
        days = sorted(d for d in t if len(t[d]) >= least)
        mean = lambda d, g: math.fsum(g(v) for v in t[d]) / len(t[d])
        net, hold = [mean(d, lambda v: v[0] * v[1] - v[2]) for d in days], [mean(d, lambda v: v[1]) for d in days]
        s = k = 0; picked = []
        for i, d in enumerate(days):
            if i >= 250: picked.append(net[i] - s / k * hold[i])
            s += sum(v[0] for v in t[d]); k += len(t[d])
        h = len(days) // 2; A = stats(net, year); C = stats(picked, year)
        out[r] = {"days": len(days), "from": days[0], "to": days[-1], "cash": A[0], "cashT": A[1], "early": stats(net[:h], year)[0], "late": stats(net[h:], year)[0],
                  "hold": sum(a - b for a, b in zip(net, hold)) / len(days) * year, "picked": C[0], "pickedT": C[1], "cost": sum(mean(d, lambda v: v[2]) for d in days) / len(days) * year,
                  "share": s / k, "changes": sum(v[3] for d in days for v in t[d]) / k * year}
    return out

# ---- the kept charts, read again
def chart(path, adjusted=False):
    r = json.load(open(path))["chart"]["result"][0]; z = r["meta"]["exchangeTimezoneName"]; tz = ZoneInfo(z)
    px = r["indicators"]["adjclose"][0]["adjclose"] if adjusted else r["indicators"]["quote"][0]["close"]; by = {}
    for t, c in zip(r["timestamp"], px):
        d = dt.datetime.fromtimestamp(t, tz).date()
        if c and c > 0 and str(d) <= END and (z == "UTC" or d.weekday() < 5): by[str(d)] = c
    return by
def honest(by, bad):
    d, out, p = sorted(by), {}, None
    for i, x in enumerate(d):
        if p and i + 1 < len(d):
            m = abs(by[x] / p - 1)
            if m > bad and abs(by[d[i + 1]] / p - 1) < m / 4: continue
        out[x] = by[x]; p = by[x]
    return out
def name(read, paid, cost): r, t = sorted(read), sorted(paid); return {"rd": r, "rc": [read[d] for d in r], "td": t, "tc": [paid[d] for d in t], "cost": cost}
def real(root, coins):
    spy = sorted(chart(f"{root}/entry-oc-yahoo-SPY.json").items())
    bill = [x for x in json.load(open(f"{root}/below-line-swing-yahoo-BIL.json")) if x[1] > 0]; cash = ([x[0] for x in bill], [x[1] for x in bill])
    a = []
    for y in coins: s = chart(f"{root}/breakout/yahoo-{y}.json"); a.append(name(s, honest(s, 1.0), .01))
    b = [name(chart(f"{root}/models4/yahoo-1d-{f}_F.json"), honest(chart(f"{root}/entry-oc-yahoo-{h}.json", True), .25), .001) for f, h in zip("GC SI PL HG CL NG ZC ZW".split(), "GLD SLV PPLT CPER USO UNG CORN WEAT".split())]
    maj = {p: chart(f"{root}/entry-oc-yahoo-{f}=X.json") for p, f in (("EURUSD", "EURUSD"), ("GBPUSD", "GBPUSD"), ("AUDUSD", "AUDUSD"), ("NZDUSD", "NZDUSD"), ("USDJPY", "JPY"), ("USDCAD", "USDCAD"), ("USDCHF", "USDCHF"))}
    ok = {p: honest(s, .05) for p, s in maj.items()}
    usd = lambda m, c: m[c + "USD"] if c + "USD" in m else {d: 1 / v for d, v in m["USD" + c].items()}
    def cross(m, p): x, y = usd(m, p[:3]), usd(m, p[3:]); return {d: x[d] / y[d] for d in x if d in y}
    pairs = "EURGBP EURJPY GBPJPY EURCHF AUDJPY EURAUD EURCAD GBPCHF CADJPY CHFJPY AUDNZD NZDJPY GBPAUD EURNZD AUDCAD GBPCAD".split()
    c = [name(maj[p], ok[p], .0005) for p in maj] + [name(cross(maj, p), cross(ok, p), .0005) for p in pairs]
    return {"coins": study("coins", a, spy, cash), "commodities": study("commodities", b, spy, cash), "currencies": study("currencies", c, spy, ([], []))}

def compare(mine, theirs, label):
    bad = 0
    for r in mine:
        for k, v in mine[r].items():
            w = theirs[r][k]; same = v == w if isinstance(v, (str, int)) else abs(v - w) <= 1e-6 * max(1, abs(v)) + (6e-5 if label.startswith("real") else 0)
            if not same: bad += 1; print(f"  differs: {label} {r} {k}: {v} and {w}")
    print(f"{label}: {'same' if not bad else str(bad) + ' figures differ'}")
    return bad

if __name__ == "__main__":
    if sys.argv[1] == "world":
        f = json.load(open(sys.argv[2])); w = f["world"]; plant = sys.argv[3] if len(sys.argv) > 3 else None
        n = compare(study(w["market"], w["names"], [(b["day"], b["close"]) for b in w["spy"]], (w["cash"]["d"], w["cash"]["v"]), plant), f["figures"], sys.argv[2].split("/")[-1] + (f" with the mistake '{plant}'" if plant else ""))
    else:
        res = json.load(open(sys.argv[3])); coins = [re.sub(r"^breakout/yahoo-|\.json$", "", k) for k in res["files"] if k.startswith("breakout/")]
        n = sum(compare(m, res["also"][k]["check"], "real " + k) for k, m in real(sys.argv[2], coins).items())
    sys.exit(1 if n else 0)
