"""sig24: reads the kept daily charts for the second implementations. Written from the register's words; shares no code
with the site. A bar needs a close above zero and a volume; a missing high or low is the close; a missing open is the
close before. SIG24_CACHE names the folder of kept charts, SIG24_SCRATCH a folder for this program's own copies."""
import json, os, pickle, glob, datetime
from array import array

CACHE = os.environ["SIG24_CACHE"].rstrip("/") + "/"
SCRATCH = os.environ["SIG24_SCRATCH"].rstrip("/") + "/"
CUTOFF = "2026-12-01"
_EPOCH = datetime.date(1970, 1, 1)


def day_of(stamp):
    return (_EPOCH + datetime.timedelta(days=int(stamp // 86400))).isoformat()


def one(path, cutoff=CUTOFF):
    r = json.load(open(path))["chart"]["result"]
    if not r:
        return None
    r = r[0]
    q = r["indicators"]["quote"][0]
    rows = {}
    last = None
    cl, vo, hi, lo, op = (q.get(k) or [] for k in ("close", "volume", "high", "low", "open"))
    for k, s in enumerate(r.get("timestamp") or []):
        c = cl[k] if k < len(cl) else None
        v = vo[k] if k < len(vo) else None
        if not c or c <= 0 or v is None or v < 0:
            continue
        d = day_of(s)
        if d > cutoff:
            break
        h = hi[k] if hi[k] and hi[k] > 0 else c
        l = lo[k] if lo[k] and lo[k] > 0 else c
        o = op[k] if op[k] and op[k] > 0 else (last if last else c)
        rows[d] = (o, max(h, c), min(l, c), c, v)
        last = c
    if not rows:
        return None
    days = sorted(rows)
    cols = list(zip(*(rows[d] for d in days)))
    return {"d": days, "o": list(cols[0]), "h": list(cols[1]), "l": list(cols[2]), "c": list(cols[3]), "v": list(cols[4])}


def stocks():
    """(symbol, bars) one at a time, for every kept stock chart (today's listings only)."""
    p = SCRATCH + "stocks.bin"
    if not os.path.exists(p):
        with open(p + ".new", "wb") as out:
            for f in sorted(glob.glob(CACHE + "cheap-stocks-yahoo-*.json")):
                try:
                    b = one(f)
                except (KeyError, IndexError, TypeError, ValueError):
                    b = None
                if b:
                    b = {k: v if k == "d" else array("d", v) for k, v in b.items()}
                    pickle.dump((os.path.basename(f)[len("cheap-stocks-yahoo-"):-5], b), out, protocol=5)
        os.rename(p + ".new", p)
    with open(p, "rb") as f:
        while True:
            try:
                yield pickle.load(f)
            except EOFError:
                return


def spy():
    b = one(CACHE + "exploder/yahoo-SPY.json")
    return dict(zip(b["d"], b["c"]))


def newey_west(xs, lag):
    """Mean and t of a series with Bartlett weights to `lag`."""
    n = len(xs)
    if n < 3:
        return (sum(xs) / n if n else None), None
    m = sum(xs) / n
    e = [x - m for x in xs]
    s = sum(x * x for x in e) / n
    for k in range(1, min(lag, n - 1) + 1):
        s += 2 * (1 - k / (lag + 1)) * sum(e[i] * e[i - k] for i in range(k, n)) / n
    return m, (m / (s / n) ** 0.5 if s > 0 else None)
