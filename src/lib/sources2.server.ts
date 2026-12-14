// Sources round 2 of the "more free sources" brief (sources2, owner 2026-12-14: "continue looking for more free
// sources to add as well"). Research and terms: research/sources2-candidates.md.
//
// Senate roll-call votes (www.senate.gov), one ReaderSpec through runReader (ingest/reader.ts): one host, polite
// requests, a day's pause after any refusal and no retry, the last good copy kept on a failure, quality checks before
// a read replaces the copy. Read ONLY by the collector's "more keyless feeds" step (sources3.server.ts S3_JOBS); the
// question pages read the kept copy (storeOnly) and ask nothing.
//   www.senate.gov   1 file every 12 h (2 in January)   ~190 KB a file   kept copy <= 700 votes (~150 KB)
// Context only: none of it is used in any score.
import { safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { checks, runReader, type ReaderOut } from "./ingest/reader.ts";
import { mergeVotes, parseSenateMenu, senateMenuUrl, sessionsToRead, SENATE_HOST, SENATE_SOURCE, type SenateVote } from "./outside/senate-votes.ts";

const HOUR = 3600_000;
export const SENATE_KEY = "feed:s2-senate-votes";
export const SENATE_EVERY_MS = 12 * HOUR;

export function loadSenateVotes(deps: FeedDeps = {}): Promise<FeedView<ReaderOut<SenateVote>>> {
  return runReader<string[], SenateVote>({
    id: "senate:roll-call-votes", key: SENATE_KEY, source: SENATE_SOURCE, host: SENATE_HOST, lane: "feeds",
    cadenceMs: SENATE_EVERY_MS, budgetMs: 20_000, timeoutMs: 15_000,
    read: async (get, now) => {
      const files: string[] = [];
      for (const s of sessionsToRead(now)) {
        const xml = await get(senateMenuUrl(s.congress, s.session), { as: "text" });
        if (typeof xml === "string") files.push(xml);
      }
      return files.length ? files : null;
    },
    parse: (raw) => mergeVotes(...raw.map(parseSenateMenu)),
    checks: [
      checks.nonEmpty<SenateVote>(),
      { id: "dates", level: "reject", test: (rows) => (rows.some((r) => !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) ? "a vote without a readable day" : null) },
      checks.range<SenateVote>((r) => (r.yeas == null ? null : r.yeas + (r.nays ?? 0)), 0, 101, "tallies"),
      checks.uniqueBy<SenateVote>((r) => `${r.congress}-${r.session}-${r.number}`, "votes"),
    ],
  }, deps);
}

/** The kept votes (no request), for question pages. */
export async function keptSenateVotes(deps: FeedDeps = {}): Promise<{ votes: SenateVote[]; readAt: string | null }> {
  const v = await safeFeed(loadSenateVotes({ ...deps, storeOnly: true }), SENATE_SOURCE);
  return { votes: v.data?.rows ?? [], readAt: v.readAt };
}
