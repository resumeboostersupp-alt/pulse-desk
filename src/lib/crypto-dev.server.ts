// Developer and community activity per coin: the collector step, the forward record and the page loaders (crypto round
// 2, 2026-12-07). Pure parts in crypto-dev.ts; the coin-to-repository table in crypto-repos.ts.
//
// THE GITHUB READER for crypto is now the Actions job (rt2 stage 0, 2026-12-19; crypto-dev-actions.ts): it reads every
// repository with the job's own token and posts the pass here (storeActionsPass). While its last full pass is under 48
// hours old the collector's GitHub part below stands down; it is the fallback if the Actions job stops.
// The fallback: collector step "crypto dev" reads api.github.com (unauthenticated: 60 core requests
// an hour and 10 search requests a minute per address) in a rotation: each repository's commit count and weeks daily,
// its stars and forks, releases and 30-day pull request and issue counts every 2 days, GitHub's top-100 contributor list
// weekly (crypto-dev.ts REFRESH_DAYS). At most RUN_CAP requests a run and HOUR_CAP a clock hour, oldest first, main
// repositories first. The coin page's
// "code commits" reading (crypto-drivers.server.ts loadDev) reads this store and asks GitHub nothing of its own.
// npm (api.npmjs.org, no key): each package's last 84 days of downloads, weekly, at most 4 a run.
// A 403, 418, 429 or 451 writes the host into kv "crypto-dev-refusals" and that host is not asked again for a day (no
// retry, no token, no other client or host). Any other failure is noted and the last figures are kept. Failure-silent:
// the step never throws. kv "feed:crypto-dev" holds the figures (the source watch's max age is in source-watch.ts).
//
// FORWARD RECORD 2026-12-07-crypto-dev-forward: in the six days after each week ends (Saturday, UTC), each candidate
// coin whose stored commit weeks were read after the week ended is written once (C12, P12, the flag, the Saturday's
// Coinbase close and Bitcoin's) into kv "crypto-dev-forward"; graded 30 and 90 days later from the same Coinbase daily
// candles (feed:coin-daily, the reader the site already uses). Never rewritten, never backfilled; misses are counted.
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so crypto-dev.server.test.ts runs this file under plain Node.
import type { Sql } from "./db.ts";
import { FEED_UA, REFUSED_STATUS, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import * as V from "./crypto-dev.ts";
import { ALL_NPM, ALL_REPOS, CRYPTO_PROJECTS, PROJECT_BY_COIN, type CoinProject } from "./crypto-repos.ts";
import * as A from "./crypto-dev-actions.ts";

export const STORE_KEY = "feed:crypto-dev";
export const REFUSALS_KEY = "crypto-dev-refusals";
export const FORWARD_KEY = "crypto-dev-forward";
export const RANKS_KEY = "crypto-dev-ranks";
const GITHUB = "https://api.github.com";
const GH_HOST = "api.github.com";
const NPM_HOST = "api.npmjs.org";
const DAY = 86400_000;
const PER_REQUEST_MS = 8000;
/** The coins the registered tests follow: a node or contracts main repository, Bitcoin being the benchmark. */
export const CANDIDATES: readonly CoinProject[] = CRYPTO_PROJECTS.filter((p) => p.coin !== "BTC" && (p.kind === "node" || p.kind === "contracts") && p.repos.length);

type Refusals = Record<string, { at: string; status: number }>;
type Kept = { at: string | null; data: V.DevStore };

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as T) : null;
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export class Refused extends Error {
  host: string;
  status: number;
  constructor(host: string, status: number) {
    super(`answer ${status}`);
    this.host = host;
    this.status = status;
  }
}

type Answer = { status: number; json: unknown; link?: string | null };
async function getJson(fetchImpl: typeof fetch, url: string, deadline: number, accept = "application/json"): Promise<Answer | null> {
  const left = deadline - Date.now();
  if (left < 500) return null;
  try {
    const res = await fetchImpl(url, { headers: { "User-Agent": FEED_UA, Accept: accept }, signal: AbortSignal.timeout(Math.min(PER_REQUEST_MS, left)) });
    if (REFUSED_STATUS.has(res.status)) throw new Refused(new URL(url).host, res.status);
    if (res.status !== 200) return { status: res.status, json: null };
    return { status: 200, json: await res.json().catch(() => null), link: res.headers?.get?.("link") ?? null };
  } catch (e) {
    if (e instanceof Refused) throw e;
    return null;
  }
}

