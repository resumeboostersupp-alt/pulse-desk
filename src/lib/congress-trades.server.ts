// Politicians' trades (House): the collector step "congress trades", the page loaders and the per-stock lookup.
// Pure parts: congress-trades.ts (index, report parser, law and labels) and congress-committees.ts (seats, map).
//
// WHAT IS READ, AND HOW OFTEN.
//  - disclosures-clerk.house.gov: this year's index zip once a day (last year's too while it is January or February,
//    or when no copy is kept), then the PDFs of reports not yet read, NEWEST FIRST, at most PDFS_PER_RUN a run, one
//    request at a time with GAP_MS between them, inside the step's budget. Each PDF is read ONCE: its parsed rows and
//    its text lines are stored and it is never asked for again (status "missing" for a 404, too).
//  - raw.githubusercontent.com (unitedstates/congress-legislators, gh-pages, CC0): legislators-current.json,
//    committees-current.json and committee-membership-current.json once a day. The seats are kept as a dated snapshot
//    whenever they change, so "committees at the trade date" uses what stood then from the day this step first ran.
//  - query1.finance.yahoo.com (spark, through cheap-forward.server.ts sparkSeries, 20 symbols a request): two years of
//    daily closes for tickers whose trades have no price yet, at most PRICE_SYMBOLS a run; skipped for the day when any
//    Yahoo reader of the site has a refusal on record.
// A 403, 418, 429, 451 or a web page where a zip, PDF or JSON was expected is a refusal: that host is not asked again
// by this step for a day (kv "congress-refusal"), and no other host or client is tried in its place.
// The Senate is read by its own reader (senate-trades.server.ts, owneryes 2026-12-14) into its own tables.
//
// THE WHOLE RECORD (round 3, 2026-12-07). The page also reads the 2022-2026 record shipped with the site
// (congress-history-data.ts, built from the same House reports by scripts/congress-history-build.mjs): every stored
// row, buys AND sales, every asset. A report the database holds wins over the shipped copy; a report the shipped copy
// already holds is never asked of the House again (its filing is marked "history" instead of being read).
//
// STORED. Tables congress_filings and congress_trades (migrations/0029; spy_trade from 0044). kv: "feed:congress-house-index" (the last
// index read: counts and time), "feed:congress-legislators" (House members, compact), "congress-committees" (names),
// "congress-seats:<day>" snapshots and "congress-seats-days" (their list), "congress-refusal".
import { olderParser, parserVersion } from "./parser-versions.ts";
import type { Sql } from "./db.ts";
import {
  HOUSE_HOST,
  indexUrl,
  nameIndex,
  parseHouseIndex,
  parsePtr,
  ptrUrl,
  snapshotAt,
  daysBetween,
  type IndexFiling,
  type ParsedPtr,
  type SeatSnapshot,
} from "./congress-trades.ts";
import {
  congressOf,
  isLeadSeat,
  jurisdictionOf,
  leadershipOn,
  legislatorsFrom,
  matchFiler,
  overlapSeats,
  partyLetter,
  partyOn,
  seatsFrom,
  stateDistrict,
  tagsFor,
  type Legislator,
  type Seat,
  type Tag,
} from "./congress-committees.ts";
import { PdfLocked, extractPdfText, toLines } from "./pdf-text.ts";
import { unzipEntry } from "./zip-entry.ts";
import { newYorkNow, nextSession } from "./nyse-calendar.ts";
import { onTodaysBasis, rowReadDay, splitFactorAfter, type SplitEvent } from "./split-after.ts";
import { FAST_DAYS, groupSums, median, memberSums, mostTraded, stockActivity, stockSums, type Cluster, type GroupSum, type MemberSum, type StockActivity, type StockSum } from "./congress-signals.ts";
import { historyRecords, historySeats, type HistoryData, type HistoryRecord } from "./congress-history.ts";
import { LEGAL_DAYS, WHO_ORDER, committeeShort, daysLate, emptySplit, whoChose, type Who, type WhoSplit } from "./congress-who.ts";
import type { LeanTally } from "./congress-lean-forward.ts";
import { LEAN_VERSION, LEAN_WINDOW, leanBrief, leanLists, leanScores, memberLeans, type LeanBrief, type LeanTrade, type MemberLean, type StockLean } from "./congress-lean.ts";

// ------------------------------------------------------------------ the shipped record

let historyOverride: HistoryData | null | undefined;
/** Tests: null = no shipped record, a value = this record; undefined = the generated file. */
export function useHistory(d: HistoryData | null | undefined): void {
  historyOverride = d;
  built = null;
}
async function loadHistory(): Promise<HistoryData | null> {
  if (historyOverride !== undefined) return historyOverride;
  try {
    return (await import("./congress-history-data.ts")).congressHistory;
  } catch {
    return null;
  }
}

export const RAW_HOST = "raw.githubusercontent.com";
const RAW = `https://${RAW_HOST}/unitedstates/congress-legislators/gh-pages/`;
const YAHOO_HOST = "query1.finance.yahoo.com";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
export const PDFS_PER_RUN = 6;
export const GAP_MS = 1500;
export const PRICE_SYMBOLS = 40;
const DAY_MS = 86_400_000;
const INDEX_EVERY_MS = DAY_MS;
const LEGISLATORS_EVERY_MS = DAY_MS;
const PAUSE_MS = DAY_MS;
const REQUEST_MS = 30_000;
export const INDEX_FEED = "feed:congress-house-index";
export const LEGISLATORS_FEED = "feed:congress-legislators";
export const COMMITTEES_KEY = "congress-committees";
export const SEAT_DAYS_KEY = "congress-seats-days";
export const REFUSAL_KEY = "congress-refusal";
/** Every Yahoo reader's refusal record (buying-windows.server.ts keeps the same list). */
const YAHOO_REFUSAL_KEYS = ["buying-windows-refusal", "factor-tilt-refusal", "cheap-refusal", "explosive-board-yahoo-refusal", "explosive-forward-refusal", "breakout-forward-refusal", "exploder-forward-refusal", "picks-refusal", "model-portfolio-refusal", "price-target-refusal", "congress-yahoo-refusal"];

type Fetcher = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;
type Spark = (symbols: string[], range: string) => Promise<Map<string, { days: string[]; closes: number[] }>>;

