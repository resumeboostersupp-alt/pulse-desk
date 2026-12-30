"""The bench's second program, written from research/buytest/bench-rules.md alone. Plain Python 3.9, nothing installed.

  python3 -I bench.py < world.json > out.json      one world gives one answer; {"worlds": [...]} gives {"outs": [...]}
  price(world)                                     calls on stocks and funds, and the whole
  close_market(kind, rows, seenAt, hold, cost, front=None, contracts=None)     markets with closes only
  bet(...), pair(first, second), resting_fills(...)                            bets

Step numbers in the comments are those of the page. In a call's answer a field is filled once its step has been passed.
"""
import json
import math
import sys
from datetime import date, datetime, timezone

MINUTE = 60 * 1000
STATES = ("bought", "could not be bought", "refused", "open")
FIELDS = ("why", "a", "e", "entryKind", "last", "exit", "p", "q", "k", "thin", "sizeKnown", "before", "after", "afterNothing",
          "afterTakeover", "spy", "like", "likeIds", "cash")
T, OPEN, HIGH, LOW, CLOSE, TRADED, SHARES = range(7)  # the places in a stored row

class Stop(Exception):
    """A call that ends early: its state and the reason."""

def middle(values):
    s, n = sorted(values), len(values)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2

def newest_row(name, hi, lo=0):
    """The newest row with lo <= session <= hi, or None."""
    for t in range(hi, lo - 1, -1):
        if t in name["by"]: return name["by"][t]
    return None

# ---- one call on a stock or fund ----

def last_close_known(days, seen):
    """Step 1."""
    known = [t for t, day in enumerate(days) if day[2] <= seen]
    if not known: raise Stop("refused", "before the calendar starts")
    return known[-1]

def refuse_early(w, call, a):
    """Step 2, the first that fits."""
    name, spy, asks = w["names"].get(call["name"]), w["names"][w["spy"]], call.get("asks")
    if name is None: raise Stop("refused", "no such name")
    if call.get("writtenAt") is not None and call["writtenAt"] > call["seenAt"]:
        raise Stop("refused", "written after it says it was seen")
    if asks and asks["t"] < len(w["days"]):  # a price past the calendar's end cannot be from before
        moment = w["days"][asks["t"]][1 if asks["at"] == "open" else 2] if asks["t"] >= 0 else -math.inf
        if moment < call["seenAt"]: raise Stop("refused", "asks for a price from before it was seen")
    if call.get("likeAsOf") is not None and call["likeAsOf"] > a: raise Stop("refused", "like names chosen with later prices")
    if name["basis"] != spy["basis"]: raise Stop("refused", "dividends on one side only")
    row = newest_row(name, a)
    if row is None: raise Stop("refused", "no price before it")
    if a - row[T] > 5: raise Stop("refused", "not trading when it was seen")

def dividends_count(name, spy, hold):
    """Step 3: are dividends added to both sides?"""
    if name["basis"] == "dividends in" and spy["basis"] == "dividends in": return False
    if hold <= 63 and name["kind"] != "fund-other": return False
    if name["divs"] is None or spy["divs"] is None: raise Stop("refused", "dividends not held")
    return True

def first_session(days, seen, as_of):
    """Step 4."""
    for t, day in enumerate(days):
        if day[1] >= seen + 30 * MINUTE:
            if t <= as_of: return t
            break
    raise Stop("open", "not started")

def buy(name, f, as_of):
    """Step 5: the session, the price, and whether it was an open or a close."""
    for e in range(f, f + 6):
        row = name["by"].get(e)
        if row: return (e, row[OPEN], "open") if row[OPEN] is not None else (e, row[CLOSE], "close")
    if f + 5 > as_of and not name["ended"]: raise Stop("open", "not started")
    raise Stop("could not be bought", None)

