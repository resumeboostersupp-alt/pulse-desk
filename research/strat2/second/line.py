#!/usr/bin/env python3
"""What a bond of fixed length earned, worked out from published yields: program two.

Written from the rules page (line-rules.md) alone. Standard library only.

  python3 -I line.py lines <data folder>   every line's gain on every published day, and cash
  python3 -I line.py check <data folder>   every figure of the check

Readings taken where the page leaves something open are marked "Reading:" below.
"""
import csv
import json
import math
import os
import sys
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

LAST_DAY = "2026-12-01"
H15 = "strat2/h15-tcm-2026-12-30.csv"
TREASURY = ["mortgage-treasury/par-yield-curve-rates-%s.csv" % y
            for y in ("1990-2023", "2024", "2025", "2026")]
IRX = "history-us-yahoo-IRX-from1927.json"
GOYAL = "history-pred-goyal-welch-2024-monthly.csv"

# Columns of the H.15 file by length in years (column 0 is the date; 1 to 3 are months).
COLUMN = {1: 4, 2: 5, 3: 6, 5: 7, 7: 8, 10: 9, 20: 10, 30: 11}
LENGTHS = (2, 5, 7, 10, 20, 30)
SHORTER = {2: (1,), 5: (3,), 7: (5,), 10: (7, 5), 20: (10,), 30: (20, 10)}
NO_30 = ("2002-02-19", "2006-02-08")  # 30-year taken as not published, both ends included


# ---------------------------------------------------------------- reading files

def number(text):
    """A published figure, or None for an empty cell, ND or N/A."""
    text = text.strip()
    if text in ("", "ND", "N/A"):
        return None
    return float(text)


def read_h15(folder):
    """{day: {length: percent}} for all rows up to the last day."""
    out = {}
    with open(os.path.join(folder, H15), newline="") as f:
        for i, row in enumerate(csv.reader(f)):
            if i < 6 or not row or row[0] > LAST_DAY:
                continue
            day = row[0]
            found = {}
            for n, c in COLUMN.items():
                y = number(row[c]) if c < len(row) else None
                if n == 30 and NO_30[0] <= day <= NO_30[1]:
                    y = None
                if y is not None:
                    found[n] = y
            out[day] = found
    return out


def read_treasury(folder):
    out = {}
    for name in TREASURY:
        with open(os.path.join(folder, name), newline="") as f:
            rows = csv.reader(f)
            head = [h.strip().lower() for h in next(rows)]
            where = {n: head.index("%d yr" % n) for n in LENGTHS}
            for row in rows:
                if not row:
                    continue
                m, d, y = row[0].split("/")
                day = "%s-%s-%s" % (y, m.zfill(2), d.zfill(2))
                if day > LAST_DAY:
                    continue
                out[day] = {}
                for n, c in where.items():
                    v = number(row[c]) if c < len(row) else None
                    if v is not None:
                        out[day][n] = v
    return out


def read_chart(folder, name, adjusted=True):
    """[(day by the exchange's own time zone, close)], oldest first, to the last day."""
    with open(os.path.join(folder, name)) as f:
        j = json.load(f)
    if isinstance(j, list):
        return sorted((d, v) for d, v in j if v is not None and d <= LAST_DAY)
    r = j["chart"]["result"][0] if "chart" in j else j
    zone = ZoneInfo(r["meta"]["exchangeTimezoneName"])
    if adjusted:
        closes = r["indicators"]["adjclose"][0]["adjclose"]
    else:
        closes = r["indicators"]["quote"][0]["close"]
    by_day = {}
    for t, v in zip(r["timestamp"], closes):
        day = datetime.fromtimestamp(t, timezone.utc).astimezone(zone).date().isoformat()
        if v is not None and day <= LAST_DAY:
            by_day[day] = v
    return sorted(by_day.items())


def read_goyal(folder):
    out = {}
    with open(os.path.join(folder, GOYAL), newline="") as f:
        for row in csv.DictReader(f):
            if row["ltr"].strip() not in ("", "NaN"):
                out[row["yyyymm"][:4] + "-" + row["yyyymm"][4:]] = float(row["ltr"])
    return out


# ---------------------------------------------------------------- the lines

def days_between(a, b):
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def one_gain(n, before, after, d):
    """P - 1 for a bond of n years bought at par on one published day, priced on the next."""
    if n not in before or n not in after:
        return None
    y = before[n] / 100
    z = after[n] / 100
    for m in SHORTER[n]:
        if m in after:
            z -= (z - after[m] / 100) * (d / 365.25) / (n - m)
            break
    # Reading: with no shorter length published that day, z stays the yield of n itself.
    v = 1 / (1 + z / 2)
    coupons = math.fsum(v ** k for k in range(1, 2 * n + 1))
    price = (1 + z / 2) ** (2 * d / 365.25) * ((y / 2) * coupons + v ** (2 * n))
    return price - 1


