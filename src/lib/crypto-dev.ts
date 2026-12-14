// Developer and community activity per coin (crypto round 2, 2026-12-07). Pure: the parsers for GitHub's and npm's
// answers, the dev activity score shown on the Crypto tab, the 12-week trend, the collector's rotation plan, and the
// statistics of the registered tests 2026-12-07-crypto-dev-history (scripts/backtest-crypto-dev.mjs) and
// 2026-12-07-crypto-dev-forward (crypto-dev.server.ts). The reading and storing is in crypto-dev.server.ts.
//
// Nothing here is a forecast. The test's verdict decides what the pages may say about the price; the score and the
// counts are shown as facts about the code, with their source and the time they were read.
import { mulberry32, nwT } from "./coin-flow-forward.ts";
import { normCdf } from "./explosive-rules.ts";
import type { CoinProject } from "./crypto-repos.ts";

export const HISTORY_ID = "2026-12-07-crypto-dev-history";
export const FORWARD_ID = "2026-12-07-crypto-dev-forward";

// ------------------------------------------------------------------ the registered flag (fixed 2026-12-07; never re-tuned)
export const FLAG_RATIO = 1.5;
export const FLAG_FLOOR = 12;
export const FALL_RATIO = 0.67;
export const ELIGIBLE_MIN = 24;
export const COST = 0.01;
export const HORIZONS = [30, 90] as const;
export type Horizon = (typeof HORIZONS)[number];
export const PLACEBO_RUNS = 1000;
export const SEED = 20261207;
export const MIN_WEEKS = 12;
export const MIN_FLAGGED = 30;
export const T_BAR = 1.96;
export const P_PLACEBO_BAR = 0.025;
/** Forward record: judged at this many signal weeks with flagged 90-day outcomes, or on this date. */
export const FORWARD_JUDGE_WEEKS = 26;
export const FORWARD_JUDGE_DATE = "2027-12-31";
export const FORWARD_FIRST_WEEK = "2026-12-06";
/** A week is written in the six days after it ends, never later. */
export const WRITE_WINDOW_DAYS = 6;
/** A horizon with no close this many days after it is due is given up. */
export const GIVE_UP_DAYS = 5;

const DAY = 86400_000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

// ------------------------------------------------------------------ GitHub answers

export type WeekCount = { week: string; total: number };

/** stats/commit_activity: 52 weeks of { week (Sunday, Unix seconds), total }. Null on any odd shape (or the empty 202 body). */
export function parseCommitActivity(json: unknown): WeekCount[] | null {
  if (!Array.isArray(json) || json.length < 26) return null;
  const out: WeekCount[] = [];
  for (const w of json as Array<Record<string, unknown>>) {
    if (!w || typeof w.week !== "number" || typeof w.total !== "number" || !Number.isFinite(w.total) || w.total < 0) return null;
    out.push({ week: isoDay(w.week * 1000), total: w.total });
  }
  return out.sort((a, b) => a.week.localeCompare(b.week));
}

/** The weeks that had ended by `nowMs` (a week runs Sunday 00:00 to the next Sunday 00:00 UTC). */
export const completeWeeks = (weeks: readonly WeekCount[], nowMs: number): WeekCount[] => weeks.filter((w) => dayMs(w.week) + 7 * DAY <= nowMs);

/** The Saturday that ends a week (the entry day of the test). */
export const weekEndDay = (week: string) => isoDay(dayMs(week) + 6 * DAY);

export type Windows = { c12: number; p12: number };
/** Commits in the 12 weeks ending at index i and the 12 before; null without 24 weeks. */
export function windowsAt(totals: readonly number[], i: number): Windows | null {
  if (i < 23 || i >= totals.length) return null;
  let c12 = 0, p12 = 0;
  for (let k = i - 11; k <= i; k++) c12 += totals[k];
  for (let k = i - 23; k <= i - 12; k++) p12 += totals[k];
  return { c12, p12 };
}
export const eligibleOf = (w: Windows) => w.c12 + w.p12 >= ELIGIBLE_MIN;
export const flagOf = (w: Windows) => w.p12 >= FLAG_FLOOR && w.c12 >= FLAG_RATIO * w.p12;
export const fallingOf = (w: Windows) => w.p12 >= FLAG_FLOOR && w.c12 <= FALL_RATIO * w.p12;

export type RepoMeta = { stars: number | null; forks: number | null; watchers: number | null; openIssues: number | null; pushedAt: string | null; archived: boolean; defaultBranch: string | null; /** The repository's current owner/name (GitHub forwards renamed ones; its search does not). */ fullName?: string | null };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** GET /repos/{r}. Null without a numeric star count. */
export function parseRepo(json: unknown): RepoMeta | null {
  const r = json as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || num(r.stargazers_count) == null) return null;
  return {
    stars: num(r.stargazers_count),
    forks: num(r.forks_count),
    watchers: num(r.subscribers_count),
    openIssues: num(r.open_issues_count),
    pushedAt: typeof r.pushed_at === "string" ? r.pushed_at : null,
    archived: r.archived === true,
    defaultBranch: typeof r.default_branch === "string" ? r.default_branch : null,
    fullName: typeof r.full_name === "string" ? r.full_name : null,
  };
}

