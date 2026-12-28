"""models11 item 1 (register 2026-12-28-models11-role-coverage-read): how often the store's own sources hold a Props
row's role at the write. COUNTS ONLY: this file never parses hit, outcome, quoted or any chance.

    python3 -I research/models11/coverage.py <export.ndjson> <season.json> <files folder>      (prints JSON)

Committed before its first run. Team spellings come from the site's own table (models10's season-dump.mts).
"""
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from role_lib import Season, name_key  # noqa: E402

STAT = {"KXNFLRSHYDS": "rush", "KXNFLRECYDS": "recyds", "KXNFLREC": "rec"}


def ts(s):
    s = s.replace("Z", "+00:00").replace(" ", "T")
    if s[-3] in "+-":
        s += ":00"
    m = re.match(r"(.*T\d\d:\d\d:\d\d)(?:\.(\d+))?(.*)$", s)
    return datetime.fromisoformat(f"{m[1]}.{(m[2] or '0')[:6].ljust(6, '0')}{m[3]}")


def first_rows(path):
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
            first[r["subject"]] = (made, d.get("label") or "")
    return first


def match(S, spell, name, teams, t):
    fits = lambda tm: any(teams.startswith(a) or teams.endswith(a) for a in spell.get(tm, [tm]))
    ids = [i for i in S.by_name.get(name_key(name), ()) if S.known(i, t)]
    if len(ids) > 1:
        ids = [i for i in ids if fits(S.known(i, t)[-1][1])]
    return ids[0] if len(ids) == 1 else None


def facts(S, pid, t):
    g = S.known(pid, t)
    r, r48 = S.role(pid, t, g), S.role(pid, t, g, 48)
    then, sn = [x for x in r["then"] if x is not None], [x for x in r["snaps"] if x is not None]
    newest = next((x for x in reversed(r["snaps"]) if x is not None), None)
    dr = None if r["now"] is None or not then else r["now"] - sum(then) / len(then)
    ds = None if newest is None or len(sn) < 2 else newest - sum(sn) / len(sn)
    last_known = [x for x, k in zip(r["snaps"], g) if S.kick[(k[1], k[0])].timestamp() + 72 * 3600 <= t.timestamp()]
    wk = max(w for (tm, w), k in S.kick.items() if tm == r["team"] and k.timestamp() + 18 * 3600 <= t.timestamp())
    return {"games": len(g), "depthNow": r["now"] is not None, "depthThen3": len(then) >= 3, "depth": r["now"] is not None and len(then) >= 3,
            "snaps": len(sn) >= 3 and bool(last_known) and last_known[-1] is not None, "snaps48": sum(x is not None for x in r48["snaps"]) >= 3,
            "newestSnapPublic": r["newestSnapKnown"], "volume": True, "rankMoved": dr is not None and abs(dr) >= 0.5, "rankUp": dr is not None and dr <= -0.5,
            "rankDown": dr is not None and dr >= 0.5, "snapMoved": ds is not None and abs(ds) >= 0.10, "snapUp": ds is not None and ds >= 0.10,
            "changed": (dr is not None and abs(dr) >= 0.5) or (ds is not None and abs(ds) >= 0.10), "missedLast": g[-1][0] < wk and (r["team"], wk) in S.kick,
            "firstGameAfterWeek3": g[0][0] > 3, "rank1": r["now"] == 1}


if __name__ == "__main__":
    spell = json.load(open(sys.argv[2]))["spell"]
    S = Season(sys.argv[3], 2026)
    rows, left = [], Counter()
    for s, (made, label) in first_rows(sys.argv[1]).items():
        ser, ev, _ = s.split("-", 2)
        m = re.match(r"^(.*) (\d+(?:\.\d+)?)\+ ", label)
        if ser not in STAT or not m:
            left["not parsed"] += 1
            continue
        pid = match(S, spell, m[1], ev[7:], made)
        if not pid:
            left["player not matched"] += 1
            continue
        f = facts(S, pid, made)
        f.update(pid=pid, stat=STAT[ser])
        rows.append(f)
    out = {"rows": len(rows), "leftOut": left, "depthSnapshots": len(S.dts), "firstSnapshot": S.dts[0].isoformat(), "newestSnapshot": S.dts[-1].isoformat()}
    keys = [k for k in rows[0] if k not in ("games", "pid", "stat")]
    for nm, q in (("thin (3-6 games)", [r for r in rows if 3 <= r["games"] <= 6]), ("7 and more", [r for r in rows if r["games"] >= 7]), ("under 3", [r for r in rows if r["games"] < 3])):
        n = len(q)
        out[nm] = {"rows": n, "players": len({r["pid"] for r in q}), **{k: [sum(r[k] for r in q), round(sum(r[k] for r in q) / n, 3)] for k in keys if n}}
    th = out["thin (3-6 games)"]
    out["gate"] = {"depth80": th["depth"][1] >= 0.8, "snaps80": th["snaps"][1] >= 0.8, "changed25": th["changed"][1] >= 0.25}
    out["gate"]["enough"] = all(out["gate"].values())
    print(json.dumps(out, indent=1))
