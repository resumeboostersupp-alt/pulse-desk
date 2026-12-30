// bp15 (2026-12-28): the requests to CollegeBasketballData.com, behind the switch CBB_ON (cbb.ts), which is off, and the
// owner's dry read (GET /api/jobs?mode=bp15-cbb-dry&go=1). No collector step and no page calls this file.
//
// The one-time fit on last season (algo13, GET /api/jobs?mode=algo13-cbb-fit&go=1) asks here too, twice in all.
//
// Every request: the football key already held (one free pool), the shared-budget rule first (football's calls are never
// at risk; a count that cannot be read stops this reader), then this reader's own cap, then one polite request with no
// retry. A refusal pauses the reader for a day. Nothing here returns or logs a key, a rating or a score.
import { politeRequest } from "../polite-fetch.ts";
import { readSecret } from "../outside/keyed-sources.ts";
import { noteProviderQuota, takeQuota } from "../ingest/quota.server.ts";
import { periods, QUOTA_RULES } from "../ingest/quota.ts";
import { CBB_ON, cbbSeason, eloUrl, fieldNames, gamesUrl, mayAsk, parseGames, parseTeams, POOL, teamsUrl, type CbbGame } from "./cbb.ts";
import { betweenReads, eloRecord, gamesSeen, keptGames, keptTeams, namesSeen, ratingChecks, scoresOf, type DryCopy } from "./cbb-dry.ts";
import { chainAgrees, daysWithout, filledAndStays, fitGames, fitParams, judgeFit } from "./cbb-fit.ts";
import { pairsSeen, type QuoteRow } from "./cbb-pairs.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
export type CbbDeps = { sql: Sql; fetch?: FetchFn; now?: number; env?: Record<string, string | undefined>; /** Tests only: the switch. */ on?: boolean };
export type CbbAnswer = { ok: true; json: unknown } | { ok: false; status: number | null; why: string };

const DAY = 86_400_000;
export const PAUSE_KEY = "cbbd-pause";
/** The first read's copy sits under this key; each later read keeps its own under `${DRY_KEY}:YYYY-MM-DD`. */
export const DRY_KEY = "bp15-cbb-dry";
export const DRY_DAY_KEY = "bp15-cbb-dry-day";
const FULL = QUOTA_RULES.cbbd.perMonth ?? 0;

/** This month's calls by football's counted reader and by this one; null when the store does not answer. */
async function usedThisMonth(sql: Sql, now: number): Promise<{ football: number | null; basketball: number | null; providerUsed: number | null }> {
  try {
    const month = periods(now).month;
    const rows = await sql<{ id: string; used: number }>`select id, used from api_quota where win = 'month' and period = ${month} and id in ('cfbd', 'cbbd')`;
    const of = (id: string) => Number(rows.find((r) => r.id === id)?.used ?? 0);
    const [rep] = await sql<{ provider_used: number | null; at: string }>`select provider_used, reported_at::text as at from api_quota_provider where id = 'cbbd'`;
    const fresh = rep && new Date(rep.at).toISOString().slice(0, 7) === month;
    return { football: of("cfbd"), basketball: of("cbbd"), providerUsed: fresh && rep.provider_used != null ? Number(rep.provider_used) : null };
  } catch {
    return { football: null, basketball: null, providerUsed: null };
  }
}

