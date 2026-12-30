#!/usr/bin/env python3
"""rise8: foreign companies' 6-K and the final "nothing found", counted a second time by code that shares nothing with src/lib/rise.
Written from the register entry 2026-12-30-rise8-papers-beside-rises.

  python3 -I scripts/rise8-papers-second.py <list dir> <papers dir> <counts7.json> <round8-papers.json> <main|small> <rows7.jsonl> <rise8 parts ...>      no request
"""
import datetime, glob, gzip, json, sys
from bisect import bisect_left
D, PAPERS, C7, OUT, LIST, ROWS, *PARTS = sys.argv[1:]
days = json.load(open(f"{D}/board.json"))["days"]; no = [datetime.date.fromisoformat(d).toordinal() - 719163 for d in days]; at = {d: t for t, d in enumerate(days)}
got = set(json.load(open(C7))["main"]["windows"]["1"]["joined"]); paper = {}
for f in glob.glob(f"{PAPERS}/papers-*.json.gz"):
    for x in json.load(gzip.open(f))["symbols"]: paper[x["s"]] = {bisect_left(no, n) for n, k in x["papers"] if k == "6-K" and no[0] <= n <= no[-1]}
group = {(r["s"], r["to"]): r for p in PARTS for r in map(json.loads, open(p))}
beside = lambda s, d: bool(paper.get(s, set()) & {at[d], at[d] - 1})
rises = none = pairs = 0; x = y = usual = with_days = 0.0
for r in map(json.loads, open(ROWS)):
    if r["w"] != 1 or r["early"] or not r["held"]: continue
    s, g = r["s"], group[r["s"], r["to"]]; rises += 1; six = beside(s, r["to"]); bare = not r["news"] and not got & set(r["joins"])
    none += bare and not six and not (g["me"] and g["me"]["theme"])
    if r["ordinary"]:
        with_days += 1; usual += sum(not o["news"] and not got & set(o["joins"]) and not beside(s, o["d"]) and not (q["look"] and q["look"]["theme"]) for o, q in zip(r["ordinary"], g["ordinary"])) / len(r["ordinary"])
    plain = [o for o in r["ordinary"] if not o["news"]]
    if not r["news"] and plain: pairs += 1; x += six; y += sum(beside(s, o["d"]) for o in plain) / len(plain)
j = json.load(open(OUT))[LIST]; k = j["kinds"]["foreign-news"]; a = j["asShown"]
mine = [pairs, round(x / pairs, 5), round(y / pairs, 5), rises, none, round(usual / with_days, 5)]; his = [k["n"], k["x"], k["y"], a["rises"], a["none"], a["usual"]]
print(LIST, mine, "the same" if all(abs(p - q) < 2e-5 for p, q in zip(mine, his)) else f"DIFFERS from {his}")
