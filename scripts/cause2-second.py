#!/usr/bin/env python3
"""cause2 worked out a second time, by code that shares nothing with src/lib/cause or scripts/cause2-study.mjs. Written from the
two entries 2026-12-30-cause2-when-the-move-began and 2026-12-30-cause2-what-was-left. No request; files outside the repository only.

  python3 -I scripts/cause2-second.py day <made.json> <numbers.json>                                    every number of every made-up stock-day
  python3 -I scripts/cause2-second.py study <parts dir> <rows.jsonl> <scored.json> <others.json or number>   every cell, p, correction and answer
  python3 -I scripts/cause2-second.py describe <parts dir> <rows.jsonl> <described.json> [lead,lead]     shares, starts, paper against price
"""
import base64, gzip, json, math, os, struct, sys, zlib
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York"); NO = -32768; wrong = defaultdict(list)
HALF = {"2019-07-03", "2019-11-29", "2019-12-24", "2020-11-27", "2020-12-24", "2021-11-26", "2022-11-25", "2025-07-03", "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24"}
closing = lambda d: 780 if d in HALF else 960
def cut(v, scale=1.0):
    if v is None or not math.isfinite(v): return NO
    return int(max(-32767, min(32767, math.floor(v * scale + 0.5))))

def one(day, spy):
    """The kept numbers of a stock-day, by name, straight from the entry."""
    a, z = day["from"], day["to"]; zero = closing(a) - 1440; end = closing(z); r = {}
    def place(ms):
        t = datetime.fromtimestamp(ms / 1000, timezone.utc).astimezone(NY); d = t.date().isoformat(); m = t.hour * 60 + t.minute
        return (d, m)
    def table(bars):
        got = {}
        for b in bars:
            # a minute without one of its prices is no minute
            if any(not isinstance(b[k], (int, float)) or not math.isfinite(b[k]) or b[k] <= 0 for k in "ohlc") or b["h"] < b["l"]: continue
            d, m = place(b["t"]); x = m - 1440 if d == a else m if d == z else None
            if x is not None and zero - 60 <= x < end: got[x] = b
        return got
    B, S = table(day["bars"]), table(spy); xs = sorted(B); pre = [x for x in xs if x < zero]; win = [x for x in xs if x >= zero]; reg = [x for x in win if x >= 570]
    if not xs: return {"status": 1}
    if not pre: return {"status": 2}
    if not reg: return {"status": 3}
    P0 = B[pre[-1]]["c"]; G = math.log(B[reg[-1]]["c"] / P0); ln = lambda v: math.log(v / P0); usd = lambda x: B[x]["v"] * B[x]["vw"]; width = lambda x: (B[x]["h"] - B[x]["l"]) / B[x]["vw"]
    r.update(status=0, g=cut(G, 1e4), outRange=cut(width(reg[-1]), 1e4), outX=reg[-1], evening=sum(x < 0 for x in win), early=sum(0 <= x < 570 for x in win), regular=len(reg), openX=reg[0], prevX=pre[-1])
    paid = [x for x in win if x >= zero + 5]; total = sum(map(usd, paid)); r["money"] = cut(math.log(total), 1000) if total > 0 else NO
    def price(T): before = [x for x in win if x < T]; return ln(B[before[-1]]["c"]) if before else 0.0
    def part(T): return cut(sum(usd(x) for x in paid if x < T) / total, 1e4) if total > 0 else NO
    clock = {"20:00": zero + 240, "7:00": 420, "8:00": 480, "9:30": 570, "+1": 571, "+5": 575, "+15": 585, "+30": 600, "+60": 630, "12:00": 720}
    for k, T in clock.items(): r["g@" + k] = cut(price(T), 1e4); r["money@" + k] = part(T)
    r["g@open"] = cut(ln(B[reg[0]]["o"]), 1e4); r["money@open"] = part(570)
    sx = sorted(S); lastSpy = S[sx[-1]]["c"]
    def enter(T, names):
        later = [x for x in win if x > T]
        if not later or (T >= 570 and later[0] - T > 15): return
        x = later[0]; s = [y for y in sx if y <= x]
        for n, v in zip(names, (cut(ln(B[x]["vw"]), 1e4), x, cut(width(x), 1e4), cut(math.log(lastSpy / S[s[-1]]["vw"]), 1e4) if s else NO)): r[n] = v
    for k in ["20:00", "7:00", "8:00", "open", "+1", "+5", "+15", "+30", "+60", "12:00"]: enter(reg[0] if k == "open" else clock[k], [f"in@{k}", f"inX@{k}", f"inRange@{k}", f"spy@{k}"])
    if abs(B[reg[-1]]["c"] / P0 - 1) >= 0.05 - 1e-12:
        beyond = [(1 if G > 0 else -1) * ln(B[x]["vw"]) >= abs(G) / 4 - 1e-12 for x in win]
        never = [i for i, v in enumerate(beyond) if not v]; i = never[-1] + 1 if never else 0
        if i < len(win): r["lastStart"] = win[i]; r["beforeLast"] = win[i - 1] if i else pre[-1]
        runs = [i for i in range(len(win) - 2) if all(beyond[i:i + 3])]
        if runs: r["firstHold"] = win[runs[0]]; r["beforeFirst"] = win[runs[0] - 1] if runs[0] else pre[-1]
    line = max(50000, 10 * sum(map(usd, pre)) / 12)
    for x in paid:
        if sum(usd(y) for y in range(x - 4, x + 1) if y in B and y >= zero + 5) >= line: r["burst"] = x; break
    for kind, ms in day["papers"].items():
        if ms is None: continue
        d, m = place(ms)
        x = (m - 1440 if m < closing(a) + 240 else 0) if d == a else (m if m >= 240 else 0) if d == z else 0 if a < d < z else None
        if x is None or x < zero or x >= end: continue
        r[kind + "X"] = x; r[kind + "Before"] = cut(price(x), 1e4)
        for k in (1, 5, 15, 60):
            T = (x or 240) + k
            if T < end: r[f"{kind}G+{k}"] = cut(price(T), 1e4); enter(T, [f"{kind}In+{k}", f"{kind}InX+{k}", f"{kind}InRange+{k}", f"{kind}Spy+{k}"])
    return r