/** One request, or the reason there was none. `dry` is the owner's read, the only caller allowed while the switch is off. */
async function ask(url: string, deps: CbbDeps, dry: boolean, waitMs = 12_000): Promise<CbbAnswer> {
  const no = (why: string, status: number | null = null): CbbAnswer => ({ ok: false, status, why });
  if (!(deps.on ?? CBB_ON) && !dry) return no("switched off");
  const now = deps.now ?? Date.now();
  const key = readSecret("CFBD_API_KEY", deps.env);
  if (!key) return no("no key is set");
  const { sql } = deps;
  const [pause] = await sql<{ until: string }>`select value->>'until' as until from kv where key = ${PAUSE_KEY}`.catch(() => [{ until: "9999-12-31" }]);
  if (pause?.until && Date.parse(pause.until) > now) return no(`paused until ${pause.until}`);
  const may = mayAsk(await usedThisMonth(sql, now), now);
  if (!may.ok) return no(may.why ?? "the shared budget is spent");
  const took = await takeQuota(sql, "cbbd", now);
  // takeQuota lets a reader through when the store fails; this one stops instead, for football's sake.
  if (!took.ok || took.why) return no(took.why ?? "the cap is reached");
  let left: number | null = null;
  const got = await politeRequest<unknown>(deps.fetch ?? fetch, url, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, timeoutMs: waitMs, deadline: Date.now() + waitMs + 1000, retry: false }, async (res) => {
    const h = res.headers.get("x-calllimit-remaining");
    left = h != null && /^\d+$/.test(h.trim()) ? Number(h) : null;
    return res.json();
  });
  if (left != null) await noteProviderQuota(sql, "cbbd", { used: Math.max(0, POOL - left), limit: POOL, remaining: left }, now).catch(() => undefined);
  if (got.kind === "ok") return { ok: true, json: got.value };
  if (got.kind === "refused") {
    const until = new Date(now + DAY).toISOString();
    await sql`insert into kv (key, value, at) values (${PAUSE_KEY}, ${JSON.stringify({ until, status: got.status })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
    return no(`refused (${got.status}); not asked again for a day`, got.status);
  }
  return no(got.kind === "failed" ? `no answer (${got.reason})` : "nothing new", got.status);
}

/** Games from six hours ago to three days ahead, with both ratings before the game. One call. Off with the switch. */
export async function readGames(deps: CbbDeps): Promise<{ games: CbbGame[]; why: string | null }> {
  const now = deps.now ?? Date.now();
  const a = await ask(gamesUrl(now - DAY / 4, now + 3 * DAY), deps, false);
  return a.ok ? { games: parseGames(a.json), why: null } : { games: [], why: a.why };
}

const line = (a: CbbAnswer) => (a.ok ? { answered: true, fields: fieldNames(a.json) } : { answered: false, status: a.status, why: a.why });

/** Open Kalshi games against the last dry read's games: store only. Null until a read has kept games. */
async function storedPairs(sql: Sql, now: number) {
  const [last] = await sql<{ value: DryCopy }>`select value from kv where key like ${`${DRY_KEY}:%`} order by key desc limit 1`;
  if (!last?.value.list || !last.value.teams) return null;
  const rows = await sql<QuoteRow>`select id, event_id, outcome, bid, ask, seen_at from bets where venue = 'kalshi' and id like 'KXNCAAMBGAME-%'`;
  return { gamesReadAt: last.value.at, ...pairsSeen(rows, last.value.list, last.value.teams.map((t) => t.school), now) };
}

/**
 * The owner's dry read, one call each, at most once a UTC day: (1) the team list (is the held key accepted, and which
 * exchange names does it answer?), (2) this season's Elo ratings, (3) the games from five days back to six ahead. What it
 * reads is judged in cbb-dry.ts. It writes its own private copy, one a day, and the day it ran; since algo28 the
 * games' start times are read from that copy (algo28/lists.server.ts), and nothing else of it. Answers with counts, dates, status words and names, never a rating.
 */
export async function cbbDry(deps: CbbDeps, go: boolean) {
  const now = deps.now ?? Date.now();
  const season = cbbSeason(now);
  const { sql } = deps;
  const today = new Date(now).toISOString().slice(0, 10);
  const base = { switchedOn: CBB_ON, season, budget: mayAsk(await usedThisMonth(sql, now), now), ownCapAMonth: FULL };
  if (!go) return { ok: true, asked: 0, ...base, pairs: await storedPairs(sql, now), note: "Nothing was asked. Add &go=1 to make the three calls (at most once a UTC day)." };
  if (!base.budget.ok) return { ok: false, asked: 0, ...base, note: "Nothing was asked: the shared budget does not allow it." };
  const copies = (await sql<{ value: DryCopy }>`select value from kv where key = ${DRY_KEY} or key like ${`${DRY_KEY}:%`}`).map((r) => r.value).sort((a, b) => a.at.localeCompare(b.at));
  const was = copies.at(-1) ?? null;
  // The day is taken before the first call, in one statement, so a second run (even at the same moment) asks nothing.
  const took = was?.at.slice(0, 10) === today ? [] : await sql<{ key: string }>`insert into kv (key, value, at) values (${DRY_DAY_KEY}, ${JSON.stringify({ day: today })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at where kv.value->>'day' < ${today} returning key`;
  if (!took.length) return { ok: false, asked: 0, ...base, note: "Already run today (UTC)." };

  const teamsA = await ask(teamsUrl(season), deps, true);
  if (!teamsA.ok) return { ok: false, asked: 1, ...base, key: line(teamsA), note: "Stopped at the first call." };
  const eloA = await ask(eloUrl(season), deps, true);
  const gamesA = await ask(gamesUrl(now - 5 * DAY, now + 6 * DAY), deps, true);

  const teams = parseTeams(teamsA.json);
  const names = (await sql<{ outcome: string }>`select distinct outcome from bets where venue = 'kalshi' and id like 'KXNCAAMBGAME-%'`.catch(() => [])).map((r) => r.outcome);
  const elo = eloA.ok ? eloRecord(eloA.json) : {};
  const list = gamesA.ok ? keptGames(gamesA.json, now) : [];
  const copy: DryCopy = { at: new Date(now).toISOString(), elo, list, teams: keptTeams(teamsA.json) };
  await sql`insert into kv (key, value, at) values (${`${DRY_KEY}:${today}`}, ${JSON.stringify(copy)}::jsonb, now()) on conflict (key) do nothing`;
  const shared = Object.keys(elo).filter((t) => was?.elo[t] != null);
  return {
    ok: eloA.ok && gamesA.ok, asked: 3, ...base,
    key: { ...line(teamsA), teams: teams.length },
    ratings: { ...line(eloA), teams: Object.keys(elo).length, comparedWith: was?.at ?? null, again: shared.length, moved: shared.filter((t) => was?.elo[t] !== elo[t]).length, against: ratingChecks(elo, list, was) },
    games: { ...line(gamesA), ...(gamesA.ok ? gamesSeen(gamesA.json, now) : {}), sinceEachRead: copies.filter((c) => c.list != null).map((c) => betweenReads(c, list)) },
    names: namesSeen(names, teams, list),
    note: "Counts, dates, status words and names only. Nothing is scored and no chance is made.",
  };
}

export const FIT_KEY = "algo13-cbb-fit";

/**
 * The home edge and scale, once ever (register 2026-12-28-algo13-college-elo-curve-fit-history). Two calls for last
 * season's games, made only if the dry reads show the Elo before a game is filled in ahead and stays. The run is taken
 * before the first call, so there is no second try; the result is kept and printed again on every later call. The games
 * themselves are not kept. Nothing on the site reads the result.
 */
export async function cbbFit(deps: CbbDeps, go: boolean) {
  const now = deps.now ?? Date.now();
  const { sql } = deps;
  const base = { registerId: fitParams.registerId };
  const [kept] = await sql<{ value: { startedAt: string; result?: unknown } }>`select value from kv where key = ${FIT_KEY}`;
  if (kept) return { ok: kept.value.result != null, asked: 0, ...base, startedAt: kept.value.startedAt, result: kept.value.result ?? null, note: kept.value.result != null ? "Read once; this is the kept result." : "The one run was started and left no result. 65 and 400 stay." };
  const copies = (await sql<{ value: DryCopy }>`select value from kv where key like ${`${DRY_KEY}:%`} order by key`).map((r) => r.value);
  const field = filledAndStays(copies);
  const schools = new Set((copies.at(-1)?.teams ?? []).flatMap((t) => (t.id != null ? [t.id] : [])));
  const budget = mayAsk(await usedThisMonth(sql, now), now);
  const [day] = await sql<{ used: number }>`select used from api_quota where id = 'cbbd' and win = 'day' and period = ${periods(now).day}`;
  const room = (QUOTA_RULES.cbbd.perDay ?? 0) - Number(day?.used ?? 0) >= fitParams.calls.length;
  const why = !field.ok ? "the dry reads have not shown that the Elo before a game is filled in ahead and stays: 65 and 400 stay" : schools.size < 300 ? "no list of schools is kept" : !budget.ok ? budget.why : !room ? "today's calls are used: ask on another UTC day" : null;
  const state = { ...base, eloFilledAheadAndStays: field, schools: schools.size, budget, roomToday: room };
  if (why || !go) return { ok: why == null, asked: 0, ...state, note: why ? `Nothing was asked: ${why}.` : "Nothing was asked. Add &go=1 to make the two calls, once ever." };
  const startedAt = new Date(now).toISOString();
  const took = await sql<{ key: string }>`insert into kv (key, value, at) values (${FIT_KEY}, ${JSON.stringify({ startedAt })}::jsonb, now()) on conflict (key) do nothing returning key`;
  if (!took.length) return { ok: false, asked: 0, ...state, note: "Another call has just started the one run." };

  const answers = [];
  // `to` is not part of a call's own span: the second begins where the first ends, and a game named by both counts once.
  for (const [from, to] of fitParams.calls) answers.push({ from, to, a: await ask(gamesUrl(Date.parse(from), Date.parse(to)), deps, true, 45_000) });
  const good = answers.flatMap((x) => (x.a.ok ? [x.a.json] : []));
  const list = good.flatMap((j) => keptGames(j, now));
  const { games, left } = fitGames(list, new Map(good.flatMap(scoresOf)), schools);
  const result = {
    calls: answers.map(({ from, to, a }) => {
      if (!a.ok) return { from, to, answered: false as const, status: a.status, why: a.why };
      const s = gamesSeen(a.json, now);
      return { from, to, answered: true as const, handed: s.handed, firstStart: s.firstStart, lastStart: s.lastStart, floorNotStated: s.leftOut.floorNotStated };
    }),
    daysWithoutAGame: daysWithout(list.map((g) => g.start), fitParams.calls[0][0], fitParams.calls[1][1]),
    counted: games.length, leftOut: left, ...judgeFit(games, chainAgrees(list)),
    note: "A choice between two fixed pairs on last season's games. It proves nothing about new games, and a season worked out again later cannot be told apart here.",
  };
  await sql`update kv set value = ${JSON.stringify({ startedAt, result })}::jsonb, at = now() where key = ${FIT_KEY}`;
  return { ok: true, asked: answers.length, ...state, startedAt, result, note: "Read once and kept." };
}
