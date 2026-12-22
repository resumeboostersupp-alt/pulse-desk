// Sentiment: the collector step, the grader and the loaders (pure parts in src/lib/sentiment.ts).
//
// WHO IS READ, AND WHEN. Only feeds.finance.yahoo.com (Yahoo's per-company RSS headline feed, keyless, the host the
// stock page and the cheap-growth record already read). Never on a list view: lists read the store only. The
// collector step "sentiment" reads it one company at a time with a pause, at most `budgetMs` (20 s) a run, only
// between the time OCC's file for session D is stored and 13:30 UTC on the next session. Order: the top fifth's
// stocks that are on the $1 billion list (the forward test needs every one), then the bottom fifth's most-traded 60
// and today's Under $10 flags (display only). The single-stock card may read one company when its stored read is
// more than 12 hours old (stocks on the site's lists only). A 403, 418, 429 or 451, or a web page where a feed was
// asked for, is written to kv "cheap-growth-refusal" under the host (the record the cheap-growth reader of the same
// host honours), and stops every read of that host by both readers until a person clears it. No other host or client.
//
// Stored: kv "sentiment-news:<SYMBOL>" (the read: headlines of the last 14 days, at most 20, and the 24-hour counts
// by day for the coverage factor); kv "sentiment-today" (the Options tab's lists); estimates kind "sentiment-day"
// (subject "day", slot D): the forward test's record, written once before any outcome exists and graded once from
// screen_days by adding `outcome`; kv "sentiment-forward-tally"; kv "sentiment-forward-verdict" (written once, when
// the rule's count or end date is reached; never recomputed after).
import type { Sql } from "@/lib/db";
import { headlineScore, newsLean, parseYahooRss } from "./cheap-growth.ts";
import {
  addSeen,
  entryExit,
  gradeDay,
  n24Of,
  newestRecord,
  optionsEvidenceFrom,
  rankDay,
  scoredHeadlines,
  sentimentRow,
  sentimentTally,
  SENTIMENT_RULE,
  todayLists,
  windowShutsAt,
  type BEntry,
  type DayOutcome,
  type DayRank,
  type MediaRecord,
  type OptionsEvidence,
  type SentimentDay,
  type SentimentRow,
  type SentimentTally,
  type SentimentToday,
} from "./sentiment.ts";

