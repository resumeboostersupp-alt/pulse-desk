// The symbol master's collector steps and readers (pure parts in src/lib/symbol-master.ts).
//
// LISTINGS (step "listings"). Once a day, two GETs on www.nasdaqtrader.com (nasdaqlisted.txt, otherlisted.txt), the
// host the trading-halts reader already reads. It shares that reader's refusal record: when kv "halts-state" holds
// `paused`, this step does not ask either; a 403, 418, 429, 451, a redirect or a web page in place of the file writes
// `paused` there (the same shape halts.server.ts writes) and nothing else is tried: no retry, no other host or client.
// The whole list is kept in kv "feed:listed-directory" (about 13,000 short rows, one row overwritten daily). Until
// the first read is stored, src/lib/listed-directory-data.ts (the same parser's output, built 2026-12-06) is used.
//
// WIDER SCAN (step "scan wide"). After the close, once the main $1B+ scan has stored the session, every other listed
// common stock and ADR is measured with the same screen rules from Yahoo's spark feed (the host and request shape the
// main scan uses), WIDE_SLICE symbols a run, never starting a round that would pass the step's deadline. One kv row,
// "screen-wide", holds the session's counts and the flagged rows at $1 or more; it is overwritten by the next
// session's pass (bounded: at most WIDE_FLAG_CAP rows). A refusal from Yahoo stops the pass for that New York day.
// Browsing only: no table, list, score or grade reads it.
//
// IMPORTS. The database type is a type-only import and the pure part is imported by its relative ".ts" path, so the
// tests can run this file under plain Node with a fake sql and fetch.
import type { Sql } from "@/lib/db";
import {
  buildDirectory,
  MIN_DIRECTORY_ROWS,
  mergeWide,
  nextSlice,
  readInRounds,
  runsForPass,
  storedDirectory,
  SYMBOL_FILES,
  SYMBOL_HOST,
  symbolAnswer,
  wideScanCandidates,
  wideStateFor,
  wideSummary,
  type Directory,
  type WideScanState,
  type WideScanSummary,
  wideScanPauseDay,
} from "./symbol-master.ts";

export const DIRECTORY_KEY = "feed:listed-directory";
export const WIDE_KEY = "screen-wide";
const HALTS_STATE_KEY = "halts-state";
const UA = "PulseDesk/1.0";
const FILE_TIMEOUT_MS = 20_000;
/** A stored list younger than this is not read again. */
const LISTINGS_EVERY_MS = 20 * 3600_000;
const YAHOO_HOST = "query1.finance.yahoo.com";

type Fetcher = typeof fetch;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

const refusalWhy = (status: number) => (status === 429 ? "answered 429 (too many requests)" : status >= 300 && status < 400 ? `answered ${status} (a redirect)` : status === 200 ? "answered a web page instead of the file" : `answered ${status}`);

