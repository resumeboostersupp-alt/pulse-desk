// Options flow: the collector step "options flow", its grader "grade options flow", and the page loaders. Pure parts
// (parser, flags, timing, tally) are in src/lib/options-flow.ts.
//
// HOST: api.nasdaq.com only (the option-chain page), the host the site's other Nasdaq readers share. One request at a
// time, at least 1.1 seconds apart, at most 40 symbols a pass inside the step's time budget (at most 25 seconds).
// REFUSALS: a 403, 418, 429, 451 or a web page stops this reader at once; it is written to kv
// "options-flow-nasdaq-refusal" and to the api.nasdaq.com entry of the shared kv "cheap-growth-refusal" (via
// noteNasdaqRefusal in growth-any.server.ts) and nothing is asked again until a person clears both. Any refusal on
// the shared record or on the other Nasdaq readers' records (nasdaqStop) stops this reader before it asks. A 5xx or a
// failed request is "not answered": tried again on a later pass. No retry within a pass, no other host or client.
// Outcomes for the forward test come from Yahoo's spark feed through options-activity.server.ts, honouring and
// writing that reader's record "options-refusals".
//
// STORAGE (DB-light): kv "options-flow:<SYM>" (that stock's latest summary, for its page card), kv
// "options-flow-day:<D>" (session D's reads and next-morning confirmations, kept 7 days), kv "options-flow-today"
// (the table the Options tab shows: one read), kv "options-flow-quality" (freshness and completeness per source),
// kv "options-flow-tally" (the forward tally, rewritten by the grader). Test rows: estimates kinds "big-calls-event"
// and "big-calls-base" (register entry 2026-12-07-big-calls-forward).
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { nasdaqJson, nasdaqStop, noteNasdaqRefusal, NasdaqRefused, type Fetcher } from "./growth-any.server.ts";
import { isMarketOpen, nextSession } from "./nyse-calendar.ts";
import {
  baseSample,
  confirm,
  confirmReadDay,
  FLOW_FIRST_DAY,
  FLOW_REGISTER_ID,
  FLOW_RULE,
  FLOW_TEST,
  FLOW_VERSION,
  flowTally,
  isTestCall,
  NASDAQ_HOST,
  nasdaqChainUrl,
  oiUpdated,
  occQuality,
  parseNasdaqChain,
  replyRows,
  sessionReadDay,
  summarise,
  volumeDay,
  type Confirmation,
  type FlaggedContract,
  type FlowSummary,
  type FlowTally,
  type GradedSession,
  type NasdaqChain,
  type OccQuality,
  eventBeforeExpiry,
  nextFlowEvent,
  type FlowEvent,
} from "./options-flow.ts";
import type { CompanyRecord } from "./catalysts.ts";

export const OWN_REFUSAL_KEY = "options-flow-nasdaq-refusal";
export const SYM_PREFIX = "options-flow:";
export const DAY_PREFIX = "options-flow-day:";
export const TODAY_KEY = "options-flow-today";
export const QUALITY_KEY = "options-flow-quality";
export const TALLY_KEY = "options-flow-tally";
export const EVENT_KIND = "big-calls-event";
export const BASE_KIND = "big-calls-base";
export const MAX_PER_PASS = 40;
export const PASS_MS = 25_000;
export const GAP_MS = 1100;
/** At most this many pages of one chain (1,000 rows each). */
const MAX_PAGES = 4;
/** In market hours a stock's chain is re-read for the table at most this often. */
const INTRADAY_EVERY_MS = 2 * 3600_000;
/** A confirmation read that found open interest not yet updated is tried again after this. */
const CONFIRM_RETRY_MS = 30 * 60_000;
/** A stock page's own read of a chain no stored summary covers: at most once an hour per stock. */
const ON_DEMAND_MS = 3600_000;
/** Funds read as funds (assetclass=etf). */
export const ETFS = new Set(["SPY", "QQQ", "IWM"]);
/** The fixed liquid list (register entry). */
export const FIXED_FOCUS = ["SPY", "QQQ", "IWM", "AAPL", "NVDA", "TSLA", "AMZN", "MSFT", "META", "AMD", "PLTR", "SOFI", "GOOGL", "AVGO", "NFLX"];
const SYMBOL = /^[A-Z]{1,5}(\.[A-Z])?$/;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

// ------------------------------------------------------------------ stored shapes

/** One flagged contract as the table shows it. */
export type FlowRow = {
  symbol: string;
  name: string | null;
  id: string;
  type: "C" | "P";
  expiry: string;
  strike: number;
  volume: number;
  openInterest: number | null;
  volOi: number | null;
  premium: number | null;
  priceFrom: "mid" | "last" | null;
  otm: number | null;
  daysLeft: number;
  iv: number | null;
  side: FlaggedContract["side"];
  flags: FlaggedContract["flags"];
  spot: number;
  /** The next earnings report falls before this expiry (from the stored earnings card); null when no date is stored. */
  earningsBefore: boolean | null;
  earningsDate: string | null;
  /** The stock's next company event of any kind (catalysts row, else the earnings card) and whether it falls before this expiry. Absent on rows stored before 2026-12-07. */
  next?: FlowEvent | null;
  nextBefore?: boolean | null;
  /** Set on the previous session's rows once the next-morning open interest is in. */
  confirmation: Confirmation | null;
  oiAfter: number | null;
  /** The quote and last trade at read, and the burst rule's neighbour mean (absent on rows stored before 2026-12-07 late). */
  bid?: number | null;
  ask?: number | null;
  last?: number | null;
  areaMean?: number | null;
};

export type TodayEntry = { symbol: string; readAt: string; day: string; kind: "session" | "confirm" | "intraday" | "page"; spot: number; callPremium: number; putPremium: number; callVolume: number; putVolume: number; callHeavyUnusual: boolean | null; occMultiple: number | null; rows: FlowRow[] };
export type TodayCache = { builtAt: string; symbols: Record<string, TodayEntry>; confirmed: { day: string; rows: FlowRow[]; pending: string[]; uncounted: string[] } | null; lastPass: string | null };

