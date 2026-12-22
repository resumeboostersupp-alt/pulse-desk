// pipeline7: one door for the repairs and the end-to-end check, used by GET /api/collect?only=pipeline7 and by the
// nightly reconcile call. A repair writes only when asked (apply=1) and only in the database window (minutes 00-09 and
// 30-39). The nightly call repairs only after a first run by hand has been applied and kept (kv "pipeline7-scan-repair"
// field "applied"), so the first rewrite of stored rows is one a person chose and read.
import { foreignDating } from "../pipeline8/foreign-dates.ts";
import type { Sql } from "../db.ts";
import { checkPages } from "./pages.server.ts";
import { fillGaps, keepRun, readRepair, remeasureScan } from "./scan-repair.server.ts";
import { fillSplits } from "./splits.server.ts";

export const STEPS = ["splits", "gaps", "remeasure", "all", "e2e", "foreign-days", "prev-close", "pack-holes", "carried", "basis", "prev-undo", "bar-spikes", "share-changes", "price-checks", "spike-reach", "split-census", "rekey-pairs"] as const;
export type Step = (typeof STEPS)[number];

/** Minutes 00-09 and 30-39 of each hour: the only minutes the database is written in bulk. */
export function inWindow(nowMs: number): boolean {
  return new Date(nowMs).getUTCMinutes() % 30 < 10;
}

/**
 * Read only: are foreign closes dated on their own session? By Yahoo suffix, how many stored closes equal Marketstack's
 * bar (within 0.1%) on the same day, and how many equal only its next bar, which is a close dated a day early.
 */
export async function foreignDays(sql: Sql): Promise<unknown> {
  return sql.query(`
    with u as (select ms_symbol, reverse(split_part(reverse(yahoo), '.', 1)) as suffix, price, price_day from universe_names
               where venue = 'foreign' and price_source = 'yahoo-wide' and price > 0 and price_day > current_date - 30),
      m as (select u.suffix, u.price_day,
              exists (select 1 from marketstack_eod e where e.symbol = u.ms_symbol and e.day = u.price_day) as has_same,
              exists (select 1 from marketstack_eod e where e.symbol = u.ms_symbol and e.day = u.price_day and abs(e.close / u.price - 1) < 0.001) as same,
              exists (select 1 from marketstack_eod e where e.symbol = u.ms_symbol and e.day > u.price_day and e.day <= u.price_day + 4 and abs(e.close / u.price - 1) < 0.001) as later
            from u)
    select suffix, count(*)::int as stored, max(price_day)::text as newest, count(*) filter (where has_same)::int as compared,
      count(*) filter (where same)::int as same_day, count(*) filter (where later and not same)::int as only_a_later_day
    from m group by suffix order by stored desc`, []);
}

/** How many stored rows a repair run wrote, from its parts' own counts. */
export function wroteRows(out: Record<string, unknown>): number {
  const r = out as { splits?: { scan?: { written?: number }; closes?: { rowsChanged?: number } }; gaps?: { written?: number }; remeasure?: { written?: number; addedWritten?: number } };
  return (r.splits?.scan?.written ?? 0) + (r.splits?.closes?.rowsChanged ?? 0) + (r.gaps?.written ?? 0) + (r.remeasure?.written ?? 0) + (r.remeasure?.addedWritten ?? 0);
}

/** Splits first (they set the basis), then the missing closes, then the scan rows measured from both. */
async function repair(sql: Sql, step: Exclude<Step, "e2e" | "foreign-days" | "prev-close" | "pack-holes" | "carried" | "basis" | "prev-undo" | "bar-spikes" | "share-changes" | "price-checks" | "spike-reach" | "split-census" | "rekey-pairs">, apply: boolean, until: number, now: () => number, second = false, history = false): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  if (step === "splits" || step === "all") out.splits = await fillSplits(sql, { apply, now, until });
  if ((step === "gaps" || step === "all") && now() < until) out.gaps = await fillGaps(sql, { apply, until, now, history });
  if ((step === "remeasure" || step === "all") && now() < until) out.remeasure = await remeasureScan(sql, { apply, until, now, second });
  if (apply) {
    for (const [k, v] of Object.entries(out)) await keepRun(sql, k, v);
    // pipeline11: every kept copy built from these rows is forgotten in one place when the repair wrote any row.
    if (wroteRows(out)) out.forgotten = await (await import("../pipeline11/kept-copies.server.ts")).forgetKeptCopies(sql);
  }
  return out;
}

/** The stocks named in s= (comma-separated, at most 50). */
export const symbolsOf = (params: URLSearchParams): string[] => (params.get("s") ?? "").toUpperCase().split(",").map((x) => x.trim()).filter((x) => /^[A-Z0-9.-]{1,12}$/.test(x)).slice(0, 50);

