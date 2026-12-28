// Sentiment, read as separate factors (owner, 2026-12-06: "options activity and media can help determine sentiment
// as well. im not saying it defines all of it. but its def two factors that can determine sentiment"). Pure: no
// network, no database (the reader and the collector step are in src/lib/sentiment.server.ts).
//
// FACTORS, each shown with its own test status, never added into one score:
//   Options  calls against puts on the newest stored OCC day, ranked against every listed US stock with at least 100
//            contracts that day (the ranking of register 2026-12-05-options-lean-history). Top fifth: calls-heavy;
//            bottom fifth: puts-heavy; between: balanced. The top fifth's next 20 sessions PASSED on history.
//   Media    the tone of the company's recent headlines on Yahoo's per-company feed, scored with the frozen word lists
//            of src/lib/cheap-growth.ts (untested), and how many headlines it carried in the last 24 hours against
//            the stock's own usual (untested).
//   Short    FINRA short interest, days to cover (untested as a sentiment factor here).
// The only combined label is whether options and media agree. Whether good headlines add anything to heavy call
// buying is the forward test 2026-12-06-sentiment-agreement-forward, whose arithmetic is at the bottom of this file.
import { GROWTH_RULE, newsLean, type NewsItem } from "./cheap-growth.ts";
import { mulberry32 } from "./breakout-stats.ts";
import { nextSession } from "./nyse-calendar.ts";

export const SENTIMENT_TEST_ID = "2026-12-06-sentiment-agreement-forward";

/** The forward test's fixed numbers, as written in the register entry. Any change is a new entry. */
export const SENTIMENT_RULE = Object.freeze({
  firstDay: "2026-12-07",
  minContracts: 100,
  topAt: 0.8,
  bottomBelow: 0.2,
  horizon: 20,
  minHeadlines: GROWTH_RULE.nMinHeadlines,
  windowDays: GROWTH_RULE.nWindowDays,
  /** Share of a session's gradable top-fifth stocks that must have been read inside its window. */
  coverage: 0.9,
  minA: 5,
  minB: 30,
  decideAt: 120,
  endDay: "2027-12-31",
  lags: 20,
  passT: 2,
  draws: 200,
  seed: 20261207,
  voidShare: 0.1,
  minCountedShare: 0.6,
  /** Consecutive stored closes further apart than this factor drop the stock-window (a split or a data fault). */
  splitFactor: 2,
  /** The window for session D's headline reads shuts at this minute (UTC) of the next session. */
  shutsUtcMinute: 13 * 60 + 30,
});

export const TWO_FACTORS = "Options activity and media are two factors in sentiment, not all of it.";
export const UNTESTED = "Untested — shown as context, not used in any score.";

// ------------------------------------------------------------------ options

/** OCC writes class shares without the dash (BRKB); the site's lists write BRK-B. */
export const occSymbol = (s: string) => s.replace(/-/g, "");

export type DayRank = { symbol: string; calls: number; puts: number; share: number; pct: number; fifth: "top" | "bottom" | null };

/**
 * Every listed symbol with at least 100 contracts on the day, ranked by call share (ties take their average rank);
 * percentile = (rank - 0.5) / n; top fifth at or above 0.8, bottom fifth below 0.2.
 */