class Lines:
    def __init__(self, folder):
        self.h15 = read_h15(folder)
        self.days = sorted(d for d, y in self.h15.items() if 10 in y)
        self.place = {d: i for i, d in enumerate(self.days)}
        self.gain = {n: [None] for n in LENGTHS}
        self.gain["long"] = [None]
        for s, t in zip(self.days, self.days[1:]):
            d = days_between(s, t)
            for n in LENGTHS:
                self.gain[n].append(one_gain(n, self.h15[s], self.h15[t], d))
            twenty, thirty = self.gain[20][-1], self.gain[30][-1]
            self.gain["long"].append(twenty if twenty is not None else thirty)
        self.cash = self._cash(read_chart(folder, IRX, adjusted=False))

    def _cash(self, rates):
        value, out, k, r = 100.0, [100.0], 0, None
        for s, t in zip(self.days, self.days[1:]):
            while k < len(rates) and rates[k][0] <= s:
                r = rates[k][1]
                k += 1
            value *= (1 - r / 100 * 91 / 360) ** (-days_between(s, t) / 91)
            out.append(value)
        return out

    def has(self, line, day):
        """Whether the line of this name has a value on this day."""
        if day not in self.place:
            return False
        if line == "cash":
            return True
        y = self.h15[day]
        if line == "long":
            return 20 in y or 30 in y
        return line in y

    def run(self, line, a, b):
        """The line's gain from day a to day b, or None where it does not run unbroken."""
        i, j = self.place[a], self.place[b]
        if line == "cash":
            return self.cash[j] / self.cash[i] - 1
        total = 1.0
        for g in self.gain[line][i + 1:j + 1]:
            if g is None:
                return None
            total *= 1 + g
        return total - 1


# What each fund is set against: the lines that must be there, and one that joins when it can.
AGAINST = {
    "SHY": ((2,), None), "VFITX": ((5,), None), "IEF": ((7, 10), None),
    "TLT": ((20,), 30), "VUSTX": (("long",), None), "BIL": (("cash",), None),
}


def mix(lines, against, a, b):
    """Mean of the gains from a to b of the lines a fund is set against."""
    must, may = against
    gains = [lines.run(n, a, b) for n in must]
    if any(g is None for g in gains):
        return None
    if may is not None:
        extra = lines.run(may, a, b) if lines.has(may, a) and lines.has(may, b) else None
        if extra is not None:
            gains.append(extra)
    return sum(gains) / len(gains)


# ---------------------------------------------------------------- months and pairs of days

def months(first, last):
    y, m = int(first[:4]), int(first[5:])
    while "%04d-%02d" % (y, m) <= last:
        yield "%04d-%02d" % (y, m)
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)


def month_before(month):
    y, m = int(month[:4]), int(month[5:])
    return "%04d-%02d" % ((y, m - 1) if m > 1 else (y - 1, 12))


def common_days(lines, against, chart):
    return [d for d, _ in chart if all(lines.has(n, d) for n in against[0])]


def last_of_month(days):
    return {d[:7]: d for d in days}  # days are in order, so the last one stays


def monthly(lines, against, chart, first, last):
    """[(month, fund's gain, line's gain)] on days both have, from a daily chart."""
    close = dict(chart)
    ends = last_of_month(common_days(lines, against, chart))
    out = []
    for month in months(first, last):
        a, b = ends.get(month_before(month)), ends.get(month)
        if a is None or b is None:
            continue
        g = mix(lines, against, a, b)
        if g is not None:
            out.append((month, close[b] / close[a] - 1, g))
    return out


def monthly_without_days(lines, against, gains, first, last):
    """The same where the other side gives a month's gain but no days.

    Reading: the line then runs between its own last days of the two months.
    """
    ends = last_of_month([d for d in lines.days if all(lines.has(n, d) for n in against[0])])
    out = []
    for month in months(first, last):
        a, b = ends.get(month_before(month)), ends.get(month)
        if month not in gains or a is None or b is None:
            continue
        g = mix(lines, against, a, b)
        if g is not None:
            out.append((month, gains[month], g))
    return out


def daily(lines, against, chart, first, last):
    """[(fund's gain, line's gain)] between neighbouring days both have.

    Reading: the pairs are those that make up the whole months first to last, so a pair
    belongs to the month of its later day.
    """
    close = dict(chart)
    days = common_days(lines, against, chart)
    out = []
    for a, b in zip(days, days[1:]):
        if first <= b[:7] <= last:
            g = mix(lines, against, a, b)
            if g is not None:
                out.append((close[b] / close[a] - 1, g))
    return out


# ---------------------------------------------------------------- figures

def mean(xs):
    return math.fsum(xs) / len(xs)


