// The standing daily health check (audit 2026-12, section 4). Pure: health-daily.server.ts gathers the facts from the
// database (no outside request) and this judges them, item by item, green, amber or red. Red on any item makes the
// route answer 503, so the daily GitHub job fails and GitHub emails the owner.
//
// Every figure shown is a number the facts hold; a missing one reads "–", never NaN, undefined or Invalid Date.
import { noteState, splitFailures } from "./collector-budget.ts";
import { gatedHost, OWNER_PAUSE_WORDS } from "./ingest/refused-hosts.ts";
import { heldWords, nasdaqHeldPause, NASDAQ_HOST } from "./audit17/nasdaq-held.ts";
import { closesLine } from "./closes-daily.ts";
import { RUN_LIMIT_MIN, PRICE_LIMIT_MIN } from "./health.ts";
import { lastClosedSession, previousSession, weekdaysBetween } from "./nyse-calendar.ts";
import { ACCEPTED_REFUSALS, ACCEPTED_REFUSED_HOSTS, RETRY_DAYS, type Pause, type SourceWatch } from "./source-watch.ts";

/**
 * Whether a stored refusal is one the site has since accepted for good (feeds round 3, 2026-12-08). The daily check
 * reads the source watch's STORED verdict and pause list; a refusal accepted after they were stored (AAA, feeds round 2)
 * kept the check red until the watch ran again. The check now re-reads the accepted list itself: an alarm or pause
 * whose every connection or host is accepted is reported green, "accepted", with the reason.
 */
export function acceptedNow(item: { id?: string; key?: string; connections?: readonly string[]; hosts?: readonly string[] | null }): string | null {
  if (item.id && ACCEPTED_REFUSALS[item.id]) return ACCEPTED_REFUSALS[item.id];
  const conns = item.connections ?? [];
  if (conns.length && conns.every((c) => ACCEPTED_REFUSALS[c])) return ACCEPTED_REFUSALS[conns[0]];
  const hosts = item.hosts ?? [];
  if (hosts.length && hosts.every((h) => ACCEPTED_REFUSED_HOSTS.has(h))) return `${hosts.join(", ")} refused this site for good; accepted and no longer asked.`;
  return null;
}
import { priceAge, thinFxPair, type PriceKind } from "./feed-freshness.ts";
import { RECORD_ONLY_KINDS } from "./call-scorecard.ts";
import { judgeLatency, type LatencyRow } from "./latency.ts";
import { judgeAudit, type PriceAudit } from "./price-audit.ts";
import { judgeDb, type DbFacts } from "./db-health.ts";
import { judgeNflSeason, type NflSeasonFacts } from "./nfl-season-health.ts";
import { warnItem, type Unjudged } from "./algo21/warn.ts";

export type Level = "green" | "amber" | "red";
export type ItemGroup = "collector" | "stores" | "forward" | "sources" | "feeds" | "results" | "tabs" | "speed" | "audit" | "database";
export type DailyItem = { id: string; group: ItemGroup; level: Level; text: string };
export type DailyHealth = { at: string; level: Level; ok: boolean; counts: Record<Level, number>; items: DailyItem[] };
/** One day's summary in the 90-day log: enough to see when an item first went red. */
export type DailyLogEntry = { at: string; level: Level; red: string[]; amber: string[] };

/**
 * A stored daily result re-read against the accepted refusals as they are NOW (feeds round 3): a "pause-<key>" item
 * whose refusal has since been accepted for good is shown green with the reason, and the overall level, ok and counts
 * are worked out again. The stored check itself is not rewritten; the next daily run judges afresh.
 */
export function reconcileAccepted<T extends DailyHealth>(h: T, pauseConnections: Readonly<Record<string, { connections: readonly string[] }>>): T {
  let changed = false;
  const items = h.items.map((it) => {
    if (it.level === "green" || !it.id.startsWith("pause-")) return it;
    const key = it.id.slice("pause-".length);
    const why = acceptedNow({ id: key, connections: pauseConnections[key]?.connections });
    if (!why) return it;
    changed = true;
    return { ...it, level: "green" as Level, text: `${it.text} Since accepted for good, not an alarm: ${why}` };
  });
  if (!changed) return h;
  const counts: Record<Level, number> = { green: 0, amber: 0, red: 0 };
  for (const it of items) counts[it.level]++;
  const level: Level = counts.red ? "red" : counts.amber ? "amber" : "green";
  return { ...h, items, counts, level, ok: counts.red === 0 };
}

export const GROUP_TITLE: Record<ItemGroup, string> = {
  collector: "Collector",
  stores: "Stored data",
  forward: "Forward records",
  sources: "Outside sources",
  feeds: "Price feeds",
  results: "Results files and copy",
  tabs: "Tabs",
  speed: "Server times",
  audit: "Shown prices against a second source",
  database: "Database",
};

export type CollectorRun = { at: string; ms: number | null; ok: boolean; note: string };
export type KindFacts = { kind: string; newestAgeHours: number | null; overdue: number; voided7: number; graded7: number };
export type TabSmoke = { id: string; name: string; ok: boolean; ms: number; error: string | null; empty: boolean; poison: string[]; live?: boolean; skipped?: boolean };
export type ResultFile = { registerId: string; file: string | null; generatedAt: string | null; verdict: string };