const paused = (r: Refusals, host: string, now: number) => !!r[host] && now - Date.parse(r[host].at) < DAY;

/** Reads one part of one repository into the store. Returns the requests made, and whether GitHub was still counting. */
export async function readPart(fetchImpl: typeof fetch, store: V.DevStore, repo: string, part: V.Part, now: number, deadline: number): Promise<{ core: number; search: number; pending: boolean; ok: boolean }> {
  const r: V.RepoRead = (store.repos[repo] ??= {});
  const at = new Date(now).toISOString();
  const gh = (path: string) => getJson(fetchImpl, `${GITHUB}${path}`, deadline, "application/vnd.github+json");
  const done = (ok: boolean, core: number, search = 0, pending = false) => {
    if (pending) (r.pending ??= {})[part] = at;
    else if (r.pending) delete r.pending[part];
    return { core, search, pending, ok };
  };
  if (part === "search") {
    const since = V.isoDay(now - 30 * DAY);
    // Search does not follow a renamed repository: ask under its current name where the repository read gave one.
    const name = r.meta?.v.fullName ?? repo;
    const qs = { prsOpened30: `repo:${name} is:pr created:>=${since}`, prsMerged30: `repo:${name} is:pr is:merged merged:>=${since}`, issuesOpened30: `repo:${name} is:issue created:>=${since}`, issuesClosed30: `repo:${name} is:issue is:closed closed:>=${since}` };
    const v: Record<string, number | null> = {};
    let n = 0;
    for (const [k, q] of Object.entries(qs)) {
      const a = await gh(`/search/issues?per_page=1&q=${encodeURIComponent(q)}`);
      n++;
      v[k] = a?.status === 200 ? V.parseSearchCount(a.json) : null;
    }
    if (Object.values(v).every((x) => x == null)) return done(false, 0, n);
    r.search = { at, v: v as NonNullable<V.RepoRead["search"]>["v"] };
    return done(true, 0, n);
  }
  if (part === "commits") {
    // GitHub's commit list for the default branch: every page of the last COUNT_DAYS days (people and count), then one
    // request whose last-page link is the count of the COUNT_DAYS before.
    const since = new Date(now - V.COUNT_DAYS * DAY).toISOString(), before = new Date(now - 2 * V.COUNT_DAYS * DAY).toISOString();
    let n = 0, c84 = 0, capped = false;
    const people = new Set<string>();
    const byPerson: Record<string, number> = {};
    for (let page = 1; page <= V.MAX_COMMIT_PAGES; page++) {
      const a = await gh(`/repos/${repo}/commits?since=${since}&per_page=100&page=${page}`);
      n++;
      if (a?.status === 404) { r.missing = at; return done(false, n); }
      if (a?.status === 409) { c84 = 0; break; } // an empty repository
      const got = a?.status === 200 ? V.parseCommitPage(a.json) : null;
      if (!got) return done(false, n);
      c84 += got.n;
      for (const x of got.people) people.add(x);
      for (const [who, k] of Object.entries(got.byPerson)) byPerson[who] = (byPerson[who] ?? 0) + k;
      if (got.n < 100) break;
      if (page === V.MAX_COMMIT_PAGES) capped = true;
    }
    const b = await gh(`/repos/${repo}/commits?since=${before}&until=${since}&per_page=1`);
    n++;
    const p84 = b?.status === 200 && Array.isArray(b.json) ? (V.lastPageOf(b.link) ?? b.json.length) : null;
    r.missing = null;
    r.commits = { at, v: { c84, p84, people: [...people].sort(), capped, top: V.topPeople(byPerson) } };
    return done(true, n);
  }
  const path = part === "meta" ? `/repos/${repo}` : part === "weeks" ? `/repos/${repo}/stats/commit_activity` : part === "contributors" ? `/repos/${repo}/stats/contributors` : `/repos/${repo}/releases?per_page=20`;
  const a = await gh(path);
  if (!a) return done(false, 1);
  if (a.status === 404) {
    r.missing = at;
    return done(false, 1);
  }
  if (a.status === 202) return done(false, 1, 0, true);
  if (a.status === 204 && part === "weeks") {
    r.weeks = { at, v: [] };
    return done(true, 1);
  }
  if (a.status !== 200) return done(false, 1);
  r.missing = null;
  if (part === "meta") {
    const m = V.parseRepo(a.json);
    if (!m) return done(false, 1);
    r.meta = { at, v: m };
  } else if (part === "weeks") {
    const w = V.parseCommitActivity(a.json);
    if (!w) return done(false, 1, 0, Array.isArray(a.json) && a.json.length === 0);
    r.weeks = { at, v: w };
  } else if (part === "contributors") {
    const c = V.parseContributors(a.json, now);
    if (!c) return done(false, 1, 0, Array.isArray(a.json) && a.json.length === 0);
    r.contributors = { at, v: c };
  } else {
    const rel = V.parseReleases(a.json, now);
    if (!rel) return done(false, 1);
    r.releases = { at, v: rel };
  }
  return done(true, 1);
}

