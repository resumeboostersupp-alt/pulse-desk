// The winners rule, read against data where no company is missing.
//
// This site's own stock history holds only today's survivors. Kenneth
// French's data library has the same rule on every US-listed stock, failures
// included. A result here counts as confirmed only if it also clears the bar
// there over the same years. Shared by every page that calls the rule proven.
import { frenchResults, type FrenchRow } from "./french-results.ts";
import { fmtSignedPct } from "../components/ui/format.ts";

export type OutsideCheck = {
  /** The same years as this site's own test, counted equally and by company size. */
  equal: FrenchRow | undefined;
  value: FrenchRow | undefined;
  /** The whole record back to 1927, counted equally. */
  long: FrenchRow | undefined;
  /** True only when the rule clears the bar on complete data over the years this site tested. */
  confirmed: boolean;
  /** One plain sentence for a reasons list. */
  note: string;
};

/** Said beside every figure that comes from this site's own stock history. */
export const SURVIVOR_NOTE = "From this site's own history, which holds only companies that survived. On complete data the winners rule showed no edge since 2001, so treat this as a description of that history, not a proven edge.";

const pc = (x: number) => fmtSignedPct(x, 2);

export function outsideCheck(): OutsideCheck {
  const find = (weight: string, span: string) => frenchResults.rows.find((row) => row.weight === weight && row.span === span);
  const equal = find("equal", "ours");
  const value = find("value", "ours");
  const long = find("equal", "all");
  const confirmed = !!equal && equal.verdict === "holds in both halves";
  let note = "The rule has not been checked against complete data.";
  if (equal) {
    note = confirmed
      ? `On complete data that includes failed companies, the top tenth also beat the average over the same years (${pc(equal.first.gap)} then ${pc(equal.second.gap)} a month).`
      : `On complete data that includes failed companies, the top tenth beat the average by only ${pc(equal.first.gap)} then ${pc(equal.second.gap)} a month from ${equal.from.slice(0, 4)} on, which is no edge. Most of what this site's own history shows comes from the failed companies it is missing.${long && long.verdict === "holds in both halves" ? ` Over the whole record back to ${long.from.slice(0, 4)} the rule did hold, so it is a real effect that has been weak for a quarter of a century.` : ""}`;
  }
  return { equal, value, long, confirmed, note };
}
