// kpm177: the switch for "what counts as a win", OFF until switched on. Off: nothing more is kept, read or said than before. On: the
// bets run keeps the sentences of points.ts for games a card can be about (no request more), a card's rule line says whether we read all
// of the rule or hold only its start, an opened bet shows the added sentences, and a row of two bets on two sites says what each rule
// holds on a call-off. Stored rows only; no result or later price is read.
import type { BestBetsPart } from "../best-bets.ts";
import { storedTerms } from "../bet-terms.ts";
import type { HeldRule } from "../card20/rules.ts";
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { ValueBoard } from "../bet-value.server.ts";
import type { BoardRowOut, MarketBoard } from "../bets-board.server.ts";
import { pairEdge } from "../card3/wait.ts";
import { countOn, keptCount, PARTS, type Example, type Part } from "../kpm182/parts.server.ts";
import { oneSiteLine, pairLine } from "./pair.ts";

export const WHOLE_SWITCH_KEY = "kpm177-whole-rules";
const KEPT_MS = 60_000, kept = new WeakMap<object, { at: number; p: Promise<boolean> }>();
/** The switch, read at most once a minute; readSwitch gives off for a failed read. */
export function wholeOn(sql: Sql, now = Date.now()): Promise<boolean> {
  const had = kept.get(sql as object);
  if (had && Math.abs(now - had.at) < KEPT_MS) return had.p;
  const p = readSwitch(sql, WHOLE_SWITCH_KEY).then((s) => s.on).catch(() => false);
  kept.set(sql as object, { at: now, p });
  return p;
}
export async function setWhole(sql: Sql, on: boolean) {
  const s = await setSwitch(sql, WHOLE_SWITCH_KEY, on);
  kept.delete(sql as object);
  return s;
}

