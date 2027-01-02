// kpm197: when the second look at every BUY (kpm195) turns Data status red. Counts only, from buy_traces (migration 0428). Pure.
import type { Fault } from "../kpm195/trace.ts";
import type { Dataset } from "../data-status/registry.ts";

/** The BUY speaks of another side, or of another question than the one it names: red after one run. Every other fault: after two in a row. */
export const AT_ONCE: readonly Fault[] = ["side", "swapped", "opposite", "direction", "number", "who", "place", "day", "hour"];
export const KEEP_DAYS = 30;
// Data status looks about once an hour and the counts come each half hour, so a look covers the runs since the one before it.
const names = AT_ONCE.map((f) => `'${f}'`).join(", ");
const SINCE = "75 minutes";
const words = "coalesce(sum(n), 0)::int as bad, string_agg(f || ' ' || n, ', ' order by f) as which";
export const ONCE_SQL = `select ${words} from (select e.key as f, max(e.value::int) as n from buy_traces t, jsonb_each_text(t.faults) e where t.at > now() - interval '${SINCE}' and e.key in (${names}) group by e.key) x`;
export const TWICE_SQL = `select ${words} from (select e.key as f, max(e.value::int) as n from (select at, faults, lag(faults) over (order by at) as before from buy_traces where at > now() - interval '3 hours') t, jsonb_each_text(t.faults) e where t.at > now() - interval '${SINCE}' and e.key not in (${names}) and t.before ? e.key group by e.key) x`;

export const BUY_TRACES: Dataset = {
  id: "buy-traces", name: "Second look at every BUY", what: "Each half hour a second program checks that every BUY speaks of the bet, the side, the price and the cost it names.",
  tables: ["buy_traces"], newest: "select max(at) as newest from buy_traces", rule: { kind: "hours", hours: 3 },
  coverage: { sql: "select clean as n, looked as of from buy_traces order by at desc limit 1", of: "BUYs in the last look with no fault" },
  validity: [
    { id: "other-bet", text: "faults where a BUY speaks of another side or another question than its own, in the last runs", sql: ONCE_SQL, level: "red" },
    { id: "two-in-a-row", text: "other faults found in two runs in a row", sql: TWICE_SQL, level: "red" },
  ],
  usedBy: "This page only. It hides and changes no BUY.", source: "our own stored rows; no outside request",
};
