// The nightly writer and the reader of asset_features_daily, version f1 (datafound stage B; definitions in define.ts).
// Store only, no outside request. Off until /api/jobs?mode=features-on (size: about 30 values for each of ~5,000 scan
// symbols a session, ~150,000 rows a session before nulls are left out; the switch is an owner decision).
//
// Inputs: closes on the split basis from close-series.server.ts (closes_daily times its factor, filled from
// screen_days_adj), and open, high, low and volume from marketstack_eod where Marketstack holds that session AND its close
// is on the same basis (within 0.5% of ours); otherwise the OHLC features are left out (null), never guessed.
import { closesForAll, type ClosePoint } from "../close-series.server.ts";
import { CLOSE_ONLY, F1, FEATURE_VERSION, featuresAt, type Bar, type FeatureName } from "./define.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FEATURES_MODE_KEY = "features-mode";
export const FEATURES_STATE_KEY = "features-state";
/** Calendar days of closes read before the day (252 sessions plus the 126-session band percentile and slack). */
const LOOKBACK_DAYS = 560;
const SAME_BASIS = 0.005;
const CHUNK = 5000;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export type OhlcRow = { day: string; open: number | null; high: number | null; low: number | null; close: number; volume: number | null };

/** Closes with Marketstack's open, high, low and volume attached where its close agrees with ours. Pure. */
export function attachOhlc(closes: readonly ClosePoint[], ohlc: readonly OhlcRow[]): { bars: Bar[]; attached: number } {
  const by = new Map(ohlc.map((r) => [r.day, r]));
  let attached = 0;
  const bars = closes.map((p): Bar => {
    const m = by.get(p.day);
    if (!m || !(m.close > 0) || Math.abs(m.close / p.close - 1) > SAME_BASIS) return { day: p.day, close: p.close };
    attached++;
    return { day: p.day, close: p.close, open: m.open, high: m.high, low: m.low, volume: m.volume };
  });
  return { bars, attached };
}

export type FeatureRow = { security_id: string; symbol: string; day: string; feature: FeatureName; value: number; basis: string; input_store: string; n: number };

/** The rows for one symbol on one day: only values that exist (a null is a row not written). Pure. */
export function rowsFor(securityId: string, symbol: string, closes: readonly ClosePoint[], ohlc: readonly OhlcRow[], day: string): FeatureRow[] {
  const t = closes.length - 1;
  if (t < 0 || closes[t].day !== day) return [];
  const { bars } = attachOhlc(closes, ohlc);
  const f = featuresAt(bars, t);
  const out: FeatureRow[] = [];
  for (const name of F1) {
    const v = f[name];
    if (v.value == null) continue;
    out.push({ security_id: securityId, symbol, day, feature: name, value: v.value, basis: "split", input_store: CLOSE_ONLY.has(name) ? closes[t].store : `${closes[t].store}+marketstack_eod`, n: v.n });
  }
  return out;
}