def day(made, numbers):
    M, N = json.load(open(made)), json.load(open(numbers)); n = 0
    for i, (d, row) in enumerate(zip(M["days"], N["rows"])):
        mine = one(d, M["spy"][d["to"]])
        for c, v in zip(N["cols"], row):
            n += 1; w = mine.pop(c, NO)
            # changes, shares and ranges are rounded, and a tie may fall either way; minutes and counts must be the same
            exact = v == NO or w == NO or "X" in c or c in ("status", "evening", "early", "regular", "lastStart", "beforeLast", "firstHold", "beforeFirst", "burst")
            if abs(w - v) > (0 if exact else 1): wrong[c].append((i, d["truth"], w, v))
        if mine: wrong["not among the columns"].append((i, sorted(mine)))
    print(f"{len(M['days'])} stock-days, {n} numbers")

def store(parts, rows):
    kept = {}
    for f in sorted(os.listdir(parts)):
        if not f.endswith(".json.gz"): continue
        j = json.load(gzip.open(os.path.join(parts, f))); cols = j["cols"]
        for u in j["units"]:
            if not u.get("body"): continue
            raw = zlib.decompress(base64.b64decode(u["body"]), -15); n = len(u["symbols"]); v = struct.unpack(f"<{n * len(cols)}h", raw)
            for i, s in enumerate(u["symbols"]): kept[(s, u["to"])] = {c: v[k * n + i] for k, c in enumerate(cols) if v[k * n + i] != NO}
    out = []
    for l in open(rows):
        lot, what, s, a, z, of, *more = json.loads(l); out.append((lot, what, s, z, kept.get((s, z)), more[0] if more else None))
    return out

def tail(t, df):
    """Upper tail of Student's t by Simpson's rule on its density, in the angle whose tangent is t over the root of df."""
    if t < 0: return 1 - tail(-t, df)
    a = math.atan(t / math.sqrt(df)); c = math.exp(math.lgamma((df + 1) / 2) - math.lgamma(df / 2)) / math.sqrt(math.pi); hi = math.pi / 2; n = 20000; h = (hi - a) / n
    f = lambda x: max(0.0, math.cos(x)) ** (df - 1)
    return c * h / 3 * (f(a) + f(hi) + sum((4 if k % 2 else 2) * f(a + k * h) for k in range(1, n)))
mean = lambda v: sum(v) / len(v)
def sessions(cases, k):
    by = defaultdict(list)
    for c in cases:
        if c[k] is not None: by[c["day"]].append(c[k])
    if not by: return 0, None, None
    v = [mean(x) for x in by.values()]; m = mean(v); se = math.sqrt(sum((x - m) ** 2 for x in v) / (len(v) - 1) / len(v)) if len(v) > 1 else 0
    return len(v), m, m / se if se > 0 else None
