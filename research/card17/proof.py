# card17, item 1: how late the source's results come, matches a week, and the first honest day (round15's sum, unchanged).
#   python3 research/card17/proof.py
# Delay here is the BEST case: every result is taken to stand in the first change of the file after 22:00 UTC on the match day.
import json, os, sys
from datetime import date, datetime, timedelta, timezone
from statistics import median
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "card15"))
from formula import first_day, chance
S = json.load(open(os.path.join(HERE, "source.json"))); READ = datetime(2026, 12, 31, 9, tzinfo=timezone.utc)
T = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))
out = {"delay": {}, "leagues": {}, "week": {}, "first": {}}
for s, v in S["seasons"].items():
    c = [T(x) for x in v["commits"]]; late = []; none = 0
    for d, n in v["days"].items():
        end = T(d + "T22:00:00Z")
        if end > READ - timedelta(days=2): continue
        nxt = [x for x in c if x > end]
        if nxt: late += [(nxt[0] - end).total_seconds() / 86400] * n
        else: none += n
    late.sort(); al = late + [999] * none
    out["delay"][s] = {"matches": len(al), "within2days": round(sum(x <= 2 for x in al) / len(al), 3), "within7days": round(sum(x <= 7 for x in al) / len(al), 3),
        "medianDays": round(median(al), 1), "worstDays": round(late[-1], 1), "noChangeSince": none}
weeks = {}
for name, v in S["now"].items():
    out["leagues"][name] = {k: v[k] for k in ("matches", "datedBy28Dec", "withResult", "lastResult")}
    for d, n in v["days"].items():
        y, w, _ = date.fromisoformat(d).isocalendar(); weeks.setdefault((y, w), {}); weeks[(y, w)][name] = weeks[(y, w)].get(name, 0) + n
al = sorted(sum(w.values()) for w in weeks.values())
total = sum(v["matches"] for v in S["now"].values()); span = 41  # weeks, mid August to the end of May
out["week"] = {"matchesASeason": total, "weeksWithMatches": len(al), "median": median(al), "average": round(total / span, 1)}
SEASON = [["08-14", "05-31", 1]]
def row(perWeek, share):
    p = {"start": "2027-03-01", "judge": "2028-01-08", "seasons": SEASON, "cost": [0.21, 0.80], "t": 2.5, "units": 100, "days": 40}; r = perWeek / 7 * share
    return {"cardsADay": round(r, 2), **{f"{g}c": (lambda x: x.isoformat() if x else None)(first_day(p, r, g / 100)) for g in (2, 4, 6)}, "on 8 Jan 2028 at 4c": round(chance(p, r, 0.04, date(2027, 12, 15))[0], 3)}
for name, w, share in (("all eight leagues, 15 in 100", total / span, .15), ("all eight, half the cards", total / span, .075), ("all eight, 30 in 100", total / span, .30), ("20 matches a week, 15 in 100", 20, .15)):
    out["first"][name] = row(w, share)
print(json.dumps(out, indent=1)); json.dump(out, open(os.path.join(HERE, "proof.json"), "w"), indent=1)
