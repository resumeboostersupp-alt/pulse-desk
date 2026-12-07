// Options round 3 (2026-12-07 late): the server side of the Options tab's chain explorer and the unusual feed's
// "what happened after" column. Pure parts: options-explorer.ts.
//
// NO NEW READER AND NO NEW HOST. The only chain reader is the options flow step's Nasdaq reader
// (options-flow.server.ts readChainOnDemand: its refusal records, at most once an hour per stock, at most
// ON_DEMAND_HOURLY_MAX an hour across stocks, 1.1 s apart). Everything else is the site's own store:
//   kv "options-explorer:<SYM>"   the compact chain (options-explorer.ts packChain), written for every chain the reader
//                                 hands the options cards for a page or explorer read and for the always-kept names
//                                 (EXPLORER_KEEP, read by the collector anyway); others are deleted after 3 days.
//   kv "options-unusual-past"     the top ranked prints of each finished day (at most PAST_PER_DAY a day, PAST_DAYS
//                                 days), copied from the 7-day aggregates "options-unusual-day:<D>" so the 1/5/20
//                                 session outcomes can be shown; written by takeChains (failure-silent).
//   rate                          SOFR from kv "feed:fed-nyfed-money" (the New York Fed reader in fed-money.server.ts).
//   IV history                    estimates kind "options-card-day" (quoted = the card's 30-day IV; detail.ivr).
//   put/call history              estimates kind "options-day" (OCC's daily file: detail.v[SYM] = [calls, puts]); the
//                                 market total is cached per newest OCC day in kv "options-pc-market".
//   earnings                      kv "catalysts:<SYM>" (else "earnings-outlook:<SYM>") for the next report; the stock's
//                                 own past report moves from catalyst-size-data.ts plus the catalyst size forward
//                                 record (catalyst-size.server.ts movesFor).
//   closes for outcomes           screen_days.
import type { Sql } from "./db.ts";
import { volumeDay } from "./options-flow.ts";
import { afterOf, earningsContext, expiryStats, FALLBACK_RATE, packChain, pcPoint, type After, type EarningsContext, type PackedChain, type PcPoint } from "./options-explorer.ts";
import type { NasdaqChain } from "./options-flow.ts";
import type { UnusualRow } from "./options-unusual.ts";

export const EXPLORER_PREFIX = "options-explorer:";
export const PAST_KEY = "options-unusual-past";
export const PC_MARKET_KEY = "options-pc-market";
export const NYFED_KEY = "feed:fed-nyfed-money";
/** Always kept for the explorer (the options flow step's fixed liquid list reads these every pass). */
export const EXPLORER_KEEP = new Set(["SPY", "QQQ", "IWM", "AAPL", "NVDA", "TSLA", "AMZN", "MSFT", "META", "AMD", "PLTR", "SOFI", "GOOGL", "AVGO", "NFLX"]);
/** A stored explorer chain younger than this is shown without asking the reader. */
export const EXPLORER_FRESH_MS = 3600_000;
export const PAST_PER_DAY = 80;
export const PAST_DAYS = 40;
export const PC_DAYS = 60;
const SYMBOL = /^[A-Z]{1,5}(\.[A-Z])?$/;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const nyDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));

// ------------------------------------------------------------------ writing (called from takeChains)

/** Keeps the compact chain of every page/explorer read and of the always-kept names. Returns how many were kept. */
export async function storeExplorerChains(sql: Sql, got: ReadonlyArray<{ symbol: string; chain: NasdaqChain; kind: string }>, now: Date): Promise<number> {
  let n = 0;
  const today = nyDate(now.getTime());
  for (const g of got) {
    if (!(g.kind === "page" || g.kind === "explorer" || EXPLORER_KEEP.has(g.symbol))) continue;
    await kvSet(sql, `${EXPLORER_PREFIX}${g.symbol}`, packChain(g.chain, now.toISOString(), g.kind, today));
    n++;
  }
  if (n && Math.random() < 0.1) await sql`delete from kv where key like ${`${EXPLORER_PREFIX}%`} and at < now() - interval '3 days' and not (key = any(${[...EXPLORER_KEEP].map((s) => `${EXPLORER_PREFIX}${s}`)}::text[]))`;
  return n;
}

