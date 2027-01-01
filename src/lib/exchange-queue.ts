// kpm3-a: one line at Kalshi for the whole site. exchange-pacer.ts spaces the requests of ONE server process; the site
// runs on many at once (the lists, grading, the pages people open), so several could ask in the same moment, each at its
// own full pace, and a process that had not heard of a refusal went on asking. Here every request takes its turn in one
// database row, one gap apart whoever asks, and reads in the same statement whether Kalshi has turned any process away.
//
//  - Asked only while the database is awake for this process anyway (db.ts tells it after each query), so it never wakes
//    it. Otherwise, or when the row does not answer in time, the process keeps to its own pace as before ("alone").
//  - Each refusal is written down as it happens: the time, the answer's status, the endpoint, the route that asked, and
//    how many requests the whole site had sent in the ten seconds before, by route. Endpoint shapes and route names
//    only: no market, no visitor.
//  - Nothing here asks again after a refusal, asks sooner, or by another way.
//
// Pure apart from the state of the process and the query function it is handed; exchange-queue.test.ts pins the rules.

export type Run = (text: string, params: unknown[]) => Promise<unknown[]>;

/** The hosts with one line for the whole site. Kalshi counts a caller's requests together; Polymarket queues by itself. */
export const LINE_HOSTS: ReadonlySet<string> = new Set(["api.elections.kalshi.com"]);
export const LINE_PREFIX = "exchange-line:";
export const REFUSAL_LOG_KEY = "exchange-refusal-log";
export const PAUSES_KEY = "exchange-refusals";
/** The database counts as awake this long after this process last used it. */
export const AWAKE_MS = 60_000;
/** The longest a request waits for the row to answer before it goes at its own process's pace. */
export const ANSWER_MS = 1500;
/** kpm3-a2: the longest a request made for someone's open page waits for its turn, and for the row to answer. Past it the page shows what is stored. */
export const VISITOR_WAIT_MS = 2000;
export const VISITOR_ANSWER_MS = 500;
/** How far back the row remembers who took a turn. */
export const KEPT_TURNS_MS = 15_000;
export const BEFORE_MS = 10_000;
/** Refusals kept (some weeks at the 2 to 6 a day of December 2026). */
export const LOG_MAX = 120;

type State = { run: Run | null; usedAt: number; writing: Set<Promise<unknown>>; own: Array<{ at: number; host: string; who: string }> };
const MARK = Symbol.for("pulse-desk.exchange-line");
const fresh = (): State => ({ run: null, usedAt: 0, writing: new Set(), own: [] });
const state = (): State => ((globalThis as Record<symbol, unknown>)[MARK] ??= fresh()) as State;
/** Tests only: a process that has not used the database. */
export const resetLine = (): void => void ((globalThis as Record<symbol, unknown>)[MARK] = fresh());

/** Called by db.ts after a query of the site's own: the database is awake, and this is how to ask it. */
export function noteDatabase(run: Run, now = Date.now()): void {
  const s = state();
  s.run = run;
  s.usedAt = now;
}

/** The route this process is answering, as the request meter names it (net-meter.ts callerOf). */
function route(): string {
  try {
    const f = (globalThis as Record<symbol, unknown>)[Symbol.for("pulse-desk.net-meter.caller")] as (() => string | null) | undefined;
    return (f && f()) || "unknown";
  } catch {
    return "unknown";
  }
}

/** Whether someone is waiting: the request comes from a page or a page's own call, not from a job, the tick or the collector. */
export const forVisitor = (): boolean => /^page\b/.test(route());

const NOW = "(extract(epoch from clock_timestamp()) * 1000)::float8";
/** The next free moment in a kept row: never in the past, and never more than a minute off whatever the row says. */
const NEXT = `greatest(least(coalesce((q.value->>'next')::float8, 0), ${NOW} + 60000), ${NOW})`;
/** $1 row key, $2 gap ms, $3 longest wait ms, $4 who, $5 host. No turn is taken while the host is paused or the line is too long. */
export const TURN_SQL = `with pause as (
    select (value->$5::text->>'at')::float8 as at, (value->$5::text->>'until')::float8 as until from kv
     where key = '${PAUSES_KEY}' and jsonb_typeof(value) = 'object' and jsonb_typeof(value->$5::text) = 'object'),
  turn as (
    insert into kv as q (key, value, at)
    select $1, jsonb_build_object('next', ${NOW} + $2::float8, 'turns', jsonb_build_array(jsonb_build_array(${NOW}, $4::text))), now()
     where not exists (select 1 from pause where until > ${NOW})
    on conflict (key) do update set at = now(), value = jsonb_build_object('next', ${NEXT} + $2::float8, 'turns',
      (select coalesce(jsonb_agg(t), '[]'::jsonb) from jsonb_array_elements(q.value->'turns') t where (t->>0)::float8 > ${NOW} - ${KEPT_TURNS_MS}) || jsonb_build_array(jsonb_build_array(${NEXT}, $4::text)))
     where ${NEXT} - ${NOW} <= $3::float8
    returning (value->>'next')::float8 - $2::float8 as slot)
  select (select slot from turn) as slot, ${NOW} as now, (select at from pause where until > ${NOW}) as paused_at, (select until from pause where until > ${NOW}) as paused_until`;