export class Refused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: unknown }>`select value, at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at instanceof Date ? row.at.toISOString() : String(row.at) } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** One GET with refusal detection; null on a 404; throws Refused or Error otherwise. */
async function getBytes(url: string, fetchImpl: Fetcher, expect: "zip" | "pdf" | "json"): Promise<Uint8Array | null> {
  const host = new URL(url).host;
  const res = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: expect === "json" ? "application/json" : "*/*" }, signal: AbortSignal.timeout(REQUEST_MS) });
  const type = res.headers.get("content-type") ?? "";
  if ([403, 418, 429, 451].includes(res.status)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`${host} answered ${res.status}`);
  }
  if (/text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (/^\s*<(!doctype|html)/i.test(new TextDecoder().decode(buf.subarray(0, 64)))) throw new Refused(host, res.status);
  return buf;
}

type RefusalRecord = Record<string, { status: number; at: string }>;

async function pausedHosts(sql: Sql, now: number): Promise<RefusalRecord> {
  const rec = (await readKv<RefusalRecord>(sql, REFUSAL_KEY))?.value ?? {};
  const out: RefusalRecord = {};
  for (const [h, r] of Object.entries(rec)) if (now - Date.parse(r.at) < PAUSE_MS) out[h] = r;
  return out;
}

async function noteRefusal(sql: Sql, host: string, status: number, now: number): Promise<void> {
  const rec = (await readKv<RefusalRecord>(sql, REFUSAL_KEY))?.value ?? {};
  rec[host] = { status, at: new Date(now).toISOString() };
  await writeKv(sql, REFUSAL_KEY, rec);
}

/** The compact member list kept in kv (House members only, with past terms for district matching). */
/** `at` (ms) is what the daily health check reads for a feed's age (health-daily.server.ts). */
type StoredLegislators = { read: string; at: number; /** e2e15: the version of the parser that made it (parser-versions.ts). */ pv?: number; members: Legislator[] };
type StoredCommittees = { read: string; committees: Array<{ thomas_id: string; name: string; subcommittees?: Array<{ thomas_id: string; name: string }> }> };

// ------------------------------------------------------------------ collector

export type CollectOptions = { budgetMs?: number; fetchImpl?: Fetcher; spark?: Spark; now?: () => number; gapMs?: number };

export async function collectCongressTrades(sql: Sql, opts: CollectOptions = {}): Promise<string> {
  const now = opts.now ?? Date.now;
  const fetchImpl = opts.fetchImpl ?? (fetch as Fetcher);
  const gap = opts.gapMs ?? GAP_MS;
  const until = now() + Math.max(0, opts.budgetMs ?? 25_000);
  const notes: string[] = [];
  const paused = await pausedHosts(sql, now());
  const refused = async (e: unknown): Promise<boolean> => {
    if (!(e instanceof Refused)) return false;
    await noteRefusal(sql, e.host, e.status, now());
    paused[e.host] = { status: e.status, at: new Date(now()).toISOString() };
    notes.push(`${e.host} refused (${e.status}); paused for the day`);
    return true;
  };

  // 1. Members and seats, once a day.
  if (!paused[RAW_HOST]) {
    const kept = await readKv<StoredLegislators>(sql, LEGISLATORS_FEED);
    if (!kept || now() - Date.parse(kept.at) >= LEGISLATORS_EVERY_MS || olderParser(LEGISLATORS_FEED, kept.value)) {
      try {
        const leg = await getBytes(`${RAW}legislators-current.json`, fetchImpl, "json");
        await sleep(gap);
        const com = await getBytes(`${RAW}committees-current.json`, fetchImpl, "json");
        await sleep(gap);
        const mem = await getBytes(`${RAW}committee-membership-current.json`, fetchImpl, "json");
        if (leg && com && mem) {
          const dec = new TextDecoder();
          const members = legislatorsFrom(JSON.parse(dec.decode(leg))).filter((l) => l.terms.some((t) => t.type === "rep"));
          const committees = JSON.parse(dec.decode(com)) as StoredCommittees["committees"];
          const seats = seatsFrom(committees, JSON.parse(dec.decode(mem)));
          const read = new Date(now()).toISOString();
          await writeKv(sql, LEGISLATORS_FEED, { read, at: now(), pv: parserVersion(LEGISLATORS_FEED), members } satisfies StoredLegislators);
          await writeKv(sql, COMMITTEES_KEY, { read, committees: committees.filter((c) => /^(H|J)/.test(c.thomas_id ?? "")).map((c) => ({ thomas_id: c.thomas_id, name: c.name, subcommittees: (c.subcommittees ?? []).map((s) => ({ thomas_id: s.thomas_id, name: s.name })) })) } satisfies StoredCommittees);
          const compact: SeatSnapshot["seats"] = {};
          for (const [bio, list] of seats) compact[bio] = list.map((s) => [s.code, s.title]);
          const day = read.slice(0, 10);
          const days = (await readKv<string[]>(sql, SEAT_DAYS_KEY))?.value ?? [];
          const lastDay = days[days.length - 1];
          const last = lastDay ? (await readKv<SeatSnapshot>(sql, `congress-seats:${lastDay}`))?.value : null;
          if (!last || JSON.stringify(last.seats) !== JSON.stringify(compact)) {
            await writeKv(sql, `congress-seats:${day}`, { day, seats: compact } satisfies SeatSnapshot);
            if (!days.includes(day)) await writeKv(sql, SEAT_DAYS_KEY, [...days, day].sort());
            notes.push(`seats stored for ${day}`);
          }
          notes.push(`${members.length} House members read`);
        }
      } catch (e) {
        if (!(await refused(e))) notes.push(`members not read: ${e instanceof Error ? e.message : "error"}`);
      }
    }
  }

  // 2. The index, once a day.
  if (!paused[HOUSE_HOST]) {
    const kept = await readKv<{ read: string; years: number[]; listed: number }>(sql, INDEX_FEED);
    if (!kept || now() - Date.parse(kept.at) >= INDEX_EVERY_MS) {
      const y = new Date(now()).getUTCFullYear();
      const month = new Date(now()).getUTCMonth() + 1;
      const years = [y];
      if (!kept || month <= 2 || !kept.value.years.includes(y - 1)) years.push(y - 1);
      let listed = 0;
      try {
        for (const year of years) {
          await sleep(gap);
          const zip = await getBytes(indexUrl(year), fetchImpl, "zip");
          if (!zip) continue;
          const txt = unzipEntry(zip, `${year}FD.txt`);
          if (!txt) throw new Error(`${year}FD.zip has no ${year}FD.txt`);
          const filings = parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((f) => f.filingType === "P");
          for (const f of filings) {
            const r = await sql`insert into congress_filings (doc_id, year, filer_last, filer_first, state_dst, filing_date) values (${f.docId}, ${f.year}, ${f.last}, ${f.first}, ${f.stateDst}, ${f.filingDate}) on conflict (doc_id) do nothing returning doc_id`;
            listed += r.length;
          }
        }
        await writeKv(sql, INDEX_FEED, { read: new Date(now()).toISOString(), at: now(), years: [...new Set([...(kept?.value.years ?? []), ...years])].sort(), listed });
        notes.push(`index: ${listed} new reports listed`);
      } catch (e) {
        if (!(await refused(e))) notes.push(`index not read: ${e instanceof Error ? e.message : "error"}`);
      }
    }
  }

  // 3. New PDFs, newest first. A report the shipped record already holds is not asked for: it is marked "history".
  let read = 0;
  const shipped = await loadHistory();
  if (shipped) {
    const ids = shipped.filings.map((x) => x[0]);
    const marked = await sql`update congress_filings set status = 'history' where status = 'pending' and doc_id = any(${ids}::text[]) returning doc_id`;
    if (marked.length) notes.push(`${marked.length} listed reports already in the shipped 2022-2026 record (not asked for)`);
  }
  if (!paused[HOUSE_HOST]) {
    const legs = (await readKv<StoredLegislators>(sql, LEGISLATORS_FEED))?.value.members ?? [];
    const pending = await sql<{ doc_id: string; year: number; filer_last: string; filer_first: string; state_dst: string; filing_date: unknown }>`
      select doc_id, year, filer_last, filer_first, state_dst, filing_date from congress_filings where status = 'pending' order by filing_date desc, doc_id desc limit ${PDFS_PER_RUN}`;
    let names: Map<string, string> | null = null;
    for (const f of pending) {
      if (now() + gap + 5_000 > until) break;
      await sleep(gap);
      let bytes: Uint8Array | null;
      try {
        bytes = await getBytes(ptrUrl(f.year, f.doc_id), fetchImpl, "pdf");
      } catch (e) {
        if (await refused(e)) break;
        notes.push(`${f.doc_id} not read: ${e instanceof Error ? e.message : "error"}`);
        continue;
      }
      const filingDate = dayOf(f.filing_date)!;
      const filer = matchFiler({ last: f.filer_last, first: f.filer_first, stateDst: f.state_dst }, legs, filingDate);
      if (!bytes) {
        await sql`update congress_filings set status = 'missing', read_at = now(), bioguide = ${filer?.bioguide ?? null} where doc_id = ${f.doc_id}`;
        read++;
        continue;
      }
      let parsed: ParsedPtr;
      let lines: string[] = [];
      try {
        const pages = extractPdfText(bytes);
        lines = pages.flatMap((p) => toLines(p.runs));
        parsed = parsePtr(pages);
      } catch (e) {
        const status = e instanceof PdfLocked ? "locked" : "unreadable";
        await sql`update congress_filings set status = ${status}, read_at = now(), bioguide = ${filer?.bioguide ?? null} where doc_id = ${f.doc_id}`;
        read++;
        continue;
      }
      names ??= nameIndex((await import("./listed-directory-data.ts")).listedDirectory.rows);
      const filerName = parsed.name ?? `${f.filer_first} ${f.filer_last}`;
      for (const r of parsed.rows) {
        let ticker = r.ticker;
        let from: string | null = ticker ? "report" : null;
        if (!ticker && (r.assetType === "stock" || r.assetType === "fund" || r.assetType === "option")) {
          const hit = names.get(r.asset.trim().toLowerCase());
          if (hit) {
            ticker = hit;
            from = "name";
          }
        }
        await sql`insert into congress_trades (doc_id, n, bioguide, filer, state_dst, filing_date, owner, asset, ticker, ticker_from, code, asset_type, tx, tx_date, notified_date, amount, amount_lo, amount_hi, cap_gains, filing_status, subholding_of, description, comments)
          values (${f.doc_id}, ${r.n}, ${filer?.bioguide ?? null}, ${filerName}, ${f.state_dst}, ${filingDate}, ${r.owner}, ${r.asset}, ${ticker}, ${from}, ${r.code}, ${r.assetType}, ${r.tx}, ${r.txDate}, ${r.notifiedDate}, ${r.amount}, ${r.amountLo}, ${r.amountHi}, ${r.capGains}, ${r.filingStatus}, ${r.subholdingOf}, ${r.description}, ${r.comments})
          on conflict (doc_id, n) do nothing`;
      }
      await sql`update congress_filings set status = ${parsed.status}, rows = ${parsed.rows.length}, lines = ${JSON.stringify(lines.slice(0, 2000))}::jsonb, read_at = now(), bioguide = ${filer?.bioguide ?? null} where doc_id = ${f.doc_id}`;
      read++;
    }
    if (pending.length) notes.push(`${read} of ${pending.length} reports read`);
  }

  // 4. Prices at the trade date and after the disclosure, once per trade; then the forward record.
  if (now() + 8_000 < until) {
    try {
      notes.push(await priceTrades(sql, opts.spark, now));
      if (now() + 6_000 < until) notes.push(await forwardTrades(sql, opts.spark, now));
    } catch (e) {
      notes.push(`prices not read: ${e instanceof Error ? e.message : "error"}`);
    }
  }
  if (read) forgetViews();
  return `congress trades: ${notes.join("; ") || "nothing due"}`;
}

/** e2e11: a daily series without its bars dated `today` (New York) or later: Yahoo's spark carries the running session as a bar. */
export function finishedSessions<T extends { days: string[]; closes: number[] }>(s: T, today: string): { days: string[]; closes: number[] } {
  const keep = s.days.findIndex((d) => d >= today);
  return keep < 0 ? s : { days: s.days.slice(0, keep), closes: s.closes.slice(0, keep) };
}

/** e2e11: rows whose disclosure-day price was read on or before that day (a running price), cleared so the next run reads the close. */
export const SAME_DAY_PRICE_SQL = `px_disclosed_at is not null and px_disclosed_day is not null and (px_disclosed_at at time zone 'America/New_York')::date <= px_disclosed_day`;

/** Fills px_trade, spy_trade, px_disclosed and spy_disclosed for trades with a ticker and no price yet. */
async function priceTrades(sql: Sql, sparkImpl: Spark | undefined, now: () => number): Promise<string> {
  const rows = await sql<{ y: unknown }>`select key as y from kv where key = any(${YAHOO_REFUSAL_KEYS}::text[]) and at > now() - interval '1 day'`.catch(() => [] as Array<{ y: unknown }>);
  if (rows.length) return `prices paused (a Yahoo refusal is on record within the day: ${rows.map((r) => String(r.y)).join(", ")})`;
  const spyNote = await fillSpyTrade(sql, sparkImpl, now);
  // e2e11: Yahoo's daily spark carries today's running bar, so a row priced during its entry day's session stored the
  // live price as "the first close after the disclosure" (live 12-26: SPGI's Dec 8 close stored 476.71, the scan's
  // 478.61). Those rows are read again: a price stamped on or before its own day is cleared, and only finished days
  // (before today in New York) are taken below. Display fields only: the forward record (fwd) has its own entry rule.
  const redo = await sql<{ n: number }>`
    with r as (update congress_trades set px_disclosed = null, px_disclosed_day = null, spy_disclosed = null, px_disclosed_at = null, priced_at = null
      where px_disclosed_at is not null and px_disclosed_day is not null and (px_disclosed_at at time zone 'America/New_York')::date <= px_disclosed_day
      returning 1) select count(*)::int as n from r`.catch(() => [{ n: 0 }]); // the where clause is SAME_DAY_PRICE_SQL
  const redone = Number(redo[0]?.n ?? 0);
  const todo = await sql<{ ticker: string }>`
    select ticker from congress_trades
    where ticker is not null and asset_type in ('stock', 'option', 'fund') and (px_trade is null or px_disclosed is null or (spy_trade is null and tx_date is not null))
      and (priced_at is null or priced_at < now() - interval '1 day') and filing_date > now() - interval '700 days'
    group by ticker order by max(filing_date) desc limit ${PRICE_SYMBOLS}`;
  const redoNote = redone ? `re-reading ${redone} prices taken before their day's close; ` : "";
  if (!todo.length) return `${spyNote}${redoNote}prices: none due`;
  const spark: Spark = sparkImpl ?? (async (s, r) => (await import("./cheap-forward.server.ts")).sparkSeries(s, r));
  const yahoo = (t: string) => t.replace(/\./g, "-");
  const symbols = todo.map((t) => yahoo(t.ticker));
  let series: Map<string, { days: string[]; closes: number[] }>;
  try {
    series = await spark([...symbols, "SPY"], "2y");
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (typeof status === "number") await writeKv(sql, "congress-yahoo-refusal", { host: YAHOO_HOST, status, at: new Date(now()).toISOString() });
    throw e;
  }
  const spy = series.get("SPY") ?? null;
  const today = nyDay(now());
  const closeOn = (s0: { days: string[]; closes: number[] } | null | undefined, day: string | null, after = false): { day: string; close: number } | null => {
    if (!s0 || !day) return null;
    // Finished sessions only: today's bar is a running price until the close (e2e11).
    const s = finishedSessions(s0, today);
    if (after) {
      const i = s.days.findIndex((d) => d >= day);
      return i >= 0 ? { day: s.days[i], close: s.closes[i] } : null;
    }
    let hit: { day: string; close: number } | null = null;
    for (let i = 0; i < s.days.length && s.days[i] <= day; i++) hit = { day: s.days[i], close: s.closes[i] };
    // A trade date before the series starts has no price.
    return hit && daysBetween(hit.day, day)! <= 7 ? hit : null;
  };
  let priced = 0;
  for (const t of todo) {
    const s = series.get(yahoo(t.ticker)) ?? null;
    const trades = await sql<{ doc_id: string; n: number; tx_date: unknown; filing_date: unknown }>`select doc_id, n, tx_date, filing_date from congress_trades where ticker = ${t.ticker} and (px_trade is null or px_disclosed is null or (spy_trade is null and tx_date is not null))`;
    for (const r of trades) {
      const entryDay = nextSession(dayOf(r.filing_date)!);
      const pt = closeOn(s, dayOf(r.tx_date));
      const pd = closeOn(s, entryDay, true);
      const sp = pd ? closeOn(spy, pd.day, true) : null;
      // SPY on the same day as the stock's trade-date close, so "against SPY since the trade" spans the same sessions.
      const st = pt ? closeOn(spy, pt.day) : null;
      await sql`update congress_trades set px_trade = coalesce(px_trade, ${pt?.close ?? null}), spy_trade = coalesce(spy_trade, ${st && pt && st.day === pt.day ? st.close : null}), px_disclosed = coalesce(px_disclosed, ${pd?.close ?? null}), px_disclosed_day = coalesce(px_disclosed_day, ${pd?.day ?? null}), px_trade_at = case when px_trade is null and ${pt?.close ?? null}::float8 is not null then now() else px_trade_at end, px_disclosed_at = case when px_disclosed is null and ${pd?.close ?? null}::float8 is not null then now() else px_disclosed_at end, spy_disclosed = coalesce(spy_disclosed, ${sp && pd && sp.day === pd.day ? sp.close : null}), priced_at = now() where doc_id = ${r.doc_id} and n = ${r.n}`;
      if (pt || pd) priced++;
    }
  }
  return `${spyNote}${redoNote}prices: ${priced} trades priced over ${todo.length} tickers`;
}

