/**
 * The tab-open counter (nextlevel bet 5 part 1, integrator go 2026-12-14): how often each page and sub-tab is opened,
 * so that later merges and hiding (owner decisions, not built) rest on use, not guesses.
 *
 * Counts only: a page id, one of that page's own sub-tab keys (or none, or "all"), a New York day and a number. No
 * person, no browser id, no address beyond the page id, nothing typed. The browser keeps a small queue in its own
 * storage and sends it at most every ten minutes while a page is open; the server checks every row again and adds
 * the numbers to `tab_opens` (migration 0130). A queue that is never sent (a closed browser, private mode) is lost, so
 * the stored figures are a floor, never an overcount.
 *
 * Pure: tested in tab-opens.test.ts.
 */
import { NAV_ITEMS, isTab } from "./nav.ts";
import { ALL_VIEW, viewsOf } from "./page-views.ts";

export const PENDING_KEY = "pulse-desk-tab-opens";
export const SENT_KEY = "pulse-desk-tab-opens-sent";
/** The browser sends its queue at most this often. */
export const SEND_EVERY_MS = 10 * 60_000;
/** Days a batch may reach back, and the window the summary reads. */
export const OPENS_KEEP_DAYS = 28;
/** Largest count one row of one batch may carry, and the most rows in one batch. */
const MAX_N = 500;
const MAX_ROWS = 300;
const DAY_MS = 86_400_000;

/** Queue: "day|tab|view" → opens. */
export type Pending = Record<string, number>;
export type OpenRow = { day: string; tab: string; view: string; n: number };

/** The New York day of a moment. */
export function openDay(nowMs: number): string {
  return new Date(nowMs).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The sub-tab key as counted: the page's own key, "all", or "" (none, or not one of the page's). */
function viewKey(tab: string, view: string | null | undefined): string {
  const v = String(view ?? "").trim().toLowerCase();
  if (!v) return "";
  if (v === ALL_VIEW) return ALL_VIEW;
  return viewsOf(tab)?.views.some((x) => x.key === v) ? v : "";
}

/**
 * Whether this browser's opens are counted: not when it is driven by a program (the live check, the accuracy check and
 * the site-map reader load hundreds of pages from headless browsers, which report navigator.webdriver).
 */
export function countsHere(nav: { webdriver?: boolean } | null | undefined): boolean {
  return !!nav && nav.webdriver !== true;
}

/** One open added to the queue; an id that is not a page is dropped. */
export function addOpen(pending: Pending, tab: string, view: string | null | undefined, nowMs: number): Pending {
  if (!isTab(tab)) return pending;
  const key = `${openDay(nowMs)}|${tab}|${viewKey(tab, view)}`;
  return { ...pending, [key]: (pending[key] ?? 0) + 1 };
}

const KEY = /^(\d{4}-\d{2}-\d{2})\|([a-z0-9-]{1,24})\|([a-z0-9-]{0,24})$/;

/** The stored queue, read defensively: only well-formed keys with whole positive counts. */
export function readPending(raw: string | null | undefined): Pending {
  let v: unknown;
  try {
    v = JSON.parse(raw ?? "null");
  } catch {
    return {};
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Pending = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (KEY.test(k) && typeof n === "number" && Number.isInteger(n) && n > 0) out[k] = n;
  return out;
}

/** Whether the queue should be sent now. */
export function dueToSend(pending: Pending, lastSentMs: number, nowMs: number): boolean {
  return Object.keys(pending).length > 0 && nowMs - lastSentMs >= SEND_EVERY_MS;
}

/** A posted batch, checked again on the server: real pages and their own sub-tabs, days in the window, sane counts. */
export function cleanBatch(raw: unknown, nowMs: number): OpenRow[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const today = openDay(nowMs);
  const first = shiftDay(today, -(OPENS_KEEP_DAYS - 1));
  const out: OpenRow[] = [];
  for (const [k, n] of Object.entries(raw as Record<string, unknown>)) {
    if (out.length >= MAX_ROWS) break;
    const m = KEY.exec(k);
    if (!m || typeof n !== "number" || !Number.isFinite(n) || n < 1) continue;
    const [, day, tab, view] = m;
    if (day > today || day < first || !Number.isFinite(Date.parse(`${day}T12:00:00Z`))) continue;
    if (!isTab(tab) || viewKey(tab, view) !== view) continue;
    out.push({ day, tab, view, n: Math.min(MAX_N, Math.round(n)) });
  }
  return out;
}

export type OpensSummary = {
  since: string;
  total28: number;
  pages: Array<{ tab: string; last7: number; last28: number; views: Array<{ view: string; n: number }> }>;
  /** Page ids with no open stored in the window. */
  never: string[];
};

/** Stored rows → each page's opens over the last 7 and 28 New York days, its sub-tabs, and the pages never opened. */
export function summarizeOpens(rows: readonly OpenRow[], nowMs: number): OpensSummary {
  const today = openDay(nowMs);
  const since = shiftDay(today, -(OPENS_KEEP_DAYS - 1));
  const week = shiftDay(today, -6);
  const pages = new Map<string, { tab: string; last7: number; last28: number; views: Map<string, number> }>();
  let total28 = 0;
  for (const r of rows) {
    if (r.day < since || r.day > today || !isTab(r.tab)) continue;
    let p = pages.get(r.tab);
    if (!p) pages.set(r.tab, (p = { tab: r.tab, last7: 0, last28: 0, views: new Map() }));
    p.last28 += r.n;
    total28 += r.n;
    if (r.day >= week) p.last7 += r.n;
    if (r.view) p.views.set(r.view, (p.views.get(r.view) ?? 0) + r.n);
  }
  const list = [...pages.values()]
    .sort((a, b) => b.last28 - a.last28 || b.last7 - a.last7 || a.tab.localeCompare(b.tab))
    .map((p) => ({ tab: p.tab, last7: p.last7, last28: p.last28, views: [...p.views.entries()].sort((a, b) => b[1] - a[1]).map(([view, n]) => ({ view, n })) }));
  const never = NAV_ITEMS.map((i) => i.id).filter((id) => !pages.has(id));
  return { since, total28, pages: list, never };
}
