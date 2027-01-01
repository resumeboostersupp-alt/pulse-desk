#!/usr/bin/env python3
"""cause10: the main figures of the cause rounds, worked out again from the kept raw files by a program written from the
register's entries alone. Its first version was
committed before the code of rounds 3, 5, 6 and 9 was opened. It scores nothing: it checks sums. Prices are read one stock at a time. Only counts and averages leave it.
WAY says how the entries' open points are read: "own" as first written here; "first" as the first programs read them (then
every count must be theirs, which shows that nothing else differs); "points" as "first", but with the sales growth of the
entry in points of growth, where the first program had taken logs.
  python3 -I scripts/cause10-again.py days <list dir> <events.json> <extras.json> <filings dir> <work dir> <own|first|points>
  python3 -I scripts/cause10-again.py tell <work dir> <round5.json> <again-WAY.json> <own|first|points>
  python3 -I scripts/cause10-again.py moves <list dir> <events.json> <extras.json> <round 6 events.json> <work dir/moves.json>
  python3 -I scripts/cause10-again.py falls <list dir> <events.json> <work dir/falls.json>
  python3 -I scripts/cause10-again.py traps <work dir> <work dir/traps.json>
  python3 -I scripts/cause10-again.py keep <work dir> <research/cause/round10.json>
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


def results_days(b, ev, s, c, p, d, drop, way):
    """cause9's results days of one stock."""
    e = ev["events"].get(s, {}); cal = e.get("results-calendar", []); out, last = [], -10 ** 9
    papers = sorted(set(e.get("results", [])))
    if way != "own":  # a second paper within 20 sessions, the twentieth too, is left out before anything else is asked
        kept = []
        for t in papers:
            if not kept or t - kept[-1] > 20: kept.append(t)
        papers = kept
    for t in papers:
        if t < 64 or b.days[t] < "2019-01-01" or closed(b.days[t]) or closed(b.days[t - 63 - (way != "own")]): continue  # 63 back from the close before
        if not (p[t - 1] >= 5 and d[t - 1] >= 1e6): drop["price or dollars"] += 1; continue
        if any(2 <= t - x <= 10 for x in cal) and not any(abs(t - x) <= 1 for x in cal): drop["after the news"] += 1; continue
        if not (c[t] > 0 and c[t - 1] > 0 and b.spy[t] > 0 and b.spy[t - 1] > 0): drop["no price"] += 1; continue
        x = readings(c, p, d, t - 1)
        if x is None: drop["no base"] += 1; continue
        if way == "own" and t - last < 20: drop["again within 20"] += 1; continue
        last = t
        move = (c[t] / c[t - 1]) / (b.spy[t] / b.spy[t - 1]) - 1
        doubt = any(b.days[t - 63] < z <= b.days[t] for z in b.doubts.get(s, [])) if way == "own" else any(b.days[t - 66] <= z <= b.days[min(t + 1, b.T - 1)] for z in b.doubts.get(s, []))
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
                else: per[r["symbol"]].append((at, r["form"], r["cik"], v.get("sue_xbrl"), v.get("accruals"), v.get("debt_assets"), v.get("shares_out"), r["filed"], v.get("shares_at"), v.get("xbrl_end") or ""))
        elif f.startswith("fh-0"):
            for l in gzip.open(f"{where}/{f}", "rt"):
                r = json.loads(l); hist[r["symbol"]] = [(x[0], x[1], [*x[3], x[4] if len(x) > 4 else {}]) for x in r["rows"]]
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


