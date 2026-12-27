// bp11: the switch, the dry read and the check of the station correction's second source (correction.ts; register
// 2026-12-27-bp11-weather-correction-acis-input). Never asks api.weather.gov or ACIS: the ACIS days are the ones the
// e2e12 feed already keeps in climate_acis.
import type { Sql } from "@/lib/db";
import { CLIMATE_STATIONS, HISTORY_DAYS, mergeDays, stationToday, wantedDays, type ClimateRow } from "@/lib/climate-days";
import { InputRefused } from "@/lib/audit14/weather-inputs";
import { CORRECTION_SWITCH_KEY, acisRows, agreementOf, correctionDaysOf, dryClean, missesFrom, shiftOf, type StoredAcis } from "./correction.ts";

const asJson = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);
const r2 = (x: number | null) => (x == null ? null : Math.round(x * 100) / 100);

/** Off unless the switch row says on; an unreadable switch is off (the store's own days, as before). */
export async function correctionOn(sql: Sql): Promise<boolean> {
  try {
    const [row] = (await sql`select value from kv where key = ${CORRECTION_SWITCH_KEY}`) as unknown as Array<{ value: unknown }>;
    return row ? (asJson(row.value) as { on?: unknown } | null)?.on === true : false;
  } catch {
    return false;
  }
}
export async function setCorrection(sql: Sql, on: boolean, now = Date.now()) {
  const value = { on, at: new Date(now).toISOString() };
  await sql`insert into kv (key, value, at) values (${CORRECTION_SWITCH_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, switch: value, note: "the Weather board keeps its correction for up to 6 hours, so the first rows on the new days come within 6 hours" };
}

/** The station's usable ACIS days from `from`, as store rows; none when the table cannot be read. */
export async function storedAcisRows(sql: Sql, station: string, from: string): Promise<ClimateRow[]> {
  const st = CLIMATE_STATIONS[station];
  if (!st) return [];
  try {
    const rows = (await sql`select to_char(day, 'YYYY-MM-DD') as day, high, low, read_at from climate_acis where station = ${station} and day >= ${from}::date order by day`) as unknown as Array<{ day: string; high: number | null; low: number | null; read_at: string | Date | null }>;
    const days: StoredAcis[] = rows.map((r) => ({ day: r.day, high: r.high == null ? null : Number(r.high), low: r.low == null ? null : Number(r.low), readAt: r.read_at == null ? null : new Date(r.read_at).toISOString() }));
    return acisRows(station, days, st.stdOffset);
  } catch {
    return [];
  }
}

export type CorrectionCity = { station: string; kind: "high" | "low"; lat: number; lon: number; stdOffset: number; page: boolean };
export type CorrectionDeps = { cities: readonly CorrectionCity[]; models: readonly string[]; runs: (c: CorrectionCity) => Promise<Parameters<typeof missesFrom>[0]>; now?: number };

/** Both versions of a station's finished days: the store's own, and with the ACIS days. */
async function bothDays(sql: Sql, station: string, stdOffset: number, now: number) {
  const { storedRows } = await import("@/lib/climate-days.server");
  const today = stationToday(stdOffset, now);
  const wanted = wantedDays(today, HISTORY_DAYS);
  const [from, to] = [wanted[0], wanted[wanted.length - 1]];
  const stored = await storedRows(sql, station, from);
  const acis = await storedAcisRows(sql, station, from);
  return { today, stored, acis, before: mergeDays(stored, from, to), after: mergeDays([...stored, ...acis], from, to) };
}

/**
 * The dry read: per station, how often ACIS equals the final climate report, and the correction made both ways from one
 * previous-runs request a station (the board's own request). Writes nothing.
 */
export async function correctionDry(sql: Sql, deps: CorrectionDeps) {
  const now = deps.now ?? Date.now();
  const stations = [];
  const page = [];
  let refused: string | null = null;
  for (const c of deps.cities) {
    const d = await bothDays(sql, c.station, c.stdOffset, now);
    const agree = agreementOf(c.station, c.kind, d.stored, d.acis);
    if (c.page) page.push(agree);
    let correction: unknown;
    try {
      // A refusal ends the requests of this run; the comparison of the readings goes on.
      if (refused) throw new Error(`not asked: ${refused}`);
      const runs = await deps.runs(c);
      const [b, a] = [missesFrom(runs, deps.models, d.before, c.kind, d.today), missesFrom(runs, deps.models, d.after, c.kind, d.today)];
      const [sb, sa] = [shiftOf(b.misses), shiftOf(a.misses)];
      correction = {
        now: { shift: r2(sb.shift), spread: r2(sb.spread), days: b.days },
        withAcis: { shift: r2(sa.shift), spread: r2(sa.spread), days: a.days },
        centreMoveF: sb.shift != null && sa.shift != null ? r2(sa.shift - sb.shift) : null,
      };
    } catch (e) {
      if (e instanceof InputRefused) refused = e.message;
      correction = { error: e instanceof Error ? e.message.slice(0, 120) : "failed" };
    }
    stations.push({ station: c.station, kind: c.kind, page: c.page, agree, correction });
  }
  const pairs = page.reduce((s, a) => s + a.days, 0);
  return { ok: true, dry: true, wrote: false, at: new Date(now).toISOString(), clean: dryClean(page), pairs, equal: page.reduce((s, a) => s + a.equal, 0), switchOn: await correctionOn(sql), stations, note: "clean is the registered bar on the seven Weather-page stations; no price, chance or outcome is read" };
}

/** Read only, store only: the switch, the finished days the correction uses now, and the rows written by source. */
export async function correctionCheck(sql: Sql, stations: ReadonlyArray<{ station: string; stdOffset: number }>, now = Date.now()) {
  const [sw] = (await sql`select value from kv where key = ${CORRECTION_SWITCH_KEY}`) as unknown as Array<{ value: unknown }>;
  const on = await correctionOn(sql);
  const held = [];
  for (const s of stations) {
    const d = await bothDays(sql, s.station, s.stdOffset, now);
    const window = wantedDays(d.today, 21)[0];
    const of = (m: typeof d.before) => correctionDaysOf([...m.values()].filter((x) => x.day >= window));
    held.push({ station: s.station, now: of(on ? d.after : d.before), other: of(on ? d.before : d.after) });
  }
  const rows = (await sql`select kind, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where jsonb_typeof(detail->'correctionDays') = 'object')::int as stamped,
      count(*) filter (where (detail->'correctionDays'->>'acis')::int > 0)::int as "withAcis",
      min((detail->'correctionDays'->>'n')::int) as "fewestDays", min(detail->'correctionDays'->>'newest') as "oldestNewest"
    from estimates where made_at > ${new Date(now - 5 * 86400_000).toISOString()}::timestamptz and (kind = 'wx-more' or (kind = 'crowd' and detail->>'group' = 'Weather'))
    group by 1, 2 order by 1, 2`) as unknown as unknown[];
  return { ok: true, switch: sw ? asJson(sw.value) : null, held, rows, note: "read only; counts and dates only, no chance, price or outcome" };
}
