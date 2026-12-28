"""algo5, Props half of register 2026-12-28-algo5-input-census-history: 11 inputs our Props chance does not use, each
added alone to the site's own formula. Definitions are the entry's; no price, line or implied total is parsed.

    python3 props_inputs.py counts <files folder>      coverage only: no outcome of a check unit is scored
    python3 props_inputs.py score  <files folder>      fits on 2023-2024, scores 2025-2026 once

Files: nflverse stats_player_week_<Y>, snap_counts_<Y>, injuries_<Y> (2023 to 2026) and games, all .csv.gz.
"""
import csv
import gzip
import json
import math
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "models10"), str(HERE.parent / "models11")]
from first_row_gap import CV, prop_chance, recal  # noqa: E402
from role_lib import name_key  # noqa: E402
from thin_dev import CAL, LADDER  # noqa: E402

NY, H = ZoneInfo("America/New_York"), timedelta(hours=1)
POS = {"QB": "QB", "RB": "RB", "HB": "RB", "FB": "RB", "WR": "WR", "TE": "TE"}
STATS = {"RB": ("rush", "recyds", "rec"), "WR": ("recyds", "rec"), "TE": ("recyds", "rec"), "QB": ("rush",)}
COL = {"rush": "rushing_yards", "recyds": "receiving_yards", "rec": "receptions"}
OL = {"T", "G", "C", "OL", "OT", "OG"}
DB = {"CB", "S", "DB", "FS", "SS"}
FRONT = {"DE", "DT", "NT", "DL", "LB", "OLB", "ILB", "MLB"}
FIT, CHECK = {2023: (6, 18), 2024: (6, 18)}, {2025: (6, 18), 2026: (6, 12)}
INPUTS = ["opponent", "pace", "rest", "travel", "own quarterback out", "line-mates out", "opposing defenders out", "venue", "coaching change", "air yards", "observed wind and cold (bound only)"]
AS_OF = {"own quarterback out": "by schedule", "line-mates out": "by schedule", "opposing defenders out": "by schedule", INPUTS[-1]: "no"}
TZ = {**{t: -5 for t in "ATL BAL BUF CAR CIN CLE DET IND JAX MIA NE NYG NYJ PHI PIT TB WAS".split()}, **{t: -6 for t in "CHI DAL GB HOU KC MIN NO TEN".split()}, **{t: -7 for t in "ARI DEN".split()}, **{t: -8 for t in "LA LAC LV SEA SF".split()}}
ABROAD = {"LON": 0, "DUB": 0, "FRA": 1, "GER": 1, "MUN": 1, "MAD": 1, "PAR": 1, "BER": 1, "SAO": -3, "RIO": -3, "MEX": -6, "MEL": 10}
K = 4.0
hold = lambda x, a, b: min(b, max(a, x))


