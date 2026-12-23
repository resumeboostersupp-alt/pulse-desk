// betsnext2 (debugall C1, :55): a read that failed is not a read that found nothing. The event board's Kalshi reads
// used to turn any failure into an empty list, so a refused or timed-out exchange read as "no markets" and the
// collector's crowd step wrote fewer rows without saying why. Each named read here answers a list (possibly empty) or
// null / a throw for "could not be read", and the names of the unread ones are kept for the run's note.

export type NamedRead<T> = { name: string; read: () => Promise<T[] | null> };

/** Runs the reads at once. `got` holds every answered read (an empty list included); `unread` names the rest, in order. */
export async function gatherReads<T>(reads: ReadonlyArray<NamedRead<T>>): Promise<{ got: Map<string, T[]>; unread: string[] }> {
  const answers = await Promise.all(reads.map((r) => r.read().then((x) => (Array.isArray(x) ? x : null)).catch(() => null)));
  const got = new Map<string, T[]>();
  const unread: string[] = [];
  reads.forEach((r, i) => {
    const a = answers[i];
    if (a) got.set(r.name, a);
    else unread.push(r.name);
  });
  return { got, unread };
}

/**
 * "Kalshi could not be read for: Jobs, NBA", or "" when every read answered. audit12: while the source is cooling off
 * after its own refusal (bets-guard.ts: no request is made until the pause ends), the reads were not tried, not failed:
 * "partial: Kalshi is cooling off after a refusal; not read this run: ...", a step cut short (collector-budget.ts
 * noteState), the same rule as the graders (kalshi-grade-pace.ts). /api/health had called the crowd step "failed for a
 * new reason" on every run of a Kalshi pause (2026-12-22/23), and the Watch job failed with it.
 */
export function unreadNote(source: string, unread: readonly string[], coolingOff = false): string {
  if (!unread.length) return "";
  return coolingOff ? `partial: ${source} is cooling off after a refusal; not read this run: ${unread.join(", ")}` : `${source} could not be read for: ${unread.join(", ")}`;
}
