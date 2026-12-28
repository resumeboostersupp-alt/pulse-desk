"""models11: point-in-time role readings from the nflverse files the site already reads. Pure; offline; no price here.

Files (one folder): depth_charts_<Y>.csv.gz, snap_counts_<Y>.csv.gz, stats_player_week_<Y>.csv.gz, games.csv.gz.
Definitions are those of register 2026-12-28-models11-role-coverage-read:
  game known          18 hours after its kickoff
  depth snapshot      usable at T when dt + 24 h <= T and T - dt <= 7 days (+24 h); AT A STORED GAME: newest dt <= kickoff,
                      at most 7 days old
  rank                the player's lowest pos_rank among the rows of his own position group for his team
  snap share known    72 hours after the game's kickoff
"""
import bisect
import csv
import gzip
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
H = timedelta(hours=1)
GROUP = {"QB": "QB", "RB": "RB", "HB": "RB", "FB": "RB", "WR": "WR", "TE": "TE"}
STAT = {"rush": ("rushing_yards", "carries"), "recyds": ("receiving_yards", "targets"), "rec": ("receptions", "targets")}
name_key = lambda n: re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", n.lower()))


def read(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        yield from csv.DictReader(f)


class Season:
    """One season's games, box-score lines, snap shares and depth snapshots."""

    def __init__(self, folder, year, max_week=22, depth=True):
        self.year = year
        self.kick = {}  # (team, week) -> kickoff
        for r in read(f"{folder}/games.csv.gz"):
            if r["season"] == str(year) and r["gametime"]:
                k = datetime.fromisoformat(f"{r['gameday']}T{r['gametime']}").replace(tzinfo=NY).astimezone(timezone.utc)
                for t in (r["away_team"], r["home_team"]):
                    self.kick[(t, int(r["week"]))] = k
        self.log = defaultdict(list)  # gsis id -> [(week, team, line)]
        self.pos, self.name = {}, {}
        self.team = defaultdict(lambda: defaultdict(float))  # (team, week) -> targets, carries
        for r in read(f"{folder}/stats_player_week_{year}.csv.gz"):
            w = int(r["week"])
            if w > max_week or (r["team"], w) not in self.kick:
                continue
            f = lambda c: float(r[c] or 0)
            self.team[(r["team"], w)]["targets"] += f("targets")
            self.team[(r["team"], w)]["carries"] += f("carries")
            if r["position"] not in GROUP or f("carries") + f("targets") <= 0:
                continue
            pid = r["player_id"]
            self.pos[pid], self.name[pid] = GROUP[r["position"]], r["player_display_name"]
            self.log[pid].append((w, r["team"], {c: f(c) for c in ("rushing_yards", "receiving_yards", "receptions", "carries", "targets")}))
        for g in self.log.values():
            g.sort(key=lambda x: x[0])
        self.by_name = defaultdict(set)
        for pid, n in self.name.items():
            self.by_name[name_key(n)].add(pid)
        self.snap = {}  # (name key, team, week) -> offense share
        for r in read(f"{folder}/snap_counts_{year}.csv.gz"):
            if GROUP.get(r["position"]) and int(r["week"]) <= max_week:
                self.snap[(name_key(r["player"]), r["team"], int(r["week"]))] = float(r["offense_pct"] or 0)
        self.dts, self.rank = [], {}
        if depth:
            seen = defaultdict(dict)
            for r in read(f"{folder}/depth_charts_{year}.csv.gz"):
                g = GROUP.get(r["pos_abb"])
                if not g or not r["gsis_id"]:
                    continue
                k = (r["gsis_id"], r["team"], g)
                rk = int(float(r["pos_rank"] or 99))
                d = seen[r["dt"]]
                if rk < d.get(k, 999):
                    d[k] = rk
            at = {datetime.fromisoformat(d.replace("Z", "+00:00")): v for d, v in seen.items()}
            self.dts = sorted(at)
            self.rank = at

    def snapshot(self, t, lag=timedelta(0), age=timedelta(days=7)):
        i = bisect.bisect_right(self.dts, t - lag) - 1
        return self.dts[i] if i >= 0 and t - lag - self.dts[i] <= age else None

    def rank_at(self, pid, team, t, lag=timedelta(0)):
        d = self.snapshot(t, lag)
        return None if d is None else self.rank[d].get((pid, team, self.pos[pid]))

    def known(self, pid, t):
        return [g for g in self.log[pid] if self.kick[(g[1], g[0])] + 18 * H <= t]

    def snap_share(self, pid, team, week):
        return self.snap.get((name_key(self.name[pid]), team, week))

    def role(self, pid, t, known=None, snap_lag=72):
        """What was public at t about his role: rank now, rank at each stored game, snap share of each stored game."""
        g = self.known(pid, t) if known is None else known
        team = g[-1][1]
        now = self.rank_at(pid, team, t, 24 * H)
        then = [self.rank_at(pid, x[1], self.kick[(x[1], x[0])]) for x in g]
        sn = [self.snap_share(pid, x[1], x[0]) if self.kick[(x[1], x[0])] + snap_lag * H <= t else None for x in g]
        return {"team": team, "now": now, "then": then, "snaps": sn, "newestSnapKnown": self.kick[(team, g[-1][0])] + snap_lag * H <= t}
