// bp2 (beat the price, round 2 of 30, 2026-12-26): the scoreboard of the site's own shown chance against the price
// (register 2026-12-26-bp2-scoreboard-read, descriptive). The rules are bp1's research/bp1/inventory.py and models1's
// registered inventory read: the first made crowd row per subject, graded yes or no, 0 < price < 1, ours held to
// [0, 1]; t of the mean paired Brier difference clustered by due UTC day (CR1); the Murphy split on ten equal-width
// bands. Only the shown chance (detail.ours) is ever scored: no forward challenger's field reaches this file.
// Pure: no server, no network, no clock. Not advice; the price is never read into our chance.
//
// IMPORTS: none, so the node test runs this file.

export type BoardRow = { subject: string; made: string; due: string; quoted: number | null; hit: boolean | null; group: string | null; ours: number | null; hoursLeft: number | null };
type Scored = { t: string; p: number; o: number; y: number; day: string; hl: number | null };

const ll = (p: number, y: number) => {
  const q = Math.min(0.99, Math.max(0.01, p));
  return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
};
const lg = (p: number) => {
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p));
  return Math.log(q / (1 - q));
};
const sg = (x: number) => 1 / (1 + Math.exp(-x));
const rd = (x: number, k = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Reliability, resolution, uncertainty on ten equal-width bands. */
export function murphy(ps: number[], ys: number[]): { rel: number; res: number; unc: number } {
  const n = ps.length;
  const ybar = mean(ys);
  const bins = new Map<number, Array<[number, number]>>();
  ps.forEach((p, i) => {
    const b = Math.min(Math.floor(p * 10), 9);
    bins.set(b, [...(bins.get(b) ?? []), [p, ys[i]]]);
  });
  let rel = 0;
  let res = 0;
  for (const b of bins.values()) {
    const pm = mean(b.map((x) => x[0]));
    const om = mean(b.map((x) => x[1]));
    rel += b.length * (pm - om) ** 2;
    res += b.length * (om - ybar) ** 2;
  }
  return { rel: rel / n, res: res / n, unc: ybar * (1 - ybar) };
}

/** The mean of values grouped by day, with its CR1 day-clustered standard error and t. Null under two days. */
export function clustered(byDay: Map<string, number[]>): { m: number; se: number; t: number | null; days: number } | null {
  const all = [...byDay.values()].flat();
  const G = byDay.size;
  const n = all.length;
  if (!n || G < 2) return null;
  const m = mean(all);
  let s = 0;
  for (const v of byDay.values()) s += v.reduce((a, x) => a + (x - m), 0) ** 2;
  const se = Math.sqrt((G / (G - 1)) * s) / n;
  return { m, se, t: se > 0 ? m / se : null, days: G };
}

export type Score = {
  n: number; days: number; yes: number | null; brierOurs: number | null; brierPrice: number | null; gap: number | null; se: number | null; t: number | null;
  ci95: [number | null, number | null] | null; llOurs: number | null; llPrice: number | null; relOurs: number | null; resOurs: number | null;
  relPrice: number | null; resPrice: number | null; unc: number | null; saidOurs: number | null; saidPrice: number | null; oursCloser: number;
};

/** bp1's score(): Brier, log loss, Murphy split and the clustered gap, ours minus the price. */
export function score(rows: Scored[]): Score | null {
  if (!rows.length) return null;
  const n = rows.length;
  const ys = rows.map((r) => r.y);
  const bo = mean(rows.map((r) => (r.o - r.y) ** 2));
  const bp = mean(rows.map((r) => (r.p - r.y) ** 2));
  const byDay = new Map<string, number[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), (r.o - r.y) ** 2 - (r.p - r.y) ** 2]);
  const c = clustered(byDay);
  const mo = murphy(rows.map((r) => r.o), ys);
  const mp = murphy(rows.map((r) => r.p), ys);
  return {
    n, days: byDay.size, yes: rd(mean(ys)), brierOurs: rd(bo), brierPrice: rd(bp), gap: rd(bo - bp), se: c ? rd(c.se) : null, t: c && c.t != null ? rd(c.t, 2) : null,
    ci95: c ? [rd(c.m - 1.96 * c.se), rd(c.m + 1.96 * c.se)] : null,
    llOurs: rd(mean(rows.map((r) => ll(r.o, r.y)))), llPrice: rd(mean(rows.map((r) => ll(r.p, r.y)))),
    relOurs: rd(mo.rel), resOurs: rd(mo.res), relPrice: rd(mp.rel), resPrice: rd(mp.res), unc: rd(mo.unc),
    saidOurs: rd(mean(rows.map((r) => r.o))), saidPrice: rd(mean(rows.map((r) => r.p))),
    oursCloser: rows.filter((r) => Math.abs(r.o - r.y) < Math.abs(r.p - r.y)).length,
  };
}