def features(r, b, F, splits, way):
    """What the results said: 1 the better side, -1 the worse, 0 between; a name that is missing was not known."""
    per, pr, hist, sales = F; s, t, out = r["s"], r["t"], {}
    before, day = date(b.days[t - 1]), date(b.days[t])
    eve, morning, close = before.replace(hour=16), day.replace(hour=9, minute=30), day.replace(hour=16)
    rel = [x for x in pr.get(s, []) if eve < x[0] < close]
    if rel:
        x = rel[-1]
        g = x[1]; r["when"] = "in the session" if x[0] >= day.replace(hour=9, minute=30) else "before the open"
        if g is not None: out["raised"] = 1 if g == "RAISED" else -1 if g != "CUT" else 0
        old = [y for y in pr[s] if y[0] <= eve and 60 <= (day - y[0]).days <= 200 and not closed(str(y[0])[:10])]
        if num(x[2]) and old and num(old[-1][2]): out["tone"] = side(x[2] - old[-1][2] >= .15, x[2] - old[-1][2] <= -.15)
    rep = [x for x in per.get(s, []) if eve < x[0] < morning and x[1] in ("10-Q", "10-K")]
    if not rep: return out
    at, _, cik, sue, accr, debt, shares, filed, on, end = rep[-1]
    if num(sue): out["profit"] = side(sue > 0, sue < 0)
    row = [x for x in sales.get(cik, []) if abs((x[0] - at).total_seconds()) < 120]
    if row and row[-1][1] not in ("tiny-base", "no-revenue", "jump", "lumpy", "too-few"):
        _, _, g0, g1, grow = row[-1]
        if num(grow): out["sales"] = side(grow >= .2, grow < 0)
        older = [x for x in sales[cik] if 60 * 86400 <= (day.replace(hour=9, minute=30) - x[0]).total_seconds() <= 200 * 86400 and not closed(str(x[0])[:10])]
        if num(g0) and num(g1) and (way == "own" or older and g0 != g1): z = g0 - g1 if way == "first" else math.exp(g0) - math.exp(g1); out["pace"] = side(z >= .05, z <= -.05)
    prev = [x for x in per[s] if x[1] in ("10-Q", "10-K") and 60 <= (at - x[0]).days <= 200 and not closed(str(x[0])[:10])]
    if prev:
        q = prev[-1]
        if num(accr) and num(q[4]): z = accr - q[4]; out["cash"] = side(z <= -.01, z >= .01)
        if num(debt) and num(q[5]): z = debt - q[5]; out["debt"] = side(z <= -.02, z >= .02)
        if num(shares) and num(q[6]) and q[6] > 0 and shares > 0:
            k = 1
            for w, f in splits.get(s, []):
                if (str(q[0])[:10] < w <= str(at)[:10]) if way == "own" else (q[8] and on and q[8] < w <= on and abs(f - 1) >= .04): k *= f
            z = shares / (q[6] * k) - 1
            if 1 / 3 < z + 1 < 3 if way == "own" else (on and q[8] and end > q[9]): out["shares"] = side(z <= -.01, z >= .02)
        h = {x[0]: x[2] for x in hist.get(s, [])}; now, was = (h.get(str(at)[:10]), h.get(str(q[0])[:10])) if way == "own" else (h.get(filed), h.get(q[7]))
        # the whole of a company's sales can stand under another heading than the one kept first
        if way != "own": now, was = ([*v[:11], max([x for x in (v[11], *v[13].values()) if x is not None], default=0)] if v else None for v in (now, was))
        if now and was and all(num(v[k]) for v in (now, was) for k in (9, 11)) and all(v[11] > 0 and (way == "own" or v[11] >= max(v[9], v[10] or 0)) for v in (now, was)):
            z = now[9] / now[11] - was[9] / was[11]; out["margin"] = side(z >= .01, z <= -.01)
    return out


date = lambda d: datetime(int(d[:4]), int(d[5:7]), int(d[8:10]), tzinfo=NY)


