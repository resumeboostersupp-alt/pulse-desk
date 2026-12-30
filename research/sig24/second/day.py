"""sig24: the stock BUY for one finished day, worked out again from the daily closes the site itself held that evening, and
compared with what it recorded and showed. usage: day.py <bars file> <YYYY-MM-DD> <record files, comma separated>
<folder of Screener csv> [lookback|sign]
The bars file is a pickle of (SPY bars, {symbol: {d, c, v, src, strict}}) read from the stock pages' own answers."""
import sys, json, glob, csv, pickle, collections
from rule import Line, read, near_high

bars, DAY, RECORDS, CSVS = sys.argv[1:5]; bad = sys.argv[5] if len(sys.argv) > 5 else None
bench, B = pickle.load(open(bars, "rb"))
bench = [x for x in bench if x["day"] <= DAY]
spy = Line([x["day"] for x in bench], [x["close"] for x in bench])
said = {}
for f in RECORDS.split(","):
    for l in open(f):
        r = json.loads(l)
        if r["kind"] in ("signals1-day", "screener2-wide-day") and r["slot"][:10] == DAY:
            d = r["detail"]; d = json.loads(d) if isinstance(d, str) else d
            for x in d["rows"]: said[x[0].replace(".", "-")] = x[1]
S = {r["symbol"].replace(".", "-"): r for f in glob.glob(CSVS + "/every-*.csv") for r in csv.DictReader(open(f)) if r["close_day"] == DAY}
k = len(spy.c) - 1; line = spy.avg(k, 200); up = spy.c[k] > line
print(f"SPY {spy.c[k]} against its 200-session average {line:.4f}: {'above' if up else 'not above'}")
pairs, picks, live, first = collections.Counter(), set(), set(), collections.Counter()
for s, x in B.items():
    s = s.replace(".", "-"); n = sum(q <= DAY for q in x["d"])
    if not n or x["d"][n - 1] != DAY or s not in said: pairs["not compared"] += 1; continue
    L = Line(x["d"][:n], x["c"][:n]); t = n - 1
    r, strong = read(L, t, spy, back=90 if bad == "lookback" else 91)
    if bad == "sign" and r in ("buy", "sell"): r = "sell" if r == "buy" else "buy"
    pairs[said[s], r] += 1
    shown = next((a for a in x["strict"] if a[0] == DAY), None)
    if shown and shown[1]: live.add(s)
    v = float(S[s]["dollars_a_day"] or 0) if s in S else 0
    checks = {-11: up, -12: strong, -13: L.c[t] >= 5, -15: v >= 20e6, -20: bool(near_high(L, t))}
    if r == "buy":
        miss = next((c for c, ok in checks.items() if not ok), None)
        if miss is None: picks.add(s)
        code = next(iter((shown[2] if shown else {}).values()), None)
        first["same first reason" if miss == code else f"site {code}, here {miss}"] += 1
print("recorded reading against this one:", dict(pairs))
print("BUYs shown", len(live), "worked out", len(picks), "both", len(live & picks), "| shown only", sorted(live - picks), "| here only", sorted(picks - live))
print("first condition missed:", dict(first))
