// signals1: what a market page's Signal card reads from the store (no outside host). Stocks and funds: their stored
// daily closes (close-series.server.ts, split basis: closes_daily x adj_factor, filled from screen_days_adj) with
// Marketstack's stored daily volume where its close agrees; every kind: SPY's stored closes (the strength chip), the
// tested board rules that named this market today (kv "board-today") with each rule's record, and for coins and futures
// the stored reading the breakout collector wrote (kv "signals1-assets").
import { contextChipsFor } from "./context.server.ts";
import type { ContextChip } from "./context.ts";
import type { Sql } from "../db.ts";
import { closeSeries } from "../close-series.server.ts";
import { toMs } from "../marketstack.ts";
import { COMPOSITE_ID, RULE, untested, type ChipId, type DayBar, type FiringRule, type RuleRecord, type SignalLite } from "./asset-signal.ts";
import { BOARD_MARKET_RULES, boardRuleRecord, chipRecord } from "./records.ts";
import { ASSETS_KEY, COINS_KEY, WORLD_KEY, mergeCoins, spyBench, type AssetsStore, type CoinsStore } from "./today.server.ts";

export type AssetSignalLoad = {
  /** Stored closes for a stock or fund (oldest first); null for other kinds or when none are stored. */
  bars: DayBar[] | null;
  barsSource: string | null;
  bench: DayBar[];
  firing: FiringRule[];
  boardAt: string | null;
  ruleRecord: RuleRecord;
  chipRecords: Partial<Record<ChipId, RuleRecord>>;
  /** Coins and futures: the reading the breakout collector stored, with its day. */
  stored: SignalLite | null;
  /** stage 2: context chips (news mood and buzz; stocks also short interest, insider and Senate trades). Not tested; never part of the reading. */
  context: ContextChip[];
};

const LOOKBACK_DAYS = 430;
/** The indicator rule's closes (asset-signal.ts RULE.minBars). */
const RULE_BARS = RULE.minBars;
const SAME_BASIS = 0.005;
const minus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * tabs10 (one reading per stock site-wide): a stock outside the nightly scan has no year of closes in closes_daily, so
 * its card read the page's own chart while the Screener read its stored pack (universe_bars). It now reads the same
 * pack through the same packBars as the Screener's row, so the card and the Screener give the same verdict.
 */
async function screenerBars(sql: Sql, symbol: string, today: string): Promise<DayBar[]> {
  const [{ readPacks }, { packBars, withNewestRead }, { screenerSymbol }] = await Promise.all([import("../screener-every.server.ts"), import("../screener-every.ts"), import("./wide-cells.ts")]);
  const got = await readPacks(sql, [screenerSymbol(symbol)]);
  // pipeline7: with the store's newest read of the session in place, exactly as the Screener's row is measured.
  const [u] = await sql<{ price: number | null; prev_close: number | null; day: string | null }>`
    select price, prev_close, price_day::text as day from universe_names where symbol = ${screenerSymbol(symbol)} and price_source is distinct from 'marketstack'`.catch(() => []);
  const n = withNewestRead(got.get(screenerSymbol(symbol))?.pack ?? null, u?.day ? String(u.day).slice(0, 10) : null, u?.price == null ? null : Number(u.price), u?.prev_close == null ? null : Number(u.prev_close));
  // formulas2: the same one-session spikes left out as on the Screener's row (formulas2/spikes.ts).
  const confirmed = (await (await import("../pipeline13/price-checks.server.ts")).readPriceChecks(sql))?.spikesConfirmed?.[screenerSymbol(symbol)];
  return n.moved ? [] : packBars(n.pack, confirmed).filter((b) => b.day <= today);
}

async function stockBars(sql: Sql, symbol: string, today: string): Promise<{ bars: DayBar[]; source: "store" | "screener" }> {
  const closes = await closeSeries(sql, symbol, minus(today, LOOKBACK_DAYS), today).catch(() => []);
  if (closes.length < RULE_BARS) {
    const pack = await screenerBars(sql, symbol, today).catch(() => [] as DayBar[]);
    if (pack.length > closes.length) return { bars: pack, source: "screener" };
  }
  if (!closes.length) return { bars: [], source: "store" };
  const vol = new Map<string, { close: number; volume: number }>();
  try {
    const rows = await sql<{ day: string; close: number; volume: number }>`
      select day::text as day, close, volume from marketstack_eod
      where symbol = ${toMs(symbol)} and day > ${minus(today, 45)}::date and volume is not null order by day`;
    for (const r of rows) vol.set(String(r.day).slice(0, 10), { close: Number(r.close), volume: Number(r.volume) });
  } catch {
    /* the Marketstack store is not there: no volume */
  }
  // A volume is kept only where Marketstack's close agrees with ours (same share basis), as features/write.server.ts does.
  const out = closes.map((p) => {
    const m = vol.get(p.day);
    return { day: p.day, close: p.close, volume: m && m.close > 0 && Math.abs(m.close / p.close - 1) <= SAME_BASIS ? m.volume : null };
  });
  return { bars: out, source: "store" };
}