def days(listdir, events, extras, filingsdir, work, way):
    b = Board(listdir); ev = json.load(open(events)); ex = json.load(open(extras)); drop = Counter(); out = []
    F = filings(filingsdir); print("filings read", flush=True)
    for i, s in enumerate(b.syms):
        if "results" not in ev["events"].get(s, {}): continue
        c, p, d, o = b.closes(i), b.then(i), b.dollars(i), b.opens(i)
        mine = results_days(b, ev, s, c, p, d, drop, way)
        # a step between the price as it traded and today's basis is a split: the day it took effect and its size
        splits = [(b.days[t], (p[t - 1] / c[t - 1]) / (p[t] / c[t])) for t in range(1, b.T) if c[t] > 0 and c[t - 1] > 0 and p[t] > 0 and p[t - 1] > 0 and abs((p[t - 1] / c[t - 1]) / (p[t] / c[t]) - 1) > .02]
        sess = sorted(set(ev["events"][s]["results"])); divs = set(ex["dividends"].get(s, []))
        for r in mine:
            t = r["t"]
            # the last two to four results sessions, 260 back at most, none in a closed year nor beyond one
            past = []
            for u in reversed([u for u in sess if u < t and t - u <= 260]):
                if closed(b.days[u]) or (r["day"] >= "2025" and b.days[u] < "2025"): break
                if way == "own" and past and past[-1][0] - u < 20: continue
                if c[u] > 0 and c[u - 1] > 0: past.append((u, (c[u] / c[u - 1]) / (b.spy[u] / b.spy[u - 1]) - 1))
                if len(past) == 4: break
            r["jumpy"] = None if len(past) < 2 else sum(abs(x[1]) for x in past) / len(past)
            r["lastly"] = past[0][1] if past and (way == "own" or t - past[0][0] <= 130) else None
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
            r["f"] = features(r, b, F, {s: splits}, way); r["sector"] = b.sector[i]
        out += mine
    pickle.dump({"rows": out, "drop": drop, "days": b.days}, open(f"{work}/days-{way}.pkl", "wb"))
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


def tell(work, published, outfile, way):
    d = pickle.load(open(f"{work}/days-{way}.pkl", "rb")); rows = d["rows"]; J = json.load(open(published)); out = {"what": "the main figures worked out again by a second program from the entries alone; a check of sums, not a test", "dropped": dict(d["drop"])}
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
    json.dump(out, open(outfile, "w"), indent=1); pickle.dump(rows, open(f"{work}/told-{way}.pkl", "wb"))


def rule(rows, R):
    """The frozen rule (its own weights) on the big moves of the later years with one of its features known."""
    w = {x["id"]: x["weight"] for x in R["features"]}; big = [r for r in rows if r["day"] > "2025" and abs(r["m"]) >= BIG]
    tried = [r for r in big if any(k in r["f"] for k in w)]
    for r in tried: r["said"] = R["start"] + sum(w[k] * r["f"].get(k, 0) for k in w) > 0
    up = sum(r["m"] > 0 for r in tried); n = len(tried)
    return {"later": len(big), "tried": n, "right": round(100 * sum(r["said"] == (r["m"] > 0) for r in tried) / n, 1), "the commoner side": round(100 * max(up, n - up) / n, 1),
            "said a rise, rose": round(100 * sum(r["said"] and r["m"] > 0 for r in tried) / max(1, sum(r["said"] for r in tried)), 1), "said a fall, rose": round(100 * sum((not r["said"]) and r["m"] > 0 for r in tried) / max(1, sum(not r["said"] for r in tried)), 1)}


