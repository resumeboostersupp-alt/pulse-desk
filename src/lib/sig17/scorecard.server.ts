// sig17 (signals, round 17 of 50, 2026-12-27; register 2026-12-27-sig17-weekly-scorecard-read): the weekly progress
// scorecard's store reads. Read only: nothing is written, no outside host is asked.
//   crowd   kind 'crowd', the first made row per subject (bp2's scoreboard rule), summed per group and due UTC day in
//           the database: rows graded yes or no with ours a number and 0 < quoted < 1, the squared misses of ours (held to
//           [0, 1]) and of the price, rows closed with no yes or no, rows waiting. Only subject, made_at, due_at, quoted,
//           hit, whether graded_at is set, and detail's group and ours are read: never a forward challenger's field,
//           never the learning rule's tables, never another kind.
//   btc15   kind 'btc15' per due UTC day: counts only (graded with an outcome, with a stored exchange quote, closed
//           with no outcome, waiting). Whether hit is null is read, never its value.
//   register research/register.json and the test ledger's verdicts; the collector's kv verdict changes for dates.
// Routes: GET /api/jobs?mode=sig17-scorecard (cron secret, database window only). The Track record tab reads the same
// object through scorecard.functions.ts, kept one hour in memory.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { BTC_GATE_ID, REGISTER_ID, SHOWN_ID, registerView, seenJudged, shownCalls, weeklyBtc, weeklyGroups, type BtcDay, type DayAgg, type RegisterLite, type VerdictLite } from "./scorecard.ts";
import { JUDGED_DATES } from "./judged-dates.ts";

export const CROWD_DAYS_SQL = `
  with f as (
    select distinct on (subject) subject, due_at, quoted, hit, graded_at is not null as graded, detail->>'group' as grp,
      case when jsonb_typeof(detail->'ours') = 'number' then least(1, greatest(0, (detail->>'ours')::float8)) end as ours
    from estimates where kind = 'crowd'
    order by subject, made_at
  ), s as (
    select coalesce(grp, 'unknown') as grp, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as day, quoted, hit, graded, ours,
      (case when hit then 1 else 0 end)::float8 as y
    from f where ours is not null and quoted > 0 and quoted < 1
  )
  select grp as "group", day,
    count(*) filter (where hit is not null)::int as n,
    coalesce(sum(power(ours - y, 2)) filter (where hit is not null), 0)::float8 as "sqOurs",
    coalesce(sum(power(quoted - y, 2)) filter (where hit is not null), 0)::float8 as "sqPrice",
    count(*) filter (where graded and hit is null)::int as voided,
    count(*) filter (where not graded)::int as waiting
  from s group by 1, 2 order by 1, 2`;

export const BTC_DAYS_SQL = `
  select to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as day,
    count(*) filter (where graded_at is not null and hit is not null)::int as graded,
    count(*) filter (where graded_at is not null and hit is not null and jsonb_typeof(detail->'kx') = 'object')::int as quoted,
    count(*) filter (where graded_at is not null and hit is null)::int as voided,
    count(*) filter (where graded_at is null)::int as waiting
  from estimates where kind = 'btc15' group by 1 order by 1`;

type Flip = { id: string; from: string | null; to: string; at: string };
const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

export type ScorecardDeps = {
  /** The register's entries (default: research/register.json through the bundler). */
  register?: () => Promise<RegisterLite[]>;
  /** The verdict of one entry (default: test-ledger.ts verdictFor). */
  verdictOf?: (id: string, entries: RegisterLite[]) => Promise<VerdictLite>;
};

async function defaultRegister(): Promise<RegisterLite[]> {
  const raw = (await import("../../../research/register.json?raw")).default as string;
  return (JSON.parse(raw) as { entries: RegisterLite[] }).entries.filter((e) => typeof e?.id === "string");
}

