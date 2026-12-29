// The forward weather log: the collector, the settler and the record (register draft
// research/drafts/weather-forward-log-entry.json, id 2026-12-02-weather-forward-nbm).
//
// Once per station-day, between 17:00 and 19:00 UTC the day before, it writes the crowd's ranges
// (from the Weather page's own loader) and the single figure of three outside voices with the range
// each one names. After the day, it reads the station's daily climate report from the Weather Service
// and marks each row right or wrong. Rows are never edited except to record that outcome.
//
// Hosts: api.weather.gov and api.open-meteo.com only, with the same User-Agent the site's weather
// readers send. Kalshi is read only through loadWeather, on the deployed server. A 403, a 429 or a page
// that is not JSON from either host is a refusal: the host is written down in kv and not asked again
// until someone clears it by hand. No retry, no other client. Since 2026-12-29 (weak48, registered) a 403 or 429 from
// api.weather.gov is waited out instead, an hour or more, and then asked once.
import { getSql, type Sql } from "@/lib/db";
import { loadWeather, type WeatherCity } from "@/lib/weather.functions";
import { gridTemp, parseClimateReport } from "@/lib/outside/nws";
import { keptPoint, type PointProps } from "@/lib/nws-points";
import { modelVoiceNotes, unavailableNote } from "@/lib/models6/forward-notes";
import {
  crowdExclusion,
  crowdPick,
  dailyExtreme,
  dueAt,
  FORWARD_SPREAD,
  FORWARD_STATIONS,
  forwardRecord,
  forecastMisses,
  KIND,
  parseRanges,
  pickFromPoint,
  REGISTERED_ON,
  REPORT_WAIT_DAYS,
  settledLabel,
  stdZone,
  writeWindow,
  climateDayEnd,
  type ForwardRecord,
  type ForwardRow,
  type ForwardStation,
  type RangeCell,
  type Voice,
} from "@/lib/weather-forward";

import { BOT_WORDS, storedHold, storedUntil } from "@/lib/ingest/stored-pauses";
import { shiftedVoice } from "@/lib/models2/voice-shift";
import { voiceMisses } from "@/lib/models2/voice-shift.server";
import { isChallenge } from "@/lib/polite-fetch";
import { refusalLine, waitOver } from "@/lib/weak48/weather-wait";

const UA = "PulseDesk/1.0";
const REFUSALS_KEY = "weather-forward-refusals";

class Refused extends Error {
  constructor(readonly host: string, readonly status: number, readonly bot = false) {
    super(`${host} refused (${status})`);
  }
}

async function refusalRecord(sql: Sql): Promise<Record<string, string>> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${REFUSALS_KEY}`;
    const value = row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : {};
    return value && typeof value === "object" ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}
/** The hosts the log leaves alone now: those recorded, less one whose short wait has run (weak48/weather-wait.ts). */
const refusedHosts = async (sql: Sql, now = Date.now()): Promise<Record<string, string>> =>
  Object.fromEntries(Object.entries(await refusalRecord(sql)).filter(([h, line]) => !waitOver(h, String(line), now, storedHold(h, now) != null)));
/** Before a run asks: a wait that has run out is taken off the record, so the source watch does not show it as a hold. */
async function openAgain(sql: Sql): Promise<Record<string, string>> {
  const [all, live] = [await refusalRecord(sql), await refusedHosts(sql)];
  if (Object.keys(all).length !== Object.keys(live).length) await sql`update kv set value = ${JSON.stringify(live)}::jsonb, at = now() where key = ${REFUSALS_KEY}`;
  return live;
}

async function noteRefusal(sql: Sql, host: string, status: number, bot = false): Promise<void> {
  const before = await refusedHosts(sql);
  if (before[host]) return;
  const line = refusalLine(host, status, bot, storedUntil(host), Date.now());
  // Every refusal, kept: the amendment's own report. Never shortened by a later answer.
  await sql`insert into kv (key, value, at) values (${`${REFUSALS_KEY}:log`}, ${JSON.stringify([{ host, line }])}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`.catch(() => undefined);
  const next = { ...before, [host]: line };
  await sql`insert into kv (key, value, at) values (${REFUSALS_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** GET JSON from an allowed host. A refusal throws Refused; any other failure throws a plain Error. */
async function getJson(url: string, accept: string): Promise<unknown> {
  const host = new URL(url).host;
  if (host !== "api.weather.gov" && host !== "api.open-meteo.com") throw new Error(`host not allowed: ${host}`);
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(12000) });
  if (res.status === 403 || res.status === 429) {
    const bot = isChallenge(res) || BOT_WORDS.test((await res.text().catch(() => "")).slice(0, 20_000));
    throw new Refused(host, res.status, bot);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`status ${res.status}`);
  }
  // A bot challenge comes back as a web page, not data.
  if (/text\/html/i.test(res.headers.get("content-type") ?? "")) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  return res.json();
}

