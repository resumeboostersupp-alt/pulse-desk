"""bp8 item 2: how often a Questionable (or Doubtful) skill player sits, from nflverse's stored weekly injury lists
against the season record, on held-out halves.

Offline. Reads only nflverse release files already read from github.com by earlier rounds and kept in the local cache
(injuries_<season>.csv.gz, stats_player_week_<season>.csv.gz, snap_counts_2026.csv.gz). It reads no row of ours, no
price and no graded outcome of any registered test.

    python3 -I research/bp8/sit_rate.py <cache dir>      (prints JSON)

Definitions (fixed before the first run, written here):
  population   a QB, RB, WR or TE on a club's final weekly injury report (nflverse injuries, report_status) for a
               regular-season week in which the club played, who had a row in stats_player_week for the same club in
               at least one of the club's previous three games that season ("holds a share").
  sat          no stats_player_week row for that player, club and week. stats_player_week holds only players with a
               recorded play, so a player who took snaps without a recorded play counts as "sat"; that bias is
               measured on 2026, where snap counts exist (offense_snaps > 0 = played, matched by name, club, week),
               and reported beside the rate (never used to change it).
  halves       H1 = the 2024 season, H2 = the 2025 season (fit and check, disjoint); 2026 weeks 1-13 (the stats file
               on hand) are a third, later check. A rate is "stable" when the H1 and H2 Questionable rates differ by
               less than 0.06 and each half's 95% Wilson interval holds the other half's point.
  splits       by status (Questionable, Doubtful, Out), by position, and for Questionable by the final practice status
               (Did Not Participate, Limited, Full).
"""
import csv
import gzip
import json
import math
import os
import sys
from collections import defaultdict

SKILL = {"QB", "RB", "WR", "TE"}


def rows(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        yield from csv.DictReader(f)


def wilson(k, n, z=1.96):
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(c - h, 4), round(c + h, 4)]


def cell(k, n):
    return {"n": n, "sat": k, "rate": round(k / n, 4) if n else None, "ci95": wilson(k, n)}


def season_cases(cache, season, max_week=None):
    inj = os.path.join(cache, "models8" if season == 2026 else "models7", f"injuries_{season}.csv.gz")
    st = os.path.join(cache, "nfl-role" if season == 2026 else "models7", f"stats_player_week_{season}.csv.gz")
    played = set()  # (id, team, week)
    team_weeks = defaultdict(set)  # team -> weeks with a game (any stats row)
    names = {}
    for r in rows(st):
        if r["season_type"] != "REG":
            continue
        w = int(r["week"])
        played.add((r["player_id"], r["team"], w))
        team_weeks[r["team"]].add(w)
        names[(r["player_id"], r["team"], w)] = r["player_display_name"]
    top = max(w for ws in team_weeks.values() for w in ws)
    if max_week is not None:
        top = min(top, max_week)
    cases = []
    for r in rows(inj):
        if r["game_type"] != "REG" or r["position"] not in SKILL:
            continue
        status = r["report_status"]
        if status not in ("Questionable", "Doubtful", "Out"):
            continue
        w, team, pid = int(r["week"]), r["team"], r["gsis_id"]
        if w > top or w not in team_weeks[team]:
            continue
        prev = sorted(x for x in team_weeks[team] if x < w)[-3:]
        if not any((pid, team, x) in played for x in prev):
            continue
        cases.append({"season": season, "week": w, "team": team, "id": pid, "name": r["full_name"], "pos": r["position"],
                      "status": status, "practice": r["practice_status"], "sat": (pid, team, w) not in played})
    return cases, top


