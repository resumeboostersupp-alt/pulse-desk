// Options activity: the collector, the grader and the loader (pure parts in src/lib/options-activity.ts).
//
// STORAGE, decided by size. OCC's daily file covers about 4,460 underlyings (2026-12-01). One estimates row per
// stock per day would be about 1.1 million rows a year for a display table; instead each day is ONE row:
//   kind "options-day", subject "occ", slot = the session day, quoted = underlyings that day,
//   detail = { day, v: { SYMBOL: [call contracts, put contracts] }, rows, adjustedRows, fetchedAt }
// about 67 KB of JSON a day on 2026-12-01 (about 17 MB a year), never edited. It is marked graded when written so no grader
// picks it up. The page's computed board (today's records against each stock's prior 20 stored days) is cached in
// kv under "options-board" so a page load reads one small value.
//
// THE FORWARD TEST (draft register 2026-12-02-options-unusual-forward) writes nothing while REGISTERED_ON in
// src/lib/options-activity.ts is null. Once set, for each session written inside the window (after the close,
// before the next open) it writes:
//   kind "opt-call" / "opt-put"   one row per flagged stock-day, subject = symbol, slot = day;
//   kind "opt-base"               one row per day, subject "all", detail.members = every named optionable stock that day.
// Outcomes (5-session returns from Yahoo's spark closes) are added later by gradeOptions; rows are never edited
// otherwise. (kind, subject, slot) is unique and every insert does nothing on a conflict, so a repeat run is harmless.
//
// HOSTS and refusals. marketdata.theocc.com (one request a run at most, each day tried at most every 30 minutes),
// cdn.cboe.com (redirects to cdn-api.cboe.com; at most CBOE_PER_PASS symbols a pass, each at most once an hour,
// market hours only), query1.finance.yahoo.com (grading only). A 403, a 429 or a web page from any of them is
// written to kv under "options-refusals" and that host is NEVER asked again by this file until someone clears the
// key by hand. No retry, no other client.
//
// NOTE: the Cboe chain's shape is UNVERIFIED (this was written on a machine Cboe refuses). parseCboeChain returns
// null on any other shape, and probeCboeShape returns the key names from one read so the owner can check it.
import { getSql, type Sql } from "@/lib/db";
import { isMarketOpen } from "@/lib/nyse-calendar";
import {
  oddNote,
  BASE_KIND,
  boardFor,
  cboeChainUrl,
  chainShape,
  DAY_KIND,
  dueAtFor,
  FLAG_KINDS,
  flagsFor,
  armTally,
  forwardReturn,
  occVolumeUrl,
  nextWeekday,
  OPTIONS_RULE,
  parseCboeChain,
  parseOccVolume,
  previousWeekday,
  recentWeekdays,
  REGISTERED_ON,
  replyKind,
  summariseChain,
  testWritable,
  type Arm,
  type ArmTally,
  type ChainSummary,
  type GradedFlag,
  type Missing,
  type OccDay,
  type Series,
  type StockDay,
} from "@/lib/options-activity";

import { ALPACA_HOST, AlpacaRefused, alpacaKeys, fetchChain, type AlpacaKeys } from "@/lib/outside/alpaca";
import { occQuality } from "@/lib/options-flow";

const UA = "PulseDesk/1.0";
const OCC_HOST = "marketdata.theocc.com";
const CBOE_HOST = "cdn.cboe.com";
const YAHOO_HOST = "query1.finance.yahoo.com";
const REFUSALS_KEY = "options-refusals";
const TRY_KEY = "options-occ-try";
const BOARD_KEY = "options-board";
const CHAINS_KEY = "options-chains";
const GRADE_KEY = "options-grade-stage";
/** symbol -> last Cboe attempt (read or not), so a symbol whose answer does not parse is still asked at most hourly. */
const CHAIN_TRY_KEY = "options-chain-tries";
/** Last owner probe of Cboe: the public probe function reads Cboe at most once per PROBE_EVERY_MS. */
const PROBE_KEY = "options-cboe-probe";
const PROBE_EVERY_MS = 10 * 60_000;
/** A due base day still missing most later closes is graded anyway (missing counted) this long after its due time. */
const GRADE_GIVE_UP_MS = 7 * 86400_000;
const GRADE_WAIT_KEY = "options-grade-wait";
const GRADE_WAIT_MS = 6 * 3600_000;
const OCC_RETRY_MS = 30 * 60_000;
const CBOE_EVERY_MS = 3600_000;
export const CBOE_PER_PASS = 6;
const GRADE_SYMBOLS_PER_RUN = 400;
/** Board stocks with the most option trading, read from Cboe each hour in market time. A fixed short list. */
export const CBOE_BOARD = ["SPY", "QQQ", "IWM", "AAPL", "NVDA", "TSLA", "AMZN", "MSFT", "META", "AMD"];

export class Refused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

type Refusals = Record<string, { status: number; at: string }>;

export async function refusals(sql: Sql): Promise<Refusals> {
  const v = (await readKv<Refusals>(sql, REFUSALS_KEY))?.value;
  return v && typeof v === "object" ? v : {};
}

