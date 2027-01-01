// proof1 (register 2027-01-01-proof1-what-happened-to-our-picks): keeps each list of stocks as a visitor saw it, once a session, in
// pick_days. Off until switched on (/api/jobs?mode=pick-keep-on). Called last in the Screener's lap, and by ?mode=pick-keep-make.
// Stored values only: no host is asked, no page's list is changed, and no later price and no result is read (keep.server.test.ts).
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { COPIED, listOf, page, type CopiedId, type Detail } from "./lists.ts";

export const KEEP_SWITCH = "proof1-keep";
/** The most names one list keeps a session, and the most letters of one stock's reasons. */
export const MOST = { names: 2000, why: 220 } as const;
export type KeptName = [symbol: string, price: number | null, why: string];
export type Copy = { list: CopiedId; day: string; seenAt: string; late: boolean; words: string; names: KeptName[] };

const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const num = (x: unknown): number | null => (x != null && Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : null);
const cut = (s: string) => (s.length > MOST.why ? `${s.slice(0, MOST.why - 1)}…` : s);
export type Switch = { on: boolean; since: string | null };
/** Off unless its row says on; a row that cannot be read is off. */
export async function readKeep(sql: Sql): Promise<Switch> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [KEEP_SWITCH])) as Array<{ value: unknown }>;
    const v = row ? json<Partial<Switch> | null>(row.value) : null;
    return { on: v?.on === true, since: v?.on === true && typeof v.since === "string" ? v.since : null };
  } catch {
    return { on: false, since: null };
  }
}
const table = (sql: Sql) => hasColumn(sql, "pick_days", "late").catch(() => false);
const iso = (x: unknown) => new Date(x as string).toISOString();

export async function setKeep(sql: Sql, on: boolean): Promise<{ ok: boolean; note?: string } & Switch> {
  if (on && !(await table(sql))) return { ok: false, on: false, since: null, note: "migration 0424 has not run" };
  const was = await readKeep(sql), next: Switch = { on, since: on ? was.since ?? new Date().toISOString() : null };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [KEEP_SWITCH, JSON.stringify(next)]);
  return { ok: true, ...next };
}

type Had = (list: CopiedId, day: string) => boolean;
/** The newest row of a stored record, with a page's own view of the same session to take prices and reasons from. */
async function recordWith(sql: Sql, id: CopiedId, viewKey: string, why: (row: Detail) => string, symbolOf: (row: Detail) => unknown, priceOf: (row: Detail) => unknown, had: Had): Promise<Copy[]> {
  const list = listOf(id)!, kind = "kind" in list.from ? list.from.kind : "", subject = id === "explosive-ten" ? "stocks" : "day";
  const [rec] = (await sql.query(`select slot, made_at, detail from estimates where kind = $1 and subject = $2 order by slot desc limit 1`, [kind, subject])) as Array<{ slot: string; made_at: unknown; detail: unknown }>;
  if (!rec || had(id, String(rec.slot).slice(0, 10))) return [];
  const [v] = (await sql.query(`select value->>'day' as day, value->'rows' as rows from kv where key = $1`, [viewKey])) as Array<{ day: string | null; rows: unknown }>; // day and rows alone: the view also carries its list's tally
  const day = String(rec.slot).slice(0, 10);
  const by = new Map((v?.day === day ? json<Detail[] | null>(v.rows) ?? [] : []).map((r) => [page(String(symbolOf(r))), r]));
  const names = list.names(json<Detail>(rec.detail), subject, null).map(([s, p]): KeptName => { const r = by.get(s); return [s, p ?? (r ? num(priceOf(r)) : null), r ? cut(why(r)) : ""]; });
  return [{ list: id, day, seenAt: iso(rec.made_at), late: false, words: list.words, names }];
}
const words = (x: unknown): string => (Array.isArray(x) ? x.map(String).join("; ") : "");

