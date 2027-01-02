# fund1: the second program. It reads the same made-up tables as the first (src/lib/funds/), straight from the register entry
# 2026-12-30-fund1-what-funds-hold and without looking at the first one's code: which report counts, the units, the shares told
# twice, splits, new numbers, changes between two quarter ends, the lists. scripts/fund1-suite.test.mjs lays the two side by side.
#   python3 scripts/fund1-second.py <folder of the earlier quarter> <folder of the later> <store numbers.json> <quarter a> <quarter b> [basis.json]
# fund2: the same comparison on the stored packs, with a reader of its own (the raw tables are not kept):
#   python3 scripts/fund1-second.py see|packs <folder with a-*.json, b-*.json, refs-a.json, refs-b.json; for packs basis.json>
# fund2b (2027-01-02-fund2b-changes-read-right): it first says, by a rule of its own, which splits and new numbers it sees
# ("see", or no basis.json); the job settles that against the first program's; then it works out the changes on what is settled.
import base64
import collections
import glob
import json
import os
import statistics
import sys
import zlib

MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()


def day(text):
    d, m, y = text.split("-")
    return "%s-%02d-%s" % (y, MONTHS.index(m) + 1, d)


def table(folder, name):
    with open(folder + "/" + name + ".tsv", encoding="utf-8") as f:
        lines = f.read().split("\n")
    head = lines[0].split("\t")
    return [dict(zip(head, line.split("\t"))) for line in lines[1:] if line]


def load(folder, quarter):
    reports = {}
    for r in table(folder, "SUBMISSION"):
        if day(r["PERIODOFREPORT"]) == quarter:
            reports[r["ACCESSION_NUMBER"]] = {"acc": r["ACCESSION_NUMBER"], "cik": str(int(r["CIK"])), "filed": day(r["FILING_DATE"]), "form": r["SUBMISSIONTYPE"], "names": [], "lines": []}
    for r in table(folder, "COVERPAGE"):
        if r["ACCESSION_NUMBER"] in reports:
            reports[r["ACCESSION_NUMBER"]]["file"] = r["FORM13FFILENUMBER"]
    for r in table(folder, "OTHERMANAGER2"):
        if r["ACCESSION_NUMBER"] in reports:
            reports[r["ACCESSION_NUMBER"]]["names"].append((r["CIK"].lstrip("0"), r["FORM13FFILENUMBER"]))
    for r in table(folder, "INFOTABLE"):
        if r["ACCESSION_NUMBER"] in reports and r["SSHPRNAMTTYPE"] == "SH" and not r["PUTCALL"] and int(r["SSHPRNAMT"]) > 0:
            reports[r["ACCESSION_NUMBER"]]["lines"].append((r["CUSIP"], int(r["SSHPRNAMT"]), int(r["VALUE"])))
    # the first holdings report of each manager
    first = {}
    for r in sorted(reports.values(), key=lambda x: (x["filed"], x["acc"])):
        if r["form"] == "13F-HR" and r["cik"] not in first:
            first[r["cik"]] = r
    for r in first.values():
        r["shares"], r["value"], r["each"] = collections.Counter(), collections.Counter(), collections.defaultdict(set)
        for k, sh, val in r["lines"]:
            r["shares"][k] += sh
            r["value"][k] += val
            r["each"][k].add(sh)
        for k, sh in r["shares"].items():
            r["each"][k].add(sh)
    return first


def doubles(first):
    out = {}
    have = [r for r in first.values() if r["shares"]]

    def same(a, b):
        return sum(1 for k, sh in b["shares"].items() if sh in a["each"].get(k, ()))

    for a in sorted(have, key=lambda x: (x["filed"], x["acc"])):
        for cik, file in a["names"]:
            b = next((r for r in have if cik and r["cik"] == cik), None) or next((r for r in have if file and r.get("file") == file), None)
            if b is None or b is a or b["cik"] in out or out.get(a["cik"]) == b["cik"]:
                continue
            n = same(a, b)
            if n >= 3 and n * 100 >= 80 * len(b["shares"]):
                out[b["cik"]] = a["cik"]
    long = [r for r in have if len(r["shares"]) >= 20]
    for i, x in enumerate(long):
        for y in long[i + 1:]:
            child, main = max((x, y), (y, x), key=lambda p: (-len(p[0]["shares"]), p[0]["filed"], int(p[0]["cik"])))
            if child["cik"] in out or main["cik"] in out:
                continue
            if same(main, child) * 100 >= 90 * len(child["shares"]):
                out[child["cik"]] = main["cik"]
    return out


