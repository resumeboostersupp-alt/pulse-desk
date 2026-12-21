// Per-tab freshness for /api/health (fresh1, owner 2026-12-14: "make sure all data is being displayed accurately and
// updating in real time"). Pure: which stored source stands behind each tab's main figure blocks, how often it is
// expected to change, and one level per tab from the ages health reads. The audit behind this map is
// research/fresh1-audit.md.
//
// Only sources the COLLECTOR writes on a schedule are listed: an age is then a fact about the site. Stores a page
// refreshes when it is viewed (stored answers "page:*", per-symbol tapes) are left out, because their age only says when
// someone last looked. Levels follow the site's one rule (freshness.ts): fresh within the cadence, amber past one, red
// past three. A source health could not read (no row yet, a key renamed) is "unknown", never red: it is listed so the
// map can be mended, not raised as an alarm.
//
// rt2 (2026-12-19, from ops1's findings): a timed source gets half a cadence of grace (a half-hourly list read 33
// minutes after its write is not late: the next write is due, not missed), and a source tied to one market counts only
// that market's open time (market-hours.ts: US equities, CME futures, FX Sunday to Friday; crypto always), so a closed
// market is never amber or red.
import { freshLevel, worseLevel, type FreshLevel } from "./freshness.ts";
import { marketOpen, openMsBetween, type Market } from "./market-hours.ts";
import { lastClosedSession, sessionsBetween } from "./nyse-calendar.ts";
import type { Tab } from "./nav.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * Where an age comes from:
 *   feed     a kept feed (kv "feed:…" and section keys), judged by its own rule's cadence (feed-classes.ts)
 *   kv       any other kv row, by its write time (the kv table's "at")
 *   prices   the newest stored price (price_points)
 *   bets     one exchange's newest stored bet (bets.seen_at)
 *   scan     the newest stored stock session (screen_days)
 * Cadence: ms, or "session" for a store written once after each NYSE close (judged by sessions missed, so a weekend
 * or a holiday is never late).
 */
export type FreshSource =
  | { label: string; kind: "feed"; key: string; market?: Market }
  | { label: string; kind: "kv"; key: string; cadence: number | "session"; market?: Market }
  | { label: string; kind: "prices"; cadence: number }
  | { label: string; kind: "bets"; venue: "kalshi" | "polymarket"; cadence: number }
  | { label: string; kind: "scan"; cadence: "session" };

const kv = (label: string, key: string, cadence: number | "session"): FreshSource => ({ label, kind: "kv", key, cadence });
const feed = (label: string, key: string, market?: Market): FreshSource => ({ label, kind: "feed", key, ...(market ? { market } : {}) });
const PRICES: FreshSource = { label: "Stored prices", kind: "prices", cadence: 90 * MIN };
// tabs17 (2026-12-20): the price board's kv copy (board-quotes:v1:all) is NOT on this map. Only a page view writes it
// (the fast lane, inside the database window; market.functions.ts wideBoard), and every page reads the board live when
// the copy is over a minute old, so its age says when someone last looked, not how old a shown price is. On Sunday
// 2026-12-20 it read "2 h old, expected every 30 min" and turned nine tabs red (and spent the "data is fresh" service
// level's budget) while every price on them was live. The collector's stored prices (price_points, every run, all four
// kinds) stand behind those tabs instead.
const SCAN: FreshSource = { label: "Nightly stock scan", kind: "scan", cadence: "session" };
// The bet lists are refreshed twice an hour by the collector (unchanged by fresh1).
const KALSHI: FreshSource = { label: "Kalshi list", kind: "bets", venue: "kalshi", cadence: 30 * MIN };
const POLY: FreshSource = { label: "Polymarket list", kind: "bets", venue: "polymarket", cadence: 30 * MIN };
// jobs1 (2026-12-20): the table the Options tab leads with is Alpaca's (options-big.server.ts), rewritten on every
// collector pass and each stock re-read at most every 2 hours in market hours. Nasdaq's "options-flow-today", watched
// here before, stopped when Nasdaq refused the site on 2026-12-08 and reads red for ever though the tab was current.
const BIG_CALLS: FreshSource = { label: "Big and unusual calls", kind: "kv", key: "options-big-today", cadence: 2 * HOUR, market: "us-equity" };

export const TAB_SOURCES: Readonly<Partial<Record<Tab, readonly FreshSource[]>>> = {
  today: [PRICES, kv("Today's signals", "signals1-today", "session"), kv("Buying windows", "buying-windows", "session"), kv("Today's board", "board-today", "session")],
  buy: [KALSHI, POLY, kv("Big movers to watch", "explosive4-view", "session"), SCAN],
  board: [kv("Today's board", "board-today", "session"), kv("Alerts", "alerts-today", "session")],
  windows: [kv("Buying windows", "buying-windows", "session")],
  equity: [PRICES, SCAN],
  crypto: [PRICES, feed("Options volatility (Deribit)", "feed:deribit-vol"), feed("Bitcoin network", "feed:mempool-network")],
  futures: [PRICES, feed("Yield and futures curves", "feed:macro-fin-curve", "cme")],
  fx: [PRICES, feed("Central-bank rates (Fed H.10)", "feed:sweep-h10")],
  commodities: [feed("Commodity prices", "feed:commod-prices", "cme"), feed("Futures curves", "feed:commod-curve", "cme"), feed("Positioning (CFTC)", "feed:commod-cftc")],
  strategic: [kv("Strategic materials prices", "strategic:prices", DAY)],
  live: [PRICES],
  markets: [PRICES, SCAN],
  screener: [SCAN, kv("Screen everything", "screen-all", "session")],
  cheap: [kv("Under $10 lists", "under10-wide-view", "session"), kv("Short squeeze watch", "squeeze-watch", "session"), kv("Most likely to move big", "explosive4-view", "session")],
  exploder: [kv("Today's 10", "explosive-today-view", "session"), kv("Explosive board", "explosive-board", "session"), kv("Most likely to move big", "explosive4-view", "session"), kv("Breakout radar", "breakout-radar", "session")],
  catalysts: [kv("Catalyst calendar", "catalysts5-calendar", "session")],
  spikes: [kv("Volume spikes", "spikes", "session")],
  swing: [kv("Swing ranking", "swing2-today", "session"), kv("Bollinger squeeze", "bb-squeeze", "session")],
  dividends: [kv("Dividends", "dividends-view", "session")],
  setups: [kv("Chart patterns", "setups", "session")],
  options: [kv("Options activity", "options-board", "session"), BIG_CALLS, feed("Crypto options (Deribit)", "feed:deribit-options-summary")],
  // media7 (2026-12-20): the news pipeline's group rows (news-pipeline.server.ts), moved whenever a source of the group
  // reads; the press wires read every few minutes and the ten regulator feeds every one to six hours between them.
  events: [feed("AI attention (Hugging Face)", "feed:hf-trending"), kv("Press-release wires (news pipeline)", "feed:news-press", HOUR), kv("Regulator notices (news pipeline)", "feed:news-regulator", 3 * HOUR)],
  macro: [feed("Treasury curve", "feed:macro-tsy-curve"), feed("Secured rates (NY Fed)", "rates-extra:nyfed-secured")],
  econ: [feed("Release calendar", "feed:econ-calendar"), feed("Fed path", "feed:fed-path")],
  bets: [KALSHI, POLY],
  kalshi: [KALSHI],
  polymarket: [POLY, feed("Price history", "feed:polymarket-history")],
  weather: [KALSHI, feed("Airport reports (METAR)", "weather-live:metar"), feed("Weather alerts (NWS)", "feed:nws-alerts")],
  politics: [KALSHI, POLY, feed("Politics price history", "feed:politics-history"), feed("Polls (VoteHub)", "feed:votehub-polls")],
  nfl: [KALSHI, kv("NFL schedule and players (nflverse)", "nfl-desk-core", 6 * HOUR)],
  props: [KALSHI],
  sports: [KALSHI, POLY],
  holdings: [PRICES],
  desk: [PRICES],
  report: [kv("Daily check", "daily-health", DAY)],
};

/** What health read: ages in ms by source id (sourceId); null or missing when it could not be read. */
export type AgeBook = {
  now: number;
  /** ms of the newest write, by sourceId. */
  at: ReadonlyMap<string, number | null>;
  /** Kept feeds' own cadence in ms (feed-cadence.ts judged them), by key. */
  feedEveryMs?: ReadonlyMap<string, number | null>;
};

/** The id an age is filed under: "kv:<key>", "feed:<key>", "prices", "bets:<venue>", "scan". */
export function sourceId(s: FreshSource): string {
  switch (s.kind) {
    case "kv":
      return `kv:${s.key}`;
    case "feed":
      return `feed:${s.key}`;
    case "bets":
      return `bets:${s.venue}`;
    default:
      return s.kind;
  }
}

/** Every kv key the map reads (one query in health). */
export function kvKeys(): string[] {
  const out = new Set<string>();
  for (const list of Object.values(TAB_SOURCES)) for (const s of list ?? []) if (s.kind === "kv") out.add(s.key);
  return [...out].sort();
}

/** Sessions a once-per-close store has missed: 0 when it holds the newest closed session (allowing `graceMin` after the close for the nightly run). */
export function sessionsMissed(at: number, now: number, graceMin = 6 * 60): number {
  const covered = lastClosedSession(at, 0);
  const expected = lastClosedSession(now, graceMin);
  return sessionsBetween(covered, expected);
}

/**
 * fresh1 (owner 2026-12-21: "We must ensure no staleness"): `cadences` is how many of its own cadences old the figure is
 * (open market time only for a market's source; closes missed, plus the one being waited on, for a once-per-close
 * store), so the staleness alarm can say "more than two cadences late" without re-judging.
 */
export type BlockFreshness = { label: string; id: string; level: FreshLevel | "unknown"; ageMin: number | null; cadence: string; text: string; cadences?: number | null; session?: boolean };
export type TabFreshness = { tab: Tab; level: FreshLevel | "unknown"; blocks: BlockFreshness[]; text: string };

const ageWords = (min: number) => (min < 90 ? `${Math.round(min)} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`);
const cadenceWords = (c: number | "session") => (c === "session" ? "each close" : `every ${ageWords(c / MIN)}`);

/** Half a cadence of grace before a timed source is late. */
export const GRACE_CADENCES = 0.5;
const MARKET_WORDS: Record<Market, string> = { "us-equity": "US stocks", cme: "futures", fx: "currencies", crypto: "crypto" };

/** One block's level from what health read. */
export function judgeBlock(s: FreshSource, book: AgeBook): BlockFreshness {
  const id = sourceId(s);
  const at = book.at.get(id);
  const cadence: number | "session" | null = s.kind === "feed" ? (book.feedEveryMs?.get(s.key) ?? null) : s.cadence;
  const cw = cadence == null ? "its own cadence" : cadenceWords(cadence);
  if (at == null || !Number.isFinite(at)) return { label: s.label, id, level: "unknown", ageMin: null, cadence: cw, text: `${s.label}: no stored time found.` };
  const ageMs = Math.max(0, book.now - at);
  const ageMin = Math.round(ageMs / MIN);
  let level: FreshLevel;
  if (cadence === "session") {
    const missed = sessionsMissed(at, book.now);
    // One missed close is one cadence late (amber); three or more is red, the same rule as a timed cadence.
    level = freshLevel(missed + 1, 1);
    return { label: s.label, id, level, ageMin, cadence: cw, cadences: missed, session: true, text: `${s.label}: written ${ageWords(ageMin)} ago, expected ${cw}${missed ? `; ${missed} close${missed === 1 ? "" : "s"} missed` : ""}.` };
  }
  // Only the market's open time counts, and half a cadence of grace (GRACE_CADENCES) before amber.
  const market = "market" in s ? s.market : undefined;
  const counted = market ? openMsBetween(market, at, book.now) : ageMs;
  level = cadence == null ? "fresh" : freshLevel(Math.max(0, counted - GRACE_CADENCES * cadence), cadence);
  const shut = market && !marketOpen(market, book.now) ? ` (${MARKET_WORDS[market]} closed now)` : "";
  const cadences = cadence == null ? null : Math.round((counted / cadence) * 10) / 10;
  return { label: s.label, id, level, ageMin, cadence: cw, cadences, text: `${s.label}: ${ageWords(ageMin)} old, expected ${cw}${shut}.` };
}

/** Every tab's level: the worst of its blocks; unknown blocks do not lower it unless nothing is known. */
export function judgeTabs(book: AgeBook): { level: FreshLevel; tabs: TabFreshness[]; text: string; unknown: number } {
  const tabs: TabFreshness[] = [];
  let overall: FreshLevel = "fresh";
  let unknown = 0;
  for (const [tab, list] of Object.entries(TAB_SOURCES) as Array<[Tab, readonly FreshSource[]]>) {
    const blocks = list.map((s) => judgeBlock(s, book));
    const known = blocks.filter((b) => b.level !== "unknown");
    unknown += blocks.length - known.length;
    const level: FreshLevel | "unknown" = known.length ? known.reduce<FreshLevel>((w, b) => worseLevel(w, b.level as FreshLevel), "fresh") : "unknown";
    if (level !== "unknown") overall = worseLevel(overall, level);
    const late = blocks.filter((b) => b.level === "amber" || b.level === "red");
    tabs.push({ tab, level, blocks, text: level === "unknown" ? "No stored time found for this tab's sources." : late.length ? late.map((b) => b.text).join(" ") : `All ${known.length} of its stored sources are within their cadence.` });
  }
  const red = tabs.filter((t) => t.level === "red").map((t) => t.tab);
  const amber = tabs.filter((t) => t.level === "amber").map((t) => t.tab);
  const text = `${tabs.length} tabs checked: ${tabs.length - red.length - amber.length} fresh${amber.length ? `, late (amber): ${amber.join(", ")}` : ""}${red.length ? `, stale (red): ${red.join(", ")}` : ""}${unknown ? `; ${unknown} source${unknown === 1 ? "" : "s"} with no stored time` : ""}.`;
  return { level: overall, tabs, text, unknown };
}

/**
 * rt2 (owner 2026-12-19: "This needs to update continuously to make sure all of our data is up to date"): every late
 * source once, with the tabs it stands behind, for the health alert (one item, and one GitHub issue when red, per
 * source rather than per tab). A closed market's source is never here (judgeBlock counts open time only).
 */
export function lateSources(tabs: readonly TabFreshness[]): Array<{ id: string; label: string; level: "amber" | "red"; tabs: string[]; text: string }> {
  const by = new Map<string, { id: string; label: string; level: "amber" | "red"; tabs: string[]; text: string }>();
  for (const t of tabs) {
    for (const b of t.blocks) {
      if (b.level !== "amber" && b.level !== "red") continue;
      const x = by.get(b.id) ?? { id: b.id, label: b.label, level: b.level, tabs: [], text: b.text };
      if (b.level === "red") x.level = "red";
      x.tabs.push(t.tab);
      by.set(b.id, x);
    }
  }
  return [...by.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** More than this many of its own cadences without a write raises the staleness alarm (fresh1, owner 2026-12-21). */
export const ALARM_CADENCES = 2;

export type StaleAlarm = { id: string; label: string; cadences: number; tabs: string[]; text: string };

/**
 * fresh1: every figure more than ALARM_CADENCES of its own cadences behind (a once-per-close store: two or more closes
 * missed), once per source with the tabs it stands behind. Between amber (past one cadence and the half-cadence grace)
 * and red (past three and a half), so the owner hears of it before the tab turns red. A closed market's source never
 * counts, because only its open time does (judgeBlock).
 */
export function staleAlarms(tabs: readonly TabFreshness[]): StaleAlarm[] {
  const by = new Map<string, StaleAlarm>();
  for (const t of tabs) {
    for (const b of t.blocks) {
      if (b.cadences == null || b.level === "unknown") continue;
      const session = b.session === true;
      if (session ? b.cadences < ALARM_CADENCES : b.cadences <= ALARM_CADENCES) continue;
      const x = by.get(b.id) ?? { id: b.id, label: b.label, cadences: b.cadences, tabs: [], text: "" };
      x.tabs.push(t.tab);
      x.text = session ? `${b.label}: ${b.cadences} closes missed (expected each close), more than two cadences late. ${b.text}` : `${b.label}: ${b.cadences} cadences old (expected ${b.cadence}), more than two cadences late. ${b.text}`;
      by.set(b.id, x);
    }
  }
  return [...by.values()].sort((a, b) => b.cadences - a.cadences || a.id.localeCompare(b.id));
}

/** The alarm's one sentence for the health report and the nightly check. */
export function staleAlarmText(alarms: readonly StaleAlarm[]): string {
  if (!alarms.length) return "No figure is more than two of its own cadences late.";
  const head = alarms.slice(0, 4).map((a) => `${a.label} (${a.tabs.join(", ")})`).join("; ");
  return `${alarms.length} figure source${alarms.length === 1 ? " is" : "s are"} more than two cadences late: ${head}${alarms.length > 4 ? `; and ${alarms.length - 4} more` : ""}.`;
}