export async function noteRefusal(sql: Sql, host: string, status: number): Promise<void> {
  const before = await refusals(sql);
  if (before[host]) return;
  await writeKv(sql, REFUSALS_KEY, { ...before, [host]: { status, at: new Date().toISOString() } });
}

/** One GET. A refusal (see replyKind: 403, 418, 429, 451, or a challenge page) throws Refused; a server error or any other failure returns null, to be tried again later. */
async function fetchText(url: string, host: string, accept: string, ms: number): Promise<{ status: number; text: string } | null> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(ms), redirect: "follow" });
  const type = res.headers.get("content-type") ?? "";
  const kind = replyKind(res.status, type);
  if (kind === "refused") {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  if (kind === "failed") {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const text = await res.text();
  // A challenge page served without an HTML content type.
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Refused(host, res.status);
  return { status: res.status, text };
}

const isWeekday = (now: Date) => ![0, 6].includes(now.getUTCDay());
/** The regular US session on New York time (9:30 to 16:00, 13:00 on a half day), with exchange holidays, so chain reads are not spent on closed markets. */
const marketHours = (now: Date) => isMarketOpen(now.getTime());

// ------------------------------------------------------------------ names

type Named = Map<string, string>;
let namesMemo: Promise<Named> | null = null;
/** Named US common stocks (the cheap list holds every US common stock worth $100 million or more, at any price). */
function stockNames(): Promise<Named> {
  namesMemo ??= import("@/lib/cheap-universe-data").then(({ cheapUniverse }) => new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), m.n] as [string, string])));
  return namesMemo;
}

// ------------------------------------------------------------------ stored days

type DayDetail = { day: string; v: OccDay["volumes"]; rows: number; adjustedRows: number; fetchedAt: string; partial?: string };

async function storedDays(sql: Sql, upTo: string, limit: number): Promise<DayDetail[]> {
  const rows = await sql<{ detail: unknown }>`select detail from estimates where kind = ${DAY_KIND} and subject = 'occ' and slot <= ${upTo} order by slot desc limit ${limit}`;
  return rows.map((r) => asJson<DayDetail>(r.detail)).reverse();
}

export type BoardRow = StockDay & { name: string | null; stock: boolean };
export type BoardCache = { day: string; fetchedAt: string; underlyings: number; priorDays: number; unusual: BoardRow[]; active: BoardRow[] };

async function buildBoard(sql: Sql, day: string): Promise<BoardCache | null> {
  const days = await storedDays(sql, day, OPTIONS_RULE.priorSessions + 1);
  const today = days[days.length - 1];
  if (!today || today.day !== day) return null;
  const board = boardFor(today.v, days.slice(0, -1).map((d) => d.v));
  const names = await stockNames();
  const withName = (r: StockDay): BoardRow => ({ ...r, name: names.get(r.symbol) ?? null, stock: names.has(r.symbol) });
  return {
    day,
    fetchedAt: today.fetchedAt,
    underlyings: board.length,
    priorDays: days.length - 1,
    unusual: board.filter((r) => r.unusual).slice(0, 200).map(withName),
    active: board.slice(0, 100).map(withName),
  };
}

// ------------------------------------------------------------------ the collector

/** Reads OCC once a run when a recent session is missing; writes the test's rows when registered; reads a few Cboe chains in market hours. */
export async function collectOptions(sql: Sql, now: Date = new Date()): Promise<string> {
  const notes: string[] = [];
  const refused = await refusals(sql);
  if (refused[OCC_HOST]) notes.push(`options: ${OCC_HOST} refused on ${refused[OCC_HOST].at.slice(0, 10)}, not asked again`);
  else notes.push(await collectOcc(sql, now));
  // Chains come from Alpaca when its two keys are set (see outside/alpaca.ts); otherwise from Cboe, unless it refused.
  const keys = alpacaKeys();
  if (keys) {
    // Outside market hours only the very first read is made, so a new connection shows it works without waiting for the open.
    const any = Object.values((await readKv<Chains>(sql, CHAINS_KEY))?.value ?? {}).some((c) => c.source === "alpaca");
    if (marketHours(now) || !any) notes.push(await collectAlpaca(sql, now, keys));
  } else if (refused[CBOE_HOST]) notes.push(`options: ${CBOE_HOST} refused on ${refused[CBOE_HOST].at.slice(0, 10)}, not asked again`);
  else if (marketHours(now)) notes.push(await collectCboe(sql, now));
  return notes.join("; ");
}

/**
 * The owner's one retry after an OCC refusal: lifts only OCC's entry in "options-refusals" (the lifted record is kept
 * in "options-refusals-lifted"), then makes one OCC read exactly as the collector would. A new refusal is recorded
 * again and stops reads as before. Reached only through the secret-guarded /api/collect?only=occ-retry.
 */
export async function retryOccOnce(sql: Sql, now: Date = new Date()): Promise<{ lifted: { status: number; at: string } | null; result: string }> {
  const before = await refusals(sql);
  const lifted = before[OCC_HOST] ?? null;
  if (lifted) {
    const { [OCC_HOST]: _gone, ...rest } = before;
    const history = (await readKv<Array<{ host: string; status: number; at: string; liftedAt: string }>>(sql, "options-refusals-lifted"))?.value ?? [];
    await writeKv(sql, "options-refusals-lifted", [...history, { host: OCC_HOST, ...lifted, liftedAt: now.toISOString() }].slice(-20));
    await writeKv(sql, REFUSALS_KEY, rest);
  }
  return { lifted, result: await collectOcc(sql, now) };
}