/** Stored ranges come back with open ends as null (JSON has no Infinity): null low is no floor, null high no ceiling. */
const revive = (ranges: unknown): RangeCell[] => (Array.isArray(ranges) ? (ranges as RangeCell[]).map((c) => ({ ...c, lo: c.lo ?? -Infinity, hi: c.hi ?? Infinity })) : []);

const asDetail = (d: unknown): Record<string, unknown> => (typeof d === "string" ? (JSON.parse(d) as Record<string, unknown>) : ((d ?? {}) as Record<string, unknown>));

// ---------------------------------------------------------------- the voices

/** The Weather Service's own forecast high or low for the station on `date` (°F). */
async function nwsFigure(st: ForwardStation, date: string): Promise<number | null> {
  // The point lookup never changes: kept a day (nws-points.ts, apiaudit 2026-12-08); refusals still throw as before.
  const props = await keptPoint(st.lat, st.lon, async (url) => ((await getJson(url, "application/geo+json")) as { properties?: PointProps } | null)?.properties ?? null);
  const grid = props?.forecastGridData;
  if (typeof grid !== "string" || !grid.startsWith("https://api.weather.gov/")) return null;
  return gridTemp(await getJson(grid, "application/geo+json"), st.kind, date, st.tz)?.f ?? null;
}

/** NBM and HRRR from Open-Meteo: the day's high or low over the 24 standard-time hours, each only when complete. */
async function modelFigures(st: ForwardStation, date: string): Promise<{ nbm: number | null; hrrr: number | null; hourly: Record<string, unknown> }> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${st.lat}&longitude=${st.lon}&hourly=temperature_2m&models=ncep_nbm_conus,ncep_hrrr_conus&temperature_unit=fahrenheit&timezone=${encodeURIComponent(stdZone(st.stdOffset))}&start_date=${date}&end_date=${date}`;
  const body = (await getJson(url, "application/json")) as { hourly?: Record<string, unknown> };
  const h = body?.hourly ?? {};
  return {
    nbm: dailyExtreme(h.time, h.temperature_2m_ncep_nbm_conus, date, st.kind),
    hrrr: dailyExtreme(h.time, h.temperature_2m_ncep_hrrr_conus, date, st.kind),
    hourly: h,
  };
}

// ---------------------------------------------------------------- collecting


type Row = [kind: string, subject: string, slot: string, dueAt: string, quoted: number | null, detail: string];

async function writeRows(sql: Sql, rows: Row[]): Promise<void> {
  for (const [kind, subject, slot, due, quoted, detail] of rows) {
    // One row per station-day per voice; a second write for the same key does nothing.
    await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${kind}, ${subject}, ${slot}, ${due}::timestamptz, ${quoted}::float8, ${detail}::jsonb) on conflict (kind, subject, slot) do nothing`;
  }
}

/**
 * Writes the day-ahead rows for every station whose rows are not all written yet. Does nothing outside
 * 17:00 to 18:59 UTC, and nothing at all until the register entry has a date (REGISTERED_ON).
 */