type StoredFlag = { id: string; volume: number; oi: number | null; premium: number | null; otm: number | null; daysLeft: number; flags: FlaggedContract["flags"]; test: boolean };
type SessionRead = { at: string; spot: number; flagged: StoredFlag[]; oi: Record<string, number | null> };
type ConfirmRead = { at: string; updated: boolean; tries: number; oi: Record<string, number | null> };
type DayRec = { day: string; reads: Record<string, SessionRead>; confirms: Record<string, ConfirmRead>; written: Record<string, "event" | "not confirmed" | "uncounted">; base: number | null };

export type SymStore = { readAt: string; day: string; kind: TodayEntry["kind"]; summary: FlowSummary };

// ------------------------------------------------------------------ reading one chain

/** One chain, paging by offset when the reply says there are more rows than it returned. Throws NasdaqRefused. */
export async function readChain(fetcher: Fetcher, symbol: string, pauseMs: number): Promise<NasdaqChain | null> {
  const rows: unknown[] = [];
  let first: Record<string, unknown> | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page) await sleep(pauseMs);
    const body = await nasdaqJson(fetcher, nasdaqChainUrl(symbol, rows.length, 1000).replace("assetclass=stocks", ETFS.has(symbol) ? "assetclass=etf" : "assetclass=stocks"));
    const got = replyRows(body);
    if (!got) return page ? parseNasdaqChain(withRows(first, rows), symbol) : null;
    first ??= body as Record<string, unknown>;
    rows.push(...got.rows);
    if (got.total == null || rows.length >= got.total || got.rows.length < 1000) break;
  }
  return parseNasdaqChain(withRows(first, rows), symbol);
}
const withRows = (first: Record<string, unknown> | null, rows: unknown[]) => (first ? { ...first, data: { ...(first.data as object), table: { rows } } } : null);

// ------------------------------------------------------------------ focus list

let namesMemo: Promise<Map<string, string>> | null = null;
function stockNames(): Promise<Map<string, string>> {
  namesMemo ??= import("./cheap-universe-data.ts").then(({ cheapUniverse }) => new Map(cheapUniverse.markets.map((m) => [m.s.toUpperCase(), m.n] as [string, string])));
  return namesMemo;
}

type OccBoard = { day: string; fetchedAt?: string; unusual?: Array<{ symbol: string; stock?: boolean; multiple?: number | null }>; active?: Array<{ symbol: string; stock?: boolean }> };

/** The focus list at read time (register order): awaiting confirmation, OCC unusual stocks, OCC most active stocks, the fixed list, then ALERT_SYMBOLS. */
export function focusList(awaiting: string[], board: OccBoard | null, extra: string[] = []): string[] {
  const unusual = (board?.unusual ?? []).filter((r) => r.stock !== false).sort((a, b) => (b.multiple ?? 0) - (a.multiple ?? 0)).slice(0, 25).map((r) => r.symbol);
  const active = (board?.active ?? []).filter((r) => r.stock !== false).slice(0, 10).map((r) => r.symbol);
  return [...new Set([...awaiting, ...unusual, ...active, ...FIXED_FOCUS, ...extra].map((s) => s.toUpperCase()))].filter((s) => SYMBOL.test(s));
}

// ------------------------------------------------------------------ the collector

export type FlowDeps = { fetch?: Fetcher; pauseMs?: number; names?: Map<string, string>; alertSymbols?: string[]; /** Tests: skip the options round 2 coverage reads. */ noExtras?: boolean; /** The Alpaca reader's own deps while Nasdaq refuses (false: not run). */ big?: false | import("./options-big.server.ts").BigDeps };

