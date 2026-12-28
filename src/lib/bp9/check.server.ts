// bp9: the round's read-only check (GET /api/jobs?mode=bp9-check, cron secret, database window). Store only: nothing is
// written, no outside host is asked and no settlement is ever selected: counts, prices and our own stored chances only.
// algo7 (2026-12-28): this check used to join settlements from a checkpoint's date on, again at every call and even under
// the look's row target. A due look is now read once, and kept, by mode=algo7-looks (algo7/looks.server.ts).
//   nbm       the blend bulletin's switch and whether its own rule says it is due now (item 1);
//   lateNews  the late-news cell's units and price moves, and the date of a due checkpoint (item 3);
//   across    which of our stored chances moved between the day's last crowd row and the inactives write (item 2);
//   practice  the practice status rows kept, by week and word (item 4).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { bp5NbmDue } from "../bp5/nbm-read.server.ts";
import { designOf } from "../bp7/sequential.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";
import { BP9_LATE_NEWS_ENTRY } from "../test-ledger.ts";
import { lateCounts, type LatePair } from "./late-news.ts";
import { bp9Params } from "./params.ts";

const P = bp9Params.lateNews;
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const r4 = (x: unknown) => (num(x) == null ? null : Math.round(num(x)! * 1e4) / 1e4);

/** The checkpoint whose date has come and whose look is not recorded yet, or null. */
export function checkpointDue(now: number, read: number = (SEQUENTIAL_LOOKS[P.registerId] ?? []).length): { date: string; rows?: number } | null {
  const next = designOf(BP9_LATE_NEWS_ENTRY).checkpoints[read];
  return next && new Date(now).toISOString().slice(0, 10) >= next.date ? next : null;
}

/** Each inactives row with the same contract's first crowd row. The settlement is selected only when `settled`. */
export async function latePairs(sql: Sql, settled: boolean): Promise<LatePair[]> {
  const rows = await sql.query<Record<string, unknown>>(
    `select n.subject as ticker, n.due_at as due, c.made_at as first_at, n.made_at as late_at,
       c.detail->>'ours' as ours_f, c.quoted as price_f, n.detail->>'ours' as ours_l, n.quoted as price_l${settled ? ", c.hit as hit" : ""}
     from estimates n
     join lateral (select * from estimates c where c.kind = 'crowd' and c.subject = n.subject order by c.made_at limit 1) c on true
     where n.kind = $1 and n.slot = $2`, [P.kind, P.slot]);
  const iso = (x: unknown) => new Date(x as string).toISOString();
  return rows.map((r) => ({
    ticker: String(r.ticker), due: iso(r.due), firstAt: iso(r.first_at), lateAt: iso(r.late_at),
    oursF: num(r.ours_f), priceF: num(r.price_f), oursL: num(r.ours_l), priceL: num(r.price_l),
    y: settled && typeof r.hit === "boolean" ? (r.hit ? 1 : 0) : null,
  }));
}

const VERSIONS = ["ours", "oursInj2", "oursRole", "oursRoleQ", "oursBook"] as const;

export async function bp9Check(sql: Sql, now: number = Date.now()) {
  const kv = await sql<{ key: string; value: unknown; at: string | null }>`select key, value, at::text as at from kv where key like 'bp5-nbm%'`;
  const due = checkpointDue(now);
  const pairs = await latePairs(sql, false);
  const cols = VERSIONS.map((v) => `count(*) filter (where n.detail->>'${v}' is not null and c.detail->>'${v}' is not null)::int as "${v}_n",
    count(*) filter (where abs((n.detail->>'${v}')::float8 - (c.detail->>'${v}')::float8) >= 0.005)::int as "${v}_moved",
    max(abs((n.detail->>'${v}')::float8 - (c.detail->>'${v}')::float8)) as "${v}_max"`).join(", ");
  const [a] = await sql.query<Record<string, unknown>>(
    `select ${cols} from estimates n join lateral (select detail from estimates c where c.kind = 'crowd' and c.subject = n.subject
       and c.made_at < n.made_at order by c.made_at desc limit 1) c on true where n.kind = $1 and n.slot = $2`, [P.kind, P.slot]);
  const practice = await sql<{ season: number; week: number; practice: string; status: string; rows: number; players: number; newest: string }>`
    select season, week, practice, status, count(*)::int as rows, count(distinct player_key)::int as players, max(last_read_at)::text as newest
    from nfl_practice_status group by 1, 2, 3, 4 order by 1, 2, 3, 4`.catch(() => null);
  return {
    ok: true,
    nbm: { dueNow: await bp5NbmDue(sql, now), stored: kv.map((k) => ({ key: k.key, at: k.at })) },
    lateNews: { registerId: P.registerId, ...lateCounts(pairs), checkpointDue: due?.date ?? null, cell: null },
    across: Object.fromEntries(VERSIONS.map((v) => [v, { rows: num(a?.[`${v}_n`]) ?? 0, moved: num(a?.[`${v}_moved`]) ?? 0, max: r4(a?.[`${v}_max`]) }])),
    practice: practice ?? "table not there yet (migration 0359)",
    note: `Counts, stored prices and our own chances only; no settlement is read here.${due ? " A registered checkpoint is due: read it once with mode=algo7-looks." : ""}`,
  };
}
