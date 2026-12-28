"""algo8: register 2026-12-28-algo8-weather-morning-write-history. What a Weather write on the morning of the day is
worth, measured on a forecast that is kept run by run (NOAA's National Blend station bulletin, public bucket).
No price, contract or stored chance is read here.

    python3 weather_morning.py fetch <folder>              byte ranges, one at a time; a refusal stops the host
    python3 weather_morning.py proof <folder> <age folder> no look-ahead: units rebuilt from cut data
    python3 weather_morning.py score <folder> <age folder> the three writes, once (age folder: algo7's files)
"""
import http.client
import json
import random
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / d) for d in ("algo5", "algo6", "algo7")]

HOST = "noaa-nbm-grib2-pds.s3.amazonaws.com"
STATIONS = {"KAUS": 6, "KBOS": 5, "KDCA": 5, "KLAX": 8, "KMDW": 6, "KMIA": 5}  # standard-time offset, ASCII order
FROM, SCORE_FROM, LAST = "2025-12-10", "2026-01-01", "2026-12-26"
RUNS = {"first": (-1, 14), "overnight": (-1, 23), "morning": (0, 12)}  # day offset and UTC hour of the run
HEAD = re.compile(r"^ ?(\S+)\s+NBM\s+(?:V\S+\s+)?NBS GUIDANCE\s+(\d{1,2})/(\d{2})/(\d{4})\s+(\d{2})00 UTC")
day = lambda d, n: (datetime.fromisoformat(d) + timedelta(days=n)).strftime("%Y-%m-%d")
utc = lambda d, h=0, m=0: datetime.fromisoformat(d).replace(tzinfo=timezone.utc) + timedelta(hours=h, minutes=m)


def write_at(step, d, off):
    return utc(day(d, -1), 15, 36) if step == "first" else utc(d, 0, 8) if step == "overnight" else utc(d, 8 + off)


class Stop(Exception):
    pass


class Bucket:
    def __init__(self):
        self.c, self.asked, self.bytes = None, 0, 0

    def range(self, key, lo, hi):
        """(status, headers, text) of one byte range. 404 is an answer (no such file); any other refusal stops for good."""
        for attempt in (0, 1):
            try:
                if self.c is None:
                    self.c = http.client.HTTPSConnection(HOST, timeout=60)
                self.c.request("GET", f"/{key}", headers={"Range": f"bytes={lo}-{hi}", "User-Agent": "pulse-desk research"})
                r = self.c.getresponse()
                body = r.read().decode("ascii", errors="replace")
                break
            except (OSError, http.client.HTTPException) as e:  # the connection dropped: opened once more, then stop
                self.c = None
                if attempt:
                    raise Stop(f"no answer twice: {e}")
                time.sleep(20)
        self.asked += 1
        self.bytes += len(body)
        time.sleep(0.03)
        if r.status not in (206, 404):
            raise Stop(f"answered {r.status}: {body[:200]!r}")
        return r.status, r.headers, body


def heads(text, base):
    out, pos = [], 0
    for line in text.split("\n"):
        m = HEAD.match(line)
        if m and (pos > 0 or base == 0 or line.startswith(" ")):
            out.append((m[1], base + pos))
        pos += len(line) + 1
    return out


def high_of(block, sid, d):
    """The day's high (TXN at 00 UTC of the next day) in a station's block; columns are read by their right edge."""
    L = block.split("\n")
    m = HEAD.match(L[0])
    if not m or m[1] != sid:
        return None
    run = datetime(int(m[4]), int(m[2]), int(m[3]), int(m[5]), tzinfo=timezone.utc)
    row = lambda k: next((l for l in L[1:] if l.startswith(f" {k} ")), None)
    fhr, txn = row("FHR"), row("TXN")
    if not fhr or not txn:
        return None
    for c in re.finditer(r"\d+", fhr[4:]):
        if run + timedelta(hours=int(c[0])) == utc(d, 24):
            v = txn[c.end() + 1:c.end() + 4].strip()
            return int(v) if re.fullmatch(r"-?\d+", v) else None
    return None


