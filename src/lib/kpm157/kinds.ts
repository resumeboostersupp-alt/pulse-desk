// kpm159 (register 2026-12-31-kpm159-bet-card-rule): which chances may stand on a bet card, and the figures of the card's rule.
// A kind moves from CLOSED to OPEN, or a part gets a pass, only by a new register entry: no setting, key or date does it. Pure.
export const CARD_RULE_ID = "2026-12-31-kpm159-bet-card-rule";
export const CARDS_ID = "2026-12-31-kpm159-practice-cards-forward";
export const BUYS_ID = "2026-12-31-kpm157-shown-buys-forward";
export const JUDGE = { on: "2027-07-01", eventBy: "2027-06-15", units: 100, days: 20, t: 2.5 } as const;

/** Every figure is the entry's. Money as a share of the budget; prices in dollars; times in minutes. */
export const RULE = {
  room: 0.02, spread: 0.1, lowest: 0.02, highest: 0.95, longShotTo: 0.2, payout: 3,
  kellyPart: 0.25, perBet: 0.05, perLongShot: 0.01, perEvent: 0.05, perDay: 0.15,
  /** The page's own limit for a price (bet-verdict.ts VERDICT_RULE.maxQuoteAgeMin), the one during a game, and price against score. */
  priceMin: 45, livePriceMin: 20, apartMin: 15, scoreMin: 10, beforeStartMin: 10, chanceMin: 60,
  practice: 100, rowsPerDay: 200,
} as const;

export type Part = "spread-before" | "winner-live" | "total-live" | "long-shot" | "coin-day" | "coin-long-shot" | "nba-winner" | "nba-spread" | "nba-total" | "nba-long-shot" | "line-winner" | "line-long-shot" | "wx-high" | "wx-long-shot";
/** card8 (register 2026-12-31-card8-nfl-cards-rule): football before the start, PREPARED AND CLOSED. A kind moves into OpenKind and openKind() only by a new entry, after its part of 2026-12-31-card8-nfl-before-start-forward has passed; that entry names the width of the range, the switch and the money test. */
export const NFL_KINDS = [
  { kind: "nfl-winner", part: "nfl-winner", longShot: "nfl-long-shot", live: false, name: "Football, who wins, before the game" },
  { kind: "nfl-spread", part: "nfl-spread", longShot: "nfl-long-shot", live: false, name: "Football, winning by how much, before the game" },
  { kind: "nfl-total", part: "nfl-total", longShot: "nfl-long-shot", live: false, name: "Football, points in all, before the game" },
] as const;
export const isNfl = (kind: string): boolean => kind.startsWith("nfl-");
/** card10 (register 2026-12-31-card10-mlb-cards-rule): baseball before the start, PREPARED AND CLOSED. A kind opens only by a new entry, and only if it passed 2026-12-31-card10-mlb-before-start-history: of these, winning by how much did. */
export const MLB_KINDS = [
  { kind: "mlb-winner", part: "mlb-winner", longShot: "mlb-long-shot", live: false, name: "Baseball, who wins, before the game" },
  { kind: "mlb-spread", part: "mlb-spread", longShot: "mlb-long-shot", live: false, name: "Baseball, winning by how much, before the game" },
  { kind: "mlb-total", part: "mlb-total", longShot: "mlb-long-shot", live: false, name: "Baseball, runs in all, before the game" },
] as const;
export const isMlb = (kind: string): boolean => kind.startsWith("mlb-");
export type OpenKind = { kind: "nhl-spread-before" | "nhl-winner-live" | "nhl-total-live" | "coin-day" | "nba-winner" | "nba-spread" | "nba-total" | "line-winner" | "wx-high"; part: Exclude<Part, "long-shot" | "coin-long-shot" | "nba-long-shot" | "line-long-shot" | "wx-long-shot">; /** its part at 20 cents or less */ longShot: "long-shot" | "coin-long-shot" | "nba-long-shot" | "line-long-shot" | "wx-long-shot"; live: boolean; /** half the width of our range */ half: number; name: string };
export const OPEN: readonly OpenKind[] = [
  { kind: "nhl-spread-before", part: "spread-before", longShot: "long-shot", live: false, half: 0.08, name: "Hockey, winning by how much, before the game" },
  { kind: "nhl-winner-live", part: "winner-live", longShot: "long-shot", live: true, half: 0.05, name: "Hockey, who wins, during the game" },
  { kind: "nhl-total-live", part: "total-live", longShot: "long-shot", live: true, half: 0.06, name: "Hockey, goals in all, during the game" },
];
/** card1 (register 2026-12-31-card1-coin-cards-rule): daily Bitcoin and Ether bets, behind a switch of their own (card1/coins.server.ts). */
export const COIN_KIND: OpenKind = { kind: "coin-day", part: "coin-day", longShot: "coin-long-shot", live: false, half: 0.08, name: "Bitcoin and Ether, 8 to 24 hours before the end" };
/** card2 (register 2026-12-31-card2-line-cards-forward): who wins a game, by the bookmakers' odds and not by us, behind switches of its own (card2/cards.server.ts). */
export const LINE_KIND: OpenKind = { kind: "line-winner", part: "line-winner", longShot: "line-long-shot", live: false, half: 0.08, name: "Who wins a game, by the bookmakers' odds, before the game" };
/** card13 (register 2026-12-31-card13-weather-cards-forward): the day's high in seven cities, behind switches of its own (card13/cards.server.ts). Only its long shots may have a card: they passed 2026-12-31-card13-weather-high-history, picks over 20 cents did not, and card13/cards.ts gives those none. */
export const WX_KIND: OpenKind = { kind: "wx-high", part: "wx-high", longShot: "wx-long-shot", live: false, half: 0.07, name: "Weather, long shots on the day's high, the evening before" };
/** card7 (register 2026-12-31-card7-nba-cards-forward): NBA games before the start, behind a switch of their own (card7/cards.server.ts). All three kinds passed 2026-12-31-card7-nba-before-start-history; its worst tenth was under 5 points off, so each range is 8 points either way. */
export const NBA_KINDS: readonly OpenKind[] = [
  { kind: "nba-winner", part: "nba-winner", longShot: "nba-long-shot", live: false, half: 0.08, name: "NBA, who wins, before the game" },
  { kind: "nba-spread", part: "nba-spread", longShot: "nba-long-shot", live: false, half: 0.08, name: "NBA, winning by how much, before the game" },
  { kind: "nba-total", part: "nba-total", longShot: "nba-long-shot", live: false, half: 0.08, name: "NBA, points in all, before the game" },
];
export const isNba = (kind: string): boolean => kind.startsWith("nba-");
export type CardKind = OpenKind["kind"];
export const openKind = (kind: string): OpenKind | null => [...OPEN, COIN_KIND, ...NBA_KINDS, LINE_KIND, WX_KIND].find((k) => k.kind === kind) ?? null;