def prices(funds, factor):
    each = collections.defaultdict(list)
    for r in funds:
        if factor[r["cik"]]:
            for k, sh in r["shares"].items():
                if r["value"][k] > 0:
                    each[k].append(r["value"][k] * factor[r["cik"]] / sh)
    return {k: statistics.median(v) for k, v in each.items() if len(v) >= 3}


def units(funds):
    stated = {r["cik"]: 1000.0 if r["filed"] < "2023-01-03" else 1.0 for r in funds}
    ref, factor = prices(funds, stated), None
    for _ in range(2):
        factor = {}
        for r in funds:
            s = stated[r["cik"]]
            l = [r["value"][k] * s / sh / ref[k] for k, sh in r["shares"].items() if k in ref and r["value"][k] > 0]
            m = statistics.median(l) if len(l) >= 5 else None
            factor[r["cik"]] = s if m is None or 0.5 <= m <= 2 else s / 1000 if 500 <= m <= 2000 else s * 1000 if 1 / 2000 <= m <= 1 / 500 else None
        if _ == 0:
            ref = prices(funds, factor)
    return factor, ref


def quarter(folder, q, no):
    first = load(folder, q)
    twice = doubles(first)
    funds = [r for r in first.values() if r["cik"] not in twice]
    factor, ref = units(funds)
    out = {}
    for r in funds:
        f = factor[r["cik"]]
        book = {}
        for k, sh in r["shares"].items():
            v = r["value"][k]
            far = bool(f and k in ref and v > 0 and not 0.2 <= v * f / sh / ref[k] <= 5)
            book[no[k]] = (sh, v, far)
        out[r["cik"]] = book
    return out, {no[k]: p for k, p in ref.items()}, twice, factor


def fit(book, clear):
    """A report whose unit is clear and of whose stocks at most a tenth are far off."""
    return clear and 10 * sum(1 for x in book.values() if x[2]) <= len(book)


def near(x, y):
    return 0.9 * y <= x <= 1.1 * y


def seen(a, pa, b, pb):
    """Splits from the middle ratio and the price, new numbers from ratios that lie close together. No exact ratio is looked for."""
    both = [c for c in a if c in b]
    ratios, who, kept = collections.defaultdict(list), collections.defaultdict(list), collections.Counter()
    for c in both:
        for s, x in a[c].items():
            who[s].append(c)
            y = b[c].get(s)
            if y:
                kept[s] += 1
                if not x[2] and not y[2]:
                    ratios[s].append(y[0] / x[0])
    split = {}
    for s, r in ratios.items():
        if len(r) < 10 or s not in pa or s not in pb or sum(1 for x in r if abs(x - 1) <= 0.001) >= 0.05 * len(r):
            continue
        m, price = statistics.median(r), pb[s] / pa[s]
        if ((m >= 1.2 and price <= 1 / 1.2) or (m <= 1 / 1.2 and price >= 1.2)) and 0.5 <= price * m <= 2:
            split[s] = m
    link = {}
    for s, l in who.items():
        if len(l) < 10 or 10 * kept[s] > len(l):
            continue
        then, had = collections.defaultdict(list), collections.Counter()
        for c in l:
            had.update(a[c].keys())
            if not a[c][s][2]:
                for t, y in b[c].items():
                    if t not in a[c] and not y[2]:
                        then[t].append(y[0] / a[c][s][0])
        best = (0, 0, 0)
        for t, r in then.items():
            if len(r) < 10 or 4 * len(r) < len(l) - had[t]:
                continue
            m = statistics.median(r)
            n = sum(1 for x in r if near(x, m))
            if 3 * n >= len(r) and (n, -t) > best[:2]:
                best = (n, -t, m)
        if best[0]:
            link[s] = (-best[1], best[2])
    link.update(changing_over(a, b, pb, both, who, link))
    return dict(split=split, link=link)