/** Hands every chain read this pass to the options cards and the unusual-trades detector; a failure there never fails the step. */
async function takeExtras(sql: Sql, taken: Array<{ symbol: string; chain: NasdaqChain; kind: string }>, now: Date): Promise<string> {
  if (!taken.length) return "";
  try {
    return await (await import("./options-unusual.server.ts")).takeChains(sql, taken, now);
  } catch (error) {
    return `options cards failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

const keepFlag = (f: FlaggedContract): StoredFlag => ({ id: f.id, volume: f.volume, oi: f.openInterest, premium: f.premium, otm: f.otm, daysLeft: f.daysLeft, flags: f.flags, test: isTestCall(f) });

/** Open interest of the flagged contracts and of the 40 busiest, to tell later whether the overnight update has landed. */
function oiSample(chain: NasdaqChain, ids: string[]): Record<string, number | null> {
  const want = new Set([...ids, ...[...chain.contracts].sort((a, b) => (b.openInterest ?? 0) - (a.openInterest ?? 0)).slice(0, 40).map((c) => c.id)]);
  return Object.fromEntries(chain.contracts.filter((c) => want.has(c.id)).map((c) => [c.id, c.openInterest]));
}

type StockEvents = { earnings: { date: string; timing: string | null } | null; next: FlowEvent | null };

function rowsOf(summary: FlowSummary, name: string | null, ev: StockEvents | null): FlowRow[] {
  const earnings = ev?.earnings ?? null;
  return summary.flagged.map((f) => ({
    symbol: summary.symbol,
    name,
    id: f.id,
    type: f.type,
    expiry: f.expiry,
    strike: f.strike,
    volume: f.volume,
    openInterest: f.openInterest,
    volOi: f.volOi,
    premium: f.premium,
    priceFrom: f.priceFrom,
    otm: f.otm,
    daysLeft: f.daysLeft,
    iv: f.iv,
    side: f.side,
    flags: f.flags,
    spot: summary.spot,
    earningsBefore: eventBeforeExpiry(earnings, f.expiry),
    earningsDate: earnings?.date ?? null,
    next: ev?.next ?? null,
    nextBefore: eventBeforeExpiry(ev?.next ?? null, f.expiry),
    confirmation: null,
    oiAfter: null,
    bid: f.bid,
    ask: f.ask,
    last: f.last,
    areaMean: f.areaMean,
  }));
}

const nyDay = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * Each stock's next earnings date and next company event of any kind. The catalysts row (catalysts:<SYM>, Nasdaq's
 * earnings, dividend, split and IPO dates) leads; the earnings-outlook card is the fall-back when that row is missing
 * or holds nothing ahead.
 */
async function eventsFor(sql: Sql, symbols: string[], now = new Date()): Promise<Map<string, StockEvents>> {
  const out = new Map<string, StockEvents>();
  if (!symbols.length) return out;
  const keys = symbols.flatMap((s) => [`earnings-outlook:${s}`, `catalysts:${s}`]);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  const outlook = new Map<string, { date: string; timing: string | null }>();
  const recs = new Map<string, CompanyRecord>();
  for (const r of rows) {
    if (r.key.startsWith("catalysts:")) {
      const rec = asJson<CompanyRecord>(r.value);
      if (rec && typeof rec === "object") recs.set(r.key.slice("catalysts:".length), rec);
      continue;
    }
    const next = asJson<{ next?: { date?: unknown; timing?: unknown } | null }>(r.value)?.next;
    if (next && typeof next.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(next.date)) outlook.set(r.key.slice("earnings-outlook:".length), { date: next.date, timing: typeof next.timing === "string" ? next.timing : null });
  }
  const today = nyDay(now);
  for (const s of symbols) {
    const rec = recs.get(s) ?? null;
    const own = rec?.earnings?.date && rec.earnings.date >= today ? { date: rec.earnings.date, timing: rec.earnings.timing } : null;
    const earnings = own ?? outlook.get(s) ?? null;
    const next = nextFlowEvent(rec, outlook.get(s) ?? null, today);
    if (earnings || next) out.set(s, { earnings, next });
  }
  return out;
}

/** The session after D plus `n` more sessions: the day the last close of the RET20 window prints. */
function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
}

/** Writes D's base row once: a seeded sample of the optionable stocks of D's OCC file (or the newest before D). */
async function writeBase(sql: Sql, day: string, names: Map<string, string>): Promise<number | null> {
  const [row] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'options-day' and subject = 'occ' and slot <= ${day} order by slot desc limit 1`;
  if (!row) return null;
  const v = asJson<{ v?: Record<string, unknown> }>(row.detail).v ?? {};
  const members = baseSample(Object.keys(v).filter((s) => names.has(s)), day);
  if (!members.length) return null;
  const due = `${sessionsAfter(day, FLOW_TEST.horizon + 1)}T22:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${BASE_KIND}, ${"all"}, ${day}, ${due}::timestamptz, ${members.length}::float8, ${JSON.stringify({ day, occDay: row.slot, members, version: FLOW_VERSION })}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return members.length;
}

/** The verdict for one confirmed symbol: event, not confirmed, or uncounted. */
export function judgeSymbol(read: SessionRead, after: Record<string, number | null>): { verdict: "event" | "not confirmed" | "uncounted"; contracts: Array<StoredFlag & { oiAfter: number | null; confirmation: Confirmation | null }> } {
  const contracts = read.flagged.filter((f) => f.test).map((f) => {
    const oiAfter = after[f.id] ?? null;
    return { ...f, oiAfter, confirmation: confirm(f.volume, f.oi, oiAfter) };
  });
  if (contracts.some((c) => c.confirmation === "opened (confirmed next day)")) return { verdict: "event", contracts };
  if (contracts.length && contracts.every((c) => c.confirmation != null)) return { verdict: "not confirmed", contracts };
  return { verdict: "uncounted", contracts };
}

/**
 * While Nasdaq refuses this reader, the step's time goes to the Alpaca reader behind the same table (options2,
 * options-big.server.ts). A failure there never fails the step.
 */
async function alpacaInstead(sql: Sql, now: Date, budgetMs: number | undefined, deps: FlowDeps, why: string): Promise<string> {
  if (deps.big === false) return why;
  try {
    const note = await (await import("./options-big.server.ts")).collectBigOptions(sql, { now, budgetMs, deps: deps.big });
    return `${why}; ${note}`;
  } catch (error) {
    return `${why}; options big failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

/** One pass of the reader. Returns a plain note for the Record tab. */
export async function collectOptionsFlow(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: FlowDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const deps = opts.deps ?? {};
  const own = await kvGet<{ status?: number; at?: string }>(sql, OWN_REFUSAL_KEY);
  if (own?.at) return alpacaInstead(sql, now, opts.budgetMs, deps, `options flow stopped: ${NASDAQ_HOST} refused this reader (${own.status ?? "?"}) on ${own.at.slice(0, 10)}`);
  const stop = await nasdaqStop(sql, nowMs);
  if (stop) return alpacaInstead(sql, now, opts.budgetMs, deps, `options flow paused: ${stop}`);
  const names = deps.names ?? (await stockNames());
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  const pause = deps.pauseMs ?? GAP_MS;
  const until = Date.now() + Math.max(0, Math.min(opts.budgetMs ?? PASS_MS, PASS_MS));

  const sDay = sessionReadDay(nowMs);
  const cDay = confirmReadDay(nowMs);
  const open = isMarketOpen(nowMs);
  const sRec: DayRec | null = sDay ? ((await kvGet<DayRec>(sql, `${DAY_PREFIX}${sDay}`)) ?? { day: sDay, reads: {}, confirms: {}, written: {}, base: null }) : null;
  const cRec: DayRec | null = cDay ? await kvGet<DayRec>(sql, `${DAY_PREFIX}${cDay}`) : null;
  const today = (await kvGet<TodayCache>(sql, TODAY_KEY)) ?? { builtAt: now.toISOString(), symbols: {}, confirmed: null, lastPass: null };
  const board = await kvGet<OccBoard>(sql, "options-board");

  // Tasks, in order: confirmations, session reads, intraday table reads.
  const tasks: Array<{ symbol: string; kind: "confirm" | "session" | "intraday" }> = [];
  if (cRec) {
    for (const [s, r] of Object.entries(cRec.reads)) {
      if (!r.flagged.some((f) => f.test) || cRec.written[s]) continue;
      const c = cRec.confirms[s];
      if (c?.updated) continue;
      if (c && nowMs - Date.parse(c.at) < CONFIRM_RETRY_MS) continue;
      tasks.push({ symbol: s, kind: "confirm" });
    }
  }
  const extra = deps.alertSymbols ?? (typeof process !== "undefined" ? (process.env.ALERT_SYMBOLS ?? "").split(",").map((s) => s.trim()).filter(Boolean) : []);
  const focus = focusList([], board, extra);
  if (sRec) for (const s of focus) if (!sRec.reads[s]) tasks.push({ symbol: s, kind: "session" });
  if (open) {
    const vDay = volumeDay(nowMs);
    for (const s of focus) {
      const t = today.symbols[s];
      if (!t || t.day !== vDay || nowMs - Date.parse(t.readAt) >= INTRADAY_EVERY_MS) tasks.push({ symbol: s, kind: "intraday" });
    }
  }
  const seen = new Set<string>();
  const todo = tasks.filter((t) => (seen.has(`${t.kind}${t.symbol}`) ? false : (seen.add(`${t.kind}${t.symbol}`), true))).slice(0, MAX_PER_PASS);
  // Options round 2 (options-unusual.server.ts): hot-name snapshots and the coverage rotation, read AFTER the register's
  // own reads with whatever time is left, by this same reader (same pacing and refusal rules). They never enter the
  // big-calls day records or the table above.
  const extras = deps.noExtras ? [] : await (await import("./options-unusual.server.ts")).extraTasks(sql, now, new Set(todo.map((t) => t.symbol)), extra).catch(() => []);
  if (!todo.length && !extras.length) {
    await refreshQuality(sql, now).catch(() => undefined);
    return sDay || cDay || open ? "options flow: every focus chain is up to date" : "options flow waits for the next session";
  }

  const occDay = board?.day ?? null;
  const unusualSet = new Map((board?.unusual ?? []).map((r) => [r.symbol, r.multiple ?? null] as [string, number | null]));
  let read = 0;
  let failed = 0;
  let streak = 0;
  let written = 0;
  let flaggedCount = 0;
  const touched = new Set<string>();
  const pending: Array<{ symbol: string; kind: TodayEntry["kind"]; chain: NasdaqChain; vDay: string }> = [];
  const taken: Array<{ symbol: string; chain: NasdaqChain; kind: string }> = [];
  let extraRead = 0;
  for (const t of [...todo, ...extras]) {
    if (Date.now() >= until) break;
    if (read + failed) await sleep(pause);
    let chain: NasdaqChain | null;
    try {
      chain = await readChain(fetcher, t.symbol, pause);
    } catch (e) {
      if (e instanceof NasdaqRefused) {
        await noteNasdaqRefusal(sql, OWN_REFUSAL_KEY, e.status, now);
        if (sRec) await kvSet(sql, `${DAY_PREFIX}${sRec.day}`, sRec);
        if (cRec) await kvSet(sql, `${DAY_PREFIX}${cRec.day}`, cRec);
        await takeExtras(sql, taken, now);
        return `options flow stopped: ${e.message} after ${read} read`;
      }
      chain = null;
    }
    if (!chain) {
      failed++;
      streak++;
      if (streak >= 3) break;
      continue;
    }
    streak = 0;
    taken.push({ symbol: t.symbol, chain, kind: t.kind });
    if (t.kind === "rotation" || t.kind === "snapshot") {
      extraRead++;
      continue;
    }
    read++;
    const at = now.toISOString();
    const vDay = t.kind === "session" ? sRec!.day : t.kind === "confirm" ? volumeDay(nowMs) : volumeDay(nowMs);
    if (t.kind === "session" && sRec) {
      const sum = summarise(chain, sRec.day, occDay === sRec.day ? unusualSet.has(t.symbol) : null);
      sRec.reads[t.symbol] = { at, spot: chain.spot, flagged: sum.flagged.map(keepFlag), oi: oiSample(chain, sum.flagged.map((f) => f.id)) };
      flaggedCount += sum.flagged.length;
    }
    if (t.kind === "confirm" && cRec) {
      const before = cRec.reads[t.symbol];
      const after = Object.fromEntries(chain.contracts.map((c) => [c.id, c.openInterest]));
      const updated = oiUpdated(before.oi, after);
      const prior = cRec.confirms[t.symbol];
      cRec.confirms[t.symbol] = { at, updated, tries: (prior?.tries ?? 0) + 1, oi: Object.fromEntries(Object.keys(before.oi).map((id) => [id, after[id] ?? null])) };
      if (updated) {
        const judged = judgeSymbol(before, after);
        cRec.written[t.symbol] = judged.verdict;
        if (judged.verdict !== "uncounted" && cRec.day >= FLOW_FIRST_DAY && names.has(t.symbol)) {
          if (cRec.base == null) cRec.base = await writeBase(sql, cRec.day, names);
          if (cRec.base != null) {
            const due = `${sessionsAfter(cRec.day, FLOW_TEST.horizon + 1)}T22:00:00.000Z`;
            const detail = { day: cRec.day, confirmed: judged.verdict === "event", sessionReadAt: before.at, confirmReadAt: at, spot: before.spot, contracts: judged.contracts, version: FLOW_VERSION };
            const ins = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${EVENT_KIND}, ${t.symbol}, ${cRec.day}, ${due}::timestamptz, ${judged.contracts.reduce((a, c) => a + c.volume, 0)}::float8, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
            written += ins.length;
          }
        }
      }
    }
    pending.push({ symbol: t.symbol, kind: t.kind, chain, vDay });
    touched.add(t.symbol);
  }

  // The stores: per-symbol summaries, the day records, and the table.
  const events = await eventsFor(sql, [...touched], now);
  for (const p of pending) {
    const unusual = occDay === p.vDay ? unusualSet.has(p.symbol) : null;
    const summary = summarise(p.chain, p.vDay, unusual);
    await kvSet(sql, `${SYM_PREFIX}${p.symbol}`, { readAt: now.toISOString(), day: p.vDay, kind: p.kind, summary } satisfies SymStore);
    // A confirmation read shows the next session's volumes only once that session has traded; before the open the
    // table keeps the session read.
    if (p.kind === "confirm" && today.symbols[p.symbol]?.day === sDay) continue;
    today.symbols[p.symbol] = {
      symbol: p.symbol,
      readAt: now.toISOString(),
      day: p.vDay,
      kind: p.kind,
      spot: summary.spot,
      callPremium: summary.callPremium,
      putPremium: summary.putPremium,
      callVolume: summary.callVolume,
      putVolume: summary.putVolume,
      callHeavyUnusual: summary.callHeavyUnusual,
      occMultiple: occDay === p.vDay ? (unusualSet.get(p.symbol) ?? null) : null,
      rows: rowsOf(summary, names.get(p.symbol) ?? null, events.get(p.symbol) ?? null),
    };
  }
  if (sRec) await kvSet(sql, `${DAY_PREFIX}${sRec.day}`, sRec);
  if (cRec) {
    await kvSet(sql, `${DAY_PREFIX}${cRec.day}`, cRec);
    today.confirmed = confirmedView(cRec, names);
  }
  // Keep three days of table entries; day records older than a week are dropped.
  const cutoff = nowMs - 3 * 86400_000;
  today.symbols = Object.fromEntries(Object.entries(today.symbols).filter(([, e]) => Date.parse(e.readAt) >= cutoff));
  today.builtAt = now.toISOString();
  today.lastPass = `${read} read${failed ? `, ${failed} not answered` : ""}`;
  await kvSet(sql, TODAY_KEY, today);
  await sql`delete from kv where key like ${`${DAY_PREFIX}%`} and at < now() - interval '7 days'`;
  await refreshQuality(sql, now).catch(() => undefined);
  const cards = await takeExtras(sql, taken, now);
  const left = Math.max(0, todo.length - read) - failed;
  return `options flow read ${read} chains${extraRead ? ` and ${extraRead} more for coverage` : ""}${failed ? `, ${failed} not answered` : ""}${flaggedCount ? `, ${flaggedCount} flagged` : ""}${written ? `, wrote ${written} test rows` : ""}${left > 0 ? `, ${left} wait for the next pass` : ""}${cards ? `; ${cards}` : ""}`;
}

/** The previous session's flagged rows with their next-morning verdicts, for the table. */
function confirmedView(rec: DayRec, names: Map<string, string>): TodayCache["confirmed"] {
  const rows: FlowRow[] = [];
  const pending: string[] = [];
  const uncounted: string[] = [];
  for (const [s, r] of Object.entries(rec.reads)) {
    const tests = r.flagged.filter((f) => f.test);
    if (!tests.length) continue;
    const c = rec.confirms[s];
    if (!c?.updated) {
      pending.push(s);
      continue;
    }
    if (rec.written[s] === "uncounted") uncounted.push(s);
    for (const f of tests) {
      const oiAfter = c.oi[f.id] ?? null;
      const m = /^[A-Z.]+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(f.id);
      rows.push({
        symbol: s,
        name: names.get(s) ?? null,
        id: f.id,
        type: "C",
        expiry: m ? `20${m[1]}-${m[2]}-${m[3]}` : "",
        strike: m ? Number(m[5]) / 1000 : 0,
        volume: f.volume,
        openInterest: f.oi,
        volOi: f.oi != null && f.oi > 0 ? f.volume / f.oi : null,
        premium: f.premium,
        priceFrom: null,
        otm: f.otm,
        daysLeft: f.daysLeft,
        iv: null,
        side: "unknown",
        flags: f.flags,
        spot: r.spot,
        earningsBefore: null,
        earningsDate: null,
        confirmation: confirm(f.volume, f.oi, oiAfter),
        oiAfter,
      });
    }
  }
  return { day: rec.day, rows: rows.sort((a, b) => (b.premium ?? 0) - (a.premium ?? 0)), pending, uncounted };
}

// ------------------------------------------------------------------ data quality

export type FlowQuality = {
  at: string;
  occ: (OccQuality & { fetchedAt: string | null; ageHours: number | null }) | null;
  nasdaq: { lastReadAt: string | null; symbols: number; flagged: number; refused: string | null };
  sessions: Array<{ day: string; read: number; flagged: number; confirmed: number; notConfirmed: number; uncounted: number; pending: number }>;
};

/** Freshness and completeness per source, rewritten at most every 30 minutes. */
async function refreshQuality(sql: Sql, now: Date): Promise<void> {
  const prior = await kvGet<FlowQuality>(sql, QUALITY_KEY);
  if (prior && now.getTime() - Date.parse(prior.at) < 30 * 60_000) return;
  // The OCC part reads 21 stored days (about 1.4 MB), so only when a newer day has been stored since the last check.
  const [newest] = await sql<{ slot: string | null }>`select max(slot) as slot from estimates where kind = 'options-day' and subject = 'occ'`;
  let occ: FlowQuality["occ"] = prior?.occ ?? null;
  if (newest?.slot && newest.slot !== prior?.occ?.day) {
    const days = await sql<{ slot: string; rows: number | null; quoted: number | null; fetched: string | null }>`select slot, (detail->>'rows')::int as rows, quoted, detail->>'fetchedAt' as fetched from estimates where kind = 'options-day' and subject = 'occ' order by slot desc limit 21`;
    const ordered = [...days].reverse();
    const last = ordered[ordered.length - 1];
    occ = last ? { ...occQuality({ day: last.slot, rows: Number(last.rows ?? 0), underlyings: Number(last.quoted ?? 0) }, ordered.slice(0, -1).map((d) => Number(d.rows ?? 0)).filter((x) => x > 0)), fetchedAt: last.fetched, ageHours: null } : null;
  }
  if (occ?.fetchedAt) occ = { ...occ, ageHours: Math.round((now.getTime() - Date.parse(occ.fetchedAt)) / 360_000) / 10 };
  const today = await kvGet<TodayCache>(sql, TODAY_KEY);
  const entries = Object.values(today?.symbols ?? {});
  const recs = await sql<{ value: unknown }>`select value from kv where key like ${`${DAY_PREFIX}%`} order by key desc limit 5`;
  const sessions = recs.map((r) => {
    const d = asJson<DayRec>(r.value);
    const verdicts = Object.values(d.written);
    const withTests = Object.entries(d.reads).filter(([, x]) => x.flagged.some((f) => f.test)).map(([s]) => s);
    return {
      day: d.day,
      read: Object.keys(d.reads).length,
      flagged: Object.values(d.reads).reduce((a, x) => a + x.flagged.length, 0),
      confirmed: verdicts.filter((v) => v === "event").length,
      notConfirmed: verdicts.filter((v) => v === "not confirmed").length,
      uncounted: verdicts.filter((v) => v === "uncounted").length,
      pending: withTests.filter((s) => !d.written[s]).length,
    };
  });
  const own = await kvGet<{ status?: number; at?: string }>(sql, OWN_REFUSAL_KEY);
  const stop = own?.at ? `refused (${own.status ?? "?"}) on ${own.at.slice(0, 10)}` : await nasdaqStop(sql, now.getTime());
  await kvSet(sql, QUALITY_KEY, {
    at: now.toISOString(),
    occ,
    nasdaq: { lastReadAt: entries.map((e) => e.readAt).sort().pop() ?? null, symbols: entries.length, flagged: entries.reduce((a, e) => a + e.rows.length, 0), refused: stop },
    sessions,
  } satisfies FlowQuality);
}

// ------------------------------------------------------------------ grading

type BaseDetail = { day: string; members: string[] };
type EventDetail = { day: string; confirmed: boolean };

/**
 * Grades the oldest due session: RET5 and RET20 from the close of D+1, for the base members and the stock-days written.
 * Yahoo's spark closes through options-activity.server.ts (its refusal record is honoured and written). Then rewrites
 * the tally.
 */
export async function gradeOptionsFlow(sql: Sql, now: Date = new Date()): Promise<string> {
  const oa = await import("./options-activity.server.ts");
  const forward = (await import("./options-activity.ts")).forwardReturn;
  const refused = await oa.refusals(sql);
  if (refused["query1.finance.yahoo.com"]) return "options flow grading: query1.finance.yahoo.com refused, not asked again";
  const [base] = await sql<{ id: number; slot: string; detail: unknown; due: string }>`select id, slot, detail, due_at::text as due from estimates where kind = ${BASE_KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 1`;
  if (!base) return "options flow grading: nothing due";
  const day = base.slot;
  const events = await sql<{ id: number; subject: string; detail: unknown }>`select id, subject, detail from estimates where kind = ${EVENT_KIND} and slot = ${day} and graded_at is null`;
  const members = asJson<BaseDetail>(base.detail).members;
  const symbols = [...new Set([...members, ...events.map((e) => e.subject)])];
  let series: Awaited<ReturnType<typeof oa.sparkSeries>>;
  try {
    series = await oa.sparkSeries(symbols.map((s) => s.replace(/\./g, "-")));
  } catch (error) {
    if (error instanceof oa.Refused) {
      await oa.noteRefusal(sql, error.host, error.status);
      return `options flow grading stopped: ${error.message}`;
    }
    throw error;
  }
  const entry = nextSession(day);
  const ret = (s: string, h: number) => forward(series.get(s.replace(/\./g, "-")), entry, h);
  const r20 = members.map((s) => ret(s, FLOW_TEST.horizon)).filter((x): x is number => x != null);
  const dueAt = Date.parse(base.due.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  if (r20.length < members.length * 0.5 && !(Number.isFinite(dueAt) && now.getTime() - dueAt > 7 * 86400_000)) return `options flow grading: ${day} waits for later closes`;
  const round = (x: number) => Math.round(x * 1e5) / 1e5;
  const r5 = members.map((s) => ret(s, FLOW_TEST.shortHorizon)).filter((x): x is number => x != null);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
  for (const e of events) {
    const a = ret(e.subject, FLOW_TEST.shortHorizon);
    const b = ret(e.subject, FLOW_TEST.horizon);
    const m20 = mean(r20);
    await sql`update estimates set graded_at = now(), hit = ${b == null || m20 == null ? null : b > m20}, outcome = ${JSON.stringify({ ret5: a, ret20: b, entry })}::jsonb where id = ${e.id} and graded_at is null`;
  }
  await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ entry, n: members.length, missing: members.length - r20.length, mean5: mean(r5), mean20: mean(r20), rets5: r5.map(round), rets20: r20.map(round) })}::jsonb where id = ${base.id} and graded_at is null`;
  await kvSet(sql, TALLY_KEY, await buildTally(sql, now));
  return `options flow graded ${day}: ${events.length} stock-days against ${r20.length} base stocks`;
}

export type FlowTallyView = { at: string; primary: FlowTally; short: FlowTally; control: { sessions: number; mean20: number | null; mean5: number | null }; events: number; notConfirmed: number; written: number };

async function buildTally(sql: Sql, now: Date): Promise<FlowTallyView> {
  const rows = await sql<{ kind: string; slot: string; detail: unknown; outcome: unknown }>`select kind, slot, case when kind = ${EVENT_KIND} then detail else null end as detail, outcome from estimates where kind in (${EVENT_KIND}, ${BASE_KIND}) and graded_at is not null order by slot`;
  const written = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${EVENT_KIND}`;
  const byDay = new Map<string, { base5: number[]; base20: number[]; ev5: number[]; ev20: number[]; nc5: number[]; nc20: number[] }>();
  for (const r of rows) {
    const cell = byDay.get(r.slot) ?? { base5: [], base20: [], ev5: [], ev20: [], nc5: [], nc20: [] };
    const o = asJson<{ ret5?: number | null; ret20?: number | null; rets5?: number[]; rets20?: number[] }>(r.outcome) ?? {};
    if (r.kind === BASE_KIND) {
      cell.base5 = o.rets5 ?? [];
      cell.base20 = o.rets20 ?? [];
    } else {
      const confirmed = asJson<EventDetail>(r.detail)?.confirmed === true;
      if (o.ret5 != null) (confirmed ? cell.ev5 : cell.nc5).push(o.ret5);
      if (o.ret20 != null) (confirmed ? cell.ev20 : cell.nc20).push(o.ret20);
    }
    byDay.set(r.slot, cell);
  }
  const today = now.toISOString().slice(0, 10);
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const sess = (pick: "20" | "5"): GradedSession[] => days.map(([day, c]) => ({ day, events: pick === "20" ? c.ev20 : c.ev5, base: pick === "20" ? c.base20 : c.base5 }));
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
  const both = days.filter(([, c]) => c.ev20.length && c.nc20.length);
  const ctl = (k: "5" | "20") => avg(both.map(([, c]) => (avg(k === "20" ? c.ev20 : c.ev5) ?? 0) - (avg(k === "20" ? c.nc20 : c.nc5) ?? 0)));
  return {
    at: now.toISOString(),
    primary: await keepVerdict(sql, FLOW_REGISTER_ID, flowTally(sess("20"), today), (x) => x.verdict !== "collecting"),
    short: flowTally(sess("5"), "0000-00-00"),
    control: { sessions: both.length, mean20: ctl("20"), mean5: ctl("5") },
    events: days.reduce((a, [, c]) => a + c.ev20.length, 0),
    notConfirmed: days.reduce((a, [, c]) => a + c.nc20.length, 0),
    written: written[0]?.n ?? 0,
  };
}