async function collectOcc(sql: Sql, now: Date): Promise<string> {
  const iso = now.toISOString().slice(0, 10);
  // The newest session that has closed, and the two before it.
  const newest = now.getUTCHours() >= 21 && isWeekday(now) ? iso : previousWeekday(iso);
  const candidates = recentWeekdays(newest, 3);
  const have = await sql<{ slot: string }>`select slot from estimates where kind = ${DAY_KIND} and subject = 'occ' and slot = any(${candidates}::text[])`;
  const stored = new Set(have.map((r) => r.slot));
  const tries = (await readKv<Record<string, string>>(sql, TRY_KEY))?.value ?? {};
  const day = candidates.find((d) => !stored.has(d) && !(tries[d] && now.getTime() - Date.parse(tries[d]) < OCC_RETRY_MS));
  if (!day) return stored.has(newest) ? `options: OCC stored for ${newest}` : "options: OCC waits to try again";
  await writeKv(sql, TRY_KEY, Object.fromEntries([...Object.entries(tries).filter(([d]) => candidates.includes(d)), [day, now.toISOString()]]));
  let parsed: OccDay | null = null;
  try {
    const got = await fetchText(occVolumeUrl(day), OCC_HOST, "text/csv,text/plain", 60_000);
    // A holiday or a file not yet published comes back empty or as the header alone: try later.
    parsed = got ? parseOccVolume(got.text, day) : null;
  } catch (error) {
    if (error instanceof Refused) {
      await noteRefusal(sql, error.host, error.status);
      return `options stopped: ${error.message}`;
    }
    return `options: OCC read failed for ${day}`;
  }
  if (!parsed) return `options: no OCC file for ${day} yet`;
  // File-complete check (2026-12-06): fewer than 4,000 underlyings, or rows under 70% of the 20-session median, is
  // taken as a file still being written. It is not stored, and tried again in 30 minutes, until noon UTC on the next
  // weekday; after that it is stored as it is, marked partial, so a genuinely quiet day is not lost.
  const priorRows = await sql<{ rows: number | null }>`select (detail->>'rows')::int as rows from estimates where kind = ${DAY_KIND} and subject = 'occ' and slot < ${day} order by slot desc limit 20`;
  const quality = occQuality({ day, rows: parsed.rows, underlyings: Object.keys(parsed.volumes).length }, priorRows.map((r) => Number(r.rows)).filter((x) => x > 0).reverse());
  if (quality.status !== "complete" && now.getTime() < Date.parse(`${nextWeekday(day)}T12:00:00Z`)) return `options: OCC file for ${day} looks partial (${quality.why}), tried again in 30 minutes`;
  const detail: DayDetail = { day, v: parsed.volumes, rows: parsed.rows, adjustedRows: parsed.adjustedRows, fetchedAt: now.toISOString(), ...(quality.why ? { partial: quality.why } : {}) };
  const inserted = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values (${DAY_KIND}, ${"occ"}, ${day}, ${`${day}T21:00:00.000Z`}::timestamptz, ${Object.keys(parsed.volumes).length}::float8, ${JSON.stringify(detail)}::jsonb, now()) on conflict (kind, subject, slot) do nothing returning id`;
  const board = await buildBoard(sql, day);
  const latest = await sql<{ slot: string }>`select max(slot) as slot from estimates where kind = ${DAY_KIND} and subject = 'occ'`;
  if (board && latest[0]?.slot === day) await writeKv(sql, BOARD_KEY, board);
  let test = "";
  if (inserted.length && board && testWritable(day, now)) test = `, ${await writeTest(sql, day)}`;
  return `options: OCC stored ${day}, ${Object.keys(parsed.volumes).length} underlyings, ${board?.unusual.length ?? 0} unusual${test}`;
}

type FlagDetail = { day: string; calls: number; puts: number; total: number; callShare: number; usual: number | null; multiple: number | null; sessions: number; name: string; earnings: boolean | null };
type BaseDetail = { day: string; members: string[]; counted: Record<Arm, number> };

/** The test's rows for one session. Only reached when REGISTERED_ON is set and the write is inside the window. */
async function writeTest(sql: Sql, day: string): Promise<string> {
  if (REGISTERED_ON == null) return "test not registered";
  const days = await storedDays(sql, day, OPTIONS_RULE.priorSessions + 1);
  const today = days[days.length - 1];
  if (!today || today.day !== day) return "test: day missing";
  const board = boardFor(today.v, days.slice(0, -1).map((d) => d.v));
  const names = await stockNames();
  const stocks = new Set([...names.keys()]);
  const members = board.filter((r) => stocks.has(r.symbol)).map((r) => r.symbol).sort();
  const flags = flagsFor(board, stocks);
  const due = dueAtFor(day);
  const base: BaseDetail = { day, members, counted: { call: flags.call.length, put: flags.put.length } };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${BASE_KIND}, ${"all"}, ${day}, ${due}::timestamptz, ${members.length}::float8, ${JSON.stringify(base)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  for (const arm of ["call", "put"] as Arm[]) {
    for (const r of flags[arm]) {
      // Earnings dates are not joined here: the share of flags on earnings days is reported as unknown.
      const detail: FlagDetail = { day, calls: r.calls, puts: r.puts, total: r.total, callShare: r.callShare ?? 0, usual: r.usual, multiple: r.multiple, sessions: r.sessions, name: names.get(r.symbol) ?? r.symbol, earnings: null };
      await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${FLAG_KINDS[arm]}, ${r.symbol}, ${day}, ${due}::timestamptz, ${r.total}::float8, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing`;
    }
  }
  return `test wrote ${flags.call.length} call-heavy, ${flags.put.length} put-heavy, base ${members.length}`;
}

