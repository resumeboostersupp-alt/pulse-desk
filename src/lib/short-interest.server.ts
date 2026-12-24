// FINRA short interest: the collector step and the loaders (pure parts in src/lib/short-interest.ts).
//
// HOST. Only api.finra.org, one request at a time, a second apart, at most MAX_REQUESTS_PER_RUN a run and never past
// about 20 seconds; whatever is left is picked up on the next collector run (the paging position is stored).
// A 403, a 429 or a web page instead of data writes a pause to kv under "short-interest-pause" and the run ends;
// nothing else is tried (no retry, no other client, header set or host). A 429 pauses for SLOW_DOWN_PAUSE_MS; a 403
// or a web page pauses until someone deletes that kv key by hand.
//
// STORAGE (kv only, no new table):
//   "short-interest-index"        { dates: DateMeta[], probes: { date: { at, final } } }
//   "short-interest:YYYY-MM-DD"   { SYMBOL: [short, previous, avgDailyVolume, daysToCover, firstSeenEpochSec, flags] }
// one key per settlement date, the site's stocks only (src/lib/universe-data.ts, about 2,500), the newest KEEP_DATES
// dates kept. A stored row is never replaced, so its first-seen time stays the moment this site first read it.
// Relative ".ts" imports and a type-only db import, so short-interest.server.test.ts can run this file under node
// against PGLite (the same pattern as exploder-forward.server.ts); getSql is imported where the loaders need it.
import type { Sql } from "@/lib/db";
import {
  buildBoard,
  emptyIndex,
  emptyIsFinal,
  fetchPage,
  FinraRefused,
  FINRA_SI_HOST,
  markForeign,
  mergePage,
  nextDate,
  normSymbol,
  notesFrom,
  PAGE_SIZE,
  reading,
  SI_INDEX_KEY,
  SI_PAUSE_KEY,
  siDateKey,
  trimIndex,
  type DateMeta,
  type DateRows,
  type Reading,
  type SiBoard,
  type SiIndex,
  type SiPause,
} from "./short-interest.ts";
import { siDatesKnownBy } from "./sig3/si-known.ts";

export const MAX_REQUESTS_PER_RUN = 8;
export const RUN_BUDGET_MS = 20_000;
const GAP_MS = 1_000;
export const SLOW_DOWN_PAUSE_MS = 6 * 3600_000;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

async function readIndex(sql: Sql): Promise<SiIndex> {
  const v = await readKv<SiIndex>(sql, SI_INDEX_KEY);
  return v && Array.isArray(v.dates) ? { dates: v.dates, probes: v.probes ?? {} } : emptyIndex();
}

// screener4 (owner 2026-12-20, Screener item 2): KEEP_REV 3 also keeps every other US listing in the Screener, from the
// same pages already read (no request beyond reading the kept dates once more), in kv "short-interest-wide:<date>",
// which no page loads whole: history/keep.server.ts copies it into short_interest_reports, which the Screener reads.
const KEEP_REV = 3;
export const siWideKey = (date: string) => `short-interest-wide:${date}`;
async function screenerSymbols(sql: Sql, keep: ReadonlySet<string>): Promise<Set<string>> {
  try {
    const rows = await sql<{ symbol: string }>`select symbol from screener_rows where kind in ('stock', 'adr', 'fund')`;
    return new Set(rows.map((r) => normSymbol(String(r.symbol))).filter((x) => !keep.has(x)));
  } catch {
    return new Set();
  }
}
const KEEP_REV_KEY = "short-interest-keep-rev";
let universeMemo: Promise<{ keep: Set<string>; names: Map<string, string> }> | null = null;
/** The site's stocks, spelled the way the stored rows are keyed (normSymbol). */
function siteStocks(): Promise<{ keep: Set<string>; names: Map<string, string> }> {
  // Both of the site's lists: stocks worth $1 billion or more, and the Under $10 page's list (worth $100 million or
  // more), so a cheap stock's card can show its short interest too.
  universeMemo ??= Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]).then(([{ universe }, { cheapUniverse }]) => {
    const names = new Map([...cheapUniverse.markets, ...universe.markets].map((m) => [normSymbol(m.s), m.n] as [string, string]));
    return { keep: new Set(names.keys()), names };
  });
  return universeMemo;
}

