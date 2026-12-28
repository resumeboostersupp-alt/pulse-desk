// src4 (register 2026-12-25-src4-sleeper-props-pre-kickoff-forward, version sleeper-props-v1): the store side of the
// pre-kickoff Sleeper snapshot on the Props lines. Called at the end of src1's warm job (src1.server.ts warmSrc1, the
// job that reads Sleeper's lists every 2 hours), so a game's lines are written in the turn after a fresh read. Reads
// only the store (kv page:props, src1's kept Sleeper lists and players file); no outside host. Graded store-only from
// the same contract's graded crowd row. Never throws. Not advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { LateBoardGame } from "../models3/props-late.ts";
import type { SleeperPlayer, SleeperTrend } from "../src1/parse.ts";
import { src4Params } from "./params.ts";
import { judgedNow, readCell, sleeperPropsPlan, verdictOf, type CellRead, type SleeperPair } from "./sleeper-props.ts";

const P = src4Params.sleeperProps;
export const SLEEPER_PROPS_KIND = P.kind;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function kv<T>(sql: Sql, key: string): Promise<{ value: T | null }> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return { value: row ? asJson<T>(row.value) : null };
}

type Kept<R> = { readAt?: string | null; data?: { rows?: R[] } | null };
/** src1's kept copies (feed-cache's stored shape: the reader's rows under data.rows, readAt the read's time). */
export type SleeperKept = { add: SleeperTrend[]; drop: SleeperTrend[]; readAt: number | null; players: SleeperPlayer[] };

/** The kept Sleeper lists and players file, from the store only (src1.server.ts loads them with storeOnly). */
async function keptSleeper(sql: Sql): Promise<SleeperKept> {
  const m = await import("../src1.server.ts");
  const [t, p] = await Promise.all([m.loadSleeperTrending({ sql, storeOnly: true }), m.loadSleeperPlayers({ sql, storeOnly: true })]);
  const rows = ((t.data as Kept<SleeperTrend & { kind: "add" | "drop" }>["data"])?.rows ?? []) as Array<SleeperTrend & { kind?: string }>;
  return {
    add: rows.filter((r) => r.kind === "add"),
    drop: rows.filter((r) => r.kind === "drop"),
    readAt: t.readAt ? Date.parse(t.readAt) : null,
    players: ((p.data as Kept<SleeperPlayer>["data"])?.rows ?? []) as SleeperPlayer[],
  };
}

export type SleeperPropsDeps = { now?: number; sleeper?: () => Promise<SleeperKept> };

/** One turn: the rows of the games 1 to 4 hours from kickoff, written once each (on conflict nothing). A short note. */
export async function writeSleeperProps(sql: Sql, deps: SleeperPropsDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  try {
    const board = (await kv<{ at?: number; data?: { games?: LateBoardGame[] } }>(sql, "page:props")).value;
    const s = deps.sleeper ? await deps.sleeper() : await keptSleeper(sql);
    const plan = sleeperPropsPlan(board?.data?.games ?? [], typeof board?.at === "number" ? board.at : null, { add: s.add, drop: s.drop, readAt: s.readAt }, s.players, now);
    if (!plan.rows.length) return `sleeper props: ${plan.why}`;
    let wrote = 0;
    for (const r of plan.rows) {
      const got = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${SLEEPER_PROPS_KIND}, ${r.ticker}, ${r.slot}, ${r.due}::timestamptz, ${r.ours}::float8, ${JSON.stringify(r.detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      wrote += got.length;
    }
    const listed = plan.rows.filter((r) => r.detail.list != null).length;
    const skipped = Object.entries(plan.skipped).map(([w, n]) => `${n} ${w}`).join(", ");
    return `sleeper props: wrote ${wrote} of ${plan.rows.length} (${listed} on a list)${skipped ? `; skipped ${skipped}` : ""}`;
  } catch (e) {
    return `sleeper props failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
  }
}

/** Store only: each due row takes its ticker's graded crowd row's hit (the exchange's settlement), void when void. */
export async function gradeSleeperProps(sql: Sql, now: number = Date.now()): Promise<string> {
  try {
    const got = await sql.query(
      `update estimates l set graded_at = $1::timestamptz, hit = c.hit, outcome = jsonb_build_object('from', 'crowd', 'crowdId', c.id, 'result', c.outcome->'result')
       from (select distinct on (subject) id, subject, hit, outcome from estimates
             where kind = 'crowd' and graded_at is not null and subject in (select subject from estimates where kind = $2 and graded_at is null and due_at < $1::timestamptz)
             order by subject, graded_at desc) c
       where l.kind = $2 and l.graded_at is null and l.due_at < $1::timestamptz and c.subject = l.subject returning l.id`,
      [new Date(now).toISOString(), SLEEPER_PROPS_KIND],
    );
    return got.length ? `; sleeper props graded ${got.length}` : "";
  } catch (e) {
    return `; sleeper props grade failed: ${e instanceof Error ? e.message.slice(0, 100) : "unknown"}`;
  }
}

/**
 * The registered test's read (dry route, read only): each graded row paired with the LAST crowd row of the same
 * contract made at or before the write (the price as it stood when the lists were laid on), then the three cells.
 * Rows with no such crowd row, or a void, are left out and counted.
 */
export async function readSleeperProps(sql: Sql, now: number = Date.now()) {
  const counts = (await sql.query(
    `select count(*)::int as written, count(*) filter (where graded_at is not null)::int as graded, count(*) filter (where detail->>'list' = 'drop')::int as drop, count(*) filter (where detail->>'list' = 'add')::int as add, min(slot) as first_day, max(slot) as last_day from estimates where kind = $1`,
    [SLEEPER_PROPS_KIND],
  )) as Array<Record<string, unknown>>;
  const rows = (await sql.query(
    `select l.detail->>'list' as list, l.hit, l.quoted as ours, l.detail->>'game' as game, l.slot as day,
            (select c.quoted from estimates c where c.kind = 'crowd' and c.subject = l.subject and c.made_at <= l.made_at and c.quoted is not null order by c.made_at desc limit 1) as price
       from estimates l where l.kind = $1 and l.graded_at is not null`,
    [SLEEPER_PROPS_KIND],
  )) as Array<{ list: string | null; hit: boolean | null; ours: number | null; game: string | null; day: string; price: number | null }>;
  const left = { void: 0, noPrice: 0 };
  const pairs: SleeperPair[] = [];
  for (const r of rows) {
    if (r.hit == null) { left.void += 1; continue; }
    if (r.price == null || r.ours == null) { left.noPrice += 1; continue; }
    pairs.push({ list: r.list === "drop" ? "drop" : r.list === "add" ? "add" : null, y: r.hit ? 1 : 0, price: Number(r.price), ours: Number(r.ours), game: r.game ?? "?", day: r.day });
  }
  const drop = readCell(pairs.filter((p) => p.list === "drop"));
  const add = readCell(pairs.filter((p) => p.list === "add"));
  const rest = readCell(pairs.filter((p) => p.list == null));
  const judged = judgedNow(drop, now);
  // algo11: before the judging point the counts only. This is a forward test; its figures were printed here at any time.
  const shown = (c: CellRead) => (judged ? c : { n: c.n, games: c.games, days: c.days });
  return { registerId: P.registerId, version: P.version, counts: counts[0] ?? {}, leftOut: left, cells: { drop: shown(drop), add: shown(add), rest: shown(rest) }, judged, verdict: verdictOf(drop, judged) };
}
