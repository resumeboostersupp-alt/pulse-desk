"""tests3-e, second program for 2026-12-31-tests3e-sharp-rise-tests-on-traded-prices. Written from the entries' words in
another language than the site; it reads the kept charts, FINRA reports, the site's list of stocks (names and sectors) and
the price store's splits itself. No code of the site is called. The fits run in round3d_fit.c, the squeeze rows of part 6
come from round3d_squeeze.py's `rows`.
usage: round3e_rise.py rows  <plain|traded> [moved|late|level|calendar]    every stock once: readings, signs and outcomes
       round3e_rise.py judge <plain|traded> [moved|late|level]    the figures of parts 1 to 5
       round3e_rise.py squeeze <plain|traded> [moved|late]        part 6
 moved: the split factors turned over; late: outcomes counted from a session too late; level: the score's price condition
 left on the saved price; calendar: not a mistake but a look at a cause: the report dates counted as the site counts them,
 with 9 January 2025 (the market was closed) taken for a session
SIG24_CACHE, SIG24_SCRATCH, SIG24_FINRA, TESTS3C_KEPT (the kept cache), TESTS3_PARTS, TESTS3E_SECOND (scratch), TESTS3E_SQUEEZE (rows of round3d_squeeze.py), TESTS3D_FIT"""
import array, bisect, datetime, glob, gzip, json, math, os, re, subprocess, sys
from collections import defaultdict
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sig24/second"))
import bars
MINE = os.environ["TESTS3E_SECOND"].rstrip("/") + "/"; os.makedirs(MINE, exist_ok=True); NAN = float("nan")
key = lambda s: s.strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")
FUND = {"Technology": "XLK", "Consumer Discretionary": "XLY", "Industrials": "XLI", "Health Care": "XLV", "Finance": "XLF", "Energy": "XLE", "Consumer Staples": "XLP", "Telecommunications": "XLC", "Basic Materials": "XLB", "Utilities": "XLU", "Real Estate": "XLRE"}
mean = lambda a: sum(a) / len(a)
def sd(a): m = mean(a); return (sum((x - m) ** 2 for x in a) / (len(a) - 1)) ** 0.5
def tstat(a):
    if len(a) < 2: return (mean(a) if a else None), None
    s = sd(a); return mean(a), mean(a) / (s / len(a) ** 0.5) if s > 0 else None

def splits():
    iso = lambda n: str(datetime.date(1970, 1, 1) + datetime.timedelta(days=n)); out = {}
    for f in glob.glob(os.environ["TESTS3_PARTS"].rstrip("/") + "/c5-*.json.gz"):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf"): continue
            out[key(x["s"])] = [(d, z) for d, z in sorted((iso(n), float(z)) for n, z in zip(x["d"], x["sf"]) if z and z > 0 and z != 1) if d <= "2026-12-01"]
    return out

def listed():
    t = subprocess.run(["git", "show", "9aa917d81:src/lib/cheap-universe-data.ts"], cwd=os.path.dirname(os.path.abspath(__file__)), capture_output=True, text=True, check=True).stdout      # the list the studies ran on
    j = json.JSONDecoder().raw_decode(t[t.index('{"builtAt"'):])[0]
    return {key(m["s"]): (m.get("sec") or None, m.get("ind") or None) for m in j["markets"]}

def reports(ses):
    """Usable day -> stock -> days to cover: the 8th session after the report's date."""
    out = {}
    for f in sorted(glob.glob(os.environ["SIG24_FINRA"].rstrip("/") + "/*.json")):
        i = bisect.bisect_right(ses, os.path.basename(f)[:-5]) + 7
        if i < len(ses) and ses[i] <= "2026-12-01": out[ses[i]] = {key(k): v[3] for k, v in json.load(open(f))["rows"].items() if v[3] is not None and 0 <= v[3] < 999.99}
    return out

# one line a stock-day of the score's studies: 14 readings (as numbered in the score's entry), then the signs and outcomes
READ = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]
SIGNS = ["N1", "N2", "N3", "N4", "rise3", "rsSpy", "rsFund", "rsAcc", "lead20", "rocAcc", "r10", "macd", "R5", "mom", "D1", "D3", "D4", "r20"]
OUT = ["UP25_10", "UP50_20", "EXPLODE60", "DOWN25_10"]
WIDE = len(READ) + len(SIGNS) + 2 * len(OUT)      # an outcome is 0, 1 or -1 (not known), then the day it was known (days since 1970)
num = lambda d: datetime.date.fromisoformat(d).toordinal() - 719163

