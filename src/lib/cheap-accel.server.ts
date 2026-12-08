// The revenue-acceleration record (register 2026-12-07-cheap-accel-forward): writer, grader and loader. Relative
// imports only, so the tests run it against PGLite (src/lib/cheap-accel.server.test.ts). The host reads it needs (Yahoo's
// spark closes) come in as `deps` from cheap-growth.server.ts, which owns that reader, its pacing and its refusal
// record: one reader per host, nothing new asked of any host.
import type { Sql } from "./db.ts";
import { BASE_KIND as CHEAP_BASE_KIND } from "./cheap-forward.ts";
import { GROWTH_BASE_KIND, computeFacts, judgeArm, type Figures, type GrowthBaseAggregate, type Judgement } from "./cheap-growth.ts";
import type { Obs } from "./cheap-screen.ts";
import {
  ACCEL_ARMS,
  ACCEL_BASE_KIND,
  ACCEL_KINDS,
  ACCEL_RULE,
  accelCheck,
  accelDecisionEnd,
  accelDueAt,
  accelGivenUp,
  accelVerdictLabel,
  gradeBaseN,
  gradeFlagN,
  horizonTally,
  type AccelArm,
  type AccelStoredOutcome,
  type AccelTally,
  type Horizon,
} from "./cheap-accel.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const FIGS = "cheap-growth-figs:";
type StoredFigs = { figures: Figures | null };
type Dated = { days: string[]; closes: number[] };
type GrowthBaseDetail = { members?: Array<[string, number]> };

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T } | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value) } : null;
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
async function loadPrefixed<T>(sql: Sql, prefix: string, only: Set<string>): Promise<Map<string, T>> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${`${prefix}%`}`;
  const out = new Map<string, T>();
  for (const r of rows) {
    const s = r.key.slice(prefix.length);
    if (only.has(s)) out.set(s, asJson<T>(r.value));
  }
  return out;
}

// ------------------------------------------------------------------ revenue acceleration record (2026-12-07-cheap-accel-forward)
//
// Its own rows beside the growth record's, never mixed with them:
//   cheap-accel-acc / -accp   one row per counted flag (first per arm per 60 sessions), subject = symbol, slot = D,
//                             quoted = D's close, outcome {h20, h60} filled at 20 and 60 sessions.
//   cheap-accel-base          one row per session, subject = "group": today's lists, counted flags, coverage. Its
//                             members are the growth record's base session for the same day (not copied); it is graded
//                             from those members at both horizons.
// Written only for a day the growth record wrote, in the same window (after D's close, before the next open), from
// the store only. Judgements are kept in kv "cheap-accel-verdicts", one per arm and horizon, made once.

const ACCEL_VERDICTS_KEY = "cheap-accel-verdicts";
const accelArmOf = (kind: string): AccelArm => (kind === ACCEL_KINDS.ACCP ? "ACCP" : "ACC");

type SharesLite = { growth: number | null; now: number | null; nowAsOf: string | null; yearAgoAsOf: string | null; shrankByHalf?: boolean; growthAsRegistered?: number | null };

/** The SEC share-count digests the Under $10 context stores, for the symbols asked. A store that cannot be read gives none. */
export async function sharesFor(sql: Sql, symbols: string[]): Promise<Map<string, SharesLite>> {
  const out = new Map<string, SharesLite>();
  if (!symbols.length) return out;
  try {
    const rows = await sql<{ symbol: string; shares: unknown }>`
      select e.key as symbol, e.value->'shares'->'data' as shares
      from kv, jsonb_each(case when jsonb_typeof(kv.value->'symbols') = 'object' then kv.value->'symbols' else '{}'::jsonb end) as e
      where kv.key = 'cheap-context' and e.key in (select jsonb_array_elements_text(${JSON.stringify(symbols)}::jsonb))`;
    for (const r of rows) {
      const v = r.shares == null ? null : asJson<SharesLite | null>(r.shares);
      if (v && typeof v === "object") out.set(r.symbol, v);
    }
  } catch {
    /* no context stored yet */
  }
  return out;
}

type AccelBaseDetail = {
  day: string;
  lists: Record<AccelArm, string[]>;
  counted: Record<AccelArm, string[]>;
  coverage: { group: number; usable: number; undecided: number; dilutionKnown: number; acc: number; accp: number };
};
type AccelFlagDetail = { day: string; close: number; accel: string; path: number[]; noBurn: boolean; shareGrowth: number | null; latestEnd: string | null };

/** Writes the acceleration record's session for the growth record's newest written day, once, inside its window. */
export async function writeAccelSessionWith(sql: Sql, now: Date, deps: { windowOpen: (day: string, now: Date) => boolean }): Promise<string> {
  const [g] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${GROWTH_BASE_KIND} order by slot desc limit 1`;
  if (!g) return "accel waits for the growth record's first session";
  const day = g.slot;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${ACCEL_BASE_KIND} and slot = ${day}`;
  if (Number(have?.n)) return `accel ${day} already written`;
  if (!deps.windowOpen(day, now)) return `accel ${day} not written: outside the window`;
  const members = asJson<GrowthBaseDetail>(g.detail).members ?? [];
  const symbols = members.map(([s]) => s);
  const figs = await loadPrefixed<StoredFigs>(sql, FIGS, new Set(symbols));
  const shares = await sharesFor(sql, symbols);
  const lists: Record<AccelArm, string[]> = { ACC: [], ACCP: [] };
  const cov = { group: symbols.length, usable: 0, undecided: 0, dilutionKnown: 0, acc: 0, accp: 0 };
  const checks = new Map<string, ReturnType<typeof accelCheck>>();
  for (const s of symbols) {
    const sh = shares.get(s);
    // The registered input: the share change with only the half-or-more fall removed (growthAsRegistered when the digest
    // carries it, so the 2026-12-07 split check on the page does not change this record's input).
    const g0 = sh ? (sh.growthAsRegistered !== undefined ? sh.growthAsRegistered : sh.growth) : null;
    const growth = sh && !sh.shrankByHalf && typeof g0 === "number" && Number.isFinite(g0) ? g0 : null;
    const c = accelCheck(figs.get(s)?.figures ?? null, day, growth);
    checks.set(s, c);
    if (c.usable) cov.usable += 1;
    if (c.undecided) cov.undecided += 1;
    if (c.dilutionKnown) cov.dilutionKnown += 1;
    if (c.inAcc) lists.ACC.push(s);
    if (c.inAccp) lists.ACCP.push(s);
  }
  cov.acc = lists.ACC.length;
  cov.accp = lists.ACCP.length;
  const calendar = await sql<{ slot: string }>`select slot from estimates where kind = ${CHEAP_BASE_KIND} and slot < ${day} order by slot desc limit ${ACCEL_RULE.block - 1}`;
  const from = calendar.length ? calendar[calendar.length - 1].slot : day;
  const prior = await sql<{ detail: unknown }>`select detail from estimates where kind = ${ACCEL_BASE_KIND} and slot < ${day} and slot >= ${from}`;
  const recent: Record<AccelArm, Set<string>> = { ACC: new Set(), ACCP: new Set() };
  for (const row of prior) {
    const d = asJson<AccelBaseDetail>(row.detail);
    for (const arm of ["ACC", "ACCP"] as AccelArm[]) for (const s of d.counted?.[arm] ?? []) recent[arm].add(s);
  }
  const counted = { ACC: lists.ACC.filter((s) => !recent.ACC.has(s)), ACCP: lists.ACCP.filter((s) => !recent.ACCP.has(s)) };
  const closes = new Map(members);
  const due = accelDueAt(day, 20);
  type Row = { kind: string; subject: string; slot: string; due_at: string; quoted: number; detail: unknown };
  const rows: Row[] = [];
  for (const arm of ["ACC", "ACCP"] as AccelArm[]) {
    for (const s of counted[arm]) {
      const c = checks.get(s)!;
      const f = figs.get(s)?.figures ? computeFacts(figs.get(s)!.figures!, day) : null;
      const sh = shares.get(s);
      const d: AccelFlagDetail = { day, close: closes.get(s)!, accel: c.accel.text, path: c.accel.path, noBurn: !!f?.noBurn, shareGrowth: sh && typeof sh.growth === "number" ? sh.growth : null, latestEnd: f?.latestEnd ?? null };
      rows.push({ kind: ACCEL_KINDS[arm], subject: s, slot: day, due_at: due, quoted: d.close, detail: d });
    }
  }
  const detail: AccelBaseDetail = { day, lists, counted, coverage: cov };
  rows.push({ kind: ACCEL_BASE_KIND, subject: "group", slot: day, due_at: due, quoted: symbols.length, detail });
  await sql`
    insert into estimates (kind, subject, slot, due_at, quoted, detail)
    select r.kind, r.subject, r.slot, r.due_at::timestamptz, r.quoted, r.detail
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(kind text, subject text, slot text, due_at text, quoted float8, detail jsonb)
    where not exists (select 1 from estimates e where e.kind = ${ACCEL_BASE_KIND} and e.slot = ${day})
    on conflict (kind, subject, slot) do nothing`;
  return `accel ${day} written: group ${symbols.length}, usable ${cov.usable}, ACC ${counted.ACC.length}/${lists.ACC.length}, ACC+ ${counted.ACCP.length}/${lists.ACCP.length}`;
}

type AccelVerdicts = Partial<Record<`${AccelArm}:${Horizon}`, Judgement & { judgedAt: string }>>;
const hk = (h: Horizon) => (h === 20 ? "h20" : "h60") as "h20" | "h60";

/** Grades the acceleration record's rows at 20 and then 60 sessions, then judges what is due. Same price reader and refusal records as the growth record. */
export type GradeDeps = {
  /** True while the price host's refusal record stops reads. */
  paused: () => Promise<boolean>;
  /** Daily closes with dates for the symbols, from the growth record's own reader. */
  series: (symbols: string[]) => Promise<Map<string, Dated>>;
  /** Records a refusal the reader threw and answers true; false for any other error. */
  refused: (error: unknown) => Promise<boolean>;
};

export async function gradeCheapAccelWith(sql: Sql, now: Date, deps: GradeDeps): Promise<string> {
  if (await deps.paused()) return "accel grading paused after a refusal";
  const due = await sql<{ id: number; kind: string; subject: string; slot: string; outcome: unknown }>`
    select id, kind, subject, slot, outcome from estimates
    where kind in (${ACCEL_KINDS.ACC}, ${ACCEL_KINDS.ACCP}, ${ACCEL_BASE_KIND}) and graded_at is null and due_at < ${now.toISOString()}::timestamptz
    order by slot limit 400`;
  let graded = 0;
  if (due.length) {
    const symbols = new Set<string>();
    const bases: Array<{ id: number; slot: string; outcome: AccelStoredOutcome; members: Array<[string, number]> }> = [];
    for (const row of due) {
      if (row.kind === ACCEL_BASE_KIND) {
        if (bases.length >= 2) continue;
        const [g] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${GROWTH_BASE_KIND} and slot = ${row.slot}`;
        const members = g ? (asJson<GrowthBaseDetail>(g.detail).members ?? []) : [];
        bases.push({ id: row.id, slot: row.slot, outcome: row.outcome == null ? {} : asJson<AccelStoredOutcome>(row.outcome), members });
        for (const [s] of members) symbols.add(s);
      } else symbols.add(row.subject);
    }
    let series: Map<string, Dated>;
    try {
      series = await deps.series([...symbols]);
    } catch (error) {
      if (await deps.refused(error)) return `accel grading stopped: ${error instanceof Error ? error.message : "refused"}`;
      throw error;
    }
    const save = async (id: number, slot: string, out: AccelStoredOutcome, hit: boolean | null) => {
      const done = !!out.h60;
      const next = done ? null : accelDueAt(slot, 60);
      if (done) await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(out)}::jsonb where id = ${id} and graded_at is null`;
      else await sql`update estimates set due_at = ${next}::timestamptz, outcome = ${JSON.stringify(out)}::jsonb where id = ${id} and graded_at is null`;
      graded += 1;
    };
    for (const row of due) {
      if (row.kind === ACCEL_BASE_KIND) continue;
      const out: AccelStoredOutcome = row.outcome == null ? {} : asJson<AccelStoredOutcome>(row.outcome);
      const s = series.get(row.subject);
      const before = JSON.stringify(out);
      for (const h of ACCEL_RULE.horizons) if (!out[hk(h)]) {
        const o = gradeFlagN(row.slot, s, h);
        if (o) out[hk(h)] = o;
      }
      if (accelGivenUp(row.slot, now)) for (const h of ACCEL_RULE.horizons) out[hk(h)] ??= { noPrice: true };
      if (JSON.stringify(out) !== before) {
        const h60 = out.h60 && "ret" in out.h60 ? out.h60.jump : null;
        await save(row.id, row.slot, out, h60);
      }
    }
    for (const b of bases) {
      const out = b.outcome;
      const before = JSON.stringify(out);
      for (const h of ACCEL_RULE.horizons) if (!out[hk(h)]) {
        const agg = b.members.length ? gradeBaseN(b.slot, b.members, series, h) : null;
        if (agg) (out as Record<string, unknown>)[hk(h)] = agg;
      }
      if (accelGivenUp(b.slot, now)) for (const h of ACCEL_RULE.horizons) out[hk(h)] ??= { noPrice: true };
      if (JSON.stringify(out) !== before) await save(b.id, b.slot, out, null);
    }
  }
  const judged = await judgeAccelDue(sql, now);
  return `accel graded ${graded}${judged ? `; ${judged}` : ""}`;
}

type BaseOut = { h20?: GrowthBaseAggregate | { noPrice: true }; h60?: GrowthBaseAggregate | { noPrice: true } };
const aggOf = (o: unknown): GrowthBaseAggregate | null => (o && typeof o === "object" && Array.isArray((o as GrowthBaseAggregate).o) ? (o as GrowthBaseAggregate) : null);

async function judgeAccelDue(sql: Sql, now: Date): Promise<string> {
  const verdicts = (await readKv<AccelVerdicts>(sql, ACCEL_VERDICTS_KEY))?.value ?? {};
  const todo: Array<[AccelArm, Horizon]> = [];
  for (const arm of ["ACC", "ACCP"] as AccelArm[]) for (const h of ACCEL_RULE.horizons) if (!verdicts[`${arm}:${h}`]) todo.push([arm, h]);
  if (!todo.length) return "";
  const today = now.toISOString().slice(0, 10);
  const flags = await sql<{ kind: string; subject: string; slot: string; outcome: unknown }>`select kind, subject, slot, outcome from estimates where kind in (${ACCEL_KINDS.ACC}, ${ACCEL_KINDS.ACCP})`;
  const baseRows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${ACCEL_BASE_KIND} order by slot`;
  const baseDays = baseRows.map((b) => b.slot);
  const notes: string[] = [];
  let changed = false;
  for (const [arm, h] of todo) {
    const mine = flags.filter((f) => accelArmOf(f.kind) === arm).map((f) => ({ f, o: f.outcome == null ? null : asJson<AccelStoredOutcome>(f.outcome)?.[hk(h)] ?? null }));
    const obs: Obs[] = mine.filter(({ o }) => o && "ret" in o).map(({ f, o }) => ({ symbol: f.subject, day: f.slot, jump: !!(o as { jump: boolean }).jump, drop: !!(o as { drop: boolean }).drop, ret: (o as { ret: number }).ret }));
    const end = accelDecisionEnd(obs.map((o) => o.day), baseDays, today, h);
    if (!end) continue;
    const pending = mine.some(({ f, o }) => f.slot <= end && !o) || baseRows.some((b) => b.slot <= end && !(b.outcome != null && asJson<BaseOut>(b.outcome)[hk(h)]));
    if (pending) {
      notes.push(`${arm} ${h} due, waiting for grading to ${end}`);
      continue;
    }
    const base = baseRows.filter((b) => b.slot <= end).map((b) => ({ day: b.slot, agg: aggOf(b.outcome == null ? null : asJson<BaseOut>(b.outcome)[hk(h)]) }));
    const seed = ACCEL_RULE.seed + (arm === "ACC" ? 1 : 2) + (h === 20 ? 10 : 0);
    const j = judgeArm(obs, base, end, seed);
    verdicts[`${arm}:${h}`] = { ...j, judgedAt: now.toISOString() };
    changed = true;
    notes.push(`${arm} ${h} judged ${j.verdict}`);
  }
  if (changed) await writeKv(sql, ACCEL_VERDICTS_KEY, verdicts);
  return notes.join(", ");
}

