// e2e12: the climate-report store's trace, behind /api/jobs?mode=e2e12-check (cron secret, database window only). Reads
// the store only and writes nothing. No outside request.
import type { Sql } from "@/lib/db";
import { CLIMATE_STATIONS, addDays, stationToday } from "@/lib/climate-days";
import { CLIMATE_REFUSED_KEY, climateHolds, stallWords, stationDays, type StoreRow } from "./climate-store.ts";

const asJson = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());
async function safe<T>(f: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await f();
  } catch (e) {
    return { error: e instanceof Error ? e.message.slice(0, 200) : "failed" };
  }
}

/** The trace: the record, the reader's last good list read, the tally around the record, and the days per station. */
export async function e2e12Check(sql: Sql, opts: { asOf?: string | null; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  const stations = Object.keys(CLIMATE_STATIONS);
  const [rec] = (await sql`select value, at from kv where key = ${CLIMATE_REFUSED_KEY}`) as unknown as Array<{ value: unknown; at: unknown }>;
  const plan = { holds: climateHolds(rec ? asJson(rec.value) : null) };
  const [ok] = (await sql`select at from kv where key = 'reader-ok:nws-cli'`) as unknown as Array<{ at: unknown }>;
  // The hours around the record (3 before, 3 after) of the host it names: requests and refusals as the tally counted.
  const since = plan.holds[0]?.since ?? iso(rec?.at);
  const tally = since
    ? await safe(async () => (await sql`select to_char(hour at time zone 'UTC', 'YYYY-MM-DD"T"HH24"Z"') as hour, host, requests, refusals, failures from api_tally
        where host = any(${plan.holds.map((h) => h.host)}::text[]) and hour >= ${since}::timestamptz - interval '3 hours' and hour <= ${since}::timestamptz + interval '3 hours' order by hour, host`) as unknown as Array<{ hour: string; host: string; requests: number; refusals: number; failures: number }>)
    : [];
  const callers = since
    ? await safe(async () => (await sql`select to_char(hour at time zone 'UTC', 'YYYY-MM-DD"T"HH24"Z"') as hour, host, caller, requests, refusals from api_tally_callers
        where host = any(${plan.holds.map((h) => h.host)}::text[]) and refusals > 0 and hour >= ${since}::timestamptz - interval '3 hours' and hour <= ${since}::timestamptz + interval '3 hours' order by hour, caller`) as unknown as unknown[])
    : [];
  // The window the desk reads: the 30 finished days before the newest station's today.
  const to = addDays(stationToday(0, now), -1);
  const from = addDays(to, -29);
  const raw = (await sql`select r.station, to_char(r.day, 'YYYY-MM-DD') as day, r.source, r.final, (r.precip_month is not null) as month,
      least(r.read_at, p.read_at) as first_read
    from climate_reports r left join climate_products p on p.product_id = r.product_id
    where r.day >= ${from}::date - 31 order by r.station, r.day`) as unknown as Array<{ station: string; day: string; source: "cli" | "ncei"; final: boolean; month: boolean; first_read: unknown }>;
  const rows: StoreRow[] = raw.map((r) => ({ station: r.station, day: r.day, source: r.source, final: !!r.final, month: !!r.month, firstRead: iso(r.first_read) }));
  const days = stationDays(rows, stations, from, to, opts.asOf ?? null);
  const fills = (await sql`select station, to_char(cli_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as cli, to_char(ncei_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ncei from climate_fills order by station`) as unknown as Array<{ station: string; cli: string | null; ncei: string | null }>;
  const products = (await sql`select station, to_char(max(issued_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as newest, to_char(max(read_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "lastRead",
      count(*) filter (where parsed)::int as parsed, count(*) filter (where not parsed)::int as unparsed
    from climate_products where read_at > now() - interval '10 days' group by 1 order by 1`) as unknown as unknown[];
  const tallyRows = Array.isArray(tally) ? tally : [];
  // The ACIS feed (register 2026-12-27-e2e12-climate-store-acis-feed): its switch and the days it holds per station.
  const acis = await safe(async () => {
    const [sw] = (await sql`select value from kv where key = 'climate-acis-feed'`) as unknown as Array<{ value: unknown }>;
    const rows = (await sql`select station, count(*)::int as days, to_char(max(day), 'YYYY-MM-DD') as newest, to_char(max(read_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "lastRead" from climate_acis group by 1 order by 1`) as unknown as unknown[];
    return { switch: sw ? asJson(sw.value) : null, stations: rows };
  });
  return {
    ok: true,
    window: { from, to, asOf: opts.asOf ?? null },
    refusal: { storedAt: iso(rec?.at), holds: plan.holds.map(({ host, since: s, status }) => ({ host, since: s, status })), words: stallWords(plan.holds, tallyRows) },
    lastListRead: iso(ok?.at),
    tally,
    acis,
    refusedCallers: callers,
    stations: days.map((d) => ({ ...d, fills: fills.find((f) => f.station === d.station) ?? null, missing: d.missing.length > 8 ? [...d.missing.slice(0, 8), `+${d.missing.length - 8} more`] : d.missing })),
    totals: { days: days.reduce((s, d) => s + d.days, 0), daysBefore: opts.asOf ? days.reduce((s, d) => s + (d.daysBefore ?? 0), 0) : null },
    productsLast10Days: products,
    note: "read only; host names, times and counts only",
  };
}
