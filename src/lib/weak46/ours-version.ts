// weak46 (register 2026-12-28-weak46-own-chance-version): the version of the formula behind our own Weather and Props
// chances. Each new row stores it as `oursV`, and a passed after-fee test opens our own BUY for that version only
// (buys14/own-buy.ts). Rows written before have none and are never filled in.
//
// The last line of a group is the formula the site runs. src/lib/weak46/ours-version.test.ts fails when that formula's
// code changes without a new line here. To add one: node scripts/weak46-formula.mjs Weather wx-ours-v2, then the line it
// prints, then a register entry naming both. A line is never edited or removed.
//
// IMPORTS: none, so the node tests and the pure modules run this file.
export const OURS_VERSIONS = {
  Weather: [{ version: "wx-ours-v1", hash: "b14aba14b2b5352a" }],
  Props: [{ version: "props-ours-v1", hash: "31d36a274a8e01fb" }],
} as const satisfies Record<string, ReadonlyArray<{ version: string; hash: string }>>;
export type OursGroup = keyof typeof OURS_VERSIONS;

/** The version of the formula the site runs today. */
export const oursVersion = (group: OursGroup): string => OURS_VERSIONS[group].at(-1)!.version;

/** What a row stores beside `ours`; a row with no chance of ours names no formula. */
export const oursField = (group: OursGroup, ours: number | null | undefined): { oursV?: string } => (typeof ours === "number" ? { oursV: oursVersion(group) } : {});

/** The flagged rows of a test by the version they name (null: none), with the first and the last time one was written. */
export type VersionRows = ReadonlyArray<{ version: string | null; first: number; last: number }>;
/** A release takes over from another within this long: an older server may still write a row without a version. */
export const TAKEOVER_MS = 3600_000;

/** The one version a test's rows were made with, or why there is none. */
export function testedVersion(rows: VersionRows): { ok: true; version: string } | { ok: false; why: string } {
  const named = rows.filter((r) => r.version != null), bare = rows.filter((r) => r.version == null);
  if (!named.length) return { ok: false, why: "no row of its test names the version of the formula" };
  if (named.length > 1) return { ok: false, why: `its test's rows were made with more than one version (${named.map((r) => r.version).sort().join(", ")})` };
  if (!bare.every((r) => r.last <= named[0].first + TAKEOVER_MS)) return { ok: false, why: "a row of its test names no version although an earlier one does" };
  return { ok: true, version: named[0].version! };
}
