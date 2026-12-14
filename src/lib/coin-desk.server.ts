// The coin page's loaders and the hourly order-flow collector (owner 2026-12-06 crypto brief).
//
// Page loads (each a kv-kept feed, feed-cache.server.ts; a host that refuses is paused for a day, never switched):
//   feed:coin-tape:<COIN>     Coinbase trades sample + level-2 book + 24-hour stats, at most one read a minute per coin
//                             while someone is looking (3 requests; the book is summarised before it is kept).
//   feed:coin-history:<COIN>  OKX spot taker volume (hourly and daily), futures open interest (daily) and funding
//                             history (8-hourly), every 30 minutes (4 requests, one after another).
//   feed:coin-supply          CoinGecko /coins/markets, 250 largest (Demo key COINGECKO_DEMO_API_KEY; off without it), 6 hours.
//   feed:coin-deribit-funding7d  Deribit 7-day funding history for BTC and ETH (the H8 rule's input), 30 minutes.
//   and the feeds other panels already keep: mempool.space (height, fees, hashrate), TFTC ETF flows, DefiLlama
//   stablecoins, OKX liquidations, Deribit basis, OKX long/short accounts.
// Collector (ledger.server.ts steps "coin flow hour" and "grade coin flow"): one hourly summary per top coin in table
// estimates, kind 'coin-flow-hour' (register 2026-12-07-crypto-orderflow-forward), kept 400 days; graded from Coinbase
// 5-minute candles; the tally is kept in kv 'coin-flow-forward-tally' so a page view never recomputes it.
import type { Sql } from "./db.ts";
import { SHARED_FETCH } from "./polite-fetch.ts";
import { FeedRefused, loadFeed, makeGetter, safeFeed, type FeedDeps, type FeedView, type Getter } from "./feed-cache.server.ts";
import { bookStats, cbUrls, coinOf, lastDayTaker, oiChange, okxUrls, parseCoinbaseBook, parseCoinbaseCandles, parseCoinbaseStats, parseCoinbaseTrades, parseOkxFunding, parseOkxOi, parseOkxTaker, tapeSample, hourClose, TOP_COINS, type BookStats, type TakerBar, type TapeSample } from "./coin-flow.ts";
import { coinCatalysts, halvingCountdown, type CoinCatalyst } from "./coin-catalysts.ts";
import { parseSupply, supplyView, coinExtras, type CoinExtra, type SupplyRow, type SupplyView } from "./coin-desk.ts";
import { FORWARD_ID, KEEP_DAYS, RECORD_KIND, VERSION, HORIZONS, beforeJudge, candleWindows, judgeNow, gradeRecord, hourToWrite, scores, tallyHorizon, verdictOf, type FlowRecord, type GradedRow, type HorizonTally, type Verdict } from "./coin-flow-forward.ts";
import { DERIBIT_API } from "./outside/deribit-vol.ts";
import { ensureEnvAliases } from "./outside/env-alias.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const TALLY_KEY = "coin-flow-forward-tally";
const PAUSE_KEY = "coin-flow-collector-pause";

// ------------------------------------------------------------------ page feeds

export type Tape = { tape: TapeSample | null; book: BookStats | null; stats: { last: number; open: number; volumeUsd: number } | null };

export function loadTape(coin: string, deps: FeedDeps = {}): Promise<FeedView<Tape>> {
  const u = cbUrls(coin);
  return loadFeed<Tape>({
    key: `feed:coin-tape:${coin}`, source: "Coinbase Exchange", refreshMs: MIN, timeoutMs: 8000,
    read: async (get) => {
      const [t, b, s] = await Promise.all([get(u.trades), get(u.book), get(u.stats)]);
      const book = parseCoinbaseBook(b);
      const out: Tape = { tape: tapeSample(parseCoinbaseTrades(t)), book: book ? bookStats(book) : null, stats: parseCoinbaseStats(s) };
      return out.tape || out.book || out.stats ? out : null;
    },
  }, deps);
}

export type History = { hours: TakerBar[]; days: TakerBar[]; oi: Array<{ t: number; oiUsd: number }>; funding: Array<{ t: number; rate: number }> };