def moments(line, fund):
    ml, mf = mean(line), mean(fund)
    return (math.fsum((x - ml) ** 2 for x in line),
            math.fsum((y - mf) ** 2 for y in fund),
            math.fsum((x - ml) * (y - mf) for x, y in zip(line, fund)))


def corr(line, fund):
    if len(line) < 2:
        return None
    ll, ff, lf = moments(line, fund)
    return lf / math.sqrt(ll * ff)


def slope(line, fund):
    if len(line) < 2:
        return None
    ll, _, lf = moments(line, fund)
    return lf / ll


def gap(rows, fee):
    """Mean of (fund + fee/12 - line) x 12, in points a year; fee in points a year."""
    return mean([f - g for _, f, g in rows]) * 12 * 100 + fee


def split(rows):
    return [g for _, _, g in rows], [f for _, f, _ in rows]


def fund_figures(rows, fee):
    halves = [[r for r in rows if r[0] <= "2014-09"], [r for r in rows if r[0] >= "2014-10"]]
    return {
        "months": len(rows),
        "corr": corr(*split(rows)), "corrHalves": [corr(*split(h)) for h in halves],
        "slope": slope(*split(rows)), "slopeHalves": [slope(*split(h)) for h in halves],
        "gap": gap(rows, fee),
    }


def short_figures(rows, fee):
    return {"months": len(rows), "corr": corr(*split(rows)), "gap": gap(rows, fee)}


def daily_figures(pairs):
    fund = [f for f, _ in pairs]
    line = [g for _, g in pairs]
    return {"days": len(pairs), "same": corr(line, fund),
            "earlier": corr(line[:-1], fund[1:]), "later": corr(line[1:], fund[:-1])}


def check(folder):
    lines = Lines(folder)
    first, last = "2002-08", "2026-11"
    vfitx = read_chart(folder, "xasset-yahoo-VFITX.json")
    ief = read_chart(folder, "xasset-yahoo-IEF.json")
    tlt = read_chart(folder, "xasset-yahoo-TLT.json")
    vustx = read_chart(folder, "xasset-yahoo-VUSTX.json")
    bil = read_chart(folder, "below-line-swing-yahoo-BIL.json")

    # SHY: the monthly chart to 2006-12, the daily one after. Each gain stays inside one chart.
    bars = {d[:7]: v for d, v in read_chart(folder, "entry-spread-yahoo-SHY.json")}
    early = {m: bars[m] / bars[month_before(m)] - 1 for m in months(first, "2006-12")
             if m in bars and month_before(m) in bars}
    shy = (monthly_without_days(lines, AGAINST["SHY"], early, first, "2006-12")
           + monthly(lines, AGAINST["SHY"], read_chart(folder, "entry-oc-yahoo-SHY.json"),
                     "2007-01", last))

    cash = monthly(lines, AGAINST["BIL"], bil, "2007-07", last)
    old_vustx = short_figures(monthly(lines, AGAINST["VUSTX"], vustx, "1986-06", "2002-07"), 0.20)
    old_vustx.update(daily_figures(daily(lines, AGAINST["VUSTX"], vustx, "1986-06", "2002-07")))

    treasury = read_treasury(folder)
    yields = {}
    for n in LENGTHS:
        apart = [abs(treasury[d][n] - y[n]) for d, y in lines.h15.items()
                 if n in y and n in treasury.get(d, {})]
        yields[str(n)] = {"both": len(apart), "same": sum(x <= 0.011 for x in apart)}

    return {
        "funds": {
            "SHY": fund_figures(shy, 0.15),
            "VFITX": fund_figures(monthly(lines, AGAINST["VFITX"], vfitx, first, last), 0.20),
            "IEF": fund_figures(monthly(lines, AGAINST["IEF"], ief, first, last), 0.15),
            "TLT": fund_figures(monthly(lines, AGAINST["TLT"], tlt, first, last), 0.15),
        },
        "tltDaily": daily_figures(daily(lines, AGAINST["TLT"], tlt, first, last)),
        "cash": {"months": len(cash), "gap": gap(cash, 0.1354)},
        "before": {
            "vustx": old_vustx,
            "goyal": short_figures(monthly_without_days(
                lines, AGAINST["VUSTX"], read_goyal(folder), "1962-02", "1986-05"), 0.0),
            "vfitx": short_figures(
                monthly(lines, AGAINST["VFITX"], vfitx, "1991-11", "2002-07"), 0.20),
        },
        "yields": yields,
    }


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ("lines", "check"):
        sys.exit("usage: python3 -I line.py lines|check <data folder>")
    if sys.argv[1] == "lines":
        lines = Lines(sys.argv[2])
        out = {"days": lines.days, "gain": {str(k): v for k, v in lines.gain.items()},
               "cash": lines.cash}
    else:
        out = check(sys.argv[2])
    json.dump(out, sys.stdout, allow_nan=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