type Chains = Record<string, ChainSummary>;

/** The hourly watch list: the fixed board names, today's top unusual stocks and today's flagged cheap stocks. */
async function watchList(sql: Sql): Promise<string[]> {
  const board = (await readKv<BoardCache>(sql, BOARD_KEY))?.value;
  const unusual = (board?.unusual ?? []).filter((r) => r.stock).slice(0, 8).map((r) => r.symbol);
  let cheap: string[] = [];
  try {
    const rows = await sql<{ subject: string }>`select subject from estimates where kind in ('cheap-a', 'cheap-b') and slot = (select max(slot) from estimates where kind in ('cheap-a', 'cheap-b')) order by subject limit 6`;
    cheap = rows.map((r) => r.subject);
  } catch {
    cheap = [];
  }
  return [...new Set([...CBOE_BOARD, ...unusual, ...cheap].map((s) => s.toUpperCase()))].filter((s) => /^[A-Z]{1,5}$/.test(s));
}

async function collectCboe(sql: Sql, now: Date): Promise<string> {
  const chains = (await readKv<Chains>(sql, CHAINS_KEY))?.value ?? {};
  const triedRaw = (await readKv<Record<string, string>>(sql, CHAIN_TRY_KEY))?.value ?? {};
  const lastTry = (s: string) => Math.max(chains[s] ? Date.parse(chains[s].at) : 0, triedRaw[s] ? Date.parse(triedRaw[s]) : 0);
  const list = await watchList(sql);
  const due = list
    .filter((s) => now.getTime() - lastTry(s) >= CBOE_EVERY_MS)
    .sort((a, b) => lastTry(a) - lastTry(b))
    .slice(0, CBOE_PER_PASS);
  if (!due.length) return "options: Cboe chains fresh";
  // Record the attempts BEFORE reading, so a failed or unreadable symbol is not asked again within the hour.
  const tried = Object.fromEntries(Object.entries(triedRaw).filter(([, at]) => now.getTime() - Date.parse(at) < 3 * 86400_000));
  for (const s of due) tried[s] = now.toISOString();
  await writeKv(sql, CHAIN_TRY_KEY, tried);
  const today = now.toISOString().slice(0, 10);
  let read = 0;
  let odd = 0;
  for (const symbol of due) {
    try {
      const got = await fetchText(cboeChainUrl(symbol), CBOE_HOST, "application/json", 20_000);
      // An answer of an unknown shape stores nothing (the old summary, if any, ages out).
      const chain = got ? parseCboeChain(JSON.parse(got.text), symbol) : null;
      if (!chain) {
        odd++;
        continue;
      }
      chains[symbol] = summariseChain(chain, now.toISOString(), today);
      read++;
    } catch (error) {
      if (error instanceof Refused) {
        await noteRefusal(sql, CBOE_HOST, error.status);
        await writeKv(sql, CHAINS_KEY, chains);
        return `options: Cboe stopped for good, ${error.message}`;
      }
      odd++;
    }
  }
  // Keep the newest 60 symbols, none older than three days.
  const kept = Object.fromEntries(
    Object.entries(chains)
      .filter(([, c]) => now.getTime() - Date.parse(c.at) < 3 * 86400_000)
      .sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at))
      .slice(0, 60),
  );
  await writeKv(sql, CHAINS_KEY, kept);
  return `options: Cboe read ${read} chains${oddNote(read, odd)}`;
}

const ALPACA_PAUSE_KEY = "options-alpaca-pause";
export const ALPACA_PER_PASS = 8;
type AlpacaPause = { status: number; at: string; until: string };

/** How long reads stop after a refusal: an hour after "slow down", six hours after the keys or the plan were turned down. */
export const alpacaPauseMs = (status: number) => (status === 429 ? 3600_000 : 6 * 3600_000);

/**
 * Near-dated chains for the watch list from Alpaca's indicative feed (15 minutes late), each symbol at most once an
 * hour, ALPACA_PER_PASS a pass, two or more requests a symbol. A refusal pauses every Alpaca read from this file.
 */
