// bp4 (beat the price, round 4 of 30, 2026-12-26): the read-only counts route GET /api/jobs?mode=bp4-check and the
// Climate rows' "why no chance of our own" words. This site's store only: no request leaves the server, nothing is
// written, and no outcome is read (no hit, no grade, no btc15 chance, no exchange result's value).
//   sday     the settlement-day rows (kind wx-sday) by climate date and write hour, and the silent station-hours by reason
//   btc      the btc15 rows by write day: asked, quoted, up questions, quotes within 120 s of the row, settled results
//            carried (a count), and why a row has no quote
//   climate  the Climate crowd rows by write day: with a chance of our own, with the rain challengers, with the why
// Not advice.
import type { Sql } from "@/lib/db";

/** Why a Climate card's contract carries no chance of our own (written on its crowd row as oursWhy). */
export function climateOursWhy(card: { rain?: unknown }): string {
  return card.rain
    ? "rain: our chances are the registered rain-month challengers (oursRain, oursRain2), kept beside the price until they are judged; the card itself names no chance"
    : "no chance of our own on this card: the price only";
}

export type Bp4Check = {
  ok: boolean;
  registerIds: string[];
  sday: Array<{ day: string; hour: string; rows: number; stations: number }>;
  sdaySilent: Array<{ why: string; rows: number }>;
  btc: Array<{ day: string; rows: number; asked: number; quoted: number; up: number; within120: number; pastResults: number }>;
  btcWhy: Array<{ why: string; rows: number }>;
  climate: Array<{ day: string; rows: number; ours: number; rain: number; rain2: number; why: number }>;
  note: string;
};

/** Read only. Counts only, never an outcome. */
export async function bp4Check(sql: Sql): Promise<Bp4Check> {
  const sday = await sql<{ day: string; hour: string; rows: number; stations: number }>`
    select split_part(slot, 'T', 1) as day, split_part(slot, 'T', 2) as hour, count(*)::int as rows, count(distinct detail->>'station')::int as stations
    from estimates where kind = 'wx-sday' and subject not like 'silent:%' group by 1, 2 order by 1 desc, 2 limit 120`;
  const sdaySilent = await sql<{ why: string; rows: number }>`
    select coalesce(detail->>'why', 'none') as why, count(*)::int as rows from estimates
    where kind = 'wx-sday' and subject like 'silent:%' group by 1 order by 2 desc limit 20`;
  const btc = await sql<{ day: string; rows: number; asked: number; quoted: number; up: number; within120: number; past: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail ? 'kxV')::int as asked,
      count(*) filter (where jsonb_typeof(detail->'kx') = 'object')::int as quoted,
      count(*) filter (where detail->'kx'->>'up' = 'true')::int as up,
      count(*) filter (where jsonb_typeof(detail->'kx') = 'object' and abs(extract(epoch from (made_at - (detail->'kx'->>'at')::timestamptz))) <= 120)::int as within120,
      coalesce(sum(case when jsonb_typeof(detail->'kxPast') = 'array' then jsonb_array_length(detail->'kxPast') else 0 end), 0)::int as past
    from estimates where kind = 'btc15' and made_at >= now() - interval '14 days' group by 1 order by 1 desc limit 14`;
  const btcWhy = await sql<{ why: string; rows: number }>`
    select detail->>'kxWhy' as why, count(*)::int as rows from estimates
    where kind = 'btc15' and detail ? 'kxWhy' and made_at >= now() - interval '14 days' group by 1 order by 2 desc limit 20`;
  const climate = await sql<{ day: string; rows: number; ours: number; rain: number; rain2: number; why: number }>`
    select slot as day, count(*)::int as rows,
      count(*) filter (where jsonb_typeof(detail->'ours') = 'number')::int as ours,
      count(*) filter (where jsonb_typeof(detail->'oursRain') = 'number')::int as rain,
      count(*) filter (where jsonb_typeof(detail->'oursRain2') = 'number')::int as rain2,
      count(*) filter (where detail ? 'oursWhy')::int as why
    from estimates where kind = 'crowd' and detail->>'group' = 'Climate' group by 1 order by 1 desc limit 30`;
  const n = (v: unknown) => Number(v ?? 0);
  const sdayRows = sday.reduce((s, r) => s + n(r.rows), 0);
  const asked = btc.reduce((s, r) => s + n(r.asked), 0);
  return {
    ok: true,
    registerIds: ["2026-12-26-bp4-weather-settlement-day-forward", "2026-12-26-bp4-btc15-exchange-quote-forward"],
    sday: sday.map((r) => ({ day: String(r.day), hour: String(r.hour), rows: n(r.rows), stations: n(r.stations) })),
    sdaySilent: sdaySilent.map((r) => ({ why: String(r.why), rows: n(r.rows) })),
    btc: btc.map((r) => ({ day: String(r.day), rows: n(r.rows), asked: n(r.asked), quoted: n(r.quoted), up: n(r.up), within120: n(r.within120), pastResults: n(r.past) })),
    btcWhy: btcWhy.map((r) => ({ why: String(r.why), rows: n(r.rows) })),
    climate: climate.map((r) => ({ day: String(r.day), rows: n(r.rows), ours: n(r.ours), rain: n(r.rain), rain2: n(r.rain2), why: n(r.why) })),
    note: `${sdayRows} settlement-day rows and ${asked} btc15 rows with a quote request so far; counts only, nothing graded is read.`,
  };
}