/** A part that has passed its own test, with the entry that says so. None has. */
export const PASSED: Readonly<Record<Part, { entry: string; on: string } | null>> = { "spread-before": null, "winner-live": null, "total-live": null, "long-shot": null, "coin-day": null, "coin-long-shot": null, "nba-winner": null, "nba-spread": null, "nba-total": null, "nba-long-shot": null, "line-winner": null, "line-long-shot": null, "wx-high": null, "wx-long-shot": null };

export const CLOSED = {
  weather: { name: "Weather", why: "Two running tests say that our older weather chance is shown nowhere, and nowhere as a bet. A newer one may give cards for long shots on the day's high only, while that part is switched on.", entries: ["2026-12-28-algo6-weather-joint-forward", "2026-12-28-algo5-weather-width-forward", "2026-12-28-algo5-weather-which-model-forward", "2026-12-28-bp13-weather-after-fees-forward", "2026-12-28-buys14-own-chance-buy-shown", "2026-12-31-card13-weather-high-history"] },
  props: { name: "Player props", why: "Two running tests say that this chance is shown nowhere, and nowhere as a bet.", entries: ["2026-12-28-algo6-props-shape-forward", "2026-12-28-bp13-props-after-fees-forward", "2026-12-28-buys14-own-chance-buy-shown"] },
  nfl: { name: "Football games", why: "Our first football forecast did not pass its test on past seasons. A second one has not been tested yet, so it gives no pick and no amount.", entries: ["2026-12-05-nfl-game-model-history", "2026-12-31-card8-nfl-cards-rule"] },
  mlb: { name: "Baseball games", why: "On past seasons our chance passed for one kind of bet only: winning by two runs or more. No kind has been opened, and we do not know who pitches, so there is no pick and no amount.", entries: ["2026-12-31-card10-mlb-before-start-history", "2026-12-31-card10-mlb-cards-rule"] },
  gamesNotPassed: { name: "Hockey bets of other kinds", why: "Our chance for this kind was not honest enough on past seasons.", entries: ["2026-12-30-algo29-score-chance-history", "2026-12-30-algo29-before-start-history"] },
  boardBuys: { name: "BUYs on the boards", why: "Their test says that the page names no amount for them. They stay on the boards.", entries: ["2026-12-14-bets5-verdict-forward", "2026-12-19-bets6-ladder-forward"] },
  leans: { name: "Leans in Best bets", why: "Their test says that no order or amount is named.", entries: ["2026-12-12-bet-outside-view-forward", "2026-12-30-kpm156-outside-view-v2-forward"] },
  coins: { name: "Other coin bets", why: "Only the daily Bitcoin and Ether bets may have a card, and only while that part is switched on.", entries: ["2026-12-31-card1-coin-cards-rule"] },
} as const;
export type ClosedKind = keyof typeof CLOSED;

/** The last day another running test holds a bet of this sort: nobody but that test may read how it ended before then. */
export function heldUntil(b: { venue: string; id: string; subject: string; event: string; url?: string; kind?: string }): string {
  const text = `${b.id} ${b.event} ${b.url ?? ""}`;
  if (/\bNFL\b|KXNFL|\/nfl-|super bowl/i.test(text)) return "2028-02-20";
  if (/player prop/i.test(b.subject) || b.kind === "own") return "2028-02-16";
  if (/weather|climate/i.test(b.subject) || /^KX(HIGH|LOW|RAIN|SNOW|TEMP)/.test(b.id) || /temperature/i.test(b.event)) return "2027-12-31";
  return "2027-06-30";
}
