// card44 (with card37 to 41): the kinds of cards a visitor can choose from, and for each the one day its results are read. Every day
// and name is card42's own. Pure; the page loads it.
import { KINDS, type Kind } from "../card42/kinds.ts";
import { knowOf } from "../card15/know.ts";
import { CARDS_ID, COIN_KIND, LINE_KIND, NBA_KINDS, OPEN, WX_KIND } from "../kpm157/kinds.ts";

export type Group = "hockey" | "coins" | "weather" | "nba" | "lines";
/** What bet_shown and card_kept write in `kind`, by the group a visitor sees. */
export const KINDS_OF: Readonly<Record<Group, readonly string[]>> = { hockey: OPEN.map((k) => k.kind), coins: [COIN_KIND.kind], weather: [WX_KIND.kind], nba: NBA_KINDS.map((k) => k.kind), lines: [LINE_KIND.kind] };
export const isGroup = (x: unknown): x is Group => typeof x === "string" && Object.hasOwn(KINDS_OF, x);
export const groupOf = (kind: string): Group => knowOf(kind).id;
/** In order of the day, as "When will we know?" lists them. */
export const GROUPS: readonly Kind[] = KINDS.filter((k) => k.sort === "cards").map((k, i) => ({ k, i })).sort((a, b) => (a.k.parts[0].on < b.k.parts[0].on ? -1 : a.k.parts[0].on > b.k.parts[0].on ? 1 : a.i - b.i)).map((x) => x.k);
export const groupKind = (g: Group): Kind => GROUPS.find((k) => k.id === g)!;
/** The judge writes the $100 of a whole kind beside the answer of this one part. */
export const CURVE_PART: Readonly<Record<Group, string>> = { hockey: "spread-before", coins: "coin-day", weather: "wx-long-shot", nba: "nba-winner", lines: "line-winner" };
export { CARDS_ID };
