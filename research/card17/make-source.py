# card17: the source as counts, from files already on this Mac (nothing is fetched here). Match days and commit times only: no score is kept.
#   python3 research/card17/make-source.py <folder with the files> > research/card17/source.json
import json, os, sys
from collections import Counter
F = sys.argv[1]
load = lambda n: json.load(open(os.path.join(F, n)))["matches"]
lines = lambda n: sorted(l.strip() for l in open(os.path.join(F, n)) if l.strip())
LEAGUES = {"en.1": "Premier League", "en.2": "Championship", "de.1": "Bundesliga", "es.1": "La Liga", "it.1": "Serie A", "fr.1": "Ligue 1", "nl.1": "Eredivisie", "pt.1": "Liga Portugal"}
out = {"about": "openfootball (CC0 1.0), read 31 December 2026. days: matches a day. commits: when England's Premier League text file changed (UTC).",
       "seasons": {}, "now": {}}
for s, f, c in (("2024-25", "old-2024-25.json", "e2425.txt"), ("2025-26", "old-2025-26.json", "e2526.txt"), ("2026-27", "cur-en.1.json", "e2627.txt")):
    out["seasons"][s] = {"days": dict(sorted(Counter(m["date"] for m in load(f)).items())), "commits": lines(c)}
for k, name in LEAGUES.items():
    m = load(f"cur-{k}.json"); past = [x for x in m if x["date"] <= "2026-12-28"]; done = [x for x in m if x.get("score")]
    out["now"][name] = {"matches": len(m), "days": dict(sorted(Counter(x["date"] for x in m).items())), "datedBy28Dec": len(past), "withResult": len(done), "lastResult": max(x["date"] for x in done)}
json.dump(out, sys.stdout, indent=0)
