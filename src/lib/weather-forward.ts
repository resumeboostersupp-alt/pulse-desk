// The forward weather log (register draft research/drafts/weather-forward-log-entry.json,
// id 2026-12-02-weather-forward-nbm): once per station-day, at a fixed hour the day before, the
// crowd's favourite range and the range named by each of three outside voices (the Weather Service's
// own forecast, NBM and HRRR) are written down; once the official climate report is out, each is
// marked right or wrong. This file is the arithmetic only, kept apart from the network and the
// database so it can be tested. Every number in it is fixed by the entry: change none of them
// without a dated amendment written before the change takes effect.
import { parseRange } from "./outside/nws.ts";

/**
 * The date the entry was registered (copied unchanged into research/register.json and pushed).
 * While null, the collector writes nothing, so no forward row can exist before the entry does.
 * Rows made before this date are ignored by the scorer.
 */
export const REGISTERED_ON: string | null = "2026-12-02";

export const KIND = "weather-fwd";
export type Voice = "crowd" | "nws" | "nbm" | "hrrr";
export const VOICES: Array<Exclude<Voice, "crowd">> = ["nws", "nbm", "hrrr"];
export const VOICE_NAMES: Record<Voice, string> = {
  crowd: "The crowd's favourite",
  nws: "The Weather Service's forecast",
  nbm: "NBM (the Weather Service's blend)",
  hrrr: "HRRR (short-range model)",
};

export type ForwardStation = {
  station: string;
  series: string;
  place: string;
  kind: "high" | "low";
  lat: number;
  lon: number;
  /** Location code of the station's daily climate report (product CLI). */
  cli: string;
  /** IANA zone, for reading the Weather Service grid forecast. */
  tz: string;
  /** Hours behind UTC in standard time; the climate day runs midnight to midnight in this offset all year. */
  stdOffset: number;
};

// The seven stations on the Weather page, with the same coordinates (src/lib/weather.functions.ts CITIES),
// in the fixed order the cross-station report uses.
export const FORWARD_STATIONS: ForwardStation[] = [
  { station: "KMDW", series: "KXHIGHCHI", place: "Chicago Midway", kind: "high", lat: 41.79, lon: -87.75, cli: "MDW", tz: "America/Chicago", stdOffset: 6 },
  { station: "KMIA", series: "KXHIGHMIA", place: "Miami International", kind: "high", lat: 25.8, lon: -80.29, cli: "MIA", tz: "America/New_York", stdOffset: 5 },
  { station: "KAUS", series: "KXHIGHAUS", place: "Austin-Bergstrom", kind: "high", lat: 30.19, lon: -97.67, cli: "AUS", tz: "America/Chicago", stdOffset: 6 },
  { station: "KBOS", series: "KXHIGHTBOS", place: "Boston Logan", kind: "high", lat: 42.37, lon: -71.01, cli: "BOS", tz: "America/New_York", stdOffset: 5 },
  { station: "KDCA", series: "KXHIGHTDC", place: "Washington National", kind: "high", lat: 38.85, lon: -77.04, cli: "DCA", tz: "America/New_York", stdOffset: 5 },
  { station: "KLAX", series: "KXHIGHLAX", place: "Los Angeles International", kind: "high", lat: 33.94, lon: -118.41, cli: "LAX", tz: "America/Los_Angeles", stdOffset: 8 },
  { station: "KNYC", series: "KXLOWTNYC", place: "New York Central Park", kind: "low", lat: 40.78, lon: -73.97, cli: "NYC", tz: "America/New_York", stdOffset: 5 },
];

export const WRITE_HOUR_UTC = 17;
export const WRITE_WINDOW_HOURS = 2;
/** The spread (°F) put around every voice's single figure. The site's DAY_AHEAD_SPREAD; never refitted here. */
export const FORWARD_SPREAD = 2.5;
export const MIN_CROWD_SUM = 0.8;
export const MIN_HOURS_LEFT = 18;
export const MIN_STATION_DAYS = 300;
export const MIN_DATES = 45;
export const END_DATE = "2027-03-31";
export const BEAT_T = 2.4;
export const BEAT_SIGN_P = 0.05 / 3;
export const TIE_MARGIN = -0.03;
export const Z90 = 1.645;
export const PLACEBO_MIN = 150;
export const MIN_COVERAGE = 0.8;
export const MAX_DISAGREE = 0.03;
/** How long after its due time a station-day waits for a climate report before it is closed as missing. */
export const REPORT_WAIT_DAYS = 6;