export type DailyFacts = {
  now: number;
  collector: {
    /** Minutes since the newest finished run (not a 'started' marker); null when there is none. */
    lastFinishedAgeMin: number | null;
    /** Finished runs of the last 24 hours, newest first. */
    runs: CollectorRun[];
    /** 'started' markers of the last 24 hours (written by the tick before each run). */
    started: number;
    /** The whole nudge's ceiling, TICK_MS. */
    tickMs: number;
  };
  stores: {
    screenDay: string | null;
    screenCount: number | null;
    universe: number | null;
    cryptoAgeMin: number | null;
    stockLastDay: string | null;
    entriesForSession: number | null;
    playsAsOf: string | null;
    lastFullMonth: string;
    hoursIntoMonth: number;
    spikesDay: string | null;
    challengeDay: string | null;
    /** The long store of daily closes as the scan last left it (kv "closes-daily-stats"); null when never filled. */
    closes?: { ready: number; stocks: number; day: string } | null;
  };
  forward: KindFacts[];
  sources: {
    watch: SourceWatch | null;
    watchAgeHours: number | null;
    pauses: Pause[];
    keysSet: string[];
    /** Keys set at the last daily check; null on the first run. */
    keysSetBefore: string[] | null;
  };
  results: {
    files: ResultFile[];
    registerIds: string[];
    ledgerIds: string[];
    macroTakenAt: string | null;
  };
  tabs: TabSmoke[];
  /** Per-feed staleness facts (feed audit 2026-12-05). Absent in older callers: the item then says it was not checked. */
  feeds?: FeedFacts;
  /** The data-quality findings (data-quality.ts judgeQuality): amber or green only, never red. Absent: not checked. */
  quality?: Array<{ id: string; level: "green" | "amber"; text: string }>;
  /** Each page function's server times over the last two UTC days (latency.ts). Absent: the section is left out. */
  latency?: LatencyRow[];
  /** The stored shown-price audit (price-audit.ts); null when none is stored. Absent: the section is left out. */
  audit?: PriceAudit | null;
  /** The database's own statistics (db-health.ts). Absent: the section is left out. */
  database?: DbFacts;
  /** The NFL box scores against the stored schedule (nfl-season-health.ts, nfl2). Absent: the item is left out. */
  nflSeason?: NflSeasonFacts;
  /**
   * fresh1 (owner 2026-12-21: "We must ensure no staleness"): the tab figures more than two of their own cadences late
   * when the check ran (tab-freshness.ts staleAlarms); null when the ages could not be read. Absent: the item is left out.
   */
  staleness?: { alarms: Array<{ id: string; label: string; cadences: number; tabs: string[]; text: string }>; text: string } | null;
  /** algo21: the tests due within two weeks that no running judge will read; null when it could not be worked out. Absent: the item is left out. */
  looksUnjudged?: Unjudged[] | null;
};

/** One quote as the board stored it: the source's own trade time (ms), null when it gave none. */
export type StoredQuote = { id: string; symbol: string; kind: PriceKind; asOf: number | null };
export type FeedFacts = {
  /** The newest stored board read (kv board-quotes:v1:*): when it was read (ms) and each quote's trade time. */
  board: { at: number; rows: StoredQuote[] } | null;
  /** The options collector's stored chains (kv options-chains): when last written (ms). */
  optionsAt: number | null;
  /** The kept-copy feeds (kv feed:*): when each last read figures (ms) and whether it is paused after a refusal. */
  stores: Array<{ key: string; at: number | null; paused: boolean; /** The feed's own max age (source-watch.ts FEED_MAX_AGE_HOURS); absent: FEED_STORE_AMBER_DAYS. */ limitHours?: number }>;
};

// ------------------------------------------------------------------ limits

/** More than this many runs started and never finished in a day (killed by the host) is red. */
export const KILLED_RED = 2;
/** A stored session with fewer than this share of the universe is amber. */
export const SCAN_SHARE = 0.9;
/** The long store is healthy when this share of the scanned list has a year of closes (newer listings never will). */
export const CLOSES_SHARE = 0.8;
/** How new each kind's newest row should be, in hours. Kinds not listed are checked only for backlog and voids. */
export const CADENCE_HOURS: Record<string, number> = {
  btc15: 3,
  crowd: 30,
  entry: 100,
  exit: 100,
  factor: 35 * 24,
  "weather-fwd": 30,
  // bp4: the settlement-day Weather record writes (or writes a silent row) every afternoon at the high stations.
  "wx-sday": 30,
  // algo9: the morning Weather record writes (or writes a silent row) every morning at the same six stations.
  "wx-morning": 30,
  // src7: the more-stations Weather record writes every run once switched on (a kind with no row is not checked).
  "wx-more": 30,
  halt: 100,
  "opt-base": 100,
  "analyst-insider": 100,
  // audit12: four records whose only source is api.nasdaq.com had no cadence, so "newest row 14 days old" read green on
  // the daily check while nothing had been written since the refusal of 2026-12-08. Each is held to a cadence now, and
  // KIND_SOURCE_HOST names the refusal, so each reads amber with the reason: a dead record shown as one.
  "analyst-target": 100,
  "big-calls-base": 100,
  "big-calls-event": 100,
  "earnings-beat": 7 * 24,
  // audit13: five more records with no cadence read green at 14 to 19 days without a row (daily check 2026-12-23
  // 05:00Z). The options card and unusual-cluster days are written from the options flow step's chains, whose only
  // reader is api.nasdaq.com (options-unusual.server.ts: "NO NEW READER"); the revenue-continuation estimates and the
  // cheap-growth G and E arms from the cheap-growth step's company figures, also read from api.nasdaq.com
  // (cheap-growth.server.ts). Both steps are held by its refusal of 2026-12-08, so each reads amber with the refusal
  // named. G and E write only for companies with a clear signal and fresh figures (base, N and the flip arm write every
  // session from the stored figures), so they are given two weeks; revenue continuation, one estimate per company and
  // reported quarter, three. The exam record has a weekly cadence by its own rules (exam-ledger.server.ts: one mortgage
  // read a survey week, one gas event a week) and no gated source: eight days, so 19 days without a row reads amber.
  "options-card-day": 100,
  "unusual-cluster-day": 100,
  "revgrowth-est": 21 * 24,
  "cheap-growth-g": 14 * 24,
  "cheap-growth-e": 14 * 24,
  exam: 8 * 24,
  "exploder-week": 9 * 24,
  "exploder-pick": 9 * 24,
  "picks-list": 35 * 24,
  "model-portfolio": 35 * 24,
};
/**
 * datacheck1 (ratings4's note, 12-22): kinds whose only source is a host the site no longer asks (ingest/refused-hosts.ts
 * gate). analyst-insider reads Nasdaq's analyst and insider pages; api.nasdaq.com refused the server on 2026-12-08 and is
 * not asked again until the owner clears it. Its record ageing past the cadence is that standing refusal, already written
 * down, not a new break: amber with the refusal named, never red for the age alone. Backlog and voids still count.
 */
