#!/usr/bin/env python3
"""What holding a currency earned, interest included: program two.

Written from the rules page (line-rules.md) alone. Standard library only.

  python3 -I line.py lines <data folder>   every currency's gain on every published day
  python3 -I line.py check <data folder>   every figure of the check

Readings taken where the page leaves something open are marked "Reading:" below.
"""
import csv
import json
import math
import os
import sys
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

FIRST_DAY = "1999-01-04"
LAST_DAY = "2026-12-01"
FIRST_GAIN = "1999-02"
PRICES = "history-world-github-exchange-rates-daily.csv"
POLICY = "models4/bis-cbpol-M.csv"
IRX = "history-us-yahoo-IRX-from1927.json"
UUP = "xasset-yahoo-UUP.json"
INDEX = "xasset-yahoo-DX-Y_NYB.json"
JST = "history-world-jst-JSTdatasetR6.xlsx"

SEVEN = ("EUR", "JPY", "GBP", "CHF", "CAD", "AUD", "NZD")
EIGHT = SEVEN + ("SEK",)
COUNTRY = {"Euro": "EUR", "Japan": "JPY", "United Kingdom": "GBP", "Switzerland": "CHF",
           "Canada": "CAD", "Australia": "AUD", "New Zealand": "NZD", "Sweden": "SEK"}
AREA = {"US": "USD", "XM": "EUR", "JP": "JPY", "GB": "GBP", "CH": "CHF", "CA": "CAD",
        "AU": "AUD", "NZ": "NZD", "SE": "SEK"}
WEIGHT = {"EUR": 0.576, "JPY": 0.136, "GBP": 0.119, "CAD": 0.091, "SEK": 0.042, "CHF": 0.036}
# Yahoo's pairs: file, and whether it is units for one dollar.
PAIR = {"EUR": ("EURUSD=X", False), "JPY": ("JPY=X", True), "GBP": ("GBPUSD=X", False),
        "CHF": ("USDCHF=X", True), "CAD": ("USDCAD=X", True), "AUD": ("AUDUSD=X", False),
        "NZD": ("NZDUSD=X", False)}
JST_ISO = {"EUR": "DEU", "JPY": "JPN", "GBP": "GBR", "CHF": "CHE", "CAD": "CAN", "AUD": "AUS"}
FEE = 0.75  # points a year


# ---------------------------------------------------------------- months and days

def next_month(month):
    y, m = int(month[:4]), int(month[5:])
    return "%04d-%02d" % ((y, m + 1) if m < 12 else (y + 1, 1))


def month_before(month):
    y, m = int(month[:4]), int(month[5:])
    return "%04d-%02d" % ((y, m - 1) if m > 1 else (y - 1, 12))


def months(first, last):
    while first <= last:
        yield first
        first = next_month(first)


def days_between(a, b):
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


# ---------------------------------------------------------------- reading files

def read_prices(folder):
    """{currency: {day: units for one dollar}} from the first day on."""
    out = {c: {} for c in EIGHT}
    with open(os.path.join(folder, PRICES), newline="") as f:
        for row in csv.DictReader(f):
            c = COUNTRY.get(row["Country"])
            text = row["Exchange rate"].strip()
            if c and text and FIRST_DAY <= row["Date"] <= LAST_DAY:
                out[c][row["Date"]] = float(text)
    return out


def read_policy(folder):
    """{currency: {month: percent}}, a month without a figure taking the last one before it."""
    raw = {c: {} for c in AREA.values()}
    with open(os.path.join(folder, POLICY), newline="") as f:
        for row in csv.DictReader(f):
            c = AREA.get(row["REF_AREA"])
            text = row["OBS_VALUE"].strip()
            if c and row["FREQ"] == "M" and text not in ("", "NaN"):
                raw[c][row["TIME_PERIOD"]] = float(text)
    out = {}
    for c, given in raw.items():
        out[c], value = {}, None
        for month in months(min(given), LAST_DAY[:7]):
            value = given.get(month, value)
            out[c][month] = value
    return out