const DAY = 86400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => isoDay(Date.parse(`${date}T00:00:00Z`) + n * DAY);

/** Whether a run at `now` may write, and for which climate date: 17:00 to 18:59 UTC, for the next day. */
export function writeWindow(now: number): { open: boolean; date: string } {
  const at = new Date(now);
  const hour = at.getUTCHours();
  return { open: hour >= WRITE_HOUR_UTC && hour < WRITE_HOUR_UTC + WRITE_WINDOW_HOURS, date: addDays(isoDay(now), 1) };
}

/** Whether a row made at `madeAt` was made inside the write window for climate date `date`. */
export function madeInWindow(madeAt: string | number, date: string): boolean {
  const t = typeof madeAt === "number" ? madeAt : Date.parse(madeAt.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(madeAt) ? madeAt : `${madeAt}Z`);
  if (!Number.isFinite(t)) return false;
  const w = writeWindow(t);
  return w.open && w.date === date;
}

/** The instant the climate day `date` ends at a station (midnight local standard time), in ms. */
export const climateDayEnd = (date: string, stdOffset: number) => Date.parse(`${date}T00:00:00Z`) + (24 + stdOffset) * 3600_000;

/** When a row for climate date `date` is due to be checked: twelve hours after the day ends, when the morning report is out. */
export const dueAt = (date: string, stdOffset: number) => new Date(climateDayEnd(date, stdOffset) + 12 * 3600_000).toISOString();

/** The station's standard-time zone as Open-Meteo takes it ("Etc/GMT+6" is six hours behind UTC). */
export const stdZone = (stdOffset: number) => `Etc/GMT+${stdOffset}`;

export type RangeCell = { label: string; ticker: string; lo: number; hi: number; crowd: number; loose: boolean };

/** The listed ranges as whole-degree bounds, or why they cannot be used (a label that is not a range, or two that overlap). */
export function parseRanges(rows: Array<{ label: string; ticker: string; crowd: number; loose?: boolean }>): { ranges: RangeCell[] } | { excluded: string } {
  const ranges: RangeCell[] = [];
  for (const row of rows) {
    const r = parseRange(row.label);
    if (!r) return { excluded: "a range label could not be read" };
    ranges.push({ label: row.label, ticker: row.ticker, lo: r.lo, hi: r.hi, crowd: row.crowd, loose: row.loose === true });
  }
  if (!ranges.length) return { excluded: "no ranges listed" };
  const sorted = [...ranges].sort((a, b) => a.lo - b.lo);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].lo <= sorted[i - 1].hi) return { excluded: "two ranges overlap" };
  return { ranges };
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26 erf, error under 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** Each range's chance under a normal around a single figure: a reading rounds to the nearest degree, so a range reaches half a degree past its ends. */
export function rangeChances(ranges: Array<{ lo: number; hi: number }>, center: number, spread = FORWARD_SPREAD): number[] {
  return ranges.map((r) => {
    const upper = r.hi === Infinity ? 1 : normalCdf((r.hi + 0.5 - center) / spread);
    const lower = r.lo === -Infinity ? 0 : normalCdf((r.lo - 0.5 - center) / spread);
    return Math.max(0, upper - lower);
  });
}

/** The likeliest listed range for a single figure and its spread; null on an exact tie or with no ranges. */
export function pickFromPoint(ranges: Array<{ label: string; lo: number; hi: number }>, center: number, spread = FORWARD_SPREAD): { label: string; chance: number } | null {
  if (!ranges.length || !Number.isFinite(center)) return null;
  const chances = rangeChances(ranges, center, spread);
  const best = Math.max(...chances);
  const at = chances.flatMap((c, i) => (c === best ? [i] : []));
  return at.length === 1 ? { label: ranges[at[0]].label, chance: best } : null;
}

