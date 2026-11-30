// One plain reading for any market: which of the scored checks it passes
// right now. It answers "where does this stand?" without pretending to answer
// "will it go up?", which nothing on this site has been able to do.
//
// Three checks, each of which was scored elsewhere:
//   trend   above its own ten-month average (scored as a way to avoid deep falls)
//   list    on this month's strongest-tenth list, inside its window (a lead, not proven)
//   entry   how to place the order (scored per kind of market)
// The reading is the same for everyone looking at the page.
import type { TrendRow } from "./trend.ts";
import type { BuyWindow } from "./buy-window.ts";

export type CheckState = "pass" | "fail" | "na";
export type StatusCheck = { id: "trend" | "list" | "entry"; label: string; state: CheckState; short: string; detail: string };
export type MarketStatus = {
  /** clear: passes the trend check. caution: fails it. none: no check can be read. */
  tone: "clear" | "caution" | "none";
  headline: string;
  checks: StatusCheck[];
  /** The ten-month line and how far the live price is from it, as a fraction. null when it cannot be read. */
  line: number | null;
  room: number | null;
};

export type StatusInput = {
  kind: string;
  symbol: string;
  /** Finished month-end closes, oldest first. The running month is not in it. */
  monthCloses: number[];
  /** The latest price, live when the market is open. */
  price: number | null;
  /** This kind of market's scored result for the ten-month-average rule. */
  trend: TrendRow | undefined;
  /** On this month's strongest-tenth list, just dropped off it, or neither. Only stocks can be on it. */
  listed: { rank: number; of: number; months: number } | null;
  left: boolean;
  listKnown: boolean;
  window: BuyWindow | null;
  /** Whether the winners rule also held on complete data. */
  listConfirmed: boolean;
  /** True for the nine broad funds the ten-month rule was scored on with nothing missing. For anything else the trend reading is a description. */
  fund?: boolean;
  /** The fund rule's record, for the detail line: worst fall with and without it. */
  fundRecord?: { rule: number; always: number; from: string } | null;
  /** What scoring found about waiting for a lower price in this kind of market. */
  entry: "costs" | "pays" | "no difference" | null;
  /** The price with an even chance of filling in five sessions, when waiting has paid. */
  entryLevel?: string;
};

const pc = (x: number, d = 1) => `${Math.abs(x * 100).toFixed(d)}%`;