/** stats/contributors: the people with at least one commit in the last `weeks` complete weeks (GitHub lists the top 100). */
export function parseContributors(json: unknown, nowMs: number, weeks = 12): { active: string[]; listed: number } | null {
  if (!Array.isArray(json)) return null;
  const since = nowMs - weeks * 7 * DAY - 7 * DAY;
  const active: string[] = [];
  for (const c of json as Array<Record<string, unknown>>) {
    const login = (c?.author as { login?: unknown } | null)?.login;
    const ws = c?.weeks;
    if (typeof login !== "string" || !Array.isArray(ws)) continue;
    const n = (ws as Array<{ w?: unknown; c?: unknown }>).reduce((s, w) => (typeof w?.w === "number" && typeof w.c === "number" && w.w * 1000 >= since && w.w * 1000 + 7 * DAY <= nowMs ? s + w.c : s), 0);
    if (n > 0) active.push(login.toLowerCase());
  }
  return { active: active.sort(), listed: (json as unknown[]).length };
}

/** How many days the page's commit count covers (12 weeks), and the most pages of 100 commits read for it. */
export const COUNT_DAYS = 84;
export const MAX_COMMIT_PAGES = 20;

/**
 * One page of GET /repos/{r}/commits: the commits on it and the people who made them (the GitHub account, lowercased;
 * the author's name where a commit has no account). Bots (accounts ending in "[bot]") are left out of the people, not of
 * the count. Null on any odd shape.
 */
export function parseCommitPage(json: unknown): { n: number; people: string[]; byPerson: Record<string, number> } | null {
  if (!Array.isArray(json)) return null;
  const people: string[] = [];
  for (const c of json as Array<Record<string, unknown>>) {
    const login = (c?.author as { login?: unknown } | null)?.login;
    const name = ((c?.commit as { author?: { name?: unknown } } | undefined)?.author?.name);
    if (typeof login === "string") { if (!/\[bot\]$/i.test(login)) people.push(login.toLowerCase()); }
    else if (typeof name === "string" && name.trim() && !/\[bot\]$|^dependabot|^github-actions/i.test(name.trim())) people.push(`name:${name.trim().toLowerCase()}`);
  }
  const byPerson: Record<string, number> = {};
  for (const x of people) byPerson[x] = (byPerson[x] ?? 0) + 1;
  return { n: json.length, people: [...new Set(people)], byPerson };
}

/** The most active people and their commit counts, most first (kept to `n` so the store stays small). */
export const topPeople = (byPerson: Record<string, number>, n = 10): Array<[string, number]> =>
  Object.entries(byPerson).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);

/** The last page number in a Link header (the count of items when per_page=1), or null when there is no "last" link. */
export function lastPageOf(link: string | null | undefined): number | null {
  const m = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link ?? "");
  return m ? Number(m[1]) : null;
}

/** GET /search/issues: total_count, or null. */
export const parseSearchCount = (json: unknown): number | null => num((json as { total_count?: unknown } | null)?.total_count);

/** GET /repos/{r}/releases: the newest published release and how many were published in the last 90 days. */
export function parseReleases(json: unknown, nowMs: number): { latest: { tag: string; at: string } | null; last90: number } | null {
  if (!Array.isArray(json)) return null;
  const rel = (json as Array<Record<string, unknown>>)
    .filter((r) => r && r.draft !== true && typeof r.published_at === "string")
    .map((r) => ({ tag: typeof r.tag_name === "string" ? r.tag_name : "", at: r.published_at as string }))
    .sort((a, b) => b.at.localeCompare(a.at));
  return { latest: rel[0] ?? null, last90: rel.filter((r) => nowMs - Date.parse(r.at) <= 90 * DAY).length };
}

/** npm /downloads/range/{start}:{end}/{pkg}: downloads in the last 28 days and the 28 before. */
export function parseNpmRange(json: unknown): { last28: number; prior28: number; end: string } | null {
  const d = (json as { downloads?: unknown; end?: unknown } | null)?.downloads;
  if (!Array.isArray(d) || d.length < 56) return null;
  const xs = (d as Array<{ downloads?: unknown }>).map((x) => (typeof x?.downloads === "number" ? x.downloads : NaN));
  if (xs.some((x) => !Number.isFinite(x))) return null;
  const s = (a: number, b: number) => xs.slice(xs.length - b, xs.length - a).reduce((t, x) => t + x, 0);
  return { last28: s(0, 28), prior28: s(28, 56), end: typeof (json as { end?: unknown }).end === "string" ? ((json as { end: string }).end) : "" };
}

/** The npm range URL for the last 84 days to yesterday (npm counts a day once it has ended). */
export function npmRangeUrl(pkg: string, nowMs: number): string {
  const end = isoDay(nowMs - DAY), start = isoDay(nowMs - 84 * DAY);
  return `https://api.npmjs.org/downloads/range/${start}:${end}/${pkg.startsWith("@") ? `@${encodeURIComponent(pkg.slice(1))}` : encodeURIComponent(pkg)}`;
}

// ------------------------------------------------------------------ what the collector keeps

