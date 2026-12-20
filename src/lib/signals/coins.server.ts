// Collector step "signals coins" (tabs9, 2026-12-20): a BUY / NOT A BUY reading for every coin on the board that the
// breakout collector does not read (it reads 28 of 182; the other 154 showed a dash in the Crypto tab's Signal column).
//
// Same rule, same arithmetic: each coin's daily closes go through coinSignalOf (asset-signal.ts), which uses the stored
// coins' own facts, SPY comparison and indicator rule. A coin the rule cannot read gets its reason in words instead.
//
// Where the closes come from: the source its page's chart already reads, through that reader, so no new host and no
// new client: Coinbase's daily candles through the kv-kept feed (crypto-drivers.server.ts loadCoinDaily,
// feed:coin-daily:<COIN>, re-read at most every 6 hours), Kraken's daily candles (market.functions.ts krakenBars), and
// the further exchanges' daily candles (venue-coins.server.ts venueReader, which pauses a host that refuses for every
// reader). Each coin is read at most once per UTC day; a run reads at most PER_RUN coins inside its time budget and
// picks up where the last stopped, so the day's pass is spread over the collector's runs.
//
// Writes: kv "signals1-coins" ({ day, at, rows, notRead }), merged into the coins-and-futures readings by
// readSignalsToday (the Today strip, the list columns). Display only: nothing here is a registered test or a grade.
import type { Sql } from "../db.ts";
import { coinSignalOf, type DayBar, type SignalLite } from "./asset-signal.ts";
import { ASSETS_KEY, COINS_KEY, spyBench, type AssetsStore, type CoinsStore } from "./today.server.ts";
export { COINS_KEY };

/** Coins read per run at most (each is one request, or none when the kept copy is fresh). */
export const PER_RUN = 30;
const DAY_MS = 86_400_000;

export type CoinSource = "coinbase" | "kraken" | { venue: string; pair: string };
export type CoinItem = { id: string; name: string; source: CoinSource };
export type CoinsDeps = {
  now?: number;
  budgetMs?: number;
  /** The board's coins (tests pass their own). */
  coins?: () => Promise<CoinItem[]>;
  /** Daily closes for one coin from its source, oldest first; a thrown Error's message is the reason shown. */
  closes?: (c: CoinItem) => Promise<DayBar[]>;
  spy?: (day: string) => Promise<DayBar[]>;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const sourceWords = (s: CoinSource): string => (s === "coinbase" ? "Coinbase" : s === "kraken" ? "Kraken" : VENUE_WORDS[s.venue] ?? s.venue);
const VENUE_WORDS: Record<string, string> = { bitstamp: "Bitstamp", okx: "OKX", cryptocom: "Crypto.com", kucoin: "KuCoin", gate: "Gate" };

/** Every board coin with the source its page's chart reads (market.functions.ts loadSeries, without Yahoo). */
async function boardCoins(): Promise<CoinItem[]> {
  const [{ wideBoardItems }, { KRAKEN_PAIRS, VENUE_PAIRS }] = await Promise.all([import("../market.functions.ts"), import("../market-lists.ts")]);
  return wideBoardItems("crypto").map((item) => {
    const v = VENUE_PAIRS.get(item.id);
    const source: CoinSource = v ? { venue: v.venue, pair: v.pair } : KRAKEN_PAIRS.has(item.id) ? "kraken" : "coinbase";
    return { id: item.id, name: item.name, source };
  });
}

function realCloses(sql: Sql, now: number): (c: CoinItem) => Promise<DayBar[]> {
  return async (c) => {
    if (c.source === "coinbase") {
      const { loadCoinDaily } = await import("../crypto-drivers.server.ts");
      const v = await loadCoinDaily(c.id.replace(/-USD$/, ""), { sql, now });
      if (!v.data?.length) throw new Error(v.note ? `Coinbase: ${v.note}` : "Coinbase has no daily candles for it against the dollar.");
      return v.data.map((x) => ({ day: iso(x.day * DAY_MS), close: x.close }));
    }
    if (c.source === "kraken") {
      const { krakenDailyCloses } = await import("../market.functions.ts");
      const bars = await krakenDailyCloses(c.id);
      if (!bars.length) throw new Error("Kraken did not answer with daily candles.");
      return bars;
    }
    const { venueReader } = await import("../venue-coins.server.ts");
    const venue = c.source.venue as Parameters<typeof venueReader.venueBars>[0];
    const bars = await venueReader.venueBars(venue, c.source.pair);
    if (!bars.length) {
      const paused = venueReader.pausedVenues().find((p) => p.venue === venue);
      throw new Error(paused ? `${sourceWords(c.source)} is paused since ${paused.since.slice(0, 16)} UTC after it turned a request down.` : `${sourceWords(c.source)} did not answer with daily candles.`);
    }
    return bars.map((b) => ({ day: iso(b.t), close: b.c }));
  };
}

export async function collectSignalCoins(sql: Sql, deps: CoinsDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const deadline = Date.now() + (deps.budgetMs ?? 20_000);
  // The last finished UTC day: today's candle is still running.
  const day = iso(now - DAY_MS);
  const [assetsRow] = await sql<{ value: unknown }>`select value from kv where key = ${ASSETS_KEY}`;
  const storedIds = new Set((assetsRow ? asJson<AssetsStore>(assetsRow.value) : null)?.rows.map((r) => r.s) ?? []);
  const coins = (await (deps.coins ?? boardCoins)()).filter((c) => !storedIds.has(c.id));
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${COINS_KEY}`;
  const kept = row ? asJson<CoinsStore>(row.value) : null;
  const store: CoinsStore = { day, at: new Date(now).toISOString(), rows: [...(kept?.rows ?? [])], notRead: { ...(kept?.notRead ?? {}) }, readFor: { ...(kept?.readFor ?? {}) } };
  // A coin the breakout collector now reads, or that left the board, is dropped.
  const listed = new Set(coins.map((c) => c.id));
  store.rows = store.rows.filter((r) => listed.has(r.s));
  for (const id of Object.keys(store.notRead)) if (!listed.has(id)) delete store.notRead[id];
  for (const id of Object.keys(store.readFor)) if (!listed.has(id)) delete store.readFor[id];
  const todo = coins.filter((c) => store.readFor[c.id] !== day);
  if (!todo.length) return `signals coins ${day}: done (${store.rows.length} read, ${Object.keys(store.notRead).length} not read)`;
  const spy = await (deps.spy ?? ((d: string) => spyBench(sql, [], d)))(day).catch(() => [] as DayBar[]);
  const closes = deps.closes ?? realCloses(sql, now);
  let tried = 0;
  for (const c of todo) {
    if (tried >= PER_RUN || Date.now() > deadline - 1500) break;
    tried++;
    let got: ReturnType<typeof coinSignalOf>;
    try {
      got = coinSignalOf({ id: c.id, name: c.name, bars: await closes(c), source: sourceWords(c.source) }, spy, day);
    } catch (e) {
      got = { why: e instanceof Error && e.message ? e.message.slice(0, 200) : `${sourceWords(c.source)} could not be read just now.` };
    }
    store.rows = store.rows.filter((r) => r.s !== c.id);
    delete store.notRead[c.id];
    if ("row" in got) store.rows.push(got.row);
    else store.notRead[c.id] = got.why;
    store.readFor[c.id] = day;
  }
  await sql`insert into kv (key, value, at) values (${COINS_KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const left = coins.filter((c) => store.readFor[c.id] !== day).length;
  return `signals coins ${day}: ${tried} coins read this run, ${left} left; ${store.rows.length} with a reading, ${Object.keys(store.notRead).length} not read (each with its reason)`;
}