/** One archived print: the fields the feed's "what happened after" column needs. */
export type PastPrint = { s: string; t: "C" | "P"; k: number; e: string; sc: number; sp: number; pr: number; sd: UnusualRow["side"]; to: string };
export type PastStore = { days: Array<{ day: string; rows: PastPrint[] }> };

/** Copies the top prints of every finished day still in the 7-day aggregates into the archive (once a day each). */
export async function archiveUnusual(sql: Sql, vDay: string): Promise<number> {
  const store = (await kvGet<PastStore>(sql, PAST_KEY)) ?? { days: [] };
  const have = new Set(store.days.map((d) => d.day));
  const aggs = await sql<{ key: string; value: unknown }>`select key, value from kv where key like 'options-unusual-day:%' and key < ${`options-unusual-day:${vDay}`}`;
  let added = 0;
  for (const r of aggs) {
    const a = asJson<{ day: string; rows: UnusualRow[] }>(r.value);
    if (!a?.day || have.has(a.day) || a.day >= vDay) continue;
    const rows = [...(a.rows ?? [])].sort((x, y) => y.score - x.score).slice(0, PAST_PER_DAY).map((x): PastPrint => ({ s: x.symbol, t: x.type, k: x.strike, e: x.expiry, sc: x.score, sp: x.spot, pr: x.premium, sd: x.side, to: x.to }));
    store.days.push({ day: a.day, rows });
    added++;
  }
  if (!added) return 0;
  store.days = store.days.sort((x, y) => (x.day < y.day ? -1 : 1)).slice(-PAST_DAYS);
  await kvSet(sql, PAST_KEY, store);
  return added;
}

// ------------------------------------------------------------------ the explorer view

export type ExplorerView = {
  symbol: string;
  name: string | null;
  chain: PackedChain | null;
  /** Why no chain (or why an older one is shown), in plain words; null when the chain is fresh. */
  note: string | null;
  rate: { value: number; source: string; asOf: string | null };
  /** Today's ranked unusual prints for this stock (from its options card). */
  prints: UnusualRow[];
  printsDay: string | null;
  ivHistory: Array<{ day: string; iv: number; ivr: number | null }>;
  pcName: PcPoint[];
  pcMarket: PcPoint[];
  earnings: EarningsContext | null;
  earningsSource: string;
};

async function rateNow(sql: Sql): Promise<ExplorerView["rate"]> {
  const ny = await kvGet<{ at?: number; data?: { rates?: { SOFR?: Array<{ d: string; r: number }> } | null } | null }>(sql, NYFED_KEY).catch(() => null);
  const last = ny?.data?.rates?.SOFR?.at(-1);
  if (last && Number.isFinite(last.r) && last.r > -1 && last.r < 20) return { value: last.r / 100, source: "SOFR, New York Fed Markets API", asOf: last.d };
  return { value: FALLBACK_RATE, source: "4% fallback (the site holds no SOFR reading)", asOf: null };
}

async function pcHistories(sql: Sql, symbol: string): Promise<{ name: PcPoint[]; market: PcPoint[] }> {
  const [newest] = await sql<{ slot: string | null }>`select max(slot) as slot from estimates where kind = 'options-day' and subject = 'occ'`;
  if (!newest?.slot) return { name: [], market: [] };
  const rows = await sql<{ slot: string; v: unknown }>`select slot, detail->'v'->${symbol} as v from estimates where kind = 'options-day' and subject = 'occ' order by slot desc limit ${PC_DAYS}`;
  const name = rows
    .map((r) => {
      const v = asJson<unknown>(r.v);
      return Array.isArray(v) && Number.isFinite(Number(v[0])) && Number.isFinite(Number(v[1])) ? pcPoint(r.slot, Number(v[0]), Number(v[1])) : null;
    })
    .filter((x): x is PcPoint => x != null)
    .reverse();
  let cached = await kvGet<{ newest: string; rows: PcPoint[] }>(sql, PC_MARKET_KEY);
  if (cached?.newest !== newest.slot) {
    const m = await sql<{ slot: string; c: number | null; p: number | null }>`select slot, sum((e.value->>0)::float8) as c, sum((e.value->>1)::float8) as p from (select slot, detail from estimates where kind = 'options-day' and subject = 'occ' order by slot desc limit ${PC_DAYS}) d, jsonb_each(d.detail->'v') e group by slot order by slot`;
    cached = { newest: newest.slot, rows: m.map((r) => pcPoint(r.slot, Number(r.c ?? 0), Number(r.p ?? 0))) };
    await kvSet(sql, PC_MARKET_KEY, cached);
  }
  return { name, market: cached.rows };
}