export const DAY_KIND = "sentiment-day";
export const NEWS_PREFIX = "sentiment-news:";
export const GROWTH_NEWS_PREFIX = "cheap-growth-news:";
export const TODAY_KEY = "sentiment-today";
export const TALLY_KEY = "sentiment-forward-tally";
export const VERDICT_KEY = "sentiment-forward-verdict";
/** Shared with src/lib/cheap-growth.server.ts: one reader per host, one refusal record. */
export const SHARED_REFUSAL_KEY = "cheap-growth-refusal";
export const RSS_HOST = "feeds.finance.yahoo.com";
const HEADERS = { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSAL_STATUS = new Set([403, 418, 429, 451]);
const PAUSE_MS = 500;
const MAX_READS_PER_RUN = 40;
const BOTTOM_READS = 60;
const EXTRA_READS = 40;
/** sentiment5 (2026-12-22-sentiment5-inputs-fresh-and-matched, rule 1): after the order above, the largest stocks whose stored read is older than a day, oldest first, inside the same caps. */
export const TAIL_RULE = Object.freeze({ size: 300, staleMs: 24 * 3600_000 });
/** The card reads a stock again when its stored read is older than this. */
export const CARD_STALE_MS = 12 * 3600_000;
const SYMBOL = /^[A-Z]{1,5}(-[A-Z])?$/;

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type SentimentDeps = {
  fetch?: Fetcher;
  pauseMs?: number;
  /** The ranked list (default: the site's US common stocks worth $100 million or more). */
  listed?: readonly string[];
  /** The gradable list (default: the $1 billion list the nightly scan stores in screen_days). */
  gradable?: readonly string[];
  /** Display-only extra symbols to read (default: today's Under $10 flags). */
  extras?: readonly string[];
  /** The largest stocks, biggest first (default: the $1 billion list by stored market value); the freshness tail's pool. */
  largest?: readonly string[];
  names?: ReadonlyMap<string, string>;
  /** Stored FINRA readings (default: short-interest.server.ts readingsFor). */
  shortReadings?: (symbols: readonly string[]) => Promise<Map<string, { daysToCover: number | null; date: string; change: number | null }>>;
};

class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${RSS_HOST} refused (${status})`);
    this.status = status;
  }
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

// ------------------------------------------------------------------ lists

let listedMemo: Promise<{ listed: string[]; names: Map<string, string> }> | null = null;
function listedStocks(): Promise<{ listed: string[]; names: Map<string, string> }> {
  listedMemo ??= import("./cheap-universe-data.ts").then(({ cheapUniverse }) => ({ listed: cheapUniverse.markets.map((m) => m.s.toUpperCase()), names: new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), m.n] as [string, string])) }));
  return listedMemo;
}
let gradableMemo: Promise<string[]> | null = null;
function gradableStocks(): Promise<string[]> {
  gradableMemo ??= import("./universe-data.ts").then(({ universe }) => universe.markets.map((m) => m.s.toUpperCase()));
  return gradableMemo;
}

let largestMemo: Promise<string[]> | null = null;
function largestStocks(): Promise<string[]> {
  largestMemo ??= import("./universe-data.ts").then(({ universe }) => [...universe.markets].filter((m) => Number.isFinite(m.cap)).sort((a, b) => b.cap - a.cap).map((m) => m.s.toUpperCase()).filter((s) => SYMBOL.test(s)).slice(0, TAIL_RULE.size));
  return largestMemo;
}

/** The freshness tail: of `largest`, those not already in `order` whose stored read is older than the rule's age (or missing), oldest first. Pure. */
export function freshnessTail(largest: readonly string[], order: readonly string[], readAt: (s: string) => string | null, nowMs: number): string[] {
  const inOrder = new Set(order);
  const age = (s: string) => {
    const t = Date.parse(readAt(s) ?? "");
    return Number.isFinite(t) ? nowMs - t : Infinity;
  };
  return largest
    .slice(0, TAIL_RULE.size)
    .filter((s) => !inOrder.has(s) && age(s) > TAIL_RULE.staleMs)
    .map((s, i) => ({ s, a: age(s), i }))
    .sort((x, y) => y.a - x.a || x.i - y.i)
    .map((x) => x.s);
}

async function lists(deps: SentimentDeps): Promise<{ listed: readonly string[]; gradable: readonly string[]; names: ReadonlyMap<string, string> }> {
  const base = deps.listed && deps.names ? null : await listedStocks();
  return { listed: deps.listed ?? base!.listed, gradable: deps.gradable ?? (await gradableStocks()), names: deps.names ?? base?.names ?? new Map() };
}

// ------------------------------------------------------------------ stored reads

type OccRow = { day: string; fetchedAt: string | null; v: Record<string, unknown> };

/** The newest stored OCC day (estimates kind "options-day", written by options-activity.server.ts). */
export async function latestOcc(sql: Sql): Promise<OccRow | null> {
  const [row] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'options-day' and subject = 'occ' order by slot desc limit 1`;
  if (!row) return null;
  const d = asJson<{ fetchedAt?: string; v?: Record<string, unknown> }>(row.detail);
  return { day: row.slot, fetchedAt: d.fetchedAt ?? null, v: d.v ?? {} };
}

/** Stored media reads for the symbols: this module's own and the cheap-growth record of the same feed, newest kept. */
export async function readMedia(sql: Sql, symbols: readonly string[]): Promise<Map<string, MediaRecord>> {
  const out = new Map<string, MediaRecord>();
  const want = [...new Set(symbols)];
  if (!want.length) return out;
  const keys = want.flatMap((s) => [`${NEWS_PREFIX}${s}`, `${GROWTH_NEWS_PREFIX}${s}`]);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  const own = new Map<string, MediaRecord>();
  const other = new Map<string, MediaRecord>();
  for (const r of rows) {
    if (r.key.startsWith(NEWS_PREFIX)) own.set(r.key.slice(NEWS_PREFIX.length), asJson<MediaRecord>(r.value));
    else other.set(r.key.slice(GROWTH_NEWS_PREFIX.length), asJson<MediaRecord>(r.value));
  }
  for (const s of want) {
    const rec = newestRecord(own.get(s), other.get(s));
    if (rec) out.set(s, rec);
  }
  return out;
}

async function refused(sql: Sql): Promise<{ status: number; at: string } | null> {
  const all = await kvGet<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY);
  return all && typeof all === "object" && all[RSS_HOST] ? all[RSS_HOST] : null;
}