export async function collectWeatherForward(now = Date.now()): Promise<string> {
  if (REGISTERED_ON == null) return "weather forward: waiting for the register entry";
  if (new Date(now).toISOString().slice(0, 10) < REGISTERED_ON) return "weather forward: before the registration date";
  const window = writeWindow(now);
  if (!window.open) return "weather forward: outside the write hour";
  const date = window.date;
  const sql = await getSql();
  const existing = await sql<{ subject: string; detail: unknown }>`select subject, detail from estimates where kind = ${KIND} and slot = ${date}`;
  const have = new Set(existing.map((r) => r.subject));
  // A voice written by a later run inside the window picks from the ranges stored on the crowd row, never from a
  // fresh listing, so every row of a station-day is judged on the same ranges.
  const storedRanges = new Map<string, RangeCell[]>();
  for (const r of existing) if (r.subject.endsWith("|crowd")) storedRanges.set(r.subject.split("|")[0], revive(asDetail(r.detail).ranges));
  const todo = FORWARD_STATIONS.filter((st) => (["crowd", "nws", "nbm", "hrrr"] as Voice[]).some((v) => !have.has(`${st.station}|${v}`)));
  if (!todo.length) return `weather forward: ${date} already written`;
  const refused = await openAgain(sql);
  const cities: WeatherCity[] = todo.some((st) => !have.has(`${st.station}|crowd`)) ? await loadWeather().catch(() => []) : [];
  const madeAt = new Date(now).toISOString();
  // models2 (register 2026-12-24-models2-weather-voices-station-shift-forward, wx-fwd-shift-v1): the NBM and HRRR rows
  // also carry the voice with its own recent miss at the station added, from that voice's settled rows (one read).
  const misses = await voiceMisses(sql, date, now);
  const notes: string[] = [];
  let written = 0;
  let nwsStopped = !!refused["api.weather.gov"];
  let omStopped = !!refused["api.open-meteo.com"];
  for (const st of todo) {
    const city = cities.find((c) => c.series === st.series);
    const day = city?.days.find((d) => d.day === date);
    // The crowd row decides the ranges every voice picks from; with no crowd row there is nothing to compare.
    let ranges: RangeCell[] | null = null;
    let crowdRow: Row | null = null;
    if (have.has(`${st.station}|crowd`)) {
      const stored = storedRanges.get(st.station) ?? [];
      if (!stored.length) {
        notes.push(`${st.station} crowd row for ${date} has no usable ranges`);
        continue;
      }
      ranges = stored;
      crowdRow = null;
    } else if (day) {
      const parsed = parseRanges(day.rows.map((r) => ({ label: r.label, ticker: r.ticker, crowd: r.crowd, loose: r.loose })));
      const closes = day.closes ?? day.rows[0]?.closes ?? null;
      const hoursLeft = closes ? Math.round(((Date.parse(closes) - now) / 3600_000) * 10) / 10 : null;
      if ("ranges" in parsed) {
        ranges = parsed.ranges;
        const pick = crowdPick(ranges);
        crowdRow = [KIND, `${st.station}|crowd`, date, dueAt(date, st.stdOffset), pick?.chance ?? null, JSON.stringify({ station: st.station, series: st.series, eventId: day.eventId, date, kind: st.kind, voice: "crowd", pick: pick?.label ?? null, ranges, hoursLeft, closes, excluded: crowdExclusion(ranges, hoursLeft), madeAt })];
      } else {
        crowdRow = [KIND, `${st.station}|crowd`, date, dueAt(date, st.stdOffset), null, JSON.stringify({ station: st.station, series: st.series, eventId: day.eventId, date, kind: st.kind, voice: "crowd", pick: null, ranges: [], hoursLeft, closes, excluded: parsed.excluded, madeAt })];
      }
    }
    if (!ranges) {
      notes.push(`${st.station} no crowd ranges for ${date}`);
      if (crowdRow) {
        await writeRows(sql, [crowdRow]);
        written += 1;
      }
      continue;
    }
    const rows: Row[] = [];
    if (crowdRow) rows.push(crowdRow);
    const voiceRow = (voice: Exclude<Voice, "crowd">, figure: number | null, source: string) => {
      if (figure == null || have.has(`${st.station}|${voice}`)) return;
      const pick = pickFromPoint(ranges!, figure);
      // The frozen voice's figure, spread, pick and quoted chance are unchanged; the shifted voice rides beside them.
      const shift = voice === "nws" ? null : shiftedVoice(voice, ranges!, Math.round(figure * 10) / 10, date, now, misses.get(`${st.station}|${voice}`) ?? []);
      rows.push([KIND, `${st.station}|${voice}`, date, dueAt(date, st.stdOffset), pick?.chance ?? null, JSON.stringify({ station: st.station, series: st.series, date, kind: st.kind, voice, center: Math.round(figure * 10) / 10, spread: FORWARD_SPREAD, pick: pick?.label ?? null, ranges, source, madeAt, ...(shift ? { shifted: shift.shifted, ...(shift.why ? { shiftedWhy: shift.why } : {}) } : {}) })]);
    };
    if (!nwsStopped && !have.has(`${st.station}|nws`)) {
      try {
        voiceRow("nws", await nwsFigure(st, date), "api.weather.gov gridpoint forecast");
      } catch (error) {
        if (error instanceof Refused) {
          nwsStopped = true;
          await noteRefusal(sql, error.host, error.status, error.bot);
          notes.push(`STOPPED ${error.message}`);
        } else notes.push(`${st.station} nws unavailable`);
      }
    }
    if (!omStopped && (!have.has(`${st.station}|nbm`) || !have.has(`${st.station}|hrrr`))) {
      try {
        const { nbm, hrrr, hourly } = await modelFigures(st, date);
        voiceRow("nbm", nbm, "Open-Meteo ncep_nbm_conus, hourly max/min over the standard-time day");
        voiceRow("hrrr", hrrr, "Open-Meteo ncep_hrrr_conus, hourly max/min over the standard-time day");
        // models6: each model voice with no figure is named with the hours it had (NBM too, not HRRR alone).
        notes.push(...modelVoiceNotes(st.station, date, hourly, { nbm, hrrr }));
      } catch (error) {
        if (error instanceof Refused) {
          omStopped = true;
          await noteRefusal(sql, error.host, error.status, error.bot);
          notes.push(`STOPPED ${error.message}`);
        } else notes.push(unavailableNote(st.station, error));
      }
    }
    await writeRows(sql, rows);
    written += rows.length;
  }
  return `weather forward ${date}: ${written} rows${notes.length ? ` (${notes.join("; ")})` : ""}`;
}