/** One symbol file. Returns the text, or a refusal or failure in words. */
async function readFile(url: string, fetcher: Fetcher): Promise<{ text: string } | { refused: number } | { failed: string }> {
  let res: Response;
  try {
    res = await fetcher(url, { headers: { "User-Agent": UA, Accept: "text/plain" }, redirect: "manual", signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
  } catch (error) {
    return { failed: `no answer (${error instanceof Error ? error.name : "error"})` };
  }
  const type = res.headers.get("content-type") ?? "";
  const head = symbolAnswer(res.status, type, "");
  if (head === "refused" || res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return head === "refused" ? { refused: res.status } : { failed: `answered ${res.status}` };
  }
  const text = await res.text();
  const verdict = symbolAnswer(res.status, type, text);
  if (verdict === "refused") return { refused: res.status };
  if (verdict === "failed") return { failed: "the answer was not the symbol file" };
  return { text };
}

/** The collector step: the day's symbol files into kv. One line for the run log. */
export async function collectListings(sql: Sql, now: Date = new Date(), fetcher: Fetcher = fetch): Promise<string> {
  const halts = await readKv<{ paused?: { at: string; why: string } }>(sql, HALTS_STATE_KEY);
  if (halts?.value?.paused) return `listings: ${SYMBOL_HOST} paused since ${String(halts.value.paused.at).slice(0, 16)} (${halts.value.paused.why}); not asked`;
  const kept = await readKv<unknown>(sql, DIRECTORY_KEY);
  if (kept && now.getTime() - Date.parse(kept.at) < LISTINGS_EVERY_MS && storedDirectory(kept.value)) return "listings up to date";
  const files: string[] = [];
  for (const url of [SYMBOL_FILES.nasdaq, SYMBOL_FILES.other]) {
    const got = await readFile(url, fetcher);
    if ("refused" in got) {
      const why = refusalWhy(got.refused);
      const patch = { paused: { status: got.refused, at: now.toISOString(), why }, lastNote: `refused (symbol files): the host ${why}` };
      await sql`insert into kv (key, value, at) values (${HALTS_STATE_KEY}, ${JSON.stringify(patch)}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`;
      return `listings: ${SYMBOL_HOST} ${why}; paused for the halts reader too, nothing else tried`;
    }
    if ("failed" in got) return `listings failed: ${url.split("/").pop()} ${got.failed}; the kept list stays`;
    files.push(got.text);
  }
  const dir = buildDirectory(files[0], files[1], now.toISOString());
  if (dir.total < MIN_DIRECTORY_ROWS) return `listings failed: only ${dir.total} rows, the files look cut off; the kept list stays`;
  // Feeds round 4: the flags (when-issued, Nasdaq's financial status) from the same two texts, and the day's changes
  // against the list stored before (listing-history.ts; table listing_events, migration 0074). No extra request.
  const { listingFlags, diffListings, diffNote } = await import("./listing-history.ts");
  const fl = listingFlags(files[0], files[1]);
  dir.flags = fl.flags;
  dir.testIssues = fl.testIssues;
  let changes = "";
  const before = kept ? storedDirectory(kept.value) : null;
  if (before) {
    const d = diffListings(before.rows, dir.rows);
    changes = `; ${diffNote(d)}`;
    if (d.events.length) {
      try {
        const day = now.toISOString().slice(0, 10);
        await sql`insert into listing_events (day, symbol, event, detail)
          select ${day}::date, x.symbol, x.event, x.detail from jsonb_to_recordset(${JSON.stringify(d.events)}::jsonb) as x(symbol text, event text, detail jsonb)
          on conflict (day, symbol, event) do nothing`;
      } catch (error) {
        // buys8: replacing the list now would lose these changes for good (a delisting is seen once), so the old one stays.
        return `listings failed: the day's changes could not be stored (${error instanceof Error ? error.message.slice(0, 80) : "error"}); the kept list stays`;
      }
    }
    if (d.tooMany) {
      // buys8: a day not recorded as changes still keeps the names that went, so a real delisting among them is not lost.
      const now$ = new Set(dir.rows.map((r) => r[0]));
      const { keepSnapshot } = await import("./snapshots.server.ts");
      await keepSnapshot(sql, "listing-gap", now.toISOString().slice(0, 10), { gone: before.rows.filter((r) => !now$.has(r[0])) }).catch(() => undefined);
    }
  }
  await writeKv(sql, DIRECTORY_KEY, dir);
  directoryMemo = { at: Date.now(), dir };
  const k = dir.byKind;
  return `listings stored ${dir.total} (${k.s ?? 0} stocks, ${k.a ?? 0} ADRs, ${k.f ?? 0} funds, ${k.p ?? 0} preferred, ${k.w ?? 0} warrants, ${k.u ?? 0} units, ${k.r ?? 0} rights, ${k.n ?? 0} notes; ${fl.whenIssued} when-issued, ${fl.deficient + fl.delinquent + fl.bankrupt} with a Nasdaq status flag, ${fl.testIssues} test issues left out)${changes}`;
}

let directoryMemo: { at: number; dir: Directory } | null = null;
const DIRECTORY_MEMO_MS = 10 * 60_000;

export type DirectorySource = Directory & { source: "daily read" | "built-in copy" };

/** Every listing: the stored daily read when there is one, else the built-in copy. Kept in memory for 10 minutes. */
export async function readDirectory(sqlIn?: Sql): Promise<DirectorySource> {
  // Only a stored daily read is kept in memory; the built-in copy is a module already loaded.
  if (directoryMemo && Date.now() - directoryMemo.at < DIRECTORY_MEMO_MS) return { ...directoryMemo.dir, source: "daily read" };
  try {
    const sql = sqlIn ?? (await (await import("@/lib/db")).getSql());
    const kept = await readKv<unknown>(sql, DIRECTORY_KEY);
    const dir = kept ? storedDirectory(kept.value) : null;
    if (dir) {
      directoryMemo = { at: Date.now(), dir };
      return { ...dir, source: "daily read" };
    }
  } catch {
    /* no database: the built-in copy */
  }
  const { listedDirectory } = await import("./listed-directory-data.ts");
  return { ...listedDirectory, source: "built-in copy" };
}

// ------------------------------------------------------------------ the wider scan

type Bars = { closes: number[]; days: string[] };
const REFUSED = new Set([403, 418, 429, 451]);
class YahooRefused extends Error {
  status: number;
  constructor(status: number) {
    super(`${YAHOO_HOST} answered ${status}`);
    this.status = status;
  }
}

/** Daily closes (6 months) for up to 20 symbols from Yahoo's spark feed. Throws YahooRefused on a refusal. */
export async function sparkCloses(symbols: string[], fetcher: Fetcher = fetch, onAnswer?: (json: unknown) => void): Promise<Map<string, Bars>> {
  const out = new Map<string, Bars>();
  const url = `https://${YAHOO_HOST}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=6mo&interval=1d`;
  const res = await fetcher(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(15_000) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new YahooRefused(res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return out;
  }
  const data = (await res.json()) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
  onAnswer?.(data);
  for (const row of data?.spark?.result ?? []) {
    const stamps = row.response?.[0]?.timestamp ?? [];
    const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
    const closes: number[] = [];
    const days: string[] = [];
    raw.forEach((c, k) => {
      if (c != null && Number.isFinite(c) && c > 0 && stamps[k]) {
        closes.push(c);
        days.push(new Date(stamps[k] * 1000).toISOString().slice(0, 10));
      }
    });
    if (row.symbol && closes.length > 63) out.set(row.symbol.toUpperCase(), { closes, days });
  }
  return out;
}

type WideStored = WideScanState & { pausedDay?: string; pausedWhy?: string };

export type WideDeps = {
  /** The session the main scan judges by (collector-rules sessionDay). */
  day: string;
  /** The market is open (no pass then: bars are not closes). */
  open: boolean;
  /** After the close plus the settle minutes. */
  afterClose: boolean;
  /** The main scan has stored this session for most of its list. */
  mainDone: boolean;
  /** Symbols in the main $1B+ scan, in Yahoo's form. */
  mainSymbols: ReadonlySet<string>;
  /** Symbols to read before the rest of the pass (the site's $100M list, for the day's listing). */
  first?: ReadonlySet<string>;
  fetcher?: Fetcher;
  now?: () => number;
};

/** The collector step: the next slice of the wider scan. One line for the run log. */
export async function collectWideScan(sql: Sql, until: number, deps: WideDeps): Promise<string> {
  if (deps.open) return "scan wide not run: the market is open";
  if (!deps.afterClose) return "scan wide waits for the close";
  if (!deps.mainDone) return "scan wide waits for the main scan";
  const clock = deps.now ?? Date.now;
  const at = new Date(clock()).toISOString();
  // e2e1: New York's date, as the name says (symbol-master.ts wideScanPauseDay); it was the UTC date.
  const nyDay = wideScanPauseDay(Date.parse(at));
  const kept = await readKv<WideStored>(sql, WIDE_KEY);
  if (kept?.value?.pausedDay === nyDay) return `scan wide paused today: ${kept.value.pausedWhy ?? "Yahoo refused"}`;
  // A finished pass for this session needs no list read.
  if (kept?.value?.day === deps.day && kept.value.done) return `scan wide done for ${deps.day}: ${kept.value.measured} of ${kept.value.total} measured`;
  const dir = await readDirectory(sql);
  const candidates = wideScanCandidates(dir.rows, deps.mainSymbols, deps.first);
  // A pause from an earlier day is not carried forward.
  const { pausedDay: _day, pausedWhy: _why, ...earlier } = kept?.value ?? ({} as WideStored);
  void _day;
  void _why;
  const state = wideStateFor(kept?.value ? earlier : null, deps.day, candidates.length, at);
  if (state.done) return `scan wide done for ${state.day}: ${state.measured} of ${state.total} measured`;
  const slice = nextSlice(state, candidates);
  let refused: YahooRefused | null = null;
  // The same answers feed the day's listing (day-listing.server.ts, kv "day-quotes"): no extra request.
  const { collectQuotes, noteDayQuotes } = await import("./day-listing.server.ts");
  const quotes = new Map<string, import("./day-listing.ts").DayQuote>();
  const read = async (batch: string[]) => {
    if (refused) return new Map<string, Bars>();
    try {
      return await sparkCloses(batch, deps.fetcher ?? fetch, (json) => collectQuotes(quotes, json, deps.day));
    } catch (e) {
      if (e instanceof YahooRefused) refused = e;
      throw e;
    }
  };
  const { asked, got } = await readInRounds(slice, until, read, clock);
  await noteDayQuotes(sql, deps.day, quotes, at).catch(() => undefined);
  if (refused) {
    const stopped: WideStored = { ...state, pausedDay: nyDay, pausedWhy: `${YAHOO_HOST} answered ${(refused as YahooRefused).status}`, updatedAt: at };
    await writeKv(sql, WIDE_KEY, stopped);
    return `scan wide paused: ${YAHOO_HOST} answered ${(refused as YahooRefused).status}; not asked again today`;
  }
  if (!asked) return `scan wide skipped: out of time before the first round (${state.cursor} of ${candidates.length} done)`;
  // pipeline10: measured from the closes with the sessions the answer left out filled from the site's stores (the figures
  // read 65 sessions back).
  const { fillDropped, droppedNote } = await import("./pipeline10/dropped.server.ts");
  const whole = await fillDropped(got, { sql, sessions: 70 });
  const next = mergeWide(state, slice.slice(0, asked), whole.series, at, candidates.length);
  await writeKv(sql, WIDE_KEY, next);
  const left = Math.max(0, candidates.length - next.cursor);
  return `scan wide ${next.cursor} of ${candidates.length} for ${next.day} (${next.measured} measured, ${next.flagged.length} flagged at $1+)${left ? `, about ${runsForPass(left)} more runs` : ", pass done"}${droppedNote(whole.count)}`;
}

/** The wider scan's newest state, for the Stocks and Screener tabs. Null when nothing is stored or there is no database. */
export async function readWideScan(sqlIn?: Sql): Promise<WideScanSummary | null> {
  try {
    const sql = sqlIn ?? (await (await import("@/lib/db")).getSql());
    const kept = await readKv<WideStored>(sql, WIDE_KEY);
    return kept?.value?.day ? wideSummary(kept.value) : null;
  } catch {
    return null;
  }
}