export async function assetSignalFor(sql: Sql, input: { kind: "equity" | "crypto" | "futures" | "fx"; id: string }, now = new Date()): Promise<AssetSignalLoad> {
  const today = now.toISOString().slice(0, 10);
  const id = input.id.toUpperCase();
  const [{ readBoardLite }] = await Promise.all([import("./strip.server.ts")]);
  const symbols = [id, id.replace(/-USDT?$/, ""), id.replace(/-/g, ".")];
  const [read, bench, board, assets, context] = await Promise.all([
    input.kind === "equity" ? stockBars(sql, id, today) : Promise.resolve({ bars: [] as DayBar[], source: "store" as const }),
    // tabs8: SPY from the first store that reaches back the strength part's 91 days (it is not in the long store until the scan keeps it).
    closeSeries(sql, "SPY", minus(today, LOOKBACK_DAYS), today).then((xs) => spyBench(sql, xs.map((p) => ({ day: p.day, close: p.close })), today, async () => null)) /* a page read never fetches */.catch(() => [] as DayBar[]),
    readBoardLite(sql).catch(() => null),
    // tabs9: a coin outside the breakout collector's list has its reading in the coins' store (signals coins step).
    input.kind === "crypto" || input.kind === "futures"
      ? sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[ASSETS_KEY, COINS_KEY, WORLD_KEY]}::text[])`
          .then((rows) => {
            const of = (k: string) => {
              const r = rows.find((x) => x.key === k);
              return r ? (typeof r.value === "string" ? JSON.parse(r.value) : r.value) : null;
            };
            // tabs11: and a world stock index has its reading in the world store (signals world step).
            return mergeCoins(mergeCoins(of(ASSETS_KEY) as AssetsStore | null, of(COINS_KEY) as CoinsStore | null), of(WORLD_KEY) as CoinsStore | null);
          })
          .catch(() => null)
      : Promise.resolve(null),
    contextChipsFor(sql, input.kind, symbols, today).catch(() => [] as ContextChip[]),
  ]);
  const bars = read.bars;
  const firing: FiringRule[] = [];
  for (const sig of board?.signals ?? []) {
    if (!BOARD_MARKET_RULES.includes(sig.id)) continue;
    if (!(sig.firings ?? []).some((f) => f.symbol.toUpperCase() === id)) continue;
    const rec = boardRuleRecord(sig.id);
    if (rec) firing.push({ id: sig.id, name: rec.name, record: rec.record });
  }
  // learn1: active tested rules from the research pipeline (only rules whose forward record passed; none until then).
  if (input.kind === "equity") {
    const { testedRulesFiring } = await import("./tested-rules.server.ts");
    for (const f of (await testedRulesFiring(sql).catch(() => new Map<string, FiringRule[]>())).get(id) ?? []) firing.push(f);
  }
  // Tested rules first, judged ones ahead of untested ones.
  firing.sort((a, b) => Number(b.record.tested) - Number(a.record.tested));
  const chipRecords: Partial<Record<ChipId, RuleRecord>> = {};
  for (const c of ["trend", "rsi", "macd"] as const) {
    const r = chipRecord(c);
    if (r) chipRecords[c] = r;
  }
  return {
    bars: bars.length ? bars : null,
    barsSource: !bars.length ? null : read.source === "screener" ? "the Screener's stored daily closes for this stock (outside the nightly scan; the same closes and reading as its Screener row)" : "stored daily closes (closes_daily, split-adjusted; volume from Marketstack's stored rows)",
    bench,
    firing,
    boardAt: board?.at ?? null,
    ruleRecord: untested(COMPOSITE_ID, "20 trading days"),
    chipRecords,
    stored: assets?.rows.find((r) => r.s.toUpperCase() === id) ?? null,
    context,
  };
}
