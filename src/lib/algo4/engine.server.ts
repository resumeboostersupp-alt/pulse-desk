// algo4 (the learning engine, round 4 of 175): the store reads and writes of closing line value v2, its censoring read
// and the conformal intervals. Routes (src/routes/api/jobs.ts, cron secret, database window only):
//   mode=algo4-dry     tonight's algo4 block computed in full and printed, with the search as it would run; writes nothing.
//   mode=algo4-check   counts only: nights carrying the block, the search's skips, props-offline rows, forward counts.
// The nightly step (algo2/nightly.server.ts) writes the block into the night's algo_nightly row (summary->'algo4'). Reads:
//   the price read: Props rows of kinds crowd, props-news and props-offline: subject, kind, made_at, due_at, quoted and
//     detail's group, ours, kickoffAt and priceAt; never hit, outcome or graded_at (a test reads the query text);
//   the board: algo1's readBoard, for OURS only.
// It proposes only: no chance, pick, page, verdict or register entry changes. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algo1Scan, readBoard } from "../algo1/engine.server.ts";
import { scoredRows } from "../algo1/scan.ts";
import { algo4Params as A, clv2Rule, conformalRule, coverageRule, offlineParams, searchRule } from "./params.ts";
import { censoring, closesV2, forwardCountsV2, type PriceRow } from "./clv2.ts";
import { forwardUnitCounts, nightQ, replay } from "./conformal.ts";
import { selfNotes4 } from "./self.ts";

/** The price read: no hit, no outcome, no graded_at. */
export async function readPriceRows(sql: Sql): Promise<PriceRow[]> {
  const rows = await sql<{ kind: string; subject: string; made: string; due: string; quoted: number | null; group: string | null; ours: number | null; kickoffAt: string | null; priceAt: string | null }>`
    select kind, subject, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
      to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due, quoted, detail->>'group' as "group",
      case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours,
      detail->>'kickoffAt' as "kickoffAt", detail->>'priceAt' as "priceAt"
    from estimates where kind = any(${[...clv2Rule.kinds]}::text[]) and detail->>'group' = 'Props'`;
  return rows.map((r) => ({ ...r, quoted: r.quoted == null ? null : Number(r.quoted), ours: r.ours == null ? null : Number(r.ours) }));
}

type StoredSearch = { tries: number; repeats: Array<{ key: string; kind: string; reason: string; corr: number | null }>; worthALook: number };

/** Tonight's algo4 block, computed (no write). `search` is the night's stored search, if it has one. */
export async function algo4Block(sql: Sql, now: number = Date.now(), search: StoredSearch | null = null) {
  const t0 = Date.now();
  const night = new Date(now).toISOString().slice(0, 10);
  const [prices, board] = [await readPriceRows(sql), await readBoard(sql)];
  const tRead = Date.now() - t0;
  const priceIn = prices.filter((r) => Date.parse(r.made) <= now);
  const { rows } = scoredRows(board.filter((b) => Date.parse(b.made) <= now));
  const graded = new Map<string, 0 | 1>(rows.map((r) => [r.t, r.y as 0 | 1]));
  const cl = closesV2(priceIn);
  const clv2 = { registerId: clv2Rule.registerId, contracts: cl.contracts.length, noClose: cl.noClose, byKind: cl.byKind, forward: forwardCountsV2(cl, priceIn, now), note: "forward rows: counts and price moves only until the entry's first checkpoint" };
  const censor = censoring(priceIn, graded);
  const conformal = {
    registerId: conformalRule.registerId, version: conformalRule.version, tonight: nightQ(rows, night), replay: conformalRule.groups.flatMap((g) => [...replay(rows, g, "unit"), ...replay(rows, g, "day")]),
    forward: forwardUnitCounts(rows), note: "an interval never changes a shown chance; forward units: counts only until the judge date",
  };
  const self = selfNotes4({ search, conformal, censor, clv2: clv2.forward });
  return { version: A.version, night, at: new Date(now).toISOString(), clv2, censor, conformal, self, ms: { read: tRead, total: Date.now() - t0 }, counts: { priceRows: prices.length, scored: rows.length } };
}