def changing_over(a, b, pb, both, who, gone):
    """2027-01-02-fund2b-number-changing-over: a number some managers use already for what the others still hold under another."""
    came, out, followers = collections.defaultdict(list), {}, {t for t, _ in gone.values()}
    for c in both:
        for t in b[c].keys() - a[c].keys():
            if not b[c][t][2]:
                came[t].append(c)
    for t, l in came.items():
        if len(l) < 10 or 10 * len(who.get(t, ())) > len(l) or t in followers or t not in pb:
            continue
        left = collections.Counter(s for c in l for s in a[c].keys() - b[c].keys() if not a[c][s][2] and s not in gone)
        best = (0, 0, 0)
        for s, n in left.items():
            if n < 10 or 2 * n < len(l) or s not in pb:
                continue
            r = [b[c][t][0] / a[c][s][0] for c in l if s in a[c] and s not in b[c] and not a[c][s][2]]
            m = statistics.median(r)
            close = sum(1 for x in r if near(x, m))
            if 2 * close >= len(r) and near(pb[t] * m, pb[s]) and (close, -s) > best[:2]:
                best = (close, -s, 1 / m)
        if best[0]:
            out[t] = (-best[1], best[2])
    return out


def compare(a, pa, b, pb, basis):
    split, renamed, unclear = {int(s): f for s, f in basis["factor"]}, {s: (t, f) for s, t, f in basis["renamed"]}, set(basis["unclear"])
    followers = {t for t, _ in renamed.values()}

    def turn(books, earlier):
        out = {}
        for c, book in books.items():
            new = {}
            for s, (sh, v, far) in book.items():
                t, f = renamed[s] if s in renamed else (s, split.get(s, 1) if earlier else 1)
                if t in new:
                    o = new[t]
                    new[t] = (o[0] + sh * f, None if v is None or o[1] is None else v + o[1], far or o[2])
                else:
                    new[t] = (sh * f, v, far)
            out[c] = new
        return out

    a, b = turn(a, True), turn(b, False)
    stock = collections.defaultdict(lambda: dict(holders=0, shares=0, buyers=0, sellers=0, opened=0, closed=0, bought=0.0, sold=0.0, noMoney=0, bets=0))
    largest = collections.defaultdict(lambda: [0.0, 0.0])
    for book in b.values():
        good = {s: x for s, x in book.items() if not x[2]}
        for s, x in good.items():
            stock[s]["holders"] += 1
            stock[s]["shares"] += x[0]
        good = {s: x for s, x in good.items() if x[1] is not None}
        worth = sum(x[1] for x in good.values())
        for s in sorted(good, key=lambda s: (-good[s][1], s))[:3]:
            if worth and good[s][1] >= 0.1 * worth:
                stock[s]["bets"] += 1
    changes = {}
    for c in a:
        if c not in b:
            continue
        old, new = a[c], b[c]
        for s in (set(old) | set(new)) - unclear:
            was, is_, far = old[s][0] if s in old else 0, new[s][0] if s in new else 0, (s in old and old[s][2]) or (s in new and new[s][2])
            p = pb.get(s, pa[s] / split.get(s, 1) if s in pa else None)
            tiny = lambda n: n < 10000 and p is not None and n * p < 200000
            if far or (s not in old and tiny(is_)) or (s not in new and tiny(was)):
                continue
            if s in old and s in new and (abs(is_ - was) < 0.999999 or abs(is_ - was) <= (0.002 if s in followers else 1e-6) * max(is_, was)):
                continue
            up, l = is_ > was, stock[s]
            l["buyers" if up else "sellers"] += 1
            if s not in old:
                l["opened"] += 1
            if s not in new:
                l["closed"] += 1
            if p is None:
                l["noMoney"] += 1
            else:
                money = abs(is_ - was) * p
                l["bought" if up else "sold"] += money
                largest[s][0 if up else 1] = max(largest[s][0 if up else 1], money)
            changes["%s|%d" % (c, s)] = "new" if s not in old else "closed" if s not in new else "bought" if up else "sold"
    net = {s: round(l["bought"] * 100) - round(l["sold"] * 100) for s, l in stock.items()}

    def many(s):
        """No single manager makes half of what the row comes to."""
        d = stock[s]["bought"] - stock[s]["sold"]
        return 2 * largest[s][0 if d > 0 else 1] < abs(d)

    money = [s for s, l in stock.items() if not l["noMoney"] and many(s)]
    rank = lambda who, score, many: sorted([s for s in who if score(s) > 0], key=lambda s: (-score(s), -many(s), s))[:100]
    lists = dict(
        mostBought=rank(money, lambda s: net[s], lambda s: stock[s]["buyers"]),
        mostSold=rank(money, lambda s: -net[s], lambda s: stock[s]["sellers"]),
        newPositions=rank(stock, lambda s: stock[s]["opened"], lambda s: stock[s]["holders"]),
        closedPositions=rank(stock, lambda s: stock[s]["closed"], lambda s: stock[s]["holders"]),
        widelyHeld=rank(stock, lambda s: stock[s]["holders"], lambda s: stock[s]["holders"]),
        biggestBets=rank(stock, lambda s: stock[s]["bets"], lambda s: stock[s]["holders"]),
    )
    return dict(lists=lists, stocks=stock, changes=changes)


