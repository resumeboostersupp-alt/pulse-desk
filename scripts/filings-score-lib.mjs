// The registered filings tests' scoring (register family filings-2026-12-14: a1, a2, b1, b2, c1, with the size and
// forward-rows addenda). Pure: rows and price series in, results out. The driver is scripts/filings-score.mjs; it runs in
// GitHub Actions on the site's filings export and the encrypted price export, once, after the export is complete.
// Nothing here is tuned: every number below is the registered one.

export const COST = 0.005;
export const COST_CHEAP = 0.015;
export const costAt = (price) => (price < 5 ? COST_CHEAP : COST);
export const T_BAR = 3;
export const ARMS = ["GC_NEW", "MW_NEW", "RESTATE", "LATE", "AUD_RESIGN"];
export const MEASURES = [
  ["share_chg_12m", -1],
  ["accruals", -1],
  ["gross_prof", 1],
  ["asset_growth", -1],
  ["sue_xbrl", 1],
  ["fscore", 1],
];
const MIN_COMPANIES = 100;

// ---------------------------------------------------------------- statistics

export const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
export function tStat(xs) {
  if (xs.length < 3) return null;
  const m = mean(xs);
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
  return sd > 0 ? m / (sd / Math.sqrt(xs.length)) : null;
}
/** Newey-West t of the mean with `lag` lags (Bartlett weights). */
export function nwT(xs, lag) {
  const n = xs.length;
  if (n < 3) return null;
  const m = mean(xs);
  const e = xs.map((x) => x - m);
  let v = e.reduce((s, x) => s + x * x, 0) / n;
  for (let l = 1; l <= lag; l++) {
    let c = 0;
    for (let i = l; i < n; i++) c += e[i] * e[i - l];
    v += 2 * (1 - l / (lag + 1)) * (c / n);
  }
  return v > 0 ? m / Math.sqrt(v / n) : null;
}
/** t of the mean with standard errors clustered by `groupOf` (CR0). */
export function clusteredT(items, valueOf, groupOf) {
  const n = items.length;
  if (n < 3) return null;
  const m = mean(items.map(valueOf));
  const g = new Map();
  for (const it of items) g.set(groupOf(it), (g.get(groupOf(it)) ?? 0) + (valueOf(it) - m));
  if (g.size < 2) return null;
  let v = 0;
  for (const s of g.values()) v += s * s;
  v /= n * n;
  return v > 0 ? m / Math.sqrt(v) : null;
}
const normCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
function erf(x) {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
/** One-sided p of a t in the registered direction (dir +1: above zero; -1: below). */
export const oneSidedP = (t, dir) => (t == null ? 1 : 1 - normCdf(dir * t));
/** Holm at family-wise alpha: which of the p-values survive. */
export function holm(ps, alpha = 0.05) {
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const keep = new Array(ps.length).fill(false);
  for (let k = 0; k < order.length; k++) {
    if (order[k][0] <= alpha / (order.length - k)) keep[order[k][1]] = true;
    else break;
  }
  return keep;
}
const halves = (xs) => [xs.slice(0, Math.floor(xs.length / 2)), xs.slice(Math.floor(xs.length / 2))];

// ---------------------------------------------------------------- size (register size addendum)

/** Split ratios detected in a company's filed share counts: [{ at, ratio }] where ratio = later / earlier. */
export function detectSplits(series) {
  const s = [...series].filter((x) => x.shares > 0).sort((a, b) => (a.at < b.at ? -1 : 1));
  const out = [];
  for (let i = 1; i < s.length; i++) {
    const r = s[i].shares / s[i - 1].shares;
    for (let k = 2; k <= 50; k++) {
      if (Math.abs(r - k) <= 0.03 * k) out.push({ at: s[i].at, ratio: k });
      else if (Math.abs(r - 1 / k) <= 0.03 / k) out.push({ at: s[i].at, ratio: 1 / k });
    }
  }
  return out;
}
/** Market value at day t: adjusted close x shares known by t x splits detected after t. Null without a count. */
export function marketValue(adjClose, series, splits, t) {
  let shares = null;
  for (const x of series) if (x.at <= t && x.shares > 0 && (!shares || x.at >= shares.at)) shares = x;
  if (!shares) return null;
  let S = 1;
  for (const sp of splits) if (sp.at > t) S *= sp.ratio;
  return adjClose * shares.shares * S;
}

// ---------------------------------------------------------------- cells

/** 5 size quintiles x 3 momentum terciles over `rows` [{ key, size, mom }]: key -> cell id. */
export function cells(rows) {
  const ok = rows.filter((r) => r.size != null && r.mom != null && Number.isFinite(r.size) && Number.isFinite(r.mom));
  const rank = (arr, f, n) => {
    const s = [...arr].sort((a, b) => f(a) - f(b));
    const m = new Map();
    s.forEach((r, i) => m.set(r.key, Math.min(n - 1, Math.floor((i * n) / s.length))));
    return m;
  };
  const sz = rank(ok, (r) => r.size, 5);
  const mo = rank(ok, (r) => r.mom, 3);
  const out = new Map();
  for (const r of ok) out.set(r.key, `${sz.get(r.key)}-${mo.get(r.key)}`);
  return out;
}
/** Matched excess: each key's return minus its cell's equal-weighted mean return. */
export function matchedExcess(cellOf, retOf) {
  const sum = new Map();
  for (const [k, c] of cellOf) {
    const r = retOf.get(k);
    if (r == null) continue;
    const s = sum.get(c) ?? [0, 0];
    s[0] += r;
    s[1]++;
    sum.set(c, s);
  }
  const out = new Map();
  for (const [k, c] of cellOf) {
    const r = retOf.get(k);
    const s = sum.get(c);
    if (r != null && s && s[1] > 0) out.set(k, r - s[0] / s[1]);
  }
  return out;
}
export const sizeBand = (mv) => (mv == null ? null : mv < 3e8 ? "<$300M" : mv < 2e9 ? "$300M-$2B" : ">$2B");

/** Quintile 1..5 of each key by value; null under MIN_COMPANIES. */
export function quintiles(entries) {
  if (entries.length < MIN_COMPANIES) return null;
  const s = [...entries].sort((a, b) => a[1] - b[1]);
  const m = new Map();
  s.forEach(([k], i) => m.set(k, Math.min(5, Math.floor((i * 5) / s.length) + 1)));
  return m;
}

// ---------------------------------------------------------------- the long-short monthly sort

/**
 * One month of a sort: the long leg (quintile `longQ`) minus the short leg (the other end), matched excess, gross and
 * net of costs on turnover against the previous month's legs. `ex` key -> matched excess; `price` key -> entry price.
 */
export function legMonth(q, ex, price, longQ, prev) {
  const shortQ = longQ === 5 ? 1 : 5;
  const legs = { long: [], short: [] };
  for (const [k, n] of q) {
    if (!ex.has(k)) continue;
    if (n === longQ) legs.long.push(k);
    else if (n === shortQ) legs.short.push(k);
  }
  if (!legs.long.length || !legs.short.length) return null;
  const legRet = (ks) => mean(ks.map((k) => ex.get(k)));
  const legCost = (ks, before) => {
    const was = new Set(before ?? []);
    return ks.reduce((s, k) => s + (was.has(k) ? 0 : costAt(price.get(k) ?? 10)), 0) / ks.length;
  };
  const gross = legRet(legs.long) - legRet(legs.short);
  const net = gross - legCost(legs.long, prev?.long) - legCost(legs.short, prev?.short);
  return { gross, net, long: legs.long, short: legs.short, longRet: legRet(legs.long), shortRet: legRet(legs.short) };
}

/** The registered monthly verdict: mean net > 0 with t >= 3 (plain or Newey-West) and both halves > 0; too few under `minMonths`. */
export function monthlyVerdict(months, minMonths, nwLag) {
  const nets = months.map((m) => m.net);
  if (nets.length < minMonths) return { verdict: "too few to tell", months: nets.length };
  const t = nwLag == null ? tStat(nets) : nwT(nets, nwLag);
  const [a, b] = halves(nets);
  const pass = mean(nets) > 0 && t != null && t >= T_BAR && mean(a) > 0 && mean(b) > 0;
  return { verdict: pass ? "passed" : "did not pass", months: nets.length, meanNet: mean(nets), meanGross: mean(months.map((m) => m.gross)), t, halves: [mean(a), mean(b)], p: oneSidedP(t, 1) };
}

/**
 * B1's own words: "A repeat of the same arm by the same company within 365 days is not a new event." The first of each run
 * of repeats; what follows within 365 days of a counted event is dropped (the rule of the forward record,
 * src/lib/filings/forward-judge.ts newEvents). `rows` hold cik, arm and day, and may reach back before the test's first day,
 * so a repeat of an older warning is dropped too. Until earn6 (2026-12-30) the scorer counted every repeat.
 */
export function firstWarnings(rows) {
  const last = new Map(), out = [];
  for (const r of [...rows].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))) {
    const k = `${r.cik}|${r.arm}`, was = last.get(k);
    if (was != null && (Date.parse(r.day) - Date.parse(was)) / 86_400_000 <= 365) continue;
    last.set(k, r.day);
    out.push(r);
  }
  return out;
}

