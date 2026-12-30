"""The bench for coins, currencies and commodities: the second program.

Written from research/strat1/closes-rules.md alone (and "The whole" in
research/buytest/bench-rules.md), without sight of the first program.

    python3 -I closes.py < in.json > out.json

One world gives one answer; {"worlds": [...]} gives {"outs": [...]}.
"""
import json
import math
import sys
from bisect import bisect_left, bisect_right

PATIENCE = 5
PAD = 2
STILL = 5
SMALLEST_GROUP = 3
FEWEST_DAYS = 30
HOUR = 3600000
BAD = {"coin": 1.0, "currency": 0.05, "commodity": 0.25}
UP = {"coin": 5.0, "currency": 1.25, "commodity": 1.5}

BAD_PRINT = "a print that did not hold"
STEP_UP = "a rise too large for a day"
STANDS = "the price stands still"


# ---------------------------------------------------------------- Student's t

def _beta_cf(a, b, x):
    tiny = 1e-300
    c = 1.0
    d = 1.0 - (a + b) * x / (a + 1.0)
    d = 1.0 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 100000):
        for num in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                    -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1.0 + num * d
            d = 1.0 / (d if abs(d) > tiny else tiny)
            c = 1.0 + num / c
            if abs(c) <= tiny:
                c = tiny
            step = c * d
            h *= step
        if abs(step - 1.0) < 1e-15:
            break
    return h


def t_upper(t, v):
    """P(T > t) for Student's t with v degrees (v need not be whole)."""
    if t == 0:
        return 0.5
    a, b = v / 2.0, 0.5
    x, y = v / (v + t * t), t * t / (v + t * t)
    if x <= 0.0:
        both = 0.0
    else:
        front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
                         + a * (math.log1p(-y) if y < 0.5 else math.log(x))
                         + b * math.log(y)) if y > 0.0 else 0.0
        if x < (a + 1.0) / (a + b + 2.0):
            both = front * _beta_cf(a, b, x) / a
        else:
            both = 1.0 - front * _beta_cf(b, a, y) / b
    return both / 2.0 if t > 0 else 1.0 - both / 2.0


# ------------------------------------------------------------------- one name

