// Which reading a card leads with for a chance that has a models5 entry (stage A, 2026-12-13). The ONE-LINE SWITCH:
//
export const USE_CALIBRATED_READING = true;
//
// true (the default): a chance leads with its calibrated reading only where its calibration test gives one:
//   - the registered history table is FLAT (the mapped chance moves under 5 points across the whole table), so the
//     number as issued carries no information beyond the group's rate: the card leads with the group's history rate and
//     "no tested direction reading" (register 2026-12-12-m5-chance-table-forward, display; coordinator's decision
//     2026-12-13). Today that is the swing ranking's chance (top tenth said 58, saw 30; every tenth 23 to 32);
//   - the forward test of the mapped chance PASSED: the mapped chance leads.
//   Every other chance leads with the number as issued, with "on history, when it said x, it happened y of N" beside it.
// false: every chance leads with the number as issued, as before stage A.
// The issued number is never removed: it stays in the detailed part of the card with its own record.
import { chanceReading, tableMap, type ChanceReading, type TableRow } from "./chance-table.ts";

export const NO_DIRECTION = "No tested direction reading";

/** A chance's reading under the switch. `forwardPassed`: the kept chance record says its forward test passed. */
export function readingFor(args: { issued: number; table: readonly TableRow[]; what: string; testWords: string; forwardPassed?: boolean }): ChanceReading {
  if (!USE_CALIBRATED_READING) {
    const map = tableMap(args.table);
    const r = chanceReading({ issued: args.issued, rows: args.table, what: args.what, testWords: args.testWords, forwardPassed: false });
    return map?.flat ? { ...r, lead: "issued", says: `${Math.round(args.issued * 100)} in 100 ${args.what}.`, means: r.history ?? "" } : r;
  }
  return chanceReading({ issued: args.issued, rows: args.table, what: args.what, testWords: args.testWords, forwardPassed: args.forwardPassed === true });
}
