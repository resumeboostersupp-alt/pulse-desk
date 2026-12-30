// Collector step "signals world" (tabs11, owner 2026-12-20: "Yes to all three decisions"): a BUY / NOT A BUY reading
// for each of the 34 world stock indexes on the board, which neither the nightly scan nor the breakout collector's
// frozen list reads (their Signal cells said "not read").
//
// Same rule, same arithmetic: each index's daily closes go through indexSignalOf (asset-signal.ts), the coins' and
// futures' facts, SPY comparison and indicator rule. An index the rule cannot read gets its reason in words instead.
//
// Where the closes come from: Yahoo's daily chart, through the breakout collector's own reader (readChart), so no new
// host and no new client. It honours that reader's refusal pause (one reader per host): while Yahoo's last refusal is
// under a day old it reads nothing, and a refusal here starts the same pause. Each index is read at most once per
// session; a run reads at most PER_RUN inside its time budget and picks up where the last stopped.
//
// Cost (measured, not guessed): every run stores what it spent in `cost` (requests, bytes, milliseconds) and the step
// line says it; the day's total is one Yahoo chart request per index, 34 a session.
//
// Writes: kv "signals1-world" (same shape as the coins' store), merged into the coins-and-futures readings by
// readSignalsToday and assetSignalFor. Display only: nothing here is a registered test or a grade.
import type { Sql } from "../db.ts";
import { olderParser, parserVersion } from "../parser-versions.ts";
import { indexSignalOf, type DayBar } from "./asset-signal.ts";
import { ASSETS_KEY, WORLD_KEY, spyBench, type AssetsStore, type CoinsStore } from "./today.server.ts";

export { WORLD_KEY };
/** Indexes read per run at most (each is one chart request). */
export const PER_RUN = 12;

export type WorldItem = { id: string; name: string };
export type WorldStore = CoinsStore & { cost?: { requests: number; bytes: number; ms: number; at: string }; /** e2e15: index -> the version of the parser its reading was made by (none = 1). */ pv?: Record<string, number> };
export type WorldDeps = {
  now?: number;
  budgetMs?: number;
  indexes?: () => Promise<WorldItem[]>;
  /** Daily closes for one index, oldest first; a thrown Error's message is the reason shown. `refused` stops the run. */
  closes?: (c: WorldItem, day: string, meter: Meter) => Promise<DayBar[]>;
  spy?: (day: string) => Promise<DayBar[]>;
  /** The session the readings are for (default: the last closed NYSE session). */
  day?: string;
};
type Meter = { requests: number; bytes: number; see?: (answer: unknown, yahoo: string) => void };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** Raised by a reader that was turned down: the run stops and the shared pause starts. */
export class WorldRefused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`Yahoo Finance turned the request down (${status}); reading pauses for a day.`);
    this.status = status;
  }
}

async function boardIndexes(): Promise<WorldItem[]> {
  const { WORLD_INDEXES } = await import("../market-lists.ts");
  return WORLD_INDEXES.map((x) => ({ id: x.id, name: x.name }));
}