/**
 * The one-time fill of 7 Dec 2026 (crypto-dev-seed.ts, written by scripts/crypto-dev-seed.mjs): the same GitHub and
 * npm answers, read once from the owner's machine so the table was whole on the day it was fixed instead of after a day
 * of reading 40 requests an hour. Each part is used only where the store has nothing newer; the collector then
 * refreshes every part on its usual rotation, oldest first, so the fill ages out within a week.
 */
export async function withSeed(store: V.DevStore): Promise<V.DevStore> {
  type Seed = { repos?: V.DevStore["repos"]; npm?: V.DevStore["npm"] };
  let seed: Seed | null = null;
  try {
    seed = (await import("./crypto-dev-seed.ts")).cryptoDevSeed as Seed;
  } catch {
    return store;
  }
  store.repos ??= {};
  store.npm ??= {};
  const newer = (a: { at: string } | null | undefined, b: { at: string } | null | undefined) => !!a && (!b || a.at > b.at);
  for (const [repo, sr] of Object.entries(seed?.repos ?? {})) {
    const r: V.RepoRead = (store.repos[repo] ??= {});
    for (const k of ["meta", "weeks", "commits", "contributors", "search", "releases"] as const) {
      if (newer(sr[k] as { at: string } | undefined, r[k] as { at: string } | undefined)) (r as Record<string, unknown>)[k] = sr[k];
    }
  }
  for (const [pkg, sn] of Object.entries(seed?.npm ?? {})) if (newer(sn, store.npm[pkg])) store.npm[pkg] = sn;
  return store;
}

export type CollectDeps = { fetch?: typeof fetch; now?: number; budgetMs?: number; /** Tests turn the one-time fill off. */ seed?: boolean };