export type Stamped<T> = { at: string; v: T } | null;
export type RepoRead = {
  meta?: Stamped<RepoMeta>;
  weeks?: Stamped<WeekCount[]>;
  contributors?: Stamped<{ active: string[]; listed: number }>;
  search?: Stamped<{ prsOpened30: number | null; prsMerged30: number | null; issuesOpened30: number | null; issuesClosed30: number | null }>;
  releases?: Stamped<{ latest: { tag: string; at: string } | null; last90: number }>;
  /**
   * Commits on the default branch in the last COUNT_DAYS days and the COUNT_DAYS before, counted from GitHub's commit list
   * (the number GitHub's own site shows), and the people who made the recent ones. GitHub's weekly counter (`weeks`)
   * reads 0 for some large repositories (Solana's Agave: 0 against 1,151 on 7 Dec 2026), so the page counts this way;
   * the registered test keeps reading `weeks`, as written down. `capped`: more than MAX_COMMIT_PAGES pages, so the count
   * and the people are a floor.
   */
  commits?: Stamped<{ c84: number; p84: number | null; people: string[]; capped: boolean; /** The ten most active people's commit counts (bots left out). */ top?: Array<[string, number]> }>;
  /** GitHub answered 404 (moved or removed): shown as such until the table is fixed. */
  missing?: string | null;
  /** The last 202 (still counting) per part, so the part is asked again soon. */
  pending?: Record<string, string>;
};
export type NpmRead = Stamped<{ last28: number; prior28: number; end: string }> & { missing?: boolean } | null;
export type DevStore = { repos: Record<string, RepoRead>; npm: Record<string, NpmRead>; hour?: { start: string; core: number; search: number } };

export type Part = "meta" | "weeks" | "commits" | "contributors" | "search" | "releases";
/** How often each part is read again (owner 2026-12-07: "make sure all of the dev activity data is up to date"): commits daily, stars, pull requests, issues and releases every 2 days, GitHub's top-100 list (a fallback only) weekly. About 310 of the 960 requests a day GitHub allows a reader without a key. */
// Owner 2026-12-08: "update this twice a day so we have more real time stats on growing crypto dev communities":
// commits, commit weeks and the people behind them every 12 hours, stars and forks daily. About 580 of the 960 requests
// a day GitHub allows a reader without a key (RUN_CAP raised to 20 so the half-hourly runs can carry it; HOUR_CAP stays 40).
export const REFRESH_DAYS: Record<Part, number> = { weeks: 0.5, commits: 0.5, meta: 1, contributors: 7, search: 2, releases: 2 };
/** A part GitHub was still counting (202) is asked again after this long. */
export const PENDING_RETRY_MS = 30 * 60_000;
export const PART_COST: Record<Part, { core: number; search: number }> = { meta: { core: 1, search: 0 }, weeks: { core: 1, search: 0 }, commits: { core: 3, search: 0 }, contributors: { core: 1, search: 0 }, search: { core: 0, search: 4 }, releases: { core: 1, search: 0 } };
/** Per collector run, and per clock hour, at most this many GitHub requests (the unauthenticated limits are 60 core an hour and 10 search a minute). */
// GitHub allows 60 core requests an hour to a reader without a key; the site keeps 20 spare (owner 2026-12-07: the
// table sat empty for hours at 24 an hour).
export const RUN_CAP = { core: 20, search: 8 };
export const HOUR_CAP = { core: 40, search: 40 };
export const NPM_PER_RUN = 4;

/** The parts due now, oldest first; main repositories (listed first) before the rest at equal age. */
export function duePlan(repos: readonly string[], store: DevStore, nowMs: number): Array<{ repo: string; part: Part }> {
  const out: Array<{ repo: string; part: Part; age: number; order: number }> = [];
  repos.forEach((repo, order) => {
    const r = store.repos[repo] ?? {};
    if (r.missing && nowMs - Date.parse(r.missing) < 7 * DAY) return;
    for (const part of Object.keys(REFRESH_DAYS) as Part[]) {
      const pend = r.pending?.[part];
      if (pend && nowMs - Date.parse(pend) < PENDING_RETRY_MS) continue;
      const got = r[part] as Stamped<unknown> | undefined;
      const age = got ? nowMs - Date.parse(got.at) : Infinity;
      if (age >= REFRESH_DAYS[part] * DAY || pend) out.push({ repo, part, age: pend ? Infinity : age, order });
    }
  });
  // Oldest first; among equals, every repository's commit weeks, then its commit count, before anything else (they fill
  // the table's main columns), then repository order (main repositories come first).
  const weeksFirst = (p: Part) => (p === "weeks" ? 0 : p === "commits" ? 1 : 2);
  return out
    .sort((a, b) => (b.age !== a.age ? b.age - a.age : weeksFirst(a.part) - weeksFirst(b.part) || a.order - b.order))
    .map(({ repo, part }) => ({ repo, part }));
}

/** The requests a part will take: the commit count reads one page per 100 recent commits (as last counted) plus one. */
export function partCost(part: Part, store?: DevStore, repo?: string): { core: number; search: number } {
  if (part !== "commits") return PART_COST[part];
  const last = repo ? store?.repos[repo]?.commits?.v.c84 : undefined;
  return { core: last == null ? PART_COST.commits.core : Math.min(MAX_COMMIT_PAGES, Math.max(1, Math.ceil((last + 1) / 100))) + 1, search: 0 };
}

