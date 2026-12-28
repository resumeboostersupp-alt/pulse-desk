// algo7 (the learning engine, round 7 of 175): the night's block for the January 2027 looks. The nightly step
// (algo2/nightly.server.ts) reads each look on the first night it is due at its row target, so nobody picks the moment,
// and stores the counts and the self notes in the night's algo_nightly row (summary->'algo7'). The block says whether a
// look was read, never what it showed: that stays in the kept row until its verdict is recorded. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { openNight, storeBlock, type Night, type Stored } from "../algo10/night.server.ts";
import { algo7Looks } from "./looks.server.ts";
import { algo7Params as A, januaryLooks as J } from "./params.ts";
import { selfNotes7, type LookLine } from "./self.ts";

export async function algo7Store(sql: Sql, now: number = Date.now(), open?: Night): Promise<Stored> {
  const n = open ?? (await openNight(sql, now));
  const night = n.night;
  return storeBlock(sql, n, A.summaryKey, async () => {
    const t0 = Date.now();
    const { entries } = await algo7Looks(sql, now);
    const looks: LookLine[] = entries.map((e) => ({ registerId: e.registerId, name: J.names[e.registerId] ?? e.registerId, graded: e.counts.graded, dueDays: e.counts.dueDays, gate: e.gate, kept: e.look ? { date: e.look.date, rows: e.look.cell.rows } : null }));
    const block = { version: A.version, night, at: new Date(now).toISOString(), looks, self: selfNotes7(looks, night), ms: Date.now() - t0 };
    return { block, note: `algo7: ${looks.map((l) => `${l.name} ${l.graded}${l.gate.target == null ? "" : ` of ${l.gate.target}`}${l.kept ? " (look kept)" : ""}`).join(", ")}` };
  });
}