def stop_or_target(name, call, e, p, kind, x):
    """Step 7: (session, price, how, sold at an open?) or None."""
    stop = None if call.get("stop") is None else p * (1 - call["stop"])
    target = None if call.get("target") is None else p * (1 + call["target"])
    for s in range(e if kind == "open" else e + 1, x + 1):
        row = name["by"].get(s)
        if not row: continue
        if s > e and row[OPEN] is not None:
            if stop is not None and row[OPEN] <= stop: return s, row[OPEN], "stop at the open", True
            if target is not None and row[OPEN] >= target: return s, row[OPEN], "target at the open", True
        low = row[LOW] if row[LOW] is not None else row[CLOSE]
        high = row[HIGH] if row[HIGH] is not None else row[CLOSE]
        if stop is not None and low <= stop: return s, stop, "stop", False
        if target is not None and high >= target: return s, target, "target", False
    return None

def sell_in_time(name, x, as_of):
    """Step 8: (last session, price, how, sold at an open?, last session whose dividends the holder gets)."""
    if x in name["by"]: return x, name["by"][x][CLOSE], "time", False, x
    for s in range(x + 1, as_of + 1):
        row = name["by"].get(s)
        if row:
            at_open = row[OPEN] is not None
            return s, row[OPEN] if at_open else row[CLOSE], "sold late", at_open, s
    g = newest_row(name, x)
    if name["ended"] or (as_of - g[T] >= 5 and as_of - x >= 5): return x, g[CLOSE], "ended", False, g[T]
    raise Stop("open", "no price yet")

def doubt(name, a, last):
    """Step 9: the kind of the earliest doubt from a-2 to last+2, or None."""
    near = [d for d in name["doubts"] if a - 2 <= d[0] <= last + 2]
    return min(near, key=lambda d: d[0])[1] if near else None

def usual_dollars(name, a):
    """The middle of close x shares over the rows of sessions a-19 to a; None with fewer than 15."""
    if a not in name["dollars"]:
        rows = [name["by"][t] for t in range(a - 19, a + 1) if t in name["by"]]
        x = [r[CLOSE] * r[SHARES] for r in rows if r[SHARES] is not None and r[CLOSE] * r[SHARES] > 0]
        name["dollars"][a] = middle(x) if len(x) >= 15 else None
    return name["dollars"][a]

def cost_of(name, a, sizes):
    """Steps 10 and 11: one round trip, and whether the name is too thin. Without sizes only the price is asked."""
    k = 0.01 if newest_row(name, a)[TRADED] < 5 else 0.005
    if not sizes: return k, False
    d = usual_dollars(name, a)
    if d is None or d < 5e6: k = max(k, 0.01)
    if d is not None and d < 20e6: k = max(k, 0.0075)
    if d is None or d < 250e3: k = max(k, 0.02)
    return k, d is None or 10000 > 0.01 * d

def dividends(name, e, upto):
    return sum(amount for t, amount in name["divs"] if e < t <= upto)

def after_cost(p, q, v, k):
    """Step 12."""
    return (q * (1 - k / 2) + v) / (p * (1 + k / 2)) - 1

def held_spy(spy, e, kind, last, at_open, count):
    """Step 13, SPY."""
    first, end = spy["by"].get(e), spy["by"].get(last)
    p = first and first[OPEN if kind == "open" else CLOSE]
    q = end and end[OPEN if at_open else CLOSE]
    if p is None or q is None: raise Stop("refused", "no SPY price")
    return (q + (dividends(spy, e, last) if count else 0)) / p - 1

def swing_at(name, a):
    """like.ts swingAt: the spread of the daily log moves of the 60 sessions to a; None with fewer than 40."""
    if a not in name["swings"]:
        by, moves = name["by"], []
        for t in range(max(1, a - 59), a + 1):
            if t in by and t - 1 in by and by[t][CLOSE] > 0 and by[t - 1][CLOSE] > 0:
                moves.append(math.log(by[t][CLOSE] / by[t - 1][CLOSE]))
        n, s, q = len(moves), sum(moves), sum(r * r for r in moves)
        name["swings"][a] = math.sqrt(max(0.0, (q - s * s / n) / (n - 1))) if n >= 40 else None
    return name["swings"][a]

