// algo11 (the learning engine, round 11 of 175): the night's block. The nightly step (algo2/nightly.server.ts) reads each
// of this round's looks on the first night it is due, so nobody picks the moment, and stores counts, never a figure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { openNight, storeBlock, type Night, type Stored } from "../algo10/night.server.ts";
import type { SelfNote } from "../algo3/self.ts";
import { algo11Looks, type AnyLook } from "./looks.server.ts";
import { UNREAD } from "./once.server.ts";
import { algo11Params as A } from "./params.ts";

/** What the self-model says: a look waiting to be recorded, or a due look that could not be read. The rest is in the counts. */
export function selfNotes11(looks: readonly AnyLook[]): SelfNote[] {
  return looks.flatMap((l): SelfNote[] => {
    const name = `${l.registerId}${l.part ? ` (${l.part})` : ""}`;
    if (l.look) return [{ kind: "attention", look: `${name}: a look is waiting to be recorded`, why: `read once on ${l.look.date} with ${l.look.cell.rows} graded units and kept; its verdict comes from scripts/algo7-look.mjs, not from here` }];
    if (l.gate.why.startsWith(UNREAD)) return [{ kind: "attention", look: `${name}: its rows could not be read tonight`, why: l.gate.why }];
    return l.gate.checkpoint != null ? [{ kind: "attention", look: `${name}: its day has come and it was not read`, why: l.gate.why }] : [];
  });
}

export async function algo11Store(sql: Sql, now: number = Date.now(), open?: Night): Promise<Stored> {
  const n = open ?? (await openNight(sql, now));
  return storeBlock(sql, n, A.summaryKey, async () => {
    const t0 = Date.now();
    const entries: AnyLook[] = (await algo11Looks(sql, now, { withinDays: A.nightDays })).entries;
    const looks = entries.map((e) => ({ registerId: e.registerId, ...(e.part ? { part: e.part } : {}), units: e.counts.units, graded: e.counts.graded, dueDays: e.counts.dueDays, gate: e.gate, kept: e.look ? { date: e.look.date, rows: e.look.cell.rows } : null }));
    const unread = looks.filter((l) => l.gate.why.startsWith(UNREAD)).length;
    const kept = looks.filter((l) => l.kept).length;
    return { block: { version: A.version, night: n.night, at: new Date(now).toISOString(), looks, self: selfNotes11(entries), ms: Date.now() - t0 }, note: `algo11: ${looks.length} looks near, ${kept} kept${unread ? `, ${unread} could not be read` : ""}` };
  });
}
