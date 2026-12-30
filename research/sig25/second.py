#!/usr/bin/env python3
"""sig25 worked out a second time. Written from the register entry 2026-12-30-sig25-faulty-ones-again and
research/buytest/bench-rules.md; shares no code with src/lib/sig25 or src/lib/buytest. Reads stored rows outside the
repository, prints each reading beside the first program's.

  python3 -I research/sig25/second.py <list dir> <bars dir> <french dir> <results.json> <cell,cell> [mistake]
  mistake: ahead (the rule sees one session more), short (a look back one session short), nocost, sign
"""
import calendar, datetime, gzip, io, json, math, os, sys, zipfile
from array import array
from collections import defaultdict

LIST, BARS, FF, RES, WANT = sys.argv[1:6]; WRONG = sys.argv[6] if len(sys.argv) > 6 else ""
WANT = WANT.split(","); AHEAD = 1 if WRONG == "ahead" else 0; SHORT = 1 if WRONG == "short" else 0
first = {c["id"]: c for c in json.load(open(RES))["cells"]}

# ---- one decision day is one case; days whose holds overlap move together
def stat(rows, H):
    d = defaultdict(list)
    for a, x in rows: d[a].append(x)
    A = sorted(d); m = [sum(d[a]) / len(d[a]) for a in A]; n = len(A); mean = sum(m) / n; e = [x - mean for x in m]
    M = n; V = sum(x * x for x in e); W = V * n / (n - 1)
    for i in range(n):
        j = i + 1
        while j < n and A[j] - A[i] < H: M += 2; V += 2 * e[i] * e[j]; j += 1
    V = max(V / (1 - M / n ** 2), W); err = math.sqrt(V) / n
    return {"mean": mean, "error": err, "t": mean / err, "days": n, "degrees": max(1, n * n / M - 1)}
def tell(cell, rows, H, calls):
    if WRONG == "sign": rows = [(a, -x) for a, x in rows]
    s = stat(rows, H); f = first[cell]; j = f["judged"]
    same = calls == f["calls"] and s["days"] == j["days"] and abs(s["mean"] - j["mean"]) < 2e-6 and abs(s["t"] - j["t"]) < 2e-3
    print(f"{cell}: second {calls} {s['days']} {100*s['mean']:.4f} t {s['t']:.3f} | first {f['calls']} {j['days']} {100*j['mean']:.4f} t {j['t']:.3f} | {'same' if same else 'DIFFERENT'}", flush=True)

# ---- the size groups
def weightcalm(spreads):
    """the mean of all earlier months' spreads over this month's, at most 1.5; from 24 earlier months on"""
    n = len(spreads) - 1
    if n < 24 or not spreads[-1] > 0: return None
    return min(1.5, sum(spreads[:-1]) / n / spreads[-1])
def text(z):
    with zipfile.ZipFile(f"{FF}/{z}") as f: return f.read(f.namelist()[0]).decode("latin1").splitlines()
def groups():
    bill = {}
    for l in text("history-us-french-F-F_Research_Data_Factors_daily.zip"):
        x = [y.strip() for y in l.split(",")]
        if len(x[0]) == 8 and x[0].isdigit() and len(x) > 4: bill[x[0]] = float(x[4]) / 100
    months = {}; on = False
    for l in text("history-us-french-Portfolios_Formed_on_ME_daily.zip"):
        if "Value Weighted Returns -- Daily" in l: on = True; continue
        if "Equal Weighted Returns" in l: break
        x = [y.strip() for y in l.split(",")]
        if on and len(x[0]) == 8 and x[0].isdigit() and x[0] in bill and float(x[2]) > -99: months.setdefault(x[0][:6], []).append((float(x[2]) / 100, float(x[3]) / 100, float(x[4]) / 100, bill[x[0]]))
    names = [m for m in months if len(months[m]) >= 15]
    for cell, k, c in (("VMS", 0, .005), ("VMM", 1, .002), ("VML", 2, .001)):
        if cell not in WANT: continue
        if WRONG == "nocost": c = 0
        sp, gain = [], []
        for m in names:
            r = [z[k] for z in months[m]]; q = sum(r) / len(r); sp.append(sum((z - q) ** 2 for z in r) / (len(r) - 1))
            g = b = 1.0
            for z in months[m]: g *= 1 + z[k]; b *= 1 + z[3]
            gain.append(g - b)
        used, rows, was = [], [], None
        for i in range(len(names) - 1):
            w = weightcalm(sp[: i + 1 + AHEAD])
            if w is None: continue
            if len(used) >= 12:
                u = sum(used) / len(used); rows.append((i, (w - u) * gain[i + 1] - c / 2 * abs(w - (u if was is None else was))))
            used.append(w); was = w
        tell(cell, rows, 3, len(rows))