export async function collectAlpaca(sql: Sql, now: Date, keys: AlpacaKeys, fetchImpl: typeof fetch = fetch): Promise<string> {
  const pause = (await readKv<AlpacaPause>(sql, ALPACA_PAUSE_KEY))?.value;
  if (pause && Date.parse(pause.until) > now.getTime()) return `options: Alpaca paused until ${pause.until.slice(0, 16)}Z after a ${pause.status}`;
  const chains = (await readKv<Chains>(sql, CHAINS_KEY))?.value ?? {};
  const triedRaw = (await readKv<Record<string, string>>(sql, CHAIN_TRY_KEY))?.value ?? {};
  // A summary Cboe wrote does not count as read: Alpaca replaces it at once.
  const lastTry = (s: string) => Math.max(chains[s]?.source === "alpaca" ? Date.parse(chains[s].at) : 0, triedRaw[s] ? Date.parse(triedRaw[s]) : 0);
  const due = (await watchList(sql))
    .filter((s) => now.getTime() - lastTry(s) >= CBOE_EVERY_MS)
    .sort((a, b) => lastTry(a) - lastTry(b))
    .slice(0, ALPACA_PER_PASS);
  if (!due.length) return "options: Alpaca chains fresh";
  const tried = Object.fromEntries(Object.entries(triedRaw).filter(([, at]) => now.getTime() - Date.parse(at) < 3 * 86400_000));
  for (const s of due) tried[s] = now.toISOString();
  await writeKv(sql, CHAIN_TRY_KEY, tried);
  const today = now.toISOString().slice(0, 10);
  let read = 0;
  let odd = 0;
  let stopped = "";
  for (const symbol of due) {
    try {
      const got = await fetchChain(symbol, keys, today, fetchImpl);
      if (!got) {
        odd++;
        continue;
      }
      chains[symbol] = { ...summariseChain(got.chain, now.toISOString(), today), source: "alpaca", ...(got.truncated ? { partial: true } : {}) };
      read++;
    } catch (error) {
      if (error instanceof AlpacaRefused) {
        await writeKv(sql, ALPACA_PAUSE_KEY, { status: error.status, at: now.toISOString(), until: new Date(now.getTime() + alpacaPauseMs(error.status)).toISOString() } satisfies AlpacaPause);
        stopped = `, then paused: ${error.message}`;
        break;
      }
      odd++;
    }
  }
  const kept = Object.fromEntries(
    Object.entries(chains)
      .filter(([, c]) => now.getTime() - Date.parse(c.at) < 3 * 86400_000)
      .sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at))
      .slice(0, 60),
  );
  await writeKv(sql, CHAINS_KEY, kept);
  return `options: Alpaca read ${read} chains${oddNote(read, odd)}${stopped}`;
}

/**
 * Read-only probe: reads ONE symbol's Cboe chain and returns its top-level keys, the keys under "data" and one
 * contract's keys (names only, no values), and whether parseCboeChain read it. Honours and records a refusal.
 */
export async function probeCboeShape(symbol = "AAPL"): Promise<{ ok: boolean; note: string; topKeys?: string[]; dataKeys?: string[]; contractKeys?: string[]; contracts?: number; parsed?: boolean }> {
  const s = String(symbol).trim().toUpperCase();
  if (!/^[A-Z]{1,5}$/.test(s)) return { ok: false, note: "Not a stock symbol" };
  const sql = await getSql();
  const refused = await refusals(sql);
  if (refused[CBOE_HOST]) return { ok: false, note: `${CBOE_HOST} refused on ${refused[CBOE_HOST].at}; not asked again` };
  // The probe is a public server function: never let it read Cboe more than once per PROBE_EVERY_MS.
  const last = (await readKv<{ symbol: string; at: string }>(sql, PROBE_KEY))?.value;
  const lastAt = last ? Date.parse(last.at) : NaN;
  if (Number.isFinite(lastAt) && Date.now() - lastAt < PROBE_EVERY_MS) return { ok: false, note: `Probed at ${last!.at}; wait ${PROBE_EVERY_MS / 60_000} minutes between probes` };
  await writeKv(sql, PROBE_KEY, { symbol: s, at: new Date().toISOString() });
  try {
    const got = await fetchText(cboeChainUrl(s), CBOE_HOST, "application/json", 20_000);
    if (!got) return { ok: false, note: "No answer (not 200)" };
    const json = JSON.parse(got.text) as unknown;
    return { ok: true, note: "Read once", ...chainShape(json), parsed: parseCboeChain(json, s) != null };
  } catch (error) {
    if (error instanceof Refused) {
      // The probe is public, so it does not record the refusal for good (that would stop the collector's reads until
      // the key is cleared by hand). The collector records its own refusals; the probe waits PROBE_EVERY_MS as usual.
      return { ok: false, note: `Refused (${error.status}); not recorded, the collector's own reads decide` };
    }
    return { ok: false, note: error instanceof Error ? error.message : "Failed" };
  }
}

// ------------------------------------------------------------------ grading

type GradeStage = { days: string[]; todo: string[]; rets: Record<string, Record<string, number | null>> };