def readings(c, v, i, spy, fund, level):
    x = c[i]; year = c[i - 249:i + 1]; hi = max(year); at = i - year[::-1].index(hi); lr = [math.log(c[k] / c[k - 1]) for k in range(i - 19, i + 1)]; m20 = c[i - 19:i + 1]
    day = [c[k] / c[k - 1] - 1 for k in range(i - 19, i + 1)]; old = sum(c[k] * v[k] for k in range(i - 64, i - 4)) / 60
    pairs = [(c[k] / c[k - 1] - 1, spy[k] / spy[k - 1] - 1) for k in range(i - 119, i + 1) if spy[k] and spy[k - 1]]; beta = NAN
    if len(pairs) >= 100:
        ma, mb = mean([a for a, _ in pairs]), mean([b for _, b in pairs]); vm = sum((b - mb) ** 2 for _, b in pairs)
        if vm > 0: beta = sum((a - ma) * (b - mb) for a, b in pairs) / vm
    r20 = x / c[i - 20] - 1
    return [r20, x / c[i - 60] - 1, c[i - 20] / c[i - 250] - 1, 1 - x / hi, x / min(year) - 1, 1 - min(c[at:i + 1]) / hi, sd(lr), sum(c[k] * v[k] for k in range(i - 4, i + 1)) / 5 / old if old > 0 else NAN,
            max(day), sum(c[k] > c[k - 1] for k in range(i - 19, i + 1)), level, r20 - (fund[i] / fund[i - 20] - 1) if fund and fund[i] and fund[i - 20] else NAN, beta, (max(m20) - min(m20)) / x]

def widths(c):
    out = [NAN] * len(c)
    for i in range(19, len(c)):
        w = c[i - 19:i + 1]; m = sum(w) / 20; out[i] = 4 * (sum((x - m) ** 2 for x in w) / 20) ** 0.5 / m
    return out

def ema(a, n):
    k, e, out = 2 / (n + 1), a[0], []
    for x in a: e += k * (x - e); out.append(e)
    return out

def signs(c, v, i, w, hist, spy, fund):
    avg = lambda a, b: sum(v[a:b + 1]) / (b - a + 1)
    coiled = lambda j: sum(x <= w[j] for x in w[j - 249:j + 1]) / 250 <= 0.1 if j >= 268 else None
    r = lambda n, j=None: c[(j or i)] / c[(j or i) - n] - 1
    def rel(s, n, j=None): j = j or i; return s[j] / s[j - n] - 1 if s and s[j] and s[j - n] else NAN
    top = c[i] > max(c[i - 20:i]); past = [coiled(j) for j in range(i - 10, i)]
    n2 = -1 if all(x is None for x in past) else int(top and any(past))
    slow = avg(i - 64, i - 5); fast = avg(i - 4, i); y = avg(i - 249, i); z = [avg(i - 4 - n, i - 5) for n in (20, 50, 100)]
    dv = [c[k] * v[k] for k in range(i - 39, i + 1)]; low = min(c[i - 10:i + 1]); lead = r(20) - rel(spy, 20)
    return [int(coiled(i)), n2, int(fast >= 1.5 * slow and abs(r(5)) < 0.03 and abs(r(20)) < 0.05) if slow > 0 else -1, int(c[i] >= 0.95 * max(c[i - 249:i + 1]) and avg(i - 19, i) <= 0.8 * y) if y > 0 else -1,
            max(c[k] / c[k - 1] - 1 for k in (i - 2, i - 1, i)), r(63) - rel(spy, 63), r(63) - rel(fund, 63), lead - (r(20, i - 20) - rel(spy, 20, i - 20)), lead, r(10) - r(10, i - 10), r(10),
            int(hist[i] > 0 and hist[i] > hist[i - 3]), (int(all(fast >= 1.5 * q for q in z) and sum(dv[20:]) >= 1.25 * sum(dv[:20])) if min(z) > 0 and sum(dv[:20]) > 0 else -1), c[i - 21] / c[i - 252] - 1 if i >= 252 else NAN,
            int(c[i] > mean(c[i - 199:i + 1])), int(c[i] >= 0.85 * max(c[i - 59:i + 1])), int(c[i] < 1.25 * low), r(20)]

