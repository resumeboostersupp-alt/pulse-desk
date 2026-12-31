"""tests3, part A (register 2026-12-31-tests3-answer-key-check): the answers finished tests were marked with, worked out again
from separate files. None of the site's code is used; for kinds 6 and 7 the site's own answers come from round3-key-site.mjs.
usage: round3_key.py <out.json> [mistake]     folders in KEY_GAMES KEY_CHARTS KEY_PARTS KEY_DIVS KEY_SITE KEY_SERIES
A planted mistake (score goal nospy factor dividend holiday daylight) spoils the check's own side of one kind."""
import csv, datetime, glob, gzip, hashlib, json, os, re, struct, sys
from zoneinfo import ZoneInfo
E, HERE = os.environ, os.path.dirname(os.path.abspath(__file__))
LAST = "2026-12-01"
iso = lambda n: (datetime.date(1970, 1, 1) + datetime.timedelta(days=n)).isoformat()
key = lambda s: re.sub(r"[./ ]", "-", s.strip().upper())

def take(kind, items, want, work):
    """first `want` items in hash order whose second file holds them; work(item) gives (agree, note) or None to pass over"""
    out, passed = [], 0
    for name in sorted(items, key=lambda s: hashlib.sha256(f"tests3|{kind}|{s}".encode()).hexdigest()):
        if len(out) == want: break
        r = work(name)
        if r is None: passed += 1
        else: out.append({"item": name, "agree": r[0], "note": r[1]})
    return {"checked": len(out), "agree": sum(x["agree"] for x in out), "passedOver": passed, "differ": [x for x in out if not x["agree"]], "items": [x["item"] for x in out]}

def nfl(bad):
    ours = {g[0]: (g[4], g[5]) for g in json.load(open(E["KEY_GAMES"] + "/out/nfl-games.json"))}
    table = {r["game_id"]: (r["home_score"], r["away_score"]) for r in csv.DictReader(gzip.open(E["KEY_GAMES"] + "/nfl/games.csv.gz", "rt"))}
    last = {}
    for f in glob.glob(E["KEY_GAMES"] + "/nfl/scores_*.csv"):
        for r in csv.DictReader(open(f)): last[r["game_id"]] = max(last.get(r["game_id"], (0, 0)), (int(r["home"]), int(r["away"])), key=sum)
    def work(g):
        if g not in last or g not in table: return None
        p = last[g]; p = (p[0] + 1, p[1]) if bad == "score" else p; t = tuple(int(x) for x in table[g])
        return tuple(ours[g]) == p == t, f"ours {ours[g]}, plays {p}, table {t}"
    return take(1, ours, 60, work)

def nhl(bad):
    ours = {g[0]: (g[4], g[5]) for g in json.load(open(E["KEY_GAMES"] + "/out/nhl-games.json"))}
    sched, goals = {}, {}
    for f in glob.glob(E["KEY_GAMES"] + "/nhl/schedule_*.csv"):
        for r in csv.DictReader(open(f)): sched[r["game_id"]] = r
    for f in glob.glob(E["KEY_GAMES"] + "/nhl/goals_*.csv"):
        for r in csv.DictReader(open(f)): goals.setdefault(r["game_id"], []).append(r)
    def work(g):
        if g not in sched or g not in goals: return None
        h = a = 0; seen = (0, 0); rows = goals[g][:-1] if bad == "goal" else goals[g]
        for r in rows:                                       # each row must add exactly one goal to one side
            if r["type"] == "SO": continue
            now = (int(r["home"]), int(r["away"])); h += now[0] > seen[0]; a += now[1] > seen[1]; seen = now
        t = (int(sched[g]["home_score"]), int(sched[g]["away_score"]))
        if h == a: h, a = (h + 1, a) if t[0] > t[1] else (h, a + 1)     # level after overtime: a shootout, worth one goal
        return tuple(ours[g]) == (h, a) == t, f"ours {ours[g]}, goals {(h, a)}, schedule {t}"
    return take(2, ours, 60, work)