def cell(rows, take, state, lo, hi, side, names):
    out, nobody = [], 0
    for lot, what, s, z, r, _ in rows:
        if r is None or r.get("status") != 0 or not take(lot, what): continue
        v = state(r)
        if v is None: continue
        up = side * (math.exp(v / 1e4) - 1)
        if up < lo - 1e-12 or up >= hi - 1e-12: continue
        if names[0] not in r or r[names[1]] >= r["outX"]: nobody += 1; continue
        gain = math.exp((r["g"] - r[names[0]]) / 1e4); inn = max(5e-4, r[names[2]] / 2e4); out_ = max(5e-4, r["outRange"] / 2e4)
        out.append(dict(day=z, before=gain - 1, after=gain * (1 - out_) / (1 + inn) - 1, spy=math.exp(r[names[3]] / 1e4) - 1 if names[3] in r else None, move=side * (math.exp(r["g"] / 1e4) - 1)))
    return out, nobody
def cells(side):
    for name, k, lot in (("at the open", "open", "open"), ("5 minutes after it", "+5", "during"), ("15 minutes after it", "+15", "during"), ("60 minutes after it", "+60", "during")):
        for size, lo, hi in (("5 to 10%", .05, .1), ("10 to 20%", .1, .2), ("20% or more", .2, 9e9)):
            yield f"{name}, {'up' if side > 0 else 'down'} {size}", (lambda l, w, lot=lot: l == lot and w == ("up" if side > 0 else "down")), (lambda r, k=k: r.get("g@" + k)), lo, hi, [f"in@{k}", f"inX@{k}", f"inRange@{k}", f"spy@{k}"]
    for p in ("results", "news"):
        for k in (1, 5, 15, 60):
            yield f"{k} minute{'s' if k > 1 else ''} after a {p} paper, {'up' if side > 0 else 'down'} 5% or more", (lambda l, w, p=p: l == "papers" and w == p), (lambda r, p=p, k=k: r[f"{p}G+{k}"] - r[f"{p}Before"] if f"{p}G+{k}" in r else None), .05, 9e9, [f"{p}In+{k}", f"{p}InX+{k}", f"{p}InRange+{k}", f"{p}Spy+{k}"]
def same(k, x, y, by=2e-5):
    if (x is None) != (y is None) or (x is not None and abs(x - y) > by): wrong[k].append((x, y))
def study(parts, rows, scored, others):
    R, T = store(parts, rows), json.load(open(scored)); others = json.load(open(others)) if others.endswith(".json") else [1.0] * int(others); ps, mine = [], []
    for side, theirs in ((1, T["cells"]), (-1, T["fallsNotJudged"])):
        for (name, take, state, lo, hi, cols), t in zip(cells(side), theirs):
            c, nobody = cell(R, take, state, lo, hi, side, cols)
            if name != t["cell"] or len(c) != t["stockDays"] or nobody != t["nobodyCouldAct"]: wrong["cell"].append((name, t["cell"], len(c), t["stockDays"], nobody)); continue
            if not c: continue
            n, b, tb = sessions(c, "before"); _, a, ta = sessions(c, "after"); _, s, _ = sessions(c, "spy"); pa, pb = tail(ta, n - 1), tail(-tb, n - 1)
            for k, v in (("sessions", n), ("before", b), ("after", a), ("spy", s), ("pOn", pa), ("pBack", pb), ("endedUp15", mean([x["move"] >= .15 for x in c])), ("endedHigher", mean([x["before"] > 0 for x in c])), ("endedBelowTheCloseBefore", mean([x["move"] < 0 for x in c]))): same(f"{name}: {k}", v, t[k])
            if side > 0:
                ps += [pa, pb]; h = []
                for f in (lambda x: x["day"] < "2023", lambda x: x["day"] >= "2023"):
                    q = [x for x in c if f(x)]; h.append((len(q),) + (tuple(sessions(q, k)[1] for k in ("before", "after", "spy")) + (sessions(q, "before")[0],) if q else (0, 0, 0, 0)))
                mine.append((t, h))
    allp = sorted(enumerate(ps + others), key=lambda x: x[1]); m = len(allp); adj, low = {}, 1.0
    for rank in range(m, 0, -1): i, p = allp[rank - 1]; low = min(low, p * m / rank); adj[i] = low
    for i, (t, h) in enumerate(mine):
        on, back = adj[2 * i], adj[2 * i + 1]; same(t["cell"] + ": corrected", on, t["correctedOn"]); same(t["cell"] + ": corrected back", back, t["correctedBack"])
        word = "too few to tell" if any(x[0] < 300 or x[4] < 150 for x in h) else "goes on" if on <= .05 and all(x[3] is not None and x[2] > 0 and x[2] > x[3] for x in h) else "gives back" if back <= .05 and all(x[3] is not None and x[1] < 0 and x[1] < x[3] for x in h) else "did not hold up"
        if word != t["answer"]: wrong["answer"].append((t["cell"], word, t["answer"]))
    print(f"{len(R)} rows, {len(mine)} cells judged, {len(others)} other p's")