/** The crowd's favourite: the range with the highest mid. Exact ties have no favourite. */
export function crowdPick(ranges: RangeCell[]): { label: string; chance: number; loose: boolean } | null {
  if (!ranges.length) return null;
  const best = Math.max(...ranges.map((r) => r.crowd));
  const top = ranges.filter((r) => r.crowd === best);
  return top.length === 1 ? { label: top[0].label, chance: best, loose: top[0].loose } : null;
}

/**
 * Why a crowd row may not enter the sample, or null when it may. These are the admission checks that can be made
 * at the write; the outcome checks are made when the day is settled.
 */
export function crowdExclusion(ranges: RangeCell[], hoursLeft: number | null): string | null {
  const sum = ranges.reduce((a, r) => a + r.crowd, 0);
  if (sum < MIN_CROWD_SUM) return "crowd's ranges add to less than 0.80";
  const pick = crowdPick(ranges);
  if (!pick) return "crowd's top range is tied";
  if (pick.loose) return "crowd's top range has a wide quote";
  if (hoursLeft == null || hoursLeft < MIN_HOURS_LEFT) return "closes less than 18 hours after the write";
  return null;
}

/**
 * The day's high or low from an Open-Meteo hourly column in the station's standard-time zone: the max or min of the
 * 24 values 00:00..23:00 of `date`, only when all 24 are there.
 */
export function dailyExtreme(times: unknown, values: unknown, date: string, kind: "high" | "low"): number | null {
  if (!Array.isArray(times) || !Array.isArray(values)) return null;
  const day: number[] = [];
  times.forEach((stamp, i) => {
    if (typeof stamp !== "string" || !stamp.startsWith(`${date}T`)) return;
    const v = values[i];
    day.push(typeof v === "number" && Number.isFinite(v) ? v : NaN);
  });
  if (day.length !== 24 || day.some((v) => Number.isNaN(v))) return null;
  return kind === "high" ? Math.max(...day) : Math.min(...day);
}

/** The listed range holding a reading rounded to a whole degree; null when none does. */
export function settledLabel(ranges: Array<{ label: string; lo: number; hi: number }>, reading: number): string | null {
  const t = Math.round(reading);
  const hits = ranges.filter((r) => t >= r.lo && t <= r.hi);
  return hits.length === 1 ? hits[0].label : null;
}

/** One-sided sign test: P(X >= k) for X ~ Binomial(n, 1/2). 1 when n is 0. */
export function signTestP(k: number, n: number): number {
  if (n <= 0) return 1;
  let logC = 0; // log C(n, 0)
  let total = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) logC += Math.log(n - i + 1) - Math.log(i);
    if (i >= k) total += Math.exp(logC - n * Math.LN2);
  }
  return Math.min(1, total);
}

// ---------------------------------------------------------------- scoring

/** One stored row as the scorer needs it. `settled` is the range holding the climate report's reading; null until known or when none holds. */
export type ForwardRow = {
  station: string;
  date: string;
  voice: Voice;
  madeAt: string;
  /** The voice's single figure (°F); null on the crowd row. */
  center: number | null;
  /** The range the row picked; null when it named none (a tie). */
  pick: string | null;
  ranges: RangeCell[];
  /** Set on the crowd row at the write when the station-day cannot enter the sample. */
  excluded?: string | null;
  /** Filled at settling. */
  graded: boolean;
  settled?: string | null;
  /** The climate report's reading; null when no report was found. */
  reading?: number | null;
  /** True when the exchange's own settlement of these tickers names a different range from the climate report. */
  disagrees?: boolean;
};

export type Verdict = "NOT YET" | "BEAT" | "TIE" | "LOSES" | "VOID";

export type Tally = {
  events: number;
  dates: number;
  voiceRight: number;
  crowdRight: number;
  differed: number;
  /** Differed and exactly one was right. */
  decisive: number;
  voiceWins: number;
  crowdWins: number;
  bothWrongWhenDiffered: number;
  meanD: number | null;
  se: number | null;
  t: number | null;
  signP: number;
};

export type VoiceScore = {
  voice: Exclude<Voice, "crowd">;
  name: string;
  running: Tally;
  /** The fixed set the verdict is taken on, once the minimum count is reached. */
  decided: (Tally & { through: string }) | null;
  placebo: Tally | null;
  /** Share of admitted crowd station-days (up to the decision date, or all so far) that have this voice's pick. */
  coverage: number | null;
  verdict: Verdict;
  why: string;
  byStation: Array<{ station: string; events: number; voiceRight: number; crowdRight: number }>;
};

