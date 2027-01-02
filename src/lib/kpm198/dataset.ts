// kpm198: the Data status row of the grading queue's memory (bet_grade_checks). Counts only. Pure.
import type { Dataset } from "../data-status/registry.ts";
import { goneSql } from "./waits.ts";

// A bet whose records no longer wait for it is not asked about any more, and leaves this count after eight days.
const COUNT = `select count(*) filter (where c.verdict <> 'part' and not coalesce(${goneSql("c", "(select max(m.closes_at) from bet_marks m where m.venue = c.venue and m.id = c.id)")}, false))::int as n, count(*)::int as of
  from bet_grade_checks c where c.asked_at > now() - interval '8 days' and c.verdict not in ('yes', 'no', 'void') and not exists (select 1 from bet_results r where r.venue = c.venue and r.id = c.id)`;

export const GRADE_CHECKS: Dataset = {
  id: "bet-grade-checks", name: "Closed bets we ask about", what: "When we last asked Kalshi or Polymarket how a closed bet ended, and whether it was settled.",
  tables: ["bet_grade_checks"], newest: "select max(asked_at) as newest from bet_grade_checks", rule: { kind: "hours", hours: 3 },
  coverage: { sql: COUNT, of: "closed bets without a yes or no that can still get one; the others were paid out in part or are no longer returned by the exchange, and are set aside by name" },
  usedBy: "the results of every bet record", source: "Kalshi and Polymarket, in the requests that ask how bets ended",
};