/**
 * SPY's close at the trade date for rows that have the stock's trade-date close but not SPY's. Rows priced before
 * migration 0044 added the column (and rows whose stock was re-asked within the day) waited behind the per-ticker
 * daily limit, so "since the trade, vs SPY" showed "–" on most rows. One request for SPY alone fills them all, with
 * the collector's own rule: SPY's last close on or before the trade date (the stock's trade-date close is taken the
 * same way, on the same exchange calendar). Written once, never changed.
 */
export async function fillSpyTrade(sql: Sql, sparkImpl: Spark | undefined, now: () => number): Promise<string> {
  const due = await sql<{ doc_id: string; n: number; tx_date: unknown }>`select doc_id, n, tx_date from congress_trades where spy_trade is null and px_trade is not null and tx_date is not null limit 5000`;
  if (!due.length) return "";
  const spark: Spark = sparkImpl ?? (async (s, r) => (await import("./cheap-forward.server.ts")).sparkSeries(s, r));
  let spy: { days: string[]; closes: number[] } | null = null;
  try {
    spy = (await spark(["SPY"], "2y")).get("SPY") ?? null;
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (typeof status === "number") await writeKv(sql, "congress-yahoo-refusal", { host: YAHOO_HOST, status, at: new Date(now()).toISOString() });
    throw e;
  }
  if (!spy) return "SPY not read; ";
  let filled = 0;
  for (const r of due) {
    const day = dayOf(r.tx_date);
    if (!day) continue;
    let hit: number | null = null;
    let hitDay: string | null = null;
    for (let i = 0; i < spy.days.length && spy.days[i] <= day; i++) {
      hit = spy.closes[i];
      hitDay = spy.days[i];
    }
    if (hit == null || hitDay == null || (daysBetween(hitDay, day) ?? 99) > 7) continue;
    await sql`update congress_trades set spy_trade = ${hit} where doc_id = ${r.doc_id} and n = ${r.n} and spy_trade is null`;
    filled++;
  }
  if (filled) forgetViews();
  return `SPY at the trade date filled on ${filled} of ${due.length} rows; `;
}

/** Reports first read on or after this day count for the forward record (the deploy of this code). */
export const FORWARD_FROM = "2026-12-08";
export const FORWARD_H = 60;

/** New York calendar day of a time. */
const nyDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

type Fwd = { entryDay: string; entry: number; spyEntry: number; exitDay?: string; exit?: number; spyExit?: number };

/**
 * The forward record: for each disclosed stock buy (code ST, ticker from the report) in a report first read on or
 * after FORWARD_FROM, the first close after the read and SPY's, written once; 60 sessions later the exit closes,
 * written once. Grading (the verdict) is done from these stored closes by the page and the Tests tab.
 */
export async function forwardTrades(sql: Sql, sparkImpl: Spark | undefined, now: () => number): Promise<string> {
  const due = await sql<{ doc_id: string; n: number; ticker: string; read_at: unknown; fwd: unknown }>`
    select t.doc_id, t.n, t.ticker, f.read_at, t.fwd from congress_trades t join congress_filings f on f.doc_id = t.doc_id
    where t.tx = 'buy' and t.code = 'ST' and t.ticker_from = 'report' and f.read_at >= ${FORWARD_FROM}::date
      and (t.fwd is null or (t.fwd->>'exit') is null)
    order by f.read_at asc limit 400`;
  if (!due.length) return "forward: none due";
  const today = nyDay(now());
  const wantEntry = (r: (typeof due)[number]) => r.fwd == null && nextSession(nyDay(Date.parse(String(r.read_at instanceof Date ? r.read_at.toISOString() : r.read_at)))) < today;
  const wantExit = (r: (typeof due)[number]) => {
    const f = r.fwd == null ? null : asJson<Fwd>(r.fwd);
    if (!f) return false;
    let d = f.entryDay;
    for (let i = 0; i < FORWARD_H; i++) d = nextSession(d);
    return d < today;
  };
  const work = due.filter((r) => wantEntry(r) || wantExit(r));
  if (!work.length) return `forward: ${due.length} waiting for their closes`;
  const tickers = [...new Set(work.map((r) => r.ticker))].slice(0, PRICE_SYMBOLS);
  const spark: Spark = sparkImpl ?? (async (s, r) => (await import("./cheap-forward.server.ts")).sparkSeries(s, r));
  const yahoo = (t: string) => t.replace(/\./g, "-");
  const series = await spark([...tickers.map(yahoo), "SPY"], "1y");
  const spy = series.get("SPY");
  let wrote = 0;
  for (const r of work) {
    const s = series.get(yahoo(r.ticker));
    if (!s || !spy) continue;
    const f = r.fwd == null ? null : asJson<Fwd>(r.fwd);
    if (!f) {
      const day = nextSession(nyDay(Date.parse(String(r.read_at instanceof Date ? r.read_at.toISOString() : r.read_at))));
      const i = s.days.indexOf(day);
      const j = spy.days.indexOf(day);
      if (i < 0 || j < 0) continue;
      await sql`update congress_trades set fwd = ${JSON.stringify({ entryDay: day, entry: s.closes[i], spyEntry: spy.closes[j] } satisfies Fwd)}::jsonb where doc_id = ${r.doc_id} and n = ${r.n} and fwd is null`;
      wrote++;
      continue;
    }
    const i0 = s.days.indexOf(f.entryDay);
    const j0 = spy.days.indexOf(f.entryDay);
    if (i0 < 0 || j0 < 0 || i0 + FORWARD_H >= s.days.length || j0 + FORWARD_H >= spy.days.length) continue;
    const exitDay = s.days[i0 + FORWARD_H];
    const j = spy.days.indexOf(exitDay);
    if (j < 0) continue;
    await sql`update congress_trades set fwd = ${JSON.stringify({ ...f, exitDay, exit: s.closes[i0 + FORWARD_H], spyExit: spy.closes[j] } satisfies Fwd)}::jsonb where doc_id = ${r.doc_id} and n = ${r.n}`;
    wrote++;
  }
  return `forward: ${wrote} closes written`;
}

