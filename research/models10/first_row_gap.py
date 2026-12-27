"""models10 item 1: where the Props gap at the FIRST written row sits, cut by what our chance knew at that write.

Offline: an export of the estimates table with every props-gate line dropped before this file reads it, plus the
committed season record (season-dump.mts). Reads kind "crowd", group Props only: subject, made_at, due_at, quoted, hit
and detail.ours / label. Never a props-gate row, never a challenger's field.

    python3 -I research/models10/first_row_gap.py <export.ndjson> <season.json>      (prints JSON)

DEFINITIONS AND RULE, fixed before the first run (2026-12-27, before any figure below was computed):
  row        the first made Props crowd row per contract, graded yes or no, 0 < price < 1, ours a number (bp2's
             scoreboard rule). gap d = (ours - y)^2 - (price - y)^2; positive means the price is better.
  known      a finished game counts as known at the write when it kicked off at least 18 hours before it.
  rebuilt    today's own formula (props.ts propChance and the stored calibration) on every known game of the player:
             what our chance would have said had the season record been current. "stale" = rebuilt differs from the
             stored chance by more than 0.002. Rows for games of week 16 on are not rebuilt (the committed record ends
             in week 15).
  cuts       stat; position; rung over the player's own median; games of history; share of the team's volume;
             recent (last 3) over season share; missed the team's last game; changed team; opponent factor; home or
             away; week; hours left; spread of his games (cv); games at zero; our chance's band; price band (diagnostic:
             it reads the price); stale. Each cut alone and each crossed with stat.
  halves     X (explore) and C (confirm) by a hash of the game code; E (earlier) and L (later) by due day.
  t          mean d clustered by due UTC day (CR1).
  STABLE     at least 100 rows on 4 due days in both X and C; t >= 2 in X; t >= 1.645 in C; gap above 0 in E and L; and
             the cell's share of the total loss is at least 1.5 times its share of rows in both X and C. A cell that
             fails any part is not used. The number of cells looked at is printed.
"""
import hashlib
import json
import math
import re
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone

CV = {"rush": 0.6, "recyds": 0.75, "rec": 0.6}
KEY = {"rush": "ry", "recyds": "recy", "rec": "rec"}
VOL = {"rush": "ra", "recyds": "tgt", "rec": "tgt"}
STAT = {"KXNFLRSHYDS": "rush", "KXNFLRECYDS": "recyds", "KXNFLREC": "rec"}


