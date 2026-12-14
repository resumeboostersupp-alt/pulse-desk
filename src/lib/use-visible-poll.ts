// React side of visible-poll.ts: one shared poll per key per browser tab, paused while the tab is hidden.
//   const view = useVisiblePoll("what-changed", () => read(), 10 * 60_000);
// undefined while the first read is out, null when it failed with nothing kept. `read` may change identity on every
// render; only the key and the cadence decide when to re-subscribe.
import { useEffect, useId, useRef, useState } from "react";
import { sharedPoller, type PollValue } from "./visible-poll.ts";

/**
 * `aligned`: a stored list the collector writes inside the database window; read at WINDOW_READ_MINUTE past each half
 * hour so the poll never wakes the database on its own (visible-poll.ts). `seededAt`: the page already holds an answer
 * read at this time, so no first read is made.
 */
export function useVisiblePoll<T>(key: string | null, read: () => Promise<T | null>, everyMs: number, opts?: { aligned?: boolean; seededAt?: number | null }): PollValue<T> {
  const readRef = useRef(read);
  readRef.current = read;
  const [value, setValue] = useState<PollValue<T>>(() => (key ? sharedPoller()?.peek<T>(key) : undefined));
  useEffect(() => {
    const poller = sharedPoller();
    if (!poller || !key) return;
    return poller.subscribe<T>(key, () => readRef.current(), everyMs, (v) => setValue(v), { aligned: opts?.aligned, seededAt: opts?.seededAt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, everyMs, opts?.aligned]);
  return value;
}

/** Polls at or past this cadence read stored copies the collector writes in its window: they are aligned to it. */
export const ALIGN_FROM_MS = 10 * 60_000;

/**
 * The feed cards' poll (useFeed in feed-panel.tsx and feed-bits.tsx), on the shared poller: read on mount, then every
 * `everyMs` while the tab is shown, paused while hidden; a cadence of ten minutes or more is aligned to the database
 * window (the kept feeds change only there). A failed re-read keeps what is on screen. The read function may be a new
 * one on every render (2026-12-14: an inline read re-ran the effect after every answer, a read loop on the Bets page).
 */
export function usePolledFeed<T>(read: () => Promise<T | null>, everyMs: number): T | null | undefined {
  const id = useId();
  return useVisiblePoll<T>(`feed:${id}`, read, everyMs, { aligned: everyMs >= ALIGN_FROM_MS });
}

/**
 * A number that changes just after each collector run while the tab is shown (window-aligned, every `everyMs`):
 * put it in a read effect's dependencies so a stored list is re-read when the collector has written a new one. Its
 * first value (on mount) is undefined, so the page's own first read is not doubled.
 */
export function useCollectorTick(key: string, everyMs = 30 * 60_000): number | undefined {
  const [seeded] = useState(() => Date.now());
  return useVisiblePoll<number>(`tick:${key}`, async () => Date.now(), everyMs, { aligned: true, seededAt: seeded }) ?? undefined;
}