/** The forward record's tally from stored closes (one event per report and ticker). */
export async function forwardTally(sql: Sql): Promise<{ events: number; entered: number; graded: number; meanExcess: number | null }> {
  const rows = await sql<{ doc_id: string; ticker: string; fwd: unknown }>`
    select t.doc_id, t.ticker, t.fwd from congress_trades t join congress_filings f on f.doc_id = t.doc_id
    where t.tx = 'buy' and t.code = 'ST' and t.ticker_from = 'report' and f.read_at >= ${FORWARD_FROM}::date`;
  const events = new Map<string, Fwd | null>();
  for (const r of rows) {
    const k = `${r.doc_id}|${r.ticker}`;
    const f = r.fwd == null ? null : asJson<Fwd>(r.fwd);
    if (!events.has(k) || (f && !events.get(k))) events.set(k, f);
  }
  const vals = [...events.values()];
  const graded = vals.filter((f): f is Required<Fwd> => !!f && f.exit != null && f.spyExit != null);
  const ex = graded.map((f) => f.exit / f.entry - 1 - (f.spyExit / f.spyEntry - 1) - 0.002);
  return { events: events.size, entered: vals.filter(Boolean).length, graded: graded.length, meanExcess: ex.length ? ex.reduce((a, b) => a + b, 0) / ex.length : null };
}

/** Kept for callers of the old seam: the Senate reader is senate-trades.server.ts runSenateJob (its own job, not this collector step). */
export const senateReader: null | ((sql: Sql) => Promise<string>) = null;

// ------------------------------------------------------------------ the page

export type SeatView = { code: string; name: string; title: string | null; overlap: boolean; broad: boolean; lead: boolean };

export type TradeView = {
  key: string;
  docId: string;
  chamber: "house";
  bioguide: string | null;
  member: string;
  party: string;
  state: string;
  district: string;
  owner: string;
  /** Who chose the trade (congress-who.ts): the owner code, or "managed" when the filing says someone else did. */
  who: Who;
  /** The filing's words that made it "managed"; null otherwise. */
  whyManaged: string | null;
  asset: string;
  ticker: string | null;
  tickerFrom: string | null;
  assetType: string;
  tx: string;
  txDate: string | null;
  disclosed: string;
  lagDays: number | null;
  /** Days past the 45-day limit (null when on time or unknown). */
  late: number | null;
  amount: string;
  amountLo: number | null;
  amountHi: number | null;
  capGains: boolean | null;
  description: string | null;
  comments: string | null;
  subholdingOf: string | null;
  seats: SeatView[];
  /** The seat list used: its day, and whether it stood on the trade date (false: the earliest kept copy, or a mid-Congress list). */
  seatsAsOf: string | null;
  seatsExact: boolean;
  /** "stored": a dated copy the collector kept; "mid-Congress": the shipped record's list for that Congress. */
  seatsKind: "stored" | "mid-Congress" | null;
  /** Full committees, short names joined ("Financial Services, Ways and Means"); full names for hover. */
  committees: string;
  committeesFull: string;
  overlap: boolean;
  /** The overlap in words: "sits on Financial Services; the site's map puts banks under it". Null when none. */
  overlapWords: string | null;
  leadership: string | null;
  sector: string | null;
  industry: string | null;
  tags: Tag[];
  pxTrade: number | null;
  /** SPY's close on the same day as pxTrade (migration 0044); null before it was filled. */
  spyTrade: number | null;
  pxDisclosed: number | null;
  pxDisclosedDay: string | null;
  spyDisclosed: number | null;
  /** "store": the database (the collector); "record": the shipped 2022-2026 record. */
  source: "store" | "record";
  pdf: string;
};

export type ScannedView = { docId: string; member: string; state: string; disclosed: string; status: string; pdf: string };

export type CongressMeta = {
  at: string;
  indexRead: string | null;
  membersRead: string | null;
  counts: { reports: number; read: number; text: number; scanned: number; unreadable: number; pending: number; missing: number; rows: number; matchedReports: number; tickers: number; stockRows: number; stockWithTicker: number };
  /** The shipped 2022-2026 record: its reports and rows, the disclosure span and the newest close its prices could use. */
  record: { reports: number; text: number; scanned: number; rows: number; from: string; to: string; pricesTo: string; builtAt: string } | null;
  /** Every row the page reads (database and shipped record together, a report counted once). */
  total: { rows: number; buys: number; sales: number; withTicker: number; from: string | null; to: string | null };
  seatDays: string[];
  refusal: RefusalRecord;
};

export type CongressFilters = {
  party?: string | null;
  committee?: string | null;
  member?: string | null;
  buysOnly?: boolean;
  /** "buy", "sell" (full and partial sales) or "other" (exchanges); null = all. */
  tx?: string | null;
  /** "stock", "option", "fund", "bond", "crypto" or "other"; null = all. */
  assetType?: string | null;
  /** Off (the default): only rows with a ticker ("Stocks only"). On: bonds, funds and other assets too. */
  allAssets?: boolean;
  /** Who chose the trade: "own", "spouse", "joint", "child" or "managed"; null = all. */
  who?: string | null;
  /** Disclosed past the 45-day limit. */
  lateOnly?: boolean;
  /** Disclosed within FAST_DAYS of the trade. */
  fastOnly?: boolean;
  overlapOnly?: boolean;
  ticker?: string | null;
  /** The stock page's own panel (tabs28): only this ticker's rows are read, so the page's filter lists and counts speak for them alone. */
  panel?: boolean;
  amountMin?: number | null;
  from?: string | null;
  to?: string | null;
  q?: string | null;
  offset?: number;
  limit?: number;
};

export type CongressPage = {
  meta: CongressMeta;
  rows: TradeView[];
  total: number;
  /** Rows the "Stocks only" switch hides (no ticker: bonds, funds, private holdings...) that match the other filters. */
  hidden: number;
  /** Who chose the matching trades. */
  split: WhoSplit;
  /** The New York year at the time of the read, so dates in this year are written without it. */
  thisYear: number;
  members: Array<{ bioguide: string; name: string; party: string; state: string; trades: number }>;
  committees: Array<{ code: string; name: string; short: string }>;
  scanned: ScannedView[];
  /** What members' recent trades point to for each stock on this page of rows (congress-lean.ts); a stock with no trade made public in 90 days has none. */
  leans: Record<string, LeanBrief>;
  /** The day those readings are as of (today in New York). */
  leanAsOf: string;
};

/** `tickers`: set when only those stocks' rows were read (tickerViews); its meta and lists then speak for those rows alone. */
type Built = { at: number; meta: CongressMeta; views: TradeView[]; scanned: ScannedView[]; tickers?: string[] };
type FilingRow = { doc_id: string; year: number; status: string; rows: number; bioguide: string | null; filer_last: string; filer_first: string; state_dst: string; filing_date: unknown };
let built: Built | null = null;
let building: Promise<Built> | null = null;
const BUILD_MS = 5 * 60_000;

/** "sits on Financial Services; the site's map puts banks under it" from the overlapping seats and the stock's tags. */
function overlapPhrase(seats: Seat[], over: Set<string>, tags: Tag[]): string | null {
  const hit = seats.filter((s) => over.has(s.code));
  if (!hit.length) return null;
  const covered = new Set<string>();
  for (const s of hit) for (const row of [jurisdictionOf(s.code), jurisdictionOf(s.committee)]) for (const t of row?.tags ?? []) if (tags.includes(t)) covered.add(t);
  const names = [...new Set(hit.map((s) => (s.code === s.committee ? committeeShort(s.code, s.name) : s.name)))];
  return `sits on ${names.join(", ")}; the site's map puts ${[...covered].join(", ") || "this stock's sector"} under ${names.length === 1 ? "it" : "them"}`;
}

/** Every stored trade as page rows: the database's and the shipped record's (cached five minutes per server instance). */
export async function buildViews(sql: Sql, now = Date.now()): Promise<Built> {
  if (built && now - built.at < BUILD_MS) return built;
  // tabs26: a stock page asks for its member trades, its activity chip and its chart events at the same moment, and each
  // built the whole record for itself on a cold server. They share one build.
  if (building) return building;
  const run = buildAll(sql, now);
  building = run;
  try {
    return await run;
  } finally {
    if (building === run) building = null;
  }
}

const scopedKept = new Map<string, { at: number; run: Promise<Built> }>();
/** More stocks than this in one question (a list's chips) are answered from the whole record. */
export const SCOPED_TICKERS_MAX = 5;