/** The collector step. Never throws; the note says what was read. */
export async function collectCryptoDev(sql: Sql, deps: CollectDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const started = Date.now();
  const deadline = started + Math.max(0, deps.budgetMs ?? 20_000);
  const fetchImpl = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  try {
    const refusals = (await readKv<Refusals>(sql, REFUSALS_KEY).catch(() => null)) ?? {};
    // A day-old refusal is lifted: the host gets one more try (the source watch counts pauses set again on 3 of 5 days).
    let lifted = false;
    for (const h of Object.keys(refusals)) if (!paused(refusals, h, now)) { delete refusals[h]; lifted = true; }
    const kept = (await readKv<Kept>(sql, STORE_KEY).catch(() => null)) ?? { at: null, data: { repos: {}, npm: {} } };
    const store = kept.data ?? { repos: {}, npm: {} };
    store.repos ??= {};
    store.npm ??= {};
    if (deps.seed !== false) await withSeed(store);
    const hourStart = new Date(Math.floor(now / 3600_000) * 3600_000).toISOString();
    if (store.hour?.start !== hourStart) store.hour = { start: hourStart, core: 0, search: 0 };
    const notes: string[] = [];
    let read = 0, pending = 0, npmRead = 0;
    let refusedNow: string | null = null;
    // GitHub
    if (paused(refusals, GH_HOST, now)) notes.push(`GitHub paused for a day after answer ${refusals[GH_HOST].status}`);
    else if (A.actionsFresh(store as A.StoreWithActions, now)) notes.push(`GitHub read by the Actions job (full pass ${(store as A.StoreWithActions).actions!.fullAt!.slice(0, 16)}Z)`);
    else {
      const plan = V.takeWithinCaps(V.duePlan(ALL_REPOS, store, now), { core: 0, search: 0 }, store.hour, store);
      for (const p of plan) {
        if (deadline - Date.now() < 1500) break;
        try {
          const got = await readPart(fetchImpl, store, p.repo, p.part, now, deadline);
          store.hour.core += got.core;
          store.hour.search += got.search;
          if (got.ok) read++;
          if (got.pending) pending++;
        } catch (e) {
          if (e instanceof Refused) {
            refusals[e.host] = { at: new Date(now).toISOString(), status: e.status };
            refusedNow = `${e.host} answered ${e.status}; paused for a day`;
            break;
          }
        }
      }
      notes.push(plan.length ? `GitHub ${read} of ${plan.length} parts read${pending ? ` (${pending} still being counted)` : ""}` : "GitHub up to date");
    }
    // npm
    if (paused(refusals, NPM_HOST, now)) notes.push(`npm paused for a day after answer ${refusals[NPM_HOST].status}`);
    else if (!refusedNow) {
      const due = ALL_NPM.filter((k) => { const x = store.npm[k]; return !x || now - Date.parse(x.at) >= 7 * DAY; })
        .sort((a, b) => (store.npm[a]?.at ?? "").localeCompare(store.npm[b]?.at ?? ""))
        .slice(0, V.NPM_PER_RUN);
      for (const pkg of due) {
        if (deadline - Date.now() < 1500) break;
        try {
          const a = await getJson(fetchImpl, V.npmRangeUrl(pkg, now), deadline);
          if (a?.status === 404) store.npm[pkg] = { at: new Date(now).toISOString(), v: { last28: 0, prior28: 0, end: "" }, missing: true };
          const v = a?.status === 200 ? V.parseNpmRange(a.json) : null;
          if (v) {
            store.npm[pkg] = { at: new Date(now).toISOString(), v };
            npmRead++;
          }
        } catch (e) {
          if (e instanceof Refused) {
            refusals[e.host] = { at: new Date(now).toISOString(), status: e.status };
            refusedNow = `${e.host} answered ${e.status}; paused for a day`;
            break;
          }
        }
      }
      notes.push(due.length ? `npm ${npmRead} of ${due.length} read` : "npm up to date");
    }
    if (refusedNow) notes.push(refusedNow);
    // Today's ranking, once a day, so the page can say how a coin's rank moved.
    try {
      const day = V.isoDay(now);
      const kept = await readKv<V.RankStore>(sql, RANKS_KEY).catch(() => null);
      if (!kept?.days?.[day]) {
        const ranks = V.ranksOf(V.scores(CRYPTO_PROJECTS.map((p) => V.coinDev(p, store, now))));
        await writeKv(sql, RANKS_KEY, V.withRanksOf(kept, day, ranks));
      }
    } catch {
      notes.push("ranking not written");
    }
    // An Actions pass may have landed since this run read the store: keep the newer of each part from both.
    const again = await readKv<Kept>(sql, STORE_KEY).catch(() => null);
    const startedMark = (kept.data as A.StoreWithActions | undefined)?.actions?.at ?? null;
    const landed = (again?.data as A.StoreWithActions | undefined)?.actions?.at ?? null;
    const toWrite = again?.data && landed !== startedMark ? A.mergeStores(again.data as A.StoreWithActions, store as A.StoreWithActions) : store;
    await writeKv(sql, STORE_KEY, { at: read || npmRead ? new Date(now).toISOString() : (again?.at ?? kept.at), data: toWrite });
    if (refusedNow || lifted) await writeKv(sql, REFUSALS_KEY, refusals);
    // The forward record, from the store and the kept Coinbase candles.
    const fwd = await forwardStep(sql, store, { ...deps, now }, deadline).catch((e) => `forward record not written (${e instanceof Error ? e.message : "error"})`);
    return `crypto dev: ${notes.join("; ")}; ${fwd}`;
  } catch (e) {
    return `crypto dev: not written (${e instanceof Error ? e.message : "error"})`;
  }
}

