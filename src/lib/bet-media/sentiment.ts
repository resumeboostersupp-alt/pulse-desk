// "Market sentiment" for one event: what the money is doing, from the exchange data the site already stores
// (betsmedia, 2026-12-08). Pure. It is NOT media and is never merged with the media reading into one number.
//
//   - price of each leading outcome now, and its change over 1 hour (the site's own stored path, since Kalshi gives no
//     hour move), 24 hours (the exchange's own figure, else the stored path) and 7 days (the site's daily marks);
//   - dollars traded in the last day and open interest, each against the last daily record the site kept for this
//     event (bet_media_marks: only from the day after it first wrote one, so "no earlier record" is common at first);
//   - the top of the order book for the leading outcome: resting size to buy against resting size to sell, where both
//     are stored. One level deep, so it is a hint and is worded as one;
//   - the same outcome's price on the other exchange where the two list it word for word, and whether they agree
//     (within 3 points);
//   - whether the price or the coverage moved first over the last day: only said when the price moved at least 3
//     points and at least 3 relevant stories came out, and they are more than two hours apart.
// The one-line summary reads like "Market: Vance 32¢, flat on the day, up 3 in a week; $41k traded today; Polymarket 4¢
// higher". The juxtaposition with the media reading is a neutral sentence, never a pick.
import type { MediaRead } from "./read.ts";

export type SentimentOutcome = { id: string; label: string; price: number | null; bid: number | null; ask: number | null; bidSize?: number | null; askSize?: number | null; changeDay: number | null; changeHour: number | null; other?: { venue: string; price: number | null } | null };
export type SentimentIn = {
  venue: string;
  outcomes: readonly SentimentOutcome[];
  dollarsDay: number;
  openInterest: number | null;
  /** venue|id -> [[ms, price], ...], oldest first, the last 24 to 30 hours. */
  paths: Record<string, ReadonlyArray<readonly [number, number]>>;
  /** id -> price at the daily mark about 7 days ago (5 to 9 days), from bet_marks. */
  weekAgo: Record<string, number>;
  /** The last daily record kept for this event before today: dollars traded that day and open interest. */
  before: { day: string; dollarsDay: number | null; openInterest: number | null } | null;
  /** The event's own usual: mean dollars traded a day over its earlier daily records (up to 14), and how many there are. */
  usual?: { dollarsDay: number; days: number } | null;
  now: number;
};

export type Move = "up" | "down" | "flat";
export type SentimentRow = { id: string; label: string; price: number | null; hour: number | null; day: number | null; week: number | null };
export type MarketSentiment = {
  rows: SentimentRow[];
  dollarsDay: number;
  dollarsChange: number | null;
  openInterest: number | null;
  openInterestChange: number | null;
  beforeDay: string | null;
  book: { bidSize: number; askSize: number; lean: "more waiting to buy" | "more waiting to sell" | "balanced"; /** (to buy - to sell) / (both): +1 all waiting to buy, -1 all waiting to sell. Top level only. */ imbalance: number } | null;
  /** Today's dollars traded against the event's own usual day; null until at least 3 earlier daily records exist. */
  volume: { ratio: number; usual: number; days: number; word: "far above usual" | "above usual" | "about usual" | "below usual" } | null;
  /** The leading outcome's day move against the day's FIRST matched story: hours from the story to the half-way point of the move (negative: the price was there first). Null unless the price moved 3 points and a story is dated in the day. */
  news: { firstStoryAt: string; halfMoveAt: string; hours: number; word: "the price moved before the first story" | "the price moved after the first story" | "the price moved with the first story" } | null;
  cross: { venue: string; gap: number; agree: boolean } | null;
  /** The leading outcome's direction over the day and the week (3 points or more is a move over a week, 2 over a day). */
  day: Move | null;
  week: Move | null;
  timing: "price moved first" | "coverage moved first" | "together" | null;
  line: string;
};

export const SENTIMENT_RULE = Object.freeze({ dayMove: 0.02, weekMove: 0.03, agree: 0.03, timingMove: 0.03, timingStories: 3, timingHours: 2, usualDays: 3, volumeFar: 3, volumeAbove: 1.5, volumeBelow: 0.5, newsHours: 1 });

