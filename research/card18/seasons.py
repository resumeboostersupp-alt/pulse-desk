#!/usr/bin/env python3
"""card18, the second program (register 2026-12-31-card18-practice-size-seasons). Written from the entry alone, with its own random
numbers and its own sum of the amount in whole cents. Made-up seasons only.
  python3 research/card18/seasons.py deck
  python3 research/card18/seasons.py <world> <apart|together> <seasons> [seed]
"""
import json, math, os, random, sys
HERE = os.path.dirname(os.path.abspath(__file__))
SHARE = {"right": 1.0, "half": .5, "quarter": .25, "nothing": 0.0, "worse": 0.0}
RULES = {"now": None, "one-10": (500, 1000), "two-10": (200, 1000), "three-10": (100, 1000)}
KINDS = {"hockey": [(.75, 21, 80), (.75, 3, 80)], "coins": [(.7, 21, 80), (.3, 3, 19)], "weather": [(1.4, 3, 19)], "nba": [(3.0, 21, 80)], "lines": [(.12, 21, 80)]}

def up(x):
    """Round up to a whole cent, forgiving the machine's last digits."""
    return math.ceil(round(x, 6))

def bill(c, n):
    """Cents to pay for n shares at c cents: the shares and Kalshi's fee, 7% of n p (1 - p), rounded up to a cent."""
    return n * c + up(7 * n * c * (100 - c) / 10000)

def most_shares(c, cents):
    """The most shares whose bill is within `cents`."""
    n = int(cents // c) if cents > 0 else 0
    while n and bill(c, n) > cents + 1e-7:
        n -= 1
    return n

UNIT = {c: (c + up(7 * 100 * c * (100 - c) / 10000) / 100) / 100 for c in range(1, 100)}  # one share's cost with its fee in an order of 100

def amount(c, near, event_left, day_left):
    """Shares by the rule: a quarter of Kelly from the near end, 5% a bet or 1% at 20 cents or less, and what is left. Limits in cents."""
    k = UNIT[c]
    win, lose = (1 - k) / k, 1 - near
    kelly = near - lose / win
    if kelly <= 0:
        return 0
    return most_shares(c, min(10000 * kelly / 4, 100 if c <= 20 else 500, event_left, day_left))

def below(p, z):
    return .5 * math.erfc(-z / math.sqrt(2)) < p

def count(R, m):
    n, t = 0, R.expovariate(1)
    while t < m:
        n += 1
        t += R.expovariate(1)
    return n

def day(R, world, together):
    cards, event = [], 0
    for kind, parts in KINDS.items():
        shared = .5 if together or kind == "coins" else .05
        luck, group = R.gauss(0, 1) * math.sqrt(shared), 3 if together and kind in ("hockey", "nba") else 1
        for rate, lo, hi in parts:
            for _ in range(count(R, rate / group)):
                c = R.randint(lo, hi)
                near = min(.97, UNIT[c] + .02 + R.expovariate(1 / .03))
                ours, mid = min(.98, near + (.07 if kind == "weather" else .08)), c / 100 - (.01 if c <= 20 else .015)
                true = max(.005, mid + SHARE[world] * (ours - mid) - (.02 if world == "worse" else 0))
                won = below(true, luck + math.sqrt(1 - shared) * R.gauss(0, 1))
                event += 1
                cards += [(R.random(), kind, c, near, won, event) for _ in range(group)]
    cards.sort()
    return cards

def play(world, how, seasons, seed):
    R, pots = random.Random("card18|%s|%s|%s" % (world, how, seed)), list(KINDS) + ["all"]
    total = {r: {p: {"end": [], "half": 0, "run": [], "most": 0, "over": 0, "paid": 0} for p in pots} for r in RULES}
    for _ in range(seasons):
        st = {(r, p): [10000, False, 0, 0, 0] for r in RULES for p in pots}  # money, halved, run, longest run, spent this week
        for d in range(182):
            spent, back, by_kind, by_event = {k: 0 for k in st}, {k: 0 for k in st}, {}, {}
            if d % 7 == 0:
                for x in st.values():
                    x[4] = 0
            for _, kind, c, near, won, ev in day(R, world, how == "together"):
                n = amount(c, near, 500 - by_event.get(ev, 0), (500 if kind == "coins" else 1500) - by_kind.get(kind, 0))
                if not n:
                    continue
                cost = bill(c, n)
                by_event[ev], by_kind[kind] = by_event.get(ev, 0) + cost, by_kind.get(kind, 0) + cost
                for r, lim in RULES.items():
                    for p in (kind, "all"):
                        k, m, b = (r, p), n, cost
                        x = st[k]
                        if lim:
                            left = min(lim[0], 1500 - spent[k], lim[1] - x[4])
                            if cost > left:
                                m = most_shares(c, left)
                                if not m:
                                    continue
                                b = bill(c, m)
                        spent[k] += b
                        x[4] += b
                        if x[0] < b:
                            continue
                        x[0] -= b
                        total[r][p]["paid"] += b / 100
                        if won:
                            back[k] += 100 * m
                            x[2] = 0
                        else:
                            x[2] += 1
                            x[3] = max(x[3], x[2])
            for k, x in st.items():
                t = total[k[0]][k[1]]
                x[0] += back[k]
                x[1] = x[1] or x[0] <= 5000
                t["most"] = max(t["most"], spent[k] / 100)
                t["over"] += spent[k] > 1500
        for k, x in st.items():
            t = total[k[0]][k[1]]
            t["end"].append(x[0] / 100)
            t["run"].append(x[3])
            t["half"] += x[1]
    with open(os.path.join(HERE, "parts", "py-%s-%s-1-3-%s.json" % (world, how, seed)), "w") as f:
        json.dump({"world": world, "how": how, "seasons": seasons, "total": total}, f)
    print(world, how, seasons, "done")

if sys.argv[1] == "deck":
    bad = 0
    for price, near, event, left, shares, cost in json.load(open(os.path.join(HERE, "deck.json"))):
        c = round(price * 100)
        n = amount(c, near, round(event * 100), round(left * 100))
        if n != shares or (bill(c, n) if n else 0) != round(cost * 100):
            bad += 1
            if bad < 6:
                print(price, near, event, left, "site", shares, cost, "here", n, bill(c, n) / 100)
    print("differ:", bad)
    sys.exit(bad > 0)
play(sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4] if len(sys.argv) > 4 else "1")
