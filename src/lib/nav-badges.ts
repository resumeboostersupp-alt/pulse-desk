// The sidebar's "new today" marks (nav2c). A mark is drawn only from a fact the site already holds in the browser:
//   1. the alert list the alerts poller already reads for the reader's watchlist (stored events of the newest scanned
//      session), counted per kind and shown on the tab that lists that kind;
//   2. the changelog's own dated entries.
// Both count only when their day is today in New York. A tab with no such fact gets no mark; nothing here asks any
// source for anything, and nothing is estimated.
import type { AlertKind } from "./board.ts";
import type { Tab } from "./nav.ts";
import { verdictWord } from "./rating-words.ts";

/** Sent by the alerts poller after each read: the session day of the list and each stored event's kind. */
export const BADGE_EVENT = "pulse-desk:alerts-today";
export type AlertsToday = { day: string; kinds: AlertKind[] };
export type NavBadge = { count: number; why: string };

/** The tab that lists each kind of alert. */
export const ALERT_TAB: Record<AlertKind, Tab> = {
  board: "board",
  move: "live",
  "after-hours-mover": "live",
  sentiment: "options",
  "squeeze-watch": "exploder",
  "momentum-confirmed": "exploder",
  "shortage-level": "commodities",
  "buy-flip": "board",
};

const KIND_WORDS: Record<AlertKind, string> = {
  board: "on today's board",
  move: "big day move",
  "after-hours-mover": "after-hours mover",
  sentiment: "options and media flip",
  "squeeze-watch": "squeeze watch",
  "momentum-confirmed": "momentum confirmed",
  "shortage-level": "commodity supply level",
  "buy-flip": `turned ${verdictWord("stocks-indicator", true)}`,
};

/** The calendar day in New York, as YYYY-MM-DD. */
export function nyDay(now: number): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Marks from the watchlist's stored alerts: only when the list's session is today in New York. */
export function alertBadges(alerts: AlertsToday | null, today: string): Partial<Record<Tab, NavBadge>> {
  const out: Partial<Record<Tab, NavBadge>> = {};
  if (!alerts || !today || alerts.day !== today) return out;
  const perTab = new Map<Tab, Map<AlertKind, number>>();
  for (const kind of alerts.kinds) {
    const tab = ALERT_TAB[kind];
    if (!tab) continue;
    const kinds = perTab.get(tab) ?? new Map<AlertKind, number>();
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    perTab.set(tab, kinds);
  }
  for (const [tab, kinds] of perTab) {
    const count = [...kinds.values()].reduce((a, b) => a + b, 0);
    const parts = [...kinds].map(([kind, n]) => `${n} ${KIND_WORDS[kind]}`).join(", ");
    out[tab] = { count, why: `${count} alert${count === 1 ? "" : "s"} today for names you watch: ${parts}` };
  }
  return out;
}

/** A mark on the Changelog when it has entries dated today in New York. */
export function changelogBadge(releases: ReadonlyArray<{ date: string }>, today: string): NavBadge | null {
  const count = today ? releases.filter((r) => r.date === today).length : 0;
  return count ? { count, why: `${count} update${count === 1 ? "" : "s"} to the site dated today` } : null;
}

/** Every mark the sidebar shows. */
export function navBadges(input: { today: string; alerts: AlertsToday | null; releases: ReadonlyArray<{ date: string }> }): Partial<Record<Tab, NavBadge>> {
  const out = alertBadges(input.alerts, input.today);
  const log = changelogBadge(input.releases, input.today);
  if (log) out.changelog = log;
  return out;
}
