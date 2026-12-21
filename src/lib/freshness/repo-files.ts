// Files built in the repo, judged for freshness like every stored dataset (pipeline4, owner 2026-12-20). Pure.
// Some figures the site shows come from files a builder script writes into the repo (the stock universes, the symbol
// file, the coin lists, the world listings and holidays, the NFL season file, the macro snapshot). Nothing in the
// database ages when such a file goes stale, so it went unseen: the NFL season file stopped at week 12 for three weeks
// because its source refused the builder (tabs17). Each file here has an expected cadence, the workflow that rebuilds
// it (null: none; the builder is run by hand) and, where one exists, the saved_snapshots part a scheduled job keeps
// newer copies in (the site reads that first). A file is STUCK when its newest copy is older than two cadences, or older
// than one cadence with nothing scheduled to rebuild it.

export type RepoFile = {
  id: string;
  name: string;
  /** The file in the repo and the command that rebuilds it. */
  file: string;
  builder: string;
  /** Days between rebuilds the figures need; for `expires` files, how many days before the end the list must be extended. */
  cadenceDays: number;
  /** "built": the stamp is when the file was built. "expires": the stamp is the last day the file covers. */
  mode: "built" | "expires";
  /** The workflow that rebuilds it on a schedule, or null. */
  schedule: string | null;
  /** What the schedule cannot do, said beside it (lists1: the universes' listing feed is refused, so their job only prunes). */
  limits?: string;
  /** The saved_snapshots part a scheduled job keeps newer copies of this file in, read before the file. */
  snapshot?: string;
  /** Only judged inside this part of the year (MM-DD, inclusive; may wrap the new year). */
  season?: { from: string; to: string };
  usedBy: string;
};

export const REPO_FILES: readonly RepoFile[] = [
  { id: "universe", name: "The $1B+ stock universe", file: "src/lib/universe-data.ts", builder: "npm run universe:update", cadenceDays: 30, mode: "built", schedule: "repo-files.yml", limits: "the weekly job only re-checks its listings against the symbol file; new listings need the listing feed, api.nasdaq.com, refused since 2026-12-08", usedBy: "every scan, the Screener, Undervalued, the factor tilts" },
  { id: "cheap-universe", name: "The cheap-stock list ($100M+)", file: "src/lib/cheap-universe-data.ts", builder: "node scripts/cheap-universe-build.mjs", cadenceDays: 30, mode: "built", schedule: "repo-files.yml", limits: "the weekly job only re-checks its listings against the symbol file; new listings need the listing feed, api.nasdaq.com, refused since 2026-12-08", usedBy: "Under $10, Undervalued, the squeeze watch" },
  { id: "listed-directory", name: "The exchanges' symbol file", file: "src/lib/listed-directory-data.ts", builder: "node scripts/build-listed-directory.mjs", cadenceDays: 30, mode: "built", schedule: "repo-files.yml", usedBy: "search, Undervalued's common-share check, the guard library's security kinds" },
  { id: "every-stock", name: "Every US listing", file: "src/lib/every-stock-data.ts", builder: "node scripts/build-every-stock.mjs", cadenceDays: 30, mode: "built", schedule: "repo-files.yml", usedBy: "search and single stock pages" },
  { id: "more-coins", name: "The further coins (Coinbase, Kraken)", file: "src/lib/more-coins-data.ts", builder: "node --experimental-strip-types scripts/build-more-coins.mjs <cache-dir>", cadenceDays: 30, mode: "built", schedule: "repo-files.yml", usedBy: "Crypto search and single coin pages" },
  { id: "venue-coins", name: "The venue coin list", file: "src/lib/venue-coins-data.ts", builder: "node scripts/build-venue-coins.mjs", cadenceDays: 30, mode: "built", schedule: "repo-files.yml", usedBy: "Crypto search and single coin pages" },
  { id: "world-listings", name: "The world listings", file: "src/lib/world-listings-data.ts", builder: "node scripts/build-world-listings.mjs <cache-dir>", cadenceDays: 90, mode: "built", schedule: "repo-files.yml", usedBy: "world stock search and pages" },
  { id: "world-holidays", name: "Hong Kong, Taipei and Mumbai exchange holidays", file: "src/lib/world-holidays-data.ts", builder: "node scripts/build-world-listings.mjs <cache-dir>", cadenceDays: 60, mode: "expires", schedule: "repo-files.yml", usedBy: "market open and closed states for those exchanges" },
  { id: "catalyst-size", name: "Each stock's earnings-report moves", file: "src/lib/catalyst-size-data.ts", builder: "node --experimental-strip-types scripts/backtest-catalyst-size.mjs", cadenceDays: 100, mode: "built", schedule: null, usedBy: "the expected earnings move on stock pages" },
  { id: "nfl-season", name: "The NFL season box scores", file: "src/lib/nfl-season.ts", builder: "npm run nfl:update", cadenceDays: 7, mode: "built", schedule: "nfl-season.yml", snapshot: "nfl-season", season: { from: "09-01", to: "02-15" }, usedBy: "the NFL tab's projections, props context and defence table" },
  { id: "macro", name: "The macro snapshot", file: "src/lib/macro-snapshot.ts", builder: "npm run macro:update", cadenceDays: 4, mode: "built", schedule: "macro.yml", snapshot: "macro", usedBy: "Econ and the backdrop" },
];