export function rankDay(v: Record<string, unknown> | null | undefined, listed: readonly string[]): Map<string, DayRank> {
  const out = new Map<string, DayRank>();
  if (!v) return out;
  const rows: Array<{ symbol: string; calls: number; puts: number; share: number }> = [];
  for (const symbol of new Set(listed.map((s) => s.toUpperCase()))) {
    const cell = v[occSymbol(symbol)];
    if (!Array.isArray(cell) || cell.length !== 2) continue;
    const [calls, puts] = cell as unknown[];
    if (typeof calls !== "number" || typeof puts !== "number" || !Number.isFinite(calls) || !Number.isFinite(puts) || calls < 0 || puts < 0) continue;
    if (calls + puts < SENTIMENT_RULE.minContracts) continue;
    rows.push({ symbol, calls, puts, share: calls / (calls + puts) });
  }
  rows.sort((a, b) => a.share - b.share);
  const n = rows.length;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && rows[j + 1].share === rows[i].share) j++;
    const rank = (i + 1 + (j + 1)) / 2;
    const pct = (rank - 0.5) / n;
    for (let k = i; k <= j; k++) out.set(rows[k].symbol, { ...rows[k], pct, fifth: pct >= SENTIMENT_RULE.topAt ? "top" : pct < SENTIMENT_RULE.bottomBelow ? "bottom" : null });
    i = j + 1;
  }
  return out;
}

export type OptionsLabel = "calls-heavy" | "balanced" | "puts-heavy" | "–";
export type OptionsFactor = { label: OptionsLabel; day: string | null; calls: number | null; puts: number | null; share: number | null; pct: number | null; topFifth: boolean; why: string | null };

export function optionsFactor(rank: DayRank | null | undefined, day: string | null): OptionsFactor {
  if (!day) return { label: "–", day: null, calls: null, puts: null, share: null, pct: null, topFifth: false, why: "No OCC day is stored yet." };
  if (!rank) return { label: "–", day, calls: null, puts: null, share: null, pct: null, topFifth: false, why: `Not ranked on ${day}: fewer than ${SENTIMENT_RULE.minContracts} standard contracts traded, or not on the site's list of US common stocks.` };
  const label: OptionsLabel = rank.fifth === "top" ? "calls-heavy" : rank.fifth === "bottom" ? "puts-heavy" : "balanced";
  return { label, day, calls: rank.calls, puts: rank.puts, share: rank.share, pct: rank.pct, topFifth: rank.fifth === "top", why: null };
}

/** What the history test says about the options factor, read from src/lib/options-lean-results.ts. */
export type OptionsEvidence = {
  registerId: string;
  /** The top fifth's 20-session cell passed its rule. */
  passed20: boolean;
  mean: number | null;
  t: number | null;
  /** Whether that cell still passed with the 0.5% round-trip cost taken off. */
  afterCost: boolean | null;
  from: string | null;
  to: string | null;
  /** Every other cell (calls 5 sessions, puts 5 and 20) and its verdict. */
  others: Array<{ label: string; verdict: string }>;
};

type LeanCellLike = { id: string; arm: string; horizon: number; label: string; verdict: string; pass: boolean; whole: { mean: number | null; t: number | null }; afterCost: { pass: boolean } | null };

export function optionsEvidenceFrom(r: { registerId: string; from: string | null; to: string | null; void: boolean; tooFew: boolean; cells: LeanCellLike[] } | null): OptionsEvidence | null {
  if (!r) return null;
  const c = r.cells.find((x) => x.arm === "calls" && x.horizon === 20);
  if (!c) return null;
  return {
    registerId: r.registerId,
    passed20: !r.void && !r.tooFew && c.pass,
    mean: c.whole.mean,
    t: c.whole.t,
    afterCost: c.afterCost ? c.afterCost.pass : null,
    from: r.from,
    to: r.to,
    others: r.cells.filter((x) => x !== c).map((x) => ({ label: x.label, verdict: x.verdict })),
  };
}

/** The options factor's status line. */
export function optionsStatus(ev: OptionsEvidence | null): string {
  if (!ev) return UNTESTED;
  return ev.passed20 ? "Tested: passed on history (20 sessions, calls side only)." : "Tested on history: no edge found.";
}

// ------------------------------------------------------------------ media

/** One company's stored headline read. `seen`: headlines in the 24 hours before each read, one entry a UTC day. */
export type MediaRecord = { readAt: string; items: NewsItem[]; seen?: Array<{ day: string; n24: number }> };