export const KIND_SOURCE_HOST: Record<string, string> = { "analyst-insider": "api.nasdaq.com", "analyst-target": "api.nasdaq.com", "big-calls-base": "api.nasdaq.com", "big-calls-event": "api.nasdaq.com", "earnings-beat": "api.nasdaq.com", "options-card-day": "api.nasdaq.com", "unusual-cluster-day": "api.nasdaq.com", "revgrowth-est": "api.nasdaq.com", "cheap-growth-g": "api.nasdaq.com", "cheap-growth-e": "api.nasdaq.com" };
/** Kinds written only in the NFL season (September to the Super Bowl in February). */
export const NFL_KINDS = new Set(["nfl-top", "game"]);
export const NFL_CADENCE_HOURS = 10 * 24;
// Kinds written as a record and never graded by design: defined beside the Record page's scorecard, which reads them too.
export { RECORD_ONLY_KINDS } from "./call-scorecard.ts";
/** Rows past due by more than three days and still ungraded: amber above the first figure, red above the second. */
export const OVERDUE_AMBER = 50;
export const OVERDUE_RED = 500;
/** Share of the last week's graded rows that were voided: amber above, red above, with at least VOID_MIN graded. */
export const VOID_AMBER = 0.25;
export const VOID_RED = 0.5;
export const VOID_MIN = 20;
/** Results files older than this many days are amber (the same limit as "Is the data current?"). */
export const RESULTS_STALE_DAYS = 45;
/** The macro snapshot: amber past this many weekdays old, red past the second figure. */
export const MACRO_AMBER_WEEKDAYS = 3;
export const MACRO_RED_WEEKDAYS = 10;
/**
 * Price feeds (feed audit 2026-12-05, docs/feed-freshness.md). The board is judged on the trade times its last read
 * carried, at the moment of that read, with the market hours of each kind (src/lib/feed-freshness.ts):
 * - a kind with FEED_LATE_RED or more of its quotes late is RED (the source was handing out old prints while the
 *   market traded), FEED_LATE_AMBER or more is AMBER; quotes with no trade time at all past FEED_UNKNOWN_AMBER: AMBER;
 * - the board read itself older than FEED_BOARD_AMBER_HOURS is AMBER (it is read when someone opens a price tab, so
 *   an old read means nobody looked or every read failed, never RED on its own); no stored read is AMBER;
 * - the options collector's chains: AMBER after FEED_OPTIONS_AMBER_WEEKDAYS weekdays without a write, RED after
 *   FEED_OPTIONS_RED_WEEKDAYS;
 * - kept-copy feeds (feed:*) are read when a tab is opened: one with no figures for FEED_STORE_AMBER_DAYS is AMBER.
 */
export const FEED_LATE_RED = 0.25;
export const FEED_LATE_AMBER = 0.05;
export const FEED_UNKNOWN_AMBER = 0.25;
export const FEED_MIN_ROWS = 4;
export const FEED_BOARD_AMBER_HOURS = 72;
export const FEED_OPTIONS_AMBER_WEEKDAYS = 1;
export const FEED_OPTIONS_RED_WEEKDAYS = 3;
export const FEED_STORE_AMBER_DAYS = 7;

/**
 * When a kept copy (kv feed:*) last read figures, in ms, or null. Most kept copies (feed-cache.server.ts) carry a
 * number "at"; the listed-stock directory (symbol-master.server.ts) carries an ISO "builtAt" (debug 2026-12-07); the
 * heartbeat rows of the model sources (World Bank, Our World in Data, SEC history), the news pipeline's four groups and
 * the NFL injury reader write "at" as an ISO string (audit14 2026-12-23): those read as never read, so the daily check
 * named model-worldbank and model-owid as stale though the collector reads them weekly ("model sources: all fresh").
 */
export function feedStoreAt(v: { at?: unknown; builtAt?: unknown } | null | undefined): number | null {
  const iso = (x: unknown) => (typeof x === "string" ? Date.parse(x) : NaN);
  if (typeof v?.at === "number" && Number.isFinite(v.at)) return v.at;
  const at = iso(v?.at);
  if (Number.isFinite(at)) return at;
  const built = iso(v?.builtAt);
  return Number.isFinite(built) ? built : null;
}
const FEED_KIND_NAME: Record<PriceKind, string> = { equity: "Stock and fund", crypto: "Coin", fx: "Currency", futures: "Futures, index and yield" };

