// Polymarket's own post tracker (xtracker.polymarket.com), which "how many times will X post between these dates"
// questions name in their rules as the source they settle on ("the 'Post Counter' figure"). Its public JSON gives,
// for every window it tracks, the count so far; and it lists every counted post, so the account's own recent
// posting can be read hour by hour.
//
// What this reader says: the count so far in the question's window, the pace per day, the time left, and which of
// the question's ranges the window ends in if the pace so far holds. When at least 12 hours and at most 3.5 days are
// left, it also gives a chance for the likeliest ranges by one stated, simple method: take the account's own counted
// posts over the last 28 days, cut them into runs of consecutive hours as long as the time left that start at this
// same time of day (one a day), and count the share of runs that, added to the count so far, land in each range.
// That is a base rate from the account's own history, not a forecast: it assumes the coming days look like the last
// four weeks. It is shown beside the price and is not written to the forward record (admitMark leaves it out).

import { getJson as pacedJson } from "../bets-guard.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

const BASE = "https://xtracker.polymarket.com";
const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How much of the account's past the chance is drawn from. */
export const HISTORY_DAYS = 28;
/** No chance within this many hours of the close: the count is then mostly settled and minutes matter. */
export const MIN_HOURS_LEFT = 12;
/**
 * No chance for more than 3.5 days left: the history then holds at least eight runs that do not overlap at all. Longer
 * windows would be read from a handful of mostly shared hours (a 6.6-day window gives about four separate weeks).
 */
export const MAX_HOURS_LEFT = 84;
/** The tracker's count must have been refreshed this recently for a chance to be given. */
export const MAX_SYNC_AGE_HOURS = 2;

export type PostQuestion = { handle: string };

/**
 * Whether a question settles on the tracker's post count: the rules name xtracker and the account in "(@handle)"
 * form, and the title asks for a number of posts or tweets. Anything else (a question about what someone posts, a
 * "will X tweet about Y" question, a question on mentions or follower counts) does not match.
 */
