# fund1: the second program. It reads the same made-up tables as the first (src/lib/funds/), straight from the register entry
# 2026-12-30-fund1-what-funds-hold and without looking at the first one's code: which report counts, the units, the shares told
# twice, splits, new numbers, changes between two quarter ends, the lists. scripts/fund1-suite.test.mjs lays the two side by side.
#   python3 scripts/fund1-second.py <folder of the earlier quarter> <folder of the later> <store numbers.json> <quarter a> <quarter b>
import collections
import json
import statistics
import sys
from fractions import Fraction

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


USUAL = [Fraction(n) for n in (2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100)] + [Fraction(3, 2), Fraction(4, 3), Fraction(5, 4)]
USUAL += [1 / u for u in USUAL]


def common(ratios, one):
    n = collections.Counter()
    for r in ratios:
        if one and abs(r - 1) <= 1e-9:
            n[Fraction(1)] += 1
            continue
        for u in USUAL:
            if abs(r / float(u) - 1) <= 0.005:
                n[u] += 1
                break
    return min(n.items(), key=lambda x: (-x[1], x[0])) if n else None


def main(folder_a, folder_b, numbers, qa, qb):
    no = json.load(open(numbers))
    (a, pa, twice_a, fa), (b, pb, twice_b, fb) = quarter(folder_a, qa, no), quarter(folder_b, qb, no)
    both = [c for c in a if c in b]
    held = lambda q: {s: [c for c in both if s in q[c]] for s in {s for c in both for s in q[c]}}
    ha, hb = held(a), held(b)
    split = {}
    for s, l in ha.items():
        r = [b[c][s][0] / a[c][s][0] for c in l if s in b[c]]
        if len(r) < 10 or s not in pa or s not in pb:
            continue
        c = common(r, False)
        if c and c[1] >= 0.3 * len(r) and 1 / 1.5 <= pb[s] / pa[s] * float(c[0]) <= 1.5:
            split[s] = float(c[0])
    renamed = {}
    for s in sorted(ha):
        l = ha[s]
        if len(l) < 10 or sum(1 for c in l if s in b[c]) > 0.1 * len(l):
            continue
        best = None
        for t in sorted(hb):
            got = [c for c in l if t in b[c] and t not in a[c]]
            if len(got) < 0.6 * len(l) or sum(1 for c in hb[t] if t in a[c]) > 0.1 * len(hb[t]):
                continue
            if best is None or len(got) > len(best[1]):
                best = (t, got)
        if best:
            c = common([b[x][best[0]][0] / a[x][s][0] for x in best[1]], True)
            if c and c[1] >= 0.3 * len(best[1]):
                renamed[s] = (best[0], float(c[0]))
    stock = collections.defaultdict(lambda: dict(holders=0, shares=0, buyers=0, sellers=0, opened=0, closed=0, bought=0.0, sold=0.0, noMoney=0, bets=0))
    for book in b.values():
        good = {s: x for s, x in book.items() if not x[2]}
        for s, x in good.items():
            stock[s]["holders"] += 1
            stock[s]["shares"] += x[0]
        worth = sum(x[1] for x in good.values())
        for s in sorted(good, key=lambda s: (-good[s][1], s))[:3]:
            if worth and good[s][1] >= 0.1 * worth:
                stock[s]["bets"] += 1
    changes = {}
    for c in both:
        old = {}
        for s, x in a[c].items():
            t, f = renamed.get(s, (s, split.get(s, 1.0)))
            had = old.get(t, (0, False))
            old[t] = (had[0] + x[0] * f, had[1] or x[2])
        for s in set(old) | set(b[c]):
            was, is_, far = old.get(s, (0, False))[0], b[c].get(s, (0, 0, False))[0], old.get(s, (0, False))[1] or (s in b[c] and b[c][s][2])
            p = pb.get(s, pa[s] / split.get(s, 1.0) if s in pa else None)
            tiny = lambda n: n < 10000 and p is not None and n * p < 200000
            if far or (s not in old and tiny(is_)) or (s not in b[c] and tiny(was)) or abs(is_ - was) <= 1e-6 * max(is_, was):
                continue
            up, l = is_ > was, stock[s]
            l["buyers" if up else "sellers"] += 1
            if s not in old:
                l["opened"] += 1
            if s not in b[c]:
                l["closed"] += 1
            if p is None:
                l["noMoney"] += 1
            else:
                l["bought" if up else "sold"] += abs(is_ - was) * p
            changes["%s|%d" % (c, s)] = "new" if s not in old else "closed" if s not in b[c] else "bought" if up else "sold"
    net = {s: round(l["bought"] * 100) - round(l["sold"] * 100) for s, l in stock.items()}
    money = [s for s, l in stock.items() if not l["noMoney"]]
    rank = lambda who, score, many: sorted([s for s in who if score(s) > 0], key=lambda s: (-score(s), -many(s), s))[:100]
    lists = dict(
        mostBought=rank(money, lambda s: net[s], lambda s: stock[s]["buyers"]),
        mostSold=rank(money, lambda s: -net[s], lambda s: stock[s]["sellers"]),
        newPositions=rank(stock, lambda s: stock[s]["opened"], lambda s: stock[s]["holders"]),
        closedPositions=rank(stock, lambda s: stock[s]["closed"], lambda s: stock[s]["holders"]),
        widelyHeld=rank(stock, lambda s: stock[s]["holders"], lambda s: stock[s]["holders"]),
        biggestBets=rank(stock, lambda s: stock[s]["bets"], lambda s: stock[s]["holders"]),
    )
    print(json.dumps(dict(lists=lists, stocks=stock, changes=changes, split=split, renamed=renamed, twice=[twice_a, twice_b], units=[fa, fb])))


main(*sys.argv[1:])
