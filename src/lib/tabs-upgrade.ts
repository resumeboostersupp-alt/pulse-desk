// Tabs upgrade (owner 2026-12-07: "continue upgrading every single tab of the platform and make sure we're showing
// every stock and asset"). Pure helpers for the page changes: thumbnails carried by the stored Patterns scan, sorting
// and "showing N of M" for lists, saved views and the "why is this empty" lines. Nothing here scores, ranks for a pick,
// or predicts; every figure comes from what a page already has. Pure: node tests and the browser both load it.

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

// ------------------------------------------------------------------ Patterns thumbnails

/** Daily closes a Patterns thumbnail shows (about three months of sessions). */
export const THUMB_SESSIONS = 63;

/**
 * The last `n` finished daily closes of a scanned market, rounded to five significant figures, for the Patterns
 * thumbnail. The scan already holds these bars, so the page no longer asks Yahoo again for them (loadThumbs took
 * 11.5 s in the 2026-12-07 sweep). Bad closes (zero, negative, not a number) are dropped; fewer than two gives [].
 */
export function thumbCloses(bars: ReadonlyArray<{ c: number }> | null | undefined, n: number = THUMB_SESSIONS): number[] {
  if (!Array.isArray(bars) || n < 2) return [];
  const out = bars
    .slice(-n)
    .map((b) => b?.c)
    .filter((c): c is number => finite(c) && c > 0)
    .map((c) => Number(c.toPrecision(5)));
  return out.length >= 2 ? out : [];
}

/** Splits wanted thumbnail ids into those a row already carries and those still to ask for (in order, no repeats). */
export function thumbsToAsk(ids: readonly string[], carried: Readonly<Record<string, readonly number[] | undefined>>, max: number): { have: Record<string, number[]>; ask: string[] } {
  const have: Record<string, number[]> = {};
  const ask: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const c = carried[id];
    if (c && c.length >= 2) have[id] = [...c];
    else if (ask.length < max) ask.push(id);
  }
  return { have, ask };
}

// ------------------------------------------------------------------ opening any row on the Chart

export type QuoteKind = "equity" | "futures" | "crypto" | "fx";

/** The Chart's kind for a Live-page row kind. */
export function liveKindToQuoteKind(kind: string): QuoteKind {
  return kind === "future" ? "futures" : kind === "fx" ? "fx" : kind === "coin" ? "crypto" : "equity";
}

/**
 * The board row a list row stands for, by board id or by its Yahoo symbol (the Live page and the Futures and Currencies
 * extras carry Yahoo's "EURUSD=X" where the board's id is "EURUSD"). Null when the board does not carry it.
 */
export function findBoardRow<T extends { id: string; feed?: string | null; symbol?: string }>(board: readonly T[] | null | undefined, id: string): T | null {
  if (!board || !id) return null;
  return board.find((row) => row.id === id) ?? board.find((row) => row.feed === id) ?? null;
}

// ------------------------------------------------------------------ feeds that failed

export type FeedFailure = { at: number; why: string };
export type FeedFailures = Partial<Record<string, FeedFailure>>;

/** The line a page shows when its feed failed, so an empty list is never read as "nothing there". */
export function failedFeedLine(label: string, failure: FeedFailure | null | undefined, timeText: (ms: number) => string): string | null {
  if (!failure || !Number.isFinite(failure.at)) return null;
  const why = failure.why && failure.why !== "no answer" ? ` (${failure.why})` : "";
  return `The ${label} did not load at ${timeText(failure.at)}${why}. Anything empty below is empty because of that, not because there is nothing to show.`;
}

// ------------------------------------------------------------------ lists: "showing N of M", sorting, saved views

/** "Showing 12 of 40 groups" when cut, "All 40 groups" when not, "No groups" when none. */
export function showingLine(shown: number, total: number, noun: string): string {
  if (!(total > 0)) return `No ${noun}`;
  return shown >= total ? `All ${total.toLocaleString("en-US")} ${noun}` : `Showing ${shown.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${noun}`;
}

export type SortDir = "asc" | "desc";

/**
 * A stable sort by one value per row: numbers before text is not mixed (each key returns one type); missing values
 * (null, undefined, NaN) always go last whatever the direction. Returns a new array.
 */
export function sortBy<T>(rows: readonly T[], value: (row: T) => number | string | null | undefined, dir: SortDir): T[] {
  const keyed = rows.map((row, i) => ({ row, i, v: value(row) }));
  const missing = (v: unknown) => v == null || (typeof v === "number" && !Number.isFinite(v));
  keyed.sort((a, b) => {
    const am = missing(a.v);
    const bm = missing(b.v);
    if (am || bm) return am === bm ? a.i - b.i : am ? 1 : -1;
    const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), "en", { numeric: true, sensitivity: "base" });
    return c === 0 ? a.i - b.i : dir === "asc" ? c : -c;
  });
  return keyed.map((k) => k.row);
}

/** A saved list view read back from this browser: only known sort keys and directions are taken, else the fallback. */
export function readSavedView<K extends string>(raw: string | null | undefined, keys: readonly K[], fallback: { key: K; dir: SortDir; query?: string }): { key: K; dir: SortDir; query: string } {
  const base = { key: fallback.key, dir: fallback.dir, query: fallback.query ?? "" };
  if (!raw) return base;
  try {
    const v = JSON.parse(raw) as { key?: unknown; dir?: unknown; query?: unknown };
    const key = typeof v?.key === "string" && (keys as readonly string[]).includes(v.key) ? (v.key as K) : base.key;
    const dir = v?.dir === "asc" || v?.dir === "desc" ? v.dir : base.dir;
    const query = typeof v?.query === "string" ? v.query.slice(0, 80) : base.query;
    return { key, dir, query };
  } catch {
    return base;
  }
}