async function realCloses(c: WorldItem, day: string, meter: Meter): Promise<DayBar[]> {
  const { readChart, Refused } = await import("../breakout-forward.server.ts");
  const { seeing } = await import("../audit32/clocks.server.ts");
  const fetcher = seeing(async (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => {
    meter.requests++;
    const res = await fetch(url, init);
    const body = await res.text();
    meter.bytes += body.length;
    return new Response(body, { status: res.status, headers: res.headers });
  }, meter.see ?? (() => undefined));
  try {
    const bars = await readChart(fetcher, c.id, "futures", day);
    if (!bars) throw new Error("Yahoo Finance has no daily chart for it.");
    return bars.days.map((d, i) => ({ day: d, close: bars.close[i] }));
  } catch (e) {
    if (e instanceof Refused) throw new WorldRefused(e.status);
    throw e;
  }
}

export async function collectSignalWorld(sql: Sql, deps: WorldDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const started = Date.now();
  const deadline = started + (deps.budgetMs ?? 20_000);
  const { lastClosedSession } = await import("../nyse-calendar.ts");
  const day = deps.day ?? lastClosedSession(now);
  const { REFUSAL_KEY } = await import("../breakout-forward.server.ts");
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[WORLD_KEY, ASSETS_KEY, REFUSAL_KEY]}::text[])`;
  const of = <T,>(k: string) => {
    const r = kv.find((x) => x.key === k);
    return r ? asJson<T>(r.value) : null;
  };
  const refusal = of<{ at: string; status: number }>(REFUSAL_KEY);
  if (refusal && now - Date.parse(refusal.at) < 24 * 3600_000) return `signals world paused: Yahoo Finance turned a request down (${refusal.status}) at ${refusal.at}`;
  const stored = new Set((of<AssetsStore>(ASSETS_KEY)?.rows ?? []).map((r) => r.s));
  const indexes = (await (deps.indexes ?? boardIndexes)()).filter((c) => !stored.has(c.id));
  const kept = of<WorldStore>(WORLD_KEY);
  const store: WorldStore = { day, at: new Date(now).toISOString(), rows: [...(kept?.rows ?? [])], notRead: { ...(kept?.notRead ?? {}) }, readFor: { ...(kept?.readFor ?? {}) }, pv: { ...(kept?.pv ?? {}) } };
  const listed = new Set(indexes.map((c) => c.id));
  store.rows = store.rows.filter((r) => listed.has(r.s));
  for (const id of Object.keys(store.notRead)) if (!listed.has(id)) delete store.notRead[id];
  for (const id of Object.keys(store.readFor)) if (!listed.has(id)) delete store.readFor[id];
  for (const id of Object.keys(store.pv!)) if (!listed.has(id)) delete store.pv![id];
  const waits = (c: WorldItem) => store.readFor[c.id] !== day || olderParser(WORLD_KEY, { pv: store.pv![c.id] });
  const todo = indexes.filter(waits);
  if (!todo.length) return `signals world ${day}: done (${store.rows.length} read, ${Object.keys(store.notRead).length} not read)`;
  const spy = await (deps.spy ?? ((d: string) => spyBench(sql, [], d)))(day).catch(() => [] as DayBar[]);
  const closes = deps.closes ?? realCloses;
  const clocks = (await import("../audit32/clocks.server.ts")).clockNotes(now);
  const meter: Meter = { requests: 0, bytes: 0, see: clocks.see };
  let tried = 0;
  let refused: WorldRefused | null = null;
  for (const c of todo) {
    if (tried >= PER_RUN || Date.now() > deadline - 1500) break;
    let got: ReturnType<typeof indexSignalOf>;
    try {
      got = indexSignalOf({ id: c.id, name: c.name, bars: await closes(c, day, meter) }, spy, day);
    } catch (e) {
      if (e instanceof WorldRefused) {
        refused = e;
        break;
      }
      got = { why: e instanceof Error && e.message ? `Yahoo Finance: ${e.message.slice(0, 180)}` : "Yahoo Finance could not be read just now." };
    }
    tried++;
    store.rows = store.rows.filter((r) => r.s !== c.id);
    delete store.notRead[c.id];
    if ("row" in got) store.rows.push(got.row);
    else store.notRead[c.id] = got.why;
    store.readFor[c.id] = day;
    store.pv![c.id] = parserVersion(WORLD_KEY);
  }
  const ms = Date.now() - started;
  await clocks.keep(sql);
  store.cost = { requests: meter.requests, bytes: meter.bytes, ms, at: new Date(now).toISOString() };
  await sql`insert into kv (key, value, at) values (${WORLD_KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (refused) await sql`insert into kv (key, value, at) values (${REFUSAL_KEY}, ${JSON.stringify({ status: refused.status, at: new Date(now).toISOString(), host: "query1.finance.yahoo.com" })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const left = indexes.filter(waits).length;
  const cost = `cost ${meter.requests} requests, ${Math.round(meter.bytes / 1024)} KB, ${(ms / 1000).toFixed(1)} s`;
  return `signals world ${day}: ${tried} indexes read this run, ${left} left; ${store.rows.length} with a reading, ${Object.keys(store.notRead).length} not read (each with its reason); ${cost}${refused ? `; stopped: ${refused.message}` : ""}`;
}