const short = (s: Score | null) => (s ? { n: s.n, days: s.days, brierOurs: s.brierOurs, brierPrice: s.brierPrice, gap: s.gap, t: s.t } : null);

/** Logistic fit by Newton's method (bp1's logit_fit, same ridge and stop). */
function logitFit(X: number[][], y: number[], iters = 50, ridge = 1e-6): number[] {
  const k = X[0].length;
  let b = new Array(k).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(k).fill(0);
    const H = Array.from({ length: k }, () => new Array(k).fill(0));
    X.forEach((xi, i) => {
      const p = sg(xi.reduce((s, x, j) => s + b[j] * x, 0));
      const w = p * (1 - p);
      for (let a = 0; a < k; a++) {
        g[a] += (y[i] - p) * xi[a];
        for (let c = 0; c < k; c++) H[a][c] += w * xi[a] * xi[c];
      }
    });
    for (let a = 0; a < k; a++) H[a][a] += ridge;
    const M = H.map((row, a) => [...row, g[a]]);
    for (let i = 0; i < k; i++) {
      let piv = i;
      for (let r = i; r < k; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
      [M[i], M[piv]] = [M[piv], M[i]];
      for (let r = 0; r < k; r++) {
        if (r !== i && M[i][i] !== 0) {
          const f = M[r][i] / M[i][i];
          for (let c = i; c <= k; c++) M[r][c] -= f * M[i][c];
        }
      }
    }
    const d = M.map((row, i) => row[k] / row[i]);
    b = b.map((x, i) => x + d[i]);
    if (Math.max(...d.map(Math.abs)) < 1e-9) break;
  }
  return b;
}

/** Encompassing: y ~ a + bP logit(price) + bO (logit(ours) - logit(price)); bO > 0 means ours holds what the price lacks. Day-block jackknife SE. */
export function encompass(rows: Scored[]): { bPrice: number | null; bOursMinusPrice: number | null; se: number | null; t: number | null } | null {
  if (rows.length < 100) return null;
  const X = (rs: Scored[]) => rs.map((r) => [1, lg(r.p), lg(r.o) - lg(r.p)]);
  const b = logitFit(X(rows), rows.map((r) => r.y));
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const est: number[] = [];
  for (const d of days) {
    const sub = rows.filter((r) => r.day !== d);
    if (sub.length < 50) continue;
    est.push(logitFit(X(sub), sub.map((r) => r.y), 25)[2]);
  }
  const G = est.length;
  const m = G ? mean(est) : NaN;
  const se = G > 1 ? Math.sqrt(((G - 1) / G) * est.reduce((s, e) => s + (e - m) ** 2, 0)) : null;
  return { bPrice: rd(b[1], 3), bOursMinusPrice: rd(b[2], 3), se: se != null ? rd(se, 3) : null, t: se ? rd(b[2] / se, 2) : null };
}

const STAT: Array<[string, string]> = [["KXNFLRSHYDS", "rushing yards"], ["KXNFLRECYDS", "receiving yards"], ["KXNFLREC", "receptions"], ["KXNFLPASSYDS", "passing yards"], ["KXNFLTD", "touchdowns"]];
export const statOfTicker = (t: string) => STAT.find(([p]) => t.startsWith(`${p}-`))?.[1] ?? t.split("-")[0];
export const stationOfTicker = (t: string) => t.split("-")[0];

function cuts(rs: Scored[], key: (r: Scored) => number | null, edges: number[], label: (lo: number, hi: number) => string) {
  const out: Record<string, ReturnType<typeof short>> = {};
  for (let i = 0; i + 1 < edges.length; i++) {
    const sub = rs.filter((r) => {
      const k = key(r);
      return k != null && k >= edges[i] && k < edges[i + 1];
    });
    const s = short(score(sub));
    if (s) out[label(edges[i], edges[i + 1])] = s;
  }
  return out;
}