export type ToneLabel = "leaning good" | "mixed" | "leaning bad" | "–";
export type AttentionLabel = "more coverage than usual" | "about usual coverage" | "less coverage than usual" | "–";
export type MediaFactor = {
  tone: ToneLabel;
  count: number | null;
  net: number | null;
  positive: number | null;
  negative: number | null;
  attention: AttentionLabel;
  n24: number | null;
  usual24: number | null;
  usualDays: number;
  readAt: string | null;
  why: string | null;
};

/** How many of the read's headlines are dated in the 24 hours before it. */
export function n24Of(items: readonly NewsItem[], readAt: string): number {
  const end = Date.parse(readAt);
  return items.filter((i) => {
    const t = Date.parse(i.date);
    return t > end - 86400_000 && t <= end;
  }).length;
}

export const SEEN_KEEP = 30;
export const USUAL_MIN_DAYS = 5;

/** The record's day-by-day coverage with this read's day set (a later read the same day replaces it). */
export function addSeen(seen: ReadonlyArray<{ day: string; n24: number }> | undefined, readAt: string, n24: number): Array<{ day: string; n24: number }> {
  const day = readAt.slice(0, 10);
  return [...(seen ?? []).filter((s) => s.day !== day), { day, n24 }].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-SEEN_KEEP);
}

/** Coverage against the stock's own usual: the mean of its earlier days' 24-hour counts, at least USUAL_MIN_DAYS of them. */
export function attentionOf(seen: ReadonlyArray<{ day: string; n24: number }> | undefined, n24: number, today: string): { label: AttentionLabel; usual: number | null; days: number } {
  const prior = (seen ?? []).filter((s) => s.day !== today && Number.isFinite(s.n24));
  if (prior.length < USUAL_MIN_DAYS) return { label: "–", usual: null, days: prior.length };
  const usual = prior.reduce((a, s) => a + s.n24, 0) / prior.length;
  const label: AttentionLabel = n24 >= Math.max(usual * 1.5, usual + 2) ? "more coverage than usual" : usual >= 2 && n24 <= usual * 0.5 ? "less coverage than usual" : "about usual coverage";
  return { label, usual, days: prior.length };
}

/** The register's MEDIA LEANS GOOD: at least 3 headlines in the 14 days before the read, net word score above zero. */
export function leansGood(rec: MediaRecord | null | undefined): boolean {
  if (!rec) return false;
  const l = newsLean(rec.items, rec.readAt);
  return l.count >= SENTIMENT_RULE.minHeadlines && l.net > 0;
}

export function mediaFactor(rec: MediaRecord | null | undefined): MediaFactor {
  const none: MediaFactor = { tone: "–", count: null, net: null, positive: null, negative: null, attention: "–", n24: null, usual24: null, usualDays: 0, readAt: null, why: "No headlines read for this stock yet." };
  if (!rec || !Array.isArray(rec.items) || !rec.readAt || !Number.isFinite(Date.parse(rec.readAt))) return none;
  const l = newsLean(rec.items, rec.readAt);
  const tone: ToneLabel = l.count < SENTIMENT_RULE.minHeadlines ? "–" : l.net > 0 ? "leaning good" : l.net < 0 ? "leaning bad" : "mixed";
  const n24 = n24Of(rec.items, rec.readAt);
  const att = attentionOf(rec.seen, n24, rec.readAt.slice(0, 10));
  return {
    tone,
    count: l.count,
    net: l.net,
    positive: l.positive,
    negative: l.negative,
    attention: att.label,
    n24,
    usual24: att.usual,
    usualDays: att.days,
    readAt: rec.readAt,
    why: tone === "–" ? `${l.count} headline${l.count === 1 ? "" : "s"} in the ${SENTIMENT_RULE.windowDays} days before the read; at least ${SENTIMENT_RULE.minHeadlines} are needed to call a tone.` : null,
  };
}