def rows(mode, bad):
    spyc = bars.spy(); ses = sorted(spyc); rep = reports(sorted(ses + ["2025-01-09"]) if bad == "calendar" else ses); cut = splits() if mode == "traded" else {}; who = listed(); late = 1 if bad == "late" else 0
    fund = {}
    for f in set(FUND.values()): b = bars.one(os.environ["TESTS3C_KEPT"].rstrip("/") + f"/exploder/yahoo-{f}.json"); fund[f] = dict(zip(b["d"], b["c"]))
    master = [d for d in ses if "2021-12-02" <= d <= "2026-12-01"]; grid = {master[s]: k for k, s in enumerate(range(250, len(master) - 60, 10))}
    heads = [d for d in ses if d >= "2022-01-03"]; lastok = len(ses) - 21; first = ses.index(heads[0]); head = {ses[k]: q for q, k in enumerate(range(first, lastok + 1, 5))}
    ends = {d for d, e in zip(ses, ses[1:]) if d[:7] != e[:7]}; score, scoreN, exits, exitN = array.array("d"), [], array.array("d"), []
    uni = {h: defaultdict(lambda: [0, 0.0]) for h in (5, 10, 21)}; short, big, gaps, header = [], [], [], array.array("d")
    for s, b in bars.stocks():
        s = key(s); d, o, h, l, c, v = b["d"], list(b["o"]), list(b["h"]), list(b["l"]), list(b["c"]), list(b["v"]); n = len(c)
        if n < 80: continue
        f = [1.0] * n
        for q, z in cut.get(s, []):
            for k in range(bisect.bisect_left(d, q)): f[k] *= z
        if bad == "moved": f = [1 / x for x in f]
        px = [a * z for a, z in zip(c, f)]; saved = px if bad != "level" else c; sec, ind = who.get(s, (None, None))
        dv = [0.0] * n; run = 0.0
        for k in range(n): run += c[k] * v[k] - (c[k - 20] * v[k - 20] if k >= 20 else 0); dv[k] = run / 20
        ok = [k >= 61 and px[k] >= 1 and dv[k] >= 1e6 for k in range(n)]; ret = lambda k, q: c[k + q + late] / c[k + late] - 1 if k + q + late < n else None
        for q in (5, 10, 21):
            U = uni[q]
            for k in range(61, n - q):
                if ok[k] and (q == 5 or d[k] in rep or (q == 21 and d[k] in ends)):
                    x = ret(k, q)
                    if x is not None: a = U[d[k]]; a[0] += 1; a[1] += x
        for k in range(62, n - 5):
            if ok[k - 1] and o[k] / c[k - 1] - 1 >= 0.04:
                m = sum(v[k - 20:k]) / 20
                if m > 0 and ret(k, 5) is not None: gaps.append((d[k], v[k] / m, ret(k, 5)))
        at = {q: k for k, q in enumerate(d)}
        for q in ends:
            k = at.get(q)
            if k is not None and ok[k] and k + 21 < n and ret(k, 21) is not None: big.append((q, max(c[j] / c[j - 1] - 1 for j in range(k - 20, k + 1)), s, ret(k, 21)))
        for q in rep:
            k = at.get(q)
            if k is not None and ok[k] and k + 21 < n and s in rep[q]: short.append((q, rep[q][s], s, ret(k, 10)))
        if n >= 260:
            for q, g in head.items():
                k = at.get(q)
                if k is None or k < 252 or px[k] < 1 or dv[k] < 1e6 or k + 5 >= n: continue
                hi, lo = max(h[k - 251:k + 1]), min(l[k - 251:k + 1]); j = k - 1
                while j >= 0 and d[j][:4] == d[k][:4]: j -= 1
                m = sum(v[k - 30:k]) / 30
                header.extend([g, (c[k] - l[k]) / (h[k] - l[k]) if h[k] > l[k] else NAN, v[k] / m if m > 0 else NAN, c[k] / c[k - 1] - 1, (c[k] - lo) / (hi - lo) if hi > lo else NAN, c[k] / c[j] - 1 if j >= 0 else NAN, *[NAN if ret(k, z) is None else ret(k, z) for z in (5, 20)]])
        if n < 271: continue
        spy = [spyc.get(q) for q in d]; fd = fund.get(FUND.get(sec)); fd = [fd.get(q) for q in d] if fd else None; w = hist = None
        reached = lambda k, H, m: -1 if k + H >= n else int(any((c[j] / c[k] - 1 >= m) if m > 0 else (c[j] / c[k] - 1 <= m) for j in range(k + 1 + late, min(n, k + H + 1 + late))))
        for q in rep:
            k = at.get(q)
            if k is None or k < 270 or px[k] < 1 or dv[k] < 1e6 or q < "2022-12-01": continue
            if w is None: w = widths(c); a, z = ema(c, 12), ema(c, 26); line = [x - y for x, y in zip(a, z)]; hist = [x - y for x, y in zip(line, ema(line, 9))]
            y = [reached(k, 10, 0.25), reached(k, 20, 0.5), reached(k, 60, 0.5), reached(k, 10, -0.25)]
            score.extend(readings(c, v, k, spy, fd, saved[k]) + signs(c, v, k, w, hist, spy, fd) + y + [num(d[k + H]) if k + H < n else 0 for H in (10, 20, 60, 10)]); scoreN.append((s, q, ind))
        if s in who:
            for q, g in grid.items():
                k = at.get(q)
                if k is None or k < 250 or k + 60 >= n or px[k] < 1 or dv[k] < 1e6: continue
                p = [c[j] / c[k] for j in range(k + 1 + late, min(n, k + 61 + late))]; top, arms, half = 1.0, {}, None      # one path, five ways out
                for x in p:
                    top = max(top, x)
                    if "trail" not in arms and x / top <= 0.8: arms["trail"] = x
                    if "stop" not in arms and x <= 0.85: arms["stop"] = x
                    if "target" not in arms and (x >= 1.5 or x <= 0.8): arms["target"] = x
                    if half is None and "trail" not in arms and x >= 1.3: half = x
                end = p[-1]; tr = arms.get("trail", end); keep = 0.9975 ** 2
                exits.extend(readings(c, v, k, spy, fd, saved[k]) + [g, max(p) >= 1.5, min(p) <= 0.6] + [keep * x - 1 for x in (end, tr, arms.get("stop", end), arms.get("target", end), tr if half is None else (half + tr) / 2)]); exitN.append((s, q))
    tag = mode + (bad or ""); save = lambda nm, a: open(f"{MINE}rise-{nm}-{tag}.bin", "wb").write(a.tobytes()); save("score", score); save("exits", exits); save("header", header)
    json.dump({"scoreN": scoreN, "exitN": exitN, "grid": sorted(grid, key=grid.get), "head": sorted(head, key=head.get), "short": short, "big": big, "gaps": gaps, "uni": {q: dict(a) for q, a in uni.items()}}, open(f"{MINE}rise-{tag}.json", "w"))
    print(tag, len(scoreN), len(exitN), len(header) // 8, len(short), len(big), len(gaps))

# ---- the older score, frozen: weights as in the score's own file, read as figures
def weights():
    t = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../src/lib/exploder-score.ts")).read()
    return float(re.search(r"EXPLODER_INTERCEPT = (-?[\d.]+)", t).group(1)), {int(a): [float(x) for x in b.split(",")] for a, b in re.findall(r"^  (\d+): \[([^\]]+)\]", t, re.M)}

def fifths(a):
    """1 to 5 within one day, equal readings share a place; None without a reading."""
    s = sorted(x for x in a if x == x); n = len(s)
    return [None if x != x else 1 + min(4, math.floor(5 * ((bisect.bisect_left(s, x) + bisect.bisect_right(s, x) - 1) / 2 + 0.5) / n)) for x in a]

def scored(D, wide, days):
    """The score of every row, and its price fifth; days: day -> row numbers."""
    base, W = weights(); out = [0.0] * (len(D) // wide); price = [0] * len(out)
    for day, ids in days.items():
        for i in ids: out[i] = base + W[30][int(day[5:7]) - 1]
        for j, num_ in enumerate(READ):
            for i, g in zip(ids, fifths([D[i * wide + j] for i in ids])):
                if g: out[i] += W[num_][g - 1]
                if num_ == 12: price[i] = g
    return out, price

def monthly(pairs):
    m = defaultdict(list)
    for q, x in pairs: m[q[:7]].append(x)
    return {k: mean(a) for k, a in sorted(m.items())}

def clustered(months, x):
    """Mean of x and its z, whole months together."""
    m = mean(x); a = defaultdict(float)
    for k, y in zip(months, x): a[k] += y - m
    return m, m / (sum(z * z for z in a.values()) ** 0.5 / len(x))

def top_fifth(a, share=0.2):
    s = sorted((x for x in a if x == x), reverse=True); line = s[max(1, math.floor(len(s) * share)) - 1]; return [None if x != x else x >= line for x in a]

def judge(mode, bad):
    tag = mode + (bad or ""); J = json.load(open(f"{MINE}rise-{tag}.json"))
    def load(nm): a = array.array("d"); a.frombytes(open(f"{MINE}rise-{nm}-{tag}.bin", "rb").read()); return a
    out = {"mode": mode, "bad": bad}; uni = {int(q): {d: x[1] / x[0] for d, x in a.items()} for q, a in J["uni"].items()}
    # part 1
    def tenth(obs, U):
        by = defaultdict(list); got = []
        for q, x, s, r in obs: by[q].append((-x, s, r))
        for q, a in by.items():
            if len(a) >= 100: got += [(q, r - U[q]) for _, _, r in sorted(a)[:len(a) // 10] if r is not None]
        return dict(zip(("effect", "t"), tstat(list(monthly(got).values()))), n=len(got))
    out["shorted"] = tenth(J["short"], uni[10]); out["bigday"] = tenth(J["big"], uni[21])
    hi, lo = [monthly([(q, r - uni[5][q]) for q, x, r in J["gaps"] if f(x)]) for f in (lambda x: x >= 3, lambda x: x < 1.5)]; out["gaps"] = dict(zip(("effect", "t"), tstat([hi[m] - lo[m] for m in hi if m in lo])), n=len(J["gaps"]))
    # part 5
    H = load("header"); rowsH = defaultdict(list)
    for i in range(0, len(H), 8): rowsH[int(H[i])].append(H[i + 1:i + 8])
    flags = defaultdict(lambda: ([], [])); LINES = (("dayRange", 0, 0.8, 0.2), ("volume", 1, 2, 0.5), ("dayChange", 2, 0.05, -0.05), ("yearRange", 3, 0.8, 0.2)); out["header"] = {}
    for g, a in rowsH.items():
        day = J["head"][g]; ranked = sorted((x for x in a if x[4] == x[4]), key=lambda x: x[4]); place = {id(x): k / len(ranked) for k, x in enumerate(ranked)}
        for q, z in ((5, 5), (20, 6)):
            r = [x for x in a if x[z] == x[z]]
            if not r: continue
            m = mean([x[z] for x in r]); up = mean([x[z] > 0 for x in r])
            for nm, j, top, low in LINES + (("ytd", None, 0.8, 0.2),):
                for side in ("top", "bottom"):
                    val = (lambda x: x[j]) if j is not None else (lambda x: place.get(id(x), NAN))
                    hit = [x[z] for x in r if (val(x) >= top if side == "top" else (val(x) < low if j is None else val(x) <= low))]
                    if hit: e = flags[f"{nm}-{side} {q}"]; e[0].extend((day, x - m) for x in hit); e[1].append(mean([x > 0 for x in hit]) - up)
    for k, (e, ups) in flags.items():
        m = monthly(e); lag = 3 if k.endswith(" 5") else 6; av, t = bars.newey_west(list(m.values()), lag); a, b = mean([x for q, x in m.items() if q < "2024-07"]), mean([x for q, x in m.items() if q >= "2024-07"]); s = 1 if av > 0 else -1
        out["header"][k] = {"n": len(e), "mean": av, "t": t, "pass": abs(av) > 0.005 and abs(t) >= 3 and a * s > 0.0025 and b * s > 0.0025 and mean(ups) * s >= 0.03}
    del H, rowsH, flags
    # part 4
    E = load("exits"); W = len(READ) + 8; names = J["exitN"]; days = defaultdict(list)
    for i, (_, q) in enumerate(names): days[q].append(i)
    sc, price = scored(E, W, days); n = len(J["grid"]); lastS = n // 2 - 1; out["exits"] = {}; g = lambda i, k: E[i * W + len(READ) + k]
    for nm, f in (("search", lambda p: p <= lastS), ("check", lambda p: (p - lastS) * 10 > 60)):
        ids = [i for i in range(len(names)) if f(g(i, 0))]; pick = sorted(ids, key=lambda i: (-sc[i], names[i]))[:len(ids) // 10]; rate = lambda a: {"n": len(a), "up": mean([g(i, 1) for i in a]), "down": mean([g(i, 2) for i in a])}
        r = {"all": rate(ids), "picks": rate(pick), "hold": mean([g(i, 3) for i in pick]), "holdAll": mean([g(i, 3) for i in ids])}
        for k, arm in enumerate(("TRAIL", "STOP", "TARGET", "HALF")): m, z = clustered([names[i][1][:7] for i in pick], [g(i, 4 + k) - g(i, 3) for i in pick]); r[arm] = {"diff": m, "z": z}
        if nm == "check": r["fifths"] = [rate([i for i in ids if price[i] == q]) for q in range(1, 6)]; open(f"{MINE}picks-{tag}.txt", "w").write("\n".join(sorted("|".join(names[i]) for i in pick)))
        out["exits"][nm] = r
    del E
    # parts 2 and 3
    D = load("score"); names = J["scoreN"]; N = len(names); days = defaultdict(list); X = {k: len(READ) + j for j, k in enumerate(SIGNS)}; Y = {k: len(READ) + len(SIGNS) + j for j, k in enumerate(OUT)}
    for i, (_, q, _) in enumerate(names): days[q].append(i)
    days = {q: a for q, a in sorted(days.items()) if len(a) >= 300}; sc, _ = scored(D, WIDE, days); g = lambda i, k: D[i * WIDE + X[k]]; y = lambda i, t: D[i * WIDE + Y[t]]; known = lambda i, t: D[i * WIDE + Y[t] + len(OUT)]
    F = {k: [None] * N for k in ("N1", "N2", "N3", "N4", "N5", "R1", "R2", "R3", "R4", "R5", "R11")}
    for q, a in days.items():
        for k in ("N1", "N2", "N3", "N4", "R5"):
            for i in a: x = g(i, k); F[k][i] = None if x < 0 else x > 0
        for k, col, share in (("R1", "rsSpy", 0.2), ("R2", "rsFund", 0.2), ("R3", "rsAcc", 0.2), ("R4", "rocAcc", 0.2), ("R11", "mom", 0.1)):
            for i, x in zip(a, top_fifth([g(i, col) for i in a], share)): F[k][i] = x
        for i in a:
            if F["R3"][i]: F["R3"][i] = g(i, "lead20") > 0
            if F["R4"][i]: F["R4"][i] = g(i, "r10") > 0 and g(i, "macd") > 0
        ind = defaultdict(list)
        for i in a:
            if names[i][2]: ind[names[i][2]].append(i)
        for b in ind.values():
            if len(b) < 3: continue
            hot = sum(g(i, "rise3") >= 0.2 for i in b)
            for i in b: F["N5"][i] = hot - (g(i, "rise3") >= 0.2) > 0 and g(i, "rise3") < 0.1
    B = [num(x) for x in ("2022-12-01", "2024-06-01", "2025-06-01", "2026-01-01")]; dayno = {q: num(q) for q in days}
    inside = lambda i, t, p: y(i, t) >= 0 and (lambda q, e: (B[0] <= q < B[1] and e < B[1]) if p == 0 else (B[1] <= q < B[2] and e < B[2]) if p == 1 else q >= B[2])(dayno[names[i][1]], known(i, t))
    def matched(k, t, p):
        m = defaultdict(lambda: [0.0, 0]); count = 0
        for q, a in days.items():
            a = [i for i in a if inside(i, t, p) and F[k][i] is not None]; s = sorted(sc[i] for i in a); cell = defaultdict(lambda: [0, 0, 0, 0])
            for i in a: z = cell[min(9, 10 * bisect.bisect_left(s, sc[i]) // len(s))]; e = 0 if F[k][i] else 2; z[e] += 1; z[e + 1] += y(i, t); count += e == 0
            for f, fy, u, uy in cell.values():
                if f and u: z = m[q[:7]]; z[0] += f * (fy / f - uy / u); z[1] += f
        av, tt = tstat([a / b for a, b in m.values()]); return {"n": count, "months": len(m), "mean": av, "t": tt}
    out["signs"] = {}; good = lambda x, line: x["mean"] is not None and x["mean"] > 0 and x["t"] is not None and x["t"] >= line
    for k in F:
        for t in OUT[:3]:
            a, b = matched(k, t, 0), matched(k, t, 1); out["signs"][f"{k} {t}"] = {"search": a, "check": b, "verdict": "TOO FEW" if a["n"] < 100 or a["months"] < 6 else "NOT CARRIED" if not good(a, 2) else "TOO FEW" if b["n"] < 50 else "CONFIRMED" if good(b, 1.65) else "NOT REPEATED"}
    def run(ids, t, uses):
        a = array.array("d")
        for i in ids:
            q, e = dayno[names[i][1]], known(i, t); a.extend([round(sc[i], 6)] + [1.0 if F[k][i] else 0.0 for k in uses] + [0 if q < B[2] else 1 if q < B[3] else 2, 1 if e < B[2] else 2 if e < B[3] else 9, y(i, t)])
        f = f"{MINE}fit-{tag}"; open(f + ".in", "wb").write(a.tobytes()); subprocess.run([os.environ["TESTS3D_FIT"], f + ".in", str(1 + len(uses)), "1e-6", f + ".out"], check=True, capture_output=True)
        o = array.array("d"); o.frombytes(open(f + ".out", "rb").read()); return o[0::2], o[1::2]
    def slope(p, yy):
        c = defaultdict(lambda: [0, 0])
        for x, z in zip(p, yy): x = min(max(x, 1e-6), 1 - 1e-6); e = c[round(math.log(x / (1 - x)), 4)]; e[0] += 1; e[1] += z
        a, b = 0.0, 1.0; err = lambda a, b: sum(n * (e + math.log1p(math.exp(-e)) if e > 0 else math.log1p(math.exp(e))) - k * e for x, (n, k) in c.items() for e in (a + b * x,)); now = err(a, b)
        for _ in range(60):
            G = [0.0] * 5
            for x, (n, k) in c.items(): q = 1 / (1 + math.exp(-(a + b * x))); w = n * q * (1 - q); G[0] += k - n * q; G[1] += (k - n * q) * x; G[2] += w; G[3] += w * x; G[4] += w * x * x
            det = G[2] * G[4] - G[3] ** 2; da, db, s = (G[4] * G[0] - G[3] * G[1]) / det, (G[2] * G[1] - G[3] * G[0]) / det, 1.0
            while err(a + s * da, b + s * db) > now + 1e-9 and s > 1e-12: s /= 2
            a += s * da; b += s * db; now = err(a, b)
            if abs(s * da) + abs(s * db) < 1e-9: break
        return b
    out["models"] = {}
    for model, pool in (("v2", ("N1", "N2", "N3", "N4", "N5")), ("v3", ("R1", "R2", "R3", "R4", "R5", "R11"))):
        for t in OUT[:3]:
            uses = [k for k in pool if out["signs"][f"{k} {t}"]["verdict"] == "CONFIRMED"]; ids = [i for a in days.values() for i in a if y(i, t) >= 0]
            old, base = run(ids, t, []); new = run(ids, t, uses)[0] if uses else old; J2 = [q for q, i in enumerate(ids) if inside(i, t, 2)]; yy = [y(ids[q], t) for q in J2]
            def gain(ref):
                m = list(monthly((names[ids[q]][1], (ref[q] - z) ** 2 - (new[q] - z) ** 2) for q, z in zip(J2, yy)).values()); h = len(m) // 2; av, tt = tstat(m); return {"mean": av, "t": tt, "early": mean(m[:h]), "late": mean(m[h:]), "months": len(m)}
            by = defaultdict(list)
            for q in J2: by[names[ids[q]][1]].append(q)
            def top(p):
                r = []
                for a in by.values():
                    if len(a) < 100: continue
                    b = sorted(a, key=lambda q: (-p(q), names[ids[q]][0]))[:20]; dn = [y(ids[q], "DOWN25_10") for q in b if y(ids[q], "DOWN25_10") >= 0]; r.append((mean([y(ids[q], t) for q in b]), mean(dn)))
                return [mean([x[0] for x in r]), mean([x[1] for x in r])]
            out["models"][f"{model} {t}"] = {"uses": uses, "n": len(J2), "over": gain(old) if uses else None, "base": gain(base), "slope": slope([new[q] for q in J2], yy), "top": top(lambda q: new[q]), "topOld": top(lambda q: sc[ids[q]])}
    out["sides"] = {}
    for k, f in (("D1", lambda i: g(i, "D1") > 0), ("D2", lambda i: g(i, "rsSpy") > 0), ("D3", lambda i: g(i, "D3") > 0), ("D4", lambda i: g(i, "D4") > 0), ("D6", lambda i: g(i, "r20") > 0)):
        res = []
        for p in (0, 1):
            m = defaultdict(lambda: [0.0, 0])
            for q, a in days.items():
                a = sorted(a, key=lambda i: (-sc[i], names[i][0]))[:len(a) // 10]; a = [i for i in a if inside(i, "UP25_10", p) and inside(i, "DOWN25_10", p)]; A, U = [i for i in a if f(i)], [i for i in a if not f(i)]
                if A and U: net = lambda s: mean([y(i, "UP25_10") - y(i, "DOWN25_10") for i in s]); z = m[q[:7]]; z[0] += (net(A) - net(U)) * len(A); z[1] += len(A)
            res.append(dict(zip(("mean", "t"), tstat([a / b for a, b in m.values()]))))
        out["sides"][k] = {"search": res[0], "check": res[1], "carried": good(res[0], 2)}
    out["rows"] = sum(len(a) for a in days.values()); open(f"{MINE}rise-list-{tag}.txt", "w").write("\n".join(sorted(f"{names[i][0]}|{q}" for q, a in days.items() for i in a)))
    json.dump(out, open(f"{MINE}rise-judge-{tag}.json", "w"), indent=1); print(json.dumps(out)[:6000])

# ---- part 6
def squeeze(mode, bad):
    tag = mode + (bad or ""); F = os.environ["TESTS3E_SQUEEZE"].rstrip("/") + "/"; J = json.load(open(f"{F}rows-{tag}.json")); names = J["names"]; D = array.array("d"); D.frombytes(open(f"{F}rows-{tag}.bin", "rb").read()); C = len(D) // len(names)
    DTC, RV, BRK, RISE, MISS, NET, E10, D25 = 1, 7, 9, 16, 17, 32, 26, 34; month = lambda q: int(q[:4]) * 12 + int(q[5:7]) - 1 - 24264; by = defaultdict(list)      # the columns of round3d_squeeze.py's rows
    for i, (_, q) in enumerate(names): by[q].append(i)
    by = {q: a for q, a in by.items() if len(a) >= 100}; rank = {}
    for a in by.values(): s = sorted(D[i * C + DTC] for i in a); rank.update((i, ((bisect.bisect_left(s, D[i * C + DTC]) + bisect.bisect_right(s, D[i * C + DTC]) - 1) / 2) / (len(s) - 1)) for i in a)
    r = lambda x, k: math.floor(x * k + 0.5) / k; ids = sorted(rank, key=lambda i: names[i][1]); a = array.array("d")
    for i in ids: z = D[i * C:(i + 1) * C]; a.extend([r(rank[i], 10), r(z[RISE], 1e4), z[MISS], z[BRK], z[RV], month(names[i][1]), z[E10] - 24264, z[NET]])
    f = f"{MINE}sq-{tag}"; open(f + ".in", "wb").write(a.tobytes()); subprocess.run([os.environ["TESTS3D_FIT"], f + ".in", "5", "1", f + ".out"], check=True, capture_output=True); o = array.array("d"); o.frombytes(open(f + ".out", "rb").read())
    got = {}
    for i in ids: m = month(names[i][1]); got[m] = min(got.get(m, 1e9), D[i * C + E10] - 24264)
    G = next(M for M in sorted(got) if sum(m < M and e <= M for m, e in got.items()) >= 12); want = defaultdict(dict); days = defaultdict(list)
    for k, i in enumerate(ids):
        if month(names[i][1]) >= G and o[2 * k] >= 0: days[names[i][1]].append((i, o[2 * k] >= 2 * o[2 * k + 1]))
    days = {q: a for q, a in days.items() if sum(x for _, x in a) >= 5}
    for q, a in days.items():
        for i, like in a: want[names[i][0]][q] = (like, D[i * C + NET], D[i * C + D25])
    cut = splits() if mode == "traded" else {}; cells = defaultdict(list); late = 1 if bad == "late" else 0
    for s, b in bars.stocks():
        s = key(s)
        if s not in want: continue
        at = {q: k for k, q in enumerate(b["d"])}; c = b["c"]; nx = len(c)
        for q, (like, up, down) in want[s].items():
            k = at[q]; p = b["o"][k + 1]; z = 1.0
            for e, x in cut.get(s, []):
                if e > b["d"][k + 1]: z *= x
            if bad == "moved": z = 1 / z
            p2 = p * z; cost = 0.02 if p2 < 5 else 0.01 if p2 < 10 else 0.003
            cells[q].append((sd([c[j] / c[j - 1] - 1 for j in range(k - 19, k + 1)]), s, like, up, down, c[min(nx - 1, k + 10 + late)] / p - 1 - cost))
    kept = []
    for q, a in cells.items():
        a.sort(); ten = defaultdict(list)
        for k, x in enumerate(a): ten[10 * k // len(a)].append(x)
        for t in ten.values():
            for x in t:
                if x[2] and len(t) > 1: kept.append((q, *[x[j] - (sum(z[j] for z in t) - x[j]) / (len(t) - 1) for j in (3, 4, 5)]))
    order = sorted(days); line = order[len(order) // 2]; out = {"dates": len(days), "n": len(kept), "likely": mean([mean([D[i * C + NET] for i, x in a if x]) for a in days.values()])}
    for nm, f2 in (("first", lambda q: q < line), ("second", lambda q: q >= line), ("whole", lambda q: True)):
        a = [x for x in kept if f2(x[0])]; out[nm] = {k: dict(zip(("mean", "z"), clustered([x[0][:7] for x in a], [x[j] for x in a]))) for j, k in ((1, "up"), (2, "down"), (3, "ret"))}
    json.dump(out, open(f"{MINE}rise-squeeze-{tag}.json", "w"), indent=1); print(json.dumps(out))

{"rows": rows, "judge": judge, "squeeze": squeeze}[sys.argv[1]](sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
