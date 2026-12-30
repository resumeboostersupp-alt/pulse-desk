#!/usr/bin/env python3
"""Four questions on Treasury bonds: the decisions only, program two.

Written from the rules pages (batch-rules.md and line-rules.md) alone. Standard library only.
No result of any rule is worked out here: only what is decided, when, for how long, and its cost.

  python3 -I batch.py batch <data folder>

Readings taken where the page leaves something open are marked "Reading:" below.
"""
import json
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import line as L  # noqa: E402  (the first part of program two, beside this file)

ROUND_TRIP = 0.001
LAST_CALL = "2026-10"     # the last month end on which a call is made
LAST_MONTH_END = "2026-11"  # December 2026 has none
WINDOW = 252              # daily gains behind an amount
BORROW = 0.005            # a year, on the money borrowed, over the bill rate
FUND_FILES = {
    "SHY": "entry-oc-yahoo-SHY.json", "VFITX": "xasset-yahoo-VFITX.json",
    "IEF": "xasset-yahoo-IEF.json", "TLT": "xasset-yahoo-TLT.json",
    "VUSTX": "xasset-yahoo-VUSTX.json",
}


class World:
    def __init__(self, folder):
        self.lines = L.Lines(folder)
        self.days = self.lines.days
        self.rates = L.read_chart(folder, L.IRX, adjusted=False)
        self.ends = {}  # month -> place of its last published day
        for i, d in enumerate(self.days):
            if d[:7] <= LAST_MONTH_END:
                self.ends[d[:7]] = i
        self.months = sorted(self.ends)
        cash = self.lines.cash
        self.cash_gain = [None] + [b / a - 1 for a, b in zip(cash, cash[1:])]
        # A fund's rows are those on published days, by place.
        self.funds = {}
        for name, file in FUND_FILES.items():
            self.funds[name] = {self.lines.place[d]: v for d, v in L.read_chart(folder, file)
                                if d in self.lines.place}

    def hold(self, month):
        """From this month end to the next, in places."""
        return self.ends[self.months[self.months.index(month) + 1]] - self.ends[month]

    def calls(self):
        """The months at whose end a month-end question may make a call."""
        return [m for m in self.months if m <= LAST_CALL]

    def fund_gains(self, name):
        rows = self.funds[name]
        return [rows[i] / rows[i - 1] - 1 if i in rows and i - 1 in rows else None
                for i in range(len(self.days))]

    def begun(self, names, place):
        return all(min(self.funds[n]) <= place for n in names)


def cost_of(trips, calls):
    return ROUND_TRIP * trips / calls if calls else None


def runs(world, picks):
    """Unbroken runs of the same choice over neighbouring months; picks = [(month, name)]."""
    count, before = 0, None
    for month, name in picks:
        spot = world.months.index(month)
        if before != (spot - 1, name):
            count += 1
        before = (spot, name)
    return count


def month_section(world, picks):
    """Decisions and cost of a question that owns one name from month end to month end."""
    return {"decisions": [[world.ends[m], name, world.hold(m)] for m, name in picks],
            "cost": cost_of(runs(world, picks), len(picks))}


# ---------------------------------------------------------------- Q1

def steep_curve(world):
    """[(month, "10")] for the months in which the 10-year is owned."""
    slopes, picks, k, r = [], [], 0, None
    for month in world.calls():
        day = world.days[world.ends[month]]
        while k < len(world.rates) and world.rates[k][0] <= day:
            r = world.rates[k][1] / 100
            k += 1
        slope = world.lines.h15[day][10] - 100 * 365 * r / (360 - 91 * r)
        if len(slopes) >= 120 and slope > L.mean(slopes):
            picks.append((month, "10"))
        slopes.append(slope)
    return picks


# ---------------------------------------------------------------- Q2

