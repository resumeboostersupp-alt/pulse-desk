// Each kept-copy feed's freshness against its own cadence (platform health round 2026-12-08). Pure.
//
// loadFeed (feed-cache.server.ts) writes, beside every feed's copy in kv "feed:<name>" (and runSections, feed-store.server.ts,
// beside each section's copy: its "at" and "every" only), its refresh time ("every": the
// cadence it is meant to be read at), when it was last read ("at"), any refusal pause, failed reads in a row since the
// last good one ("failures") and good reads in a row that held nothing ("emptyReads"). judgeFeeds turns those into one
// state per feed:
//   late     past twice its cadence since the last good read (the rule the brief set: late = past 2x cadence)
//   paused   a host refused it within the last day; it is not asked until the day is up
//   failing  its last 3 or more reads failed (it shows the last good copy, which may still be inside 2x cadence)
//   empty    its last 3 or more reads answered with nothing (a feed that "works" but writes nothing)
//   ok       none of these
//   unknown  no cadence recorded yet (a copy written before 2026-12-08; the next read records it)
// Feeds round 3 (2026-12-08): every feed has a class and a cadence in feed-classes.ts. A WARMED feed (the collector keeps
// it fresh) is judged by wall-clock age against its warmed cadence (its own, never under the collector's half-hour
// beat), even when its kv copy carries no "every" yet, and a warmed feed with no copy at all is late ("never read").
// An ON-VIEW feed (per symbol, or the page's own question) is judged "fresh when viewed": its reader reads through
// whenever its copy is older than its cadence, so its age says nothing; it is listed only when its reads fail or come
// back empty. RETIRED keys are not judged. The counts (and the header) cover warmed feeds only; on-view and unlisted
// keys are counted beside them.

import { gatedHost, gateWords } from "./ingest/refused-hosts.ts";
import { oldPauseLapsed, storedHold } from "./ingest/stored-pauses.ts";
import { FEED_RULES, ruleFor, warmedCadenceMs, type FeedClass } from "./feed-classes.ts";
import { feedMaxAgeHours } from "./source-watch.ts";

export type FeedRow = { key: string; value: unknown };
export type FeedState = "ok" | "late" | "paused" | "failing" | "empty" | "unknown";
/** "unlisted": a kept key no rule in feed-classes.ts names (an old copy, or a reader added without a rule). */
/**
 * "step" (feed audit round 5, 2026-12-09): a copy a collector step writes on that step's own schedule (the news lanes,
 * the House index, the Fed balance sheet, the listing master...). No reader rule names it because no reader refreshes
 * it; it is judged by age against its own max age in source-watch.ts FEED_MAX_AGE_HOURS, the limit the daily check
 * already uses. Before this round these 29 copies were "unlisted" and judged against nothing.
 */
export type FeedCls = FeedClass | "unlisted" | "step";
export type FeedCheck = { key: string; state: FeedState; cls: FeedCls; everyHours: number | null; ageHours: number | null; /** The last good read (ISO), or null. */ readAt?: string | null; failures: number; emptyReads: number; text: string } & Partial<FeedMonitor>;
/**
 * The always-live monitor's words for one feed (feeds round 4): live (on time), late (past its cadence, failing or
 * answering empty), refused (the source turned a request down; the reader waits a day), or paused by us (its host is on
 * the refused list, ingest/refused-hosts.ts, and is not asked until the owner clears it). With the reason in plain
 * words and when the next read is due (ISO; null when it is "the next collector run" or never).
 */
export type FeedMonitor = { status: "live" | "late" | "refused" | "paused-by-us"; reason: string; nextTry: string | null };
export type FeedVerdict = {
  /** Warmed feeds only: these are the header's figures. */
  counts: Record<FeedState, number>;
  total: number;
  /** Warmed feeds that are late, failing or empty, and on-view feeds that are failing or empty. */
  problems: FeedCheck[];
  feeds: FeedCheck[];
  /** On-view feeds (judged when viewed): how many, and how many fail or answer empty. */
  onView: { total: number; failing: number; empty: number; paused: number };
  /** Kept keys no rule names; never part of the header. */
  unlisted: number;
  /** audit24: warmed feeds counted as paused whose every host is gated (the owner's pause or the refused list). */
  pausedByUs?: number;
  /** Copies kept by collector steps, judged against their own max age (round 5). */
  step?: { total: number; late: number };
};

