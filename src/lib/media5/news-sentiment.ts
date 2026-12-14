// "News and sentiment" (media5, 2026-12-14): the few figures every page's news block shows the same way, for markets
// (sentiment3's media score) and bets (sentiment4's coverage mood). Pure and client-safe: no database, no clock.
//
//   - the lean now and as it stood 24 hours and 7 days before, recomputed from the same stored stories with only the
//     stories published by then (markets) or read from the day's forward mark (bets);
//   - how many articles and how many distinct sources stand behind it, and the largest source's share, so one source
//     cannot carry a reading unseen;
//   - the tested status: context, not tested, until 2026-12-14-media5-lean-next-move (or the page's own registered
//     test) passes.

export const NS_TEST_ID = "2026-12-14-media5-lean-next-move";
export const NS_STATUS = "context, not tested";

export type ScoreMove = { then: number | null; change: number | null };
export type NsMoves = { d1: ScoreMove; d7: ScoreMove };
export type NsSpread = { articles: number; sources: number; topSource: string | null; topShare: number | null };

/** The change from `then` to `now`, both on the same -100..+100 scale; null when either side has no score. */
export function moveOf(now: number | null, then: number | null): ScoreMove {
  return { then, change: now == null || then == null ? null : Math.round(now - then) };
}

/** Articles, distinct sources, and the largest source with its share of the articles. */
export function spreadOf(items: ReadonlyArray<{ outlet: string }>): NsSpread {
  const by = new Map<string, number>();
  for (const i of items) {
    const k = String(i.outlet ?? "").trim() || "unnamed outlet";
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  let top: [string, number] | null = null;
  for (const e of by) if (!top || e[1] > top[1] || (e[1] === top[1] && e[0] < top[0])) top = e;
  return { articles: items.length, sources: by.size, topSource: top?.[0] ?? null, topShare: top && items.length ? top[1] / items.length : null };
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n))}`;

/** "24 h ago +12 (now +20, up 8); 7 days ago no score". */
export function movesLine(now: number | null, m: NsMoves): string {
  const one = (label: string, x: ScoreMove) => (x.then == null ? `${label}: no score then` : `${label}: ${signed(x.then)}${x.change != null ? ` (${x.change === 0 ? "no change" : `${x.change > 0 ? "up" : "down"} ${Math.abs(x.change)}`})` : ""}`);
  return `${now == null ? "No score now" : `Now ${signed(now)}`}; ${one("24 hours ago", m.d1)}; ${one("7 days ago", m.d7)}.`;
}

/** "14 articles from 6 sources; the largest, Reuters, is 29% of them." */
export function spreadLine(s: NsSpread): string {
  if (!s.articles) return "No matched articles.";
  const base = `${s.articles} article${s.articles === 1 ? "" : "s"} from ${s.sources} source${s.sources === 1 ? "" : "s"}`;
  return s.sources > 1 && s.topSource && s.topShare != null ? `${base}; the largest, ${s.topSource}, is ${Math.round(s.topShare * 100)}% of them.` : `${base}.`;
}
