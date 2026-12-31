// tabs35: the phone bottom bar's fifth button names the page you are on when that page is not one of the four on
// the bar. Its column is a fifth of a phone's width (72 px at 360), which holds about ten characters of the bar's
// 12 px text, so a long name was cut mid-word ("Swing s…", "Explosive…", "Small-com…"). It now shows a short name
// chosen per page; the full name stays the button's accessible name and title.

/** The most characters a bar label holds at 360 px (12 px text in a 72 px column, less its padding). */
export const BAR_LABEL_MAX = 10;

/** A short name for every page whose own name is longer than BAR_LABEL_MAX (nav.ts; a test keeps them in step). */
export const BAR_SHORT: Readonly<Record<string, string>> = {
  buy: "To buy",
  board: "Board",
  markets: "Market",
  equity: "Stocks",
  crypto: "Crypto",
  futures: "Futures",
  commodities: "Commodity",
  strategic: "Materials",
  live: "Live",
  windows: "Windows",
  exploder: "Explosive",
  spikes: "Spikes",
  swing: "Swing",
  deals: "Deals",
  undervalued: "Value",
  setups: "Patterns",
  plays: "Top-ranked",
  picks: "Pick score",
  options: "Options",
  congress: "Congress",
  funds: "Funds",
  cryptodev: "Coin devs",
  bets: "Bets",
  weather: "Weather",
  politics: "Politics",
  sports: "Sports",
  econ: "Calendar",
  macro: "Macro",
  holdings: "Holdings",
  portfolio: "Portfolio",
  challenge: "$1K test",
  works: "Passed",
  record: "Record",
  model: "The model",
};

/** The bar's name for a page: its own name when it fits, else its short name, else its own name cut with "…". */
export function barLabel(id: string, label: string, max = BAR_LABEL_MAX): string {
  const name = label.trim();
  if (name.length <= max) return name;
  const short = BAR_SHORT[id];
  if (short && short.length <= max) return short;
  return `${name.slice(0, max - 1).trimEnd()}…`;
}
