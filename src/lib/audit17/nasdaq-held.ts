// audit17 (owner decision 2026-12-24: keep holding the Nasdaq records). api.nasdaq.com refused the deployed server on
// 2026-12-08 and is gated (ingest/refused-hosts.ts): the records it feeds cannot write or grade until the owner clears
// it. Every reader shows them one way, held, in amber, with the same words: "held: api.nasdaq.com refused since 12-08";
// never "not grading" in red, never "retired", never green. One list of the kinds and one sentence, so the Record tab's
// scorecard, the lanes and the daily check cannot drift apart (audit17's test pins this list to health-daily's
// KIND_SOURCE_HOST and call-scorecard's KIND_LINKS).
import { gatedHost } from "../ingest/refused-hosts.ts";

/** The records whose only source is api.nasdaq.com (health-daily.ts KIND_SOURCE_HOST lists the same kinds). */
export const NASDAQ_HELD_KINDS: readonly string[] = [
  "analyst-insider",
  "analyst-target",
  "big-calls-base",
  "big-calls-event",
  "earnings-beat",
  "options-card-day",
  "unusual-cluster-day",
  "revgrowth-est",
  "cheap-growth-g",
  "cheap-growth-e",
];
export const NASDAQ_HOST = "api.nasdaq.com";

/** "12-08" from "2026-12-08"; the whole string when it is not a date. */
const monthDay = (since: string | undefined) => (since && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since.slice(5) : since ?? "an earlier day");

/**
 * The held words for a record kind, or null when the kind is not fed by a gated host (or the host is no longer gated:
 * the owner cleared it, and the record is judged as any other again).
 */
export function heldWords(kind: string, host: string | null = NASDAQ_HELD_KINDS.includes(kind) ? NASDAQ_HOST : null): string | null {
  if (!host) return null;
  const g = gatedHost(host);
  if (!g) return null;
  return `held: ${g.host} refused since ${monthDay(g.since)}`;
}

/** The longer line under a held record: why it does not grade, and that the owner chose to keep it held. */
export function heldWhy(kind: string, host?: string | null): string | null {
  const words = heldWords(kind, host === undefined ? undefined : host);
  if (!words) return null;
  const g = gatedHost(host ?? NASDAQ_HOST);
  return `Held, not failed: ${g?.host ?? NASDAQ_HOST} refused this site on ${g?.since ?? "an earlier day"} and is not asked again by any route; the owner chose on 2026-12-24 to keep its records held (not retired), so nothing new is written or graded until the owner clears the host, and the site never switches to another host on a refusal.`;
}
