// card20: the switch for the easier words on the bet cards, on Best bets and beside BUYs that are two bets, and the stored rules of
// the cards shown. OFF until switched on: then nothing here is read beyond the switch itself. Stored rows only; no exchange is asked.
import type { Sql } from "../db.ts";
import { storedTerms } from "../bet-terms.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { Card } from "../kpm157/card.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { kindOf, RULE_LABEL, togetherEasy, winterEasy, type RuleLines } from "./card-words.ts";
import { ruleLine, type HeldRule } from "./rules.ts";

export const EASY_SWITCH_KEY = "card20-easy";
const KEPT_MS = 60_000, kept = new WeakMap<object, { at: number; p: Promise<boolean> }>();
/** The switch, read at most once a minute; a failed read is off, and is not kept. */
export function easyOn(sql: Sql, now = Date.now()): Promise<boolean> {
  const had = kept.get(sql as object);
  if (had && Math.abs(now - had.at) < KEPT_MS) return had.p;
  const p = readSwitch(sql, EASY_SWITCH_KEY).then((s) => s.on).catch(() => { kept.delete(sql as object); return false; });
  kept.set(sql as object, { at: now, p });
  return p;
}
export async function setEasy(sql: Sql, on: boolean) {
  const s = await setSwitch(sql, EASY_SWITCH_KEY, on);
  kept.delete(sql as object);
  return s;
}

/** What the stored rule of each card's own listing says, in one line a card. */
export async function rulesOf(sql: Sql, cards: readonly Pick<Card, "venue" | "id" | "coin" | "weather">[]): Promise<{ lines: RuleLines; held: number }> {
  const one = [...new Map(cards.map((c) => [`${c.venue}|${c.id}`, c])).entries()];
  if (!one.length) return { lines: {}, held: 0 };
  const rows = (await sql.query(`select r.venue, r.id, r.rule, to_jsonb(r)->'terms' as terms from unnest($1::text[], $2::text[]) as x(venue, id) join bet_rules r on r.venue = x.venue and r.id = x.id`, [one.map(([, c]) => c.venue), one.map(([, c]) => c.id)])) as Array<{ venue: string; id: string; rule: string | null; terms: unknown }>;
  // kpm177: tells a silent rule from one we cut, only while its own switch is on.
  const tell = await import("../kpm177/whole.server.ts").then((m) => m.wholeOn(sql)).catch(() => false);
  const held = new Map(rows.map((r): [string, HeldRule] => [`${r.venue}|${r.id}`, { rule: r.rule, terms: storedTerms(r.venue, r.rule, r.terms) }]));
  return { lines: Object.fromEntries(one.map(([k, c]) => [k, ruleLine(kindOf(c), c.venue, held.get(k), tell)])), held: held.size };
}
/** The page's picture with the easier words and the rules; as it came while the switch is off. */
export async function withEasy(sql: Sql, view: CardsView): Promise<CardsView> {
  if (!(await easyOn(sql))) return view;
  const rules = await rulesOf(sql, [...view.cards, ...view.past]).catch(() => null);
  return { ...view, easy: true, ...(rules ? { rules: rules.lines } : {}) };
}

/** The switch, the new words, and for the cards on the page now what their stored rules say. No ending of a bet is read. */
export async function easyStatus(sql: Sql, now = Date.now()) {
  const view = await import("../kpm157/store.server.ts").then((m) => m.cardsView(sql, now)).catch(() => null), cards = view ? view.cards : [];
  const rules = await rulesOf(sql, cards).catch(() => null);
  return {
    ok: true, ...(await readSwitch(sql, EASY_SWITCH_KEY)), openCards: cards.length, rulesHeld: rules?.held ?? null,
    rules: cards.map((c) => ({ kind: c.kind, on: c.venue, label: RULE_LABEL[kindOf(c)], says: rules?.lines[`${c.venue}|${c.id}`] ?? "not read" })),
    says: { winter: winterEasy("nhl-spread-before"), together: togetherEasy([{ kind: "coin-day" }, { kind: "nba-winner" }]) },
    note: "Words and their order only. No card, row, price, amount, limit or record is changed. The mend of the visitor's limit for a day is not behind this switch.",
  };
}
