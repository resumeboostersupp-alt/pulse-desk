"""tests3-f, second program for 2026-12-31-tests3f-drivers-tests-on-traded-prices. Written from the words of
2026-12-07-drivers-ensemble-history and -readings-history in another language than the site; no code of the site is called.
The fits run in round3f_fit.c.
usage: round3f_drivers.py rows  <plain|traded> [moved|late|peek|calendar]    every stock once: inputs and outcomes
       round3f_drivers.py judge <plain|traded> [moved|late|peek|calendar]    the fits and the figures
 moved: the split factors turned over; late: outcomes counted from a session too late; peek: the month being predicted let
 into its own fit; calendar: not a mistake but a look at a cause, with 9 January 2025 (the market was closed) taken for a session
SIG24_CACHE, SIG24_SCRATCH (the kept charts), TESTS3C_KEPT, TESTS3_PARTS, TESTS3F_SECOND (scratch), TESTS3F_FIT
TESTS3F_ONLY=readings: the card's readings alone, without the model; TESTS3F_EVERY=10: every tenth stock, to measure the memory"""
import array, bisect, datetime, glob, gzip, json, math, os, subprocess, sys
from collections import defaultdict
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "../../sig24/second")]
import bars
from round3f_common import KEPT, MINE, factors, key, splits
ONLY = os.environ.get("TESTS3F_ONLY") == "readings"; EVERY = int(os.environ.get("TESTS3F_EVERY", 1)); NAN = float("nan"); HS = (1, 5, 10, 30); K = 21; WIDE = K + 1 + 2 * len(HS)
FUND = {"Technology": "XLK", "Consumer Discretionary": "XLY", "Industrials": "XLI", "Health Care": "XLV", "Finance": "XLF", "Energy": "XLE", "Consumer Staples": "XLP", "Telecommunications": "XLC", "Basic Materials": "XLB", "Utilities": "XLU", "Real Estate": "XLRE"}
RULES = (("nearHigh", 1), ("farFromHigh", -1), ("up5", 1), ("illiquid", -1), ("sectorLead", 1), ("sectorLag", -1), ("reverseSplit", -1))
mean = lambda a: sum(a) / len(a); iso = lambda n: str(datetime.date(1970, 1, 1) + datetime.timedelta(days=n)); day = lambda d: datetime.date.fromisoformat(d).toordinal()
month = lambda d: int(d[:4]) * 12 + int(d[5:7]) - 1 - 2022 * 12

def sectors():
    t = subprocess.run(["git", "show", "9aa917d81:src/lib/cheap-universe-data.ts"], cwd=HERE, capture_output=True, text=True, check=True).stdout      # the list the studies ran on
    return {key(m["s"]): m.get("sec") for m in json.JSONDecoder().raw_decode(t[t.index('{"builtAt"'):])[0]["markets"]}

def places(pairs):
    """Row -> its place from 0 to 1 among the day's readings, equal ones sharing."""
    s = sorted(x for _, x in pairs); return {i: (bisect.bisect_left(s, x) + bisect.bisect_right(s, x) - 1) / 2 / (len(s) - 1) if len(s) > 1 else 0.5 for i, x in pairs}

