// kpm178: the stored side of names.ts, behind one switch, OFF until switched on. Off, the Politics page reads as it always did and nothing
// is kept. On, a page load in the quiet minutes reads the shown questions by name, and while Polymarket alone fails it keeps Kalshi's whole
// part. Such answers are kept under a key of their own (PAGE_KEY); "page:politics", which the daily record reads, holds whole walks alone.
// All of it is asked through the one paced queue to Kalshi (odds.functions.ts kalshi), which sends nothing after a refusal.
import type { Field } from "../odds.ts";
import type { KalshiPolitics, KEvent, KMarket, Politics, PoliticsBy } from "../odds.functions.ts";
import type { AnswerDeps, AnswerSpec } from "../stored-answer.server.ts";
import type { Sql } from "../db.ts";
import { BUILD_ID, fromOtherBuild } from "../build-id.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { whyFailed, type WhyFailed } from "../kpm182/why-failed.ts";
import { BY_NAME, eventsFrom, pathsFor, phaseOf, reviveWalk, walkToKeep, type KeptWalk } from "./names.ts";

export const BY_NAME_SWITCH = "kpm178-politics-by-name";
/** One row each, written over in place and removed when the switch goes off: the last walk's list, the page's own answer, when the record read, and the counts. */
export const WALK_KEY = "politics-walk-kept", PAGE_KEY = "politics-page-answer", RECORD_KEY = "politics-record-read", COUNT_KEY = "politics-page-counts";
const COUNT_DAYS = 9, KALSHI = "https://api.elections.kalshi.com/trade-api/v2/markets";

const parsed = (v: unknown): unknown => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const kv = async (sql: Sql, keys: readonly string[]): Promise<Map<string, unknown>> => new Map(((await sql.query(`select key, value from kv where key = any($1::text[])`, [keys])) as Array<{ key: string; value: unknown }>).map((r) => [r.key, parsed(r.value)]));
const put = (sql: Sql, key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(value)]);
const sqlOf = async (deps: AnswerDeps): Promise<Sql> => deps.sql ?? (await (await import("@/lib/db")).getSql());

const SWITCH_MS = 60_000, seen = new WeakMap<object, { at: number; p: Promise<boolean> }>();
/** The switch, read at most once a minute on each server; off when it cannot be read. */
export function byNameOn(sql: Sql, now = Date.now()): Promise<boolean> {
  const had = seen.get(sql as object);
  if (had && Math.abs(now - had.at) < SWITCH_MS) return had.p;
  const p = readSwitch(sql, BY_NAME_SWITCH).then((s) => s.on).catch(() => false);
  seen.set(sql as object, { at: now, p });
  return p;
}
/** Off takes everything kept here away. */
export async function setByName(sql: Sql, on: boolean) {
  const s = await setSwitch(sql, BY_NAME_SWITCH, on);
  seen.delete(sql as object);
  if (!on) await sql.query(`delete from kv where key = any($1::text[])`, [[WALK_KEY, PAGE_KEY, RECORD_KEY]]);
  return s;
}

/** After a whole walk, whoever made it: what a read by name needs. */
export async function keepWalk(events: readonly KEvent[], shown: readonly string[], stored: readonly string[], pages: number, deps: AnswerDeps = {}): Promise<void> {
  const sql = await sqlOf(deps), now = (deps.clock ?? Date.now)();
  if (!(await byNameOn(sql, now))) return;
  const walk = walkToKeep(events, shown, stored, pages, now);
  if (walk) await put(sql, WALK_KEY, walk);
}
/** The daily record has its politics answer for this half hour. */
export async function recordHasRead(deps: AnswerDeps = {}): Promise<void> {
  const sql = await sqlOf(deps), now = (deps.clock ?? Date.now)();
  if (await byNameOn(sql, now)) await put(sql, RECORD_KEY, { at: now });
}

type Tools = { read: (by?: PoliticsBy) => Promise<Politics>; poly: () => Promise<Field[]>; ask: (path: string) => Promise<unknown>; fields: (events: readonly KEvent[]) => Field[] };
type Did = "walks" | "byName" | "byNameFailed" | "stoodIn";
type Kept = { at: number; build?: string; data: Politics };
const keptOf = (v: unknown): Kept | null => { const k = v as Kept | null | undefined; return k && typeof k.at === "number" && k.data != null ? k : null; };

