// algo9: the collector step "weather morning" (register 2026-12-28-algo9-weather-morning-forward). Outside the stations'
// write hours it reads nothing. Inside, it takes the Weather board's stored answer (the step before it in the same lane
// has just asked for it), the kept bulletins, the stored airport reading and the kept run times: no request of its own.
// The first run inside a station's hour stands. Store only; never throws.
import type { Sql } from "@/lib/db";
import type { NbmCopy } from "@/lib/algo14/morning-nbm";
import type { NbmKept } from "@/lib/bp5/nbm-centre";
import type { SdayMetar } from "@/lib/bp4/settlement-day";
import { runFields, type RunsKept } from "@/lib/algo8/run-age";
import { morningHour, morningRows, type MorningCity } from "./morning.ts";
import { morningParams as P } from "./params.ts";

export type MorningDeps = { board: () => Promise<MorningCity[]>; metar: (sql: Sql) => Promise<{ at: number | null; rows: SdayMetar[] }>; nbm: (sql: Sql) => Promise<NbmKept | readonly NbmCopy[]>; runs: (sql: Sql) => Promise<RunsKept>; now?: () => number };

const live: MorningDeps = {
  board: async () => (await import("@/lib/weather.functions")).loadWeather(),
  metar: async (sql) => {
    const { storedMetar } = await import("@/lib/weak4/weather-obs");
    return sql<{ value: unknown }>`select value from kv where key = 'weather-live:metar'`.then((r) => storedMetar(r[0]?.value), () => storedMetar(null));
  },
  nbm: async (sql) => (await import("@/lib/algo14/morning-nbm.server")).storedNbmCopies(sql),
  runs: async (sql) => (await import("@/lib/algo8/run-read.server")).storedRuns(sql),
};

type Row = { subject: string; slot: string; due: string; quoted: number | null; detail: Record<string, unknown> };

export async function collectWeatherMorning(sql: Sql, deps: MorningDeps = live): Promise<string> {
  const clock = deps.now ?? Date.now;
  try {
    const due = Object.keys(P.stations).flatMap((station) => {
      const w = morningHour(station, clock());
      return w ? [{ station, slot: `${w.day}T${String(w.hour).padStart(2, "0")}` }] : [];
    });
    if (!due.length) return "weather morning: no station's hour";
    const had = new Set((await sql<{ s: string }>`select distinct (detail->>'station') || ' ' || slot as s from estimates where kind = ${P.kind} and slot = any(${due.map((d) => d.slot)}::text[])`).map((r) => r.s));
    const open = due.filter((d) => !had.has(`${d.station} ${d.slot}`));
    if (!open.length) return "weather morning: written this hour";
    const board = await deps.board();
    const [metar, nbm, runs] = [await deps.metar(sql), await deps.nbm(sql), await deps.runs(sql)];
    // Stamped after every read, so nothing a row uses is newer than the row.
    const writeAt = clock();
    const iso = (t: number) => new Date(t).toISOString();
    const out: Row[] = [];
    const silent: string[] = [];
    for (const { station, slot } of open) {
      const city = board.find((c) => c.station === station);
      const res = city ? morningRows(city, { at: metar.at, row: metar.rows.find((m) => m.station === station) ?? null }, nbm, writeAt) : null;
      if (city && !res) continue; // the hour ended while the board was read
      if (!res?.rows.length) {
        const why = res?.why ?? "the station is not on the board";
        silent.push(`${station} ${why}`);
        out.push({ subject: `silent:${station}`, slot, due: iso(writeAt + 36 * 3600_000), quoted: null, detail: { v: P.version, station, day: slot.slice(0, 10), hour: Number(slot.slice(11)), why } });
        continue;
      }
      const age = runFields(runs, city!.inputs?.forecastAt, writeAt);
      for (const r of res.rows) {
        const closes = Date.parse(r.closes ?? "");
        out.push({ subject: r.ticker, slot, due: iso((Number.isFinite(closes) ? closes : writeAt + 24 * 3600_000) + 2 * 3600_000), quoted: r.oursMorning, detail: { ...r.detail, ...age } });
      }
    }
    // One statement, so a station's rows are written whole or not at all; the write time is the one the rows were judged by.
    const wrote = out.length ? await sql<{ subject: string }>`
      insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail)
      select ${P.kind}, s, l, ${iso(writeAt)}::timestamptz, d::timestamptz, q, j::jsonb
      from unnest(${out.map((r) => r.subject)}::text[], ${out.map((r) => r.slot)}::text[], ${out.map((r) => r.due)}::text[], ${out.map((r) => r.quoted)}::float8[], ${out.map((r) => JSON.stringify(r.detail))}::text[]) as t(s, l, d, q, j)
      on conflict (kind, subject, slot) do nothing returning subject` : [];
    return `weather morning ${wrote.length - silent.length}${silent.length ? `; silent ${silent.join(", ")}` : ""}`;
  } catch (e) {
    return `weather morning could not write: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
  }
}