export function loadHistory(coin: string, deps: FeedDeps = {}): Promise<FeedView<History>> {
  const u = okxUrls(coin);
  return loadFeed<History>({
    key: `feed:coin-history:${coin}`, source: "OKX", refreshMs: 30 * MIN, budgetMs: 12_000,
    read: async (get) => {
      // One after another: OKX allows five of these every two seconds.
      const h = parseOkxTaker(await get(u.taker1H)).slice(-168);
      const d = parseOkxTaker(await get(u.taker1D));
      const oi = parseOkxOi(await get(u.oi1D));
      const f = parseOkxFunding(await get(u.funding));
      return h.length || d.length || oi.length || f.length ? { hours: h, days: d, oi, funding: f } : null;
    },
  }, deps);
}

export function loadSupply(deps: FeedDeps & { env?: Record<string, string | undefined> } = {}): Promise<FeedView<Record<string, SupplyRow>>> {
  // Unlock round (2026-12-09): the owner's key is saved as "Coingecko_Test_API"; without this line an instance where no
  // other reader had looked yet reported the supply figures as switched off with the key set.
  if (!deps.env) ensureEnvAliases();
  const env = deps.env ?? process.env;
  const key = env.COINGECKO_DEMO_API_KEY?.trim();
  return loadFeed<Record<string, SupplyRow>>({
    key: "feed:coin-supply", source: "CoinGecko", refreshMs: 6 * HOUR,
    off: key ? null : "Set COINGECKO_DEMO_API_KEY in Vercel to switch on supply figures (free Demo key at coingecko.com/en/api).",
    read: async (get) => {
      const rows = parseSupply(await get("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1", { headers: { "x-cg-demo-api-key": key ?? "" } }));
      return Object.keys(rows).length ? rows : null;
    },
  }, deps);
}

export type Funding7d = Record<string, { mean: number | null; rows: number }>;

export function loadDeribitFunding7d(deps: FeedDeps = {}): Promise<FeedView<Funding7d>> {
  const now = deps.now ?? Date.now();
  return loadFeed<Funding7d>({
    key: "feed:coin-deribit-funding7d", source: "Deribit", refreshMs: 30 * MIN,
    read: async (get) => {
      const out: Funding7d = {};
      for (const coin of ["BTC", "ETH"]) {
        const j = (await get(`${DERIBIT_API}/get_funding_rate_history?instrument_name=${coin}-PERPETUAL&start_timestamp=${now - 7 * 24 * HOUR}&end_timestamp=${now}`)) as { result?: Array<{ interest_8h?: unknown }> } | null;
        const xs = (Array.isArray(j?.result) ? j!.result : []).map((r) => r?.interest_8h).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
        out[coin] = { mean: xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null, rows: xs.length };
      }
      return Object.values(out).some((x) => x.mean != null) ? out : null;
    },
  }, deps);
}

// ------------------------------------------------------------------ the page's view

export type ForwardTally = {
  at: string; written: number; graded: number; missed: number; gaveUp: number; tallies: HorizonTally[]; verdicts: Verdict[];
  /** tabs7-b (O4): when the record was judged, once; a judged tally is kept as it is and never recomputed. */
  judgedAt?: string;
};

export type CoinDeskView = {
  coin: string;
  today: string;
  tape: FeedView<Tape>;
  history: FeedView<History>;
  supply: FeedView<Record<string, SupplyRow>>;
  supplyView: SupplyView;
  network: FeedView<import("./outside/mempool-network.ts").BitcoinNetwork> | null;
  height: number | null;
  halving: ReturnType<typeof halvingCountdown>;
  etf: FeedView<import("./outside/tftc-etf-flows.ts").EtfFlows> | null;
  stables: FeedView<import("./outside/crypto-sweep2.ts").StablesView>;
  liq: FeedView<import("./outside/crypto-sweep2.ts").LiqView[]>;
  basis: FeedView<import("./outside/crypto-sweep2.ts").BasisView[]>;
  positioning: FeedView<import("./outside/okx-positioning.ts").OkxPositioning[]>;
  funding7d: FeedView<Funding7d>;
  catalysts: CoinCatalyst[];
  extras: CoinExtra[];
  forward: ForwardTally | null;
  h8: string;
};

const empty = <T,>(source: string): FeedView<T> => ({ source, data: null, readAt: null, note: null, off: null });

async function readJson<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as T) : null;
}

