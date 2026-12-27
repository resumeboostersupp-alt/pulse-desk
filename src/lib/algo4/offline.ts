// algo4 (the learning engine, round 4 of 175): the price of a Props contract the board no longer shows, pure. The board
// keeps one contract per player and stat, the one nearest to even, so a contract we already wrote a chance for loses its
// later prices as soon as another rung is nearer (193 of 520 on 2026-12-27): mostly an early quote far from even, replaced
// within hours when the rungs nearer to even get a tight enough quote (research/algo4/audit.md). The board read already holds every rung's quote, so its mid is kept store-only as kind "props-offline": once a UTC day and
// once 85 to 10 minutes before kickoff. No new request; nothing grades these rows, and no chance or page reads them
// (register 2026-12-27-algo4-clv-v2-props-last-price-forward names them as a close).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { offlineParams as P } from "./params.ts";

/** A quoted rung as the board read saw it: the mid of a spread of ten points or less. */
export type Rung = { mid: number; when: string | null };
/** A Props contract the ledger has written and that is not yet due. */
export type Tracked = { subject: string; due: string };
export type OfflineRow = { subject: string; slot: string; due: string; quoted: number; detail: { group: "Props"; v: string; kickoffAt: string; priceAt: string } };

/** Which slot a contract's kept price takes at `now`: "inactives" in the last window before kickoff, else the UTC day. */
export function offlineSlot(kickoff: number, now: number): string | null {
  const ahead = kickoff - now;
  if (ahead < P.writeToMs) return null;
  return ahead <= P.writeFromMs ? "inactives" : new Date(now).toISOString().slice(0, 10);
}

/** The rows to keep: tracked, not on the board now, quoted, game not started. */
export function offlineRows(tracked: Tracked[], shown: ReadonlySet<string>, rungs: ReadonlyMap<string, Rung>, readAt: string): OfflineRow[] {
  const now = Date.parse(readAt);
  const out: OfflineRow[] = [];
  for (const t of tracked) {
    if (shown.has(t.subject)) continue;
    const r = rungs.get(t.subject);
    const kick = r?.when ? Date.parse(r.when) : NaN;
    if (!r || !(r.mid > 0 && r.mid < 1) || !Number.isFinite(kick) || !(Date.parse(t.due) > now)) continue;
    const slot = offlineSlot(kick, now);
    if (!slot) continue;
    out.push({ subject: t.subject, slot, due: t.due, quoted: r.mid, detail: { group: "Props", v: P.version, kickoffAt: new Date(kick).toISOString(), priceAt: readAt } });
  }
  return out;
}
