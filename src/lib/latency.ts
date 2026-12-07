// How long each page server function takes on the server (latency round 2026-12-07). Pure: stored-answer.server.ts
// counts every answer into a small histogram per function and day (kv "latency:<UTC day>:<function>"), and the daily
// health check (health-daily.ts) reads the last two days and judges each function by its 95th percentile.
//
// The histogram has fixed edges, so two counts merge by adding them and a percentile is "at most the bucket's upper
// edge". The amber and red limits (1.5 s and 5 s) are edges, so a function at exactly the limit is never misjudged.

/** Upper edges of the buckets in ms; the last bucket has no upper edge. */
export const LATENCY_EDGES_MS = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 8000, 13000, 20000] as const;
/** A page function whose 95th percentile is above this is amber, above the second figure red. */
export const LATENCY_AMBER_MS = 1500;
export const LATENCY_RED_MS = 5000;
/** Fewer answers than this in the window: listed, never judged (one cold read must not turn the check red). */
export const LATENCY_MIN_COUNT = 10;
export const LATENCY_KEY_PREFIX = "latency:";

/** One function's counts: b<i> is how many answers fell in bucket i; n and sum (ms) for the mean. */
export type LatencyHist = Record<string, number>;

/** The bucket a duration falls in. */
export function bucketOf(ms: number): number {
  const v = Number.isFinite(ms) && ms > 0 ? ms : 0;
  for (let i = 0; i < LATENCY_EDGES_MS.length; i++) if (v <= LATENCY_EDGES_MS[i]) return i;
  return LATENCY_EDGES_MS.length;
}

/** Adds one duration to a histogram (in place) and returns it. */
export function addDuration(h: LatencyHist, ms: number): LatencyHist {
  const k = `b${bucketOf(ms)}`;
  h[k] = (h[k] ?? 0) + 1;
  h.n = (h.n ?? 0) + 1;
  h.sum = (h.sum ?? 0) + (Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0);
  return h;
}

/** Two histograms added together (a new object). */
export function mergeHist(a: LatencyHist | null | undefined, b: LatencyHist | null | undefined): LatencyHist {
  const out: LatencyHist = {};
  for (const h of [a, b]) {
    if (!h || typeof h !== "object") continue;
    for (const [k, v] of Object.entries(h)) if (typeof v === "number" && Number.isFinite(v)) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

/** The q-th quantile as the upper edge of its bucket (ms); Infinity for the open last bucket; null with no counts. */
export function quantileMs(h: LatencyHist, q: number): number | null {
  const n = Number(h.n) || 0;
  if (n <= 0) return null;
  const want = Math.max(1, Math.ceil(q * n));
  let seen = 0;
  for (let i = 0; i <= LATENCY_EDGES_MS.length; i++) {
    seen += Number(h[`b${i}`]) || 0;
    if (seen >= want) return i < LATENCY_EDGES_MS.length ? LATENCY_EDGES_MS[i] : Infinity;
  }
  return Infinity;
}

export type LatencyRow = { fn: string; n: number; p50: number | null; p95: number | null; meanMs: number | null };

/** One row per function from the stored histograms (any number of days per function, added together). */
export function latencyRows(stored: ReadonlyArray<{ fn: string; hist: LatencyHist }>): LatencyRow[] {
  const by = new Map<string, LatencyHist>();
  for (const s of stored) by.set(s.fn, mergeHist(by.get(s.fn), s.hist));
  return [...by]
    .map(([fn, h]) => {
      const n = Number(h.n) || 0;
      return { fn, n, p50: quantileMs(h, 0.5), p95: quantileMs(h, 0.95), meanMs: n ? Math.round((Number(h.sum) || 0) / n) : null };
    })
    .sort((a, b) => a.fn.localeCompare(b.fn));
}

/** "at most 300 ms", "over 20 s", "–". */
export function msText(ms: number | null): string {
  if (ms == null) return "–";
  if (ms === Infinity) return `over ${LATENCY_EDGES_MS[LATENCY_EDGES_MS.length - 1] / 1000} s`;
  return ms >= 1000 ? `at most ${(ms / 1000).toFixed(ms % 1000 ? 1 : 0)} s` : `at most ${ms} ms`;
}

export type LatencyItem = { id: string; level: "green" | "amber" | "red"; text: string };

/**
 * The daily check's items: one per page function (background refreshes, named "<fn>.refresh", are listed in the
 * summary line but never judged: no visitor waits on them). Amber when p95 > 1.5 s, red when p95 > 5 s, with at least
 * LATENCY_MIN_COUNT answers in the window.
 */
export function judgeLatency(rows: readonly LatencyRow[] | undefined): LatencyItem[] {
  if (!rows) return [{ id: "latency", level: "amber", text: "Server times were not checked (no facts were gathered)." }];
  const page = rows.filter((r) => !r.fn.endsWith(".refresh"));
  if (!page.length) return [{ id: "latency", level: "amber", text: "No server times are stored yet: no page function has answered since the counts began." }];
  const items: LatencyItem[] = [];
  for (const r of page) {
    const base = `${r.fn}: ${r.n} answers, median ${msText(r.p50)}, 95th percentile ${msText(r.p95)}`;
    if (r.n < LATENCY_MIN_COUNT) {
      items.push({ id: `latency-${r.fn}`, level: "green", text: `${base} (too few answers to judge).` });
      continue;
    }
    const p95 = r.p95 ?? 0;
    const level = p95 > LATENCY_RED_MS ? "red" : p95 > LATENCY_AMBER_MS ? "amber" : "green";
    items.push({ id: `latency-${r.fn}`, level, text: level === "green" ? `${base}.` : `${base}: over the ${level === "red" ? "5 s" : "1.5 s"} limit.` });
  }
  const bg = rows.filter((r) => r.fn.endsWith(".refresh"));
  if (bg.length) items.push({ id: "latency-refresh", level: "green", text: `Background refreshes (no visitor waits on these): ${bg.map((r) => `${r.fn.replace(/\.refresh$/, "")} median ${msText(r.p50)}`).join(", ")}.` });
  return items;
}

/** The UTC day of a time, as the kv keys name it. */
export const latencyDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
