"""tests3-f, what its second programs share: the dated splits, read here from the kept files and not from the site's code."""
import bisect, datetime, glob, gzip, json, os
E0 = datetime.date(1970, 1, 1); LAST = "2026-12-01"
iso = lambda n: str(E0 + datetime.timedelta(days=int(n)))
key = lambda s: s.strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")
KEPT = os.environ["TESTS3C_KEPT"].rstrip("/") + "/"; MINE = os.environ["TESTS3F_SECOND"].rstrip("/") + "/"

def listed(path):
    """The splits a kept page names itself."""
    try: r = json.load(open(path))["chart"]["result"][0]
    except Exception: return []
    return sorted((iso(v["date"] // 86400), v["numerator"] / v["denominator"]) for v in ((r.get("events") or {}).get("splits") or {}).values())

def splits():
    """Stock -> (day, ratio) by day: the price store's; for days before the store begins on a stock, its chart's own, else its split page's."""
    begin, out = {}, {}
    for f in sorted(glob.glob(os.environ["TESTS3_PARTS"].rstrip("/") + "/c5-*.json.gz")):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf") or not x.get("d"): continue
            k = key(x["s"]); begin[k] = iso(x["d"][0]); out[k] = [(iso(n), float(z)) for n, z in zip(x["d"], x["sf"]) if z and float(z) > 0 and float(z) != 1]
    older = {}
    for pat, cut in (("exploder-splits/yahoo-", 6), ("entry-oc-yahoo-", 15), ("levels-yahoo-", 13)):      # a later line wins: the charts before the pages
        for f in glob.glob(KEPT + pat + "*.json"):
            a = listed(f)
            if a: older[key(os.path.basename(f)[cut:-5])] = a
    for k, a in older.items(): out[k] = [x for x in a if k not in begin or x[0] < begin[k]] + out.get(k, [])
    return {k: sorted(x for x in a if x[0] <= LAST) for k, a in out.items()}

def factors(days, cut, turned=False):
    f = [1.0] * len(days)
    for q, z in cut:
        for i in range(bisect.bisect_left(days, q)): f[i] *= z
    return [1 / x for x in f] if turned else f
