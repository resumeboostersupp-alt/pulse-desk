"""earn6, the second program (register 2026-12-30-earn6-company-trends): the readings and turns of each company, written apart from
src/lib/trends/ from the register's words alone. No request, no price.
  python3 -I scripts/earn6-second.py <dir with fh-*, fl-* and, once figures are kept, ft-*.jsonl.gz (the site's ?trends=part)> <out.json> [file with one cik a line]
"""
import datetime, glob, gzip, json, math, sys

HISTORY = "share_chg_12m accruals gross_prof asset_growth sue_xbrl fscore interest_cover debt_assets shares_out ttm_ni ttm_cfo ttm_rev equity".split()
SIZE = dict(sales=0.05, margin=0.02, cash=3, debt=0.03, shares=0.02, stock=0.10, owed=0.10, due=0.25, capex=0.20)
TINY = 1e-9


def num(day):
    return datetime.date.fromisoformat(day).toordinal()


def opened(day):
    y = int(day[:4])
    return y >= 2012 and y not in (2023, 2024)


FIGURES = "profit capex inventory receivables dueSoon cashHeld burn debt shares".split()  # the order of the kept figures (?trends=part)


def first_filed(history, measures, extra, kept=()):
    """end -> {figure: (value, day)}: the first value on file for that quarter, in order of filing."""
    q = {}

    def keep(end, name, value, day):
        if value is not None:
            q.setdefault(end, {}).setdefault(name, (value, day))

    for row in sorted(history, key=lambda r: r[0]):
        q.setdefault(row[1], {})
        keep(row[1], "profit", row[3][HISTORY.index("ttm_ni")], row[0])
        for tag, v in (row[4] if len(row) > 4 else {}).items():
            keep(row[1], "sales:" + tag, v, row[0])
    for m in sorted(measures, key=lambda m: m["filed"]):
        end = m["f"].get("xbrl_end")
        if end:
            q.setdefault(end, {})
            keep(end, "burn", m["f"].get("runway_months"), m["filed"])
            keep(end, "debt", m["f"].get("debt_assets"), m["filed"])
            keep(end, "shares", m["f"].get("share_chg_12m"), m["filed"])
    for day, end, name, v in sorted(extra):
        q.setdefault(end, {})
        keep(end, name, v, day)
    # The kept figures come last: they only fill what the two older stores do not hold for that quarter (sales as a whole).
    for day, end, sales, values in sorted(kept, key=lambda r: r[1]):
        q.setdefault(end, {})
        if not any(k.startswith("sales:") for k in q[end]):
            for tag, v in sales.items():
                keep(end, "sales:" + tag, v, day)
        for name, v in zip(FIGURES, values):
            keep(end, name, v, day)
    return q