def find(b, key, sid, guess, state):
    """A station's block: around the kept offset first, then a binary search over the headers seen so far."""
    size, seen = state.get("size"), state["seen"]
    probe = max(0, (guess or 0) - 3000) if guess is not None else None
    for _ in range(18):
        if probe is None:
            lo = max([a for s, a in seen if s < sid], default=0)
            hi = min([a for s, a in seen if s > sid], default=size)
            probe = lo if hi - lo < 9000 else (lo + hi) // 2
        st, h, text = b.range(key, probe, probe + 9000)
        if st == 404:
            return "no file", None
        state["size"] = size = int(h["Content-Range"].split("/")[1])
        state["stamp"] = parsedate_to_datetime(h["Last-Modified"]).isoformat()
        hs = heads(text, probe)
        seen.extend(hs)
        at = next((a for s, a in hs if s == sid), None)
        if at is not None:
            after = next((a for _, a in hs if a > at), None)
            if after is None:
                st, h, text = b.range(key, at, at + 9000)
                return at, text
            return at, text[at - probe:after - probe]
        if not hs:
            return "not found", None
        probe = None
        if any(s < sid for s, _ in seen) and any(s > sid for s, _ in seen):
            lo, hi = max(a for s, a in seen if s < sid), min(a for s, a in seen if s > sid)
            if hi - lo < 200:
                return "not found", None
    return "not found", None


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=True)
    f = folder / "nbs.json"
    kept = json.loads(f.read_text()) if f.exists() else {}
    b, last, t0 = Bucket(), {}, time.time()
    d = FROM
    try:
        while d <= LAST:
            for step, (n, hh) in RUNS.items():
                k = f"{d} {step}"
                if k in kept:
                    last[hh] = kept[k].get("at") or last.get(hh, {})
                    continue
                e = day(d, n).replace("-", "")
                key = f"blend.{e}/{hh:02d}/text/blend_nbstx.t{hh:02d}z"
                state, out, at = {"seen": [], "size": 30_000_000}, {}, {}
                for sid in STATIONS:
                    pos, block = find(b, key, sid, last.get(hh, {}).get(sid), state)
                    if pos == "no file":
                        break
                    if block:
                        at[sid], out[sid] = pos, high_of(block, sid, d)
                kept[k] = {"stamp": state.get("stamp"), "high": out, "at": at}
                last[hh] = at or last.get(hh, {})
            d = day(d, 1)
    finally:
        f.write_text(json.dumps(kept))
        print(json.dumps({"asked": b.asked, "megabytes": round(b.bytes / 1e6, 1), "minutes": round((time.time() - t0) / 60, 1), "files": len(kept), "noFile": [k for k, v in kept.items() if not v["stamp"]], "stationsMissing": sum(len(STATIONS) - len(v["high"]) for v in kept.values() if v["stamp"]), "noFigure": sum(x is None for v in kept.values() for x in v["high"].values())}))


def readings(ages):
    out = {}
    for st in STATIONS:
        for r in json.loads((ages / f"acis-{st}.json").read_text())["data"]:
            s = str(r[1]).strip()
            if s not in ("M", "", "S") and not s.endswith("A"):
                out[(st, r[0])] = float(s)
    return out


def unit(nbs, ob, st, d, step):
    """(centre, spread) of one write, or why it is silent. The mean miss and scatter are this run hour's own."""
    now = nbs.get(f"{d} {step}")
    if not now or not now["stamp"]:
        return "no file"
    if datetime.fromisoformat(now["stamp"]) > write_at(step, d, STATIONS[st]):
        return "published after the write"
    if now["high"].get(st) is None:
        return "no figure"
    miss = []
    for n in range(2, 23):
        e = day(d, -n)
        f, y = (nbs.get(f"{e} {step}") or {"high": {}})["high"].get(st), ob.get((st, e))
        if f is not None and y is not None:
            miss.append(y - f)
    if len(miss) < 10:
        return "under 10 past days"
    m = sum(miss) / len(miss)
    return now["high"][st] + m, max(1.0, (sum((x - m) ** 2 for x in miss) / (len(miss) - 1)) ** 0.5)