/** The headlines behind a read, newest first, each with its word score (for the card). */
export function scoredHeadlines(rec: MediaRecord | null | undefined, score: (title: string) => number, max = 5): Array<NewsItem & { score: number }> {
  if (!rec) return [];
  const end = Date.parse(rec.readAt);
  const start = end - SENTIMENT_RULE.windowDays * 86400_000;
  return rec.items
    .filter((i) => {
      const t = Date.parse(i.date);
      return t > start && t <= end;
    })
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, max)
    .map((i) => ({ ...i, score: score(i.title) }));
}

// ------------------------------------------------------------------ short interest

export type ShortLabel = "heavily shorted" | "moderately shorted" | "lightly shorted" | "–";
export type ShortFactor = { label: ShortLabel; daysToCover: number | null; date: string | null; change: number | null };
export const HEAVY_DTC = 5;
export const LIGHT_DTC = 2;

export function shortFactor(r: { daysToCover: number | null; date: string; change: number | null } | null | undefined): ShortFactor {
  if (!r || r.daysToCover == null || !Number.isFinite(r.daysToCover) || r.daysToCover >= 999) return { label: "–", daysToCover: null, date: r?.date ?? null, change: r?.change ?? null };
  const label: ShortLabel = r.daysToCover >= HEAVY_DTC ? "heavily shorted" : r.daysToCover < LIGHT_DTC ? "lightly shorted" : "moderately shorted";
  return { label, daysToCover: r.daysToCover, date: r.date, change: r.change };
}

// ------------------------------------------------------------------ together

export type Agreement = "Factors agree bullish" | "Factors agree bearish" | "Mixed" | "–";

/** Options and media only: short interest is shown beside them but read both ways (pressure, or fuel for a squeeze). */
export function agreementOf(o: Pick<OptionsFactor, "label">, m: Pick<MediaFactor, "tone">): Agreement {
  if (o.label === "–" || m.tone === "–") return "–";
  if (o.label === "calls-heavy" && m.tone === "leaning good") return "Factors agree bullish";
  if (o.label === "puts-heavy" && m.tone === "leaning bad") return "Factors agree bearish";
  return "Mixed";
}

export type SentimentRow = { symbol: string; options: OptionsFactor; media: MediaFactor; short: ShortFactor; agreement: Agreement };

export function sentimentRow(symbol: string, rank: DayRank | null | undefined, day: string | null, media: MediaRecord | null | undefined, short: Parameters<typeof shortFactor>[0]): SentimentRow {
  const options = optionsFactor(rank, day);
  const m = mediaFactor(media);
  return { symbol, options, media: m, short: shortFactor(short), agreement: agreementOf(options, m) };
}

/** Short text for a list cell. */
export function cellText(r: Pick<SentimentRow, "options" | "media">): string {
  const o = r.options.label === "calls-heavy" ? "Calls-heavy" : r.options.label === "puts-heavy" ? "Puts-heavy" : r.options.label === "balanced" ? "Balanced" : "–";
  const m = r.media.tone === "leaning good" ? "news good" : r.media.tone === "leaning bad" ? "news bad" : r.media.tone === "mixed" ? "news mixed" : "news –";
  return `${o} · ${m}`;
}

/** The newest read of two stored records (this module's own, and the cheap-growth record of the same feed). */
export function newestRecord(a: MediaRecord | null | undefined, b: MediaRecord | null | undefined): MediaRecord | null {
  const ok = (r: MediaRecord | null | undefined): r is MediaRecord => !!r && Array.isArray(r.items) && Number.isFinite(Date.parse(r.readAt));
  if (!ok(a)) return ok(b) ? b : null;
  if (!ok(b)) return a;
  // Only this module's record keeps the day-by-day coverage, so it is kept when the other is not newer by a day.
  return Date.parse(b.readAt) - Date.parse(a.readAt) > 86400_000 ? { ...b, seen: a.seen } : a;
}

// ------------------------------------------------------------------ the forward test

/** B entry: [symbol, call share, percentile, headlines in 14 days, net word score]. */
export type BEntry = [string, number, number, number, number];

