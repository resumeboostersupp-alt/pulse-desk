#!/usr/bin/env python3
"""bp1 (beat the price, round 1 of 20): descriptive read of exported `estimates` rows.
Usage: python3 -I inventory.py <estimates-full.ndjson> > out.json
Scores only the shown "ours" against the price (crowd rows), never a forward challenger's outcome.
Rules (as models1's registered inventory read): first made row per ticker, graded, 0<price<1, 0<=ours<=1.
t: mean paired Brier difference clustered by due UTC day (CR1). Murphy split: 10 equal-width bands.
Diagnostics (descriptive, in-sample unless named LODO): encompassing logit regression and a
leave-one-day-out blend weight. These are NOT a pick: the site's chance never reads the price."""
import json, sys, math, collections, re

def lg(p): p = min(max(p, 1e-4), 1 - 1e-4); return math.log(p / (1 - p))
def sg(x): return 1 / (1 + math.exp(-x))
def ll(p, y): p = min(max(p, 0.01), 0.99); return -(y * math.log(p) + (1 - y) * math.log(1 - p))

def murphy(ps, ys):
    n = len(ps); ybar = sum(ys) / n; rel = res = 0.0
    bins = collections.defaultdict(list)
    for p, y in zip(ps, ys): bins[min(int(p * 10), 9)].append((p, y))
    for b in bins.values():
        k = len(b); pm = sum(p for p, _ in b) / k; om = sum(y for _, y in b) / k
        rel += k * (pm - om) ** 2; res += k * (om - ybar) ** 2
    return rel / n, res / n, ybar * (1 - ybar)

def clustered(diffs_by_day):
    days = list(diffs_by_day); G = len(days)
    allv = [v for d in days for v in diffs_by_day[d]]; n = len(allv)
    if n == 0 or G < 2: return None
    m = sum(allv) / n
    s = sum((sum(v - m for v in diffs_by_day[d])) ** 2 for d in days)
    se = math.sqrt(G / (G - 1) * s) / n
    return m, se, (m / se if se > 0 else float('nan')), G

def score(rows):
    if not rows: return None
    ps = [r['p'] for r in rows]; os_ = [r['o'] for r in rows]; ys = [r['y'] for r in rows]
    n = len(rows)
    bo = sum((o - y) ** 2 for o, y in zip(os_, ys)) / n
    bp = sum((p - y) ** 2 for p, y in zip(ps, ys)) / n
    byday = collections.defaultdict(list)
    for r in rows: byday[r['day']].append((r['o'] - r['y']) ** 2 - (r['p'] - r['y']) ** 2)
    c = clustered(byday)
    ro = murphy(os_, ys); rp = murphy(ps, ys)
    return dict(n=n, days=len(byday), yes=round(sum(ys) / n, 4), brierOurs=round(bo, 4), brierPrice=round(bp, 4),
                gap=round(bo - bp, 4), se=round(c[1], 4) if c else None, t=round(c[2], 2) if c else None,
                ci95=[round(c[0] - 1.96 * c[1], 4), round(c[0] + 1.96 * c[1], 4)] if c else None,
                llOurs=round(sum(ll(o, y) for o, y in zip(os_, ys)) / n, 4), llPrice=round(sum(ll(p, y) for p, y in zip(ps, ys)) / n, 4),
                relOurs=round(ro[0], 4), resOurs=round(ro[1], 4), relPrice=round(rp[0], 4), resPrice=round(rp[1], 4), unc=round(ro[2], 4),
                saidOurs=round(sum(os_) / n, 4), saidPrice=round(sum(ps) / n, 4),
                oursWins=sum(1 for r in rows if abs(r['o'] - r['y']) < abs(r['p'] - r['y'])))

def logit_fit(X, y, iters=50, ridge=1e-6):
    k = len(X[0]); b = [0.0] * k
    for _ in range(iters):
        g = [0.0] * k; H = [[0.0] * k for _ in range(k)]
        for xi, yi in zip(X, y):
            z = sum(bj * xj for bj, xj in zip(b, xi)); p = sg(z); w = p * (1 - p)
            for a in range(k):
                g[a] += (yi - p) * xi[a]
                for c in range(k): H[a][c] += w * xi[a] * xi[c]
        for a in range(k): H[a][a] += ridge
        # solve H d = g (small k, Gauss)
        M = [H[a][:] + [g[a]] for a in range(k)]
        for i in range(k):
            piv = max(range(i, k), key=lambda r: abs(M[r][i])); M[i], M[piv] = M[piv], M[i]
            for r in range(k):
                if r != i and M[i][i] != 0:
                    f = M[r][i] / M[i][i]
                    for c in range(i, k + 1): M[r][c] -= f * M[i][c]
        d = [M[i][k] / M[i][i] for i in range(k)]
        b = [bj + dj for bj, dj in zip(b, d)]
        if max(abs(x) for x in d) < 1e-9: break
    # standard errors from inverse Hessian (unclustered; indicative only)
    return b