class Name:
    def __init__(self, raw, kind, as_of):
        self.kind = kind
        self.cost = raw["cost"]
        self.ended = bool(raw.get("ended"))
        rows = [(r[0], r[1]) for r in raw["rows"] if r[0] <= as_of]
        self.ts = [r[0] for r in rows]
        self.cs = [r[1] for r in rows]
        self.at = {t: i for i, t in enumerate(self.ts)}

        # counted up to and including row i: long gaps, great falls
        self.holes, self.falls = [], []
        h = g = 0
        for i in range(len(rows)):
            if i:
                h += self.ts[i] - self.ts[i - 1] > PATIENCE
                g += self.cs[i] <= self.cs[i - 1] / 5.0
            self.holes.append(h)
            self.falls.append(g)

        self._find_doubts(raw.get("doubts") or [])

        front, contracts, windows = (raw.get("front"), raw.get("contracts"),
                                     raw.get("windows"))
        self.by_contract = front is not None and contracts is not None
        self.by_window = not self.by_contract and windows is not None
        if kind == "commodity" and self.by_contract:
            fronts = {r[0]: r[1] for r in front if r[0] <= as_of}
            self.front = [fronts.get(t) for t in self.ts]
            self.own_close = {k: {r[0]: r[1] for r in v if r[0] <= as_of}
                              for k, v in contracts.items()}
            self.no_front = []
            n = 0
            for f in self.front:
                n += f is None
                self.no_front.append(n)
            size = len(self.ts)
            self.differs = [size] * size     # first later row with another front
            for i in range(size - 2, -1, -1):
                self.differs[i] = (self.differs[i + 1] if self.front[i + 1] == self.front[i]
                                   else i + 1)
            self.next_change = {}
        elif kind == "commodity" and self.by_window:
            inside = [0] * (as_of + 2)
            for t1, t2 in windows:
                for t in range(max(0, math.ceil(t1)), min(as_of, math.floor(t2)) + 1):
                    inside[t] = 1
            self.window_days = []            # counted up to and including day t
            n = 0
            for v in inside:
                n += v
                self.window_days.append(n)
        self.usual_cache = {}

    def _find_doubts(self, given):
        bad, up = BAD[self.kind], UP[self.kind]
        found = [(d[0], 0, i, d[1]) for i, d in enumerate(given)]
        cs = self.cs
        p = None
        run = 0
        for i, c in enumerate(cs):
            t = self.ts[i]
            run = run + 1 if i and cs[i - 1] == c else 1
            is_bad = False
            if p is not None:
                if (i + 1 < len(cs) and max(c / p, p / c) - 1 > bad
                        and abs(math.log(cs[i + 1] / p)) < abs(math.log(c / p)) / 4):
                    is_bad = True
                    found.append((t, 1, 0, BAD_PRINT))
                elif c / p > up:
                    found.append((t, 2, 0, STEP_UP))
            if run >= STILL:
                found.append((t, 3, 0, STANDS))
            if not is_bad:
                p = c
        found.sort(key=lambda d: d[:3])
        self.doubt_ts = [d[0] for d in found]
        self.doubt_kinds = [d[3] for d in found]

    def doubt(self, lo, hi):
        i = bisect_left(self.doubt_ts, lo)
        if i < len(self.doubt_ts) and self.doubt_ts[i] <= hi:
            return self.doubt_kinds[i]
        return None

    def _change_after(self, i):
        """The row at which the front contract of row i, held from there, is changed."""
        j = self.next_change.get(i)
        if j is None:
            held = self.front[i]
            mine = self.own_close.get(held, {})
            j, size = self.differs[i], len(self.ts)
            final = max(mine) if mine else -1    # no sale after held's last close
            while j < size:
                f, t = self.front[j], self.ts[j]
                if t > final:
                    j = size
                    break
                if f is not None and f != held:
                    if t in mine and t in self.own_close.get(f, {}):
                        break
                j += 1
            self.next_change[i] = j
        return j

    def pieces(self, i, j):
        """Step 9 from row i to row j: (reason, None) or (None, [(p, q), ...])."""
        if self.kind != "commodity":
            return None, [(self.cs[i], self.cs[j])]
        if self.by_contract:
            if self.no_front[j] - self.no_front[i] or self.front[i] is None:
                return "no contract", None
            p = self.own_close.get(self.front[i], {}).get(self.ts[i])
            if p is None:
                return "no price for the front contract", None
            out = []
            while True:
                k = self._change_after(i)
                if k >= j:       # none is made on the day of the sale
                    break
                t = self.ts[k]
                out.append((p, self.own_close[self.front[i]][t]))
                p = self.own_close[self.front[k]][t]
                i = k
            q = self.own_close[self.front[i]].get(self.ts[j])
            if q is None:
                return "no price for the contract held", None
            out.append((p, q))
            return None, out
        if self.by_window:
            if self.window_days[self.ts[j]] - self.window_days[self.ts[i]]:
                return "may hold a change of contract", None
            return None, [(self.cs[i], self.cs[j])]
        return "no contract", None

    def usual(self, hold, a0, a1, as_of):
        """Mean result before costs of holding this name `hold` days."""
        if hold not in self.usual_cache:
            got = []
            ts, at, holes = self.ts, self.at, self.holes
            for i in range(bisect_left(ts, a0), bisect_right(ts, min(a1, as_of - hold))):
                s = ts[i]
                j = at.get(s + hold)
                if j is None or holes[j] != holes[i]:
                    continue
                if self.doubt(s - PAD, s + hold + PAD) is not None:
                    continue
                why, ps = self.pieces(i, j)
                if why is None:
                    got.append(grown(ps) - 1)
            self.usual_cache[hold] = (math.fsum(got) / len(got)
                                      if len(got) >= FEWEST_DAYS else None)
        return self.usual_cache[hold]


def grown(ps, k=None):
    r = 1.0
    for p, q in ps:
        r *= q / p if k is None else q * (1 - k / 2) / (p * (1 + k / 2))
    return r


# ------------------------------------------------------------------ the world

