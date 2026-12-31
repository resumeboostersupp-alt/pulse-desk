"""earn7, the second program (register 2026-12-31-earn7-do-turns-pay): do stocks do better or worse than stocks like them
after a turn in reported sales growth, profit margin or share count? Written from the register's words alone, apart from
scripts/earn7-turns.mjs and unseen by its author. Figures and turns come from scripts/earn6-second.py. No request.
  python3 -I scripts/earn7-second.py events <exports dir> <board dir> <out.json>                reads no price after the close before an entry
  python3 -I scripts/earn7-second.py try <exports dir> <board dir> <out.json> [others.json]     events, gains, t's and words
`try` refuses a board of more than 2,000 stocks unless EARN7_GO=yes: the one scoring on real stocks has its own moment.
"""
import glob, gzip, importlib.util, json, math, os, sys
from array import array
from bisect import bisect_left, bisect_right
from collections import defaultdict

sys.dont_write_bytecode = True
NAN = math.nan
GOOD = {("sales", "up"), ("margin", "up"), ("shares", "down")}
FIGURES = ("sales", "margin", "shares")
GROUPS = ["good", "bad"] + [f"{f}-{w}" for f in FIGURES for w in ("up", "down")]
LAGS = {21: 2, 63: 4, 126: 7}
LAST_END, SPLIT = "2026-12-01", "2021-01-01"
LN3, LN15 = math.log(3), math.log(1.5)