// ---------------------------------------------------------------- settling

type OpenRow = { id: number; subject: string; slot: string; detail: unknown; due_at: string };

/** The final climate report reading for each date asked, from the station's recent CLI products. */
async function climateReadings(st: ForwardStation, dates: string[]): Promise<Map<string, { reading: number; product: string; issued: string }>> {
  const out = new Map<string, { reading: number; product: string; issued: string }>();
  const list = (await getJson(`https://api.weather.gov/products/types/CLI/locations/${st.cli}`, "application/ld+json")) as { "@graph"?: Array<{ id?: string; issuanceTime?: string }> };
  const products = (list?.["@graph"] ?? []).filter((p) => p.id && p.issuanceTime).sort((a, b) => Date.parse(b.issuanceTime!) - Date.parse(a.issuanceTime!));
  // Each product is fetched at most once per run, however many dates ask for it.
  const seen = new Map<string, ReturnType<typeof parseClimateReport>>();
  const reportOf = async (id: string) => {
    if (!seen.has(id)) {
      const body = (await getJson(`https://api.weather.gov/products/${id}`, "application/ld+json")) as { productText?: string };
      seen.set(id, parseClimateReport(body?.productText ?? ""));
    }
    return seen.get(id) ?? null;
  };
  for (const date of dates) {
    const end = climateDayEnd(date, st.stdOffset);
    // Every report issued after the day ended and before the station-day is closed as missing (due time plus
    // REPORT_WAIT_DAYS), newest first: the latest-issued final report for the date wins. No cut by count: with two
    // products a day, a cut of the newest few drops the date's own report once later days' reports are out.
    const until = Date.parse(dueAt(date, st.stdOffset)) + REPORT_WAIT_DAYS * 86400_000;
    const candidates = products.filter((p) => Date.parse(p.issuanceTime!) >= end && Date.parse(p.issuanceTime!) <= until);
    for (const p of candidates) {
      const report = await reportOf(p.id!);
      if (!report || report.date !== date || !report.final) continue;
      const reading = st.kind === "high" ? report.high : report.low;
      if (reading == null) continue;
      out.set(date, { reading, product: p.id!, issued: p.issuanceTime! });
      break;
    }
  }
  return out;
}

