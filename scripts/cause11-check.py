#!/usr/bin/env python3
"""cause11: the checks made before 2026-12-30-cause2-what-was-left is scored. Is the lot the registered one, is it whole, which
rows are missing and do they lean, and do splits and payouts reach it. Counts only: no cell, no gain and no loss is worked out.
Reads files outside the repository; no request. What is
said of single stored prices goes to the last file, which stays outside the repository.

  python3 -I scripts/cause11-check.py <list dir> <parts dir> <daily bars dir> <cause2-days.json> <out.json> <apart.json>
"""
import base64, glob, gzip, hashlib, json, math, os, struct, sys, zlib
from collections import Counter, defaultdict
from datetime import date

NO = -32768; SEED = "cause2 days 2026-12-30"; LOTS = ("open", "during", "papers"); LIST = {"1": "drawn", "2": "seen", "3": "moves"}
half = lambda d: "2019 to 2022" if d < "2023" else "2025 and 2026"
lot = lambda *x: hashlib.sha256("|".join((SEED,) + x).encode()).hexdigest()
num = lambda d: (date.fromisoformat(d) - date(1970, 1, 1)).days

def main(lists, parts, bars, counts, out, apart):
    text = open(f"{lists}/days.txt").read(); want = json.load(open(counts)); sha = hashlib.sha256(text.encode()).hexdigest(); r = {"registerId": "2026-12-30-cause2-what-was-left", "note": "Made before the scoring. Counts only."}; own = {}
    units = {}
    for l in text.split("\n"):
        if l: k, a, z, p, names = l.split(" "); units[f"{dict(drawn=1, seen=2, moves=3)[k]}:{z}:{p}"] = (a, z, names.split(","))
    asked = [(s, z) for a, z, n in units.values() for s in n]
    r["list"] = {"sha256": sha, "theRegisteredOne": sha == want["sha256"] == "907543423ba39ebbd095b91395673ede3c5e59a77c2c4fe3dbd819aca95d0927", "notTheWithdrawnOne": sha != want["withdrawn"]["sha256"], "units": len(units), "stockDays": len(asked), "eachOnce": len(set(asked)) == len(asked)}
    # the study's own file of lots: the same stock-days, the same counts, and in each session in the order of the lot
    rows = [json.loads(l) for l in open(f"{lists}/rows.jsonl")]; got = defaultdict(Counter); order = defaultdict(list)
    for k, w, s, a, z, of, stored in rows:
        got[k]["stockDays"] += 1; got[k][w] += 1
        if k in ("open", "during"): order[(k, w, z)].append(lot(f"{k} {w}", s, z))
        elif k == "papers": order[(k, w, z[:4])].append(lot(f"papers {w}", s, z))
    most = {("open", "up"): 15, ("open", "down"): 10, ("during", "up"): 8, ("during", "down"): 4, ("papers", "results"): 500, ("papers", "news"): 500}
    r["lots"] = {"sameStockDaysAsTheList": set((x[2], x[4]) for x in rows) == set(asked), "countsAsCommitted": all(got[k][w] == n for k, c in want["lots"].items() for w, n in c.items() if w != "new" and "held" not in w), "inTheOrderOfTheLot": all(v == sorted(v) for v in order.values()), "noneOverItsNumber": all(len(v) <= most[k[:2]] for k, v in order.items()), "closedYears": sum(a <= "2024-12-31" and z >= "2023-01-01" for _, _, _, a, z, _, _ in rows), "after1December2026": sum(x[4] > "2026-12-01" for x in rows)}
    kept, seen, wrong, aside, cols = {}, Counter(), 0, 0, None
    for f in sorted(glob.glob(f"{parts}/*.json.gz")):
        j = json.load(gzip.open(f)); cols = cols or j["cols"]; assert cols == j["cols"]
        for u in j["units"]:
            a, z, names = units.get(u["unit"], (None, None, None)); wrong += (a, z, names) != (u["from"], u["to"], u["symbols"]); aside += bool(u["why"])
            if not u["body"]: continue
            n = len(u["symbols"]); v = struct.unpack(f"<{n * len(cols)}h", zlib.decompress(base64.b64decode(u["body"]), -15)); seen[LIST[u["unit"][0]]] += 1
            for i, s in enumerate(u["symbols"]): kept[(s, u["to"])] = {c: v[k * n + i] for k, c in enumerate(cols) if v[k * n + i] != NO}
    need = {(x[2], x[4]) for x in rows if x[0] in LOTS}
    r["read"] = {"unitsRead": dict(seen), "unitsNotAsOnTheList": wrong, "setAside": aside, "stockDaysOfTheThreeLots": len(need), "notRead": sum(x not in kept for x in need)}
    say = {1: "no trade in the window", 2: "no trade in the hour before the close before", 3: "no trade that day"}; miss = {}
    for k in LOTS:
        mine = [x for x in rows if x[0] == k]; bad = [x for x in mine if kept.get((x[2], x[4]), {}).get("status") != 0]
        miss[k] = {"rows": len(mine), "notUsable": len(bad), "why": dict(Counter(say.get(kept[(x[2], x[4])]["status"]) for x in bad)), "byLot": dict(Counter(x[1] for x in bad)), "byHalf": dict(Counter(half(x[4]) for x in bad)), "stocks": len({x[2] for x in bad}),
                   "storedDayUp": sum((x[6] or 0) > 0 for x in bad), "storedDayDown": sum((x[6] or 0) < 0 for x in bad), "storedDayUnknown": sum(x[6] is None for x in bad), "allRowsStoredDayUp": sum((x[6] or 0) > 0 for x in mine)}
    own["missing"] = miss
    paper = {}
    for p in ("results", "news"):
        m = [x for x in rows if x[0] == "papers" and x[1] == p and kept[(x[2], x[4])].get("status") == 0]; w = [kept[(x[2], x[4])] for x in m]
        paper[p] = {"usable": len(m), "paperInTheWindow": sum(p + "X" in y for y in w), "byHalf": {h: [sum(p + "X" in y for x, y in zip(m, w) if half(x[4]) == h), sum(half(x[4]) == h for x in m)] for h in ("2019 to 2022", "2025 and 2026")},
                    "when": dict(Counter("the evening before" if y[p + "X"] < 0 else "while closed" if y[p + "X"] == 0 else "before the open" if y[p + "X"] < 570 else "in the session" for y in w if p + "X" in y))}
    r["papers"] = paper
    # splits and payouts: the stored price as traded over the stored adjusted one changes on such a day. Reading one file at a time.
    by = defaultdict(list); split, pay, held = {}, {}, set(); gap = {}
    for s, z in need: by[s].append(z)
    frm = {(x[2], x[4]): x[3] for x in rows}
    for f in sorted(glob.glob(f"{bars}/bars-*.json.gz")):
        for x in json.load(gzip.open(f))["symbols"]:
            if x["s"] not in by: continue
            at = {d: i for i, d in enumerate(x["d"])}
            for z in by[x["s"]]:
                i, j = at.get(num(frm[(x["s"], z)])), at.get(num(z))
                if i is None or j is None or not all(x[k][q] and x[k][q] > 0 for k in "ct" for q in (i, j)): continue
                held.add((x["s"], z)); f_ = (x["t"][j] / x["c"][j]) / (x["t"][i] / x["c"][i]); k = (x["s"], z)
                if abs(f_ - 1) > 0.2: split[k] = f_
                elif abs(f_ - 1) > 0.002: pay[k] = f_
                if x["o"][j] and x["o"][j] > 0 and "g@open" in kept[k]: gap[k] = math.exp(kept[k]["g@open"] / 1e4) / (x["o"][j] / x["c"][i])
    off = lambda ks, e=0.01: sum(abs(gap[k] - 1) > e for k in ks if k in gap)
    ups = {(x[2], x[4]) for x in rows if x[0] == "open" and x[1] == "up"}
    plain = [1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 10, 2 / 3, 2, 3, 4, 5, 8, 10, 15, 20, 25, 30, 40, 50]
    own["splitsAndPayouts"] = {"stockDaysWithBothStoredPrices": len(held), "splitDays": len(split), "splitDaysInALot": dict(Counter(f"{x[0]} {x[1]}" for x in rows if (x[2], x[4]) in split)), "splitDaysWhoseFirstPriceIsNotTheStoredOpen": off(split, 0.05), "farFromTheStoredOpenAndUpFivePercentByTheMinutes": sum(abs(gap[k] - 1) > 0.05 and kept[k]["g@open"] >= 487 and k in ups for k in gap), "upFivePercentAtTheOpen": sum(k in kept and kept[k].get("g@open", 0) >= 487 for k in ups),
                             "payoutDays": len(pay), "firstPriceCompared": len(gap), "firstPriceMoreThanAPointFromTheStoredOpen": off(gap), "ofThoseTheSizeOfASplit": sum(any(abs(gap[k] / q - 1) <= 0.03 for q in plain) for k in gap)}
    json.dump(r, open(out, "w"), indent=1); json.dump(own, open(apart, "w"), indent=1); print(json.dumps(r, indent=1))

if __name__ == "__main__": main(*sys.argv[1:])
