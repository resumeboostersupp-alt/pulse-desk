// bp4 (beat the price, round 4 of 30, 2026-12-26): the two writers' store and request plumbing, kept apart from
// ledger.server.ts so a test can run them on an in-memory database with a fake request.
//   writeSettlementDay  the collector step "weather settlement day" (register 2026-12-26-bp4-weather-settlement-day-
//                       forward): the Weather board answer and the stored METAR read, both already held by the server,
//                       turned into wx-sday rows (one per range and write hour) or one silent row per station and hour.
//   btcQuote            the btc step's one Kalshi request (register 2026-12-26-bp4-btc15-exchange-quote-forward), made
//                       through the caller's paced reader; a failure or refusal becomes kxWhy and never stops the row.
// Not advice.
import type { Sql } from "@/lib/db";
import { btcQuoteFields, btcQuotePath, type KxFields } from "./btc-quote.ts";
import { bp4Params } from "./params.ts";
import { sdayChallenger, sdaySlot, type SdayCity, type SdayMetar } from "./settlement-day.ts";

const DUE_AFTER_CLOSE_MS = 2 * 3600_000;

/**
 * Writes the settlement-day rows for every city of the board at `writeAt`. `closes` gives a contract's close (ISO) for its
 * due time. On conflict nothing is written, so the first run inside a write hour is the one that stands.
 */
export async function writeSettlementDay(sql: Sql, board: SdayCity[], metar: { at: number | null; rows: SdayMetar[] }, writeAt: number): Promise<string> {
  const P = bp4Params.sday;
  let written = 0;
  let silent = 0;
  const reasons = new Map<string, number>();
  for (const city of board) {
    const res = sdayChallenger(city, metar.rows.find((m) => m.station === city.station) ?? null, metar.at, writeAt);
    if (res.hour == null) continue; // outside the station's write hours: nothing to write, nothing silent
    const slot = sdaySlot(res.day, res.hour);
    // The first run inside the hour stands for the whole station-hour: a later run in the same hour adds nothing.
    const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${P.kind} and slot = ${slot} and detail->>'station' = ${city.station}`;
    if (Number(had?.n ?? 0) > 0) continue;
    if (!res.rows.length) {
      reasons.set(res.why ?? "silent", (reasons.get(res.why ?? "silent") ?? 0) + 1);
      const due = new Date(writeAt + 36 * 3600_000).toISOString();
      const out = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
        values (${P.kind}, ${`silent:${city.station}`}, ${slot}, ${due}::timestamptz, null, ${JSON.stringify({ v: P.version, station: city.station, day: res.day, hour: res.hour, why: res.why })}::jsonb)
        on conflict (kind, subject, slot) do nothing returning id`;
      silent += out.length;
      continue;
    }
    const closesOf = new Map(city.days.flatMap((d) => d.rows.map((r) => [r.ticker, r.closes ?? null] as const)));
    for (const row of res.rows) {
      const closes = closesOf.get(row.ticker);
      const closeMs = closes ? Date.parse(closes) : NaN;
      const due = new Date((Number.isFinite(closeMs) ? closeMs : writeAt + 24 * 3600_000) + DUE_AFTER_CLOSE_MS).toISOString();
      const out = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
        values (${P.kind}, ${row.ticker}, ${slot}, ${due}::timestamptz, ${row.detail.oursSday}, ${JSON.stringify(row.detail)}::jsonb)
        on conflict (kind, subject, slot) do nothing returning id`;
      written += out.length;
    }
  }
  const why = [...reasons].map(([w, n]) => `${w} ${n}`).join(", ");
  return `settlement day ${written}${silent ? `; silent ${silent}${why ? ` (${why})` : ""}` : ""}`;
}

/** The btc15 row's quote fields from one request through `getJson` (the caller's paced Kalshi reader). Never throws. */
export async function btcQuote(getJson: (url: string, ms: number) => Promise<unknown>, settle: string, now = Date.now(), clock: () => number = Date.now): Promise<KxFields> {
  const P = bp4Params.btc;
  const url = `https://api.elections.kalshi.com/trade-api/v2${btcQuotePath(now, settle)}`;
  try {
    const json = await getJson(url, P.timeoutMs);
    return btcQuoteFields(json, settle, clock());
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { kx: null, kxWhy: `request failed: ${msg.slice(0, 80)}`, kxPast: [], kxV: P.version };
  }
}
