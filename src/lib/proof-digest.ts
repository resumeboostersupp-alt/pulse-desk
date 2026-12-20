// The weekly digest (nextlevel bet 4, owner yes 2026-12-14: Sunday 18:00 New York, its own Actions job because the
// grade lane is full). One page a week, composed ONLY from what is already stored: the "What holds up" view (holds-up.ts)
// and how many live grades each claim gained since last week's digest, the register entries written this week and
// their verdicts, the retired readings, the exchanges' and the site's chances graded this week, the accuracy and live
// checks, and the changelog's releases. Nothing is scored here; no direction or return claim is made.
//
// Privacy (the repository is public): a digest lives only in the database (kv "proof-digest:<Sunday>") and on Proof
// behind the family lock. The job's answer, and so the public Actions log, carries the week and whether it was written,
// never the content. The only email is the health alert's content-free "the weekly digest is late".
//
// Append-only: one row per week, written once (insert ... on conflict do nothing), never rewritten.
// Pure: no database, no clock (the caller passes the time).
import type { HoldsUpView } from "./holds-up.ts";

export const DIGEST_PREFIX = "proof-digest:";
export const DIGEST_ZONE = "America/New_York";
/** Sunday (0), 18:00 New York. */
export const DIGEST_DAY = 0;
export const DIGEST_HOUR = 18;
/** The first Sunday the digest is due; the health item counts lateness from here until one exists. */
export const FIRST_DIGEST = "2026-12-20";
/** Amber when the newest digest is older than this many days, red past RED_DAYS (the health alert emails on red only). */
export const AMBER_DAYS = 8;
export const RED_DAYS = 15;

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** New York's calendar date, weekday and hour at a moment. */
export function nyParts(ms: number): { date: string; weekday: number; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: DIGEST_ZONE, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: DOW[parts.weekday] ?? 0, hour: Number(parts.hour) % 24 };
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/**
 * Whether a scheduled run may write this week's digest: Sunday from 18:00 to 23:59 New York. jobs1 (2026-12-20): it was
 * the 18:00 hour alone, so a start GitHub made more than an hour late (its scheduler is best effort; the Watch job ran 1
 * to 3 hours apart) wrote nothing and the week was lost. The digest is still written once a week and never rewritten,
 * and it still covers the week ending that Sunday (digestWeek), so a later write the same evening changes no figure.
 */
export const digestDue = (ms: number): boolean => {
  const p = nyParts(ms);
  return p.weekday === DIGEST_DAY && p.hour >= DIGEST_HOUR;
};

/**
 * The week a digest written now covers, named by its Sunday: the latest Sunday whose 18:00 New York has passed. A
 * forced mid-week run therefore writes LAST week's digest (if it is missing), never an early one for this week.
 */
export function digestWeek(ms: number): { week: string; from: string; to: string } {
  const p = nyParts(ms);
  const back = p.weekday === 0 ? (p.hour >= DIGEST_HOUR ? 0 : 7) : p.weekday;
  const week = addDays(p.date, -back);
  return { week, from: addDays(week, -6), to: week };
}

// ------------------------------------------------------------------ the digest

export type DigestHold = { id: string; claim: string; registerId: string; verdict: string; live: string; liveText: string; n: number | null; gradedThisWeek: number | null; correction: string };
export type DigestBets = { kind: string; name: string; whose: string; n: number; said: number; happened: number };
export type DigestRegister = { id: string; claim: string; verdict: string };
export type Digest = {
  v: 1;
  week: string;
  from: string;
  to: string;
  at: string;
  headline: string[];
  holds: DigestHold[];
  noLive: number;
  direction: string;
  retired: Array<{ id: string; name: string; testId: string }>;
  newlyRetired: string[];
  register: DigestRegister[];
  bets: DigestBets[];
  health: Array<{ name: string; level: string; text: string }>;
  shipped: Array<{ date: string; title: string }>;
};