/** The per-feed staleness items. Pure. */
export function judgeFeeds(feeds: FeedFacts | undefined, now: number): DailyItem[] {
  const items: DailyItem[] = [];
  const add = (id: string, level: Level, text: string) => items.push({ id, group: "feeds", level, text });
  if (!feeds) {
    add("feed-board", "amber", "The price feeds were not checked (no facts were gathered).");
    return items;
  }
  const b = feeds.board;
  if (!b || !Number.isFinite(b.at)) add("feed-board", "amber", "No board read is stored, so the price feeds could not be judged.");
  else {
    const ageH = (now - b.at) / 3600_000;
    add("feed-board", ageH > FEED_BOARD_AMBER_HOURS ? "amber" : "green", `The price board was last read ${ageText(ageH)} ago${ageH > FEED_BOARD_AMBER_HOURS ? " (it is read when someone opens a price tab)" : ""}; ${b.rows.length} quotes were stored.`);
    for (const kind of ["equity", "crypto", "fx", "futures"] as PriceKind[]) {
      const all = b.rows.filter((r) => r.kind === kind);
      // Thinly quoted currency pairs are reported apart: the source quotes them hours or days apart by nature.
      const thin = kind === "fx" ? all.filter((r) => thinFxPair(r.symbol)) : [];
      const rows = thin.length ? all.filter((r) => !thinFxPair(r.symbol)) : all;
      if (!rows.length) continue;
      const states = rows.map((r) => ({ r, a: priceAge(r.asOf, kind, b.at, r.symbol) }));
      const late = states.filter((x) => x.a.state === "late");
      const unknown = states.filter((x) => x.a.state === "unknown");
      const lateShare = late.length / rows.length;
      const unknownShare = unknown.length / rows.length;
      const enough = rows.length >= FEED_MIN_ROWS;
      const level: Level = enough && lateShare >= FEED_LATE_RED ? "red" : (enough && lateShare >= FEED_LATE_AMBER) || (late.length > 0 && !enough) || unknownShare > FEED_UNKNOWN_AMBER ? "amber" : "green";
      const names = late.slice(0, 3).map((x) => x.r.symbol).join(", ");
      const text = `${FEED_KIND_NAME[kind]} quotes at the last read: ${rows.length - late.length - unknown.length} on time, ${late.length} late${late.length ? ` (${names}${late.length > 3 ? " and others" : ""})` : ""}, ${unknown.length} with no trade time.${thin.length ? ` Not counted: ${thin.length} thinly quoted pairs, which the source updates hours or days apart.` : ""}`;
      add(`feed-board-${kind}`, level, text);
    }
  }
  if (feeds.optionsAt == null || !Number.isFinite(feeds.optionsAt)) add("feed-options", "amber", "The options collector has stored no chains.");
  else {
    const days = weekdaysBetween(feeds.optionsAt, now);
    const level: Level = days > FEED_OPTIONS_RED_WEEKDAYS ? "red" : days > FEED_OPTIONS_AMBER_WEEKDAYS ? "amber" : "green";
    add("feed-options", level, `The options collector last stored chains ${ageText((now - feeds.optionsAt) / 3600_000)} ago (${plural(days, "weekday")}).`);
  }
  const stores = Array.isArray(feeds.stores) ? feeds.stores : [];
  const stale = stores.filter((x) => x.at == null || !Number.isFinite(x.at) || now - x.at > (typeof x.limitHours === "number" && x.limitHours > 0 ? x.limitHours * 3600_000 : FEED_STORE_AMBER_DAYS * 86400_000));
  // audit13: one coin's copy (feed:coin-daily:FIDA, feed:coin-history:<coin>, ...) is written when someone opens that
  // coin and read again only then, so a coin nobody opened for a week is a copy kept for the next visit, not a feed
  // that stopped. They made up most of "75 with no figures read inside their own max age" (2026-12-23) and hid the
  // named feeds that did stop. They are counted apart; the collector's warmed coins are judged on /api/feeds.
  const old = stale.filter((x) => !isItemCopy(x));
  const itemCopies = stale.filter((x) => isItemCopy(x));
  const paused = stores.filter((x) => x.paused);
  const label = (k: string) => k.replace(/^feed:/, "");
  const itemsText = itemCopies.length ? `; ${plural(itemCopies.length, "single-item copy", "single-item copies")} not refreshed for ${FEED_STORE_AMBER_DAYS} days (one coin's page, read only when someone opens it)` : "";
  add(
    "feed-stores",
    old.length || paused.length ? "amber" : "green",
    stores.length
      ? `${plural(stores.length, "kept-copy feed")}: ${old.length ? `${old.length} with no figures read ${old.some((x) => typeof x.limitHours === "number") ? "inside their own max age (source-watch.ts)" : `for ${FEED_STORE_AMBER_DAYS} days`} (${old.slice(0, 5).map((x) => label(x.key)).join(", ")}${old.length > 5 ? " and others" : ""})` : `every named feed read inside its max age`}${itemsText}${paused.length ? `; ${paused.length} paused after a refusal (${paused.slice(0, 5).map((x) => label(x.key)).join(", ")})` : ""}.`
      : "No kept-copy feed is stored yet.",
  );
  return items;
}

/** audit13: a copy of one item's page (feed:<name>:<item>, e.g. feed:coin-daily:FIDA) with no max-age rule of its own. */
export const isItemCopy = (x: { key: string; limitHours?: number }): boolean => /^feed:[^:]+:./.test(x.key) && !(typeof x.limitHours === "number" && x.limitHours > 0);

/** A tab loader slower than this is amber. */
export const TAB_SLOW_MS = 15_000;

// ------------------------------------------------------------------ helpers

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const show = (x: number | null, digits = 0) => (x == null ? "–" : digits ? x.toFixed(digits) : String(Math.round(x)));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function ageText(hours: number | null): string {
  const h = num(hours);
  if (h == null) return "–";
  if (h < 1) return `${Math.max(0, Math.round(h * 60))} minutes`;
  if (h < 48) return `${Math.round(h)} hours`;
  return `${Math.round(h / 24)} days`;
}
const isoDay = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);

/** The 95th percentile of the given numbers (nearest rank); null for none. */
export function p95(values: number[]): number | null {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  return xs[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)];
}

