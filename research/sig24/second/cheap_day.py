"""sig24: one finished day of the Under $10 list (arms A and B), rebuilt from the closes and volumes the site held.
usage: cheap_day.py <held bars> <day> <record file...>"""
import sys, json, pickle
day = sys.argv[2]; _, S = pickle.load(open(sys.argv[1], "rb")); base, arm = None, {"cheap-a": {}, "cheap-b": {}}; past = {}
for f in sys.argv[3:]:
    for l in open(f):
        if '"cheap-' not in l[:300]: continue
        r = json.loads(l)
        if r["kind"] == "cheap-base":
            for k, q in r["detail"]["counted"].items():
                for s in q: past.setdefault(("cheap-" + k.lower(), s), []).append(r["slot"][:10])
        if r["slot"][:10] != day: continue
        if r["kind"] == "cheap-base": base = r["detail"]
        elif r["kind"] in arm: arm[r["kind"]][r["subject"]] = r["detail"]
mean = lambda x: sum(x) / len(x)
held, off, A, R = 0, [], [], []
for s, close in base["members"]:
    b = S.get(s)
    if not b or day not in b["d"]: continue
    t = b["d"].index(day); c, v = b["c"], b["v"]
    if t < 62: continue
    held += 1
    if abs(c[t] / close - 1) > .001: off.append(s)
    if not 1 <= c[t] < 10: print("outside $1 to $10:", s, c[t])
    R.append((c[t] / c[t - 20] - 1, s))
    before = [a * w for a, w in zip(c[t - 20:t], v[t - 20:t]) if w]
    if c[t] >= max(c[t - 62:t + 1]): A.append((s, round(c[t] * v[t] / mean(before), 2) if v[t] and before else None))
R.sort(key=lambda x: (-x[0], x[1])); top = [s for _, s in R[:len(base["members"]) // 10]]
print("group", len(base["members"]), "with held bars", held, "closes off", len(off), "| raw", base["raw"], "| counted", {k: list(v) for k, v in arm.items()})
print("A: at a 63-session high here", A)
for s, d in arm["cheap-b"].items():
    r = next((x for x, q in R if q == s), None)
    print("B", s, "recorded", round(d["ret20"], 4), "here", None if r is None else round(r, 4), "place here", None if r is None else top.index(s) + 1 if s in top else "not in the tenth")
c = set(arm["cheap-b"]); order = [q for q in top if q not in c][:80]
sess = sorted({q for b in S.values() for q in b["d"][-25:]}); win = [q for q in sess if q < day][-19:]
free = [s for s in order if not any(q in win for q in past.get(("cheap-b", s), []))]
print("others in the tenth here", len(order), "not counted because counted in the 19 sessions before:", len(order) - len(free), "| no such reason:", [(s, round(next(x for x, q in R if q == s), 4), past.get(("cheap-b", s))) for s in free][:20])
