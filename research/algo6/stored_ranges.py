"""algo6: the stored-row part of register 2026-12-28-algo6-weather-ranges-history. Reads a stored export (one JSON row a
line) and the rebuilt centres of weather_joint.py days. The quoted price field is dropped on reading. Plain Python.

    python3 stored_ranges.py <estimates export> <days.json>
"""
import json
import math
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone

CARD = {"KXHIGHCHI": ("KMDW", 6), "KXHIGHMIA": ("KMIA", 5), "KXHIGHAUS": ("KAUS", 6), "KXHIGHTBOS": ("KBOS", 5), "KXHIGHTDC": ("KDCA", 5), "KXHIGHLAX": ("KLAX", 8), "KXLOWTNYC": ("KNYC", 5)}
MON = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}
phi = lambda z: 0.5 * math.erfc(-z / math.sqrt(2))

first = {}
for line in open(sys.argv[1]):
    if "KXHIGH" not in line and "KXLOWT" not in line:
        continue
    r = json.loads(line)
    r.pop("quoted", None)
    if r["kind"] == "crowd" and (r["subject"] not in first or r["made_at"] < first[r["subject"]]["made_at"]):
        first[r["subject"]] = r
days, left, rows = json.load(open(sys.argv[2])), defaultdict(int), []
for t, r in sorted(first.items()):
    series, day, strike = t.split("-")
    if series not in CARD:
        left["not a card"] += 1
        continue
    st, off = CARD[series]
    day = f"20{day[:2]}-{MON[day[2:5]]:02d}-{day[5:]}"
    d = json.loads(r["detail"]) if isinstance(r["detail"], str) else r["detail"]
    starts = datetime.fromisoformat(day).replace(tzinfo=timezone.utc) + timedelta(hours=off)
    y = {"true": True, "false": False}.get(str(r.get("hit")).lower())
    why = "not graded" if y is None else "no chance of ours" if d.get("ours") is None else "written on the day" if datetime.fromisoformat(r["made_at"]) >= starts else "no rebuilt centre" if f"{st} {day}" not in days else None
    if why:
        left[why] += 1
        continue
    n = float(strike[1:])
    lo, hi = (n - 1, n + 1) if strike[0] == "B" else (-math.inf, n - 0.5) if "below" in d["label"] else (n + 0.5, math.inf)
    mu, s, sw, mm = days[f"{st} {day}"]
    p = lambda m, w: phi((hi - m) / w) - phi((lo - m) / w)
    rows.append({"day": day, "st": st, "y": y, "ours": d["ours"], "base": p(mu, s), "wx-width-v1": p(mu, sw), "wx-models-v1": p(mm, s)})


def cl(pairs):
    by = defaultdict(list)
    for d, v in pairs:
        by[d].append(v)
    n, g = len(pairs), len(by)
    m = sum(v for _, v in pairs) / n
    se = math.sqrt(g / (g - 1) * sum(sum(x - m for x in v) ** 2 for v in by.values())) / n
    return {"n": n, "days": g, "gain": round(m, 6), "t": round(m / se, 2)}


b = lambda k: round(sum((r[k] - r["y"]) ** 2 for r in rows) / len(rows), 5)
out = {"contracts": len(rows), "from": min(r["day"] for r in rows), "to": max(r["day"] for r in rows), "leftOut": dict(left), "brier": {k: b(k) for k in ("ours", "base", "wx-width-v1", "wx-models-v1")}, "baseAgainstStored": {"meanGap": round(sum(abs(r["ours"] - r["base"]) for r in rows) / len(rows), 4), "over5Points": round(sum(abs(r["ours"] - r["base"]) > 0.05 for r in rows) / len(rows), 3)}, "challengers": {}}
for k in ("wx-width-v1", "wx-models-v1"):
    g = lambda f=lambda r: True: cl([(r["day"], (r["base"] - r["y"]) ** 2 - (r[k] - r["y"]) ** 2) for r in rows if f(r)])
    out["challengers"][k] = {"brierGain": g(), "to 2026-12-13": g(lambda r: r["day"] <= "2026-12-13"), "after": g(lambda r: r["day"] > "2026-12-13"), "byCard": {s: g(lambda r, s=s: r["st"] == s) for s in sorted({r["st"] for r in rows})}}
print(json.dumps(out, indent=1))