/** Paths in a loader's answer that hold NaN, Infinity, an invalid date, or the words "NaN", "undefined" or "Invalid Date". */
export function poisonIn(value: unknown, path = "", depth = 0, out: string[] = []): string[] {
  if (out.length >= 5 || depth > 10) return out;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) out.push(`${path || "(top)"} = ${String(value)}`);
  } else if (typeof value === "string") {
    if (/\bNaN\b|Invalid Date|\bundefined\b|\bInfinity\b/.test(value)) out.push(`${path || "(top)"} reads "${value.length > 60 ? `${value.slice(0, 60)}…` : value}"`);
  } else if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) out.push(`${path || "(top)"} is an invalid date`);
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length && out.length < 5; i++) poisonIn(value[i], `${path}[${i}]`, depth + 1, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (out.length >= 5) break;
      poisonIn(v, path ? `${path}.${k}` : k, depth + 1, out);
    }
  }
  return out;
}

/** Whether NFL rows are expected now: September through mid-February. */
export const nflInSeason = (now: number) => {
  const d = new Date(now);
  const m = d.getUTCMonth() + 1;
  return m >= 9 || m === 1 || (m === 2 && d.getUTCDate() <= 15);
};

// ------------------------------------------------------------------ the judgement

export function judgeDaily(f: DailyFacts): DailyHealth {
  const items: DailyItem[] = [];
  const add = (group: ItemGroup, id: string, level: Level, text: string) => items.push({ id, group, level, text });

  // 1. Collector ------------------------------------------------------------------------------------------------
  const c = f.collector;
  const lastAge = num(c.lastFinishedAgeMin);
  add("collector", "collector-last", lastAge == null || lastAge > RUN_LIMIT_MIN ? "red" : "green", lastAge == null ? "The collector has not finished a run." : `The collector last finished a run ${ageText(lastAge / 60)} ago (limit ${RUN_LIMIT_MIN} minutes).`);
  const runs = Array.isArray(c.runs) ? c.runs : [];
  const viaTick = runs.filter((r) => !/^via schedule\b/.test(r.note)).length;
  const killed = Math.max(0, (num(c.started) ?? 0) - viaTick);
  add("collector", "collector-killed", killed > KILLED_RED ? "red" : killed > 0 ? "amber" : "green", killed ? `${plural(killed, "run")} started in the last day and never finished: the host stopped ${killed === 1 ? "it" : "them"} at its time limit.` : `Every run started in the last day finished (${plural(runs.length, "run")}).`);
  const p = p95(runs.map((r) => num(r.ms) ?? NaN));
  const tick = num(c.tickMs);
  add("collector", "collector-time", p == null || tick == null ? "green" : p > tick ? "red" : p > 0.8 * tick ? "amber" : "green", p == null ? "No run time to measure in the last day." : `95 in 100 runs took ${show(p / 1000)} s or less (the whole nudge may take ${show(tick == null ? null : tick / 1000)} s).`);
  // standing: failed only because a gated host is no longer asked (bug sweep 3): amber with the reason, never red.
  // latestFailed: the newest run's note for the step says it FAILED (not merely stopped short). Red needs it
  // (actionsgreen, 2026-12-14: "strategic materials" was red for one failure a day earlier and 48 short stops since).
  const byStep = new Map<string, { failed: number; degraded: number; standing: number; example: string; latest: boolean; latestFailed: boolean }>();
  runs.forEach((r, i) => {
    for (const part of String(r.note ?? "").split(" · ")) {
      const state = noteState(part);
      if (state === "ok") continue;
      // "<step> skipped: …" and "<step> failed: …" name the step whole, digits included ("grade squeeze v2", "sweep 3");
      // other notes are cut at their first verb or count (bug sweep 2026-12-07: the digit split one step into several lines).
      const named = /^([a-z][a-z0-9 -]*?) (?:skipped|failed):/i.exec(part);
      const step = (named ? named[1] : part.replace(/^([a-z][a-z0-9 -]*?)(:|\s(stored|failed|skipped|stopped|refused|paused|graded|grading|\d)).*$/i, "$1")).trim().slice(0, 40) || "a step";
      const row = byStep.get(step) ?? { failed: 0, degraded: 0, standing: 0, example: part, latest: false, latestFailed: false };
      const held = state === "failed" && splitFailures(part).fresh.length === 0;
      row[held ? "standing" : state === "failed" ? "failed" : "degraded"]++;
      if (i === 0 && !held) row.latest = true;
      if (i === 0 && !held && state === "failed") row.latestFailed = true;
      byStep.set(step, row);
    }
  });
  if (!byStep.size) add("collector", "collector-notes", "green", runs.length ? "No step said it failed, stopped or skipped in the last day." : "No finished run in the last day to read.");
  for (const [step, row] of byStep) {
    const level: Level = row.failed && row.latestFailed ? "red" : "amber";
    const what = [row.failed ? `failed in ${plural(row.failed, "run")}` : "", row.degraded ? `stopped short in ${plural(row.degraded, "run")}` : "", row.standing ? `held by a standing refusal in ${plural(row.standing, "run")}` : ""].filter(Boolean).join(", ");
    add("collector", `step-${step.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`, level, `${step}: ${what} in the last day${row.latest ? ", the latest run included" : ""}. Latest wording: "${row.example.slice(0, 160)}".`);
  }

  // 2. Stores, against the NYSE calendar --------------------------------------------------------------------------
  const s = f.stores;
  const session = lastClosedSession(f.now);
  const screenDay = isoDay(s.screenDay);
  const share = num(s.screenCount) != null && num(s.universe) ? (s.screenCount as number) / (s.universe as number) : null;
  if (!screenDay) add("stores", "scan", "red", "No stock session is stored.");
  else if (screenDay < previousSession(session)) add("stores", "scan", "red", `The newest stored stock session is ${screenDay}; the last session was ${session}.`);
  else if (screenDay < session) add("stores", "scan", "amber", `The newest stored stock session is ${screenDay}; ${session} has closed and is not stored yet.`);
  else add("stores", "scan", share != null && share < SCAN_SHARE ? "amber" : "green", `The ${screenDay} session is stored for ${show(num(s.screenCount))} of ${show(num(s.universe))} stocks${share != null && share < SCAN_SHARE ? ` (under ${Math.round(SCAN_SHARE * 100)} in 100)` : ""}.`);
  // The long store the swing ranking reads: green when most of the scanned list has the year of closes it needs.
  if (s.closes !== undefined) {
    const ready = num(s.closes?.ready);
    const enough = ready != null && num(s.universe) != null && ready >= (s.universe as number) * CLOSES_SHARE;
    add("stores", "daily-closes", enough ? "green" : "amber", closesLine(s.closes ?? null));
  }
  const crypto = num(s.cryptoAgeMin);
  add("stores", "prices-crypto", crypto == null || crypto > PRICE_LIMIT_MIN ? "red" : "green", crypto == null ? "No coin price is stored." : `The newest coin price is ${ageText(crypto / 60)} old (limit ${PRICE_LIMIT_MIN} minutes).`);
  const stockDay = isoDay(s.stockLastDay);
  add("stores", "prices-stocks", !stockDay ? "amber" : stockDay < previousSession(session) ? "amber" : "green", stockDay ? `The newest stored stock or fund price is from ${stockDay} (last session ${session}).` : "No stock or fund price is stored.");
  const entries = num(s.entriesForSession);
  add("stores", "entries", entries == null ? "amber" : entries > 0 ? "green" : "red", entries == null ? "The entry levels could not be counted." : entries > 0 ? `${entries} entry levels are written for the ${session} session.` : `No entry levels are written for the ${session} session.`);
  const late = s.playsAsOf != null && s.playsAsOf < s.lastFullMonth && s.hoursIntoMonth > 6;
  add("stores", "plays", s.playsAsOf == null ? "red" : late ? "red" : "green", s.playsAsOf == null ? "No stock ranking is stored." : late ? `The stock ranking is from ${s.playsAsOf}; ${s.lastFullMonth} has ended and should have replaced it.` : `The stock ranking is from ${s.playsAsOf}.`);
  const spikes = isoDay(s.spikesDay);
  add("stores", "spikes", !spikes || !screenDay ? "amber" : spikes < screenDay ? "amber" : "green", spikes ? `Volume spikes are from ${spikes}${screenDay && spikes < screenDay ? `; the newest session is ${screenDay}` : ""}.` : "No volume spikes are stored.");
  const challenge = isoDay(s.challengeDay);
  add("stores", "challenge", !challenge || !screenDay ? "amber" : challenge < screenDay ? "amber" : "green", challenge ? `The pretend account was last valued on ${challenge}${screenDay && challenge < screenDay ? `; the newest session is ${screenDay}` : ""}.` : "The pretend account has no history stored.");

  // 3. Forward records ------------------------------------------------------------------------------------------
  for (const k of Array.isArray(f.forward) ? f.forward : []) {
    const age = num(k.newestAgeHours);
    const limit = NFL_KINDS.has(k.kind) ? (nflInSeason(f.now) ? NFL_CADENCE_HOURS : null) : CADENCE_HOURS[k.kind] ?? null;
    const overdue = RECORD_ONLY_KINDS.has(k.kind) ? 0 : num(k.overdue) ?? 0;
    const graded = num(k.graded7) ?? 0;
    const voided = num(k.voided7) ?? 0;
    const voidShare = graded >= VOID_MIN ? voided / graded : null;
    const levels: Level[] = [];
    const parts: string[] = [];
    if (limit != null) {
      const stale = age == null || age > limit;
      const refused = stale && KIND_SOURCE_HOST[k.kind] ? gatedHost(KIND_SOURCE_HOST[k.kind]) : null;
      levels.push(stale ? (refused ? "amber" : age != null && age > 3 * limit ? "red" : "amber") : "green");
      parts.push(age == null ? "nothing written yet" : `newest row ${ageText(age)} old (should be under ${ageText(limit)})`);
      if (refused) parts.push(refused.ownerPause ? `its source ${refused.host} is ${OWNER_PAUSE_WORDS} and is not asked until the owner lifts the pause: a known pause, not a new break` : `its source ${refused.host} refused this site${refused.since ? ` on ${refused.since}` : ""} and is not asked again until the owner clears it: a known refusal, not a new break`);
    } else parts.push(age == null ? "nothing written yet" : `newest row ${ageText(age)} old`);
    levels.push(overdue > OVERDUE_RED ? "red" : overdue > OVERDUE_AMBER ? "amber" : "green");
    if (overdue) parts.push(`${overdue} past due by over 3 days and not graded`);
    levels.push(voidShare == null ? "green" : voidShare > VOID_RED ? "red" : voidShare > VOID_AMBER ? "amber" : "green");
    if (voided) parts.push(`${voided} of ${graded} graded in the last week were voided`);
    const level: Level = levels.includes("red") ? "red" : levels.includes("amber") ? "amber" : "green";
    add("forward", `kind-${k.kind}`, level, `${k.kind}: ${parts.join("; ")}.`);
  }

  // 4. Sources --------------------------------------------------------------------------------------------------
  const src = f.sources;
  const w = src.watch;
  const wAge = num(src.watchAgeHours);
  if (!w) add("sources", "watch", "red", "No source watch verdict is stored.");
  else {
    const all = Array.isArray(w.alarms) ? w.alarms : [];
    const pauseOf = (id: string) => (Array.isArray(src.pauses) ? src.pauses : []).find((p) => p.key === id);
    const accepted = all.filter((a) => acceptedNow({ id: a.id, connections: pauseOf(a.id)?.connections, hosts: pauseOf(a.id)?.hosts }));
    const alarms = all.filter((a) => !accepted.includes(a));
    const acc = accepted.length ? ` ${plural(accepted.length, "stored alarm is", "stored alarms are")} now an accepted refusal (${accepted.map((a) => a.name).join(", ")}), not an alarm.` : "";
    add("sources", "watch", alarms.length ? "red" : "green", alarms.length ? `The source watch has ${plural(alarms.length, "alarm")}: ${alarms.map((a) => a.text).join(" ")}${acc}` : `The source watch has no alarm.${acc}`);
  }
  if (w) add("sources", "watch-age", wAge == null || wAge > 26 ? "amber" : "green", `The source watch last ran ${ageText(wAge)} ago.`);
  for (const pz of Array.isArray(src.pauses) ? src.pauses : []) {
    if (!pz.active) continue;
    const why = acceptedNow({ id: pz.key, connections: pz.connections, hosts: pz.hosts });
    if (why) {
      add("sources", `pause-${pz.key}`, "green", `${pz.source}: refused ${ageText(pz.hours)} ago; accepted for good, not asked again (${why})`);
      continue;
    }
    const item = pauseItem(pz);
    add("sources", `pause-${pz.key}`, item.level, item.text);
  }
  if (src.keysSetBefore) {
    const lost = src.keysSetBefore.filter((k) => !src.keysSet.includes(k));
    add("sources", "keys", lost.length ? "red" : "green", lost.length ? `Set at the last check and not set now: ${lost.join(", ")}.` : `${plural(src.keysSet.length, "key")} set, none lost since the last check.`);
  } else add("sources", "keys", "green", `${plural(src.keysSet.length, "key")} set (first check: nothing to compare with).`);

  // 5. Results and copy -----------------------------------------------------------------------------------------
  const r = f.results;
  const regOnly = r.registerIds.filter((id) => !r.ledgerIds.includes(id));
  const ledOnly = r.ledgerIds.filter((id) => !r.registerIds.includes(id));
  add("results", "register-ledger", regOnly.length || ledOnly.length ? "red" : "green", regOnly.length || ledOnly.length ? `The register and the ledger disagree: ${[...regOnly.map((id) => `${id} has no ledger mapping`), ...ledOnly.map((id) => `${id} is not registered`)].join("; ")}.` : `The register and the ledger hold the same ${plural(r.registerIds.length, "test")}.`);
  const unsettled = r.files.filter((x) => x.verdict === "see results file");
  add("results", "verdicts", unsettled.length ? "red" : "green", unsettled.length ? `${plural(unsettled.length, "test")} could not be read from ${unsettled.length === 1 ? "its" : "their"} results file (a word outside its fixed list, or the file is missing): ${unsettled.map((x) => x.registerId).join(", ")}.` : "Every test's verdict was read from its results file, every word from its fixed list.");
  const stale = r.files.filter((x) => {
    const t = x.generatedAt ? Date.parse(x.generatedAt) : NaN;
    return Number.isFinite(t) && (f.now - t) / 86400_000 > RESULTS_STALE_DAYS;
  });
  const dated = r.files.filter((x) => x.generatedAt && Number.isFinite(Date.parse(x.generatedAt)));
  const newest = dated.map((x) => Date.parse(x.generatedAt as string)).sort((a, b) => b - a)[0];
  add("results", "results-age", stale.length ? "amber" : "green", stale.length ? `${plural(stale.length, "results file")} older than ${RESULTS_STALE_DAYS} days: ${stale.map((x) => x.file ?? x.registerId).join(", ")}.` : `${plural(dated.length, "results file")} dated, none older than ${RESULTS_STALE_DAYS} days${newest ? `; the newest is from ${new Date(newest).toISOString().slice(0, 10)}` : ""}.`);
  const taken = r.macroTakenAt ? Date.parse(r.macroTakenAt) : NaN;
  if (!Number.isFinite(taken)) add("results", "macro-snapshot", "amber", "The macro snapshot has no date.");
  else {
    const wd = weekdaysBetween(taken, f.now);
    add("results", "macro-snapshot", wd > MACRO_RED_WEEKDAYS ? "red" : wd > MACRO_AMBER_WEEKDAYS ? "amber" : "green", `The macro snapshot (used when FRED refuses the host) was taken ${new Date(taken).toISOString().slice(0, 10)}, ${plural(wd, "weekday")} ago (stale past ${MACRO_AMBER_WEEKDAYS}).`);
  }

  // 6. Tabs -----------------------------------------------------------------------------------------------------
  for (const t of Array.isArray(f.tabs) ? f.tabs : []) {
    const ms = num(t.ms);
    const level: Level = t.skipped ? "amber" : !t.ok || t.poison.length ? "red" : t.empty || (ms != null && ms > TAB_SLOW_MS) ? "amber" : "green";
    const text = t.skipped
      ? `${t.name}: not checked, the check ran out of time before it.`
      : !t.ok
      ? `${t.name}: its loader failed${t.error ? ` (${t.error.slice(0, 120)})` : ""}.`
      : t.poison.length
        ? `${t.name}: its answer holds ${t.poison.join("; ")}.`
        : t.empty
          ? `${t.name}: its loader answered with nothing stored.`
          : `${t.name}: loaded in ${show(ms == null ? null : ms / 1000, 1)} s${t.live ? " (it asked for live data, which this check does not send)" : ""}.`;
    add("tabs", `tab-${t.id}`, level, text);
  }

  // 7. Price feeds ----------------------------------------------------------------------------------------------
  items.push(...judgeFeeds(f.feeds, f.now));

  // 8. Data quality: cross-source agreement, split adjustment, stale financials. Amber at worst, never red.
  for (const q of f.quality ?? []) add("feeds", q.id, q.level === "amber" ? "amber" : "green", q.text);

  // 9. Server times of the page functions (latency round 2026-12-07): p95 over 1.5 s amber, over 5 s red.
  if (f.latency !== undefined) for (const l of judgeLatency(f.latency)) add("speed", l.id, l.level, l.text);

  // 10. What the pages show against a second source (price-audit.ts). Amber at worst.
  if (f.audit !== undefined) for (const a of judgeAudit(f.audit, f.now)) add("audit", a.id, a.level, a.text);

  // 11. The database (database health round 2026-12-07): size and growth, dead rows, indexes, statements, connections,
  // kv families and upkeep. Red only for what needs the owner now (db-health.ts says which).
  if (f.database !== undefined) for (const d of judgeDb(f.database)) add("database", d.id, d.level, d.text);

  // 12. The NFL box scores (nfl2): red when a game the schedule finished over two days ago is not in them.
  if (f.nflSeason !== undefined) items.push(judgeNflSeason(f.nflSeason, f.now));

  // 13. The staleness alarm (fresh1): red when any tab's figure is more than two of its own cadences late (open market
  // time only), amber when the ages could not be read; one item, naming the sources and their tabs.
  if (f.staleness !== undefined) {
    const s = f.staleness;
    add("tabs", "stale-figures", s == null ? "amber" : s.alarms.length ? "red" : "green", s == null ? "The figures' ages could not be read for the staleness alarm." : s.text);
  }

  // 14. The calendar of looks (algo21): amber when a test due in two weeks, by its date or its count, has nothing to read it.
  if (f.looksUnjudged !== undefined) {
    const w = warnItem(f.looksUnjudged);
    add("results", "looks-unjudged", w.level, w.text);
  }

  const counts: Record<Level, number> = { green: 0, amber: 0, red: 0 };
  for (const i of items) counts[i.level]++;
  const level: Level = counts.red ? "red" : counts.amber ? "amber" : "green";
  return { at: new Date(f.now).toISOString(), level, ok: counts.red === 0, counts, items };
}

