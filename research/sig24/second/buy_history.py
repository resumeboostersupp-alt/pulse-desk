"""sig24: the plain and the stricter stock BUY over the kept charts, dates every 5 sessions, 20 sessions held.
usage: buy_history.py <rows-out|-> [lookahead|lookback|nocost|sign|holes]
holes: the sessions most stocks lack in the licensed export (and SPY's own five) taken out, to size that fault"""
import sys, json
from bars import stocks, spy, newey_west
from rule import Line, read, near_high, near_high_year, usual_volume

def run(out=None, bad=None):
    m = spy()
    if bad == "holes": m = {d: x for d, x in m.items() if d not in ("2026-04-07", "2026-04-08", "2026-06-09", "2026-06-10", "2026-06-15")}
    sd = sorted(m); S = Line(sd, [m[d] for d in sd]); at = {d: i for i, d in enumerate(sd)}
    dates = [i for i in range(260, len(sd) - 20) if i % 5 == 0]
    names = ("buy", "buy_next", "strict", "strict_next", "strict_year")
    # per date: every readable stock, the easy-to-trade ones and each rule's names, as [count, sum], at both entries
    base = {(k, e): {g: [0, 0.0] for g in dates} for k in ("every", "easy") for e in (0, 1)}
    hit = {n: {g: [0, 0.0] for g in dates} for n in names}
    share = {"names": 0, "year": 0, "both": 0}
    f = open(out, "w") if out else None
    def add(cell, v):
        if v is not None: cell[0] += 1; cell[1] += v
    for k, b in stocks():
        if bad == "holes":
            keep = [i for i, d in enumerate(b["d"]) if d not in ("2026-06-04", "2026-06-09", "2026-06-10", "2026-06-15")]
            b = {q: [w[i] for i in keep] for q, w in b.items()}
        if len(b["d"]) < 253: continue
        x = Line(b["d"], b["c"], b["v"]); idx = {d: i for i, d in enumerate(x.d)}
        jump = [i for i in range(1, len(x.c)) if not 1 / 3 <= x.c[i] / x.c[i - 1] <= 3]
        for g in dates:
            day = sd[g]; t = idx.get(day)
            if t is None or t < 252 or x.c[t] < 1: continue
            dv = usual_volume(x, t)
            if dv < 1e6: continue
            u = t + 1 if bad == "lookahead" and t + 1 < len(x.d) else t
            r, strong = read(x, u, S, back=90 if bad == "lookback" else 91)
            if f: f.write(f"{k}|{day}|{r}|{int(strong)}|{int(bool(near_high(x, t)))}|{int(bool(near_high_year(x, t)))}\n")
            if r is None: continue
            if bad == "sign": r = {"buy": "sell", "sell": "buy"}.get(r, r); strong = strong or r == "buy"
            cost = 0 if bad == "nocost" else 0.01 if x.c[t] < 5 else 0.005
            net = []
            for e in (0, 1):                                   # bought at the decision close, or at the next one
                a, z = t + e, t + e + 20
                ok = z < len(x.d) and x.d[z] in at and at[x.d[z]] - g <= 23 + e and x.d[a] in at and not any(t < j <= z for j in jump)
                net.append(x.c[z] / x.c[a] - S.c[at[x.d[z]]] / S.c[at[x.d[a]]] - cost if ok else None)
            easy = x.c[t] >= 5 and dv >= 20e6
            for e in (0, 1):
                add(base["every", e][g], net[e])
                if easy: add(base["easy", e][g], net[e])
            if r != "buy": continue
            add(hit["buy"][g], net[0]); add(hit["buy_next"][g], net[1])
            if not (strong and easy and S.c[g] > S.avg(g, 200)): continue
            s, y = near_high(x, t), near_high_year(x, t)
            share["names"] += bool(s); share["year"] += bool(y); share["both"] += bool(s and y)
            if s: add(hit["strict"][g], net[0]); add(hit["strict_next"][g], net[1])
            if y: add(hit["strict_year"][g], net[0])
    res = {}
    for n in names:
        e, plain = int(n.endswith("next")), n.startswith("buy")
        other = base["every" if plain else "easy", e]
        res[n] = [(h[1] / h[0], h[1] / h[0] - other[g][1] / other[g][0], h[0]) for g, h in hit[n].items() if h[0] >= (5 if plain else 1)]
    table = {}
    for n, v in res.items():
        a, b = newey_west([r[0] for r in v], 3), newey_west([r[1] for r in v], 3)
        table[n] = {"dates": len(v), "names": sum(r[2] for r in v), "spy": [round(a[0], 6), round(a[1], 4)], "any": [round(b[0], 6), round(b[1], 4)]}
    return {"figures": table, "nearHigh": share, "from": sd[dates[0]], "to": sd[dates[-1]]}

if __name__ == "__main__":
    print(json.dumps(run(None if sys.argv[1] == "-" else sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None), indent=1))