/** The dry route: the block and tonight's search with its skips, computed on the store as it is. */
export async function algo4Dry(sql: Sql, now: number = Date.now()) {
  const { summary } = await algo1Scan(sql, now);
  const s = summary.search;
  return { ok: true, dry: true, wrote: false, search: { registerId: searchRule.registerId, tries: s.tries, m: s.m, worthALook: s.worthALook, clearsRegisterBar: s.clearsRegisterBar, repeats: s.repeats, scored: s.list.map((t) => ({ key: t.key, testGain: t.testGain, testT: t.testT, worthALook: t.worthALook })) }, ...(await algo4Block(sql, now, s)) };
}

/** The night's write: the block into the night's algo_nightly row, once. */
export async function algo4Store(sql: Sql, now: number = Date.now()): Promise<{ wrote: boolean; note: string }> {
  const night = new Date(now).toISOString().slice(0, 10);
  const [row] = await sql<{ has: boolean; search: unknown }>`select (summary -> ${A.summaryKey}) is not null as has, summary -> 'search' as search from algo_nightly where night = ${night}::date`;
  if (!row) return { wrote: false, note: `no engine night ${night} stored yet` };
  if (row.has) return { wrote: false, note: `algo4 block already stored for ${night}` };
  const s = (typeof row.search === "string" ? JSON.parse(row.search) : row.search) as StoredSearch | null;
  // A night scanned before this code has no skips stored: its search is not described as one that skips.
  const b = await algo4Block(sql, now, s && Array.isArray(s.repeats) ? s : null);
  await sql`update algo_nightly set summary = summary || jsonb_build_object(${A.summaryKey}::text, ${JSON.stringify(b)}::jsonb) where night = ${night}::date`;
  const w = b.conformal.tonight.find((x) => x.group === coverageRule.group);
  return { wrote: true, note: `algo4: ${b.clv2.contracts} Props contracts with a v2 close, intervals from ${b.conformal.tonight.map((x) => `${x.group} ${x.calDays} days`).join(", ")}${w?.q["80"] == null ? " (Weather cannot speak)" : ""}` };
}

/** Counts only. */
export async function algo4Check(sql: Sql) {
  const nights = await sql<{ night: string; tries: number | null; skipped: number | null; worth: number | null; clv2: number | null; q80: number | null; calDays: number | null }>`
    select night::text as night, (summary->'search'->>'tries')::int as tries, case when jsonb_typeof(summary->'search'->'repeats') = 'array' then jsonb_array_length(summary->'search'->'repeats') end as skipped,
      (summary->'search'->>'worthALook')::int as worth, (summary->'algo4'->'clv2'->>'contracts')::int as clv2,
      (select (x->'q'->>'80')::float8 from jsonb_array_elements(summary->'algo4'->'conformal'->'tonight') x where x->>'group' = ${coverageRule.group}) as q80,
      (select (x->>'calDays')::int from jsonb_array_elements(summary->'algo4'->'conformal'->'tonight') x where x->>'group' = ${coverageRule.group}) as "calDays"
    from algo_nightly where (summary -> 'algo4') is not null order by night desc limit 7`;
  const offline = await sql<{ day: string; slot: string; rows: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, case when slot = 'inactives' then slot else 'day' end as slot, count(*)::int as rows
    from estimates where kind = ${offlineParams.kind} group by 1, 2 order by 1 desc, 2 limit 20`;
  const prices = await readPriceRows(sql);
  return { ok: true, version: A.version, nightsWithBlock: nights, offlineRows: offline, clv2Forward: forwardCountsV2(closesV2(prices), prices, Date.now()), judge: { clv2: clv2Rule.firstLook, coverage: coverageRule.judgeOn }, note: "counts and prices only: no grade, outcome, agreement or coverage of a forward row is selected" };
}
