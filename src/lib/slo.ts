// Service levels you can see (enterprise1, 2026-12-19; owner brief: "load under 4 s at p95, data age within cadence,
// error rate under 1% ... a 30-day SLO and error-budget panel on Data status, and alert through ops1's issue path when
// a budget burns fast"). Pure: the samples are written by the live check's store (/api/jobs?livecheck=store) and by
// /api/health at most once an hour (table slo_samples, migration 0290); this file judges them.
//
// Each sample is a count of good events out of all events:
//   load    one sample per live check: 1 good of 1 when its first-content time at the 95th percentile was under 4 s;
//   errors  one sample per live check: loads with no failing hard finding, out of all loads;
//   fresh   one sample an hour: tab blocks whose stored data is within their cadence (tab-freshness.ts "fresh"), out of
//           the blocks whose age is known.
// The error budget is what the objective lets fail in 30 days: 1 - objective of the events. Budget left is the part
// of it not yet spent. A FAST burn is the last 3 days spending at 6 times the even rate or more (the whole month's
// budget gone in 5 days), on at least 2 samples: that is red, and the health alert turns it into a GitHub issue.

export type SloId = "load" | "errors" | "fresh";
/** alerts false: measured and shown, amber at worst (no issue) until its objective is set from its own samples. */
export type SloDef = { id: SloId; label: string; objective: number; promise: string; alerts: boolean };

export const SLOS: readonly SloDef[] = [
  // load and errors alert: the live check of 2026-12-19 22:25 UTC measured 1.8 s at p95 (limit 4 s) and 1 failing
  // load in 512 (0.2%, limit 1%), so a red is a real change. fresh does not alert yet: /api/health that evening had 21
  // of 35 tabs late (amber) on a Saturday, so 95% is the brief's figure, not one the site has been seen to keep; after
  // 30 days of samples the owner sets its objective (an owner decision) and turns alerts on.
  { id: "load", label: "Pages load fast", objective: 0.9, promise: "9 live checks in 10 see the 95th-percentile page show content within 4 s", alerts: true },
  { id: "errors", label: "Pages work", objective: 0.99, promise: "99% of page loads in the live check have no failing finding", alerts: true },
  { id: "fresh", label: "Data is fresh", objective: 0.95, promise: "95% of the tabs' data blocks are within their own cadence (measuring; no alert yet)", alerts: false },
];

export const WINDOW_DAYS = 30;
export const FAST_DAYS = 3;
export const FAST_BURN = 6;
export const LOAD_LIMIT_MS = 4000;
export const MIN_SAMPLES = 3;

export type SloSample = { at: number; sli: SloId; good: number; total: number };
export type SloLevel = "green" | "amber" | "red" | "unknown";
export type SloJudged = {
  id: SloId;
  label: string;
  objective: number;
  promise: string;
  samples: number;
  attained: number | null;
  budgetLeft: number | null;
  burnFast: number | null;
  level: SloLevel;
  text: string;
};

const pct = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`;

/** The live check's samples, from its stored summary (live-check.ts cleanLiveCheck keeps these fields). */
export function liveCheckSamples(s: { at?: string; loads?: number; failingLoads?: number | null; firstContentMs?: { p95?: number | null } | null } | null): SloSample[] {
  const at = Date.parse(String(s?.at ?? ""));
  if (!s || !Number.isFinite(at)) return [];
  const out: SloSample[] = [];
  const p95 = s.firstContentMs?.p95;
  if (typeof p95 === "number" && Number.isFinite(p95)) out.push({ at, sli: "load", good: p95 < LOAD_LIMIT_MS ? 1 : 0, total: 1 });
  const loads = Number(s.loads);
  const failing = s.failingLoads;
  if (Number.isFinite(loads) && loads > 0 && typeof failing === "number" && failing >= 0) out.push({ at, sli: "errors", good: Math.max(0, loads - Math.min(failing, loads)), total: loads });
  return out;
}

/** The hourly freshness sample, from the tabs as tab-freshness.ts judged them. */
export function freshSample(tabs: ReadonlyArray<{ blocks: ReadonlyArray<{ level: string }> }>, at: number): SloSample | null {
  let good = 0;
  let total = 0;
  for (const t of tabs) for (const b of t.blocks) {
    if (b.level === "unknown") continue;
    total++;
    if (b.level === "fresh") good++;
  }
  return total ? { at, sli: "fresh", good, total } : null;
}

/** One service level over the last WINDOW_DAYS, with its fast burn over the last FAST_DAYS. */
export function judgeSlo(def: SloDef, samples: readonly SloSample[], now: number): SloJudged {
  const from = now - WINDOW_DAYS * 86_400_000;
  const fastFrom = now - FAST_DAYS * 86_400_000;
  let good = 0;
  let total = 0;
  let fGood = 0;
  let fTotal = 0;
  let n = 0;
  let fN = 0;
  for (const s of samples) {
    if (s.sli !== def.id || s.at < from || s.at > now + 60_000 || !(s.total > 0)) continue;
    n++;
    good += s.good;
    total += s.total;
    if (s.at >= fastFrom) {
      fN++;
      fGood += s.good;
      fTotal += s.total;
    }
  }
  const allowed = 1 - def.objective;
  const base = { id: def.id, label: def.label, objective: def.objective, promise: def.promise, samples: n };
  if (!total) return { ...base, attained: null, budgetLeft: null, burnFast: null, level: "unknown", text: `${def.label}: no samples in ${WINDOW_DAYS} days yet.` };
  const attained = good / total;
  const budgetLeft = 1 - (1 - attained) / allowed;
  const burnFast = fN >= 2 && fTotal ? (1 - fGood / fTotal) / allowed : null;
  // Red needs MIN_SAMPLES (one slow first check after a quiet spell is not a month's verdict).
  const raw: SloLevel = n >= MIN_SAMPLES && (budgetLeft <= 0 || (burnFast != null && burnFast >= FAST_BURN)) ? "red" : budgetLeft <= 0 || budgetLeft < 0.25 || (burnFast != null && burnFast >= 2) ? "amber" : "green";
  const level: SloLevel = raw === "red" && !def.alerts ? "amber" : raw;
  const burnText = burnFast != null && burnFast >= 2 ? `; the last ${FAST_DAYS} days burn it ${burnFast.toFixed(1)}x the even rate` : "";
  return {
    ...base,
    attained,
    budgetLeft,
    burnFast,
    level,
    text: `${def.label}: ${pct(attained)} over ${WINDOW_DAYS} days against ${pct(def.objective)} (${n} sample${n === 1 ? "" : "s"}); ${budgetLeft > 0 ? `${pct(budgetLeft)} of the error budget left` : "the error budget is spent"}${burnText}.`,
  };
}

/** Every service level, the worst level and one sentence for the health answer. */
export function judgeSlos(samples: readonly SloSample[], now: number): { level: SloLevel; text: string; slos: SloJudged[] } {
  const slos = SLOS.map((d) => judgeSlo(d, samples, now));
  const order: SloLevel[] = ["unknown", "green", "amber", "red"];
  const level = slos.reduce<SloLevel>((w, s) => (order.indexOf(s.level) > order.indexOf(w) ? s.level : w), "unknown");
  const bad = slos.filter((s) => s.level === "red" || s.level === "amber");
  const text = bad.length ? bad.map((s) => s.text).join(" ") : slos.every((s) => s.level === "unknown") ? "No service-level samples yet." : "Every service level is within its error budget.";
  return { level, text, slos };
}

/** The newest fresh sample at or after this is recent enough: /api/health writes at most one an hour. */
export const FRESH_SAMPLE_EVERY_MS = 55 * 60_000;