/** The plan cut to this run's and this hour's caps. A part bigger than a whole run's cap may take a run to itself. */
export function takeWithinCaps(plan: ReadonlyArray<{ repo: string; part: Part }>, used: { core: number; search: number }, hour: { core: number; search: number }, store?: DevStore) {
  const out: Array<{ repo: string; part: Part }> = [];
  let core = used.core, search = used.search, hc = hour.core, hs = hour.search;
  for (const p of plan) {
    const c = partCost(p.part, store, p.repo);
    const alone = core === 0 && search === 0 && c.core > RUN_CAP.core;
    if (alone && hc + c.core <= HOUR_CAP.core) { out.push(p); core += c.core; hc += c.core; continue; }
    if (core + c.core > RUN_CAP.core || search + c.search > RUN_CAP.search || hc + c.core > HOUR_CAP.core || hs + c.search > HOUR_CAP.search) continue;
    out.push(p);
    core += c.core; search += c.search; hc += c.core; hs += c.search;
  }
  return out;
}

// ------------------------------------------------------------------ one coin's figures

export type CoinDev = {
  coin: string;
  commits12: number | null;
  commitsPrior12: number | null;
  /** C12 / P12 - 1; null without 24 weeks or with no prior commits. */
  trend: number | null;
  rising: boolean | null;
  falling: boolean | null;
  /** The 24 weeks (all repos summed), oldest first, for the small chart. */
  weekly: number[];
  contributors12: number | null;
  /** True when a repository had more recent commits than the reader pages through, so commits and people are floors. */
  peopleFloor: boolean;
  /** Share of the 12 weeks' commits (by people, bots left out) made by the three most active people; null until read. */
  top3Share: number | null;
  /** Each listed repository on its own: commits and people in 12 weeks, last push, stars, and whether GitHub knows it. */
  repoDetail: Array<{ repo: string; commits12: number | null; people: number | null; lastPush: string | null; stars: number | null; archived: boolean; missing: boolean; at: string | null }>;
  stars: number | null;
  forks: number | null;
  watchers: number | null;
  prsOpened30: number | null;
  prsMerged30: number | null;
  issuesOpened30: number | null;
  issuesClosed30: number | null;
  lastRelease: { tag: string; at: string; repo: string } | null;
  releases90: number | null;
  lastPush: string | null;
  npmLast28: number | null;
  /** How many npm developer kits the coin's table lists (0: the project publishes none the site knows of). */
  npmKits?: number;
  npmTrend: number | null;
  /** The oldest time among the GitHub parts shown (so "as of" never overstates freshness), and npm's. */
  githubAt: string | null;
  npmAt: string | null;
  /** Repositories GitHub said were missing, or not yet read. */
  gaps: string[];
};

