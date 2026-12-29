// The settlement stations' finished days, from this site's own store, filled from the issuer (climate-days.ts says why).
//
// A reader asks for a station; before reading the store, the station is topped up when its turn is due:
//   - CLI list (api.weather.gov /products/types/CLI/locations/<code>): at most every 3 hours per station, whoever asks
//     (an atomic claim in climate_fills). Each product on the list is fetched once, ever (climate_products), at most
//     20 per fill; every parsed report is kept in climate_reports.
//   - NCEI daily summaries (www.ncei.noaa.gov, dataset daily-summaries): only when a wanted day is missing from the
//     store and older than the oldest report the NWS still lists; at most once a day per station.
// Steady state: about 8 list reads and 2 new reports a day per station on api.weather.gov, and no NCEI reads at all.
// A 403 or 429 (or a bot page) from either host is recorded in kv `climate-days:refused`. NCEI is not asked again by
// this module until the record is removed (house rule: stop, record, never switch client). api.weather.gov is a
// short-wait host (weak47, owner 2026-12-29; ingest/stored-pauses.ts): when its wait has run (an hour, doubling with each
// refusal in a row, a day at most) ONE reader asks for ONE station's list; an answer removes the record and every
// station goes on at its normal turns, a refusal starts the longer wait. A bot-check page still holds it until a person
// removes the record. A failed fill never stops a read: the store answers with what it holds.

import { getSql, type Sql } from "@/lib/db";
import { parseCliDetail, productText } from "@/lib/outside/nws-climate";
import { nceiDailyUrl, parseNceiDaily } from "@/lib/outside/ncei-daily";
import { gatedHost } from "@/lib/ingest/refused-hosts";
import { shortWait, storedHold, waitFor } from "@/lib/ingest/stored-pauses";
import { looksLikeChallenge } from "@/lib/outside/commodity-supply";
import { stampReader } from "@/lib/reader-stamp";
import {
  CLI_LIST_EVERY_MS, CLIMATE_STATIONS, HISTORY_DAYS, MAX_PRODUCTS_PER_FILL, NCEI_EVERY_MS,
  addDays, cliRow, mergeDays, monthToDate, nceiGap, nceiRows, stationToday, wantedDays,
  type ClimateDay, type ClimateRow,
} from "@/lib/climate-days";

export const CLIMATE_REFUSED_KEY = "climate-days:refused";
const UA = "PulseDesk/1.0 (personal research)";
const NWS = "api.weather.gov";
const NCEI = "www.ncei.noaa.gov";

export class ClimateRefused extends Error {
  readonly host: string;
  readonly status: number;
  /** A bot-check page, which no wait lifts. */
  readonly challenge: boolean;
  constructor(host: string, status: number, challenge = false) {
    super(`${host} refused (${status})`);
    this.challenge = challenge;
    this.host = host;
    this.status = status;
  }
}

/** GET JSON; a 403/429 or a web page where data was asked for throws ClimateRefused. Tests pass their own. */
export type ClimateGet = (url: string, accept: string) => Promise<unknown>;

export const climateGet: ClimateGet = async (url, accept) => {
  const host = new URL(url).host;
  if (host !== NWS && host !== NCEI) throw new Error(`host not allowed: ${host}`);
  if (gatedHost(host)) throw new ClimateRefused(host, 403);
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(15000) });
  if (res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    throw new ClimateRefused(host, res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`status ${res.status}`);
  }
  if (/text\/html/i.test(res.headers.get("content-type") ?? "")) {
    // api.weather.gov: a bot check stops the store for good, any other web page (a fault page) is a failed read.
    if (shortWait(host) && !looksLikeChallenge(await res.text().catch(() => ""))) throw new Error("a web page where data was asked for");
    throw new ClimateRefused(host, res.status, true);
  }
  return res.json();
};

