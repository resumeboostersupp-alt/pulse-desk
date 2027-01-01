#!/usr/bin/env python3
"""cause10: the main figures of the cause rounds, worked out again from the kept raw files by a program written from the
register's entries alone. It was finished before the code of rounds 3, 5, 6 and 9 was opened. It scores nothing: it checks
sums. Prices are read one stock at a time. Only counts and averages leave it.
  python3 -I scripts/cause10-again.py days <list dir> <events.json> <extras.json> <filings dir> <work dir>
  python3 -I scripts/cause10-again.py tell <work dir> <round5.json> <out.json>
"""
import gzip, json, math, os, pickle, sys
from array import array
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
LAST = "2026-12-01"
closed = lambda d: "2023" <= d[:4] <= "2024"


class Board:
    """Closes (on today's share basis), the price as it traded, usual dollars, opens: one stock's row at a time."""
    def __init__(self, where):
        j = json.load(open(f"{where}/board.json")); o = json.load(open(f"{where}/opens.json"))
        self.days, self.syms, self.sector, self.start = j["days"], j["syms"], j["sector"], j["from"]
        self.spy = [x or math.nan for x in j["spy"]]; self.spyo = [x or math.nan for x in o["spy"]]
        self.doubts = {s: [x["day"] for x in v] for s, v in o["doubts"].items()}
        self.T, self.N = len(self.days), len(self.syms)
        self.f, self.g = open(f"{where}/board.bin", "rb"), open(f"{where}/opens.bin", "rb")
        self.no = {s: i for i, s in enumerate(self.syms)}
    def _row(self, f, at, kind, w):
        f.seek(at); a = array(kind); a.frombytes(f.read(self.T * w)); return a
    def closes(self, i): return self._row(self.f, i * self.T * 8, "d", 8)
    def then(self, i): return self._row(self.f, self.N * self.T * 8 + i * self.T * 4, "f", 4)
    def dollars(self, i): return self._row(self.f, self.N * self.T * 12 + i * self.T * 4, "f", 4)
    def opens(self, i): return self._row(self.g, i * self.T * 8, "d", 8)


def readings(c, p, d, a):
    """Swing over 60 sessions, gains over 21 and 63, price then, dollars: all at close a. None where one is missing."""
    if a < 63 or not (c[a] > 0 and c[a - 21] > 0 and c[a - 63] > 0 and p[a] > 0 and d[a] > 0): return None
    m = [math.log(c[k] / c[k - 1]) for k in range(a - 59, a + 1) if c[k] > 0 and c[k - 1] > 0]
    if len(m) < 40: return None
    mean = sum(m) / len(m); sd = math.sqrt(sum((x - mean) ** 2 for x in m) / (len(m) - 1))
    return None if not sd > 0 else (math.log(sd), math.log(c[a] / c[a - 21]), math.log(c[a] / c[a - 63]), math.log(p[a]), math.log(d[a]))


def results_days(b, ev, s, c, p, d, drop):
    """cause9's results days of one stock."""
    e = ev["events"].get(s, {}); cal = e.get("results-calendar", []); out, last = [], -10 ** 9
    for t in sorted(set(e.get("results", []))):
        if t < 64 or b.days[t] < "2019-01-01" or closed(b.days[t]) or closed(b.days[t - 63]): continue
        if not (p[t - 1] >= 5 and d[t - 1] >= 1e6): drop["price or dollars"] += 1; continue
        if any(2 <= t - x <= 10 for x in cal) and not any(abs(t - x) <= 1 for x in cal): drop["after the news"] += 1; continue
        if not (c[t] > 0 and c[t - 1] > 0 and b.spy[t] > 0 and b.spy[t - 1] > 0): drop["no price"] += 1; continue
        x = readings(c, p, d, t - 1)
        if x is None: drop["no base"] += 1; continue
        if t - last < 20: drop["again within 20"] += 1; continue
        last = t
        move = (c[t] / c[t - 1]) / (b.spy[t] / b.spy[t - 1]) - 1
        doubt = any(b.days[t - 63] < z <= b.days[t] for z in b.doubts.get(s, []))
        if doubt: drop["doubt"] += 1; drop["doubt and big"] += abs(move) >= .15; continue
        if b.days[t] > LAST: drop["past the last day"] += 1; continue
        out.append({"s": s, "t": t, "day": b.days[t], "m": move, "x": x})
    return out