async function earningsFor(sql: Sql, symbol: string, today: string): Promise<{ report: { date: string; timing: string | null } | null; past: number[] }> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[`catalysts:${symbol}`, `earnings-outlook:${symbol}`, "catalyst-size-forward"]}::text[])`;
  const get = <T,>(k: string): T | null => {
    const r = rows.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  const cat = get<{ earnings?: { date?: string | null; timing?: string | null } | null }>(`catalysts:${symbol}`);
  const out = get<{ next?: { date?: string; timing?: string | null } | null }>(`earnings-outlook:${symbol}`);
  let report: { date: string; timing: string | null } | null = null;
  if (cat?.earnings?.date && cat.earnings.date >= today) report = { date: cat.earnings.date, timing: cat.earnings.timing ?? null };
  else if (out?.next?.date && /^\d{4}-\d{2}-\d{2}$/.test(out.next.date) && out.next.date >= today) report = { date: out.next.date, timing: out.next.timing ?? null };
  const [{ catalystSizeHistory }, { movesFor }] = await Promise.all([import("./catalyst-size-data.ts"), import("./catalyst-size.server.ts")]);
  const fwd = get<{ rows?: Parameters<typeof movesFor>[2] }>("catalyst-size-forward");
  return { report, past: movesFor(symbol, catalystSizeHistory.moves, fwd?.rows ?? []) };
}

export type ExplorerDeps = { now?: Date; fetch?: import("./growth-any.server.ts").Fetcher };

/**
 * One stock's explorer view. The stored compact chain when it is younger than an hour; otherwise one on-demand read
 * through the options flow reader (its hourly limits apply; when it declines, the older stored chain is shown with
 * its read time and the reason).
 */
export async function loadExplorer(sql: Sql, symbolIn: string, deps: ExplorerDeps = {}): Promise<ExplorerView> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const now = deps.now ?? new Date();
  const rate = await rateNow(sql);
  const empty = (note: string): ExplorerView => ({ symbol, name: null, chain: null, note, rate, prints: [], printsDay: null, ivHistory: [], pcName: [], pcMarket: [], earnings: null, earningsSource: "" });
  if (!SYMBOL.test(symbol)) return empty("Not a stock symbol.");
  let chain = await kvGet<PackedChain>(sql, `${EXPLORER_PREFIX}${symbol}`);
  let note: string | null = null;
  if (!chain || now.getTime() - Date.parse(chain.readAt) >= EXPLORER_FRESH_MS) {
    const { readChainOnDemand } = await import("./options-flow.server.ts");
    const got = await readChainOnDemand(sql, symbol, { now: deps.now, fetch: deps.fetch, kind: "explorer" });
    if (got.chain) chain = await kvGet<PackedChain>(sql, `${EXPLORER_PREFIX}${symbol}`);
    else note = chain ? `${got.note ?? "Not read again just now."} Shown: the chain as read ${chain.readAt.slice(0, 16).replace("T", " ")} UTC.` : (got.note ?? "No chain could be read.");
  }
  const today = nyDate(now.getTime());
  const { stockMeta } = await import("./options-unusual.server.ts");
  const meta = await stockMeta();
  const card = await kvGet<{ day?: string; rows?: UnusualRow[] }>(sql, `options-card:${symbol}`);
  const ivRows = await sql<{ slot: string; quoted: number | null; ivr: string | null }>`select slot, quoted, detail->>'ivr' as ivr from estimates where kind = 'options-card-day' and subject = ${symbol} and quoted is not null order by slot desc limit 252`;
  const pc = await pcHistories(sql, symbol).catch(() => ({ name: [], market: [] }));
  const ev = await earningsFor(sql, symbol, today).catch(() => ({ report: null, past: [] as number[] }));
  let earnings: EarningsContext | null = null;
  if (chain) {
    const { unpack } = await import("./options-explorer.ts");
    earnings = earningsContext(expiryStats(unpack(chain), chain.spot, today, rate.value), chain.spot, ev.report, ev.past);
  } else if (ev.report || ev.past.length) earnings = earningsContext([], 0, ev.report, ev.past);
  return {
    symbol,
    name: meta.get(symbol)?.n ?? null,
    chain,
    note: chain ? note : (note ?? "No chain is stored for this stock yet."),
    rate,
    prints: (card?.rows ?? []).filter((r) => !r.excluded),
    printsDay: card?.day ?? null,
    ivHistory: ivRows.map((r) => ({ day: r.slot, iv: Number(r.quoted), ivr: r.ivr != null && Number.isFinite(Number(r.ivr)) ? Number(r.ivr) : null })).reverse(),
    pcName: pc.name,
    pcMarket: pc.market,
    earnings,
    earningsSource: "Next report: the catalysts row (Nasdaq's earnings date), else the earnings card. Past moves: the stock's last up to 8 reports, close before to close after (pinned daily prices, register 2026-12-07-catalyst-size-history data), then the catalyst size record's own graded rows.",
  };
}

/** Optionable names for the explorer's search: the coverage universe (OCC's listed stocks on the site's list) by symbol or name. */
export async function searchOptionable(sql: Sql, qIn: string, limit = 12): Promise<Array<{ s: string; n: string }>> {
  const q = String(qIn ?? "").trim().toUpperCase().slice(0, 40);
  if (!q) return [];
  const cov = await kvGet<{ universe?: string[] }>(sql, "options-coverage");
  const { stockMeta } = await import("./options-unusual.server.ts");
  const meta = await stockMeta();
  const list = cov?.universe?.length ? cov.universe : [...meta.keys()];
  const scored: Array<{ s: string; n: string; r: number }> = [];
  for (const s of list) {
    const n = meta.get(s)?.n ?? (EXPLORER_KEEP.has(s) ? s : "");
    const r = s === q ? 0 : s.startsWith(q) ? 1 : n.toUpperCase().startsWith(q) ? 2 : q.length >= 3 && n.toUpperCase().includes(q) ? 3 : -1;
    if (r >= 0) scored.push({ s, n, r });
  }
  return scored.sort((a, b) => a.r - b.r || a.s.length - b.s.length || (a.s < b.s ? -1 : 1)).slice(0, limit).map(({ s, n }) => ({ s, n }));
}

// ------------------------------------------------------------------ "what happened after"

export type PastView = { days: Array<{ day: string; rows: Array<PastPrint & { after: After }> }>; closesThrough: string | null };

/** The archived prints with each stock's raw move 1, 5 and 20 sessions after the print day (screen_days closes). */
export async function loadUnusualPast(sql: Sql, now: Date = new Date()): Promise<PastView> {
  const store = (await kvGet<PastStore>(sql, PAST_KEY)) ?? { days: [] };
  const vDay = volumeDay(now.getTime());
  const days = store.days.filter((d) => d.day < vDay);
  const symbols = [...new Set(days.flatMap((d) => d.rows.map((r) => r.s)))];
  const from = days[0]?.day ?? vDay;
  const closes = new Map<string, Array<[string, number]>>();
  if (symbols.length) {
    const rows = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${symbols}::text[]) and day >= ${from}::date order by day`;
    for (const r of rows) closes.set(r.symbol, [...(closes.get(r.symbol) ?? []), [r.day, Number(r.close)]]);
  }
  const [last] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  return { days: days.map((d) => ({ day: d.day, rows: d.rows.map((r) => ({ ...r, after: afterOf(closes.get(r.s) ?? [], d.day) })) })).reverse(), closesThrough: last?.day ?? null };
}