async function defaultVerdictOf(id: string, entries: RegisterLite[]): Promise<VerdictLite> {
  const { verdictFor, verdictState } = await import("../test-ledger.ts");
  const v = await verdictFor(id, entries);
  return { verdict: v.verdict, state: verdictState(v.verdict), name: v.name, said: v.said ?? null, file: v.file };
}

/** The whole scorecard: crowd groups by week, btc15 counts by week, and the register as judged or waiting. */
export async function weeklyScorecard(sql: Sql, now: number = Date.now(), deps: ScorecardDeps = {}) {
  const t0 = Date.now();
  const notes: string[] = [];
  const crowd = (await sql.query<DayAgg>(CROWD_DAYS_SQL, [])).map((r) => ({ ...r, n: Number(r.n), sqOurs: Number(r.sqOurs), sqPrice: Number(r.sqPrice), voided: Number(r.voided), waiting: Number(r.waiting) }));
  const btc = await sql.query<BtcDay>(BTC_DAYS_SQL, []).then((rs) => rs.map((r) => ({ day: r.day, graded: Number(r.graded), quoted: Number(r.quoted), voided: Number(r.voided), waiting: Number(r.waiting) }))).catch(() => {
    notes.push("The Bitcoin 15-minute rows could not be read.");
    return [] as BtcDay[];
  });
  const flips = await sql.query<{ value: unknown }>(`select value from kv where key = 'verdict-flips'`, []).then((rs) => {
    const v = asJson(rs[0]?.value);
    return (Array.isArray(v) ? v : []) as Flip[];
  }).catch(() => {
    notes.push("The collector's verdict changes could not be read, so dates come from the results files and the register.");
    return [] as Flip[];
  });
  const tRead = Date.now() - t0;
  const entries = await (deps.register ?? defaultRegister)();
  const verdictOf = deps.verdictOf ?? defaultVerdictOf;
  const verdicts = new Map<string, VerdictLite>();
  for (const e of entries) {
    try {
      verdicts.set(e.id, await verdictOf(e.id, entries));
    } catch {
      notes.push(`${e.id}: its verdict could not be read.`);
    }
  }
  const register = registerView(entries, verdicts, { file: JUDGED_DATES, seen: seenJudged(flips, new Map([...verdicts].map(([id, v]) => [id, v.verdict]))) }, now);
  const groups = weeklyGroups(crowd, now);
  return {
    ok: true as const,
    registerId: REGISTER_ID,
    readAt: new Date(now).toISOString(),
    ms: { read: tRead, total: Date.now() - t0 },
    rule: "First made crowd row per subject, graded yes or no, 0 < price < 1, ours held to [0, 1] (bp2's scoreboard); week = ISO week (Monday start) of the due UTC day; gap = Brier of ours minus Brier of the price (above 0: the price was closer); t clustered by due UTC day; a week reads only on 30 rows over two due days with |t| of 2 or more. Rows closed with no yes or no are counted and never scored.",
    // audit29: `reads` is the registered reading; `shown` is the page's stricter word.
    shownRule: `${SHOWN_ID}: the page names a side only on 30 rows over 5 due days with |t| past Student's two-sided 5% point for that many days (2.776 on 5, 2.571 on 6, 2.447 on 7).`,
    shownCalls: shownCalls(groups),
    groups,
    btc15: weeklyBtc(btc, verdicts.get(BTC_GATE_ID)?.state ?? null),
    register,
    notes,
  };
}

export type WeeklyScorecard = Awaited<ReturnType<typeof weeklyScorecard>>;

const CACHE_MS = 3600_000;
let cached: { at: number; value: WeeklyScorecard } | null = null;

/** The page's copy: one read an hour per server; a read with notes is not kept. */
export async function weeklyScorecardCached(sql: Sql, now: number = Date.now()): Promise<WeeklyScorecard> {
  if (cached && now >= cached.at && now - cached.at < CACHE_MS) return cached.value;
  const value = await weeklyScorecard(sql, now);
  if (!value.notes.length) cached = { at: now, value };
  return value;
}

/** For tests. */
export function clearScorecardCache() {
  cached = null;
}
