// outside3: the whole-register Benjamini-Hochberg family as outside2 built it (register 2026-12-22-outside2-class-history),
// for this round's entries. Pure: the caller hands in the register's entries and the stored results.
//   m6's cells (its BH survivors at p = 0, every other cell at p = 1), one cell at p = 1 for each register entry after the
//   ones m6 counted (other than outside2's and outside3's own), outside1's 18 and outside2's 32 p values as stored, and the
//   p values of outside3's entries already scored (the edge check's 12, once scored).
import { registerFamily } from "../outside1/ladder.ts";

type P = number | null | undefined;
export type FamilyInputs = {
  entries: ReadonlyArray<{ family?: unknown }>;
  m6: { m: number; registerEntries: number; bhSurvivors: readonly unknown[] };
  outside1: ReadonlyArray<{ pMatch?: P; pBeat?: P }>;
  outside2: { q1: { p: P }; q3: ReadonlyArray<{ p: P }>; q4: { p: P }; q5: { match: P; beat: P }; q6: { p: P }; q2: ReadonlyArray<{ pMatch?: P; pBeat?: P }> };
  scored?: readonly P[];
};

export function outside2Ps(h: FamilyInputs["outside2"]): number[] {
  return [h.q1.p ?? 1, ...h.q3.map((c) => c.p ?? 1), h.q4.p ?? 1, h.q5.match ?? 1, h.q5.beat ?? 1, h.q6.p ?? 1, ...h.q2.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1])];
}

export function familyOthers(x: FamilyInputs): number[] {
  const own = x.entries.filter((e) => e.family === "outside2-2026-12-22" || e.family === "outside3-2026-12-22").length;
  const later = Math.max(0, x.entries.length - x.m6.registerEntries - 1 - own);
  const o2 = outside2Ps(x.outside2);
  if (o2.length !== 32) throw new Error(`outside2 p values: ${o2.length}, expected 32`);
  return [...registerFamily(x.m6.m, x.m6.bhSurvivors.length, later), ...x.outside1.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1]), ...o2, ...(x.scored ?? []).map((p) => p ?? 1)];
}