def moves(listdir, events, extras, drugs, outfile):
    """The list of big one-day moves, what stood beside them (rounds 3 and rise7), the FDA's decisions (round 6), and the days
    with results due (rise9) over every open day instead of one in five."""
    b = Board(listdir); ev = json.load(open(events)); div = json.load(open(extras))["dividends"]; E = ev["events"]; start = bisect_left(b.days, "2019-01-01")
    band = lambda p: 0 if p < 10 else 1 if p < 20 else 2 if p < 50 else 3
    day = [[] for _ in b.days]; due, usual = [0, 0, 0], [0, 0, 0]; basis = Counter(); drug = json.load(open(drugs))["events"]; by = defaultdict(list); told = defaultdict(lambda: [0, 0, 0, 0])
    for x in drug: by[x["s"]].append(x)
    for i, s in enumerate(b.syms):
        c, p, d = b.closes(i), b.then(i), b.dollars(i); doubt = b.doubts.get(s, [])
        for t in range(start, b.T):
            if closed(b.days[t]) or closed(b.days[t - 1]) or not (c[t] > 0 and c[t - 1] > 0 and p[t - 1] >= 5 and d[t - 1] >= 1e6 and b.spy[t] > 0 and b.spy[t - 1] > 0): continue
            day[t].append((c[t] / c[t - 1], band(p[t - 1]), d[t - 1], i))
        # the $5 line on today's share basis against the price as it traded
        for t in E.get(s, {}).get("results", []):
            if t > start and not closed(b.days[t]) and d[t - 1] >= 1e6 and c[t] > 0 and c[t - 1] > 0 and b.days[t] <= LAST:
                then, now = p[t - 1] >= 5, c[t - 1] >= 5; m = c[t] / c[t - 1] / (b.spy[t] / b.spy[t - 1]) - 1
                basis["results papers, $5 then"] += then; basis["of them under $5 on today's shares"] += then and not now; basis["under $5 then, $5 on today's shares"] += now and not then
                if then: basis["rises"] += m >= BIG; basis["falls"] += m <= -BIG
                if now: basis["rises by today's shares"] += m >= BIG; basis["falls by today's shares"] += m <= -BIG; basis["days by today's shares"] += 1
                if then and abs(m) >= BIG: basis["big on the first day without a dividend"] += t in set(div.get(s, []))
        # rise9: results due, 58 to 62 sessions after the last; a first close 15% away within five
        res = sorted(E.get(s, {}).get("results", [])); since = ev["filings"].get(s, 10 ** 9); dn = {bisect_left(b.days, z) for z in doubt}
        for t in range(bisect_left(b.days, "2020-01-02"), bisect_right(b.days, "2026-09-01")):
            if not (p[t] >= 5 and d[t] >= 1e6 and c[t] > 0) or since > t - 63 or closed(b.days[t]) or closed(b.days[t - 63]) or closed(b.days[t + 63]) or readings(c, p, d, t) is None: continue
            if any(t - 63 <= z <= t + 63 for z in dn): continue
            k = bisect_right(res, t) - 1; v = [c[j] / c[t] for j in range(t + 1, t + 6) if c[j] > 0]
            if not v: continue
            for q in ([usual] if not (k >= 0 and 58 <= t - res[k] <= 62) else [usual, due]): q[0] += 1; q[1] += max(v) >= 1.15; q[2] += min(v) <= .85
        for x in by.get(s, []):
            a, t = x["d"] - 1, x["t"]
            if c[a] > 0 and c[t] > 0 and not closed(b.days[t]) and b.days[t] <= LAST:
                m = c[t] / c[a] / (b.spy[t] / b.spy[a]) - 1; q = told[x["kind"]]; q[0] += 1; q[1] += m >= BIG; q[2] += m <= -BIG; q[3] += abs(m) < .05
    out = {"jumps": {}, "falls": {}}; seen = {1: [], -1: []}; over = defaultdict(int); last = {}
    for t, v in enumerate(day):
        if not v: continue
        sp = b.spy[t] / b.spy[t - 1]; w = sorted(x[2] for x in v); lo, hi = w[len(w) // 3], w[2 * len(w) // 3]; third = lambda x: 0 if x < lo else 1 if x < hi else 2
        cell, wide = defaultdict(list), defaultdict(list)
        for x in v: cell[(x[1], third(x[2]))].append(x[0]); wide[third(x[2])].append(x[0])
        over[t] = sum(x[0] / sp - 1 >= BIG for x in v)
        for g, k, dol, i in v:
            if abs(g / sp - 1) < BIG: continue
            z = sorted(cell[(k, third(dol))])
            if len(z) < 21: z = sorted(wide[third(dol)])
            mid = z[len(z) // 2]; way = 1 if g > sp else -1
            if (g / mid - 1) * way < BIG: continue
            seen[way].append((t, i, g))
    news = {"agreement", "agreement-ended", "deal-closed", "other-news"}; named = news | {"results", "results-calendar", "bankruptcy", "listing-notice", "chiefs", "activist", "insider-buy", "small-deal", "financing"}
    papers8 = news | {"results", "chiefs", "listing-notice", "bankruptcy", "share-sale", "charter"}
    for way, name in ((1, "jumps"), (-1, "falls")):
        n = Counter()
        for t, i, g in seen[way]:
            s = b.syms[i]; n["all over SPY and like-traded stocks"] += 1
            if any(z in b.days[max(0, t - 2):t + 3] for z in b.doubts.get(s, [])): n["price in doubt, left out"] += 1; continue
            if ev["filings"].get(s, 10 ** 9) > t - 1: n["filing list not held"] += 1; continue
            k = {x for x, v in E.get(s, {}).items() if t in v or t - 1 in v}; n["looked at"] += 1; n["a news paper"] += bool(k & news); n["a news paper, no results"] += bool(k & news) and "results" not in k; n["results"] += "results" in k; n["two kinds of paper or more"] += len(k & papers8) > 1
            n["no 8-K we sort"] += not k & papers8; n["company news by rise7's kinds"] += bool(k & named); n["on the first day without a dividend"] += t in div.get(s, [])
            if way > 0 and not k & named: n["no news, SPY up 2%"] += b.spy[t] / b.spy[t - 1] >= 1.02; n["no news, 20 others jumped"] += over[t] - 1 >= 20
        out[name] = dict(n); out[name]["stocks"] = len({i for _, i, _ in seen[way]}); days_ = Counter(t for t, _, _ in seen[way]); out[name]["days"] = len(days_); out[name]["on the ten busiest days"] = sum(x for _, x in days_.most_common(10))
    f = lambda q: {"days": q[0], "rises": per1000(q[0], q[1]), "falls": per1000(q[0], q[2])}
    out["results due"] = f(due); out["all days of rise9's kind"] = f(usual); out["basis"] = dict(basis); out["drugs"] = {k: dict(zip(("events", "jumped", "fell", "hardly"), v)) for k, v in told.items()}
    json.dump(out, open(outfile, "w"), indent=1); print(json.dumps(out, indent=1))


def traps(work, outfile):
    """One count for each of the program's traps, on the days of the rounds (the way "points")."""
    import random
    rows = pickle.load(open(f"{work}/told-points.pkl", "rb")); out = {}; big = [r for r in rows if abs(r["m"]) >= BIG]; jumpy = [r for r in rows if r["jumpy"] is not None and r["jumpy"] >= .1]
    at_open = lambda v: round(100 * sum(math.log1p(r["open"]) / math.log1p(r["m"]) for r in v) / len(v), 1) if v else None
    share = lambda v: round(100 * sum(r["m"] > 0 for r in v) / len(v), 1) if v else None
    gap = lambda v, k: [len([r for r in v if r["f"].get(k) == 1]), share([r for r in v if r["f"].get(k) == 1]), len([r for r in v if r["f"].get(k) == -1]), share([r for r in v if r["f"].get(k) == -1])]
    seen = [r for r in rows if "when" in r]; w = {}
    for k in ("before the open", "in the session"):
        v = [r for r in seen if r["when"] == k]; b2 = [r for r in v if abs(r["m"]) >= BIG and r["open"] is not None]
        w[k] = {**count(v), "of its big moves, there at the open (mean share)": at_open(b2), "half or more there at the open": sum(math.log1p(r["open"]) / math.log1p(r["m"]) >= .5 for r in b2), "of": len(b2), "raised: big moves, share that rose; the other side": gap(b2, "raised"), "tone": gap(b2, "tone")}
    out["release before or in the session"] = w
    def many(v):
        c = Counter(r["s"] for r in v); n = len(v); top = sum(x for _, x in c.most_common(50)); return {"days": n, "stocks": len(c), "on the 50 stocks with most": top, "once only": sum(x == 1 for x in c.values())}
    out["one stock many times"] = {"all": many(rows), "big": many(big), "jumpy": many(jumpy), "jumpy and big": many([r for r in jumpy if abs(r["m"]) >= BIG])}
    first = {}
    for r in sorted(jumpy, key=lambda r: r["day"]): first.setdefault(r["s"], r)
    def drawn(v, by):
        rnd = random.Random(7); g = defaultdict(lambda: [0, 0, 0])
        for r in v: q = g[r["s"] if by == "stock" else r["day"][:7]]; q[0] += 1; q[1] += r["m"] >= BIG; q[2] += r["m"] <= -BIG
        g = list(g.values()); z = []
        for _ in range(1000):
            a = [sum(x) for x in zip(*(g[rnd.randrange(len(g))] for _ in g))]; z.append((1000 * a[1] / a[0], 1000 * a[2] / a[0]))
        return [[round(sorted(x[j] for x in z)[k]) for k in (25, 974)] for j in (0, 1)]
    out["jumpy, ranges"] = {"months drawn again": drawn(jumpy, "month"), "stocks drawn again": drawn(jumpy, "stock"), "only a stock's first such day": count(list(first.values()))}
    years = Counter(r["day"][:4] for r in jumpy); al = {y: count([r for r in rows if r["day"][:4] == y]) for y in years}
    out["years"] = {"jumpy days by year": dict(sorted(years.items())), "all days, each year as often as it is among the jumpy": [round(sum(n * al[y][k] for y, n in years.items()) / len(jumpy), 1) for k in ("rises", "falls")], "jumpy by year": {y: [count([r for r in jumpy if r["day"][:4] == y])[k] for k in ("rises", "falls")] for y in sorted(years)}}
    cut = sorted(r["dollars"] for r in rows); lo, hi = cut[len(cut) // 3], cut[2 * len(cut) // 3]; out["size"] = {}
    for n, f in (("least traded third", lambda r: r["dollars"] < lo), ("middle third", lambda r: lo <= r["dollars"] < hi), ("most traded third", lambda r: r["dollars"] >= hi)):
        v = [r for r in rows if f(r)]; b2 = [r for r in v if abs(r["m"]) >= BIG]
        out["size"][n] = {**count(v), "release read, in 100": round(100 * sum("raised" in r["f"] for r in v) / len(v), 1), "report the same evening, in 100": round(100 * sum("profit" in r["f"] for r in v) / len(v), 1), **{k: gap(b2, k) for k in ("sales", "pace", "profit", "margin", "raised", "tone", "profit+pace")}}
    six = ("sales", "pace", "profit", "margin", "raised", "tone"); out["several things in one release"] = {"big moves": len(big), "features known, none to six": [sum(sum(k in r["f"] for k in six) == n for r in big) for n in range(7)], "better and worse at once": sum(len({r["f"].get(k) for k in six} & {1, -1}) == 2 for r in big)}
    split = [r for r in rows if r.get("split")]; out["splits and payouts"] = {"price then under today's-share line": None, "results day is the first day without the dividend": sum(r["exdiv"] for r in rows), "of those big": sum(r["exdiv"] and abs(r["m"]) >= BIG for r in rows)}
    # how many missing days it would take: gone companies as a share of all results days, falling k times as often
    a = count(rows); out["gone companies"] = {f"{g} gone for every 100 held, falling {k} times as often": round((a["falls"] * 100 + a["falls"] * k * g) / (100 + g), 1) for g in (25, 50, 100) for k in (1.5, 2)}
    near = [r for r in big if abs(r["m"]) < .16]; out["near the line"] = {"big moves under 16%": len(near), "of": len(big)}
    json.dump(out, open(outfile, "w"), indent=1); print(json.dumps(out, indent=1))


def keep(work, outfile):
    """What the repository keeps: counts only."""
    R = lambda n: json.load(open(f"{work}/{n}.json")); full = lambda g: {"n": g["days"], "jumped": round(1000 * g["up"] / g["days"], 5), "fell": round(1000 * g["down"] / g["days"], 5)}
    own, first, pts = R("again-own"), R("again-first"), R("again-points")
    json.dump({"registerId": "2027-01-01-cause10-sales-pace-in-points", "note": "Counts of the second program (scripts/cause10-again.py). Past days described; nothing here is scored.",
        "pace": {n: {"better": full(pts["features"][n]["better"]), "worse": full(pts["features"][n]["worse"]), "ofBigMovesRose": pts["features"][n]["of big moves, rose"], "gapMonthsDrawnAgain": pts["features"][n]["gap by months drawn again"], "gapStocksDrawnAgain": pts["features"][n]["gap by stocks drawn again"]} for n in ("pace", "profit+pace", "pace+cash")}, "ruleInPoints": pts["rule"],
        "entriesAsReadBlind": own, "firstProgramsWay": first, "moves": R("moves"), "falls": R("falls"), "traps": R("traps")}, open(outfile, "w"), indent=1)


def falls(listdir, events, outfile):
    """Round 1's falls under its own rule, and the falls that rule threw out because they were the size of a plain split."""
    b = Board(listdir); ev = json.load(open(events)); start = bisect_left(b.days, "2019-01-01"); all_ = [array("d") for _ in b.days]; found = []; n = Counter(); news = {"agreement", "agreement-ended", "deal-closed", "other-news"}
    for i, s in enumerate(b.syms):
        c, p, d = b.closes(i), b.then(i), b.dollars(i)
        for t in range(start, b.T):
            if closed(b.days[t]) or closed(b.days[t - 1]) or not (c[t] > 0 and c[t - 1] > 0 and p[t - 1] >= 5 and d[t - 1] >= 1e6 and b.spy[t] > 0 and b.spy[t - 1] > 0): continue
            g = c[t] / c[t - 1]; m = g / (b.spy[t] / b.spy[t - 1]) - 1; all_[t].append(m)
            if m <= -BIG: found.append((i, t, g, m))
    mid = [sorted(v)[len(v) // 2] if v else 0 for v in all_]
    for i, t, g, m in found:
        if (1 + m) / (1 + mid[t]) - 1 > -BIG: n["not under the middle stock"] += 1; continue
        s = b.syms[i]; k = "size of a split" if any(abs(g / x - 1) <= .03 for x in (1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 10, 2 / 3)) else "falls"; e = {x for x, v in ev["events"].get(s, {}).items() if t in v or t - 1 in v}; doubt = any(z in b.days[t - 2:t + 3] for z in b.doubts.get(s, []))
        n[k] += 1; n[k + ", price in doubt"] += doubt; n[k + ", a stored split near"] += any(abs(t - u) <= 2 for u in ev["events"].get(s, {}).get("split", [])); n[k + ", results or their calendar day"] += bool(e & {"results", "results-calendar"}) and not doubt
        if ev["filings"].get(s, 10 ** 9) <= t - 1: n[k + ", filing list held"] += 1; n[k + ", a news paper"] += bool(e & news); n[k + ", a news paper, no results"] += bool(e & news) and "results" not in e; n[k + ", a results paper"] += "results" in e
    json.dump(dict(n), open(outfile, "w"), indent=1); print(dict(n))


if __name__ == "__main__":
    if sys.argv[1] == "days": days(*sys.argv[2:8])
    if sys.argv[1] == "tell": tell(*sys.argv[2:6])
    if sys.argv[1] == "moves": moves(*sys.argv[2:7])
    if sys.argv[1] == "traps": traps(*sys.argv[2:4])
    if sys.argv[1] == "keep": keep(*sys.argv[2:4])
    if sys.argv[1] == "falls": falls(*sys.argv[2:5])
