// Metaculus (metaculus.com, free account + API token): the Community Prediction on a Metaculus question that asks
// the same thing as this one. Metaculus is a forecasting site, not a market: the Community Prediction is the
// recency-weighted median of its forecasters' chances, with nothing staked.
//
// KEY: read only from process.env.METACULUS_API_TOKEN on the server and sent only in the Authorization header as
// "Token <token>", the form the API documents. With no token set the reader returns [] and makes no request. A
// token is generated on the account settings page under "API Access" (https://www.metaculus.com/accounts/settings/account/#api-access, the address openapi.yml gives).
//
// ACCESS AND TERMS, from the API's own description (docs/openapi.yml in github.com/Metaculus/metaculus, the source
// of https://www.metaculus.com/api/): every request needs a token; all use is governed by the Metaculus Terms of
// Use; "any commercial use whatsoever requires a separate written agreement"; non-commercial (hobbyist) use is
// invited through the Metaculus Data Needs Form. IMPORTANT: a default ("Restricted") account receives the
// Community Prediction only on ~50 questions in the bot testing area. On every other question
// aggregations.recency_weighted.latest comes back null, and this reader then says nothing. To get the figure on
// ordinary questions the account must be granted wider access through that form (the "Unrestricted" tier).
// No numeric request limit is published; throttling answers 429. This reader keeps every search for six hours,
// makes at most 100 requests a UTC day, and stops for good (until the server restarts) on a 401, 403 or 429.
//
// Response shape relied on (GET /api/posts/, openapi.yml, "Post With Numeric Question" example, trimmed):
//   { "next": "...", "previous": null, "results": [ { "id": 3530, "title": "...", "slug": "...", "status": "open",
//       "scheduled_close_time": "2020-11-01T00:00:00Z", "scheduled_resolve_time": "2022-05-06T16:00:00Z", "nr_forecasters": 546,
//       "question": { "id": 3530, "title": "...", "type": "binary", "scheduled_close_time": "...", "scheduled_resolve_time": "...",
//         "aggregations": { "recency_weighted": { "history": [], "latest": { "start_time": 1604186008.116567, "end_time": null,
//           "forecaster_count": 545, "interval_lower_bounds": [0.68], "centers": [0.70], "interval_upper_bounds": [0.73] } } } } } ] }
// For a binary question the backend drops the "no" entry, so centers[0] is the median chance of "yes"
// (questions/serializers/aggregate_forecasts.py, maybe_strip). The text "search" filter is not in openapi.yml; it is
// a field of the backend's PostFilterSerializer (posts/serializers.py) and orders results by search rank.
//
// REVIEW (2026-12-02): DO NOT WIRE yet. With an ordinary free token this reader returns nothing on effectively every
// exchange question (the gateway nulls the Community Prediction outside project 32977). The wider "Unrestricted"
// tier is granted at Metaculus's discretion through the Data Needs Form, so it is not a free tier the owner can
// simply sign up for. The API description also says the data may not be used to "evaluate ... algorithms" without
// written permission; the owner should say in that form that the figure is shown beside exchange prices and may be
// graded, and should read https://www.metaculus.com/terms-of-use/ (not read here: metaculus.com is not requested
// from this machine) before wiring it in.
//
// Matching is conservative: the titles must agree word for word after filler words are dropped (the same strict
// matcher as manifold.ts and predictit.ts: same names, numbers, months, years, direction and negation), and a chance
// is set only for a binary Metaculus question, on a yes/no question here, with 10 or more forecasters, whose close
// or resolve date is within 31 days of this question's close. Anything else that matches is shown as context only.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { closeYear, features, gapSentence, pct, searchTerm, titlesAgree, yesLabel } from "./manifold.ts";

export const ENV_NAME = "METACULUS_API_TOKEN";
const API = "https://www.metaculus.com/api/posts/";
const SITE = "https://www.metaculus.com";
export const KEEP_MS = 6 * 3600_000;
export const DAILY_CALLS = 100;
export const MIN_FORECASTERS = 10;
export const DATE_SLACK_MS = 31 * 86400_000;