/** Daily closes with dates from Yahoo's spark feed, twenty symbols a request, five requests at a time. Throws Refused. `range` (default 3mo) lets a grader that needs a longer look-back ask for 6mo. */
export async function sparkSeries(symbols: string[], range: "3mo" | "6mo" = "3mo"): Promise<Map<string, Series>> {
  const out = new Map<string, Series>();
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += 20) chunks.push(symbols.slice(i, i + 20));
  let refused: Refused | null = null;
  for (let i = 0; i < chunks.length && !refused; i += 5) {
    await Promise.all(
      chunks.slice(i, i + 5).map(async (chunk) => {
        try {
          const got = await fetchText(`https://${YAHOO_HOST}/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=${range}&interval=1d`, YAHOO_HOST, "application/json", 20_000);
          if (!got) return;
          const data = JSON.parse(got.text) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
          for (const row of data.spark?.result ?? []) {
            const stamps = row.response?.[0]?.timestamp ?? [];
            const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
            const s: Series = { days: [], closes: [] };
            raw.forEach((c, k) => {
              if (c == null || !Number.isFinite(c) || !(c > 0) || !stamps[k]) return;
              const day = new Date(stamps[k] * 1000).toISOString().slice(0, 10);
              if (s.days.length && s.days[s.days.length - 1] === day) s.closes[s.closes.length - 1] = c;
              else {
                s.days.push(day);
                s.closes.push(c);
              }
            });
            if (row.symbol && s.closes.length) out.set(row.symbol.toUpperCase(), s);
          }
        } catch (error) {
          if (error instanceof Refused) refused = error;
        }
      }),
    );
  }
  if (refused) throw refused;
  // pipeline10: sessions Yahoo's answer left out, filled from the site's stored closes (pipeline10/dropped.ts).
  return (await (await import("./pipeline10/dropped.server.ts")).fillDropped(out)).series;
}

/**
 * Grades the test's rows whose 5 later sessions should now be known. Staged: the closes for every member of the
 * due days are read GRADE_SYMBOLS_PER_RUN symbols a run, keeping each symbol's 5-session return per due day in kv.
 */
