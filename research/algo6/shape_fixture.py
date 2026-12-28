"""algo6: props-shape-v1's chances for made-up players, from the study's own functions, so the site's code can be checked
against them (src/lib/algo6/shadows.test.ts). No real player, price or outcome.

    python3 shape_fixture.py > shape-fixture.json
"""
import json
import random

import props_shape as S

R, P = random.Random(6), S.P
par = {s: (1.0, 0.24) for s in range(3)}
out = []
for i in range(90):
    st = S.STAT[i % 3]
    n, m = R.randint(3, 15), R.choice([2, 4, 6] if st == "rec" else [8, 25, 60, 95])
    h = [0 if R.random() < 0.15 else max(0 if st == "rec" else -4, round(R.gauss(m, m * R.choice([0.3, 0.7, 1.1])))) for _ in range(n)]
    if i % 30 == 0:
        h = [0] * n
    T = S.table([{"h": h, "stat": st, "y": 0}])
    if not len(T["t"]):
        continue
    raw = S.raw(T, "S3", par)
    out.append({"stat": st, "h": h, "chances": [[int(t), round(float(p), 9)] for t, p in zip(T["t"], raw)]})
print(json.dumps(out, separators=(",", ":")))
