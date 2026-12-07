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
// The Senate is NOT read (see SENATE_LINE in congress-trades.ts); senateReader below is the seam for it.
//
// STORED. Tables congress_filings and congress_trades (migrations/0029; spy_trade from 0044). kv: "feed:congress-house-index" (the last
// index read: counts and time), "feed:congress-legislators" (House members, compact), "congress-committees" (names),
// "congress-seats:<day>" snapshots and "congress-seats-days" (their list), "congress-refusal".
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
import { nextSession } from "./nyse-calendar.ts";
import { FAST_DAYS, groupSums, memberSums, mostTraded, stockActivity, stockSums, type Cluster, type GroupSum, type MemberSum, type StockActivity, type StockSum } from "./congress-signals.ts";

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
type StoredLegislators = { read: string; at: number; members: Legislator[] };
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
    if (!kept || now() - Date.parse(kept.at) >= LEGISLATORS_EVERY_MS) {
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
          await writeKv(sql, LEGISLATORS_FEED, { read, at: now(), members } satisfies StoredLegislators);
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

  // 3. New PDFs, newest first.
  let read = 0;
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

/** Fills px_trade, spy_trade, px_disclosed and spy_disclosed for trades with a ticker and no price yet. */
async function priceTrades(sql: Sql, sparkImpl: Spark | undefined, now: () => number): Promise<string> {
  const rows = await sql<{ y: unknown }>`select key as y from kv where key = any(${YAHOO_REFUSAL_KEYS}::text[]) and at > now() - interval '1 day'`.catch(() => [] as Array<{ y: unknown }>);
  if (rows.length) return `prices paused (a Yahoo refusal is on record within the day: ${rows.map((r) => String(r.y)).join(", ")})`;
  const todo = await sql<{ ticker: string }>`
    select ticker from congress_trades
    where ticker is not null and asset_type in ('stock', 'option', 'fund') and (px_trade is null or px_disclosed is null or (spy_trade is null and tx_date is not null))
      and (priced_at is null or priced_at < now() - interval '1 day') and filing_date > now() - interval '700 days'
    group by ticker order by max(filing_date) desc limit ${PRICE_SYMBOLS}`;
  if (!todo.length) return "prices: none due";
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
  const closeOn = (s: { days: string[]; closes: number[] } | null | undefined, day: string | null, after = false): { day: string; close: number } | null => {
    if (!s || !day) return null;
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
      await sql`update congress_trades set px_trade = coalesce(px_trade, ${pt?.close ?? null}), spy_trade = coalesce(spy_trade, ${st && pt && st.day === pt.day ? st.close : null}), px_disclosed = coalesce(px_disclosed, ${pd?.close ?? null}), px_disclosed_day = coalesce(px_disclosed_day, ${pd?.day ?? null}), spy_disclosed = coalesce(spy_disclosed, ${sp && pd && sp.day === pd.day ? sp.close : null}), priced_at = now() where doc_id = ${r.doc_id} and n = ${r.n}`;
      if (pt || pd) priced++;
    }
  }
  return `prices: ${priced} trades priced over ${todo.length} tickers`;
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

/** The Senate's reader: not built. Accepting the Senate eFD terms is the owner's decision (see SENATE_LINE). */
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
  asset: string;
  ticker: string | null;
  tickerFrom: string | null;
  assetType: string;
  tx: string;
  txDate: string | null;
  disclosed: string;
  lagDays: number | null;
  amount: string;
  amountLo: number | null;
  capGains: boolean | null;
  description: string | null;
  comments: string | null;
  subholdingOf: string | null;
  seats: SeatView[];
  /** The seat snapshot used: its day, and whether it stood on the trade date (false: the earliest kept copy). */
  seatsAsOf: string | null;
  seatsExact: boolean;
  overlap: boolean;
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
  pdf: string;
};

export type ScannedView = { docId: string; member: string; state: string; disclosed: string; status: string; pdf: string };

