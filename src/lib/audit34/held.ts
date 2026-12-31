// audit34: which open tests still hold a contract, so that nobody but their own judges reads how it ended
// (register 2026-12-29-algo20-open-test-contracts-rule: "When it is not clear whether a contract is held, it is").
// A sort of contract is held while ANY test on its list has no verdict written down. A test entered later joins a list by its
// name (LATER). Pure: the register and the ledger's state are handed in.
import { looksOf, type Entry } from "../algo10/calendar.ts";

export type Sort = "any" | "props" | "weather" | "coins" | "nfl" | "mlb" | "sports" | "game";
/** Tests that hold contracts of every sort on both exchanges. */
const ANY = ["2026-12-08-sig-08-longshot-by-category-horizon", "2026-12-07-pm-source-vs-mid-forward", "2026-12-08-kalshi-dear-maker-tapes-forward", "2026-12-08-favourite-longshot-bands-forward", "2026-12-14-bets5-verdict-forward", "2026-12-19-bets6-ladder-forward", "2026-12-20-bets8-history-v2-forward", "2026-12-08-picks-bets-forward", "2026-12-12-bet-outside-view-forward", "2026-12-30-kpm156-outside-view-v2-forward", "2026-12-12-bestbets-lockin-forward", "2026-12-12-bestbets-outside-forward", "2026-12-12-bestbets-model-forward", "2026-12-12-bestbets-saving-forward", "2026-12-12-bestbets-divergence-forward", "2026-12-31-kpm157-shown-buys-forward"];
const GAMES = ["2026-12-08-sig-05-sportsbook-consensus-vs-exchange", "2026-12-08-bm-flags-sports-forward", "2026-12-30-algo29-score-buys-nhl-forward", "2026-12-30-algo29-before-start-nhl-forward", "2026-12-31-kpm159-practice-cards-forward", "2026-12-31-kpm166-game-lines-forward", "2026-12-31-card7-nba-cards-forward", "2026-12-31-card2-line-cards-forward"];
export const HOLDERS: Readonly<Record<Sort, readonly string[]>> = {
  any: ANY,
  props: [...ANY, "2026-12-28-algo6-props-shape-forward", "2026-12-28-bp13-props-after-fees-forward"],
  weather: [...ANY, "2026-12-28-algo5-weather-width-forward", "2026-12-28-algo5-weather-which-model-forward", "2026-12-28-algo6-weather-joint-forward", "2026-12-28-bp13-weather-after-fees-forward", "2026-12-28-algo9-weather-morning-after-fees-forward", "2026-12-31-card13-weather-high-forward", "2026-12-31-card13-weather-cards-forward"],
  coins: [...ANY, "2026-12-08-sig-23-crypto-threshold-options-implied", "2026-12-08-bm-flags-crypto-forward", "2026-12-30-kpm158-coins-own-chance-forward", "2026-12-31-card1-coin-cards-forward", "2026-12-31-card5-btc15-after-fees-forward"],
  nfl: [...ANY, ...GAMES, "2026-12-30-algo29-score-buys-nfl-forward", "2026-12-30-algo29-before-start-nfl-forward", "2026-12-06-nfl-game-anchored-forward", "2026-12-31-card8-nfl-before-start-forward"],
  mlb: [...ANY, ...GAMES, "2026-12-31-card10-mlb-before-start-forward"],
  sports: [...ANY, ...GAMES],
  // A game whose league the name does not tell: held by the tests of every league.
  game: [...ANY, ...GAMES, "2026-12-30-algo29-score-buys-nfl-forward", "2026-12-30-algo29-before-start-nfl-forward", "2026-12-06-nfl-game-anchored-forward", "2026-12-31-card8-nfl-before-start-forward", "2026-12-31-card10-mlb-before-start-forward"],
};
/** An open forward test whose name says one of these holds that sort too, listed above or not. */
const LATER: Readonly<Record<Sort, RegExp>> = { any: /-(bets\d*|kpm\d+|picks-bets|bestbets)-.*-forward/, props: /-props-/, weather: /-weather-/, coins: /-(crypto|coins?|btc\d*)-/, nfl: /-nfl-/, mlb: /-mlb-/, sports: /-(sports|games?|nba|nhl)-/, game: /-(sports|games?|nba|nhl|nfl|mlb)-/ };
/** Their names say coin, their rows are coins and not bets on an exchange. */
const NOT_BETS = new Set(["2026-12-06-explosive-h8-crypto-flush-forward", "2026-12-07-crypto-orderflow-forward", "2026-12-07-crypto-drivers-forward", "2026-12-07-crypto-dev-forward", "2026-12-08-picks-coins-forward"]);
/** A record that is only described is never judged, so it holds nothing. */
const judged = (e: Entry) => !/^\s*none/i.test(String(e.passRule ?? ""));

/** The sort of a contract, from its ticker, subject and question. */
export function sortOf(b: { id: string; subject?: string; event?: string }): Sort {
  const words = `${b.id} ${b.event ?? ""}`, s = b.subject ?? "";
  if (/player prop/i.test(s) || /^KXNFL(REC|RSH|PASS|TD|ANYTD)/.test(b.id)) return "props";
  if (/\bNFL\b|KXNFL|\/nfl-|super bowl|pro football/i.test(words)) return "nfl";
  if (/\bMLB\b|KXMLB|\/mlb-|world series|pro baseball/i.test(words)) return "mlb";
  if (/weather|climate/i.test(s) || /^KX(HIGH|LOW|RAIN|SNOW|TEMP|GTEMP)/.test(b.id) || /temperature/i.test(b.event ?? "")) return "weather";
  if (/crypto|coin/i.test(s) || /^KX(BTC|ETH|SOL|XRP|DOGE)/.test(b.id) || /bitcoin|ethereum|\b(btc|eth|solana|xrp|dogecoin)\b/i.test(b.event ?? "")) return "coins";
  if (/^KX(NBA|NHL|NCAA|WNBA|EPL|MLS|UFC|ATP|WTA)/.test(b.id)) return "sports";
  if (/sport/i.test(s)) return "game";
  return "any";
}

export type Held = { open: string[]; /** the first day it can be free: the day after the last named look of the tests still open */ notBefore: string | null; /** open tests that name no last day */ noDay: string[] };
const next = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
export function heldBy(sort: Sort, entries: readonly Entry[], isOpen: (id: string) => boolean): Held {
  const on = new Set(HOLDERS[sort]);
  const mine = entries.filter((e) => (on.has(e.id) || (/-forward/.test(e.id) && !NOT_BETS.has(e.id) && judged(e) && LATER[sort].test(e.id))) && isOpen(e.id));
  const days = mine.map((e) => looksOf(e).map((l) => l.date).sort().at(-1) ?? null);
  const last = days.filter((d): d is string => d != null).sort().at(-1);
  return { open: mine.map((e) => e.id), notBefore: last ? next(last) : null, noDay: mine.filter((_, i) => days[i] == null).map((e) => e.id) };
}

/** Which entries have no verdict written down yet. */
export async function openTests(entries: readonly Entry[]): Promise<Set<string>> {
  const { verdictFor, verdictState } = await import("../test-ledger.ts");
  const out = new Set<string>();
  for (const e of entries) if (verdictState((await verdictFor(e.id, entries as Entry[])).verdict) === "open") out.add(e.id);
  return out;
}
export const bundledRegister = async (): Promise<Entry[]> => (JSON.parse((await import("../../../research/register.json?raw")).default as string) as { entries: Entry[] }).entries;
