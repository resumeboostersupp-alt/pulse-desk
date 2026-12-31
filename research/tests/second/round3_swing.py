"""tests3, second program for part 3 of 2026-12-31-tests3-older-buy-and-swing-on-traded-prices: sig24's own swing program
(research/sig24/second/swing.py, written from the register alone) as it was, then with the $5 line on the traded price.
Its splits are read from the price store's files here, not from the first program. usage: round3_swing.py <out.json> [mistake]"""
import datetime, glob, gzip, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sig24/second"))
from swing import run, table

def store_splits():
    out = {}
    for f in sorted(glob.glob(os.environ["TESTS3_PARTS"].rstrip("/") + "/c5-*.json.gz")):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf") or not x["d"]: continue
            out[x["s"].strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")] = [((datetime.date(1970, 1, 1) + datetime.timedelta(days=n)).isoformat(), f) for n, f in zip(x["d"], x["sf"]) if f and f > 0 and f != 1]
    return out

def main(path, bad=None):
    sp, missing = store_splits(), set()
    def later(sym, d):
        k = sym.strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")
        if k not in sp: missing.add(k)
        s = [(day, f) for day, f in sp.get(k, []) if day <= "2026-12-01"]; out = []
        for day in d:
            r = 1.0
            for e, f in s: r *= f if e > day else 1
            out.append(1 / r if bad == "moved" else r)
        return out
    a, b = run(None if bad == "moved" else bad), run(None if bad == "moved" else bad, later)
    key = lambda T: {f: {(x[0], x[1]) for x in v} for f, v in T.items()}
    A, B = key(a), key(b)
    json.dump({"published": table(a), "traded": table(b), "moved": {f: {"leave": len(A[f] - B[f]), "join": len(B[f] - A[f])} for f in A}, "notInStore": len(missing)}, open(path, "w"), indent=1)

main(*sys.argv[1:])
