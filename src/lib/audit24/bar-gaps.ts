// audit24 (register 2026-12-25-audit24-bar-volume-gaps, descriptive): how often a stored stock chart is missing an
// NYSE session, the sessions the bar parsers drop when Yahoo leaves a bar's volume empty (breakout-rules.ts
// parseYahooBars; cheap-context.ts parseChart drops the same bars), and which registered records read those bars.
// Pure. The store read is bar-gaps.server.ts; the route is /api/collect?only=audit24&step=bars. Nothing here changes
// a parser, a record or a figure.
import { addDays, isSession, lastClosedSession } from "../nyse-calendar.ts";

/** One stored list of chart days: the Under $10 breakout digest's last 30 bars or the chart digest's last 50 volumes. */
export type DayList = { symbol: string; store: "breakout" | "volumes"; days: readonly string[]; at: number | null; newest: string | null };

/** NYSE sessions from `from` to `to`, both included. */
export function sessionsFromTo(from: string, to: string): string[] {
  const out: string[] = [];
  if (!(to >= from)) return out;
  for (let d = from, i = 0; d <= to && i < 4000; d = addDays(d, 1), i++) if (isSession(d)) out.push(d);
  return out;
}

/** The sessions inside a list's own span (first day to last day) that the list does not hold. */
export function missingInSpan(days: readonly string[]): string[] {
  if (days.length < 2) return [];
  const have = new Set(days);
  return sessionsFromTo(days[0], days[days.length - 1]).filter((d) => !have.has(d));
}

/**
 * The newest session closed (20 minutes settled, the context step's own rule) when the chart was read, when the list's
 * newest bar is older: the read's own last session was not in the answer (no bar yet, no close, or no volume).
 */
export function newestBehind(list: Pick<DayList, "days" | "at">): string | null {
  if (list.at == null || !list.days.length) return null;
  const want = lastClosedSession(list.at, 20);
  return list.days[list.days.length - 1] < want ? want : null;
}

export type GapTally = {
  lists: number;
  /** Sessions inside the lists' spans (held plus missing). */
  sessions: number;
  missing: number;
  /** Lists with at least one session missing inside their span. */
  listsWithMissing: number;
  /** Lists whose newest bar is older than the read's last closed session. */
  newestBehind: number;
  /** Up to `keep` missing sessions: [symbol, store, day, "span" | "newest"]. */
  examples: Array<[string, DayList["store"], string, "span" | "newest"]>;
};

export type MissingPair = { symbol: string; day: string; where: "span" | "newest"; store: DayList["store"] };

/** The tally per store and every missing (symbol, session) pair, for the second-store read. */
export function tallyGaps(lists: readonly DayList[], keep = 40): { byStore: Record<DayList["store"], GapTally>; pairs: MissingPair[] } {
  const blank = (): GapTally => ({ lists: 0, sessions: 0, missing: 0, listsWithMissing: 0, newestBehind: 0, examples: [] });
  const byStore: Record<DayList["store"], GapTally> = { breakout: blank(), volumes: blank() };
  const pairs: MissingPair[] = [];
  for (const l of lists) {
    if (!l.days.length) continue;
    const t = byStore[l.store];
    t.lists++;
    const miss = missingInSpan(l.days);
    t.sessions += l.days.length + miss.length;
    t.missing += miss.length;
    if (miss.length) t.listsWithMissing++;
    for (const d of miss) {
      pairs.push({ symbol: l.symbol, day: d, where: "span", store: l.store });
      if (t.examples.length < keep) t.examples.push([l.symbol, l.store, d, "span"]);
    }
    const behind = newestBehind(l);
    if (behind) {
      t.newestBehind++;
      pairs.push({ symbol: l.symbol, day: behind, where: "newest", store: l.store });
      if (t.examples.length < keep) t.examples.push([l.symbol, l.store, behind, "newest"]);
    }
  }
  return { byStore, pairs };
}

/**
 * Each missing pair judged by the second price store (closes_daily, any source): a stored close that session means the
 * stock traded and Yahoo's daily chart left that bar out or blank (empty volume is the likeliest cause: the parsers keep
 * no bar without both); no close means the session may have had no trade at all (a halt), so the drop says nothing.
 */
export function judgePairs(pairs: readonly MissingPair[], closes: ReadonlyMap<string, string>): { withClose: number; noClose: number; bySource: Record<string, number>; withCloseExamples: Array<[string, string, string]> } {
  const out = { withClose: 0, noClose: 0, bySource: {} as Record<string, number>, withCloseExamples: [] as Array<[string, string, string]> };
  for (const p of pairs) {
    const src = closes.get(`${p.symbol}|${p.day}`);
    if (src == null) {
      out.noClose++;
      continue;
    }
    out.withClose++;
    out.bySource[src] = (out.bySource[src] ?? 0) + 1;
    if (out.withCloseExamples.length < 40) out.withCloseExamples.push([p.symbol, p.day, src]);
  }
  return out;
}

/**
 * The registered records whose inputs come through the stock bar parser (parseYahooBars, equity kind: the only kind
 * whose bar needs a volume, VOLUME_KINDS), with the reader and what a dropped session does there. Traced by hand from
 * main on 2026-12-25; the test checks every id is in research/register.json.
 */
export const FED_RECORDS: ReadonlyArray<{ id: string; via: string; effect: string }> = [
  { id: "2026-12-05-breakout-rules-forward", via: "breakout-forward.server.ts readChart (stocks)", effect: "each rule's lookback counts bars, so a dropped session stretches it one session; a dropped session D leaves D unread" },
  { id: "2026-12-06-explosive-board-forward", via: "explosive-board.server.ts charts for the shortlist", effect: "the board's 50-session volume average, gap and up5 counted by bar" },
  { id: "2026-12-08-explosive-board-forward-v2", via: "explosive-board.server.ts charts for the shortlist", effect: "as the board record" },
  { id: "2026-12-06-explosive-h2-dtc-catalyst-rvol-forward", via: "explosive-forward.ts stockSession", effect: "a dropped session D leaves the row without its daily move (bars.days.indexOf(D) < 1)" },
  { id: "2026-12-06-explosive-h5-gap-rvol-5min-forward", via: "explosive-forward.ts stockSession", effect: "a dropped session D leaves the gap-up row without its prior close, move or cost tier" },
  { id: "2026-12-06-explosive-h3-otm-calls-forward", via: "explosive-forward.ts explodeAfter", effect: "the 21-bar horizon reaches one session further per dropped bar" },
  { id: "2026-12-07-squeeze-watch-forward", via: "explosive-board.server.ts board chart parts and cheap-breakout.ts breakoutDigest (Under $10)", effect: "above20, rvol2 within 5 and up5 counted by bar" },
  { id: "2026-12-07-squeeze-v2-forward", via: "as squeeze v1", effect: "the same chart parts" },
  { id: "2026-12-08-squeeze-v3-forward", via: "as squeeze v1, plus the closes t-20..t", effect: "the same chart parts and a 20-bar close window" },
];