def ts(s):
    s = s.replace("Z", "+00:00").replace(" ", "T")
    if s[-3] in "+-":
        s += ":00"
    m = re.match(r"(.*T\d\d:\d\d:\d\d)(?:\.(\d+))?(.*)$", s)
    d = datetime.fromisoformat(f"{m[1]}.{(m[2] or '0')[:6].ljust(6, '0')}{m[3]}")
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def phi(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def prop_chance(h, thr, cv):
    n = len(h)
    if n < 3:
        return None
    mean = sum(h) / n
    var = sum((x - mean) ** 2 for x in h) / (n - 1)
    counted = (sum(x >= thr for x in h) + 1) / (n + 2)
    sigma = math.sqrt((n * var + 4 * (cv * mean) ** 2) / (n + 4))
    curve = 1 - phi((thr - 0.5 - mean) / sigma) if sigma > 0 else float(mean >= thr)
    return min(0.99, max(0.01, (n * counted + 8 * curve) / (n + 8)))


def recal(p, cal):
    q = min(0.999, max(0.001, p))
    return min(0.99, max(0.01, 1 / (1 + math.exp(-(cal["a"] + cal["b"] * math.log(q / (1 - q)))))))


def clus(rows, f):
    by = defaultdict(list)
    for r in rows:
        by[r["day"]].append(f(r))
    n, g = sum(map(len, by.values())), len(by)
    if not n:
        return {"n": 0, "days": 0, "m": None, "t": None}
    m = sum(map(sum, by.values())) / n
    se = math.sqrt(g / (g - 1) * sum(sum(x - m for x in v) ** 2 for v in by.values())) / n if g > 1 else 0
    return {"n": n, "days": g, "m": round(m, 5), "se": round(se, 5), "t": round(m / se, 2) if se > 0 else None}


def band(x, edges, names):
    if x is None:
        return None
    for e, nm in zip(edges, names):
        if x < e:
            return nm
    return names[-1]


def load(path, season):
    keyof = lambda n: re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", n.lower()))
    pids, logs, teamg = defaultdict(set), defaultdict(list), defaultdict(list)
    for g in sorted(season["games"], key=lambda g: g["week"]):
        for tm in (g["home"], g["away"]):
            teamg[tm].append(g)
        for l in g["lines"]:
            pids[keyof(l["name"])].add(l["pid"])
            logs[l["pid"]].append((g, l))
    first = {}
    for line in open(path):
        if '"props-gate' in line:
            sys.exit("a props-gate line is in the export: drop them first")
        if '"Props"' not in line:
            continue
        r = json.loads(line)
        if r["kind"] != "crowd":
            continue
        d = r["detail"]
        d = json.loads(d) if isinstance(d, str) else d
        if d.get("group") != "Props":
            continue
        made = ts(r["made_at"])
        if r["subject"] not in first or made < first[r["subject"]][0]:
            first[r["subject"]] = (made, r, d)
    out, left = [], defaultdict(int)
    for s, (made, r, d) in first.items():
        if r["hit"] is None or r["quoted"] is None or not 0 < float(r["quoted"]) < 1 or not isinstance(d.get("ours"), (int, float)):
            left["not scored"] += 1
            continue
        ser, ev, _ = s.split("-", 2)
        stat = STAT.get(ser)
        m = re.match(r"^(.*) (\d+(?:\.\d+)?)\+ ", d["label"])
        if not stat or not m:
            left["not parsed"] += 1
            continue
        due = ts(r["due_at"])
        kick = due - timedelta(hours=50)
        teams = ev[7:]
        p, o, y, thr = float(r["quoted"]), min(1.0, max(0.0, d["ours"])), int(bool(r["hit"])), float(m[2])
        x = {"s": s, "stat": stat, "p": p, "o": o, "y": y, "thr": thr, "day": due.date().isoformat(), "game": ev, "d": (o - y) ** 2 - (p - y) ** 2,
             "lead": (kick - made).total_seconds() / 3600, "name": m[1]}
        fits = lambda t: any(teams.startswith(a) or teams.endswith(a) for a in season["spell"].get(t, [t]))
        ids = [i for i in pids.get(keyof(m[1]), ())]
        if len(ids) > 1:
            ids = [i for i in ids if fits(logs[i][-1][1]["team"])]
        if len(ids) == 1:
            pid = ids[0]
            known = [(g, l) for g, l in logs[pid] if ts(g["kickoff"]) + timedelta(hours=18) <= made]
            if known:
                team = known[-1][1]["team"]
                h = [l[KEY[stat]] for _, l in known]
                tg = [g for g in teamg[team] if ts(g["kickoff"]) + timedelta(hours=18) <= made]
                vol = lambda g, who: sum(l[VOL[stat]] for l in g["lines"] if l["team"] == team and (who is None or l["pid"] == who))
                mine = [g for g, l in known if l["team"] == team]
                share = lambda gs: (sum(vol(g, pid) for g in gs) / sum(vol(g, None) for g in gs)) if gs and sum(vol(g, None) for g in gs) else None
                S, R = share(mine), share(mine[-3:])
                med = sorted(h)[len(h) // 2] if len(h) % 2 else (sorted(h)[len(h) // 2 - 1] + sorted(h)[len(h) // 2]) / 2
                mean = sum(h) / len(h)
                raw = prop_chance(h, thr, CV[stat])
                wk = max(g["week"] for g in tg)
                other = [a for a in season["spell"] if a != team and fits(a)]
                opp = None
                if other:
                    own, ng, lg, nl = 0, 0, 0, 0
                    for g in season["games"]:
                        if ts(g["kickoff"]) + timedelta(hours=18) > made:
                            continue
                        for off, dfn in ((g["home"], g["away"]), (g["away"], g["home"])):
                            tot = sum(l[KEY[stat]] for l in g["lines"] if l["team"] == off)
                            lg, nl = lg + tot, nl + 1
                            if dfn in other:
                                own, ng = own + tot, ng + 1
                    if ng and lg:
                        opp = own / ng / (lg / nl)
                sd = math.sqrt(sum((v - mean) ** 2 for v in h) / (len(h) - 1)) if len(h) > 1 else None
                x.update(pid=pid, h=h, pos=season["pos"].get(pid), games=len(h), med=med, mean=mean, S=S, R=R, missed=tg[-1] is not known[-1][0],
                         moved=any(l["team"] != team for _, l in known), opp=opp, home=any(teams.endswith(a) for a in season["spell"].get(team, [team])),
                         cv=sd / mean if sd is not None and mean > 0 else None, zero=sum(v == 0 for v in h) / len(h),
                         reb=None if raw is None or kick >= datetime(2026, 12, 24, tzinfo=timezone.utc) else recal(raw, season["cal"]), week=None)
        else:
            left["player not matched"] += 1
        kd = kick.date().isoformat()
        x["week"] = 13 if kd < "2026-12-09" else 14 if kd < "2026-12-16" else 15 if kd < "2026-12-23" else 16
        out.append(x)
    return out, left


CUTS = {
    "position": lambda r: r.get("pos"),
    "rung over median": lambda r: None if "med" not in r else "median 0" if r["med"] == 0 else band(r["thr"] / r["med"], (0.75, 1.1, 1.5, 9e9), ("under 0.75", "0.75-1.1", "1.1-1.5", "over 1.5")),
    "games of history": lambda r: band(r.get("games"), (7, 11, 99), ("under 7", "7-10", "11+")),
    "share of volume": lambda r: band(r.get("S"), (0.2, 0.5, 9) if r["stat"] == "rush" else (0.1, 0.2, 9), ("low", "mid", "high")),
    "recent over season share": lambda r: band(r["R"] / r["S"], (0.8, 1.2, 9e9), ("falling", "flat", "rising")) if r.get("S") and r.get("R") is not None else None,
    "missed last team game": lambda r: r.get("missed"),
    "changed team": lambda r: r.get("moved"),
    "opponent factor": lambda r: band(r.get("opp"), (0.92, 1.08, 9e9), ("stingy", "average", "generous")),
    "home": lambda r: r.get("home"),
    "week": lambda r: r["week"],
    "hours to kickoff": lambda r: band(r["lead"], (24, 72, 9e9), ("under 24", "24-72", "over 72")),
    "spread of his games": lambda r: band(r.get("cv"), (0.5, 0.8, 9e9), ("steady", "middling", "wild")),
    "games at zero": lambda r: None if "zero" not in r else "none" if r["zero"] == 0 else "under a quarter" if r["zero"] < 0.25 else "a quarter or more",
    "our band": lambda r: band(r["o"], (0.2, 0.35, 0.5, 0.65, 9), ("under .20", ".20-.35", ".35-.50", ".50-.65", ".65+")),
    "price band": lambda r: band(r["p"], (0.2, 0.35, 0.5, 0.65, 9), ("under .20", ".20-.35", ".35-.50", ".50-.65", ".65+")),
    "stale record": lambda r: None if r.get("reb") is None else abs(r["reb"] - r["o"]) > 0.002,
}


def halves(rows):
    for r in rows:
        r["X"] = int(hashlib.sha256(r["game"].encode()).hexdigest()[:2], 16) % 2 == 0
    days = sorted({r["day"] for r in rows})
    early = set(days[: len(days) // 2])
    for r in rows:
        r["E"] = r["day"] in early


def scan(rows, key="d"):
    f = lambda r: r[key]
    X, C = [r for r in rows if r["X"]], [r for r in rows if not r["X"]]
    tot = {"X": sum(map(f, X)), "C": sum(map(f, C))}
    cells = {("all", "all"): rows}
    for st in ("rush", "recyds", "rec"):
        cells[("stat", st)] = [r for r in rows if r["stat"] == st]
    for name, fn in CUTS.items():
        g = defaultdict(list)
        for r in rows:
            v = fn(r)
            if v is not None:
                g[(name, str(v))].append(r)
                g[(name + " x stat", f"{v} | {r['stat']}")].append(r)
        cells.update(g)
    res = []
    for (nm, v), rs in cells.items():
        x, c = [r for r in rs if r["X"]], [r for r in rs if not r["X"]]
        a, cx, cc = clus(rs, f), clus(x, f), clus(c, f)
        e, l = clus([r for r in rs if r["E"]], f), clus([r for r in rs if not r["E"]], f)
        conc = [(sum(map(f, q)) / tot[k]) / (len(q) / len(Q)) if q and tot[k] else None for q, Q, k in ((x, X, "X"), (c, C, "C"))]
        ok = min(cx["n"], cc["n"]) >= 100 and min(cx["days"], cc["days"]) >= 4
        st = ok and (cx["t"] or 0) >= 2 and (cc["t"] or 0) >= 1.645 and (e["m"] or 0) > 0 and (l["m"] or 0) > 0 and min(conc) >= 1.5
        n = len(rs)
        res.append({"cut": nm, "cell": v, "n": n, "days": a["days"], "gap": a["m"], "se": a.get("se"), "t": a["t"], "lossShare": round(sum(map(f, rs)) / sum(map(f, rows)), 3), "rowShare": round(n / len(rows), 3),
                    "said": round(sum(r["o"] for r in rs) / n, 3), "price": round(sum(r["p"] for r in rs) / n, 3), "happened": round(sum(r["y"] for r in rs) / n, 3),
                    "X": [cx["n"], cx["m"], cx["t"]], "C": [cc["n"], cc["m"], cc["t"]], "E": [e["n"], e["m"], e["t"]], "L": [l["n"], l["m"], l["t"]], "conc": [None if q is None else round(q, 2) for q in conc], "enough": ok, "stable": bool(st)})
    return sorted(res, key=lambda r: -r["lossShare"])


if __name__ == "__main__":
    season = json.load(open(sys.argv[2]))
    rows, left = load(sys.argv[1], season)
    halves(rows)
    reb = [r for r in rows if r.get("reb") is not None]
    for r in reb:
        r["dr"] = (r["reb"] - r["y"]) ** 2 - (r["p"] - r["y"]) ** 2
    s1, s2 = scan(rows), scan(reb, "dr")
    same = [r for r in reb if abs(r["reb"] - r["o"]) <= 0.002]
    print(json.dumps({
        "rows": len(rows), "leftOut": left, "days": len({r["day"] for r in rows}), "cellsLookedAt": len(s1),
        "rebuilt": {"rows": len(reb), "equalToStored": len(same), "storedGapSameRows": clus(reb, lambda r: r["d"]), "rebuiltGap": clus(reb, lambda r: r["dr"]), "rebuiltMinusStored": clus(reb, lambda r: (r["reb"] - r["y"]) ** 2 - (r["o"] - r["y"]) ** 2)},
        "stable": [c for c in s1 if c["stable"]], "stableOnRebuilt": [c for c in s2 if c["stable"]],
        "cells": s1, "cellsRebuilt": s2}, indent=1))