/** Failed (or empty) reads in a row before a feed is listed. */
export const STREAK = 3;
const DAY = 86400_000;
const HOUR = 3600_000;

const asObject = (v: unknown): Record<string, unknown> | null => {
  if (typeof v === "string") {
    try {
      return asObject(JSON.parse(v));
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const hours = (ms: number) => Math.round((ms / HOUR) * 10) / 10;
const span = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes` : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);

export function judgeFeed(row: FeedRow, now: number): FeedCheck {
  return { ...judgeBase(row, now), ...monitorOf(row, now) };
}

/** The monitor's status, reason and next try for one kept feed (see FeedMonitor). */
export function monitorOf(row: FeedRow, now: number): FeedMonitor {
  const c = judgeBase(row, now);
  const rule = ruleFor(row.key);
  const v = asObject(row.value) ?? {};
  const at = num(v.at) ?? readAtMs(v);
  const pausedAt = num(v.pausedAt);
  const everyMs = c.everyHours != null ? c.everyHours * HOUR : null;
  const due = at != null && at > 0 && everyMs != null ? at + everyMs : null;
  const iso = (ms: number | null) => (ms != null && ms > now ? new Date(ms).toISOString() : null);
  const hosts = rule?.hosts ?? [];
  const gated = hosts.filter((h) => gatedHost(h) != null);
  if (hosts.length > 0 && gated.length === hosts.length) return { status: "paused-by-us", reason: `${gated.join(", ")} ${gateWords(gated, "refused this site and is on the refused list")}; no request is made until the owner clears it.`, nextTry: null };
  if (c.state === "paused") return { status: "refused", reason: "The source turned a request down; the reader waits a day and then asks once.", nextTry: iso(pausedAt != null ? pausedAt + DAY : null) };
  if (c.cls === "step") return c.state === "ok" ? { status: "live", reason: "Written by its collector step within its limit.", nextTry: null } : { status: "late", reason: `${c.ageHours == null ? "No write time is recorded for it." : `Last written ${span(c.ageHours)} ago, past its ${span(c.everyHours ?? 0)} limit.`} Its collector step writes it when it next has something to read.`, nextTry: null };
  // tabs17: a warmed feed past its due time but not yet past twice its cadence said "Read within its cadence" with no
  // due time (the due time had passed); it now says it is overdue, and when it turns late.
  if (c.state === "ok" && c.cls === "warmed" && due != null && everyMs != null && due <= now) return { status: "live", reason: `Due ${span((now - due) / HOUR)} ago and not read yet; late if not read by ${new Date(due + everyMs).toISOString().slice(0, 16).replace("T", " ")} UTC (twice its cadence).`, nextTry: null };
  if (c.state === "ok") return { status: "live", reason: c.cls === "on-view" ? "Read when a page asks for it." : c.cls === "retired" ? "Retired: no longer read." : "Read within its cadence.", nextTry: c.cls === "warmed" ? iso(due) : null };
  const why = c.state === "failing" ? `Its last ${c.failures} reads failed.` : c.state === "empty" ? `Its last ${c.emptyReads} reads answered with nothing.` : c.state === "unknown" ? "No cadence has been recorded for it yet." : c.ageHours == null ? "It has never been read successfully." : `Last read ${span(c.ageHours)} ago, past twice its ${c.everyHours != null ? span(c.everyHours) : "set"} cadence.`;
  return { status: "late", reason: `${why} It is read again on the next collector run.`, nextTry: null };
}

/**
 * datacheck1: a section copy kept before its store wrote "at" (the Macro sections before tabs30, 12-22) carries only
 * "readAt", an ISO time. Read as no time at all, /api/feeds called macro-extra:bls, releases, claims, eia and stocks
 * "never read successfully" at 19:30Z although each had been read (bls at 13:32, eia on 12-18). Null when absent.
 */
function readAtMs(v: Record<string, unknown>): number | null {
  const t = typeof v.readAt === "string" ? Date.parse(v.readAt) : NaN;
  return Number.isFinite(t) && t > 0 ? t : null;
}

function judgeBase(row: FeedRow, now: number): FeedCheck {
  const v = asObject(row.value) ?? {};
  const rule = ruleFor(row.key);
  const stepLimit = rule ? null : feedMaxAgeHours(row.key);
  const cls: FeedCls = rule ? rule.cls : stepLimit != null ? "step" : "unlisted";
  // A step's copy may carry its time as an ISO string, or only as the row's own write time (rowAt, FEED_ROWS_SQL).
  const isoAt = typeof v.at === "string" && Number.isFinite(Date.parse(v.at)) ? Date.parse(v.at) : null;
  const at = cls === "step" ? (num(v.at) ?? isoAt ?? num(v.rowAt)) : (num(v.at) ?? readAtMs(v));
  // A warmed feed is held to its warmed cadence; the others to the "every" their reader stored (or their rule's).
  const every = rule?.cls === "warmed" ? warmedCadenceMs(rule) : (num(v.every) ?? rule?.everyMs ?? null);
  // weak47: a day kept by the reader itself is let go for the hosts the gate waits on (ingest/stored-pauses.ts).
  const pausedAt = oldPauseLapsed(rule?.hosts ?? [], v) ? null : num(v.pausedAt);
  const failures = num(v.failures) ?? 0;
  const emptyReads = num(v.emptyReads) ?? 0;
  const ageHours = at != null && at > 0 ? hours(now - at) : null;
  const everyHours = every != null && every > 0 ? hours(every) : null;
  const base = { key: row.key, cls, everyHours, ageHours, readAt: at != null && at > 0 ? new Date(at).toISOString() : null, failures, emptyReads };
  // audit24: a feed whose every host is gated (the owner's pause, or the refused list) is stopped at the gate, which
  // re-stamps its pause each day; it said "paused after a refusal 3 hours ago; asked again a day after it" beside a
  // reason line saying no request is made until the owner clears it. It now says what the reason line says.
  const gated = (rule?.hosts ?? []).filter((h) => gatedHost(h) != null);
  if (pausedAt != null && now - pausedAt < DAY && gated.length > 0 && gated.length === (rule?.hosts ?? []).length) return { ...base, state: "paused", text: `${row.key}: not asked: ${gated.join(", ")} ${gateWords(gated, gated.length === 1 ? "is on the refused list" : "are on the refused list")}; no request is made until the owner clears it${ageHours != null ? `; last read ${span(ageHours)} ago` : ""}.` };
  // weak47: the site-wide pause (ingest/stored-pauses.ts), whichever reader was refused.
  const held = (rule?.hosts ?? []).map((h) => storedHold(h, now));
  if (held.length && held.every((h) => h != null)) return { ...base, state: "paused", text: `${row.key}: not asked: ${rule!.hosts!.join(", ")} paused after a refusal (${held[0]}).` };
  if (pausedAt != null && now - pausedAt < DAY) return { ...base, state: "paused", text: `${row.key}: paused after a refusal ${span((now - pausedAt) / HOUR)} ago; asked again a day after it.` };
  if (cls === "retired") return { ...base, state: "ok", text: `${row.key}: retired (${rule?.why ?? "no longer read"}).` };
  if (cls === "step" && stepLimit != null) {
    const kept = { ...base, everyHours: stepLimit };
    if (ageHours == null) return { ...kept, state: "late", text: `${row.key}: kept by a collector step; no write time recorded.` };
    if (ageHours > stepLimit) return { ...kept, state: "late", text: `${row.key}: kept by a collector step; last written ${span(ageHours)} ago, past its ${span(stepLimit)} limit.` };
    return { ...kept, state: "ok", text: `${row.key}: kept by a collector step; last written ${span(ageHours)} ago (limit ${span(stepLimit)}).` };
  }
  if (cls === "on-view") {
    // Fresh when viewed: the reader reads through on a view of a stale copy, so only failed or empty reads count.
    if (failures >= STREAK) return { ...base, state: "failing", text: `${row.key}: its last ${failures} reads (on a page view) failed.` };
    if (emptyReads >= STREAK) return { ...base, state: "empty", text: `${row.key}: its last ${emptyReads} reads (on a page view) answered with nothing.` };
    return { ...base, state: "ok", text: `${row.key}: read when a page asks${ageHours != null ? `; last read ${span(ageHours)} ago` : ""}.` };
  }
  if (every == null || every <= 0) return { ...base, state: "unknown", text: `${row.key}: no cadence recorded yet${ageHours != null ? `; last read ${span(ageHours)} ago` : ""}.` };
  if (at == null || at <= 0) return { ...base, state: failures >= STREAK ? "failing" : "late", text: `${row.key}: never read successfully${failures ? ` (${failures} failed reads in a row)` : ""}.` };
  if (now - at > 2 * every) return { ...base, state: "late", text: `${row.key}: last read ${span(ageHours!)} ago, past twice its ${span(everyHours!)} cadence${failures ? `; ${failures} failed reads since` : ""}.` };
  if (failures >= STREAK) return { ...base, state: "failing", text: `${row.key}: its last ${failures} reads failed; showing the copy read ${span(ageHours!)} ago.` };
  if (emptyReads >= STREAK) return { ...base, state: "empty", text: `${row.key}: its last ${emptyReads} reads answered with nothing.` };
  return { ...base, state: "ok", text: `${row.key}: read ${span(ageHours!)} ago (cadence ${span(everyHours!)}).` };
}

/** The section stores of feed-store.server.ts (runSections), which keep the same "at" and "every" per section. */
// tabs30: "macro-extra:" (macro-extra.server.ts keeps "at" since then; its ":tried:" marks are not copies).
export const SECTION_PREFIXES = ["activity-index:", "rates-extra:", "hazards:", "weather-live:", "market-wide:", "nass-qs:", "macro-extra:"] as const;
/** A kept feed copy: a "feed:" key, or a section store's key that is not one of its host pauses. */
export const isFeedKey = (key: string) => key.startsWith("feed:") || (SECTION_PREFIXES.some((p) => key.startsWith(p)) && !key.includes(":pause:") && !key.includes(":tried:"));

/** The warmed feeds a rule names that have no kv copy at all: late, never read. */
function missingWarmed(seen: ReadonlySet<string>): FeedCheck[] {
  return FEED_RULES.filter((r) => r.cls === "warmed" && !r.prefix && !seen.has(r.key)).map((r) => ({ key: r.key, cls: "warmed" as const, state: "late" as const, everyHours: hours(warmedCadenceMs(r)), ageHours: null, failures: 0, emptyReads: 0, text: `${r.key}: never read yet; the collector's warm step reads it.` }));
}

/**
 * Every kept feed's state. The counts are the WARMED feeds' (a warmed feed with no copy at all counts as late);
 * problems are the warmed feeds that are late, failing or empty, then on-view feeds whose reads fail or come back empty,
 * the latest first. Retired keys are left out; unlisted keys are counted only.
 */
export function judgeFeeds(rows: FeedRow[], now: number): FeedVerdict {
  const kept = rows.filter((r) => typeof r.key === "string" && isFeedKey(r.key));
  const judged = kept.map((r) => judgeFeed(r, now));
  const feeds = [...judged.filter((f) => f.cls !== "retired"), ...missingWarmed(new Set(kept.map((r) => r.key)))];
  const counts: Record<FeedState, number> = { ok: 0, late: 0, paused: 0, failing: 0, empty: 0, unknown: 0 };
  const warmed = feeds.filter((f) => f.cls === "warmed");
  for (const f of warmed) counts[f.state]++;
  const onViewList = feeds.filter((f) => f.cls === "on-view");
  const onView = { total: onViewList.length, failing: onViewList.filter((f) => f.state === "failing").length, empty: onViewList.filter((f) => f.state === "empty").length, paused: onViewList.filter((f) => f.state === "paused").length };
  const ratio = (f: FeedCheck) => (f.ageHours ?? Infinity) / (f.everyHours ?? 1);
  const bad = (f: FeedCheck) => f.state === "late" || f.state === "failing" || f.state === "empty";
  const problems = [...warmed.filter(bad).sort((a, b) => ratio(b) - ratio(a)), ...onViewList.filter(bad).sort((a, b) => ratio(b) - ratio(a))];
  const stepList = feeds.filter((f) => f.cls === "step");
  const pausedByUs = warmed.filter((f) => f.state === "paused" && f.status === "paused-by-us").length;
  return { counts, total: warmed.length, problems, feeds, onView, unlisted: feeds.filter((f) => f.cls === "unlisted").length, step: { total: stepList.length, late: stepList.filter((f) => f.state === "late").length }, pausedByUs };
}

/**
 * tabs17 (brief: "every feed shows when it was last read and when it is due; the late ones show as late"): each feed the
 * collector keeps on a schedule (warmed, and the copies collector steps write), with its last good read, when the next
 * read is due and when it counts as late; late ones first (the most overdue first), then by due time. Warmed: due one
 * cadence after the read, late past two (judgeBase). Step copies: due and late at their max age (FEED_MAX_AGE_HOURS).
 * A paused feed is due when its day's pause ends. Feeds read only when a page asks have no due time and are left out.
 */
export type ScheduleRow = { key: string; cls: "warmed" | "step"; state: FeedState; lastRead: string | null; dueAt: string | null; lateAt: string | null; late: boolean; everyHours: number | null };
export function feedSchedule(feeds: readonly FeedCheck[], now: number): ScheduleRow[] {
  const iso = (ms: number | null) => (ms != null && Number.isFinite(ms) ? new Date(ms).toISOString() : null);
  const rows: ScheduleRow[] = [];
  for (const f of feeds) {
    if (f.cls !== "warmed" && f.cls !== "step") continue;
    const read = f.readAt ? Date.parse(f.readAt) : null;
    const every = f.everyHours != null ? f.everyHours * HOUR : null;
    const late = f.state === "late" || f.state === "failing" || f.state === "empty";
    let dueAt: number | null = null;
    let lateAt: number | null = null;
    if (f.state === "paused" && f.nextTry) dueAt = Date.parse(f.nextTry);
    else if (read != null && every != null) {
      dueAt = read + every;
      lateAt = f.cls === "warmed" ? read + 2 * every : read + every;
    }
    rows.push({ key: f.key, cls: f.cls, state: f.state, lastRead: f.readAt ?? null, dueAt: iso(dueAt), lateAt: iso(lateAt), late, everyHours: f.everyHours });
  }
  const over = (r: ScheduleRow) => (r.lateAt ? now - Date.parse(r.lateAt) : Infinity);
  return rows.sort((a, b) => (a.late !== b.late ? (a.late ? -1 : 1) : a.late ? over(b) - over(a) : (a.dueAt ?? "~").localeCompare(b.dueAt ?? "~") || a.key.localeCompare(b.key)));
}

/** One sentence for a health page. */
export function feedsSentence(v: Pick<FeedVerdict, "counts" | "total"> & Partial<Pick<FeedVerdict, "onView" | "unlisted" | "step" | "pausedByUs">>): string {
  const c = v.counts;
  // audit24: the feeds the gate holds (owner pause or refused list) are not "paused after a refusal".
  const byUs = Math.min(c.paused, Math.max(0, v.pausedByUs ?? 0));
  const refusedPause = c.paused - byUs;
  const parts = [`${c.ok} on time`, c.late ? `${c.late} late (past twice their cadence)` : null, c.failing ? `${c.failing} failing` : null, c.empty ? `${c.empty} answering with nothing` : null, refusedPause ? `${refusedPause} paused after a refusal` : null, byUs ? `${byUs} not asked until the owner clears ${byUs === 1 ? "it" : "them"} (an owner pause or the refused list)` : null, c.unknown ? `${c.unknown} with no cadence recorded yet` : null].filter(Boolean);
  const ov = v.onView;
  const onView = ov && ov.total ? ` Besides these, ${ov.total} feed${ov.total === 1 ? " is" : "s are"} read when a page asks (judged when viewed${ov.failing + ov.empty ? `: ${ov.failing + ov.empty} failing or empty` : ""}).` : "";
  const unlisted = v.unlisted ? ` ${v.unlisted} kept cop${v.unlisted === 1 ? "y is" : "ies are"} not named by any reader rule.` : "";
  const step = v.step?.total ? ` ${v.step.total} more are written by collector steps on their own schedule (${v.step.late ? `${v.step.late} past ${v.step.late === 1 ? "its" : "their"} limit` : "all within their limits"}).` : "";
  return `Of ${v.total} feeds the collector keeps warm: ${parts.join(", ")}.${onView}${step}${unlisted}`;
}

/** The kv read behind judgeFeeds: only the small fields, never the feeds' data. */
export const FEED_ROWS_SQL = `select key, jsonb_build_object('at', value->'at', 'readAt', value->'readAt', 'every', value->'every', 'pausedAt', value->'pausedAt', 'status', value->'status', 'own', value->'own', 'pv', value->'pv', 'triedAt', value->'triedAt', 'failures', value->'failures', 'emptyReads', value->'emptyReads', 'rowAt', (extract(epoch from at) * 1000)::bigint) as value from kv where (key like 'feed:%' or ${SECTION_PREFIXES.map((p) => `key like '${p}%'`).join(" or ")}) and key not like '%:pause:%' and key not like '%:tried:%' order by key`;