def tradeable(name, a):
    """like.ts tradeable: a close that day, 5 dollars or more as traded, usual dollars of a million or more."""
    row, d = name["by"].get(a), usual_dollars(name, a)
    return bool(row) and row[CLOSE] > 0 and row[TRADED] >= 5 and d is not None and d >= 1e6

def like_names(names, who, a):
    """like.ts likeAt: up to five names of the same sector, nearest in usual dollars and swing; None under three.
    Only names on the same basis of prices are looked at."""
    me = names[who]
    if not me["sector"] or me["sector"] == "not stated" or not tradeable(me, a) or not swing_at(me, a): return None
    near = []
    for other, it in names.items():
        if other == who or it["basis"] != me["basis"] or it["sector"] != me["sector"]: continue
        if not tradeable(it, a) or not swing_at(it, a): continue
        x = abs(math.log(usual_dollars(it, a)) - math.log(usual_dollars(me, a))) / math.log(3)
        y = abs(math.log(swing_at(it, a)) - math.log(swing_at(me, a))) / math.log(1.5)
        if x <= 2 and y <= 2: near.append((x + y, other, max(x, y)))
    near.sort()
    tight = [z for z in near if z[2] <= 1]
    use = tight if len(tight) >= 3 else near
    return [z[1] for z in use[:5]] if len(use) >= 3 else None

def held_like(name, a, e, kind, last, at_open, count):
    """Step 13, one like name; None when it drops out. Its dividends run to the session it is priced at."""
    if count and name["divs"] is None: return None
    first = name["by"].get(e)
    p = first and first[OPEN if kind == "open" else CLOSE]
    if p is None or doubt(name, a, last) is not None: return None
    end = name["by"].get(last)
    if end:
        q = end[OPEN if at_open else CLOSE]
    else:
        end = newest_row(name, last, e + 1)
        q = end and end[CLOSE]
    if q is None: return None
    return (q + (dividends(name, e, end[T]) if count else 0)) / p - 1

def held_cash(w, e, last):
    if w["cash"] is None: return None
    gone = date.fromisoformat(w["days"][last][0]) - date.fromisoformat(w["days"][e][0])
    return (1 + w["cash"]) ** (gone.days / 365) - 1

def follow(w, call, out):
    """Steps 1 to 13 for one call, writing into `out`. Returns the dividends counted, for the whole."""
    days, as_of, sizes = w["days"], w["asOf"], w.get("sizesHeld") is not False
    a = out["a"] = last_close_known(days, call["seenAt"])
    refuse_early(w, call, a)
    name, spy = w["names"][call["name"]], w["names"][w["spy"]]
    count = dividends_count(name, spy, call["hold"])
    f = first_session(days, call["seenAt"], as_of)
    e, p, kind = out["e"], out["p"], out["entryKind"] = buy(name, f, as_of)
    x = max(e + call["hold"] - 1, e if kind == "open" else e + 1)  # step 6
    if x > as_of or x >= len(days): raise Stop("open", "not over")
    met = stop_or_target(name, call, e, p, kind, x)
    last, q, how, at_open, upto = met + (met[0],) if met else sell_in_time(name, x, as_of)
    out["last"], out["q"], out["exit"] = last, q, how
    for who, words in ((name, "doubt: "), (spy, "SPY doubt: ")):
        found = doubt(who, a, last)
        if found is not None: raise Stop("refused", words + found)
    k, out["thin"] = cost_of(name, a, sizes)
    out["k"] = k
    out["spy"] = held_spy(spy, e, kind, last, at_open, count)
    out["sizeKnown"] = sizes  # from here on the call is bought
    v = dividends(name, e, upto) if count else 0
    out["before"] = (q + v) / p - 1
    out["after"] = out["afterNothing"] = after_cost(p, q, v, k)
    if how == "ended":
        out["afterNothing"] = -1
        if name["takeover"] is not None:
            out["afterTakeover"] = after_cost(p, name["takeover"], v, k)
    ids = out["likeIds"] = like_names(w["names"], call["name"], a) if sizes else None
    left = [r for r in (held_like(w["names"][i], a, e, kind, last, at_open, count) for i in ids or []) if r is not None]
    out["like"] = sum(left) / len(left) if len(left) >= 3 else None
    out["cash"] = held_cash(w, e, last)
    return v

