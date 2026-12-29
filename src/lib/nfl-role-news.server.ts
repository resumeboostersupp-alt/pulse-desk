// NFL role news: the collector step, the forward record of 2026-12-07-nfl-role-news-forward, its grading, and the
// page view. Pure parts (parsing, the frozen role-v1 rules, the tests' arithmetic) are in nfl-role-news.ts.
//
// COLLECTOR STEP "nfl role news" (never throws; one note):
//   1. CBS Sports' fantasy news sitemap, https://www.cbssports.com/news-fantasy-sitemap.xml (robots.txt allows it and
//      the /fantasy/football/news/ pages; /data/ and /component/ are disallowed and never asked; the publisher's terms, recorded in
//      research/betsmedia-sources.md, forbid automated gathering): at most every 30 minutes, one request. Its football items (about 200 a day, headlines and publish times) are classified.
//   2. Item pages on the same host, only for stored role claims (bigger, smaller, new position) whose speaker is not
//      yet known: at most 4 a run, one at a time, 2.5 seconds apart. Only the first paragraph is looked at, to find who
//      said it; nothing of the article is kept but the headline and link.
//   3. Google News search through the site's one Google News reader (outside/google-news.server.ts: shared budget, cache
//      and pause; NFL share 14 a day): 32 fixed searches (one a team), each at most once a day, at most 2 a run.
//      A refusal there is the shared reader's to remember (weak48); this step keeps none of its own for that host.
//   A refusal (403, 418, 429, 451, a redirect, or a web page where a feed or article was expected) writes the host into
//   kv "nfl-role-news-refusals" and the step never asks it again until a person removes the entry: no retry, no other
//   client, header set or host.
//   Stored in kv "nfl-role-news" (28 days of non-neutral items, daily counts). kv "feed:nfl-role-news" is the source
//   watch's heartbeat.
// FORWARD RECORD: each stored bigger or smaller claim about a RB, WR or TE matched to the site's nflverse record is
//   written once into kv "nfl-role-news-forward" with his team's next game (kickoff after the time the site stored it,
//   from 2026-12-08 12:00 UTC) and his baseline from the stored nflverse share (kv "nflverse-props"). STEP "grade nfl
//   role news" grades rows from 12 hours after kickoff once that week is in the stored share; 21 days after kickoff a
//   row still missing is "ungraded".
//
// IMPORTS: relative ".ts" paths and a type-only Sql, so the node test runs this file; the site's readers are loaded
// lazily (tests hand in their own).
import type { Sql } from "./db.ts";
import { parseFeed } from "./bet-media.ts";
import { refusalOf } from "./news-pipeline.ts";
import { googleHold, holdText } from "./outside/google-news.server.ts";
import {
  FORWARD_FROM,
  FORWARD_ID,
  ROLE_VERSION,
  baselineOf,
  binomialP,
  clusteredT,
  dueQueries,
  isCoach,
  isRoleClaim,
  itemFromCbs,
  itemFromGoogle,
  mergeItems,
  nameKey,
  parseItemPage,
  parseSitemap,
  signed,
  speakerOf,
  weekList,
  type RoleItem,
  type Roster,
  type Speaker,
  type UsageGame,
} from "./nfl-role-news.ts";
import type { PlayerUse, PropsUsage } from "./outside/nflverse-props.ts";

export const STORE_KEY = "nfl-role-news";
export const REFUSALS_KEY = "nfl-role-news-refusals";
export const FORWARD_KEY = "nfl-role-news-forward";
export const HEARTBEAT_KEY = "feed:nfl-role-news";
export const CBS_HOST = "www.cbssports.com";
export const GOOGLE_HOST = "news.google.com";
export const SITEMAP_URL = "https://www.cbssports.com/news-fantasy-sitemap.xml";
const SITEMAP_EVERY_MS = 30 * 60_000;
const PAGES_PER_RUN = 4;
const PAGE_GAP_MS = 2_500;
const SEARCHES_PER_RUN = 2;
const SEARCH_MS = 9_500;
const UA = "PulseDesk/1.0";

