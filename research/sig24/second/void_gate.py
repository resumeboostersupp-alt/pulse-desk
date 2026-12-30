"""sig24: industry momentum (2026-12-08-sig-02), second implementation from the entry's words, and its false-pass check
looked at by side. The check voids a test when random picks reach |t| above 2 too often. Random picks trade more and pay
the cost, so they lose steadily: this counts how many of those |t| were losses, and what is left before costs.
usage: void_gate.py <49 industries zip> [paths]"""
import sys, zipfile, random
from bisect import insort
Z = zipfile.ZipFile(sys.argv[1]); text = Z.read(Z.namelist()[0]).decode("latin1").splitlines(); paths = int(sys.argv[2]) if len(sys.argv) > 2 else 200
i = next(k for k, l in enumerate(text) if "Average Value Weighted Returns -- Monthly" in l); names = [x.strip() for x in text[i + 1].split(",")[1:]]
R = {}
for l in text[i + 2:]:
    p = l.split(",")
    if not p[0].strip().isdigit() or len(p[0].strip()) != 6: break
    y = p[0].strip(); R[int(y[:4]) * 12 + int(y[4:]) - 1] = [None if float(x) <= -99 else float(x) / 100 for x in p[1:]]
def tstat(x, lag=3):
    n = len(x); m = sum(x) / n; e = [a - m for a in x]; s = sum(a * a for a in e) / n
    for k in range(1, lag + 1): s += 2 * (1 - k / (lag + 1)) * sum(e[a] * e[a - k] for a in range(k, n)) / n
    return m, m / (s / n) ** .5
grow = {}                                       # last month of a window -> each industry's gain over its 11 months
for t in R:
    if all(t - k in R for k in range(11)):
        g = []
        for j in range(len(names)):
            v = 1.0
            for k in range(11):
                r = R[t - k][j]
                if r is None: v = None; break
                v *= 1 + r
            g.append(v)
        grow[t] = g
FIRST, LAST, CUT = 1927 * 12, 2025 * 12 + 11, 1976 * 12
def run(window):
    prev, out = None, []
    for h in range(FIRST, LAST + 1):
        w, real = window(h), h - 2
        if w not in grow or real not in grow or h not in R or h - 1 not in R: prev = None; continue
        ok = [j for j in range(len(names)) if grow[w][j] is not None and grow[real][j] is not None and R[h][j] is not None and R[h - 1][j] is not None]
        top = set(sorted(ok, key=lambda j: (-grow[w][j], names[j]))[:5])
        turn = 1 if prev is None else len(top - prev) / 5; prev = top
        gross = sum(R[h][j] for j in top) / 5 - sum(R[h][j] for j in ok) / len(ok)
        out.append((h, gross, gross - .002 * turn, turn))
    return out
def halves(rows, col): return [tstat([r[col] for r in rows if (r[0] < CUT) == e]) for e in (True, False)]
real = run(lambda h: h - 2)
for col, w in ((1, "before costs"), (2, "after costs")): print(w, [(round(m * 100, 3), round(t, 3)) for m, t in halves(real, col)], "months", len(real), "turnover", round(sum(r[3] for r in real) / len(real), 3))
rng = random.Random(24); years = sorted({m // 12 for m in R}); C = {(c, e, s): 0 for c in (1, 2) for e in (0, 1) for s in ("gain", "loss")}; T = []
for _ in range(paths):
    def win(h):
        while True:
            y = rng.choice(years[1:])
            if y != (h - 2) // 12: return y * 12 + (h - 2) % 12
    r = run(win); T.append(sum(x[3] for x in r) / len(r))
    for c in (1, 2):
        for e, (m, t) in enumerate(halves(r, c)):
            if abs(t) > 2: C[c, e, "gain" if t > 0 else "loss"] += 1
print("random windows", paths, "turnover", round(sum(T) / paths, 3))
for c, w in ((1, "before costs"), (2, "after costs")): print(" ", w, {f"{('to 1975', 'from 1976')[e]} {s}": C[c, e, s] for e in (0, 1) for s in ("gain", "loss")})