// ------------------------------------------------------------------ the page loaders

/** Store-only context for the big-trades table (options round 3): the options card, today's matching ranked prints, ex-dividend dates, the related tests' status. */
export type FlowContext = {
  cards: Record<string, { iv30: number | null; ivRank: number | null; ivDays: number; day: string }>;
  prints: Record<string, { ownMean: number | null; share: number | null; excluded: "spread" | "closing" | "dividend" | null; why: string | null; last: number | null; bid: number | null; ask: number | null }>;
  exDividend: Record<string, string | null>;
  tests: Array<{ id: string; status: string; note: string }>;
};
export type FlowView = { today: TodayCache | null; quality: FlowQuality | null; tally: FlowTallyView | null; refused: string | null; rule: typeof FLOW_RULE; context?: FlowContext | null };

/** The Options tab's table: one small query for the three stored values. */
export async function loadFlowView(sql: Sql): Promise<FlowView> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[TODAY_KEY, QUALITY_KEY, TALLY_KEY, OWN_REFUSAL_KEY]}::text[])`;
  const get = <T,>(k: string): T | null => {
    const r = rows.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  const own = get<{ status?: number; at?: string }>(OWN_REFUSAL_KEY);
  const today = get<TodayCache>(TODAY_KEY);
  const context = await flowContext(sql, today).catch(() => null);
  // dataaudit6 G5 (M32): the collector also stops on the other Nasdaq readers' refusals (nasdaqStop) and never writes
  // its own key then, so the table kept the last pass's rows under "today" with no word of the stop.
  const refused = own?.at ? `${NASDAQ_HOST} refused this reader (${own.status ?? "?"}) on ${own.at.slice(0, 10)}` : await nasdaqStop(sql, Date.now()).catch(() => null);
  return { today, quality: get<FlowQuality>(QUALITY_KEY), tally: get<FlowTallyView>(TALLY_KEY), refused, rule: FLOW_RULE, context };
}

/** The table's context, from the store only: one read of the cards, the day's ranked prints, catalysts and two tallies. */
async function flowContext(sql: Sql, today: TodayCache | null): Promise<FlowContext> {
  const rows = [...Object.values(today?.symbols ?? {}).flatMap((e) => e.rows), ...(today?.confirmed?.rows ?? [])];
  const symbols = [...new Set(rows.map((r) => r.symbol))];
  const days = [...new Set(Object.values(today?.symbols ?? {}).map((e) => e.day))];
  const keys = [...symbols.flatMap((s) => [`options-card:${s}`, `catalysts:${s}`]), ...days.map((d) => `options-unusual-day:${d}`), "options-tally", "options-tests-tally"];
  const got = keys.length ? await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])` : [];
  const out: FlowContext = { cards: {}, prints: {}, exDividend: {}, tests: [] };
  const want = new Set(rows.map((r) => r.id));
  for (const r of got) {
    const v = asJson<Record<string, unknown>>(r.value);
    if (!v) continue;
    if (r.key.startsWith("options-card:")) {
      const c = (v as { card?: { iv30?: number | null; ivRank?: { rank?: number | null; days?: number } }; day?: string }).card;
      out.cards[r.key.slice(13)] = { iv30: c?.iv30 ?? null, ivRank: c?.ivRank?.rank ?? null, ivDays: c?.ivRank?.days ?? 0, day: String((v as { day?: string }).day ?? "") };
    } else if (r.key.startsWith("catalysts:")) {
      out.exDividend[r.key.slice(10)] = (v as { dividends?: { exDate?: string | null } | null }).dividends?.exDate ?? null;
    } else if (r.key.startsWith("options-unusual-day:")) {
      const agg = v as { rows?: Array<Record<string, unknown>>; excluded?: Array<Record<string, unknown>> };
      for (const u of [...(agg.rows ?? []), ...(agg.excluded ?? [])].sort((a, b) => String(a.to ?? "").localeCompare(String(b.to ?? "")))) {
        const id = String(u.id ?? "");
        if (!want.has(id)) continue;
        const prev = out.prints[id];
        const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
        // The newest window wins; a set-aside reason, once seen, is kept.
        out.prints[id] = { ownMean: num(u.ownMean) ?? prev?.ownMean ?? null, share: num(u.share) ?? prev?.share ?? null, excluded: (u.excluded as FlowContext["prints"][string]["excluded"]) ?? prev?.excluded ?? null, why: (u.why as string | null) ?? prev?.why ?? null, last: num(u.last), bid: num(u.bid), ask: num(u.ask) };
      }
    } else if (r.key === "options-tally") {
      for (const a of ((v as { arms?: Array<{ arm?: string; status?: string; note?: string; graded?: number }> }).arms ?? [])) out.tests.push({ id: `2026-12-02-options-unusual-forward (${a.arm ?? "?"} arm)`, status: String(a.status ?? "running"), note: `${a.graded ?? 0} graded. ${a.note ?? ""}`.trim() });
    } else if (r.key === "options-tests-tally") {
      const c = (v as { clusters?: { verdict?: string; note?: string } }).clusters;
      if (c) out.tests.push({ id: "2026-12-07-unusual-clusters-forward", status: String(c.verdict ?? "collecting"), note: String(c.note ?? "") });
    }
  }
  if (!out.tests.some((t) => t.id.startsWith("2026-12-02"))) out.tests.unshift({ id: "2026-12-02-options-unusual-forward", status: "running", note: "No tally stored yet." });
  if (!out.tests.some((t) => t.id.startsWith("2026-12-07-unusual"))) out.tests.push({ id: "2026-12-07-unusual-clusters-forward", status: "collecting", note: "No tally stored yet." });
  return out;
}

