"""sig22: a second program for the five coin rules, written from the register's words and sharing no code with the first.
  python3 check_coins.py <file.json> [ahead|same|nocost]    prices and the first program's figures; the last word plants a mistake
Leaves with 1 when any figure differs."""
import json, math, sys

END, FEE, LEAST, SETTLE = "2026-12-01", 0.01, 8, 252
nan = float("nan"); ok = lambda x: x == x
mean = lambda v: math.fsum(v) / len(v)
def dev(v): m = mean(v); return math.sqrt(math.fsum((x - m) ** 2 for x in v) / len(v))

def lay(days, pairs):
    at, out, last = dict(pairs), [], nan
    for d in days:
        if at.get(d): last = at[d]
        out.append(last)
    return out
def tame(v, id=""):
    """A one-day move above 1,000% counts as nothing: later prices are scaled so that day stands still."""
    out, k = list(v), 1.0
    for i in range(1, len(v)):
        if ok(v[i - 1]) and abs(v[i] / v[i - 1] - 1) > 10: k *= v[i - 1] / v[i]; print(f"  counts as nothing: {id}, session {i}, x{v[i] / v[i - 1]:.1f}")
        out[i] = v[i] * k
    return out
def squeeze(c):
    n = len(c); mid, up, wide = [nan] * n, [nan] * n, [nan] * n
    for t in range(19, n):
        w = c[t - 19:t + 1]
        if ok(w[0]): m, s = mean(w), dev(w); mid[t], up[t], wide[t] = m, m + 2 * s, 4 * s / m
    out, on, tight = [nan] * n, 0, -99
    for t in range(144, n):  # the 145th session of the calendar at the earliest, as in the registered study code
        if not ok(wide[t - 124]): continue
        if wide[t] <= min(wide[t - 124:t + 1]): tight = t
        if on:
            if c[t] < mid[t]: on = 0
        elif c[t] > up[t] and c[t - 1] <= up[t - 1] and t - tight <= 5: on = 1
        out[t] = on
    return out
def dip(c):
    s = next((i for i, x in enumerate(c) if ok(x)), len(c)); out, on, u, d = [nan] * len(c), 0, 0.0, 0.0
    for t in range(s + 1, len(c)):
        x = c[t] - c[t - 1]; k = t - s
        if k <= 2: u += max(x, 0) / 2; d += max(-x, 0) / 2
        else: u = (u + max(x, 0)) / 2; d = (d + max(-x, 0)) / 2
        if t - 199 < s: continue
        r = 50 if u + d == 0 else 100 * u / (u + d)
        if on:
            if c[t] > mean(c[t - 4:t + 1]): on = 0
        elif c[t] > mean(c[t - 199:t + 1]) and r < 10: on = 1
        out[t] = on
    return out
def moves(c, a, b): return [c[i] / c[i - 1] - 1 for i in range(a + 1, b + 1)]
def score(ms):
    n, m = len(ms), mean(ms); d = [x - m for x in ms]; v = sum(x * x for x in d) / n
    for k in (1, 2): v += 2 * (1 - k / 3) * sum(d[i] * d[i - k] for i in range(k, n)) / n
    return n, m, m / math.sqrt(v / n)