/**
 * tabs28: the rows of a few stocks. A stock's page asks three times for one stock (its trades, its 90-day line, its
 * chart marks), and on a cold server each answer read and put together all 22,000 rows: 2.5 s at the median in the live
 * check of 2026-12-21, the longest read on every market page. The whole record is used when this instance holds it.
 */
async function tickerViews(sql: Sql, tickers: string[], now: number): Promise<Built> {
  if (built && now - built.at < BUILD_MS) return built;
  const want = [...new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))].sort();
  if (!want.length || want.length > SCOPED_TICKERS_MAX) return buildViews(sql, now);
  const key = want.join("|");
  const kept = scopedKept.get(key);
  if (kept && now - kept.at >= 0 && now - kept.at < BUILD_MS) return kept.run;
  const run = buildAll(sql, now, want);
  scopedKept.delete(key);
  scopedKept.set(key, { at: now, run });
  while (scopedKept.size > 40) scopedKept.delete(scopedKept.keys().next().value as string);
  // A failed read is asked again, never kept.
  run.catch(() => scopedKept.get(key)?.run === run && scopedKept.delete(key));
  return run;
}

async function buildAll(sql: Sql, now: number, only?: string[]): Promise<Built> {
  // tabs26: every read that needs nothing from another goes out together; they went one after the other.
  const [legsKv, comKv, daysKv, indexKv, refusal, shipped, trades, filings] = await Promise.all([
    readKv<StoredLegislators>(sql, LEGISLATORS_FEED),
    readKv<StoredCommittees>(sql, COMMITTEES_KEY),
    readKv<string[]>(sql, SEAT_DAYS_KEY),
    readKv<{ read: string }>(sql, INDEX_FEED),
    pausedHosts(sql, now),
    loadHistory(),
    only
      ? sql<Record<string, unknown>>`select * from congress_trades where ticker = any(${only}::text[]) order by filing_date desc, doc_id desc, n asc limit 20000`
      : sql<Record<string, unknown>>`select * from congress_trades order by filing_date desc, doc_id desc, n asc limit 20000`,
    only
      ? sql<FilingRow>`
      select doc_id, year, status, rows, bioguide, filer_last, filer_first, state_dst, filing_date from congress_filings
       where doc_id in (select doc_id from congress_trades where ticker = any(${only}::text[]))`
      : sql<FilingRow>`
      select doc_id, year, status, rows, bioguide, filer_last, filer_first, state_dst, filing_date from congress_filings`,
  ]);
  const legs = new Map((legsKv?.value.members ?? []).map((l) => [l.bioguide, l]));
  const names = new Map<string, string>(Object.entries(shipped?.committeeNames ?? {}));
  for (const c of comKv?.value.committees ?? []) {
    const full = c.name.replace(/^(House|Joint)\s+(Permanent\s+)?(Select\s+)?(Committee|Subcommittee)\s+on\s+(the\s+)?/i, "").trim();
    names.set(c.thomas_id, full);
    for (const s of c.subcommittees ?? []) names.set(`${c.thomas_id}${s.thomas_id}`, `${full}: ${s.name}`);
  }
  const days = daysKv?.value ?? [];
  // One read for every stored seat day (one is added each day the committees change), in the days' own order.
  const seatRows = days.length ? await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${days.map((d) => `congress-seats:${d}`)}::text[])` : [];
  const seatBy = new Map(seatRows.map((r) => [r.key, asJson<SeatSnapshot>(r.value)]));
  const snaps: SeatSnapshot[] = days.flatMap((d) => seatBy.get(`congress-seats:${d}`) ?? []);
  const { cheapUniverse } = await import("./cheap-universe-data.ts");
  const sectorOf = new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { sec: m.sec, ind: m.ind }]));
  // dataaudit5 D6: splits after a trade's price was read put today's price on another share basis; the stored closes
  // are divided by those splits' factors (split-after.ts). Marketstack's stored splits and the Dividends tab's Yahoo
  // splits; a ticker in neither keeps its stored close (no split known).
  const shippedRows = !shipped ? [] : only ? historyRecords({ ...shipped, rows: shipped.rows.filter((r) => r[4] != null && only.includes(r[4])) }) : historyRecords(shipped);
  // A report the database read wins whole, so a few stocks' record rows ask which of their reports it holds under any ticker.
  const dbDocs = new Set(
    only && shippedRows.length
      ? (await sql<{ doc_id: string }>`select distinct doc_id from congress_trades where doc_id = any(${[...new Set(shippedRows.map((h) => h.doc_id))]}::text[])`).map((d) => d.doc_id)
      : trades.map((t) => String(t.doc_id)),
  );
  // The shipped record's rows for reports the database has not read (a report the database read wins).
  const record: HistoryRecord[] = shippedRows.filter((h) => !dbDocs.has(h.doc_id));
  const splitsOf = new Map<string, SplitEvent[]>();
  try {
    // dataaudit7 A4: the shipped record's tickers too (their closes are split-adjusted from the record's pricesTo day).
    const tickers = [...new Set([...trades.map((t) => t.ticker), ...record.map((h) => h.ticker)].map((x) => (typeof x === "string" ? x.toUpperCase() : null)).filter((x): x is string => !!x))];
    if (tickers.length) {
      const rows = await sql<{ symbol: string; day: string; factor: number }>`
        select symbol, day::text as day, factor from marketstack_splits where symbol = any(${tickers}::text[]) and factor > 0
        union all
        select replace(p.symbol, '-', '.'), e->>'day', (e->>'ratio')::float8
          from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) e
          where replace(p.symbol, '-', '.') = any(${tickers}::text[])`;
      for (const r of rows) splitsOf.set(r.symbol.toUpperCase(), [...(splitsOf.get(r.symbol.toUpperCase()) ?? []), { day: String(r.day).slice(0, 10), factor: Number(r.factor) }]);
    }
  } catch {
    // no split store: the stored closes stand as read
  }
  const todayNy = newYorkNow(now).day;
  const yearOf = new Map(filings.map((f) => [f.doc_id, f.year]));
  type Raw = Record<string, unknown> & { who?: Who; why?: string | null; year?: number };
  const all: Array<{ t: Raw; source: "store" | "record" }> = [...trades.map((t) => ({ t: t as Raw, source: "store" as const })), ...record.map((h) => ({ t: h as unknown as Raw, source: "record" as const }))];

  const seatsOf = (bioguide: string, at: string): { list: Array<[string, string | null]>; day: string; exact: boolean; kind: "stored" | "mid-Congress" } | null => {
    const snap = snapshotAt(snaps, at, congressOf);
    if (snap) return { list: snap.snap.seats[bioguide] ?? [], day: snap.snap.day, exact: snap.exact, kind: "stored" };
    const h = shipped ? historySeats(shipped, bioguide, congressOf(at)) : null;
    return h ? { list: h.seats, day: h.day, exact: false, kind: "mid-Congress" } : null;
  };

  const views: TradeView[] = all.map(({ t, source }) => {
    const docId = String(t.doc_id);
    const bioguide = (t.bioguide as string | null) ?? null;
    const leg = bioguide ? legs.get(bioguide) ?? null : null;
    const past = bioguide && shipped ? shipped.members[bioguide] ?? null : null;
    const txDate = dayOf(t.tx_date);
    const disclosed = dayOf(t.filing_date)!;
    const at = txDate ?? disclosed;
    const snap = bioguide ? seatsOf(bioguide, at) : null;
    const rawSeats: Seat[] = snap ? snap.list.map(([code, title]) => ({ code, committee: code.slice(0, 4), name: names.get(code) ?? jurisdictionOf(code)?.name ?? committeeShort(code, code), title })) : [];
    const ticker = (t.ticker as string | null) ?? null;
    const sec = ticker ? sectorOf.get(ticker.toUpperCase()) ?? null : null;
    const tags = tagsFor(ticker, sec?.sec ?? null, sec?.ind ?? null);
    const over = new Set(overlapSeats(rawSeats, tags, String(t.asset_type)));
    const seats: SeatView[] = rawSeats.map((s) => ({ code: s.code, name: s.name, title: s.title, overlap: over.has(s.code), broad: !!jurisdictionOf(s.code)?.broad || !!(s.code === s.committee && jurisdictionOf(s.committee)?.broad), lead: isLeadSeat(s) }));
    const sd = stateDistrict(String(t.state_dst));
    const leadSeat = seats.find((s) => s.lead);
    const full = seats.filter((s) => s.code.length === 4);
    const description = (t.description as string | null) ?? null;
    const comments = (t.comments as string | null) ?? null;
    const subholdingOf = (t.subholding_of as string | null) ?? null;
    const chose = source === "record" ? { who: t.who as Who, why: (t.why as string | null) ?? null } : whoChose({ owner: String(t.owner), description, comments, subholdingOf });
    const lagDays = daysBetween(txDate, disclosed);
    const year = source === "record" ? Number(t.year) : yearOf.get(docId) ?? Number(disclosed.slice(0, 4));
    return {
      key: `${docId}:${t.n}`,
      docId,
      chamber: "house",
      bioguide,
      member: leg?.full ?? past?.[0] ?? String(t.filer).replace(/^Hon\.\s*/, ""),
      party: leg ? partyLetter(partyOn(leg, at)) : past?.[1] ?? "–",
      state: sd?.state ?? String(t.state_dst).slice(0, 2),
      district: String(t.state_dst),
      owner: String(t.owner),
      who: chose.who,
      whyManaged: chose.why,
      asset: String(t.asset),
      ticker,
      tickerFrom: (t.ticker_from as string | null) ?? null,
      assetType: String(t.asset_type),
      tx: String(t.tx),
      txDate,
      disclosed,
      lagDays,
      late: daysLate(lagDays),
      amount: String(t.amount),
      amountLo: t.amount_lo == null ? null : Number(t.amount_lo),
      amountHi: t.amount_hi == null ? null : Number(t.amount_hi),
      capGains: (t.cap_gains as boolean | null) ?? null,
      description,
      comments,
      subholdingOf,
      seats,
      seatsAsOf: snap?.day ?? null,
      seatsExact: snap?.exact ?? false,
      seatsKind: snap?.kind ?? null,
      committees: full.map((s) => committeeShort(s.code, s.name)).join(", "),
      committeesFull: full.map((s) => `${s.name}${s.title ? ` (${s.title})` : ""}`).join("; "),
      overlap: over.size > 0,
      overlapWords: overlapPhrase(rawSeats, over, tags),
      leadership: (leg ? leadershipOn(leg, at) : null) ?? (leadSeat ? `${leadSeat.title} of ${committeeShort(leadSeat.code, leadSeat.name)}` : null),
      sector: sec?.sec ?? null,
      industry: sec?.ind ?? null,
      tags,
      pxTrade: onTodaysBasis(t.px_trade == null ? null : Number(t.px_trade), ticker ? splitFactorAfter(splitsOf.get(ticker.toUpperCase()), rowReadDay(source, t.px_trade_at as string | Date | null, t.priced_at as string | Date | null, shipped?.pricesTo), todayNy) : 1),
      spyTrade: t.spy_trade == null ? null : Number(t.spy_trade),
      pxDisclosed: onTodaysBasis(t.px_disclosed == null ? null : Number(t.px_disclosed), ticker ? splitFactorAfter(splitsOf.get(ticker.toUpperCase()), rowReadDay(source, t.px_disclosed_at as string | Date | null, t.priced_at as string | Date | null, shipped?.pricesTo), todayNy) : 1),
      pxDisclosedDay: dayOf(t.px_disclosed_day),
      spyDisclosed: t.spy_disclosed == null ? null : Number(t.spy_disclosed),
      source,
      pdf: ptrUrl(year, docId),
    };
  });
  views.sort((a, b) => (a.disclosed !== b.disclosed ? (a.disclosed < b.disclosed ? 1 : -1) : a.docId !== b.docId ? (a.docId < b.docId ? 1 : -1) : Number(a.key.split(":")[1]) - Number(b.key.split(":")[1])));
  const count = (s: string) => filings.filter((f) => f.status === s).length;
  const stored = views.filter((v) => v.source === "store");
  const stockRows = stored.filter((v) => v.assetType === "stock");
  const meta: CongressMeta = {
    at: new Date(now).toISOString(),
    indexRead: indexKv?.value.read ?? null,
    membersRead: legsKv?.value.read ?? null,
    counts: {
      reports: filings.length,
      read: filings.filter((f) => f.status !== "pending" && f.status !== "history").length,
      text: count("text"),
      scanned: count("scanned"),
      unreadable: count("unreadable") + count("locked"),
      pending: count("pending"),
      missing: count("missing"),
      rows: stored.length,
      matchedReports: filings.filter((f) => f.status !== "pending" && f.status !== "history" && f.bioguide).length,
      tickers: new Set(stored.map((v) => v.ticker).filter(Boolean)).size,
      stockRows: stockRows.length,
      stockWithTicker: stockRows.filter((v) => v.ticker).length,
    },
    record: shipped ? { reports: shipped.counts.reports, text: shipped.counts.text, scanned: shipped.counts.scanned, rows: shipped.counts.rows, from: shipped.from, to: shipped.to, pricesTo: shipped.pricesTo, builtAt: shipped.builtAt } : null,
    total: {
      rows: views.length,
      buys: views.filter((v) => v.tx === "buy").length,
      sales: views.filter((v) => v.tx === "sell" || v.tx === "partial sale").length,
      withTicker: views.filter((v) => v.ticker).length,
      from: views.length ? views[views.length - 1].disclosed : null,
      to: views.length ? views[0].disclosed : null,
    },
    seatDays: days,
    refusal,
  };
  const scannedDb: ScannedView[] = filings
    .filter((f) => f.status === "scanned" || f.status === "unreadable" || f.status === "locked")
    .map((f) => {
      const leg = f.bioguide ? legs.get(f.bioguide) : null;
      return { docId: f.doc_id, member: leg?.full ?? `${f.filer_first} ${f.filer_last}`, state: f.state_dst, disclosed: dayOf(f.filing_date)!, status: f.status, pdf: ptrUrl(f.year, f.doc_id) };
    });
  // Only the whole record is kept as the record, and only it lists the scanned reports.
  if (only) return { at: now, meta, views, scanned: [], tickers: only };
  const seenScan = new Set(scannedDb.map((s) => s.docId));
  const scannedRecord: ScannedView[] = (shipped?.filings ?? [])
    .filter((f) => f[6] !== "t" && !seenScan.has(f[0]) && !dbDocs.has(f[0]))
    .map((f) => ({ docId: f[0], member: (f[5] && (legs.get(f[5])?.full ?? shipped?.members[f[5]]?.[0])) || f[2], state: f[3], disclosed: f[4], status: f[6] === "s" ? "scanned" : "unreadable", pdf: ptrUrl(f[1], f[0]) }));
  const scanned = [...scannedDb, ...scannedRecord].sort((a, b) => (a.disclosed < b.disclosed ? 1 : -1));
  built = { at: now, meta, views, scanned };
  return built;
}

/** Drops the cached rows (tests, and after a collector run). */
export function forgetViews(): void {
  built = null;
  building = null;
  scopedKept.clear();
  summaryKept.clear();
  leanKept = null;
}

// ------------------------------------------------------------------ what recent trades point to (congress-lean.ts)

/** The rows the score reads: buys and sales of stocks that carry a ticker (the "Stocks only" rows), each with its member key. */
export function leanRows(views: TradeView[]): LeanTrade[] {
  const out: LeanTrade[] = [];
  for (const v of views) {
    if (!v.ticker || v.assetType !== "stock" || !(v.tx === "buy" || v.tx === "sell" || v.tx === "partial sale")) continue;
    out.push({ member: v.bioguide ?? `${v.member}|${v.district}`, name: `${v.member} (${v.party})`, party: v.party, ticker: v.ticker, tx: v.tx, disclosed: v.disclosed, lagDays: v.lagDays, amountLo: v.amountLo, amountHi: v.amountHi, who: v.who, overlap: v.overlap, asset: v.asset, sector: v.sector, pxDisclosed: v.pxDisclosed, pxDisclosedDay: v.pxDisclosedDay, spyDisclosed: v.spyDisclosed });
  }
  return out;
}

type LeanBuilt = { built: number; asOf: string; all: StockLean[]; by: Map<string, StockLean>; members: Map<string, MemberLean>; rows: number };
let leanKept: LeanBuilt | null = null;

/** Every stock's score and every member's own reading as of today (New York), kept with the rows they came from. */
function leanOf(b: Built, now: number): LeanBuilt {
  const asOf = nyDay(now);
  // A few stocks' rows give those stocks' scores (each rests on its own stock's trades); never kept as everyone's.
  if (b.tickers) {
    const all = leanScores(leanRows(b.views), asOf);
    return { built: b.at, asOf, all, by: new Map(all.map((s) => [s.ticker, s])), members: new Map(), rows: 0 };
  }
  if (leanKept && leanKept.built === b.at && leanKept.asOf === asOf) return leanKept;
  const rows = leanRows(b.views);
  const all = leanScores(rows, asOf);
  const from = minusDays(asOf, LEAN_WINDOW);
  leanKept = { built: b.at, asOf, all, by: new Map(all.map((s) => [s.ticker, s])), members: memberLeans(rows, asOf), rows: rows.filter((r) => r.disclosed > from && r.disclosed <= asOf).length };
  return leanKept;
}

export type LeanFilters = {
  party?: string | null;
  /** A full committee's code: only members with a seat on it (or one of its subcommittees) at the trade date. */
  committee?: string | null;
  /** Only trades the member, the spouse or both chose (no managed accounts, no dependent children). */
  ownOnly?: boolean;
  /** At least this many members on the list's side in the 90 days. */
  minMembers?: number | null;
  /** At least this many dollars (band midpoints) on the list's side in the 90 days. */
  minDollars?: number | null;
  sector?: string | null;
};

export type CongressLean = {
  /** The day the windows end on (today in New York) and when the rows were last put together. */
  asOf: string;
  builtAt: string;
  thisYear: number;
  version: number;
  /** Stocks with a score, and the rows made public in the 90 days that were counted. */
  scored: number;
  rows: number;
  /** The newest disclosure in the stored rows (how fresh the record is). */
  newest: string | null;
  /** True when a filter is on: the lists are then a filtered view, not the tested ranking. */
  filtered: boolean;
  bought: StockLean[];
  sold: StockLean[];
  sectors: string[];
  /** The forward record's counts (register 2026-12-12-congress-lean-forward); null when it could not be read. */
  record: LeanTally | null;
};

/** "Most bought by House members lately" and "most sold lately": the top 10 of each by the score, optionally on a filtered view. */
export async function loadCongressLeanFrom(sql: Sql, f: LeanFilters = {}, now = Date.now()): Promise<CongressLean> {
  const b = await buildViews(sql, now);
  const base = leanOf(b, now);
  const cut = !!(f.party || f.committee || f.ownOnly);
  const views = cut ? b.views.filter((v) => (!f.party || v.party === f.party) && (!f.committee || v.seats.some((s) => s.code === f.committee || s.code.slice(0, 4) === f.committee)) && (!f.ownOnly || v.who === "own" || v.who === "spouse" || v.who === "joint")) : b.views;
  const all = cut ? leanScores(leanRows(views), base.asOf) : base.all;
  const minM = f.minMembers != null && f.minMembers > 1 ? f.minMembers : 0;
  const minD = f.minDollars != null && f.minDollars > 0 ? f.minDollars : 0;
  const inSector = all.filter((s) => !f.sector || s.sector === f.sector);
  const lists = leanLists(inSector.filter((s) => (s.score > 0 ? s.buyers >= minM && s.buyMid >= minD : s.sellers >= minM && s.sellMid >= minD)), 10);
  return {
    asOf: base.asOf,
    builtAt: b.meta.at,
    thisYear: nyYear(now),
    version: LEAN_VERSION,
    scored: all.length,
    rows: base.rows,
    newest: b.meta.total.to,
    filtered: cut || !!minM || !!minD || !!f.sector,
    bought: lists.bought,
    sold: lists.sold,
    sectors: [...new Set(base.all.map((s) => s.sector).filter((x): x is string => !!x))].sort(),
    record: await (await import("./congress-lean-forward.server.ts")).readLeanTally(sql),
  };
}

const isSale = (tx: string) => tx === "sell" || tx === "partial sale";

export function filterViews(views: TradeView[], f: CongressFilters): TradeView[] {
  const q = (f.q ?? "").trim().toLowerCase();
  const ticker = (f.ticker ?? "").trim().toUpperCase();
  return views.filter((v) => {
    if (!f.allAssets && !v.ticker) return false;
    if (f.party && v.party !== f.party) return false;
    if (f.member && v.bioguide !== f.member) return false;
    if (f.committee && !v.seats.some((s) => s.code === f.committee || s.code.slice(0, 4) === f.committee)) return false;
    if (f.buysOnly && v.tx !== "buy") return false;
    if (f.tx === "buy" && v.tx !== "buy") return false;
    if (f.tx === "sell" && !isSale(v.tx)) return false;
    if (f.tx === "other" && (v.tx === "buy" || isSale(v.tx))) return false;
    if (f.assetType && v.assetType !== f.assetType) return false;
    if (f.who && v.who !== f.who) return false;
    if (f.lateOnly && v.late == null) return false;
    if (f.fastOnly && !(v.lagDays != null && v.lagDays >= 0 && v.lagDays <= FAST_DAYS)) return false;
    if (f.overlapOnly && !v.overlap) return false;
    if (ticker && v.ticker !== ticker) return false;
    if (f.amountMin != null && (v.amountLo ?? 0) < f.amountMin) return false;
    if (f.from && v.disclosed < f.from) return false;
    if (f.to && v.disclosed > f.to) return false;
    if (q && !`${v.member} ${v.asset} ${v.ticker ?? ""} ${v.district} ${v.description ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Who chose each of these trades. */
export function whoSplit(views: ReadonlyArray<{ who: Who }>): WhoSplit {
  const s = emptySplit();
  for (const v of views) s[v.who]++;
  return s;
}

/** New York calendar year of a time. */
const nyYear = (ms: number) => Number(nyDay(ms).slice(0, 4));

export async function loadCongressPageFrom(sql: Sql, f: CongressFilters, now = Date.now()): Promise<CongressPage> {
  const b = f.panel && f.ticker ? await tickerViews(sql, [f.ticker], now) : await buildViews(sql, now);
  const hits = filterViews(b.views, f);
  const offset = Math.max(0, Math.trunc(f.offset ?? 0));
  const limit = Math.min(200, Math.max(1, Math.trunc(f.limit ?? 60)));
  const hidden = f.allAssets ? 0 : filterViews(b.views, { ...f, allAssets: true }).length - hits.length;
  const byMember = new Map<string, { bioguide: string; name: string; party: string; state: string; trades: number }>();
  for (const v of b.views) {
    if (!v.bioguide) continue;
    const m = byMember.get(v.bioguide) ?? { bioguide: v.bioguide, name: v.member, party: v.party, state: v.district, trades: 0 };
    m.trades++;
    byMember.set(v.bioguide, m);
  }
  const committees = new Map<string, string>();
  for (const v of b.views) for (const s of v.seats) if (s.code.length === 4) committees.set(s.code, s.name);
  const rows = hits.slice(offset, offset + limit);
  return {
    meta: b.meta,
    rows,
    total: hits.length,
    hidden,
    split: whoSplit(hits),
    thisYear: nyYear(now),
    members: [...byMember.values()].sort((a, c) => a.name.localeCompare(c.name)),
    committees: [...committees].map(([code, name]) => ({ code, name, short: committeeShort(code, name) })).sort((a, c) => a.short.localeCompare(c.short)),
    scanned: b.scanned.slice(0, 40),
    leans: briefsFor(leanOf(b, now), rows.map((v) => v.ticker)),
    leanAsOf: nyDay(now),
  };
}

function briefsFor(base: LeanBuilt, tickers: Array<string | null>): Record<string, LeanBrief> {
  const out: Record<string, LeanBrief> = {};
  for (const t of tickers) {
    const s = t ? base.by.get(t) : null;
    if (t && s) out[t] = leanBrief(s);
  }
  return out;
}

// ------------------------------------------------------------------ one stock, one member

export type StockMemberRow = { key: string; bioguide: string | null; name: string; party: string; state: string; buys: number; sells: number; net: number; first: string; last: string; split: WhoSplit };

export type CongressStock = {
  ticker: string;
  asset: string;
  sector: string | null;
  industry: string | null;
  total: number;
  buys: number;
  sells: number;
  first: string | null;
  last: string | null;
  split: WhoSplit;
  members: StockMemberRow[];
  /** Disclosure days with how many buys and sales were made public that day (for the chart's marks). */
  marks: Array<{ day: string; buys: number; sells: number }>;
  rows: TradeView[];
  thisYear: number;
  /** What members' recent trades point to in this stock (null: none made public in the last 90 days), and its as-of day. */
  lean: StockLean | null;
  leanAsOf: string;
};

/** Every member who traded one stock: net buys and sales, first and last disclosure, and the marks for its chart. */
export async function loadCongressStockFrom(sql: Sql, ticker: string, now = Date.now()): Promise<CongressStock> {
  const b = await tickerViews(sql, [ticker], now);
  const t = ticker.trim().toUpperCase();
  const rows = b.views.filter((v) => v.ticker === t);
  const by = new Map<string, StockMemberRow>();
  const marks = new Map<string, { day: string; buys: number; sells: number }>();
  for (const v of rows) {
    const k = v.bioguide ?? `${v.member}|${v.district}`;
    const m = by.get(k) ?? { key: k, bioguide: v.bioguide, name: v.member, party: v.party, state: v.state, buys: 0, sells: 0, net: 0, first: v.disclosed, last: v.disclosed, split: emptySplit() };
    if (v.tx === "buy") m.buys++;
    if (isSale(v.tx)) m.sells++;
    m.net = m.buys - m.sells;
    if (v.disclosed < m.first) m.first = v.disclosed;
    if (v.disclosed > m.last) m.last = v.disclosed;
    m.split[v.who]++;
    by.set(k, m);
    if (v.tx === "buy" || isSale(v.tx)) {
      const mk = marks.get(v.disclosed) ?? { day: v.disclosed, buys: 0, sells: 0 };
      if (v.tx === "buy") mk.buys++;
      else mk.sells++;
      marks.set(v.disclosed, mk);
    }
  }
  const first = rows.length ? rows[rows.length - 1].disclosed : null;
  return {
    ticker: t,
    asset: rows[0]?.asset ?? t,
    sector: rows[0]?.sector ?? null,
    industry: rows[0]?.industry ?? null,
    total: rows.length,
    buys: rows.filter((v) => v.tx === "buy").length,
    sells: rows.filter((v) => isSale(v.tx)).length,
    first,
    last: rows[0]?.disclosed ?? null,
    split: whoSplit(rows),
    members: [...by.values()].sort((a, c) => c.buys + c.sells - (a.buys + a.sells) || (a.last < c.last ? 1 : -1)),
    marks: [...marks.values()].sort((a, c) => (a.day < c.day ? -1 : 1)),
    rows: rows.slice(0, 300),
    thisYear: nyYear(now),
    lean: leanOf(b, now).by.get(t) ?? null,
    leanAsOf: nyDay(now),
  };
}

export type CongressMember = {
  bioguide: string;
  name: string;
  party: string;
  state: string;
  district: string;
  /** Full committees at the newest trade, short and full names. */
  committees: Array<{ code: string; short: string; name: string; title: string | null }>;
  seatsAsOf: string | null;
  trades: number;
  buys: number;
  sells: number;
  /** Trades disclosed past the 45-day limit, and their share of trades with a trade date. */
  late: number;
  lateShare: number | null;
  /** Median days from trade to disclosure. */
  medianLag: number | null;
  managedShare: number | null;
  split: WhoSplit;
  first: string | null;
  last: string | null;
  tickers: number;
  /** What this member's own trades made public in the last 90 days point to (null: none), and its as-of day. */
  recent: MemberLean | null;
  recentAsOf: string;
};

/** One member's profile card from every stored trade. Null when the member has none. */
export async function loadCongressMemberFrom(sql: Sql, bioguide: string, now = Date.now()): Promise<CongressMember | null> {
  const b = await buildViews(sql, now);
  const rows = b.views.filter((v) => v.bioguide === bioguide);
  if (!rows.length) return null;
  const top = rows[0];
  const dated = rows.filter((v) => v.lagDays != null && v.lagDays >= 0);
  const late = rows.filter((v) => v.late != null).length;
  const split = whoSplit(rows);
  return {
    bioguide,
    name: top.member,
    party: top.party,
    state: top.state,
    district: top.district,
    committees: top.seats.filter((s) => s.code.length === 4).map((s) => ({ code: s.code, short: committeeShort(s.code, s.name), name: s.name, title: s.title })),
    seatsAsOf: top.seatsAsOf,
    trades: rows.length,
    buys: rows.filter((v) => v.tx === "buy").length,
    sells: rows.filter((v) => isSale(v.tx)).length,
    late,
    lateShare: dated.length ? late / dated.length : null,
    medianLag: median(dated.map((v) => v.lagDays!)),
    managedShare: rows.length ? split.managed / rows.length : null,
    split,
    first: rows[rows.length - 1].disclosed,
    last: top.disclosed,
    tickers: new Set(rows.map((v) => v.ticker).filter(Boolean)).size,
    recent: leanOf(b, now).members.get(bioguide) ?? null,
    recentAsOf: nyDay(now),
  };
}

export type CongressBuy = { count: number; last: { member: string; party: string; disclosed: string; amount: string; overlap: boolean } };

/** Per stock: member BUYS disclosed in the last `days` days (default 90), with the newest. */
export async function congressBuysFrom(sql: Sql, symbols: string[], days = 90, now = Date.now()): Promise<Record<string, CongressBuy | null>> {
  const b = await buildViews(sql, now);
  const since = new Date(now - days * DAY_MS).toISOString().slice(0, 10);
  const want = new Set(symbols.map((s) => s.toUpperCase()));
  const out: Record<string, CongressBuy | null> = Object.fromEntries([...want].map((s) => [s, null]));
  for (const v of b.views) {
    if (v.tx !== "buy" || !v.ticker || v.disclosed < since) continue;
    const t = v.ticker.toUpperCase();
    if (!want.has(t)) continue;
    const cur = out[t];
    if (!cur) out[t] = { count: 1, last: { member: v.member, party: v.party, disclosed: v.disclosed, amount: v.amount, overlap: v.overlap } };
    else cur.count++;
  }
  return out;
}

/** The index filings parsed from a zip's TXT (exported for the history script and tests). */
export function filingsFromZip(zip: Uint8Array, year: number): IndexFiling[] {
  const txt = unzipEntry(zip, `${year}FD.txt`);
  return txt ? parseHouseIndex(new TextDecoder("utf-8").decode(txt)).filter((f) => f.filingType === "P") : [];
}

// ------------------------------------------------------------------ the views beyond the list (congress-signals.ts)

/** Most bought and sold in a window: by how many members, and by the amount ranges added up (low and high ends). */
export type MostTraded = {
  days: number;
  from: string;
  trades: number;
  split: WhoSplit;
  byMembers: { bought: StockSum[]; sold: StockSum[] };
  byAmount: { bought: StockSum[]; sold: StockSum[] };
};

export type MemberRow = MemberSum & { state: string; late: number; maxLate: number | null; lateShare: number | null; managed: number; split: WhoSplit; /** Their own trades made public in the last 90 days (null: none). */ recent: MemberLean | null };

export type LateRow = { key: string; bioguide: string | null; name: string; party: string; district: string; late: number; trades: number; medianLate: number | null; maxLate: number; newest: string };

export type CongressSummary = {
  meta: CongressMeta;
  /** The day the windows end on (today in New York). */
  asOf: string;
  thisYear: number;
  /** Who chose every stored trade. */
  split: WhoSplit;
  /** Kept for older callers: the 30-day window's lists by members. */
  month: { from: string; bought: StockSum[]; sold: StockSum[] };
  windows: MostTraded[];
  stocks: { from: string; rows: StockSum[]; total: number; split: WhoSplit };
  members: MemberRow[];
  committees: GroupSum[];
  sectors: GroupSum[];
  clusters: Cluster[];
  late: { rows: LateRow[]; trades: number; dated: number; members: number };
  /** What members' recent trades point to, for the stocks in `stocks.rows` (a stock with nothing in 90 days has none). */
  leans: Record<string, LeanBrief>;
};

const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
const summaryKept = new Map<string, { at: number; built: number; s: CongressSummary }>();

/** Sums over trades disclosed from `since` (clusters need the 60 days before it too, as their pool). */
function sumsFrom(views: TradeView[], since: string): StockSum[] {
  const pool = minusDays(since, 60);
  return stockSums(views.filter((v) => v.disclosed >= pool), since);
}

/** By stock (last `days`), by member, by committee and sector, most bought and sold over 30 and 90 days, late filers and clusters. */
export async function loadCongressSummaryFrom(sql: Sql, opts: { days?: number; now?: number } = {}): Promise<CongressSummary> {
  const now = opts.now ?? Date.now();
  const b = await buildViews(sql, now);
  const days = Math.min(3650, Math.max(7, Math.trunc(opts.days ?? 90)));
  const cacheKey = `${days}|${nyDay(now)}`;
  const kept = summaryKept.get(cacheKey);
  if (kept && kept.built === b.at && now - kept.at < BUILD_MS) return kept.s;
  const asOf = nyDay(now);
  const lean = leanOf(b, now);
  const from = minusDays(asOf, days);
  const stocks = sumsFrom(b.views, from).sort((a, c) => c.buys + c.sells - (a.buys + a.sells) || (a.last < c.last ? 1 : -1));
  const windows: MostTraded[] = [30, 90].map((w) => {
    const since = minusDays(asOf, w);
    const sums = sumsFrom(b.views, since);
    const inWindow = b.views.filter((v) => v.disclosed >= since && v.ticker);
    const amt = (s: StockSum, side: "buy" | "sell") => (side === "buy" ? s.buyFloor + s.buyCeil : s.sellFloor + s.sellCeil);
    return {
      days: w,
      from: since,
      trades: inWindow.length,
      split: whoSplit(inWindow),
      byMembers: mostTraded(sums, 10),
      byAmount: {
        bought: sums.filter((s) => s.buys > 0).sort((a, c) => amt(c, "buy") - amt(a, "buy") || c.buys - a.buys).slice(0, 10),
        sold: sums.filter((s) => s.sells > 0).sort((a, c) => amt(c, "sell") - amt(a, "sell") || c.sells - a.sells).slice(0, 10),
      },
    };
  });
  const clusters = sumsFrom(b.views, minusDays(asOf, 365))
    .map((s) => s.cluster)
    .filter((c): c is Cluster => !!c)
    .sort((a, c) => (a.day < c.day ? 1 : -1));
  // Per member: lateness and who chose.
  const extra = new Map<string, { late: number[]; dated: number; split: WhoSplit; state: string }>();
  for (const v of b.views) {
    const k = v.bioguide ?? `${v.member}|${v.district}`;
    const e = extra.get(k) ?? { late: [], dated: 0, split: emptySplit(), state: v.state };
    if (v.late != null) e.late.push(v.late);
    if (v.lagDays != null && v.lagDays >= 0) e.dated++;
    e.split[v.who]++;
    extra.set(k, e);
  }
  const members: MemberRow[] = memberSums(b.views)
    .map((m) => {
      const e = extra.get(m.key)!;
      return { ...m, state: e.state, late: e.late.length, maxLate: e.late.length ? Math.max(...e.late) : null, lateShare: e.dated ? e.late.length / e.dated : null, managed: e.split.managed, split: e.split, recent: lean.members.get(m.key) ?? null };
    })
    .sort((a, c) => c.trades - a.trades || a.name.localeCompare(c.name));
  const late: LateRow[] = members
    .filter((m) => m.late > 0)
    .map((m) => {
      const mine = b.views.filter((v) => (v.bioguide ?? `${v.member}|${v.district}`) === m.key && v.late != null);
      return { key: m.key, bioguide: m.bioguide, name: m.name, party: m.party, district: m.district, late: m.late, trades: m.trades, medianLate: median(mine.map((v) => v.late!)), maxLate: m.maxLate ?? 0, newest: mine.reduce((a, v) => (v.disclosed > a ? v.disclosed : a), "") };
    })
    .sort((a, c) => c.late - a.late || c.maxLate - a.maxLate);
  const s: CongressSummary = {
    meta: b.meta,
    asOf,
    thisYear: nyYear(now),
    split: whoSplit(b.views),
    month: { from: windows[0].from, bought: windows[0].byMembers.bought, sold: windows[0].byMembers.sold },
    windows,
    stocks: { from, rows: stocks.slice(0, 80), total: stocks.length, split: whoSplit(b.views.filter((v) => v.ticker && v.disclosed >= from)) },
    members,
    committees: groupSums(b.views, "committee"),
    sectors: groupSums(b.views, "sector"),
    clusters: clusters.slice(0, 30),
    late: { rows: late, trades: b.views.filter((v) => v.late != null).length, dated: b.views.filter((v) => v.lagDays != null && v.lagDays >= 0).length, members: late.length },
    leans: briefsFor(lean, stocks.slice(0, 80).map((x) => x.ticker)),
  };
  summaryKept.set(cacheKey, { at: now, built: b.at, s });
  return s;
}

/** The legal limit the late list uses, for the page's words. */
export const LATE_LIMIT_DAYS = LEGAL_DAYS;
/** The order the page shows who-chose groups in. */
export const WHO_GROUPS = WHO_ORDER;

/** Per stock: distinct members buying and selling in the last `days` (default 90); null when nobody traded it. */
export async function congressActivityFrom(sql: Sql, symbols: string[], days = 90, now = Date.now()): Promise<Record<string, StockActivity | null>> {
  const b = await tickerViews(sql, symbols, now);
  const today = nyDay(now);
  const want = [...new Set(symbols.map((s) => s.toUpperCase()))];
  const since = minusDays(today, days);
  const recent = b.views.filter((v) => v.ticker && v.disclosed >= since && want.includes(v.ticker.toUpperCase()));
  const out: Record<string, StockActivity | null> = {};
  for (const s of want) {
    const a = stockActivity(recent, s, today, days);
    out[s] = a.buyers || a.sellers ? a : null;
  }
  return out;
}
