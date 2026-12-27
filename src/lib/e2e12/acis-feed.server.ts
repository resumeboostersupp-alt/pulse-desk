// e2e12: the ACIS feed for the climate-report store's rain stations (register 2026-12-27-e2e12-climate-store-acis-feed).
// Store only, behind kv "climate-acis-feed" (off until mode=e2e12-acis-dry is clean and mode=e2e12-acis-on is called).
//   acisDry       one ACIS request per store station (35 days) and one NOAA NCEI request, compared with the stored
//                 climate reports; nothing stored. The integrator's route, inside the database window.
//   runAcisFeed   while on: at most every 6 hours, one request per store station (1 s apart), kept in climate_acis.
//   acisMonth     while on: the rain records' month so far, the climate report's line plus ACIS's days after it.
// A 403, 429 or web page from ACIS writes data.rcc-acis.org into the store's refusal record and the feed stops (the
// store's rule). Never asks api.weather.gov.
import type { Sql } from "@/lib/db";
import { CLIMATE_STATIONS, addDays, stationToday } from "@/lib/climate-days";
import { nceiDailyUrl, parseNceiDaily } from "@/lib/outside/ncei-daily";
import { ACIS_DAYS, ACIS_EVERY_MS, ACIS_FEED_STATIONS, ACIS_HOST, ACIS_SWITCH_KEY, acisBody, agreement, agreementClean, monthWithAcis, parseAcisDays, share, type AcisDay, type MonthFigure, type ReportDay } from "./acis-feed.ts";
import { CLIMATE_REFUSED_KEY } from "./climate-store.ts";

const UA = "PulseDesk/1.0 (personal research)";
const asJson = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);
/** GHCN ids for NOAA's daily summaries: the store's own, and KPVD's from weak7's rain normals (the store has none). */
const GHCN: Record<string, string> = { KPVD: "USW00014765" };
const ghcnOf = (station: string) => CLIMATE_STATIONS[station]?.ghcnd ?? GHCN[station] ?? null;

export class SourceRefused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

/** One StnData POST; a 403/429 or a web page throws SourceRefused. Tests pass their own. */
export type AcisPost = (body: string) => Promise<unknown>;
export const acisPost: AcisPost = async (body) => {
  const res = await fetch(`https://${ACIS_HOST}/StnData`, { method: "POST", headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(15000) });
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(res.headers.get("content-type") ?? "")) {
    await res.body?.cancel().catch(() => undefined);
    throw new SourceRefused(ACIS_HOST, res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`status ${res.status}`);
  }
  return res.json();
};
export type NceiGet = (url: string) => Promise<unknown>;
const nceiGet: NceiGet = async (url) => {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(res.headers.get("content-type") ?? "")) {
    await res.body?.cancel().catch(() => undefined);
    throw new SourceRefused("www.ncei.noaa.gov", res.status);
  }
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.json();
};

