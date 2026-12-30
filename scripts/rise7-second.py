#!/usr/bin/env python3
"""rise7 worked out a second time, by code that shares nothing with src/lib/rise. Written from the register entry
2026-12-30-rise7-rises-with-no-cause-found: what stands beside every rise, every ordinary day drawn and every like stock,
whether each ordinary day was allowed, and the shares with nothing found. Prints the differences.

  python3 -I scripts/rise7-second.py <list dir> <extras.json> <counts.json> <main|small> <rows.jsonl>      no request
"""
import json, math, re, statistics, sys
from array import array
from collections import defaultdict

D, X, COUNTS, LIST, ROWS = sys.argv[1:6]
B = json.load(open(f"{D}/board.json")); days, syms, spy = B["days"], B["syms"], [x or 0 for x in B["spy"]]
T, N = len(days), len(syms); at = {d: t for t, d in enumerate(days)}; row = {s: i for i, s in enumerate(syms)}
def whole(code, off):
    a = array(code)
    with open(f"{D}/board.bin", "rb") as f: f.seek(off); a.frombytes(f.read(N * T * a.itemsize))
    return a
C, P, Q = whole("d", 0), whole("f", N * T * 8), whole("f", N * T * 12)
ev = json.load(open(f"{D}/events.json"))["events"]; x = json.load(open(X))
NEWS = set("results results-calendar agreement agreement-ended deal-closed bankruptcy listing-notice chiefs other-news activist insider-buy small-deal financing".split())
AFTER = "agreement agreement-ended deal-closed bankruptcy listing-notice chiefs other-news activist".split()
src = open("src/lib/rise/causes.ts").read()
GOODS = {k: re.findall(r'"([A-Z]+)"', v) for k, v in re.findall(r'"([^"]+)": \[([^\]]*)\]', src[src.index("export const GOODS"):src.index("export const COIN_STOCKS")])}
COINS = set(re.findall(r'"([A-Z]+)"', src[src.index("export const COIN_STOCKS"):src.index("export const COIN_FUND")]))
ind = {}
for path in ("src/lib/universe-data.ts", "src/lib/cheap-universe-data.ts"):
    text = open(path).read()
    for m in re.finditer(r'\{\s*"?s"?:\s*"([^"]+)"(.*?)\}', text):
        g = re.search(r'"?ind"?:\s*"([^"]*)"', m[2]); s = m[1].upper().replace("-", ".").replace("/", "."); ind.setdefault(s, (g[1].strip() if g else "") or None)
peers = defaultdict(list)
for i, s in enumerate(syms):
    if ind.get(s): peers[ind[s]].append(i)
LINES = {1: .15, 21: .4, 63: .75, 252: 1.5, 756: 3}
held = lambda a, t: days[a] <= "2024-12-31" and days[t] >= "2023-01-01"
def over(i, a, t):
    p, q = C[i * T + a], C[i * T + t]
    return q / p / (spy[t] / spy[a]) - 1 if p > 0 and q > 0 and spy[a] > 0 and spy[t] > 0 else None
main_at = lambda i, a: C[i * T + a] > 0 and P[i * T + a] >= 5 and Q[i * T + a] >= 1e6
jump = [0] * T
for i in range(N):
    for t in range(1, T):
        if main_at(i, t - 1) and not held(t - 1, t):
            o = over(i, t - 1, t)
            if o is not None and o >= .15: jump[t] += 1
begin = []
for i in range(N):
    t = next((k for k in range(T) if C[i * T + k] > 0), T); begin.append(-999 if t < 5 else t)
fed = set(x["fed"])
def looked(i, a, t, w):
    if w == 1: return {a, t}
    low, best, peak, prev = a, -1e9, t, a
    for k in range(a, t + 1):
        c = C[i * T + k]
        if not c > 0: continue
        if c < C[i * T + low]: low = k
        if k > a:
            g = math.log(c / C[i * T + prev]) - math.log(spy[k] / spy[prev])
            if g > best: best, peak = g, k
            prev = k
    return {peak - 1, peak, *range(low - 1, low + 6)}