export async function gradeOptions(sql: Sql, now: Date = new Date()): Promise<string> {
  if (REGISTERED_ON == null) return "options grading: test not registered";
  const refused = await refusals(sql);
  if (refused[YAHOO_HOST]) return `options grading: ${YAHOO_HOST} refused, not asked again`;
  const bases = await sql<{ id: number; slot: string; detail: unknown; due: string }>`select id, slot, detail, due_at::text as due from estimates where kind = ${BASE_KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 10`;
  if (!bases.length) return "options grading: nothing due";
  const days = bases.map((b) => b.slot);
  const flags = await sql<{ id: number; kind: string; subject: string; slot: string }>`select id, kind, subject, slot from estimates where kind in (${FLAG_KINDS.call}, ${FLAG_KINDS.put}) and graded_at is null and slot = any(${days}::text[])`;
  let stage = (await readKv<GradeStage>(sql, GRADE_KEY))?.value ?? null;
  if (!stage) {
    // After a pass that left days waiting for later closes, do not re-read every symbol for GRADE_WAIT_MS.
    const waited = (await readKv<{ at: string }>(sql, GRADE_WAIT_KEY))?.value;
    const waitedAt = waited ? Date.parse(waited.at) : NaN;
    if (Number.isFinite(waitedAt) && now.getTime() - waitedAt < GRADE_WAIT_MS) return "options grading: waiting for later closes";
  }
  if (!stage || stage.days.join() !== days.join()) {
    const symbols = new Set<string>();
    for (const b of bases) for (const s of asJson<BaseDetail>(b.detail).members) symbols.add(s);
    for (const f of flags) symbols.add(f.subject);
    stage = { days, todo: [...symbols].sort(), rets: {} };
  }
  const batch = stage.todo.slice(0, GRADE_SYMBOLS_PER_RUN);
  let series: Map<string, Series>;
  try {
    series = await sparkSeries(batch.map((s) => s.replace(/\./g, "-")));
  } catch (error) {
    if (error instanceof Refused) {
      await noteRefusal(sql, error.host, error.status);
      await writeKv(sql, GRADE_KEY, stage);
      return `options grading stopped: ${error.message}`;
    }
    throw error;
  }
  // Today's bar is unfinished until the close; a 5-session return must not end on it.
  const todayUtc = now.toISOString().slice(0, 10);
  const todayFinal = now.getUTCHours() >= 21;
  for (const s of batch) {
    const raw = series.get(s.replace(/\./g, "-"));
    const cutAt = raw && !todayFinal ? raw.days.findIndex((d) => d >= todayUtc) : -1;
    const one = raw && cutAt >= 0 ? { days: raw.days.slice(0, cutAt), closes: raw.closes.slice(0, cutAt) } : raw;
    stage.rets[s] = Object.fromEntries(days.map((d) => [d, forwardReturn(one, d)]));
  }
  stage.todo = stage.todo.slice(batch.length);
  if (stage.todo.length) {
    await writeKv(sql, GRADE_KEY, stage);
    return `options grading read ${Object.keys(stage.rets).length}, ${stage.todo.length} to go`;
  }
  let graded = 0;
  let waiting = 0;
  for (const b of bases) {
    const members = asJson<BaseDetail>(b.detail).members;
    const rets = members.map((s) => stage!.rets[s]?.[b.slot]).filter((r): r is number => r != null);
    // The market has not printed 5 later sessions for this day yet (most members lack a return): wait, but not
    // forever. GRADE_GIVE_UP_MS after its due time the day is graded with what there is, the rest counted missing.
    const dueAt = Date.parse(b.due.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
    const givenUp = Number.isFinite(dueAt) && now.getTime() - dueAt > GRADE_GIVE_UP_MS;
    if (rets.length < members.length * 0.5 && !givenUp) {
      waiting++;
      continue;
    }
    const mean = rets.length ? rets.reduce((a, r) => a + r, 0) / rets.length : null;
    const outcome = mean == null ? { n: 0, mean: null, missing: members.length, noPrice: true } : { n: rets.length, mean, missing: members.length - rets.length, rets: rets.map((r) => Math.round(r * 1e5) / 1e5) };
    for (const f of flags.filter((x) => x.slot === b.slot)) {
      const r = stage.rets[f.subject]?.[b.slot];
      const o = r == null || mean == null ? { noPrice: true } : { ret: r, base: mean, excess: r - mean };
      // The put arm's claim is "lower after", so a put flag is a hit when it trails the base.
      const hit = r == null || mean == null ? null : f.kind === FLAG_KINDS.put ? r < mean : r > mean;
      await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(o)}::jsonb where id = ${f.id} and graded_at is null`;
    }
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(outcome)}::jsonb where id = ${b.id} and graded_at is null`;
    graded++;
  }
  await sql`delete from kv where key = ${GRADE_KEY}`;
  if (waiting) await writeKv(sql, GRADE_WAIT_KEY, { at: now.toISOString() });
  return `options graded ${graded} days${waiting ? `, ${waiting} waiting for later sessions` : ""}`;
}

// ------------------------------------------------------------------ the loader

/** One written flag of the forward test with what was stored at the flag and, once graded, its outcome. Display only. */
export type FlagRow = {
  arm: Arm;
  symbol: string;
  name: string | null;
  day: string;
  calls: number | null;
  puts: number | null;
  total: number | null;
  callShare: number | null;
  usual: number | null;
  multiple: number | null;
  sessions: number | null;
  /** The stock's 5-session return and the same-day average of all optionable stocks; null until graded. */
  ret: number | null;
  base: number | null;
  /** Closed with no price to grade. */
  noPrice: boolean;
  /** Whether the flag fell on an earnings day; null when not known. */
  earnings: boolean | null;
};
/** The most flags one load carries to the page, newest first. */
export const FLAGS_SHOWN = 600;

export type OptionsBoard = {
  board: BoardCache | null;
  /** Every written flag, newest day first (at most FLAGS_SHOWN), and how many are stored in all. */
  flags: FlagRow[];
  flagsStored: number;
  chains: ChainSummary[];
  storedDays: number;
  registeredOn: string | null;
  arms: ArmTally[];
  /** Sessions stored since registration that the test skipped (OCC's file came after the write window). */
  skippedDays: number;
  refusals: Refusals;
  /** Whether Alpaca's two keys are set on this host, and the pause after its last refusal, if one is running. */
  alpaca: { connected: boolean; paused: { status: number; until: string } | null };
};

/** The test's tallies, kept in kv between views: they change only when a row is written or graded, or the day changes. */
const TALLY_KEY = "options-tally";
type KeptTally = { key: string; arms: ArmTally[] };

type FlagDbRow = { kind: string; subject: string; slot: string; detail: unknown; outcome: unknown };

function flagRowOf(r: FlagDbRow): FlagRow {
  const numOr = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const arm: Arm = r.kind === FLAG_KINDS.call ? "call" : "put";
  const o = r.outcome == null ? null : asJson<{ ret?: number; base?: number; noPrice?: boolean }>(r.outcome);
  const d = (r.detail == null ? null : asJson<Partial<FlagDetail>>(r.detail)) ?? {};
  return { arm, symbol: r.subject, name: typeof d.name === "string" ? d.name : null, day: r.slot, calls: numOr(d.calls), puts: numOr(d.puts), total: numOr(d.total), callShare: numOr(d.callShare), usual: numOr(d.usual), multiple: numOr(d.multiple), sessions: numOr(d.sessions), ret: numOr(o?.ret), base: numOr(o?.base), noPrice: o?.noPrice === true, earnings: typeof d.earnings === "boolean" ? d.earnings : null };
}

/** Both arms' tallies from every stored flag and base day. Reads every flag row and, at decision time, every base day's returns for the placebo. */
async function computeTallies(sql: Sql, today: string): Promise<ArmTally[]> {
  const rows = await sql<FlagDbRow>`select kind, subject, slot, jsonb_build_object('earnings', detail->'earnings') as detail, outcome from estimates where kind in (${FLAG_KINDS.call}, ${FLAG_KINDS.put})`;
  const graded: GradedFlag[] = [];
  const written: Record<Arm, number> = { call: 0, put: 0 };
  const missing: Missing = { flags: [], bases: [] };
  for (const r of rows) {
    const f = flagRowOf(r);
    written[f.arm]++;
    if (f.ret != null && f.base != null) graded.push({ arm: f.arm, symbol: f.symbol, day: f.day, ret: f.ret, base: f.base, earnings: f.earnings });
    else if (f.noPrice) missing.flags.push({ arm: f.arm, day: f.day });
  }
  const baseCounts = await sql<{ slot: string; n: number | null; missing: number | null }>`select slot, (outcome->>'n')::float8 as n, (outcome->>'missing')::float8 as missing from estimates where kind = ${BASE_KIND} and outcome is not null`;
  for (const b of baseCounts) if (b.n != null && b.missing != null) missing.bases.push({ day: b.slot, n: b.n, missing: b.missing });
  const arms: ArmTally[] = [];
  let pool: Map<string, number[]> | null = null;
  for (const arm of ["call", "put"] as Arm[]) {
    let t = armTally(arm, graded, written[arm], today, REGISTERED_ON, undefined, missing);
    if (t.status === "PASS" || t.status === "NO EDGE") {
      // Decision time: run the placebo on every optionable stock's excess return on the same days (read once for both arms).
      if (!pool) {
        pool = new Map<string, number[]>();
        const bases = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${BASE_KIND} and outcome is not null`;
        for (const b of bases) {
          const o = asJson<{ mean?: number; rets?: number[] }>(b.outcome);
          if (typeof o.mean === "number" && Array.isArray(o.rets)) pool.set(b.slot, o.rets.map((r) => r - o.mean!));
        }
      }
      t = armTally(arm, graded, written[arm], today, REGISTERED_ON, pool, missing);
      // A day still waiting to be graded, on or before the day the count was reached, could change the decision
      // set: no verdict is shown until it is graded or closed.
      const through = t.decidedThrough;
      const [waiting] = through
        ? await sql<{ n: number; first: string | null }>`select count(*) as n, min(slot) as first from estimates where kind in (${FLAG_KINDS[arm]}, ${BASE_KIND}) and graded_at is null and due_at < now() and slot <= ${through}`
        : [undefined];
      if (waiting?.n) t = { ...t, status: "collecting", decidedThrough: null, placeboPassShare: null, note: `Waiting for ${waiting.first ?? "an earlier day"} to be graded before the test is judged` };
    }
    arms.push(t);
  }
  return arms;
}

export async function loadOptionsBoard(now: Date = new Date()): Promise<OptionsBoard> {
  const sql = await getSql();
  let board = (await readKv<BoardCache>(sql, BOARD_KEY))?.value ?? null;
  const [latest] = await sql<{ slot: string | null; n: number }>`select max(slot) as slot, count(*) as n from estimates where kind = ${DAY_KIND} and subject = 'occ'`;
  if (latest?.slot && (!board || board.day !== latest.slot)) {
    // Rebuilt once and kept, not rebuilt on every view.
    board = await buildBoard(sql, latest.slot);
    if (board) await writeKv(sql, BOARD_KEY, board).catch(() => undefined);
  }
  const chains = Object.values((await readKv<Chains>(sql, CHAINS_KEY))?.value ?? {}).sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
  const today = now.toISOString().slice(0, 10);
  // Only the flags the page shows are read in full.
  const shown = await sql<FlagDbRow>`select kind, subject, slot, detail, outcome from estimates where kind in (${FLAG_KINDS.call}, ${FLAG_KINDS.put}) order by slot desc, subject limit ${FLAGS_SHOWN}`;
  const [fingerprint] = await sql<{ n: number; graded: number; last: string | null; bases: number }>`
    select count(*) filter (where kind in (${FLAG_KINDS.call}, ${FLAG_KINDS.put}))::int as n,
           count(graded_at)::int as graded, max(graded_at)::text as last,
           count(*) filter (where kind = ${BASE_KIND})::int as bases
    from estimates where kind in (${FLAG_KINDS.call}, ${FLAG_KINDS.put}, ${BASE_KIND})`;
  const key = `${today}|${REGISTERED_ON ?? ""}|${fingerprint?.n ?? 0}|${fingerprint?.graded ?? 0}|${fingerprint?.bases ?? 0}|${fingerprint?.last ?? ""}`;
  let kept = (await readKv<KeptTally>(sql, TALLY_KEY))?.value ?? null;
  if (!kept || kept.key !== key) {
    kept = { key, arms: await computeTallies(sql, today) };
    // A verdict still waiting on an ungraded day depends on the clock (due_at < now()), so only keep settled tallies.
    if (!kept.arms.some((t) => /^Waiting for /.test(t.note ?? ""))) await writeKv(sql, TALLY_KEY, kept).catch(() => undefined);
  }
  // Sessions stored since registration whose OCC file came too late for the test window (no base row written).
  let skippedDays = 0;
  if (REGISTERED_ON != null) {
    const [s] = await sql<{ n: number }>`select count(*) as n from estimates d where d.kind = ${DAY_KIND} and d.subject = 'occ' and d.slot >= ${REGISTERED_ON} and not exists (select 1 from estimates b where b.kind = ${BASE_KIND} and b.subject = 'all' and b.slot = d.slot)`;
    skippedDays = s?.n ?? 0;
  }
  const pause = (await readKv<AlpacaPause>(sql, ALPACA_PAUSE_KEY))?.value;
  const alpaca = { connected: alpacaKeys() != null, paused: pause && Date.parse(pause.until) > now.getTime() ? { status: pause.status, until: pause.until } : null };
  const flagRows = shown.map(flagRowOf).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.symbol < b.symbol ? -1 : 1));
  return { board, flags: flagRows, flagsStored: fingerprint?.n ?? flagRows.length, chains, storedDays: latest?.n ?? 0, registeredOn: REGISTERED_ON, arms: kept.arms, skippedDays, refusals: await refusals(sql), alpaca };
}
