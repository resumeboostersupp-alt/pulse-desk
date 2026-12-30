// algo11: the look of an entry that is judged once on a fixed day (not a sequential design), on algo7's machinery: counts
// only before the day; on or after it the registered cell is computed once and that first reading is kept in kv. dry writes
// nothing. An entry may also wait for something else to be decided first (`waits`), or open sooner at a count (`early`).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Gate } from "../algo7/looks.ts";
import { keepOnce, keptLook, type Counts, type LookOpts } from "../algo7/looks.server.ts";
import type { OnceBar, OnceCell } from "./cells.ts";
import { algo11Params as A } from "./params.ts";

export type OnceEntry = {
  id: string; /** one of several cells the entry judges */ part?: string; date: string; bar: OnceBar;
  counts: () => Promise<Counts>; cell: () => Promise<OnceCell>; also?: () => Promise<unknown>;
  waits?: () => Promise<string | null>; early?: (c: Counts) => boolean | Promise<boolean>;
  /** algo21: the count an entry is read at, sooner than its date */ count?: { needs: number; unit: string };
  /** algo21: a judge with a switch. Off: it counts and says so, and nothing is read */ on?: () => Promise<boolean>;
};
export type KeptOnce = { registerId: string; part?: string; checkpoint: 0; date: string; readAt: string; bar: OnceBar; cell: OnceCell; also?: unknown };
export type OnceRead = { registerId: string; part?: string; counts: Counts; gate: Gate; look: KeptOnce | null };

/** algo22: the date of an entry that names no last day; it is read at its count or not at all. */
export const NO_LAST_DAY = "9999-12-31";

/** How the reason starts when an entry's rows could not be read. */
export const UNREAD = "could not be read";

export async function readOnce(sql: Sql, list: readonly OnceEntry[], now: number, opts: LookOpts = {}): Promise<OnceRead[]> {
  const today = new Date(now).toISOString().slice(0, 10);
  const out: OnceRead[] = [];
  for (const e of list) {
    if (opts.only && e.id !== opts.only) continue;
    // algo12: an entry whose rows cannot be read says so in its own line; it used to take every other entry's look with it.
    try { out.push(await readEntry(sql, e, today, now, opts)); } catch (x) {
      const why = `${UNREAD}: ${x instanceof Error ? x.message.slice(0, 160) : "unknown"}`;
      out.push({ registerId: e.id, ...(e.part ? { part: e.part } : {}), counts: { units: 0, graded: 0, dueDays: 0, note: why }, gate: { checkpoint: null, date: e.date, target: null, open: false, why }, look: null });
    }
  }
  return out;
}

async function readEntry(sql: Sql, e: OnceEntry, today: string, now: number, opts: LookOpts): Promise<OnceRead> {
  const counts = await e.counts();
  const come = today >= e.date || (await e.early?.(counts)) === true;
  const off = e.on != null && !(await e.on());
  const wait = come ? (off ? "due, but its judge is switched off: counts only" : ((await e.waits?.()) ?? null)) : null;
  const open = come && wait == null;
  const gate: Gate = { checkpoint: come ? 0 : null, date: e.date, target: e.count?.needs ?? null, open, why: open ? "due: read once and kept" : (wait ?? (e.count ? `counts only until ${e.count.needs} ${e.count.unit} (${counts.graded} so far)${e.date === NO_LAST_DAY ? "" : ` or ${e.date}`}${off ? "; its judge is switched off" : ""}` : `counts only until ${e.date}`)) };
  const key = `${A.keyPrefix}${e.id}${e.part ? `#${e.part}` : ""}:0`;
  let look = come ? await keptLook<KeptOnce>(sql, key) : null;
  if (!look && open && !opts.dry) look = await keepOnce<KeptOnce>(sql, key, { registerId: e.id, ...(e.part ? { part: e.part } : {}), checkpoint: 0, date: today, readAt: new Date(now).toISOString(), bar: e.bar, cell: await e.cell(), ...(e.also ? { also: await e.also() } : {}) });
  return { registerId: e.id, ...(e.part ? { part: e.part } : {}), counts, gate, look };
}