export type DigestInputs = {
  at: number;
  holds: HoldsUpView;
  previous: Digest | null;
  /** Register entries with their registered date, short claim and ledger verdict. */
  register: ReadonlyArray<{ id: string; registered: string; claim: string; verdict: string }>;
  bets: readonly DigestBets[];
  health: ReadonlyArray<{ name: string; level: string; text: string }>;
  changelog: ReadonlyArray<{ date: string; title: string }>;
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function composeDigest(inp: DigestInputs): Digest {
  const { week, from, to } = digestWeek(inp.at);
  const prev = inp.previous;
  const shown = [...inp.holds.size, ...inp.holds.price];
  const holds: DigestHold[] = shown.map((l) => {
    const before = prev?.holds.find((h) => h.id === l.id)?.n ?? null;
    const n = l.record.n;
    return { id: l.id, claim: l.claim, registerId: l.registerId, verdict: l.verdict, live: l.record.state, liveText: l.record.text, n, gradedThisWeek: prev && n != null && before != null ? Math.max(0, n - before) : null, correction: l.correction };
  });
  const retired = inp.holds.retired.map((r) => ({ id: r.id, name: r.name, testId: r.testId }));
  const newlyRetired = prev ? retired.filter((r) => !prev.retired.some((p) => p.id === r.id)).map((r) => r.id) : [];
  const register = inp.register.filter((e) => e.registered >= from && e.registered <= to).map((e) => ({ id: e.id, claim: e.claim, verdict: e.verdict }));
  const shipped = inp.changelog.filter((r) => r.date >= from && r.date <= to).map((r) => ({ date: r.date, title: r.title }));
  const holding = holds.filter((h) => h.live === "holding").length;
  const below = holds.filter((h) => h.live === "below").length;
  const graded = holds.reduce((s, h) => s + (h.gradedThisWeek ?? 0), 0);
  const judged = register.filter((r) => /^(passed|passed in part|did not pass|too few to tell|void|withdrawn)$/.test(r.verdict));
  const passed = register.filter((r) => r.verdict === "passed" || r.verdict === "passed in part");
  const red = inp.health.filter((h) => h.level === "red");
  const headline = [
    `What holds up: ${holds.length} claims (sizes, ranges, fair prices; none about direction); ${holding} holding live, ${below} below backtest${prev ? `; ${graded.toLocaleString("en-US")} new live grades this week` : "; first digest, so no weekly change yet"}.`,
    `Register: ${register.length} test${register.length === 1 ? "" : "s"} written down this week; ${judged.length} judged so far, ${passed.length} passed at least in part.${newlyRetired.length ? ` ${newlyRetired.length} reading${newlyRetired.length === 1 ? "" : "s"} newly retired.` : ""}`,
    `${inp.bets.length ? `Chances graded this week: ${inp.bets.map((b) => `${b.name} said ${pct(b.said)}, happened ${pct(b.happened)} of ${b.n.toLocaleString("en-US")}`).join("; ")}.` : "No chance was graded this week."} Health: ${red.length ? `${red.length} red (${red.map((h) => h.name).join(", ")})` : "no red check"}; ${shipped.length} release${shipped.length === 1 ? "" : "s"} shipped.`,
  ];
  return { v: 1, week, from, to, at: new Date(inp.at).toISOString(), headline, holds, noLive: inp.holds.noLive.length, direction: inp.holds.direction, retired, newlyRetired, register, bets: [...inp.bets], health: [...inp.health], shipped };
}

/** Reads a stored digest back; anything that is not one is null. */
export function readDigest(raw: unknown): Digest | null {
  const v = typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  if (!v || typeof v !== "object") return null;
  const d = v as Partial<Digest>;
  return d.v === 1 && typeof d.week === "string" && Array.isArray(d.headline) && Array.isArray(d.holds) && Array.isArray(d.retired) ? (d as Digest) : null;
}

/** The health item: content-free (a date and an age only). */
export function digestHealth(newestWeek: string | null, nowMs: number): { level: "green" | "amber" | "red"; text: string; ageDays: number | null } {
  const since = newestWeek ?? FIRST_DIGEST;
  const days = Math.floor((nowMs - Date.parse(`${since}T23:00:00Z`)) / 86400_000);
  if (!newestWeek && days < 0) return { level: "green", ageDays: null, text: `The weekly digest has not been written yet; the first is due on Sunday ${FIRST_DIGEST} at 18:00 New York.` };
  const level = days > RED_DAYS ? "red" : days > AMBER_DAYS ? "amber" : "green";
  return { level, ageDays: Math.max(0, days), text: newestWeek ? `The weekly digest was last written for the week ending ${newestWeek} (${Math.max(0, days)} days ago; amber after ${AMBER_DAYS}, red after ${RED_DAYS}).` : `No weekly digest has been written since the first was due on ${FIRST_DIGEST} (${days} days ago).` };
}