/** The registered event verdict for one arm (direction -1): net = mean + cost < 0, t <= -3 clustered by month, both halves < 0. */
export function eventVerdict(events, minEvents = 100) {
  if (events.length < minEvents) return { verdict: "too few to tell", n: events.length };
  const sorted = [...events].sort((a, b) => (a.day < b.day ? -1 : 1));
  const net = (e) => e.ex + e.cost;
  const t = clusteredT(sorted, net, (e) => e.day.slice(0, 7));
  const [a, b] = halves(sorted);
  const m = mean(sorted.map(net));
  return { n: sorted.length, meanNet: m, meanGross: mean(sorted.map((e) => e.ex)), t, halves: [mean(a.map(net)), mean(b.map(net))], p: oneSidedP(t, -1), pre: m < 0 && t != null && t <= -T_BAR && mean(a.map(net)) < 0 && mean(b.map(net)) < 0 };
}

/**
 * What each registered test still waits for, or "" when it may run (earn1, 2026-12-30). `waiting` is the site's own count
 * (reader.server.ts filingsStatus) of the papers inside the tests' dates that are not read yet.
 *
 * Before: "every company marked done", which a company with a new paper undoes each week, and for c1 "figures for 90% of
 * companies", which can never be met: about a fifth of the companies file no such figures (4,319 of 5,489 have them, all
 * asked). And c1's months start in 2011-07 while the export's figures start with 2018's papers, so it waits for the
 * older years as a2 does.
 * @returns {Record<"a1" | "a2" | "b1" | "b2" | "c1", string>}
 */