export type SentimentDay = {
  day: string;
  writtenAt: string;
  occFetchedAt: string | null;
  /** Gradable eligible stocks (the base). */
  members: string[];
  /** Gradable top-fifth stocks. */
  candidates: number;
  /** Gradable top-fifth stocks read inside the window, with their figures. */
  b: BEntry[];
  skipped?: string;
};

export type DayOutcome = { entry: string; exit: string; base: number | null; nBase: number; rets: Record<string, number>; dropped: number; gradedAt: string };

/** The first session after D, and the 20th session after that. */
export function entryExit(day: string): { entry: string; exit: string } {
  const entry = nextSession(day);
  let exit = entry;
  for (let i = 0; i < SENTIMENT_RULE.horizon; i++) exit = nextSession(exit);
  return { entry, exit };
}

/** One stock's 20-session return from its stored closes (ascending, entry..exit), or a drop reason. */
export function windowReturn(closes: ReadonlyArray<[string, number]>, entry: string, exit: string): number | "missing" | "split" {
  const first = closes.find((c) => c[0] === entry);
  const last = closes.find((c) => c[0] === exit);
  if (!first || !last || !(first[1] > 0) || !(last[1] > 0)) return "missing";
  const inside = closes.filter((c) => c[0] >= entry && c[0] <= exit);
  for (let i = 1; i < inside.length; i++) {
    const ratio = inside[i][1] / inside[i - 1][1];
    if (!(ratio > 0) || ratio > SENTIMENT_RULE.splitFactor || ratio < 1 / SENTIMENT_RULE.splitFactor) return "split";
  }
  return last[1] / first[1] - 1;
}

export function gradeDay(rec: SentimentDay, closes: ReadonlyMap<string, ReadonlyArray<[string, number]>>, gradedAt: string): DayOutcome {
  const { entry, exit } = entryExit(rec.day);
  const rets: Record<string, number> = {};
  let sum = 0;
  let n = 0;
  let dropped = 0;
  const inB = new Set(rec.b.map((x) => x[0]));
  for (const s of rec.members) {
    const r = windowReturn(closes.get(s) ?? [], entry, exit);
    if (r === "split") dropped++;
    if (typeof r !== "number") continue;
    sum += r;
    n++;
    if (inB.has(s)) rets[s] = r;
  }
  return { entry, exit, base: n ? sum / n : null, nBase: n, rets, dropped, gradedAt };
}

const goodEntry = (e: BEntry) => e[3] >= SENTIMENT_RULE.minHeadlines && e[4] > 0;

export type SessionObs = { day: string; counts: boolean; why: string | null; nA: number; nB: number; meanA: number | null; meanB: number | null; base: number | null; readShare: number; dropped: number };

export function sessionObs(rec: SentimentDay, out: DayOutcome): SessionObs {
  const readShare = rec.candidates ? rec.b.length / rec.candidates : 0;
  const withRet = rec.b.filter((e) => typeof out.rets[e[0]] === "number");
  const a = withRet.filter(goodEntry).map((e) => out.rets[e[0]]);
  const b = withRet.map((e) => out.rets[e[0]]);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
  const why = rec.skipped
    ? rec.skipped
    : readShare < SENTIMENT_RULE.coverage
      ? `only ${Math.round(readShare * 100)}% of the top fifth read in its window`
      : a.length < SENTIMENT_RULE.minA
        ? `${a.length} stocks with good headlines (${SENTIMENT_RULE.minA} needed)`
        : b.length < SENTIMENT_RULE.minB
          ? `${b.length} top-fifth stocks graded (${SENTIMENT_RULE.minB} needed)`
          : out.base == null
            ? "no base"
            : null;
  return { day: rec.day, counts: why == null, why, nA: a.length, nB: b.length, meanA: mean(a), meanB: mean(b), base: out.base, readShare, dropped: out.dropped };
}

