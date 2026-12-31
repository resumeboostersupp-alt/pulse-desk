// kpm170 (register 2026-12-31-kpm170-own-coin-chance-for-an-old-figure): which rows of Best bets rest on an old outside
// figure, by source, and our own coin chance for them where one is held. Stored values only: NO OUTSIDE HOST, and no
// ending of a bet is read.
import type { Sql } from "@/lib/db";
import type { BestBet } from "@/lib/best-bets";
import type { Added } from "@/lib/kpm164/one-row";
import { NEWER_ID, type OwnChance } from "@/lib/kpm170/newer";
import { readSwitch } from "@/lib/kpm156/reading.server";

/** kv: {on, since}. Absent or on: false = a row with an old figure goes on naming no price. */
export const NEWER_SWITCH_KEY = "best-bets-newer-switch";
const listing = (r: BestBet) => `${r.leg.venue}|${r.leg.id}`;
const oldRows = (rows: readonly BestBet[]) => rows.filter((r) => r.noFresh && r.reason.type === "outside-view");

/** Our own coin chance for each listing whose only outside figure is old; {} when there is none or it cannot be read. */
export async function ownForOld(sql: Sql, rows: readonly BestBet[], now: number): Promise<Record<string, OwnChance>> {
  const old = oldRows(rows);
  if (!old.length) return {};
  try {
    const lines = await (await import("@/lib/kpm158/live.server")).coinLines(sql, now);
    return Object.fromEntries(old.flatMap((r) => { const l = lines.get(listing(r)); return l ? [[listing(r), { p: l.p, low: l.low, high: l.high, at: l.at, settles: l.settles }]] : []; }));
  } catch {
    return {};
  }
}
/** The additions as a page may use them: without our own chances while the switch is off. */
export async function withSwitch(sql: Sql, added: Added | null): Promise<Added | null> {
  if (!added?.newer) return added;
  if (Object.keys(added.newer).length && (await readSwitch(sql, NEWER_SWITCH_KEY)).on) return added;
  const { newer: _newer, ...rest } = added;
  return rest;
}

/** Counts by source: how many listed rows have only an old figure, how far that figure is from the price, and how many of them have a chance of ours. */
export function oldBySource(rows: readonly BestBet[], added: Pick<Added, "newer">): { rows: number; withOwn: number; bySource: Record<string, { rows: number; apart: string[] }> } {
  const old = oldRows(rows), bySource: Record<string, { rows: number; apart: string[] }> = {};
  for (const r of old) for (const m of r.noFresh!.matchAll(/(?:^No fresh chance: |; )(.+?)'s? figure and the price here (?:were read ([^;.]+?) apart|have no known time)/g)) {
    const s = (bySource[m[1]] ??= { rows: 0, apart: [] });
    s.rows++;
    s.apart.push(m[2] ?? "not known");
  }
  return { rows: old.length, withOwn: old.filter((r) => added.newer?.[listing(r)]).length, bySource };
}
export { NEWER_ID };
