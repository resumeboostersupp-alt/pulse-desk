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
import { COMPOSITE_ID, untested, type ChipId, type DayBar, type FiringRule, type RuleRecord, type SignalLite } from "./asset-signal.ts";
import { BOARD_MARKET_RULES, boardRuleRecord, chipRecord } from "./records.ts";
import { ASSETS_KEY, COINS_KEY, mergeCoins, spyBench, type AssetsStore, type CoinsStore } from "./today.server.ts";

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
const SAME_BASIS = 0.005;
const minus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

async function stockBars(sql: Sql, symbol: string, today: string): Promise<DayBar[]> {
  const closes = await closeSeries(sql, symbol, minus(today, LOOKBACK_DAYS), today).catch(() => []);
  if (!closes.length) return [];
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
  return closes.map((p) => {
    const m = vol.get(p.day);
    return { day: p.day, close: p.close, volume: m && m.close > 0 && Math.abs(m.close / p.close - 1) <= SAME_BASIS ? m.volume : null };
  });
}

export async function assetSignalFor(sql: Sql, input: { kind: "equity" | "crypto" | "futures" | "fx"; id: string }, now = new Date()): Promise<AssetSignalLoad> {
  const today = now.toISOString().slice(0, 10);
  const id = input.id.toUpperCase();
  const [{ readBoardLite }] = await Promise.all([import("./strip.server.ts")]);
  const symbols = [id, id.replace(/-USDT?$/, ""), id.replace(/-/g, ".")];
  const [bars, bench, board, assets, context] = await Promise.all([
    input.kind === "equity" ? stockBars(sql, id, today) : Promise.resolve([] as DayBar[]),
    // tabs8: SPY from the first store that reaches back the strength part's 91 days (it is not in the long store until the scan keeps it).
    closeSeries(sql, "SPY", minus(today, LOOKBACK_DAYS), today).then((xs) => spyBench(sql, xs.map((p) => ({ day: p.day, close: p.close })), today, async () => null)) /* a page read never fetches */.catch(() => [] as DayBar[]),
    readBoardLite(sql).catch(() => null),
    // tabs9: a coin outside the breakout collector's list has its reading in the coins' store (signals coins step).
    input.kind === "crypto" || input.kind === "futures"
      ? sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[ASSETS_KEY, COINS_KEY]}::text[])`
          .then((rows) => {
            const of = (k: string) => {
              const r = rows.find((x) => x.key === k);
              return r ? (typeof r.value === "string" ? JSON.parse(r.value) : r.value) : null;
            };
            return mergeCoins(of(ASSETS_KEY) as AssetsStore | null, of(COINS_KEY) as CoinsStore | null);
          })
          .catch(() => null)
      : Promise.resolve(null),
    contextChipsFor(sql, input.kind, symbols, today).catch(() => [] as ContextChip[]),
  ]);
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
    barsSource: bars.length ? "stored daily closes (closes_daily, split-adjusted; volume from Marketstack's stored rows)" : null,
    bench,
    firing,
    boardAt: board?.at ?? null,
    ruleRecord: untested(COMPOSITE_ID, "20 trading days"),
    chipRecords,
    stored: assets?.rows.find((r) => r.s.toUpperCase() === id) ?? null,
    context,
  };
}
