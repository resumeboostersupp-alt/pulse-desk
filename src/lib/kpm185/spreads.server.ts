// kpm185 (register 2026-12-31-kpm185-polymarket-spreads-counted): the stored rules behind spreads.ts, and from when each running record
// takes Polymarket's point spreads. A record takes them from its first run with this code, only if it holds no row that will be judged
// at that moment; the two algo29 leagues besides only before their first judged day. That moment is written down once and never again.
// Stored rows only, no request. A failure here leaves these spreads out of that run and nothing else.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { FIRST_DAY } from "../algo29/ids.ts";
import { storedTerms } from "../bet-terms.ts";
import { VERSION as NBA_VERSION } from "../card7/nba.ts";
import type { Sql } from "../db.ts";
import { NBA_KINDS, OPEN } from "../kpm157/kinds.ts";
import type { Held } from "../kpm184/read.ts";
import { betKey, nameAll, spreadLeague, type League, type Listed, type Tally } from "./spreads.ts";

export const KEY = "kpm185-spreads";
export type RecordName = "nhl" | "nfl" | "nba" | "nbaCards" | "nhlCards";
export type From = { takes: boolean; at: string; why: string };
export type Last = { at: string } & Tally;
type Stored = Partial<Record<RecordName, From>> & { lastGames?: Last; lastNba?: Last };
const sqlList = (ks: ReadonlyArray<{ kind: string }>) => ks.map((k) => `'${k.kind}'`).join(", ");
/** Whether a record holds a row that will be judged. Nothing but its being there is read. */
const HOLDS: Record<RecordName, string> = {
  nhl: "select 1 from score_chances where league = 'NHL' and not early limit 1",
  nfl: "select 1 from score_chances where league = 'NFL' and not early limit 1",
  nba: `select 1 from own_game_chances where version = '${NBA_VERSION}' limit 1`,
  nbaCards: `select 1 from bet_shown where what = 'card' and kind in (${sqlList(NBA_KINDS)}) limit 1`,
  nhlCards: `select 1 from bet_shown where what = 'card' and kind in (${sqlList(OPEN)}) limit 1`,
};
const json = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
/** `key`: kpm187 keeps its own moments the same way under a name of its own. */
export const readKept = async <T extends Partial<Record<RecordName, From>> = Stored>(sql: Sql, key = KEY): Promise<T> => json<T>(((await sql.query("select value from kv where key = $1", [key])) as Array<{ value: unknown }>)[0]?.value) ?? ({} as T);
/** `first`: what stands already wins; otherwise the new one does. One statement, so two jobs at once cannot undo each other. */
export const mergeKept = (sql: Sql, key: string, v: Stored | object, first: boolean) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = ${first ? "excluded.value || kv.value" : "kv.value || excluded.value"}, at = now()`, [key, JSON.stringify(v)]);

/** Whether a record takes these spreads. `write` false (a dry run): what would be said now, nothing kept. */
export async function takesSpreads(sql: Sql, record: RecordName, now: number, write: boolean, key = KEY): Promise<boolean> {
  const had = (await readKept(sql, key))[record];
  if (had) return had.takes;
  const late = (record === "nhl" || record === "nfl") && now >= Date.parse(FIRST_DAY), holds = ((await sql.query(HOLDS[record])) as unknown[]).length > 0;
  const say: From = { takes: !late && !holds, at: new Date(now).toISOString(), why: holds ? "it held a row that will be judged" : late ? "its first judged day had come" : "it held no row that will be judged" };
  if (!write) return say.takes;
  await mergeKept(sql, key, { [record]: say }, true);
  return (await readKept(sql, key))[record]?.takes === true;
}

/** The event texts to read the stored spreads of these leagues by. */
export async function spreadEvents(sql: Sql, rows: readonly Listed[], leagues: ReadonlySet<League>): Promise<{ events: Map<string, string>; tally: Tally }> {
  const ids = rows.filter((b) => { const l = spreadLeague(b); return l != null && leagues.has(l); }).map((b) => b.id), rules = new Map<string, Held>();
  if (ids.length) for (const r of (await sql.query("select r.id, r.rule, to_jsonb(r)->'terms' as terms from bet_rules r where r.venue = 'polymarket' and r.id = any($1::text[])", [ids])) as Array<{ id: string; rule: string; terms: unknown }>)
    rules.set(betKey({ venue: "polymarket", id: String(r.id) }), { rule: r.rule, must: storedTerms("polymarket", r.rule, r.terms)?.must ?? null });
  return nameAll(rows, rules, leagues);
}
/** The same, and none where they cannot be read: that run then goes on without them. */
export const eventsOrNone = (sql: Sql, rows: readonly Listed[], leagues: ReadonlySet<League>): Promise<{ events: Map<string, string>; tally: Tally }> =>
  (leagues.size ? spreadEvents(sql, rows, leagues) : Promise.resolve(nameAll([], new Map(), leagues))).catch(() => ({ events: new Map<string, string>(), tally: { spreads: 0, named: 0, leftOut: { "the stored rules could not be read": 1 } } }));
/** Whether a record takes them; no where that cannot be read. */
export const takesOrNot = (sql: Sql, record: RecordName, now: number, write: boolean): Promise<boolean> => takesSpreads(sql, record, now, write).catch(() => false);
/** The last run's counts, for the status routes. */
export const keepLast = (sql: Sql, name: "lastGames" | "lastNba", tally: Tally, now: number): Promise<unknown> => mergeKept(sql, KEY, { [name]: { at: new Date(now).toISOString(), ...tally } }, false).catch(() => null);
export const spreadsNote = (t: Tally): string => (t.spreads || Object.keys(t.leftOut).length ? `; ${t.named} of ${t.spreads} Polymarket spreads read` : "");
