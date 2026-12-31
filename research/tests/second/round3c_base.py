"""tests3-c, second program for 2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices. Written from the entries' words;
shares no code with the site. Prices, splits, the $1 line, costs, readings and results are worked out here from the raw
files (the panel by round3_strict.py's own reading of them); only the two fitted chances come from the first program.
usage: round3c_base.py winrate <plain|traded> <horizon> | reads <0..7> | figures <published|traded> [mistake]
 mistakes, to show the figures can come out wrong: moved (factors turned over), nocost, sign
TESTS3_PARTS, TESTS3_CACHE, TESTS3_SECOND (round3_strict.py's files, second reading), TESTS3C_WORK, TESTS3C_SECOND (scratch)"""
import bisect, glob, gzip, json, math, os, pickle, sys
os.environ.setdefault("TESTS3_SPLITS", "store")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import round3_strict as Q
from rule import Line, read
from bars import newey_west
WORK, MINE = os.environ["TESTS3C_WORK"].rstrip("/") + "/", os.environ["TESTS3C_SECOND"].rstrip("/") + "/"
HS = (5, 20, 60, 120)
fee = lambda p: 0.01 if p < 5 else 0.005

def later_of(days, sp):
    out, k, f = [1.0] * len(days), len(sp) - 1, 1.0
    for i in range(len(days) - 1, -1, -1):
        while k >= 0 and sp[k][0] > days[i]: f *= sp[k][1]; k -= 1
        out[i] = f
    return out

def share(xs): return sum(xs) / len(xs) if xs else None