// ------------------------------------------------------------------ the Actions job's pass

/** Where the store stands for the Actions job: whether GitHub is paused, the last pass, and the coverage. */
export async function actionsStatus(sql: Sql, now = Date.now()): Promise<{ paused: { status: number; at: string } | null; actions: A.ActionsMark | null; coverage: A.Coverage }> {
  const [kept, refusals] = await Promise.all([readKv<Kept>(sql, STORE_KEY).catch(() => null), readKv<Refusals>(sql, REFUSALS_KEY).catch(() => null)]);
  const store = (kept?.data ?? { repos: {}, npm: {} }) as A.StoreWithActions;
  return { paused: refusals && paused(refusals, GH_HOST, now) ? refusals[GH_HOST] : null, actions: store.actions ?? null, coverage: A.coverageOf(store, now) };
}

/** Stores one Actions pass (already cleaned): merged part by part, newer wins; a refusal pauses GitHub for a day for every reader. */
export async function storeActionsPass(sql: Sql, pass: A.ActionsPass, now = Date.now()): Promise<{ stored: boolean; parts: number; full: boolean; coverage: A.Coverage; rowsWritten: number }> {
  const kept = (await readKv<Kept>(sql, STORE_KEY).catch(() => null)) ?? { at: null, data: { repos: {}, npm: {} } };
  const store = (kept.data ?? { repos: {}, npm: {} }) as A.StoreWithActions;
  const parts = A.mergePass(store, pass, now);
  await writeKv(sql, STORE_KEY, { at: parts ? new Date(now).toISOString() : kept.at, data: store });
  let rowsWritten = 1;
  if (pass.refused && pass.refused.host === GH_HOST) {
    const refusals = (await readKv<Refusals>(sql, REFUSALS_KEY).catch(() => null)) ?? {};
    refusals[GH_HOST] = { at: pass.refused.at, status: pass.refused.status };
    await writeKv(sql, REFUSALS_KEY, refusals);
    rowsWritten++;
  }
  return { stored: true, parts, full: A.isFullPass(pass), coverage: A.coverageOf(store, now), rowsWritten };
}

// ------------------------------------------------------------------ the forward record

type Closes = Map<string, number>;
async function closesOf(coin: string, sql: Sql, deps: CollectDeps): Promise<Closes | null> {
  const { loadCoinDaily } = await import("./crypto-drivers.server.ts");
  const v = await loadCoinDaily(coin, { sql, fetch: deps.fetch, now: deps.now }).catch(() => null);
  if (!v?.data?.length) return null;
  return new Map(v.data.map((c) => [V.isoDay(c.day * DAY), c.close]));
}

const FORWARD_PER_RUN = 8;

