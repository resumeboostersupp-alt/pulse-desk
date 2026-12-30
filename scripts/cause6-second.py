#!/usr/bin/env python3
"""cause6's score worked out a second time, from the register entry 2026-12-30-cause6-drug-and-device-news, by code that shares
nothing with the first program: the big moves, what stood beside them and beside every ordinary day, the day of each event,
the reading of the trial records, and the results before costs against like stocks.

  python3 -I scripts/cause6-second.py <list dir> <events.json> <registers dir> <papers dir> <score.json> <rows.json>      no request

Taken from the first program: which register lines belong to which company (read by hand), and the list of makers in rows.json's
events. Not worked out again: costs, and trades sold on another day than planned."""
import bisect, glob, gzip, json, math, re, sys
from array import array
from collections import Counter, defaultdict
D, EV, RAW, PAPERS, SCORE, ROWS = sys.argv[1:7]
B = json.load(open(f"{D}/board.json")); days, syms, sector, spy = B["days"], B["syms"], B["sector"], [x or 0 for x in B["spy"]]
T, N = len(days), len(syms); at = {d: t for t, d in enumerate(days)}; row = {s: i for i, s in enumerate(syms)}
def whole(path, code, off):
    a = array(code)
    with open(path, "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q = whole(f"{D}/board.bin", "d", 0), whole(f"{D}/board.bin", "f", N * T * 8), whole(f"{D}/board.bin", "f", N * T * 12)
O = whole(f"{D}/opens.bin", "d", 0); X = json.load(open(f"{D}/opens.json")); spyO = [x or 0 for x in X["spy"]]
S, K, E = json.load(open(SCORE)), json.load(open(ROWS)), json.load(open(EV)); J = json.load(open(f"{D}/events.json")); filed = J["events"]; first = J["filings"]
shut = lambda a, t: days[a] <= "2024-12-31" and days[t] >= "2023-01-01"
import datetime as dt
sess = {d: n for n, d in enumerate(days)}
place = lambda d: at[d] if d in at else bisect.bisect_left(days, d)
DOUBT = {row[s]: [place(z["day"]) for z in v] for s, v in X["doubts"].items() if s in row}
near = lambda i, a, t: any(a - 2 <= q <= t + 2 for q in DOUBT.get(i, ()))
fine = lambda i, a: C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
out = []
def say(what, mine, theirs): out.append((what, mine == theirs or (isinstance(mine, float) and theirs is not None and abs(mine - theirs) < 6e-6 * max(1, abs(mine))), mine, theirs))

# the trial records, by the rule as written in the entry's file
def number(p):
    m = re.match(r"^\s*(<=|>=|[<>=≤≥])?\s*(\d*\.?\d+)\s*$", p or "")
    if not m or float(m[2]) > 1: return None
    return (max(float(m[2]), .051) if m[1] and m[1][0] in ">≥" else float(m[2])), m[1] or ""
HARM = re.compile(r"adverse|safety|tolerab|toxicit|bleeding events? adjudicated|discontinu.* due to|laboratory|vital sign|bradycardia|tachycardia|arrhythmia events", re.I)
BLOOD = re.compile(r"area under the (plasma|serum|concentration|curve)|pharmacokinetic|\bAUC|\bCmax|\bCtrough|clearance|half-life|maximum (observed )?(plasma|serum) conc|glucose excretion", re.I)
read = {}
for f in glob.glob(f"{RAW}/ct[0-9]-*.json"):
    for s in json.load(open(f))["studies"]:
        p = s["protocolSection"]; w = l = 0
        if p.get("designModule", {}).get("studyType") == "INTERVENTIONAL":
            for g in s.get("resultsSection", {}).get("outcomeMeasuresModule", {}).get("outcomeMeasures", []):
                if g.get("type") != "PRIMARY" or HARM.search(g.get("title", "")) or BLOOD.search(g.get("title", "")): continue
                for a in g.get("analyses", []):
                    z = number(a.get("pValue"))
                    if z is None: continue
                    if z[0] < .05 or (z[0] == .05 and z[1].startswith("<")): w += 1
                    elif not re.search("NON_INF|EQUIV", a.get("nonInferiorityType", "")): l += 1
        read[p["identificationModule"]["nctId"]] = "not told" if w + l == 0 else "met" if l == 0 or w / (w + l) >= .8 else "missed" if w == 0 else "mixed"

# company papers, and the events with a public day
own = defaultdict(set)
for s, k in filed.items(): own[s] |= set(k.get("other-news", []))
epoch = dt.date(1970, 1, 1)
for f in glob.glob(f"{PAPERS}/papers-*.json.gz"):
    for x in json.loads(gzip.open(f).read())["symbols"]:
        for n, k, *_ in x["papers"]:
            if k == "6-K":
                d = str(epoch + dt.timedelta(days=n)); t = bisect.bisect_left(days, d)
                if t < T and (dt.date.fromisoformat(days[t]) - dt.date.fromisoformat(d)).days < 7: own[x["s"]].add(t)
events = {}; loose = []
for f in E["found"]:
    t = f["t"] if f["kind"] == "results-posted" else next((z for z in (f["t"], f["t"] + 1) if z in own[f["s"]]), None)
    if t is None: loose.append(f); continue
    e = events.setdefault((f["s"], f["kind"], t), [t, []]); e[0] = min(e[0], f["t"]); e[1].append(f["id"])
def result(ids):
    r = {read[i] for i in ids} - {"not told"}
    return "not told" if not r else r.pop() if len(r) == 1 else "mixed"
BIG = {"new-drug", "new-use", "device-approved", "rejection"}
G = {"trial posted": lambda k, r: k == "results-posted", "trial met": lambda k, r: r == "met", "trial missed": lambda k, r: r == "missed", "approved": lambda k, r: k in BIG - {"rejection"}, "new drug": lambda k, r: k == "new-drug", "new use": lambda k, r: k == "new-use", "device approved": lambda k, r: k == "device-approved", "cleared": lambda k, r: k == "device-cleared", "rejection": lambda k, r: k == "rejection"}
mine = defaultdict(list)
for (s, k, t), (d, ids) in events.items():
    i = row.get(s); r = result(ids) if k == "results-posted" else None
    for g, f in G.items():
        if f(k, r): mine[g].append((s, t, d))

# B, the day
def band(x): return "jumped" if x >= .15 else "fell" if x <= -.15 else "rose" if x >= .05 else "slipped" if x <= -.05 else "hardly"
start = at["2019-01-02"]; lawful = lambda t: t > start and days[t] <= "2026-12-01" and not shut(t - 1, t)
def on_the_day(l):
    n = Counter()
    for s, t, d in l:
        i, a = row.get(s), min(t, d) - 1
        if i is None or not lawful(a + 1) or not lawful(t) or near(i, a, t) or not (C[i * T + a] > 0 and C[i * T + t] > 0): continue
        n[band(C[i * T + t] / C[i * T + a] / (spy[t] / spy[a]) - 1)] += 1
    return n
for g, l in mine.items():
    n, s = on_the_day(l), S["B"]["day"][g]; say(f"day {g}", [sum(n.values())] + [n[b] for b in ("jumped", "rose", "hardly", "slipped", "fell")], [s["n"]] + [s[b] for b in ("jumped", "rose", "hardly", "slipped", "fell")])
for g, s in S["B"]["everyMatchedDecision"].items():
    l = {(f["s"], f["t"] + 1, f["t"], f["kind"]) for f in E["found"] if f["kind"] != "results-posted" and G[g](f["kind"], None) and f["t"] + 1 < T}; l = [z[:3] for z in l if lawful(z[1])]
    n = on_the_day(l); say(f"every {g}", [sum(n.values()), n["jumped"], n["hardly"], n["fell"]], [s["n"], s["jumped"], s["hardly"], s["fell"]])

# A: the moves, over every company of the board; makers are those the first program lists beside a move or an event
names = {r["s"] for r in K["A"]}
moves = defaultdict(list); bad = {(r["s"], r["to"]) for r in map(json.loads, open(f"{D}/second-disagrees.jsonl")) if r["w"] == 1}
med = lambda v: v[len(v) // 2] if len(v) % 2 else (v[len(v) // 2 - 1] + v[len(v) // 2]) / 2
for t in range(start, T):
    if days[t] > "2026-12-01" or shut(t - 1, t) or not spy[t - 1] or not spy[t]: continue
    a, sp, two = t - 1, spy[t] / spy[t - 1], {True: [], False: []}
    for i in range(N):
        x, y = C[i * T + a], C[i * T + t]
        if x > 0 and y > 0: two[P[i * T + a] >= 5 and Q[i * T + a] >= 1e6].append((i, y / x))
    for main, l in two.items():
        hot = [(i, g) for i, g in l if syms[i] in names and abs(g / sp - 1) >= .15]
        if not hot: continue
        usd = {i: (Q[i * T + a] if Q[i * T + a] > 0 else 0) for i, _ in l}; o = sorted(usd.values()); lo, hi = o[len(o) // 3], o[2 * len(o) // 3]
        cell = lambda i: ((usd[i] >= lo) + (usd[i] >= hi), sum(P[i * T + a] >= z for z in ((10, 20, 50) if main else (1, 5))))
        cells, thirds = defaultdict(list), defaultdict(list)
        for i, g in l: c = cell(i); cells[c].append((i, g)); thirds[c[0]].append((i, g))
        for i, g in hot:
            c = cell(i); u = [y for j, y in cells[c] if j != i]
            if len(u) < 20: u = [y for j, y in thirds[c[0]] if j != i]
            if len(u) < 20: continue
            z = g / med(sorted(u)) - 1; up = g > sp
            if (z >= .15 if up else z <= -.15) and not near(i, a, t) and (syms[i], days[t]) not in bad and first.get(syms[i], 10 ** 9) <= t - 2: moves[up, main].append((i, t))
spot = defaultdict(lambda: defaultdict(set))
for (s, k, t), (d, ids) in events.items():
    if k in BIG: spot[s]["decision told"].add(t)
told = {(s, k, x) for (s, k, t), (d, ids) in events.items() for x in ids}; lone = {(f["s"], f["kind"], f["id"], f["day"]) for f in loose}
for f in E["found"]:
    k = f["kind"]
    spot[f["s"]]["trial posted" if k == "results-posted" else "cleared" if k == "device-cleared" else "decision" if (f["s"], k, f["id"], f["day"]) in lone else "decision told"].add(f["t"])
NEWS = ["agreement", "agreement-ended", "deal-closed", "bankruptcy", "listing-notice", "chiefs", "activist", "insider-buy", "small-deal", "financing"]
for s, k in filed.items():
    spot[s]["results"] |= set(k.get("results", [])) | set(k.get("results-calendar", []))
    for z in NEWS: spot[s]["other paper"] |= set(k.get(z, []))
for s, v in own.items(): spot[s]["news paper"] |= v
ORDER = ["decision told", "decision", "cleared", "trial posted", "results", "news paper", "other paper"]
def beside(s, t): return [w for w in ORDER if t in spot[s][w] or t - 1 in spot[s][w]]
large = defaultdict(list)
for v in moves.values():
    for i, t in v: large[i].append(t)
memo = {}
def usual(i, y, main):
    if (i, y, main) not in memo:
        n, c = 0, Counter()
        for t in range(max(start + 1, first.get(syms[i], 10 ** 9) + 2), T):
            if days[t][:4] != y or not lawful(t) or not (C[i * T + t] > 0 and C[i * T + t - 1] > 0) or fine(i, t - 1) != main or any(abs(z - t) <= 20 for z in large[i]): continue
            b = beside(syms[i], t); n += 1; c.update(b); c["first " + (b[0] if b else "nothing")] += 1
        memo[i, y, main] = (n, c)
    return memo[i, y, main]
for (up, main), v in moves.items():
    key = f"{'rises' if up else 'falls'}, {'main' if main else 'small'}"; s = S["A"][key]; say(f"{key}: moves", len(v), s["moves"])
    b = [beside(syms[i], t) for i, t in v]; o = [usual(i, days[t][:4], main) for i, t in v]; have = [k for k in range(len(v)) if o[k][0]]
    for w in ORDER: say(f"{key}: {w}", sum(w in z for z in b), s["beside"][w]["moves"]); say(f"{key}: {w}, ordinary days", sum(o[k][1][w] / o[k][0] for k in have) / len(have), s["beside"][w]["ordinaryDays"]["y"])
    say(f"{key}: nothing", sum(not z for z in b), s["first"]["nothing we hold"]["moves"]); say(f"{key}: nothing, ordinary days", sum(o[k][1]["first nothing"] / o[k][0] for k in have) / len(have), s["first"]["nothing we hold"]["ordinaryDays"]["y"])

# B, after: the trades kept by the first program, each looked at again; like stocks found again
def swing(i, a):
    m = [math.log(C[i * T + t] / C[i * T + t - 1]) for t in range(max(1, a - 59), a + 1) if C[i * T + t] > 0 and C[i * T + t - 1] > 0]
    if len(m) < 40: return None
    u = sum(m) / len(m); v = math.sqrt(sum((x - u) ** 2 for x in m) / (len(m) - 1)); return math.log(v) if v > 0 else None
sw = {}
def wild(i, a):
    if (i, a) not in sw: sw[i, a] = swing(i, a)
    return sw[i, a]
bysec = defaultdict(list)
for j in range(N): bysec[sector[j]].append(j)
def like(i, a):
    v, d, near_ = wild(i, a), math.log(Q[i * T + a]), []
    for j in bysec[sector[i]]:
        if j == i or not fine(j, a): continue
        x = abs(math.log(Q[j * T + a]) - d) / math.log(3)
        if x > 2: continue
        w = wild(j, a)
        if w is None: continue
        y = abs(w - v) / math.log(1.5)
        if y <= 2: near_.append((x + y, syms[j], j, max(x, y)))
    near_.sort(); tight = [z for z in near_ if z[3] <= 1]
    return [z[2] for z in (tight if len(tight) >= 3 else near_)[:5]]
likes = {}
for g, hs in K["after"].items():
    if g not in mine: continue
    who = {(s, t) for s, t, d in mine[g]}
    for h, rows in hs.items():
        n = int(h); far = strange = likeFar = checked = 0; by = defaultdict(list)
        for r in rows:
            i, t = row[r["s"]], r["t"]; e, z = t + 1, t + n; strange += (r["s"], t) not in who or shut(t - 1, z) or days[z] > "2026-12-01"; by[t].append(r["b"] - r["l"])
            if not (O[i * T + e] > 0 and C[i * T + z] > 0): continue
            far += abs(C[i * T + z] / O[i * T + e] - 1 - r["b"]) > 1e-9 or abs(spy[z] / spyO[e] - 1 - r["m"]) > 1e-9
            # every trade of the small groups, one in four of the postings
            if g.startswith("trial") and (t + i) % 4: continue
            if (i, t) not in likes: likes[i, t] = like(i, t)
            end = lambda j: next(k for k in range(z, t, -1) if C[j * T + k] > 0 or k == t + 1)
            q = [C[j * T + end(j)] / O[j * T + e] - 1 for j in likes[i, t] if O[j * T + e] > 0 and C[j * T + end(j)] > 0 and not near(j, t, z)]; checked += 1
            if len(q) >= 3 and abs(sum(q) / len(q) - r["l"]) > 1e-9: likeFar += 1
        c = S["B"]["after"][g][h]; m = sum(sum(v) / len(v) for v in by.values()) / len(by)
        say(f"after {g} {h}: mean over like", m, c["overLike"]); say(f"after {g} {h}: trades, days", [len(rows), len(by)], [c["calls"], c["days"]]); say(f"after {g} {h}: own result differs or not of the group", [far, strange], [0, 0])
        if likeFar: print(f"after {g} {h}: like stocks' mean differs in {likeFar} of {checked}")
bad_ = [z for z in out if not z[1]]
print(f"{len(out)} figures compared, {len(out) - len(bad_)} the same")
for w, _, a, b in bad_: print("DIFFERS", w, a, b)
