// Tick-to-screen delay of the live streams (feeds round 4, 2026-12-08). Pure.
//
// WHAT IS MEASURED. Every streamed tick carries the trade time its feed gave (asOf) and the time this browser received
// it (receivedAt). Their difference is the delay a visitor actually sees for that source: the feed's own latency, the
// network, and (for Yahoo's socket, which batches) its publishing interval. It is NOT clock-free: a browser whose clock
// is wrong shifts every sample by the same amount, so samples outside [-MAX_SKEW_MS, MAX_DELAY_MS] are dropped rather
// than believed, and a negative delay inside the skew allowance counts as zero.
// A tick older than MAX_DELAY_MS when it arrives is a replay (a socket's first message after it opens carries the last
// trade of a quiet market), not a delayed tick: it is not a sample.
//
// HOW IT IS KEPT. Per source a fixed-edge histogram (the same idea as latency.ts), so samples merge by adding and a
// percentile is "at most the bucket's upper edge". The browser keeps one per source and, at most once every five
// minutes and only with MIN_REPORT samples, hands its summary to the server (stream-delay.functions.ts), which keeps
// one row per source and hour (table feed_latency) for the health page. A summary is bounded and validated on the
// server; it is display only and feeds nothing else.
// GAPS. A socket that drops leaves no hole in the intraday chart: the chart's bars are re-read from the source every 60
// seconds (use-intraday.ts), so the longest stretch a chart can be missing after a drop is one refetch. A drop longer
// than GAP_MS between two ticks of a source while it had subscribers is counted here as a gap, so it is visible.

export const DELAY_EDGES_MS = [50, 100, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000] as const;
export const MAX_DELAY_MS = 120_000;
export const MAX_SKEW_MS = 2_000;
export const GAP_MS = 60_000;
export const MIN_REPORT = 20;
export const REPORT_EVERY_MS = 5 * 60_000;
export const DELAY_SOURCES = ["pyth", "yahoo", "coinbase", "kraken"] as const;
export type DelaySource = (typeof DELAY_SOURCES)[number];

export type DelayHist = { n: number; b: number[]; maxMs: number; gaps: number; lastAt: number | null };
export const emptyHist = (): DelayHist => ({ n: 0, b: new Array(DELAY_EDGES_MS.length + 1).fill(0), maxMs: 0, gaps: 0, lastAt: null });

const bucket = (ms: number): number => {
  for (let i = 0; i < DELAY_EDGES_MS.length; i++) if (ms <= DELAY_EDGES_MS[i]) return i;
  return DELAY_EDGES_MS.length;
};

/** Adds one tick (in place). Returns false when it is not a sample (a replay, or a clock that cannot be believed). */
export function addTick(h: DelayHist, asOf: number, receivedAt: number): boolean {
  if (!Number.isFinite(asOf) || !Number.isFinite(receivedAt)) return false;
  if (h.lastAt != null && receivedAt - h.lastAt > GAP_MS) h.gaps++;
  h.lastAt = receivedAt;
  const d = receivedAt - asOf;
  if (d < -MAX_SKEW_MS || d > MAX_DELAY_MS) return false;
  const ms = Math.max(0, d);
  h.b[bucket(ms)]++;
  h.n++;
  if (ms > h.maxMs) h.maxMs = ms;
  return true;
}

/** The delay at quantile q: the upper edge of the bucket holding it (the largest sample for the open last bucket). */
export function quantile(h: Pick<DelayHist, "n" | "b" | "maxMs">, q: number): number | null {
  if (!(h.n > 0)) return null;
  const want = Math.max(1, Math.ceil(q * h.n));
  let seen = 0;
  for (let i = 0; i < h.b.length; i++) {
    seen += h.b[i] ?? 0;
    if (seen >= want) return i < DELAY_EDGES_MS.length ? DELAY_EDGES_MS[i] : Math.round(h.maxMs);
  }
  return Math.round(h.maxMs);
}

export type DelaySummary = { source: DelaySource; samples: number; p50: number | null; p95: number | null; maxMs: number; gaps: number };
export const summarise = (source: DelaySource, h: DelayHist): DelaySummary => ({ source, samples: h.n, p50: quantile(h, 0.5), p95: quantile(h, 0.95), maxMs: Math.round(h.maxMs), gaps: h.gaps });

const SOURCE_WORD: Record<DelaySource, string> = { pyth: "Pyth", yahoo: "Yahoo", coinbase: "Coinbase", kraken: "Kraken" };
export const msWords = (ms: number | null): string => (ms == null ? "–" : ms < 1000 ? `under ${ms} ms` : `under ${ms / 1000} s`);

/** One line for the header's hover text and the health page; "" with no samples. */
export function delayText(rows: readonly DelaySummary[]): string {
  const shown = rows.filter((r) => r.samples > 0);
  if (!shown.length) return "";
  return `Tick to screen: ${shown.map((r) => `${SOURCE_WORD[r.source]} half ${msWords(r.p50)}, 95% ${msWords(r.p95)}${r.gaps ? `, ${r.gaps} gap${r.gaps === 1 ? "" : "s"} over a minute` : ""}`).join("; ")}.`;
}

/** A browser's summary as the server accepts it: known sources, whole numbers in range; anything else is dropped. */
export function cleanReport(input: unknown): DelaySummary[] {
  const out: DelaySummary[] = [];
  const int = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null);
  for (const r of Array.isArray(input) ? (input as Array<Record<string, unknown>>).slice(0, DELAY_SOURCES.length) : []) {
    const source = DELAY_SOURCES.find((s) => s === r?.source);
    const samples = int(r?.samples, 1_000_000);
    const p50 = int(r?.p50, MAX_DELAY_MS);
    const p95 = int(r?.p95, MAX_DELAY_MS);
    if (!source || samples == null || samples < MIN_REPORT || p50 == null || p95 == null || p95 < p50 || out.some((x) => x.source === source)) continue;
    out.push({ source, samples, p50, p95, maxMs: int(r?.maxMs, MAX_DELAY_MS) ?? p95, gaps: int(r?.gaps, 10_000) ?? 0 });
  }
  return out;
}