def read_chart(folder, name, adjusted):
    """{day by the exchange's own time zone: close}, in order, to the last day."""
    with open(os.path.join(folder, name)) as f:
        r = json.load(f)["chart"]["result"][0]
    zone = ZoneInfo(r["meta"]["exchangeTimezoneName"])
    if adjusted:
        closes = r["indicators"]["adjclose"][0]["adjclose"]
    else:
        closes = r["indicators"]["quote"][0]["close"]
    by_day = {}
    for t, v in zip(r["timestamp"], closes):
        day = datetime.fromtimestamp(t, timezone.utc).astimezone(zone).date().isoformat()
        # Reading: a row without a close is no row, so of a day held twice the last close stays.
        if v is not None and day <= LAST_DAY:
            by_day[day] = v
    return dict(sorted(by_day.items()))


def read_pair(folder, c):
    """{day: dollars for one unit} from Yahoo's closes."""
    symbol, per_dollar = PAIR[c]
    chart = read_chart(folder, "entry-oc-yahoo-%s.json" % symbol, adjusted=False)
    return {d: 1 / v if per_dollar else v for d, v in chart.items()}


def read_jst(folder):
    """{(iso, year): stir in percent} from the first sheet."""
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with zipfile.ZipFile(os.path.join(folder, JST)) as z:
        shared = ["".join(t.text or "" for t in si.iter(ns + "t"))
                  for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(ns + "si")]
        # The workbook's only sheet is sheet1.xml.
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    out, where = {}, None
    for row in sheet.iter(ns + "row"):
        cells = {}
        for c in row.iter(ns + "c"):
            v = c.find(ns + "v")
            if v is None or v.text is None:
                continue
            column = c.get("r").rstrip("0123456789")
            cells[column] = shared[int(v.text)] if c.get("t") == "s" else v.text
        if where is None:
            where = {name: column for column, name in cells.items()}
            continue
        iso, year, stir = (cells.get(where[k]) for k in ("iso", "year", "stir"))
        if iso and year and stir:
            out[iso, int(float(year))] = float(stir)
    return out


# ---------------------------------------------------------------- the line

class Lines:
    def __init__(self, folder):
        rates = read_prices(folder)
        self.days = sorted(set.intersection(*(set(r) for r in rates.values())))
        self.place = {d: i for i, d in enumerate(self.days)}
        self.price = {c: [1 / rates[c][d] for d in self.days] for c in EIGHT}
        self.policy = read_policy(folder)
        self.gain = {c: [None] for c in EIGHT}
        for i in range(1, len(self.days)):
            s, t = self.days[i - 1], self.days[i]
            for c in EIGHT:
                p = self.price[c]
                self.gain[c].append(self.one_gain(c, p[i] / p[i - 1], s, t)
                                    if t[:7] >= FIRST_GAIN else None)

    def one_gain(self, c, ratio, s, t):
        """The gain over dollars from day s to day t, the price having grown by ratio."""
        d = days_between(s, t)
        month = month_before(t[:7])
        return (ratio * (1 + self.policy[c][month] * d / 36500)
                / (1 + self.policy["USD"][month] * d / 36500) - 1)


class Basket:
    """Growth since the first published day of the basket's price, of the basket held, and of bills."""

    def __init__(self, folder, lines):
        self.days, self.place = lines.days, lines.place
        irx = list(read_chart(folder, IRX, adjusted=False).items())
        k, r = 0, None
        # held starts where the gains start: 1 until the last published day of January 1999.
        self.spot, self.held, self.bills = [1.0], [1.0], [1.0]
        for i in range(1, len(self.days)):
            s, t = self.days[i - 1], self.days[i]
            while k < len(irx) and irx[k][0] <= s:
                r = irx[k][1]
                k += 1
            spot = held = 1.0
            for c, w in WEIGHT.items():
                spot *= (lines.price[c][i] / lines.price[c][i - 1]) ** -w
                g = lines.gain[c][i]
                held *= (1 + g) ** -w if g is not None else 1.0
            self.spot.append(self.spot[-1] * spot)
            self.held.append(self.held[-1] * held)
            self.bills.append(self.bills[-1]
                              * (1 - r / 100 * 91 / 360) ** (-days_between(s, t) / 91))

    def growth(self, name, a, b):
        x = getattr(self, name)
        return x[self.place[b]] / x[self.place[a]]


# ---------------------------------------------------------------- figures

def mean(xs):
    return math.fsum(xs) / len(xs)


def moments(xs, ys):
    mx, my = mean(xs), mean(ys)
    return (math.fsum((x - mx) ** 2 for x in xs), math.fsum((y - my) ** 2 for y in ys),
            math.fsum((x - mx) * (y - my) for x, y in zip(xs, ys)))


