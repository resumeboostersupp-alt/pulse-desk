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
// Feeds read only when a tab opens can be late simply because nobody opened the tab; the daily check's max-age rule
// (FEED_MAX_AGE_HOURS in source-watch.ts) allows for that. This check is the stricter, cadence-based one.

export type FeedRow = { key: string; value: unknown };
export type FeedState = "ok" | "late" | "paused" | "failing" | "empty" | "unknown";
export type FeedCheck = { key: string; state: FeedState; everyHours: number | null; ageHours: number | null; failures: number; emptyReads: number; text: string };
export type FeedVerdict = { counts: Record<FeedState, number>; total: number; problems: FeedCheck[]; feeds: FeedCheck[] };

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
  const v = asObject(row.value) ?? {};
  const at = num(v.at);
  const every = num(v.every);
  const pausedAt = num(v.pausedAt);
  const failures = num(v.failures) ?? 0;
  const emptyReads = num(v.emptyReads) ?? 0;
  const ageHours = at != null && at > 0 ? hours(now - at) : null;
  const everyHours = every != null && every > 0 ? hours(every) : null;
  const base = { key: row.key, everyHours, ageHours, failures, emptyReads };
  if (pausedAt != null && now - pausedAt < DAY) return { ...base, state: "paused", text: `${row.key}: paused after a refusal ${span((now - pausedAt) / HOUR)} ago; asked again a day after it.` };
  if (every == null || every <= 0) return { ...base, state: "unknown", text: `${row.key}: no cadence recorded yet${ageHours != null ? `; last read ${span(ageHours)} ago` : ""}.` };
  if (at == null || at <= 0) return { ...base, state: failures >= STREAK ? "failing" : "late", text: `${row.key}: never read successfully${failures ? ` (${failures} failed reads in a row)` : ""}.` };
  if (now - at > 2 * every) return { ...base, state: "late", text: `${row.key}: last read ${span(ageHours!)} ago, past twice its ${span(everyHours!)} cadence${failures ? `; ${failures} failed reads since` : ""}.` };
  if (failures >= STREAK) return { ...base, state: "failing", text: `${row.key}: its last ${failures} reads failed; showing the copy read ${span(ageHours!)} ago.` };
  if (emptyReads >= STREAK) return { ...base, state: "empty", text: `${row.key}: its last ${emptyReads} reads answered with nothing.` };
  return { ...base, state: "ok", text: `${row.key}: read ${span(ageHours!)} ago (cadence ${span(everyHours!)}).` };
}

/** The section stores of feed-store.server.ts (runSections), which keep the same "at" and "every" per section. */
export const SECTION_PREFIXES = ["activity-index:", "rates-extra:", "hazards:", "weather-live:", "market-wide:", "nass-qs:"] as const;
/** A kept feed copy: a "feed:" key, or a section store's key that is not one of its host pauses. */
export const isFeedKey = (key: string) => key.startsWith("feed:") || (SECTION_PREFIXES.some((p) => key.startsWith(p)) && !key.includes(":pause:"));

/** Every kept feed's state; problems are the late, failing and empty ones, the latest first. */
export function judgeFeeds(rows: FeedRow[], now: number): FeedVerdict {
  const feeds = rows.filter((r) => typeof r.key === "string" && isFeedKey(r.key)).map((r) => judgeFeed(r, now));
  const counts: Record<FeedState, number> = { ok: 0, late: 0, paused: 0, failing: 0, empty: 0, unknown: 0 };
  for (const f of feeds) counts[f.state]++;
  const problems = feeds.filter((f) => f.state === "late" || f.state === "failing" || f.state === "empty").sort((a, b) => (b.ageHours ?? Infinity) / (b.everyHours ?? 1) - (a.ageHours ?? Infinity) / (a.everyHours ?? 1));
  return { counts, total: feeds.length, problems, feeds };
}

/** One sentence for a health page. */
export function feedsSentence(v: Pick<FeedVerdict, "counts" | "total">): string {
  const c = v.counts;
  const parts = [`${c.ok} on time`, c.late ? `${c.late} late (past twice their cadence)` : null, c.failing ? `${c.failing} failing` : null, c.empty ? `${c.empty} answering with nothing` : null, c.paused ? `${c.paused} paused after a refusal` : null, c.unknown ? `${c.unknown} with no cadence recorded yet` : null].filter(Boolean);
  return `Of ${v.total} kept feeds: ${parts.join(", ")}.`;
}

/** The kv read behind judgeFeeds: only the small fields, never the feeds' data. */
export const FEED_ROWS_SQL = `select key, jsonb_build_object('at', value->'at', 'every', value->'every', 'pausedAt', value->'pausedAt', 'failures', value->'failures', 'emptyReads', value->'emptyReads') as value from kv where (key like 'feed:%' or ${SECTION_PREFIXES.map((p) => `key like '${p}%'`).join(" or ")}) and key not like '%:pause:%' order by key`;
