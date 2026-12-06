// The pace and reading order of the any-price company-figures reader (growth-any.server.ts), in one place. Pure, so
// it is tested without a database or a network (src/lib/growth-any.test.ts).
//
// WHY A SECOND READER. The Under $10 page reads Nasdaq's company figures for its own group (cheap-growth.server.ts,
// kv "cheap-growth-figs:<SYMBOL>"), and that record's lists and registered arms read only those keys. The owner
// (2026-12-06) asked for the same business health on the Explosive tab for stocks at any price "but please dont take
// coverage away from the under 10s". So this reader is additive: its own keys ("growth-any-figs:<SYMBOL>"), its own
// smaller pace, it never reads a company the Under $10 group holds (that reader owns them), it reuses any fresh
// Under $10 read instead of asking again, and it yields while the Under $10 backlog is not cleared.
//
// THE HOST. api.nasdaq.com, the same two pages per company and the same 300 ms pause as the Under $10 reader; the two
// readers run one after the other in the same collector run (never at the same time). A refusal any reader of the host
// meets stops this one too.

/** How long one collector pass may spend on figures, and at most how many companies. */
export const ANY_PASS_MS = 30_000;
export const ANY_PER_PASS = 40;
/** While the Under $10 group still has companies due, this reader takes at most this many a pass. */
export const ANY_PER_PASS_YIELDING = 8;
/** Pause between companies (as the Under $10 reader). */
export const ANY_GAP_MS = 300;
/** A company is read again after 7 days, or a day after a failed read. */
export const REREAD_DAYS = 7;
/** An Under $10 read this recent is used as it stands. */
export const SHARED_FRESH_DAYS = 7;

export type FigIndexEntry = { readAt: string; status: string };

/** True when a stored read is due again. */
export function isDue(entry: FigIndexEntry | undefined, nowMs: number): boolean {
  if (!entry) return true;
  const t = Date.parse(entry.readAt);
  if (!Number.isFinite(t)) return true;
  return entry.status === "error" ? nowMs - t > 86400_000 : nowMs - t > REREAD_DAYS * 86400_000;
}

/**
 * The order companies are read in: (0) companies chasing a newer reported quarter, (1) the stocks on the Explosive list now, (2) never read, (3) the rest oldest
 * first. Companies the Under $10 group holds are left out (their reader owns them), and so is any company with a
 * fresh Under $10 read (it is used as it stands). Only due companies are returned.
 */
export function anyOrder(universe: readonly string[], onList: readonly string[], cheapGroup: ReadonlySet<string>, own: ReadonlyMap<string, FigIndexEntry>, shared: ReadonlyMap<string, FigIndexEntry>, nowMs: number, chase: ReadonlySet<string> = new Set()): string[] {
  const inUniverse = new Set(universe);
  const freshShared = (s: string) => {
    const e = shared.get(s);
    const t = e ? Date.parse(e.readAt) : NaN;
    return !!e && e.status === "ok" && Number.isFinite(t) && nowMs - t <= SHARED_FRESH_DAYS * 86400_000;
  };
  const mine = (s: string) => inUniverse.has(s) && !cheapGroup.has(s) && !freshShared(s) && isDue(own.get(s), nowMs);
  // (0) A company that has reported a quarter newer than the one stored is asked again, once a day, until it appears
  // (financials-fresh.ts chaseDue decides; the caller passes the set). Same pace, same host rules.
  const chasing = universe.filter((s) => chase.has(s) && !cheapGroup.has(s));
  const first = [...chasing, ...onList.filter(mine)];
  const unread = universe.filter((s) => !own.has(s) && mine(s));
  const oldest = universe.filter(mine).sort((a, b) => (own.get(a)?.readAt ?? "").localeCompare(own.get(b)?.readAt ?? ""));
  return [...new Set([...first, ...unread, ...oldest])];
}

/** How many companies this pass may read: fewer while the Under $10 group has companies due. */
export const passLimit = (cheapDue: number): number => (cheapDue > 0 ? ANY_PER_PASS_YIELDING : ANY_PER_PASS);