/** Writes the last ended week's rows (in its window), counts misses, grades due horizons and judges when due. */
export async function forwardStep(sql: Sql, store: V.DevStore, deps: CollectDeps, deadline: number): Promise<string> {
  const now = deps.now ?? Date.now();
  const fwd = (await readKv<V.ForwardStore>(sql, FORWARD_KEY).catch(() => null)) ?? { rows: [], missed: [] };
  fwd.rows ??= [];
  fwd.missed ??= [];
  const ww = V.writableWeek(now);
  let wrote = 0, graded = 0, gaveUp = 0;
  const cache = new Map<string, Closes | null>();
  const closes = async (coin: string) => {
    if (!cache.has(coin)) cache.set(coin, await closesOf(coin, sql, deps));
    return cache.get(coin)!;
  };
  // Misses: every week whose window has closed is settled once.
  const settled = new Set(fwd.missed.map((m) => m.week));
  const lastClosed = ww.open ? V.isoDay(V.dayMs(ww.week) - 7 * DAY) : ww.week;
  for (let w = V.FORWARD_FIRST_WEEK; w <= lastClosed; w = V.isoDay(V.dayMs(w) + 7 * DAY)) {
    if (settled.has(w)) continue;
    const have = new Set(fwd.rows.filter((r) => r.week === w).map((r) => r.coin));
    fwd.missed.push({ week: w, coins: CANDIDATES.map((p) => p.coin).filter((c) => !have.has(c) && !(fwd.quiet?.[w] ?? []).includes(c)) });
  }
  // Writing.
  if (ww.open && ww.week >= V.FORWARD_FIRST_WEEK) {
    const end = V.weekEndDay(ww.week);
    const done = new Set([...fwd.rows.filter((r) => r.week === ww.week).map((r) => r.coin), ...(fwd.quiet?.[ww.week] ?? [])]);
    let tries = 0;
    for (const p of CANDIDATES) {
      if (done.has(p.coin) || tries >= FORWARD_PER_RUN || deadline - Date.now() < 1500) continue;
      const r = store.repos[p.repos[0]];
      if (!r?.weeks || Date.parse(r.weeks.at) < ww.end) continue;
      const weeks = V.completeWeeks(r.weeks.v, now);
      const i = weeks.findIndex((x) => x.week === ww.week);
      const w = i >= 0 ? V.windowsAt(weeks.map((x) => x.total), i) : null;
      if (!w) continue;
      if (!V.eligibleOf(w)) {
        // Too few commits to count (C12 + P12 below 24): not a candidate this week, and not a miss.
        ((fwd.quiet ??= {})[ww.week] ??= []).push(p.coin);
        continue;
      }
      tries++;
      const [c, b] = [await closes(p.coin), await closes("BTC")];
      const entry = c?.get(end), btcEntry = b?.get(end);
      if (!(entry && entry > 0 && btcEntry && btcEntry > 0)) continue;
      fwd.rows.push({ coin: p.coin, week: ww.week, c12: w.c12, p12: w.p12, flagged: V.flagOf(w), entryDay: end, entry, btcEntry, writtenAt: new Date(now).toISOString() });
      wrote++;
    }
  }
  // Grading.
  const yesterday = V.isoDay(now - DAY);
  let gradeTries = 0;
  for (const row of fwd.rows) {
    for (const h of V.HORIZONS) {
      const key = h === 30 ? "x30" : "x90";
      if (row[key] !== undefined || gradeTries >= FORWARD_PER_RUN || deadline - Date.now() < 1500) continue;
      const exit = V.isoDay(V.dayMs(row.entryDay) + h * DAY);
      if (exit > yesterday) continue;
      gradeTries++;
      const [c, b] = [await closes(row.coin), await closes("BTC")];
      const px = c?.get(exit), bx = b?.get(exit);
      if (px && px > 0 && bx && bx > 0) {
        row[key] = V.excessLog(row.entry, px, row.btcEntry, bx);
        graded++;
      } else if (now - V.dayMs(exit) > (V.GIVE_UP_DAYS + 1) * DAY) {
        row[key] = null;
        (row.gaveUp ??= []).push(h);
        gaveUp++;
      }
    }
  }
  // Judging, once.
  if (!fwd.judged && V.forwardDue(fwd.rows, now)) {
    const parts = V.HORIZONS.map((h) => V.horizonStats(V.forwardRows(fwd.rows, h), h));
    fwd.judged = { at: new Date(now).toISOString(), verdict: V.overallVerdict(parts), parts };
  }
  await writeKv(sql, FORWARD_KEY, fwd);
  return `forward record: ${wrote} written, ${graded} graded${gaveUp ? `, ${gaveUp} given up` : ""} (${fwd.rows.length} rows)`;
}

// ------------------------------------------------------------------ for the coin page's drivers panel

/** The commit sums the drivers panel shows, from this store (no GitHub request): the shape of crypto-drivers.server.ts commitSums. */
export async function devCommitSums(repo: string, deps: FeedDeps = {}): Promise<FeedView<{ last4w: number; prior4w: number; last13w: number; prior13w: number; weekOf: string }>> {
  const base = { source: `GitHub ${repo}`, data: null, readAt: null, note: null, off: null };
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const kept = await readKv<Kept>(sql, STORE_KEY);
    const w = kept?.data?.repos?.[repo]?.weeks;
    if (!w || w.v.length < 26) return { ...base, note: "GitHub's weekly counts for this repository have not been read yet (the collector reads a few repositories each run)." };
    const xs = w.v.map((x) => x.total);
    const s = (a: number, b: number) => xs.slice(xs.length - b, xs.length - a).reduce((t, x) => t + x, 0);
    return { ...base, data: { last4w: s(0, 4), prior4w: s(4, 8), last13w: s(0, 13), prior13w: s(13, 26), weekOf: w.v[w.v.length - 1].week }, readAt: w.at };
  } catch {
    return { ...base, note: "GitHub's weekly counts could not be read from the store just now." };
  }
}