const sum = (xs: Array<number | null | undefined>) => (xs.some((x) => x != null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : null);
const oldest = (xs: Array<string | null | undefined>) => xs.filter((x): x is string => !!x).sort()[0] ?? null;

/** The top three people's share of the commits made by people, across a coin's repositories (null unless every repository with a commit count has its top list). */
export function top3Of(reads: ReadonlyArray<RepoRead>): number | null {
  const counted = reads.filter((r) => r.commits);
  if (!counted.length || counted.some((r) => !r.commits!.v.top)) return null;
  const by = new Map<string, number>();
  for (const r of counted) for (const [who, n] of r.commits!.v.top!) by.set(who, (by.get(who) ?? 0) + n);
  // The total by people: the ten listed per repository cover nearly all of a small project; for a large one the
  // denominator is the full count less bots, approximated by the repository's commit count (bots are rare there).
  const total = counted.reduce((s, r) => s + r.commits!.v.c84, 0);
  if (total <= 0) return null;
  const top3 = [...by.values()].sort((a, b) => b - a).slice(0, 3).reduce((s, x) => s + x, 0);
  return Math.min(1, top3 / total);
}

/** One coin's figures from the store: commits from the main repository's weeks plus the others', the rest summed or unioned. */
export function coinDev(p: CoinProject, store: DevStore, nowMs: number): CoinDev {
  const reads = p.repos.map((r) => [r, store.repos[r] ?? {}] as const);
  const gaps = reads.filter(([, r]) => r.missing || (!r.weeks && !r.commits)).map(([repo, r]) => (r.missing ? `${repo} not found on GitHub` : `${repo} not read yet`));
  // Commit weeks summed over the repositories that have them, aligned by week.
  const byWeek = new Map<string, number>();
  for (const [, r] of reads) for (const w of completeWeeks(r.weeks?.v ?? [], nowMs)) byWeek.set(w.week, (byWeek.get(w.week) ?? 0) + w.total);
  const weeks = [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, n]) => n);
  // The 12-week counts per repository: GitHub's commit list where read, its weekly counter otherwise.
  let c12: number | null = null, p12: number | null = null, counterAgrees = true, anyCounted = false;
  for (const [, r] of reads) {
    const ww = completeWeeks(r.weeks?.v ?? [], nowMs).map((x) => x.total);
    const fromWeeks = ww.length >= 24 ? windowsAt(ww, ww.length - 1) : null;
    const counted = r.commits?.v;
    if (counted) {
      anyCounted = true;
      c12 = (c12 ?? 0) + counted.c84;
      p12 = counted.p84 == null || p12 === -1 ? -1 : (p12 ?? 0) + counted.p84;
      // The weekly counter is shown as the small chart only where it tells the same story as the count.
      if (fromWeeks && Math.abs(fromWeeks.c12 - counted.c84) > Math.max(10, 0.4 * counted.c84)) counterAgrees = false;
      if (!fromWeeks) counterAgrees = false;
    } else if (fromWeeks) {
      c12 = (c12 ?? 0) + fromWeeks.c12;
      p12 = p12 === -1 ? -1 : (p12 ?? 0) + fromWeeks.p12;
    }
  }
  // dataaudit6 G9: a capped repository's recent count is a floor (MAX_COMMIT_PAGES pages) while the 12 weeks before
  // are a full count, so their ratio is not a trend (2,600 against 2,200 read as 2,000 / 2,200: -9% for +18%). No
  // trend, rise or fall is shown then; the counts stay, marked "+" as floors. Display only: the registered test reads
  // the weekly counter, not these counts.
  const anyCapped = reads.some(([, r]) => r.commits?.v.capped);
  const w = c12 != null && p12 != null && p12 >= 0 && !anyCapped ? { c12, p12 } : null;
  const people = new Set<string>();
  let anyPeople = false;
  for (const [, r] of reads) {
    if (r.commits) { anyPeople = true; for (const l of r.commits.v.people) people.add(l); }
    else if (r.contributors) { anyPeople = true; for (const l of r.contributors.v.active) people.add(l); }
  }
  const rel = reads.flatMap(([repo, r]) => (r.releases?.v.latest ? [{ ...r.releases.v.latest, repo }] : [])).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
  const npm = p.npm.map((k) => store.npm[k]).filter((x): x is NonNullable<NpmRead> => !!x && !!x.v);
  const n28 = sum(npm.map((x) => x!.v.last28)), p28 = sum(npm.map((x) => x!.v.prior28));
  return {
    coin: p.coin,
    commits12: c12,
    commitsPrior12: p12 != null && p12 >= 0 ? p12 : null,
    trend: w && w.p12 > 0 ? w.c12 / w.p12 - 1 : null,
    rising: w ? flagOf(w) : null,
    falling: w ? fallingOf(w) : null,
    weekly: anyCounted && !counterAgrees ? [] : weeks.slice(-24),
    top3Share: top3Of(reads.map(([, r]) => r)),
    repoDetail: reads.map(([repo, r]) => {
      const ww = completeWeeks(r.weeks?.v ?? [], nowMs).map((x) => x.total);
      const fw = ww.length >= 24 ? windowsAt(ww, ww.length - 1) : null;
      return { repo, commits12: r.commits?.v.c84 ?? fw?.c12 ?? null, people: r.commits ? r.commits.v.people.length : r.contributors ? r.contributors.v.active.length : null, lastPush: r.meta?.v.pushedAt ?? null, stars: r.meta?.v.stars ?? null, archived: !!r.meta?.v.archived, missing: !!r.missing, at: r.commits?.at ?? r.weeks?.at ?? null };
    }),
    peopleFloor: reads.some(([, r]) => r.commits?.v.capped) ,
    contributors12: anyPeople ? people.size : null,
    stars: sum(reads.map(([, r]) => r.meta?.v.stars)),
    forks: sum(reads.map(([, r]) => r.meta?.v.forks)),
    watchers: sum(reads.map(([, r]) => r.meta?.v.watchers)),
    prsOpened30: sum(reads.map(([, r]) => r.search?.v.prsOpened30)),
    prsMerged30: sum(reads.map(([, r]) => r.search?.v.prsMerged30)),
    issuesOpened30: sum(reads.map(([, r]) => r.search?.v.issuesOpened30)),
    issuesClosed30: sum(reads.map(([, r]) => r.search?.v.issuesClosed30)),
    lastRelease: rel,
    releases90: sum(reads.map(([, r]) => r.releases?.v.last90)),
    lastPush: reads.map(([, r]) => r.meta?.v.pushedAt ?? null).filter((x): x is string => !!x).sort().pop() ?? null,
    npmLast28: n28,
    npmKits: p.npm.length,
    npmTrend: n28 != null && p28 != null && p28 > 0 ? n28 / p28 - 1 : null,
    githubAt: oldest(reads.flatMap(([, r]) => [r.commits?.at ?? r.weeks?.at, r.meta?.at])),
    npmAt: oldest(npm.map((x) => x!.at)),
    gaps,
  };
}

/**
 * THE DEV ACTIVITY SCORE (display only; its link to the price is what the registered test checks):
 *   raw = 0.4 x ln(1 + commits in the last 12 weeks)
 *       + 0.3 x ln(1 + people who committed in the last 12 weeks)
 *       + 0.2 x ln(1 + pull requests merged + issues closed in the last 30 days)
 *       + 0.1 x (3 if a release was published in the last 90 days, else 0)
 *   score = the coin's percentile rank of raw among the coins with commit figures, 0 (least active) to 100 (most).
 * A missing part counts as 0. A coin without a public repository has no score.
 */