export function marketStatus(input: StatusInput): MarketStatus {
  const checks: StatusCheck[] = [];
  const closes = input.monthCloses;
  const line = closes.length >= 10 ? closes.slice(-10).reduce((a, b) => a + b, 0) / 10 : null;
  const room = line != null && input.price != null && input.price > 0 ? input.price / line - 1 : null;
  const t = input.trend;
  const cut = t ? Math.abs(t.always.worstFall) - Math.abs(t.trend.worstFall) : 0;
  const earned = !!t && cut >= 0.1 && t.trend.ratio >= t.always.ratio;

  // 1. Trend, read live against the line as it stood at the last month-end.
  if (line == null || room == null) {
    checks.push({ id: "trend", label: "Trend", state: "na", short: "Too little history", detail: "There are fewer than ten finished months of prices, so the ten-month average cannot be read." });
  } else {
    const above = room >= 0;
    const r = input.fundRecord;
    const record = input.fund
      ? r
        ? ` This is one of the nine broad funds the rule was scored on: holding each only while above that line cut the worst fall from ${pc(r.always, 0)} to ${pc(r.rule, 0)} since ${r.from.slice(0, 4)}, for about a point a year less in return.`
        : " This is one of the nine broad funds the rule was scored on."
      : ` For a single ${input.kind === "equity" ? "stock" : "market"} this is a description, not a tested rule: the ten-month rule passed on nine broad funds, where nothing is missing from the history.${t && earned ? ` On ${t.names} large surviving ${input.kind === "equity" ? "stocks" : "markets"} it also cut the worst fall, from ${pc(t.always.worstFall, 0)} to ${pc(t.trend.worstFall, 0)}, but that history leaves out the ones that failed.` : ""}`;
    checks.push({
      id: "trend",
      label: "Trend",
      state: above ? "pass" : "fail",
      short: above ? `${pc(room)} above its line` : `${pc(room)} below its line`,
      detail: `The price is ${pc(room)} ${above ? "above" : "below"} its ten-month average.${record} The rule itself reads month-end closes only; this is the live price against the line as it stood at the last month-end. The line is from prices as traded, without dividends added back, which is how this check was scored.`,
    });
  }

  // 2. The strongest-tenth list. Stocks only.
  if (input.kind !== "equity") {
    checks.push({ id: "list", label: "Strongest-tenth list", state: "na", short: "Stocks only", detail: "The strongest-tenth list ranks stocks. Nothing like it has been scored for this kind of market." });
  } else if (!input.listKnown) {
    checks.push({ id: "list", label: "Strongest-tenth list", state: "na", short: "No ranking stored", detail: "No ranking is stored yet, so the list cannot be read." });
  } else if (input.listed) {
    const w = input.window;
    const when = !w ? "" : w.state === "open" ? `, window open ${w.daysLeft} more day${w.daysLeft === 1 ? "" : "s"}` : w.state === "last" ? ", last day of its window" : w.state === "stale" ? ", list is past its window" : "";
    checks.push({
      id: "list",
      label: "Strongest-tenth list",
      state: w && w.state === "stale" ? "na" : "pass",
      short: `On it, rank ${input.listed.rank.toLocaleString()}${when}`,
      detail: `${input.symbol} is rank ${input.listed.rank.toLocaleString()} of ${input.listed.of.toLocaleString()} on this month's list, ${input.listed.months === 1 ? "new this month" : `${Math.min(input.listed.months, 13)} months running`}.${input.listConfirmed ? "" : " The list is a lead, not a proven edge: it held in this site's survivor-only history and showed no edge on complete data since 2001."}`,
    });
  } else if (input.left) {
    checks.push({ id: "list", label: "Strongest-tenth list", state: "fail", short: "Dropped off this month", detail: `${input.symbol} was on last month's list and is not on this one. Stocks that dropped off went on to do about what the average stock did.` });
  } else {
    checks.push({ id: "list", label: "Strongest-tenth list", state: "na", short: "Not on it", detail: `${input.symbol} is not among the past year's strongest tenth. That says nothing against it; most stocks are not.` });
  }

  // 3. How to enter, which is the one part of timing that was scored.
  if (input.entry === "costs") {
    checks.push({ id: "entry", label: "If buying", state: "pass", short: "At the market", detail: "In this kind of market, waiting for a lower price made the average entry worse than buying at once: when the order missed, the price had usually moved up without it." });
  } else if (input.entry === "pays") {
    checks.push({ id: "entry", label: "If buying", state: "pass", short: input.entryLevel ? `Resting order near ${input.entryLevel}` : "A resting order", detail: "In this kind of market, a resting order at the level with an even chance of filling gave a slightly better average entry than buying at once. About half the time it does not fill." });
  } else if (input.entry === "no difference") {
    checks.push({ id: "entry", label: "If buying", state: "na", short: "Now or later, no difference", detail: "In this kind of market, buying at once or waiting at a lower level made no measurable difference to the average entry." });
  } else {
    checks.push({ id: "entry", label: "If buying", state: "na", short: "Not scored", detail: "Entry levels have not been scored for this kind of market." });
  }

  const trendCheck = checks[0];
  const listCheck = checks[1];
  let tone: MarketStatus["tone"] = "none";
  let headline = "Not enough history to read";
  if (trendCheck.state === "fail") {
    // Red and green are kept for the funds the rule was tested on. Elsewhere the reading is stated without a verdict.
    tone = input.fund ? "caution" : "none";
    headline = listCheck.state === "pass" ? "Below its trend line, though on the strongest-tenth list" : "Below its trend line";
  } else if (trendCheck.state === "pass") {
    tone = input.fund ? "clear" : "none";
    headline = listCheck.state === "pass" ? "In an uptrend and on the strongest-tenth list" : listCheck.state === "fail" ? "In an uptrend, but dropped off the strongest-tenth list" : "In an uptrend";
  }
  return { tone, headline, checks, line, room };
}
