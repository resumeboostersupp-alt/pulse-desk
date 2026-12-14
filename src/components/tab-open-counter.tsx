// The tab-open counter in the page shell (nextlevel bet 5 part 1): each time a page or one of its sub-tabs is shown,
// one is added to a small queue in this browser; the queue is sent at most every ten minutes while a page is open.
// Counts only (src/lib/tab-opens.ts): no person, nothing typed, no address beyond the page id. Draws nothing.
import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { usePageView } from "@/components/ui/page-views";
import { postTabOpens } from "@/lib/tab-opens.functions";
import { addOpen, countsHere, dueToSend, PENDING_KEY, readPending, SENT_KEY } from "@/lib/tab-opens";

const get = (k: string): string | null => {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
};
const set = (k: string, v: string) => {
  try {
    window.localStorage.setItem(k, v);
  } catch {
    /* private mode: the count is lost, the page is not affected */
  }
};

export function TabOpenCounter() {
  const { tab, views, active } = usePageView();
  const send = useServerFn(postTabOpens);
  useEffect(() => {
    if (!tab || !countsHere(typeof navigator === "undefined" ? null : navigator)) return;
    const now = Date.now();
    const pending = addOpen(readPending(get(PENDING_KEY)), tab, views.length ? active : null, now);
    set(PENDING_KEY, JSON.stringify(pending));
    const last = Number(get(SENT_KEY) ?? 0) || 0;
    if (!dueToSend(pending, last, now)) return;
    set(SENT_KEY, String(now));
    send({ data: { opens: pending } })
      .then((answer) => {
        if (answer?.unavailable) return; // not stored: kept for the next send
        // Only what was sent leaves the queue: opens added while it was on its way stay.
        const left = readPending(get(PENDING_KEY));
        for (const [k, n] of Object.entries(pending)) {
          const rest = (left[k] ?? 0) - n;
          if (rest > 0) left[k] = rest;
          else delete left[k];
        }
        set(PENDING_KEY, JSON.stringify(left));
      })
      .catch(() => {
        /* kept for the next send */
      });
  }, [tab, active, views.length, send]);
  return null;
}