_charts = {}
def chart(sym):
    if sym not in _charts:
        f = f"{E['KEY_CHARTS']}/cheap-stocks-yahoo-{sym}.json"; bars = None
        if os.path.exists(f):
            r = json.load(open(f))["chart"]["result"][0]; q = r["indicators"]["quote"][0]; bars = {}
            for t, c, h, l, v in zip(r["timestamp"], q["close"], q["high"], q["low"], q["volume"]):
                day = iso(int(t // 86400))
                if c and c > 0 and v is not None and v >= 0 and day <= LAST: bars[day] = (c, max(h or c, c), min(l or c, c))
        _charts[sym] = bars
    return _charts[sym]

def spy_close():
    r = json.load(open(E["KEY_CHARTS"] + "/exploder/yahoo-SPY.json"))["chart"]["result"][0]
    return {iso(int(t // 86400)): c for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if c}

def swing(bad):
    S, trades = spy_close(), {}
    for f in glob.glob(HERE + "/../../../public/swing-past/*.json"):
        for sym, rows in json.load(open(f))["stocks"].items():
            for r in rows: trades[f"{sym} {r[0]} {r[1]}"] = r
    hold = {"P": 5, "V": 15, "G": 10, "M": 5, "RS": 20}
    def work(name):
        sym, r = name.split(" ")[0], trades[name]; b = chart(sym)
        if not b or r[1] not in b: return None
        d = sorted(b); t = d.index(r[1]); c = [b[x][0] for x in d]
        atr = sum(max(b[d[i]][1] - b[d[i]][2], abs(b[d[i]][1] - c[i - 1]), abs(b[d[i]][2] - c[i - 1])) for i in range(t - 13, t + 1)) / 14
        e = t + 1; x, how = e + hold[r[0]], "W"
        for k in range(e + 1, e + hold[r[0]] + 1):
            if c[k] <= c[e] - 2 * atr: x, how = k, "S"; break
            if c[k] >= c[e] + 3 * atr: x, how = k, "T"; break
        units = (c[x] - c[e] - 0.005 * c[e]) / (2 * atr)
        lead = c[x] / c[e] - 1 - 0.005 - (0 if bad == "nospy" else S[d[x]] / S[d[e]] - 1)
        return d[x] == r[2] and how == r[3] and abs(units - r[4]) <= 0.0051 and abs(lead - r[5]) <= 0.000051, f"ours {r[2:]}, again {[d[x], how, round(units, 2), round(lead, 4)]}"
    return take(3, trades, 60, work)

def splits(bad):
    """The closes are the ones the tests count with (round3-strict.mjs `series`: the source chosen, the splits put right).
    Where a test already takes the saved chart there is no second source; those agree by construction, so say so."""
    items, series = {}, {}
    for f in sorted(glob.glob(E["KEY_PARTS"] + "/c5-*.json.gz")):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf"): continue
            for i, q in enumerate(x["sf"]):
                if q and q > 0 and q != 1 and i >= 10 and i + 10 < len(x["d"]) and "2021-12-20" <= iso(x["d"][i]) and iso(x["d"][i + 10]) <= LAST:
                    items[f"{key(x['s'])} {iso(x['d'][i])}"] = (x["d"][i - 10], x["d"][i + 10], q)
    for n in range(9):
        for x in json.load(open(f"{E['KEY_SERIES']}/idx-{n}.json")): series[key(x["id"])] = (n, x["at"], x["len"], x["src"])
    def closes(sym):
        n, at, m, src = series[sym]; w = os.path.getsize(f"{E['KEY_SERIES']}/d-{n}.bin") * 8 // os.path.getsize(f"{E['KEY_SERIES']}/c-{n}.bin")
        with open(f"{E['KEY_SERIES']}/d-{n}.bin", "rb") as f: f.seek(at * w); d = struct.unpack(f"<{m}{'d' if w == 8 else 'i'}", f.read(m * w))
        with open(f"{E['KEY_SERIES']}/c-{n}.bin", "rb") as f: f.seek(at * 8); c = struct.unpack(f"<{m}d", f.read(m * 8))
        return dict(zip((int(q) for q in d), c)), src
    def work(name):
        a, z, factor = items[name]; sym = name.split(" ")[0]; b = chart(sym)
        if not b or iso(a) not in b or iso(z) not in b or sym not in series: return None
        m, src = closes(sym)
        if a not in m or z not in m: return None
        ours = m[z] / m[a] - 1; again = b[iso(z)][0] / b[iso(a)][0] * (factor if bad == "factor" else 1) - 1
        return (ours > 0) == (again > 0) and abs(ours - again) <= 0.01, f"ours {ours:+.4f}, saved chart {again:+.4f}, same side {(ours > 0) == (again > 0)}"
    return take(4, items, 40, work)

def dividends(bad):
    S = spy_close(); T = dict(json.load(open(E["KEY_CHARTS"] + "/below-line-swing-yahoo-SPY.json"))); days = {}
    for sym, v in json.load(open(E["KEY_DIVS"]))["symbols"].items():
        for d, a in v["div"]:
            if "2021-12-20" <= d <= "2026-11-01": days[f"{sym} {d}"] = a
    def work(name):
        sym, d = name.split(" "); b = chart(sym)
        if not b or d not in b: return None
        ds = sorted(b); i = ds.index(d)
        if i < 10 or i + 10 >= len(ds): return None
        a, z = ds[i - 10], ds[i + 10]
        if a not in S or z not in S or a not in T or z not in T: return None
        paid = sum(v for k, v in days.items() if k.split(" ")[0] == sym and a < k.split(" ")[1] <= z) * (10 if bad == "dividend" else 1)
        plain = b[z][0] / b[a][0] - S[z] / S[a] - 0.005; full = (b[z][0] + paid) / b[a][0] - T[z] / T[a] - 0.005
        return (plain > 0) == (full > 0), f"price alone {plain:+.4f}, with dividends {full:+.4f}"
    return take(5, days, 40, work)

def rules():
    """the exchange's days off and early closes, typed out by rule and by name, apart from the site's code"""
    off, early, D, one = set(), set(), datetime.date, datetime.timedelta(1)
    for y in range(2013, 2027):
        def nth(m, wd, n): d = D(y, m, 1); return d + one * ((wd - d.weekday()) % 7 + 7 * (n - 1))
        def shift(d): return d - one if d.weekday() == 5 else d + one if d.weekday() == 6 else d
        a, b, c = y % 19, y // 100, y % 100; h = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
        l = (32 + 2 * (b % 4) + 2 * (c // 4) - h - c % 4) % 7; m = (a + 11 * h + 22 * l) // 451; n = h + l - 7 * m + 114
        thanks, memorial = nth(11, 3, 4), max(D(y, 5, k) for k in range(25, 32) if D(y, 5, k).weekday() == 0)
        ny = D(y, 1, 1); july, xmas = shift(D(y, 7, 4)), shift(D(y, 12, 25))
        off |= {x for x in (ny + one if ny.weekday() == 6 else ny, nth(1, 0, 3), nth(2, 0, 3), D(y, n // 31, n % 31 + 1) - 2 * one, memorial, D(y, 6, 19) if y >= 2022 else None, july, nth(9, 0, 1), thanks, xmas) if x and x.weekday() < 5}
        if y >= 2022: off = {x for x in off if x != D(y, 6, 19)} | {shift(D(y, 6, 19))}
        early |= {thanks + one, D(y, 12, 24)} | ({D(y, 7, 3)} if D(y, 7, 4).weekday() in (1, 2, 3, 4) else set())
    early = {x for x in early if x.weekday() < 5 and x not in off}
    return {x.isoformat() for x in off}, {x.isoformat() for x in early}

def calendar(bad):
    site = json.load(open(E["KEY_SITE"])); off, early = rules()
    if bad == "holiday": off = {(datetime.date.fromisoformat(x) + datetime.timedelta(1)).isoformat() for x in off}
    traded = {d for d, _ in json.load(open(E["KEY_CHARTS"] + "/below-line-swing-yahoo-SPY.json")) if "2013-01-01" <= d <= LAST}
    weekday = lambda d: datetime.date.fromisoformat(d).weekday() < 5
    hol = [d for d in site["holidays"] if d <= LAST and weekday(d)]; half = [d for d in site["halfDays"] if d <= LAST]
    a = take("6 holiday", hol, 20, lambda d: (d in off and d not in traded, f"by rule {d in off}, SPY traded {d in traded}"))
    b = take("6 early", half, 20, lambda d: (d in early and d in traded, f"by rule {d in early}, SPY traded {d in traded}"))
    s = set(site["sessions"])
    return {"checked": a["checked"] + b["checked"], "agree": a["agree"] + b["agree"], "passedOver": 0, "differ": a["differ"] + b["differ"], "items": a["items"] + b["items"],
            "wholeRange": {"sessions": len(s), "openByUsShutInFact": sorted(s - traded), "shutByUsOpenInFact": sorted(traded - s), "holidaysNotByRule": sorted(set(hol) ^ {x for x in off if x <= LAST}), "earlyNotByRule": sorted(set(half) ^ {x for x in early if x <= LAST})}}

ZONES = {"KMDW": "America/Chicago", "KAUS": "America/Chicago", "KMIA": "America/New_York", "KBOS": "America/New_York", "KDCA": "America/New_York", "KNYC": "America/New_York", "KPVD": "America/New_York", "KPHL": "America/New_York", "KLAX": "America/Los_Angeles", "KDEN": "America/Denver"}
def stations(bad):
    site = json.load(open(E["KEY_SITE"]))["stations"]; change = ("2026-03-07", "2026-03-08", "2026-03-09", "2026-10-31", "2026-11-01", "2026-11-02")
    def work(name):
        s, day = name.split(" "); z, d = ZONES[s], datetime.date.fromisoformat(day)
        at = datetime.datetime(d.year, d.month, d.day, 12, tzinfo=ZoneInfo(z)); std = at.utcoffset() - (datetime.timedelta(0) if bad == "daylight" else at.dst())
        start = int((datetime.datetime(d.year, d.month, d.day, tzinfo=datetime.timezone.utc) - std).timestamp() * 1000); end = start + 86400000
        o = site[name]; after = (d + datetime.timedelta(1)).isoformat()
        return o == [start, end, day, day, after], f"ours {o}, again {[start, end]}"
    a = take("7 clocks", [n for n in site if n.split(" ")[1] in change], 12, work); b = take("7", [n for n in site if n.split(" ")[1] not in change], 28, work)
    return {k: a[k] + b[k] for k in a}

if __name__ == "__main__":
    out, bad = sys.argv[1], (sys.argv[2:] or [None])[0]
    res = {f.__name__: f(bad) for f in (nfl, nhl, swing, splits, dividends, calendar, stations)}
    json.dump({"registerId": "2026-12-31-tests3-answer-key-check", "mistake": bad, "checked": sum(r["checked"] for r in res.values()), "agree": sum(r["agree"] for r in res.values()), "kinds": res}, open(out, "w"), indent=1)
    for k, r in res.items(): print(k, r["checked"], r["agree"], "passed over", r["passedOver"], r["differ"][:4] if not bad else len(r["differ"]), r.get("wholeRange", "") if not bad else "")
