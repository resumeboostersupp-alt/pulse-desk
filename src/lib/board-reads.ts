// betsnext2 (debugall C1, :55): a read that failed is not a read that found nothing. The event board's Kalshi reads
// used to turn any failure into an empty list, so a refused or timed-out exchange read as "no markets" and the
// collector's crowd step wrote fewer rows without saying why. Each named read here answers a list (possibly empty) or
// null / a throw for "could not be read", and the names of the unread ones are kept for the run's note.

export type NamedRead<T> = { name: string; read: () => Promise<T[] | null> };

/**
 * Runs the reads at once. `got` holds every answered read (an empty list included); `unread` names the rest, in order;
 * `why` (audit18) keeps each unread read's own reason, from what it threw (a read that returned null has none).
 */
export async function gatherReads<T>(reads: ReadonlyArray<NamedRead<T>>): Promise<{ got: Map<string, T[]>; unread: string[]; why: Map<string, string> }> {
  const why = new Map<string, string>();
  const answers = await Promise.all(
    reads.map((r) =>
      r.read().then(
        (x) => (Array.isArray(x) ? x : null),
        (e: unknown) => {
          const text = (e instanceof Error ? e.message : String(e ?? "")).replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
          if (text) why.set(r.name, text);
          return null;
        },
      ),
    ),
  );
  const got = new Map<string, T[]>();
  const unread: string[] = [];
  reads.forEach((r, i) => {
    const a = answers[i];
    if (a) got.set(r.name, a);
    else unread.push(r.name);
  });
  return { got, unread, why };
}

/**
 * audit18: a reason that is the site's own wait, not a fault: the exchange's pacer cooling off after a refusal (no
 * request sent), its queue full (no turn in time), or the exchange's 429. The same three weak4 made waits for the crowd
 * grader (weak4/crowd-wait.ts crowdWaitReason), in market.functions.ts getJson's words.
 */
export function waitOf(reason: string | null | undefined): string | null {
  const text = String(reason ?? "");
  if (/^Upstream cooling off\b|cooling off after a refusal/i.test(text)) return "cooling off after a refusal";
  if (/^Upstream queue is full\b|queue (is|was) full/i.test(text)) return "its queue was full";
  if (/^(Upstream|Kalshi) 429\b/.test(text)) return "asked us to wait (429)";
  return null;
}

/**
 * "Kalshi could not be read for: Jobs, NBA", or "" when every read answered. audit12: while the source is cooling off
 * after its own refusal (bets-guard.ts: no request is made until the pause ends), the reads were not tried, not failed:
 * "partial: Kalshi is cooling off after a refusal; not read this run: ...", a step cut short (collector-budget.ts
 * noteState), the same rule as the graders (kalshi-grade-pace.ts). /api/health had called the crowd step "failed for a
 * new reason" on every run of a Kalshi pause (2026-12-22/23), and the Watch job failed with it.
 *
 * audit18: the pause was judged only at the END of the step, so a pause that began and ended inside it, a full queue
 * or a 429 still read "could not be read for" (11 failed crowd notes in 7 days, audit17). With `why` (gatherReads'
 * reasons), a read stopped by one of those waits is named as the wait it was: when every unread read was a wait, the
 * note is the partial one with the cause; otherwise the failure note names each read's own reason ("Jobs (Upstream
 * 500)"), so a reader can tell a wait from a fault without the logs.
 */
export function unreadNote(source: string, unread: readonly string[], coolingOff = false, why?: ReadonlyMap<string, string>): string {
  if (!unread.length) return "";
  if (coolingOff) return `partial: ${source} is cooling off after a refusal; not read this run: ${unread.join(", ")}`;
  if (why) {
    const waits = unread.map((name) => waitOf(why.get(name)));
    if (waits.every((w) => w != null)) {
      const said = (w: string) => (w.startsWith("cooling") ? `${source} was ${w}` : w.startsWith("its queue") ? `${source}'s queue was full` : `${source} ${w}`);
      return `partial: ${[...new Set(waits as string[])].map(said).join(", and ")}; not read this run: ${unread.join(", ")}`;
    }
    return `${source} could not be read for: ${unread.map((name) => (why.get(name) ? `${name} (${waitOf(why.get(name)) ?? why.get(name)})` : name)).join(", ")}`;
  }
  return `${source} could not be read for: ${unread.join(", ")}`;
}
