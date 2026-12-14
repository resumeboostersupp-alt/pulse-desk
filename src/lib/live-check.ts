// The live check's summary as the site keeps it (watch, owner 2026-12-13: "Yes, queue both"). A GitHub job
// (.github/workflows/live-check.yml, scripts/smoke.mjs) loads every page and sub-tab after each deploy and once a day,
// then posts this summary to /api/jobs?livecheck=store (cron secret). It is kept in kv "live-check" and read by
// /api/health (a compact block, never part of "ok"), the Data status block and the header's health dot.
// Pure: tested in live-check.test.ts.

export const LIVE_CHECK_KEY = "live-check";
/** The check runs after each deploy and at least once a day; older than this, its verdict is out of date. */
export const LIVE_CHECK_LIMIT_HOURS = 30;

export type LiveLevel = "green" | "amber" | "red";
export type LiveFailure = { where: string; kind: string; text: string };
export type LiveCheckSummary = {
  at: string;
  build: string | null;
  expected: string | null;
  buildMatched: boolean | null;
  level: LiveLevel;
  pages: number;
  loads: number;
  hard: number;
  soft: number;
  allowed: number;
  expiredAllow: number;
  hardByKind: Record<string, number>;
  softByKind: Record<string, number>;
  firstContentMs: { median: number | null; p95: number | null };
  durationMs: number | null;
  runUrl: string | null;
  failures: LiveFailure[];
};

const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? [...x].map((c) => (c.charCodeAt(0) < 32 ? " " : c)).join("").replace(/ {2,}/g, " ").trim().slice(0, max) : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.min(Math.round(x), 1_000_000) : 0);
const msOrNull = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x) : null);
const KIND = /^[a-z*-]{1,24}$/;
const kinds = (x: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (x && typeof x === "object" && !Array.isArray(x)) for (const [k, v] of Object.entries(x)) if (KIND.test(k) && Object.keys(out).length < 20) out[k] = count(v);
  return out;
};
const RUN_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;

/**
 * The posted summary, cleaned: only the known fields, strings cut short, at most 25 failures, a level that agrees
 * with the counts (any hard finding is red whatever was posted). Null when it is not a summary at all.
 */
export function cleanLiveCheck(raw: unknown, nowMs: number = Date.now()): LiveCheckSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const at = str(r.at, 40);
  if (!at || !Number.isFinite(Date.parse(at)) || Date.parse(at) > nowMs + 10 * 60_000) return null;
  const loads = count(r.loads);
  if (loads === 0) return null;
  const hard = count(r.hard);
  const soft = count(r.soft);
  const expiredAllow = count(r.expiredAllow);
  const posted = r.level === "green" || r.level === "amber" || r.level === "red" ? r.level : "amber";
  const level: LiveLevel = hard > 0 ? "red" : posted === "red" ? "amber" : posted === "green" && (soft > 0 || expiredAllow > 0) ? "amber" : posted;
  const fc = (r.firstContentMs && typeof r.firstContentMs === "object" ? r.firstContentMs : {}) as Record<string, unknown>;
  const failures = (Array.isArray(r.failures) ? r.failures : [])
    .slice(0, 25)
    .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
    .map((f) => ({ where: str(f.where, 80) ?? "?", kind: KIND.test(String(f.kind)) ? String(f.kind) : "other", text: str(f.text, 240) ?? "" }));
  const runUrl = str(r.runUrl, 200);
  return {
    at: new Date(Date.parse(at)).toISOString(),
    build: str(r.build, 64),
    expected: str(r.expected, 64),
    buildMatched: typeof r.buildMatched === "boolean" ? r.buildMatched : null,
    level,
    pages: count(r.pages),
    loads,
    hard,
    soft,
    allowed: count(r.allowed),
    expiredAllow,
    hardByKind: kinds(r.hardByKind),
    softByKind: kinds(r.softByKind),
    firstContentMs: { median: msOrNull(fc.median), p95: msOrNull(fc.p95) },
    durationMs: msOrNull(r.durationMs),
    runUrl: runUrl && RUN_URL.test(runUrl) ? runUrl : null,
    failures,
  };
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
const hoursWords = (h: number): string => (h < 1 ? plural(Math.max(1, Math.round(h * 60)), "minute") : h < 48 ? plural(Math.round(h), "hour") : plural(Math.round(h / 24), "day"));

/**
 * The line shown as "Last live check" (Data status) and the compact block /api/health carries. Level: the check's own,
 * except amber when no check is stored or the last one is older than LIVE_CHECK_LIMIT_HOURS (a red one stays red).
 */
export function liveCheckLine(s: LiveCheckSummary | null, nowMs: number = Date.now()): { level: LiveLevel; ageHours: number | null; text: string; stale: boolean } {
  if (!s) return { level: "amber", ageHours: null, stale: true, text: "Last live check: none stored yet. A GitHub job loads every page and sub-tab after each deploy and once a day." };
  const ageHours = Math.max(0, (nowMs - Date.parse(s.at)) / 3_600_000);
  const stale = ageHours > LIVE_CHECK_LIMIT_HOURS;
  const level: LiveLevel = s.level === "red" ? "red" : stale ? "amber" : s.level;
  const build = s.build ? ` of build ${s.build.slice(0, 7)}` : "";
  const what =
    s.hard > 0
      ? `${s.hard} failing on ${s.loads} page loads${s.failures[0] ? ` (first: ${s.failures[0].where}, ${s.failures[0].text})` : ""}`
      : s.soft > 0 || s.expiredAllow > 0
        ? `nothing broken on ${s.loads} page loads; ${s.soft} thing${s.soft === 1 ? "" : "s"} to look at${s.expiredAllow ? `, ${s.expiredAllow} expired allowlist entr${s.expiredAllow === 1 ? "y" : "ies"}` : ""}`
        : `every one of ${s.loads} page loads clean`;
  const late = stale ? ` That is over ${LIVE_CHECK_LIMIT_HOURS} hours ago: the job has missed its daily run.` : "";
  const mismatch = s.expected && s.buildMatched === false ? ` It expected build ${s.expected.slice(0, 7)} and the site still served another.` : "";
  return { level, ageHours, stale, text: `Last live check${build}, ${hoursWords(ageHours)} ago: ${what}.${mismatch}${late}` };
}