export type CongressMeta = {
  at: string;
  indexRead: string | null;
  membersRead: string | null;
  counts: { reports: number; read: number; text: number; scanned: number; unreadable: number; pending: number; missing: number; rows: number; matchedReports: number; tickers: number; stockRows: number; stockWithTicker: number };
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
  /** Disclosed within FAST_DAYS of the trade. */
  fastOnly?: boolean;
  overlapOnly?: boolean;
  ticker?: string | null;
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
  members: Array<{ bioguide: string; name: string; party: string; state: string; trades: number }>;
  committees: Array<{ code: string; name: string }>;
  scanned: ScannedView[];
};

type Built = { at: number; meta: CongressMeta; views: TradeView[]; scanned: ScannedView[] };
let built: Built | null = null;
const BUILD_MS = 5 * 60_000;

/** Every stored trade as page rows (cached five minutes per server instance). */
export async function buildViews(sql: Sql, now = Date.now()): Promise<Built> {
  if (built && now - built.at < BUILD_MS) return built;
  const [legsKv, comKv, daysKv, indexKv, refusal] = await Promise.all([
    readKv<StoredLegislators>(sql, LEGISLATORS_FEED),
    readKv<StoredCommittees>(sql, COMMITTEES_KEY),
    readKv<string[]>(sql, SEAT_DAYS_KEY),
    readKv<{ read: string }>(sql, INDEX_FEED),
    pausedHosts(sql, now),
  ]);
  const legs = new Map((legsKv?.value.members ?? []).map((l) => [l.bioguide, l]));
  const names = new Map<string, string>();
  for (const c of comKv?.value.committees ?? []) {
    const full = c.name.replace(/^(House|Joint)\s+(Permanent\s+)?(Select\s+)?(Committee|Subcommittee)\s+on\s+(the\s+)?/i, "").trim();
    names.set(c.thomas_id, full);
    for (const s of c.subcommittees ?? []) names.set(`${c.thomas_id}${s.thomas_id}`, `${full}: ${s.name}`);
  }
  const days = daysKv?.value ?? [];
  const snaps: SeatSnapshot[] = [];
  for (const d of days) {
    const s = await readKv<SeatSnapshot>(sql, `congress-seats:${d}`);
    if (s) snaps.push(s.value);
  }
  const { cheapUniverse } = await import("./cheap-universe-data.ts");
  const sectorOf = new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), { sec: m.sec, ind: m.ind }]));
  const trades = await sql<Record<string, unknown>>`select * from congress_trades order by filing_date desc, doc_id desc, n asc limit 20000`;
  const filings = await sql<{ doc_id: string; year: number; status: string; rows: number; bioguide: string | null; filer_last: string; filer_first: string; state_dst: string; filing_date: unknown }>`
    select doc_id, year, status, rows, bioguide, filer_last, filer_first, state_dst, filing_date from congress_filings`;
  const yearOf = new Map(filings.map((f) => [f.doc_id, f.year]));
  const views: TradeView[] = trades.map((t) => {
    const docId = String(t.doc_id);
    const bioguide = (t.bioguide as string | null) ?? null;
    const leg = bioguide ? legs.get(bioguide) ?? null : null;
    const txDate = dayOf(t.tx_date);
    const disclosed = dayOf(t.filing_date)!;
    const at = txDate ?? disclosed;
    const snap = bioguide ? snapshotAt(snaps, at, congressOf) : null;
    const rawSeats: Seat[] = bioguide && snap ? (snap.snap.seats[bioguide] ?? []).map(([code, title]) => ({ code, committee: code.slice(0, 4), name: names.get(code) ?? jurisdictionOf(code)?.name ?? code, title })) : [];
    const ticker = (t.ticker as string | null) ?? null;
    const sec = ticker ? sectorOf.get(ticker.toUpperCase()) ?? null : null;
    const tags = tagsFor(ticker, sec?.sec ?? null, sec?.ind ?? null);
    const over = new Set(overlapSeats(rawSeats, tags, String(t.asset_type)));
    const seats: SeatView[] = rawSeats.map((s) => ({ code: s.code, name: s.name, title: s.title, overlap: over.has(s.code), broad: !!jurisdictionOf(s.code)?.broad || !!(s.code === s.committee && jurisdictionOf(s.committee)?.broad), lead: isLeadSeat(s) }));
    const sd = stateDistrict(String(t.state_dst));
    const leadSeat = seats.find((s) => s.lead);
    return {
      key: `${docId}:${t.n}`,
      docId,
      chamber: "house",
      bioguide,
      member: leg?.full ?? String(t.filer).replace(/^Hon\.\s*/, ""),
      party: leg ? partyLetter(partyOn(leg, at)) : "–",
      state: sd?.state ?? String(t.state_dst).slice(0, 2),
      district: String(t.state_dst),
      owner: String(t.owner),
      asset: String(t.asset),
      ticker,
      tickerFrom: (t.ticker_from as string | null) ?? null,
      assetType: String(t.asset_type),
      tx: String(t.tx),
      txDate,
      disclosed,
      lagDays: daysBetween(txDate, disclosed),
      amount: String(t.amount),
      amountLo: t.amount_lo == null ? null : Number(t.amount_lo),
      capGains: (t.cap_gains as boolean | null) ?? null,
      description: (t.description as string | null) ?? null,
      comments: (t.comments as string | null) ?? null,
      subholdingOf: (t.subholding_of as string | null) ?? null,
      seats,
      seatsAsOf: snap?.snap.day ?? null,
      seatsExact: snap?.exact ?? false,
      overlap: over.size > 0,
      leadership: (leg ? leadershipOn(leg, at) : null) ?? (leadSeat ? `${leadSeat.title} of ${leadSeat.name}` : null),
      sector: sec?.sec ?? null,
      industry: sec?.ind ?? null,
      tags,
      pxTrade: t.px_trade == null ? null : Number(t.px_trade),
      spyTrade: t.spy_trade == null ? null : Number(t.spy_trade),
      pxDisclosed: t.px_disclosed == null ? null : Number(t.px_disclosed),
      pxDisclosedDay: dayOf(t.px_disclosed_day),
      spyDisclosed: t.spy_disclosed == null ? null : Number(t.spy_disclosed),
      pdf: ptrUrl(yearOf.get(docId) ?? Number(disclosed.slice(0, 4)), docId),
    };
  });
  const count = (s: string) => filings.filter((f) => f.status === s).length;
  const stockRows = views.filter((v) => v.assetType === "stock");
  const meta: CongressMeta = {
    at: new Date(now).toISOString(),
    indexRead: indexKv?.value.read ?? null,
    membersRead: legsKv?.value.read ?? null,
    counts: {
      reports: filings.length,
      read: filings.filter((f) => f.status !== "pending").length,
      text: count("text"),
      scanned: count("scanned"),
      unreadable: count("unreadable") + count("locked"),
      pending: count("pending"),
      missing: count("missing"),
      rows: views.length,
      matchedReports: filings.filter((f) => f.status !== "pending" && f.bioguide).length,
      tickers: new Set(views.map((v) => v.ticker).filter(Boolean)).size,
      stockRows: stockRows.length,
      stockWithTicker: stockRows.filter((v) => v.ticker).length,
    },
    seatDays: days,
    refusal,
  };
  const scanned: ScannedView[] = filings
    .filter((f) => f.status === "scanned" || f.status === "unreadable" || f.status === "locked")
    .map((f) => {
      const leg = f.bioguide ? legs.get(f.bioguide) : null;
      return { docId: f.doc_id, member: leg?.full ?? `${f.filer_first} ${f.filer_last}`, state: f.state_dst, disclosed: dayOf(f.filing_date)!, status: f.status, pdf: ptrUrl(f.year, f.doc_id) };
    })
    .sort((a, b) => (a.disclosed < b.disclosed ? 1 : -1));
  built = { at: now, meta, views, scanned };
  return built;
}

