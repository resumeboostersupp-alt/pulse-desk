// card13: what a weather card says that a game's card does not. Our own number for such a pick was about twice too high on the past
// days, so the card says what picks like it did, and our number stands behind "Show me more" with that sentence beside it.
// wx.test.ts holds every line to the rule for easy words. Pure.
import { dayWords, type Card, type Why } from "../kpm157/card.ts";
import { cents, clock, type SoFar } from "../kpm157/words.ts";
import { LIVE, PAST, WX_JUDGE, type WxFacts } from "./ids.ts";

const inHundred = (p: number) => Math.round(p * 100);
/** How often picks at this price came true on the past days: for how often one loses, never as a chance of this pick. */
export const pastShare = (price: number) => (price <= PAST.cheapTo + 1e-9 ? PAST.cheap : PAST.dearer);
/** The note beside the state word: the one thing to look up before anything else. */
export function wxFirst(f: WxFacts): string {
  const under = f.lo == null ? null : `under ${f.lo - LIVE.checkOff}`, over = f.hi == null ? null : `over ${f.hi + LIVE.checkOff}`, said = f.nws == null ? null : Math.round(f.nws);
  const fine = said != null && (f.lo == null || said >= f.lo - LIVE.checkOff) && (f.hi == null || said <= f.hi + LIVE.checkOff);
  return `Check first: the newest forecast on weather.gov for ${f.place}. If its high for that day is ${[under, over].filter(Boolean).join(" or ")}, skip this bet.${said == null ? "" : ` It said ${said} when we looked, ${fine ? "which is fine" : "so skip it unless that has changed"}.`}`;
}
export const wxWhy = (need: string, price: number) =>
  `Most picks like this lose. We tried ${PAST.picks} on past days: ${inHundred(PAST.came)} in 100 came true. Those few paid a little more than all of them cost, but it may have been luck. At ${cents(price)} plus the fee, such picks must come true about ${need} in 100 to get your money back.`;
export function wxMore(c: Card, f: WxFacts) {
  return {
    sure: `Not at all. Our own sum gives this pick ${inHundred(c.chance)} in 100. On past days that was about twice too high: it said 34 in 100, and 16 came true. So do not trust that number.`,
    decides: f.by === "twc" ? `The highest temperature of the day at ${f.place}, in whole degrees Fahrenheit. The rule says that The Weather Company decides. We take its number to be the same as in the daily report of the National Weather Service. We have not proved that. We count the day from midnight to midnight in winter time, all year.` : `The highest temperature of the day at ${f.place}, in whole degrees Fahrenheit. Kalshi takes it from the daily climate report of the National Weather Service. The day there runs from midnight to midnight in winter time, all year.`,
    rests: "Three public weather forecasts, and how far off they were at this place in the last three weeks. We do not see the newest forecasts that others pay for.",
    looked: `Forecasts: ${clock(f.forecastAt)}. Price: ${clock(c.priceAt)}. This card is good until ${clock(c.goodUntil)}.`,
    ends: f.by === "twc" ? `The day ends at ${clock(c.endsAt!)}. Kalshi pays after The Weather Company's number for the day is out.` : `The day ends at ${clock(c.endsAt!)}. The report comes out the next morning, and Kalshi pays after that.`,
    change: `A price above ${cents(c.limit)}, or a new forecast that is far from ${f.lo == null ? `${f.hi} or less` : f.hi == null ? `${f.lo} or more` : `${f.lo} to ${f.hi}`} degrees.`,
    soFar: (s: SoFar) => `${s.cards} practice weather ${s.cards === 1 ? "card" : "cards"} so far; ${s.over} ${s.over === 1 ? "is" : "are"} over. How they ended is counted once, on ${dayWords(WX_JUDGE.on)}. Other tests hold the same bets until then.`,
  };
}
const NONE: Partial<Record<Why, string>> = {
  notCheap: "the best pick costs more than 20 cents, and weather picks like that did not make money in our test.", boardBuy: "the boards call it a BUY, and its own test names no amount.",
  thin: "too few shares are for sale at this price.", extreme: "the price is under 2 cents or over 95 cents.", noPrice: "nobody is offering a price on both sides.", wide: "the buying and selling prices are too far apart.", oldPrice: "the price we hold is too old.", tooDear: "the price is too high for what we think the chance is.",
};
/** Why there is no weather card, in one to three sentences. */
export function whyNoWx(c: { citiesWithChance: number; checked: number; none: Partial<Record<Why, number>> } | null, old: boolean, evening: boolean): string {
  const when = "We make weather cards only in the evening before the day.";
  if (!evening) return when;
  if (!c || old) return `${when} Our last look at the weather bets is too old to use.`;
  if (!c.citiesWithChance) return `${when} We have no fresh chance of our own for any city right now.`;
  if (!c.checked) return `${when} We found no weather bet to check right now.`;
  // "Another pick has more room" says nothing while no card stands, so the reason of that other pick is told.
  const top = (Object.entries(c.none) as Array<[Why, number]>).filter(([k]) => k !== "sameEvent").sort((a, b) => b[1] - a[1])[0];
  return `We checked ${c.checked} weather ${c.checked === 1 ? "bet" : "bets"} for tomorrow. ${top && NONE[top[0]] ? `The most common reason for no card: ${NONE[top[0]]}` : "None is worth it."}`;
}