def figures(rows):
    """rows: (a, lead, hold)."""
    out = dict.fromkeys(("days", "mean", "error", "degrees", "t", "p", "calls",
                         "middle", "shareAhead", "worstTenth"))
    out["calls"] = len(rows)
    by_day = {}
    for a, lead, _ in rows:
        by_day.setdefault(a, []).append(lead)
    days = sorted(by_day)
    n = out["days"] = len(days)
    if not n:
        return out
    means = [math.fsum(by_day[a]) / len(by_day[a]) for a in days]
    mean = out["mean"] = math.fsum(means) / n
    longest = max(r[2] for r in rows)

    es = [m - mean for m in means]
    near = 0
    total = []
    for i, a in enumerate(days):
        lo = bisect_right(days, a - longest)
        hi = bisect_left(days, a + longest)
        near += hi - lo
        total.append(es[i] * math.fsum(es[lo:hi]))
    share = near / (n * n)
    if n > 1 and share < 0.5:
        v = math.fsum(total) / (1 - share)
        w = n / (n - 1) * math.fsum(e * e for e in es)
        v = max(v, w)
        out["error"] = math.sqrt(v) / n
        out["degrees"] = max(1.0, n * n / near - 1)
        if out["error"] > 0:
            out["t"] = mean / out["error"]
            out["p"] = t_upper(out["t"], out["degrees"])

    leads = sorted(r[1] for r in rows)
    c = len(leads)
    out["middle"] = leads[c // 2] if c % 2 else (leads[c // 2 - 1] + leads[c // 2]) / 2
    out["shareAhead"] = sum(1 for v in leads if v > 0) / c
    out["worstTenth"] = leads[c // 10]
    return out


class World:
    def __init__(self, raw):
        self.kind = raw["kind"]
        self.days = raw["days"]
        self.as_of = raw["asOf"]
        self.cash = raw.get("cash")
        self.names = {k: Name(v, self.kind, self.as_of) for k, v in raw["names"].items()}
        self.calls = raw["calls"]
        self.decided = [bisect_right(self.days, c["seenAt"]) - 1 for c in self.calls]
        having = [a for a in self.decided if a >= 0]
        self.a0 = min(having) if having else None
        self.a1 = max(having) if having else None
        self.group_cache = {}

    def follow(self, call, a):
        """Steps 1 to 10: (state, why, what is known of a bought call)."""
        as_of = self.as_of
        if a < 0:
            return "refused", "before the calendar starts", None
        nm = self.names.get(call["name"])
        if nm is None:
            return "refused", "no such name", None
        seen = call["seenAt"]
        if call.get("writtenAt") is not None and call["writtenAt"] > seen:
            return "refused", "written after it says it was seen", None
        i = bisect_right(nm.ts, a) - 1
        if i < 0:
            return "refused", "no price before it", None
        if a - nm.ts[i] > PATIENCE:
            return "refused", "not trading when it was seen", None

        f = (bisect_left(self.days, seen + HOUR) if self.kind == "coin"
             else bisect_right(self.days, seen))
        if f >= len(self.days) or f > as_of:
            return "open", "not started", None
        ie = bisect_left(nm.ts, f)
        if ie >= len(nm.ts) or nm.ts[ie] > f + PATIENCE:
            if f + PATIENCE > as_of and not nm.ended:
                return "open", "not started", None
            return "could not be bought", None, None
        e = nm.ts[ie]
        x = e + call["hold"]
        if x > as_of or x >= len(self.days):
            return "open", "not over", None

        j = bisect_left(nm.ts, x)
        if j < len(nm.ts):
            if nm.ts[j] > x + PATIENCE:
                return "refused", "hole in the prices", None
            last = nm.ts[j]
            how = "time" if last == x else "sold late"
        else:
            j = len(nm.ts) - 1
            g = nm.ts[j]
            if not (nm.ended or (as_of - g >= PATIENCE and as_of - x >= PATIENCE)):
                return "open", "no price yet", None
            last, how = x, "ended"
        if nm.holes[j] != nm.holes[ie]:
            return "refused", "hole in the prices", None
        kind = nm.doubt(a - PAD, last + PAD)
        if kind is not None:
            return "refused", "doubt: " + kind, None
        why, ps = nm.pieces(ie, j)
        if why is not None:
            return "refused", why, None
        return "bought", None, {
            "e": e, "last": last, "exit": how, "p": ps[0][0], "q": ps[-1][1],
            "changes": len(ps) - 1, "before": grown(ps) - 1,
            "after": grown(ps, nm.cost) - 1,
            "fell": nm.falls[j] > nm.falls[ie]}

    def cash_move(self, e, last):
        if self.cash is None:
            return 0.0
        if last >= len(self.cash):
            return None
        c0, c1 = self.cash[e], self.cash[last]
        return None if c0 is None or c1 is None else c1 / c0 - 1

    def member(self, nm, a, e, last):
        i = nm.at.get(e)
        if i is None:
            return None
        j = nm.at.get(last)
        if j is None:
            j = len(nm.ts) - 1
            if not nm.ended or nm.ts[j] > last or j <= i:
                return None
        if nm.holes[j] != nm.holes[i] or nm.doubt(a - PAD, last + PAD) is not None:
            return None
        why, ps = nm.pieces(i, j)
        return None if why is not None else grown(ps) - 1

    def group_move(self, name, a, e, last):
        key = (a, e, last)
        every = self.group_cache.get(key)
        if every is None:
            every = {}
            for k, nm in self.names.items():
                r = self.member(nm, a, e, last)
                if r is not None:
                    every[k] = r
            self.group_cache[key] = every
        got = [r for k, r in every.items() if k != name]
        return math.fsum(got) / len(got) if len(got) >= SMALLEST_GROUP else None

    def answer(self):
        calls = []
        counts = {"bought": 0, "could not be bought": 0, "refused": 0, "open": 0}
        reasons = {"refused": {}, "open": {}}
        exits = {"time": 0, "sold late": 0, "ended": 0}
        changes = falls = 0
        leads = {k: {"before": [], "after": []} for k in ("cash", "own", "group")}
        nothing = []
        for call, a in zip(self.calls, self.decided):
            state, why, got = self.follow(call, a)
            line = dict.fromkeys(("id", "state", "why", "a", "e", "last", "exit", "p", "q",
                                  "changes", "before", "after", "cash", "own", "group"))
            line.update(id=call["id"], state=state, why=why, a=a if a >= 0 else None)
            calls.append(line)
            counts[state] += 1
            hold = call["hold"]
            if state in reasons:
                reasons[state][why] = reasons[state].get(why, 0) + 1
            elif got is None:
                line["before"] = line["after"] = 0
                for k in leads:
                    leads[k]["before"].append((a, 0.0, hold))
                    leads[k]["after"].append((a, 0.0, hold))
                nothing.append((a, 0.0, hold))
            else:
                falls += got.pop("fell")
                line.update(got)
                exits[got["exit"]] += 1
                changes += got["changes"]
                e, last = got["e"], got["last"]
                line["cash"] = self.cash_move(e, last)
                line["own"] = self.names[call["name"]].usual(hold, self.a0, self.a1, self.as_of)
                line["group"] = self.group_move(call["name"], a, e, last)
                for k in leads:
                    if line[k] is not None:
                        for side in ("before", "after"):
                            leads[k][side].append((a, got[side] - line[k], hold))
                if line["cash"] is not None:
                    r = -1.0 if got["exit"] == "ended" else got["after"]
                    nothing.append((a, r - line["cash"], hold))
        whole = {"counts": counts, "refused": reasons["refused"], "open": reasons["open"],
                 "exits": exits, "changes": changes, "greatFalls": falls}
        for k, v in leads.items():
            whole[k] = {side: figures(rows) for side, rows in v.items()}
        whole["cashIfNothing"] = figures(nothing)
        return {"calls": calls, "whole": whole}


def main():
    raw = json.load(sys.stdin)
    if "worlds" in raw:
        out = {"outs": [World(w).answer() for w in raw["worlds"]]}
    else:
        out = World(raw).answer()
    json.dump(out, sys.stdout, allow_nan=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