/** The range the exchange itself settled, from the site's own graded crowd rows, when they are in the ledger. */
async function exchangeLabel(sql: Sql, ranges: RangeCell[]): Promise<string | null> {
  const tickers = ranges.map((r) => r.ticker).filter(Boolean);
  if (!tickers.length) return null;
  const rows = await sql.query<{ subject: string }>(`select distinct subject from estimates where kind = 'crowd' and hit = true and subject in (${tickers.map((_, i) => `$${i + 1}`).join(",")})`, tickers);
  if (rows.length !== 1) return null;
  return ranges.find((r) => r.ticker === rows[0].subject)?.label ?? null;
}

/** Marks every due row right or wrong against the climate report. Rows with no report after six days are closed as missing. */
export async function settleWeatherForward(now = Date.now()): Promise<string> {
  const sql = await getSql();
  const open = await sql<OpenRow>`select id, subject, slot, detail, due_at from estimates where kind = ${KIND} and graded_at is null and due_at < now() order by due_at limit 400`;
  if (!open.length) return "weather forward settled 0";
  const refused = await openAgain(sql);
  if (refused["api.weather.gov"]) return "weather forward: api.weather.gov refused earlier; not asked";
  let done = 0;
  for (const st of FORWARD_STATIONS) {
    const mine = open.filter((r) => r.subject.startsWith(`${st.station}|`));
    if (!mine.length) continue;
    const dates = [...new Set(mine.map((r) => r.slot))];
    let readings: Map<string, { reading: number; product: string; issued: string }>;
    try {
      readings = await climateReadings(st, dates);
    } catch (error) {
      if (error instanceof Refused) {
        await noteRefusal(sql, error.host, error.status, error.bot);
        return `weather forward settled ${done}; STOPPED ${error.message}`;
      }
      continue;
    }
    for (const date of dates) {
      const rows = mine.filter((r) => r.slot === date);
      const found = readings.get(date);
      if (!found) {
        if (now - Date.parse(rows[0].due_at) > REPORT_WAIT_DAYS * 86400_000) {
          for (const row of rows) await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify({ missing: true })}::jsonb where id = ${row.id} and graded_at is null`;
          done += rows.length;
        }
        continue;
      }
      const crowd = rows.find((r) => r.subject.endsWith("|crowd")) ?? rows[0];
      const ranges = revive(asDetail(crowd.detail).ranges);
      const settled = settledLabel(ranges, found.reading);
      const exchange = await exchangeLabel(sql, ranges).catch(() => null);
      const outcome = { reading: found.reading, settled, product: found.product, issued: found.issued, exchange, disagrees: exchange != null && settled != null ? exchange !== settled : null };
      for (const row of rows) {
        const pick = asDetail(row.detail).pick;
        const hit = typeof pick === "string" && settled != null ? pick === settled : null;
        await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(outcome)}::jsonb where id = ${row.id} and graded_at is null`;
        done += 1;
      }
    }
  }
  return `weather forward settled ${done}`;
}

// ---------------------------------------------------------------- the record

export type WeatherForwardResult = { record: ForwardRecord; refusals: Record<string, string>; /** tabs11: each forecast's miss in degrees. */ misses?: ReturnType<typeof forecastMisses>; /** polish1: when the newest stored row was written (its as-of). */ newestAt?: string | null };