export type Turn = { kind: "turn"; wait: number } | { kind: "full" } | { kind: "paused"; at: number; until: number } | { kind: "alone" };

/** This request's turn in the site's one line, taken. "alone": no line to stand in, so the process keeps its own pace. */
export async function siteTurn(host: string, gapMs: number, maxWaitMs: number, shape: string, now = Date.now()): Promise<Turn> {
  const s = state();
  const h = host.toLowerCase();
  if (!LINE_HOSTS.has(h)) return { kind: "alone" };
  const who = `${route()} ${shape}`.slice(0, 100);
  const mine = () => {
    s.own = s.own.filter((o) => now - o.at < 60_000).slice(-400);
    s.own.push({ at: Date.now(), host: h, who });
  };
  if (!s.run || now - s.usedAt > AWAKE_MS) {
    mine();
    return { kind: "alone" };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), forVisitor() ? VISITOR_ANSWER_MS : ANSWER_MS)));
    const got = await Promise.race([s.run(TURN_SQL, [LINE_PREFIX + h, gapMs, Math.max(0, maxWaitMs), who, h]), late]);
    const row = got?.[0] as { slot: unknown; now: unknown; paused_at: unknown; paused_until: unknown } | undefined;
    if (!row) throw new Error("no answer");
    if (row.paused_until != null) return { kind: "paused", at: Number(row.paused_at), until: Number(row.paused_until) };
    if (row.slot == null) return { kind: "full" };
    mine();
    return { kind: "turn", wait: Math.max(0, Math.min(maxWaitMs, Number(row.slot) - Number(row.now))) };
  } catch {
    mine();
    return { kind: "alone" };
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ what a refusal looked like

/** Answers that say no: a request limit (429, 418), a ban or a block (403, 451), or a page that asks for a person. */
export const REFUSED = new Set([403, 418, 429, 451]);
export type RefusalKind = "limit" | "block";
/** Asking less can only cure a request limit. A 403, a 451 or a bot check is a no of another kind. */
export const refusalKind = (status: number | null, challenge: boolean): RefusalKind => (!challenge && (status === 429 || status === 418) ? "limit" : "block");

export type LoggedRefusal = {
  at: string;
  host: string;
  status: number | null;
  challenge: boolean;
  /** Endpoint with its ids taken out, and the route that asked. */
  path: string;
  route: string;
  retryAfterSec: number | null;
  /** The answer's own words, cut short, and the server that wrote them (its "server" header). */
  says: string;
  server: string;
  /** Requests this one process sent the host in the ten seconds before, itself included. */
  own10s: number;
  /** algo35: the same for the last minute, how long ago the first of those was, and the age of this process: was it the start of a burst, from a new server? */
  own60s?: number;
  burstSec?: number;
  upSec?: number;
  /** The same for the whole site, by who asked. Null when the line had no row to read. */
  before: Record<string, number> | null;
};

const LOG_SQL = `with q as (select value->'turns' as turns from kv where key = $2 and jsonb_typeof(value->'turns') = 'array'),
  b as (select t->>1 as who, count(*)::int as n from q, jsonb_array_elements(q.turns) t where (t->>0)::float8 between ${NOW} - $3::float8 - ${BEFORE_MS} and ${NOW} - $3::float8 group by 1),
  e as (select $1::jsonb || jsonb_build_object('before', case when exists (select 1 from q) then (select coalesce(jsonb_object_agg(who, n), '{}'::jsonb) from b) end) as entry)
  insert into kv as l (key, value, at) select '${REFUSAL_LOG_KEY}', jsonb_build_array(entry), now() from e
  on conflict (key) do update set at = now(), value = (select coalesce(jsonb_agg(x.v order by x.i), '[]'::jsonb) from (select v, i from jsonb_array_elements(case when jsonb_typeof(l.value) = 'array' then l.value else '[]'::jsonb end) with ordinality as t(v, i) order by i desc limit ${LOG_MAX - 1}) x) || excluded.value`;

/** algo35: this process's last minute at the host, in three numbers. */
const burst = (at: readonly number[], now: number) => ({ own60s: at.length, burstSec: at.length ? Math.max(0, Math.round((now - Math.min(...at)) / 1000)) : 0, upSec: Math.round(typeof process === "undefined" ? 0 : process.uptime()) });

/** Writes one refusal down at once. Never throws; without a database in use it is only counted, as before. */
export function logRefusal(r: { host: string; status: number | null; challenge: boolean; path: string; retryAfterSec: number | null; says?: Promise<string>; server?: string }, now = Date.now()): void {
  const s = state();
  const h = r.host.toLowerCase();
  const run = s.run;
  if (!run) return;
  const entry: Omit<LoggedRefusal, "before"> = {
    at: new Date(now).toISOString(), host: h, status: r.status, challenge: r.challenge, path: r.path, route: route(), retryAfterSec: r.retryAfterSec,
    says: "", server: (r.server ?? "").slice(0, 40),
    own10s: s.own.filter((o) => o.host === h && now - o.at <= BEFORE_MS).length,
    ...burst(s.own.filter((o) => o.host === h && now - o.at < 60_000).map((o) => o.at), now),
  };
  // The answer's words are waited for a second at most; the ten seconds before are counted back from the answer itself.
  const words = Promise.race([r.says ?? Promise.resolve(""), new Promise<string>((ok) => setTimeout(() => ok(""), 1000).unref?.())]).catch(() => "");
  const p: Promise<unknown> = words
    .then((t) => run(LOG_SQL, [JSON.stringify({ ...entry, says: t.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) }), LINE_PREFIX + h, Math.max(0, Date.now() - now)]))
    .catch(() => undefined)
    .finally(() => s.writing.delete(p));
  s.writing.add(p);
}

