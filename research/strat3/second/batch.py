#!/usr/bin/env python3
"""Three questions on currencies: the decisions and lines only, program two.

Written from the rules pages (batch-rules.md and line-rules.md) alone. Standard library only.
No gain of any call or rule is worked out here: only what is decided, when, for how long, its cost,
and the lines the calls are made on.

  python3 -I batch.py batch <data folder>

Readings taken where the page leaves something open are marked "Reading:" below.
"""
import csv
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import line as L  # noqa: E402  (the first part of program two, beside this file)

VIX = "xasset-cboe-VIX.csv"
CFTC = "strat3/cftc-tff-currencies-2026-12-30.json"
CODE = {"099741": "EUR", "097741": "JPY", "096742": "GBP", "092741": "CHF", "090741": "CAD",
        "232741": "AUD", "112741": "NZD"}
FIRST_CALL, LAST_CALL = "1999-02", "2026-09"
SECOND_FROM = "2007-01"
BASE = "1999-01"             # the month whose last published day is 100
BROKER = 0.005               # a year
CHANGE = 0.00025             # carry, for each unit of weight changed
ROUND_TRIP = 0.0005
BULK = datetime(2022, 9, 14, tzinfo=timezone.utc)
WINDOW = 156


class World:
    def __init__(self, folder):
        self.lines = L.Lines(folder)
        self.days = self.lines.days
        self.policy = self.lines.policy
        last = {d[:7]: i for i, d in enumerate(self.days)}
        del last[self.days[-1][:7]]  # its month has no later month's day behind it
        self.ends = last
        self.months = sorted(last)
        self.calls = [m for m in self.months if FIRST_CALL <= m <= LAST_CALL]
        self.sets = self._sets()

    def hold(self, month):
        return self.ends[L.next_month(month)] - self.ends[month]

    def _sets(self):
        """[(first place whose gain has these weights, weights by currency)], oldest first."""
        out = []
        for month in self.months:
            # sorted() keeps the order of equals, so on equal rates the earlier one counts higher.
            ranked = sorted(L.SEVEN, key=lambda c: -self.policy[c][month])
            weight = {c: 0.0 for c in L.SEVEN}
            for c in ranked[:3]:
                weight[c] = 1 / 3
            for c in ranked[-3:]:
                weight[c] = -1 / 3
            out.append((self.ends[month] + 2, weight))
        return out

    def level(self, name, start, places, gains):
        """[[place, level]]: 100 at start, then each place in turn with its seven gains."""
        out, value, before = [[start, 100.0]], 100.0, start
        old, k = {c: 0.0 for c in L.SEVEN}, -1
        for p in places:
            g = gains[p]
            broker = BROKER * L.days_between(self.days[before], self.days[p]) / 365
            if name == "others":
                gain = L.mean([g[c] for c in L.SEVEN]) - broker
            elif name == "dollar":
                gain = -L.mean([g[c] for c in L.SEVEN]) - broker
            elif name == "carry":
                # Reading: a gain has the set in force on its own last day; where days are
                # skipped, the change paid for is from the last set used to this one.
                while k + 1 < len(self.sets) and self.sets[k + 1][0] <= p:
                    k += 1
                new = self.sets[k][1]
                gain = sum(new[c] * g[c] for c in L.SEVEN) - broker
                gain -= CHANGE * sum(abs(new[c] - old[c]) for c in L.SEVEN)
                old = new
            else:
                gain = (g[name[:3]] if name[3] == "+" else -g[name[:3]]) - broker
            value *= 1 + gain
            out.append([p, value])
            before = p
        return out


class FedPrices:
    def __init__(self, world):
        self.world = world
        gain = world.lines.gain
        self.gains = {p: {c: gain[c][p] for c in L.SEVEN}
                      for p in range(world.ends[BASE] + 1, len(world.days))}

    def level(self, name):
        start = self.world.ends[BASE] + (1 if name == "carry" else 0)
        return self.world.level(name, start, range(start + 1, len(self.world.days)), self.gains)


class YahooPrices:
    def __init__(self, world, folder):
        self.world = world
        pairs = {c: L.read_pair(folder, c) for c in L.SEVEN}
        fed = world.lines.price
        # Reading: within 5% is |Yahoo / Fed - 1| at most 0.05, both in dollars for one unit.
        self.counts = [p for p, d in enumerate(world.days)
                       if all(d in pairs[c] and abs(pairs[c][d] / fed[c][p] - 1) <= 0.05
                              for c in L.SEVEN)]
        # Reading: "the first such day" is the first published day that counts at all. Yahoo's
        # files begin in December 2006, so the lines begin there and not in January 2007.
        self.gains = {}
        for a, b in zip(self.counts, self.counts[1:]):
            s, t = world.days[a], world.days[b]
            self.gains[b] = {c: world.lines.one_gain(c, pairs[c][t] / pairs[c][s], s, t)
                             for c in L.SEVEN}

    def level(self, name):
        return self.world.level(name, self.counts[0], self.counts[1:], self.gains)


