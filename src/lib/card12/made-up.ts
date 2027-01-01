// card12: made-up listings for the tests, written the way the two exchanges write theirs. No real price.
import type { Listing } from "./twins.ts";
export const NOW = Date.parse("2027-02-10T20:00:00Z");
/** Kalshi closes a game two days after its start; the start is 10 February, 9:00 p.m. New York time. */
const START = "2027-02-11T02:00:00.000Z", K_CLOSE = "2027-02-13T02:00:00.000Z";
export const K_RULE = "If this game is postponed, the market will remain open and close after the rescheduled game has finished (within two weeks). If the game is cancelled, the market will resolve to a fair market price. If the game ends in a tie, the market resolves to 50-50.";
export const P_RULE = "If the game is postponed, this market will remain open until the game has been completed. If the game is canceled entirely, with no make-up game, this market will resolve 50-50.";
export const listing = (venue: string, id: string, event: string, outcome: string, bid: number, ask: number, age = 5): Listing => ({ q: { venue, id, event, outcome, closes: venue === "kalshi" ? K_CLOSE : START, rule: null }, other: "", bid, ask, feeRate: null, seenAt: new Date(NOW - age * 60_000).toISOString() });
export function slate(): Listing[] {
  const k = (id: string, event: string, outcome: string, bid = 0.5, ask = 0.51) => listing("kalshi", id, event, outcome, bid, ask), p = (id: string, event: string, outcome: string, bid = 0.5, ask = 0.51) => listing("polymarket", id, event, outcome, bid, ask);
  const nba = "(PHI vs PHX (Feb 10))";
  return [
    k("KXNBAGAME-27FEB10PHIPHX-PHX", `Philadelphia vs Phoenix ${nba}`, "Phoenix"), k("KXNBAGAME-27FEB10PHIPHX-PHI", `Philadelphia vs Phoenix ${nba}`, "Philadelphia"),
    k("KXNBASPREAD-27FEB10PHIPHX-PHX4", `Philadelphia vs Phoenix: Spread ${nba}`, "Phoenix wins by over 3.5 points"), k("KXNBASPREAD-27FEB10PHIPHX-PHX7", `Philadelphia vs Phoenix: Spread ${nba}`, "Phoenix wins by over 6.5 points"),
    k("KXNBATOTAL-27FEB10PHIPHX-223", `Philadelphia vs Phoenix: Total Points ${nba}`, "Over 222.5 points"),
    k("KXNHLGAME-27FEB10SEAVAN-VAN", "Seattle vs Vancouver (SEA vs VAN (Feb 10))", "Vancouver"),
    p("p1", "76ers vs. Suns", "Suns"), p("p2", "76ers vs. Suns: Spread -3.5", "Suns"), p("p3", "76ers vs. Suns: O/U 222.5", "Over"),
    p("p4", "76ers vs. Suns: Spread -3.5", "76ers"), p("p5", "76ers vs. Suns: O/U 223.5", "Over"), p("p6", "76ers vs. Suns: 1H Spread -3.5", "Suns"), p("p7", "76ers vs. Suns | Kevin Durant: Points O/U 222.5", "Over"),
    p("p8", "Seattle Kraken vs. Vancouver Canucks", "Vancouver Canucks"),
    { ...p("p9", "Seattle Kraken vs. Vancouver Canucks", "Seattle Kraken"), q: { ...p("p9", "Seattle Kraken vs. Vancouver Canucks", "Seattle Kraken").q, closes: "2027-02-15T02:00:00.000Z" } },
  ];
}
