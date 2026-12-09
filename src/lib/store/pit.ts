// The point-in-time store's rules (migration 0068_pit_store.sql; research/models4-design.md §2). Pure: no database, no
// clock. pit.server.ts writes and reads with these; backfills and research scripts use them on files.
//
// The three rules that keep backtests honest:
//   1. known_at is when anyone could have known the value: the source's release time when it gives one, ALFRED's
//      real-time start for FRED series, else the time we read it (never earlier); history from a backfill uses the
//      period end plus the series' stated publication lag (conservative), marked 'lag-rule'.
//   2. A revision is a new row (revision n+1) holding the value it replaced; nothing is overwritten. A reading that
//      repeats the newest value writes nothing.
//   3. asOf(t) returns, per period, the newest revision known at or before t: a replay of day D sees only what was
//      known on day D.

export type KnownBasis = "release" | "alfred" | "fetched" | "lag-rule";

export type Observation = {
  seriesId: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  revision: number;
  value: number | null;
  prevValue: number | null;
  knownAt: string; // ISO time
  knownBasis: KnownBasis;
  fetchedAt: string; // ISO time
  realtimeEnd?: string | null;
  linked?: Record<string, number> | null;
  readerId?: string;
};

/** An incoming reading before it is placed among the series' kept revisions. */
export type Reading = {
  periodStart: string;
  periodEnd?: string;
  value: number | null;
  /** The source's own release time, when it states one. */
  releasedAt?: string | null;
  linked?: Record<string, number> | null;
};

export type SeriesSpec = {
  seriesId: string;
  source: string;
  unit: string;
  frequency: "1d" | "1w" | "1mo" | "8h";
  description: string;
  /** Plain words and the rule a backfill uses: e.g. { days: 1 } = known one day after the period ends. */
  publicationLag: { days: number; note: string };
  readerId: string;
};

const DAY = 86_400_000;
const sameValue = (a: number | null, b: number | null) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b)));

/** known_at for a live reading: the source's release time if given and not after we read it, else the read time. */
export function knownAtOf(reading: Pick<Reading, "releasedAt">, fetchedAt: string): { knownAt: string; basis: KnownBasis } {
  const rel = reading.releasedAt ? Date.parse(reading.releasedAt) : NaN;
  const got = Date.parse(fetchedAt);
  if (Number.isFinite(rel) && rel <= got) return { knownAt: new Date(rel).toISOString(), basis: "release" };
  return { knownAt: new Date(got).toISOString(), basis: "fetched" };
}

/** known_at for history from a backfill: the end of the period's day (UTC) plus the publication lag in days. */
export function lagRuleKnownAt(periodEnd: string, lagDays: number): string {
  return new Date(Date.parse(`${periodEnd}T23:59:59Z`) + Math.max(0, lagDays) * DAY).toISOString();
}

/**
 * The rows to write for incoming readings, given the series' kept rows (any order). Per period: no kept row -> revision
 * 0; the newest kept revision has the same value -> nothing; else revision n+1 with prev_value = the newest kept value.
 */
export function plan(
  spec: Pick<SeriesSpec, "seriesId" | "readerId">,
  kept: ReadonlyArray<Pick<Observation, "periodStart" | "revision" | "value">>,
  incoming: readonly Reading[],
  fetchedAt: string,
  opts: { basis?: KnownBasis; knownAt?: (r: Reading) => string } = {},
): Observation[] {
  const newest = new Map<string, { revision: number; value: number | null }>();
  for (const k of kept) {
    const cur = newest.get(k.periodStart);
    if (!cur || k.revision > cur.revision) newest.set(k.periodStart, { revision: k.revision, value: k.value });
  }
  const out: Observation[] = [];
  for (const r of incoming) {
    if (r.value != null && !Number.isFinite(r.value)) continue;
    const cur = newest.get(r.periodStart);
    if (cur && sameValue(cur.value, r.value)) continue;
    // A REVISION is known when it is read (graderfix 2026-12-09). The source's release time on a reading is the
    // period's first release: stamping a changed value with it back-dated the revision to before anyone could have
    // seen it (look-ahead for any replay as of a time in between). A backfill that carries each vintage's own time
    // (opts.knownAt) is unchanged.
    const k = opts.knownAt ? { knownAt: opts.knownAt(r), basis: opts.basis ?? "lag-rule" } : cur ? { knownAt: new Date(Date.parse(fetchedAt)).toISOString(), basis: "fetched" as const } : knownAtOf(r, fetchedAt);
    const row: Observation = {
      seriesId: spec.seriesId,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd ?? r.periodStart,
      revision: cur ? cur.revision + 1 : 0,
      value: r.value,
      prevValue: cur ? cur.value : null,
      knownAt: k.knownAt,
      knownBasis: k.basis as KnownBasis,
      fetchedAt,
      linked: r.linked ?? null,
      readerId: spec.readerId,
    };
    out.push(row);
    newest.set(r.periodStart, { revision: row.revision, value: row.value });
  }
  return out;
}