def summarise(cases):
    out = {}
    for status in ("Questionable", "Doubtful", "Out"):
        c = [x for x in cases if x["status"] == status]
        out[status] = cell(sum(x["sat"] for x in c), len(c))
    q = [x for x in cases if x["status"] == "Questionable"]
    out["Q by position"] = {p: cell(sum(x["sat"] for x in q if x["pos"] == p), sum(1 for x in q if x["pos"] == p)) for p in sorted(SKILL)}
    pr = {"Did Not Participate In Practice": "DNP", "Limited Participation in Practice": "Limited", "Full Participation in Practice": "Full"}
    out["Q by practice"] = {v: cell(sum(x["sat"] for x in q if x["practice"] == k), sum(1 for x in q if x["practice"] == k)) for k, v in pr.items()}
    return out


def snap_bias(cache, cases):
    """2026: of the Questionable cases counted 'sat', how many took offensive snaps (snap counts, by name+club+week)."""
    snaps = set()
    for r in rows(os.path.join(cache, "nfl-role", "snap_counts_2026.csv.gz")):
        if r["game_type"] == "REG" and float(r["offense_snaps"] or 0) > 0:
            snaps.add((r["player"].lower(), r["team"], int(r["week"])))
    q = [x for x in cases if x["status"] == "Questionable" and x["sat"]]
    took = [x for x in q if (x["name"].lower(), x["team"], x["week"]) in snaps]
    return {"q_counted_sat": len(q), "of_which_took_offense_snaps": len(took), "examples": [f"{x['name']} {x['team']} w{x['week']}" for x in took[:5]]}


def main(cache):
    h1, _ = season_cases(cache, 2024)
    h2, _ = season_cases(cache, 2025)
    c3, top3 = season_cases(cache, 2026)
    s1, s2, s3 = summarise(h1), summarise(h2), summarise(c3)
    a, b = s1["Questionable"], s2["Questionable"]
    stable = abs(a["rate"] - b["rate"]) < 0.06 and a["ci95"][0] <= b["rate"] <= a["ci95"][1] and b["ci95"][0] <= a["rate"] <= b["ci95"][1]
    both = h1 + h2
    print(json.dumps({"H1_2024": s1, "H2_2025": s2, "C3_2026": {"weeks": f"1-{top3}", **s3}, "pooled_H1H2": summarise(both),
                      "stable_Q": stable, "q_rate_gap": round(abs(a["rate"] - b["rate"]), 4), "snap_bias_2026": snap_bias(cache, c3)}, indent=1))


if __name__ == "__main__" and len(sys.argv) == 2:
    main(sys.argv[1])


# ---- Part 2 (definitions fixed before its first run): does handing a Questionable teammate's share out at the sit
# rate predict a player's actual share better than treating him as playing (props-role-v1) or as out?
#   rows       a RB (carries) or WR/TE (targets) player-week in which he played, with >= 3 earlier games for the club,
#              and >= 1 same-position-group teammate (RB; WR/TE as one group, as props-role-v1's season positions
#              split them by position: here by the stats file's position) who had a line in one of the club's last 2
#              games and is Questionable on that week's final report.
#   predicted  props-role-v1's E = 0.5 R + 0.5 S + rho F R / A with rho 0.40, where a Questionable mate adds q x his
#              recent share to F and (1 - q) x it to A; q = 0 is v1, q = 1 treats him as out, q = Q_RATE the candidate.
#              Out/Doubtful mates are handed out in full in every arm (v1's rule).
#              Second run (BP8_GROUP=position): the group is the exact position, as props-role-v1's season positions do.
#   actual     his share of the club's volume that week.  Score: mean squared error, per half (2024, 2025, 2026 1-13).
Q_RATE = 0.39