if any(c in WANT for c in ("VML", "VMM", "VMS")): groups()
if not any(c not in ("VML", "VMM", "VMS") for c in WANT): sys.exit()

# ---- the stocks
B = json.load(open(f"{LIST}/board.json")); days = [d for d in B["days"] if d <= "2021-12-31"]; T, TT, N = len(days), len(B["days"]), len(B["syms"]); OJ = json.load(open(f"{LIST}/opens.json"))
at = {d: i for i, d in enumerate(days)}; order = sorted(range(N), key=lambda i: B["syms"][i]); spyc, spyo = B["spy"][:T], OJ["spy"][:T]
NAN = float("nan"); syms = [B["syms"][i] for i in order]; sector = [None if B["sector"][i] in (None, "not stated") else B["sector"][i] for i in order]
def rd(path, code, off):
    a = array(code)
    with open(path, "rb") as f: f.seek(off); a.frombytes(f.read(T * a.itemsize))
    return a
C = [rd(f"{LIST}/board.bin", "d", i * TT * 8) for i in order]; P = [rd(f"{LIST}/board.bin", "f", N * TT * 8 + i * TT * 4) for i in order]; O = [rd(f"{LIST}/opens.bin", "d", i * TT * 8) for i in order]
Hi = [array("d", [NAN]) * T for _ in order]; Lo = [array("d", [NAN]) * T for _ in order]; where = {s: k for k, s in enumerate(syms)}
E0 = datetime.date(1970, 1, 1).toordinal()
num = {datetime.date.fromisoformat(d).toordinal() - E0: i for i, d in enumerate(days)}
for f in sorted(os.listdir(BARS)):
    if not f.startswith("bars-"): continue
    for x in json.loads(gzip.open(f"{BARS}/{f}").read())["symbols"]:
        k = where.get(x["s"])
        if k is None: continue
        c, h, l = C[k], Hi[k], Lo[k]
        for q, y, u, v in zip(x["d"], x["c"], x["h"], x["l"]):
            t = num.get(q)
            if t is None or not c[t] > 0 or abs(y / c[t] - 1) > 1e-4: continue
            if u: h[t] = u
            if v: l[t] = v
DOUBT = []
for s in syms:
    z = []
    for d in OJ["doubts"].get(s, []):
        t = at.get(d["day"])
        if t is None: t = next((i for i, x in enumerate(days) if x >= d["day"]), None)
        if t is not None: z.append(t)
    DOUBT.append(z)
