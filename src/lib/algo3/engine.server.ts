// algo3 (the learning engine, round 3 of 175): the store reads and writes of closing line value (TR1), the skeptic gate
// (T1.6) and the edge labels (TR2). Routes (src/routes/api/jobs.ts, cron secret, database window only):
//   mode=algo3-dry     tonight's algo3 block computed in full and printed; writes nothing.
//   mode=algo3-check   counts only: nights carrying the block, proposals by skeptic verdict, forward CLV counts.
// The nightly step (algo2/nightly.server.ts) writes the block into the night's algo_nightly row (summary->'algo3') and
// each verdict onto its proposal (algo_proposals.skeptic, migration 0357). Reads:
//   the CLV read: every crowd row's subject, made_at, due_at, quoted and detail's group, ours, kickoffAt, and the
//     registered challenger fields that are numbers; never hit, outcome or graded_at (a test reads the query text);
//   the board: algo1's readBoard (bp2's scoreboard query), joined to the CLV rows for OURS only;
//   ours's input stamps on each contract's first row (no grade);
//   the stored proposals with their evidence.
// It proposes only: no chance, pick, page, status, verdict or register entry changes. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { readBoard, FENCE_FIELDS } from "../algo1/engine.server.ts";
import { scoredRows, type Family } from "../algo1/scan.ts";
import { algo3Params as A, clvRule, skepticRule } from "./params.ts";
import { closes, clvTable, forwardCounts, historyAgreement, type ClvInputRow } from "./clv.ts";
import { skepticAll, type RowStamps, type SkepticProposal, type SkepticVerdict } from "./skeptic.ts";
import { edgeLabels, edgeSummary } from "./edge.ts";
import { selfNotes } from "./self.ts";

const val = (v: unknown): Record<string, unknown> | null => {
  if (v == null) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return typeof v === "object" ? (v as Record<string, unknown>) : null;
};

/** The CLV read: no hit, no outcome, no graded_at. Challenger fields only as numbers (descriptive CLV, never next to a grade). */
export async function readClvRows(sql: Sql): Promise<ClvInputRow[]> {
  const rows = await sql<{ subject: string; made: string; due: string; quoted: number | null; group: string | null; ours: number | null; kickoffAt: string | null; ch: Record<string, number> | string | null }>`
    select subject, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
      to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due, quoted, detail->>'group' as "group",
      case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours,
      detail->>'kickoffAt' as "kickoffAt",
      (select jsonb_object_agg(e.key, e.value) from jsonb_each(case when jsonb_typeof(detail) = 'object' then detail else '{}'::jsonb end) as e
        where e.key = any(${FENCE_FIELDS}::text[]) and jsonb_typeof(e.value) = 'number') as ch
    from estimates where kind = 'crowd'`;
  return rows.map((r) => {
    const ch: Record<string, number> = {};
    for (const [k, v] of Object.entries(val(r.ch) ?? {})) if (typeof v === "number" && Number.isFinite(v)) ch[k] = v;
    return { subject: r.subject, made: r.made, due: r.due, quoted: r.quoted == null ? null : Number(r.quoted), group: r.group, ours: r.ours == null ? null : Number(r.ours), kickoffAt: r.kickoffAt, ch };
  });
}

/** ours's own input stamps on each contract's first made row (no grade). */
export async function readStamps(sql: Sql): Promise<Map<string, RowStamps>> {
  const rows = await sql<{ subject: string; made: string; forecastAt: string | null; correctionAt: string | null; seasonAt: string | null }>`
    select distinct on (subject) subject, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
      detail->>'forecastAt' as "forecastAt", detail->>'correctionAt' as "correctionAt", detail->>'seasonAt' as "seasonAt"
    from estimates where kind = 'crowd' order by subject, made_at`;
  return new Map(rows.map((r) => [r.subject, { made: r.made, stamps: { forecastAt: r.forecastAt, correctionAt: r.correctionAt, seasonAt: r.seasonAt } }]));
}

/** The stored proposals with the evidence the skeptic re-runs (split day, held-out t). */
export async function readProposals(sql: Sql): Promise<SkepticProposal[]> {
  const rows = await sql<{ key: string; family: string; grp: string; dim: string; cell: string; params: unknown; evidence: unknown; covered_by: string | null; first: string }>`
    select key, family, grp, dim, cell, params, evidence, covered_by, first_night::text as first from algo_proposals where status <> 'dropped' order by key`;
  return rows.map((r) => {
    const ev = val(r.evidence) ?? {};
    return {
      key: r.key, family: r.family as Family, group: r.grp, dim: r.dim, cell: r.cell, params: (val(r.params) ?? {}) as Record<string, number>, firstNight: r.first, coveredBy: r.covered_by,
      splitDay: typeof ev.splitDay === "string" ? ev.splitDay : null, testT: typeof ev.testT === "number" ? ev.testT : null,
    };
  });
}