def encompass(rows):
    """y ~ a + bP*logit(price) + bO*(logit(ours)-logit(price)). bO>0 => ours carries information the price lacks."""
    if len(rows) < 100: return None
    X = [[1.0, lg(r['p']), lg(r['o']) - lg(r['p'])] for r in rows]; y = [r['y'] for r in rows]
    b = logit_fit(X, y)
    # day-block jackknife SE for bO
    days = sorted(set(r['day'] for r in rows)); est = []
    for d in days:
        sub = [r for r in rows if r['day'] != d]
        if len(sub) < 50: continue
        est.append(logit_fit([[1.0, lg(r['p']), lg(r['o']) - lg(r['p'])] for r in sub], [r['y'] for r in sub], iters=25)[2])
    G = len(est); m = sum(est) / G
    se = math.sqrt((G - 1) / G * sum((e - m) ** 2 for e in est)) if G > 1 else None
    return dict(a=round(b[0], 3), bPrice=round(b[1], 3), bOursMinusPrice=round(b[2], 3), seJackknifeDay=round(se, 3) if se else None,
                t=round(b[2] / se, 2) if se else None)

def lodo_blend(rows, grid=None):
    """Leave-one-day-out: pick w on other days (logit blend of ours into price), score the held-out day.
    Descriptive only (the blend reads the price, so it can never be 'our' chance)."""
    grid = grid or [i / 20 for i in range(0, 21)]
    days = sorted(set(r['day'] for r in rows)); out = []; ws = []
    def br(sub, w): return sum((sg((1 - w) * lg(r['p']) + w * lg(r['o'])) - r['y']) ** 2 for r in sub)
    for d in days:
        tr = [r for r in rows if r['day'] != d]; te = [r for r in rows if r['day'] == d]
        w = min(grid, key=lambda w: br(tr, w)); ws.append(w)
        for r in te:
            q = sg((1 - w) * lg(r['p']) + w * lg(r['o'])); out.append(dict(day=d, d=(q - r['y']) ** 2 - (r['p'] - r['y']) ** 2))
    byday = collections.defaultdict(list)
    for o in out: byday[o['day']].append(o['d'])
    c = clustered(byday)
    wall = min(grid, key=lambda w: br(rows, w))
    return dict(wInSample=wall, wLodoMedian=sorted(ws)[len(ws) // 2] if ws else None,
                gainVsPrice=round(-c[0], 5) if c else None, t=round(-c[2], 2) if c else None)

def disagree(rows):
    out = {}
    for lo, hi in [(0, .03), (.03, .07), (.07, .12), (.12, .2), (.2, 1.01)]:
        sub = [r for r in rows if lo <= abs(r['o'] - r['p']) < hi]
        s = score(sub)
        if s: out[f"{lo}-{hi}"] = {k: s[k] for k in ('n', 'days', 'brierOurs', 'brierPrice', 'gap', 't', 'oursWins')}
    # direction: when ours > price, how often yes vs both said
    for name, cond in [('oursAbove', lambda r: r['o'] > r['p'] + .05), ('oursBelow', lambda r: r['o'] < r['p'] - .05)]:
        sub = [r for r in rows if cond(r)]
        if sub: out[name] = dict(n=len(sub), saidOurs=round(sum(r['o'] for r in sub) / len(sub), 3), saidPrice=round(sum(r['p'] for r in sub) / len(sub), 3), happened=round(sum(r['y'] for r in sub) / len(sub), 3))
    return out

def bands(rows, key):
    out = {}
    for b in range(10):
        sub = [r for r in rows if min(int(r[key] * 10), 9) == b]
        if sub: out[f"{b*10}-{b*10+10}"] = dict(n=len(sub), said=round(sum(r[key] for r in sub) / len(sub), 3), happened=round(sum(r['y'] for r in sub) / len(sub), 3))
    return out

STAT = [('KXNFLRSHYDS', 'rushing yards'), ('KXNFLRECYDS', 'receiving yards'), ('KXNFLREC', 'receptions'), ('KXNFLPASSYDS', 'passing yards'), ('KXNFLTD', 'touchdowns')]
def stat_of(t):
    for p, n in STAT:
        if t.startswith(p + '-'): return n
    return t.split('-')[0]
def station_of(t): return t.split('-')[0]

def main(path):
    first = {}
    kinds = collections.Counter(); groups = collections.Counter()
    fwd = collections.Counter()
    for line in open(path):
        r = json.loads(line); kinds[r['kind']] += 1
        if r['kind'] != 'crowd': continue
        d = r.get('detail') or {}; g = d.get('group'); groups[g] += 1
        for f in ('oursNws', 'oursObs', 'oursEns', 'oursInj', 'oursInj2', 'oursRecal', 'oursSharp'):
            if d.get(f) is not None: fwd[f'{g}:{f}'] += 1
        t = r['subject']
        if t not in first or r['made_at'] < first[t]['made_at']: first[t] = r
    rows = collections.defaultdict(list); ungraded = collections.Counter()
    for t, r in first.items():
        d = r['detail'] or {}; g = d.get('group'); o = d.get('ours'); p = r['quoted']
        if o is None or p is None or not (0 < p < 1): continue
        if r['hit'] is None: ungraded[g] += 1; continue
        hl = d.get('hoursLeft')
        rows[g].append(dict(t=t, p=float(p), o=min(max(float(o), 0), 1), y=1 if r['hit'] else 0, day=r['due_at'][:10],
                            made=r['made_at'], hl=hl, label=d.get('label', ''), title=d.get('title', '')))
    res = dict(kinds=dict(kinds.most_common()), crowdRowsByGroup=dict(groups), forwardFieldsNonNull=dict(fwd),
               ungradedFirstRowsWithOurs=dict(ungraded), groups={})
    for g, rs in rows.items():
        e = dict(all=score(rs))
        if len(rs) >= 100:
            e['encompass'] = encompass(rs); e['lodoBlend'] = lodo_blend(rs); e['disagree'] = disagree(rs)
            e['bandsOurs'] = bands(rs, 'o'); e['bandsPrice'] = bands(rs, 'p')
            # price bucket
            pb = {}
            for lo, hi in [(0, .1), (.1, .25), (.25, .4), (.4, .6), (.6, .75), (.75, 1)]:
                s = score([r for r in rs if lo <= r['p'] < hi])
                if s: pb[f"{lo}-{hi}"] = {k: s[k] for k in ('n', 'days', 'brierOurs', 'brierPrice', 'gap', 't')}
            e['byPriceBucket'] = pb
            hb = {}
            for lo, hi in [(0, 24), (24, 36), (36, 48), (48, 72), (72, 120), (120, 10000)]:
                s = score([r for r in rs if r['hl'] is not None and lo <= r['hl'] < hi])
                if s: hb[f"{lo}-{hi}h"] = {k: s[k] for k in ('n', 'days', 'brierOurs', 'brierPrice', 'gap', 't')}
            e['byHoursLeft'] = hb
            by = collections.defaultdict(list)
            for r in rs: by[stat_of(r['t']) if g == 'Props' else station_of(r['t'])].append(r)
            e['bySub'] = {k: {kk: s[kk] for kk in ('n', 'days', 'brierOurs', 'brierPrice', 'gap', 't', 'resOurs', 'resPrice', 'relOurs', 'relPrice')}
                          for k, v in sorted(by.items()) for s in [score(v)] if s}
            if g == 'Props':
                for k, v in by.items():
                    if len(v) >= 200: e['bySub'][k]['encompass'] = encompass(v)
            byd = collections.defaultdict(list)
            for r in rs: byd[r['day']].append(r)
            e['byDueDay'] = {k: {kk: s[kk] for kk in ('n', 'brierOurs', 'brierPrice', 'gap')} for k, v in sorted(byd.items()) for s in [score(v)] if s}
            # halves by due day
            ds = sorted(byd); h = len(ds) // 2
            e['halves'] = [{k: s[k] for k in ('n', 'days', 'gap', 't')} for part in (ds[:h], ds[h:]) for s in [score([r for d in part for r in byd[d]])] if s]
        res['groups'][g] = e
    json.dump(res, sys.stdout, indent=1)

if __name__ == '__main__': main(sys.argv[1])
