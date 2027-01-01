"""card44: the second program for the made-up $100 and for luck. Written from the rules in words, in whole cents and exact fractions;
it shares no line with src/lib/card44/record.ts or luck.ts.
    python3 research/card44/second.py      reads cases.json, writes second.json
Rules: order of the end. A tie, a game called off and no answer are left out and counted. Only bought shares count, at their part of the
cost, rounded up to the cent; none bought is left out. The day the money no longer covered a card is named, and the count goes on."""
import json, os
from fractions import Fraction as F
from math import comb

here = os.path.dirname(os.path.abspath(__file__))
frac = lambda x: F(str(x))
up = lambda c: -((-c.numerator) // c.denominator)
four = lambda x: None if x is None else round(float(x), 4)

def book(cards):
    left = {"tie": 0, "off": 0, "none": 0, "notBought": 0}
    rows = []
    for c in sorted(cards, key=lambda c: (c["endsAt"], c["key"])):
        bought = min(c["shares"], c.get("filled", c["shares"]))
        if c["end"] in ("tie", "off", "none"): left[c["end"]] += 1
        elif bought < 1: left["notBought"] += 1
        else: rows.append((c["day"], c["end"] == "won", bought, up(frac(c["cost"]) * 100 * bought / c["shares"]), frac(c["cost1"])))
    balance = [10000]  # cents, before the first and after each card
    for _, won, bought, cost, _ in rows: balance.append(balance[-1] - cost + (100 * bought if won else 0))
    falls = [max(balance[: i + 1]) - b for i, b in enumerate(balance)]
    short = [r[0] for r, b in zip(rows, balance) if r[3] > b]
    by_day = {}
    for r, b in zip(rows, balance[1:]): by_day[r[0]] = b
    marks = "".join("w" if r[1] else "l" for r in rows)
    n = len(rows)
    return {
        "counted": n, "left": left, "start": 100, "end": four(F(balance[-1], 100)) if n else None, "worstFall": four(F(max(falls), 100)),
        "goneOn": short[0] if short else None, "points": [[d, four(F(b, 100))] for d, b in by_day.items()],
        "oneDollar": four(sum((F(1) / r[4] if r[1] else F(0)) - 1 for r in rows)) if n else None,
        "came": four(F(marks.count("w"), n)) if n else None, "needed": four(sum(r[4] for r in rows) / n) if n else None,
        "longestLosingRun": max(len(x) for x in marks.split("w")),
    }

def near(cards, close):
    return {k: sum(1 for c in cards if c["end"] == k and c.get("by", close + 1) <= close) for k in ("lost", "won")}

def behind(n, p, cost):
    return float(sum(comb(n, w) * p**w * (1 - p) ** (n - w) for w in range(n + 1) if w / cost < n))

cases = json.load(open(os.path.join(here, "cases.json")))
out = {"sums": {k: book(v) for k, v in cases.items()}, "near": {k: near(v, 1) for k, v in cases.items()},
       "luck": [{"n": n, "behind": round(behind(n, F(53, 337), F(11, 100)), 9)} for n in (1, 5, 20, 50, 100)]}
json.dump(out, open(os.path.join(here, "second.json"), "w"))
for k, v in out["sums"].items(): print(k, {a: b for a, b in v.items() if a != "points"})
print(out["luck"])