/** Where the gap sits: rows by how far ours is from the price, each with its share of the total paired difference. */
export function disagreement(rs: Scored[]) {
  const total = rs.reduce((s, r) => s + (r.o - r.y) ** 2 - (r.p - r.y) ** 2, 0);
  const cell = (sub: Scored[]) => {
    const s = short(score(sub));
    if (!s) return null;
    const part = sub.reduce((a, r) => a + (r.o - r.y) ** 2 - (r.p - r.y) ** 2, 0);
    return { ...s, shareOfGap: total !== 0 ? rd(part / total, 3) : null, saidOurs: rd(mean(sub.map((r) => r.o)), 3), saidPrice: rd(mean(sub.map((r) => r.p)), 3), happened: rd(mean(sub.map((r) => r.y)), 3) };
  };
  return {
    oursBelowBy012: cell(rs.filter((r) => r.p - r.o >= 0.12)),
    oursAboveBy012: cell(rs.filter((r) => r.o - r.p >= 0.12)),
    within012: cell(rs.filter((r) => Math.abs(r.o - r.p) < 0.12)),
    bySize: cuts(rs, (r) => Math.abs(r.o - r.p), [0, 0.03, 0.07, 0.12, 0.2, 1.01], (lo, hi) => `${lo}-${hi}`),
  };
}

/** The first made row per subject that can be scored, by group, and the first rows still waiting for a grade. */
export function firstRows(rows: BoardRow[]): { scored: Map<string, Scored[]>; waiting: Record<string, number> } {
  const first = new Map<string, BoardRow>();
  for (const r of rows) {
    const was = first.get(r.subject);
    if (!was || r.made < was.made) first.set(r.subject, r);
  }
  const scored = new Map<string, Scored[]>();
  const waiting: Record<string, number> = {};
  for (const r of first.values()) {
    const g = r.group ?? "unknown";
    if (r.ours == null || !Number.isFinite(r.ours) || r.quoted == null || !(r.quoted > 0 && r.quoted < 1)) continue;
    if (r.hit == null) {
      waiting[g] = (waiting[g] ?? 0) + 1;
      continue;
    }
    scored.set(g, [...(scored.get(g) ?? []), { t: r.subject, p: r.quoted, o: Math.min(1, Math.max(0, r.ours)), y: r.hit ? 1 : 0, day: r.due.slice(0, 10), hl: r.hoursLeft }]);
  }
  return { scored, waiting };
}

/** The whole scoreboard. Groups with at least 100 scored rows get every cut; smaller ones the headline only. */
export function scoreboard(rows: BoardRow[], opts: { group?: string | null } = {}) {
  const { scored, waiting } = firstRows(rows);
  const groups: Record<string, unknown> = {};
  for (const [g, rs] of [...scored.entries()].sort((a, b) => b[1].length - a[1].length)) {
    if (opts.group && g !== opts.group) continue;
    const all = score(rs);
    if (rs.length < 100) {
      groups[g] = { all };
      continue;
    }
    const days = [...new Set(rs.map((r) => r.day))].sort();
    const h = Math.floor(days.length / 2);
    const half = (part: string[]) => short(score(rs.filter((r) => part.includes(r.day))));
    const subOf = (r: Scored) => (g === "Props" ? statOfTicker(r.t) : stationOfTicker(r.t));
    const bySub: Record<string, unknown> = {};
    for (const k of [...new Set(rs.map(subOf))].sort()) {
      const s = score(rs.filter((r) => subOf(r) === k));
      if (s) bySub[k] = { n: s.n, days: s.days, brierOurs: s.brierOurs, brierPrice: s.brierPrice, gap: s.gap, t: s.t, relOurs: s.relOurs, relPrice: s.relPrice, resOurs: s.resOurs, resPrice: s.resPrice };
    }
    groups[g] = {
      all,
      halves: [half(days.slice(0, h)), half(days.slice(h))],
      encompass: encompass(rs),
      disagreement: disagreement(rs),
      byPrice: cuts(rs, (r) => r.p, [0, 0.1, 0.25, 0.4, 0.6, 0.75, 1], (lo, hi) => `${lo}-${hi}`),
      byHoursLeft: cuts(rs, (r) => r.hl, [0, 24, 36, 48, 72, 120, 10000], (lo, hi) => `${lo}-${hi}h`),
      bySub,
    };
  }
  return { rule: "first made crowd row per subject, graded yes or no, 0 < price < 1; ours = the shown chance only; t clustered by due UTC day", waiting, groups };
}