def filings(where):
    """The company's own reports and releases by stock, and the sales rows by company."""
    per, pr, hist, sales = defaultdict(list), defaultdict(list), defaultdict(list), defaultdict(list)
    for f in sorted(os.listdir(where)):
        if f.startswith("fl-0"):
            for l in gzip.open(f"{where}/{f}", "rt"):
                r = json.loads(l)
                if r["kind"] not in ("periodic", "pr") or not r["accepted_at"]: continue
                at = datetime.fromisoformat(r["accepted_at"].replace("Z", "+00:00")).astimezone(NY)
                v = r["f"]
                if r["kind"] == "pr": pr[r["symbol"]].append((at, v.get("guidance"), v.get("pr_net_tone")))
                else: per[r["symbol"]].append((at, r["form"], r["cik"], v.get("sue_xbrl"), v.get("accruals"), v.get("debt_assets"), v.get("shares_out")))
        elif f.startswith("fh-0"):
            for l in gzip.open(f"{where}/{f}", "rt"):
                r = json.loads(l); hist[r["symbol"]] = [(x[0], x[1], x[3]) for x in r["rows"]]
        elif f.startswith("rg-0"):
            for _, cik, _, rows in json.loads(gzip.open(f"{where}/{f}").read()):
                for r in rows:
                    at = datetime.fromisoformat(r[0].replace("Z", "")).replace(tzinfo=NY)  # the SEC's data sets write New York time
                    sales[cik].append((at, r[1], r[3][0] if r[3] else None, r[3][2] if r[3] else None, r[4]))
    for q in (per, pr, sales):
        for v in q.values(): v.sort(key=lambda z: z[0])
    return per, pr, hist, sales


num = lambda x: x is not None and isinstance(x, (int, float)) and math.isfinite(x)
side = lambda good, bad: 1 if good else -1 if bad else 0


def features(r, b, F, splits):
    """What the results said: 1 the better side, -1 the worse, 0 between; a name that is missing was not known."""
    per, pr, hist, sales = F; s, t, out = r["s"], r["t"], {}
    before, day = date(b.days[t - 1]), date(b.days[t])
    eve, morning, close = before.replace(hour=16), day.replace(hour=9, minute=30), day.replace(hour=16)
    rel = [x for x in pr.get(s, []) if eve < x[0] < close]
    if rel:
        x = rel[-1]
        g = x[1]
        if g is not None: out["raised"] = 1 if g == "RAISED" else -1 if g != "CUT" else 0
        old = [y for y in pr[s] if y[0] <= eve and 60 <= (day - y[0]).days <= 200 and not closed(str(y[0])[:10])]
        if num(x[2]) and old and num(old[-1][2]): out["tone"] = side(x[2] - old[-1][2] >= .15, x[2] - old[-1][2] <= -.15)
    rep = [x for x in per.get(s, []) if eve < x[0] < morning and x[1] in ("10-Q", "10-K")]
    if not rep: return out
    at, _, cik, sue, accr, debt, shares = rep[-1]
    if num(sue): out["profit"] = side(sue > 0, sue < 0)
    row = [x for x in sales.get(cik, []) if abs((x[0] - at).total_seconds()) < 120]
    if row and row[-1][1] not in ("tiny-base", "no-revenue", "jump", "lumpy", "too-few"):
        _, _, g0, g1, grow = row[-1]
        if num(grow): out["sales"] = side(grow >= .2, grow < 0)
        if num(g0) and num(g1): z = math.exp(g0) - math.exp(g1); out["pace"] = side(z >= .05, z <= -.05)
    prev = [x for x in per[s] if x[1] in ("10-Q", "10-K") and 60 <= (at - x[0]).days <= 200 and not closed(str(x[0])[:10])]
    if prev:
        q = prev[-1]
        if num(accr) and num(q[4]): z = accr - q[4]; out["cash"] = side(z <= -.01, z >= .01)
        if num(debt) and num(q[5]): z = debt - q[5]; out["debt"] = side(z <= -.02, z >= .02)
        if num(shares) and num(q[6]) and q[6] > 0 and shares > 0:
            k = 1
            for w, f in splits.get(s, []):
                if str(q[0])[:10] < w <= str(at)[:10]: k *= f
            z = shares / (q[6] * k) - 1
            if 1 / 3 < z + 1 < 3: out["shares"] = side(z <= -.01, z >= .02)
        h = {x[0]: x[2] for x in hist.get(s, [])}; now, was = h.get(str(at)[:10]), h.get(str(q[0])[:10])
        if now and was and all(num(v[k]) for v in (now, was) for k in (9, 11)) and now[11] > 0 and was[11] > 0:
            z = now[9] / now[11] - was[9] / was[11]; out["margin"] = side(z >= .01, z <= -.01)
    return out