/** Everything the coin page shows for one coin. Each part fails on its own. */
export async function loadCoinDesk(id: string, deps: FeedDeps = {}): Promise<CoinDeskView | null> {
  const coin = coinOf(id);
  if (!coin) return null;
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const d = { ...deps, sql };
  const btcLike = coin === "BTC";
  const derivCoin = coin === "BTC" || coin === "ETH";
  const [{ loadBitcoinNetwork, loadEtfFlows }, sweep2, deriv, { explosiveH8History }] = await Promise.all([import("./bitcoin-network.server.ts"), import("./free-sweep-2.server.ts"), import("./crypto-derivatives.server.ts"), import("./explosive-results.ts")]);
  const [tape, history, supply, network, etf, stables, liq, basis, positioning, funding7d, forward] = await Promise.all([
    safeFeed(loadTape(coin, d), "Coinbase Exchange"),
    safeFeed(loadHistory(coin, d), "OKX"),
    safeFeed(loadSupply(d), "CoinGecko"),
    // The block height comes from the difficulty read (next retarget height - blocks left); every coin page shows the halving.
    safeFeed(loadBitcoinNetwork(d), "mempool.space"),
    btcLike ? safeFeed(loadEtfFlows(d), "TFTC ETF tracker") : Promise.resolve(null),
    safeFeed(sweep2.loadStables(d), "DefiLlama"),
    derivCoin ? sweep2.loadLiquidations(d) : Promise.resolve(empty<import("./outside/crypto-sweep2.ts").LiqView[]>("OKX")),
    derivCoin ? safeFeed(sweep2.loadBasis(d), "Deribit") : Promise.resolve(empty<import("./outside/crypto-sweep2.ts").BasisView[]>("Deribit")),
    derivCoin ? safeFeed(deriv.loadOkxPositioning(d), "OKX") : Promise.resolve(empty<import("./outside/okx-positioning.ts").OkxPositioning[]>("OKX")),
    derivCoin ? safeFeed(loadDeribitFunding7d(d), "Deribit") : Promise.resolve(empty<Funding7d>("Deribit")),
    readJson<ForwardTally>(sql, TALLY_KEY).catch(() => null),
  ]);
  const diff = network.data?.difficulty;
  const height = diff?.nextHeight != null && diff.remainingBlocks != null ? diff.nextHeight - diff.remainingBlocks : null;
  const today = new Date(now).toISOString().slice(0, 10);
  const catalysts = coinCatalysts(coin, today, { height, nowMs: now });
  const row = supply.data?.[coin.toLowerCase()] ?? null;
  const sv = supplyView(coin, row, { height, coinbaseVolumeUsd: tape.data?.stats?.volumeUsd ?? null });
  const h8 = `${explosiveH8History.verdict ?? "–"} (${explosiveH8History.primary?.n ?? "–"} onsets)`;
  const hist = history.data;
  const cvd24 = hist ? lastDayTaker(hist.hours, now) : null;
  const extras = coinExtras({
    coin, today, h8Verdict: h8, catalysts,
    deribitFunding7d: funding7d.data?.[coin] ? { mean: funding7d.data[coin].mean, at: funding7d.readAt } : null,
    oi7d: hist ? { change: oiChange(hist.oi, 7), at: history.readAt } : null,
    cvd24: cvd24 ? { ...cvd24, at: history.readAt } : null,
    book: tape.data?.book ? { imbalance1: tape.data.book.imbalance1, at: tape.readAt } : null,
  });
  return {
    coin, today, tape, history, supply, supplyView: sv, network: btcLike ? network : null, height, halving: halvingCountdown(height, now),
    etf, stables, liq, basis, positioning, funding7d, catalysts, extras, forward, h8,
  };
}

/** The Explosive tab's coin readings (BTC, ETH): display only, quoted beside the board's registered readings. */
export async function loadCoinExtras(coins: readonly string[], deps: FeedDeps = {}): Promise<Record<string, CoinExtra[]>> {
  const out: Record<string, CoinExtra[]> = {};
  for (const c of coins) {
    const v = await loadCoinDesk(c, deps).catch(() => null);
    if (v) out[c] = v.extras;
  }
  return out;
}

// ------------------------------------------------------------------ the collector: write one summary per coin and hour

type Pause = Record<string, number>;

