// The order in which the forward record (2026-12-02-outside-forward) reads questions, and the small scheduler that
// reads them: pure, so both are tested without a database or a network. The rule the record was registered with is
// unchanged: one attempt per question per day, a second for a question its exchange would not answer, and only
// questions closing between one hour and fourteen days from now. What changed is how many a run reaches and in
// which order: questions never read before, closing soonest first, then the rest, most traded first.

export type Candidate = { venue: string; key: string; closesAt: string | null; volumeDay: number };

/** A question's entries in outside_seen, as "venue|event_id". */
export const seenKey = (venue: string, eventId: string) => `${venue}|${eventId}`;

/** Questions closing inside this window are asked about: not within the hour (the quote is all but final), not beyond two weeks. */
export function inWindow(closesAt: string | null, now: number, days = 14): boolean {
  if (closesAt == null) return false;
  const t = Date.parse(closesAt);
  return Number.isFinite(t) && t > now + 3_600_000 && t < now + days * 86_400_000;
}

/**
 * Whether a question may be tried today: not read today, and not already tried twice without its exchange answering.
 * `seenToday` holds today's outside_seen rows; a miss is written as "<key>#miss1" then "<key>#miss2".
 */
export function triableToday(c: Pick<Candidate, "venue" | "key">, seenToday: Set<string>): boolean {
  return !seenToday.has(seenKey(c.venue, c.key)) && !seenToday.has(seenKey(c.venue, `${c.key}#miss2`));
}

/** The miss row to write for a question its exchange did not answer: the second miss if there was a first today. */
export function missId(c: Pick<Candidate, "venue" | "key">, seenToday: Set<string>): string {
  return `${c.key}#miss${seenToday.has(seenKey(c.venue, `${c.key}#miss1`)) ? 2 : 1}`;
}

/**
 * The questions to read this run, in order. First every question never read on any day, closing soonest first
 * (most traded first among equals); then questions read on earlier days, most traded first. Duplicates (the same
 * question on two candidate lists) are kept once. `everRead` holds "venue|key" for questions read on any day.
 */
export function orderOutside(rows: Candidate[], seenToday: Set<string>, everRead: Set<string>, now: number, limit: number): Candidate[] {
  const unique = new Map<string, Candidate>();
  for (const r of rows) {
    const id = seenKey(r.venue, r.key);
    if (!unique.has(id) && inWindow(r.closesAt, now) && triableToday(r, seenToday)) unique.set(id, r);
  }
  const vol = (c: Candidate) => (Number.isFinite(c.volumeDay) ? c.volumeDay : 0);
  const fresh: Candidate[] = [];
  const again: Candidate[] = [];
  for (const [id, c] of unique) (everRead.has(id) ? again : fresh).push(c);
  fresh.sort((a, b) => Date.parse(a.closesAt!) - Date.parse(b.closesAt!) || vol(b) - vol(a) || a.key.localeCompare(b.key));
  again.sort((a, b) => vol(b) - vol(a) || a.key.localeCompare(b.key));
  return [...fresh, ...again].slice(0, Math.max(0, limit));
}

/** Returned by a pipeline's fetch step for an item it chose not to ask about (it is neither read nor counted as tried). */
export const SKIP: unique symbol = Symbol("skip");

/**
 * Asks the exchange about one question at a time (never two requests to an exchange at once, as before) and reads
 * the outside sources for up to `concurrency` questions while the next one is fetched. A new exchange request starts
 * only while `mayFetch()` is true, and the exchange waits whenever `concurrency` reads are already going, so a run
 * never piles up more work than it can finish. Every read that started is waited for. Errors in either step are
 * caught per question.
 */
export async function pipeline<T, D>(
  items: T[],
  steps: { fetch: (item: T) => Promise<D | typeof SKIP>; read: (item: T, detail: D) => Promise<void>; mayFetch: () => boolean; concurrency: number },
): Promise<{ fetched: number; skipped: number; read: number; failed: number }> {
  const going = new Set<Promise<void>>();
  const out = { fetched: 0, skipped: 0, read: 0, failed: 0 };
  const width = Math.max(1, Math.floor(steps.concurrency));
  for (const item of items) {
    while (going.size >= width) await Promise.race(going);
    if (!steps.mayFetch()) break;
    let detail: D | typeof SKIP;
    try {
      detail = await steps.fetch(item);
    } catch {
      out.failed += 1;
      continue;
    }
    if (detail === SKIP) {
      out.skipped += 1;
      continue;
    }
    out.fetched += 1;
    const p: Promise<void> = steps
      .read(item, detail)
      .then(
        () => {
          out.read += 1;
        },
        () => {
          out.failed += 1;
        },
      )
      .finally(() => going.delete(p));
    going.add(p);
  }
  await Promise.all(going);
  return out;
}
