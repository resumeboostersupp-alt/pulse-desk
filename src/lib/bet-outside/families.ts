// Where an outside figure for a bet CAN exist, by the kind of question it is (betsmedia2, 2026-12-09). Pure.
//
// The question page used to answer "None of the 75 sources this site reads has a figure for this question" for every
// empty bet alike. A reader could not tell a gap in the site from a question nobody else prices. Each family below
// has a FIXED list of the places an outside figure can come from, and when none of them has one the page says why in
// a line that is specific to the family, then shows the nearest labelled proxy if there is one.
import { profileOf, type EventIn } from "../bet-media/relevance.ts";

export type OutsideFamilyId = "race" | "politics" | "rates" | "econ" | "asset" | "weather" | "game" | "sports-future" | "award" | "company" | "count" | "other";

export type OutsideFamily = {
  id: OutsideFamilyId;
  label: string;
  /** The places an outside figure for this kind of question can come from, in the order they are trusted. */
  where: string[];
  /** Why there is often nothing, said once the places above were checked and had nothing. */
  whyNone: string;
};

export const OUTSIDE_FAMILIES: Record<OutsideFamilyId, OutsideFamily> = {
  race: { id: "race", label: "Elections and nominations", where: ["the other exchange", "PredictIt", "Manifold", "a stored polling average (general-election races only)"], whyNone: "No other venue this site reads lists this exact race. Polling averages exist only for general-election races close to the vote, and bookmakers' political lines are not read." },
  politics: { id: "politics", label: "Political and world events", where: ["the other exchange", "PredictIt", "Manifold"], whyNone: "No other venue this site reads lists this exact question. Questions like this have no bookmaker line, poll or official forecast: the only outside figures are other crowds, and none of them asks it in the same words." },
  rates: { id: "rates", label: "Central bank decisions", where: ["Fed funds futures (the Fed only)", "the other exchange", "Manifold"], whyNone: "No outside figure for this decision. The futures-implied chance is worked out only for the Federal Reserve's next meetings; other central banks have no futures reader here." },
  econ: { id: "econ", label: "Economic releases", where: ["the Cleveland Fed inflation nowcast (CPI and PCE)", "the Atlanta and New York Fed growth nowcasts (GDP)", "the other exchange"], whyNone: "No outside figure for this release. Official nowcasts exist for inflation and growth only; jobs, claims and most other releases have no public forecast this site may read, and no other venue lists this exact threshold." },
  asset: { id: "asset", label: "Prices of coins, commodities and indexes", where: ["the options market's implied chance (Bitcoin and Ether, levels within 30 days)", "the other exchange", "Manifold"], whyNone: "No outside figure for this level. An options-implied chance is worked out only for Bitcoin and Ether levels closing within 30 days; other assets and longer dates have no options reader here, and no other venue lists this exact level." },
  weather: { id: "weather", label: "Weather", where: ["the weather models corrected for the station", "the share of ensemble runs in the range", "the National Weather Service forecast"], whyNone: "No outside figure yet. Weather references are worked out for US station temperature questions within the models' range (about a week); no other crowd prices daily weather." },
  game: { id: "game", label: "Games and matches", where: ["bookmakers' lines with the margin removed", "the other exchange"], whyNone: "No bookmaker line is stored for this game. Lines are read for the major leagues and the larger football competitions only, and only for the winner, spread and total: props, exact scores and smaller competitions have none here." },
  "sports-future": { id: "sports-future", label: "Season-long sports questions", where: ["the other exchange", "Manifold"], whyNone: "No outside figure. Bookmakers' season-long (futures) prices are not read, and no other venue this site reads lists this exact question." },
  award: { id: "award", label: "Awards and entertainment", where: ["the other exchange", "Manifold"], whyNone: "No other venue this site reads lists this exact question. Awards and entertainment questions have no official forecast; bookmakers' specials are not read." },
  company: { id: "company", label: "Company questions", where: ["the other exchange", "Manifold"], whyNone: "No other venue this site reads lists this exact question, and nothing official forecasts it. For earnings figures the analysts' consensus is not a chance and is not shown as one." },
  count: { id: "count", label: "Counts of posts, words and views", where: ["the other exchange"], whyNone: "Nobody outside the two exchanges prices a count like this: there is no poll, bookmaker or forecast for it. Only the other exchange could list it, and it does not." },
  other: { id: "other", label: "Other questions", where: ["the other exchange", "PredictIt", "Manifold"], whyNone: "No other venue this site reads lists this exact question, and no official forecast exists for it." },
};

/** The family of an event, from its subject and the profile the media matcher already reads. */
export function outsideFamilyOf(e: EventIn): OutsideFamily {
  const t = e.title.toLowerCase();
  // Version 3's profile: the families were measured on it (betsmedia4 changes the media matcher only).
  const p = profileOf(e, { legacy: true });
  const f = (id: OutsideFamilyId) => OUTSIDE_FAMILIES[id];
  // Only a real count (words said, posts, views); other questions the media matcher cannot read still have a family.
  if (p.kind === "none" && /count|said/.test(p.none ?? "")) return f("count");
  if (e.subject === "Weather" || p.kind === "weather") return f("weather");
  if (p.kind === "rate-decision" || /\b(fed|fomc|federal reserve)\b.*\b(rate|hike|cut|decision)\b|\brate (hike|cut)s?\b/.test(t)) return f("rates");
  if (/\b(cpi|inflation|pce|gdp|unemployment|jobless|payrolls?|jobs report|retail sales|recession)\b/.test(t)) return f("econ");
  if (p.kind === "asset-price" || e.subject === "Crypto" || /\b(s&p|nasdaq|dow|wti|brent|gold|silver|treasury yield|10-year)\b.*\b(price|close|above|below|hit|finish|end)\b/.test(t)) return f("asset");
  if (p.kind === "game" || (e.subject === "Sports" && /\bvs\.?\b|\s@\s|\bat\b.*\(\w+ (vs|@) \w+/.test(t))) return f("game");
  if (e.subject === "Sports") return f("sports-future");
  if (p.kind === "award" || p.kind === "box-office" || e.subject === "Culture") return f("award");
  if (p.kind === "presidential-nomination" || p.kind === "presidential-election" || p.kind === "state-primary" || p.kind === "office-race" || p.kind === "running-mate" || /\b(election|nominee|nomination|primary|mayor|governor|senate race|seats)\b/.test(t)) return f("race");
  if (p.kind === "company-results" || p.kind === "stock-price" || /\b(ipo|earnings|revenue|ceo|market cap|valuation|acquire|merger)\b/.test(t)) return f("company");
  if (e.subject === "Politics" || p.kind === "departure" || p.kind === "appointment") return f("politics");
  return f("other");
}