export async function setFeaturesMode(sql: Sql, on: boolean): Promise<{ on: boolean }> {
  await sql`insert into kv (key, value, at) values (${FEATURES_MODE_KEY}, ${JSON.stringify({ on })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { on };
}

/** The collector step "features": the newest stored session, once. */
export async function runFeatures(sql: Sql, opts: { until: number; force?: boolean }): Promise<string> {
  const [mode] = await sql<{ value: unknown }>`select value from kv where key = ${FEATURES_MODE_KEY}`;
  if (!asJson<{ on?: boolean } | null>(mode?.value ?? null)?.on && !opts.force) return "features off (switch: /api/jobs?mode=features-on)";
  const [newest] = await sql<{ d: unknown }>`select max(day) as d from closes_daily`;
  if (newest?.d == null) return "features wait: closes_daily is empty";
  const day = dayOf(newest.d);
  const [state] = await sql<{ value: unknown }>`select value from kv where key = ${FEATURES_STATE_KEY}`;
  if (!opts.force && asJson<{ day?: string } | null>(state?.value ?? null)?.day === day) return `features up to date (${day})`;
  if (opts.until - Date.now() < 40_000) return "features wait for a run with more time";

  const ids = await sql<{ value: string; security_id: string }>`select value, security_id from security_ids where scheme = 'yahoo' and valid_to is null`;
  if (!ids.length) return "features wait: the security master is empty";
  const idOf = new Map(ids.map((r) => [r.value, r.security_id]));
  const from = minusDays(day, LOOKBACK_DAYS);
  const closes = await closesForAll(sql, from, day);
  type Agg = { symbol: string; d: unknown[]; o: Array<number | null>; h: Array<number | null>; l: Array<number | null>; c: number[]; v: Array<number | null> };
  const eod = await sql<Agg>`
    select q.symbol, array_agg(e.day order by e.day) as d, array_agg(e.open order by e.day) as o, array_agg(e.high order by e.day) as h,
      array_agg(e.low order by e.day) as l, array_agg(e.close order by e.day) as c, array_agg(e.volume order by e.day) as v
    from marketstack_eod e join marketstack_queue q on q.ms_symbol = e.symbol
    where e.day between ${from}::date and ${day}::date group by q.symbol`.catch(() => [] as Agg[]);
  const ohlcOf = new Map(eod.map((a) => [a.symbol, (a.d ?? []).map((d, i): OhlcRow => ({ day: dayOf(d), open: a.o[i], high: a.h[i], low: a.l[i], close: Number(a.c[i]), volume: a.v[i] }))]));

  const rows: FeatureRow[] = [];
  let noId = 0;
  let notToday = 0;
  for (const [symbol, pts] of closes) {
    const id = idOf.get(symbol);
    if (!id) {
      noId++;
      continue;
    }
    const r = rowsFor(id, symbol, pts, ohlcOf.get(symbol) ?? [], day);
    if (!r.length) notToday++;
    rows.push(...r);
  }
  for (let i = 0; i < rows.length; i += CHUNK) {
    if (opts.until - Date.now() < 5_000) return `features stopped for time at ${i} of ${rows.length} rows for ${day}; the next run finishes`;
    await sql.query(
      `insert into asset_features_daily (security_id, symbol, day, feature, value, basis, input_store, n, known_at, version)
       select security_id, symbol, day, feature, value, basis, input_store, n, now(), $2 from jsonb_to_recordset($1::jsonb)
         as x(security_id text, symbol text, day date, feature text, value float8, basis text, input_store text, n int)
       on conflict (security_id, day, feature, version) do nothing`,
      [JSON.stringify(rows.slice(i, i + CHUNK)), FEATURE_VERSION],
    );
  }
  const symbols = new Set(rows.map((r) => r.symbol)).size;
  const note = `features ${FEATURE_VERSION} for ${day}: ${rows.length} values for ${symbols} symbols (${noId} without a security id, ${notToday} with no close that day)`;
  await sql`insert into kv (key, value, at) values (${FEATURES_STATE_KEY}, ${JSON.stringify({ day, rows: rows.length, symbols, noId, note })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return note;
}

export type FeatureQuery = { securityIds?: readonly string[]; symbols?: readonly string[]; features: readonly FeatureName[]; from: string; to?: string; knownBy?: string; version?: string };

/**
 * Feature values, point in time: with knownBy, only values whose known_at is at or before it (what a decision made then
 * could have read). Returns rows oldest first.
 */
export async function readFeatures(sql: Sql, q: FeatureQuery): Promise<Array<{ securityId: string; symbol: string; day: string; feature: string; value: number; n: number; knownAt: string }>> {
  const to = q.to ?? q.from;
  const rows = await sql<{ security_id: string; symbol: string; day: unknown; feature: string; value: number; n: number; known_at: unknown }>`
    select security_id, symbol, day, feature, value, n, known_at from asset_features_daily
    where version = ${q.version ?? FEATURE_VERSION} and feature = any(${[...q.features]}::text[]) and day between ${q.from}::date and ${to}::date
      and (${q.securityIds ? [...q.securityIds] : null}::text[] is null or security_id = any(${q.securityIds ? [...q.securityIds] : null}::text[]))
      and (${q.symbols ? [...q.symbols] : null}::text[] is null or symbol = any(${q.symbols ? [...q.symbols] : null}::text[]))
      and (${q.knownBy ?? null}::timestamptz is null or known_at <= ${q.knownBy ?? null}::timestamptz)
    order by day, security_id, feature`;
  return rows.map((r) => ({ securityId: r.security_id, symbol: r.symbol, day: dayOf(r.day), feature: r.feature, value: Number(r.value), n: Number(r.n), knownAt: r.known_at instanceof Date ? r.known_at.toISOString() : String(r.known_at) }));
}
