// proof1 (register 2027-01-01-proof1-what-happened-to-our-picks): every list on which the site names a stock to buy or to
// watch for a big move, how its names are stored, and who saw it. Pure: nothing here knows a price after a pick or how a test is going.
import { armGroups, type SetupRec } from "../under10-setup.ts";

export const PROOF_ID = "2027-01-01-proof1-what-happened-to-our-picks";
/** The last session whose stock BUYs were shown by the older rule; the stricter one is shown from 2026-12-28 (buys6), for the session before it on. */
export const OLDER_SHOWN_TO = "2026-12-24";

/** One stock as the list named it: its ticker in the page's spelling, and the price kept with it (null: none was kept). */
export type Named = readonly [symbol: string, price: number | null];
export type Seen = "shown" | "background";
export type List = {
  id: string; name: string; /** What the page calls a stock on it. */ words: string;
  seen: Seen; /** Shown up to this session only, a background record after it. */ shownTo?: string;
  /** How often a list is written. */ every: "session" | "week" | "month";
  /** Where the rows are: stored records (`kind`, one row a session or one a stock), or the copies this round begins to keep. */
  from: { kind: string; each: "list" | "stock"; subject?: string } | { copy: true };
  /** The names in one stored row's text. `subject`: the row's own subject, for a list stored a stock a row. */
  names: (detail: Detail, subject: string, quoted: number | null) => Named[];
  /** A stored row under the same name that is not this list's (an earlier version's): it is no written list. */ notThis?: (detail: Detail) => boolean;
  /** Open tests that hold the list. */ tests: readonly string[];
  /** What is gone for good, in plain words; "" when nothing is. */ lost: string;
};
export type Detail = Record<string, unknown>;

export const page = (s: string): string => s.trim().toUpperCase().replace(/[./]/g, "-");
const price = (x: unknown): number | null => (x != null && Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : null);
const rows = (d: Detail, field: string): unknown[][] => (Array.isArray(d[field]) ? (d[field] as unknown[]).filter(Array.isArray) as unknown[][] : []);
/** Rows [symbol, ...] of `field`, the price at place `at`, those `keep` lets through. */
const from = (field: string, at: number | null, keep: (r: unknown[]) => boolean = () => true) => (d: Detail): Named[] =>
  rows(d, field).filter(keep).map((r) => [page(String(r[0])), at == null ? null : price(r[at])] as const);
const symbols = (field: string) => (d: Detail): Named[] => (Array.isArray(d[field]) ? (d[field] as unknown[]).map((s) => [page(String(s)), null] as const) : []);
const REASONS = "The reasons a row gave on the page were not kept.";