export type ForwardRecord = {
  registeredOn: string | null;
  rows: number;
  pending: number;
  admitted: number;
  excluded: Array<{ reason: string; count: number }>;
  disagreeShare: number | null;
  voices: VoiceScore[];
};

type Pair = { station: string; date: string; vRight: boolean; cRight: boolean; vPick: string; cPick: string };

export function tally(pairs: Pair[]): Tally {
  const n = pairs.length;
  const dates = new Set(pairs.map((p) => p.date));
  let voiceRight = 0, crowdRight = 0, differed = 0, voiceWins = 0, crowdWins = 0, bothWrong = 0;
  for (const p of pairs) {
    if (p.vRight) voiceRight += 1;
    if (p.cRight) crowdRight += 1;
    if (p.vPick !== p.cPick) {
      differed += 1;
      if (p.vRight && !p.cRight) voiceWins += 1;
      else if (p.cRight && !p.vRight) crowdWins += 1;
      else bothWrong += 1;
    }
  }
  const decisive = voiceWins + crowdWins;
  let meanD: number | null = null, se: number | null = null, t: number | null = null;
  if (n > 0) {
    meanD = (voiceRight - crowdRight) / n;
    const G = dates.size;
    if (G >= 2) {
      const byDate = new Map<string, number>();
      for (const p of pairs) byDate.set(p.date, (byDate.get(p.date) ?? 0) + (Number(p.vRight) - Number(p.cRight) - meanD));
      let ss = 0;
      for (const v of byDate.values()) ss += v * v;
      se = Math.sqrt(((G / (G - 1)) * ss) / (n * n));
      t = se > 0 ? meanD / se : null;
    }
  }
  return { events: n, dates: dates.size, voiceRight, crowdRight, differed, decisive, voiceWins, crowdWins, bothWrongWhenDiffered: bothWrong, meanD, se, t, signP: signTestP(voiceWins, decisive) };
}

/** The registered bar applied to one tally. */
export function judge(t: Tally): Exclude<Verdict, "NOT YET" | "VOID"> {
  if (t.meanD != null && t.se != null && t.meanD > 0 && t.t != null && t.t >= BEAT_T && t.signP < BEAT_SIGN_P) return "BEAT";
  if (t.meanD != null && t.se != null && t.meanD - Z90 * t.se > TIE_MARGIN) return "TIE";
  return "LOSES";
}

/** The admitted station-days: the crowd row's pick and the settled range, keyed station|date. Also counts exclusions. */
function admit(rows: ForwardRow[], registeredOn: string | null): { admitted: Map<string, { station: string; date: string; cPick: string; settled: string; ranges: RangeCell[] }>; excluded: Map<string, number>; pending: number; pendingDates: string[]; disagreeShare: number | null } {
  const admitted = new Map<string, { station: string; date: string; cPick: string; settled: string; ranges: RangeCell[] }>();
  const excluded = new Map<string, number>();
  const out = (reason: string) => excluded.set(reason, (excluded.get(reason) ?? 0) + 1);
  const pendingDates: string[] = [];
  let pending = 0, settledDays = 0, disagree = 0;
  for (const row of rows) {
    if (row.voice !== "crowd") continue;
    if (registeredOn == null || row.madeAt.slice(0, 10) < registeredOn) { out("written before the entry was registered"); continue; }
    if (row.date > END_DATE) continue;
    if (!madeInWindow(row.madeAt, row.date)) { out("written outside the write hour"); continue; }
    // Kill clause (2) counts against every settled station-day (one with a climate report reading), not only those the exchange's own result could be compared on.
    if (row.graded && row.reading != null) { settledDays += 1; if (row.disagrees) disagree += 1; }
    if (row.excluded) { out(row.excluded); continue; }
    if (!row.graded) { pending += 1; pendingDates.push(row.date); continue; }
    if (row.reading == null) { out("no climate report found"); continue; }
    if (row.disagrees) { out("climate report and exchange name different ranges"); continue; }
    if (!row.settled) { out("reading fell in no listed range"); continue; }
    if (!row.pick) { out("crowd's top range is tied"); continue; }
    admitted.set(`${row.station}|${row.date}`, { station: row.station, date: row.date, cPick: row.pick, settled: row.settled, ranges: row.ranges });
  }
  return { admitted, excluded, pending, pendingDates, disagreeShare: settledDays ? disagree / settledDays : null };
}