def one_call(w, call):
    out = dict({"id": call["id"], "state": "bought"}, **{field: None for field in FIELDS})
    out["thin"], v = False, 0
    try:
        v = follow(w, call, out)
    except Stop as end:
        out["state"], out["why"] = end.args
        if out["state"] == "could not be bought":
            out["before"] = out["after"] = out["afterNothing"] = 0
    return out, v

# ---- the whole ----

def beta_part(x, y, a, b):
    """Regularised incomplete beta I_x(a, b), y = 1 - x, by its continued fraction (Lentz's way)."""
    if x <= 0 or y <= 0: return 0.0 if x <= 0 else 1.0
    if x > (a + 1) / (a + b + 2): return 1 - beta_part(y, x, b, a)
    tiny = 1e-300
    c, d = 1.0, 1 / ((1 - (a + b) * x / (a + 1)) or tiny)
    h = d
    for m in range(1, 100000):
        for top in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                    -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1 / ((1 + top * d) or tiny)
            c = (1 + top / c) or tiny
            h *= c * d
        if abs(c * d - 1) < 1e-15: break
    front = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(y)
    return math.exp(front) * h / a

def t_upper(t, degrees):
    """The chance that Student's t is above t."""
    whole = degrees + t * t
    tail = beta_part(degrees / whole, t * t / whole, degrees / 2, 0.5) / 2
    return tail if t >= 0 else 1 - tail

def day_means(pairs):
    """[(a, value)] to the days in order and each day's mean."""
    by_day = {}
    for a, value in pairs:
        by_day.setdefault(a, []).append(value)
    days = sorted(by_day)
    return days, [sum(by_day[a]) / len(by_day[a]) for a in days]