# ---------------------------------------------------------------- the questions

def dollar_or_others(world):
    out = []
    for m in world.calls:
        average = L.mean([world.policy[c][m] for c in L.SEVEN])
        out.append((m, "dollar" if world.policy["USD"][m] > average + 1e-9 else "others"))
    return out


def calm_carry(world, folder):
    closes = {}
    with open(os.path.join(folder, VIX), newline="") as f:
        for row in csv.DictReader(f):
            m, d, y = row["DATE"].split("/")
            day = "%s-%s-%s" % (y, m.zfill(2), d.zfill(2))
            if day <= L.LAST_DAY and row["CLOSE"].strip():
                closes.setdefault(day[:7], []).append((day, float(row["CLOSE"])))
    whole = {m: L.mean([v for _, v in rows]) for m, rows in closes.items()}
    out = []
    for m in world.calls:
        day = world.days[world.ends[m]]
        now = L.mean([v for d, v in closes[m] if d <= day])
        if now < L.mean([v for k, v in sorted(whole.items()) if "1990-01" <= k < m]):
            out.append((m, "carry"))
    return out


def moment(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def known_from(row, day):
    stamp = max(moment(row[":created_at"]), moment(row[":updated_at"]))
    if stamp > BULK:
        return stamp
    if "2013-10-01" <= day <= "2013-10-29":
        return datetime(2013, 11, 9, tzinfo=timezone.utc)
    if "2018-12-24" <= day <= "2019-03-05":
        return datetime(2019, 3, 9, tzinfo=timezone.utc)
    return datetime.fromisoformat(day).replace(tzinfo=timezone.utc) + timedelta(days=7)


def crowds(world, folder):
    """The calls, and the months at whose end any currency could be judged."""
    weeks = {c: [] for c in L.SEVEN}
    with open(os.path.join(folder, CFTC)) as f:
        for row in json.load(f):
            day = row["report_date_as_yyyy_mm_dd"][:10]
            texts = [row.get(k) for k in ("lev_money_positions_long", "lev_money_positions_short",
                                          "open_interest_all")]
            # Reading: a week without one of the three figures, or with no open interest, is no week.
            if any(t in (None, "") for t in texts) or float(texts[2]) == 0:
                continue
            owned, owed, interest = map(float, texts)
            weeks[CODE[row["cftc_contract_market_code"]]].append(
                (day, known_from(row, day), (owned - owed) / interest))
    for c in weeks:
        weeks[c].sort(key=lambda w: w[0])
    out, judged = [], []
    for m in world.calls:
        day = world.days[world.ends[m]]
        now = datetime.fromisoformat(day + "T22:00:00+00:00")
        could = False
        for c in L.SEVEN:
            known = [w for w in weeks[c] if w[1] <= now]
            if len(known) < WINDOW + 1:
                continue
            newest = known[-1]
            if (date.fromisoformat(day) - date.fromisoformat(newest[0])).days > 21:
                continue
            could = True
            below = sum(w[2] < newest[2] for w in known[-WINDOW - 1:-1])
            if 10 * below >= 9 * WINDOW:
                out.append((m, c + "-"))
            elif 10 * below <= WINDOW:
                out.append((m, c + "+"))
        if could:
            judged.append(m)
    return out, judged


# ---------------------------------------------------------------- putting it together

def cost(world, calls):
    """Reading: neighbouring month ends are months next to each other in the calendar."""
    made = set(calls)
    trips = sum((L.month_before(m), name) not in made for m, name in calls)
    return ROUND_TRIP * trips / len(calls)


def section(world, prices, calls, judged):
    out = {"decisions": [[world.ends[m], name, world.hold(m)] for m, name in calls],
           "cost": cost(world, calls)}
    if judged is not None:
        out["span"] = [world.ends[judged[0]], world.ends[judged[-1]]]
    out["level"] = {name: prices.level(name) for name in sorted({n for _, n in calls})}
    return out


def batch(folder):
    world = World(folder)
    third, judged = crowds(world, folder)
    questions = {"Q1": (dollar_or_others(world), None), "Q2": (calm_carry(world, folder), world.calls),
                 "Q3": (third, judged)}
    fed, yahoo = FedPrices(world), YahooPrices(world, folder)
    out = {"fed": {}, "yahoo": {}}
    for q, (calls, span) in questions.items():
        out["fed"][q] = section(world, fed, calls, span)
        # Reading: the second section keeps every call of a month end from 2007-01 on, with its
        # place and hold, also where that published day does not count there.
        out["yahoo"][q] = section(world, yahoo, [c for c in calls if c[0] >= SECOND_FROM],
                                  None if span is None else [m for m in span if m >= SECOND_FROM])
    return out


def main():
    if len(sys.argv) != 3 or sys.argv[1] != "batch":
        sys.exit("usage: python3 -I batch.py batch <data folder>")
    json.dump(batch(sys.argv[2]), sys.stdout, allow_nan=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