export const SCORE_FORMULA = "0.4 × ln(1 + commits in 12 weeks) + 0.3 × ln(1 + people committing in 12 weeks) + 0.2 × ln(1 + pull requests merged and issues closed in 30 days) + 0.1 × (3 if a release in 90 days), ranked against the other coins from 0 (least active) to 100 (most)";
export function rawScore(d: Pick<CoinDev, "commits12" | "contributors12" | "prsMerged30" | "issuesClosed30" | "releases90">): number | null {
  if (d.commits12 == null) return null;
  return 0.4 * Math.log1p(d.commits12) + 0.3 * Math.log1p(d.contributors12 ?? 0) + 0.2 * Math.log1p((d.prsMerged30 ?? 0) + (d.issuesClosed30 ?? 0)) + 0.1 * ((d.releases90 ?? 0) > 0 ? 3 : 0);
}
/** Rank by score, 1 = most active; ties broken by coin code so the rank is stable. */
export function ranksOf(sc: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  Object.entries(sc).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).forEach(([coin], i) => { out[coin] = i + 1; });
  return out;
}

export type RankStore = { days: Record<string, Record<string, number>> };
/** Today's ranks written once a day; 90 days kept. */
export function withRanksOf(store: RankStore | null, day: string, ranks: Record<string, number>): RankStore {
  const days = { ...(store?.days ?? {}) };
  if (!days[day] && Object.keys(ranks).length) days[day] = ranks;
  for (const d of Object.keys(days).sort().slice(0, -90)) delete days[d];
  return { days };
}
/** The snapshot to compare against: the newest one at least 7 days old, else the oldest one at least a day old. */
export function rankBefore(store: RankStore | null, today: string): { day: string; ranks: Record<string, number> } | null {
  const ds = Object.keys(store?.days ?? {}).filter((d) => d < today).sort();
  if (!ds.length) return null;
  const weekAgo = isoDay(dayMs(today) - 7 * DAY);
  const pick = ds.filter((d) => d <= weekAgo).pop() ?? ds[0];
  return { day: pick, ranks: store!.days[pick] };
}

export function scores(rows: ReadonlyArray<Pick<CoinDev, "coin" | "commits12" | "contributors12" | "prsMerged30" | "issuesClosed30" | "releases90">>): Record<string, number> {
  const raws = rows.map((r) => [r.coin, rawScore(r)] as const).filter((x): x is readonly [string, number] => x[1] != null);
  const out: Record<string, number> = {};
  if (!raws.length) return out;
  for (const [coin, v] of raws) {
    const below = raws.filter(([, x]) => x < v).length, same = raws.filter(([, x]) => x === v).length;
    out[coin] = raws.length === 1 ? 50 : Math.round(((below + (same - 1) / 2) / (raws.length - 1)) * 100);
  }
  return out;
}

// ------------------------------------------------------------------ the registered test's statistics

export type TestRow = { week: string; coin: string; flagged: boolean; falling?: boolean; x: number };
export type HorizonVerdict = "PASS" | "NO EDGE" | "TOO FEW";
export type HorizonStats = {
  h: number;
  weeks: number;
  flaggedRows: number;
  eligibleRows: number;
  meanD: number | null;
  t: number | null;
  p: number | null;
  halves: [number | null, number | null];
  flaggedMeanNet: number | null;
  flaggedBeatShare: number | null;
  allBeatShare: number | null;
  pPlacebo: number | null;
  verdict: HorizonVerdict;
};

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** d per week: mean x_net of the chosen coins minus mean x of all that week's coins (weeks with >= 1 chosen and >= 3 coins). */
function weekDiffs(groups: ReadonlyArray<{ xs: number[]; chosen: boolean[] }>): number[] {
  const out: number[] = [];
  for (const g of groups) {
    const picked = g.xs.filter((_, i) => g.chosen[i]);
    if (!picked.length || g.xs.length < 3) continue;
    out.push(mean(picked.map((x) => x - COST))! - mean(g.xs)!);
  }
  return out;
}