/** The page's answer: `base` itself while the switch is off. */
export async function pageSpec(base: AnswerSpec<Politics>, tools: Tools, deps: AnswerDeps = {}): Promise<AnswerSpec<Politics>> {
  const sql = await sqlOf(deps), clock = deps.clock ?? Date.now;
  if (!(await byNameOn(sql, clock()))) return base;
  let own = false;
  return {
    ...base,
    alsoIn: PAGE_KEY,
    storeIn: () => (own ? PAGE_KEY : undefined),
    compute: async () => {
      own = false;
      const now = clock();
      const got = await kv(sql, [`page:${base.name}`, PAGE_KEY, RECORD_KEY, WALK_KEY]).catch(() => new Map<string, unknown>());
      const readAt = (got.get(RECORD_KEY) as { at?: unknown } | null | undefined)?.at;
      const phase = phaseOf(now, typeof readAt === "number" ? readAt : null);
      if (phase === "runs") return done(tools.read(), "walks");

      const last = [keptOf(got.get(`page:${base.name}`)), keptOf(got.get(PAGE_KEY))].reduce((a, b) => (b && (!a || b.at > a.at) ? b : a), null);
      const age = last ? now - Date.parse(last.data.readAt ?? "") : NaN;
      let poly: Field[] | undefined;
      if (last && last.data.failed?.length === 1 && last.data.failed[0] === "Polymarket" && age >= 0 && age < BY_NAME.standInMs && !fromOtherBuild(last, deps.build ?? BUILD_ID)) {
        const again = await tools.poly().catch(() => null);
        if (!again) {
          // The answer keeps its own read time, so its prices are never shown as newer than they are.
          own = true;
          return done(Promise.resolve(last.data), "stoodIn");
        }
        poly = again;
      }
      const walk = phase === "quiet" ? reviveWalk(got.get(WALK_KEY)) : null, paths = pathsFor(walk, now);
      if (!walk || !paths) return done(tools.read({ poly }), "walks");
      own = true;
      let failed: WhyFailed | null = null;
      const data = await tools.read({ poly, walked: new Set(walk.held), kalshi: () => askByName(sql, walk, paths, tools).then((r) => { failed = r.why; return r.got; }) });
      await count(sql, now, failed ? "byNameFailed" : "byName", failed);
      return data;
    },
  };
  async function done(p: Promise<Politics>, did: Did): Promise<Politics> {
    const data = await p;
    await count(sql, clock(), did);
    return data;
  }
}

/** One request after the other; the first that fails ends the read, and what came before it stands, as with the walk's pages. */
async function askByName(sql: Sql, walk: KeptWalk, paths: readonly string[], tools: Tools): Promise<{ got: KalshiPolitics; why: WhyFailed | null }> {
  const pages = await import("@/lib/kpm173/places.server").then((m) => m.openPages()).catch(() => null);
  const got = new Map<string, KMarket>();
  let why: WhyFailed | null = null;
  for (const path of paths) {
    try {
      const { markets = [] } = (await tools.ask(path)) as { markets?: KMarket[] };
      pages?.hear([{ markets }]);
      for (const m of markets) if (m?.ticker) got.set(m.ticker, m);
    } catch (error) {
      why = whyFailed(error, await import("@/lib/bets-guard").then((g) => g.pausedFor(KALSHI)).catch(() => false));
      break;
    }
  }
  await pages?.keep();
  const events = eventsFrom(walk, got);
  // A question that closed, or a contract that did not come back: the list is out of date, so the next due read walks again.
  if (!why && events.length < walk.questions.length) await sql.query(`delete from kv where key = $1`, [WALK_KEY]).catch(() => undefined);
  return { got: { fields: tools.fields(events), partial: why != null }, why };
}

type Counts = Record<string, Partial<Record<Did, number>> & { /** kpm182: the failed ones, by why. */ failedWhy?: Partial<Record<WhyFailed, number>> }>;
/** Never throws. Two loads at the same moment may lose one count. */
async function count(sql: Sql, now: number, did: Did, why: WhyFailed | null = null): Promise<void> {
  try {
    const had = ((await kv(sql, [COUNT_KEY])).get(COUNT_KEY) ?? {}) as Counts, day = new Date(now).toISOString().slice(0, 10);
    const days = { ...had, [day]: { ...had[day], [did]: (had[day]?.[did] ?? 0) + 1, ...(why ? { failedWhy: { ...had[day]?.failedWhy, [why]: (had[day]?.failedWhy?.[why] ?? 0) + 1 } } : {}) } };
    await put(sql, COUNT_KEY, Object.fromEntries(Object.entries(days).sort(([a], [b]) => b.localeCompare(a)).slice(0, COUNT_DAYS)));
  } catch { /* a count */ }
}

/** The switch, the kept list by size, and what page loads did a day. Stored rows only: nobody is asked. */
export async function byNameStatus(sql: Sql, now = Date.now()) {
  const got = await kv(sql, [WALK_KEY, RECORD_KEY, COUNT_KEY]), walk = reviveWalk(got.get(WALK_KEY)), read = (got.get(RECORD_KEY) as { at?: number } | null | undefined)?.at;
  const sizes = (await sql.query(`select key, length(value::text)::int as letters from kv where key = any($1::text[]) order by key`, [[WALK_KEY, PAGE_KEY, RECORD_KEY, COUNT_KEY]])) as Array<{ key: string; letters: number }>;
  return {
    ok: true,
    at: new Date(now).toISOString(),
    register: "2026-12-31-kpm178-politics-prices-by-name",
    switch: await readSwitch(sql, BY_NAME_SWITCH),
    lastWalk: walk && { minutesAgo: Math.round((now - walk.at) / 60_000), pages: walk.pages, questions: walk.questions.length, contracts: walk.questions.reduce((n, q) => n + q.names.length, 0), requestsByName: pathsFor(walk, now)?.length ?? null },
    recordReadMinutesAgo: typeof read === "number" ? Math.round((now - read) / 60_000) : null,
    pageReadsByDay: (got.get(COUNT_KEY) ?? {}) as Counts,
    stored: sizes,
    note: "Counts only. walks: a page load walked Kalshi's list. byName: it read the shown questions by name. byNameFailed: a request by name was not answered; failedWhy says why, counted since kpm182 (in our own pause after a refusal nothing is sent, and each page load a minute apart counts again). stoodIn: Polymarket failed again and Kalshi's part was kept. No exchange is asked and no result is read.",
  };
}
