// outside3: the outside views' live record and the disagreement test, from the site's own forward record
// (bet_ladder_marks, 2026-12-22-outside1-ladder-forward) and bet_results. Reads only; asks no outside host.
//   liveRecord        the live record per rung and family (record.ts liveCells), each event at its first mark per rung
//   liveRecordCached  the same, kept ten minutes per server (the bets boards and "Do we have an edge?" read it)
//   readRecord        read only, for /api/jobs?outside3=record: the live record, the disagreement test's units so far
//                     and, from its judge date, its registered grade (printed, never stored here)
import type { Sql } from "../db.ts";
import { FAMILIES, type Family } from "../outside1/ladder.ts";
import type { FamilyInputs } from "./family.ts";
import { RECORD_DATES, RECORD_IDS, disagreementUnits, gradeDisagreement, liveCells, liveLine, type DisagreeRow, type LiveRecord, type RecordRow, type RungKey } from "./record.ts";

const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

/** Each event's first mark per rung (version 1), with its result where settled. */
export const FIRSTS_SQL = `select x.rung, x.venue, x.event_id, x.day::text as day, x.family, x.price, x.chance, r.yes
  from (
    (select distinct on (venue, event_id) 'a'::text as rung, venue, event_id, day, family, price, view_chance as chance, outcome_id from bet_ladder_marks where version = $1 and view_chance is not null order by venue, event_id, day)
    union all
    (select distinct on (venue, event_id) 'c'::text as rung, venue, event_id, day, family, price, base_chance as chance, outcome_id from bet_ladder_marks where version = $1 and base_chance is not null order by venue, event_id, day)
    union all
    (select distinct on (venue, event_id) 'd'::text as rung, venue, event_id, day, family, price, even_chance as chance, outcome_id from bet_ladder_marks where version = $1 and even_chance is not null order by venue, event_id, day)
  ) x left join bet_results r on r.venue = x.venue and r.id = x.outcome_id`;
export const TOTALS_SQL = `select count(*) filter (where version = $1)::int as rows, min(day) filter (where version = $1)::text as first, max(day) filter (where version = $1)::text as last,
    count(*) filter (where version <> $1)::int as later_rows, count(distinct (venue, event_id)) filter (where version <> $1)::int as later_events
  from bet_ladder_marks`;

export async function liveRecord(sql: Pick<Sql, "query">, now = Date.now()): Promise<LiveRecord> {
  const [raw, totals] = await Promise.all([sql.query(FIRSTS_SQL, [1]) as Promise<Array<Record<string, unknown>>>, sql.query(TOTALS_SQL, [1]) as Promise<Array<Record<string, unknown>>>]);
  const rows: RecordRow[] = raw.map((r) => {
    const chance = num(r.chance);
    return { venue: String(r.venue), event_id: String(r.event_id), day: String(r.day).slice(0, 10), version: 1, family: String(r.family ?? "other"), price: num(r.price), view_chance: r.rung === "a" ? chance : null, base_chance: r.rung === "c" ? chance : null, even_chance: r.rung === "d" ? chance : null, yes: typeof r.yes === "boolean" ? r.yes : null };
  });
  const t = totals[0] ?? {};
  return liveCells(rows, now, 1, { rows: Number(t.rows ?? 0), first: t.first == null ? null : String(t.first), last: t.last == null ? null : String(t.last), later: { rows: Number(t.later_rows ?? 0), events: Number(t.later_events ?? 0) } });
}

const KEEP_MS = 10 * 60_000;
const kept = new WeakMap<object, { at: number; p: Promise<LiveRecord | null> }>();

/** The live record, kept ten minutes per server; null when it cannot be read (the cards then show no live line). */
export function liveRecordCached(sql: Pick<Sql, "query">, now = Date.now()): Promise<LiveRecord | null> {
  const k = kept.get(sql as object);
  if (k && now - k.at < KEEP_MS) return k.p;
  const p = liveRecord(sql, now).catch(() => null);
  kept.set(sql as object, { at: now, p });
  return p;
}

/** The live line of each rung in each family, for the bets boards' rung folds. */
export function liveLines(rec: LiveRecord | null): Record<Family, Record<RungKey, string>> | null {
  if (!rec) return null;
  const out = {} as Record<Family, Record<RungKey, string>>;
  for (const f of FAMILIES) out[f] = { a: liveLine(rec.cells.find((c) => c.rung === "a" && c.family === f), "a", f), c: liveLine(rec.cells.find((c) => c.rung === "c" && c.family === f), "c", f), d: liveLine(rec.cells.find((c) => c.rung === "d" && c.family === f), "d", f) };
  return out;
}

export const DISAGREE_SQL = `select m.venue, m.event_id, m.day::text as day, m.outcome_id, m.price, m.view_chance, m.base_chance, m.base_n
  from bet_ladder_marks m
  where exists (select 1 from bet_ladder_marks b where b.venue = m.venue and b.event_id = m.event_id and b.view_chance is not null and b.base_chance is not null)`;

/** Every other p value of the register as it stands today, from its entries and the stored results. algo12: the ladder's forward judge counts against the same family. */
export async function registerOthers(): Promise<number[]> {
  // The whole-register family as the entry names it (family.ts), from the register and the stored results.
  const [{ m6RegisterFdr }, { ladderHistory }, { classHistory }, { edgeCheck }, { familyOthers }, reg] = await Promise.all([
    import("../m6-register-fdr-results.ts"),
    import("../outside1/ladder-results.ts"),
    import("../outside2/class-results.ts"),
    import("./edge-results.ts"),
    import("./family.ts"),
    import("../../../research/register.json?raw").then((m) => (JSON.parse(m.default as string) as { entries: Array<{ family?: unknown }> }).entries),
  ]);
  return familyOthers({ entries: reg, m6: m6RegisterFdr, outside1: ladderHistory.cells as unknown as FamilyInputs["outside1"], outside2: classHistory as unknown as FamilyInputs["outside2"], scored: (edgeCheck.cells as unknown as ReadonlyArray<{ p: number | null }>).map((c) => c.p) });
}

/** Read only: the live record, the disagreement test's units so far, and from its judge date the registered grade. */
export async function readRecord(sql: Sql, now = Date.now()): Promise<Record<string, unknown>> {
  const today = new Date(now).toISOString().slice(0, 10);
  const [live, raw] = await Promise.all([liveRecord(sql, now), sql.query(DISAGREE_SQL) as Promise<Array<Record<string, unknown>>>]);
  const rows: DisagreeRow[] = raw.map((r) => ({ venue: String(r.venue), event_id: String(r.event_id), day: String(r.day).slice(0, 10), outcome_id: String(r.outcome_id), price: num(r.price), view_chance: num(r.view_chance), base_chance: num(r.base_chance), base_n: num(r.base_n) }));
  const units = disagreementUnits(rows);
  const dis = units.filter((u) => u.disagree);
  const disagreement = { registerId: RECORD_IDS.disagreement, rows: rows.length, units: units.length, disagreeing: dis.length, events: new Set(units.map((u) => u.event)).size, disagreeingEvents: new Set(dis.map((u) => u.event)).size };
  const base = { ok: true, registerIds: [RECORD_IDS.live, RECORD_IDS.disagreement], judgeOn: RECORD_DATES.judgeOn, live, disagreement };
  if (today < RECORD_DATES.judgeOn) return { ...base, grade: null, note: `the disagreement test is not judged before ${RECORD_DATES.judgeOn}` };
  const others = await registerOthers();
  return { ...base, grade: gradeDisagreement(units, others), note: "printed only: the integrator stores it once, in a results file" };
}