/** The dates up to and including the first on which `pairs` reach the minimum count; null if they never do. */
export function decisionThrough(pairs: Array<{ date: string }>): string | null {
  const perDate = new Map<string, number>();
  for (const p of pairs) perDate.set(p.date, (perDate.get(p.date) ?? 0) + 1);
  let events = 0, dates = 0;
  for (const date of [...perDate.keys()].sort()) {
    events += perDate.get(date)!;
    dates += 1;
    if (events >= MIN_STATION_DAYS && dates >= MIN_DATES) return date;
  }
  return null;
}

/** The whole record: each voice against the crowd, scored exactly as the register entry says. */
export function forwardRecord(rows: ForwardRow[], today: string, registeredOn: string | null = REGISTERED_ON): ForwardRecord {
  const { admitted, excluded, pending, pendingDates, disagreeShare } = admit(rows, registeredOn);
  // Kill clause (1): any forward row (of any voice) written before the entry was registered voids the whole log.
  const early = rows.filter((row) => registeredOn == null || row.madeAt.slice(0, 10) < registeredOn).length;
  const byKey = new Map<string, ForwardRow>();
  for (const row of rows) byKey.set(`${row.station}|${row.date}|${row.voice}`, row);
  const order = FORWARD_STATIONS.map((s) => s.station);
  const voices: VoiceScore[] = VOICES.map((voice) => {
    const pairs: Pair[] = [];
    const lagged: Pair[] = [];
    for (const day of admitted.values()) {
      const row = byKey.get(`${day.station}|${day.date}|${voice}`);
      const cRight = day.cPick === day.settled;
      const paired = !!(row && row.pick && row.madeAt.slice(0, 10) >= (registeredOn ?? "9999") && madeInWindow(row.madeAt, day.date));
      if (paired) {
        pairs.push({ station: day.station, date: day.date, vRight: row!.pick === day.settled, cRight, vPick: row!.pick!, cPick: day.cPick });
      }
      // Placebo, on the same decision set (paired station-days only): the same voice's figure for the day before,
      // written a day earlier inside its own write window, picked on today's ranges.
      const prevDate = addDays(day.date, -1);
      const prev = byKey.get(`${day.station}|${prevDate}|${voice}`);
      if (paired && prev && prev.center != null && prev.madeAt.slice(0, 10) >= (registeredOn ?? "9999") && madeInWindow(prev.madeAt, prevDate)) {
        const p = pickFromPoint(day.ranges, prev.center);
        if (p) lagged.push({ station: day.station, date: day.date, vRight: p.label === day.settled, cRight, vPick: p.label, cPick: day.cPick });
      }
    }
    const through = decisionThrough(pairs);
    const running = tally(pairs);
    const inSet = (p: { date: string }) => through != null && p.date <= through;
    const decided = through ? { ...tally(pairs.filter(inSet)), through } : null;
    const placebo = through ? tally(lagged.filter(inSet)) : null;
    const crowdDays = [...admitted.values()].filter((d) => through == null || d.date <= through).length;
    const coverage = crowdDays ? pairs.filter((p) => through == null || p.date <= through).length / crowdDays : null;
    let verdict: Verdict = "NOT YET";
    let why = `Not decided yet: the verdict is taken once, at ${MIN_STATION_DAYS} settled station-days over at least ${MIN_DATES} days (so far ${running.events} over ${running.dates}).`;
    // The decision set is fixed only once no earlier crowd station-day is still waiting for its report.
    const unsettledBefore = through != null && pendingDates.some((d) => d <= through);
    if (early > 0) {
      verdict = "VOID";
      why = `Void: ${early} forward ${early === 1 ? "row was" : "rows were"} written before the rules were registered.`;
    } else if (!through && today > END_DATE) {
      if (pending === 0) {
        verdict = "VOID";
        why = `Void: the minimum count was not reached by ${END_DATE}.`;
      }
    } else if (decided && unsettledBefore) {
      why = "Not decided yet: the minimum count is reached, but earlier days are still waiting for their climate report.";
    } else if (decided) {
      if (disagreeShare != null && disagreeShare > MAX_DISAGREE) {
        verdict = "VOID";
        why = "Void: the climate report and the exchange disagreed on more than 3% of settled days.";
      } else if (coverage != null && coverage < MIN_COVERAGE) {
        verdict = "VOID";
        why = `Void: this voice was there on only ${Math.round(coverage * 100)}% of the counted days (80% needed).`;
      } else if (!placebo || placebo.events < PLACEBO_MIN || judge(placebo) !== "LOSES") {
        verdict = "VOID";
        why = "Void: the check that uses the day-before forecast did not lose to the crowd as it must, so the scoring is suspect.";
      } else {
        verdict = judge(decided);
        why = verdict === "BEAT" ? "Beat the crowd's favourite under the registered bar." : verdict === "TIE" ? "Not shown to be worse than the crowd's favourite, and not shown better." : "Right less often than the crowd's favourite, or not shown to be as good.";
      }
    }
    const byStation = order.map((station) => {
      const mine = pairs.filter((p) => p.station === station);
      return { station, events: mine.length, voiceRight: mine.filter((p) => p.vRight).length, crowdRight: mine.filter((p) => p.cRight).length };
    });
    return { voice, name: VOICE_NAMES[voice], running, decided, placebo, coverage, verdict, why, byStation };
  });
  return {
    registeredOn,
    rows: rows.length,
    pending,
    admitted: admitted.size,
    excluded: [...excluded.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    disagreeShare,
    voices,
  };
}

// ---------------------------------------------------------------- how far off each forecast was (tabs11)

/** One forecast's misses in degrees over the settled station-days: arithmetic on stored rows, not a test. */
export type MissLine = { voice: Exclude<Voice, "crowd">; station: string | null; days: number; medianAbs: number | null; bias: number | null; within2: number | null; first: string | null; last: string | null };

/** Within this many °F of the reading counts as "within 2°F" (the exchanges' ranges are mostly 2°F wide). */
export const MISS_NEAR = 2;

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function missLine(voice: Exclude<Voice, "crowd">, station: string | null, rows: readonly ForwardRow[]): MissLine {
  const d = rows.map((r) => (r.center as number) - (r.reading as number));
  const days = rows.map((r) => r.date).sort();
  return {
    voice,
    station,
    days: d.length,
    medianAbs: median(d.map(Math.abs)),
    bias: d.length ? d.reduce((s, x) => s + x, 0) / d.length : null,
    within2: d.length ? d.filter((x) => Math.abs(x) <= MISS_NEAR).length / d.length : null,
    first: days[0] ?? null,
    last: days[days.length - 1] ?? null,
  };
}

/**
 * tabs11: for each forecast, how far its single figure (°F, written the day before) was from the Weather Service's
 * daily report, over every graded station-day that has both: the typical miss (median of the absolute gaps), the lean
 * (mean of forecast minus reading: positive = ran warm) and the share within MISS_NEAR. All forecasts first, then one
 * line per station. Excluded station-days are counted too: a miss is a fact about the forecast, not about the sample.
 */
export function forecastMisses(rows: readonly ForwardRow[]): { all: MissLine[]; byStation: MissLine[] } {
  const ok = rows.filter((r): r is ForwardRow & { voice: Exclude<Voice, "crowd"> } => r.voice !== "crowd" && r.graded && typeof r.center === "number" && Number.isFinite(r.center) && typeof r.reading === "number" && Number.isFinite(r.reading));
  const all: MissLine[] = [];
  const byStation: MissLine[] = [];
  for (const voice of VOICES) {
    const mine = ok.filter((r) => r.voice === voice);
    if (!mine.length) continue;
    all.push(missLine(voice, null, mine));
    for (const st of [...new Set(mine.map((r) => r.station))].sort()) byStation.push(missLine(voice, st, mine.filter((r) => r.station === st)));
  }
  return { all, byStation };
}
