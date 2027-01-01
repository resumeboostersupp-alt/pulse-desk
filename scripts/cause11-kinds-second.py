#!/usr/bin/env python3
"""cause11: the description of scripts/cause11-kinds.mjs made a second time, on the cells of scripts/cause2-second.py.
  python3 -I scripts/cause11-kinds-second.py <parts dir> <rows.jsonl> <described.json>"""
import importlib.util, json, math, os, sys
spec = importlib.util.spec_from_file_location("second", os.path.join(os.path.dirname(os.path.abspath(__file__)), "cause2-second.py")); S = importlib.util.module_from_spec(spec); spec.loader.exec_module(S)

def main(parts, rows, file):
    R, T, bad = S.store(parts, rows), json.load(open(file)), []
    near = lambda a, b: abs(a - b) <= 2e-5
    def kind(r, k):
        t = r["openX"] if k == "open" else 570 + int(k)
        return next((n for n, c in (("results", "resultsX"), ("other news paper", "newsX")) if r.get(c, 9999) < t), "no paper")
    said = {c["cell"]: c["by"] for c in T["kinds"]}; n = 0
    for name, take, state, lo, hi, cols in S.cells(1):
        if "in@" not in cols[0]: continue
        for k, v in said.pop(name).items():
            c, _ = S.cell([x for x in R if x[4] and x[4].get("status") == 0 and kind(x[4], cols[0][3:]) == k], take, state, lo, hi, 1, cols); n += 1
            if len(c) != v["stockDays"]: bad.append((name, k, len(c), v)); continue
            if len(c) < 30: continue
            s, b, _ = S.sessions(c, "before"); _, a, _ = S.sessions(c, "after")
            if s != v["sessions"] or not near(b, v["before"]) or not near(a, v["after"]): bad.append((name, k, s, b, a, v))
    up = [x[4] for x in R if x[0] == "open" and x[1] == "up" and x[4] and x[4].get("status") == 0 and math.exp(x[4]["g@open"] / 1e4) >= 1.05 - 1e-12]
    for k, v in (("all", up), ("endedUp15", [r for r in up if math.exp(r["g"] / 1e4) >= 1.15])):
        g = T["gap"][k]
        if len(v) != g["stockDays"] or not near(sum(r["g@open"] for r in v) / len(v) / 1e4, g["firstPrice"]) or not near(sum(r["g"] for r in v) / len(v) / 1e4, g["wholeDay"]): bad.append((k, len(v), g))
    print(f"{n} groups", "the same" if not bad and not said else f"NOT the same {bad[:4]} {list(said)}"); sys.exit(1 if bad or said else 0)

if __name__ == "__main__": main(*sys.argv[1:])