export const LISTS: readonly List[] = [
  // ---- the stock BUY
  { id: "buy", name: "Stock BUY", words: "BUY, Leans up", seen: "shown", every: "session", from: { copy: true }, names: from("names", 1), tests: ["2026-12-27-buys1-strict-buy-forward"],
    lost: "Only the last four sessions stand in the store; each new one pushes the oldest out. What is not copied in time is gone." },
  { id: "buy-older-large", name: "Stock BUY by the older rule, companies of $1 billion or more", words: "BUY or STRONG BUY", seen: "shown", shownTo: OLDER_SHOWN_TO, every: "session",
    from: { kind: "signals1-day", each: "list" }, names: from("rows", 3, (r) => r[1] === "buy"), tests: ["2026-12-14-signals1-indicator-rule-forward", "2026-12-22-ratings4-buy-challengers-forward"], lost: `BUY and STRONG BUY are not told apart in the record. ${REASONS}` },
  { id: "buy-older-rest", name: "Stock BUY by the older rule, every other listing", words: "BUY or STRONG BUY", seen: "shown", shownTo: OLDER_SHOWN_TO, every: "session",
    from: { kind: "screener2-wide-day", each: "list" }, names: from("rows", 3, (r) => Number(r[2]) > 0), tests: ["2026-12-20-screener2-wide-indicator-forward"], lost: REASONS },
  { id: "strict-record", name: "The stricter BUY's own record", words: "not shown", seen: "background", every: "session", from: { kind: "buys1-strict-day", each: "list" }, names: from("names", 1), tests: ["2026-12-27-buys1-strict-buy-forward"], lost: "" },
  // ---- lists built on the BUY
  { id: "best", name: "Best buys, first ten", words: "Best buys", seen: "shown", every: "session", from: { copy: true }, names: from("names", 1), tests: [], lost: "The order on the page since 28 December was worked out when the page was opened and never kept." },
  { id: "best-older", name: "Best buys by the older rule, first ten", words: "Best buys", seen: "shown", shownTo: OLDER_SHOWN_TO, every: "session", from: { kind: "screener4-best-day", each: "list" }, names: from("top", 3), tests: ["2026-12-21-screener4-best-buys-forward"], lost: REASONS },
  { id: "opps", name: "Opportunities, two or more readings agree", words: "Opportunities", seen: "shown", every: "session", from: { copy: true }, names: from("names", 1), tests: [], lost: "As Best buys: never kept since 28 December." },
  { id: "opps-older", name: "Opportunities by the older rule", words: "Opportunities", seen: "shown", shownTo: OLDER_SHOWN_TO, every: "session", from: { kind: "screener3-opps-day", each: "list" }, names: from("rows", 3, (r) => Number(r[1]) >= 2), tests: ["2026-12-20-screener3-opportunities-forward"], lost: "" },
  { id: "value", name: "Undervalued, passes the value check", words: "passes the value check", seen: "shown", every: "session", from: { copy: true }, names: from("names", 1), tests: [], lost: "The list is written over each session. Its first days, from 14 December, are gone but for the month's record." },
  { id: "value-month", name: "Undervalued, the month's record (top fifth)", words: "passes the value check", seen: "shown", every: "month", from: { kind: "value1-month", each: "list" },
    names: (d) => { const at = new Map(rows(d, "names").map((r) => [String(r[0]), price(r[4])])); return (Array.isArray(d.top) ? (d.top as unknown[]) : []).map((s) => [page(String(s)), at.get(String(s)) ?? null] as const); }, tests: ["2026-12-14-value1-value-score-forward"], lost: "" },
  { id: "model", name: "Model rating, leans up", words: "Leans up", seen: "shown", every: "session", from: { kind: "learn1-wl-day", each: "list" }, names: from("rows", 4, (r) => Number(r[3]) > 0), tests: ["2026-12-14-learn1-wl-model-forward"], lost: "" },
  { id: "formula", name: "Best buys, the formula's ten", words: "the formula's top ten", seen: "shown", every: "session", from: { kind: "learn5-formula-day", each: "list" }, names: from("top", 4), tests: ["2026-12-21-signals1-best-buys-formula-challenger"], lost: "" },
  // ---- big movers
  { id: "board", name: "Explosive board, all three parts lined up", words: "fuel, spark and confirmation", seen: "shown", every: "session", from: { kind: "explosive-board-day", each: "list" }, names: from("arm", 2), notThis: (d) => d.version === "board-v1", tests: ["2026-12-08-explosive-board-forward-v2"], lost: "Which parts a row had was not kept. The first version's one session (7 December) is not part of this list." },
  { id: "explosive-ten", name: "Explosive, Today's 10", words: "Most likely to move big, either way", seen: "shown", every: "session", from: { kind: "explosive-top-day", each: "list" }, names: symbols("model10"), tests: ["2026-12-12-explosive-top10-forward", "2026-12-08-explosive4-forward", "2026-12-08-picks-movers-forward"], lost: `The price shown was not kept with the list. ${REASONS}` },
  { id: "explosive-rest", name: "The other scored names of the same model", words: "a chance of a big move, either way", seen: "background", every: "session", from: { kind: "explosive4-day", each: "list", subject: "stocks" },
    names: (d) => rows(d, "rows").sort((a, b) => Number(b[2]) - Number(a[2]) || (String(a[0]) < String(b[0]) ? -1 : 1)).slice(10).map((r) => [page(String(r[0])), null] as const), tests: ["2026-12-08-explosive4-forward", "2026-12-08-explosive4-implied-forward", "2026-12-14-explosive-closes-only"], lost: "No price kept with the list." },
  // ---- swings and cheap stocks
  { id: "swing-top", name: "Swing, the top 20", words: "the strongest of the combined ranking", seen: "shown", every: "session", from: { kind: "swing2-top20-day", each: "list" }, names: from("rows", 3, (r) => Number(r[1]) === 1), tests: ["2026-12-08-sw2-ensemble-forward", "2026-12-12-sw2-ensemble-forward-v2"], lost: REASONS },
  { id: "swing-setups", name: "Swing setups, five families", words: "a setup", seen: "shown", every: "session", from: { kind: "swing-setups-day", each: "list" }, names: from("rows", 2), tests: ["2026-12-08-swing-setups-forward"], lost: "" },
  { id: "under10-ten", name: "Under $10, Today's 10", words: "the strongest runs of the cheap group", seen: "shown", every: "session", from: { kind: "cheap-b", each: "stock" }, names: (d, subject, quoted) => (Number(d.rank) <= 10 ? [[page(subject), price(d.close) ?? price(quoted)]] : []), tests: ["2026-12-02-cheap-growth-forward"], lost: "" },
  { id: "under10-fifth", name: "Under $10, the setup's top fifth", words: "most parts of the setup for it", seen: "shown", every: "session", from: { kind: "under10-setup-day", each: "list" },
    names: (d) => { const at = new Map(rows(d, "rows").map((r) => [String(r[0]), price(r[1])])); return armGroups(d as unknown as SetupRec).top.map((s) => [page(s), at.get(s) ?? null] as const); }, tests: ["2026-12-13-under10-setup-forward"], lost: "" },
  // ---- by the month
  { id: "picks", name: "Model picks score, the month's BUY list", words: "the month's picks", seen: "shown", every: "month", from: { kind: "picks-buy", each: "stock" }, names: (_d, subject, quoted) => [[page(subject), price(quoted)]], tests: ["2026-12-08-picks-stocks-monthly-forward"], lost: "" },
  { id: "strongest", name: "Top-ranked stocks, monthly", words: "the month's strongest tenth", seen: "shown", every: "month", from: { kind: "model-portfolio", each: "list", subject: "holdings" }, names: symbolsOfWeights, tests: [], lost: "The price shown was not kept with the list." },
  // ---- kept for a test, shown nowhere
  { id: "growers", name: "The ten fastest growers", words: "not shown", seen: "background", every: "week", from: { kind: "buys7-accel-list", each: "list" }, names: from("names", 1), tests: ["2026-12-28-buys7-ten-fastest-forward-60", "2026-12-28-buys7-ten-fastest-forward-120"], lost: "" },
  { id: "steady", name: "The steadier list", words: "not shown", seen: "background", every: "session", from: { kind: "buys13-steady-day", each: "list" }, names: from("rows", 1, (r) => Number(r[3]) > 0), tests: ["2026-12-28-buys13-steady-buy-forward"], lost: "" },
];
function symbolsOfWeights(d: Detail): Named[] { return rows(d, "weights").map((r) => [page(String(r[0])), null] as const); }

/** Was this session of the list on a page? */
export const wasShown = (l: Pick<List, "seen" | "shownTo">, day: string): boolean => l.seen === "shown" && (l.shownTo == null || day <= l.shownTo);
export const listOf = (id: string): List | undefined => LISTS.find((l) => l.id === id);
/** The lists copied from now on, in the order they are read. The last three stand in a record already: the copy adds the price and the reasons. */
export const COPIED = ["buy", "best", "opps", "value", "explosive-ten", "board", "swing-top"] as const;
export type CopiedId = (typeof COPIED)[number];

/** Buying windows are stored one opening a row, so each row is a pick of its own and no stay is worked out. */
export const WINDOWS = { kind: "buying-window", name: "Buying windows", tests: ["2026-12-07-buying-windows-forward", "2026-12-07-buying-windows-tiers-forward"] } as const;