def corr(ys, xs):
    xx, yy, xy = moments(xs, ys)
    return xy / math.sqrt(xx * yy)


def slope(ys, xs):
    """Least squares slope of the first on the second, with a constant."""
    xx, _, xy = moments(xs, ys)
    return xy / xx


def rms(xs):
    return math.sqrt(math.fsum(x * x for x in xs) / len(xs))


def month_pairs(days, first, last):
    """[(month, last common day of the month before, last common day of the month)]."""
    ends = {d[:7]: d for d in sorted(days)}
    return [(m, ends[month_before(m)], ends[m]) for m in months(first, last)
            if m in ends and month_before(m) in ends]


def split(rows):
    return [r[1] for r in rows], [r[2] for r in rows]


def gap(rows):
    return 1200 * mean([y - x for _, y, x in rows])


def fund_check(basket, uup):
    rows = []
    for m, a, b in month_pairs(set(uup) & set(basket.place), "2007-04", "2026-10"):
        line = basket.growth("held", a, b) * basket.growth("bills", a, b)
        rows.append((m, uup[b] / uup[a] - 1, line - 1))
    halves = [[r for r in rows if r[0] <= "2016-12"], [r for r in rows if r[0] > "2016-12"]]
    return {"months": len(rows),
            "corr": corr(*split(rows)), "corrHalves": [corr(*split(h)) for h in halves],
            "slope": slope(*split(rows)), "slopeHalves": [slope(*split(h)) for h in halves],
            "gap": gap(rows) + FEE}


def interest_check(basket, uup):
    ends = {d[:4]: d for d in sorted(set(uup) & set(basket.place))}
    fund, policy = [], []
    for year in range(2008, 2026):
        a, b = ends[str(year - 1)], ends[str(year)]
        spot = math.log(basket.growth("spot", a, b))
        # Reading: the fee is 0.0075 for every year, whatever the days between the year ends.
        fund.append(math.log(uup[b] / uup[a]) + FEE / 100 - spot
                    - math.log(basket.growth("bills", a, b)))
        policy.append(math.log(basket.growth("held", a, b)) - spot)
    # Reading: both root mean squares are in natural logs, not in points.
    return {"years": len(fund), "corr": corr(fund, policy), "slope": slope(fund, policy),
            "rms": rms([f - i for f, i in zip(fund, policy)]), "rmsWithout": rms(fund)}


def index_check(folder, basket):
    index = read_chart(folder, INDEX, adjusted=False)
    rows = [(m, index[b] / index[a] - 1, basket.growth("spot", a, b) - 1)
            for m, a, b in month_pairs(set(index) & set(basket.place), "1999-02", "2026-10")]
    return {"months": len(rows), "corr": corr(*split(rows)), "gap": gap(rows)}


def yahoo_check(folder, lines):
    out = {}
    for c in SEVEN:
        pair, p = read_pair(folder, c), lines.price[c]
        rows = [(m, pair[b] / pair[a] - 1, p[lines.place[b]] / p[lines.place[a]] - 1)
                for m, a, b in month_pairs(set(pair) & set(lines.place), "2007-01", "2026-10")]
        out[c] = {"months": len(rows), "corr": corr(*split(rows)), "gap": gap(rows)}
    return out


def rates_check(folder, lines):
    """Reading: the difference is the policy rates' figure less the yearly file's."""
    jst, out = read_jst(folder), {}
    for c, iso in JST_ISO.items():
        apart = []
        for year in range(1999, 2007):
            twelve = ["%d-%02d" % (year, m) for m in range(1, 13)]
            ours = mean([lines.policy[c][m] - lines.policy["USD"][m] for m in twelve])
            apart.append(ours - (jst[iso, year] - jst["USA", year]))
        out[c] = mean(apart)
    return out


def check(folder):
    lines = Lines(folder)
    basket = Basket(folder, lines)
    uup = read_chart(folder, UUP, adjusted=True)
    return {"fund": fund_check(basket, uup), "interest": interest_check(basket, uup),
            "index": index_check(folder, basket), "yahoo": yahoo_check(folder, lines),
            "rates": rates_check(folder, lines)}


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ("lines", "check"):
        sys.exit("usage: python3 -I line.py lines|check <data folder>")
    if sys.argv[1] == "lines":
        lines = Lines(sys.argv[2])
        out = {"days": lines.days, "gain": lines.gain}
    else:
        out = check(sys.argv[2])
    json.dump(out, sys.stdout, allow_nan=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
