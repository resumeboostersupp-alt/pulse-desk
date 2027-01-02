// card45: one quiet line on every page while a practice card is open: what, practice only, good until when. What it says, when it may
// stand, when the page asks, and what the device remembers. Site only: nothing is sent to anybody. Pure: the clock is handed in.
import { asOf, isOpen } from "../card29/list.ts";
import { clockWords } from "../card1/ids.ts";
import type { Card } from "../kpm157/card.ts";

const MIN = 60_000, HALF = 30 * MIN, DAY = 24 * 60 * MIN;
/**
 * `minutes` past each half hour when a page asks: just after the two steps that make cards were done on 1 and 2 January 2027 (6.3 and
 * 10.7 in the middle of 45 and 48 runs), while the database is awake for them. `spreadSec`: devices do not all ask at once.
 * `awakeMin`: until then a question may read the database. `leastMin`: with less time left no line begins, so that nobody is hurried.
 */
export const LINE = { minutes: [7, 9, 12], spreadSec: 20, awakeMin: 14, openAfterMs: 4_000, leastMin: 5, keepDays: 10, keepMost: 200 } as const;

export type LineCard = { key: string; what: string; until: string };
/** `on`: the switch. `cards` null: not known just now, so the page keeps what it has. */
export type LineAnswer = { on: boolean; now: string; cards: LineCard[] | null };

const time = (x: string | null | undefined) => { const t = Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
/** The last moment the card's own figures are good: its price, chance or score is too old after it, or the bet has ended. */
export const untilOf = (c: Pick<Card, "goodUntil" | "endsAt">): number => Math.min(time(c.goodUntil) ?? 0, time(c.endsAt) ?? Infinity);
/** Open practice cards, the first to run out first. A PASS card never; nor a BET, for which these words would be untrue. */
export const lineCards = (cards: readonly Card[], now: number): LineCard[] => cards.map((c) => asOf(c, now)).filter((c) => isOpen(c) && c.state === "PRACTICE ONLY" && untilOf(c) > now)
  .sort((a, b) => untilOf(a) - untilOf(b)).map((c) => ({ key: c.key, what: c.what, until: new Date(untilOf(c)).toISOString() }));

/** Whether a question at this minute finds the database awake for the site's own steps. */
export const awake = (now: number): boolean => now - Math.floor(now / HALF) * HALF < LINE.awakeMin * MIN;
/** The first moment after `now` at which the page asks; `spread` 0 to 1 is the device's own place in the 20 seconds. */
export function nextAsk(now: number, spread = 0): number {
  const half = Math.floor(now / HALF) * HALF, add = Math.max(0, Math.min(1, spread)) * LINE.spreadSec * 1000;
  for (const h of [half, half + HALF]) for (const m of LINE.minutes) if (h + m * MIN + add > now) return h + m * MIN + add;
  return half + HALF + LINE.minutes[0] * MIN + add;
}
/** Whether a moment to ask went by since the last question, as on a page that was hidden. */
export const missedAsk = (last: number, now: number, spread = 0): boolean => nextAsk(last, spread) <= now;

/** What the device keeps: the line turned off, and the cards whose line is over (closed, tapped or seen) or was read out. */
export type Kept = { off: boolean; over: Record<string, number>; said: Record<string, number> };
export const KEPT_KEY = "pd-card-line", KEPT_EVENT = "pd-card-line-changed";
export const NONE: Kept = { off: false, over: {}, said: {} };
const marks = (v: unknown, now: number): Record<string, number> => Object.fromEntries(Object.entries(v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
  .filter((e): e is [string, number] => typeof e[1] === "number" && e[1] <= now + DAY && now - e[1] < LINE.keepDays * DAY).sort((a, b) => b[1] - a[1]).slice(0, LINE.keepMost));
export function readKept(raw: string | null | undefined, now: number): Kept {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<Kept> | null;
    return v && typeof v === "object" ? { off: v.off === true, over: marks(v.over, now), said: marks(v.said, now) } : NONE;
  } catch { return NONE; }
}
export const mark = (k: Kept, what: "over" | "said", keys: readonly string[], now: number): Kept => ({ ...k, [what]: marks({ ...k[what], ...Object.fromEntries(keys.map((x) => [x, now])) }, now) });

/** The cards the line may speak of now. `standing`: those it already shows, which may stay to their last minute. */
export const toTell = (cards: readonly LineCard[], k: Kept, now: number, standing: ReadonlySet<string> = new Set()): LineCard[] =>
  k.off ? [] : cards.filter((c) => !(c.key in k.over) && Date.parse(c.until) - now > (standing.has(c.key) ? 0 : LINE.leastMin * MIN));

export const BADGE = "PRACTICE ONLY", SEE = "Go to the card", CLOSE = "Hide until a new card", TURN_OFF = "Stop all these notes", LINE_LABEL = "A practice bet card is open";
export const SETTING = "Show a short note at the top of our other pages when a practice bet card is open";
export const SETTING_NOTE = `The button "${TURN_OFF}" takes this tick away. Tick it again to get the notes back. Your choice is kept on this device only. We send no mail and no phone messages.`;
/** "A practice bet card is open, with made-up money: Will the Bears beat the Foxes? The card is up to date until 9:49 p.m. New York time. No real money is used ($0)." */
export function lineWords(cards: readonly LineCard[]): string {
  const [c, ...more] = cards;
  if (!c) return "";
  const ends = /[.?!]$/.test(c.what) ? c.what : `${c.what}.`;
  return `A practice bet card is open, with made-up money: ${ends} The card is up to date until ${clockWords(Math.floor(Date.parse(c.until) / MIN) * MIN)} New York time. No real money is used ($0).${more.length ? ` ${more.length} more ${more.length === 1 ? "card is" : "cards are"} open.` : ""}`;
}
export const saidWords = (cards: readonly LineCard[]): string => (cards.length ? `Practice only. ${lineWords(cards)}` : "");
/** Where a card stands on a page that shows the cards. */
export const anchorOf = (c: { key: string }): string => `bet-card-${c.key.replace(/[^\w-]+/g, "-")}`;