def squeeze(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def readings(q):
    out = {k: [] for k in SIZE}
    ends = sorted(q)
    for e in ends:
        now = q[e]
        old = next((q[p] for p in ends if 355 <= num(e) - num(p) <= 375), {})
        tags = [t for t in now if t.startswith("sales:")]
        both = [t for t in tags if t in old]
        s1 = s0 = None
        if both:
            t = max(sorted(both), key=lambda t: now[t][0])
            if old[t][0] >= 10e6:
                s1, s0 = now[t], old[t]
        got = {}

        def put(name, v, *used):
            got[name] = (v, max(u[1] for u in used))

        if s1:
            put("sales", min(1, s1[0] / s0[0] - 1), s1, s0)
        if tags and "profit" in now:
            s = now[max(sorted(tags), key=lambda t: now[t][0])]
            if s[0] >= 10e6:
                put("margin", squeeze(now["profit"][0] / s[0], -1, 1), s, now["profit"])
        if "burn" in now and now["burn"][0] >= 0:
            put("cash", min(60, now["burn"][0]), now["burn"])
        if "debt" in now and now["debt"][0] >= 0:
            put("debt", now["debt"][0], now["debt"])
        if "shares" in now:
            r = math.exp(now["shares"][0])  # the store keeps the log of the ratio
            if 0.6 <= r <= 1.9 and abs(r - 1.5) >= 0.02:
                put("shares", r - 1, now["shares"])
        for name, fig in (("stock", "inventory"), ("owed", "receivables")):
            if s1 and fig in now and fig in old and old[fig][0] >= 0.02 * s0[0] and now[fig][0] >= 0:
                put(name, squeeze(now[fig][0] / old[fig][0] - s1[0] / s0[0], -1, 1), now[fig], old[fig], s1, s0)
        if "dueSoon" in now and "cashHeld" in now and now["cashHeld"][0] > 0 and now["dueSoon"][0] >= 0:
            put("due", min(5, now["dueSoon"][0] / now["cashHeld"][0]), now["dueSoon"], now["cashHeld"])
        if s1 and "capex" in now and "capex" in old and now["capex"][0] >= 0 and old["capex"][0] >= 0.01 * s0[0]:
            put("capex", min(2, now["capex"][0] / old["capex"][0] - 1), now["capex"], old["capex"], s0)
        for k in SIZE:
            out[k].append((e,) + got.get(k, (None, None)))
    return out


def turns(line, size):
    """Every turn in one reading: [way, end, low's end, known from, gave back half, gave back all]; None where not judged."""
    found = []
    n = len(line)

    def joined(i):  # quarter i follows quarter i-1 with both known
        return i > 0 and line[i][1] is not None and line[i - 1][1] is not None and 75 <= num(line[i][0]) - num(line[i - 1][0]) <= 105

    for i in range(6, n):
        start = i
        while start > max(0, i - 12) and joined(start):
            start -= 1
        if i - start < 6:
            continue
        w = [v for _, v, _ in line[start:i + 1]]
        for way, sign in (("up", 1), ("down", -1)):
            v = [sign * a for a in w]
            low = v[-3]
            if v[-1] > v[-2] > low and low <= min(v[-7:-3]) and v[-1] - low >= size - TINY and max(v[:-3]) - low >= size - TINY:
                known = max(d for _, _, d in line[start:i + 1])
                half = whole = None
                if i + 2 < n and joined(i + 1) and joined(i + 2):
                    after = [sign * line[i + k][1] - low for k in (1, 2)]
                    late = known > "2022-06-30" and known < "2023-01-01"
                    if opened(known) and not late and all(opened(line[i + k][2]) for k in (1, 2)):
                        half = min(after) <= (v[-1] - low) / 2 + TINY
                        whole = min(after) <= TINY
                found.append([way, line[i][0], line[i - 2][0], known, half, whole])
    return found


def main(folder, out, only=None):
    want = set(open(only).read().split()) if only else None
    firms = {}
    for kind in ("fh", "fl", "fx", "ft"):
        for path in sorted(glob.glob(f"{folder}/{kind}-*.jsonl.gz")):
            with gzip.open(path, "rt") as f:
                for text in f:
                    o = json.loads(text)
                    cik = str(o["cik"])
                    if want is not None and cik not in want:
                        continue
                    if kind == "fl" and o["kind"] != "periodic":
                        continue
                    c = firms.setdefault(cik, {"fh": [], "fl": [], "fx": [], "ft": []})
                    if kind == "fl":
                        c["fl"].append({"filed": o["filed"], "f": o["f"]})
                    else:
                        c[kind] += o["rows"]
    result = {}
    for cik, c in firms.items():
        r = readings(first_filed(c["fh"], c["fl"], c["fx"], c["ft"]))
        result[cik] = {k: {"line": [p for p in r[k] if p[1] is not None], "turns": turns(r[k], SIZE[k])} for k in SIZE}
    with open(out, "w") as f:
        json.dump(result, f)
    print(len(result), "companies")


if __name__ == "__main__":
    main(*sys.argv[1:])
