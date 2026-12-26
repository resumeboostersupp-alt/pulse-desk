// e2e3 (G2, focus 2026-12-25): the dry read of one Best buys session's 5-session grade (register
// 2026-12-21-screener4-best-buys-forward). The same inputs the grader reads (screener-best.server.ts gradeBestRecords,
// run by /api/jobs?screener=grade at 13:03 UTC): the recorded top and pool, each name's label closes on the session and
// on the horizon day (screener-forward.server.ts labelCloses), the names a split left out, SPY's two closes, the 95%
// wait, and the grade gradeBest would give. Nothing is written: no estimates row, no card. Behind the cron secret,
// inside the database window (/api/collect?only=e2e3&step=best-grade&day=2026-12-22).
import type { Sql } from "../db.ts";
import { BEST_KIND, BEST_KIND_AT, gradeBest, type BestDetail } from "../screener-best.ts";
import { sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { decidedShare, type LabelMap } from "../sig2/pack-splits.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type DryState = "no record" | "already graded" | "horizon close not stored" | "waits for 95% of the top" | "no SPY close" | "would grade";

/** Pure: the grader's own gates, in its order (gradeBestRecords), on what is stored now. */
export function dryState(o: { recorded: boolean; graded: boolean; horizonDay: string; stored: string | null; decided: number | null; topN: number; spy: [number | null, number | null] }): DryState {
  if (!o.recorded) return "no record";
  if (o.graded) return "already graded";
  if (!o.stored || o.horizonDay > o.stored) return "horizon close not stored";
  if (o.topN && (o.decided ?? 0) < 0.95 && sessionsBetween(o.horizonDay, o.stored) < 3) return "waits for 95% of the top";
  if (!(Number(o.spy[0]) > 0) || !(Number(o.spy[1]) > 0)) return "no SPY close";
  return "would grade";
}

/** sig14: the written names the trust-band rule (register 2026-12-25-sig13-blank-check-trust-band) marks, with one line. */
async function heldTrustBand(sql: Sql, detail: BestDetail, syms: readonly string[]) {
  const { trustHeld } = await import("../sig14/trust-held.ts");
  const rows = syms.length ? await sql<{ symbol: string; name: string | null }>`select symbol, name from screener_rows where symbol = any(${syms as string[]})` : [];
  const held = trustHeld(detail as unknown as Parameters<typeof trustHeld>[0], new Map(rows.map((r) => [String(r.symbol), String(r.name ?? "")])));
  const names = [...new Set([...held.top, ...held.pool].map((x) => x[0]))];
  return { ...held, line: `Written before the trust-band rule: top ${held.top.length}, pool ${held.pool.length}${names.length ? ` (${names.join(", ")})` : ""}; graded as written` };
}

export async function bestGradeDry(sql: Sql, opts: { day: string }) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(opts.day) ? opts.day : "2026-12-22";
  const horizonDay = sessionAfter(day, 5);
  const [spyMax] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = spyMax?.day ? String(spyMax.day).slice(0, 10) : null;
  const [rec] = await sql<{ detail: unknown; made: string | null }>`select detail, made_at::text as made from estimates where kind = ${BEST_KIND} and subject = 'stocks' and slot = ${day}`;
  const [done] = await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${BEST_KIND_AT[5]} and subject = 'stocks' and slot = ${day}`;
  const detail = rec ? asJson<BestDetail>(rec.detail) : null;
  const base = { ok: true as const, registerId: "2026-12-21-screener4-best-buys-forward", day, horizonDay, spyStoredThrough: stored, recordWritten: rec?.made ?? null, written: "nothing (dry)" };
  if (!detail?.top) return { ...base, state: dryState({ recorded: false, graded: false, horizonDay, stored, decided: null, topN: 0, spy: [null, null] }) };
  const { labelCloses, spyOn } = await import("../screener-forward.server.ts");
  const syms = [...new Set([...detail.top.map((r) => r[0]), ...detail.pool.map((r) => r[0])])];
  const closes = (await labelCloses(sql, syms, day, horizonDay)) as LabelMap;
  const split = (closes.split ?? []).filter((s) => detail.top.some((r) => r[0] === s));
  const decided = detail.top.length ? Math.round(decidedShare(detail.top.map((r) => r[0]), closes, split) * 1000) / 1000 : null;
  const spyMap = await spyOn(sql, [day, horizonDay]);
  const spy: [number | null, number | null] = [spyMap.get(day) ?? null, spyMap.get(horizonDay) ?? null];
  const state = dryState({ recorded: true, graded: !!done, horizonDay, stored, decided, topN: detail.top.length, spy });
  const would = state === "would grade" ? gradeBest(detail, 5, horizonDay, closes, spy) : null;
  const poolLabelled = detail.pool.filter(([s]) => (closes.get(s)?.[0] ?? 0) > 0 && (closes.get(s)?.[1] ?? 0) > 0).length;
  // sig14: a record written before the trust-band rule (detail.trustBand absent) keeps its blank-check names near the cash
  // in trust and is graded with them; say which (listing names stored now, the record's own closes).
  const trustBand = Array.isArray((detail as { trustBand?: unknown }).trustBand) ? null : await heldTrustBand(sql, detail, syms);
  return {
    ...base, state, decided, split, spy,
    top: detail.top.map((t) => ({ symbol: t[0], tier: t[1], recordedClose: t[3], closeOnDay: closes.get(t[0])?.[0] ?? null, closeOnHorizon: closes.get(t[0])?.[1] ?? null })),
    pool: { names: detail.pool.length, bothClosesNow: poolLabelled },
    trustBand,
    wouldGrade: would ? { n: would.top.n, mean: would.top.mean, meanBeforeCosts: would.top.meanBeforeCosts, hits: would.top.hits, spy: would.spy, placebo: would.placebo, unlabelled: would.unlabelled } : null,
    graded: done ? asJson<Record<string, unknown>>(done.outcome) : null,
    note: state === "would grade" ? "The grader at 13:03 UTC would write this grade once (kind screener4-best-5, on conflict nothing)." : `Not gradable yet: ${state}.`,
  };
}