const cents = (p: number | null) => (p == null ? "–" : `${Math.round(p * 100)}¢`);
const pts = (x: number) => `${Math.abs(Math.round(x * 100))}`;
const dir = (x: number | null, bar: number): Move | null => (x == null ? null : x >= bar ? "up" : x <= -bar ? "down" : "flat");
const money = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}m` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);

/** The price about `hours` ago from a stored path (the newest point at or before then, within 45 minutes of it). */
export function priceAgo(path: ReadonlyArray<readonly [number, number]> | undefined, now: number, hours: number): number | null {
  if (!path?.length) return null;
  const want = now - hours * 3600_000;
  let best: readonly [number, number] | null = null;
  for (const p of path) if (p[0] <= want + 15 * 60_000 && (!best || p[0] > best[0])) best = p;
  return best && want - best[0] <= 45 * 60_000 * Math.max(1, hours / 4) ? best[1] : null;
}

/** When the path had covered half of its move over the last day (ms), or null when it did not move 3 points. */
export function halfMoveAt(path: ReadonlyArray<readonly [number, number]> | undefined, now: number): number | null {
  const day = (path ?? []).filter((p) => p[0] >= now - 86400_000);
  if (day.length < 3) return null;
  const move = day[day.length - 1][1] - day[0][1];
  if (Math.abs(move) < SENTIMENT_RULE.timingMove) return null;
  const half = day[0][1] + move / 2;
  for (const p of day) if (move > 0 ? p[1] >= half : p[1] <= half) return p[0];
  return null;
}

export function marketSentiment(x: SentimentIn, media?: Pick<MediaRead, "lastDay"> | null): MarketSentiment {
  const rows: SentimentRow[] = x.outcomes.slice(0, 3).map((o) => {
    const path = x.paths[`${x.venue}|${o.id}`];
    const hourAgo = priceAgo(path, x.now, 1);
    const dayAgo = priceAgo(path, x.now, 24);
    const wk = x.weekAgo[o.id];
    return {
      id: o.id,
      label: o.label,
      price: o.price,
      hour: o.changeHour ?? (o.price != null && hourAgo != null ? o.price - hourAgo : null),
      day: o.changeDay ?? (o.price != null && dayAgo != null ? o.price - dayAgo : null),
      week: o.price != null && Number.isFinite(wk) ? o.price - wk : null,
    };
  });
  const lead = rows[0] ?? null;
  const leadIn = x.outcomes[0] ?? null;
  const day = dir(lead?.day ?? null, SENTIMENT_RULE.dayMove);
  const week = dir(lead?.week ?? null, SENTIMENT_RULE.weekMove);
  const dollarsChange = x.before?.dollarsDay != null && x.before.dollarsDay > 0 ? x.dollarsDay / x.before.dollarsDay - 1 : null;
  const openInterestChange = x.before?.openInterest != null && x.before.openInterest > 0 && x.openInterest != null ? x.openInterest / x.before.openInterest - 1 : null;
  const bs = leadIn?.bidSize;
  const as = leadIn?.askSize;
  const book = bs != null && as != null && bs + as > 0 ? { bidSize: bs, askSize: as, lean: bs > 1.5 * as ? ("more waiting to buy" as const) : as > 1.5 * bs ? ("more waiting to sell" as const) : ("balanced" as const), imbalance: Math.round(((bs - as) / (bs + as)) * 100) / 100 } : null;
  const u = x.usual && x.usual.days >= SENTIMENT_RULE.usualDays && x.usual.dollarsDay > 0 ? x.usual : null;
  const ratio = u ? x.dollarsDay / u.dollarsDay : null;
  const volume: MarketSentiment["volume"] = u && ratio != null ? { ratio: Math.round(ratio * 100) / 100, usual: u.dollarsDay, days: u.days, word: ratio >= SENTIMENT_RULE.volumeFar ? "far above usual" : ratio >= SENTIMENT_RULE.volumeAbove ? "above usual" : ratio <= SENTIMENT_RULE.volumeBelow ? "below usual" : "about usual" } : null;
  const other = leadIn?.other;
  const cross = other && other.price != null && lead?.price != null ? { venue: other.venue, gap: other.price - lead.price, agree: Math.abs(other.price - lead.price) <= SENTIMENT_RULE.agree } : null;
  let timing: MarketSentiment["timing"] = null;
  const stories = media?.lastDay ?? [];
  const moved = leadIn ? halfMoveAt(x.paths[`${x.venue}|${leadIn.id}`], x.now) : null;
  if (moved != null && stories.length >= SENTIMENT_RULE.timingStories) {
    const mid = stories[Math.floor(stories.length / 2)];
    const gap = (moved - mid) / 3600_000;
    timing = Math.abs(gap) <= SENTIMENT_RULE.timingHours ? "together" : gap < 0 ? "price moved first" : "coverage moved first";
  }
  // Against the day's first matched story (one story is enough): was the price already there?
  let news: MarketSentiment["news"] = null;
  const first = stories.filter((t) => Number.isFinite(t) && t >= x.now - 86400_000).sort((a, b) => a - b)[0];
  if (moved != null && first != null) {
    const hours = Math.round(((moved - first) / 3600_000) * 10) / 10;
    news = { firstStoryAt: new Date(first).toISOString(), halfMoveAt: new Date(moved).toISOString(), hours, word: Math.abs(hours) <= SENTIMENT_RULE.newsHours ? "the price moved with the first story" : hours < 0 ? "the price moved before the first story" : "the price moved after the first story" };
  }
  const parts: string[] = [];
  if (lead) {
    const d = lead.day == null ? "no day move stored" : day === "flat" ? "flat on the day" : `${day} ${pts(lead.day)} on the day`;
    const w = lead.week == null ? null : week === "flat" ? "flat on the week" : `${week} ${pts(lead.week)} in a week`;
    parts.push(`${lead.label} ${cents(lead.price)}, ${d}${w ? `, ${w}` : ""}`);
  }
  parts.push(`${money(x.dollarsDay)} traded in the last day${volume ? ` (${volume.word}: ${volume.ratio >= 10 ? Math.round(volume.ratio) : volume.ratio.toFixed(1)} times its ${money(volume.usual)} a day over ${volume.days} days)` : dollarsChange != null ? ` (${dollarsChange >= 0 ? "up" : "down"} ${Math.abs(Math.round(dollarsChange * 100))}% on ${x.before!.day})` : ""}`);
  if (cross) {
    const who = cross.venue === "kalshi" ? "Kalshi" : cross.venue === "polymarket" ? "Polymarket" : cross.venue;
    parts.push(cross.agree ? `${who} agrees (within ${pts(SENTIMENT_RULE.agree)}¢)` : `${who} ${pts(cross.gap)}¢ ${cross.gap > 0 ? "higher" : "lower"}`);
  }
  if (book && book.lean !== "balanced") parts.push(`${book.lean} at the top of the book`);
  return { rows, dollarsDay: x.dollarsDay, dollarsChange, openInterest: x.openInterest, openInterestChange, beforeDay: x.before?.day ?? null, book, volume, news, cross, day, week, timing, line: `Market: ${parts.join("; ")}.` };
}

/** One neutral sentence setting the two readings side by side. Never a pick. */
export function juxtapose(media: Pick<MediaRead, "state" | "trend" | "spike" | "tone" | "n7"> | null, market: Pick<MarketSentiment, "day" | "week" | "rows" | "timing">): string {
  const covered = media?.state === "coverage";
  const move = market.week && market.week !== "flat" ? market.week : market.day;
  const priceMoved = move === "up" || move === "down";
  const lead = market.rows[0]?.label ?? "the leading outcome";
  let s: string;
  if (!covered) s = priceMoved ? "The price moved without coverage the site could match to it." : "Both quiet: no matched coverage and a flat price.";
  else {
    const rising = media!.spike || media!.trend === "rising";
    const tone = media!.tone.find((t) => t.label === lead) ?? media!.tone[0] ?? null;
    const lean = tone && tone.score >= 0.25 ? "positive" : tone && tone.score <= -0.25 ? "negative" : null;
    if (rising && !priceMoved) s = "Coverage is rising while the price is flat.";
    else if (rising && priceMoved) s = `Coverage is rising and the price is ${move}.`;
    else if (!priceMoved) s = "Coverage is steady and the price is flat.";
    else s = `The price is ${move} on steady coverage.`;
    if (lean && priceMoved && ((lean === "positive" && move === "down") || (lean === "negative" && move === "up"))) s = `The wording of the coverage toward ${tone!.label} is ${lean} while the price is ${move}.`;
  }
  if (market.timing) s += market.timing === "together" ? " Over the last day the price and the coverage moved together." : ` Over the last day the ${market.timing}.`;
  return `${s} Set side by side for reading; not a pick.`;
}

/** The compact chip: "media ↑ · market flat". */
export const marketChip = (m: Pick<MarketSentiment, "day" | "week"> | null | undefined) => {
  const move = m?.day && m.day !== "flat" ? m.day : m?.week ?? m?.day ?? null;
  return move == null ? "market –" : `market ${move === "up" ? "↑" : move === "down" ? "↓" : "flat"}`;
};
