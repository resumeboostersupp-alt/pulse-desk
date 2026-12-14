// The collector step "price adjustments" and the reader of adjusted closes (rule and reasons: price-adjustments.ts).
//
// HOST. query1.finance.yahoo.com, the chart request the stock page already makes (3 months of daily bars with split
// events), through politeFetch (Yahoo's shared two lanes), at most PER_RUN stocks a run and 10 seconds in all. A
// refusal (403, 418, 429, 451 or a challenge) stops the step for a day (kv "price-adjust:state"); nothing else is tried.
// A stock-day found to be a real move is remembered in the same kv row so it is not asked about again.
import type { Sql } from "./db.ts";
import { politeFetch } from "./polite-fetch.ts";
import { parseYahooDaily } from "./price-quality.ts";
import { PER_RUN, adjustNote, confirmSplit, splitSuspects, type Adjustment, type StoredClose } from "./price-adjustments.ts";

const STATE_KEY = "price-adjust:state";
const LOOK_BACK_DAYS = 60;
const REFUSED = new Set([403, 418, 429, 451]);
type State = { checked?: Record<string, string>; fails?: Record<string, number>; pausedAt?: number; pausedWhy?: string };
/** Failed reads (no answer, not a refusal) after which a jump is no longer asked about (backlog, from bugsweep3:62). */
export const GIVE_UP_AFTER = 3;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const yahooSymbol = (s: string) => s.replace(/[./ ]/g, "-");

export type AdjustDeps = { fetch?: Fetch; now?: number; budgetMs?: number };

export async function collectPriceAdjustments(sql: Sql, deps: AdjustDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  const state: State = kept ? asJson<State>(kept.value) ?? {} : {};
  if (state.pausedAt && now - state.pausedAt < 86_400_000) return `price adjustments paused: ${state.pausedWhy ?? "Yahoo refused"}; not asked for a day`;
  const from = new Date(now - LOOK_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  // Only the jumps are fetched from the database (a window function), never the whole table.
  const rows = await sql<{ symbol: string; day: string; close: number; prev_day: string; prev: number }>`
    select symbol, day::text as day, close, prev_day::text as prev_day, prev from (
      select symbol, day, close, lag(close) over (partition by symbol order by day) as prev, lag(day) over (partition by symbol order by day) as prev_day
      from screen_days where day >= ${from}::date
    ) x where prev > 0 and (close / prev >= 1.45 or close / prev <= 0.69)`;
  const have = await sql<{ symbol: string; effective: string }>`select symbol, effective::text as effective from price_adjustments where effective >= ${from}::date`;
  const done = new Set(have.map((r) => `${r.symbol}|${r.effective}`));
  const checked: Record<string, string> = Object.fromEntries(Object.entries(state.checked ?? {}).filter(([k]) => k.split("|")[1] >= from));
  const fails: Record<string, number> = Object.fromEntries(Object.entries(state.fails ?? {}).filter(([k]) => k.split("|")[1] >= from && !checked[k]));
  const failedOnce = (key: string) => {
    fails[key] = (fails[key] ?? 0) + 1;
    if (fails[key] >= GIVE_UP_AFTER) {
      checked[key] = `gave up after ${fails[key]} failed reads`;
      delete fails[key];
    }
  };
  const pairs: StoredClose[] = rows.flatMap((r) => [{ symbol: r.symbol, day: r.prev_day, close: Number(r.prev) }, { symbol: r.symbol, day: r.day, close: Number(r.close) }]);
  // splitSuspects pairs consecutive rows per symbol; only the true (prev, day) pairs are kept.
  const truePairs = new Set(rows.map((r) => `${r.symbol}|${r.prev_day}|${r.day}`));
  const suspects = splitSuspects(pairs).filter((s) => truePairs.has(`${s.symbol}|${s.prevDay}|${s.day}`) && !done.has(`${s.symbol}|${s.day}`) && !checked[`${s.symbol}|${s.day}`]);
  const until = Date.now() + Math.max(0, Math.min(deps.budgetMs ?? 10_000, 10_000));
  const found: Adjustment[] = [];
  let real = 0;
  let failed = 0;
  let asked = 0;
  for (const s of suspects.slice(0, PER_RUN)) {
    if (Date.now() >= until) break;
    asked++;
    try {
      const res = await politeFetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(s.symbol))}?interval=1d&range=3mo&events=div%2Csplit`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, timeoutMs: 8000 }, deps.fetch ? { fetchFn: deps.fetch, shareHolds: false } : {});
      if (REFUSED.has(res.status)) {
        state.pausedAt = now;
        state.pausedWhy = `query1.finance.yahoo.com answered ${res.status}`;
        break;
      }
      if (res.status !== 200) { failed++; failedOnce(`${s.symbol}|${s.day}`); continue; }
      const parsed = parseYahooDaily(await res.json());
      if (!parsed) { failed++; failedOnce(`${s.symbol}|${s.day}`); continue; }
      const adj = confirmSplit(s, parsed.events.splits);
      if (adj) found.push(adj);
      else { real++; checked[`${s.symbol}|${s.day}`] = "no split"; }
    } catch {
      failed++;
      failedOnce(`${s.symbol}|${s.day}`);
    }
  }
  if (found.length) {
    await sql`insert into price_adjustments (symbol, effective, factor, kind, ratio, source)
      select x.symbol, x.effective::date, x.factor, x.kind, x.ratio, x.source from jsonb_to_recordset(${JSON.stringify(found)}::jsonb) as x(symbol text, effective text, factor float8, kind text, ratio text, source text)
      on conflict (symbol, effective, kind) do nothing`;
  }
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify({ ...state, checked, fails })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (state.pausedAt === now) return `price adjustments paused: ${state.pausedWhy}; ${found.length} recorded before it`;
  return adjustNote(found.length, real, Math.max(0, suspects.length - asked), failed);
}

/** The adjustments on file for these symbols (all of them when none are named), newest first. */
export async function adjustmentsFor(sql: Sql, symbols?: readonly string[]): Promise<Adjustment[]> {
  try {
    const rows = symbols?.length
      ? await sql<{ symbol: string; effective: string; factor: number; ratio: string; source: string }>`select symbol, effective::text as effective, factor, ratio, source from price_adjustments where symbol = any(${[...symbols]}::text[]) order by effective desc`
      : await sql<{ symbol: string; effective: string; factor: number; ratio: string; source: string }>`select symbol, effective::text as effective, factor, ratio, source from price_adjustments order by effective desc limit 500`;
    return rows.map((r) => ({ symbol: r.symbol, effective: r.effective, factor: Number(r.factor), kind: "split" as const, ratio: r.ratio, source: r.source }));
  } catch {
    return [];
  }
}