def days_of(lo, hi):
    while lo <= hi:
        yield lo
        lo = day(lo, 1)


def proof(nbs, ob):
    us = [(st, d, s) for d in days_of(SCORE_FROM, LAST) for st in STATIONS for s in RUNS if not isinstance(unit(nbs, ob, st, d, s), str)]
    pick, same, changed, latest = random.Random(8).sample(us, 300), 0, 0, 0.0
    for st, d, s in pick:
        w = write_at(s, d, STATIONS[st])
        cut_n = {k: v for k, v in nbs.items() if v["stamp"] and datetime.fromisoformat(v["stamp"]) <= w}
        cut_o = {k: v for k, v in ob.items() if k[0] == st and k[1] < day(d, -1)}
        same += unit(cut_n, cut_o, st, d, s) == unit(nbs, ob, st, d, s)
        changed += unit(cut_n, {k: v for k, v in cut_o.items() if k[1] < day(d, -2)}, st, d, s) != unit(nbs, ob, st, d, s)
        latest = max(latest, (datetime.fromisoformat(nbs[f"{d} {s}"]["stamp"]) - w).total_seconds() / 60)
    return {"units": len(pick), "equal": same, "controlChanged": changed, "closestFileToItsWriteMinutes": round(latest, 1)}


def score(nbs, ob, ages):
    import numpy as np
    import weather_age as A
    import weather_inputs as W
    from scipy.special import ndtr
    from weather_joint import chances

    off = np.arange(-3.5, 4)
    wt = np.exp(-((off - 0.34) ** 2) / (2 * 1.8 ** 2))
    wt /= wt.sum()
    H, O = A.load(ages)
    R = {int(a): v for a, v in json.loads((HERE.parent / "algo7" / "weather-age.json").read_text())["fit"]["r"]["high"].items()}
    left, rows = {}, []
    for d in days_of(SCORE_FROM, LAST):
        for st in STATIONS:
            u = {s: unit(nbs, ob, st, d, s) for s in RUNS}
            why = next((f"{s}: {v}" for s, v in u.items() if isinstance(v, str)), None) or (None if (st, d) in ob else "no reading")
            if why:
                left[why] = left.get(why, 0) + 1
                continue
            o = A.unit(H, O, st, d, "high")
            rows.append({"st": st, "d": d, "y": ob[(st, d)], "u": u, "raw": {s: nbs[f"{d} {s}"]["high"][st] for s in RUNS}, "own": o if o and all(o["E"][a] is not None for a in A.AGE) else None})
    y = np.array([r["y"] for r in rows])
    st = np.array([r["st"] for r in rows])
    ds = [r["d"] for r in rows]
    mu = {s: np.array([r["u"][s][0] for r in rows]) for s in RUNS}
    sp = {s: np.array([r["u"][s][1] for r in rows]) for s in RUNS}

    def brier(m, s, y, at):
        tot = np.zeros(len(y))
        for o, w in zip(off, wt):
            mid = np.round(at) + o
            p, edges = chances(mid, m, s)
            hit = (y[:, None] > edges).sum(axis=1)
            tot += w * ((p - np.eye(6)[hit]) ** 2).mean(axis=1)
        return tot

    ll = lambda m, s, y: -np.log(np.maximum(0.001, ndtr((y + 0.5 - m) / s) - ndtr((y - 0.5 - m) / s)))
    B = {s: brier(mu[s], sp[s], y, mu["first"]) for s in RUNS}
    L = {s: ll(mu[s], sp[s], y) for s in RUNS}
    days = sorted(set(ds))
    mid = days[len(days) // 2]
    hac = lambda g, f=lambda i: True: W.hac([(d, float(v)) for i, (d, v) in enumerate(zip(ds, g)) if f(i)])

    def pair(a, b):
        g = B[a] - B[b]
        return {"brierGain": hac(g), "halves": [hac(g, lambda i: ds[i] < mid), hac(g, lambda i: ds[i] >= mid)], "logLossGain": hac(L[a] - L[b]), "byStation": {x: hac(g, lambda i, x=x: st[i] == x) for x in STATIONS}}

    grid = np.round(np.arange(0.4, 1.6001, 0.01), 2)
    best = lambda m, s: float(grid[int(np.argmin([ll(m, s * g, y).mean() for g in grid]))])
    out = {"stationDays": len(rows), "days": len(days), "leftOut": left, "secondHalfFrom": mid, "brier": {s: round(float(B[s].mean()), 5) for s in RUNS},
           "missF": {s: round(float(np.abs(y - mu[s]).mean()), 3) for s in RUNS}, "scatterF": {s: round(float((y - mu[s]).std()), 3) for s in RUNS}, "missFUncorrected": {s: round(float(np.abs(y - np.array([r["raw"][s] for r in rows])).mean()), 3) for s in RUNS},
           "morning over first": pair("first", "morning"), "morning over overnight": pair("overnight", "morning"), "overnight over first": pair("first", "overnight"),
           "bestTimes": {"morning centre, first write's spread": best(mu["morning"], sp["first"]), "morning centre, overnight spread": best(mu["morning"], sp["overnight"]), "morning, own spread": best(mu["morning"], sp["morning"]), "first, own spread": best(mu["first"], sp["first"])}}
    k = [i for i, r in enumerate(rows) if r["own"]]
    yo = y[k]
    own = {}
    c27 = np.array([rows[i]["own"]["E"][27] + rows[i]["own"]["shift"] for i in k])
    for a in A.AGE:
        m = np.array([rows[i]["own"]["E"][a] + rows[i]["own"]["shift"] for i in k])
        own[a] = {"brier": float(brier(m, np.array([rows[i]["own"]["s"] for i in k]) * R[a], yo, c27).mean()), "missF": float(np.abs(yo - m).mean())}
    at = lambda age, what: float(np.interp(age, list(A.AGE), [own[a][what] for a in A.AGE]))
    age = {s: float(np.mean([15 + STATIONS[rows[i]["st"]] + 8 - (write_at(s, rows[i]["d"], STATIONS[rows[i]["st"]]) - utc(rows[i]["d"])).total_seconds() / 3600 for i in k])) for s in RUNS}
    est = {s: {"ageHours": round(age[s], 1), "brier": round(at(age[s], "brier"), 5), "missF": round(at(age[s], "missF"), 3)} for s in RUNS}
    out["ownBlend (an estimate)"] = {"stationDays": len(k), "byAge": {a: {q: round(v, 5) for q, v in x.items()} for a, x in own.items()}, "atOurWrites": est, "morningOverFirst": round(est["first"]["brier"] - est["morning"]["brier"], 5), "morningOverOvernight": round(est["overnight"]["brier"] - est["morning"]["brier"], 5)}
    ok = lambda p: p["brierGain"]["t"] >= 2 and min(h["gain"] for h in p["halves"]) > 0
    c = {"1 morning beats first": ok(out["morning over first"]), "2 morning beats overnight": ok(out["morning over overnight"]), "3 own blend 0.005 or more": out["ownBlend (an estimate)"]["morningOverFirst"] >= 0.005, "4 at least 1,500": len(rows) >= 1500}
    out["conditions"] = {q: bool(v) for q, v in c.items()}
    out["goesForward"] = all(out["conditions"].values())
    return out


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    if sys.argv[1] == "fetch":
        try:
            fetch(folder)
        except Stop as e:
            sys.exit(f"stopped, not asked again: {e}")
    else:
        nbs, ob = json.loads((folder / "nbs.json").read_text()), readings(Path(sys.argv[3]))
        print(json.dumps(proof(nbs, ob) if sys.argv[1] == "proof" else score(nbs, ob, Path(sys.argv[3])), indent=1))