/** Tells every other process at once that the host is not to be asked until `until`: their next turn reads it. */
export function sharePause(host: string, at: number, until: number): void {
  const s = state();
  if (!s.run) return;
  const p: Promise<unknown> = s
    .run(`insert into kv (key, value, at) values ('${PAUSES_KEY}', $1::jsonb, now()) on conflict (key) do update set at = now(), value = case when jsonb_typeof(kv.value) = 'object' then kv.value || excluded.value else excluded.value end`, [JSON.stringify({ [host.toLowerCase()]: { at, until } })])
    .catch(() => undefined)
    .finally(() => s.writing.delete(p));
  s.writing.add(p);
}

/** Waits for what this process is still writing down (a step ends here, so its host does not stop it half way). */
export async function lineWritten(): Promise<void> {
  await Promise.all([...state().writing]);
}

const isRefusal = (x: unknown): x is LoggedRefusal => x != null && typeof x === "object" && Number.isFinite(Date.parse(String((x as LoggedRefusal).at))) && typeof (x as LoggedRefusal).path === "string";

export type RefusalPicture = {
  /** When the first kept refusal was written: before it, nothing is known. */
  since: string | null;
  day: number;
  week: number;
  /** The last week's, by kind: a request limit, or a block that no pace cures. */
  limits: number;
  blocks: number;
  /** Of the last week's request limits with the site's turns known: how many came with at most `quietAt` requests in ten seconds. */
  known: number;
  quiet: number;
  quietAt: number;
  last: LoggedRefusal[];
};
/** Half of what the site's own pace allows in ten seconds: a refusal at or under it did not come from asking too fast. */
export const QUIET_AT = 12;

/** The kept refusals of one host, for the health page. Pure. */
export function refusalPicture(kept: unknown, now: number, host = "api.elections.kalshi.com"): RefusalPicture {
  const all = (Array.isArray(kept) ? kept.filter(isRefusal) : []).filter((r) => r.host === host).sort((a, b) => b.at.localeCompare(a.at));
  const within = (ms: number) => all.filter((r) => now - Date.parse(r.at) < ms && Date.parse(r.at) <= now + 60_000);
  const week = within(7 * 86_400_000);
  const limits = week.filter((r) => refusalKind(r.status, r.challenge) === "limit");
  const known = limits.filter((r) => r.before != null);
  const sent = (r: LoggedRefusal) => Object.values(r.before ?? {}).reduce((s, n) => s + (Number(n) || 0), 0);
  return { since: all.at(-1)?.at ?? null, day: within(86_400_000).length, week: week.length, limits: limits.length, blocks: week.length - limits.length, known: known.length, quiet: known.filter((r) => sent(r) <= QUIET_AT).length, quietAt: QUIET_AT, last: all.slice(0, 20) };
}
