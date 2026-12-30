#!/usr/bin/env python3
"""rise5 worked out a second time, by code that shares nothing with src/lib/rise or src/lib/buytest. Written from the two
register entries, research/buytest/bench-rules.md and the like-stock rule of 2026-12-30-rise2-matched-controls-and-power.
Prints the differences; needs nothing but the kept board, outside the repository. No request.

  python3 -I scripts/rise5-second.py waves <list dir> <industry.json> <part.json ...>     every wave of every third session: followers, like stocks, results
  python3 -I scripts/rise5-second.py crashes <list dir> <learned.json> <judged.json> <look.json>    all of it but the bench's own like stocks
"""
import bisect, json, math, sys
from array import array
from collections import defaultdict

MODE, D = sys.argv[1], sys.argv[2]
B = json.load(open(f"{D}/board.json")); days, syms, sector, spy = B["days"], B["syms"], B["sector"], [x or 0 for x in B["spy"]]
T, N = len(days), len(syms)
OJ = json.load(open(f"{D}/opens.json")); spyo = [x or 0 for x in OJ["spy"]]
EV = json.load(open(f"{D}/events.json"))["events"]
def whole(path, code, off):
    a = array(code)
    with open(path, "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q, O = whole(f"{D}/board.bin", "d", 0), whole(f"{D}/board.bin", "f", N * T * 8), whole(f"{D}/board.bin", "f", N * T * 12), whole(f"{D}/opens.bin", "d", 0)
BAD = [sorted(bisect.bisect_left(days, z["day"]) for z in OJ["doubts"].get(s, [])) for s in syms]
LAST = bisect.bisect_right(days, "2026-12-14") - 1
def shut(a, t): return days[a] <= "2024-12-31" and days[t] >= "2023-01-01"
def main_list(i, a): return C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
def cost(p, d):
    k = .005
    if p < 5: k = .01
    if not d >= 5e6: k = max(k, .01)
    elif d < 2e7: k = max(k, .0075)
    return k if d >= 250000 else max(k, .02)
def doubt(i, a, t):
    k = bisect.bisect_left(BAD[i], a); return k < len(BAD[i]) and BAD[i][k] <= t
SW = {}
def swing(i, a):
    v = SW.get((i, a))
    if v is None:
        c = i * T; r = [math.log(C[c + t] / C[c + t - 1]) for t in range(max(1, a - 59), a + 1) if C[c + t] > 0 and C[c + t - 1] > 0]; v = math.nan
        if len(r) >= 40: m = math.fsum(r) / len(r); v = math.sqrt(math.fsum((x - m) ** 2 for x in r) / (len(r) - 1))
        SW[(i, a)] = v
    return v
KEPT = {}
def trade(i, a, h):
    """bought at the first open after a's evening, sold at the h-th close: before costs, after costs, SPY; or None"""
    key = (i, a, h)
    if key in KEPT: return KEPT[key]
    KEPT[key] = None; b = i * T
    if a + 1 > LAST: return None
    e = next((t for t in range(a + 1, min(a + 6, LAST) + 1) if C[b + t] > 0), None)
    known = next((t for t in range(a, a - 6, -1) if t >= 0 and C[b + t] > 0), None)
    if e is None or known is None: return None
    at_open = O[b + e] > 0; p = O[b + e] if at_open else C[b + e]; x = max(e + h - 1, e if at_open else e + 1)
    if x > LAST: return None
    q, s1 = C[b + x], spy[x]
    if not q > 0:
        x = next((t for t in range(x + 1, LAST + 1) if C[b + t] > 0), None)
        if x is None: return None
        q, s1 = (O[b + x], spyo[x]) if O[b + x] > 0 else (C[b + x], spy[x])
    s0 = spyo[e] if at_open else spy[e]
    if doubt(i, a - 2, x + 2) or not s0 > 0 or not s1 > 0 or shut(a, x): return None
    k = cost(P[b + known], Q[b + a]); KEPT[key] = (q / p - 1, q * (1 - k / 2) / (p * (1 + k / 2)) - 1, s1 / s0 - 1)
    return KEPT[key]
def merged(k):
    cal, fil, taken, z = k.get("results-calendar", []), k.get("results", []), set(), []
    for d in cal:
        c = sorted((abs(e - d), e) for e in fil if abs(e - d) <= 10)
        if not c: z.append((d - 1, d + 1, d + 1)); continue
        e = c[0][1]; taken.add(e); z.append((d, d + 1, d + 1) if e == d + 1 else (e - 1, e + 1, e))
    z += [(e - 1, e + 1, e) for e in fil if e not in taken]; keep = []
    for x in sorted(z):
        if x[0] >= 0 and (not keep or x[0] - keep[-1][0] > 20): keep.append(x)
    return [(x[0], x[2]) for x in keep]  # last close before, session by whose close the market had answered
def near(a, b): return abs(a - b) <= 1e-9 * max(1, abs(a), abs(b))

def waves(ind_file, parts):
    ind = json.load(open(ind_file)); I = [ind.get(s) for s in syms]; at = {s: i for i, s in enumerate(syms)}
    news = [sorted(set(e for k in ("other-news", "agreement", "deal-closed") for e in EV.get(s, {}).get(k, []))) for s in syms]
    own = [sorted(set(news[i]) | set(EV.get(s, {}).get("results", [])) | set(EV.get(s, {}).get("results-calendar", []))) for i, s in enumerate(syms)]
    def quiet(i, a, t): k = bisect.bisect_left(own[i], a); return not (k < len(own[i]) and own[i][k] <= t)
    cell = defaultdict(list)
    for i, s in enumerate(syms):
        res = merged(EV.get(s, {})); seen = set()
        for a, z in res + [(e - 1, e) for e in news[i] if all(abs(r[1] - e) > 1 for r in res)]:
            if a < 0 or z >= T or z in seen or not main_list(i, a) or not (C[i * T + z] > 0 and spy[z] > 0 and spy[a] > 0) or not I[i]: continue
            mv = C[i * T + z] / C[i * T + a] / (spy[z] / spy[a]) - 1
            if abs(mv) >= .1: seen.add(z); cell[(z, I[i])].append((i, a, mv))
    W = {}
    for (z, d), x in cell.items():
        if min(q[2] for q in x) < 0 < max(q[2] for q in x): continue
        a = min(q[1] for q in x)
        if shut(a, min(z + 1, T - 1)) or days[z] >= "2026-12-14": continue
        W[(z, d)] = (a, x)
    group, sect = defaultdict(list), defaultdict(list)
    for i in range(N):
        if I[i]: group[I[i]].append(i)
        if sector[i] and sector[i] != "not stated": sect[sector[i]].append(i)
    mine = {}
    for (z, d), (a, x) in W.items():
        if z % 3: continue
        led = {q[0] for q in x}; f = [j for j in group[d] if j not in led and main_list(j, z) and quiet(j, a, z) and C[j * T + a] > 0]
        if len(f) < 3: continue
        for j in f:
            v = swing(j, z)
            if not v > 0 or not sector[j] or sector[j] == "not stated": continue
            c = []; lv, ld = math.log(v), math.log(Q[j * T + z])
            for k in sect[sector[j]]:
                if k == j or I[k] == d or not main_list(k, z): continue
                dd = abs(math.log(Q[k * T + z]) - ld) / math.log(3)
                if dd > 2: continue
                w = swing(k, z)
                if not w > 0: continue
                dv = abs(math.log(w) - lv) / math.log(1.5)
                if dv > 2 or (z, I[k]) in W or not quiet(k, a, z): continue
                c.append((dd + dv, syms[k], k, max(dd, dv)))
            c.sort(); t = [q for q in c if q[3] <= 1]; use = t if len(t) >= 3 else c
            if len(use) < 3: continue
            row = {}
            for h in (1, 5, 20):
                if z + h >= T or shut(a, z + h): continue
                r = trade(j, z, h); g = [y[0] for y in (trade(q[2], z, h) for q in use[:5]) if y]
                if r and len(g) >= 3: row[str(h)] = [*r, math.fsum(g) / len(g)]
            mine[(z, j)] = (1 if x[0][2] > 0 else -1, row)
    theirs = {}
    for p in parts:
        j = json.load(open(p))
        for r in j["rows"]:
            if r["z"] % 3 == 0: theirs[(r["z"], at[r["s"]])] = (1 if j["way"] == "up" else -1, r["h"])
    apart = [k for k in mine if k in theirs and (mine[k][0] != theirs[k][0] or set(mine[k][1]) != set(theirs[k][1]) or any(not near(a, b) for h in mine[k][1] for a, b in zip(mine[k][1][h], theirs[k][1][h])))]
    print(json.dumps({"sessions": len({k[0] for k in mine}), "followersHere": len(mine), "followersThere": len(theirs), "onlyHere": len(set(mine) - set(theirs)), "onlyThere": len(set(theirs) - set(mine)), "resultsHere": sum(len(v[1]) for v in mine.values()), "apart": len(apart)}))
    for k in (apart + list(set(mine) ^ set(theirs)))[:5]: print(days[k[0]], syms[k[1]], mine.get(k), theirs.get(k))

def ranks(v):
    s = sorted(v); return [(bisect.bisect_left(s, x) + bisect.bisect_right(s, x) - 1) / 2 for x in v]
def corr(x, y):
    k = [(a, b) for a, b in zip(x, y) if a == a and b == b]
    if len(k) < 30: return None
    p, q = ranks([a for a, _ in k]), ranks([b for _, b in k]); m = (len(k) - 1) / 2
    u, v = math.fsum((a - m) ** 2 for a in p), math.fsum((b - m) ** 2 for b in q)
    return math.fsum((a - m) * (b - m) for a, b in zip(p, q)) / math.sqrt(u * v)
def middle(v): v = sorted(v); n = len(v); return v[n // 2] if n % 2 else (v[n // 2 - 1] + v[n // 2]) / 2
def crashes(learned, judged, look):
    falls, t = [], 0
    while t < T:
        if spy[t] > 0:
            h = max(range(max(0, t - 251), t + 1), key=lambda k: (spy[k], k))
            if spy[t] <= .9 * spy[h] + 1e-12:
                low, turns, fresh, u = t, [], True, t + 1
                while u < T and not spy[u] >= spy[h]:
                    if spy[u] > 0:
                        if spy[u] < spy[low]: low, fresh = u, True
                        elif fresh and spy[u] >= 1.07 * spy[low]: turns.append(u); fresh = False
                    u += 1
                falls.append((h, low, turns)); t = u
        t += 1
    def grow(i, a, t): x, y = C[i * T + a], C[i * T + t]; return y / x - 1 if x > 0 and y > 0 else math.nan
    def known(i, f, a, last):
        h = f[0]; low = min((k for k in range(h, a + 1) if spy[k] > 0), key=lambda k: spy[k]); own = [(C[i * T + k], k) for k in range(h, a + 1) if C[i * T + k] > 0]
        return {"fell": grow(i, h, low), "bounced": grow(i, low, a), "wild": swing(i, h), "traded": Q[i * T + a], "price": P[i * T + a], "ranBefore": grow(i, h - 252, h) if h >= 252 else math.nan,
                "ownLow": a - min(own)[1] if own and C[i * T + h] > 0 else math.nan, "ledLast": grow(i, last, last + 63) if last is not None and last + 63 <= a else math.nan}
    name = lambda f: f"{days[f[0]][:7]} to {days[f[1]][:7]}"; prev = lambda k: falls[k - 1][1] if k and not shut(falls[k - 1][1], min(T - 1, falls[k - 1][1] + 63)) else None
    L, J, K = (json.load(open(x)) for x in (learned, judged, look)); wrong = []; done = 0
    def same(a, b, what):
        nonlocal done
        done += 1
        if (a is None) != (b is None) or (a is not None and not near(a, b)): wrong.append((what, a, b))
    for h in (21, 63):
        for role in ("learn", "judge"):
            per = defaultdict(list); T2 = []
            for k, f in enumerate(falls):
                if (days[f[0]] < "2020") != (role == "learn"): continue
                for a in f[2]:
                    if a + h >= T or a + h > LAST or shut(a, a + h): continue
                    ids = [i for i in range(N) if main_list(i, a)]; r = {i: trade(i, a, h) for i in ids}; ok = [i for i in ids if r[i]]; kn = {i: known(i, f, a, prev(k)) for i in ids}
                    per[name(f)].append({t: corr([kn[i][t] for i in ok], [r[i][0] for i in ok]) for t in kn[ids[0]]}); T2.append((a, ids, ok, r, kn))
            there = L[str(h)]["perFall"] if role == "learn" else J["laterFalls"][str(h)]
            for q in there:
                for t, v in q["r"].items():
                    z = [y[t] for y in per[q["fall"]] if y[t] is not None]; same(math.fsum(z) / len(z) if z else None, v, (h, q["fall"], t))
            if role == "judge":
                for c in J["cells"]:
                    if c["h"] != h: continue
                    for (a, ids, ok, r, kn), q in zip(T2, c["turns"]):
                        if c["side"]:
                            z = sorted((i for i in ids if kn[i][c["trait"]] == kn[i][c["trait"]]), key=lambda i: ((-1 if c["side"] == "high" else 1) * kn[i][c["trait"]], syms[i])); z = [i for i in z[:len(z) // 5] if r[i]]
                        else: z = ok
                        m = lambda n: math.fsum(r[i][n] for i in z) / len(z)
                        same(len(z), q["stocks"], (h, days[a], "n")); same(m(0), q["before"], (h, days[a], "before")); same(m(1), q["after"], (h, days[a], "after")); same(m(2), q["spy"], (h, days[a], "spy"))
    led = None
    for k, (f, q) in enumerate(zip(falls, K["falls"])):
        if "why" in q: continue
        a, e = f[1], days.index(q["to"]); ids = [i for i in range(N) if main_list(i, a) and C[i * T + e] > 0 and not doubt(i, a - 2, e + 2)]; g = {i: grow(i, a, e) for i in ids}
        same(len(ids), q["stocks"], (q["fall"], "stocks")); same(middle(g.values()), q["middleStock"], (q["fall"], "middle"))
        top = sorted(ids, key=lambda i: (-g[i], syms[i]))[:len(ids) // 10]; same(middle([g[i] for i in top]), q["leaders"]["middleGain"], (q["fall"], "leaders"))
        turn = next(t for t in f[2] if t > a)
        for who, z in (("leaders", top), ("all", ids)):
            z = [i for i in z if O[i * T + turn + 1] > 0]; same(math.fsum(math.log(O[i * T + turn + 1] / C[i * T + a]) for i in z) / math.fsum(math.log(C[i * T + e] / C[i * T + a]) for i in z), q["goneByTheOpenAfterTheTurn"][who]["share"], (q["fall"], who))
        kn = {i: known(i, f, a, prev(k)) for i in ids}
        for t, v in q["traits"].items():
            if t != "bounced": same(corr([kn[i][t] for i in ids], [g[i] for i in ids]), v, (q["fall"], t))
        if led: same(len(set(led[1]) & set(top)), q["again"]["ledAgain"], (q["fall"], "again")); same(corr([led[0].get(i, math.nan) for i in ids], [g[i] for i in ids]), q["again"]["r"], (q["fall"], "again r"))
        led = (g, top)
    print(json.dumps({"figures": done, "apart": len(wrong)})); [print(w) for w in wrong[:12]]

if MODE == "waves": waves(sys.argv[3], sys.argv[4:])
else: crashes(*sys.argv[3:6])