/** The pause, when one is running at `nowMs`. */
export function activePause(pause: SiPause | null, nowMs: number): SiPause | null {
  if (!pause) return null;
  return pause.until == null || Date.parse(pause.until) > nowMs ? pause : null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One collector step. Finds the newest published settlement date (or the next older one to fill the last six),
 * pages through it 5,000 rows a request, keeps the site's stocks, and returns a one-line note.
 */
export async function collectShortInterest(
  sql: Sql,
  now: Date = new Date(),
  fetchImpl: typeof fetch = fetch,
  /** For tests only: a shorter gap between requests and a shorter run budget. */
  opts: { gapMs?: number; budgetMs?: number } = {},
): Promise<string> {
  // The budget counts from the step's start, so loading the stock list and the index is inside it.
  const started = Date.now();
  const gapMs = opts.gapMs ?? GAP_MS;
  const budgetMs = opts.budgetMs ?? RUN_BUDGET_MS;
  const nowMs = now.getTime();
  const paused = activePause(await readKv<SiPause>(sql, SI_PAUSE_KEY), nowMs);
  if (paused) return `short interest: ${FINRA_SI_HOST} paused ${paused.until ? `until ${paused.until.slice(0, 16)}Z` : "until cleared by hand"} after ${paused.reason}`;
  const { keep } = await siteStocks();
  const wide = await screenerSymbols(sql, keep);
  const wideByDate = new Map<string, DateRows>();
  let index = await readIndex(sql);
  // The list of stocks kept grew (KEEP_REV 2 added the Under $10 list). Reports already read are read once more from
  // the start so the added stocks get their rows; a stock already stored keeps its first values and first-seen time.
  if ((await readKv<number>(sql, KEEP_REV_KEY)) !== KEEP_REV) {
    index = { ...index, dates: index.dates.map((d) => ({ ...d, complete: false, nextOffset: 0 })) };
    await writeKv(sql, SI_INDEX_KEY, index);
    await writeKv(sql, KEEP_REV_KEY, KEEP_REV);
  }
  const rowsByDate = new Map<string, DateRows>();
  const seenSec = Math.floor(nowMs / 1000);
  let requests = 0;
  let kept = 0;
  let failed = false;
  let wrongDate = false;
  const empties: string[] = [];
  const touched = new Set<string>();
  while (requests < MAX_REQUESTS_PER_RUN) {
    // A full gap between requests to the host, then the time left is measured after it, so the request's timeout
    // ends inside the budget.
    if (budgetMs - (Date.now() - started) < 3_000 + (requests > 0 ? gapMs : 0)) break;
    const date = nextDate(index, nowMs);
    if (!date) break;
    let meta = index.dates.find((d) => d.date === date);
    const offset = meta?.nextOffset ?? 0;
    if (requests > 0) await wait(gapMs);
    const left = budgetMs - (Date.now() - started);
    if (left < 3_000) break;
    requests++;
    let page;
    try {
      page = await fetchPage(date, offset, fetchImpl, Math.min(10_000, left - 1_000));
    } catch (error) {
      if (error instanceof FinraRefused) {
        const pause: SiPause = { status: error.status, at: now.toISOString(), reason: error.message, until: error.status === 429 ? new Date(nowMs + SLOW_DOWN_PAUSE_MS).toISOString() : null };
        await writeKv(sql, SI_PAUSE_KEY, pause);
        await writeKv(sql, SI_INDEX_KEY, index);
        return `short interest stopped: ${error.message}; paused ${pause.until ? `until ${pause.until.slice(0, 16)}Z` : "until cleared by hand"}`;
      }
      throw error;
    }
    if (!page) {
      // A timeout or a server error: try again next run.
      failed = true;
      break;
    }
    // Every row must be for the date asked. If FINRA ignored the date filter, nothing is stored and the run stops,
    // so rows from another date (or the whole 4-million-row history) are never paged through under the wrong date.
    if (page.records.some((r) => r.settlementDate !== date)) {
      wrongDate = true;
      break;
    }
    if (!meta && page.count === 0) {
      index = { ...index, probes: { ...index.probes, [date]: { at: now.toISOString(), final: emptyIsFinal(date, nowMs) } } };
      empties.push(date);
      continue;
    }
    if (!meta) {
      meta = { date, firstSeen: now.toISOString(), lastRead: now.toISOString(), total: page.total, nextOffset: 0, complete: false, kept: 0, backfilled: index.dates.some((d) => d.date > date) };
      const { [date]: _found, ...probes } = index.probes;
      index = { dates: [...index.dates, meta], probes };
    }
    let rows = rowsByDate.get(date);
    if (!rows) {
      rows = (await readKv<DateRows>(sql, siDateKey(date))) ?? {};
      rowsByDate.set(date, rows);
    }
    kept += mergePage(rows, page.records, keep, seenSec);
    if (wide.size) {
      let w = wideByDate.get(date);
      if (!w) {
        w = (await readKv<DateRows>(sql, siWideKey(date))) ?? {};
        wideByDate.set(date, w);
      }
      if (mergePage(w, page.records, wide, seenSec)) await writeKv(sql, siWideKey(date), w);
    }
    const nextOffset = offset + page.count;
    const total = page.total ?? meta.total;
    const updated: DateMeta = { ...meta, lastRead: now.toISOString(), total, nextOffset, kept: Object.keys(rows).length, complete: page.count < PAGE_SIZE || (total != null && nextOffset >= total) };
    index = { ...index, dates: index.dates.map((d) => (d.date === date ? updated : d)) };
    await writeKv(sql, siDateKey(date), rows);
    touched.add(date);
    const trimmed = trimIndex(index, nowMs);
    index = trimmed.index;
    for (const d of trimmed.dropped) await sql`delete from kv where key = any(${[siDateKey(d), siWideKey(d)]}::text[])`;
    await writeKv(sql, SI_INDEX_KEY, index);
  }
  if (empties.length) await writeKv(sql, SI_INDEX_KEY, index);
  const status = index.dates
    .filter((d) => touched.has(d.date))
    .map((d) => `${d.date} ${d.complete ? "done" : `${d.nextOffset}${d.total != null ? ` of ${d.total}` : ""} rows read`}`)
    .join(", ");
  const parts = [`short interest: ${requests} request${requests === 1 ? "" : "s"}`];
  if (status) parts.push(`${status}, ${kept} stocks added`);
  if (empties.length) parts.push(`not out yet or none: ${empties.join(", ")}`);
  if (failed) parts.push("one read failed, tried again next run");
  if (wrongDate) parts.push("an answer held rows for another date, so nothing from it was kept; tried again next run");
  if (!requests) parts.push(`nothing due, ${index.dates.length} dates stored`);
  return parts.join("; ");
}

// ------------------------------------------------------------------ loaders

/** SEC forms only a foreign private issuer files. */
export const FOREIGN_FORMS = ["6-K", "6-K/A", "20-F", "20-F/A", "40-F", "40-F/A"];

/**
 * dataaudit6 G4 (M21): which of these symbols belong to a company that filed as a foreign issuer in the last two
 * years (sec_filings, joined through the site's own security ids). An empty set when the stores cannot be read: the
 * rows then carry no mark, and the section's own line still says what FINRA counts.
 */
export async function foreignFilers(sql: Sql, symbols: readonly string[]): Promise<Set<string>> {
  const want = [...new Set(symbols.map(normSymbol))].filter(Boolean);
  if (!want.length) return new Set();
  try {
    const rows = await sql<{ s: string }>`
      select distinct upper(i.value) as s from security_ids i
      join securities sc on sc.security_id = i.security_id
      join sec_filings f on f.cik = sc.cik
      where i.scheme = 'yahoo' and i.valid_to is null and upper(i.value) = any(${want}::text[])
        and f.form = any(${FOREIGN_FORMS}::text[]) and f.filed > now() - interval '730 days'`;
    return new Set(rows.map((r) => normSymbol(r.s)));
  } catch {
    return new Set();
  }
}

/** The newest fully read date and the stored date just before it. */
function shownDates(index: SiIndex): { shown: DateMeta | null; prior: DateMeta | null } {
  const done = index.dates.filter((d) => d.complete).sort((a, b) => (a.date < b.date ? 1 : -1));
  return { shown: done[0] ?? null, prior: done[1] ?? null };
}

export type ShortInterestLoad = {
  board: SiBoard | null;
  /** A newer date being read right now, when there is one. */
  reading: { date: string; read: number; total: number | null } | null;
  dates: Array<{ date: string; firstSeen: string; complete: boolean; kept: number; backfilled: boolean }>;
  pause: SiPause | null;
};

export async function loadShortInterest(now: Date = new Date()): Promise<ShortInterestLoad> {
  const sql = await (await import("@/lib/db")).getSql();
  const index = await readIndex(sql);
  const { shown, prior } = shownDates(index);
  let board: SiBoard | null = null;
  if (shown) {
    const { names } = await siteStocks();
    const rows = (await readKv<DateRows>(sql, siDateKey(shown.date))) ?? {};
    const priorRows = prior ? await readKv<DateRows>(sql, siDateKey(prior.date)) : null;
    board = buildBoard(shown, rows, prior && priorRows ? { date: prior.date, rows: priorRows } : null, names);
    board = markForeign(board, await foreignFilers(sql, [...board.highest, ...board.rises].map((r) => r.symbol)));
  }
  const open = index.dates.find((d) => !d.complete && (!shown || d.date > shown.date));
  return {
    board,
    reading: open ? { date: open.date, read: open.nextOffset, total: open.total } : null,
    dates: [...index.dates].sort((a, b) => (a.date < b.date ? 1 : -1)).map((d) => ({ date: d.date, firstSeen: d.firstSeen, complete: d.complete, kept: d.kept, backfilled: d.backfilled })),
    pause: activePause(await readKv<SiPause>(sql, SI_PAUSE_KEY), now.getTime()),
  };
}

/** Each asked symbol's reading on the newest fully read date; symbols with none are left out. */
export async function readingsFor(symbols: readonly string[]): Promise<Map<string, Reading>> {
  const out = new Map<string, Reading>();
  const want = [...new Set(symbols.map(normSymbol))].filter(Boolean);
  if (!want.length) return out;
  const sql = await (await import("@/lib/db")).getSql();
  const { shown, prior } = shownDates(await readIndex(sql));
  if (!shown) return out;
  const { names } = await siteStocks();
  const rows = (await readKv<DateRows>(sql, siDateKey(shown.date))) ?? {};
  const priorRows = prior ? ((await readKv<DateRows>(sql, siDateKey(prior.date))) ?? {}) : {};
  for (const s of want) {
    const row = rows[s];
    if (row) out.set(s, reading(s, shown.date, row, priorRows[s] ?? null, prior?.date ?? null, names.get(s) ?? null));
  }
  return out;
}

/** symbol (as asked) -> one plain-words paragraph, for a card beside the stock. */
export async function notesFor(symbols: readonly string[]): Promise<Record<string, string>> {
  return notesFrom(await readingsFor(symbols), symbols);
}

/**
 * The newest fully read settlement date's stored rows (every site stock), its metadata and the names, for the squeeze
 * watch's days-to-cover rank (src/lib/squeeze.server.ts). Reads the store only; null when no date is complete.
 */
export async function newestStoredRows(sql: Sql, opts: { prior?: boolean; seenBy?: number | null } = {}): Promise<{ meta: DateMeta; rows: DateRows; names: Map<string, string>; prior?: { date: string; rows: DateRows } | null } | null> {
  // sig3 (register 2026-12-23-sig3-squeeze-si-known-by-close): with seenBy, only reports this site had first seen by then.
  const { shown, prior } = opts.seenBy == null ? shownDates(await readIndex(sql)) : siDatesKnownBy((await readIndex(sql)).dates, opts.seenBy);
  if (!shown) return null;
  const rows = (await readKv<DateRows>(sql, siDateKey(shown.date))) ?? {};
  const { names } = await siteStocks();
  // The report before (squeeze-v2's days-to-cover change): only when asked, so v1's callers read one key as before.
  if (!opts.prior) return { meta: shown, rows, names };
  const priorRows = prior ? await readKv<DateRows>(sql, siDateKey(prior.date)) : null;
  return { meta: shown, rows, names, prior: prior && priorRows ? { date: prior.date, rows: priorRows } : null };
}