def earlier():
    """The readings and turns as registered before, from the second program of earn6."""
    spec = importlib.util.spec_from_file_location("earn6_second", os.path.join(os.path.dirname(os.path.abspath(__file__)), "earn6-second.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

ticker = lambda s: s.replace("-", ".").replace("/", ".")

def load(path):
    with open(path) as f:
        return json.load(f)

class Board:
    def __init__(self, folder, gains):
        b = load(f"{folder}/board.json")
        self.days, self.syms, self.sector = b["days"], b["syms"], [None if s == "not stated" else s for s in b["sector"]]
        self.T, self.N = len(self.days), len(self.syms)
        if gains and self.N > 2000 and os.environ.get("EARN7_GO") != "yes":
            sys.exit("refused: no gain on real stocks before the one scoring (EARN7_GO=yes)")
        self.close, self.price, self.dollars = array("d"), array("f"), array("f")
        size = self.N * self.T
        with open(f"{folder}/board.bin", "rb") as f:
            for a in (self.close, self.price, self.dollars):
                a.fromfile(f, size)
        if gains:
            self.open = array("d")
            with open(f"{folder}/opens.bin", "rb") as f:
                self.open.fromfile(f, size)
            o = load(f"{folder}/opens.json")
            self.spy_open, self.spy_close = ([NAN if x is None else x for x in v] for v in (o["spy"], b["spy"]))
            self.doubts = [[d["day"] for d in o["doubts"].get(s, [])] for s in self.syms]
        self.swings = {}

    def listed(self, i, a):
        """On the main list at close a."""
        k = i * self.T + a
        return self.close[k] > 0 and self.price[k] >= 5 and self.dollars[k] >= 1e6

    def swing(self, i, a):
        if (i, a) not in self.swings:
            c = self.close[i * self.T + max(0, a - 60):i * self.T + a + 1]
            m = [math.log(y / x) for x, y in zip(c, c[1:]) if x > 0 and y > 0]
            v = NAN
            if len(m) >= 40:
                mean = math.fsum(m) / len(m)
                v = math.sqrt(math.fsum((x - mean) ** 2 for x in m) / (len(m) - 1))
            self.swings[i, a] = v
        return self.swings[i, a]

    def window(self, e, h):
        """The last session of a window of h sessions from entry e, or None when the calendar forbids it."""
        t = e + h - 1
        if t >= self.T or self.days[t] > LAST_END or (self.days[e - 1] < "2025-01-01" and self.days[t] >= "2023-01-01"):
            return None
        return t

    def gain(self, i, e, t):
        """From the open of e to the close of t; None without both prices or with a doubt from two sessions before the last close to two after t."""
        o, c = self.open[i * self.T + e], self.close[i * self.T + t]
        lo, hi = self.days[max(0, e - 3)], self.days[min(self.T - 1, t + 2)]
        if not (o > 0 and c > 0) or any(lo <= d <= hi for d in self.doubts[i]):
            return None
        return c / o - 1

def filed_turns(folder, wanted):
    """symbol -> [(figure, way, end of the newest quarter, day known)], turns outside the open years or known too late left out."""
    old = earlier()
    firms = defaultdict(lambda: {"fh": [], "fl": [], "symbol": None})
    for kind in ("fh", "fl"):
        for path in sorted(glob.glob(f"{folder}/{kind}-*.jsonl.gz")):
            with gzip.open(path, "rt") as f:
                for text in f:
                    o = json.loads(text)
                    if ticker(o["symbol"]) not in wanted or (kind == "fl" and o["kind"] != "periodic"):
                        continue
                    firm = firms[str(o["cik"])]
                    firm["symbol"] = ticker(o["symbol"])
                    firm[kind] += o["rows"] if kind == "fh" else [{"filed": o["filed"], "f": o["f"]}]
    out = defaultdict(list)
    for firm in firms.values():
        lines = old.readings(old.first_filed(firm["fh"], firm["fl"], []))
        for figure in FIGURES:
            for way, end, _, known, *_ in old.turns(lines[figure], old.SIZE[figure]):
                if known[:4] >= "2012" and known[:4] not in ("2023", "2024") and old.num(known) - old.num(end) <= 130:
                    out[firm["symbol"]].append((figure, way, end, known))
    return out

def find_events(folder, B):
    place, events, entries, sectors = {s: i for i, s in enumerate(B.syms)}, [], {}, defaultdict(list)
    for symbol, found in filed_turns(folder, place).items():
        by = defaultdict(set)
        for figure, way, end, known in found:
            e = bisect_right(B.days, known)
            if 1 <= e < B.T:
                by[e].add((figure, way, end))
        entries[place[symbol]] = sorted(by)
        last = None
        for e in sorted(by):
            sides = {1 if (f, w) in GOOD else -1 for f, w, _ in by[e]}
            first = last is None or e - last > 63
            if first:
                last = e
            events.append({"i": place[symbol], "e": e, "side": sides.pop() if len(sides) == 1 else 0, "first": first,
                           "kinds": {f"{f}-{w}" for f, w, _ in by[e]}, "turns": sorted(f"{f} {w} {q}" for f, w, q in by[e])})
    events.sort(key=lambda v: (v["e"], B.syms[v["i"]]))
    for i, s in enumerate(B.sector):
        sectors[s].append(i)
    for v in events:
        v["like"] = like(B, v["i"], v["e"], sectors, entries) if B.window(v["e"], 21) is not None else None
    return events

def like(B, i, e, sectors, entries):
    a = e - 1
    own = B.swing(i, a)
    if not B.sector[i] or not B.listed(i, a) or not own > 0:
        return None
    dollars, near = math.log(B.dollars[i * B.T + a]), []
    for j in sectors[B.sector[i]]:
        if j == i or not B.listed(j, a):
            continue
        x = abs(math.log(B.dollars[j * B.T + a]) - dollars) / LN3
        theirs = entries.get(j, ())
        if x > 2 or bisect_right(theirs, e + 20) > bisect_left(theirs, e - 20) or not B.swing(j, a) > 0:
            continue
        y = abs(math.log(B.swing(j, a)) - math.log(own)) / LN15
        if y <= 2:
            near.append((x + y, B.syms[j], max(x, y), j))
    tight = [n for n in near if n[2] <= 1]
    use = sorted(tight if len(tight) >= 3 else near)[:5]
    return [n[3] for n in use] if len(use) >= 3 else None

def cost(B, v):
    k = v["i"] * B.T + v["e"] - 1
    d = B.dollars[k]
    return 0.01 if d < 5e6 or B.price[k] < 5 else 0.0075 if d < 20e6 else 0.005

def cut(values):
    s, n = sorted(values), len(values)
    lo, hi = (s[math.floor(0.005 * n)], s[math.ceil(0.995 * n) - 1]) if n else (0, 0)
    return [min(hi, max(lo, x)) for x in values]

def gains(B, events, h):
    """The usable events of one horizon, each with its gain over like stocks and over SPY, uncut and cut."""
    rows = []
    for v in events:
        t = B.window(v["e"], h)
        if t is None or not v["like"]:
            continue
        own = B.gain(v["i"], v["e"], t)
        others = [g for g in (B.gain(j, v["e"], t) for j in v["like"]) if g is not None]
        spy = B.spy_close[t] / B.spy_open[v["e"]] - 1
        if own is None or len(others) < 3 or spy != spy:
            continue
        day = B.days[v["e"]]
        rows.append({"v": v, "raw": own - math.fsum(others) / len(others), "rawSpy": own - spy, "cost": cost(B, v),
                     "month": int(day[:4]) * 12 + int(day[5:7]), "part": int(day >= SPLIT)})
    for r, x, y in zip(rows, cut([r["raw"] for r in rows]), cut([r["rawSpy"] for r in rows])):
        r["like"], r["spy"] = x, y
    return rows

mean = lambda values: math.fsum(values) / len(values) if values else None
months = lambda rows: len({r["month"] for r in rows})
parts = lambda rows: [[r for r in rows if r["part"] == k] for k in (0, 1)]
few = lambda rows: any(len(p) < 250 or months(p) < 24 for p in parts(rows))
upper = lambda t: 1.0 if t is None else 0.5 * math.erfc(t / math.sqrt(2))

def t_of(values, months, L):
    """t of a mean when neighbouring months move together; None when it cannot be worked out."""
    m, sums = mean(values), defaultdict(float)
    for x, k in zip(values, months):
        sums[k] += x - m
    G = len(sums)
    if G < 2:
        return None
    var = math.fsum(s * s for s in sums.values())
    for l in range(1, L + 1):
        var += 2 * (1 - l / (L + 1)) * math.fsum(s * sums[k + l] for k, s in list(sums.items()) if k + l in sums)
    var *= G / (G - 1)
    return m / (math.sqrt(var) / len(values)) if var > 0 else None

def main_question(rows):
    rows = [dict(r, x=r["v"]["side"] * r["like"]) for r in rows if r["v"]["side"] and r["v"]["first"]]
    t = t_of([r["x"] for r in rows], [r["month"] for r in rows], LAGS[63])
    halves = [{"n": len(p), "months": months(p), "mean": mean([r["x"] for r in p])} for p in parts(rows)]
    word = "nothing clear"
    if few(rows):
        word = "too few to tell"
    elif t is not None and t >= 3 and all(p["mean"] > 0 for p in halves):
        word = "turns tell something"
    elif t is not None and t <= -3 and all(p["mean"] < 0 for p in halves):
        word = "turns tell the opposite"
    return {"n": len(rows), "months": months(rows), "mean": mean([r["x"] for r in rows]), "t": t, "halves": halves, "word": word}

def corrected(ps, others):
    """Benjamini-Hochberg over ps and others together; the values for ps."""
    every = list(ps) + list(others)
    order, out, low = sorted(range(len(every)), key=lambda k: every[k]), [0.0] * len(every), 1.0
    for rank in range(len(every), 0, -1):
        k = order[rank - 1]
        low = out[k] = min(low, every[k] * len(every) / rank)
    return out[:len(ps)]

def all_cells(by_h, others):
    cells, ps = [], []
    for g in GROUPS:
        for h, L in LAGS.items():
            side = {"good": 1, "bad": -1}.get(g)
            rows = [r for r in by_h[h] if (r["v"]["side"] == side and r["v"]["first"] if side else g in r["v"]["kinds"])]
            col = lambda k, some=rows: [r[k] for r in some]
            buy = t_of([r["like"] - r["cost"] for r in rows], col("month"), L)
            avoid = t_of(col("like"), col("month"), L)
            ps += [upper(buy), upper(None if avoid is None else -avoid)]
            c = {"group": g, "h": h, "n": len(rows), "months": months(rows), "overLike": mean(col("like")), "overSpy": mean(col("spy")),
                 "cost": mean(col("cost")), "tBuy": buy, "tAvoid": avoid}
            two = [[mean(col(k, p)) for k in ("like", "spy", "cost")] for p in parts(rows)]
            c["few"] = few(rows)
            c["rise"] = not c["few"] and mean(col("raw")) > c["cost"] and all(x > z and y > z for x, y, z in two)
            c["fall"] = not c["few"] and all(x < 0 and y < 0 for x, y, _ in two)
            cells.append(c)
    q = corrected(ps, others)
    for k, c in enumerate(cells):
        c["buy"], c["avoid"] = q[2 * k], q[2 * k + 1]
        few_, rise, fall = c.pop("few"), c.pop("rise"), c.pop("fall")
        c["word"] = ("too few to tell" if few_ else "holds up as a rise" if rise and c["buy"] <= 0.05
                     else "holds up as a fall" if fall and c["avoid"] <= 0.05 else "did not hold up")
    return cells

def run(command, exports, board, out, others=None):
    B = Board(board, command == "try")
    events = find_events(exports, B)
    result = {"events": [{"s": B.syms[v["i"]], "entry": B.days[v["e"]], "turns": v["turns"], "side": v["side"], "first": v["first"],
                          "like": [B.syms[j] for j in v["like"]] if v["like"] else None} for v in events]}
    if command == "try":
        by_h = {h: gains(B, events, h) for h in LAGS}
        result["main"] = main_question(by_h[63])
        result["cells"] = all_cells(by_h, load(others) if others else [])
        print(json.dumps(result["main"]))
    with open(out, "w") as f:
        json.dump(result, f)
    print(len(events), "events,", sum(v["like"] is not None for v in events), "with like stocks")

if __name__ == "__main__":
    if len(sys.argv) not in (5, 6) or sys.argv[1] not in ("events", "try"):
        sys.exit(__doc__)
    run(*sys.argv[1:])