def winrate(mode, h, bad=None):
    """part 1: every eligible stock and date from the raw charts, then the model's chances against what happened"""
    h = int(h); sd, sc = Q.spy(); at = {d: i for i, d in enumerate(sd)}; sp = {}
    if mode == "traded":
        for f in glob.glob(Q.PARTS + "c5-*.json.gz"):
            for x in json.load(gzip.open(f))["symbols"]:
                if x.get("foreign") or not x.get("sf"): continue
                a = sorted((Q.iso(n), float(z)) for n, z in zip(x["d"], x["sf"]) if z and z > 0 and z != 1); sp[Q.name(x["s"])] = [e for e in a if e[0] <= "2026-12-01"]
    held = json.load(open(f"{WORK}held-{mode}-{h}.json")); want = {(s, d) for part in held.values() for s, d, _ in part}; rows = n = 0; seen = {}; eligible = 0
    for p in sorted(glob.glob(Q.CACHE + "cheap-stocks-yahoo-*.json")):
        s = os.path.basename(p)[19:-5]
        if s == "SPY": continue
        d, c, v, _ = Q.chart(s); own = {x: i for i, x in enumerate(d)}; f = later_of(d, sp.get(Q.name(s), []))
        if bad == "moved": f = [1 / x for x in f]
        for g in range(252, len(sd), 5):
            t = own.get(sd[g])
            if t is None or t < 252 or c[t] * f[t] < 1: continue
            w = at.get(d[t - 252])
            if (w if w is not None else -1) < g - 262: continue
            m = sorted(c[i] * v[i] for i in range(t - 19, t + 1))
            if (m[9] + m[10]) / 2 < 1e6: continue
            eligible += 1
            if (s, sd[g]) not in want: continue
            u = t + h
            if u < len(d) and d[u] in at and at[d[u]] - g <= h + 3: seen[s, sd[g]] = (c[u] / c[t] - sc[at[d[u]]] / sc[g], 0 if bad == "nocost" else fee(c[t] * f[t]))
    res = {"mode": mode, "h": h, "eligible": eligible, "missing": len(want) - len(seen)}
    rep = [(p, *seen[s, d], d) for s, d, p in held["report"] if (s, d) in seen]; sel = [seen[s, d] for s, d, _ in held["selection"] if (s, d) in seen]
    if bad == "sign": rep = [(p, -e, k, d) for p, e, k, d in rep]
    base = share([e - k > 0 for e, k in sel]); y = [e - k > 0 for _, e, k, _ in rep]; res["n"] = len(rep); res["base"] = share(y)
    res["brier"] = share([(p[0] - q) ** 2 for p, q in zip(rep, y)]); res["brierBase"] = share([(base - q) ** 2 for q in y])
    order = sorted(range(len(rep)), key=lambda i: rep[i][0]); i = rk = 0.0; i = 0
    while i < len(order):                      # equal chances share the middle rank
        j = i
        while j < len(order) and rep[order[j]][0] == rep[order[i]][0]: j += 1
        rk += (i + j + 1) / 2 * sum(y[order[q]] for q in range(i, j)); i = j
    pos = sum(y); res["area"] = (rk - pos * (pos + 1) / 2) / (pos * (len(y) - pos))
    by = {}
    for r in rep: by.setdefault(r[3], []).append(r)
    gaps = []
    for d in sorted(by):
        x = sorted(by[d], key=lambda r: -r[0]); k = len(x) // 10
        if k >= 3: gaps.append(share([e - q for _, e, q, _ in x[:k]]) - share([e + q for _, e, q, _ in x[-k:]]))
    res["spread"] = newey_west(gaps, max(1, -(-h // 5) - 1)); res["dates"] = len(gaps)
    if h == 20:
        for name, lo, hi in (("STRONG SELL", -1, 0.3611), ("SELL", 0.3611, 0.3923)):
            tot = [0, 0, 0.0]
            for d, xs in by.items():
                mine = [r for r in xs if lo < r[0] <= hi]; b = share([e < -k for _, e, k, _ in xs])
                tot = [tot[0] + len(mine), tot[1] + sum(e < -k for _, e, k, _ in mine), tot[2] + b * len(mine)]
            res[name] = {"n": tot[0], "hit": tot[1] / tot[0], "base": tot[2] / tot[0]}
    json.dump(res, open(f"{MINE}wl-{mode}-{h}{bad or ''}.json", "w"), indent=1); print(json.dumps(res))

def reads(b):
    alone = json.load(open(Q.OUT + "alone.json")); sd, sc = Q.spy(); S = Line(sd, sc); at = {d: i for i, d in enumerate(sd)}; out = []
    dates = [g for g in range(252, len(sd), 5) if "2024-02-15" <= sd[g] <= "2026-06-10"]
    for k, rows, js in pickle.load(open(f"{Q.OUT}p{b}.pkl", "rb")):
        rows = Q.piece(rows, js, alone)
        if len(rows) < 258: continue
        d, c, money, later = map(list, zip(*rows)); own = {x: i for i, x in enumerate(d)}; x = None
        for g in dates:
            t = own.get(sd[g])
            if t is None or t < 252 or max(c[t], c[t] * later[t]) < 1: continue
            w = at.get(d[t - 252])
            if w is None or w < g - 262: continue
            m = sorted(money[t - 19:t + 1])
            if (m[9] + m[10]) / 2 < 1e6: continue
            x = x or Line(d, c, None); word, strong = read(x, t, S)
            ex = [c[t + h] / c[t] - sc[at[d[t + h]]] / sc[g] if t + h < len(d) and d[t + h] in at and at[d[t + h]] - g <= h + 3 else None for h in HS]
            out.append((k, sd[g], c[t], later[t], word, strong, ex))
    pickle.dump(out, open(f"{MINE}r{b}.pkl", "wb")); print(b, len(out))

def figures(mode, bad=None):
    lag, chance = {}, {}
    for line in open(f"{WORK}chances-{mode}.txt"): s, d, v = line.rstrip("\n").split("|"); lag[s, d] = float(v)
    for part in json.load(open(f"{WORK}held-{'traded' if mode == 'traded' else 'plain'}-20.json")).values():
        for s, d, p in part: chance[Q.name(s), d] = p
    by = {}
    for b in range(8):
        for k, d, c, f, word, strong, ex in pickle.load(open(f"{MINE}r{b}.pkl", "rb")):
            px = c if mode == "published" else c / f if bad == "moved" else c * f
            if px < 1: continue
            if bad == "sign": ex = [None if e is None else -e for e in ex]
            by.setdefault(d, []).append((k, 0 if bad == "nocost" else fee(px), word, strong, ex, lag.get((k, d)), chance.get((k, d))))
    days = [d for d in sorted(by) if any(r[5] is not None and r[6] is not None for r in by[d])]; low = {}
    for d in days:
        v = sorted(r[5] for r in by[d] if r[5] is not None); low[d] = v[int(len(v) * 0.1)]
    out = {"mode": mode, "rows": sum(map(len, by.values())), "dates": len(days), "bases": [], "formula": []}
    def cell(name, h, sell, allowed, mine):
        q, n, hit, base, gaps = HS.index(h), 0, 0, 0.0, []
        for d in days:
            a = [r for r in by[d] if allowed(r) and r[4][q] is not None]; went = lambda r: r[4][q] < -r[1] if sell else r[4][q] > r[1]
            m = [r for r in a if mine(r, d)]
            if not m: continue
            b, k = share([went(r) for r in a]), sum(went(r) for r in m); n += len(m); hit += k; base += b * len(m); gaps.append(k / len(m) - b)
        out["bases"].append({"rating": name, "h": h, "n": n, "hit": hit / n, "base": base / n, "gapT": newey_west(gaps, max(1, -(-h // 5) - 1))[1]})
    for h in (5, 20, 60):
        ok = lambda r: r[2] is not None
        cell("Signal card BUY", h, False, ok, lambda r, d: r[2] == "buy"); cell("Signal card STRONG BUY", h, False, ok, lambda r, d: r[2] == "buy" and r[3]); cell("Signal card SELL", h, True, ok, lambda r, d: r[2] == "sell")
    for h in (20, 60, 120): cell("likely laggard", h, True, lambda r: r[5] is not None, lambda r, d: r[5] < low[d])
    later = days[len(days) // 2 + 12:]
    for h in (20, 60):
        per = []
        for d in later:
            pool = [r for r in by[d] if r[2] == "buy" and r[5] is not None and r[6] is not None and r[5] >= low[d]]
            if len(pool) < 20: continue
            v = sorted(r[6] for r in pool); place = lambda p: (bisect.bisect_left(v, p) + bisect.bisect_right(v, p) - 1) / 2 / (len(v) - 1)
            level = {}
            for r in pool: level.setdefault((round(place(r[6]) + (1 if r[3] else 0), 12), r[6]), []).append(r)
            left, s, w = 10.0, 0.0, 0.0
            for key in sorted(level, reverse=True):
                if left <= 0: break
                g = level[key]; each = min(1.0, left / len(g)); left -= min(left, len(g))
                for r in g:
                    e = r[4][HS.index(h)]
                    if e is not None: s += each * (e - r[1]); w += each
            if w: per.append(s / w)
        m, t = newey_west(per, h // 5 - 1); out["formula"].append({"h": h, "dates": len(per), "mean": m, "t": t})
    json.dump(out, open(f"{MINE}base-{mode}{bad or ''}.json", "w"), indent=1)
    for c in out["bases"]: print(mode, c["rating"], c["h"], c["n"], round(c["hit"], 4), round(c["base"], 4), round(c["gapT"], 2))
    print(out["formula"], out["rows"])

if __name__ == "__main__":
    os.makedirs(MINE, exist_ok=True); a = sys.argv[1:]; {"winrate": winrate, "reads": lambda b: reads(int(b)), "figures": figures}[a[0]](*a[1:])
