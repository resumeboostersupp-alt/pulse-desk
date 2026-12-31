"""tests3, second program for register 2026-12-31-tests3-strict-buy-history-on-traded-prices. Written from the words of
2026-12-27-buys1-strict-buy-history and of the entries it rests on (2026-12-19-learn2-wl-trade-less-history S1 and S2,
2026-12-20-learn3-second-source-rerun S3b); shares no code with the site. The BUY itself is research/sig24/second/rule.py,
also written from the register alone. It reads the raw files. Only the list of likely laggards comes from the first program.
usage: round3_strict.py prices <0..7> | days | names <0..7> | figures <out.json> [mistake] | older <0..7> [moved] | olderfigures <out.json>
 TESTS3_SPLITS=store: a series read from a chart takes the store's dated splits (2026-12-31-tests3-older-buy-and-swing-on-traded-prices)
 mistakes, to show the figures can come out wrong: ahead (a day too late a reading), nocost, sign, moved (the factors turned over)
TESTS3_PARTS, TESTS3_CACHE, TESTS3_SECOND (scratch), TESTS3_WORK (the first program's laggard lists)"""
import bisect, datetime, glob, gzip, json, math, os, pickle, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sig24/second"))
os.environ.setdefault("SIG24_CACHE", os.environ["TESTS3_CACHE"]); os.environ.setdefault("SIG24_SCRATCH", os.environ["TESTS3_SECOND"])
from rule import Line, read
from bars import newey_west

PARTS, CACHE, OUT = (os.environ[k].rstrip("/") + "/" for k in ("TESTS3_PARTS", "TESTS3_CACHE", "TESTS3_SECOND"))
EPOCH, N = datetime.date(1970, 1, 1), 8
iso = lambda n: (EPOCH + datetime.timedelta(days=n)).isoformat()
name = lambda s: "".join("-" if ch in "./ " else ch for ch in str(s).strip().upper())
is_foreign = lambda x: x.get("foreign") or ("." in x["s"] and len(x["s"].rsplit(".", 1)[1]) >= 2)

