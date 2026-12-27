"""bp9 item 2: how much Brier score all the news between our scored Props row and kickoff can be worth, at most.

Offline, on an export of the estimates table (the backup route's ndjson). Reads write times, due times and the stored
prices and our stored chances of kinds "crowd" (group Props) and "props-news" (slot "inactives") only: never graded_at,
hit or outcome, so no forward test's outcome is read.

    python3 -I research/bp9/news_worth.py <export.ndjson>    (prints JSON)

Why a price move bounds the worth of news. Let pF be the price when our row was written, pL the price at a later write
and y the settlement. If the later price is fair (E[y | everything known then] = pL), then
    E[(pF - y)^2 - (pL - y)^2] = E[(pL - pF)^2],
so the mean squared move of the price is the expected Brier gain of knowing everything the price learned in between.
A chance of ours that read every item of that news perfectly could gain no more than about this from it. (If the price
is not fair, the forward cell 2026-12-27-bp9-props-late-news-worth-forward measures the gain itself.)

Definitions (fixed before the first run, written here):
  kickoff      due_at minus 50 hours (Kalshi closes each contract 48 h after kickoff; the row is due 2 h later).
  first        the first Props crowd row of the ticker (the row the scoreboard scores), made before kickoff.
  last         the last Props crowd or props-news row of the ticker made before kickoff, at least 1 hour after first.
  day before   the last such row made at least 24 hours before kickoff (at least 1 hour after first).
  inactives    the ticker's props-news row with slot "inactives"; its "before" is the last crowd or props-news row
               made at least 90 minutes before kickoff.
  worth        mean of (later price - earlier price)^2 over tickers; the interval clusters by kickoff UTC day (CR1, t).
"""
import json
import math
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone


def ts(s):
    s = s.replace("Z", "+00:00").replace(" ", "T")
    if len(s) >= 3 and s[-3] in "+-":
        s += ":00"
    head, _, rest = s.partition(".")
    if rest:
        frac = rest[: next((i for i, c in enumerate(rest) if not c.isdigit()), len(rest))]
        tz = rest[len(frac):]
        s = f"{head}.{frac[:6].ljust(6, '0')}{tz}"
    d = datetime.fromisoformat(s)
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def summary(pairs):
    """pairs: (cluster, earlier price, later price, earlier ours, later ours)"""
    n = len(pairs)
    if not n:
        return {"n": 0}
    sq = [(c, (b - a) ** 2) for c, a, b, _, _ in pairs]
    m = sum(v for _, v in sq) / n
    by = defaultdict(float)
    for c, v in sq:
        by[c] += v - m
    g = len(by)
    se = math.sqrt(sum(v * v for v in by.values()) * g / (g - 1)) / n if g > 1 else None
    absd = [abs(b - a) for _, a, b, _, _ in pairs]
    ours = [abs(d - c) for _, _, _, c, d in pairs if c is not None and d is not None]
    return {
        "n": n, "days": g, "worth": round(m, 5), "se": None if se is None else round(se, 5),
        "meanAbsMove": round(sum(absd) / n, 4), "moved5c": sum(x >= 0.05 for x in absd), "moved10c": sum(x >= 0.10 for x in absd),
        "meanMove": round(sum(b - a for _, a, b, _, _ in pairs) / n, 4),
        "oursMoved1c": sum(x >= 0.01 for x in ours), "oursMaxMove": round(max(ours), 4) if ours else None,
    }


def main(path):
    rows = defaultdict(list)
    for line in open(path):
        if '"Props"' not in line:
            continue
        r = json.loads(line)
        d = r.get("detail") or {}
        d = json.loads(d) if isinstance(d, str) else d
        if r["kind"] not in ("crowd", "props-news") or d.get("group") != "Props" or r.get("quoted") is None:
            continue
        made, kick = ts(r["made_at"]), ts(r["due_at"]) - timedelta(hours=50)
        if made < kick:
            rows[r["subject"]].append((made, float(r["quoted"]), d.get("ours"), r["kind"], r["slot"], kick))
    out = defaultdict(list)
    newest = None
    for t, xs in rows.items():
        xs.sort(key=lambda x: x[0])
        newest = max(newest or xs[-1][0], xs[-1][0])
        crowd = [x for x in xs if x[3] == "crowd"]
        if not crowd:
            continue
        f, kick = crowd[0], crowd[0][5]
        c = kick.date().isoformat()
        later = [x for x in xs if x[0] >= f[0] + timedelta(hours=1)]
        if later:
            out["first to last"].append((c, f[1], later[-1][1], f[2], later[-1][2]))
            lead = (kick - f[0]).total_seconds() / 3600
            out[f"first to last, first row {'under 24' if lead < 24 else '24-72' if lead < 72 else 'over 72'} h out"].append((c, f[1], later[-1][1], f[2], later[-1][2]))
        day = [x for x in later if x[0] <= kick - timedelta(hours=24)]
        if day:
            out["first to the day before"].append((c, f[1], day[-1][1], f[2], day[-1][2]))
            rest = [x for x in later if x[0] > day[-1][0]]
            if rest:
                out["the last day"].append((c, day[-1][1], rest[-1][1], day[-1][2], rest[-1][2]))
        ina = [x for x in xs if x[3] == "props-news" and x[4] == "inactives"]
        if ina:
            before = [x for x in xs if x[0] <= kick - timedelta(minutes=90)]
            if before:
                out["across inactives"].append((c, before[-1][1], ina[0][1], before[-1][2], ina[0][2]))
            if ina[0][0] >= f[0] + timedelta(hours=1):
                out["first to inactives"].append((c, f[1], ina[0][1], f[2], ina[0][2]))
    print(json.dumps({"rows": sum(len(v) for v in rows.values()), "tickers": len(rows), "newestRow": newest.isoformat() if newest else None, "cells": {k: summary(v) for k, v in sorted(out.items())}}, indent=1))


main(sys.argv[1])