def stat(cases):
    """cases: [(a, hold, lead)]. None where there are no calls; error, t and p are None where they cannot be had."""
    if not cases: return None
    days, means = day_means([(a, lead) for a, _, lead in cases])
    n, longest = len(days), max(hold for _, hold, _ in cases)
    mean = sum(means) / n
    off = [m - mean for m in means]
    pairs, total = 0, 0.0
    for i in range(n):
        for j in range(n):
            if abs(days[i] - days[j]) < longest:
                pairs += 1
                total += off[i] * off[j]
    error, t, p, share = None, None, None, pairs / n ** 2
    if n > 1 and share < 0.5:  # otherwise too few separate stretches for an error
        error = math.sqrt(max(n / (n - 1) * sum(x * x for x in off), total / (1 - share))) / n
    degrees = max(1, n ** 2 / pairs - 1)
    if error:
        t = mean / error
        p = t_upper(t, degrees)
    leads = sorted(lead for _, _, lead in cases)
    return {"days": n, "mean": mean, "error": error, "degrees": degrees, "t": t, "p": p, "calls": len(leads),
            "middle": middle(leads), "shareAhead": sum(x > 0 for x in leads) / len(leads),
            "worstTenth": leads[len(leads) // 10]}

def gone_cost(cases):
    """cases: [(a, p, q, v, spy)], or [(a, None...)] for a call that could not be bought. With u = 1 + k/2 a call's lead
    after costs is ((2q + v) / p) / u - (q / p + 1 + spy), so the mean is 0 at one u, found without searching."""
    if not cases: return None
    gain = day_means([(a, 0 if p is None else (2 * q + v) / p) for a, p, q, v, _ in cases])[1]
    line = day_means([(a, 0 if p is None else q / p + 1 + spy) for a, p, q, _, spy in cases])[1]
    return 2 * (sum(gain) / sum(line) - 1) if sum(gain) > sum(line) else None

def tally(words):
    return {word: words.count(word) for word in sorted(set(words))}

def price(world):
    """The whole of a world: every call, then the figures over them all. Rows after asOf are left out here, once."""
    names = {key: dict(it, by={row[T]: row for row in it["rows"] if row[T] <= world["asOf"]}, dollars={}, swings={})
             for key, it in world["names"].items()}
    w = dict(world, names=names)
    done = [(call,) + one_call(w, call) for call in world["calls"]]
    counted = [z for z in done if z[1]["state"] in ("bought", "could not be bought")]
    whole = {"counts": {s: sum(o["state"] == s for _, o, _ in done) for s in STATES}}
    whole["sizeNotKnown"] = sum(o["sizeKnown"] is False for _, o, _ in done)
    for state in ("refused", "open"):
        whole[state] = tally([o["why"] for _, o, _ in done if o["state"] == state])
    for against in ("spy", "like", "cash"):
        whole[against] = {}
        for when in ("before", "after"):
            whole[against][when] = stat([(o["a"], call["hold"], o[when] - (o[against] or 0)) for call, o, _ in counted
                                         if o["state"] != "bought" or o[against] is not None])
    whole["goneCost"] = gone_cost([(o["a"], o["p"], o["q"], v, o["spy"]) for _, o, v in counted])
    return {"calls": [o for _, o, _ in done], "whole": whole}

# ---- markets with closes only ----

def close_market(kind, rows, seenAt, hold, cost, front=None, contracts=None):
    """kind "coin", "currency" or "commodity"; rows [[atMs, close, contract or null], ...]; cost one round trip (0.01).
    A commodity also needs front, {atMs: contract} or [[atMs, contract], ...], and contracts,
    {contract: [[atMs, close], ...]}; when contracts is left out the closes are taken from the rows themselves.
    Gives {state, why, first, last (their atMs), p, q, rolls, before, after}; p is of the first contract, q of the last."""
    out = dict.fromkeys(("why", "first", "last", "p", "q", "before", "after"))
    out.update(state="bought", rolls=0)
    try:
        walk_closes(kind, rows, seenAt, hold, cost, front, contracts, out)
    except Stop as end:
        out["state"], out["why"] = end.args
    return out

def walk_closes(kind, rows, seen, hold, cost, front, contracts, out):
    if kind == "commodity":
        if front is None: raise Stop("refused", "no front contract")
        front = {int(at): c for at, c in (front.items() if isinstance(front, dict) else front)}
        if contracts is None:
            contracts = {}
            for at, close, contract in rows:
                contracts.setdefault(contract, []).append([at, close])
        closes = {c: {r[0]: r[1] for r in own if r[1] is not None} for c, own in contracts.items()}
    else:  # one thing with one line of closes: the same walk, never a change of contract
        closes, front = {"": {r[0]: r[1] for r in rows if r[1] is not None}}, {r[0]: "" for r in rows}
    days = sorted({r[0] for r in rows if r[1] is not None})
    later = [i for i, at in enumerate(days) if (at >= seen + 60 * MINUTE if kind == "coin" else at > seen)]
    if not later: raise Stop("open", "not started")
    i, end = later[0], later[0] + hold
    if end >= len(days): raise Stop("open", "not over")
    held_days = days[i:end + 1]
    if kind == "commodity" and (any(front.get(at) is None for at in held_days) or
                                any(r[2] is None for r in rows if days[i] <= r[0] <= days[end])):
        raise Stop("refused", "no contract")
    held = front[days[i]]
    start = closes.get(held, {}).get(days[i])
    if start is None: raise Stop("refused", "no price for the front contract")
    out["first"], out["p"], before, after = days[i], start, 1.0, 1.0
    for at in held_days[1:]:
        new = front[at]
        if new != held and at in closes[held] and at in closes.get(new, {}):
            before *= closes[held][at] / start
            after *= 1 + after_cost(start, closes[held][at], 0, cost)
            held, start, out["rolls"] = new, closes[new][at], out["rolls"] + 1
    q = closes[held].get(days[end])
    if q is None: raise Stop("open", "no price yet")
    out["last"], out["q"] = days[end], q
    out["before"] = before * (q / start) - 1
    out["after"] = after * (1 + after_cost(start, q, 0, cost)) - 1

# ---- bets ----

def leg_fee(venue, p, rate, shares):
    """bets-strategy.ts legFee: the fee a share, for an order of `shares`. rate None: not known."""
    if not 0 < p < 1 or not shares > 0: return 0.0
    if venue == "kalshi":
        r = rate if rate is not None and 0 <= rate <= 0.2 else 0.07
        return max(0, math.ceil(r * shares * p * (1 - p) * 100 - 1e-9)) / 100 / shares
    r = 0.05 if rate is None else rate if 0 < rate < 1 else 0
    return math.floor(shares * r * p * (1 - p) * 1e5 + 1e-6 + 0.5) / 1e5 / shares

def bet(quotes, seenAt, side, venue, rate=None, settled=None, bills=None, most=100):
    """quotes [[atMs, bid, ask, bidShares or null, askShares or null], ...] in order; side "yes" or "no"; venue "kalshi" or
    another; rate the market's fee rate; settled None or [atMs, 1 if Yes won else 0]; bills the yearly bill rate.
    Gives {state "bought" | "refused" | "open", why, at, price, shares, group, filled, fee (a share), result (a share),
    overCost (result over price and fee), lead (that less bills)}."""
    out = dict.fromkeys(("why", "at", "price", "shares", "group", "fee", "result", "overCost", "lead"))
    out.update(state="refused", filled=False)
    good = [z for z in quotes if seenAt <= z[0] <= seenAt + 60 * MINUTE and z[1] is not None and z[2] is not None
            and z[1] <= z[2]]
    there = good[0][4 if side == "yes" else 3] if good else 0
    if there is not None and there <= 0:
        out["why"] = "no price"
        return out
    out["at"], out["price"] = good[0][0], good[0][2] if side == "yes" else 1 - good[0][1]
    out["shares"], out["filled"] = most if there is None else min(most, there), there is not None
    out["group"] = "size not known" if there is None else None
    out["fee"] = leg_fee(venue, out["price"], rate, out["shares"])
    if settled is None:
        out["state"], out["why"] = "open", "not settled"
        return out
    out["state"] = "bought"
    out["result"] = (settled[1] if side == "yes" else 1 - settled[1]) - out["price"] - out["fee"]
    against_bills(out, out["price"] + out["fee"], settled[0], bills)
    return out

def against_bills(out, cost, settled_at, bills):
    day = [datetime.fromtimestamp(ms / 1000, timezone.utc).date() for ms in (out["at"], settled_at)]
    if cost <= 0: return  # nothing was paid, so there is no result over cost
    out["overCost"] = out["result"] / cost
    if bills is not None:
        out["lead"] = out["overCost"] - ((1 + bills) ** ((day[1] - day[0]).days / 365) - 1)

def pair(first, second):
    """Two halves, each a dict of bet()'s arguments: as many shares as the smaller has, fees worked again on that size.
    The pair's money lies from the first purchase to the later settlement."""
    halves = [bet(**first), bet(**second)]
    if any(h["why"] == "no price" for h in halves): return {"state": "refused", "why": "no pair", "halves": halves}
    shares = min(h["shares"] for h in halves)
    halves = [bet(**dict(z, most=shares)) for z in (first, second)]
    out = {"state": "bought", "why": None, "at": min(h["at"] for h in halves), "shares": shares,
           "filled": all(h["filled"] for h in halves), "halves": halves, "result": None, "overCost": None, "lead": None}
    out["group"] = None if out["filled"] else "size not known"
    if any(h["state"] == "open" for h in halves): return dict(out, state="open", why="not settled")
    out["result"] = sum(h["result"] for h in halves)
    against_bills(out, sum(h["price"] + h["fee"] for h in halves),
                  max(z["settled"][0] for z in (first, second)), first.get("bills"))
    return out

def resting_fills(side, at_price, placedAt, trades):
    """trades [[atMs, Yes price], ...]. When a resting order fills: the first later trade under its price, else None."""
    for at, yes in trades:
        if at > placedAt and (yes < at_price if side == "yes" else yes > 1 - at_price): return at
    return None

if __name__ == "__main__":
    given = json.load(sys.stdin)
    answer = {"outs": [price(one) for one in given["worlds"]]} if "worlds" in given else price(given)
    json.dump(answer, sys.stdout, allow_nan=False)