export function matchPostQuestion(q: Pick<OutsideQuestion, "title" | "rules">): PostQuestion | null {
  const title = q.title ?? "";
  const rules = q.rules ?? "";
  if (!/xtracker\.polymarket\.com|\bxtracker\b/i.test(rules)) return null;
  if (!/post counter|number of times|how many/i.test(rules + " " + title)) return null;
  if (!/(#|\bhow many\b|\bnumber of\b)\s*(of\s+)?(\w+\s+){0,3}?(tweets?|posts?|truths?)\b/i.test(title)) return null;
  if (/\bfollowers?\b|\blikes?\b|\bviews?\b|\bmention|\breplies\b|\bsay\b|\babout\b|\bcontaining\b|\bwith the word\b/i.test(title)) return null;
  const handle = rules.match(/\(@([A-Za-z0-9_]{1,30})\)/)?.[1];
  if (!handle) return null;
  return { handle };
}

export type Range = { lo: number; hi: number };

/** A post-count range as Polymarket writes it: "<20", "20-39", "200+", "1,000-1,039". Null for anything else. */
export function parseCountRange(label: string): Range | null {
  const s = (label ?? "").replace(/,/g, "").replace(/[–—]/g, "-").trim();
  let m = s.match(/^<\s*(\d+)$/) ?? s.match(/^(?:under|less than|fewer than)\s+(\d+)$/i);
  if (m) return { lo: 0, hi: Number(m[1]) - 1 };
  m = s.match(/^(\d+)\s*\+$/) ?? s.match(/^(\d+)\s+or more$/i);
  if (m) return { lo: Number(m[1]), hi: Infinity };
  m = s.match(/^(\d+)\s*-\s*(\d+)$/);
  if (m && Number(m[2]) >= Number(m[1])) return { lo: Number(m[1]), hi: Number(m[2]) };
  return null;
}

/** The question's ranges, in order, when every priced outcome is a range and they do not overlap. */
export function rangesOf(q: Pick<OutsideQuestion, "outcomes">): Array<{ label: string; range: Range; price: number | null }> | null {
  const out: Array<{ label: string; range: Range; price: number | null }> = [];
  for (const o of q.outcomes ?? []) {
    const range = parseCountRange(o.label);
    if (!range) return null;
    out.push({ label: o.label, range, price: o.price });
  }
  if (out.length < 2) return null;
  out.sort((a, b) => a.range.lo - b.range.lo);
  for (let i = 1; i < out.length; i++) if (out[i].range.lo <= out[i - 1].range.hi) return null;
  return out;
}

export type Tracking = { id: string; title: string; start: number; end: number; postCount: number | null };
export type TrackedUser = { handle: string; name: string; lastSync: number | null; lastSyncError: number | null; createdAt: number | null; trackings: Tracking[] };

const time = (x: unknown): number | null => {
  if (typeof x !== "string") return null;
  const t = Date.parse(x);
  return Number.isFinite(t) ? t : null;
};

/** The tracked accounts and their open windows, from /api/users. */
export function parseUsers(body: unknown): TrackedUser[] {
  const data = (body as { success?: unknown; data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: TrackedUser[] = [];
  for (const u of data as Array<Record<string, unknown> | null>) {
    if (!u || typeof u.handle !== "string") continue;
    const trackings: Tracking[] = [];
    for (const t of Array.isArray(u.trackings) ? (u.trackings as Array<Record<string, unknown> | null>) : []) {
      if (!t || typeof t.id !== "string" || typeof t.title !== "string" || t.isActive === false) continue;
      const start = time(t.startDate);
      const end = time(t.endDate);
      if (start == null || end == null || end <= start) continue;
      trackings.push({ id: t.id, title: t.title, start, end, postCount: typeof t.postCount === "number" ? t.postCount : null });
    }
    out.push({ handle: u.handle, name: typeof u.name === "string" ? u.name : u.handle, lastSync: time(u.lastSync), lastSyncError: time(u.lastSyncError), createdAt: time(u.createdAt), trackings });
  }
  return out;
}

const norm = (s: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The tracker's window for the question: the one whose title is the question's title, or else the only one for the
 * account whose end is within an hour of the question's close. Null when neither is found or the account differs.
 */
export function findTracking(users: TrackedUser[], q: Pick<OutsideQuestion, "title" | "closesAt">, handle: string): { user: TrackedUser; tracking: Tracking } | null {
  const user = users.find((u) => u.handle.toLowerCase() === handle.toLowerCase());
  if (!user) return null;
  const byTitle = user.trackings.filter((t) => norm(t.title) === norm(q.title));
  if (byTitle.length === 1) return { user, tracking: byTitle[0] };
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  if (!Number.isFinite(close)) return null;
  const byEnd = user.trackings.filter((t) => Math.abs(t.end - close) <= HOUR);
  return byEnd.length === 1 ? { user, tracking: byEnd[0] } : null;
}

export type Stats = { total: number; daysTotal: number | null };

/** The count so far from /api/trackings/{id}?includeStats=true. */
export function parseStats(body: unknown): Stats | null {
  const stats = (body as { data?: { stats?: Record<string, unknown> } } | null)?.data?.stats;
  if (!stats || typeof stats.total !== "number" || !Number.isFinite(stats.total) || stats.total < 0) return null;
  return { total: stats.total, daysTotal: typeof stats.daysTotal === "number" ? stats.daysTotal : null };
}

/** The times (ms) of the counted posts from /api/users/{handle}/posts. Null when the answer is not that list. */
export function parsePostTimes(body: unknown): number[] | null {
  const data = (body as { success?: unknown; data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const out: number[] = [];
  for (const p of data as Array<{ createdAt?: unknown } | null>) {
    const t = time(p?.createdAt);
    if (t != null) out.push(t);
  }
  return out;
}

/** Posts per hour over the `days` before `now`, oldest first: bin k covers [now - days + k hours, + 1 hour). */
export function hourlyCounts(times: number[], now: number, days = HISTORY_DAYS): number[] {
  const n = days * 24;
  const from = now - n * HOUR;
  const bins = new Array<number>(n).fill(0);
  for (const t of times) {
    if (t < from || t >= now) continue;
    bins[Math.min(n - 1, Math.floor((t - from) / HOUR))] += 1;
  }
  return bins;
}

/** Every total of `hours` consecutive bins (a rolling sum, stepping one hour). */
export function rollingTotals(bins: number[], hours: number): number[] {
  if (hours <= 0 || hours > bins.length) return [];
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < bins.length; i++) {
    sum += bins[i];
    if (i >= hours) sum -= bins[i - hours];
    if (i >= hours - 1) out.push(sum);
  }
  return out;
}

/**
 * The totals of `hours` consecutive bins for the runs that start at the same time of day as the end of the bins
 * (one run a day, the latest first), so that a run starting at night is compared only with past runs starting at
 * night. With hourly bins ending now, these are the runs that started exactly 1, 2, 3… days before now.
 */
export function sameHourTotals(bins: number[], hours: number): number[] {
  const all = rollingTotals(bins, hours);
  const out: number[] = [];
  // Run i starts at bin i; it starts k whole days before the end when bins.length - i = 24k.
  for (let k = 1; bins.length - 24 * k >= 0; k++) {
    const i = bins.length - 24 * k;
    if (i + hours <= bins.length) out.push(all[i]);
  }
  return out;
}

/** The share of `totals` that, added to `count`, land in each range. */
export function rangeShares(count: number, totals: number[], ranges: Range[]): number[] {
  if (!totals.length) return ranges.map(() => 0);
  return ranges.map((r) => totals.filter((x) => count + x >= r.lo && count + x <= r.hi).length / totals.length);
}

const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");
const span = (hours: number) => (hours >= 48 ? `${n1(hours / 24)} days` : `${n0(hours)} hours`);
const pct = (x: number) => (x < 0.005 ? "under 1%" : `${Math.round(x * 100)}%`);

export type PostInput = {
  question: OutsideQuestion;
  user: TrackedUser;
  tracking: Tracking;
  count: number;
  /** Counted posts' times over the last HISTORY_DAYS, or null when they could not be read. */
  history: number[] | null;
  /** When the history was read; the hours are counted back from then. Defaults to now. */
  historyAt?: number;
};

/** The reads for a matched question. Pure. */
/**
 * The nearest-rank quantile of an ascending list (dataaudit9 stage B): the smallest value with at least p of the list at
 * or below it. floor(p x n) sat one rank high whenever p x n was whole: of 28 runs the quarter mark was the 8th, not the 7th.
 */
export function nearestRank(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

export function buildPostReads(input: PostInput, now: number): OutsideRead[] {
  const { question, user, tracking, count, history } = input;
  const historyAt = input.historyAt ?? now;
  const ranges = rangesOf(question);
  const url = `${BASE}/user/${encodeURIComponent(user.handle)}`;
  const asOf = new Date(user.lastSync ?? now).toISOString();
  const base = { id: "xtracker-count", source: "Polymarket post tracker (xtracker)", url, asOf };
  const elapsedH = Math.max(0, (Math.min(now, tracking.end) - tracking.start) / HOUR);
  const leftH = Math.max(0, (tracking.end - Math.max(now, tracking.start)) / HOUR);
  const started = now >= tracking.start;
  const syncAgeH = user.lastSync == null ? Infinity : (now - user.lastSync) / HOUR;
  const failedSync = user.lastSyncError != null && user.lastSync != null && user.lastSyncError > user.lastSync;
  const syncNote =
    user.lastSync == null
      ? " The tracker gives no time for its last refresh."
      : ` The tracker last refreshed its count ${syncAgeH < 1 ? "under an hour" : `${n1(syncAgeH)} hours`} ago${failedSync ? ", and its most recent attempt to refresh failed, so posts made since may not be counted yet" : ""}.`;
  const rulesNote = " Only main-feed posts, quote posts and reposts count, as the question's rules say; replies mostly do not.";

  const reads: OutsideRead[] = [];
  if (!started) {
    reads.push({
      ...base,
      label: `Posts by @${user.handle} counted so far in this window`,
      value: `the window has not started (it opens in ${span((tracking.start - now) / HOUR)})`,
      detail: `The tracker starts counting at the window's opening time and stops at its close.${syncNote}`,
    });
  } else {
    const perDay = elapsedH >= 1 ? (count / elapsedH) * 24 : null;
    const projected = perDay != null ? count + (perDay / 24) * leftH : null;
    const landing = projected != null && ranges ? ranges.find((r) => projected >= r.range.lo && projected < r.range.hi + 1) : undefined;
    reads.push({
      ...base,
      label: `Posts by @${user.handle} counted so far in this window`,
      value: `${n0(count)} in ${span(elapsedH)}${perDay != null ? `, about ${n0(perDay)} a day` : ""}; ${leftH > 0 ? `${span(leftH)} left` : "the window has closed"}`,
      detail:
        (projected != null && leftH > 0
          ? `If the pace so far held, the window would end near ${n0(projected)}${landing ? `, in the "${landing.label}" range` : ""}. A straight-line pace is not a forecast: posting comes in bursts and quiet spells, and nights and weekends differ.`
          : `This is the count the question settles on.`) +
        syncNote +
        rulesNote,
    });
  }

  // The chance, by the stated method, only when every condition holds.
  if (!ranges || !history) return reads;
  if (leftH < MIN_HOURS_LEFT || leftH > MAX_HOURS_LEFT) return reads;
  if (syncAgeH > MAX_SYNC_AGE_HOURS) return reads;
  // Before the window opens the runs below would start at the wrong time of day (they start at the time of now, not
  // at the window's opening), so a window that has not started gets the count read only.
  if (!started) return reads;
  // The tracker must have been following the account for the whole history, or the early hours would read as silence.
  if (user.createdAt == null || user.createdAt > now - HISTORY_DAYS * DAY) return reads;
  if (now - historyAt > HOUR) return reads;
  const bins = hourlyCounts(history, historyAt);
  const totalHist = bins.reduce((a, b) => a + b, 0);
  if (totalHist < HISTORY_DAYS) return reads;
  const hours = Math.round(leftH);
  const totals = sameHourTotals(bins, hours);
  if (totals.length < 14) return reads;
  const shares = rangeShares(count, totals, ranges.map((r) => r.range));
  const sorted = [...totals].sort((a, b) => a - b);
  const q = (p: number) => nearestRank(sorted, p);
  const method =
    `Base rate from the account's own posting: its ${n0(totalHist)} counted posts over the last ${HISTORY_DAYS} days, cut into runs of ${hours} consecutive hours that start at this same time of day ` +
    `(${totals.length} runs, one starting on each past day that leaves room for a whole run); the share of runs that, added to the ${n0(count)} counted so far, land in this range.`;
  const middle = `In half of the past runs the account added between ${n0(q(0.25))} and ${n0(q(0.75))} posts in ${span(hours)}, so the window would end between ${n0(count + q(0.25))} and ${n0(count + q(0.75))}.`;
  const limits = ` It assumes the coming days look like the last four weeks; with ${totals.length} past runs each one moves a range's chance by ${Math.round(100 / totals.length)} points, and runs that overlap are not independent; and a busier or quieter spell than any in those four weeks is not covered at all.`;
  // The three likeliest ranges by this method, and the exchange's favourite if it is not among them.
  const order = ranges.map((r, i) => ({ ...r, share: shares[i] })).sort((a, b) => b.share - a.share);
  const picked = order.slice(0, 3).filter((r) => r.share >= 0.05);
  const fav = [...ranges].filter((r) => r.price != null).sort((a, b) => (b.price ?? 0) - (a.price ?? 0))[0];
  if (fav && !picked.some((r) => r.label === fav.label)) picked.push(order.find((r) => r.label === fav.label)!);
  for (const r of picked) {
    reads.push({
      ...base,
      id: "xtracker-base-rate",
      label: `Chance of "${r.label}" from @${user.handle}'s own last ${HISTORY_DAYS} days`,
      value: pct(r.share),
      detail: middle + limits,
      chance: Math.round(r.share * 1000) / 1000,
      chanceFor: r.label,
      method,
    });
  }
  return reads;
}

/** Through the site's shared pacer (one a second to xtracker, paused after a refusal, counted). null unless a JSON object. */
async function getJson(url: string): Promise<unknown | null> {
  const got = await pacedJson(url, { headers: HEADERS, timeoutMs: 8000 });
  return got.status === 200 && got.body != null && typeof got.body === "object" && !Array.isArray(got.body) ? got.body : null;
}

// Every post question reads the same account list, and one account's history serves all its windows: both are kept
// for a few minutes so a run over many questions stays at a handful of requests.
const USERS: { at: number; users: TrackedUser[] } = { at: 0, users: [] };
const HISTORY = new Map<string, { at: number; times: number[] }>();
const USERS_MS = 5 * 60_000;
const HISTORY_MS = 15 * 60_000;

export const postCounterReader: OutsideReader = async (question, now) => {
  try {
    const match = matchPostQuestion(question);
    if (!match) return [];
    let users = now - USERS.at < USERS_MS ? USERS.users : [];
    if (!users.length) {
      users = parseUsers(await getJson(`${BASE}/api/users`));
      if (users.length) Object.assign(USERS, { at: now, users });
    }
    const found = findTracking(users, question, match.handle);
    if (!found) return [];
    const stats = parseStats(await getJson(`${BASE}/api/trackings/${encodeURIComponent(found.tracking.id)}?includeStats=true`));
    const count = stats?.total ?? found.tracking.postCount;
    if (count == null) return [];
    let history: number[] | null = null;
    let historyAt = now;
    const leftH = (found.tracking.end - Math.max(now, found.tracking.start)) / HOUR;
    if (now >= found.tracking.start && leftH >= MIN_HOURS_LEFT && leftH <= MAX_HOURS_LEFT && rangesOf(question)) {
      const key = found.user.handle.toLowerCase();
      const hit = HISTORY.get(key);
      if (hit && now - hit.at < HISTORY_MS) {
        history = hit.times;
        historyAt = hit.at;
      }
      else {
        const qs = new URLSearchParams({ startDate: new Date(now - HISTORY_DAYS * DAY).toISOString(), endDate: new Date(now).toISOString() });
        history = parsePostTimes(await getJson(`${BASE}/api/users/${encodeURIComponent(found.user.handle)}/posts?${qs}`));
        if (history) HISTORY.set(key, { at: now, times: history });
      }
    }
    return buildPostReads({ question, user: found.user, tracking: found.tracking, count, history, historyAt }, now);
  } catch {
    return [];
  }
};

export default postCounterReader;
