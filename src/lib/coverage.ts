// News coverage engine (feeds round 3, 2026-12-08, "catalyst detection from news"; GDELT refused this site and is never
// asked). Counted only from the headlines the site already keeps (news_items), so it adds no outside request:
//   - subjects: each company (ticker tag), coin, sector and event kind ("topic"). news_items carries no country tag,
//     so no per-country count is claimed;
//   - a count is DISTINCT STORIES: syndicated copies of one story share a cluster (news-pipeline.server.ts) and count once;
//   - per subject: stories per UTC day over the last 30 full days, and stories in the last 24 hours and the last hour;
//   - the usual is the mean over the days the pipeline kept anything at all (a day with no headline for any subject is
//     left out, never a zero); SD is the sample standard deviation with a floor of 1;
//   - Z = (stories in the last 24 hours - usual) / max(SD, 1). A SPIKE needs Z >= 3, at least 3 stories in the last
//     24 hours (the minimum-count guard: 1 story against a usual of 0 is not news), and at least 10 counted days.
// Shown as a fact about coverage, never as a forecast. Whether a spike comes before a larger move (size, not direction)
// is the forward test COVERAGE_TEST_ID, registered before any record was written; any change to COVERAGE_RULE is a new
// register entry. Pure.

export const COVERAGE_TEST_ID = "2026-12-08-coverage-spike-forward";
export const COVERAGE_KEY = "coverage-spikes";
export const COVERAGE_RULE = Object.freeze({ lookbackDays: 30, minDays: 10, sdFloor: 1, z: 3, minStories: 3 });

export type SubjectKind = "company" | "coin" | "sector" | "topic";
export type DayRow = { subject: string; day: string; n: number };
export type NowRow = { subject: string; n24: number; n1: number };
export type Coverage = {
  subject: string;
  kind: SubjectKind;
  name: string;
  n24: number;
  n1: number;
  usual: number;
  sd: number;
  z: number;
  days: number;
  spike: boolean;
};
export type CoverageStore = {
  v: 1;
  at: string;
  /** The UTC day the last 24 hours end in. */
  day: string;
  /** Subjects with enough counted days to be judged. */
  judged: number;
  /** Counted days (the pipeline kept something) in the window. */
  activeDays: number;
  spikes: Coverage[];
  /** The busiest judged subjects that are not spikes, for context (at most 20). */
  rising: Coverage[];
};

const DAY = 86400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** "t:NVDA" -> company NVDA; "c:BTC" coin; "s:Technology" sector; "k:fda" topic. */
export function splitSubject(subject: string): { kind: SubjectKind; name: string } | null {
  const m = /^([tcsk]):(.+)$/.exec(subject);
  if (!m) return null;
  const kind: SubjectKind = m[1] === "t" ? "company" : m[1] === "c" ? "coin" : m[1] === "s" ? "sector" : "topic";
  return { kind, name: m[2] };
}

/**
 * Coverage per subject from day counts (full UTC days before today) and the last-24-hour counts. `active` holds the
 * days on which the pipeline kept any headline; days outside it are not counted.
 */
export function coverageOf(days: readonly DayRow[], nowRows: readonly NowRow[], active: ReadonlySet<string>, now: number): Coverage[] {
  const today = isoDay(now);
  const window: string[] = [];
  for (let i = COVERAGE_RULE.lookbackDays; i >= 1; i--) {
    const d = isoDay(Date.parse(`${today}T00:00:00Z`) - i * DAY);
    if (active.has(d)) window.push(d);
  }
  const bySubject = new Map<string, Map<string, number>>();
  for (const r of days) {
    if (!Number.isFinite(r.n) || r.n < 0) continue;
    const m = bySubject.get(r.subject) ?? new Map<string, number>();
    m.set(r.day, (m.get(r.day) ?? 0) + r.n);
    bySubject.set(r.subject, m);
  }
  const out: Coverage[] = [];
  for (const nr of nowRows) {
    const who = splitSubject(nr.subject);
    if (!who) continue;
    const m = bySubject.get(nr.subject) ?? new Map<string, number>();
    const xs = window.map((d) => m.get(d) ?? 0);
    if (xs.length < COVERAGE_RULE.minDays) continue;
    const usual = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - usual) ** 2, 0) / Math.max(1, xs.length - 1));
    const z = (nr.n24 - usual) / Math.max(sd, COVERAGE_RULE.sdFloor);
    const spike = z >= COVERAGE_RULE.z && nr.n24 >= COVERAGE_RULE.minStories;
    out.push({ subject: nr.subject, kind: who.kind, name: who.name, n24: nr.n24, n1: nr.n1, usual, sd, z, days: xs.length, spike });
  }
  return out.sort((a, b) => b.z - a.z || (a.subject < b.subject ? -1 : 1));
}

/** The stored summary: every spike, and the 20 highest Z among the rest with Z >= 1. */
export function coverageStore(all: readonly Coverage[], activeDays: number, now: number): CoverageStore {
  return {
    v: 1,
    at: new Date(now).toISOString(),
    day: isoDay(now),
    judged: all.length,
    activeDays,
    spikes: all.filter((c) => c.spike),
    rising: all.filter((c) => !c.spike && c.z >= 1).slice(0, 20),
  };
}

const one = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

/** A plain line for one subject's coverage. */
export function coverageLine(c: Coverage): string {
  const what = c.spike ? "News coverage spike" : c.z >= 1 ? "News coverage above its usual" : "News coverage about usual";
  return `${what}: ${c.n24} distinct ${c.n24 === 1 ? "story" : "stories"} in the last 24 hours against a usual ${one(c.usual)} a day over ${c.days} counted days (${one(c.z)} standard deviations). A fact about coverage, not a forecast; whether spikes come before larger moves is an open test.`;
}

/** One sentence for the collector's note. */
export function coverageNote(s: CoverageStore): string {
  const names = s.spikes.slice(0, 6).map((c) => c.name).join(", ");
  return `news coverage: ${s.judged} subjects judged over ${s.activeDays} counted days; ${s.spikes.length} ${s.spikes.length === 1 ? "spike" : "spikes"}${names ? ` (${names}${s.spikes.length > 6 ? ", …" : ""})` : ""}`;
}

/** The forward record row for one day: flagged companies and every judged company (the comparison set). */
export type CoverageRecord = { day: string; spikes: Array<{ symbol: string; z: number; n24: number }>; judged: string[] };

export function coverageRecord(s: CoverageStore, all: readonly Coverage[]): CoverageRecord {
  return {
    day: s.day,
    spikes: s.spikes.filter((c) => c.kind === "company").map((c) => ({ symbol: c.name, z: Math.round(c.z * 100) / 100, n24: c.n24 })),
    judged: all.filter((c) => c.kind === "company").map((c) => c.name).sort(),
  };
}