// ------------------------------------------------------------------ the page view

export type CoinDevRow = V.CoinDev & {
  rank: number | null;
  /** The rank on an earlier day (rankWasDay), to show the move; null without an earlier snapshot. */
  rankWas: number | null;
  rankWasDay: string | null;
  name: string;
  sector: CoinProject["sector"];
  kind: CoinProject["kind"];
  note: string;
  repos: string[];
  npm: string[];
  score: number | null;
  news: { stories7: number; stories30: number; tone: string; toneCount: number; last: string | null } | null;
};

export type HistoryPart = { h: number; verdict: string; weeks: number; flaggedRows: number; eligibleRows: number; meanD: number | null; t: number | null; flaggedMeanNet: number | null; flaggedBeatShare: number | null; allBeatShare: number | null; pPlacebo: number | null };
export type CryptoDevView = {
  at: string;
  githubAt: string | null;
  rows: CoinDevRow[];
  plain: V.PlainVerdict;
  history: { verdict: string; headline: string; parts: HistoryPart[]; influence: V.PlainInfluence[]; generated: string; coinsRead: number } | null;
  forward: { rows: number; graded30: number; graded90: number; missed: number; weeks: number; judged: string | null; first: string };
  notes: string[];
  formula: string;
};

async function historyResults(): Promise<CryptoDevView["history"]> {
  try {
    const r = (await import("./crypto-dev-results.ts")).cryptoDevResults as unknown as { verdict: string; headline: string; generated: string; parts: HistoryPart[]; influence?: V.PlainInfluence[]; coins: Array<{ read: boolean; rows30?: number }> };
    return { verdict: r.verdict, headline: r.headline, parts: r.parts, influence: r.influence ?? [], generated: r.generated, coinsRead: r.coins.filter((c) => c.read && (c.rows30 ?? 0) > 0).length };
  } catch {
    return null;
  }
}

/** Headline counts and tone per coin from the news pipeline's store (CoinDesk, The Block, Decrypt and the rest). */
export async function newsByCoin(sql: Sql, now: number): Promise<Record<string, NonNullable<CoinDevRow["news"]>>> {
  // Headlines are tagged again here with today's coin names (news-pipeline.ts tagCoins), so stories stored before a
  // coin's name was known still count: every crypto-lane story of 30 days, and any other story that named a coin.
  const out: Record<string, NonNullable<CoinDevRow["news"]>> = {};
  const since30 = new Date(now - 30 * DAY).toISOString();
  const rows = await sql<{ title: string; snippet: string | null; lane: string; cluster: string; url: string; at: string }>`select title, snippet, lane, cluster, url, coalesce(published, fetched)::text as at from news_items where fetched > ${since30}::timestamptz and (lane = 'crypto' or cardinality(coins) > 0) order by coalesce(published, fetched) desc limit 20000`;
  const { tagCoins } = await import("./news-pipeline.ts");
  const { toneV2 } = await import("./headline-tone-v2.ts");
  const byCoin = new Map<string, { c7: Set<string>; c30: Set<string>; last: string | null; titles: Array<{ title: string; url: string; date: string }> }>();
  for (const r of rows) {
    const t = Date.parse(r.at);
    if (!Number.isFinite(t)) continue;
    for (const coin of tagCoins(`${r.title} ${r.snippet ?? ""}`, r.lane as Parameters<typeof tagCoins>[1])) {
      const b = byCoin.get(coin) ?? { c7: new Set<string>(), c30: new Set<string>(), last: null, titles: [] };
      b.c30.add(r.cluster);
      if (now - t <= 7 * DAY) b.c7.add(r.cluster);
      const iso = new Date(t).toISOString();
      if (!b.last || iso > b.last) b.last = iso;
      if (now - t <= 14 * DAY) b.titles.push({ title: r.title, url: r.url, date: iso });
      byCoin.set(coin, b);
    }
  }
  for (const [coin, b] of byCoin) {
    const tone = toneV2(b.titles, new Date(now).toISOString(), 14);
    out[coin] = { stories7: b.c7.size, stories30: b.c30.size, tone: tone.label, toneCount: tone.count, last: b.last };
  }
  // A coin no story named in 30 days has 0, not a gap, once the news store answered at all.
  if (rows.length) for (const p of CRYPTO_PROJECTS) out[p.coin] ??= { stories7: 0, stories30: 0, tone: "–", toneCount: 0, last: null };
  return out;
}

