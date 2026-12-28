// algo14: GET /api/jobs?mode=algo14-check (cron secret, database window). Read only, store only: asks no host, writes nothing.
//   bulletins   the two kept copies of NOAA's blend bulletin: per station its cycle, the copy's read time and the first
//               three days it gives (kind, day, median, the hour it is for). It answers one question: which day's high does
//               a midday bulletin begin with?
//   kept        whether four kept answers exist, when each was made and how many units it covers. Never a verdict, a
//               mean, a hit rate or any other result: each field is picked in SQL by name, so nothing else leaves the store.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { bp5Params } from "../bp5/params.ts";
import { bp12Params } from "../bp12/nbm-more.ts";
import { keptNbm } from "../bp5/nbm-centre.ts";

export const BULLETINS = { board: bp5Params.nbm.key, research: bp12Params.key } as const;
export const KEPT_ANSWERS = ["sec-history-results", "bets13-maker-verdict", "weak1-fast-entry-history", "weak2-maker-entry-history"] as const;

export type KeptAnswer = { key: string; exists: boolean; at: string | null; units: number | null; coverage: { companies: number | null; from: string | null; to: string | null } | null };

/** One kept copy: its read time and, per station, the cycle and the first `n` days it gives. Pure. */
export function bulletinDays(value: unknown, n = 3) {
  const k = keptNbm(value);
  return { readAt: k.readAt, off: k.off, stations: k.rows.map((r) => ({ id: r.id, cycle: r.cycle, readAt: k.readAt, first: r.temps.slice(0, n).map((t) => ({ kind: t.kind, date: t.date, validAt: t.validAt, p50: t.p50 })) })) };
}

export async function algo14Check(sql: Sql) {
  const copies = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${Object.values(BULLETINS)}::text[])`;
  const of = (key: string) => bulletinDays(copies.find((r) => r.key === key)?.value ?? null);
  const rows = await sql<{ key: string; at: string | null; units: string | null; companies: string | null; from: string | null; to: string | null }>`
    select key, coalesce(value->>'judgedAt', value->>'scoredAt', value->>'at') as at, coalesce(value#>>'{scored,units}', value#>>'{orders,written}') as units,
      value#>>'{coverage,companies}' as companies, value#>>'{coverage,from}' as "from", value#>>'{coverage,to}' as "to"
    from kv where key = any(${[...KEPT_ANSWERS]}::text[])`;
  const num = (s: string | null) => (s != null && Number.isFinite(Number(s)) ? Number(s) : null);
  const kept: KeptAnswer[] = KEPT_ANSWERS.map((key) => {
    const r = rows.find((x) => x.key === key);
    return { key, exists: !!r, at: r?.at ?? null, units: num(r?.units ?? null), coverage: r && (r.companies ?? r.from ?? r.to) != null ? { companies: num(r.companies), from: r.from, to: r.to } : null };
  });
  return { ok: true, bulletins: { board: of(BULLETINS.board), research: of(BULLETINS.research) }, kept, note: "read only: forecasts, dates and counts; no verdict or result is selected" };
}
