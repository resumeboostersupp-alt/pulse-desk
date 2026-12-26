#!/usr/bin/env python3
"""bp1: where the gap sits. Share of the Brier gap from large disagreements, by direction; descriptive only."""
import json, sys, collections
sys.path.insert(0, __file__.rsplit('/', 1)[0])
first = {}
for line in open(sys.argv[1]):
    r = json.loads(line)
    if r['kind'] != 'crowd': continue
    t = r['subject']
    if t not in first or r['made_at'] < first[t]['made_at']: first[t] = r
out = {}
for g in ('Props', 'Weather'):
    rows = []
    for t, r in first.items():
        d = r['detail'] or {}
        if d.get('group') != g or d.get('ours') is None or r['quoted'] is None or not (0 < r['quoted'] < 1) or r['hit'] is None: continue
        rows.append((float(d['ours']), float(r['quoted']), 1 if r['hit'] else 0, t, d.get('label', ''), r['made_at'], d.get('hoursLeft')))
    n = len(rows); tot = sum((o - y) ** 2 - (p - y) ** 2 for o, p, y, *_ in rows)
    e = dict(n=n, gapSum=round(tot, 2))
    for name, f in [('big_up', lambda o, p: o - p >= .12), ('big_down', lambda o, p: p - o >= .12), ('small', lambda o, p: abs(o - p) < .12)]:
        s = [x for x in rows if f(x[0], x[1])]
        if not s: continue
        gs = sum((o - y) ** 2 - (p - y) ** 2 for o, p, y, *_ in s)
        e[name] = dict(n=len(s), shareRows=round(len(s) / n, 3), shareGap=round(gs / tot, 3), said=round(sum(x[0] for x in s) / len(s), 3),
                       price=round(sum(x[1] for x in s) / len(s), 3), happened=round(sum(x[2] for x in s) / len(s), 3))
    # repeat writes: how often is ours identical across a player's tickers' daily rows (stale)?
    out[g] = e
    if g == 'Props':
        st = collections.Counter()
        for o, p, y, t, lab, m, hl in rows:
            if abs(o - p) >= .2: st[t.split('-')[0] + (' up' if o > p else ' down')] += 1
        e['bigByStatDir'] = dict(st)
# Props: how often does ours change between repeat rows of the same ticker?
same = diff = 0; pmove = []
rows_by_t = collections.defaultdict(list)
for line in open(sys.argv[1]):
    r = json.loads(line)
    if r['kind'] == 'crowd' and (r['detail'] or {}).get('group') == 'Props' and r['detail'].get('ours') is not None:
        rows_by_t[r['subject']].append((r['made_at'], r['detail']['ours'], r['quoted']))
for t, v in rows_by_t.items():
    v.sort()
    for a, b in zip(v, v[1:]):
        if abs(a[1] - b[1]) < 1e-9: same += 1
        else: diff += 1
        if a[2] is not None and b[2] is not None: pmove.append(abs(a[2] - b[2]))
pmove.sort()
out['PropsRepeatRows'] = dict(oursUnchanged=same, oursChanged=diff, priceMoveMedian=pmove[len(pmove) // 2] if pmove else None,
                              priceMoveP90=pmove[int(len(pmove) * .9)] if pmove else None)
json.dump(out, sys.stdout, indent=1)
