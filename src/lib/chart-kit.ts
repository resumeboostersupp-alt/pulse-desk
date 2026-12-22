// The shared chart foundation's pure parts (charts-a, owner 2026-12-14 "lets continu upgrading our ui/ux and our
// charts"): the one-line plain summary under a chart, the time ranges a stored series can fill, the "as of" words
// with a stale flag, round axis ticks, the point under a pointer, and a downsampler for long series. Display only:
// each function re-says figures the chart already draws; none makes a new figure.

export type Pt = { t: number; v: number };

/**
 * How a series' values read: a price (move in percent), a chance from 0 to 1 (move in points, "in 100"), or a level
 * that can be zero or negative (a rate, a spread, a score: move in its own unit, never in percent).
 */
export type ChartUnit = "price" | "chance" | "level";

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Finite points only, oldest first; a repeated time keeps its last value. */
export function cleanPoints(pts: ReadonlyArray<Pt | null | undefined>): Pt[] {
  const byT = new Map<number, number>();
  for (const p of pts ?? []) if (p && Number.isFinite(p.t) && Number.isFinite(p.v)) byT.set(p.t, p.v);
  return [...byT.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t, v }));
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "40 minutes", "7 hours", "10 days", "6 months", "5 years". */
export function spanWords(ms: number): string {
  if (!(ms > 0)) return "an instant";
  if (ms < HOUR) return plural(Math.max(1, Math.round(ms / MIN)), "minute");
  if (ms < DAY) return plural(Math.round(ms / HOUR), "hour");
  const days = Math.round(ms / DAY);
  if (days <= 45) return plural(days, "day");
  if (days < 360) return plural(Math.round(days / 30.44), "month");
  return plural(Math.max(1, Math.round(days / 365.25)), "year");
}

export type SummaryOpts = {
  unit: ChartUnit;
  /** Decimals for prices and levels; prices default to 2. */
  digits?: number;
  /** Put before every figure ("$"). */
  prefix?: string;
  /** Appended to a level's figures (" pts", "%"). */
  suffix?: string;
  /** Appended to a level's move when it differs from the figures' suffix (a rate in "%" moves in " percentage points"). */
  moveSuffix?: string;
  /** The zone for intraday times; days are read in UTC (the stores keep a day as its UTC date). */
  tz?: string;
  /** charts1: a multi-day intraday chart on a session axis says how many trading days it shows ("over 5 sessions"), not
   *  the calendar time from its first bar to its last (a Wednesday-to-Tuesday 5D read "over 6 days"). */
  sessions?: number;
};

function dayText(t: number, refYear: number): string {
  const d = new Date(t);
  const md = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return d.getUTCFullYear() === refYear ? md : `${md}, ${d.getUTCFullYear()}`;
}
function timeText(t: number, tz: string): string {
  return new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
}

/**
 * The plain one-line summary under a chart, from the points it draws: "Up 4.2% over 6 months; lowest 90.00 on Aug 3,
 * highest 112.00 on Nov 2." Null when there is nothing to summarise (fewer than two points).
 */
export function chartSummary(raw: ReadonlyArray<Pt>, o: SummaryOpts): string | null {
  const pts = cleanPoints(raw);
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  let lo = pts[0];
  let hi = pts[0];
  for (const p of pts) {
    if (p.v < lo.v) lo = p;
    if (p.v > hi.v) hi = p;
  }
  const span = last.t - first.t;
  const intraday = span < DAY && !!o.tz;
  const refYear = new Date(last.t).getUTCFullYear();
  const when = (t: number) => (intraday ? `at ${timeText(t, o.tz!)}` : `on ${dayText(t, refYear)}`);
  const over = o.sessions != null && o.sessions > 1 ? plural(o.sessions, "session") : spanWords(span);
  const digits = o.digits ?? 2;
  const fixed = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const num = (v: number) => (v < 0 ? `-${o.prefix ?? ""}${fixed(Math.abs(v))}` : `${o.prefix ?? ""}${fixed(v)}`);
  const fig = (v: number) => (o.unit === "chance" ? String(Math.round(v * 100)) : `${num(v)}${o.suffix ?? ""}`);
  const bare = (v: number) => (o.unit === "chance" ? String(Math.round(v * 100)) : num(v));
  const extremes = `lowest ${fig(lo.v)} ${when(lo.t)}, highest ${fig(hi.v)} ${when(hi.t)}.`;

  if (o.unit === "chance") {
    const pts100 = Math.round(last.v * 100) - Math.round(first.v * 100);
    if (pts100 === 0) return `Flat over ${over} at ${bare(last.v)} in 100; ${extremes}`;
    return `${pts100 > 0 ? "Up" : "Down"} ${plural(Math.abs(pts100), "point")} over ${over}, from ${bare(first.v)} to ${bare(last.v)} in 100; ${extremes}`;
  }
  const diff = last.v - first.v;
  if (lo.v === hi.v) return `Flat over ${over} at ${fig(last.v)}.`;
  if (o.unit === "price" && first.v > 0) {
    const pct = (diff / first.v) * 100;
    if (Math.abs(pct) < 0.05) return `Flat over ${over}; ${extremes}`;
    return `${pct > 0 ? "Up" : "Down"} ${Math.abs(pct).toFixed(1)}% over ${over}; ${extremes}`;
  }
  if (Number(Math.abs(diff).toFixed(digits)) === 0) return `Flat over ${over} at ${fig(last.v)}; ${extremes}`;
  return `${diff > 0 ? "Up" : "Down"} ${num(Math.abs(diff))}${o.moveSuffix ?? o.suffix ?? ""} over ${over}, from ${fig(first.v)} to ${fig(last.v)}; ${extremes}`;
}