ends = [t for t in range(T - 1) if days[t][:7] != days[t + 1][:7]]
start = next(t for t in range(T) if days[t] >= "2012-12-31"); stop_ = max(t for t in range(T) if days[t] <= "2021-11-30")
OK, SW = [], []
for k in range(N):
    c, h, l, p = C[k], Hi[k], Lo[k], P[k]; ok = bytearray(T); sw = array("d", [NAN]) * T
    n = [0]; m = [0]; r0 = [0]; r1 = [0.0]; r2 = [0.0]
    for t in range(T):
        have = c[t] > 0; n.append(n[-1] + have); m.append(m[-1] + (h[t] > l[t]))
        g = math.log(c[t] / c[t - 1]) if t and have and c[t - 1] > 0 else None
        r0.append(r0[-1] + (g is not None)); r1.append(r1[-1] + (g or 0)); r2.append(r2[-1] + (g * g if g else 0))
        if t >= 60 - SHORT:
            a = t - 59 + SHORT; q = r0[t + 1] - r0[a]
            if q >= 40: s1 = r1[t + 1] - r1[a]; sw[t] = math.sqrt(max(0, (r2[t + 1] - r2[a] - s1 * s1 / q) / (q - 1)))
        if have and t >= 252 and p[t] >= 5 and sector[k] and n[t + 1] - n[t - 251] >= 245 and n[t + 1] - n[t - 19] == 20 and m[t + 1] - m[t - 19] >= 18 and not any(t - 252 < z <= t for z in DOUBT[k]): ok[t] = 1
    OK.append(ok); SW.append(sw)
def looked(t): return [k for k in range(N) if OK[k][t] and SW[k][t] == SW[k][t]]

memo = {}
def trade(k, t, hold, stop=None, target=None):
    """bench-rules.md, one call seen seven hours after the close of t, sizes not held"""
    key = (k, t, hold)
    if stop is None and target is None and key in memo: return memo[key]
    r = _trade(k, t, hold, stop, target)
    if stop is None and target is None: memo[key] = r
    return r
def _trade(k, t, hold, stop, target):
    c, o, h, l = C[k], O[k], Hi[k], Lo[k]; known = next((s for s in range(t, max(-1, t - 6), -1) if c[s] > 0), None)
    if known is None: return "refused"
    e = next((s for s in range(t + 1, min(t + 7, T)) if c[s] > 0), None)
    if e is None: return "none"
    op = o[e] > 0; p = o[e] if op else c[e]; x = max(e + hold - 1, e if op else e + 1); out = None
    if x >= T: return "refused"
    if stop is not None or target is not None:
        lo = p * (1 - stop) if stop is not None else -1; hi = p * (1 + target) if target is not None else 1e99
        for s in range(e if op else e + 1, x + 1):
            if not c[s] > 0: continue
            if s > e and o[s] > 0 and o[s] <= lo: out = (s, o[s], True); break
            if s > e and o[s] > 0 and o[s] >= hi: out = (s, o[s], True); break
            if (l[s] if l[s] > 0 else c[s]) <= lo: out = (s, lo, False); break
            if (h[s] if h[s] > 0 else c[s]) >= hi: out = (s, hi, False); break
    if out is None:
        s = next((s for s in range(x, T) if c[s] > 0), None)
        if s is None:
            g = max(s for s in range(e, T) if c[s] > 0)
            if T - 1 < g + 5 or T - 1 < x + 5: return "refused"
            out = (x, c[g], False)
        elif s == x: out = (x, c[x], False)
        else: out = (s, o[s], True) if o[s] > 0 else (s, c[s], False)
    last, q, atopen = out
    if any(t - 2 <= z <= last + 2 for z in DOUBT[k]): return "refused"
    a, b = (spyo if op else spyc)[e], (spyo if atopen else spyc)[last]
    if not a or not b: return "refused"
    cost = 0 if WRONG == "nocost" else .01 if P[k][known] < 5 else .005
    return {"e": e, "last": last, "before": q / p - 1, "after": q * (1 - cost / 2) / (p * (1 + cost / 2)) - 1, "spy": b / a - 1, "k": cost, "open": op}
def like(k, t, r, picked, by):
    v = math.log(SW[k][t]); z = sorted((abs(math.log(SW[j][t]) - v), j) for j in by[sector[k]] if j != k and j not in picked)
    z = [j for d, j in z if d <= math.log(1.5)]
    if len(z) < 3: return None
    g = []
    for j in z[:5]:
        y = trade(j, t, r["last"] - r["e"] + 1)
        if isinstance(y, dict) and y["e"] == r["e"] and y["last"] == r["last"] and y["open"]: g.append(y["before"])
    return sum(g) / len(g) if len(g) >= 3 else None
def sectors(all_):
    by = defaultdict(list)
    for k in all_: by[sector[k]].append(k)
    return by