async function refused(sql: Sql): Promise<Record<string, unknown>> {
  const [row] = (await sql`select value from kv where key = ${CLIMATE_REFUSED_KEY}`) as unknown as Array<{ value: unknown }>;
  const v = row ? asJson(row.value) : {};
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
async function noteRefused(sql: Sql, host: string, status: number, now: number): Promise<void> {
  const before = await refused(sql);
  if (before[host]) return;
  const next = { ...before, [host]: `${new Date(now).toISOString()} status ${status}` };
  await sql`insert into kv (key, value, at) values (${CLIMATE_REFUSED_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export async function feedOn(sql: Sql): Promise<boolean> {
  const [row] = (await sql`select value from kv where key = ${ACIS_SWITCH_KEY}`) as unknown as Array<{ value: unknown }>;
  const v = row ? (asJson(row.value) as { on?: unknown } | null) : null;
  return !!v && v.on === true;
}
export async function setFeed(sql: Sql, on: boolean, now = Date.now()) {
  const value = { on, at: new Date(now).toISOString() };
  await sql`insert into kv (key, value, at) values (${ACIS_SWITCH_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, switch: value };
}

const span35 = (now: number) => {
  const end = addDays(new Date(now).toISOString().slice(0, 10), -1);
  return { start: addDays(end, -(ACIS_DAYS - 1)), end };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const FEED_BUDGET_MS = 20_000;
/** While on: one request per store station, the rain stations first, at most every 6 hours (an atomic claim). Never throws. */
export async function runAcisFeed(sql: Sql, opts: { now?: number; post?: AcisPost; gapMs?: number; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  try {
    if (!(await feedOn(sql))) return "acis feed: off";
    if ((await refused(sql))[ACIS_HOST]) return `acis feed: held (${ACIS_HOST} is in the store's refusal record)`;
    const at = new Date(now).toISOString();
    const before = new Date(now - ACIS_EVERY_MS).toISOString();
    const claimed = (await sql`insert into kv (key, value, at) values ('climate-acis-feed:last', ${JSON.stringify({ at })}::jsonb, ${at}::timestamptz)
      on conflict (key) do update set value = excluded.value, at = excluded.at where kv.at < ${before}::timestamptz returning key`) as unknown as unknown[];
    if (!claimed.length) return "acis feed: not due";
    const { start, end } = span35(now);
    let kept = 0;
    // The rain stations first: the read runs inside the rain cards' step, so it stops starting requests after FEED_BUDGET_MS
    // and the stations left wait for the next turn.
    const order = [...ACIS_FEED_STATIONS, ...Object.keys(CLIMATE_STATIONS).filter((x) => !(ACIS_FEED_STATIONS as readonly string[]).includes(x))];
    const began = Date.now();
    for (const [i, station] of order.entries()) {
      if (Date.now() - began > (opts.budgetMs ?? FEED_BUDGET_MS)) return `acis feed: ${kept} station-days kept; ${order.length - i} stations wait for the next turn`;
      if (i) await sleep(opts.gapMs ?? 1000);
      try {
        const days = parseAcisDays(await (opts.post ?? acisPost)(acisBody(station, start, end)));
        for (const d of days) {
          await sql`insert into climate_acis (station, day, high, low, precip, precip_trace) values (${station}, ${d.day}::date, ${d.high}, ${d.low}, ${d.precip}, ${d.trace})
            on conflict (station, day) do update set high = excluded.high, low = excluded.low, precip = excluded.precip, precip_trace = excluded.precip_trace, read_at = now()`;
          kept += 1;
        }
      } catch (error) {
        if (error instanceof SourceRefused) {
          await noteRefused(sql, error.host, error.status, now);
          return `acis feed: STOPPED ${error.message}; ${kept} station-days kept`;
        }
      }
    }
    return `acis feed: ${kept} station-days kept (${start} to ${end})`;
  } catch (error) {
    return `acis feed: ${error instanceof Error ? error.message.slice(0, 120) : "failed"}`;
  }
}

async function storedAcis(sql: Sql, station: string, from: string): Promise<AcisDay[]> {
  const rows = (await sql`select to_char(day, 'YYYY-MM-DD') as day, high, low, precip, precip_trace from climate_acis where station = ${station} and day >= ${from}::date order by day`) as unknown as Array<{ day: string; high: number | null; low: number | null; precip: number | null; precip_trace: boolean }>;
  return rows.map((r) => ({ day: r.day, high: r.high == null ? null : Number(r.high), low: r.low == null ? null : Number(r.low), precip: r.precip == null ? null : Math.round(Number(r.precip) * 100) / 100, trace: !!r.precip_trace }));
}

/** The amended month so far (only while on and only for the rain stations); otherwise the report's figure unchanged. */
export async function acisMonth<T extends MonthFigure>(sql: Sql, station: string, year: number, month: number, report: T | null, opts: { now?: number; post?: AcisPost; gapMs?: number } = {}): Promise<T | (MonthFigure & { addedDays: number; source: "cli+acis" }) | null> {
  if (!(ACIS_FEED_STATIONS as readonly string[]).includes(station) || !(await feedOn(sql))) return report;
  const now = opts.now ?? Date.now();
  await runAcisFeed(sql, { ...opts, now });
  const st = CLIMATE_STATIONS[station];
  const yesterday = addDays(stationToday(st?.stdOffset ?? 0, now), -1);
  const m = monthWithAcis(report, await storedAcis(sql, station, `${year}-${String(month).padStart(2, "0")}-01`), year, month, yesterday);
  if (!m || m.addedDays === 0) return report;
  return { ...m, source: "cli+acis" };
}

/**
 * The dry read: ACIS for every store station and NOAA's daily summaries in one request, each compared with the stored
 * climate reports over the same days. Writes nothing (the refusal record only on a refusal, the store's rule).
 */
export async function acisDry(sql: Sql, opts: { now?: number; post?: AcisPost; ncei?: NceiGet; gapMs?: number } = {}) {
  const now = opts.now ?? Date.now();
  const { start, end } = span35(now);
  const stations = Object.keys(CLIMATE_STATIONS);
  const reportsRaw = (await sql`select station, to_char(day, 'YYYY-MM-DD') as day, high, low, precip, precip_trace from climate_reports
    where source = 'cli' and day >= ${addDays(end, -29)}::date and day <= ${end}::date and final`) as unknown as Array<{ station: string; day: string; high: number | null; low: number | null; precip: number | null; precip_trace: boolean }>;
  const reports: ReportDay[] = reportsRaw.map((r) => ({ station: r.station, day: r.day, high: r.high == null ? null : Number(r.high), low: r.low == null ? null : Number(r.low), precip: r.precip == null ? null : Math.round(Number(r.precip) * 100) / 100, trace: !!r.precip_trace }));
  const acis: Array<{ station: string } & AcisDay> = [];
  const perStation: Array<{ station: string; days: number; newest: string | null; error?: string }> = [];
  let stopped: string | null = null;
  for (const [i, station] of stations.entries()) {
    if (stopped) break;
    if (i) await sleep(opts.gapMs ?? 1000);
    try {
      const days = parseAcisDays(await (opts.post ?? acisPost)(acisBody(station, start, end)));
      for (const d of days) acis.push({ station, ...d });
      perStation.push({ station, days: days.length, newest: days.length ? days[days.length - 1].day : null });
    } catch (error) {
      if (error instanceof SourceRefused) {
        await noteRefused(sql, error.host, error.status, now);
        stopped = error.message;
      }
      perStation.push({ station, days: 0, newest: null, error: error instanceof Error ? error.message.slice(0, 120) : "failed" });
    }
  }
  const ncei: { newest: Record<string, string | null>; agreement: ReturnType<typeof summary> | null; error?: string } = { newest: {}, agreement: null };
  const ids = stations.map((s) => [s, ghcnOf(s)] as const).filter((x): x is readonly [string, string] => !!x[1]);
  try {
    const byId = parseNceiDaily(await (opts.ncei ?? nceiGet)(nceiDailyUrl(ids.map((x) => x[1]), start, end)));
    const rows: Array<{ station: string } & AcisDay> = [];
    for (const [station, id] of ids) {
      const days = byId[id] ?? [];
      ncei.newest[station] = days.length ? days[0].date : null;
      for (const d of days) rows.push({ station, day: d.date, high: d.high, low: d.low, precip: d.precip == null ? null : Math.round(d.precip * 100) / 100, trace: false });
    }
    ncei.agreement = summary(agreement(reports, rows));
  } catch (error) {
    if (error instanceof SourceRefused) await noteRefused(sql, error.host, error.status, now);
    ncei.error = error instanceof Error ? error.message.slice(0, 120) : "failed";
  }
  const a = agreement(reports, acis);
  return {
    ok: true, dry: true, wrote: false, window: { start, end, compared: { from: addDays(end, -29), to: end } }, reportsCompared: reports.length,
    acis: { stations: perStation, stopped, ...summary(a), byStation: Object.fromEntries(stations.map((s) => [s, summary(agreement(reports.filter((r) => r.station === s), acis.filter((x) => x.station === s), 5))])), clean: !stopped && agreementClean(a) },
    ncei,
    switch: { on: await feedOn(sql) },
  };
}

function summary(a: ReturnType<typeof agreement>) {
  return { pairs: a.pairs, high: { ...a.high, share: share(a.high) }, low: { ...a.low, share: share(a.low) }, precip: { ...a.precip, share: share(a.precip) }, differs: a.differs };
}