async function noteRefusal(sql: Sql, status: number, at: string): Promise<void> {
  const all = (await kvGet<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  if (all[RSS_HOST]) return;
  await kvSet(sql, SHARED_REFUSAL_KEY, { ...all, [RSS_HOST]: { status, at } });
}

/** One company's feed. Throws Refused (stop for good); returns null when the read failed (tried again later). */
async function readFeed(fetcher: Fetcher, symbol: string, now: Date): Promise<{ readAt: string; items: MediaRecord["items"] } | null> {
  const res = await fetcher(`https://${RSS_HOST}/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSAL_STATUS.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const text = await res.text();
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Refused(res.status);
  const since = now.getTime() - SENTIMENT_RULE.windowDays * 86400_000;
  return { readAt: now.toISOString(), items: parseYahooRss(text).filter((i) => Date.parse(i.date) > since).slice(0, 20) };
}

/** Reads and stores one company; returns the stored record. */
async function readAndStore(sql: Sql, fetcher: Fetcher, symbol: string, prior: MediaRecord | undefined, now: Date): Promise<MediaRecord | null> {
  const got = await readFeed(fetcher, symbol, now);
  if (!got) return null;
  const rec: MediaRecord = { ...got, seen: addSeen(prior?.seen, got.readAt, n24Of(got.items, got.readAt)) };
  await kvSet(sql, `${NEWS_PREFIX}${symbol}`, rec);
  return rec;
}

async function underTenFlags(sql: Sql): Promise<string[]> {
  try {
    const rows = await sql<{ subject: string }>`select subject from estimates where kind in ('cheap-a', 'cheap-b') and slot = (select max(slot) from estimates where kind in ('cheap-a', 'cheap-b')) order by subject limit ${EXTRA_READS}`;
    return rows.map((r) => r.subject.toUpperCase());
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ the collector

async function writeDay(sql: Sql, rec: SentimentDay): Promise<void> {
  const due = `${entryExit(rec.day).exit}T21:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, ${"day"}, ${rec.day}, ${due}::timestamptz, ${rec.b.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

/**
 * One collector run: reads headlines inside the newest OCC day's window, writes that session's test record once the
 * top fifth is read (or the window shuts), closes out older sessions that never got a run, and rebuilds the Options
 * tab's lists. Returns a plain note.
 */
export async function collectSentiment(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: SentimentDeps } = {}): Promise<string> {
  const deps = opts.deps ?? {};
  const nowMs = (opts.now ?? new Date()).getTime();
  const until = nowMs + (opts.budgetMs ?? 20_000);
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  // The run's clock: `now` (tests) moved on by the real time spent since the run began.
  const began = Date.now();
  const clock = () => new Date(nowMs + (Date.now() - began));
  const occ = await latestOcc(sql);
  if (!occ) return "sentiment: no OCC day stored yet";
  const notes: string[] = [];
  const R = SENTIMENT_RULE;

  // Sessions from the first day with an OCC file but no record, older than the newest: their window has passed.
  const written = new Set((await sql<{ slot: string }>`select slot from estimates where kind = ${DAY_KIND}`).map((r) => r.slot));
  const occDays = (await sql<{ slot: string }>`select slot from estimates where kind = 'options-day' and subject = 'occ' and slot >= ${R.firstDay} and slot < ${occ.day}`).map((r) => r.slot);
  let closed = 0;
  for (const d of occDays) {
    if (written.has(d)) continue;
    await writeDay(sql, { day: d, writtenAt: new Date(nowMs).toISOString(), occFetchedAt: null, members: [], candidates: 0, b: [], skipped: "no collector run inside its window" });
    closed++;
  }
  if (closed) notes.push(`${closed} missed session${closed === 1 ? "" : "s"} recorded as missed`);

  const { listed, gradable, names } = await lists(deps);
  const ranks = rankDay(occ.v, listed);
  const gradableSet = new Set(gradable);
  const fetchedAtMs = occ.fetchedAt ? Date.parse(occ.fetchedAt) : Date.parse(`${occ.day}T21:00:00Z`);
  const shutsAt = windowShutsAt(occ.day);
  const inWindow = nowMs >= fetchedAtMs && nowMs < shutsAt;
  const all = [...ranks.values()];
  const candidates = all.filter((r) => r.fifth === "top" && gradableSet.has(r.symbol)).sort((a, b) => b.pct - a.pct);
  const bottom = all.filter((r) => r.fifth === "bottom" && gradableSet.has(r.symbol)).sort((a, b) => b.calls + b.puts - (a.calls + a.puts)).slice(0, BOTTOM_READS);
  const extras = (deps.extras ?? (await underTenFlags(sql))).filter((s) => SYMBOL.test(s)).slice(0, EXTRA_READS);
  const order = [...new Set([...candidates.map((r) => r.symbol), ...bottom.map((r) => r.symbol), ...extras])];
  // A caller that supplies its own lists (the tests) reads no tail unless it supplies one too.
  const largest = deps.largest ?? (deps.listed ? [] : await largestStocks());
  const media = await readMedia(sql, [...new Set([...order, ...largest, ...all.filter((r) => r.fifth).map((r) => r.symbol)])]);
  const freshIn = (s: string) => {
    const rec = media.get(s);
    const t = rec ? Date.parse(rec.readAt) : NaN;
    return Number.isFinite(t) && t >= fetchedAtMs && t < shutsAt;
  };

  if (inWindow) {
    const stop = await refused(sql);
    if (stop) notes.push(`headlines: ${RSS_HOST} refused on ${stop.at.slice(0, 10)}, not asked again until cleared`);
    else {
      const firstTodo = order.filter((s) => !freshIn(s));
      const tail = freshnessTail(largest, order, (s) => media.get(s)?.readAt ?? null, nowMs);
      const todo = [...firstTodo, ...tail];
      const tailSet = new Set(tail);
      let read = 0;
      let failed = 0;
      let tailRead = 0;
      for (const s of todo) {
        if (Date.now() - began + nowMs >= until || read + failed >= MAX_READS_PER_RUN) break;
        try {
          const rec = await readAndStore(sql, fetcher, s, media.get(s), clock());
          if (rec) {
            media.set(s, rec);
            read++;
            if (tailSet.has(s)) tailRead++;
          } else failed++;
        } catch (error) {
          if (error instanceof Refused) {
            await noteRefusal(sql, error.status, clock().toISOString());
            notes.push(`headlines stopped: ${error.message}`);
            break;
          }
          failed++;
        }
        await sleep(deps.pauseMs ?? PAUSE_MS);
      }
      notes.push(`headlines read ${read}${failed ? `, ${failed} unanswered` : ""}, ${order.filter((s) => !freshIn(s)).length} left for ${occ.day}; largest-stock tail ${tailRead} read, ${Math.max(0, tail.length - tailRead)} over a day old left`);
    }
  }

  // The test's record for the newest session, written once.
  if (occ.day >= R.firstDay && !written.has(occ.day)) {
    const readC = candidates.filter((r) => freshIn(r.symbol));
    if (readC.length === candidates.length || nowMs >= shutsAt) {
      const b: BEntry[] = readC.map((r) => {
        const rec = media.get(r.symbol)!;
        const l = newsLean(rec.items, rec.readAt);
        return [r.symbol, r.share, r.pct, l.count, l.net];
      });
      const members = all.filter((r) => gradableSet.has(r.symbol)).map((r) => r.symbol).sort();
      const rec: SentimentDay = { day: occ.day, writtenAt: new Date(nowMs).toISOString(), occFetchedAt: occ.fetchedAt, members, candidates: candidates.length, b };
      if (!b.length) rec.skipped = "no headline read inside its window";
      await writeDay(sql, rec);
      notes.push(`test wrote ${occ.day}: ${b.length} of ${candidates.length} top-fifth read, ${b.filter((e) => e[3] >= R.minHeadlines && e[4] > 0).length} with good headlines`);
    }
  } else if (occ.day < R.firstDay) notes.push(`test starts with the ${R.firstDay} session`);

  const today: SentimentToday = todayLists(occ.day, ranks, new Map([...media].filter(([s, rec]) => ranks.get(s)?.fifth && Date.parse(rec.readAt) >= fetchedAtMs - 3 * 86400_000)), names, new Date(nowMs).toISOString());
  await kvSet(sql, TODAY_KEY, today);
  return `sentiment: ${notes.join("; ") || `window for ${occ.day} ${nowMs >= shutsAt ? "shut" : "not open"}`}`;
}

// ------------------------------------------------------------------ the grader

/** Grades every written session whose 20th session after entry is in screen_days; refreshes the tally. */
export async function gradeSentiment(sql: Sql, now: Date = new Date()): Promise<string> {
  const rows = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${DAY_KIND} and graded_at is null order by slot`;
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const newest = latest?.day ?? null;
  let graded = 0;
  for (const row of rows) {
    const rec = asJson<SentimentDay>(row.detail);
    if (rec.skipped) {
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ skipped: rec.skipped })}::jsonb where id = ${row.id}`;
      graded++;
      continue;
    }
    const { entry, exit } = entryExit(rec.day);
    // Graded once the scan has stored the exit session, or ten days after it regardless (missing closes count as missing).
    const late = now.getTime() > Date.parse(`${exit}T00:00:00Z`) + 10 * 86400_000;
    if (!(newest && newest >= exit) && !late) continue;
    const got = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${rec.members}::text[]) and day >= ${entry}::date and day <= ${exit}::date order by symbol, day`;
    const closes = new Map<string, Array<[string, number]>>();
    for (const g of got) {
      const list = closes.get(g.symbol) ?? [];
      list.push([g.day, Number(g.close)]);
      closes.set(g.symbol, list);
    }
    const out = gradeDay(rec, closes, now.toISOString());
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id}`;
    graded++;
  }
  const tally = await refreshTally(sql, now.toISOString().slice(0, 10));
  return `grade sentiment: ${graded} graded, ${tally.counted} counted, ${tally.status.toLowerCase()}`;
}

