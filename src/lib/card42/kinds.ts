// card42: every kind of bet that has a money test or waits for one, with the figures of its own register entry: the one day its
// results are read, the last day a bet of it counts, and how many cases on how many days it needs. Nothing here is a figure of its
// own: the days and bars come from the files the judges read, and kinds.test.ts holds them to the entries' words. Pure.
import { COIN_CARDS_ID, COIN_JUDGE } from "../card1/ids.ts";
import { LINE_CARDS_ID, LINE_JUDGE } from "../card2/ids.ts";
import { BUYS_ID as BTC15_ID, JUDGE as BTC15_JUDGE } from "../card5/ids.ts";
import { NBA_CARDS_ID, NBA_JUDGE } from "../card7/ids.ts";
import { JUDGE_BAR as NFL_BAR, RECORD_ID as NFL_ID, RECORD_JUDGE as NFL_JUDGE } from "../card8/ids.ts";
import { RECORD_ID as MLB_ID, RECORD_JUDGE as MLB_JUDGE } from "../card10/ids.ts";
import { WX_CARDS_ID, WX_JUDGE } from "../card13/ids.ts";
import { BUYS_ID, CARDS_ID, JUDGE } from "../kpm157/kinds.ts";

export type KindId = "hockey" | "coins" | "weather" | "nba" | "lines" | "buys" | "leans" | "btc15" | "nfl" | "mlb";
export type Part = { part: string; name: string; units: number; days: number; /** the day its results are read */ on: string; /** the last day a bet of it may fall on */ by: string };
/** The parts of a year in which such bets exist, month and day, and how full they are beside the main season (1). Guesses of research/card15/assume.json; football's playoffs are thinner here. */
export type Season = ReadonlyArray<readonly [from: string, to: string, weight: number]>;
export type Kind = {
  id: KindId; name: string; entry: string;
  /** cards: practice cards, judged on their own money. closed: cards are prepared, and only our chance is being tested. record: no card at all. */
  sort: "cards" | "closed" | "record";
  unit: string; season: Season; parts: readonly Part[];
};

const YEAR: Season = [["01-01", "12-31", 1]];
type Bars = { on: string; eventBy: string; units: number; days: number };
const of = (j: Bars, parts: ReadonlyArray<readonly [string, string]>): Part[] => parts.map(([part, name]) => ({ part, name, units: j.units, days: j.days, on: j.on, by: j.eventBy }));

export const KINDS: readonly Kind[] = [
  { id: "hockey", name: "Hockey", entry: CARDS_ID, sort: "cards", unit: "games", season: [["10-05", "04-15", 1], ["04-17", "06-15", 0.25]], parts: of(JUDGE, [["spread-before", "winning by how much, before the game"], ["winner-live", "who wins, during the game"], ["total-live", "goals in all, during the game"], ["long-shot", "long shots"]]) },
  { id: "coins", name: "Bitcoin and Ether", entry: COIN_CARDS_ID, sort: "cards", unit: "cards", season: YEAR, parts: of(COIN_JUDGE, [["coin-day", "over 20 cents"], ["coin-long-shot", "long shots"]]) },
  { id: "weather", name: "Weather long shots", entry: WX_CARDS_ID, sort: "cards", unit: "cards", season: YEAR, parts: of(WX_JUDGE, [["wx-long-shot", "long shots on the day's high"]]) },
  { id: "nba", name: "NBA", entry: NBA_CARDS_ID, sort: "cards", unit: "games", season: [["10-20", "04-11", 1], ["04-17", "06-20", 0.3]], parts: of(NBA_JUDGE, [["nba-winner", "who wins"], ["nba-spread", "winning by how much"], ["nba-total", "points in all"], ["nba-long-shot", "long shots"]]) },
  { id: "lines", name: "Bookmakers' odds", entry: LINE_CARDS_ID, sort: "cards", unit: "games", season: [["09-05", "06-15", 1]], parts: of(LINE_JUDGE, [["line-winner", "who wins, over 20 cents"], ["line-long-shot", "long shots"]]) },
  { id: "buys", name: "BUYs on the boards", entry: BUYS_ID, sort: "record", unit: "questions", season: YEAR, parts: of(JUDGE, [["fair", "an outside chance"], ["cross", "both sides across the two exchanges"], ["ladder", "an easier question cheaper than a harder one"]]) },
  { id: "leans", name: "Leans in Best bets", entry: BUYS_ID, sort: "record", unit: "questions", season: YEAR, parts: of(JUDGE, [["leans", "from place 21 on"]]) },
  { id: "btc15", name: "Bitcoin in 15 minutes", entry: BTC15_ID, sort: "record", unit: "pretend buys", season: YEAR, parts: [{ part: "btc15", name: "all buys on paper", units: BTC15_JUDGE.buys, days: BTC15_JUDGE.days, on: BTC15_JUDGE.on, by: "2027-06-30" }] },
  { id: "nfl", name: "Football (NFL)", entry: NFL_ID, sort: "closed", unit: "games", season: [["09-06", "01-10", 1], ["01-11", "02-10", 0.2]], parts: (["winner", "spread", "total"] as const).map((k) => ({ part: `nfl-${k}`, name: { winner: "who wins", spread: "winning by how much", total: "points in all" }[k], units: NFL_JUDGE[k].games, days: NFL_BAR.days, on: NFL_JUDGE[k].on, by: NFL_JUDGE[k].through })) },
  { id: "mlb", name: "Baseball (MLB)", entry: MLB_ID, sort: "closed", unit: "games", season: [["03-24", "10-31", 1]], parts: (["winner", "spread", "total"] as const).map((k) => ({ part: `mlb-${k}`, name: { winner: "who wins", spread: "winning by how much", total: "runs in all" }[k], units: MLB_JUDGE.games, days: MLB_JUDGE.days, on: MLB_JUDGE.on, by: MLB_JUDGE.through })) },
];
/** The first day one of a kind's parts is read. */
export const dayOf = (k: Kind): string => k.parts.map((p) => p.on).sort()[0];
/** In order of the day; on one day in the order above. */
export const byDay = (ks: readonly Kind[] = KINDS): Kind[] => ks.map((k, i) => ({ k, i })).sort((a, b) => (dayOf(a.k) < dayOf(b.k) ? -1 : dayOf(a.k) > dayOf(b.k) ? 1 : a.i - b.i)).map((x) => x.k);