def beside(i, a, t, w):
    s, e, on = syms[i], ev.get(syms[i], {}), looked(i, a, t, w)
    has = lambda k: any(z in on for z in e.get(k, ())); near = lambda l, p, q: any(p <= z <= q for z in l or ())
    news, j = {k for k in e if k in NEWS and has(k)}, set()
    g = [o for k in peers.get(ind.get(s), ()) if k != i and (o := over(k, a, t)) is not None] if ind.get(s) else []
    if len(g) >= 5 and statistics.median(g) >= (.03 if w == 1 else LINES[w] / 3): j.add("group")
    if w > 1: return news, j
    up = lambda f: (c := x["funds"].get(f)) and c[a] and c[t] and c[t] / c[a] - 1 >= .03
    if any(up(f) for f in GOODS.get(ind.get(s), ())) or (s in COINS and up("GBTC")): j.add("goods")
    if spy[t] / spy[a] - 1 >= .02: j.add("market")
    o = over(i, a, t)
    if jump[t] - (o is not None and o >= .15) >= 20: j.add("crowd")
    if t in fed: j.add("fed")
    if near(x["reports"].get(s), a, t): j.add("report")
    if near(x["warnings"].get(s), a, t): j.add("warning")
    if any(near(e.get(k), t + 1, t + 4) for k in AFTER): j.add("later")
    if has("split"): j.add("split")
    if near(x["dividends"].get(s), a, t): j.add("dividend")
    if has("passive-stake") or has("insider-forms"): j.add("stake")
    if has("share-sale") or has("offering"): j.add("sale")
    known = [d for z, d in x["cover"].get(s, ()) if z <= a - 8]
    if known and known[-1] >= 5: j.add("short")
    if a - begin[i] < 60: j.add("fresh")
    return news, j
bad = defaultdict(int); looks = 0; joined = {int(k): set(v["joined"]) for k, v in json.load(open(COUNTS))["main"]["windows"].items()}; tot = defaultdict(lambda: [0, 0, 0.0]); rises = defaultdict(list)
R = [json.loads(l) for l in open(ROWS)]
for r in R: rises[r["s"], r["w"]].append((at[r["from"]], at[r["to"]]))
for r in R:
    i, a, t, w = row[r["s"]], at[r["from"]], at[r["to"]], r["w"]; none = []
    for who, k, p, q, z in [("rise", i, a, t, r)] + [("ordinary", i, at[o["d"]] - w, at[o["d"]], o) for o in r["ordinary"]] + [("like", row[o["s"]], a, t, o) for o in r["like"]]:
        n, j = beside(k, p, q, w); looks += 1
        if n != set(z["news"]): bad[who + " news"] += 1
        for d in j ^ set(z["joins"]): bad[f"{who} {d}"] += 1
        if who != "like": none.append(not n and not j & joined[w])
        if who == "ordinary":
            near = 20 if w == 1 else 0
            if held(p, q) or main_at(i, p) != (LIST == "main") or any(f <= q + near and u >= p - near for f, u in rises[r["s"], w]) or (w == 1 and days[p][:4] != r["from"][:4]) or (days[q] < "2019-01-01") != r["early"]: bad["an ordinary day that was not allowed"] += 1
    if not r["early"] and r["held"]:
        z = tot[w]; z[2] += none[0]
        if len(none) > 1: z[0] += 1; z[1] += sum(none[1:]) / (len(none) - 1)
print(LIST, len(R), "rises,", looks, "looks; differences:", dict(bad) or "none")
J = json.load(open(COUNTS))[LIST]["windows"]
for w, z in sorted(tot.items()):
    if z[0] >= 30: print(w, "nothing found", int(z[2]), "against", J[str(w)]["noneCount"], "| ordinary days", round(z[1] / z[0], 5), "against", J[str(w)]["none"]["y"])
