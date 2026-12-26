// bp7 item 2 (owner lever 3, Props role-news timing): when official NFL news is posted, whether a Props chance was
// made before news it should know, and which board games are due a write right after the news.
//
// Official news the site can know of, by the clock (research/bp7/news-timing.md):
//   inactives      each club posts its game-day inactives 90 minutes before kickoff (NFL rule). The site has no
//                  inactives source, so every chance made after that time predates news it should know.
//   injuries file  nflverse rewrites its injuries file once a day near 07:00 UTC (nfl-injury.server.ts); the clubs'
//                  practice and game-status reports reach the site only through it. A chance whose stored report copy
//                  was read before the newest rewrite predates that rewrite.
// The site's own Props chance (ours) reads neither (only the season record); the injury and role versions read the
// stored report. So the flag says what each chance could not know, never that the chance is wrong.
// Pure; the clock is passed in. Not advice.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const bp7News = {
  version: "props-news-v1",
  /** NFL rule: inactives are posted 90 minutes before kickoff. */
  inactivesBeforeMs: 90 * MIN,
  /** The write right after inactives: the first crowd run from 85 to 10 minutes before kickoff (5 minutes for the post to land). */
  writeFromMs: 85 * MIN,
  writeToMs: 10 * MIN,
  /** nflverse's injuries file rewrite, UTC hour (release asset times, nfl-injury.server.ts). */
  filePostHourUtc: 7,
  /** The write right after a newer report copy: games kicking off within this many hours. */
  reportWriteWithinMs: 48 * HOUR,
  /** The stored row kind of both writes (store only; nothing grades it). */
  kind: "props-news",
} as const;

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16) + "Z";

/** The newest injuries-file rewrite at or before `at` (07:00Z of that UTC day, else of the day before). */
export function filePostAt(at: number): number {
  const day = Math.floor(at / DAY) * DAY;
  const post = day + bp7News.filePostHourUtc * HOUR;
  return post <= at ? post : post - DAY;
}

export type NewsFlag = {
  /** The newest official post the chance should know of, ISO, and which kind it was. */
  newsAt: string;
  newsKind: "inactives" | "injuries file";
  /** True when the chance was made (or its report copy read) before that post. */
  newsStale: boolean;
  newsWhy: string;
};

/**
 * The news flag of a Props chance made at `at` for a game kicking off at `kickoff`, whose report copy (if it reads
 * one) was read at `reportAt`. `readsReport` false for the site's own chance (it reads only the season record).
 */
export function newsFlag(kickoff: number | null, at: number, reportAt: number | null, readsReport: boolean): NewsFlag | null {
  if (kickoff == null || !Number.isFinite(kickoff) || at >= kickoff) return null;
  const inactives = kickoff - bp7News.inactivesBeforeMs;
  if (at >= inactives) {
    return { newsAt: new Date(inactives).toISOString(), newsKind: "inactives", newsStale: true, newsWhy: `Inactives were posted about ${hhmm(inactives)}; the site has no inactives source, so this chance does not know who is out.` };
  }
  const post = filePostAt(at);
  const iso = new Date(post).toISOString();
  if (!readsReport) return { newsAt: iso, newsKind: "injuries file", newsStale: false, newsWhy: "This chance reads only the season record, not the injury report." };
  if (reportAt == null || !Number.isFinite(reportAt)) return { newsAt: iso, newsKind: "injuries file", newsStale: true, newsWhy: "No stored injury report copy at this write." };
  if (reportAt < post) return { newsAt: iso, newsKind: "injuries file", newsStale: true, newsWhy: `The injuries file was rewritten about ${hhmm(post)}; the stored report copy was read at ${hhmm(reportAt)}, before it.` };
  return { newsAt: iso, newsKind: "injuries file", newsStale: false, newsWhy: `The stored report copy (read ${hhmm(reportAt)}) is after the newest injuries file rewrite (${hhmm(post)}).` };
}

/** The crowd row's fields: the site's own chance's flag (ours) and the stored report's (the injury and role versions). */
export function newsFields(kickoff: number | null, at: number, reportAt: number | null): Record<string, unknown> {
  const own = newsFlag(kickoff, at, null, false);
  const rep = newsFlag(kickoff, at, reportAt, true);
  if (!own || !rep) return { newsV: bp7News.version, newsAt: null };
  return { newsV: bp7News.version, newsAt: own.newsKind === "inactives" ? own.newsAt : rep.newsAt, newsKind: rep.newsKind, oursNewsStale: own.newsStale, reportNewsStale: rep.newsStale, newsWhy: rep.newsWhy };
}

/**
 * Which news write a game is due at `at`: "inactives" in the window right after inactives, "report|<day>" once a UTC
 * day for a game within 48 hours when the stored report copy was read at or after that day's injuries-file rewrite;
 * null otherwise. A row per ticker and slot is written once (on conflict nothing), so the first due run writes it.
 */
export function newsSlot(kickoff: number | null, at: number, reportAt: number | null): string | null {
  if (kickoff == null || !Number.isFinite(kickoff) || at >= kickoff) return null;
  const ahead = kickoff - at;
  if (ahead <= bp7News.writeFromMs && ahead >= bp7News.writeToMs) return "inactives";
  if (ahead < bp7News.writeToMs || ahead > bp7News.reportWriteWithinMs) return null;
  if (ahead <= bp7News.inactivesBeforeMs) return null;
  if (reportAt == null || !Number.isFinite(reportAt) || reportAt > at) return null;
  const post = filePostAt(at);
  return reportAt >= post ? `report|${new Date(post).toISOString().slice(0, 10)}` : null;
}

/** A shown Props row's flag for the page: only the site's own chance, which reads no report. */
export function shownNewsFlag(kickoff: string | null, now: number): { stale: true; why: string } | null {
  const k = kickoff ? Date.parse(kickoff) : NaN;
  const f = newsFlag(Number.isFinite(k) ? k : null, now, null, false);
  return f && f.newsStale ? { stale: true, why: f.newsWhy } : null;
}