/** Drops the cached rows (tests, and after a collector run). */
export function forgetViews(): void {
  built = null;
}

export function filterViews(views: TradeView[], f: CongressFilters): TradeView[] {
  const q = (f.q ?? "").trim().toLowerCase();
  const ticker = (f.ticker ?? "").trim().toUpperCase();
  return views.filter((v) => {
    if (f.party && v.party !== f.party) return false;
    if (f.member && v.bioguide !== f.member) return false;
    if (f.committee && !v.seats.some((s) => s.code === f.committee || s.code.slice(0, 4) === f.committee)) return false;
    if (f.buysOnly && v.tx !== "buy") return false;
    if (f.tx === "buy" && v.tx !== "buy") return false;
    if (f.tx === "sell" && v.tx !== "sell" && v.tx !== "partial sale") return false;
    if (f.tx === "other" && (v.tx === "buy" || v.tx === "sell" || v.tx === "partial sale")) return false;
    if (f.assetType && v.assetType !== f.assetType) return false;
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

export async function loadCongressPageFrom(sql: Sql, f: CongressFilters): Promise<CongressPage> {
  const b = await buildViews(sql);
  const hits = filterViews(b.views, f);
  const offset = Math.max(0, Math.trunc(f.offset ?? 0));
  const limit = Math.min(200, Math.max(1, Math.trunc(f.limit ?? 60)));
  const byMember = new Map<string, { bioguide: string; name: string; party: string; state: string; trades: number }>();
  for (const v of b.views) {
    if (!v.bioguide) continue;
    const m = byMember.get(v.bioguide) ?? { bioguide: v.bioguide, name: v.member, party: v.party, state: v.district, trades: 0 };
    m.trades++;
    byMember.set(v.bioguide, m);
  }
  const committees = new Map<string, string>();
  for (const v of b.views) for (const s of v.seats) if (s.code.length === 4) committees.set(s.code, s.name);
  return {
    meta: b.meta,
    rows: hits.slice(offset, offset + limit),
    total: hits.length,
    members: [...byMember.values()].sort((a, c) => a.name.localeCompare(c.name)),
    committees: [...committees].map(([code, name]) => ({ code, name })).sort((a, c) => a.name.localeCompare(c.name)),
    scanned: b.scanned.slice(0, 40),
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

export type CongressSummary = {
  meta: CongressMeta;
  /** The day the windows end on (today in New York, or the newest disclosure when the rows are older). */
  asOf: string;
  month: { from: string; bought: StockSum[]; sold: StockSum[] };
  stocks: { from: string; rows: StockSum[]; total: number };
  members: MemberSum[];
  committees: GroupSum[];
  sectors: GroupSum[];
  clusters: Cluster[];
};

const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);

/** By stock (last `days`), by member, by committee and sector, most bought and sold this month, and recent clusters. */
export async function loadCongressSummaryFrom(sql: Sql, opts: { days?: number; now?: number } = {}): Promise<CongressSummary> {
  const now = opts.now ?? Date.now();
  const b = await buildViews(sql, now);
  const asOf = nyDay(now);
  const days = Math.min(730, Math.max(7, Math.trunc(opts.days ?? 90)));
  const from = minusDays(asOf, days);
  const monthFrom = minusDays(asOf, 30);
  const stocks = stockSums(b.views, from).sort((a, c) => c.buys + c.sells - (a.buys + a.sells) || (a.last < c.last ? 1 : -1));
  const month = mostTraded(stockSums(b.views, monthFrom), 10);
  const clusters = stockSums(b.views, minusDays(asOf, 365))
    .map((s) => s.cluster)
    .filter((c): c is Cluster => !!c)
    .sort((a, c) => (a.day < c.day ? 1 : -1));
  return {
    meta: b.meta,
    asOf,
    month: { from: monthFrom, bought: month.bought, sold: month.sold },
    stocks: { from, rows: stocks.slice(0, 80), total: stocks.length },
    members: memberSums(b.views).sort((a, c) => c.trades - a.trades || a.name.localeCompare(c.name)),
    committees: groupSums(b.views, "committee"),
    sectors: groupSums(b.views, "sector"),
    clusters: clusters.slice(0, 30),
  };
}

/** Per stock: distinct members buying and selling in the last `days` (default 90); null when nobody traded it. */
export async function congressActivityFrom(sql: Sql, symbols: string[], days = 90, now = Date.now()): Promise<Record<string, StockActivity | null>> {
  const b = await buildViews(sql, now);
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
