"""tests3-d, second program for 2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices. Written from the
entries' words in another language than the site; it reads the kept charts, FINRA reports, short-volume files, earnings
calendar and the price store's splits itself. No code of the site is called.
usage: round3d_squeeze.py rows <plain|traded> [moved|late]     one line a stock-day, all inputs and outcomes
       round3d_squeeze.py judge <plain|traded> [moved|late|full]
 moved: the split factors turned over; late: outcomes counted from a day too late; full: the older fit's full step put back
SIG24_CACHE, SIG24_SCRATCH, SIG24_FINRA, SIG24_SHORTVOL, TESTS3_PARTS, TESTS3C_KEPT (the kept cache, read only), TESTS3D_SECOND (scratch), TESTS3D_FIT (the C program)"""
import array, bisect, datetime, glob, gzip, json, math, os, subprocess, sys
from collections import defaultdict
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sig24/second"))
import bars
MINE = os.environ["TESTS3D_SECOND"].rstrip("/") + "/"; os.makedirs(MINE, exist_ok=True)
key = lambda s: s.strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")
clip = lambda x, a, b: max(a, min(b, x))
rnd = lambda x, k: math.floor(x * k + 0.5) / k
sgn = lambda x: (x > 0) - (x < 0)
def median(a):
    a = sorted(a); n = len(a); return None if not n else a[n // 2] if n % 2 else (a[n // 2 - 1] + a[n // 2]) / 2
def sd(a): m = sum(a) / len(a); return (sum((x - m) ** 2 for x in a) / (len(a) - 1)) ** 0.5
def ranks(v):
    s = sorted(v); n = len(s); return [((bisect.bisect_left(s, x) + bisect.bisect_right(s, x) - 1) / 2) / (n - 1) if n > 1 else 0.5 for x in v]
month = lambda d: int(d[:4]) * 12 + int(d[5:7]) - 1
COLS = ["i20", "dtc", "siUp", "siJump", "dtcUp", "catalyst", "above20", "rvol", "up5", "brk20", "gap10", "up3", "siRise", "siChg", "dtcChg", "svLevel", "svRise", "svMiss", "ret5", "ret20",
        "traded", "typical", "count", "vol", "cheapBrk", "e5", "e10", "e20", "u10", "u25", "u50", "d10", "net", "big", "d25"]

def splits():
    iso = lambda n: str(datetime.date(1970, 1, 1) + datetime.timedelta(days=n)); out = {}
    for f in glob.glob(os.environ["TESTS3_PARTS"].rstrip("/") + "/c5-*.json.gz"):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf"): continue
            out[key(x["s"])] = [(d, z) for d, z in sorted((iso(n), float(z)) for n, z in zip(x["d"], x["sf"]) if z and z > 0 and z != 1) if d <= "2026-12-01"]
    return out

def shortvol(days, ses):
    """Per usable day: stock -> (share sold short over the newest 5 files, over the newest 20), read from 20 sessions before."""
    folder = os.environ["SIG24_SHORTVOL"].rstrip("/") + "/"; held, out = {}, {}
    for day in sorted(days):
        i = bisect.bisect_left(ses, day); want = ses[max(0, i - 20):i]
        for d in [d for d in held if d not in want]: del held[d]
        for d in want:
            if d not in held: held[d] = json.load(open(folder + d + ".json"))["rows"] if os.path.exists(folder + d + ".json") else None
        files = [held[d] for d in reversed(want) if held[d]]; sums = {}
        for j, rows in enumerate(files):
            for s, (a, b) in rows.items():
                if b > 0 and a >= 0:
                    q = sums.setdefault(s, [0, 0, 0, 0, 0]); q[2] += a; q[3] += b; q[4] += 1
                    if j < 5: q[0] += a; q[1] += b
        out[day] = {s: (q[0] / q[1], q[2] / q[3]) for s, q in sums.items() if q[1] and q[4] >= 10}
    return out

def rows(mode, bad):
    ses = sorted(bars.spy()); at = {d: i for i, d in enumerate(ses)}; fin, usable, prev = {}, {}, None
    for f in sorted(glob.glob(os.environ["SIG24_FINRA"].rstrip("/") + "/*.json")):
        s = os.path.basename(f)[:-5]; i = bisect.bisect_right(ses, s) + 7
        fin[s] = {key(k): v for k, v in json.load(open(f))["rows"].items()}
        if i < len(ses) and ses[i] <= "2026-12-01": usable[ses[i]] = (s, prev)
        prev = s
    earn = defaultdict(set)
    for f in glob.glob(bars.CACHE + "earnings-swing-nasdaq/*.json"):
        d = os.path.basename(f)[:-5]
        for r in json.load(open(f)).get("rows") or []:
            if r.get("symbol") and d >= "2008-01-01": earn[key(r["symbol"])].add(d)
    sv = shortvol(usable, ses); cut = splits() if mode == "traded" else {}; ratios = []; late = 1 if bad == "late" else 0
    names, data = [], array.array("d"); num = lambda d: datetime.date.fromisoformat(d).toordinal()
    for s, b in bars.stocks():
        s = key(s); d, o, c, v = b["d"], b["o"], b["c"], b["v"]; n = len(c)
        if n < 80: continue
        idx = {q: i for i, q in enumerate(d)}; mine = cut.get(s, [])
        lr = [None] + [math.log(c[i] / c[i - 1]) for i in range(1, n)]
        vol20 = lambda i: sd(lr[i - 19:i + 1]) if i >= 20 else None      # the 20 daily changes that end on day i
        listed = sorted(earn.get(s, ())); ev = []
        for j, q in enumerate(listed):
            if j and num(q) - num(listed[j - 1]) <= 20: continue
            k = idx.get(q)
            if k is None or k < 1 or k + 1 >= n: continue
            mv = abs(math.log(c[k + 1] / c[k - 1])); w = vol20(k - 1); ev.append((k + 1, mv))
            if w and w > 0: ratios.append((d[k + 1], mv / w))
        for day, (rep, before) in usable.items():
            t = idx.get(day)
            if t is None or t < 61 or t + 10 >= n: continue
            f = 1.0
            for q, z in mine:
                if q > day: f *= z
            if bad == "moved": f = 1 / f
            if c[t] * f < 1 or sum(c[i] * v[i] for i in range(t - 19, t + 1)) / 20 < 1e6: continue
            r = fin[rep].get(s)
            if not r or r[3] is None or not 0 <= r[3] < 999.99: continue
            p = fin[before].get(s) if before else None; was = p[3] if p and p[3] is not None and 0 <= p[3] < 999.99 else None
            twice = lambda i: i >= 50 and sum(v[i - 50:i]) > 0 and v[i] >= 2 * sum(v[i - 50:i]) / 50
            has = r[1] is not None and r[1] > 0; q = sv[day].get(s); i0 = at[day]
            r5, r20 = math.log(c[t] / c[t - 5]), math.log(c[t] / c[t - 20]); w = vol20(t); past = [m for e, m in ev if e <= t][-8:]; px = c[t] * f
            dv = [c[i] * v[i] for i in range(t - 20, t)]
            hit = lambda h, m: any((c[i] >= m * c[t] if m > 1 else c[i] <= m * c[t]) for i in range(t + 1 + late, min(n, t + h + 1 + late)))
            free = lambda h: (month(d[t + h]) + 1) if t + h < n else 0
            names.append((s, day))
            data.extend([t + 20 < n, r[3], has and r[0] > r[1], has and r[0] >= 1.2 * r[1], was is not None and r[3] > was, any(e in earn[s] for e in ses[i0 + 1:i0 + 11]) if s in earn else 0,
                c[t] > sum(c[t - 19:t + 1]) / 20, any(twice(i) for i in range(t - 4, t + 1)), c[t] >= 1.1 * c[t - 5], c[t] > max(c[t - 20:t]) and twice(t), o[t] >= 1.1 * c[t - 1], c[t] > c[t - 1] > c[t - 2] > c[t - 3],
                r[1] is not None and r[0] > r[1], clip(math.log(r[0] / r[1]), -1, 1) if has and r[0] > 0 else 0, clip((r[3] - was) / max(was, 1), -1, 1) if was is not None else 0,
                q[1] - 0.5 if q else 0, clip(q[0] - q[1], -0.2, 0.2) if q else 0, 0 if q else 1, clip(r5, -0.5, 0.5), clip(r20, -1, 1), px,
                median(past) if past else -1, len(past), w if w else -1, 1 <= px < 10 and t >= 62 and c[t] >= max(c[t - 62:t]) and c[t] * v[t] >= 3 * sum(dv) / 20,
                free(5), free(10), free(20), hit(5, 1.1), hit(10, 1.25), hit(20, 1.5), hit(5, 0.9), hit(10, 1.255), hit(10, 1.25) or hit(10, 0.75), hit(10, 0.75)])
    tag = mode + (bad or ""); open(f"{MINE}rows-{tag}.bin", "wb").write(data.tobytes())
    c_y = {y: median([x for e, x in ratios if e < f"{y}-01-01"]) for y in range(2022, 2027)}
    json.dump({"names": names, "c": c_y}, open(f"{MINE}rows-{tag}.json", "w")); print(tag, len(names), {k: x and round(x, 3) for k, x in c_y.items()})

def fear():
    def closes(f):
        r = json.load(open(os.environ["TESTS3C_KEPT"].rstrip("/") + "/" + f))["chart"]["result"][0]; off = r["meta"].get("gmtoffset") or 0
        return {bars.day_of(t + off): x for t, x in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if x and x > 0}
    a, b = closes("xasset-yahoo-VIX9D.json"), closes("xasset-yahoo-VIX.json"); ds = sorted(set(a) & set(b)); v = [a[d] / b[d] for d in ds]; out = {}
    for i, d in enumerate(ds):
        w = v[max(0, i - 756):i]
        if len(w) >= 252: out[d] = int((sum(x < v[i] for x in w) + sum(x == v[i] for x in w) / 2) / len(w) >= 0.9)
    return out

def tstat(xs, lag, small):
    """small: the spread is divided by n less one."""
    n = len(xs); m = sum(xs) / n; e = [x - m for x in xs]; s = sum(x * x for x in e)
    for k in range(1, lag + 1): s += 2 * (1 - k / (lag + 1)) * sum(e[i] * e[i - k] for i in range(k, n))
    return m, m / (s / (n - 1 if small else n) / n) ** 0.5

def judge(mode, bad):
    raw = mode + (bad if bad in ("moved", "late") else ""); J = json.load(open(f"{MINE}rows-{raw}.json")); names = J["names"]; C = len(COLS)
    D = array.array("d"); D.frombytes(open(f"{MINE}rows-{raw}.bin", "rb").read()); assert len(D) == C * len(names); col = {k: i for i, k in enumerate(COLS)}
    g = lambda i, k: D[i * C + col[k]]; by, by20 = defaultdict(list), defaultdict(list); tag = mode + (bad or "")
    for i, (_, day) in enumerate(names):
        by[day].append(i)
        if g(i, "i20"): by20[day].append(i)
    fl = fear(); size, rank20, rank10 = {}, {}, {}
    for src, to in ((by, rank10), (by20, rank20)):
        for day in list(src):
            if len(src[day]) < 100: del src[day]; continue
            to.update(zip(src[day], ranks([g(i, "dtc") for i in src[day]])))
    for day, ids in by20.items():
        cy = J["c"].get(day[:4]); sc = {}
        if cy:
            for i in ids:
                if not g(i, "catalyst"): continue
                n, w = g(i, "count"), g(i, "vol"); h = g(i, "typical") if n else None; p = cy * w if w > 0 else None
                if h is None and p is None: continue
                sc[i] = p if h is None else h if p is None else ((n * h * h + 4 * p * p) / (n + 4)) ** 0.5
        size.update(zip(sc, (rnd(x, 10) for x in ranks(list(sc.values())))))
    U20, U10 = sorted(i for a in by20.values() for i in a), sorted(i for a in by.values() for i in a)
    order = lambda ids: sorted(ids, key=lambda i: names[i][1]); U20, U10 = order(U20), order(U10); r4 = lambda x: rnd(x, 1e4)
    v2 = lambda i, rk: [rnd(rk[i], 10)] + [g(i, k) for k in COLS[2:12]]
    only3 = lambda i: [r4(g(i, "siChg")), r4(g(i, "dtcChg")), r4(g(i, "svLevel")), r4(g(i, "svRise")), g(i, "svMiss"), r4(g(i, "ret5")), r4(g(i, "ret20")), r4(g(i, "siChg") * sgn(g(i, "ret20"))),
                       r4(g(i, "svRise") * sgn(g(i, "ret5")) / 0.2), r4(clip(math.log(g(i, "traded")), 0, 5) / 5)]
    swing = lambda i: (lambda q: [q, q * q, g(i, "traded") < 10])(rnd(math.log(g(i, "vol")), 4) + 3)
    def run(ids, xs, y, e, pen=1.0, wait=0):
        """The chance and the plain share for each row, from the C program."""
        a = array.array("d"); k = 0
        for i in ids:
            x = xs(i); k = len(x); m = month(names[i][1]); f = g(i, e)
            if wait:                                  # a row teaches month M only if it is dated 14 days or more before it
                M = m + 1; dd = datetime.date.fromisoformat(names[i][1])
                while dd >= datetime.date(M // 12, M % 12 + 1, 1) - datetime.timedelta(days=wait): M += 1
                f = max(f, M)
            a.extend(x); a.extend((m - 24264, f - 24264, g(i, y)))    # months counted from January 2022
        F = f"{MINE}fit-{tag}"; open(F + ".in", "wb").write(a.tobytes()); del a
        print("  ", subprocess.run([os.environ["TESTS3D_FIT"], F + ".in", str(k), str(pen), F + ".out"] + (["full"] if bad == "full" else []), check=True, capture_output=True, text=True).stdout.strip(), file=sys.stderr)
        o = array.array("d"); o.frombytes(open(F + ".out", "rb").read()); return o[0::2], o[1::2]
    def first(ids, e):
        """The first month with 12 earlier months that hold a row whose outcome was known before it."""
        got = {}
        for i in ids: m = month(names[i][1]); got[m] = min(got.get(m, 1e9), g(i, e))
        return next(M for M in sorted(got) if sum(m < M and f <= M for m, f in got.items()) >= 12)
    def gain(ids, y, p, ref, frm, lag, small):
        a = defaultdict(lambda: [0.0, 0])
        for q, i in enumerate(ids):
            m = month(names[i][1])
            if m >= frm and p[q] >= 0: z = a[m]; z[0] += (ref[q] - g(i, y)) ** 2 - (p[q] - g(i, y)) ** 2; z[1] += 1
        v = [a[m][0] / a[m][1] for m in sorted(a)]; h = len(v) // 2; m, t = tstat(v, lag, small)
        return {"n": sum(z[1] for z in a.values()), "months": len(v), "mean": m, "t": t, "early": sum(v[:h]) / h, "late": sum(v[h:]) / (len(v) - h)}
    def slope(ids, y, p, frm):
        c = defaultdict(lambda: [0, 0])
        for q, i in enumerate(ids):
            if month(names[i][1]) >= frm and p[q] >= 0: x = clip(p[q], 1e-6, 1 - 1e-6); z = c[round(math.log(x / (1 - x)), 3)]; z[0] += 1; z[1] += g(i, y)
        err = lambda a, b: sum(n * (lambda e: e + math.log1p(math.exp(-e)) if e > 0 else math.log1p(math.exp(e)))(a + b * x) - k * (a + b * x) for x, (n, k) in c.items()); a, b, now = 0.0, 1.0, err(0, 1)
        for _ in range(80):
            G = [0.0] * 5
            for x, (n, k) in c.items(): e = clip(a + b * x, -700, 700); q = 1 / (1 + math.exp(-e)); w = n * q * (1 - q); G[0] += k - n * q; G[1] += (k - n * q) * x; G[2] += w; G[3] += w * x; G[4] += w * x * x
            det = G[2] * G[4] - G[3] ** 2; da, db, s = (G[4] * G[0] - G[3] * G[1]) / det, (G[2] * G[1] - G[3] * G[0]) / det, 1.0
            while err(a + s * da, b + s * db) > now + 1e-9 and s > 1e-12: s /= 2
            a += s * da; b += s * db; now = err(a, b)
            if abs(s * da) + abs(s * db) < 1e-9: break
        return b
    out = {"mode": mode, "bad": bad, "rows20": len(U20), "rows10": len(U10)}
    F = first(U20, "e20"); score1 = lambda i: [round(rank20[i] + g(i, "siRise") + g(i, "above20") + g(i, "rvol") + g(i, "catalyst"), 6)]
    for name, y, e in (("UP10_5", "u10", "e5"), ("UP25_10", "u25", "e10"), ("UP50_20", "u50", "e20"), ("DOWN10_5", "d10", "e5")):
        p, base = run(U20, lambda i: v2(i, rank20), y, e); q, _ = run(U20, score1, y, e, 1e-6)
        out[name] = {"v1": gain(U20, y, p, q, F, 0, True), "base": gain(U20, y, p, base, F, 0, True), "slope": slope(U20, y, p, F)}
        if name == "UP25_10":
            G = first(U20, "e10"); c13, _ = run(U20, lambda i: v2(i, rank20) + [size.get(i, 0), fl.get(names[i][1], 0)], y, e)
            out["combined"] = {"v2": gain(U20, y, c13, p, G, 1, True), "base": gain(U20, y, c13, base, G, 1, True), "slope": slope(U20, y, c13, G)}
    big, base = run(U20, lambda i: swing(i) + v2(i, rank20) + [size.get(i, 0), g(i, "cheapBrk")], "big", "e10", 1.0, 14); vol, _ = run(U20, swing, "big", "e10", 1.0, 14); G = first(U20, "e10")
    out["big"] = {"swing": gain(U20, "big", big, vol, G, 1, True), "base": gain(U20, "big", big, base, G, 1, True), "slope": slope(U20, "big", big, G)}
    G = first(U10, "e10"); p2, base = run(U10, lambda i: v2(i, rank10), "u25", "e10"); p3, _ = run(U10, lambda i: v2(i, rank10) + only3(i), "u25", "e10")
    out["v3up"] = {"v2": gain(U10, "u25", p3, p2, G, 1, False), "base": gain(U10, "u25", p3, base, G, 1, False)}
    p, base = run(U10, lambda i: [rnd(rank10[i], 10), r4(g(i, "svRise")), g(i, "svMiss"), g(i, "brk20"), g(i, "rvol")], "net", "e10"); days = defaultdict(list)
    for q, i in enumerate(U10):
        if month(names[i][1]) >= G: days[names[i][1]].append(q)
    d = []
    for day in sorted(days):
        a = days[day]; like = [q for q in a if p[q] >= 2 * base[q]]
        if len(like) >= 5: rate = lambda s, y: sum(g(U10[q], y) for q in s) / len(s); d.append((rate(like, "net"), rate(a, "net"), rate(like, "d25"), rate(a, "d25"), len(like), day))
    h = len(d) // 2; half = lambda x: dict(zip(("mean", "t"), tstat([z[0] - z[1] for z in x], 1, False)))
    out["rebuilt"] = {"dates": len(d), "early": half(d[:h]), "late": half(d[h:]), **{k: sum(z[j] for z in d) / len(d) for j, k in enumerate(("up", "allUp", "down", "allDown"))}}
    json.dump(d, open(f"{MINE}dates-{tag}.json", "w"))
    json.dump(out, open(f"{MINE}judge-{tag}.json", "w"), indent=1); print(json.dumps(out, indent=1))
    open(f"{MINE}list-{tag}.txt", "w").write("\n".join(sorted("|".join(names[i]) for i in U20)))

{"rows": rows, "judge": judge}[sys.argv[1]](sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
