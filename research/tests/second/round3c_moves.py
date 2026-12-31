"""tests3-c, second program for 2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices: sig24's own programs for the big
move chance and squeeze-v2 (written from the entries' words, no code of the site), with the $1 line and the share-price
input read on the price as traded: the saved close times the store's splits dated after the day, read here from the raw files.
usage: round3c_moves.py rows <plain|traded> [moved] | gains <plain|traded> | squeeze <plain|traded> [moved]
 moved (a planted mistake): the factors turned over
SIG24_CACHE, SIG24_FINRA, SIG24_SHORTVOL, TESTS3_PARTS, TESTS3C_SECOND (scratch); rows writes moves-<mode>.bin, round3c_fit fits it"""
import array, glob, gzip, json, os, struct, sys
SIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../sig24/second"); sys.path.insert(0, SIG)
import bars
MINE = os.environ["TESTS3C_SECOND"].rstrip("/") + "/"
key = lambda s: s.strip().upper().replace(".", "-").replace("/", "-").replace(" ", "-")

def factors():
    import datetime
    iso = lambda n: str(datetime.date(1970, 1, 1) + datetime.timedelta(days=n)); out = {}
    for f in glob.glob(os.environ["TESTS3_PARTS"].rstrip("/") + "/c5-*.json.gz"):
        for x in json.load(gzip.open(f))["symbols"]:
            if x.get("foreign") or not x.get("sf"): continue
            a = sorted((iso(n), float(z)) for n, z in zip(x["d"], x["sf"]) if z and z > 0 and z != 1); out[key(x["s"])] = [e for e in a if e[0] <= "2026-12-01"]
    return out

def with_later(mode, bad):
    sp, plain = factors() if mode == "traded" else {}, bars.stocks
    def stocks():
        for s, b in plain():
            mine = sp.get(key(s), []); f = []
            for d in b["d"]:
                x = 1.0
                for day, z in mine:
                    if day > d: x *= z
                f.append(1 / x if bad == "moved" else x)
            b["later"] = f; yield s, b
    return stocks

def changed(name, pairs):
    t = open(os.path.join(SIG, name)).read()
    for a, b in pairs:
        assert t.count(a) == 1, a
        t = t.replace(a, b)
    return t

def main(what, mode, bad=None):
    if what in ("rows", "squeeze"): bars.stocks = with_later(mode, bad)
    tag = mode + (bad or "")
    if what == "rows":
        code = changed("explosive.py", [("or c[t] < 1: continue", "or c[t] * b['later'][t] < 1: continue"), ("math.log(c[u]),", "math.log(c[u] * b['later'][t]),"),
            ("by[day].append((x, big, small))", "by[day].append((x, big, small)); names[day].append((s, big))"), ("by = defaultdict(list)\n", "by = defaultdict(list); names = defaultdict(list)\n")])
        sys.argv = ["explosive.py", f"{MINE}moves-{tag}.bin"]; g = {"__name__": "moves"}; exec(compile(code, "explosive.py", "exec"), g)
        with open(f"{MINE}moves-{tag}.txt", "w") as f:
            for day in sorted(g["names"]):
                for s, big in g["names"][day]: f.write(f"{s}|{day}|{int(big)}\n")
    elif what == "gains":        # per date: the error without the inputs less the error with all of them
        who = [l.rstrip("\n").split("|") for l in open(f"{MINE}moves-{tag}.txt")]; got = {}
        for arm in ("full", "contraction", "earn", "short", "closes"):
            a = array.array("d"); a.frombytes(open(f"{MINE}cal-{tag}-{arm}.bin", "rb").read()); got[arm] = a; assert len(a) == len(who)
        out = {}
        for arm in ("contraction", "earn", "short"):
            by = {}
            for (s, d, y), p, q in zip(who, got["full"], got[arm]):
                if d >= "2025-06" and p >= 0 and q >= 0: by.setdefault(d, []).append((q - int(y)) ** 2 - (p - int(y)) ** 2)
            v = [sum(x) / len(x) for _, x in sorted(by.items())]; n = len(v); m = sum(v) / n; sd = (sum((x - m) ** 2 for x in v) / (n - 1)) ** 0.5; h = n // 2
            out[arm] = {"dates": n, "mean": m, "t": m / (sd / n ** 0.5), "first": sum(v[:h]) / h, "second": sum(v[h:]) / (n - h), "positive": sum(x > 0 for x in v)}
        json.dump(out, open(f"{MINE}gains-{tag}.json", "w"), indent=1); print(json.dumps(out))
    else:
        os.environ["SIG24_MONTHS"] = "site"; code = changed("squeeze.py", [("or c[t] < 1: continue", "or c[t] * b['later'][t] < 1: continue")])
        g = {"__name__": "squeeze"}; exec(compile(code, "squeeze.py", "exec"), g); res = g["run"](); json.dump(res, open(f"{MINE}squeeze-{tag}.json", "w"), indent=1); print(json.dumps(res))
main(*sys.argv[1:])
