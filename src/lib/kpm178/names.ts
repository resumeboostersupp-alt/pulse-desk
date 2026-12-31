// kpm178 (register 2026-12-31-kpm178-politics-prices-by-name): the rules by which a page load reads the shown politics questions by
// name instead of walking six pages of Kalshi's list. Pure: no database, no network.
//
// The daily record writes down the questions of the last whole walk, and a list kept for longer would change them (the entry's count).
// So a page load goes its own way only in minutes in which the record cannot take its answer from that load: a stored politics answer is
// given out for ten minutes at most, so one read before minute 20 is never given to the next half hour's run.
import { batchPaths } from "../audit19/econ-kept.ts";

const MIN = 60_000, HALF = 30 * MIN;
export const BY_NAME = {
  /** Requests by name in one read, at most; more names than fit are read by the walk. */ mostRequests: 4,
  /** The walk's list is used this long at most. */ listMs: 2 * 60 * MIN,
  /** Every run that writes the record is over by then (it starts by minute 13 and ends within 270 seconds). */ runsOver: 18 * MIN,
  /** From here on a page's answer could still be young enough for the next half hour's record. */ nextRun: 20 * MIN,
  /** An answer with Polymarket missing is given out for one minute, so the next record cannot meet one made before this. */ nextRunPartial: 29 * MIN,
  /** Kalshi's whole part stands in this long while Polymarket alone fails: the age at which a whole answer is read again. */ standInMs: 5 * MIN,
} as const;

/** quiet: nothing a page reads now can reach the record. late: only an answer with Polymarket missing cannot. runs: the page does what it always did. */
export type Phase = "quiet" | "late" | "runs";
export function phaseOf(now: number, recordReadAt: number | null): Phase {
  const into = now % HALF, start = now - into;
  if (into >= BY_NAME.nextRunPartial) return "runs";
  if (into >= BY_NAME.nextRun) return "late";
  return into >= BY_NAME.runsOver || (recordReadAt != null && recordReadAt >= start && recordReadAt <= now) ? "quiet" : "runs";
}

type MarketLike = { ticker?: string; status?: string };
type EventLike = { event_ticker?: string; title?: string; mutually_exclusive?: boolean; markets?: MarketLike[] };
export type KeptQuestion = { id: string; title?: string; one: boolean; names: string[] };
/** The last whole walk: when, how many pages it took, the questions shown or paired with all their contracts, and which of the stored busiest it held. */
export type KeptWalk = { v: 1; at: number; pages: number; questions: KeptQuestion[]; held: string[] };

export function walkToKeep(events: readonly EventLike[], shown: readonly string[], stored: readonly string[], pages: number, at: number): KeptWalk | null {
  const want = new Set(shown), questions: KeptQuestion[] = [], all = new Set<string>();
  for (const e of events) {
    if (!e.event_ticker) continue;
    all.add(e.event_ticker);
    if (!want.has(e.event_ticker) || questions.some((q) => q.id === e.event_ticker)) continue;
    const names = [...new Set((e.markets ?? []).flatMap((m) => (m.ticker ? [m.ticker] : [])))];
    if (names.length) questions.push({ id: e.event_ticker, ...(e.title != null ? { title: e.title } : {}), one: e.mutually_exclusive === true, names });
  }
  return questions.length ? { v: 1, at, pages, questions, held: stored.filter((id) => all.has(id)) } : null;
}

/** The kept row as read from the store; null when anything about it is not as written. */
export function reviveWalk(raw: unknown): KeptWalk | null {
  const k = raw as Partial<KeptWalk> | null | undefined;
  if (k?.v !== 1 || typeof k.at !== "number" || typeof k.pages !== "number" || !Array.isArray(k.questions) || !k.questions.length || !Array.isArray(k.held)) return null;
  return k.questions.every((q) => typeof q?.id === "string" && Array.isArray(q.names) && q.names.length > 0 && q.names.every((n) => typeof n === "string")) ? (k as KeptWalk) : null;
}

/** The requests that read every contract of the kept questions; null when the list is too old, or a walk would ask no more. */
export function pathsFor(walk: KeptWalk | null, now: number): string[] | null {
  if (!walk || !(now - walk.at >= 0 && now - walk.at < BY_NAME.listMs)) return null;
  const paths = batchPaths([...new Set(walk.questions.flatMap((q) => q.names))]);
  return paths.length <= Math.min(BY_NAME.mostRequests, walk.pages) ? paths : null;
}

/**
 * The kept questions as the walk would list them, with the contracts just read. A question is left out when a contract of it did not come
 * back (its shares would be told from a part), or when none of its contracts is open any more (the walk lists open questions only).
 */
export function eventsFrom<M extends MarketLike>(walk: KeptWalk, got: ReadonlyMap<string, M>): Array<{ event_ticker: string; title?: string; mutually_exclusive: boolean; markets: M[] }> {
  return walk.questions.flatMap((q) => {
    const markets = q.names.flatMap((n) => got.get(n) ?? []);
    if (markets.length !== q.names.length || !markets.some((m) => m.status == null || m.status === "active" || m.status === "open")) return [];
    return [{ event_ticker: q.id, ...(q.title != null ? { title: q.title } : {}), mutually_exclusive: q.one, markets }];
  });
}
