// datacheck1 part b: the standing check's reads (standing.ts says what it is). Reached only through the secret-guarded
// /api/collect?only=datacheck, inside the database window. Every read is a select over stored rows by the audits' own
// independent code: audit1's row checks and formulas, the Screener audit (ratings2) and the pairs read (bets12). No
// outside request. Without apply it writes nothing (the dry run); with apply it writes one kv row, STANDING_KEY, which
// /api/health reads.
import type { Sql } from "../db.ts";
import { answerAges, checksFor, foldRuns, judgeStanding, STANDING_KEY, type CheckRun, type Standing, type StandingCheckId, type SubResult } from "./standing.ts";

const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export async function readStanding(sql: Sql): Promise<Standing | null> {
  const [row] = (await sql.query("select value from kv where key = $1", [STANDING_KEY])) as unknown as Array<{ value: unknown }>;
  const s = row ? asJson<Standing | null>(row.value, null) : null;
  return s && s.v === 1 && typeof s.at === "string" ? s : null;
}

/** One check's sub-results. Throws when its read fails (the caller keeps the error beside the run). */
async function runOne(sql: Sql, id: StandingCheckId, now: number, budgetMs: number): Promise<SubResult[]> {
  if (id === "answers") {
    const rows = (await sql.query(
      `select key, (value->>'at')::float8 as at, (value->>'refreshMs')::float8 as "refreshMs" from kv where key like 'page:%'`,
    )) as unknown as Array<{ key: string; at: number | null; refreshMs: number | null }>;
    return [answerAges(rows.map((r) => ({ key: r.key, at: r.at == null ? null : Number(r.at), refreshMs: r.refreshMs == null ? null : Number(r.refreshMs) })), now)];
  }
  if (id === "pairs") {
    const { readPairs } = await import("../bets12-pairs.server.ts");
    const r = (await readPairs(sql)) as { summary: { pairs: number; flagged: Record<string, number> }; sample: Array<{ kalshi: string; polymarket: string; kEvent: string; pEvent: string; flags: string[] }> };
    return [{ id: "periods-differ", text: "Kalshi-Polymarket pairs whose questions cover different years (bets.ts periodYear)", checked: r.summary.pairs, bad: r.summary.flagged["periods differ"] ?? 0, examples: r.sample.filter((x) => x.flags.includes("periods differ")).slice(0, 3).map((x) => ({ kalshi: x.kalshi, polymarket: x.polymarket, kEvent: x.kEvent, pEvent: x.pEvent })) }];
  }
  if (id === "screener") {
    const { screenerAudit } = await import("../ratings2/screener-audit.server.ts");
    const r = (await screenerAudit(sql, { n: 20 })) as { presets?: Record<string, { label: string; sampled: number; wrong: number; wrongOnes: unknown[] }> };
    return Object.entries(r.presets ?? {}).map(([k, p]) => ({ id: `preset-${k}`, text: `Screener "${p.label}": rows recomputed from the stored closes`, checked: Number(p.sampled) || 0, bad: Number(p.wrong) || 0, examples: (p.wrongOnes ?? []).slice(0, 3) }));
  }
  const { runFamily, formulaReads } = await import("../audit1/audit1.server.ts");
  const run = await runFamily(sql, id, { budgetMs, keep: 3 });
  const parts: SubResult[] = run.checks.filter((c) => c.checked != null).map((c) => ({ id: c.id, text: c.text, checked: c.checked ?? 0, bad: c.bad ?? 0, examples: c.examples.slice(0, 3) }));
  if (id === "formulas") for (const f of await formulaReads(sql)) parts.push({ id: f.id, text: f.text, checked: f.checked, bad: f.bad, examples: f.examples.slice(0, 3) });
  const failed = run.checks.filter((c) => c.error);
  if (failed.length && !parts.length) throw new Error(failed.map((c) => `${c.id}: ${c.error}`).join("; ").slice(0, 200));
  return parts;
}

/**
 * One standing run: the half hour's checks (checksFor), each timed, folded into the kept tallies. `apply` writes the kept
 * row; without it the answer is what would be written. `only` runs named checks instead of the rotation (by hand).
 */
export async function runStanding(sql: Sql, o: { now?: () => number; apply?: boolean; only?: StandingCheckId[]; budgetMs?: number } = {}): Promise<{ wrote: boolean; ran: StandingCheckId[]; standing: Standing; verdict: ReturnType<typeof judgeStanding> }> {
  const now = o.now ?? Date.now;
  const ids = o.only?.length ? o.only : checksFor(now());
  const budget = o.budgetMs ?? 150_000;
  const until = now() + budget;
  const runs: CheckRun[] = [];
  for (const id of ids) {
    const t0 = now();
    const left = until - t0;
    if (left <= 0) {
      runs.push({ id, at: new Date(t0).toISOString(), ms: 0, parts: [], error: "out of time this run" });
      continue;
    }
    try {
      runs.push({ id, at: new Date(t0).toISOString(), ms: 0, parts: await runOne(sql, id, t0, left) });
    } catch (error) {
      runs.push({ id, at: new Date(t0).toISOString(), ms: 0, parts: [], error: error instanceof Error ? error.message.slice(0, 200) : "failed" });
    }
    runs[runs.length - 1].ms = now() - t0;
  }
  const standing = foldRuns(await readStanding(sql).catch(() => null), runs, now());
  if (o.apply) {
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [STANDING_KEY, JSON.stringify(standing)]);
  }
  return { wrote: !!o.apply, ran: ids, standing, verdict: judgeStanding(standing, now()) };
}