/** The tally; once the rule decides, the first decided tally is kept and returned ever after (judged once). */
export async function refreshTally(sql: Sql, today: string): Promise<SentimentTally> {
  const kept = await kvGet<SentimentTally>(sql, VERDICT_KEY);
  if (kept) {
    await kvSet(sql, TALLY_KEY, kept);
    return kept;
  }
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY_KIND} order by slot`;
  const days = rows.map((r) => {
    const rec = asJson<SentimentDay>(r.detail);
    const out = r.outcome == null ? null : asJson<DayOutcome & { skipped?: string }>(r.outcome);
    return { rec, out: out && !out.skipped ? (out as DayOutcome) : null };
  });
  const tally = sentimentTally(days, today);
  if (tally.decided) await kvSet(sql, VERDICT_KEY, tally);
  await kvSet(sql, TALLY_KEY, tally);
  return tally;
}

// ------------------------------------------------------------------ loaders

export type SentimentEvidence = { options: OptionsEvidence | null; forward: SentimentTally | null };
export type SentimentSet = { day: string | null; fetchedAt: string | null; ranked: number; rows: Record<string, SentimentRow>; evidence: SentimentEvidence };
export type SentimentCardView = SentimentSet & {
  symbol: string;
  row: SentimentRow;
  headlines: Array<{ title: string; url: string; date: string; score: number }>;
  readNote: string | null;
  /** Tone v2 (src/lib/headline-tone-v2.ts) on the same read, each headline with its matched words; untested. */
  v2?: { label: string; mean: number | null; count: number; duplicates: number; good: number; bad: number; headlines: Array<{ title: string; url: string; date: string; score: number; matches: Array<{ term: string; weight: number; negated: boolean }> }> } | null;
  /** Attention acceleration on the stored day-by-day counts; untested. */
  accel?: import("./attention-accel.ts").Accel | null;
  /** The forward tallies of tone v2 and acceleration (null until the grader has run). */
  v2Tallies?: { tone: import("./sentiment-v2.ts").V2Tally; accel: import("./sentiment-v2.ts").V2Tally } | null;
};
export type SentimentTodayView = { today: SentimentToday | null; evidence: SentimentEvidence };

async function readEvidence(sql: Sql | null): Promise<SentimentEvidence> {
  let options: OptionsEvidence | null = null;
  try {
    options = optionsEvidenceFrom((await import("./options-lean-results.ts")).optionsLeanResults);
  } catch {
    options = null;
  }
  let forward: SentimentTally | null = null;
  if (sql) {
    try {
      forward = await kvGet<SentimentTally>(sql, TALLY_KEY);
    } catch {
      forward = null;
    }
  }
  return { options, forward };
}

async function shortFor(symbols: readonly string[], deps: SentimentDeps) {
  try {
    if (deps.shortReadings) return await deps.shortReadings(symbols);
    return await (await import("./short-interest.server.ts")).readingsFor(symbols);
  } catch {
    return new Map();
  }
}

const clean = (symbols: readonly string[]) => [...new Set(symbols.map((s) => String(s).trim().toUpperCase()).filter((s) => SYMBOL.test(s)))].slice(0, 300);

/** Every factor for the symbols, from the store only (no outside read). */
export async function readSentiment(sql: Sql, symbols: readonly string[], deps: SentimentDeps = {}): Promise<SentimentSet> {
  const want = clean(symbols);
  const occ = await latestOcc(sql);
  const { listed } = await lists(deps);
  const ranks: Map<string, DayRank> = occ ? rankDay(occ.v, listed) : new Map();
  const [media, short, evidence] = await Promise.all([readMedia(sql, want), shortFor(want, deps), readEvidence(sql)]);
  const rows: Record<string, SentimentRow> = {};
  for (const s of want) rows[s] = sentimentRow(s, ranks.get(s), occ?.day ?? null, media.get(s), short.get(s) ?? null);
  return { day: occ?.day ?? null, fetchedAt: occ?.fetchedAt ?? null, ranked: ranks.size, rows, evidence };
}

/** The stock page's card: as readSentiment, plus one fresh headline read when the stored one is over 12 hours old. */
export async function readSentimentCard(sql: Sql, symbol: string, deps: SentimentDeps = {}, now: Date = new Date()): Promise<SentimentCardView> {
  const s = clean([symbol])[0] ?? String(symbol).toUpperCase();
  let readNote: string | null = null;
  const { listed, gradable } = await lists(deps);
  const known = listed.includes(s) || gradable.includes(s);
  const stored = (await readMedia(sql, [s])).get(s);
  const age = stored ? now.getTime() - Date.parse(stored.readAt) : Infinity;
  if (known && age > CARD_STALE_MS) {
    const stop = await refused(sql);
    if (stop) readNote = `Headlines not read again: Yahoo's feed refused this site on ${stop.at.slice(0, 10)}.`;
    else {
      try {
        const rec = await readAndStore(sql, deps.fetch ?? ((url, init) => fetch(url, init)), s, stored, now);
        if (!rec) readNote = "The headline feed did not answer; showing the last stored read.";
      } catch (error) {
        if (error instanceof Refused) {
          await noteRefusal(sql, error.status, now.toISOString());
          readNote = "Yahoo's feed refused the read; no further reads until a person clears it.";
        } else readNote = "The headline feed did not answer; showing the last stored read.";
      }
    }
  }
  const set = await readSentiment(sql, [s], deps);
  const rec = (await readMedia(sql, [s])).get(s);
  const [{ toneV2 }, { accelOf }] = await Promise.all([import("./headline-tone-v2.ts"), import("./attention-accel.ts")]);
  const t = rec ? toneV2(rec.items, rec.readAt) : null;
  const v2 = t ? { label: t.label, mean: t.mean, count: t.count, duplicates: t.duplicates, good: t.good, bad: t.bad, headlines: t.headlines.slice(0, 8).map((h) => ({ title: h.title, url: h.url, date: h.date, score: h.score, matches: h.matches })) } : null;
  const accel = rec ? accelOf(rec.seen, rec.readAt.slice(0, 10), n24Of(rec.items, rec.readAt)) : null;
  let v2Tallies: SentimentCardView["v2Tallies"] = null;
  try {
    v2Tallies = await (await import("./sentiment-v2.server.ts")).readV2Tallies(sql);
  } catch {
    v2Tallies = null;
  }
  return { ...set, symbol: s, row: set.rows[s], headlines: scoredHeadlines(rec, headlineScore), readNote, v2, accel, v2Tallies };
}

export async function readSentimentToday(sql: Sql): Promise<SentimentTodayView> {
  return { today: await kvGet<SentimentToday>(sql, TODAY_KEY), evidence: await readEvidence(sql) };
}

export async function loadSentimentSet(symbols: string[]): Promise<SentimentSet> {
  const { getSql } = await import("@/lib/db");
  return readSentiment(await getSql(), symbols);
}
export async function loadSentimentCard(symbol: string): Promise<SentimentCardView> {
  const { getSql } = await import("@/lib/db");
  return readSentimentCard(await getSql(), symbol);
}
export async function loadSentimentToday(): Promise<SentimentTodayView> {
  const { getSql } = await import("@/lib/db");
  return readSentimentToday(await getSql());
}