type Listing = { venue: string; id: string };
/** The stored rules of these listings, by "venue|id". */
async function heldOf(sql: Sql, legs: readonly Listing[]): Promise<Map<string, HeldRule>> {
  if (!legs.length) return new Map();
  const rows = (await sql.query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms from unnest($1::text[], $2::text[]) as x(venue, id) join bet_rules r on r.venue = x.venue and r.id = x.id`, [legs.map((l) => l.venue), legs.map((l) => l.id)])) as Array<{ venue: string; id: string; rule: string | null; terms: unknown }>;
  return new Map(rows.map((r): [string, HeldRule] => [`${r.venue}|${r.id}`, { rule: r.rule, terms: storedTerms(r.venue, r.rule, r.terms) }]));
}
/** One stored rule of each Kalshi question, one read whole before one of which only the start is kept. */
async function heldOfEvents(sql: Sql, events: readonly string[]): Promise<Map<string, HeldRule>> {
  if (!events.length) return new Map();
  const rows = (await sql.query(`select distinct on (b.event_id) b.event_id, r.rule, to_jsonb(r)->'terms' as terms from bets b join bet_rules r on r.venue = b.venue and r.id = b.id where b.venue = 'kalshi' and b.event_id = any($1::text[]) order by b.event_id, (r.terms is null), b.id`, [events])) as Array<{ event_id: string; rule: string | null; terms: unknown }>;
  return new Map(rows.map((r): [string, HeldRule] => [r.event_id, { rule: r.rule, terms: storedTerms("kalshi", r.rule, r.terms) }]));
}
/** The question a Kalshi address opens: its last part (bets.ts). */
const kalshiEvent = (url: string): string | null => /^https:\/\/kalshi\.com\/markets\/[^/]+\/[^/]+\/([^/?#]+)$/.exec(url)?.[1]?.toUpperCase() ?? null;

/**
 * The list as it came while the switch is off; on, each row of two bets on two sites gets its line, and so does a set of bets on one site
 * (kpm178). `pairs`: the two listings of a kept set across the sites, by row key; `setListings` (kpm182): those of a set on one site, where they are
 * kept, so that its line is told from all of its rules. No row, order or amount changes.
 */
export async function withCallOffs(sql: Sql, part: BestBetsPart, pairs: Readonly<Record<string, { kalshi: string; polymarket: string }>> = {}, setListings: Readonly<Record<string, readonly string[]>> = {}): Promise<BestBetsPart> {
  const two: Array<{ key: string; legs: Listing[] }> = [], sets: Array<{ key: string; venue: string; of: number; ids: readonly string[] | null; event: string | null }> = [];
  for (const r of part.rows) {
    const p = pairs[r.key];
    if (r.second && !r.setLegs.length && r.second.venue !== r.leg.venue) two.push({ key: r.key, legs: [r.leg, r.second] });
    else if (r.setLegs.length && p) two.push({ key: r.key, legs: [{ venue: "kalshi", id: p.kalshi }, { venue: "polymarket", id: p.polymarket }] });
    else if (r.setLegs.length > 1 && !r.key.startsWith("lock-in:set:cross:")) {
      const ids = setListings[r.key]?.length === r.setLegs.length ? setListings[r.key] : null;
      sets.push({ key: r.key, venue: r.leg.venue, of: r.setLegs.length, ids, event: !ids && r.leg.venue === "kalshi" ? kalshiEvent(r.leg.url) : null });
    }
  }
  if ((!two.length && !sets.length) || !(await wholeOn(sql))) return part;
  const [held, events] = await Promise.all([heldOf(sql, [...two.flatMap((r) => r.legs), ...sets.flatMap((s) => (s.ids ?? []).map((id) => ({ venue: s.venue, id })))]), heldOfEvents(sql, sets.flatMap((s) => s.event ?? []))]);
  return { ...part, callOffs: Object.fromEntries([
    ...two.map((r) => [r.key, pairLine(r.legs.map((l) => ({ venue: l.venue, held: held.get(`${l.venue}|${l.id}`) })))]),
    ...sets.map((s) => [s.key, s.ids ? oneSiteLine(s.venue, s.of, s.ids.map((id) => held.get(`${s.venue}|${id}`))) : oneSiteLine(s.venue, s.of, [s.event ? events.get(s.event) : undefined], s.event != null)]),
  ]) };
}

/**
 * kpm178: the same line for the rows of a board whose BUY is two bets, on two sites or on one. The rows as they came while the switch is off or
 * where no BUY is a pair; the call, its order and its amounts are never touched. Only the page's own function calls it: no record sees it.
 */
async function boardCallOffs(sql: Sql, rows: readonly BoardRowOut[]): Promise<BoardRowOut[]> {
  const two = new Map(rows.flatMap((r) => { const o = pairEdge(r.verdict)?.other; return o ? [[`${r.venue}|${r.id}`, { venue: o.venue as string, id: o.id }] as const] : []; }));
  if (!two.size || !(await wholeOn(sql))) return [...rows];
  const held = await heldOf(sql, rows.flatMap((r) => { const o = two.get(`${r.venue}|${r.id}`); return o ? [{ venue: r.venue, id: r.id }, o] : []; }));
  return rows.map((r) => {
    const o = two.get(`${r.venue}|${r.id}`);
    return o ? { ...r, callOff: lineOfTwo(held, r, o) } : r;
  });
}
function lineOfTwo(held: ReadonlyMap<string, HeldRule>, a: Listing, b: Listing): string {
  const sides = [a, b].map((l) => ({ venue: l.venue, held: held.get(`${l.venue}|${l.id}`) }));
  return a.venue === b.venue ? oneSiteLine(a.venue, 2, sides.map((s) => s.held)) : pairLine(sides);
}

/** kpm182: the same for the event cards of the decision page. No card, verdict, order or amount changes. */
export async function valueWithCallOffs(sql: Sql, board: ValueBoard): Promise<ValueBoard> {
  const two = board.cards.flatMap((c) => { const v = board.verdicts?.[c.key], o = pairEdge(v)?.other; return o && v?.marketId ? [{ key: c.key, a: { venue: c.venue as string, id: v.marketId }, b: { venue: o.venue as string, id: o.id } }] : []; });
  if (!two.length || !(await wholeOn(sql))) return board;
  const held = await heldOf(sql, two.flatMap((t) => [t.a, t.b]));
  return { ...board, callOffs: Object.fromEntries(two.map((t) => [t.key, lineOfTwo(held, t.a, t.b)])) };
}

export const SAID = `concat_ws(' ', r.rule, r.terms->>'must', r.terms->>'tie', r.terms->>'off', r.terms->>'part', r.terms->>'gap', r.terms->>'early', r.terms->>'more')`;
/** Rough, by words alone, for a count; the page uses plain/rule-points.ts. */
export const WORDS = { over: "overtime|extra time|shoot-?out|extra innings|stoppage time", tie: "\\mties?\\M|\\mtied\\M|\\mdrawn?\\M|dead[- ]heat", moved: "postpon|reschedul|\\mdelay", off: "cancell?ed|cancell?ation|called off|abandon|forfeit|no contest", out: "not (play|start|participate|appear|compete)|inactive|withdr[ae]w|disqualif" } as const;
export const KIND = `case when b.category <> 'Sports' and b.event !~* '\\mvs\\M' then coalesce(nullif(b.category, ''), 'none')
  when b.venue = 'kalshi' and split_part(b.id, '-', 1) ~ '(GAME|MATCH|FIGHT)$' then 'Sports: who wins'
  when b.venue = 'kalshi' and split_part(b.id, '-', 1) ~ '(SPREAD|TOTAL)$' then 'Sports: by how much, points'
  when b.venue = 'polymarket' and b.event ~* '\\mvs\\M' and b.event ~* 'spread|o/u|total' then 'Sports: by how much, points'
  when b.venue = 'polymarket' and b.event ~* '\\mvs\\M' then 'Sports: who wins'
  else 'Sports: season, player and other' end`;

/** kpm182: the tally of the next `limit` stored rules after `from`, by the table's own key. A rule whose bet is gone is passed over, as before. */
async function wholePart(sql: Sql, from: { venue: string; id: string }, limit: number): Promise<Part> {
  const [r] = (await sql.query(
    `with page as materialized (select venue, id, rule, terms, at from bet_rules where (venue, id) > ($1::text, $2::text) order by venue, id limit $3::int),
      told as materialized (select r.venue, ${KIND} as kind, right(r.rule, 1) = '…' and length(r.rule) > 350 as cut, r.terms is not null as whole, r.terms->>'all' = 'true' as every, length(r.terms->>'more') as letters, case when r.terms is not null then ${SAID} end as said
        from page r join bets b on b.venue = r.venue and b.id = r.id),
      sums as (select venue, kind, count(*)::int as stored, (count(*) filter (where cut))::int as cut_at_400, (count(*) filter (where whole))::int as read_whole, (count(*) filter (where every))::int as every_sentence,
        ${Object.entries(WORDS).map(([k, w]) => `(count(*) filter (where said ~* '${w}'))::int as says_${k}`).join(", ")}, coalesce(sum(letters), 0)::int as letters_added from told group by 1, 2)
     select (select count(*)::int from page) as read, (select jsonb_build_object('venue', venue, 'id', id) from page order by venue desc, id desc limit 1) as last,
      (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from sums s) as rows,
      (select coalesce(jsonb_agg(jsonb_build_object('venue', e.venue, 'id', e.id, 'more', e.more, 'at', e.at)), '[]'::jsonb) from (select venue, id, terms->'more' as more, at from page where terms->'more' is not null order by at desc limit ${PARTS.examples}) e) as examples`, [from.venue, from.id, limit])) as Array<Record<string, unknown>>;
  const json = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
  return { read: Number(r.read), last: json(r.last), rows: json(r.rows), examples: json<Example[]>(r.examples).map((e) => ({ ...e, at: new Date(e.at).toISOString() })) };
}

export const WHOLE_COUNT_KEY = "kpm182-whole-count";
/**
 * The switch, and per site and kind of bet: rules stored, cut by our own 400 letters, read whole, with every sentence kept, and how many say
 * something on each point. Stored rows only. kpm182: counted in parts, some seconds a call; call again until `done`. `count` false: the switch
 * and the count as it stands, nothing read on.
 */
export async function wholeStatus(sql: Sql, opts: { count?: boolean; fresh?: boolean; clock?: () => number; size?: number } = {}) {
  const got = opts.count === false ? { progress: await keptCount(sql, WHOLE_COUNT_KEY).catch(() => null), failed: null } : await countOn(sql, WHOLE_COUNT_KEY, (from, limit) => wholePart(sql, from, limit), opts), p = got.progress;
  return {
    ok: got.failed == null, ...(await readSwitch(sql, WHOLE_SWITCH_KEY)), done: p?.done ?? false, next: p?.done ? null : "Not all rules are counted yet: ask for mode=whole-rules again, it goes on from here.",
    counted: p && { from: p.startedAt, to: p.lastAt, rulesRead: p.rulesRead, parts: p.parts, ms: p.ms, slowestPartMs: p.slowestPartMs, nextPart: p.done ? null : p.size }, counts: p?.rows ?? [], failed: got.failed, examples: (p?.examples ?? []).map(({ at: _at, ...e }) => e),
    note: "read_whole: kpm4 read both rule texts, but keeps only the first sentence on a tie and on a call-off. every_sentence: all sentences on the five points are kept too (kpm177, only games a card can be about, from eight days before). says_*: counted by words, among read_whole. A finished count is given again for an hour; fresh=1 begins a new one. No result or price is read.",
  };
}

/** The same for every list of one board. One read of the rules for all of them. */
export async function boardWithCallOffs(sql: Sql, board: MarketBoard): Promise<MarketBoard> {
  const { lead, picks } = board, lists = [board.rows, lead.movers, lead.fresh, lead.closing, lead.volume, picks.rows], told = await boardCallOffs(sql, lists.flat());
  if (!told.some((r) => r.callOff)) return board;
  let at = 0;
  const [rows, movers, fresh, closing, volume, picked] = lists.map((l) => told.slice(at, (at += l.length)));
  return { ...board, rows, lead: { ...lead, movers, fresh, closing, volume }, picks: { ...picks, rows: picked } };
}
