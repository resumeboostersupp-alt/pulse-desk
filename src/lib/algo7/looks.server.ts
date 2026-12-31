// algo7: the one read of a January 2027 look (GET /api/jobs?mode=algo7-looks, cron secret, database window). Before a
// checkpoint's date, or while its row target is short, only counts are read: whether a contract is graded, never how. At
// a due checkpoint the registered cell is computed once and that first reading is kept in kv; every later call returns
// the kept one, so nobody can read on until a figure looks right. &dry=1 computes counts only and writes nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { latePairs } from "../bp9/check.server.ts";
import { lateCell, unitWhy } from "../bp9/late-news.ts";
import { designOf, judgeSequential, type Look } from "../bp7/sequential.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";
import { BP8_ROLE_Q_ENTRY, BP9_LATE_NEWS_ENTRY } from "../test-ledger.ts";
import { gateOf, roleQCell, type Cell, type Gate, type RoleUnit } from "./looks.ts";
import { januaryLooks as J } from "./params.ts";
import { ENDED_WHY, stopOf } from "../algo21/stops.ts";

type Kept = { registerId: string; checkpoint: number; date: string; readAt: string; cell: Cell; /** algo8: splits printed beside the look, no verdict. */ also?: unknown };
export type Counts = { units: number; graded: number; dueDays: number; note?: string };
const iso = (x: unknown) => new Date(x as string).toISOString();

/** bp9's units and how many are graded. The settlement itself is not selected. */
async function lateNewsCounts(sql: Sql): Promise<Counts> {
  const units = (await latePairs(sql, false)).filter((u) => unitWhy(u) == null);
  const graded = new Set((await sql<{ t: string }>`
    select n.subject as t from estimates n
    join lateral (select c.graded_at, c.hit is not null as done from estimates c where c.kind = 'crowd' and c.subject = n.subject order by c.made_at limit 1) c on true
    where n.kind = 'props-news' and n.slot = 'inactives' and c.done`).map((r) => r.t));
  const mine = units.filter((u) => graded.has(u.ticker));
  return { units: units.length, graded: mine.length, dueDays: new Set(mine.map((u) => u.due.slice(0, 10))).size };
}

/** bp8's units: per contract the LAST Props crowd row made before its due time; it is a unit only if that row carries all three chances and a Questionable teammate. */
async function roleQRows(sql: Sql, settled: boolean): Promise<Array<{ due: string; done: boolean; role: number; roleQ: number; hit: boolean | null }>> {
  const rows = await sql.query<Record<string, unknown>>(
    `select due_at as due, done, (d->>'oursRole')::float8 as role, (d->>'oursRoleQ')::float8 as role_q${settled ? ", hit" : ""} from (
       select distinct on (subject) subject, due_at, detail as d, hit is not null as done${settled ? ", hit" : ""} from estimates
       where kind = 'crowd' and detail->>'group' = 'Props' and made_at < due_at order by subject, made_at desc) x
     where jsonb_typeof(d->'ours') = 'number' and jsonb_typeof(d->'oursRole') = 'number' and jsonb_typeof(d->'oursRoleQ') = 'number'
       and coalesce((d->>'roleQMates')::int, 0) >= 1 and due_at < $1::timestamptz`, [J.roleQDueBefore]);
  return rows.map((r) => ({ due: iso(r.due), done: r.done === true, role: Number(r.role), roleQ: Number(r.role_q), hit: settled && typeof r.hit === "boolean" ? r.hit : null }));
}
async function roleQCounts(sql: Sql): Promise<Counts> {
  const rows = await roleQRows(sql, false);
  const graded = rows.filter((r) => r.done);
  return { units: rows.length, graded: graded.length, dueDays: new Set(graded.map((r) => r.due.slice(0, 10))).size };
}