/** Tonight's algo3 block, computed (no write). */
export async function algo3Block(sql: Sql, now: number = Date.now()) {
  const t0 = Date.now();
  const night = new Date(now).toISOString().slice(0, 10);
  const [clvRows, board, stamps] = [await readClvRows(sql), await readBoard(sql), await readStamps(sql)];
  const props = await readProposals(sql).catch(() => [] as SkepticProposal[]);
  const tRead = Date.now() - t0;
  // Rows the night may use: written before `now` (a dry run in the afternoon reads the same rows the night did, plus new ones).
  const clvIn = clvRows.filter((r) => Date.parse(r.made) <= now);
  const { rows } = scoredRows(board.filter((b) => Date.parse(b.made) <= now));
  const graded = new Map<string, 0 | 1>(rows.map((r) => [r.t, r.y as 0 | 1]));
  const cl = closes(clvIn);
  const clv = {
    registerIds: [clvRule.weatherId, clvRule.propsId],
    rule: "close = the last crowd row made before the contract's start (kickoff; station midnight; else due); open = the first row; CLV = (close - open) x sign(f - open)",
    contracts: cl.contracts.length, noClose: cl.noClose, byRule: cl.byRule,
    table: clvTable(cl.contracts),
    history: ["Weather", "Props"].map((g) => historyAgreement(cl.contracts, graded, g)),
    forward: forwardCounts(cl.contracts),
    note: "CLV is price only and never changes a shown chance; the agreement with the Brier gap is computed on rows made before 2026-12-28 only (history, ideas); forward rows: counts until each entry's checkpoint",
  };
  const verdicts: SkepticVerdict[] = skepticAll(props, rows, stamps);
  const skeptic = {
    registerId: skepticRule.registerId, proposals: verdicts.length, clears: verdicts.filter((v) => v.verdict === "clears the skeptic").length,
    failedBy: Object.fromEntries(["look-ahead", "overlap", "few-day dependence", "luck"].map((k) => [k, verdicts.filter((v) => v.failed.includes(k)).length])),
    verdicts,
  };
  const cells = edgeLabels(rows, night);
  const edge = { summary: edgeSummary(cells), cells };
  const self = selfNotes({ clv, skeptic, edge: cells });
  return { version: A.version, night, at: new Date(now).toISOString(), clv, skeptic, edge, self, ms: { read: tRead, total: Date.now() - t0 }, counts: { crowdRows: clvRows.length, scored: rows.length, proposals: props.length } };
}

export async function algo3Dry(sql: Sql, now: number = Date.now()) {
  return { ok: true, dry: true, wrote: false, ...(await algo3Block(sql, now)) };
}

/** The night's write: the block into the night's algo_nightly row, each verdict onto its proposal. */
export async function algo3Store(sql: Sql, now: number = Date.now()): Promise<{ wrote: boolean; note: string }> {
  const night = new Date(now).toISOString().slice(0, 10);
  const [row] = await sql<{ has: boolean }>`select (summary -> ${A.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`;
  if (!row) return { wrote: false, note: `no engine night ${night} stored yet` };
  if (row.has) return { wrote: false, note: `algo3 block already stored for ${night}` };
  const b = await algo3Block(sql, now);
  const block = { ...b, skeptic: { ...b.skeptic, verdicts: b.skeptic.verdicts.map((v) => ({ key: v.key, verdict: v.verdict, failed: v.failed, testRows: v.testRows, testDays: v.testDays, overlap: v.overlap.why, fewDays: v.fewDays.why, luck: v.luck.why, lookAhead: v.lookAhead.why })) } };
  await sql`update algo_nightly set summary = summary || jsonb_build_object(${A.summaryKey}::text, ${JSON.stringify(block)}::jsonb) where night = ${night}::date`;
  let stored = 0;
  let col = true;
  for (const v of b.skeptic.verdicts) {
    try {
      await sql`update algo_proposals set skeptic = ${JSON.stringify(v)}::jsonb, skeptic_night = ${night}::date where key = ${v.key}`;
      stored++;
    } catch {
      col = false;
      break;
    }
  }
  return { wrote: true, note: `algo3: ${b.clv.contracts} contracts with a close, skeptic ${b.skeptic.clears} of ${b.skeptic.proposals} clear, edge ${b.edge.summary.counts["proven-edge"]} proven / ${b.edge.summary.counts["no-edge"]} no-edge / ${b.edge.summary.counts["too-little-data"]} too little${col ? `, ${stored} verdicts on proposals` : "; verdicts on proposals wait for migration 0357"}` };
}

/** Counts only. */
export async function algo3Check(sql: Sql) {
  const nights = await sql<{ night: string; contracts: number | null; clears: number | null; proposals: number | null; proven: number | null }>`
    select night::text as night, (summary->'algo3'->'clv'->>'contracts')::int as contracts, (summary->'algo3'->'skeptic'->>'clears')::int as clears,
      (summary->'algo3'->'skeptic'->>'proposals')::int as proposals, (summary->'algo3'->'edge'->'summary'->'counts'->>'proven-edge')::int as proven
    from algo_nightly where (summary -> 'algo3') is not null order by night desc limit 7`;
  const verdicts = await sql<{ verdict: string | null; n: number }>`select skeptic->>'verdict' as verdict, count(*)::int as n from algo_proposals group by 1 order by 1`.catch(() => [{ verdict: "the skeptic column waits for migration 0357", n: 0 }]);
  const [fwd] = await sql<{ n: number; subjects: number }>`select count(*)::int as n, count(distinct subject)::int as subjects from estimates where kind = 'crowd' and made_at >= ${clvRule.forwardFrom}::timestamptz and detail->>'group' in ('Weather', 'Props')`;
  return { ok: true, version: A.version, nightsWithBlock: nights, proposalsBySkeptic: verdicts, forwardCrowdRows: { rows: Number(fwd?.n ?? 0), contracts: Number(fwd?.subjects ?? 0), since: clvRule.forwardFrom, firstLook: clvRule.firstLook }, note: "counts only: no grade, outcome or CLV agreement on forward rows is selected" };
}
