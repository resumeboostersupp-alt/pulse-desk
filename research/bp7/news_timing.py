"""bp7 item 2 (owner lever 3, Props role-news timing): how long our Props chance lags official news against the price.

Offline, on an export of the estimates table (the backup route's ndjson, one row per line). Reads only the rows'
write times and the prices/chances they stored (kinds crowd, props-book, props-inj-late2, nfl-injury-benefit); it never
reads graded_at, hit or outcome, so no forward test's outcome is joined to anything.

    python3 -I research/bp7/news_timing.py <export.ndjson>    (prints JSON)

Definitions (fixed before the first run, written here):
  price jump   two consecutive props-book reads of the same Kalshi rung at most 45 minutes apart, both with a quoted
               spread of at most 0.04, whose mid moved by at least 0.08.
  book move    the sportsbook's margin-removed chance on the same pair moved by at least 0.04 over the same step
               (the book is read in the same run as Kalshi, so "same step" means within one 30-minute run).
  our follow   the first later stored row of OUR chance for the same ticker (the daily crowd row's ours; the role and
               injury challengers' own fields reported apart) that moved at least 0.02 in the jump's direction from
               our last stored value before the jump, before kickoff. None = never before kickoff.
  official news  the posts the site can know of, in UTC: the club practice/injury reports (Wednesday to Friday,
               about 20:00-23:00Z), nflverse's injuries file rewrite (about 07:00Z daily), game-day inactives
               (kickoff minus 90 minutes).
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone


def ts(s):
    if not s:
        return None
    s = s.replace("Z", "+00:00")
    if "." in s:
        head, rest = s.split(".", 1)
        frac = ""
        for ch in rest:
            if not ch.isdigit():
                break
            frac += ch
        tz = rest[len(frac):] or "+00:00"
        if len(tz) == 3:
            tz += ":00"
        s = f"{head}.{frac[:6].ljust(6, '0')}{tz}"
    return datetime.fromisoformat(s).astimezone(timezone.utc)


def bucket_h(h):
    for lo, hi, name in [(-99, 2, "under 2 h"), (2, 6, "2-6 h"), (6, 24, "6-24 h"), (24, 48, "24-48 h"), (48, 99999, "48 h+")]:
        if lo <= h < hi:
            return name
    return "?"


def main(path):
    book = defaultdict(list)  # ticker -> [(at, mid, spread, bookChance, kickoff)]
    crowd = defaultdict(list)  # ticker -> [(at, ours, price, oursRole, oursInj2, inj2At, kickoff)]
    late2 = defaultdict(list)
    cases = []
    for line in open(path):
        r = json.loads(line)
        k = r["kind"]
        d = r.get("detail") or {}
        if k == "props-book":
            at = ts(d.get("kalshiAt")) or ts(r["made_at"])
            book[d["ticker"]].append((at, d["crowd"], d["ask"] - d["bid"], d["book"], ts(d["kickoff"]), d.get("player"), d.get("stat")))
        elif k == "crowd" and d.get("group") == "Props":
            crowd[r["subject"]].append((ts(r["made_at"]), d.get("ours"), r.get("quoted"), d.get("oursRole"), d.get("oursInj2"), ts(d.get("inj2At")), ts(d.get("kickoffAt")) if d.get("kickoffAt") else None, d.get("hoursToKickoff"), ts(d.get("priceAt"))))
        elif k == "props-inj-late2":
            late2[r["subject"]].append((ts(r["made_at"]), r.get("quoted"), d))
        elif k == "nfl-injury-benefit":
            cases.append((ts(r["made_at"]), r["subject"]))
    for v in book.values():
        v.sort(key=lambda x: x[0])
    for v in crowd.values():
        v.sort(key=lambda x: x[0])

    out = {"inputs": {"bookTickers": len(book), "bookReads": sum(len(v) for v in book.values()), "propsCrowdTickers": len(crowd), "propsCrowdRows": sum(len(v) for v in crowd.values()), "late2Rows": sum(len(v) for v in late2.values())}}

    # 1. price jumps and the book over the same step
    jumps = []
    for t, v in book.items():
        for a, b in zip(v, v[1:]):
            if (b[0] - a[0]) > timedelta(minutes=45) or a[2] > 0.04 or b[2] > 0.04:
                continue
            dm = b[1] - a[1]
            if abs(dm) < 0.08:
                continue
            db = b[3] - a[3]
            hk = (b[4] - b[0]).total_seconds() / 3600 if b[4] else None
            jumps.append({"ticker": t, "at": b[0], "dm": dm, "db": db, "hk": hk, "player": b[5], "stat": b[6], "kick": b[4]})
    steps = sum(max(0, len(v) - 1) for v in book.values())
    by_bucket = Counter(bucket_h(j["hk"]) for j in jumps if j["hk"] is not None)
    same_dir_book = sum(1 for j in jumps if abs(j["db"]) >= 0.04 and (j["db"] > 0) == (j["dm"] > 0))
    book_only = 0
    # book moves by >= 0.04 where Kalshi did not move by 0.04 the same step: does Kalshi follow at the next read?
    follow = Counter()
    for t, v in book.items():
        for i in range(1, len(v)):
            a, b = v[i - 1], v[i]
            if (b[0] - a[0]) > timedelta(minutes=45):
                continue
            db = b[3] - a[3]
            dm = b[1] - a[1]
            if abs(db) >= 0.04 and abs(dm) < 0.04:
                book_only += 1
                nxt = v[i + 1] if i + 1 < len(v) else None
                if nxt and (nxt[0] - b[0]) <= timedelta(minutes=45):
                    dm2 = nxt[1] - b[1]
                    follow["kalshi followed next read" if abs(dm2) >= 0.04 and (dm2 > 0) == (db > 0) else "kalshi did not follow next read"] += 1
                else:
                    follow["no next read"] += 1
    wk = Counter(j["at"].strftime("%a %H") + "Z" for j in jumps)
    out["priceJumps"] = {
        "steps": steps,
        "jumps": len(jumps),
        "perThousandSteps": round(1000 * len(jumps) / steps, 2) if steps else None,
        "byHoursToKickoff": dict(by_bucket),
        "bookMovedSameStepSameWay": same_dir_book,
        "bookMovedAloneSteps": book_only,
        "afterBookAlone": dict(follow),
        "topWeekdayHours": wk.most_common(12),
    }

    # 2. our follow after a jump
    lags = []
    never = 0
    role_follow = 0
    role_seen = 0
    for j in jumps:
        rows = crowd.get(j["ticker"], [])
        before = [r for r in rows if r[0] <= j["at"]]
        after = [r for r in rows if r[0] > j["at"] and (j["kick"] is None or r[0] < j["kick"])]
        if not before:
            continue
        base = before[-1][1]
        sign = 1 if j["dm"] > 0 else -1
        hit = next((r for r in after if r[1] is not None and base is not None and sign * (r[1] - base) >= 0.02), None)
        if hit:
            lags.append((hit[0] - j["at"]).total_seconds() / 3600)
        else:
            never += 1
        rb = before[-1][3]
        ra = [r for r in after if r[3] is not None]
        if rb is not None and ra:
            role_seen += 1
            if sign * (ra[0][3] - rb) >= 0.02:
                role_follow += 1
    out["ourFollow"] = {"jumpsWithAStoredRowBefore": len(lags) + never, "followedBeforeKickoff": len(lags), "neverBeforeKickoff": never, "medianLagHours": sorted(lags)[len(lags) // 2] if lags else None, "roleV1": {"jumpsWithRoleBeforeAndAfter": role_seen, "roleMovedThatWay": role_follow}}

    # 3. our injury input's age at each Props crowd write, and when the stored report was read (hour of day)
    ages = []
    read_hours = Counter()
    for v in crowd.values():
        for r in v:
            if r[5] is not None:
                ages.append((r[0] - r[5]).total_seconds() / 3600)
                read_hours[r[5].strftime("%H")] += 1
    ages.sort()
    q = lambda p: round(ages[int(p * (len(ages) - 1))], 2) if ages else None
    out["reportAgeAtWrite"] = {"rows": len(ages), "p10": q(0.1), "median": q(0.5), "p90": q(0.9), "max": q(1.0), "readHourUTC": sorted(read_hours.items())}

    # 4. the scored row (first crowd row per ticker): hours before kickoff, and whether it is past each official post
    first_h = []
    past_inactive = 0
    first_n = 0
    for t, v in crowd.items():
        r = v[0]
        kick = r[6]
        b = book.get(t)
        if kick is None and b:
            kick = b[0][4]
        if kick is None and r[7] is not None:
            kick = r[0] + timedelta(hours=r[7])
        if kick is None:
            continue
        first_n += 1
        h = (kick - r[0]).total_seconds() / 3600
        first_h.append(h)
        if h <= 1.5:
            past_inactive += 1
    first_h.sort()
    out["scoredRowTiming"] = {"tickersWithKickoff": first_n, "medianHoursBeforeKickoff": round(first_h[len(first_h) // 2], 1) if first_h else None, "p10": round(first_h[int(0.1 * (len(first_h) - 1))], 1) if first_h else None, "writtenAfterInactives": past_inactive}

    # 5. any row of ours written after the inactives (kickoff - 90 min) and before kickoff
    after_inact = Counter()
    for t, v in crowd.items():
        b = book.get(t)
        kick = b[0][4] if b else None
        for r in v:
            k2 = r[6] or kick or (r[0] + timedelta(hours=r[7]) if r[7] is not None else None)
            if k2 and k2 - timedelta(minutes=90) <= r[0] < k2:
                after_inact["crowd"] += 1
    for t, v in late2.items():
        for at, q2, d in v:
            k2 = ts(d.get("kickoff")) if d.get("kickoff") else None
            if k2 and k2 - timedelta(minutes=90) <= at < k2:
                after_inact["props-inj-late2"] += 1
            elif k2:
                after_inact["props-inj-late2 before T-90"] += 1
    out["rowsOfOursAfterInactives"] = dict(after_inact)

    # 7. day to day: consecutive daily crowd rows of the same contract (the only stored series that spans news days)
    pairs = 0
    moved = 0
    ours_with = 0
    role_with = 0
    role_pairs = 0
    by_gap = Counter()
    for t, v in crowd.items():
        for a, b in zip(v, v[1:]):
            if a[2] is None or b[2] is None or a[1] is None or b[1] is None:
                continue
            pairs += 1
            dp = b[2] - a[2]
            if abs(dp) < 0.05:
                continue
            moved += 1
            sign = 1 if dp > 0 else -1
            if sign * (b[1] - a[1]) >= 0.02:
                ours_with += 1
            if a[3] is not None and b[3] is not None:
                role_pairs += 1
                if sign * (b[3] - a[3]) >= 0.02:
                    role_with += 1
            by_gap[bucket_h((b[0] - a[0]).total_seconds() / 3600)] += 1
    out["dayToDay"] = {"consecutivePairs": pairs, "priceMoved5c": moved, "oursMovedWithIt2c": ours_with, "rolePairs": role_pairs, "roleMovedWithIt2c": role_with, "gapBetweenRows": dict(by_gap)}

    # 6. the 12-26 CIN at IND case (Chase Brown out; Samaje Perine's rungs)
    perine = []
    for t, v in book.items():
        if "CINSPERINE" in t and "26DEC26" in t:
            perine.append({"ticker": t, "reads": [(x[0].strftime("%m-%d %H:%M"), x[1], round(x[3], 3)) for x in v[:: max(1, len(v) // 8)]] + [(v[-1][0].strftime("%m-%d %H:%M"), v[-1][1], round(v[-1][3], 3))]})
    ours_perine = []
    for t, v in crowd.items():
        if "CINSPERINE" in t and "26DEC26" in t:
            for r in v:
                ours_perine.append((t.split("-")[-1], r[0].strftime("%m-%d %H:%M"), round(r[1], 3) if r[1] is not None else None, r[2], round(r[3], 3) if r[3] is not None else None))
    case_times = sorted(set(c[0].strftime("%m-%d %H:%M") for c in cases if "|CIN|" in c[1] and c[0] >= datetime(2026, 12, 24, tzinfo=timezone.utc)))
    out["cinInd1226"] = {"perineBook": perine, "perineOurs": sorted(ours_perine), "cinInjuryCaseWrites": case_times}
    return out


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1]), indent=1, default=str))