def main(folder_a, folder_b, numbers, qa, qb, basis=None):
    no = json.load(open(numbers))
    (a, pa, twice_a, fa), (b, pb, twice_b, fb) = quarter(folder_a, qa, no), quarter(folder_b, qb, no)
    a, b = ({c: m for c, m in q.items() if fit(m, f[c])} for q, f in ((a, fa), (b, fb)))
    if basis is None:
        print(json.dumps(seen(a, pa, b, pb)))
    else:
        print(json.dumps(dict(compare(a, pa, b, pb, json.load(open(basis))), twice=[twice_a, twice_b], units=[fa, fb])))


def unpack(text):
    """One report's positions: a version byte, how many, then column after column in numbers of seven bits a byte."""
    raw = zlib.decompress(base64.b64decode(text), -15)
    if raw[0] != 1:
        raise ValueError("another version")
    at = 1

    def number():
        nonlocal at
        value, shift = 0, 0
        while True:
            c = raw[at]
            at += 1
            value |= (c & 127) << shift
            if c < 128:
                return value
            shift += 7

    n = number()
    stocks, last = [], 0
    for _ in range(n):
        last += number()
        stocks.append(last)
    flags = raw[at:at + n]
    at += n
    shares = [number() for _ in range(n)]
    money = [number() for _ in range(n)]
    # only shares (no puts, no calls); money in thousands, 0 for not known
    return {s: (sh, (m - 1) * 1000 if m else None, bool(f & 32)) for s, f, sh, m in zip(stocks, flags, shares, money) if f & 3 == 0}


def packs(folder, see):
    def books(which):
        out, unfit = {}, []
        for path in sorted(glob.glob(os.path.join(folder, which + "-*.json"))):
            with open(path, encoding="utf-8") as f:
                for r in json.load(f)["reports"]:
                    if r["role"] == "first" and r["double_of"] is None:
                        book = unpack(r["held"])
                        if fit(book, r["unit"] != 0):
                            out[r["cik"]] = book
                        else:
                            unfit.append(r["cik"])
        return out, sorted(unfit)

    def prices_of(which):
        with open(os.path.join(folder, "refs-" + which + ".json"), encoding="utf-8") as f:
            return {r["s"]: r["ref"] for r in json.load(f) if r["ref"] is not None}

    (a, unfit_a), (b, unfit_b), pa, pb = books("a"), books("b"), prices_of("a"), prices_of("b")
    if see:
        print(json.dumps(seen(a, pa, b, pb)))
        return
    with open(os.path.join(folder, "basis.json"), encoding="utf-8") as f:
        out = compare(a, pa, b, pb, json.load(f))
    # counts a manager instead of every change: there are millions
    funds, at = collections.defaultdict(lambda: [0, 0, 0, 0]), ["bought", "sold", "new", "closed"]
    for key, told in out.pop("changes").items():
        funds[key.split("|")[0]][at.index(told)] += 1
    print(json.dumps(dict(out, funds=funds, unfit=dict(now=unfit_b, before=unfit_a))))


if sys.argv[1] in ("see", "packs"):
    packs(sys.argv[2], sys.argv[1] == "see")
else:
    main(*sys.argv[1:])