def chart(sym):
    """closes, volumes and dated splits of a kept chart, on New York days"""
    p = f"{CACHE}cheap-stocks-yahoo-{sym}.json"
    if not os.path.exists(p): return None
    r = (json.load(open(p)).get("chart", {}).get("result") or [None])[0]
    if not r or not r.get("timestamp"): return None
    off, q, rows, sp = r["meta"].get("gmtoffset", 0), r["indicators"]["quote"][0], {}, []
    for i, s in enumerate(r["timestamp"]):
        c, v = q["close"][i], (q.get("volume") or [0] * len(q["close"]))[i]
        if c and c > 0: rows.setdefault(iso((s + off) // 86400), (c, v if v and v > 0 else 0))
    for x in ((r.get("events") or {}).get("splits") or {}).values():
        if x["numerator"] and x["denominator"]: sp.append((iso(int(x["date"] + off) // 86400), x["numerator"] / x["denominator"]))
    d = sorted(rows)
    return d, [rows[k][0] for k in d], [rows[k][1] for k in d], sorted(sp)

big = lambda r: max(r, 1 / r)
same_size = lambda r, f: f != 1 and abs(big(r) / big(f) - 1) <= 0.05
def whole(r):
    k = round(big(r)); return 2 <= k <= 50 and abs(big(r) / k - 1) <= 0.05

def store(x):
    """the store's series: earlier repairs taken off, then a step the size of a stored split within 2 sessions undone,
    unless the chart shows the same step"""
    d, c, v = [iso(n) for n in x["d"]], [float(z) for z in x["c"]], [z if z and z > 0 else 0 for z in (x.get("v") or [0] * len(x["d"]))]
    sp = [(d[i], float(f)) for i, f in enumerate(x.get("sf") or []) if f and f > 0 and f != 1]
    money = [a * b for a, b in zip(c, v)]
    for r in x.get("rp") or []: c = [z / r["multiplier"] if day < r["day"] else z for day, z in zip(d, c)]
    return d, c, money, sp

def mend(d, c, sp, other):
    by, used, steps = {}, set(), []
    for day, f in sp: by.setdefault(day, []).append(f)
    for i in range(1, len(c)):
        r = c[i] / c[i - 1]
        if big(r) < 1.6: continue
        near = [(e, f) for e in d[max(0, i - 2):i + 3] if e not in used for f in by.get(e, []) if same_size(r, f)]
        if not near: continue
        a, b = other.get(d[i - 1]), other.get(d[i])
        if a and b and abs(math.log(r * a / b)) < math.log(1.25): continue
        used.add(near[0][0]); steps.append((i, big(near[0][1]) if r < 1 else 1 / big(near[0][1])))
    for i, k in steps: c = [z / k if j < i else z for j, z in enumerate(c)]
    return c

def alike(a, b):
    """S1: do two sources agree on the days both hold"""
    gaps = sorted(abs(a[k] / b[k] - 1) for k in a.keys() & b.keys())
    if not gaps: return False
    m = len(gaps); mid = gaps[m // 2] if m % 2 else (gaps[m // 2 - 1] + gaps[m // 2]) / 2
    return mid <= 0.02 and sum(g > 0.1 for g in gaps) / m <= 0.01

def clean(d, c, money, sp, other, all_splits):
    """S2 then S3b: closes that come straight back are dropped; each jump of 1.6 times gets its class"""
    keep, last = [0], 0
    for i in range(1, len(c)):
        if i < len(c) - 1:
            u, w = math.log(c[i] / c[last]), math.log(c[i + 1] / c[i])
            if abs(u) >= math.log(1.25) and u * w < 0 and abs(c[i + 1] / c[last] - 1) <= 0.05: continue
        keep.append(i); last = i
    by, jumps = {}, []
    for day, f in all_splits: by.setdefault(day, []).append(f)
    for q in range(1, len(keep)):
        p, i = keep[q - 1], keep[q]; r = c[i] / c[p]
        if big(r) < 1.6: continue
        stored = any(same_size(r, f) for e in d[max(0, i - 2):i + 3] for f in by.get(e, []))
        a, b = other.get(d[p]), other.get(d[i])
        if a and b:
            z = r * a / b
            kind = "agree" if abs(math.log(z)) < math.log(1.25) else "cut" if whole(z) else "unclear"
        else: kind = "cut" if stored else "alone" if whole(r) else "far"
        jumps.append((q, kind, whole(r) and not stored))
    later, k, f = [1.0] * len(d), len(sp) - 1, 1.0
    for i in range(len(d) - 1, -1, -1):
        while k >= 0 and sp[k][0] > d[i]:
            if sp[k][0] <= d[-1]: f *= sp[k][1]
            k -= 1
        later[i] = f
    return [(d[i], c[i], money[i], later[i]) for i in keep], jumps

def prices(b):
    files, out = sorted(glob.glob(PARTS + "c5-*.json.gz")), []
    have = {name(os.path.basename(f)[19:-5]): os.path.basename(f)[19:-5] for f in glob.glob(CACHE + "cheap-stocks-yahoo-*.json")}
    for f in files[b::N]:
        for x in json.load(gzip.open(f))["symbols"]:
            if is_foreign(x) or x["src"] != "ms" or not x["d"]: continue
            k = name(x["s"]); y = chart(have[k]) if k in have else None
            d, c, money, sp = store(x); ym = dict(zip(y[0], y[1])) if y else {}
            c = mend(d, c, sp, ym); cm = dict(zip(d, c))
            if y and not (len(d) > len(y[0]) and alike(cm, ym)): rows, j = clean(y[0], y[1], [a * v for a, v in zip(y[1], y[2])], y[3] or (sp if os.environ.get("TESTS3_SPLITS") == "store" else []), cm, sp + y[3])
            else: rows, j = clean(d, c, money, sp, ym, sp + (y[3] if y else []))
            out.append((k, rows, j))
    if b == 0:
        # charts the store does not hold
        held = {name(x["s"]) for f in files for x in json.load(gzip.open(f))["symbols"] if not is_foreign(x) and x["src"] == "ms" and x["d"]}
        for k, s in have.items():
            if k in held or k == "SPY": continue
            y = chart(s)
            if y: rows, j = clean(y[0], y[1], [a * v for a, v in zip(y[1], y[2])], y[3], {}, y[3]); out.append((k, rows, j))
    pickle.dump(out, open(f"{OUT}p{b}.pkl", "wb")); print(b, len(out), "series")

def days():
    a = b = 0
    for n in range(N):
        for _, _, js in pickle.load(open(f"{OUT}p{n}.pkl", "rb")):
            for _, kind, plain in js: a += plain and kind == "agree"; b += plain and kind == "cut"
    json.dump(a + b >= 30 and a >= b, open(OUT + "alone.json", "w")); print("whole-number jumps nobody covers: agree", a, "differ", b)

def spy():
    p = sorted((r[0][:10], r[1]) for r in json.load(open(CACHE + "below-line-swing-yahoo-SPY.json")))
    return [r[0] for r in p], [r[1] for r in p]

def names(b, bad=None):
    keep_alone = json.load(open(OUT + "alone.json")); sd, sc = spy(); S = Line(sd, sc); at = {d: i for i, d in enumerate(sd)}; out = []
    dates = [g for g in range(252, len(sd), 5) if sd[g] >= "2020-04-01" and g + 20 < len(sd)]
    for k, rows, js in pickle.load(open(f"{OUT}p{b}.pkl", "rb")):
        cuts = [0] + [q for q, kind, _ in js if kind == "cut" or (kind == "alone" and not keep_alone)] + [len(rows)]
        z = max(range(len(cuts) - 1), key=lambda i: (cuts[i + 1] - cuts[i], -i)); rows = rows[cuts[z]:cuts[z + 1]]
        if len(rows) < 258: continue
        d, c, money, later = map(list, zip(*rows)); own = {x: i for i, x in enumerate(d)}; x = None
        if bad == "moved": later = [1 / f for f in later]
        jump = [i for i in range(1, len(c)) if not 1 / 3 <= c[i] / c[i - 1] <= 3]
        for g in dates:
            t = own.get(sd[g])
            if t is None or t < 252: continue
            w = at.get(d[t - 252])
            if w is None or w < g - 262: continue
            m20 = sorted(money[t - 19:t + 1]); dv = (m20[9] + m20[10]) / 2
            if dv < 2e7 or max(c[t], c[t] * later[t]) < 5 or t in jump: continue
            u = t + 20
            ok = u < len(d) and d[u] in at and at[d[u]] - g <= 23 and not any(t < i <= u for i in jump)
            if not ok: continue
            lead = c[u] / c[t] - sc[at[d[u]]] / sc[g]; is_in = False
            if sc[g] > S.avg(g, 200):
                h = t + 1 if bad == "ahead" else t
                if c[h] >= 0.95 * max(c[h - 251:h + 1]):
                    x = x or Line(d, c, None); r, strong = read(x, h, S); is_in = r == "buy" and strong
            out.append((k, sd[g], c[t], c[t] * later[t], lead, is_in))
    pickle.dump(out, open(f"{OUT}n{b}{bad or ''}.pkl", "wb")); print(b, len(out), "stock-days", sum(r[5] for r in out), "that the rule names")

def piece(rows, js, keep_alone):
    cuts = [0] + [q for q, kind, _ in js if kind == "cut" or (kind == "alone" and not keep_alone)] + [len(rows)]
    z = max(range(len(cuts) - 1), key=lambda i: (cuts[i + 1] - cuts[i], -i))
    return rows[cuts[z]:cuts[z + 1]]

def older(b, bad=None):
    """the older BUY on every date and every eligible stock, added up by date: [stocks, net, winners] for all, BUYs, strong ones, the others"""
    keep_alone = json.load(open(OUT + "alone.json")); sd, sc = spy(); S = Line(sd, sc); at = {d: i for i, d in enumerate(sd)}
    dates = [g for g in range(252, len(sd), 5) if sd[g] >= "2012-01-01" and g + 20 < len(sd)]; res = [{}, {}]; moved = [0, 0, 0, 0]
    for k, rows, js in pickle.load(open(f"{OUT}p{b}.pkl", "rb")):
        rows = piece(rows, js, keep_alone)
        if len(rows) < 258: continue
        d, c, money, later = map(list, zip(*rows)); own = {x: i for i, x in enumerate(d)}; x = None
        jump = [i for i in range(1, len(c)) if not 1 / 3 <= c[i] / c[i - 1] <= 3]
        for g in dates:
            t = own.get(sd[g])
            if t is None or t < 252: continue
            w = at.get(d[t - 252])
            if w is None or w < g - 262: continue
            px = (c[t], c[t] / later[t] if bad == "moved" else c[t] * later[t])
            if max(px) < 1: continue
            m20 = sorted(money[t - 19:t + 1])
            if (m20[9] + m20[10]) / 2 < 1e6: continue
            u = t + 20
            if not (u < len(d) and d[u] in at and at[d[u]] - g <= 23) or any(t <= i <= u for i in jump): continue
            x = x or Line(d, c, None)
            quick = c[t] > x.avg(t, 50) > x.avg(t, 200)          # only these can read buy
            word, strong = read(x, t, S) if quick else ("none", False)
            if word is None: continue
            lead = c[u] / c[t] - sc[at[d[u]]] / sc[g]
            for mode in (0, 1):
                if px[mode] < 1: continue
                net = lead - (0.01 if px[mode] < 5 else 0.005); e = res[mode].setdefault(sd[g], [[0, 0.0, 0] for _ in range(4)])
                for q in [0] + ([1, 2 if strong else 3] if word == "buy" else []): e[q][0] += 1; e[q][1] += net; e[q][2] += net > 0
            if word == "buy": a, z = px[0] >= 1, px[1] >= 1; moved[0] += a and not z; moved[1] += z and not a; moved[2] += a; moved[3] += z
    pickle.dump((res, moved), open(f"{OUT}o{b}{bad or ''}.pkl", "wb")); print(b, moved)

def olderfigures(path):
    parts = [pickle.load(open(f"{OUT}o{b}.pkl", "rb")) for b in range(N)]; res = {"moved": [sum(p[1][i] for p in parts) for i in range(4)]}
    spans = {"discovery": ("", "2019-12-31"), "confirmation": ("2020-04-01", "2026-12-01"), "c1": ("2020-04-01", "2024-01-31"), "c2": ("2024-02-01", "2026-12-01"), "stored": ("2024-02-15", "2026-06-10")}
    for mode, label in ((0, "published"), (1, "traded")):
        by = {}
        for p in parts:
            for day, e in p[0][mode].items():
                f = by.setdefault(day, [[0, 0.0, 0] for _ in range(4)])
                for q in range(4):
                    for i in range(3): f[q][i] += e[q][i]
        for q, who in ((1, "all"), (2, "strong"), (3, "weak")):
            for span, (lo, hi) in spans.items():
                days = [by[x] for x in sorted(by) if lo <= x <= hi and by[x][q][0] >= 5 and by[x][0][0] >= 5]
                gap, net = newey_west([e[q][1] / e[q][0] - e[0][1] / e[0][0] for e in days], 3), newey_west([e[q][1] / e[q][0] for e in days], 3); n = sum(e[q][0] for e in days)
                res.setdefault(label, {}).setdefault(who, {})[span] = {"dates": len(days), "names": n, "gap": round(gap[0], 6), "t": round(gap[1], 6), "net": round(net[0], 6), "hit": round(sum(e[q][2] for e in days) / n, 6), "baseHit": round(sum(e[0][2] / e[0][0] * e[q][0] for e in days) / n, 6)}
    json.dump(res, open(path, "w"), indent=1); print(res["moved"], res["published"]["all"]["confirmation"], res["traded"]["all"]["confirmation"])

def figures(path, bad=None):
    rows = [r for b in range(N) for r in pickle.load(open(f"{OUT}n{b}{bad if bad in ('ahead', 'moved') else ''}.pkl", "rb"))]; res = {}
    for mode, col in (("published", 2), ("traded", 3)):
        lag = {}
        for line in open(f"{os.environ['TESTS3_WORK'].rstrip('/')}/lag-{mode}.txt"):
            s, day, v = line.rstrip("\n").split("|")
            if v: lag[s, day] = v
        for how in ("with the laggard list", "no laggard check"):
            by = {}
            for r in rows:
                if r[col] < 5: continue
                v = lag.get((r[0], r[1])) if how[0] == "w" else "1"
                if v is None: continue
                net = r[4] * (-1 if bad == "sign" else 1) - (0 if bad == "nocost" else 0.005)
                e = by.setdefault(r[1], [0, 0.0, 0, 0.0]); e[0] += 1; e[1] += net
                if r[5] and v != "0": e[2] += 1; e[3] += net
            hit = [by[d] for d in sorted(by) if by[d][2]]
            a, b = newey_west([e[3] / e[2] for e in hit], 3), newey_west([e[3] / e[2] - e[1] / e[0] for e in hit], 3)
            res[f"{mode}, {how}"] = {"dates": len(hit), "names": sum(e[2] for e in hit), "spy": [round(q, 6) for q in a], "any": [round(q, 6) for q in b]}
    json.dump(res, open(path, "w"), indent=1); print(json.dumps(res, indent=1))

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); a = sys.argv[1:]
    {"prices": lambda: prices(int(a[1])), "days": days, "names": lambda: names(int(a[1]), *a[2:3]), "figures": lambda: figures(a[1], *a[2:3]), "older": lambda: older(int(a[1]), *a[2:3]), "olderfigures": lambda: olderfigures(a[1])}[a[0]]()