/** Newey-West (Bartlett) standard error of the mean of a series. */
export function nwSe(xs: readonly number[], lags: number): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  const gamma = (k: number) => {
    let s = 0;
    for (let i = k; i < n; i++) s += d[i] * d[i - k];
    return s / n;
  };
  let v = gamma(0);
  for (let k = 1; k <= Math.min(lags, n - 1); k++) v += 2 * (1 - k / (lags + 1)) * gamma(k);
  return v > 0 ? Math.sqrt(v / n) : null;
}

export type Judged = { n: number; mean: number | null; se: number | null; t: number | null; firstMean: number | null; secondMean: number | null; pass: boolean };

export function judge(series: readonly number[]): Judged {
  const n = series.length;
  if (!n) return { n, mean: null, se: null, t: null, firstMean: null, secondMean: null, pass: false };
  const mean = series.reduce((a, b) => a + b, 0) / n;
  const se = nwSe(series, SENTIMENT_RULE.lags);
  const t = se ? mean / se : null;
  const half = Math.floor(n / 2);
  const avg = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const firstMean = avg(series.slice(0, half));
  const secondMean = avg(series.slice(half));
  const pass = t != null && t >= SENTIMENT_RULE.passT && (firstMean ?? 0) > 0 && (secondMean ?? 0) > 0;
  return { n, mean, se, t, firstMean, secondMean, pass };
}

export type SentimentTally = {
  registerId: string;
  status: "collecting" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID";
  decided: boolean;
  written: number;
  skipped: number;
  graded: number;
  counted: number;
  waiting: number;
  difference: Judged;
  gapA: Judged;
  gapB: Judged;
  meanSizeA: number | null;
  meanSizeB: number | null;
  readShare: number | null;
  dropped: number;
  placeboShare: number | null;
  note: string;
};

/**
 * The record so far. `days`: every written session, oldest first, with its outcome once graded. Decides only when the
 * rule's count or end date is reached; the caller keeps the first decided tally and never recomputes it.
 */
export function sentimentTally(days: ReadonlyArray<{ rec: SentimentDay; out: DayOutcome | null }>, today: string): SentimentTally {
  const R = SENTIMENT_RULE;
  const graded = days.filter((d) => d.out || d.rec.skipped);
  const obs = days.filter((d) => d.out && !d.rec.skipped).map((d) => ({ d, o: sessionObs(d.rec, d.out!) }));
  const counted = obs.filter((x) => x.o.counts);
  const diff = counted.map((x) => x.o.meanA! - x.o.meanB!);
  const gapA = counted.map((x) => x.o.meanA! - x.o.base!);
  const gapB = counted.map((x) => x.o.meanB! - x.o.base!);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const base: SentimentTally = {
    registerId: SENTIMENT_TEST_ID,
    status: "collecting",
    decided: false,
    written: days.length,
    skipped: days.filter((d) => d.rec.skipped).length,
    graded: graded.length,
    counted: counted.length,
    waiting: days.length - graded.length,
    difference: judge(diff),
    gapA: judge(gapA),
    gapB: judge(gapB),
    meanSizeA: avg(counted.map((x) => x.o.nA)),
    meanSizeB: avg(counted.map((x) => x.o.nB)),
    readShare: avg(obs.map((x) => x.o.readShare)),
    dropped: obs.reduce((a, x) => a + x.o.dropped, 0),
    placeboShare: null,
    note: `Collecting: ${counted.length} of ${R.decideAt} counted sessions graded; judged once at ${R.decideAt} or on ${R.endDay}.`,
  };
  const due = counted.length >= R.decideAt || today >= R.endDay;
  if (!due) return base;
  if (counted.length < R.decideAt) return { ...base, status: "TOO FEW TO TELL", decided: true, note: `Judged on ${R.endDay} with ${counted.length} counted sessions (${R.decideAt} needed): too few to tell.` };
  // Placebo: shuffle the good marks within each counted session's B stocks, keeping their number.
  const rng = mulberry32(R.seed);
  let passes = 0;
  for (let k = 0; k < R.draws; k++) {
    const series = counted.map(({ d }) => {
      const out = d.out!;
      const withRet = d.rec.b.filter((e) => typeof out.rets[e[0]] === "number");
      const rets = withRet.map((e) => out.rets[e[0]]);
      const nA = withRet.filter(goodEntry).length;
      const idx = rets.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      const a = idx.slice(0, nA).map((i) => rets[i]);
      return a.reduce((x, y) => x + y, 0) / a.length - rets.reduce((x, y) => x + y, 0) / rets.length;
    });
    if (judge(series).pass) passes++;
  }
  const placeboShare = passes / R.draws;
  // algo12: "fewer than 60% of written sessions count": of every session written, not only of those graded so far.
  const countedShare = days.length ? counted.length / days.length : 0;
  if (placeboShare > R.voidShare) return { ...base, status: "VOID", decided: true, placeboShare, note: `Void: ${Math.round(placeboShare * 100)}% of shuffled draws passed (more than ${R.voidShare * 100}% allowed).` };
  if (countedShare < R.minCountedShare) return { ...base, status: "VOID", decided: true, placeboShare, note: `Void: only ${Math.round(countedShare * 100)}% of written sessions counted.` };
  const pass = base.difference.pass;
  return { ...base, status: pass ? "PASS" : "NO EDGE", decided: true, placeboShare, note: pass ? "Passed forward (survivors of the $1 billion list, one period): stocks with good headlines beat the whole top fifth." : "No edge: good headlines did not add to heavy call buying by the rule written in advance." };
}

