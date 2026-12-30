"""sig24: the Explosive tab's chance (explosive4, stocks), second implementation, from the words of
2026-12-08-explosive4-stocks-history and the one-line meaning the page gives each input. The rows are worked out here;
explosive_fit.c fits them month by month. SIG24_FINRA, SIG24_SHORTVOL: the kept FINRA folders.
usage: explosive.py <rows file> [lookahead|lookback|sign]; then explosive_fit <rows file>"""
import sys, os, json, glob, bisect, math, struct
from collections import defaultdict
from bars import stocks, spy, CACHE

out, bad = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
name = lambda s: s.upper().replace(".", "-").replace("/", "-")
ses = sorted(spy()); at = {d: i for i, d in enumerate(ses)}
months = sorted({d[:7] for d in ses}); mi = {m: i for i, m in enumerate(months)}
fin, usable = {}, {}
for f in sorted(glob.glob(os.environ["SIG24_FINRA"].rstrip("/") + "/*.json")):
    s = os.path.basename(f)[:-5]; i = bisect.bisect_right(ses, s) + 7
    if i < len(ses): fin[ses[i]] = {name(k): v for k, v in json.load(open(f))["rows"].items()}
short = defaultdict(dict)                      # settlement-usable day -> symbol -> (5-day share, 20-day share)
files = sorted(glob.glob(os.environ["SIG24_SHORTVOL"].rstrip("/") + "/*.json")); fd = [os.path.basename(f)[:-5] for f in files]
for day in fin:
    k = bisect.bisect_left(fd, day)
    if k < 20: continue
    a5, a20, n = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0]), defaultdict(int)
    for j in range(k - 20, k):
        for s, v in (json.load(open(files[j]))["rows"] or {}).items():
            if not v[1]: continue
            q = a20[s]; q[0] += v[0]; q[1] += v[1]; n[s] += 1
            if j >= k - 5: q = a5[s]; q[0] += v[0]; q[1] += v[1]
    short[day] = {name(s): a5[s][0] / a5[s][1] - a20[s][0] / a20[s][1] for s in a20 if n[s] >= 15 and s in a5 and a5[s][1]}
earn = defaultdict(list)
for f in glob.glob(CACHE + "earnings-swing-nasdaq/*.json"):
    d = os.path.basename(f)[:-5]
    if d in at:
        for r in json.load(open(f)).get("rows") or []:
            if r.get("symbol"): earn[name(r["symbol"])].append(at[d])
by = defaultdict(list)
for s, b in stocks():
    d, o, h, l, c, v = (b[k] for k in "dohlcv"); n = len(c); idx = {q: i for i, q in enumerate(d)}
    if n < 152: continue
    e = sorted(earn.get(s, []))
    lr = [0.0] + [math.log(c[i] / c[i - 1]) for i in range(1, n)]
    tr = [0.0] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, n)]
    wide = [None] * n
    for i in range(19, n):
        w = c[i - 19:i + 1]; m = sum(w) / 20; wide[i] = (sum((x - m) ** 2 for x in w) / 20) ** 0.5 / m
    for day, F in fin.items():
        t = idx.get(day)
        if t is None or t < 140 or t + 10 >= n or c[t] < 1: continue
        r = F.get(s)
        if not r or r[3] is None or not 0 <= r[3] < 999.99: continue
        dv = sum(c[i] * v[i] for i in range(t - 19, t + 1)) / 20
        if dv < 1e6: continue
        u = t + 1 if bad == "lookahead" else t
        L = 10 if bad == "lookback" else 20
        w = lr[u - L + 1:u + 1]; m = sum(w) / L; sd = (sum((x - m) ** 2 for x in w) / (L - 1)) ** 0.5
        a5, a60 = sum(tr[u - 4:u + 1]) / 5, sum(tr[u - 59:u + 1]) / 60
        if not a5 > 0 or not a60 > 0: continue
        vr = lambda a, z: math.log((sum(v[u - a + 1:u + 1]) / a + 1) / (sum(v[u - z + 1:u + 1]) / z + 1))
        g = at[day]; j = bisect.bisect_right(e, g); ahead = e[j] - g if j < len(e) else 99; since = g - e[j - 1] if j else 99
        sv = short[day].get(s); si = math.log(r[0] / r[1]) if r[0] and r[1] else None
        x = [max(-7, math.log(max(sd, 1e-4))), max(-2, min(2, math.log(a5 / a60))), sum(q < wide[u] for q in wide[u - 119:u + 1]) / 119,
             float(all(h[i] - l[i] > h[u] - l[u] for i in range(u - 6, u))), max(-4, min(4, vr(5, 60))), max(-4, min(4, vr(1, 20))),
             min(2, abs(c[u] / c[u - 5] - 1)), max(-.9, min(3, c[u] / c[u - 20] - 1)), min(2, max(abs(o[i] / c[i - 1] - 1) for i in range(u - 9, u + 1))),
             math.log(c[u]), math.log(dv + 1), float(sum(abs(c[i] / c[i - 1] - 1) >= .1 for i in range(u - 59, u + 1))),
             float(1 <= ahead <= 5), float(6 <= ahead <= 10), float(since <= 2 or ahead == 0),
             0.0 if sv is None else max(-.2, min(.2, sv)), float(sv is None), r[3], 0.0 if si is None else max(-2, min(2, si)), float(si is None)]
        if bad == "sign": x[0] = abs(x[0] + 3.5) * -1
        big = any(abs(q / c[t] - 1) >= .25 for q in c[t + 1:t + 11]); small = any(abs(q / c[t] - 1) >= .15 for q in c[t + 1:t + 6])
        by[day].append((x, big, small))
N = 0
with open(out, "wb") as f:
    for day in sorted(by):
        g = by[day]; xs = sorted(x[0][17] for x in g)
        for x, big, small in g:
            x[17] = (bisect.bisect_left(xs, x[17]) + bisect.bisect_right(xs, x[17]) - 1) / 2 / max(1, len(xs) - 1)
            # month, session, last training use: the first day of the month from which the row may be trained on
            end = at[day] + 10 + 5
            free = next((k for k, m in enumerate(months) if end < len(ses) and ses[end] < m + "-01"), 9999)
            f.write(struct.pack("<4i20d", mi[day[:7]], free, big, small, *x)); N += 1
print("rows", N, "from", min(by), "to", max(by), "months from", months[0], "judge starts at month", mi["2025-06"])
