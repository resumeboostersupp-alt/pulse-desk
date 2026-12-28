// algo1 (the learning engine, round 1 of 75, 2026-12-26; register 2026-12-26-algo1-learning-engine-read): the engine's
// store reads and its two writes. Routes (src/routes/api/jobs.ts, cron secret, database window only):
//   mode=algo1-dry     one night's scan printed in full; writes nothing (works with the switch off).
//   mode=algo1-run     the nightly write (no workflow calls it yet; Wave A's compute job will): writes one algo_nightly row, algo_track rows and upserts algo_proposals, only
//                      when kv algo-engine is on, once per UTC night. Off: answers ok with ran false and writes nothing.
//   mode=algo1-check   counts only: nights stored, the newest night's counts, proposals by status, the switch.
//   mode=algo-engine-on|off  the switch (one kv row).
// The scoring read is bp2's scoreboard query (subject, made_at, due_at, quoted, hit and detail's group, ours, hoursLeft):
// never a forward challenger's field next to a grade. The drift read never selects hit, outcome or graded_at; for the
// registered challenger fields (JUDGE_FENCE) it only learns whether each holds a number.
// Store only: no outside host is asked. It commits nothing and changes no chance, pick, page or register entry.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { BoardRow } from "../bp2/scoreboard.ts";
import { algo1Params as P, JUDGE_FENCE } from "./params.ts";
import { nightSummary, type DriftRow, type StoredProposal, type StuckRow } from "./scan.ts";
import { algo9Params } from "../algo9/params.ts";
import { repeatCheck } from "../algo4/search.ts";

/** The register's entry count when this was built (research/register.json); m for BH grows by every stored try too.
 *  algo1: 575; algo2: 576 (with its learning-rule entry); algo3: 580 (its two CLV entries, the skeptic and the edge labels);
 *  algo4: 590 (with its five entries and the ones other tracks added); algo5: 626 (its five entries among them); algo6: 631 (the same); algo7: its own four on top; algo8: 649 (with its two); algo9: 664 (with its four). */
export const REGISTER_COUNT_AT_BUILD = algo9Params.registerCount;
const STAMPS = ["priceAt", "forecastAt", "obsAt", "correctionAt", "seasonAt", "injAt", "inj2At"] as const;
export const FENCE_FIELDS = [...new Set(JUDGE_FENCE.map((f) => f.field))];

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

export async function algoEngineOn(sql: Sql): Promise<boolean> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${P.modeKey}`;
    return val(row?.value)?.on === true;
  } catch {
    return false;
  }
}

export async function setAlgoEngine(sql: Sql, on: boolean, now: number = Date.now()) {
  await sql`insert into kv (key, value, at) values (${P.modeKey}, ${JSON.stringify({ on, at: new Date(now).toISOString() })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true as const, on, key: P.modeKey };
}

/** The scoring read: bp2's scoreboard query text, the first crowd row per subject. */
export async function readBoard(sql: Sql): Promise<BoardRow[]> {
  const rows = await sql<BoardRow>`
    select distinct on (subject) subject,
      to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
      to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due,
      quoted, hit, detail->>'group' as "group",
      case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours,
      case when jsonb_typeof(detail->'hoursLeft') = 'number' then (detail->>'hoursLeft')::float8 end as "hoursLeft"
    from estimates where kind = 'crowd'
    order by subject, made_at`;
  return rows.map((r) => ({ ...r, quoted: r.quoted == null ? null : Number(r.quoted) }));
}

type DriftDb = { whys: Record<string, string> | string | null; why: string | null; made: string; group: string | null; ours: number | null; quoted: number | null; keys: string[] | null; nums: string[] | null; priceAt: string | null; forecastAt: string | null; obsAt: string | null; correctionAt: string | null; seasonAt: string | null; injAt: string | null; inj2At: string | null };

/**
 * The drift read: crowd rows written in the last driftDays days. No grade, no outcome.
 * algo2: by default the window ends at the start of `now`'s UTC day, so the newest day is a whole day (a run at 00:37Z
 * saw only that day's 00:08Z write as "the last day", and keys written only at 16Z read as gone); `partial` keeps the
 * day so far (the dry route's &partial=1, for tracing a write the same night).
 */