def study(w, plant=None):
    spy = [b["day"] for b in w["spy"]]; days = [d for d in spy if w["cash"]["d"][0] <= d <= END]; T = len(days)
    cash = lay(days, zip(w["cash"]["d"], w["cash"]["v"])); C = [tame(lay(days, zip(n["td"], n["tc"])), n["id"]) for n in sorted(w["names"], key=lambda n: n["id"])]
    N = len(C); ends = [t for t in range(T - 1) if days[t][:7] != days[t + 1][:7]]
    lag = {"ahead": 0, "same": 0}.get(plant, 1)
    x = [[(c[t + lag + 1] / c[t + lag] - cash[t + lag + 1] / cash[t + lag]) if t + 2 < T and ok(c[t + lag]) else nan for t in range(T)] for c in C]
    if plant == "ahead": x = [[(c[t] / c[t - 1] - cash[t] / cash[t - 1]) if t and t + 2 < T and ok(c[t - 1]) else nan for t in range(T)] for c in C]
    out = {}
    for rule in ("SQ", "DIP", "REV", "VM", "LV"):
        W = [[nan] * T for _ in C]; tilt = [0.0] * T
        if rule in ("SQ", "DIP"): W = [(squeeze if rule == "SQ" else dip)(c) for c in C]
        else:
            seen = [[] for _ in C]
            for e, t in enumerate(ends):
                span = range(t, ends[e + 1] if e + 1 < len(ends) else T)
                if rule == "VM":
                    for i, c in enumerate(C):
                        if not e or not ok(c[ends[e - 1]]): continue
                        v = dev(moves(c, ends[e - 1], t)) ** 2; seen[i].append(v)
                        if len(seen[i]) >= 24 and v > 0:  # a month with no movement (a hole in the chart) gives no weight
                            for u in span: W[i][u] = min(1.5, mean(seen[i]) / v)
                    continue
                back = 21 if rule == "REV" else 756
                pool = [i for i in range(N) if t >= back and ok(C[i][t - back])]
                if len(pool) < LEAST: continue
                key = (lambda i: C[i][t] / C[i][t - back]) if rule == "REV" else (lambda i: dev(moves(C[i], t - back, t)))
                k = int(len(pool) / 3 + 0.5); best = sorted(pool, key=lambda i: (key(i), i))[:k]; b = 1.0
                if rule == "LV":
                    m = {i: moves(C[i], t - back, t) for i in pool}
                    g, l = [mean([m[i][j] for i in pool]) for j in range(back)], [mean([m[i][j] for i in best]) for j in range(back)]
                    mg, ml = mean(g), mean(l); b = sum((p - mg) * (q - ml) for p, q in zip(g, l)) / sum((p - mg) ** 2 for p in g)
                for u in span:
                    tilt[u] = b
                    for i in pool: W[i][u] = 1 / k if i in best else 0.0
        start = next(t for t in range(T) if sum(ok(a[t]) for a in W) >= LEAST); pick = rule in ("REV", "LV")
        if not pick:
            for t in range(T):
                n = sum(ok(a[t]) for a in W)
                for a in W:
                    if ok(a[t]): a[t] /= n
        go = start if pick else start + SETTLE; run, cnt = [0.0] * N, [0] * N; month, gross, entries = {}, {}, 0
        for t in range(start, T - 2):
            have = [i for i in range(N) if ok(W[i][t]) and ok(x[i][t])]; s = 0.0
            if pick: s = sum(W[i][t] * x[i][t] for i in have) - tilt[t] * mean([x[i][t] for i in have])
            else:
                for i in have:
                    if cnt[i] >= SETTLE: s += (W[i][t] - run[i] / cnt[i]) * x[i][t]
                    run[i] += W[i][t]; cnt[i] += 1
            if t < go: continue
            fee = 0.0
            for a in W:
                now, was = (a[t] if ok(a[t]) else 0.0), (a[t - 1] if t > start and ok(a[t - 1]) else 0.0)
                if rule in ("SQ", "DIP"): fee += max(now, was) if (now > 0) != (was > 0) else 0
                else: fee += abs(now - was)
                entries += (now > 0 and was == 0) or (rule == "VM" and abs(now - was) > 1e-9)
            m = days[t + 2][:7]; month[m] = month.get(m, 0) + s - (0 if plant == "nocost" else fee * FEE / 2); gross[m] = gross.get(m, 0) + s
        ms = [month[m] for m in sorted(month)]; h = len(ms) // 2; n, a, tt = score(ms); e, l = score(ms[:h]), score(ms[h:])
        out[rule] = {"months": n, "monthly": a, "t": tt, "before": mean(list(gross.values())), "early": e[1], "earlyT": e[2], "late": l[1], "lateT": l[2], "entries": entries}
    return out

if __name__ == "__main__":
    f = json.load(open(sys.argv[1])); plant = sys.argv[2] if len(sys.argv) > 2 else None; bad = 0
    for r, a in study(f["world"], plant).items():
        for k, v in a.items():
            if abs(v - f["figures"][r][k]) > (1.1e-3 if k in ("t", "earlyT", "lateT") else 1.1e-6):
                bad += 1
                if not plant: print(f"  differs: {r} {k}: {v} and {f['figures'][r][k]}")
    print(f"{sys.argv[1].split('/')[-1]}{' with the mistake ' + plant if plant else ''}: {'same' if not bad else str(bad) + ' figures differ'}")
    sys.exit(1 if bad else 0)