export function readiness(status, hasLabels) {
  const w = status?.waiting;
  const all = (x) => ({ a1: x, a2: x, b1: x, b2: x, c1: x });
  if (!w || !(status.companies?.companies > 0)) return all("the site's status does not say what is still waiting");
  const lists = w.listsUnread > 0 ? `${w.listsUnread} companies' filing lists are not read` : "";
  const papers = lists || (w.papers > 0 ? `${w.papers} yearly, quarterly and warning papers from 2018 on are not read` : "");
  const older = w.olderListsUnread > 0 ? `the lists before 2018 of ${w.olderListsUnread} companies are not read` : w.older > 0 ? `${w.older} papers from before 2018 are not read` : "";
  return {
    a1: papers,
    b1: papers,
    b2: lists || (w.releases > 0 ? `${w.releases} results releases are not read` : hasLabels ? "" : "the 300 releases labelled by hand (research/filings-guidance-labels.json) are not in the repository"),
    a2: papers || older,
    c1: w.factsUnread > 0 ? `${w.factsUnread} companies' figures are not asked for` : older ? `the export's figures start with 2018's papers and this test's months in July 2011: ${older}` : w.figuresBeforeOlderLists > 0 ? `${w.figuresBeforeOlderLists} companies' figures were read before their older lists, so their older papers carry none` : "",
  };
}