/** One horizon's figures and verdict, by the registered rule. `pick` chooses which flag is tested (rising by default). */
export function horizonStats(rows: readonly TestRow[], h: number, opts: { runs?: number; seed?: number; pick?: (r: TestRow) => boolean } = {}): HorizonStats {
  const pick = opts.pick ?? ((r: TestRow) => r.flagged);
  const byWeek = new Map<string, TestRow[]>();
  for (const r of rows) if (Number.isFinite(r.x)) byWeek.set(r.week, [...(byWeek.get(r.week) ?? []), r]);
  const groups = [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, rs]) => ({ week, xs: rs.map((r) => r.x), chosen: rs.map(pick) }));
  const used = groups.filter((g) => g.chosen.some(Boolean) && g.xs.length >= 3);
  const d = weekDiffs(used);
  const flagged = used.flatMap((g) => g.xs.filter((_, i) => g.chosen[i]));
  const all = used.flatMap((g) => g.xs);
  const lag = Math.ceil(h / 7);
  const t = nwT(d, lag);
  const mid = Math.ceil(d.length / 2);
  const meanD = mean(d);
  // Placebo: within each week, the same number of coins picked at random.
  const runs = opts.runs ?? PLACEBO_RUNS;
  const rng = mulberry32((opts.seed ?? SEED) + h);
  let atLeast = 0;
  if (meanD != null && runs > 0) {
    for (let r = 0; r < runs; r++) {
      const fake = used.map((g) => {
        const k = g.chosen.filter(Boolean).length, n = g.xs.length;
        const idx = [...Array(n).keys()];
        for (let i = 0; i < k; i++) {
          const j = i + Math.floor(rng() * (n - i));
          [idx[i], idx[j]] = [idx[j], idx[i]];
        }
        const chosen = Array(n).fill(false);
        for (let i = 0; i < k; i++) chosen[idx[i]] = true;
        return { xs: g.xs, chosen };
      });
      const m = mean(weekDiffs(fake));
      if (m != null && m >= meanD) atLeast++;
    }
  }
  const pPlacebo = meanD != null && runs > 0 ? atLeast / runs : null;
  const halves: [number | null, number | null] = [mean(d.slice(0, mid)), mean(d.slice(mid))];
  const flaggedMeanNet = mean(flagged.map((x) => x - COST));
  const base = { h, weeks: d.length, flaggedRows: flagged.length, eligibleRows: all.length, meanD, t, p: t == null ? null : 1 - normCdf(t), halves, flaggedMeanNet, flaggedBeatShare: flagged.length ? flagged.filter((x) => x - COST > 0).length / flagged.length : null, allBeatShare: all.length ? all.filter((x) => x > 0).length / all.length : null, pPlacebo };
  if (d.length < MIN_WEEKS || flagged.length < MIN_FLAGGED) return { ...base, verdict: "TOO FEW" };
  const pass = meanD! > 0 && t != null && t >= T_BAR && halves[0] != null && halves[0] > 0 && halves[1] != null && halves[1] > 0 && flaggedMeanNet != null && flaggedMeanNet > 0 && pPlacebo != null && pPlacebo < P_PLACEBO_BAR;
  return { ...base, verdict: pass ? "PASS" : "NO EDGE" };
}

export type OverallVerdict = "passed" | "passed in part" | "did not pass" | "too few to tell";
export function overallVerdict(parts: ReadonlyArray<{ verdict: HorizonVerdict }>): OverallVerdict {
  const pass = parts.filter((p) => p.verdict === "PASS").length;
  if (pass === parts.length && pass > 0) return "passed";
  if (pass > 0) return "passed in part";
  if (parts.length && parts.every((p) => p.verdict === "TOO FEW")) return "too few to tell";
  return "did not pass";
}