/** Every forward row, scored exactly as the register entry says. */
export async function loadWeatherForwardRecord(now = Date.now()): Promise<WeatherForwardResult> {
  const sql = await getSql();
  const rows = await sql<{ subject: string; slot: string; made_at: string; detail: unknown; outcome: unknown; graded_at: string | null }>`
    select subject, slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as made_at, detail, outcome, graded_at::text as graded_at
    from estimates where kind = ${KIND} order by slot limit 20000`;
  const parsed: ForwardRow[] = rows.map((r) => {
    const d = asDetail(r.detail);
    const o = r.outcome == null ? null : asDetail(r.outcome);
    const [station, voice] = r.subject.split("|");
    return {
      station,
      date: String(r.slot),
      voice: voice as Voice,
      madeAt: r.made_at,
      center: typeof d.center === "number" ? d.center : null,
      pick: typeof d.pick === "string" ? d.pick : null,
      ranges: revive(d.ranges),
      excluded: typeof d.excluded === "string" ? d.excluded : null,
      graded: r.graded_at != null,
      settled: o && typeof o.settled === "string" ? o.settled : null,
      reading: o && typeof o.reading === "number" ? o.reading : null,
      disagrees: o && typeof o.disagrees === "boolean" ? o.disagrees : undefined,
    };
  });
  const newestAt = parsed.reduce<string | null>((m, r) => (r.madeAt && (!m || r.madeAt > m) ? r.madeAt : m), null);
  return { record: forwardRecord(parsed, new Date(now).toISOString().slice(0, 10)), refusals: await refusedHosts(sql), misses: forecastMisses(parsed), newestAt };
}

// ---------------------------------------------------------------- the day-by-day log, for the page

/** One stored row of the forward log as the page prints it. */
export type WeatherForwardDay = {
  station: string;
  date: string;
  voice: string;
  madeAt: string;
  center: number | null;
  pick: string | null;
  /** The listed ranges with the crowd's price for each, as written down that day. */
  ranges: Array<{ label: string; crowd: number | null }>;
  excluded: string | null;
  graded: boolean;
  missing: boolean;
  hit: boolean | null;
  reading: number | null;
  settled: string | null;
  exchange: string | null;
  disagrees: boolean | null;
};

/** The newest rows of the log (newest day first). Read-only: nothing is fetched, scored or written. */
export async function loadWeatherForwardLog(limit = 120): Promise<WeatherForwardDay[]> {
  const sql = await getSql();
  const rows = await sql<{ subject: string; slot: string; made_at: string; detail: unknown; outcome: unknown; graded_at: string | null; hit: boolean | null }>`
    select subject, slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as made_at, detail, outcome, graded_at::text as graded_at, hit
    from estimates where kind = ${KIND} order by slot desc, subject limit ${Math.max(1, Math.min(400, Math.round(limit)))}`;
  return rows.map((r) => {
    const d = asDetail(r.detail);
    const o = r.outcome == null ? null : asDetail(r.outcome);
    const [station, voice] = String(r.subject).split("|");
    return {
      station: station ?? "",
      date: String(r.slot),
      voice: voice ?? "",
      madeAt: r.made_at,
      center: typeof d.center === "number" ? d.center : null,
      pick: typeof d.pick === "string" ? d.pick : null,
      ranges: revive(d.ranges).map((c) => ({ label: c.label, crowd: Number.isFinite(c.crowd) ? c.crowd : null })),
      excluded: typeof d.excluded === "string" ? d.excluded : null,
      graded: r.graded_at != null,
      missing: o?.missing === true,
      hit: typeof r.hit === "boolean" ? r.hit : null,
      reading: o && typeof o.reading === "number" ? o.reading : null,
      settled: o && typeof o.settled === "string" ? o.settled : null,
      exchange: o && typeof o.exchange === "string" ? o.exchange : null,
      disagrees: o && typeof o.disagrees === "boolean" ? o.disagrees : null,
    };
  });
}
