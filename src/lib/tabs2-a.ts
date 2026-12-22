// tabs2 stage A (research/tabs2-review.md): pure rules behind eight display upgrades on the tabs nobody else owns.
// Display and wiring only: nothing here computes a figure the pages did not already show. Tested in tabs2-a.test.ts.
import { lastClosedSession, sessionsBetween } from "./nyse-calendar.ts";
import { isUsListing } from "./side-list-order.ts";

// ------------------------------------------------------------------ 1. Options: a stored list past its day

/**
 * How many NYSE sessions have closed since a stored list's own day. 0 = the list is the newest a closed session can
 * give (a weekend or a holiday adds nothing); 1 or more = the list is behind and the page should say so first.
 */
export function sessionsBehind(listDay: string | null | undefined, nowMs: number): number {
  if (!listDay || !/^\d{4}-\d{2}-\d{2}$/.test(listDay)) return 0;
  return sessionsBetween(listDay, lastClosedSession(nowMs));
}

/** The banner's words, or null when the list is current. */
export function behindLine(listDay: string | null | undefined, nowMs: number, what: string): string | null {
  const n = sessionsBehind(listDay, nowMs);
  if (n < 1) return null;
  return `This ${what} is from ${dayWords(listDay!)}: ${n} trading ${n === 1 ? "session has" : "sessions have"} closed since and no newer one is stored. Read it as history, not as today.`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 8", read as written (never shifted by a time zone). */
export const dayWords = (day: string): string => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

// ------------------------------------------------------------------ 2. Politicians' trades: rows on a phone

/** Rows a phone shows before "Show the rest of this page". tabs31: 8 (was 20; the 20 trade cards alone were 7,098 px of a 14,378 px phone page). */
export const PHONE_ROWS = 8;
/** Whether row `i` is hidden on a phone until the reader asks for the rest. */
export const phoneHidden = (i: number, expanded: boolean): boolean => !expanded && i >= PHONE_ROWS;

// ------------------------------------------------------------------ 4. News: which ticker chips are links

export type NewsTag = { symbol: string; confidence: "high" | "medium" | string };
/** A high-confidence tag (the release names its listing) opens the stock's page; a medium one (company name only)
 * stays a plain chip, because the match may be wrong. */
export const tagOpens = (t: NewsTag): boolean => t.confidence === "high" && /^[A-Z][A-Z0-9.-]{0,9}$/.test(t.symbol);

// ------------------------------------------------------------------ 5. NFL: games still to play first

export type WeekGame = { id: string; played: boolean; kickoff: number | null };
/** The week's games split: still to play (in kickoff order, as given) and finished. When every game is still to
 * play, or every game is finished, nothing is folded (finished is empty / toPlay holds them all). */
export function splitWeek<G extends WeekGame>(games: readonly G[]): { toPlay: G[]; finished: G[] } {
  const toPlay = games.filter((g) => !g.played);
  const finished = games.filter((g) => g.played);
  if (!toPlay.length) return { toPlay: [...games], finished: [] };
  return { toPlay, finished };
}

// ------------------------------------------------------------------ 6. Price lists: a useful first screen

export type BookKind = "equity" | "crypto" | "fx" | "futures";
/** The order a price list opens on when the reader has chosen none: stocks by the day's move (largest rise first),
 * every other list A to Z within its groups. */
export const bookDefaultSort = (kind: BookKind): { key: "symbol" | "change"; desc: boolean } => (kind === "equity" ? { key: "change", desc: true } : { key: "symbol", desc: false });

/** Stocks: US listings first, then the rest of the world, each part keeping the order it was given. */
export function usFirst<Q extends { symbol: string }>(rows: readonly Q[]): Q[] {
  return [...rows.filter((q) => isUsListing(q.symbol)), ...rows.filter((q) => !isUsListing(q.symbol))];
}

/** The groups a list opens with, in a reader's order (majors before crosses; index and rate futures before crops). */
export const GROUP_ORDER: Record<"fx" | "futures", readonly string[]> = {
  fx: ["Majors", "Dollar index", "Dollar against other currencies", "Crosses"],
  futures: ["Stock indexes", "Interest rates", "Treasury yields", "Energy", "Metals", "Grains", "Softs", "Livestock", "Dairy", "Currencies", "Crypto", "World stock indexes"],
};
export const OTHER_GROUP = "Others";

/** Rows into their groups, in GROUP_ORDER, then any group not listed (A to Z), then rows with no group. Each group
 * keeps the order it was given (the list's sort). Empty groups are dropped. */
export function groupsInOrder<Q extends { group?: string | null }>(rows: readonly Q[], kind: "fx" | "futures"): Array<[string, Q[]]> {
  const by = new Map<string, Q[]>();
  for (const q of rows) {
    const g = q.group?.trim() || OTHER_GROUP;
    by.set(g, [...(by.get(g) ?? []), q]);
  }
  const known = GROUP_ORDER[kind].filter((g) => by.has(g));
  const rest = [...by.keys()].filter((g) => !GROUP_ORDER[kind].includes(g) && g !== OTHER_GROUP).sort();
  return [...known, ...rest, ...(by.has(OTHER_GROUP) ? [OTHER_GROUP] : [])].map((g) => [g, by.get(g)!]);
}

// ------------------------------------------------------------------ 7. Changelog: the tabs an update names

export type NamedPage = { tab: string; label: string };
/** Single words too common in a sentence to mean the page ("Today's 10", "news about"). */
export const TOO_COMMON = new Set(["Today", "News", "Bets", "Tests", "Proof", "Economy", "NFL", "Macro", "Sources", "Glossary", "Changelog"]);

/** Pages an update's text names by their menu label, in the order they first appear, at most `max`, each once.
 * Case-sensitive whole phrases; longer labels win over a shorter one inside them. */
export function pagesNamed(text: string, pages: readonly NamedPage[], max = 3): NamedPage[] {
  const cands = pages.filter((p) => !TOO_COMMON.has(p.label) && p.label.length >= 4).sort((a, b) => b.label.length - a.label.length);
  const taken: Array<[number, number]> = [];
  const hits: Array<{ at: number; page: NamedPage }> = [];
  for (const p of cands) {
    const re = new RegExp(`(^|[^A-Za-z0-9$])${p.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`);
    const m = re.exec(text);
    if (!m) continue;
    const at = m.index + m[1].length;
    const end = at + p.label.length;
    if (taken.some(([a, b]) => at < b && end > a)) continue;
    if (hits.some((h) => h.page.tab === p.tab)) continue;
    taken.push([at, end]);
    hits.push({ at, page: p });
  }
  return hits.sort((a, b) => a.at - b.at).slice(0, max).map((h) => h.page);
}

// ------------------------------------------------------------------ 8. What passed a test: where it is used

export type SignalUse = { registerIds: readonly string[]; tabs: readonly string[] };
/** The tabs whose "Signals firing" strip shows a signal judged by this test, in registry order, the per-market page
 * ("markets", which needs a market) left out. */
export function usedOn(testId: string, signals: readonly SignalUse[]): string[] {
  const out: string[] = [];
  for (const s of signals) if (s.registerIds.includes(testId)) for (const t of s.tabs) if (t !== "markets" && !out.includes(t)) out.push(t);
  return out;
}