/** Adds today's summary to the log, one entry per UTC day (a rerun replaces the day's entry), last 90 days kept. */
export function appendLog(log: DailyLogEntry[] | null | undefined, h: DailyHealth, keepDays = 90): DailyLogEntry[] {
  const day = h.at.slice(0, 10);
  const entry: DailyLogEntry = { at: h.at, level: h.level, red: h.items.filter((i) => i.level === "red").map((i) => i.id), amber: h.items.filter((i) => i.level === "amber").map((i) => i.id) };
  const cutoff = new Date(Date.parse(h.at) - (keepDays - 1) * 86400_000).toISOString().slice(0, 10);
  const kept = (Array.isArray(log) ? log : []).filter((e) => e && typeof e.at === "string" && e.at.slice(0, 10) !== day && e.at.slice(0, 10) >= cutoff);
  return [entry, ...kept].sort((a, b) => b.at.localeCompare(a.at));
}

/** For each red item now: the first day of its current unbroken red run in the log (today when it is new). */
export function redSince(log: DailyLogEntry[], h: DailyHealth): Record<string, string> {
  const out: Record<string, string> = {};
  const sorted = [...log].sort((a, b) => b.at.localeCompare(a.at));
  for (const item of h.items.filter((i) => i.level === "red")) {
    let since = h.at.slice(0, 10);
    for (const e of sorted) {
      if (e.at.slice(0, 10) > since) continue;
      if (e.red.includes(item.id)) since = e.at.slice(0, 10);
      else if (e.at.slice(0, 10) < since) break;
    }
    out[item.id] = since;
  }
  return out;
}