export type Store = {
  items: RoleItem[];
  /** Per New York day: headlines read (all, neutral included) and kept, by source; pages and searches asked. */
  days: Record<string, { cbs: number; google: number; kept: number; pages: number; searches: number }>;
  sitemapAt: string | null;
  queries: Record<string, string>;
  since: string | null;
  lastRun: string | null;
  lastNote: string | null;
};
export type Refusals = Record<string, { status: number | null; at: string; why: string }>;

export type ForwardRow = {
  url: string;
  version: string;
  player: string;
  key: string;
  team: string;
  pos: string;
  claim: "bigger" | "smaller";
  speaker: Speaker;
  coach: boolean;
  source: string;
  published: string;
  storedAt: string;
  writtenAt: string;
  gameId: string;
  season: number;
  week: number;
  kickoff: string;
  /** From the stored nflverse share at writing: last three games before the week (null when fewer than two). */
  baseline: { snap: number; opp: number; n: number; throughWeek: number | null } | null;
  /** Filled by the grader. */
  graded?: {
    at: string;
    snap: number | null;
    opp: number | null;
    played: boolean;
    signedSnap: number | null;
    signedOpp: number | null;
    controls: number;
    excessSnap: number | null;
    excessOpp: number | null;
    props: Array<{ subject: string; mid: number; hit: boolean | null }>;
  } | { at: string; ungraded: string };
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const emptyStore = (): Store => ({ items: [], days: {}, sitemapAt: null, queries: {}, since: null, lastRun: null, lastNote: null });
const nyDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export type Fetch = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;
export type Search = (query: string, days: number) => Promise<Response | null>;
/** The NFL desk's schedule as this step needs it: every game of the current week with its kickoff and teams. */
export type Schedule = Array<{ id: string; season: number; week: number; kickoff: number | null; home: string; away: string }>;
export type CollectDeps = { now?: number; budgetMs?: number; fetch?: Fetch; search?: Search; schedule?: () => Promise<Schedule>; sleep?: (ms: number) => Promise<void> };

const defaultSearch: Search = async (q, days) => (await import("./bet-media.server.ts")).googleNewsSearch(q, days, { caller: "nfl" });
const defaultSchedule = async (now: number): Promise<Schedule> => {
  const { loadNflCore } = await import("@/lib/nfl-data.server");
  const core = await loadNflCore(now);
  return (core.data?.matchups ?? []).map((m) => ({ id: m.id, season: m.season, week: m.week, kickoff: m.kickoff, home: m.home.team, away: m.away.team }));
};

type PropsStore = { usage: PropsUsage | null; week: number | null; season: number | null };
async function readUsage(sql: Sql): Promise<PropsStore> {
  const v = (await kvGet<{ season?: number; week?: number; props?: PropsUsage }>(sql, "nflverse-props").catch(() => null)) ?? {};
  return { usage: v.props ?? null, week: v.week ?? null, season: v.season ?? null };
}
const rosterOf = (u: PropsUsage | null): Roster => (u?.players ?? []).map((p) => ({ name: p.name, team: p.team, pos: p.pos }));
/** A player's games from the stored share: week, snap share, targets plus carries. */
export const gamesOf = (p: PlayerUse): UsageGame[] => p.weeks.map((w) => ({ w: w[0], snap: w[2], opp: (w[3] ?? 0) + (w[5] ?? 0) }));

/** The collector step. Never throws; the note says what was read. */
export async function collectRoleNews(sql: Sql, deps: CollectDeps = {}): Promise<string> {
  const started = Date.now();
  const nowMs = deps.now ?? started;
  const nowIso = new Date(nowMs).toISOString();
  const budget = Math.max(0, deps.budgetMs ?? 25_000);
  const left = () => budget - (Date.now() - started);
  const doFetch: Fetch = deps.fetch ?? ((u, i) => fetch(u, i));
  const search = deps.search ?? defaultSearch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  try {
    const store = { ...emptyStore(), ...((await kvGet<Store>(sql, STORE_KEY)) ?? {}) };
    // weak48: an entry for Google News here meant "for good", beside the shared reader's own dated pause. It is dropped
    // the next time this step runs; the shared reader's pause is the only one, and it stands to its own end.
    const { [GOOGLE_HOST]: oldGoogle, ...refusals } = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
    const today = nyDay(nowMs);
    const day: Store["days"][string] = Object.assign({ cbs: 0, google: 0, kept: 0, pages: 0, searches: 0 }, store.days[today] ?? {});
    const notes: string[] = [];
    const newRefusals: Refusals = {};
    const refuse = (host: string, status: number | null, why: string) => {
      newRefusals[host] = { status, at: nowIso, why };
      notes.push(`${host} paused (${why}); not asked again until a person clears it`);
    };
    const { usage, week: usageWeek, season } = await readUsage(sql);
    const roster = rosterOf(usage);
    const posOf = new Map(roster.map((p) => [`${nameKey(p.name)}|${p.team}`, p.pos]));
    const fresh: RoleItem[] = [];
    let readCbs = 0;
    let readGoogle = 0;

    // 1. The sitemap.
    if (refusals[CBS_HOST]) notes.push(`${CBS_HOST} paused since ${refusals[CBS_HOST].at.slice(0, 10)} (${refusals[CBS_HOST].why})`);
    else if (!store.sitemapAt || nowMs - Date.parse(store.sitemapAt) >= SITEMAP_EVERY_MS) {
      store.sitemapAt = nowIso;
      const res = await doFetch(SITEMAP_URL, { headers: { "User-Agent": UA, Accept: "application/xml, text/xml" }, signal: AbortSignal.timeout(12_000) }).catch(() => null);
      if (!res) notes.push("sitemap did not answer");
      else {
        const text = await res.text().catch(() => "");
        const why = refusalOf(res.status, res.headers.get("content-type"), text.slice(0, 600), "rss");
        if (why) refuse(CBS_HOST, res.status, why);
        else if (res.status !== 200) notes.push(`sitemap answered ${res.status}`);
        else {
          const rows = parseSitemap(text);
          day.cbs += rows.length;
          readCbs = rows.length;
          for (const r of rows) fresh.push(itemFromCbs(r, nowIso));
        }
      }
    }

    // 2. Google News searches.
    const googlePaused = await googleHold(sql, nowMs);
    let asked = 0;
    if (googlePaused) notes.push(holdText(googlePaused));
    else if (roster.length) {
      for (const q of dueQueries(store.queries, nowMs, left() >= 2 * SEARCH_MS + 6_000 ? SEARCHES_PER_RUN : left() >= SEARCH_MS + 4_000 ? 1 : 0)) {
        if (left() < SEARCH_MS + 2_000) break;
        const res = await search(q.query, 3);
        // Nothing was asked (the budget, a pause) or nothing came back: the team keeps its place, and no more this run.
        if (!res || res.headers.get("x-google-news") === "stale") break;
        store.queries = { ...store.queries, [q.id]: nowIso };
        asked++;
        const text = await res.text().catch(() => "");
        const why = refusalOf(res.status, res.headers.get("content-type"), text.slice(0, 600), "rss");
        if (why) {
          const now = await googleHold(sql, nowMs);
          notes.push(now ? holdText(now) : `${GOOGLE_HOST} refused (${why})`);
          break;
        }
        if (res.status !== 200) continue;
        for (const raw of parseFeed(text)) {
          day.google++;
          readGoogle++;
          const it = itemFromGoogle(raw, q.team, roster, nowIso);
          if (it) fresh.push(it);
        }
      }
      day.searches += asked;
    }

    // 3. Store; positions from the nflverse record.
    for (const it of fresh) if (!it.pos && it.key && it.team) it.pos = posOf.get(`${it.key}|${it.team}`) ?? null;
    const { items, added } = mergeItems(store.items, fresh, nowMs);
    day.kept += added.length;
    store.items = items;
    if (added.length && !store.since) store.since = nowIso;

    // 4. Item pages for role claims whose speaker is not read yet.
    let pages = 0;
    if (!refusals[CBS_HOST] && !newRefusals[CBS_HOST]) {
      const want = store.items.filter((i) => i.source === "cbs" && !i.pageRead && isRoleClaim(i.claim)).slice(0, PAGES_PER_RUN);
      for (const it of want) {
        if (left() < 8_000) break;
        if (pages) await sleep(PAGE_GAP_MS);
        pages++;
        const res = await doFetch(it.url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
        if (!res) continue;
        const html = await res.text().catch(() => "");
        if (res.status === 404 || res.status === 410) {
          it.pageRead = true;
          continue;
        }
        const why = [403, 418, 429, 451].includes(res.status) ? `answered ${res.status}` : res.status >= 300 && res.status < 400 ? `redirected (${res.status})` : res.status === 200 && !/Article-body/.test(html) ? "answered a page without the article (a block or challenge page)" : null;
        if (why) {
          refuse(CBS_HOST, res.status, why);
          break;
        }
        if (res.status !== 200) continue;
        const page = parseItemPage(html);
        const who = speakerOf(page.firstParagraph, it.title);
        it.speaker = who.speaker;
        it.speakerFrom = who.from;
        it.team ??= page.team;
        it.pageRead = true;
      }
      day.pages += pages;
    }
    store.days = Object.fromEntries(Object.entries({ ...store.days, [today]: day }).filter(([d]) => d >= nyDay(nowMs - 60 * 86400_000)));
    if (oldGoogle || Object.keys(newRefusals).length) await kvSet(sql, REFUSALS_KEY, { ...refusals, ...newRefusals });

    // 5. The forward record.
    const wrote = usage ? await writeForward(sql, store.items, usage, usageWeek, season, nowMs, deps.schedule ?? (() => defaultSchedule(nowMs))).catch((e) => `forward failed: ${e instanceof Error ? e.message : "unknown"}`) : "forward waits for the stored nflverse share";

    const note = `nfl role news: ${readCbs} CBS headlines and ${readGoogle} from ${asked} search${asked === 1 ? "" : "es"} read, ${added.length} new item${added.length === 1 ? "" : "s"}, ${pages} page${pages === 1 ? "" : "s"} read, ${wrote}${notes.length ? `; ${notes.join("; ")}` : ""}`;
    store.lastRun = nowIso;
    store.lastNote = note;
    await kvSet(sql, STORE_KEY, store);
    if (fresh.length) await kvSet(sql, HEARTBEAT_KEY, { at: nowIso });
    return note;
  } catch (e) {
    return `nfl role news failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** Writes each new bigger or smaller claim about a RB, WR or TE once, with his next game and baseline. */
export async function writeForward(sql: Sql, items: RoleItem[], usage: PropsUsage, usageWeek: number | null, season: number | null, nowMs: number, schedule: () => Promise<Schedule>): Promise<string> {
  const rec = (await kvGet<{ rows: ForwardRow[] }>(sql, FORWARD_KEY)) ?? { rows: [] };
  const have = new Set(rec.rows.map((r) => r.url));
  const due = items.filter((i) => (i.claim === "bigger" || i.claim === "smaller") && i.key && i.team && (i.pos === "RB" || i.pos === "WR" || i.pos === "TE") && !have.has(i.url) && (i.source !== "cbs" || i.pageRead));
  if (!due.length) return "forward: nothing new";
  const games = await schedule();
  const byKey = new Map(usage.players.map((p) => [`${nameKey(p.name)}|${p.team}`, p]));
  let wrote = 0;
  for (const it of due) {
    const from = Math.max(Date.parse(it.storedAt), Date.parse(it.published));
    const next = games.filter((g) => (g.home === it.team || g.away === it.team) && g.kickoff != null && g.kickoff > from && g.kickoff >= FORWARD_FROM).sort((a, b) => a.kickoff! - b.kickoff!)[0];
    // No game for his team on this week's schedule (a bye, or the week's games are over): not written; a later run sees next week's.
    if (!next) continue;
    const p = byKey.get(`${it.key}|${it.team}`);
    const base = p ? baselineOf(gamesOf(p), next.week) : null;
    rec.rows.push({
      url: it.url, version: ROLE_VERSION, player: it.player ?? "", key: it.key!, team: it.team!, pos: it.pos!, claim: it.claim as "bigger" | "smaller", speaker: it.speaker, coach: isCoach(it.speaker), source: it.source,
      published: it.published, storedAt: it.storedAt, writtenAt: new Date(nowMs).toISOString(), gameId: next.id, season: next.season ?? season ?? 0, week: next.week, kickoff: new Date(next.kickoff!).toISOString(),
      baseline: base ? { ...base, throughWeek: usageWeek } : null,
    });
    have.add(it.url);
    wrote++;
  }
  if (wrote) await kvSet(sql, FORWARD_KEY, rec);
  return `forward wrote ${wrote}`;
}

/** Grades written rows from the stored nflverse share and the props page's own forward record (prices, settlements). */
export async function gradeRoleNews(sql: Sql, nowMs = Date.now()): Promise<string> {
  try {
    const rec = await kvGet<{ rows: ForwardRow[] }>(sql, FORWARD_KEY);
    if (!rec?.rows.length) return "grade nfl role news: nothing written yet";
    const open = rec.rows.filter((r) => !r.graded && Date.parse(r.kickoff) + 12 * 3600_000 < nowMs);
    if (!open.length) return `grade nfl role news: nothing due (${rec.rows.length} rows)`;
    const { usage, week } = await readUsage(sql);
    const store = (await kvGet<Store>(sql, STORE_KEY)) ?? emptyStore();
    let graded = 0;
    let given = 0;
    for (const r of open) {
      const stale = nowMs - Date.parse(r.kickoff) > 21 * 86400_000;
      if (!usage || week == null || week < r.week) {
        if (stale) {
          r.graded = { at: new Date(nowMs).toISOString(), ungraded: "the stored nflverse share never reached this week" };
          given++;
        }
        continue;
      }
      const out = gradeRow(r, usage, store.items);
      if (!out) {
        if (stale) {
          r.graded = { at: new Date(nowMs).toISOString(), ungraded: "his team's game is not in the stored nflverse share" };
          given++;
        }
        continue;
      }
      const props = await sql<{ subject: string; quoted: number; hit: boolean | null; kickoff: string }>`
        select subject, quoted, hit, detail->>'kickoff' as kickoff from estimates
        where kind = 'props-agree' and subject like ${`%|${r.key}`} and graded_at is not null`.catch(() => []);
      out.props = props.filter((p) => Math.abs(Date.parse(p.kickoff) - Date.parse(r.kickoff)) < 3 * 3600_000).map((p) => ({ subject: p.subject, mid: Number(p.quoted), hit: p.hit }));
      r.graded = { ...out, at: new Date(nowMs).toISOString() };
      graded++;
    }
    if (graded || given) await kvSet(sql, FORWARD_KEY, rec);
    return `grade nfl role news: ${graded} graded, ${given} given up, of ${open.length} due`;
  } catch (e) {
    return `grade nfl role news failed: ${e instanceof Error ? e.message : "unknown"}`;
  }
}

/** One row's grade (pure): his usage that week against his baseline, beside matched controls; null when his team's week is missing. */
export function gradeRow(r: ForwardRow, usage: PropsUsage, items: RoleItem[]): Exclude<ForwardRow["graded"], { ungraded: string } | undefined> | null {
  const teamPlayed = usage.players.some((p) => p.team === r.team && p.weeks.some((w) => w[0] === r.week));
  if (!teamPlayed) return null;
  const me = usage.players.find((p) => nameKey(p.name) === r.key && p.team === r.team);
  const wk = me?.weeks.find((w) => w[0] === r.week);
  const snap = wk ? (wk[2] ?? 0) : 0;
  const opp = wk ? (wk[3] ?? 0) + (wk[5] ?? 0) : 0;
  const base = r.baseline;
  const signedSnap = base ? signed(r.claim, snap, base.snap) : null;
  const signedOpp = base ? signed(r.claim, opp, base.opp) : null;
  // Controls: same position, same week, baseline within 0.05, at least two prior games, no role claim that week.
  const kick = Date.parse(r.kickoff);
  const claimed = new Set(items.filter((i) => isRoleClaim(i.claim) && Date.parse(i.published) > kick - 8 * 86400_000 && Date.parse(i.published) < kick).map((i) => `${i.key}|${i.team}`));
  const ctl: Array<{ s: number; o: number }> = [];
  if (base) {
    for (const p of usage.players) {
      if (p.pos !== r.pos || (nameKey(p.name) === r.key && p.team === r.team) || claimed.has(`${nameKey(p.name)}|${p.team}`)) continue;
      const played = usage.players.some((q) => q.team === p.team && q.weeks.some((w) => w[0] === r.week));
      if (!played) continue;
      const b = baselineOf(gamesOf(p), r.week);
      if (!b || Math.abs(b.snap - base.snap) > 0.05) continue;
      const w = p.weeks.find((x) => x[0] === r.week);
      ctl.push({ s: signed(r.claim, w ? (w[2] ?? 0) : 0, b.snap), o: signed(r.claim, w ? (w[3] ?? 0) + (w[5] ?? 0) : 0, b.opp) });
    }
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const enough = ctl.length >= 3 && signedSnap != null;
  return {
    at: "",
    snap,
    opp,
    played: !!wk,
    signedSnap,
    signedOpp,
    controls: ctl.length,
    excessSnap: enough ? signedSnap! - mean(ctl.map((c) => c.s))! : null,
    excessOpp: enough && signedOpp != null ? signedOpp - mean(ctl.map((c) => c.o))! : null,
    props: [],
  };
}

// ------------------------------------------------------------------ the page

export type ForwardTally = {
  written: number;
  coach: number;
  reporter: number;
  graded: number;
  gradedCoach: number;
  ungraded: number;
  /** Coach-attributed events with controls: mean excess snap share and its clustered t, the share positive. Shown as "filling in". */
  excess: { n: number; mean: number | null; t: number | null; positive: number; p: number | null };
  need: number;
  judgeBy: string;
};

export function forwardTally(rows: ForwardRow[]): ForwardTally {
  const g = rows.filter((r) => r.graded && !("ungraded" in r.graded));
  const coach = g.filter((r) => r.coach);
  const ex = coach.map((r) => (r.graded as { excessSnap: number | null }).excessSnap).filter((x): x is number => typeof x === "number");
  const wk = coach.filter((r) => typeof (r.graded as { excessSnap: number | null }).excessSnap === "number").map((r) => r.week);
  const c = clusteredT(ex, wk);
  const pos = ex.filter((x) => x > 0).length;
  return {
    written: rows.length,
    coach: rows.filter((r) => r.coach).length,
    reporter: rows.filter((r) => !r.coach).length,
    graded: g.length,
    gradedCoach: coach.length,
    ungraded: rows.filter((r) => r.graded && "ungraded" in r.graded).length,
    excess: { n: ex.length, mean: c.mean, t: c.t, positive: pos, p: ex.length ? binomialP(pos, ex.length) : null },
    need: 150,
    judgeBy: "after the 2027 regular season's week 8",
  };
}

/** A player's usage for the list: last game, last three and season snap share; target share last three and season. */
export type UsageLine = { snapLast: number | null; snapLast3: number | null; snapSeason: number | null; tShareLast3: number | null; tShareSeason: number | null; throughWeek: number | null };

export function usageLine(p: PlayerUse | undefined, throughWeek: number | null): UsageLine | null {
  if (!p) return null;
  const weeks = p.weeks;
  const mean = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => typeof x === "number");
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const last3 = weeks.slice(-3);
  return {
    snapLast: weeks.at(-1)?.[2] ?? null,
    snapLast3: mean(last3.map((w) => w[2])),
    snapSeason: p.season.snap,
    tShareLast3: mean(last3.map((w) => w[4])),
    tShareSeason: p.season.teamTgt > 0 ? p.season.tgt / p.season.teamTgt : null,
    throughWeek,
  };
}

export type RoleNewsView = {
  at: string;
  /** Non-neutral items of the last 8 days (injuries included, for the props chips). */
  items: Array<RoleItem & { usage: UsageLine | null }>;
  week: Array<{ team: string; items: Array<RoleItem & { usage: UsageLine | null }> }>;
  /** Headlines read and items kept over the last 7 New York days. */
  perWeek: { cbs: number; google: number; kept: number; roleClaims: number; coachClaims: number };
  paused: Array<{ host: string; at: string; why: string; until?: string; off?: boolean }>;
  lastRun: string | null;
  sitemapAt: string | null;
  forward: ForwardTally;
};

export async function loadRoleNewsView(sql: Sql, nowMs = Date.now()): Promise<RoleNewsView> {
  const store = { ...emptyStore(), ...((await kvGet<Store>(sql, STORE_KEY)) ?? {}) };
  const { [GOOGLE_HOST]: _old, ...refusals } = (await kvGet<Refusals>(sql, REFUSALS_KEY)) ?? {};
  const google = await googleHold(sql, nowMs);
  const rec = (await kvGet<{ rows: ForwardRow[] }>(sql, FORWARD_KEY)) ?? { rows: [] };
  const { usage, week } = await readUsage(sql);
  const byKey = new Map((usage?.players ?? []).map((p) => [`${nameKey(p.name)}|${p.team}`, p]));
  const recent = store.items.filter((i) => Date.parse(i.published) >= nowMs - 8 * 86400_000);
  const withUse = (i: RoleItem) => ({ ...i, usage: usageLine(byKey.get(`${i.key}|${i.team}`), week) });
  const days = Object.entries(store.days).filter(([d]) => d > nyDay(nowMs - 7 * 86400_000));
  const lastWeek = store.items.filter((i) => Date.parse(i.published) >= nowMs - 7 * 86400_000);
  return {
    at: new Date(nowMs).toISOString(),
    items: recent.map(withUse),
    week: weekList(store.items, nowMs).map((t) => ({ team: t.team, items: t.items.map(withUse) })),
    perWeek: {
      cbs: days.reduce((a, [, v]) => a + (v.cbs ?? 0), 0),
      google: days.reduce((a, [, v]) => a + (v.google ?? 0), 0),
      kept: days.reduce((a, [, v]) => a + (v.kept ?? 0), 0),
      roleClaims: lastWeek.filter((i) => isRoleClaim(i.claim)).length,
      coachClaims: lastWeek.filter((i) => isRoleClaim(i.claim) && isCoach(i.speaker)).length,
    },
    paused: [...Object.entries(refusals).map(([host, r]) => ({ host, at: r.at, why: r.why })), ...(google ? [{ host: GOOGLE_HOST, at: google.at, why: google.why, until: google.until, off: google.off }] : [])],
    lastRun: store.lastRun,
    sitemapAt: store.sitemapAt,
    forward: forwardTally(rec.rows),
  };
}

/** The props page's share: the stored items of the last 8 days (no request). */
export async function readRoleItems(sql: Sql, nowMs = Date.now()): Promise<RoleItem[]> {
  const store = await kvGet<Store>(sql, STORE_KEY);
  return (store?.items ?? []).filter((i) => Date.parse(i.published) >= nowMs - 8 * 86400_000);
}