date = lambda d: datetime(int(d[:4]), int(d[5:7]), int(d[8:10]), tzinfo=NY)


def days(listdir, events, extras, filingsdir, work):
    b = Board(listdir); ev = json.load(open(events)); ex = json.load(open(extras)); drop = Counter(); out = []
    F = filings(filingsdir); print("filings read", flush=True)
    for i, s in enumerate(b.syms):
        if "results" not in ev["events"].get(s, {}): continue
        c, p, d, o = b.closes(i), b.then(i), b.dollars(i), b.opens(i)
        mine = results_days(b, ev, s, c, p, d, drop)
        # a step between the price as it traded and today's basis is a split: the day it took effect and its size
        splits = [(b.days[t], (p[t - 1] / c[t - 1]) / (p[t] / c[t])) for t in range(1, b.T) if c[t] > 0 and c[t - 1] > 0 and p[t] > 0 and p[t - 1] > 0 and abs((p[t - 1] / c[t - 1]) / (p[t] / c[t]) - 1) > .02]
        sess = sorted(set(ev["events"][s]["results"])); divs = set(ex["dividends"].get(s, []))
        for r in mine:
            t = r["t"]
            # the last two to four results sessions, 260 back at most, none in a closed year nor beyond one
            past = []
            for u in reversed([u for u in sess if u < t and t - u <= 260]):
                if closed(b.days[u]) or (r["day"] >= "2025" and b.days[u] < "2025"): break
                if past and past[-1][0] - u < 20: continue
                if c[u] > 0 and c[u - 1] > 0: past.append((u, (c[u] / c[u - 1]) / (b.spy[u] / b.spy[u - 1]) - 1))
                if len(past) == 4: break
            r["jumpy"] = None if len(past) < 2 else sum(abs(x[1]) for x in past) / len(past)
            r["lastly"] = past[0][1] if past else None
            n = [x for x in ex["shares"].get(s, []) if x[0] <= t - 1 and t - 1 - x[0] <= 130]
            if n:
                k = n[-1]; u = min(max(k[1], 0), b.T - 1)
                while u < t and not (c[u] > 0 and p[u] > 0): u += 1
                r["worth"] = k[2] * (p[u] / c[u]) / (p[t - 1] / c[t - 1]) * p[t - 1] if c[u] > 0 else None
            r["price"], r["dollars"], r["basis"] = p[t - 1], d[t - 1], c[t - 1]
            r["open"] = (o[t] / c[t - 1]) / (b.spyo[t] / b.spy[t - 1]) - 1 if o[t] > 0 and b.spyo[t] > 0 else None
            r["exdiv"] = t in divs
            for h in (1, 5, 21):
                e, x = t + 1, t + h
                ok = x < b.T and b.days[x] <= LAST and not any(closed(b.days[k]) for k in (e, x)) and o[e] > 0 and c[x] > 0 and b.spyo[e] > 0 and not any(b.days[t] < z <= b.days[x] for z in b.doubts.get(s, []))
                r[f"g{h}"] = (c[x] / o[e]) / (b.spy[x] / b.spyo[e]) - 1 if ok else None
            r["f"] = features(r, b, F, {s: splits}); r["sector"] = b.sector[i]
        out += mine
    pickle.dump({"rows": out, "drop": drop, "days": b.days}, open(f"{work}/days.pkl", "wb"))
    print(len(out), dict(drop))


BIG = .15
per1000 = lambda n, k: round(1000 * k / n, 1) if n else None


def count(rows):
    up, down = sum(r["m"] >= BIG for r in rows), sum(r["m"] <= -BIG for r in rows)
    return {"days": len(rows), "stocks": len({r["s"] for r in rows}), "up": up, "down": down, "rises": per1000(len(rows), up), "falls": per1000(len(rows), down)}