def read(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        yield from csv.DictReader(f)


num = lambda v: float(v) if v not in ("", "NA", None) else 0.0


class Season:
    def __init__(self, folder, year):
        self.year, self.g, self.unknown_site = year, {}, set()
        games = [r for r in read(f"{folder}/games.csv.gz") if r["season"] == str(year) and r["game_type"] == "REG" and r["gametime"]]
        # The file marks some games at the home team's own ground "Neutral": neutral here is a ground it does not usually use.
        played = defaultdict(lambda: defaultdict(int))
        for r in games:
            played[r["home_team"]][r["stadium_id"]] += 1
        ground = {t: max(n, key=n.get) for t, n in played.items()}
        zone_of = {g: TZ[t] for t, g in ground.items()}
        for r in games:
            kick = datetime.fromisoformat(f"{r['gameday']}T{r['gametime']}").replace(tzinfo=NY).astimezone(timezone.utc)
            neutral = r["location"] == "Neutral" and r["stadium_id"] != ground[r["home_team"]]
            site = TZ[r["home_team"]]
            if neutral:
                site = zone_of.get(r["stadium_id"], ABROAD.get(r["stadium_id"][:3]))
                if site is None:
                    self.unknown_site.add(r["stadium_id"])
            for me, opp, side in ((r["home_team"], r["away_team"], "home"), (r["away_team"], r["home_team"], "away")):
                other = "away" if side == "home" else "home"
                outdoors = r["roof"] == "outdoors"
                self.g[(me, int(r["week"]))] = {
                    "kick": kick, "opp": opp, "home": 0.5 if neutral else float(side == "home"), "rest": num(r[f"{side}_rest"]), "oppRest": num(r[f"{other}_rest"]),
                    "roof": float(r["roof"] in ("dome", "closed", "open")), "coach": r[f"{side}_coach"], "zones": 0.0 if site is None else float(abs(TZ[me] - site)),
                    "wind": max(0.0, num(r["wind"]) - 10) / 10 if outdoors else 0.0, "cold": float(outdoors and r["temp"] != "" and num(r["temp"]) <= 32),
                }
        self.log, self.pos = defaultdict(dict), {}
        self.allowed = defaultdict(float)  # (defence, week, class, stat)
        self.plays, self.qb = defaultdict(float), defaultdict(lambda: defaultdict(float))
        for r in read(f"{folder}/stats_player_week_{year}.csv.gz"):
            t, w = r["team"], int(r["week"])
            if r["season_type"] != "REG" or (t, w) not in self.g:
                continue
            self.plays[(t, w)] += num(r["carries"]) + num(r["attempts"]) + num(r["sacks_suffered"])
            if num(r["attempts"]) > 0:
                self.qb[(t, w)][r["player_id"]] += num(r["attempts"])
            c = POS.get(r["position"])
            if not c:
                continue
            for s, col in COL.items():
                self.allowed[(self.g[(t, w)]["opp"], w, c, s)] += num(r[col])
            if num(r["carries"]) + num(r["targets"]) > 0:
                pid = r["player_id"]
                self.pos[pid] = c
                self.log[pid][w] = {"team": t, "name": name_key(r["player_display_name"]), "air": num(r["receiving_air_yards"]), **{s: num(r[col]) for s, col in COL.items()}}
        self.snap, self.starters = {}, defaultdict(dict)
        for r in read(f"{folder}/snap_counts_{year}.csv.gz"):
            t, w = r["team"], int(r["week"])
            if (t, w) not in self.g or r["game_type"] != "REG":
                continue
            k = name_key(r["player"])
            self.snap[(k, t, w)] = num(r["offense_pct"])
            p = r["position"]
            for unit, group, share in (("OL", OL, "offense_pct"), ("DB", DB, "defense_pct"), ("FRONT", FRONT, "defense_pct")):
                if p in group and num(r[share]) >= 0.5:
                    self.starters[(t, w, unit)][k] = True
        self.out, self.late, self.listed = defaultdict(set), 0, 0
        for r in read(f"{folder}/injuries_{year}.csv.gz"):
            t, w = r["team"], int(r["week"])
            if r["report_status"] not in ("Out", "Doubtful") or (t, w) not in self.g or r["game_type"] != "REG":
                continue
            self.listed += 1
            if r.get("date_modified"):
                at = datetime.fromisoformat(r["date_modified"].replace("Z", "+00:00"))
                at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
                if at > self.g[(t, w)]["kick"] - 24 * H:
                    self.late += 1
                    continue
            self.out[(t, w)] |= {name_key(r["full_name"]), r["gsis_id"]}
        self.memo = {}

    def known(self, team, w):
        """The team's weeks already played and known 24 hours before its week-w kickoff."""
        T = self.g[(team, w)]["kick"] - 24 * H
        return self.known_at(team, w, T)

    def known_at(self, team, w, T):
        return [v for v in range(1, w) if (team, v) in self.g and self.g[(team, v)]["kick"] + 18 * H <= T and self.plays.get((team, v), 0) > 0]

    def league(self, w, what):
        """Mean over team-games of weeks before w."""
        key = (w, what)
        if key not in self.memo:
            tg = [(t, v) for (t, v) in self.g if v < w and self.plays.get((t, v), 0) > 0]
            xs = [self.plays[x] for x in tg] if what == "plays" else [self.allowed.get((t, v, *what), 0.0) for t, v in tg]
            self.memo[key] = sum(xs) / len(xs) if xs else 0.0
        return self.memo[key]

    def regulars(self, team, weeks, unit):
        n = defaultdict(int)
        for v in weeks[-3:]:
            for k in self.starters.get((team, v, unit), ()):
                n[k] += 1
        return [k for k, c in n.items() if c >= 2]

    def features(self, pid, w, team, known, stat):
        G = self.g[(team, w)]
        T, opp, c = G["kick"] - 24 * H, G["opp"], self.pos[pid]
        own, his = self.known_at(team, w, T), self.known_at(opp, w, T)
        past = [self.g[(self.log[pid][v]["team"], v)] for v in known]
        mean = lambda k: sum(p[k] for p in past) / len(past)
        x = {}
        L = self.league(w, (c, stat))
        x["opponent"] = [math.log((sum(self.allowed.get((opp, v, c, stat), 0.0) for v in his) + K * L) / ((len(his) + K) * L))] if len(his) >= 3 and L > 0 and sum(self.allowed.get((opp, v, c, stat), 0.0) for v in his) + K * L > 0 else None
        P = self.league(w, "plays")
        x["pace"] = [math.log((sum(self.plays[(self.g[(opp, v)]["opp"], v)] for v in his) + K * P) / ((len(his) + K) * P))] if len(his) >= 3 else None
        x["rest"] = [float(0 < G["rest"] <= 5), float(G["rest"] >= 10), float(G["oppRest"] >= 10)]
        x["travel"] = [G["home"] - mean("home"), G["zones"] - mean("zones")]
        at = defaultdict(float)
        for v in own[-3:]:
            for q, n in self.qb[(team, v)].items():
                at[q] += n
        x["own quarterback out"] = [float(max(at, key=at.get) in self.out[(team, w)])] if at else None
        reg = self.regulars(team, own, "OL")
        x["line-mates out"] = [float(min(3, sum(k in self.out[(team, w)] for k in reg)))] if reg else None
        reg = self.regulars(opp, his, "FRONT" if stat == "rush" else "DB")
        x["opposing defenders out"] = [float(min(3, sum(k in self.out[(opp, w)] for k in reg)))] if reg else None
        x["venue"] = [G["roof"] - mean("roof")]
        x["coaching change"] = [sum(self.g[(team, v)]["coach"] != G["coach"] if (team, v) in self.g and self.log[pid][v]["team"] == team else 1.0 for v in known) / len(known)]
        if stat != "rush":
            m = lambda k: sum(self.log[pid][v][k] for v in known) / len(known)
            x["air yards"] = [hold(math.log((max(0.0, m("air")) + 10) / (max(0.0, m("recyds")) + 10)), -1, 1)]
        x[INPUTS[-1]] = [G["wind"], G["cold"]]
        return x

    def units(self, lo, hi):
        for pid, log in self.log.items():
            for w in range(lo, hi + 1):
                prior = [v for v in sorted(log) if v < w]
                if len(prior) < 3:
                    continue
                team = log[prior[-1]]["team"]
                if (team, w) not in self.g or not self.snap.get((log[prior[-1]]["name"], team, w), 0) > 0:
                    continue
                T = self.g[(team, w)]["kick"] - 24 * H
                known = [v for v in prior if self.g[(log[v]["team"], v)]["kick"] + 18 * H <= T]
                if len(known) < 3:
                    continue
                y = log.get(w)
                y = y if y and y["team"] == team else defaultdict(float)
                for stat in STATS[self.pos[pid]]:
                    yield {"season": self.year, "week": w, "stat": stat, "group": f"rush {self.pos[pid]}" if stat == "rush" else stat, "h": [log[v][stat] for v in known], "y": y[stat], "x": self.features(pid, w, team, known, stat)}


def poisson(rows, key):
    import numpy as np
    d = [(sum(u["h"]) / len(u["h"]), u["x"].get(key), max(0.0, u["y"])) for u in rows]
    d = [(m, x if x is not None else None, y) for m, x, y in d if m > 0]
    k = next(len(x) for _, x, _ in d if x is not None)
    X = np.array([[1.0, math.log(m), *(x if x is not None else [0.0] * k)] for m, x, _ in d])
    off, y = np.array([math.log(m) for m, _, _ in d]), np.array([v for _, _, v in d])
    b, pen = np.zeros(k + 2), np.array([0.0, 0.0] + [1.0] * k)
    for _ in range(100):
        mu = np.exp(np.clip(off + X @ b, -8, 8))
        step = np.linalg.solve(X.T @ (X * mu[:, None]) + np.diag(pen + 1e-9), X.T @ (y - mu) - pen * b)
        b = b + step
        if abs(step).max() < 1e-9:
            break
    return [float(v) for v in b[2:]], len(d)


def chance(h, thr, stat):
    return recal(prop_chance(h, thr, CV[stat]), CAL)


def ll(p, y):
    p = hold(p, 0.01, 0.99)
    return -math.log(p if y else 1 - p)


def score_unit(u, r):
    """Mean gain over the ladder: log loss, Brier; None when no rung is in range."""
    a, b = [], []
    for thr in LADDER[u["stat"]]:
        p0 = chance(u["h"], thr, u["stat"])
        if not 0.03 <= p0 <= 0.97:
            continue
        if r == 1.0:
            a.append(0.0), b.append(0.0)
            continue
        p1, y = chance([v * r for v in u["h"]], thr, u["stat"]), u["y"] >= thr
        a.append(ll(p0, y) - ll(p1, y)), b.append((p0 - y) ** 2 - (p1 - y) ** 2)
    return (sum(a) / len(a), sum(b) / len(b)) if a else None


def clustered(vals):
    from scipy import stats as st
    by = defaultdict(list)
    for c, v in vals:
        by[c].append(v)
    n, g = len(vals), len(by)
    m = sum(v for _, v in vals) / n
    se = math.sqrt(g / (g - 1) * sum(sum(x - m for x in v) ** 2 for v in by.values())) / n
    if se == 0:
        return {"n": n, "clusters": g, "gain": m, "t": 0.0, "p": 1.0, "ci95": [m, m]}
    q = st.t.ppf(0.975, g - 1)
    return {"n": n, "clusters": g, "gain": round(m, 6), "t": round(m / se, 3), "p": float(2 * st.t.sf(abs(m / se), g - 1)), "ci95": [round(m - q * se, 6), round(m + q * se, 6)]}


def rows_of(S, spans):
    return [u for y, (lo, hi) in spans.items() for u in S[y].units(lo, hi)]


def counts(S):
    out = {"seasons": {y: {"games": len(s.g) // 2, "listedOutOrDoubtful": s.listed, "changedLaterThan24hBefore": s.late, "unknownSites": sorted(s.unknown_site)} for y, s in S.items()}}
    for name, spans in (("fit", FIT), ("check", CHECK)):
        us = rows_of(S, spans)
        cov = {}
        for k in INPUTS:
            mine = [u for u in us if k in u["x"]]
            has = [u["x"][k] for u in mine if u["x"][k] is not None]
            cov[k] = {"units": len(mine), "readable": round(len(has) / len(mine), 4), "notZero": round(sum(any(abs(v) > 1e-9 for v in x) for x in has) / len(mine), 4), "parts": len(has[0]), "meanAbs": [round(sum(abs(x[i]) for x in has) / len(has), 4) for i in range(len(has[0]))]}
        by = defaultdict(int)
        for u in us:
            by[f"{u['season']} {u['group']}"] += 1
        out[name] = {"units": len(us), "seasonWeeks": len({(u['season'], u['week']) for u in us}), "byGroup": dict(sorted(by.items())), "inputs": cov}
    return out


def score(S):
    fit, check = rows_of(S, FIT), rows_of(S, CHECK)
    out = {}
    for k in INPUTS:
        B, N = {}, {}
        for g in sorted({u["group"] for u in fit}):
            mine = [u for u in fit if u["group"] == g and k in u["x"]]
            if mine:
                B[g], N[g] = poisson(mine, k)
        res, moved = [], 0
        for u in check:
            if k not in u["x"]:
                continue
            x = u["x"][k]
            r = 1.0 if x is None else hold(math.exp(sum(a * b for a, b in zip(B[u["group"]], x))), 0.5, 2.0)
            s = score_unit(u, r)
            if s:
                res.append((u, *s))
                moved += abs(r - 1) >= 0.02
        cl = lambda i, f=lambda u: True: clustered([((r[0]["season"], r[0]["week"]), r[i]) for r in res if f(r[0])])
        out[k] = {"asOf": AS_OF.get(k, "proven"), "fitted": {g: {"b": [round(v, 5) for v in b], "n": N[g]} for g, b in B.items()}, "logLoss": cl(1), "brier": cl(2), "moved": round(moved / len(res), 4),
                  "halves": {str(y): cl(1, lambda u, y=y: u["season"] == y) for y in CHECK}, "byStat": {g: cl(1, lambda u, g=g: u["group"] == g) for g in B}}
    return out


if __name__ == "__main__":
    S = {y: Season(sys.argv[2], y) for y in (*FIT, *CHECK)}
    print(json.dumps(counts(S) if sys.argv[1] == "counts" else score(S), indent=1))