export type StockFlowView = { symbol: string; stored: SymStore | null; note: string | null; earnings: { date: string; timing: string | null } | null; next?: FlowEvent | null };

/** On-demand reads (stock pages and the Options tab's chain explorer) across every stock: at most this many an hour. */
export const ON_DEMAND_HOURLY_MAX = 40;
const ON_DEMAND_BUDGET_KEY = "options-flow-ondemand";
const ON_DEMAND_LAST_KEY = "options-flow-ondemand-last";

export type OnDemandRead = { chain: NasdaqChain | null; note: string | null };

/**
 * One on-demand read of one stock's chain by THIS reader (the same refusal rules as the collector): at most once an
 * hour per stock (kv "options-flow-try:<SYM>", recorded before the read and shared by every caller), at most
 * ON_DEMAND_HOURLY_MAX an hour across stocks, and at least GAP_MS after the previous on-demand request. The chain is
 * handed to the options cards (and the explorer's store) like any other read. `chain` is null when nothing was read;
 * `note` then says why in plain words.
 */
export async function readChainOnDemand(sql: Sql, symbol: string, deps: { fetch?: Fetcher; now?: Date; kind?: string } = {}): Promise<OnDemandRead> {
  const now = deps.now ?? new Date();
  if (!SYMBOL.test(symbol)) return { chain: null, note: "Not a stock symbol this reader reads." };
  const own = await kvGet<{ status?: number; at?: string }>(sql, OWN_REFUSAL_KEY);
  const stop = own?.at ? `${NASDAQ_HOST} refused the option-chain reader on ${own.at.slice(0, 10)}` : await nasdaqStop(sql, now.getTime());
  if (stop) return { chain: null, note: `Not read now: ${stop}.` };
  const tryKey = `options-flow-try:${symbol}`;
  const tried = await kvGet<{ at: string }>(sql, tryKey);
  if (tried && now.getTime() - Date.parse(tried.at) < ON_DEMAND_MS) return { chain: null, note: "This stock's chain was asked for within the hour; it is read again after an hour." };
  const hour = now.toISOString().slice(0, 13);
  const budget = await kvGet<{ hour: string; n: number }>(sql, ON_DEMAND_BUDGET_KEY);
  const used = budget?.hour === hour ? budget.n : 0;
  if (used >= ON_DEMAND_HOURLY_MAX) return { chain: null, note: `The reader's on-demand allowance (${ON_DEMAND_HOURLY_MAX} chains an hour across every stock) is used up; it opens again on the hour.` };
  await kvSet(sql, ON_DEMAND_BUDGET_KEY, { hour, n: used + 1 });
  await kvSet(sql, tryKey, { at: now.toISOString() });
  const last = await kvGet<{ at: number }>(sql, ON_DEMAND_LAST_KEY);
  if (last && !deps.now) await sleep(Math.min(GAP_MS, GAP_MS - (Date.now() - last.at)));
  await kvSet(sql, ON_DEMAND_LAST_KEY, { at: Date.now() });
  try {
    const chain = await readChain(deps.fetch ?? ((url, init) => fetch(url, init)), symbol, deps.now ? 0 : GAP_MS);
    if (!chain) return { chain: null, note: "Nasdaq has no option chain for this stock, or it could not be read just now." };
    await takeExtras(sql, [{ symbol, chain, kind: deps.kind ?? "page" }], now);
    return { chain, note: null };
  } catch (e) {
    if (e instanceof NasdaqRefused) {
      await noteNasdaqRefusal(sql, OWN_REFUSAL_KEY, e.status, now);
      return { chain: null, note: `${NASDAQ_HOST} turned the request down (${e.status}); no Nasdaq reader asks again until someone has checked.` };
    }
    return { chain: null, note: "The chain could not be read just now." };
  }
}