def most(rows, share): return [k for _, k in sorted((-x, k) for k, x in rows)[: int(len(rows) * share + 1e-9)]]
def months(hold): return [t for t in ends if t >= start and t + hold <= stop_]

if "MAX" in WANT:
    rows, n = [], 0
    for t in months(21):
        A = looked(t); u = t + AHEAD; z = []
        for k in A:
            c = C[k]; g = [c[s] / c[s - 1] - 1 for s in range(u - 20 + SHORT, u + 1) if c[s] > 0 and c[s - 1] > 0]
            if g: z.append((k, max(g)))
        pick = most(z, .1); n += len(pick); by, S = sectors(A), set(pick)
        for k in pick:
            r = trade(k, t, 21)
            if isinstance(r, dict):
                y = like(k, t, r, S, by)
                if y is not None: rows.append((t, y - r["before"]))
    tell("MAX", rows, 21, n)
for cell, st, tg in (("STOP", .15, None), ("BRACKET", .2, .5)):
    if cell not in WANT: continue
    rows, n = [], 0
    for t in months(60):
        pick = most([(k, SW[k][t + AHEAD]) for k in looked(t)], .1); n += len(pick)
        for k in pick:
            a, b = trade(k, t, 60), trade(k, t, 60, st, tg)
            if isinstance(a, dict) and isinstance(b, dict): rows.append((t, b["after"] - a["after"]))
    tell(cell, rows, 60, n)
def reading(k):
    """RSI, average range, bands over the rows a stock has; Wilder's averages begin with a plain mean of 14"""
    c = C[k]; I = [t for t in range(T) if c[t] > 0]; x = [c[t] for t in I]; rs, ar = [None] * len(I), [None] * len(I); up = dn = None; U, D_ = [], []; tr = []; av = None; prev = None
    for i in range(len(I)):
        if i:
            g = x[i] - x[i - 1]; a, b = max(g, 0), max(-g, 0)
            if up is None:
                U.append(a); D_.append(b)
                if len(U) == 14: up, dn = sum(U) / 14, sum(D_) / 14
            else: up, dn = (up * 13 + a) / 14, (dn * 13 + b) / 14
            if up is not None: rs[i] = (50 if up == 0 else 100) if dn == 0 else 100 - 100 / (1 + up / dn)
        h, l = Hi[k][I[i]], Lo[k][I[i]]
        if h > 0 and l > 0:
            w = h - l if prev is None else max(h - l, abs(h - prev), abs(l - prev)); prev = x[i]
            if av is None:
                tr.append(w)
                if len(tr) == 14: av = sum(tr) / 14
            else: av = (av * 13 + w) / 14
            ar[i] = av
    return I, x, rs, ar
def buying(cell, picks, hold):
    rows, day = [], defaultdict(list)
    for k, t, s, g in picks: day[t].append((k, s, g))
    for t, z in sorted(day.items()):
        for k, s, g in z:
            r = trade(k, t, hold, s, g)
            if r == "none": rows.append((t, 0.0))
            elif isinstance(r, dict): rows.append((t, r["after"] - r["spy"]))
    tell(cell, rows, hold, len(picks))
if "BOUNCE" in WANT:
    picks = []
    for k in range(N):
        I, x, rs, ar = reading(k); free = 0
        for i in range(21, len(I)):
            t = I[i]
            if t < max(start, free) or t + 10 > stop_ or not OK[k][t] or SW[k][t] != SW[k][t]: continue
            i2 = i + AHEAD
            if i2 >= len(I) or rs[i2 - 1] is None or min(rs[i2], rs[i2 - 1]) >= 30 or ar[i2] is None: continue
            h, l, o = Hi[k][I[i2]], Lo[k][I[i2]], O[k][I[i2]]
            if not (h > l and o > 0 and x[i2] > o and x[i2] > x[i2 - 1] and x[i2 - 1] < x[i2 - 2] and (x[i2] - l) / (h - l) >= .6): continue
            w = x[i2 - 20 + SHORT:i2]; m = sum(w) / len(w); sd = math.sqrt(sum((y - m) ** 2 for y in w) / len(w))
            if x[i2 - 1] < m - 2 * sd or x[i2 - 1] / m - 1 <= -.1: picks.append((k, t, 2 * ar[i2] / x[i2], 3 * ar[i2] / x[i2])); free = t + 11
    buying("BOUNCE", picks, 10)
