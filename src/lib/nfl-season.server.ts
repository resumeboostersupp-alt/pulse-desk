// The NFL season's box scores as the site reads them (nfl2, 2026-12-20): the newer of the file built into the site
// (src/lib/nfl-season.ts, `npm run nfl:update`) and the copy the daily job keeps in the database (nfl-season.yml builds
// it from nflverse on a GitHub runner and sends it to /api/jobs?snapshot=nfl-season; table saved_snapshots, part
// "nfl-season"). Until 2026-12-20 only the file existed and it was built by hand from ESPN, which refuses this site, so
// it stayed at week 12. A malformed or shorter database copy never wins; with no database answer the file is used.
import type { NflSeason } from "./nfl-season.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type NflSeasonRead = NflSeason & { from: "database" | "file" };

/** The database copy when it is valid, newer than the file and has at least as many games; the file otherwise. Pure. */
export function newerSeason(file: NflSeason, db: NflSeason | null, valid: (b: Record<string, unknown>) => string | null): NflSeasonRead {
  if (db && !valid(db as unknown as Record<string, unknown>) && db.year >= file.year && Date.parse(db.builtAt) > Date.parse(file.builtAt) && (db.year > file.year || db.games.length >= file.games.length)) return { ...db, from: "database" };
  return { ...file, from: "file" };
}

const CACHE_MS = 10 * 60_000;
let cache: { at: number; read: NflSeasonRead } | null = null;

/** The season record for a page or a check. One database read per server instance every 10 minutes at most. */
export async function loadNflSeason(opts: { sql?: Sql; now?: number } = {}): Promise<NflSeasonRead> {
  const now = opts.now ?? Date.now();
  if (!opts.sql && cache && now - cache.at < CACHE_MS) return cache.read;
  const [{ nflSeason }, { readNewestSnapshot, checkNflSeason }] = await Promise.all([import("./nfl-season.ts"), import("./saved-snapshots.server.ts")]);
  let db: NflSeason | null = null;
  try {
    const sql = opts.sql ?? (await (await import("./db.ts")).getSql());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 4_000)));
    db = (await Promise.race([readNewestSnapshot(sql, "nfl-season").finally(() => clearTimeout(timer)), timeout])) as NflSeason | null;
  } catch {
    db = null;
  }
  const read = newerSeason(nflSeason, db, checkNflSeason);
  if (!opts.sql) cache = { at: now, read };
  return read;
}

/** The test hook: forget the cached read. */
export function resetNflSeasonCache(): void {
  cache = null;
}