export async function readDrift(sql: Sql, now: number, opts: { partial?: boolean } = {}): Promise<DriftRow[]> {
  const end = opts.partial ? now + 1 : now - (now % 86400_000);
  const since = new Date(end - P.driftDays * 86400_000).toISOString();
  const rows = await sql<DriftDb>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made, detail->>'group' as "group",
      case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours, quoted,
      (select array_agg(k) from jsonb_object_keys(case when jsonb_typeof(detail) = 'object' then detail else '{}'::jsonb end) as k) as keys,
      (select array_agg(e.key) from jsonb_each(case when jsonb_typeof(detail) = 'object' then detail else '{}'::jsonb end) as e where jsonb_typeof(e.value) = 'number') as nums,
      detail->>'priceAt' as "priceAt", detail->>'forecastAt' as "forecastAt", detail->>'obsAt' as "obsAt",
      detail->>'correctionAt' as "correctionAt", detail->>'seasonAt' as "seasonAt", detail->>'injAt' as "injAt", detail->>'inj2At' as "inj2At",
      detail->>'oursWhy' as why,
      (select jsonb_object_agg(e.key, e.value) from jsonb_each_text(case when jsonb_typeof(detail) = 'object' then detail else '{}'::jsonb end) as e where e.key like '%Why') as whys
    from estimates where kind = 'crowd' and made_at >= ${since}::timestamptz and made_at < ${new Date(end).toISOString()}::timestamptz`;
  return rows.map((r) => {
    const nums = new Set(r.nums ?? []);
    const stamps: Record<string, string | null> = {};
    for (const s of STAMPS) if (typeof r[s] === "string" && r[s]) stamps[s] = r[s];
    return {
      day: r.made.slice(0, 10), made: r.made, group: r.group ?? "unknown", ours: r.ours == null ? null : Number(r.ours), quoted: r.quoted == null ? null : Number(r.quoted),
      keys: r.keys ?? [], speaks: Object.fromEntries(FENCE_FIELDS.map((f) => [f, nums.has(f)])), stamps, why: r.why ?? null, whys: (val(r.whys) ?? {}) as Record<string, string | null>,
    };
  });
}

/** Per group, the newest write whose own chance is a number (null: none ever). */
export async function readNewestOurs(sql: Sql): Promise<Record<string, string | null>> {
  const rows = await sql<{ group: string | null; at: string | null }>`
    select detail->>'group' as "group",
      to_char(max(made_at) filter (where jsonb_typeof(detail->'ours') = 'number') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
    from estimates where kind = 'crowd' group by 1`;
  return Object.fromEntries(rows.map((r) => [r.group ?? "unknown", r.at]));
}

/** Crowd rows past due by over stuckHours with no grade, by group and due day. Counts only: no hit, no outcome. */
export async function readStuck(sql: Sql, now: number): Promise<StuckRow[]> {
  const before = new Date(now - P.stuckHours * 3600_000).toISOString();
  const rows = await sql<StuckRow>`
    select coalesce(detail->>'group', 'unknown') as "group", to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due, count(*)::int as rows,
      to_char(min(due_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as oldest
    from estimates where kind = 'crowd' and graded_at is null and due_at < ${before}::timestamptz
    group by 1, 2 order by 1, 2`;
  return rows.map((r) => ({ ...r, rows: Number(r.rows) }));
}

/** The engine's own stored proposals, parameters as first written (self-awareness (a)). */
export async function readStored(sql: Sql): Promise<StoredProposal[]> {
  const rows = await sql<{ key: string; family: string; grp: string; dim: string; cell: string; params: unknown; first: string; registeredAs: string | null }>`
    select key, family, grp, dim, cell, params, first_night::text as first, registered_as as "registeredAs" from algo_proposals where status <> 'dropped' order by key`;
  return rows.map((r) => ({ key: r.key, family: r.family as StoredProposal["family"], group: r.grp, dim: r.dim, cell: r.cell, params: (val(r.params) ?? {}) as Record<string, number>, firstNight: r.first, registeredAs: r.registeredAs }));
}

async function priorPs(sql: Sql, night: string): Promise<number[]> {
  const rows = await sql<{ p: number[] | null }>`select tries_p as p from algo_nightly where night < ${night}::date order by night`;
  return rows.flatMap((r) => (r.p ?? []).map(Number));
}

/** One night's scan, computed and not written. */
export async function algo1Scan(sql: Sql, now: number = Date.now(), opts: { partial?: boolean; board?: () => Promise<BoardRow[]> } = {}) {
  const t0 = Date.now();
  const night = new Date(now).toISOString().slice(0, 10);
  const [board, drift, newestOurs, stuck] = [await (opts.board ?? (() => readBoard(sql)))(), await readDrift(sql, now, { partial: opts.partial === true }), await readNewestOurs(sql), await readStuck(sql, now)];
  const prior = await priorPs(sql, night).catch(() => [] as number[]);
  const stored = await readStored(sql).catch(() => [] as StoredProposal[]);
  const tRead = Date.now() - t0;
  const summary = nightSummary({ board, drift, newestOurs, now, registerCount: REGISTER_COUNT_AT_BUILD, priorPs: prior, fenceFields: FENCE_FIELDS, stuck, stored, repeat: repeatCheck(stored.filter((p) => p.firstNight < night)) });
  return { summary, counts: { firstRows: board.length, driftRows: drift.length, priorTries: prior.length }, ms: { read: tRead, total: Date.now() - t0 } };
}

export async function algo1Dry(sql: Sql, now: number = Date.now(), opts: { partial?: boolean } = {}) {
  const r = await algo1Scan(sql, now, { partial: opts.partial === true });
  return { ok: true, dry: true, wrote: false, ...r.counts, ms: r.ms, ...r.summary };
}

/** The nightly job. Off: nothing is written. Once a UTC night. Writes the summary and upserts proposals (status untouched).
 *  `open`: the nightly step has just read that the switch is on and the night has no row, and hands on its board. */
export async function algo1Run(sql: Sql, now: number = Date.now(), open?: { board: () => Promise<BoardRow[]> }) {
  if (!open && !(await algoEngineOn(sql))) return { ok: true, ran: false, note: `the engine is off (kv ${P.modeKey}); nothing written. mode=algo1-dry prints a night's scan; mode=algo-engine-on switches the nightly job on` };
  const night = new Date(now).toISOString().slice(0, 10);
  const [done] = open ? [] : await sql<{ night: string }>`select night::text as night from algo_nightly where night = ${night}::date`;
  if (done) return { ok: true, ran: false, note: `already ran for ${night}` };
  const r = await algo1Scan(sql, now, { board: open?.board });
  const s = r.summary;
  const ps = s.search.list.map((x) => x.p);
  const stored = { ...s, search: { ...s.search, list: s.search.list.map((x) => ({ key: x.key, p: x.p, bh: x.bh, testGain: x.testGain, testT: x.testT, worthALook: x.worthALook, coveredBy: x.coveredBy })) } };
  await sql`insert into algo_nightly (night, version, tries, tries_p, summary) values (${night}::date, ${P.version}, ${ps.length}, ${ps}::float8[], ${JSON.stringify(stored)}::jsonb) on conflict (night) do nothing`;
  const track = s.self.trackRecord;
  if (track.length) {
    const col = <T,>(f: (t: (typeof track)[number]) => T) => track.map(f);
    await sql`insert into algo_track (key, night, first_night, rows, days, gain, t, ci_lo, ci_hi, status, registered_as)
      select k, ${night}::date, f::date, n, d, g, tt, lo, hi, st, reg
      from unnest(${col((t) => t.key)}::text[], ${col((t) => t.firstNight)}::text[], ${col((t) => t.n)}::int[], ${col((t) => t.days)}::int[], ${col((t) => t.gain)}::float8[], ${col((t) => t.t)}::float8[],
        ${col((t) => t.ci95?.[0] ?? null)}::float8[], ${col((t) => t.ci95?.[1] ?? null)}::float8[], ${col((t) => t.status)}::text[], ${col((t) => t.registeredAs)}::text[]) as x(k, f, n, d, g, tt, lo, hi, st, reg)
      on conflict (key, night) do nothing`;
  }
  for (const p of s.proposals) {
    await sql`insert into algo_proposals (key, family, grp, dim, cell, rule, params, evidence, expected, covered_by, first_night, last_night)
      values (${p.key}, ${p.family}, ${p.group}, ${p.dim}, ${p.cell}, ${p.rule}, ${JSON.stringify(p.params)}::jsonb, ${JSON.stringify(p.evidence)}::jsonb, ${p.expected}, ${p.coveredBy}, ${night}::date, ${night}::date)
      on conflict (key) do update set rule = excluded.rule, params = excluded.params, evidence = excluded.evidence, expected = excluded.expected,
        covered_by = excluded.covered_by, last_night = excluded.last_night, nights = algo_proposals.nights + 1, written_at = now()`;
  }
  return {
    ok: true, ran: true, night, ms: r.ms, ...r.counts, tries: ps.length, proposals: s.proposals.length,
    flags: s.drift.flags.filter((f) => f.level === "flag").length, weaknesses: s.weaknesses.map((w) => `${w.rank}. ${w.what}`),
    attention: s.self.attention.map((a) => `${a.rank}. ${a.look}: ${a.why}`),
    note: `night ${night}: ${ps.length} tries, ${s.proposals.length} proposals (${s.search.clearsRegisterBar} clear the whole-register bar), ${s.drift.flags.filter((f) => f.level === "flag").length} drift flags`,
  };
}

/** Counts only. */
export async function algo1Check(sql: Sql) {
  const on = await algoEngineOn(sql);
  const nights = await sql<{ n: number; newest: string | null; tries: number }>`select count(*)::int as n, max(night)::text as newest, coalesce(sum(tries), 0)::int as tries from algo_nightly`;
  const [last] = await sql<{ night: string; tries: number; weaknesses: number; flags: number; proposals: number; clears: number }>`
    select night::text as night, tries, jsonb_array_length(summary->'weaknesses')::int as weaknesses,
      (select count(*) from jsonb_array_elements(summary->'drift'->'flags') f where f->>'level' = 'flag')::int as flags,
      jsonb_array_length(summary->'proposals')::int as proposals, coalesce((summary->'search'->>'clearsRegisterBar')::int, 0) as clears
    from algo_nightly order by night desc limit 1`;
  const props = await sql<{ status: string; covered: boolean; n: number }>`select status, covered_by is not null as covered, count(*)::int as n from algo_proposals group by 1, 2 order by 1, 2`;
  const track = await sql<{ status: string; n: number }>`select status, count(*)::int as n from algo_track where night = (select max(night) from algo_track) group by 1 order by 1`;
  return { ok: true, registerId: P.registerId, version: P.version, switch: on ? "on" : "off", nights: nights[0] ?? null, lastNight: last ?? null, proposals: props, trackRecord: track, note: "counts only: no grade, outcome or score is selected" };
}