export type RepoState = "fresh" | "due" | "stuck" | "off-season" | "unread";
export type RepoJudged = { id: string; name: string; state: RepoState; newest: string | null; from: "file" | "snapshot" | null; ageDays: number | null; text: string; builder: string; schedule: string | null };

const DAY = 86_400_000;
const mmdd = (ms: number) => new Date(ms).toISOString().slice(5, 10);
export function inSeason(season: RepoFile["season"], now: number): boolean {
  if (!season) return true;
  const d = mmdd(now);
  return season.from <= season.to ? d >= season.from && d <= season.to : d >= season.from || d <= season.to;
}

/** One file's state from its stamp (the file's own) and its newest saved snapshot, if any. */
/**
 * fresh1 (2026-12-21): `waiting` names what an `expires` file waits on when its builder asked recently and the source
 * has not published further (NSE's next year's trading holidays): the file is then "due" with that said, never "stuck",
 * because nothing on the site can extend it and the page already marks the days not known. `checked` is the day the
 * builder last asked; a file whose builder has not asked for over WAIT_CHECK_DAYS is judged as before.
 */
export const WAIT_CHECK_DAYS = 8;
export function judgeRepoFile(f: RepoFile, stamps: { file: string | null; snapshot?: string | null; waiting?: { what: string; checked: string } | null }, now: number): RepoJudged {
  const fileMs = stamps.file ? Date.parse(stamps.file) : NaN;
  const snapMs = stamps.snapshot ? Date.parse(stamps.snapshot) : NaN;
  const useSnap = Number.isFinite(snapMs) && (!Number.isFinite(fileMs) || snapMs > fileMs);
  const newestMs = useSnap ? snapMs : fileMs;
  const base = { id: f.id, name: f.name, builder: f.builder, schedule: f.schedule };
  if (!Number.isFinite(newestMs)) return { ...base, state: "unread", newest: null, from: null, ageDays: null, text: `${f.name}: its stamp could not be read.` };
  const newest = new Date(newestMs).toISOString();
  const from = useSnap ? "snapshot" : "file";
  const nothing = f.schedule ? `rebuilt by ${f.schedule}${f.limits ? ` (${f.limits})` : ""}` : `nothing is scheduled to rebuild it (${f.builder})`;
  if (f.mode === "expires") {
    const left = Math.floor((newestMs - now) / DAY);
    let state: RepoState = left < f.cadenceDays / 2 ? "stuck" : left < f.cadenceDays ? "due" : "fresh";
    const w = stamps.waiting;
    const asked = w ? Date.parse(`${w.checked}T00:00:00Z`) : NaN;
    const waiting = w && state !== "fresh" && Number.isFinite(asked) && now - asked <= WAIT_CHECK_DAYS * DAY;
    if (waiting) state = "due";
    return { ...base, state, newest, from, ageDays: -left, text: `${f.name}: covers through ${newest.slice(0, 10)} (${left} days left; extend ${f.cadenceDays} days ahead); ${nothing}${waiting ? `; ${w.what} (last asked ${w.checked}), so the page marks those days "holidays not yet published"` : ""}.` };
  }
  const age = (now - newestMs) / DAY;
  const ageDays = Math.round(age * 10) / 10;
  if (!inSeason(f.season, now)) return { ...base, state: "off-season", newest, from, ageDays, text: `${f.name}: built ${newest.slice(0, 10)}; out of season (judged ${f.season!.from} to ${f.season!.to}).` };
  const state: RepoState = age > 2 * f.cadenceDays || (age > f.cadenceDays && !f.schedule) ? "stuck" : age > f.cadenceDays ? "due" : "fresh";
  return { ...base, state, newest, from, ageDays, text: `${f.name}: newest ${from === "snapshot" ? "saved copy" : "build"} ${newest.slice(0, 10)}, ${Math.floor(age)} days old (expected every ${f.cadenceDays} days); ${nothing}.` };
}