def describe(parts, rows, file, leads="0,0"):
    R, T = store(parts, rows), json.load(open(file)); leads = [0] + [float(x) for x in leads.split(",")]; groups = defaultdict(dict)
    for lot, what, s, z, r, stored in R:
        if r is None or r["status"] != 0: continue
        g = math.exp(r["g"] / 1e4) - 1
        if what in ("jump", "fall"): k = what if (g > 0) == (what == "jump") and g != 0 else None
        elif what in ("like", "ordinary") and abs(g) >= .05 - 1e-12: k = f"{what} {'up' if g > 0 else 'down'} 5% or more"
        else: k = None
        if k and not (stored is not None and abs(g - stored) > .01): groups[k][(s, z)] = r
    def start(r, z):
        if r["regular"] < (30 if z in HALF else 60): return "too thin"
        if "lastStart" not in r or "firstHold" not in r: return "no start by both rules"
        return "unclear" if abs(r["lastStart"] - r["firstHold"]) > 30 else (r["lastStart"], r["firstHold"])
    edges = [(0, "the evening before"), (420, "4:00 to 7:00"), (480, "7:00 to 8:00"), (570, "8:00 to the open"), (575, "the first 5 minutes"), (630, "to an hour after the open"), (720, "to noon"), (9999, "after noon")]
    for k, m in groups.items():
        t = T["groups"][k]
        if len(m) != t["stockDays"]: wrong["group"].append((k, len(m), t["stockDays"])); continue
        for p in ("all", "results", "news", "none"):
            q = {i: r for i, r in m.items() if p == "all" or p == ("results" if "resultsX" in r else "news" if "newsX" in r else "none")}; u = t["all"] if p == "all" else t["byKind"][p]
            if len(q) != u["stockDays"]: wrong["kind"].append((k, p, len(q), u["stockDays"]))
            if len(q) < 30: continue
            for c, v in u["shares"].items(): same(f"{k} {p} {c}", sum(math.copysign(1, r["g"]) * r["g@" + c] for r in q.values()) / sum(abs(r["g"]) for r in q.values()), v["share"])
            n = defaultdict(int)
            for (_, z), r in q.items(): w = start(r, z); n[w if isinstance(w, str) else next(e for x, e in edges if w[0] < x)] += 1
            if dict(n) != {a: b for a, b in u["starts"].items() if b}: wrong["starts"].append((k, p, dict(n), u["starts"]))
        for p in ("results", "news"):
            for lead, name in zip(leads, ("asCounted", "movedBackByTheMiddleLead", "byTheNinetieth")):
                n = defaultdict(int)
                for (_, z), r in m.items():
                    if p + "X" not in r or (p == "news" and "resultsX" in r): continue
                    x = r[p + "X"]; x = x if x == 0 or not lead else 0 if x > 0 and x - lead < 240 else x - lead; w = start(r, z)
                    if isinstance(w, str): a = "cannot be told"
                    elif max(w) - x <= -6: a = "price first"
                    elif min(w) - x >= 6: a = "paper first, no trade between" if r["beforeFirst"] < x else "paper first"
                    else: a = "together" if min(w) - x >= -5 and max(w) - x <= 5 else "cannot be told"
                    n[a] += 1
                if dict(n) != t["againstThePaper"][p][name]: wrong["paper"].append((k, p, name, dict(n), t["againstThePaper"][p][name]))
    print(f"{len(groups)} groups, {sum(len(m) for m in groups.values())} stock-days")

if __name__ == "__main__":
    {"day": day, "study": study, "describe": describe}[sys.argv[1]](*sys.argv[2:])
    for k, v in wrong.items(): print("DIFFERS", k, len(v), v[:2])
    print("the same" if not wrong else "NOT the same"); sys.exit(1 if wrong else 0)
