"""algo30: do the two programs agree? Every count exactly, every mean to nine decimals, the word the same. Exit 1 if not.
  python3 research/algo30/devig-agree.py <ts.json> <py.json>"""
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
bad, n = [], 0
def walk(x, y, at):
    global n
    if isinstance(y, dict):
        for k in y: walk(x.get(k) if isinstance(x, dict) else None, y[k], f"{at}.{k}")
        if at.endswith("left") and x != y: bad.append(at)
    elif isinstance(y, list):
        if len(x) != len(y): bad.append(at)
        for i, v in enumerate(y): walk(x[i], v, f"{at}[{i}]")
    else:
        n += 1
        same = x == y if x is None or y is None or isinstance(y, (str, bool)) or (isinstance(y, int) and isinstance(x, int)) else abs(x - y) <= (1e-5 if at.endswith(".t") else 1e-9)
        if not same: bad.append(f"{at}: {x} / {y}")
walk(a, b, "")
print(f"{n} figures compared, {len(bad)} differ"); print("\n".join(bad[:20])); sys.exit(1 if bad else 0)