const READERS: Record<CopiedId, (sql: Sql, now: number, had: Had) => Promise<Copy[]>> = {
  /** Every finished session still in the store, the older ones marked late. */
  buy: async (sql, _now, had) => {
    const [{ readStrictDays }, { finishedDay, RULE_LINE }] = await Promise.all([import("../buys6/shown.server.ts"), import("../buys6/shown.ts")]);
    const days = await readStrictDays(sql), newest = finishedDay(days);
    return days.filter((d) => !d.open && !had("buy", d.day)).map((d): Copy => ({ list: "buy", day: d.day, seenAt: iso(d.at), late: d !== newest, words: `BUY. ${RULE_LINE}`, names: d.names.map(([s, , close]): KeptName => [page(s), num(close), ""]) }));
  },
  best: async (sql, now, had) => {
    const day = await finished(sql, now);
    if (!day || had("best", day)) return [];
    const p = await (await import("../screener-best.server.ts")).shownBest(sql, now);
    return p.last !== day ? [] : [{ list: "best", day, seenAt: iso(now), late: false, words: "Best buys, first ten", names: p.ranked.filter((r) => r.tradable).slice(0, 10).map((r): KeptName => [page(r.symbol), num(r.close), cut(r.why)]) }];
  },
  opps: async (sql, now, had) => {
    const day = await finished(sql, now);
    if (!day || had("opps", day)) return [];
    const p = await (await import("../screener-opps.server.ts")).shownOpps(sql, now);
    return p.last !== day ? [] : [{ list: "opps", day, seenAt: iso(now), late: false, words: "Opportunities, two or more readings agree", names: p.ranked.filter((r) => r.tradable && r.evidence >= 2).slice(0, 100).map((r): KeptName => [page(r.symbol), num(r.close), words(r.parts)]) }];
  },
  value: async (sql, _now, had) => {
    const rows = (await sql.query(`select symbol, day::text as day, built_at, close, rank, tier from value_rows where not_buy = 0 order by rank`)) as Detail[];
    const day = rows[0] ? String(rows[0].day).slice(0, 10) : null;
    return !day || had("value", day) ? [] : [{ list: "value", day, seenAt: iso(rows[0].built_at), late: false, words: "passes the value check", names: rows.map((r): KeptName => [page(String(r.symbol)), num(r.close), `place ${r.rank}, quality ${r.tier}`]) }];
  },
  "explosive-ten": (sql, _now, had) => recordWith(sql, "explosive-ten", "explosive-today-view", (r) => [`chance ${Math.round(Number(r.p) * 100)} in 100`, words(r.reasons), words(r.risks)].filter(Boolean).join("; "), (r) => r.id, (r) => r.price, had),
  board: (sql, _now, had) => recordWith(sql, "board", "explosive-board", (r) => words((Array.isArray(r.ingredients) ? (r.ingredients as Array<{ part: string; text: string }>) : []).map((x) => `${x.part}: ${x.text}`)), (r) => r.s, (r) => r.price, had),
  "swing-top": (sql, _now, had) => recordWith(sql, "swing-top", "swing2-today", (r) => words(r.reasons), (r) => r.s, (r) => r.close, had),
};
/** The newest session when its check is finished; null while it is still being checked (then the page stands on the one before, already copied). */
async function finished(sql: Sql, now: number): Promise<string | null> {
  const [{ readStrictDays }, { listDay, strictOn }, { lastClosedSession }] = await Promise.all([import("../buys6/shown.server.ts"), import("../buys6/shown.ts"), import("../nyse-calendar.ts")]);
  const days = await readStrictDays(sql), day = listDay(days, lastClosedSession(now, 15)), d = strictOn(days, day);
  return d && !d.open ? day : null;
}

export type KeepRun = { on: boolean; dry?: true; kept: Record<string, string>; failed: string[]; note?: string };
/** One run. A list and a session already kept are left alone; one reader that fails does not stop the others. `dry`: writes nothing. */
export async function keepPicks(sql: Sql, now = Date.now(), o: { dry?: boolean } = {}): Promise<KeepRun> {
  const run: KeepRun = { on: (await readKeep(sql)).on, kept: {}, failed: [] };
  if (o.dry) run.dry = true;
  else if (!run.on) return run;
  const there = await table(sql);
  if (!there && !o.dry) return { ...run, note: "migration 0424 has not run" };
  const held = new Set(there ? ((await sql.query(`select list, day::text as day from pick_days where day > $1::date - 30`, [iso(now).slice(0, 10)])) as Array<{ list: string; day: string }>).map((r) => `${r.list}|${String(r.day).slice(0, 10)}`) : []);
  const had: Had = (list, day) => held.has(`${list}|${day}`);
  for (const id of COPIED) {
    try {
      for (const c of await READERS[id](sql, now, had)) {
        const names = c.names.slice(0, MOST.names);
        if (!o.dry) await sql.query(`insert into pick_days (list, day, seen_at, kept_at, late, words, n, names) values ($1, $2::date, $3::timestamptz, $4::timestamptz, $5, $6, $7, $8::jsonb) on conflict (list, day) do nothing`, [c.list, c.day, c.seenAt, iso(now), c.late, c.words, c.names.length, JSON.stringify(names)]);
        run.kept[c.list] = [run.kept[c.list], `${c.day}: ${c.names.length}${c.late ? " (late)" : ""}`].filter(Boolean).join(", ");
      }
    } catch (e) {
      run.failed.push(`${id}: ${e instanceof Error ? e.message.slice(0, 80) : "unknown"}`);
    }
  }
  return run;
}
/** The line the Screener's lap adds to its own note; "" while the switch is off. */
export async function keepNote(sql: Sql, now: number): Promise<string> {
  const r = await keepPicks(sql, now);
  if (!r.on) return "";
  const kept = Object.entries(r.kept).map(([k, v]) => `${k} ${v}`).join("; ");
  return `; picks as shown: ${r.note ?? (kept || "nothing new")}${r.failed.length ? `; not kept: ${r.failed.join(", ")}` : ""}`;
}
