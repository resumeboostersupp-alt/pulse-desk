# rise2 item c, worked out again for one-session rises by separately written code, and a look at the rises with nothing found.
#   python3 -I scripts/rise2-look-second.py <list dir>
import collections, json, sys
D = sys.argv[1] + "/"
days = json.load(open(D + "board.json"))["days"]; no = {d: i for i, d in enumerate(days)}
E = json.load(open(D + "events.json")); ev, first = E["events"], E["filings"]
rd = lambda f: [json.loads(l) for l in open(D + f + ".jsonl")]
NEWS = "results results-calendar agreement agreement-ended deal-closed bankruptcy listing-notice chiefs other-news activist insider-buy small-deal financing".split()
def look(s, t):
    on = [k for k, z in ev.get(s, {}).items() if t in z or t - 1 in z]
    return "news" if any(k in NEWS for k in on) else "papers" if on else "none"
main = [r for r in rd("main") if r["w"] == 1]
like = {(r["s"], r["to"]): r["like"] for r in rd("controls") if r["w"] == 1}
busy = collections.Counter(r["to"] for r in main)
n = 0; mine = collections.Counter(); theirs = collections.Counter(); crowd = collections.Counter(); crowdall = 0
for r in main:
    if r["from"] < "2019-01-01": continue
    t = no[r["to"]]; held = lambda s: first.get(s, 10**9) <= t - 1
    if not held(r["s"]): continue
    ok = [s for s in like.get((r["s"], r["to"]), []) if held(s)]
    if not ok: continue
    n += 1; h = look(r["s"], t); mine[h] += 1
    for s in ok: theirs[look(s, t)] += 1 / len(ok)
    if busy[r["to"]] >= 20: crowd[h] += 1
print(n, {k: round(100 * v / n, 2) for k, v in mine.items()}, {k: round(100 * v / n, 2) for k, v in theirs.items()})
print("on days when 20 or more main stocks jumped:", dict(crowd), "of", dict(mine), "; such days:", sum(1 for v in busy.values() if v >= 20))
print("busiest days:", busy.most_common(12))