export type AccelBoard = { registerId: string; day: string | null; coverage: AccelBaseDetail["coverage"] | null; today: Record<AccelArm, string[]>; tallies: AccelTally[] };

/** The acceleration record's standing for the page: numbers from the store only. */
export async function loadAccelBoard(sql: Sql): Promise<AccelBoard> {
  const flags = await sql<{ kind: string; subject: string; slot: string; outcome: unknown }>`select kind, subject, slot, outcome from estimates where kind in (${ACCEL_KINDS.ACC}, ${ACCEL_KINDS.ACCP})`;
  // Only the totals of the base are needed here; the per-member lists stay in the database.
  const baseRows = await sql<{ slot: string; h20: unknown; h60: unknown }>`select slot, (outcome->'h20') - 'o' - 'rets' as h20, (outcome->'h60') - 'o' - 'rets' as h60 from estimates where kind = ${ACCEL_BASE_KIND} order by slot`;
  const [latest] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${ACCEL_BASE_KIND} order by slot desc limit 1`;
  const verdicts = (await readKv<AccelVerdicts>(sql, ACCEL_VERDICTS_KEY))?.value ?? {};
  const d = latest ? asJson<AccelBaseDetail>(latest.detail) : null;
  const baseAgg = (v: unknown) => (v && typeof v === "object" && typeof (v as GrowthBaseAggregate).n === "number" ? ({ ...(v as GrowthBaseAggregate), o: [], rets: [] } as GrowthBaseAggregate) : null);
  const tallies: AccelTally[] = ACCEL_ARMS.map((a) => {
    const mine = flags.filter((f) => accelArmOf(f.kind) === a.id).map((f) => ({ ...f, outcome: f.outcome == null ? null : asJson<AccelStoredOutcome>(f.outcome) }));
    const horizons = ACCEL_RULE.horizons.map((h) => horizonTally(h, mine, baseRows.map((b) => ({ agg: baseAgg(h === 20 ? b.h20 : b.h60) })), verdicts[`${a.id}:${h}`] ?? null));
    return { id: a.id, label: a.label, written: mine.length, stocks: new Set(mine.map((m) => m.subject)).size, sessions: baseRows.length, horizons, verdictLabel: accelVerdictLabel(horizons) };
  });
  return { registerId: ACCEL_RULE.registerId, day: latest?.slot ?? null, coverage: d?.coverage ?? null, today: d?.lists ?? { ACC: [], ACCP: [] }, tallies };
}