def solve(A, y):
    n = len(y); M = [A[i][:] + [y[i]] for i in range(n)]
    for i in range(n):
        k = max(range(i, n), key=lambda j: abs(M[j][i])); M[i], M[k] = M[k], M[i]
        if abs(M[i][i]) < 1e-12: M[i][i] = 1e-12
        for j in range(n):
            if j != i:
                f = M[j][i] / M[i][i]
                if f:
                    for z in range(i, n + 1): M[j][z] -= f * M[i][z]
    return [M[i][n] / M[i][i] for i in range(n)]


def logit(X, y):
    k = len(X[0]); w = [0.] * k
    for _ in range(12):
        H, g = [[0.] * k for _ in range(k)], [0.] * k
        for x, t in zip(X, y):
            q = 1 / (1 + math.exp(-max(-30, min(30, sum(a * c for a, c in zip(w, x)))))); v = q * (1 - q)
            for i in range(k):
                g[i] += (t - q) * x[i]; vi = v * x[i]; Hi = H[i]
                for j in range(i, k): Hi[j] += vi * x[j]
        for i in range(k):
            for j in range(i): H[i][j] = H[j][i]
        step = solve(H, g); w = [a + c for a, c in zip(w, step)]
        if max(map(abs, step)) < 1e-7: break
    return w


def base(rows):
    """The chance of a rise and of a fall from swing, past gains, price and dollars: fitted on one stretch, used on the other."""
    k = 5; mean = [sum(r["x"][j] for r in rows) / len(rows) for j in range(k)]
    sd = [math.sqrt(sum((r["x"][j] - mean[j]) ** 2 for r in rows) / len(rows)) for j in range(k)]
    for r in rows:
        z = [max(-4, min(4, (r["x"][j] - mean[j]) / sd[j])) for j in range(k)]; r["z"] = [1.] + z + [v * v for v in z]
    early, late = [r for r in rows if r["day"] < "2023"], [r for r in rows if r["day"] > "2025"]
    for name, hit in (("pu", lambda r: r["m"] >= BIG), ("pd", lambda r: r["m"] <= -BIG)):
        for a, c in ((early, late), (late, early)):
            w = logit([r["z"] for r in a], [1. if hit(r) else 0. for r in a])
            for r in c: r[name] = 1 / (1 + math.exp(-sum(u * v for u, v in zip(w, r["z"]))))


