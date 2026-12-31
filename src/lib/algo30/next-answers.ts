// algo30: the next answers, in words anyone can read. The days are never typed here: they are read out of each test's own
// entry (algo10's calendar), and a test that has its answer drops off by itself. A question may stand for several tests that
// are read on one day. Hand-written: the question, and what follows from a yes or a no as each entry says it. Pure.
import { looksOf, type Entry } from "../algo10/calendar.ts";
import { stopOf } from "../algo21/stops.ts";

export type Ask = {
  ids: readonly string[]; ask: string; yes: string; no: string;
  /** asks whether something makes money or beats a price; the rest are smaller steps */ main?: true;
  /** only these decide whether a kind of bet may name an amount of money */ money?: true;
  /** read as soon as enough cases are in; its day in the entry is the last one possible */ count?: string;
};
const OWNER = "It may be used on the site, after one more yes from us.", STAYS = "Nothing changes on the site.";
export const ASKS: readonly Ask[] = [
  { ids: ["2026-12-26-bp4-btc15-exchange-quote-forward"], ask: "Is our 15-minute Bitcoin chance closer than Kalshi's price?", yes: "The Bitcoin card says so, with the count.", no: "The card says it was not.", count: "Once 500 cases are in", main: true },
  { ids: ["2026-12-27-bp9-props-late-news-worth-forward"], ask: "Does late news about players make our football chances worse than the price?", yes: "Faster news is worth looking for.", no: "We work on other things first." },
  { ids: ["2026-12-27-bp8-props-role-questionable-forward"], ask: "Are our football chances better when they count a teammate who may not play?", yes: "They may use it, if the test of player roles passes too.", no: STAYS },
  { ids: ["2026-12-27-src7-weather-more-stations-nbm-forward"], ask: "Does the US weather service's own mix of forecasts give better chances in more cities?", yes: "A second test, on our Weather page's own cities, decides about the page.", no: STAYS },
  { ids: ["2026-12-27-algo3-clv-leads-weather-forward"], ask: "Do weather prices later move our way?", yes: "An early sign of where to look. No chance changes.", no: STAYS },
  { ids: ["2026-12-27-algo3-clv-leads-props-forward"], ask: "Do football player prices later move our way?", yes: "An early sign of where to look. No chance changes.", no: STAYS },
  { ids: ["2026-12-24-models1-weather-nws-blend-forward", "2026-12-24-weak3-weather-sharpened-forward", "2026-12-24-weak4-weather-observed-today-forward"], ask: "Do three small changes make our weather chances better?", yes: OWNER, no: "They are dropped." },
  { ids: ["2026-12-26-bp2-props-role-forward", "2026-12-26-bp3-props-book-forward", "2026-12-26-bp3-props-count-forward"], ask: "Are our football chances better with a player's role, bookmakers' lines or a count of throws?", yes: OWNER, no: "They are dropped." },
  { ids: ["2026-12-28-bp13-props-after-fees-forward"], ask: "Do our football player chances beat the price after fees?", yes: "We may ask to make them a BUY. No amount yet.", no: "They stay off the BUY list.", main: true },
  { ids: ["2026-12-26-bp5-weather-nbm-centre-forward"], ask: "Does the US weather service's own mix of forecasts make our weather chances better?", yes: OWNER, no: STAYS },
  { ids: ["2026-12-28-bp13-weather-after-fees-forward", "2026-12-28-algo9-weather-morning-after-fees-forward"], ask: "Do our weather chances beat the price after fees?", yes: "We may ask to make them a BUY. No amount yet.", no: "They stay off the BUY list.", main: true },
  { ids: ["2026-12-30-kpm158-coins-own-chance-forward"], ask: "Do our Bitcoin and Ether chances beat the price after fees?", yes: "We may ask to make them a BUY. No amount yet.", no: "They stay marked untested.", main: true },
  { ids: ["2026-12-30-algo29-score-buys-nhl-forward", "2026-12-30-algo29-before-start-nhl-forward"], ask: "Do our hockey chances beat the price after fees, before and during a game?", yes: "They lose the words 'not tested yet'.", no: "They say they did not pass.", main: true },
  { ids: ["2026-12-31-kpm166-game-lines-forward"], ask: "Does following bookmakers' lines on games beat the price after fees?", yes: "That kind of BUY may lose the words 'not tested yet'.", no: "It says it did not pass.", main: true },
  { ids: ["2026-12-31-card5-btc15-after-fees-forward"], ask: "Does buying Kalshi's 15-minute Bitcoin bet by our own chance make money after fees?", yes: "We may ask to show it. No amount yet.", no: "It is never shown as a bet to make.", main: true },
  { ids: ["2026-12-14-bets5-verdict-forward", "2026-12-12-bestbets-model-forward", "2026-12-12-bestbets-outside-forward"], ask: "Do the BUYs on Kalshi and Polymarket make money after fees?", yes: "That kind of BUY loses the words 'not tested yet'.", no: "It says it did not pass.", main: true },
  { ids: ["2026-12-14-learn1-wl-model-forward", "2026-12-14-signals1-indicator-rule-forward", "2026-12-21-screener4-best-buys-forward"], ask: "Do our stock BUYs do better than the whole market after costs?", yes: "That kind of BUY counts as tested.", no: "It says it did not pass.", main: true },
  { ids: ["2026-12-31-kpm159-practice-cards-forward"], ask: "Do the practice bets on hockey make money after fees?", yes: "That kind may show an amount of money.", no: "It stays practice only, at $0.", main: true, money: true },
  { ids: ["2026-12-31-card1-coin-cards-forward"], ask: "Do the practice bets on Bitcoin and Ether make money after fees?", yes: "That kind may show an amount of money.", no: "It stays practice only, at $0.", main: true, money: true },
  { ids: ["2026-12-31-card7-nba-cards-forward"], ask: "Do the practice bets on NBA games make money after fees?", yes: "That kind may show an amount of money.", no: "It stays practice only, at $0.", main: true, money: true },
];
export type Answer = { day: string; ask: string; yes: string; no: string; main: boolean; money: boolean; ids: string[]; /** said in place of the day */ count: string | null; /** a "not yet" on this day is read again on */ again: string | null };