def share_rows(cache, season):
    st = os.path.join(cache, "nfl-role" if season == 2026 else "models7", f"stats_player_week_{season}.csv.gz")
    inj = os.path.join(cache, "models8" if season == 2026 else "models7", f"injuries_{season}.csv.gz")
    vol = defaultdict(dict)  # (team, week) -> {pid: (pos, v)}
    for r in rows(st):
        if r["season_type"] != "REG" or r["position"] not in ("RB", "WR", "TE"):
            continue
        pos = r["position"]
        v = float(r["carries"] or 0) if pos == "RB" else float(r["targets"] or 0)
        vol[(r["team"], int(r["week"]))][r["player_id"]] = (pos, v)
    status = {}
    for r in rows(inj):
        if r["game_type"] == "REG":
            status[(r["gsis_id"], r["team"], int(r["week"]))] = r["report_status"]
    group = (lambda p: p) if os.environ.get("BP8_GROUP") == "position" else (lambda p: "RB" if p == "RB" else "REC")
    weeks = defaultdict(list)
    for (team, w) in vol:
        weeks[team].append(w)
    out = []
    for team, ws in weeks.items():
        ws.sort()
        for i, w in enumerate(ws):
            prev = ws[:i]
            if len(prev) < 3:
                continue
            for g in (("RB", "WR", "TE") if os.environ.get("BP8_GROUP") == "position" else ("RB", "REC")):
                def tv(x):
                    return sum(v for (p, v) in vol[(team, x)].values() if group(p) == g)
                def share(pid, wks):
                    mine = [x for x in wks if pid in vol[(team, x)] and tv(x) > 0]
                    if not mine:
                        return None, 0
                    return sum(vol[(team, x)][pid][1] for x in mine) / sum(tv(x) for x in mine), len(mine)
                recent2 = prev[-2:]
                mates = {pid for x in recent2 for pid, (p, _) in vol[(team, x)].items() if group(p) == g}
                q_mates = [m for m in mates if status.get((m, team, w)) == "Questionable"]
                if not q_mates or tv(w) <= 0:
                    continue
                for pid, (p, v) in vol[(team, w)].items():
                    if group(p) != g or pid in q_mates or status.get((pid, team, w)) in ("Out", "Doubtful", "Questionable"):
                        continue
                    S, n = share(pid, prev)
                    if not S or n < 3:
                        continue
                    mine = [x for x in prev if pid in vol[(team, x)]][-3:]
                    R, _ = share(pid, mine)
                    arms = {}
                    for name, q in (("v1_q0", 0.0), ("q_rate", Q_RATE), ("q_out", 1.0)):
                        F, A = 0.0, R
                        for m in mates - {pid}:
                            mm = [x for x in prev if m in vol[(team, x)]][-3:]
                            ms, _ = share(m, mm)
                            ms = ms or 0.0
                            st_ = status.get((m, team, w), "")
                            k = 1.0 if st_ in ("Out", "Doubtful") else (q if st_ == "Questionable" else 0.0)
                            F += k * ms
                            A += (1 - k) * ms
                        E = 0.5 * R + 0.5 * S + (0.40 * F * R / A if F > 0 and A > 0 else 0.0)
                        arms[name] = E
                    out.append({"actual": v / tv(w), **arms})
    return out


def part2(cache):
    res = {}
    for season in (2024, 2025, 2026):
        rs = share_rows(cache, season)
        n = len(rs)
        mse = {a: round(sum((r[a] - r["actual"]) ** 2 for r in rs) / n, 6) for a in ("v1_q0", "q_rate", "q_out")} if n else {}
        # paired difference q_rate - v1 and its t
        d = [(r["q_rate"] - r["actual"]) ** 2 - (r["v1_q0"] - r["actual"]) ** 2 for r in rs]
        m = sum(d) / n
        sd = math.sqrt(sum((x - m) ** 2 for x in d) / (n - 1))
        res[str(season)] = {"rows": n, "mse": mse, "q_rate_minus_v1": round(m, 7), "t": round(m / (sd / math.sqrt(n)), 2), "mean_actual": round(sum(r["actual"] for r in rs) / n, 4)}
    return res


if __name__ == "__main__" and len(sys.argv) > 2 and sys.argv[2] == "part2":
    print(json.dumps(part2(sys.argv[1]), indent=1))