async function pausedHosts(sql: Sql, now: number): Promise<Pause> {
  const p = (await readJson<Pause>(sql, PAUSE_KEY).catch(() => null)) ?? {};
  for (const [h, at] of Object.entries(p)) if (now - at >= 24 * HOUR) delete p[h];
  return p;
}
async function pause(sql: Sql, p: Pause, host: string, now: number) {
  p[host] = now;
  await sql`insert into kv (key, value, at) values (${PAUSE_KEY}, ${JSON.stringify(p)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}

const hostOf = (u: string) => new URL(u).host;

/** A getter that skips paused hosts and records a refusal (403, 418, 429, 451) as a day's pause. */
function guarded(sql: Sql, get: Getter, p: Pause, now: number): Getter {
  return async (url, init) => {
    const host = hostOf(url);
    if (p[host] != null) return null;
    try {
      return await get(url, init);
    } catch (e) {
      if (e instanceof FeedRefused) {
        await pause(sql, p, host, now);
        return null;
      }
      return null;
    }
  };
}

/** Collector step "coin flow hour": for the hour that just closed, one record per top coin, written once. */
export async function collectCoinFlowHour(sql: Sql, opts: { now?: number; fetch?: typeof fetch; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const hour = hourToWrite(now);
  if (!hour) return "coin flow hour: outside the write window";
  const have = await sql<{ subject: string }>`select subject from estimates where kind = ${RECORD_KIND} and slot = ${hour}`;
  const todo = TOP_COINS.filter((c) => !have.some((h) => h.subject === c));
  if (!todo.length) return `coin flow hour ${hour}: already written`;
  const p = await pausedHosts(sql, now);
  const get = guarded(sql, makeGetter(opts.fetch ?? (SHARED_FETCH as typeof fetch), 8000, Date.now() + (opts.budgetMs ?? 25_000)), p, now);
  const e = Date.parse(hour);
  let wrote = 0;
  const skipped: string[] = [];
  for (const coin of todo) {
    const u = okxUrls(coin), c = cbUrls(coin);
    const taker = parseOkxTaker(await get(u.taker1H)).find((r) => r.t === e - HOUR) ?? null;
    const bookRaw = parseCoinbaseBook(await get(c.book));
    const writtenAt = new Date(opts.now ?? Date.now()).toISOString();
    const book = bookRaw ? bookStats(bookRaw) : null;
    const candles = parseCoinbaseCandles(await get(c.hourly));
    const rec: FlowRecord = {
      v: VERSION, coin, hourEnd: hour, writtenAt,
      takerBuy: taker?.buy ?? null, takerSell: taker?.sell ?? null,
      book1: book?.imbalance1 ?? null, book2: book?.imbalance2 ?? null, spreadBps: book?.spreadBps ?? null, mid: book?.mid ?? null,
      closeE: hourClose(candles, e), closeE24: hourClose(candles, e - 24 * HOUR),
    };
    if (rec.mid == null && rec.takerBuy == null) {
      skipped.push(coin);
      continue;
    }
    const s = scores(rec);
    const due = new Date(Date.parse(writtenAt) + 24 * HOUR + 35 * MIN).toISOString();
    const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${RECORD_KIND}, ${coin}, ${hour}, ${due}::timestamptz, ${rec.mid}, ${JSON.stringify({ ...rec, ...s })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    if (res.length) wrote++;
  }
  // Bounded: hourly summaries older than 400 days are deleted.
  await sql`delete from estimates where kind = ${RECORD_KIND} and made_at < now() - make_interval(days => ${KEEP_DAYS})`.catch(() => undefined);
  const paused = Object.keys(p);
  return `coin flow hour ${hour}: ${wrote} written${skipped.length ? `, nothing read for ${skipped.join(", ")}` : ""}${paused.length ? `; paused: ${paused.join(", ")}` : ""}`;
}

/** Collector step "grade coin flow": exit prices from Coinbase 5-minute candles, then the tally kept in kv. */
export async function gradeCoinFlow(sql: Sql, opts: { now?: number; fetch?: typeof fetch; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const due = await sql<{ id: number; subject: string; detail: unknown }>`select id, subject, detail from estimates where kind = ${RECORD_KIND} and graded_at is null and due_at < ${new Date(now).toISOString()}::timestamptz order by slot limit 120`;
  let graded = 0;
  if (due.length) {
    const p = await pausedHosts(sql, now);
    const get = guarded(sql, makeGetter(opts.fetch ?? (SHARED_FETCH as typeof fetch), 8000, Date.now() + (opts.budgetMs ?? 20_000)), p, now);
    const byCoin = new Map<string, Array<{ id: number; rec: FlowRecord }>>();
    for (const r of due) {
      const rec = (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) as FlowRecord;
      byCoin.set(r.subject, [...(byCoin.get(r.subject) ?? []), { id: r.id, rec }]);
    }
    for (const [coin, rows] of byCoin) {
      const anchors = rows.map((r) => Date.parse(r.rec.writtenAt)).filter(Number.isFinite);
      const candles = [];
      for (const w of candleWindows(anchors).slice(0, 6)) candles.push(...parseCoinbaseCandles(await get(cbUrls(coin).fiveMin(w.start, w.end))));
      candles.sort((a, b) => a.t - b.t);
      for (const r of rows) {
        const out = gradeRecord(r.rec, candles, now);
        if (!out) continue;
        const s = scores(r.rec);
        const hit = s.flow != null && s.flow !== 0 && out.r24 != null && out.r24 !== 0 ? Math.sign(s.flow) === Math.sign(out.r24) : null;
        await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(out)}::jsonb where id = ${r.id}`;
        graded++;
      }
    }
  }
  const kept = graded ? null : await readJson<ForwardTally>(sql, TALLY_KEY).catch(() => null);
  const tally = kept && now - Date.parse(kept.at) < HOUR ? "tally up to date" : await writeTally(sql, now);
  return `grade coin flow: ${graded} of ${due.length} due graded; ${tally}`;
}