const ENTRIES: LookEntry[] = [
  { entry: BP9_LATE_NEWS_ENTRY, counts: lateNewsCounts, cell: async (sql: Sql): Promise<Cell> => { const { rows, dueDays, meanD, t, z, halves, barsOk } = lateCell(await latePairs(sql, true)); return { rows, dueDays, meanD, t, z, halves, barsOk }; } },
  { entry: BP8_ROLE_Q_ENTRY, counts: roleQCounts, cell: async (sql: Sql): Promise<Cell> => roleQCell((await roleQRows(sql, true)).flatMap((r): RoleUnit[] => (r.hit == null ? [] : [{ due: r.due, role: r.role, roleQ: r.roleQ, y: r.hit ? 1 : 0 }])), designOf(BP8_ROLE_Q_ENTRY).minRows) },
];

/** One sequential entry's way to its look. */
export type LookEntry = { entry: Parameters<typeof designOf>[0]; counts: (sql: Sql) => Promise<Counts>; cell: (sql: Sql) => Promise<Cell>; also?: (sql: Sql) => Promise<unknown> };
export type LookOpts = { dry?: boolean; looks?: Readonly<Record<string, readonly Look[]>>; /** algo11: only this register entry */ only?: string };
/** A kept first reading, by its kv key. */
export async function keptLook<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as T) : null;
}
/** Keeps a first reading once and answers what is kept (another call's, if it came first). */
export async function keepOnce<T>(sql: Sql, key: string, mine: T): Promise<T | null> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(mine)}::jsonb, now()) on conflict (key) do nothing`;
  return keptLook<T>(sql, key);
}

/** algo8: shared by the January looks and the later ones (algo8/looks.server.ts). An entry that has its verdict opens no further look. */
export async function readLooks(sql: Sql, list: readonly LookEntry[], now: number, opts: LookOpts = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const looks = opts.looks ?? SEQUENTIAL_LOOKS;
  const out = [];
  for (const e of list) {
    if (opts.only && e.entry.id !== opts.only) continue;
    const design = designOf(e.entry);
    // kpm180: a recorded look counts from its own day on. Asked about an earlier day (a test with a made-up clock), it is not there yet.
    const prior = (looks[e.entry.id] ?? []).filter((l) => l.date <= today);
    const counts = await e.counts(sql);
    const ended = prior.length > 0 && judgeSequential(design, [...prior], today).verdict !== "CONTINUE";
    // algo21: an overlapping test has one look and no later one.
    const stopped = prior.length > 0 && stopOf(e.entry.id) != null;
    let gate: Gate = ended || stopped ? { checkpoint: null, date: null, target: null, open: false, why: ended ? "the entry has its verdict: no further look" : ENDED_WHY } : gateOf(design, prior.length, counts.graded, today);
    let kept: Kept | null = null;
    if (gate.checkpoint != null) {
      const key = `${J.keyPrefix}${e.entry.id}:${gate.checkpoint}`;
      kept = await keptLook<Kept>(sql, key);
      if (!kept && gate.open && !opts.dry) {
        const cell = await e.cell(sql);
        // algo11: a cell that ends under the look's target (a unit that only its outcome rules out) is not a look: nothing of it is kept or said.
        if (gate.target != null && cell.rows < gate.target) gate = { ...gate, open: false, why: `the date has come but the cell holds under ${gate.target} units: not a look yet, counts only` };
        else kept = await keepOnce<Kept>(sql, key, { registerId: e.entry.id, checkpoint: gate.checkpoint, date: today, readAt: new Date(now).toISOString(), cell, ...(e.also ? { also: await e.also(sql) } : {}) });
      }
    }
    out.push({ registerId: e.entry.id, counts, gate, look: kept });
  }
  return { today, entries: out };
}

export async function algo7Looks(sql: Sql, now: number = Date.now(), opts: LookOpts = {}) {
  const { today, entries } = await readLooks(sql, ENTRIES, now, opts);
  return { ok: true, dry: opts.dry === true, today, entries, note: "Counts only until a look is due; a due look is read once and kept. Next step: scripts/algo7-look.mjs gives the row to commit." };
}