def best_length(world):
    picks = []
    for month in world.calls():
        today = world.lines.h15[world.days[world.ends[month]]]
        long = 20 if 20 in today else 30
        if not all(n in today for n in (2, 5, 10, long)):
            continue
        best = None
        for name, n in (("2", 2), ("5", 5), ("10", 10), ("long", long)):
            g = L.one_gain(n, today, today, 365.25 / 12)
            if best is None or g > best[0] + 1e-9:  # a tie stays with the shorter (both programs, after a flat curve in 1989 split them)
                best = (g, name)
        picks.append((month, best[1]))
    return picks


# ---------------------------------------------------------------- Q3

def spread(xs):
    m = L.mean(xs)
    return math.sqrt(math.fsum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def more_of_the_short(world, short, ten, funds=()):
    """Decisions, amounts, cost and the level of the made-up name, from two lists of gains.

    Reading: "behind it" includes the gain of the month end itself, known by then. Each of the
    two takes its own last 252 gains.
    """
    over = {}
    for key, gains in (("short", short), ("ten", ten)):
        over[key] = [(i, g - world.cash_gain[i]) for i, g in enumerate(gains) if g is not None]
    decisions, amounts = [], []
    for month in world.calls():
        a = world.ends[month]
        last = {key: [x for i, x in xs if i <= a][-WINDOW:] for key, xs in over.items()}
        if min(len(x) for x in last.values()) < WINDOW or not world.begun(funds, a):
            continue
        decisions.append([a, "short", world.hold(month)])
        amounts.append(spread(last["ten"]) / spread(last["short"]))
    trips = 1 + math.fsum(abs(k - j) / 2 for j, k in zip(amounts, amounts[1:]))

    # 100 on the day after the first decision. An amount decided on day a rules the gains of
    # days a+2 to (next month end)+1: bought at the close of a+1, held to the next buying day.
    # Reading: on a day on which the short bond has no gain, the made-up name has none either:
    # no row that day, and the level goes on from where it was at the next gain.
    value = 100.0
    level = [[decisions[0][0] + 1, value]]
    for (a, _, hold), k in zip(decisions, amounts):
        for t in range(a + 2, a + hold + 2):
            if short[t] is None:
                continue
            c = world.cash_gain[t]
            d = L.days_between(world.days[t - 1], world.days[t])
            value *= 1 + c + k * (short[t] - c) - (k - 1) * BORROW * d / 365
            level.append([t, value])
    return {"decisions": decisions, "cost": cost_of(trips, len(decisions)),
            "amounts": amounts, "level": level}


# ---------------------------------------------------------------- Q4

def last_four_days(world, first, last, funds=()):
    decisions = []
    for month in world.months:
        a = world.ends[month] - 5
        if first <= month <= last and a >= 0 and world.begun(funds, a):
            decisions.append([a, "long", 4])
    return {"decisions": decisions, "cost": cost_of(len(decisions), len(decisions))}


# ---------------------------------------------------------------- all of it

def batch(folder):
    world = World(folder)
    gain = world.lines.gain
    q1, q2 = steep_curve(world), best_length(world)

    def on_funds(picks, funds, first):
        return month_section(world, [(m, n) for m, n in picks
                                     if m >= first and world.begun(funds, world.ends[m])])

    return {
        "line": {
            "Q1": month_section(world, q1),
            "Q2": month_section(world, q2),
            "Q3": more_of_the_short(world, gain[2], gain[10]),
            "Q4": last_four_days(world, "1962-02", "2002-06"),
        },
        "funds": {
            "Q1": on_funds(q1, ("IEF",), "2002-08"),
            "Q2": on_funds(q2, ("SHY", "VFITX", "IEF", "TLT"), "2007-01"),
            "Q3": more_of_the_short(world, world.fund_gains("SHY"), world.fund_gains("IEF"),
                                    ("SHY", "IEF")),
            "Q4": last_four_days(world, "1986-06", "2002-06", ("VUSTX",)),
        },
    }


def main():
    if len(sys.argv) != 3 or sys.argv[1] != "batch":
        sys.exit("usage: python3 -I batch.py batch <data folder>")
    json.dump(batch(sys.argv[2]), sys.stdout, allow_nan=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