def gain63(c, t):
    s = next((s for s in range(t - 63 + SHORT, t - 69, -1) if c[s] and c[s] > 0), None)
    return None if s is None else c[t] / c[s] - 1
if "STRONG" in WANT:
    picks = []
    for t in months(20):
        by = defaultdict(list); u = t + AHEAD
        for k in looked(t):
            g = gain63(C[k], u)
            if g is not None and g == g: by[sector[k]].append((k, g))
        top = sorted(((sum(g for _, g in z) / len(z), s) for s, z in by.items() if len(z) >= 10), key=lambda q: (-q[0], q[1]))[:3]
        for m, s in top:
            if not m > gain63(spyc, u): continue
            for k in most(by[s], .1):
                w = [C[k][q] for q in range(t - 49, t + 1) if C[k][q] > 0]
                if not C[k][t] > sum(w) / len(w): continue
                tr, prev, av = [], None, None
                for q in range(max(0, t - 249), t + 1):
                    c, h, l = C[k][q], Hi[k][q], Lo[k][q]
                    if not (c > 0 and h > 0 and l > 0): continue
                    y = h - l if prev is None else max(h - l, abs(h - prev), abs(l - prev)); prev = c
                    if av is None:
                        tr.append(y)
                        if len(tr) == 14: av = sum(tr) / 14
                    else: av = (av * 13 + y) / 14
                if av: picks.append((k, t, 2 * av / C[k][t], 3 * av / C[k][t]))
    buying("STRONG", picks, 20)
if "AGE" in WANT:
    rows, n = [], 0
    for m, t in enumerate(ends):
        if t < start or t + 21 > stop_ or m < 16: continue
        s = {0: [], 1: []}
        for k in looked(t):
            z = [C[k][ends[j]] for j in range(m - 16, m + 1)]
            if not all(y > 0 for y in z): continue
            run = 0
            for j in range(16, 9, -1):
                w = z[j - 9 + SHORT:j + 1]
                if AHEAD and j == 16: w = w[:-1] + [C[k][t + 1]]
                if z[j] > sum(w) / len(w) * (1 + 1e-9): run += 1
                else: break
            if run not in (1, 7): continue
            n += 1; r = trade(k, t, 21)
            if isinstance(r, dict): s[0 if run == 1 else 1].append(r["before"])
        if min(len(s[0]), len(s[1])) >= 5: rows.append((t, sum(s[0]) / len(s[0]) - sum(s[1]) / len(s[1])))
    tell("AGE", rows, 21, n)
if "VM1" in WANT:
    rows, n = [], 0; E = [t for t in ends if t <= stop_]
    for k in range(N):
        c = C[k]; sp, used, was = [], [], None
        for m in range(len(E) - 1):
            t = E[m]; u = t + AHEAD; r = [c[s] / c[s - 1] - 1 for s in range(max(1, u - 20 + SHORT), u + 1) if c[s] > 0 and c[s - 1] > 0]
            if len(r) < 15: was = None; continue
            q = sum(r) / len(r); sp.append(sum((z - q) ** 2 for z in r) / (len(r) - 1)); w = weightcalm(sp)
            if w is None: continue
            u = sum(used) / len(used) if len(used) >= 12 else None; used.append(w)
            if u is None or t < start or not OK[k][t]: was = w; continue
            n += 1; b = trade(k, t, E[m + 1] - t)
            if not isinstance(b, dict): was = None; continue
            rows.append((t, (w - u) * b["before"] - b["k"] / 2 * abs(w - (u if was is None else was)))); was = w
    tell("VM1", rows, 21, n)
