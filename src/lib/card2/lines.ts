// card2 (register 2026-12-31-card2-line-cards-forward, cardRule): one bookmakers' line a game from a list read on time. Each book's
// margin comes out by plain scaling, then a plain average; the range is 8 points either way or from the lowest to the highest book,
// whichever is wider; the line is as old as the oldest stamp among its books. Pure.
import { proportional } from "../bet-models/devig.ts";
import { SPORTS, type GameLine } from "../kpm166/lines.ts";
import type { OddsEvent } from "../outside/the-odds-api.ts";
import { LINE, READ, ROW } from "./ids.ts";

const MIN = 60_000, clip = (x: number) => Math.min(0.995, Math.max(0.005, x));
export function lineOnTime(e: OddsEvent, readAt: number): GameLine | null {
  const as = SPORTS[e.sport];
  if (!as || !(Date.parse(e.commence) > readAt)) return null;
  const books = e.books.flatMap((b) => {
    const t = Date.parse(b.lastUpdate ?? ""), p = proportional([b.prices[e.home], b.prices[e.away]]);
    return p && readAt - t <= READ.bookMin * MIN && t - readAt <= MIN ? [{ t, home: p[0] }] : [];
  });
  if (books.length < READ.minBooks) return null;
  const home = books.reduce((s, b) => s + b.home, 0) / books.length, low = clip(Math.min(home - LINE.half, ...books.map((b) => b.home))), high = clip(Math.max(home + LINE.half, ...books.map((b) => b.home)));
  const said = new Date(Math.min(readAt, ...books.map((b) => b.t))).toISOString();
  return { source: "the-odds-api", game: `${ROW}${e.id}`, ...as, women: false, home: e.home, away: e.away, start: e.commence, books: books.length, p: [home, null, 1 - home], low: [low, null, 1 - high], high: [high, null, 1 - low], said, read: new Date(readAt).toISOString() };
}
