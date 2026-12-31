// kpm177: the switch for "what counts as a win", OFF until switched on. Off: nothing more is kept, read or said than before. On: the
// bets run keeps the sentences of points.ts for games a card can be about (no request more), a card's rule line says whether we read all
// of the rule or hold only its start, an opened bet shows the added sentences, and a row of two bets on two sites says what each rule
// holds on a call-off. Stored rows only; no result or later price is read.
import type { BestBetsPart } from "../best-bets.ts";
import { storedTerms } from "../bet-terms.ts";
import type { HeldRule } from "../card20/rules.ts";
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { pairLine } from "./pair.ts";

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

/** The list as it came while the switch is off; on, each row of one bet on each site gets its line. No row, order or amount changes. */
export async function withCallOffs(sql: Sql, part: BestBetsPart): Promise<BestBetsPart> {
  const two = part.rows.flatMap((r) => (r.second && !r.setLegs.length && r.second.venue !== r.leg.venue ? [{ key: r.key, legs: [r.leg, r.second] as const }] : []));
  if (!two.length || !(await wholeOn(sql))) return part;
  const legs = two.flatMap((r) => r.legs);
  const rows = (await sql.query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms from unnest($1::text[], $2::text[]) as x(venue, id) join bet_rules r on r.venue = x.venue and r.id = x.id`, [legs.map((l) => l.venue), legs.map((l) => l.id)])) as Array<{ venue: string; id: string; rule: string | null; terms: unknown }>;
  const held = new Map(rows.map((r): [string, HeldRule] => [`${r.venue}|${r.id}`, { rule: r.rule, terms: storedTerms(r.venue, r.rule, r.terms) }]));
  return { ...part, callOffs: Object.fromEntries(two.map((r) => [r.key, pairLine(r.legs.map((l) => ({ venue: l.venue, held: held.get(`${l.venue}|${l.id}`) })))])) };
}

const SAID = `concat_ws(' ', r.rule, r.terms->>'must', r.terms->>'tie', r.terms->>'off', r.terms->>'part', r.terms->>'gap', r.terms->>'early', r.terms->>'more')`;
/** Rough, by words alone, for a count; the page uses plain/rule-points.ts. */
const WORDS = { over: "overtime|extra time|shoot-?out|extra innings|stoppage time", tie: "\\mties?\\M|\\mtied\\M|\\mdrawn?\\M|dead[- ]heat", moved: "postpon|reschedul|\\mdelay", off: "cancell?ed|cancell?ation|called off|abandon|forfeit|no contest", out: "not (play|start|participate|appear|compete)|inactive|withdr[ae]w|disqualif" } as const;
const KIND = `case when b.category <> 'Sports' and b.event !~* '\\mvs\\M' then coalesce(nullif(b.category, ''), 'none')
  when b.venue = 'kalshi' and split_part(b.id, '-', 1) ~ '(GAME|MATCH|FIGHT)$' then 'Sports: who wins'
  when b.venue = 'kalshi' and split_part(b.id, '-', 1) ~ '(SPREAD|TOTAL)$' then 'Sports: by how much, points'
  when b.venue = 'polymarket' and b.event ~* '\\mvs\\M' and b.event ~* 'spread|o/u|total' then 'Sports: by how much, points'
  when b.venue = 'polymarket' and b.event ~* '\\mvs\\M' then 'Sports: who wins'
  else 'Sports: season, player and other' end`;

/** The switch, and per site and kind of bet: rules stored, cut by our own 400 letters, read whole, with every sentence kept, and how many say something on each point. Stored rows only. */
export async function wholeStatus(sql: Sql) {
  const counts = await sql.query(
    `select b.venue, ${KIND} as kind, count(*)::int as stored, (count(*) filter (where right(r.rule, 1) = '…' and length(r.rule) > 350))::int as cut_at_400,
       (count(*) filter (where r.terms is not null))::int as read_whole, (count(*) filter (where r.terms->>'all' = 'true'))::int as every_sentence,
       ${Object.entries(WORDS).map(([k, w]) => `(count(*) filter (where r.terms is not null and ${SAID} ~* '${w}'))::int as says_${k}`).join(", ")},
       coalesce(sum(length(r.terms->>'more')), 0)::int as letters_added
     from bet_rules r join bets b on b.venue = r.venue and b.id = r.id group by 1, 2 order by 1, 3 desc`,
  ).then((rows) => ({ rows: rows as unknown[], failed: null as string | null })).catch((e: unknown) => ({ rows: [] as unknown[], failed: String(e).slice(0, 200) }));
  const examples = await sql.query(`select r.venue, r.id, r.terms->'more' as more from bet_rules r where r.terms->'more' is not null order by r.at desc limit 25`).catch(() => []);
  return {
    ok: counts.failed == null, ...(await readSwitch(sql, WHOLE_SWITCH_KEY)), counts: counts.rows, failed: counts.failed, examples,
    note: "read_whole: kpm4 read both rule texts, but keeps only the first sentence on a tie and on a call-off. every_sentence: all sentences on the five points are kept too (kpm177, only games a card can be about, from eight days before). says_*: counted by words, among read_whole. No result or price is read.",
  };
}
