"""What happened to our picks: the second, independent program for the sums.

Written from research/proof/rules.md alone, without sight of the first program.
Reads one JSON object from stdin and prints the result to stdout.
No prices are fetched: everything comes from the input.
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from math import prod

UP = {1: 0.15, 5: 0.25, 21: 0.40, 63: 0.75}
RATIOS = (2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50)
HAIR = 0.000000001
WAIT = timedelta(minutes=30)
LATE = 5  # further sessions looked at, for the first price and for a window's end


def moment(text):
    t = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def by_ticker(rows, through):
    """Rows [ticker, day, ...] up to `through`, in order of day, under their ticker."""
    out = {}
    for row in sorted((r for r in rows if r[1] <= through), key=lambda r: r[1]):
        out.setdefault(row[0], []).append(row)
    return out


class Book:
    def __init__(self, data):
        through = data["through"]
        self.days = [s["day"] for s in data["sessions"]]
        self.opens = [moment(s["opens"]) for s in data["sessions"]]
        self.over = sum(d <= through for d in self.days)  # sessions [0, over) are over
        self.open_checked = data["openChecked"]
        self.payouts_held = data["payoutsHeld"]
        self.prices = data["prices"]
        self.renames = sorted((r for r in data["renames"] if r[2] <= through), key=lambda r: r[2])
        for field in ("splits", "payouts", "taken", "ends", "real"):
            setattr(self, field, by_ticker(data[field], through))


def follow(pick, book):
    days, over = book.days, book.over
    written = pick["written"][:10]

    names = [("", pick["symbol"])]  # (from day, name)
    for old, new, day in book.renames:
        if day > written and old == names[-1][1]:
            names.append((day, new))

    def held(day):
        return [name for since, name in names if since <= day][-1]

    def mine(table):
        rows = [r for name in {n for _, n in names} for r in table.get(name, []) if held(r[1]) == name]
        return sorted(rows, key=lambda r: r[1])

    # Where it ends: `ends` stand before `taken`, and min keeps the first of equals.
    stops = [(r[1], r[2]) for r in mine(book.ends)] + [(r[1], None) for r in mine(book.taken)]
    gone, why = min((s for s in stops if s[0] > written), key=lambda s: s[0], default=(None, None))

    def gone_by(i):
        return gone is not None and gone <= days[i]

    def price(i):
        none = (None, None)
        return none if gone_by(i) else book.prices.get(held(days[i]), {}).get(days[i]) or none

    out = {"list": pick["list"], "symbol": pick["symbol"], "state": "waiting", "gone": gone, "start": None,
           "page": pick["price"], "best": None, "worst": None, "newest": None, "doubt": [], "windows": None}

    # The first price.
    ready = moment(pick["written"]) + WAIT
    f = next((i for i, t in enumerate(book.opens) if t >= ready), len(days))
    looked = range(f, min(f + 1 + LATE, over))
    for s in looked:
        opening, close = price(s)
        if book.open_checked and opening is not None:
            first, at = opening, "open"
            break
        if close is not None:
            first, at = close, "close"
            break
    else:
        if len(looked) == 1 + LATE or any(gone_by(i) for i in looked):
            out["state"] = "not bought"
        return out
    out["state"] = "followed"
    out["start"] = {"day": days[s], "price": float(first), "at": at}

    # The price later, and the days in doubt.
    splits = [r for r in mine(book.splits) if r[1] > days[s]]
    payouts = [r for r in mine(book.payouts) if r[1] > days[s]] if book.payouts_held else []
    real = {r[1] for r in mine(book.real)}

    def factor(day):
        return prod((r[2] for r in splits if r[1] <= day), start=1.0)

    cash = [(r[1], r[2] * factor(r[1])) for r in payouts]
    begin = s if at == "open" else s + 1
    change, doubt, before = {}, set(), first  # change: session number -> change
    for i in range(begin, over):
        close = price(i)[1]
        if close is None:
            continue
        now = close * factor(days[i])
        change[i] = (now + sum(c for d, c in cash if d <= days[i])) / first - 1
        low, high = sorted((before, now))
        if low > 0 and days[i] not in real and any(0.98 * n <= high / low <= 1.02 * n for n in RATIOS):
            doubt.add(i)
        before = now

    out["doubt"] = [days[i] for i in sorted(doubt)]
    if change:
        for key, i in (("best", max(change, key=change.get)), ("worst", min(change, key=change.get)),
                       ("newest", max(change))):
            out[key] = [change[i], days[i]]

    def window(size):
        last = begin + size - 1
        ended = stopped = False
        reason = None
        if last < over:
            for i in range(last, min(last + 1 + LATE, over)):
                if gone_by(i):
                    ended, stopped, reason = True, True, why
                elif i in change:
                    ended, last = True, i
                if ended:
                    break
            else:
                if last + LATE < over:
                    ended = stopped = True
        own = [i for i in change if i <= last]

        def reached(test):
            return next((i for i in own if test(change[i])), None)

        def day(i):
            return None if i is None else days[i]

        line = UP[size]
        up = reached(lambda c: c >= line - HAIR)
        down = reached(lambda c: c <= 1 / (1 + line) - 1 + HAIR)
        plain = reached(lambda c: c <= -line + HAIR)
        end = [None, None]
        if ended:
            end = [change[own[-1]], days[own[-1]]] if own else [0.0, None]
        return {"over": ended, "end": end, "up": day(up), "down": day(down), "plainDown": day(plain),
                "first": None if up is None or down is None else "up" if up < down else "down",
                "gaveBack": ended and up is not None and end[0] < line / 2,
                "doubt": any(i in doubt for i in own),
                "stopped": stopped, "nothing": stopped and reason is None}

    out["windows"] = {str(size): window(size) for size in UP}
    return out


def tally(picks, size):
    """One cell of the table: one list, one window."""
    rows = [(p["symbol"], p["windows"][size]) for p in picks if p["state"] == "followed"]
    early = [w for _, w in rows if not w["over"]]
    sure = [(sym, w) for sym, w in rows if w["over"] and not w["doubt"]]

    def count(test):
        return sum(bool(test(w)) for _, w in sure)

    def stocks(test):
        return len({sym for sym, w in sure if test(w)})

    return {
        "picks": len(picks),
        "notBought": sum(p["state"] == "not bought" for p in picks),
        "waiting": sum(p["state"] == "waiting" for p in picks),
        "tooEarly": len(early),
        "doubt": sum(w["over"] and w["doubt"] for _, w in rows),
        "n": len(sure),
        "up": count(lambda w: w["up"]),
        "down": count(lambda w: w["down"]),
        "plainDown": count(lambda w: w["plainDown"]),
        "both": count(lambda w: w["up"] and w["down"]),
        "upFirst": count(lambda w: w["first"] == "up"),
        "neither": count(lambda w: not w["up"] and not w["down"]),
        "gaveBack": count(lambda w: w["gaveBack"]),
        "stopped": count(lambda w: w["stopped"]),
        "downAtNothing": count(lambda w: w["down"] or w["nothing"]),
        "alreadyUp": sum(bool(w["up"]) and not w["doubt"] for w in early),
        "alreadyDown": sum(bool(w["down"]) and not w["doubt"] for w in early),
        "stocks": stocks(lambda w: True),
        "stocksUp": stocks(lambda w: w["up"]),
        "stocksDown": stocks(lambda w: w["down"]),
    }


def main():
    data = json.load(sys.stdin)
    book = Book(data)
    picks = [follow(p, book) for p in data["picks"]]
    lists = {}
    for p in picks:
        lists.setdefault(p["list"], []).append(p)
    table = {name: {str(size): tally(group, str(size)) for size in UP} for name, group in lists.items()}
    print(json.dumps({"picks": picks, "table": table}))


if __name__ == "__main__":
    main()