/** Spearman rank correlation (average ranks for ties). */
export function spearman(a: readonly number[], b: readonly number[]): number | null {
  const n = a.length;
  if (n < 3 || b.length !== n) return null;
  const rank = (xs: readonly number[]) => {
    const idx = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
    const r = Array(n).fill(0);
    for (let i = 0; i < n; ) {
      let j = i;
      while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a), rb = rank(b);
  const ma = mean(ra)!, mb = mean(rb)!;
  let c = 0, va = 0, vb = 0;
  for (let i = 0; i < n; i++) { c += (ra[i] - ma) * (rb[i] - mb); va += (ra[i] - ma) ** 2; vb += (rb[i] - mb) ** 2; }
  return va > 0 && vb > 0 ? c / Math.sqrt(va * vb) : null;
}

// ------------------------------------------------------------------ the forward record's rows

export type ForwardRow = {
  coin: string;
  week: string;
  c12: number;
  p12: number;
  flagged: boolean;
  entryDay: string;
  entry: number;
  btcEntry: number;
  writtenAt: string;
  x30?: number | null;
  x90?: number | null;
  /** A horizon given up (no close in time). */
  gaveUp?: number[];
};
export type ForwardStore = {
  rows: ForwardRow[];
  missed: Array<{ week: string; coins: string[] }>;
  /** Per week, coins too quiet to count (12-week commits plus the 12 before under 24): neither written nor missed. */
  quiet?: Record<string, string[]>;
  judged?: { at: string; verdict: OverallVerdict; parts: HorizonStats[] } | null;
};

/** The last week that has ended by now, and whether it is still inside its six-day writing window. */
export function writableWeek(nowMs: number): { week: string; open: boolean; end: number } {
  const d = new Date(nowMs);
  const sunday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - d.getUTCDay() * DAY;
  const week = isoDay(sunday - 7 * DAY);
  const end = sunday;
  return { week, open: nowMs - end <= WRITE_WINDOW_DAYS * DAY, end };
}

/** A forward row's horizon x from closes (coin and BTC) on the entry day and entry + h. */
export const excessLog = (entry: number, exit: number, btcEntry: number, btcExit: number) => Math.log(exit / entry) - Math.log(btcExit / btcEntry);

/** Whether the forward record is due to be judged (26 signal weeks with a flagged 90-day outcome, or the date). */
export function forwardDue(rows: readonly ForwardRow[], nowMs: number): boolean {
  const weeks = new Set(rows.filter((r) => r.flagged && r.x90 != null).map((r) => r.week));
  return weeks.size >= FORWARD_JUDGE_WEEKS || isoDay(nowMs) >= FORWARD_JUDGE_DATE;
}

export const forwardRows = (rows: readonly ForwardRow[], h: Horizon): TestRow[] =>
  rows.flatMap((r) => {
    const x = h === 30 ? r.x30 : r.x90;
    return x == null ? [] : [{ week: r.week, coin: r.coin, flagged: r.flagged, x }];
  });

// ------------------------------------------------------------------ plain words for the pages

export type PlainVerdict = { tone: "pass" | "weak" | "fail" | "open"; lead: string; trust: string };
export type PlainPart = { h: number; verdict: string; flaggedBeatShare: number | null; allBeatShare: number | null; meanD?: number | null };
export type PlainInfluence = { h: number; coin: string; meanDWithout: number | null } | null;

const pct100 = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);
const pts = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(Math.abs(x * 100))} points`);

/**
 * The plain answer the cards lead with: whether a jump in coding work tells you if a coin goes up or down, and how far to
 * trust it. A horizon that passed but whose whole gain goes when one coin is left out is called weak, never a signal.
 */
export function plainDevVerdict(v: { verdict: string | null; parts?: readonly PlainPart[]; influence?: readonly PlainInfluence[] } | null): PlainVerdict {
  if (!v || !v.verdict) return { tone: "open", lead: "Untested so far: there is no result yet on whether more coding work is followed by a rising price.", trust: "Untested" };
  const parts = v.parts ?? [];
  const passed = parts.filter((p) => p.verdict === "PASS");
  const failed = parts.filter((p) => p.verdict !== "PASS");
  const oneCoin = passed.map((p) => ({ p, inf: v.influence?.find((x) => x?.h === p.h) ?? null })).filter((x) => x.inf && x.inf.meanDWithout != null && x.inf.meanDWithout <= 0);
  const line = (p: PlainPart) => `Over ${p.h} days, coins whose coding work had jumped beat Bitcoin after costs ${pct100(p.flaggedBeatShare)} times; coins checked the same weeks beat it ${pct100(p.allBeatShare)} times.`;
  const detail = parts.map(line).join(" ");
  if (v.verdict === "too few to tell") return { tone: "open", lead: `Developer activity cannot tell you whether a coin goes up or down: one year of history was too little to decide. ${detail}`.trim(), trust: "Tested, too few to tell" };
  if (passed.length && oneCoin.length === passed.length) {
    const c = oneCoin[0];
    const rest = failed.length ? ` Over ${failed.map((p) => `${p.h} days`).join(" and ")} it found no edge at all.` : "";
    return {
      tone: "weak",
      lead: `Developer activity cannot reliably tell you whether a coin goes up or down. Its test passed over ${c.p.h} days only because of one coin, ${c.inf!.coin}; leave ${c.inf!.coin} out and coins whose coding work jumped did about ${pts(c.inf!.meanDWithout)} worse than the other coins, not better.${rest} ${detail}`.trim(),
      trust: "Passed in part, but one coin carries it",
    };
  }
  if (v.verdict === "passed") return { tone: "pass", lead: `A jump in coding work has been followed by coins beating Bitcoin: it passed its registered test. ${detail}`.trim(), trust: "Passed a registered test" };
  if (v.verdict === "passed in part") return { tone: "pass", lead: `A jump in coding work has been followed by coins beating Bitcoin over ${passed.map((p) => `${p.h} days`).join(" and ")} only; ${failed.map((p) => `${p.h} days`).join(" and ")} did not pass. ${detail}`.trim(), trust: "Passed in part" };
  const p0 = parts[0];
  const gap = p0 && p0.flaggedBeatShare != null && p0.allBeatShare != null ? p0.flaggedBeatShare - p0.allBeatShare : null;
  const how = gap == null ? "no better than other coins" : gap <= -0.05 ? "worse than other coins, not better" : gap >= 0.05 ? "a little better than other coins, but not reliably enough to pass" : "about as well as any coin";
  return { tone: "fail", lead: `Developer activity cannot tell you whether a coin goes up or down: after coding work jumped, coins did ${how}. ${detail}`.trim(), trust: "Tested, no edge" };
}

/** Plain words for an empty kit-downloads cell (backlog, from tabs3: a known reason, not a dash). */
export const npmGapWords = (r: Pick<CoinDev, "npmKits">): string => (r.npmKits === 0 ? "no kit published" : "not read yet");

/**
 * dataaudit6 G8: a US spot bitcoin fund flow (stored in dollars, TFTC netFlowUsd summed) as signed millions. The
 * Crypto tab's tile divided by nothing and wrote "−$1234000000M" for an outflow of $1.234 billion.
 */
export function etfFlowWords(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return "–";
  const m = Math.round(Math.abs(usd) / 1e6);
  return `${m === 0 ? "" : usd > 0 ? "+" : "−"}$${m.toLocaleString("en-US")}M`;
}