/** Every coin's developer and community figures, the test's plain answer and the forward record's counts. */
export async function loadCryptoDev(deps: FeedDeps & { seed?: boolean } = {}): Promise<CryptoDevView> {
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
  const [kept, fwd, refusals, history, news, rankStore] = await Promise.all([
    readKv<Kept>(sql, STORE_KEY).catch(() => null),
    readKv<V.ForwardStore>(sql, FORWARD_KEY).catch(() => null),
    readKv<Refusals>(sql, REFUSALS_KEY).catch(() => null),
    historyResults(),
    newsByCoin(sql, now).catch(() => ({}) as Record<string, NonNullable<CoinDevRow["news"]>>),
    readKv<V.RankStore>(sql, RANKS_KEY).catch(() => null),
  ]);
  const store = kept?.data ?? { repos: {}, npm: {} };
  if (deps.seed !== false) await withSeed(store);
  store.repos ??= {};
  store.npm ??= {};
  const devs = CRYPTO_PROJECTS.map((p) => V.coinDev(p, store, now));
  const sc = V.scores(devs);
  const rk = V.ranksOf(sc);
  const before = V.rankBefore(rankStore, V.isoDay(now));
  const rows: CoinDevRow[] = CRYPTO_PROJECTS.map((p, i) => ({ ...devs[i], rank: rk[p.coin] ?? null, rankWas: before?.ranks[p.coin] ?? null, rankWasDay: before?.day ?? null, name: p.name, sector: p.sector, kind: p.kind, note: p.note, repos: p.repos, npm: p.npm, score: sc[p.coin] ?? null, news: news[p.coin] ?? null }));
  const notes: string[] = [];
  for (const host of [GH_HOST, NPM_HOST]) if (refusals?.[host] && paused(refusals, host, now)) notes.push(`${host} turned a request down (answer ${refusals[host].status}) at ${refusals[host].at.slice(0, 16).replace("T", " ")} UTC, so the site is not asking it again for a day; the figures shown are the last ones read.`);
  if (!kept?.data || !Object.keys(store.repos).length) notes.push("The collector has not read GitHub yet; it reads a few repositories each run, so the table fills over about a day.");
  const rowsF = fwd?.rows ?? [];
  const plain = V.plainDevVerdict(fwd?.judged ? { verdict: fwd.judged.verdict, parts: fwd.judged.parts } : history ? { verdict: history.verdict, parts: history.parts, influence: history.influence } : null);
  return {
    at: new Date(now).toISOString(),
    githubAt: kept?.at ?? null,
    rows,
    plain,
    history,
    forward: { rows: rowsF.length, graded30: rowsF.filter((r) => r.x30 != null).length, graded90: rowsF.filter((r) => r.x90 != null).length, missed: (fwd?.missed ?? []).reduce((s, m) => s + m.coins.length, 0), weeks: new Set(rowsF.map((r) => r.week)).size, judged: fwd?.judged?.verdict ?? null, first: V.FORWARD_FIRST_WEEK },
    notes,
    formula: V.SCORE_FORMULA,
  };
}

/** One coin's row (the coin page), with the same plain answer. */
export async function loadCoinDev(id: string, deps: FeedDeps & { seed?: boolean } = {}): Promise<{ row: CoinDevRow; plain: V.PlainVerdict; history: CryptoDevView["history"]; forward: CryptoDevView["forward"]; notes: string[]; formula: string; ranked: number } | null> {
  const coin = String(id ?? "").toUpperCase().replace(/-USD$/, "");
  if (!PROJECT_BY_COIN.has(coin)) return null;
  const v = await loadCryptoDev(deps);
  const row = v.rows.find((r) => r.coin === coin);
  return row ? { row, plain: v.plain, history: v.history, forward: v.forward, notes: v.notes, formula: v.formula, ranked: v.rows.filter((r) => r.score != null).length } : null;
}
