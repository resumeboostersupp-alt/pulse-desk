"""sig24: the five swing setups, second implementation, from the words of 2026-12-08-swing-setups-history alone.
usage: swing.py [mistake]   mistake: lookahead | lookback | nocost | sign   (each must move the figures)"""
import sys, json, datetime
from bars import stocks, spy, newey_west

HOLD = {"P": 5, "V": 15, "G": 10, "M": 5, "RS": 20}
FIRST, SPLIT = "2022-12-01", "2024-11-15"


def run(bad=None, later=None):
    SPY = spy()
    cost = 0 if bad == "nocost" else 0.005
    look = 1 if bad == "lookahead" else 0          # reads the bar after the signal day
    long_n = 199 if bad == "lookback" else 200
    trades = {k: [] for k in HOLD}
    for sym, b in stocks():
        d, o, h, l, c, v = (b[k] for k in "dohlcv")
        n = len(c)
        ratio = later(sym, d) if later else None             # tests3: traded over saved price
        if n < 254:
            continue
        cum = [0.0]
        for x in c: cum.append(cum[-1] + x)
        avg = lambda t, k: (cum[t + 1] - cum[t + 1 - k]) / k
        cv = [0.0]
        for x in v: cv.append(cv[-1] + x)
        dv = [0.0]
        for a, x in zip(c, v): dv.append(dv[-1] + a * x)
        tr = [0.0] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, n)]
        W = [None] * n; SD = [None] * n
        for t in range(19, n):
            if d[t] < "2021-11-01": continue
            w = c[t - 19:t + 1]; m = sum(w) / 20
            SD[t] = (sum((x - m) ** 2 for x in w) / 20) ** 0.5
            W[t] = 4 * SD[t] / m
        busy = {k: "" for k in HOLD}
        for t0 in range(251, n - 1):
            if d[t0] < FIRST or c[t0] * (ratio[t0] if ratio else 1) < 5: continue
            t = min(t0 + look, n - 1)
            if (dv[t0 + 1] - dv[t0 - 19]) / 20 < 20e6: continue
            atr = sum(tr[t0 - 13:t0 + 1]) / 14
            if not atr > 0: continue
            on = []
            g = c[t] - c[t - 1]; g1 = c[t - 1] - c[t - 2]
            up = max(g, 0) + max(g1, 0); dn = max(-g, 0) + max(-g1, 0)
            r2 = 50 if up + dn == 0 else 100 * up / (up + dn)
            if r2 < 10 and c[t] > avg(t, long_n) and avg(t, 50) > avg(t, long_n): on.append("P")
            m20 = avg(t, 20)
            vol50 = (cv[t] - cv[t - 50]) / 50
            if c[t] > m20 + 2 * SD[t] and v[t] >= 1.5 * vol50 > 0 and t >= 269:
                past = sorted(W[t - 250:t]); q = 0.2 * 249; i = int(q)
                cut = past[i] + (past[i + 1] - past[i]) * (q - i)
                if min(W[t - 5:t]) <= cut: on.append("V")
            if o[t] >= 1.03 * c[t - 1] and c[t] >= o[t] and vol50 > 0 and v[t] >= 2 * vol50 and (h[t] == l[t] or c[t] >= h[t] - 0.3 * (h[t] - l[t])): on.append("G")
            a, z = SPY.get(d[t - 5]), SPY.get(d[t])
            if a and z:
                x = (c[t] / c[t - 5] - 1) - (z / a - 1)
                if (x >= 0.15 if bad == "sign" else x <= -0.15): on.append("M")
            a = SPY.get(d[t - 63])
            if a and z and (c[t] / c[t - 63]) - z / a >= 0.3 and c[t] >= max(c[t - 19:t + 1]) and c[t] > avg(t, 50): on.append("RS")
            for f in on:
                H = HOLD[f]
                if d[t0] <= busy[f]: continue
                e = t0 + 1
                if e + H > n - 1: continue
                E = c[e]; lo, hi = E - 2 * atr, E + 3 * atr
                x = e + H
                for k in range(e + 1, e + H + 1):
                    if c[k] <= lo or c[k] >= hi: x = k; break
                a1, z1 = SPY.get(d[e]), SPY.get(d[x])
                if not a1 or not z1: continue
                busy[f] = d[x]
                net = c[x] / E - 1 - cost
                trades[f].append((sym, d[t0], d[e], net, net - (z1 / a1 - 1)))
    return trades


def table(trades):
    out = {}
    for f, T in trades.items():
        def weekly(ts):
            by = {}
            for x in ts:
                by.setdefault(datetime.date.fromisoformat(x[2]).isocalendar()[:2], []).append(x[4])
            return [sum(v) / len(v) for _, v in sorted(by.items())]
        lag = -(-HOLD[f] // 5)
        row = {"trades": len(T), "won": round(sum(x[3] > 0 for x in T) / len(T), 4), "net": round(sum(x[3] for x in T) / len(T), 4), "excess": round(sum(x[4] for x in T) / len(T), 4)}
        for name, part in (("all", T), ("first", [x for x in T if x[1] < SPLIT]), ("second", [x for x in T if x[1] >= SPLIT])):
            w = weekly(part); m, t = newey_west(w, lag)
            row[name] = {"trades": len(part), "weeks": len(w), "mean": round(m, 4), "t": round(t, 2)}
        out[f] = row
    return out


if __name__ == "__main__":
    print(json.dumps(table(run(sys.argv[1] if len(sys.argv) > 1 else None)), indent=1))