/**
 * One active, not accepted pause as a daily item (dataaudit8 H1/H2, owner 12-14 "Please check on these in the top right"):
 * - every host it holds is on the refused-host gate: retired by rule, green: no request is made to it by any route and
 *   nothing waits on a person (actionsgreen made it amber; it still asked to be acted on);
 * - a hold on some hosts of a feed list (PauseDef.waitsForRetry: the news pipeline, the event cards' news) with no end of its own: the source watch
 *   gives it one more try RETRY_DAYS after the refusal by itself, so it is a by-design wait: amber, with that day;
 * - otherwise as before: a manual hold with no end, a day old or more, is red; anything else amber.
 */
export function pauseItem(pz: Pause): { level: Level; text: string } {
  if (pz.gated && (pz.hosts?.length ?? 0) > 0 && pz.hosts!.every((h) => gatedHost(h)?.ownerPause)) return { level: "green", text: `${pz.source}: ${OWNER_PAUSE_WORDS}. ${pz.hosts!.join(", ")} is not asked by any route until the owner lifts the pause; nothing else waits on a person.` };
  // audit18 (owner 2026-12-24 "keep holding", audit17 owner question 1 answered yes): a Nasdaq hold reads held, amber.
  if (pz.gated && nasdaqHeldPause(pz)) return { level: "amber", text: `${pz.source}: ${heldWords("", NASDAQ_HOST)} (owner 2026-12-24: keep holding). No request is made to it by any route until the owner clears it; its records are held until then.` };
  if (pz.gated) return { level: "green", text: `${pz.source}: retired by rule. Its host refused this site ${ageText(pz.hours)} ago and is on the refused list, so no request is made to it by any route; nothing waits on a person.` };
  const retryAt = Date.parse(pz.at) + RETRY_DAYS * 24 * 3600_000;
  if (pz.waitsForRetry && pz.rule === "manual" && !pz.until && (pz.hosts?.length ?? 0) > 0 && Number.isFinite(retryAt)) {
    return { level: "amber", text: `${pz.source} (${pz.hosts!.join(", ")} only; its other hosts are still read): held after a refusal ${ageText(pz.hours)} ago; one more try on ${new Date(retryAt).toISOString().slice(0, 16).replace("T", " ")} UTC, ${RETRY_DAYS} days after the refusal, by itself.` };
  }
  const level: Level = pz.rule === "manual" && !pz.until && pz.hours >= 24 ? "red" : "amber";
  return { level, text: `${pz.source}: paused itself ${ageText(pz.hours)} ago (${pz.until ? `until ${pz.until.slice(0, 16).replace("T", " ")} UTC` : pz.rule === "manual" ? "until a person clears it" : "for a day"}).` };
}