/** Per period, the newest revision known at or before t (ISO). Sorted by period. Rows known later are invisible. */
export function asOf<T extends Pick<Observation, "periodStart" | "revision" | "knownAt">>(rows: readonly T[], t: string): T[] {
  const cut = Date.parse(t);
  const best = new Map<string, T>();
  for (const r of rows) {
    if (Date.parse(r.knownAt) > cut) continue;
    const cur = best.get(r.periodStart);
    if (!cur || r.revision > cur.revision) best.set(r.periodStart, r);
  }
  return [...best.values()].sort((a, b) => (a.periodStart < b.periodStart ? -1 : a.periodStart > b.periodStart ? 1 : 0));
}

/**
 * ALFRED vintages (FRED's real-time periods) to observation rows. Each (date, realtime_start, realtime_end, value) is
 * the value FRED showed for `date` from realtime_start to realtime_end; sorted by realtime_start per date they become
 * revisions 0, 1, ... with known_at = realtime_start (ALFRED stamps whole days: the start of that day, New York, is
 * taken as 00:00 UTC of the next day to stay conservative) and realtime_end kept. "." values (missing) are skipped.
 */
export function alfredToObservations(
  seriesId: string,
  rows: ReadonlyArray<{ date: string; realtime_start: string; realtime_end: string; value: string | number }>,
  fetchedAt: string,
  readerId = "alfred",
): Observation[] {
  const byDate = new Map<string, Array<{ start: string; end: string; value: number }>>();
  for (const r of rows) {
    const v = typeof r.value === "number" ? r.value : Number(r.value);
    if (r.value === "." || !Number.isFinite(v)) continue;
    const list = byDate.get(r.date) ?? [];
    list.push({ start: r.realtime_start, end: r.realtime_end, value: v });
    byDate.set(r.date, list);
  }
  const out: Observation[] = [];
  for (const [date, list] of [...byDate.entries()].sort()) {
    list.sort((a, b) => (a.start < b.start ? -1 : 1));
    let prev: number | null = null;
    let rev = 0;
    for (const x of list) {
      if (prev != null && sameValue(prev, x.value)) continue;
      out.push({
        seriesId,
        periodStart: date,
        periodEnd: date,
        revision: rev++,
        value: x.value,
        prevValue: prev,
        knownAt: new Date(Date.parse(`${x.start}T00:00:00Z`) + DAY).toISOString(),
        knownBasis: "alfred",
        fetchedAt,
        realtimeEnd: x.end === "9999-12-31" ? null : new Date(Date.parse(`${x.end}T00:00:00Z`) + DAY).toISOString(),
        readerId,
      });
      prev = x.value;
    }
  }
  return out;
}

/** Month-end closes from daily [day, close] rows (the last close of each calendar month). */
export function monthEnds(rows: ReadonlyArray<readonly [string, number]>): Array<[string, number]> {
  const out = new Map<string, [string, number]>();
  for (const [d, c] of rows) if (Number.isFinite(c) && c > 0) out.set(d.slice(0, 7), [d, c]);
  return [...out.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