quarter = lambda r: r["day"][:4] + "q" + str((int(r["day"][5:7]) - 1) // 3)


def tenths(rows, key):
    q = defaultdict(list)
    for r in rows: q[quarter(r)].append(r)
    for v in q.values():
        v.sort(key=lambda r: r[key])
        for i, r in enumerate(v): r["ten_" + key] = 10 * i // len(v)


def like(rows, there, known=lambda r: True):
    """Rises and falls in 1,000 on days without the state, of the same quarter and tenth of the base's chance."""
    out = []
    for key, hit in (("pu", lambda r: r["m"] >= BIG), ("pd", lambda r: r["m"] <= -BIG)):
        cell = defaultdict(lambda: [0, 0, 0])
        for r in rows:
            if not known(r): continue
            k = cell[(quarter(r), r["ten_" + key])]
            if there(r): k[2] += 1
            else: k[0] += 1; k[1] += hit(r)
        n = sum(k[2] for k in cell.values() if k[0]); out.append(round(1000 * sum(k[2] * k[1] / k[0] for k in cell.values() if k[0]) / n, 1))
    return out


def spread(rows, other, by, seed=10, draws=400):
    """The gap in the share of big moves that rose, two sides, drawn again by whole months or whole stocks."""
    import random
    rnd = random.Random(seed); key = (lambda r: r["day"][:7]) if by == "month" else (lambda r: r["s"])
    c = defaultdict(lambda: [0, 0, 0, 0])
    for i, g in ((0, rows), (2, other)):
        for r in g:
            if abs(r["m"]) >= BIG: c[key(r)][i] += 1; c[key(r)][i + 1] += r["m"] > 0
    v = list(c.values()); got = []
    for _ in range(draws):
        a = [sum(z) for z in zip(*(v[rnd.randrange(len(v))] for _ in v))]
        if a[0] and a[2]: got.append(100 * (a[1] / a[0] - a[3] / a[2]))
    got.sort(); return [round(got[int(.025 * len(got))], 1), round(got[int(.975 * len(got)) - 1], 1)]


def mean(v):
    v = [x for x in v if x is not None]
    if not v: return None
    w = sorted(v); lo, hi = w[int(.005 * (len(w) - 1))], w[int(.995 * (len(w) - 1))]
    return {"n": len(v), "percent": round(100 * sum(max(lo, min(hi, x)) for x in v) / len(v), 2)}


PAIRS = ("sales+profit", "profit+pace", "profit+raised", "pace+cash", "profit+last")


def tell(work, published, outfile):
    d = pickle.load(open(f"{work}/days.pkl", "rb")); rows = d["rows"]; J = json.load(open(published)); out = {"what": "the main figures worked out again by a second program from the entries alone; a check of sums, not a test", "dropped": dict(d["drop"])}
    out["all"] = count(rows); out["years"] = {y: count([r for r in rows if r["day"][:4] == y]) for y in ("2019", "2020", "2021", "2022", "2025", "2026")}
    base(rows); tenths(rows, "pu"); tenths(rows, "pd")
    for r in rows:
        if r["lastly"] is not None: r["f"]["last"] = side(r["lastly"] >= .1, r["lastly"] <= -.1)
        for p in PAIRS:
            a, c = p.split("+")
            if a in r["f"] and c in r["f"]: r["f"][p] = 1 if r["f"][a] == r["f"][c] == 1 else -1 if r["f"][a] == r["f"][c] == -1 else 0
    state = {"jumpy": (lambda r: r["jumpy"] is not None and r["jumpy"] >= .1, lambda r: r["jumpy"] is not None), "small": (lambda r: r.get("worth") is not None and r["worth"] < 5e8, lambda r: r.get("worth") is not None)}
    out["states"] = {k: {**count([r for r in rows if t(r)]), "known": sum(map(kn, rows)), "like days": like(rows, t, kn)} for k, (t, kn) in state.items()}
    out["features"] = {}
    for k in ("sales", "pace", "profit", "margin", "raised", "cash", "debt", "shares", "tone", "last") + PAIRS:
        g, w = ([r for r in rows if r["f"].get(k) == v] for v in (1, -1)); a, c = count(g), count(w)
        share = lambda z: round(100 * z["up"] / max(1, z["up"] + z["down"]), 1)
        out["features"][k] = {"known": sum(k in r["f"] for r in rows), "better": a, "worse": c, "of big moves, rose": [share(a), share(c)], "gap by months drawn again": spread(g, w, "month"), "gap by stocks drawn again": spread(g, w, "stock"), "average day": [mean([r["m"] for r in g]), mean([r["m"] for r in w])], "next open over SPY": {h: mean([r[f"g{h}"] for r in g]) for h in (1, 5) + (() if "raised" in k or k == "tone" else (21,))}}
    big = [r for r in rows if abs(r["m"]) >= BIG and r["open"] is not None]
    out["there at the open"] = {n: round(100 * sum(math.log1p(r["open"]) for r in v) / sum(math.log1p(r["m"]) for r in v), 1) for n, v in (("rises", [r for r in big if r["m"] > 0]), ("falls", [r for r in big if r["m"] < 0]))}
    out["next open over SPY, all"] = {h: mean([r[f"g{h}"] for r in rows]) for h in (1, 5, 21)}
    R = J["rule"]; out["rule"] = rule(rows, R)
    json.dump(out, open(outfile, "w"), indent=1); pickle.dump(rows, open(f"{work}/told.pkl", "wb"))


def rule(rows, R):
    """The frozen rule (its own weights) on the big moves of the later years with one of its features known."""
    w = {x["id"]: x["weight"] for x in R["features"]}; big = [r for r in rows if r["day"] > "2025" and abs(r["m"]) >= BIG]
    tried = [r for r in big if any(k in r["f"] for k in w)]
    for r in tried: r["said"] = R["start"] + sum(w[k] * r["f"].get(k, 0) for k in w) > 0
    up = sum(r["m"] > 0 for r in tried); n = len(tried)
    return {"later": len(big), "tried": n, "right": round(100 * sum(r["said"] == (r["m"] > 0) for r in tried) / n, 1), "the commoner side": round(100 * max(up, n - up) / n, 1),
            "said a rise, rose": round(100 * sum(r["said"] and r["m"] > 0 for r in tried) / max(1, sum(r["said"] for r in tried)), 1), "said a fall, rose": round(100 * sum((not r["said"]) and r["m"] > 0 for r in tried) / max(1, sum(not r["said"] for r in tried)), 1)}


if __name__ == "__main__":
    if sys.argv[1] == "days": days(*sys.argv[2:7])
    if sys.argv[1] == "tell": tell(*sys.argv[2:5])