export async function runPipeline7(sql: Sql, params: URLSearchParams, now: () => number = Date.now): Promise<unknown> {
  if (params.get("read") === "1") {
    // The Undervalued list's build time: whether its rows were written by the code now deployed (no other route says).
    const [v] = await sql.query<{ at: string | null; newest: string | null; n: number }>("select min(built_at)::text as at, max(built_at)::text as newest, count(*)::int as n from value_rows");
    return { ...((await readRepair(sql)) as object), valueList: { oldestRow: v?.at ?? null, newestRow: v?.newest ?? null, rows: v?.n ?? 0 } };
  }
  const step = params.get("step") as Step | null;
  if (!step || !STEPS.includes(step)) return { error: `step must be one of ${STEPS.join(", ")}` };
  if (step === "e2e") return checkPages(sql, { now: now(), until: now() + 120_000 });
  // pipeline11: read only, every stock whose stores differ by a steady ratio (another share basis).
  if (step === "basis") return { step, ...((await (await import("../pipeline11/basis.server.ts")).basisCensus(sql, { now, days: Number(params.get("days")) || undefined })) as object) };
  // pipeline12: read only, every Screener stored close more than 3x away from both its neighbours (MECPF 2026-12-17).
  if (step === "bar-spikes") return { step, ...((await (await import("../pipeline12/bar-spikes.server.ts")).barSpikes(sql, { until: now() + 200_000, now, symbols: symbolsOf(params) })) as object) };
  // formulas2: read only, how many one-session spikes reach a figure the pages show, and by how much.
  if (step === "spike-reach") {
    const { lastClosedSession } = await import("../nyse-calendar.ts");
    return { step, ...(await (await import("../formulas2/spike-reach.server.ts")).spikeReach(sql, { until: now() + 200_000, now, last: lastClosedSession(now(), 15) })) };
  }
  // pipeline12: read only, every listed "split" no split has the ratio of, and the figures that now leave it out.
  if (step === "share-changes") return { step, ...(await (await import("../pipeline12/share-census.server.ts")).shareChangeCensus(sql, { now })) };
  // datacheck2: read only, the splits the splits step leaves unrecorded, a hash-drawn sample judged by each stock's own closes.
  if (step === "split-census") return { step, ...(await (await import("../datacheck2/split-census.server.ts")).splitCensus(sql, { now, n: Number(params.get("n")) || undefined, until: now() + 200_000 })) };
  if (step === "foreign-days") return { step, rows: await foreignDays(sql), dated: await foreignDating(sql) };
  const apply = params.get("apply") === "1";
  if (apply && !inWindow(now())) return { error: "writes only in minutes 00-09 and 30-39 of the hour", wrote: false };
  // datacheck2: the open bets rows still on a key written before datacheck1, re-keyed from their own stored words (a dry run unless apply=1).
  if (step === "rekey-pairs") return { step, ...(await (await import("../datacheck2/rekey.server.ts")).rekeyPairs(sql, { apply, now })) };
  // pipeline13: conflicting copies and unexplained jumps; apply keeps the verdicts in kv only (pages and ratings read them).
  if (step === "price-checks") return { step, ...(await (await import("../pipeline13/price-checks.server.ts")).priceChecks(sql, { apply, now, until: now() + 200_000 })) };
  // pipeline9: stored previous closes that are not the close of the session before (a dry run unless apply=1; by hand only).
  if (step === "prev-close") return { step, apply, ...(await (await import("../pipeline9/prev-repair.server.ts")).repairPrevCloses(sql, { apply, until: now() + 200_000, now })) };
  // pipeline12: put back the previous close a named prev-close repair replaced (named stocks only; a dry run unless apply=1).
  if (step === "prev-undo") return { step, apply, ...(await (await import("../pipeline12/prev-undo.server.ts")).undoPrevRepair(sql, { apply, symbols: symbolsOf(params), now })) };
  // pipeline9: sessions missing from the Screener's stored closes that closes_daily holds (a dry run unless apply=1).
  if (step === "pack-holes") {
    const symbols = symbolsOf(params);
    return { step, apply, ...(await (await import("../pipeline9/pack-holes.server.ts")).repairPackHoles(sql, { apply, symbols, until: now() + 200_000, now })) };
  }
  // pipeline11: filled closes on a day with no trade, marked with volume 0 (a dry run unless apply=1; by hand only).
  if (step === "carried") return { step, ...(await (await import("../pipeline11/carried.server.ts")).markCarried(sql, { apply })) };
  // pipeline8 (amendment 2026-12-21-pipeline8-early-read-second-source): only by hand, and only with this one step.
  const out = await repair(sql, step, apply, now() + 200_000, now, step === "remeasure" && params.get("second") === "1", step === "gaps" && params.get("history") === "1");
  if (apply && step === "all") await keepRun(sql, "applied", { at: new Date(now()).toISOString() });
  return { apply, ...out };
}

export type NightlyRepair = { ran: boolean; why?: string; splits?: number; closesFilled?: number; scanRowsChanged?: number; scanRowsAdded?: number };
/** The nightly pass, inside the reconcile call and before it compares. Never throws. */
export async function nightlyRepair(sql: Sql, now: () => number = Date.now): Promise<NightlyRepair> {
  try {
    const kept = (await readRepair(sql)) as { applied?: { at?: string } };
    if (!kept.applied?.at) return { ran: false, why: "waiting for the first run by hand (?only=pipeline7&step=all&apply=1)" };
    if (!inWindow(now())) return { ran: false, why: "outside the database window" };
    const r = (await repair(sql, "all", true, now() + 90_000, now)) as { splits?: { scan: { written: number } }; gaps?: { written: number }; remeasure?: { written: number; addedWritten: number } };
    return { ran: true, splits: r.splits?.scan.written ?? 0, closesFilled: r.gaps?.written ?? 0, scanRowsChanged: r.remeasure?.written ?? 0, scanRowsAdded: r.remeasure?.addedWritten ?? 0 };
  } catch (error) {
    return { ran: false, why: error instanceof Error ? error.message.slice(0, 160) : "unknown" };
  }
}