async function refusedHosts(sql: Sql): Promise<Record<string, string>> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${CLIMATE_REFUSED_KEY}`;
    const v = row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : {};
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Which refusal in a row a record names ("... try 3"); a record made before weak47 is none, and its wait is long over. */
const tryOf = (record: string): number => Number(/ try (\d+)/.exec(record)?.[1] ?? 0);
/** Until when a record holds its host: null for good. */
export function climateHeldUntil(host: string, record: string): number | null {
  if (!shortWait(host) || / challenge\b/.test(record)) return null;
  const at = Date.parse(record.slice(0, record.indexOf(" ")));
  return Number.isFinite(at) ? at + waitFor(Math.max(1, tryOf(record))) : 0;
}
export const CLIMATE_TRIAL_KEY = "climate-days:trial";
/** The one ask after a wait: true for the single caller that takes it (another may after half an hour with no answer). */
async function claimTrial(sql: Sql, now: number): Promise<boolean> {
  const rows = await sql<{ key: string }>`insert into kv (key, value, at) values (${CLIMATE_TRIAL_KEY}, 'true'::jsonb, ${new Date(now).toISOString()}::timestamptz) on conflict (key) do update set at = excluded.at where kv.at < ${new Date(now - 30 * 60_000).toISOString()}::timestamptz returning key`;
  return rows.length > 0;
}

async function noteRefusal(sql: Sql, host: string, status: number, now: number, challenge = false): Promise<void> {
  const before = await refusedHosts(sql);
  const had = before[host];
  const until = had ? climateHeldUntil(host, had) : 0;
  // Still held (another station met the same refusal): the record stands.
  if (had && (until == null || now < until)) return;
  const next = { ...before, [host]: `${new Date(now).toISOString()} status ${status}${challenge ? " challenge" : shortWait(host) ? ` try ${had ? tryOf(had) + 1 : 1}` : ""}` };
  await sql`insert into kv (key, value, at) values (${CLIMATE_REFUSED_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** Takes the station's turn for `column` when the last one is older than `everyMs`. True when this caller has it. */
async function claim(sql: Sql, station: string, column: "cli_at" | "ncei_at", everyMs: number, now: number): Promise<boolean> {
  const at = new Date(now).toISOString();
  const before = new Date(now - everyMs).toISOString();
  const rows = column === "cli_at"
    ? await sql<{ station: string }>`insert into climate_fills (station, cli_at) values (${station}, ${at}::timestamptz) on conflict (station) do update set cli_at = excluded.cli_at where climate_fills.cli_at is null or climate_fills.cli_at < ${before}::timestamptz returning station`
    : await sql<{ station: string }>`insert into climate_fills (station, ncei_at) values (${station}, ${at}::timestamptz) on conflict (station) do update set ncei_at = excluded.ncei_at where climate_fills.ncei_at is null or climate_fills.ncei_at < ${before}::timestamptz returning station`;
  return rows.length > 0;
}

/** Writes one CLI row: a final beats a preliminary, then the later issue (the same rule as climate-days.ts replaces). */
export async function keepCliRow(sql: Sql, r: ClimateRow): Promise<void> {
  await sql`insert into climate_reports (station, day, source, high, low, precip, precip_trace, precip_month, precip_month_trace, final, issued_at, product_id)
    values (${r.station}, ${r.day}::date, 'cli', ${r.high}, ${r.low}, ${r.precip}, ${r.precipTrace}, ${r.precipMonth}, ${r.precipMonthTrace}, ${r.final}, ${r.issuedAt}::timestamptz, ${r.productId})
    on conflict (station, day, source) do update set high = excluded.high, low = excluded.low, precip = excluded.precip, precip_trace = excluded.precip_trace,
      precip_month = excluded.precip_month, precip_month_trace = excluded.precip_month_trace, final = excluded.final, issued_at = excluded.issued_at,
      product_id = excluded.product_id, read_at = now()
    where (excluded.final and not climate_reports.final)
       or (excluded.final = climate_reports.final and coalesce(excluded.issued_at, '-infinity'::timestamptz) >= coalesce(climate_reports.issued_at, '-infinity'::timestamptz))`;
}

async function keepNceiRow(sql: Sql, r: ClimateRow): Promise<void> {
  await sql`insert into climate_reports (station, day, source, high, low, precip, final)
    values (${r.station}, ${r.day}::date, 'ncei', ${r.high}, ${r.low}, ${r.precip}, true)
    on conflict (station, day, source) do update set high = excluded.high, low = excluded.low, precip = excluded.precip, read_at = now()`;
}

type StoredRow = { station: string; day: string; source: "cli" | "ncei"; high: number | null; low: number | null; precip: number | null; precip_trace: boolean; precip_month: number | null; precip_month_trace: boolean; final: boolean; issued_at: string | Date | null; product_id: string | null };

const asRow = (r: StoredRow): ClimateRow => ({
  station: r.station,
  day: typeof r.day === "string" ? r.day.slice(0, 10) : new Date(r.day as unknown as string).toISOString().slice(0, 10),
  source: r.source,
  high: r.high == null ? null : Number(r.high),
  low: r.low == null ? null : Number(r.low),
  precip: r.precip == null ? null : Number(r.precip),
  precipTrace: !!r.precip_trace,
  precipMonth: r.precip_month == null ? null : Math.round(Number(r.precip_month) * 100) / 100,
  precipMonthTrace: !!r.precip_month_trace,
  final: !!r.final,
  issuedAt: r.issued_at == null ? null : new Date(r.issued_at).toISOString(),
  productId: r.product_id,
});

export async function storedRows(sql: Sql, station: string, from: string): Promise<ClimateRow[]> {
  const rows = await sql<StoredRow>`select station, to_char(day, 'YYYY-MM-DD') as day, source, high, low, precip, precip_trace, precip_month, precip_month_trace, final, issued_at, product_id from climate_reports where station = ${station} and day >= ${from}::date order by day`;
  return rows.map(asRow);
}

export type FillResult = { cliListed: number; cliFetched: number; ncei: number; notes: string[] };

/** Tops up one station's store when its turns are due. Never throws. */
export async function fillStation(station: string, opts: { sql?: Sql; get?: ClimateGet; now?: number } = {}): Promise<FillResult> {
  const out: FillResult = { cliListed: 0, cliFetched: 0, ncei: 0, notes: [] };
  const st = CLIMATE_STATIONS[station];
  if (!st) return { ...out, notes: [`${station}: not a climate station`] };
  const sql = opts.sql ?? (await getSql());
  const get = opts.get ?? climateGet;
  const now = opts.now ?? Date.now();
  try {
    const refused = await refusedHosts(sql);
    let oldestListed: string | null = null;
    const record = refused[NWS];
    const until = record ? climateHeldUntil(NWS, record) : 0;
    // The one gate's wait (any reader's refusal) counts here too, so a station's turn is not spent on a stopped ask.
    const held = (until == null || now < until) || (!opts.get && storedHold(NWS, now) != null);
    if (!held && (!record || (await claimTrial(sql, now))) && (await claim(sql, station, "cli_at", CLI_LIST_EVERY_MS, now))) {
      try {
        const list = (await get(`https://${NWS}/products/types/CLI/locations/${encodeURIComponent(st.cli)}`, "application/ld+json")) as { "@graph"?: Array<{ id?: string; issuanceTime?: string }> };
        if (record) await sql`update kv set value = value - ${NWS}::text, at = now() where key = ${CLIMATE_REFUSED_KEY}`;
        const products = (list?.["@graph"] ?? []).filter((p) => p.id && p.issuanceTime).sort((a, b) => Date.parse(b.issuanceTime!) - Date.parse(a.issuanceTime!));
        out.cliListed = products.length;
        if (products.length) {
          await stampReader(sql, "nws-cli", new Date(now));
          // A report covers the day before its issue (or the issue day itself, in the evening): the oldest listed
          // issue's day minus one is the oldest day the NWS can still answer for.
          oldestListed = addDays(stationToday(st.stdOffset, Date.parse(products[products.length - 1].issuanceTime!)), -1);
        }
        const ids = products.map((p) => p.id!);
        const known = new Set(ids.length ? (await sql.query<{ product_id: string }>(`select product_id from climate_products where product_id = any($1::text[])`, [ids])).map((r) => r.product_id) : []);
        for (const p of products.filter((x) => !known.has(x.id!)).slice(0, MAX_PRODUCTS_PER_FILL)) {
          const text = productText(await get(`https://${NWS}/products/${encodeURIComponent(p.id!)}`, "application/ld+json"));
          const detail = text ? parseCliDetail(text.text, text.issued ?? p.issuanceTime!) : null;
          if (detail) await keepCliRow(sql, cliRow(station, detail, p.id!, text?.issued ?? p.issuanceTime!, st.stdOffset));
          await sql`insert into climate_products (product_id, station, issued_at, parsed) values (${p.id!}, ${station}, ${p.issuanceTime!}::timestamptz, ${!!detail}) on conflict (product_id) do nothing`;
          out.cliFetched += 1;
        }
      } catch (error) {
        if (error instanceof ClimateRefused) {
          await noteRefusal(sql, error.host, error.status, now, error.challenge);
          out.notes.push(`STOPPED ${error.message}`);
        } else out.notes.push(`${station} cli: ${error instanceof Error ? error.message : "failed"}`);
      }
    }
    if (st.ghcnd && !refused[NCEI]) {
      const wanted = wantedDays(stationToday(st.stdOffset, now), HISTORY_DAYS);
      const have = new Set((await storedRows(sql, station, wanted[0])).map((r) => r.day));
      // Without a fresh list, the NWS is taken to hold the last six days (it lists about a week).
      const gap = nceiGap(wanted, have, oldestListed ?? addDays(stationToday(st.stdOffset, now), -6));
      if (gap && (await claim(sql, station, "ncei_at", NCEI_EVERY_MS, now))) {
        try {
          const byId = parseNceiDaily(await get(nceiDailyUrl([st.ghcnd], gap.start, gap.end), "application/json"));
          for (const r of nceiRows(station, byId[st.ghcnd] ?? [])) {
            await keepNceiRow(sql, r);
            out.ncei += 1;
          }
        } catch (error) {
          if (error instanceof ClimateRefused) {
            await noteRefusal(sql, error.host, error.status, now, error.challenge);
            out.notes.push(`STOPPED ${error.message}`);
          } else out.notes.push(`${station} ncei: ${error instanceof Error ? error.message : "failed"}`);
        }
      }
    }
  } catch (error) {
    out.notes.push(`${station}: ${error instanceof Error ? error.message : "store unavailable"}`);
  }
  return out;
}

/** The station's finished days (the last HISTORY_DAYS before its today), after a top-up when one is due. */
export async function climateHistory(station: string, opts: { sql?: Sql; get?: ClimateGet; now?: number } = {}): Promise<Map<string, ClimateDay>> {
  const st = CLIMATE_STATIONS[station];
  if (!st) return new Map();
  const sql = opts.sql ?? (await getSql());
  const now = opts.now ?? Date.now();
  await fillStation(station, { ...opts, sql, now });
  const today = stationToday(st.stdOffset, now);
  const wanted = wantedDays(today, HISTORY_DAYS);
  const rows = await storedRows(sql, station, wanted[0]);
  // bp11 (register 2026-12-27-bp11-weather-correction-acis-input): only while kv climate-acis-correction is on, the days
  // the store has no climate report for come from the ACIS days e2e12's feed keeps. Off: unchanged.
  const { correctionOn, storedAcisRows } = await import("@/lib/bp11/correction.server");
  if (await correctionOn(sql)) rows.push(...(await storedAcisRows(sql, station, wanted[0])));
  return mergeDays(rows, wanted[0], wanted[wanted.length - 1]);
}

/** Month-to-date rain for a rain station from the newest stored climate report in the month, after a top-up. */
export async function monthRain(station: string, year: number, month: number, opts: { sql?: Sql; get?: ClimateGet; now?: number; acisPost?: (body: string) => Promise<unknown> } = {}) {
  if (!CLIMATE_STATIONS[station]) return null;
  const sql = opts.sql ?? (await getSql());
  await fillStation(station, { ...opts, sql });
  const report = monthToDate(await storedRows(sql, station, `${year}-${String(month).padStart(2, "0")}-01`), year, month);
  // e2e12 (register 2026-12-27-e2e12-climate-store-acis-feed): only while kv climate-acis-feed is on, the rain stations'
  // month so far adds ACIS's daily totals after the newest report (api.weather.gov stays refused). Off: unchanged.
  try {
    const { acisMonth } = await import("@/lib/e2e12/acis-feed.server");
    return await acisMonth(sql, station, year, month, report, { now: opts.now, post: opts.acisPost });
  } catch {
    return report;
  }
}