export type McPost = {
  id: number;
  title: string;
  slug: string | null;
  type: string;
  closeAt: string | null;
  resolveAt: string | null;
  /** Community Prediction for "yes" (binary questions), or null when the API withholds it. */
  cp: number | null;
  low: number | null;
  high: number | null;
  forecasters: number | null;
  cpAt: string | null;
};

const iso = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
const unit = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

/** The open single-question posts in a /api/posts/ answer. Group, conditional and notebook posts are left out. */
export function parsePosts(body: unknown): McPost[] {
  const results = (body as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  const out: McPost[] = [];
  for (const p of results as Array<Record<string, any>>) {
    try {
      const q = p?.question;
      if (!p || typeof p.id !== "number" || typeof p.title !== "string" || !q || typeof q !== "object") continue;
      if (p.status != null && p.status !== "open") continue;
      const type = typeof q.type === "string" ? q.type : "";
      const latest = q.aggregations?.recency_weighted?.latest;
      const first = (v: unknown) => (Array.isArray(v) && v.length === 1 ? unit(v[0]) : null);
      const cp = type === "binary" && latest && typeof latest === "object" ? first(latest.centers) : null;
      const start = typeof latest?.start_time === "number" && Number.isFinite(latest.start_time) ? new Date(latest.start_time * 1000).toISOString() : null;
      const count = typeof latest?.forecaster_count === "number" ? latest.forecaster_count : typeof p.nr_forecasters === "number" ? p.nr_forecasters : null;
      out.push({
        id: p.id,
        title: typeof q.title === "string" && q.title ? q.title : p.title,
        slug: typeof p.slug === "string" && /^[a-z0-9-]+$/.test(p.slug) ? p.slug : null,
        type,
        closeAt: iso(q.scheduled_close_time ?? p.scheduled_close_time),
        resolveAt: iso(q.scheduled_resolve_time ?? p.scheduled_resolve_time),
        cp,
        low: cp == null ? null : first(latest.interval_lower_bounds),
        high: cp == null ? null : first(latest.interval_upper_bounds),
        forecasters: count,
        cpAt: start,
      });
    } catch {
      /* a malformed post is skipped */
    }
  }
  return out;
}

/** The question page a person can open. */
export function pageUrl(post: McPost): string {
  return `${SITE}/questions/${post.id}/${post.slug ? `${post.slug}/` : ""}`;
}

const yearOf = (s: string | null) => (s ? new Date(s).getUTCFullYear() : null);

export type McMatch = { post: McPost; outcome: string | null; datesAgree: boolean };

/** The posts whose titles agree with this question's, best (dates agree, most forecasters) first. */
export function matchPosts(question: OutsideQuestion, posts: McPost[]): McMatch[] {
  const close = question.closesAt ? Date.parse(question.closesAt) : NaN;
  const hits: McMatch[] = [];
  for (const post of posts) {
    if (post.cp == null) continue;
    if (!titlesAgree(question.title ?? "", post.title, closeYear(question), yearOf(post.closeAt ?? post.resolveAt))) continue;
    const datesAgree = Number.isFinite(close) && [post.closeAt, post.resolveAt].some((d) => d != null && Math.abs(Date.parse(d) - close) <= DATE_SLACK_MS);
    hits.push({ post, outcome: yesLabel(question), datesAgree });
  }
  return hits.sort((a, b) => Number(b.datesAgree) - Number(a.datesAgree) || (b.post.forecasters ?? 0) - (a.post.forecasters ?? 0));
}

export function toRead(question: OutsideQuestion, m: McMatch, now: number): OutsideRead {
  const { post } = m;
  const cp = post.cp as number;
  const chanceOk = m.outcome != null && m.datesAgree && post.type === "binary" && (post.forecasters ?? 0) >= MIN_FORECASTERS;
  const band = post.low != null && post.high != null ? ` (Metaculus's interval around it: ${pct(post.low)} to ${pct(post.high)})` : "";
  const why = chanceOk
    ? ""
    : m.outcome == null
      ? " Shown as context only: this question is not a plain yes/no question."
      : !m.datesAgree
        ? " Shown as context only: the Metaculus question closes on a different date."
        : ` Shown as context only: fewer than ${MIN_FORECASTERS} forecasters.`;
  const read: OutsideRead = {
    id: "metaculus",
    source: "Metaculus (forecasting community)",
    url: pageUrl(post),
    label: "Metaculus Community Prediction on the same question",
    value: `${pct(cp)} chance of yes${band}`,
    detail:
      `Metaculus asks "${post.title}"${post.closeAt ? `, closing ${post.closeAt.slice(0, 10)}` : ""}. Its Community Prediction is the recency-weighted median of ${post.forecasters ?? "its"} forecasters' chances, with no money at stake; its wording and settlement rules may differ from this question's.` +
      (chanceOk ? gapSentence(question, m.outcome as string, cp) : "") +
      why,
    asOf: post.cpAt ?? new Date(now).toISOString(),
  };
  if (chanceOk) {
    read.chance = cp;
    read.chanceFor = m.outcome as string;
  }
  return read;
}

// ---- Fetching ----

type Kept = { at: number; posts: McPost[] };
const cache = new Map<string, Kept>();
const state = { day: "", calls: 0, stopped: false };

/** Forgets every kept answer and count (for tests). */
export function resetMetaculusState(): void {
  cache.clear();
  state.day = "";
  state.calls = 0;
  state.stopped = false;
}

/** The token, from the server's environment only; null when it is not set. */
export function metaculusToken(): string | null {
  const k = typeof process !== "undefined" ? process.env?.[ENV_NAME] : undefined;
  return typeof k === "string" && k.trim() ? k.trim() : null;
}

/** Open binary posts matching a search, kept six hours per search. Never throws; null when nothing could be read. */
export async function searchPosts(term: string, token: string, now: number): Promise<Kept | null> {
  const kept = cache.get(term);
  if (kept && now - kept.at < KEEP_MS) return kept;
  if (state.stopped) return kept ?? null;
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.day !== day) {
    state.day = day;
    state.calls = 0;
  }
  if (state.calls >= DAILY_CALLS) return kept ?? null;
  state.calls += 1;
  try {
    const url = `${API}?search=${encodeURIComponent(term)}&statuses=open&forecast_type=binary&with_cp=true&limit=10`;
    const res = await politeFetch(url, { headers: { Authorization: `Token ${token}`, Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
    // 400 too: the gateway answers 400 to a request it finds malformed (openapi.yml), and the "search" parameter is
    // not in the published spec, so a 400 would repeat on every question and only burn the day's allowance.
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429) {
      state.stopped = true;
      return kept ?? null;
    }
    if (res.status !== 200) return kept ?? null;
    const body = await res.json();
    if (!body || typeof body !== "object" || !Array.isArray((body as { results?: unknown }).results)) return kept ?? null;
    const fresh = { at: now, posts: parsePosts(body) };
    cache.set(term, fresh);
    return fresh;
  } catch {
    return kept ?? null;
  }
}

export const metaculusReader: OutsideReader = async (question, now) => {
  try {
    const token = metaculusToken();
    if (!token) return [];
    const title = question.title ?? "";
    // The strict matcher needs two content words; a match-up of two sides is never a Metaculus question.
    if (features(title).hard.size < 2) return [];
    if (/\s(?:vs\.?|v\.?|@)\s/i.test(title)) return [];
    const term = searchTerm(title);
    if (term.split(" ").length < 2) return [];
    const found = await searchPosts(term, token, now);
    if (!found) return [];
    const best = matchPosts(question, found.posts)[0];
    return best ? [toRead(question, best, now)] : [];
  } catch {
    return [];
  }
};

export default metaculusReader;