/** The window for session D's reads: from the time OCC's file was stored to 13:30 UTC on the next session. */
export function windowShutsAt(day: string): number {
  return Date.parse(`${nextSession(day)}T00:00:00Z`) + SENTIMENT_RULE.shutsUtcMinute * 60_000;
}

/** The "Sentiment today" lists from a ranked day and stored media: most calls-heavy with good headlines, most puts-heavy with bad. */
export type TodayEntry = { symbol: string; name: string | null; share: number; pct: number; calls: number; puts: number; tone: ToneLabel; count: number | null; net: number | null; attention: AttentionLabel; readAt: string | null };
export type SentimentToday = { day: string; builtAt: string; ranked: number; readTop: number; top: number; readBottom: number; bullish: TodayEntry[]; bearish: TodayEntry[] };

export function todayLists(day: string, ranks: ReadonlyMap<string, DayRank>, media: ReadonlyMap<string, MediaRecord>, names: ReadonlyMap<string, string>, builtAt: string, max = 15): SentimentToday {
  const entry = (r: DayRank, m: MediaFactor): TodayEntry => ({ symbol: r.symbol, name: names.get(r.symbol) ?? null, share: r.share, pct: r.pct, calls: r.calls, puts: r.puts, tone: m.tone, count: m.count, net: m.net, attention: m.attention, readAt: m.readAt });
  const top = [...ranks.values()].filter((r) => r.fifth === "top");
  const bottom = [...ranks.values()].filter((r) => r.fifth === "bottom");
  const read = (rs: DayRank[]) => rs.filter((r) => media.has(r.symbol)).map((r) => ({ r, m: mediaFactor(media.get(r.symbol)) }));
  const t = read(top);
  const b = read(bottom);
  return {
    day,
    builtAt,
    ranked: ranks.size,
    top: top.length,
    readTop: t.length,
    readBottom: b.length,
    bullish: t.filter((x) => x.m.tone === "leaning good").sort((x, y) => y.r.pct - x.r.pct || (y.m.net ?? 0) - (x.m.net ?? 0)).slice(0, max).map((x) => entry(x.r, x.m)),
    bearish: b.filter((x) => x.m.tone === "leaning bad").sort((x, y) => x.r.pct - y.r.pct || (x.m.net ?? 0) - (y.m.net ?? 0)).slice(0, max).map((x) => entry(x.r, x.m)),
  };
}