def rows(mode, bad):
    spy = [(d, c) for d, c in json.load(open(KEPT + "below-line-swing-yahoo-SPY.json")) if d <= "2026-12-01" and c]; ses = [d for d, _ in spy]; sc = [c for _, c in spy]; si = {d: i for i, d in enumerate(ses)}
    cal = sorted(ses + ["2025-01-09"]) if bad == "calendar" else ses; ci = {d: i for i, d in enumerate(cal)}; late = 1 if bad == "late" else 0
    days = [d for d in ses if d >= "2022-03-01"][::5]; tag = mode + bad; cut = splits() if mode == "traded" else {}; sec = sectors()
    names = {key(os.path.basename(f)[19:-5]) for f in glob.glob(KEPT + "cheap-stocks-yahoo-*.json")}
    due = []      # (day it may be used: the 8th session after its date, its rows)
    for f in [] if ONLY else sorted(glob.glob(KEPT + "explosive/finra/????-??-??.json")):
        i = bisect.bisect_right(cal, os.path.basename(f)[:-5]) + 7
        if i < len(cal): due.append((cal[i], {key(k): (v[0], v[1], v[3]) for k, v in json.load(open(f))["rows"].items() if key(k) in names}))
    report = {d: next((r for u, r in reversed(due) if u <= d), {}) for d in days}
    option = {}
    for d in days:
        f = f"{KEPT}occ-lean/{d}.json.gz"
        if not ONLY and os.path.exists(f): option[d] = {key(k): v[0] / (v[0] + v[1]) for k, v in json.load(gzip.open(f))["rows"].items() if key(k) in names and (v[0] or 0) + (v[1] or 0) >= 100}
    told = defaultdict(set)      # stock -> days on the earnings calendar
    for f in [] if ONLY else glob.glob(KEPT + "earnings-swing-nasdaq/????-??-??.json"):
        q = os.path.basename(f)[:-5]
        if q >= "2022-01-01":
            for r in json.load(open(f)).get("rows") or []:
                if r.get("symbol"): told[key(r["symbol"])].add(q)
    ahead = {d: cal[ci[d] + 1:ci[d] + 11] for d in days}; behind = {d: ses[max(0, si[d] - 4):si[d] + 1] for d in days}
    fund = {}
    for f in set(FUND.values()): b = bars.one(f"{KEPT}entry-oc-yahoo-{f}.json"); fund[f] = ({q: i for i, q in enumerate(b["d"])}, b["c"])
    change = lambda c, i, k: c[i] / c[i - k] - 1 if i >= k else NAN
    lead = {(f, d, k): (change(c, at[d], k) if d in at else NAN) for f, (at, c) in fund.items() for d in days for k in (5, 20)}
    own = {(d, k): change(sc, si[d], k) for d in days for k in (5, 20)}; above = {d: float(sc[si[d]] > mean(sc[si[d] - 199:si[d] + 1])) if si[d] >= 199 else NAN for d in days}
    merged = {}
    for f in glob.glob(KEPT + "exploder-splits/yahoo-*.json"):
        try: ev = (json.load(open(f))["chart"]["result"][0].get("events") or {}).get("splits") or {}
        except Exception: continue
        merged[key(os.path.basename(f)[6:-5])] = [day(iso(v["date"] // 86400)) for v in ev.values() if v["numerator"] < v["denominator"]]
    D, who, short, calls, seen = array.array("d"), [], defaultdict(list), defaultdict(list), array.array("d"); seenN = []
    for z, (s, b) in enumerate(bars.stocks()):
        if z % EVERY: continue
        s = key(s); d, h, c, v = b["d"], b["h"], b["c"], b["v"]; n = len(c)
        if n < 80: continue
        f = factors(d, cut.get(s, []), bad == "moved"); at = {q: i for i, q in enumerate(d)}; money = [0.0]; shares = [0.0]; fd = FUND.get(sec.get(s))
        for x, y in zip(c, v): money.append(money[-1] + x * y); shares.append(shares[-1] + y)
        for g, q in enumerate(days):
            i = at.get(q)
            if i is None or i < 61 or i + 20 >= n or c[i] * f[i] < 1: continue
            dv = (money[i + 1] - money[i - 19]) / 20
            if min(abs(dv / 1e5 - 1), abs(dv / 1e6 - 1)) < 1e-6: dv = math.fsum(c[k] * v[k] for k in range(i - 19, i + 1)) / 20
            if dv < 1e5: continue
            high = c[i] / max(h[i - 251:i + 1]) - 1 if i >= 251 else NAN; r5 = change(c, i, 5); up5 = r5 >= 0.1; ret = lambda k: c[i + k + late] / c[i + late] - 1 if i + k + late < n else c[i + k] / c[i] - 1
            rel = lead[fd, q, 5] - own[q, 5] if fd else NAN; m = merged.get(s); now = day(q)
            flag = (high >= -0.05) + 2 * (high <= -0.5) + 4 * up5 + 8 * (dv < 1e6) + 16 * (rel >= 0.01) + 32 * (rel <= -0.01) + 64 * (m is not None and any(0 <= now - x <= 365 for x in m)) + 128 * (m is not None)
            seen.extend((g, flag, ret(5), ret(20))); seenN.append((s, g))
            if ONLY or dv < 1e6 or i + 30 >= n: continue
            lr = [c[k] / c[k - 1] - 1 for k in range(i - 19, i + 1)]; a = mean(lr); r20 = change(c, i, 20); usual = lambda k: (shares[k] - shares[k - 50]) / 50
            row = len(who); who.append((s, g)); r = report[q].get(s); dtc = r[2] if r else None
            if dtc is not None and 0 <= dtc < 999.99: short[g].append((row, dtc)); si3 = [0.5, float(r[1] is not None and r[0] > r[1]), 0.0]
            else: si3 = [0.5, 0.0, 1.0]
            o = option.get(q, {}).get(s)
            if o is not None: calls[g].append((row, o))
            f20 = lead[fd, q, 20] if fd else NAN; usu = usual(i); e = told.get(s, ())
            x = {"ret1": change(c, i, 1), "ret5": r5, "ret20": r20, "fromHigh": high, "above20": float(c[i] > mean(c[i - 19:i + 1])), "up5": float(up5), "vol20": (math.fsum((z - a) ** 2 for z in lr) / 19) ** 0.5}
            D.extend([*x.values(), own[q, 20], above[q], v[i] / usu if usu > 0 else NAN, float(any(usual(k) > 0 and v[k] >= 2 * usual(k) for k in range(i - 4, i + 1))), math.log(dv), *si3, 0.5, float(o is None), float(any(z in e for z in ahead[q])), float(any(z in e for z in behind[q])), f20 - own[q, 20], r20 - f20, month(q)])
            for k in HS: z = d[i + k]; D.extend((month(z) + 1, ret(k)))
    for a, col in ((short, 12), (calls, 15)):
        for g in a.values():
            for i, p in places(g).items(): D[i * WIDE + col] = p
    save = lambda nm, a: open(f"{MINE}{nm}-{tag}.bin", "wb").write(a.tobytes()); ONLY or save("drivers", D); save("readings", seen)
    for nm, a in (("readings", seenN),) if ONLY else (("drivers", who), ("readings", seenN)): open(f"{MINE}{nm}-{tag}.txt", "w").write("\n".join(sorted(f"{s}|{days[g]}" for s, g in a)))
    json.dump(days, open(f"{MINE}days-{tag}.json", "w")); print(tag, len(who), len(seenN), len(days))

def t_of(a): m = mean(a); s = (sum((x - m) ** 2 for x in a) / (len(a) - 1)) ** 0.5; return m, m / (s / len(a) ** 0.5)
def slope(p, y):
    c = defaultdict(lambda: [0, 0])
    for x, z in zip(p, y): x = min(max(x, 1e-6), 1 - 1e-6); e = c[round(math.log(x / (1 - x)), 3)]; e[0] += 1; e[1] += z
    a, b = 0.0, 0.0; soft = lambda e: e + math.log1p(math.exp(-e)) if e > 0 else math.log1p(math.exp(e)); err = lambda a, b: sum(n * soft(a + b * x) - k * (a + b * x) for x, (n, k) in c.items()); now = err(a, b)
    for _ in range(80):
        G = [0.0] * 5
        for x, (n, k) in c.items(): q = 1 / (1 + math.exp(-(a + b * x))); w = n * q * (1 - q); G[0] += k - n * q; G[1] += (k - n * q) * x; G[2] += w; G[3] += w * x; G[4] += w * x * x
        det = G[2] * G[4] - G[3] ** 2; da, db, s = (G[4] * G[0] - G[3] * G[1]) / det, (G[2] * G[1] - G[3] * G[0]) / det, 1.0
        while err(a + s * da, b + s * db) > now + 1e-9 and s > 1e-12: s /= 2
        a += s * da; b += s * db; now = err(a, b)
        if abs(s * da) + abs(s * db) < 1e-9: break
    return b

def model(mode, bad):
    tag = mode + bad; days = json.load(open(f"{MINE}days-{tag if bad != 'peek' else mode}.json")); src = f"{MINE}drivers-{tag if bad != 'peek' else mode}.bin"; f = f"{MINE}fit-{tag}.bin"
    if subprocess.run([os.environ["TESTS3F_FIT"], src, f] + (["peek"] if bad == "peek" else [])).returncode: sys.exit(3)
    o = array.array("f"); o.frombytes(open(f, "rb").read()); os.remove(f); N = len(o) // 24; M, ret = array.array("h"), [array.array("d") for _ in HS]
    with open(src, "rb") as g:
        for _ in range(N):
            r = array.array("d"); r.frombytes(g.read(8 * WIDE)); M.append(int(r[K]))
            for h in range(4): ret[h].append(r[K + 2 + 2 * h])
    out = {"rows": N, "horizons": {}, "readings": {}}
    for h, H in enumerate(HS):
        g = {k: defaultdict(list) for k in ("base", "mom")}; loss = [0.0] * 3; P, Y, cover = [], [], defaultdict(lambda: [0] * 5)
        ll = lambda p, y: -math.log(max(1e-15, p if y else 1 - p))
        for i in range(N):
            p, b, m, lo, mid, hi = o[(i * 4 + h) * 6:(i * 4 + h) * 6 + 6]
            if p != p: continue
            x = ret[h][i]; y = x > 0; P.append(p); Y.append(y); g["base"][M[i]].append((b - y) ** 2 - (p - y) ** 2); g["mom"][M[i]].append((m - y) ** 2 - (p - y) ** 2); loss[0] += ll(p, y); loss[1] += ll(b, y); loss[2] += ll(m, y)
            if lo == lo: c = cover[M[i]]; c[0] += 1; c[1] += lo <= x <= hi; c[2] += x < lo; c[3] += x > hi; c[4] += x < mid
        ms = sorted(g["base"]); half = ms[len(ms) // 2]; z = {"n": len(P), "months": len(ms), "slope": slope(P, Y)}
        for k in g: a = [mean(g[k][q]) for q in ms]; av, t = t_of(a); z[k] = {"mean": av, "t": t, "p": math.erfc(abs(t) / 2 ** 0.5), "halves": [mean(a[:len(a) // 2]), mean(a[len(a) // 2:])]}
        band = lambda ok: (lambda c: [c[j] / c[0] for j in range(1, 5)])([sum(cover[q][j] for q in ms if ok(q)) for j in range(5)]); z["range"] = {"all": band(lambda q: True), "early": band(lambda q: q < half), "late": band(lambda q: q >= half)}
        z["calibrated"] = all(0.76 <= r[0] <= 0.84 and 0.07 <= r[1] <= 0.13 and 0.07 <= r[2] <= 0.13 and 0.45 <= r[3] <= 0.55 for r in z["range"].values()); z["sharper"] = loss[0] < min(loss[1:]); out["horizons"][H] = z
    zs = list(out["horizons"].values()); order = sorted(range(4), key=lambda i: -max(zs[i]["base"]["p"], zs[i]["mom"]["p"])); low = 1.0
    for r, i in enumerate(order): z = zs[i]; low = min(low, max(z["base"]["p"], z["mom"]["p"]) * 4 / (4 - r)); z["passed"] = z["sharper"] and low < 0.05 and 0.8 <= z["slope"] <= 1.25 and all(x > 0 for k in ("base", "mom") for x in [z[k]["mean"], *z[k]["halves"]])
    return out

def judge(mode, bad):
    tag = mode + bad; out = {"readings": {}} if ONLY else model(mode, bad)
    if bad != "peek":
        a = array.array("d"); a.frombytes(open(f"{MINE}readings-{tag}.bin", "rb").read()); by = defaultdict(list)
        for i in range(0, len(a), 4): by[int(a[i])].append((int(a[i + 1]), a[i + 2], a[i + 3]))
        for j, (nm, lean) in enumerate(RULES):
            cells = {}
            for w, H in ((1, 5), (2, 20)):
                x, count = [], 0
                for g in sorted(by):
                    pool = [u for u in by[g] if nm != "reverseSplit" or u[0] & 128]; hit = [u[w] for u in pool if u[0] >> j & 1]
                    if len(hit) >= 5: count += len(hit); x.append((g, lean * (mean(hit) - mean([u[w] for u in pool]))))
                e = [y for _, y in x]; m, t = bars.newey_west(e, 0 if H == 5 else 3); _, tn = bars.newey_west([y - 0.005 for y in e], 0 if H == 5 else 3); k = len(e) // 2; cells[H] = {"dates": len(e), "flagged": count, "gross": m, "t": t, "tNet": tn, "halves": [mean(e[:k]), mean(e[k:])]}
            good = lambda cost, s: any(c["dates"] >= 60 and s * c["gross"] - cost > 0 and s * (c["tNet"] if cost else c["t"]) >= 3 and min(s * q - cost for q in c["halves"]) > 0 for c in cells.values())
            out["readings"][nm] = {"cells": cells, "verdict": "too few to tell" if max(c["dates"] for c in cells.values()) < 60 else "passed" if good(0.005, 1) else "passed in part" if good(0, 1) else "points the other way" if good(0, -1) else "no edge"}
    json.dump(out, open(f"{MINE}judge-{tag}.json", "w"), indent=1); print(json.dumps(out)[:5000])

if __name__ == "__main__": {"rows": rows, "judge": judge}[sys.argv[1]](sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "")
