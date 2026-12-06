// The deciding arithmetic of register entry 2026-12-07-catalyst-range-coverage, kept apart from the file reading in
// scripts/backtest-catalyst-range.mjs so it can be tested with fixtures (scripts/catalyst-range.test.mjs).
// Every number here is the register's: change one and it is a new entry.

export const REPEAT_DAYS = 20;
export const VOLUME_RATIO = 1.5;
export const VOLUME_LOOKBACK = 60;
export const MIN_VOLUME_DAYS = 40;
export const MIN_OWN_EVENTS = 4;
export const PLACEBO_SHIFT = 10;
export const GAP_POINTS = 3.0;
export const T_MIN = 2;
export const REPAIR_TOLERANCE = 0.015;
export const STATED = 0.8;
const LEVEL_Q = { 50: [2, 3], 80: [1, 4], 95: [0, 5] };

const DAYMS = 86400000;
const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAYMS);
export const median = (a) => {
  const s = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The date gate. listings: [{symbol, date, time}] (time: time-pre-market | time-after-hours | anything else = not
 * supplied). prices: symbol -> {dates[], close[], volume[]} (every row, quote closes). Returns every event with its
 * reaction sessions, whether it is confirmed and why not, its reaction move, and the counts.
 */
export function gateEvents(listings, prices) {
  const bySym = new Map();
  for (const l of listings) {
    const k = `${l.symbol}|${l.date}`;
    const list = bySym.get(l.symbol) ?? new Map();
    if (!list.has(k)) list.set(k, l);
    bySym.set(l.symbol, list);
  }
  const events = [];
  const counts = { listed: 0, confirmed: 0, repeated: 0, lowVolume: 0, noRow: 0, noVolume: 0 };
  const perName = {};
  for (const [symbol, map] of bySym) {
    const list = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const p = prices[symbol];
    perName[symbol] = { listed: list.length, confirmed: 0 };
    list.forEach((l, i) => {
      counts.listed++;
      const n = dayNum(l.date);
      const repeated = (i > 0 && n - dayNum(list[i - 1].date) <= REPEAT_DAYS) || (i + 1 < list.length && dayNum(list[i + 1].date) - n <= REPEAT_DAYS);
      const ev = { symbol, date: l.date, time: l.time, reaction: [], confirmed: false, reason: null, move: null, end: null, shifted: null };
      events.push(ev);
      if (!p) { ev.reason = "noRow"; counts.noRow++; return; }
      let k = p.dates.findIndex((d) => d >= l.date);
      if (k < 1) { ev.reason = "noRow"; counts.noRow++; return; }
      const onDay = p.dates[k] === l.date;
      let idx;
      if (l.time === "time-pre-market") idx = [k];
      else if (l.time === "time-after-hours") idx = onDay ? [k + 1] : [k];
      else idx = onDay ? [k, k + 1] : [k];
      if (idx.some((x) => x >= p.dates.length)) { ev.reason = "noRow"; counts.noRow++; return; }
      ev.reaction = idx.map((x) => p.dates[x]);
      ev.end = ev.reaction[ev.reaction.length - 1];
      const first = idx[0], last = idx[idx.length - 1];
      ev.move = Math.log(p.close[last] / p.close[first - 1]);
      const sh = first + PLACEBO_SHIFT;
      ev.shifted = sh < p.dates.length ? p.dates[sh] : null;
      if (repeated) { ev.reason = "repeated"; counts.repeated++; return; }
      const before = p.volume.slice(Math.max(0, k - VOLUME_LOOKBACK), k).filter((v) => v != null && v > 0);
      const vmax = Math.max(...idx.map((x) => p.volume[x] ?? 0));
      if (before.length < MIN_VOLUME_DAYS || !(vmax > 0)) { ev.reason = "noVolume"; counts.noVolume++; return; }
      if (vmax < VOLUME_RATIO * median(before)) { ev.reason = "lowVolume"; counts.lowVolume++; return; }
      ev.confirmed = true;
      counts.confirmed++;
      perName[symbol].confirmed++;
    });
  }
  return { events, counts, perName };
}

/** A mean of 0/1 hits with its standard error clustered by calendar week (CR0). */
export function clusterMean(items) {
  const n = items.length;
  if (!n) return { n: 0, p: null, se: null };
  const p = items.reduce((a, x) => a + x.h, 0) / n;
  const by = new Map();
  for (const x of items) by.set(x.key, (by.get(x.key) ?? 0) + (x.h - p));
  let s = 0;
  for (const v of by.values()) s += v * v;
  return { n, p, se: Math.sqrt(s) / n };
}

export function gapOf(clean, other) {
  const a = clusterMean(clean), b = clusterMean(other);
  if (a.p == null || b.p == null) return { points: 0, t: 0, n: b.n };
  const se = Math.sqrt(a.se ** 2 + b.se ** 2);
  const points = 100 * (a.p - b.p);
  return { points, t: se > 0 ? (a.p - b.p) / se : 0, n: b.n };
}

const held = (w, level, lo = null, hi = null) => {
  const [i, j] = LEVEL_Q[level];
  const L = lo ?? w.q[i] * w.sd, H = hi ?? w.q[j] * w.sd;
  return w.R >= L && w.R <= H ? 1 : 0;
};

/** The repair's m for a week: own confirmed events ended before 1 January of the origin's year (4 or more), else pooled. */
export function repairMove(symbol, originYear, confirmed) {
  const cut = `${originYear}-01-01`;
  const own = confirmed.filter((e) => e.symbol === symbol && e.end < cut).map((e) => Math.abs(e.move));
  if (own.length >= MIN_OWN_EVENTS) return { m: median(own), own: true };
  const pooled = confirmed.filter((e) => e.end < cut).map((e) => Math.abs(e.move));
  return { m: median(pooled) ?? 0, own: false };
}

export function repairedBand(w, m) {
  const lo = w.q[1] * w.sd, hi = w.q[4] * w.sd;
  return { lo: -Math.sqrt(lo * lo + m * m), hi: Math.sqrt(hi * hi + m * m) };
}

/**
 * weeks: [{symbol, key (calendar-week number), origin (YYYY-MM-DD), dates[] (the week's kept sessions), R, sd, q[6]}].
 * Returns the groups, gap, halves, placebo, the ungated line and the verdict by the register's rule.
 */
export function score(weeks, gated) {
  const conf = new Map(), unconf = new Map(), anyListed = new Map(), shifted = new Map();
  const add = (m, k) => m.set(k, true);
  const confirmed = gated.events.filter((e) => e.confirmed);
  for (const e of gated.events) {
    for (const d of e.reaction) {
      add(anyListed, `${e.symbol}|${d}`);
      add(e.confirmed ? conf : unconf, `${e.symbol}|${d}`);
    }
    if (e.confirmed && e.shifted) add(shifted, `${e.symbol}|${e.shifted}`);
  }
  const has = (m, w) => w.dates.some((d) => m.has(`${w.symbol}|${d}`));
  const clean = [], event = [], ungated = [];
  let dropped = 0;
  for (const w of weeks) {
    const listed = has(anyListed, w);
    if (listed) ungated.push(w);
    if (has(unconf, w)) { dropped++; continue; }
    if (has(conf, w)) event.push(w);
    else if (!listed) clean.push(w);
  }
  const moveMemo = new Map();
  const mFor = (w) => {
    const k = `${w.symbol}|${w.origin.slice(0, 4)}`;
    if (!moveMemo.has(k)) moveMemo.set(k, repairMove(w.symbol, Number(w.origin.slice(0, 4)), confirmed).m);
    return moveMemo.get(k);
  };
  const hits = (list, level) => list.map((w) => ({ key: w.key, h: held(w, level) }));
  const repairedHits = (list) => list.map((w) => { const b = repairedBand(w, mFor(w)); return { key: w.key, h: held(w, 80, b.lo, b.hi) }; });
  const group = (list) => {
    const c80 = clusterMean(hits(list, 80));
    return { n: list.length, cov50: clusterMean(hits(list, 50)).p, cov80: c80.p, se80: c80.se, cov95: clusterMean(hits(list, 95)).p };
  };
  const rep = clusterMean(repairedHits(event));
  const groups = { clean: group(clean), event: group(event), repaired: { n: event.length, cov80: rep.p, se80: rep.se } };
  const gap = gapOf(hits(clean, 80), hits(event, 80));
  const keys = [...new Set([...clean, ...event].map((w) => w.key))].sort((a, b) => a - b);
  const cut = keys[Math.floor(keys.length / 2)];
  const halves = [["first", (w) => w.key < cut], ["second", (w) => w.key >= cut]].map(([label, f]) => {
    const c = clean.filter(f), e = event.filter(f);
    return { label, cleanWeeks: c.length, eventWeeks: e.length, gap: gapOf(hits(c, 80), hits(e, 80)), repaired80: clusterMean(repairedHits(e)).p };
  });
  const placeboWeeks = clean.filter((w) => has(shifted, w));
  const rest = clean.filter((w) => !has(shifted, w));
  const placebo = gapOf(hits(rest, 80), hits(placeboWeeks, 80));
  const ug = clusterMean(hits(ungated, 80));
  const widths = event.map((w) => { const b = repairedBand(w, mFor(w)); return (b.hi - b.lo) / ((w.q[4] - w.q[1]) * w.sd); });
  const medianMoveByName = {};
  for (const e of confirmed) (medianMoveByName[e.symbol] ??= []).push(Math.abs(e.move));
  for (const k of Object.keys(medianMoveByName)) medianMoveByName[k] = Number(median(medianMoveByName[k]).toFixed(4));

  const gapOk = (g) => g.points >= GAP_POINTS && g.t >= T_MIN;
  const repOk = (p) => p != null && Math.abs(p - STATED) <= REPAIR_TOLERANCE;
  const i = gapOk(gap) && halves.every((h) => gapOk(h.gap));
  const ii = repOk(groups.repaired.cov80) && halves.every((h) => repOk(h.repaired80));
  const trip = gapOk(placebo);
  const verdict = trip ? "VOID" : i && ii ? "PASS" : i ? "PART" : "NO EDGE";
  const p1 = (x) => (x == null ? "–" : `${(100 * x).toFixed(1)}%`);
  const headline =
    verdict === "VOID"
      ? `Void: weeks with a fake earnings date ten sessions after the real one also showed a gap of ${placebo.points.toFixed(1)} points, so the harness cannot be trusted.`
      : `In ${groups.event.n.toLocaleString("en-US")} earnings weeks of 44 large US stocks (2009-2026) the 80% weekly range held ${p1(groups.event.cov80)} of the time against ${p1(groups.clean.cov80)} in weeks without one (gap ${gap.points.toFixed(1)} points, t ${gap.t.toFixed(1)}); widening it by each stock's own median earnings move gave ${p1(groups.repaired.cov80)}. ${
          verdict === "PASS" ? "Passed: both halves agree." : verdict === "PART" ? "Passed in part: the gap is real in both halves, but this widening does not bring coverage back within 1.5 points of 80% in both halves." : "No edge by the registered rule."
        }`;
  return {
    verdict,
    headline,
    groups,
    gap,
    halves,
    placebo,
    ungated: { n: ungated.length, cov80: ug.p, gapPoints: ug.p == null || groups.clean.cov80 == null ? null : 100 * (groups.clean.cov80 - ug.p) },
    droppedWeeks: dropped,
    medianMoveByName,
    meanWidthMultiplier: widths.length ? Number((widths.reduce((a, b) => a + b, 0) / widths.length).toFixed(4)) : null,
    rule: { gapPoints: GAP_POINTS, tMin: T_MIN, repairTolerance: REPAIR_TOLERANCE, stated: STATED, volumeRatio: VOLUME_RATIO, repeatDays: REPEAT_DAYS, placeboShift: PLACEBO_SHIFT, partsHeld: { gap: i, repair: ii, placeboTripped: trip } },
  };
}