/**
 * One stock's flow card: the stored summary, or, when none is younger than an hour, one on-demand read of that stock's
 * chain (readChainOnDemand: the collector's refusal rules, at most once an hour per stock).
 */
export async function loadStockFlow(sql: Sql, symbolIn: string, deps: { fetch?: Fetcher; now?: Date } = {}): Promise<StockFlowView> {
  const symbol = symbolIn.trim().toUpperCase();
  if (!SYMBOL.test(symbol)) return { symbol, stored: null, note: "Not a stock symbol this card reads.", earnings: null, next: null };
  const now = deps.now ?? new Date();
  const stored = await kvGet<SymStore>(sql, `${SYM_PREFIX}${symbol}`);
  const ev = (await eventsFor(sql, [symbol], now)).get(symbol) ?? null;
  const earnings = ev?.earnings ?? null;
  const next = ev?.next ?? null;
  if (stored && now.getTime() - Date.parse(stored.readAt) < ON_DEMAND_MS) return { symbol, stored, note: null, earnings, next };
  const got = await readChainOnDemand(sql, symbol, { ...deps, now, kind: "page" });
  if (!got.chain) {
    const withinHour = /within the hour/.test(got.note ?? "");
    const note = withinHour ? (stored ? null : "This stock's chain was asked for within the hour and did not read; it is tried again later.") : stored && /^Not read now/.test(got.note ?? "") ? `${got.note} The figures below are the last ones read.` : stored && /could not be read/.test(got.note ?? "") ? "The chain could not be read just now; the figures below are the last ones read." : got.note;
    return { symbol, stored, note, earnings, next };
  }
  const board = await kvGet<OccBoard>(sql, "options-board");
  const vDay = volumeDay(now.getTime());
  const summary = summarise(got.chain, vDay, board?.day === vDay ? (board.unusual ?? []).some((r) => r.symbol === symbol) : null);
  const fresh: SymStore = { readAt: now.toISOString(), day: vDay, kind: "page", summary };
  await kvSet(sql, `${SYM_PREFIX}${symbol}`, fresh);
  return { symbol, stored: fresh, note: null, earnings, next };
}