export type RangeSpec = { label: string; ms: number; title: string };
/** The house range chips (brief: 1D 5D 1M 6M 1Y 5Y). */
export const RANGES: readonly RangeSpec[] = [
  { label: "1D", ms: DAY, title: "The last day" },
  { label: "5D", ms: 5 * DAY, title: "The last five days" },
  { label: "1M", ms: 30 * DAY, title: "The last month" },
  { label: "6M", ms: 182 * DAY, title: "The last six months" },
  { label: "1Y", ms: 365 * DAY, title: "The last year" },
  { label: "5Y", ms: 5 * 365 * DAY, title: "The last five years" },
];

/** The ranges whose span the stored series covers (with 10% slack for weekends and a late first day). Never a range the store cannot fill. */
export function fitRanges(raw: ReadonlyArray<Pt>, ranges: readonly RangeSpec[] = RANGES): RangeSpec[] {
  const pts = cleanPoints(raw);
  if (pts.length < 2) return [];
  const covered = pts[pts.length - 1].t - pts[0].t;
  return ranges.filter((r) => covered >= r.ms * 0.9);
}

/** The points inside the last `ms` of the series (at least the last two, so a line can still be drawn). */
export function lastSpan(raw: ReadonlyArray<Pt>, ms: number): Pt[] {
  const pts = cleanPoints(raw);
  if (!pts.length) return pts;
  const from = pts[pts.length - 1].t - ms;
  const cut = pts.filter((p) => p.t >= from);
  return cut.length >= 2 ? cut : pts.slice(-2);
}

const agoText = (ms: number) => (ms < HOUR ? `${Math.max(1, Math.round(ms / MIN))} min ago` : ms < DAY ? `${Math.round(ms / HOUR)} h ago` : `${plural(Math.floor(ms / DAY), "day")} ago`);

/** "as of Dec 11, 4:00 PM ET (2 days ago)" and whether the read is past the series' own age limit. */
export function asOfWords(at: number | null | undefined, now: number, maxAgeMs: number): { text: string; stale: boolean } {
  if (at == null || !Number.isFinite(at)) return { text: "time of the read not stored", stale: true };
  const d = new Date(at);
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  const age = Math.max(0, now - at);
  return { text: `as of ${day}, ${time} ET (${agoText(age)})`, stale: age > maxAgeMs };
}

/** Round axis ticks inside lo..hi: the step of 1, 2, 2.5 or 5 times a power of ten nearest (range / count). */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) return [lo];
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).reduce((best, s) => (Math.abs(Math.log(s / raw)) < Math.abs(Math.log(best / raw)) ? s : best));
  const places = Math.max(0, -Math.floor(Math.log10(step)) + (step / mag === 2.5 ? 1 : 0));
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(places)) + 0);
  return out;
}

/** The index of the point nearest time t (binary search; points oldest first). -1 when empty. */
export function nearestIndex(pts: ReadonlyArray<{ t: number }>, t: number): number {
  if (!pts.length) return -1;
  let a = 0;
  let b = pts.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (pts[m].t <= t) a = m;
    else b = m;
  }
  return Math.abs(pts[a].t - t) <= Math.abs(pts[b].t - t) ? a : b;
}

/**
 * Fewer points for a long series: the first and last kept, and in each bucket between them the lowest and highest
 * point (in time order), so spikes and dips survive. Never more than `max` points; a series already short is returned as is.
 */
export function downsample<P extends Pt>(pts: readonly P[], max: number): P[] {
  if (pts.length <= max || max < 4) return pts.slice();
  const buckets = Math.floor((max - 2) / 2);
  const inner = pts.length - 2;
  const out: P[] = [pts[0]];
  for (let k = 0; k < buckets; k++) {
    const a = 1 + Math.floor((k * inner) / buckets);
    const b = 1 + Math.floor(((k + 1) * inner) / buckets);
    if (b <= a) continue;
    let lo = a;
    let hi = a;
    for (let i = a; i < b; i++) {
      if (pts[i].v < pts[lo].v) lo = i;
      if (pts[i].v > pts[hi].v) hi = i;
    }
    if (lo === hi) out.push(pts[lo]);
    else if (lo < hi) out.push(pts[lo], pts[hi]);
    else out.push(pts[hi], pts[lo]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Decimals for axis labels so that neighbouring round ticks (niceTicks) never read the same. A flat range gets 2. */
export function tickDigits(lo: number, hi: number, count = 4): number {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo === hi) return 2;
  const ts = niceTicks(lo, hi, count);
  if (ts.length < 2) return 2;
  const step = Math.abs(ts[1] - ts[0]);
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  // a step like 0.25 or 2.5 needs one more place than its power of ten
  return Number(step.toFixed(d)) === Number(step.toFixed(d + 3)) ? d : d + 1;
}

/** A month on a long time axis, with the year in full ("Dec 2026"): "Dec 26" reads as a day. Dates are read in UTC. */
export function axisMonth(t: number): string {
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}