/** Recomputes the record's figures (at most once an hour unless something was graded) and keeps them in kv. */
async function writeTally(sql: Sql, now: number): Promise<string> {
  // tabs7-b (O4): judged once, then kept as it is.
  const prev = await readJson<ForwardTally>(sql, TALLY_KEY).catch(() => null);
  if (prev?.judgedAt) return `${FORWARD_ID}: judged ${prev.judgedAt.slice(0, 10)}, ${prev.verdicts.join(" / ")} (kept, not recomputed)`;
  const rows = await sql<{ subject: string; slot: string; detail: unknown; outcome: unknown; graded: boolean }>`select subject, slot, detail, outcome, graded_at is not null as graded from estimates where kind = ${RECORD_KIND} and subject in ('BTC', 'ETH', 'SOL') order by slot`;
  const parse = <T,>(v: unknown): T | null => (v == null ? null : ((typeof v === "string" ? JSON.parse(v) : v) as T));
  const g: GradedRow[] = [];
  let gaveUp = 0;
  for (const r of rows) {
    if (!r.graded) continue;
    const d = parse<FlowRecord & { flow: number | null; pFlow: number | null; pMom: number | null }>(r.detail);
    const o = parse<{ r4: number | null; r24: number | null; gaveUp4?: boolean; gaveUp24?: boolean }>(r.outcome);
    if (!d || !o) continue;
    if (o.gaveUp4) gaveUp++;
    if (o.gaveUp24) gaveUp++;
    g.push({ coin: r.subject, hourEnd: r.slot, flow: d.flow, pFlow: d.pFlow, pMom: d.pMom, r4: o.r4, r24: o.r24 });
  }
  // tabs7-b (O4): judged on the hours before the judge day only, once they are all graded (or 4 days after it).
  const pendingBefore = rows.filter((r) => !r.graded && beforeJudge(r.slot)).length;
  const judge = judgeNow(now, pendingBefore);
  const tallies = HORIZONS.map((h) => tallyHorizon(judge ? g.filter((x) => beforeJudge(x.hourEnd)) : g, h));
  const today = new Date(now).toISOString().slice(0, 10);
  const firstHour = Date.parse("2026-12-07T00:00:00Z");
  const expected = Math.max(0, Math.floor((now - firstHour) / HOUR)) * 3;
  const t: ForwardTally = { at: new Date(now).toISOString(), written: rows.length, graded: g.length, missed: Math.max(0, expected - rows.length), gaveUp, tallies, verdicts: tallies.map((x) => (judge ? verdictOf(x, today) : "filling in")), ...(judge ? { judgedAt: new Date(now).toISOString() } : {}) };
  await sql`insert into kv (key, value, at) values (${TALLY_KEY}, ${JSON.stringify(t)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `${FORWARD_ID}: ${t.written} written, ${t.graded} graded, ${t.verdicts.join(" / ")}`;
}