/** The next day of every question that is still open on `today`, the money ones among them, soonest first. */
export function nextAnswers(entries: readonly Entry[], open: (id: string) => boolean, today: string): Answer[] {
  const by = new Map(entries.map((e) => [e.id, e])), out: Answer[] = [];
  for (const a of ASKS) {
    const days = a.ids.flatMap((id) => {
      const e = by.get(id);
      if (!e || !open(id)) return [];
      const ls = looksOf(e).filter((l) => l.date >= today && !(l.look > 1 && stopOf(id)));
      return ls.length ? [{ id, day: ls[0].date, again: stopOf(id) ? null : (ls[1]?.date ?? null) }] : [];
    }).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
    if (!days.length) continue;
    out.push({ day: days[0].day, ask: a.ask, yes: a.yes, no: a.no, main: a.main === true, money: a.money === true, ids: days.map((d) => d.id), count: a.count ?? null, again: days[0].again });
  }
  return out.sort((x, y) => Number(!x.count) - Number(!y.count) || (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
}

/**
 * kpm180: the owner said yes on 28 December 2026 (register 2026-12-28-buys14-own-chance-buy-shown), and the coins have a like
 * entry (2026-12-30-kpm158-coins-own-chance-buy-shown), so a pass of these three needs no further asking. The older "If yes" stands until the switch card-when is on.
 */
const BUY_BY_RULE: readonly string[] = ["2026-12-28-bp13-weather-after-fees-forward", "2026-12-28-bp13-props-after-fees-forward", "2026-12-30-kpm158-coins-own-chance-forward"];
export const BUY_WORDS = "Such bets may then be called a BUY, for as long as they keep up. No amount.";
export const asRuled = (next: readonly Answer[]): Answer[] => next.map((a) => (a.ids.some((id) => BUY_BY_RULE.includes(id)) ? { ...a, yes: BUY_WORDS } : a));
