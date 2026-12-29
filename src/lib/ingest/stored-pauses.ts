// weak47-b: one refusal stops every reader. host_state (migration 0048) has kept a pause for every host that refused a
// lane step since 2026-12, but nothing obeyed it: on 2026-12-29 api.weather.gov was asked 48 more times in an hour while
// it was paused. This is the copy of those pauses each server process carries, and the rule the one gate
// (net-meter.ts meteredFetch) asks before every request, whoever makes it: a lane, a warm feed, a page, a collect
// route or the source check.
//
//  - While a host's pause runs, nothing is sent to it. The caller gets a timeout-shaped error that says so
//    (HOST_PAUSED), never a made-up 403: several readers write a 403 down as a hold only a person can clear.
//  - After the pause ends, ONE request goes out. The process that wins the claim in kv sends it; the others wait up to
//    TRIAL_MS. A good answer clears the pause for all; a refusal starts it again. A process that cannot reach a
//    database that is awake waits TRIAL_MS and then sends one of its own.
//  - The copy is read at most once a minute, and only straight after a query the site was making anyway (db.ts), so it
//    never wakes the database. Refusals and clears this process saw are written at the same moment.
//  - THE RULES, in one place (waitFor, holdsEveryone, secondRefusal below):
//      a rate limit (429, 418): every reader waits, for the host's own Retry-After, else an hour, doubling to a day while
//        it keeps answering so (weak48). No reader keeps a day of its own on top of it (gateHolds). One whose text is a
//        bot check (BOT_WORDS) counts as a bot check;
//      a 403 from a public data host that normally answers (SHORT_WAIT_HOSTS; owner 2026-12-29: "i want nothing paused we
//        need all data"): every reader waits an hour, one asks again, and each further refusal doubles the wait, up to a
//        day. Never longer, never held for good; health names a host that keeps refusing. Same client, same address,
//        fewer requests than before: nothing here gets around a refusal;
//      a 403 from any other host: the reader it refused keeps its own memory, as before; no other reader is stopped,
//        but the source check does not ask for a day;
//      a bot check or a 451: every reader stops for a day, one asks again; a second within SECOND_MS holds the host until
//        the integrator lifts it.
//      any refusal at all (403, 429, 451, a bot check) from a listed host whose readers the owner kept (keptHost: Cboe
//        and OCC, 2026-12-29): every reader stops until the integrator lifts it.
//    The permanently refused list (refused-hosts.ts) is a separate gate and is not touched by any of this.
//  - A host that refused every ask for a week is on the list the integrator reads (kv LIST_KEY) and is not asked at all
//    until it is taken off (/api/collect?only=host-pauses). The short-wait hosts are never put on it.
//
// Pure apart from the process-wide state and the query function it is handed; stored-pauses.test.ts pins the rules.
import { exchangeOfHost } from "../exchange-pacer.ts";
import { keptHost } from "./refused-hosts.ts";

/** The one switch: false, and the stored pauses are only written down, as before weak47. */
export const STORED_PAUSES_ON = true;
export const SYNC_MS = 60_000;
/** How long the others wait for the one ask, and how soon another may follow one that got no answer. */
export const TRIAL_MS = 30 * 60_000;
/** An ended pause nobody has tested is dropped after this long: the host is asked as any other. */
export const STALE_MS = 48 * 3600_000;
export const LIST_KEY = "hosts-refused-week";
const TRIAL_PREFIX = "host-trial:";

/** Hosts whose 403 means "no such file", not a refusal (FINRA's file host says 403 for a day with no file yet). */
export const FILE_403_HOSTS: ReadonlySet<string> = new Set(["cdn.finra.org"]);

/**
 * Whether an answer is a refusal this pause obeys. The exchanges' rate limits (429, 418) are left to exchange-pacer.ts,
 * which keeps its own stored pause for as long as the exchange itself asks; their 403s and challenges count here.
 */
export function pausesHost(host: string, status: number | null, challenge: boolean): boolean {
  if (challenge) return true;
  if (status === 403 && FILE_403_HOSTS.has(host)) return false;
  if ((status === 429 || status === 418) && exchangeOfHost(host) != null) return false;
  return status === 403 || status === 451 || status === 429 || status === 418;
}
const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Public data hosts that normally answer and refused together for ten seconds on 2026-12-29. Exact hosts only. */
export const SHORT_WAIT_HOSTS: ReadonlySet<string> = new Set(["api.weather.gov", "api.stlouisfed.org", "www.atlantafed.org", "www.clevelandfed.org", "markets.newyorkfed.org"]);
export const shortWait = (host: string): boolean => SHORT_WAIT_HOSTS.has(host.toLowerCase());
/** The wait after the nth refusal in a row: an hour, two, four ... a day at most. */
export const waitFor = (n: number): number => Math.min(DAY, HOUR * 2 ** Math.min(10, Math.max(0, n - 1)));
const shortBan = (host: string, status: number | null, challenge: boolean): boolean => !challenge && status === 403 && shortWait(host);
/** Whether this refusal stops every reader, or only the one it was given to (and the source check). */
export const holdsEveryone = (host: string, status: number | null, challenge: boolean): boolean => challenge || status === 451 || keptHost(host) != null || rateLimit(status, challenge) || shortBan(host, status, challenge);
const gateKeeps = (host: string, status: number | null | undefined): boolean =>
  STORED_PAUSES_ON && ((shortWait(host) && (status == null || status === 403 || status === 429)) || ((status === 429 || status === 418) && exchangeOfHost(host) == null));
/**
 * weak48: a plain rate limit, told by status and words: the gate waits it out for every reader, so a feed list does not
 * write the host down as refusing (one more try a week later). `gated` false (a reader handed its own fetch): the gate saw nothing.
 */
export const onlySlowDown = (host: string, status: number | null, text: string | null | undefined, gated = true): boolean => gated && gateHolds(host, status) && (status === 429 || status === 418) && !BOT_WORDS.test(text ?? "");
/** Words of a page that asks whether a person is there. Google's comes with a 429 or a redirect. */
export const BOT_WORDS = /unusual traffic|automated (?:queries|requests)|not a robot|captcha|google\.com\/sorry|cf-chl-|challenge-platform|just a moment/i;
/** A reader was just refused: true when the gate is already holding the host for all, so it keeps no day of its own. */
export const gateHolds = (host: string, status: number | null | undefined): boolean => gateKeeps(host, status) && storedHold(host) != null;
/**
 * Whether a day-long pause a reader wrote down for these hosts is let go: they are short-wait hosts or it was a rate
 * limit, and it was made before this rule. One made since (`own`: a bot-check page the gate could not see) runs its day.
 */
export const oldPauseLapsed = (hosts: readonly string[], rec: { status?: unknown; own?: unknown } | null | undefined): boolean =>
  hosts.length > 0 && rec != null && rec.own !== true && hosts.every((h) => gateKeeps(h, typeof rec.status === "number" ? rec.status : null));
const rateLimit = (status: number | null, challenge: boolean) => !challenge && (status === 429 || status === 418);
/** A day for a ban or a challenge; for a rate limit the host's own Retry-After, else an hour (job-runs.ts pauseMsFor). */
export const storedPauseMs = (status: number | null, challenge: boolean, retryAfter: number | null = null): number => (rateLimit(status, challenge) ? (retryAfter != null ? Math.max(1000, retryAfter) : HOUR) : DAY);

export const SECOND_MS = 7 * DAY;
/**
 * Whether a ban at `at` is the second within a week: the first one's day has run out (a burst of refusals, or one by a
 * process that had not heard yet, is still the first) and it was less than SECOND_MS ago.
 */
export const secondRefusal = (first: number | null | undefined, at: number): boolean => first != null && at - first >= DAY && at - first < SECOND_MS;

/** What a refusal looked like: how many asks this process sent the host in the minute before, by whom, and its words. */
export type RefusalNote = { at: string; status: number | null; says: string; retryAfterSec: number | null; asksInMinute: number; by: Record<string, number> };

export type StoredPause = { host: string; until: number; status: number | null; challenge: boolean; /** Another process holds the one ask, or this one's got no answer: wait until then. */ waitUntil?: number; /** This process's one ask is out since. */ asking?: number };
export type Run = (text: string, params: unknown[]) => Promise<unknown[]>;
export type Wait = { n: number; at: number };
type State = { pauses: Map<string, StoredPause>; listed: Map<string, string>; /** The first ban of the last week, by host. */ bans: Map<string, number>; notes: Map<string, RefusalNote>; asks: Map<string, Array<{ at: number; by: string }>>; newBans: Map<string, number>; /** Refusals in a row the gate doubles its wait for, and the last one's time. */ waits: Map<string, Wait>; newWaits: Map<string, Wait | null>; /** A 403 by any other host: until when the source check leaves it. */ noted: Map<string, StoredPause>; newListed: Map<string, string>; refused: Map<string, StoredPause>; cleared: Set<string>; syncedAt: number; startedAt: number; syncing: Promise<void> | null; run: Run | null };

const MARK = Symbol.for("pulse-desk.stored-pauses");
const fresh = (): State => ({ pauses: new Map(), listed: new Map(), bans: new Map(), notes: new Map(), asks: new Map(), newBans: new Map(), waits: new Map(), newWaits: new Map(), noted: new Map(), newListed: new Map(), refused: new Map(), cleared: new Set(), syncedAt: 0, startedAt: 0, syncing: null, run: null });
const state = (): State => ((globalThis as Record<symbol, unknown>)[MARK] ??= fresh()) as State;
/** Tests only: a process with no copy. */
export const resetStoredPauses = (): void => void ((globalThis as Record<symbol, unknown>)[MARK] = fresh());

const stamp = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** The words of the gate's error; collector-budget.ts reads them as a pause, not a failure. */
export const HOST_PAUSED = /\b([a-z0-9-]+(?:\.[a-z0-9-]+)+) is paused after a refusal \(([^)]*)\) and was not asked\b/i;
export const isHostPaused = (e: unknown): boolean => HOST_PAUSED.test(e instanceof Error ? e.message : String(e ?? ""));
export const hostPausedError = (host: string, why: string): Error => new DOMException(`${host} is paused after a refusal (${why}) and was not asked`, "TimeoutError") as unknown as Error;

/** Why a host is not asked just now, or null. No request, no query, no claim: for pages and checks. */
export function storedHold(host: string, now: number = Date.now(), on: boolean = STORED_PAUSES_ON): string | null {
  if (!on) return null;
  const s = state();
  const h = host.toLowerCase();
  const why = s.listed.get(h);
  if (why) return `${why}; not asked until the integrator lifts it`;
  const p = s.pauses.get(h);
  if (!p) return null;
  if (now < p.until) return `answer ${p.challenge ? "a bot check" : (p.status ?? "a refusal")}; until ${stamp(p.until)}`;
  return null;
}

/** The source check's question: as storedHold, and a host that gave any reader a 403 in the last day is left alone too. */
export function checkHold(host: string, now: number = Date.now()): string | null {
  const held = storedHold(host, now);
  if (held || !STORED_PAUSES_ON) return held;
  const p = state().noted.get(host.toLowerCase());
  return p && now < p.until ? `answer ${p.status ?? "a refusal"}; until ${stamp(p.until)}` : null;
}

/** The gate's question. null: send it. A text: do not, and why. Claims the one ask when a pause has just ended. */
export async function askStoredPause(host: string, clock: () => number = Date.now, on: boolean = STORED_PAUSES_ON): Promise<string | null> {
  if (!on) return null;
  const s = state();
  const h = host.toLowerCase();
  // The first copy is on its way: wait for it a moment, so a cold process does not slip a request past a pause.
  if (!s.syncedAt && s.syncing) await Promise.race([s.syncing, new Promise((r) => setTimeout(r, 1500))]);
  const held = storedHold(h, clock());
  if (held) return held;
  const p = s.pauses.get(h);
  if (!p) return null;
  const now = clock();
  const waiting = "its pause has ended and one request is testing it";
  if (now - p.until > STALE_MS) {
    s.pauses.delete(h);
    return null;
  }
  if (p.asking != null && now - p.asking < TRIAL_MS) return waiting;
  if (p.waitUntil != null && now < p.waitUntil) return waiting;
  // Taken before any wait, so two requests of this process never both go.
  p.asking = now;
  if (now - p.until >= TRIAL_MS) return null;
  // The database is awake only if this process used it a moment ago.
  const got = s.run && now - s.syncedAt < SYNC_MS ? await claimTrial(s.run, h, p.until) : null;
  if (got === true) return null;
  p.asking = undefined;
  p.waitUntil = p.until + TRIAL_MS;
  return waiting;
}

/** One claim per pause: won when no claim was made since this pause ended, or the last one is half an hour old. */
async function claimTrial(run: Run, host: string, ended: number): Promise<boolean | null> {
  try {
    const rows = await run(`insert into kv (key, value, at) values ($1, 'true'::jsonb, now()) on conflict (key) do update set at = excluded.at where kv.at < $2::timestamptz or kv.at < now() - interval '30 minutes' returning key`, [TRIAL_PREFIX + host, new Date(ended).toISOString()]);
    return rows.length > 0;
  } catch {
    return null;
  }
}

/** Whether askStoredPause has anything to look at for this host (so the common case stays a plain call). */
export const mayBePaused = (host: string): boolean => {
  if (!STORED_PAUSES_ON) return false;
  const s = state();
  const h = host.toLowerCase();
  return s.listed.has(h) || s.pauses.has(h) || (!s.syncedAt && s.syncing != null);
};

/** What a request that was sent came back with. */
export function noteAnswer(host: string, status: number | null, challenge: boolean, now: number = Date.now(), retryAfter: number | null = null): void {
  const s = state();
  const h = host.toLowerCase();
  if (pausesHost(h, status, challenge)) {
    const row: StoredPause = { host: h, until: now + storedPauseMs(status, challenge, retryAfter), status, challenge };
    if (!holdsEveryone(h, status, challenge)) {
      s.noted.set(h, row);
      s.refused.set(h, row);
      return;
    }
    const had = s.pauses.get(h);
    if (keptHost(h)) {
      const why = `it refused (${challenge ? "a bot check" : status}) on ${stamp(now)}, and its readers were kept only while it answers`;
      s.listed.set(h, why);
      s.newListed.set(h, why);
    } else if (shortBan(h, status, challenge) || (rateLimit(status, challenge) && retryAfter == null)) {
      const w = s.waits.get(h);
      // More refusals inside the running wait (a burst, or a process that had not heard yet) are the same refusal.
      const next = w && now < w.at + waitFor(w.n) ? w : { n: (w?.n ?? 0) + 1, at: now };
      s.waits.set(h, next);
      s.newWaits.set(h, next);
      row.until = next.at + waitFor(next.n);
    } else if (!rateLimit(status, challenge)) {
      const first = s.bans.get(h) ?? null;
      if (secondRefusal(first, now)) {
        const why = `it refused again within a week (first on ${stamp(first!)}, then ${stamp(now)})`;
        s.listed.set(h, why);
        s.newListed.set(h, why);
      } else if (first == null || now - first >= SECOND_MS) {
        s.bans.set(h, now);
        s.newBans.set(h, now);
      }
    }
    if (had && had.until > row.until) row.until = had.until;
    s.pauses.set(h, row);
    s.refused.set(h, row);
    s.cleared.delete(h);
    return;
  }
  const p = s.pauses.get(h);
  const good = status != null && status < 500;
  const w = s.waits.get(h);
  // An answer after the wait ends the run of refusals: the next one starts again at an hour.
  if (good && w && now >= w.at + waitFor(w.n)) {
    s.waits.delete(h);
    s.newWaits.set(h, null);
  }
  if (!p || now < p.until) return;
  if (good) {
    s.pauses.delete(h);
    s.cleared.add(h);
  } else {
    // No answer is neither: one more ask after a while.
    p.asking = undefined;
    p.waitUntil = now + TRIAL_MS;
  }
}

/** One request leaving for a host: kept a minute, so a refusal can say how many went out and who sent them. */
export function noteAsk(host: string, by: string, now: number = Date.now()): void {
  const s = state();
  const h = host.toLowerCase();
  const kept = (s.asks.get(h) ?? []).filter((a) => now - a.at < 60_000);
  kept.push({ at: now, by });
  s.asks.set(h, kept.slice(-600));
}
/** Keeps what a refusal looked like for the integrator's view. `says` is cut short and stripped of markup. */
export function noteRefusalWords(host: string, status: number | null, says: string, retryAfter: number | null, now: number = Date.now()): void {
  const s = state();
  const h = host.toLowerCase();
  const by: Record<string, number> = {};
  const asks = (s.asks.get(h) ?? []).filter((a) => now - a.at < 60_000);
  for (const a of asks) by[a.by] = (by[a.by] ?? 0) + 1;
  s.notes.set(h, { at: new Date(now).toISOString(), status, says: says.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160), retryAfterSec: retryAfter == null ? null : Math.round(retryAfter / 1000), asksInMinute: asks.length, by });
}
/** When this process holds a pause for the host, its end (job-runs.ts noteRefusals keeps the same end). */
export const storedUntil = (host: string): number | null => state().pauses.get(host.toLowerCase())?.until ?? null;

/** Merges entries into the list's parts (hosts held, first bans, refusal notes, releases) without touching the others. */
export const MERGE_LIST_SQL = `insert into kv (key, value, at) values ('${LIST_KEY}', $1::jsonb, now()) on conflict (key) do update set at = excluded.at, value = kv.value || jsonb_build_object(
  'hosts', coalesce(kv.value->'hosts', '{}'::jsonb) || coalesce(excluded.value->'hosts', '{}'::jsonb), 'bans', coalesce(kv.value->'bans', '{}'::jsonb) || coalesce(excluded.value->'bans', '{}'::jsonb),
  'notes', coalesce(kv.value->'notes', '{}'::jsonb) || coalesce(excluded.value->'notes', '{}'::jsonb), 'released', coalesce(kv.value->'released', '{}'::jsonb) || coalesce(excluded.value->'released', '{}'::jsonb),
  'waits', coalesce(kv.value->'waits', '{}'::jsonb) || coalesce(excluded.value->'waits', '{}'::jsonb))`;

/** Called by db.ts after a query of the site's own. Never awaited there and never throws. */
export function syncStoredPauses(run: Run, now: number = Date.now()): Promise<void> | null {
  if (!STORED_PAUSES_ON) return null;
  const s = state();
  s.run = run;
  if (s.syncing || (s.startedAt && now - s.startedAt < SYNC_MS)) return s.syncing;
  s.startedAt = now;
  s.syncing = readWrite(run, s, now)
    .catch(() => undefined)
    .finally(() => {
      s.syncing = null;
    });
  return s.syncing;
}

async function readWrite(run: Run, s: State, now: number): Promise<void> {
  const refused = [...s.refused.values()];
  const cleared = [...s.cleared];
  // The lanes add each step's refusal counts themselves (job-runs.ts noteRefusals), so none is added here.
  for (const r of refused) {
    await run(
      `insert into host_state (host, paused_until, last_status, last_challenge, last_refusal_at, refusals_day, day, updated_at)
       values ($1, $2::timestamptz, $3, $4, now(), 0, (now() at time zone 'UTC')::date, now())
       on conflict (host) do update set paused_until = case when $5::boolean then excluded.paused_until else greatest(coalesce(host_state.paused_until, excluded.paused_until), excluded.paused_until) end,
         last_status = excluded.last_status, last_challenge = excluded.last_challenge, last_refusal_at = excluded.last_refusal_at, updated_at = excluded.updated_at`,
      [r.host, new Date(r.until).toISOString(), r.status, r.challenge, shortBan(r.host, r.status, r.challenge)],
    );
    if (s.refused.get(r.host) === r) s.refused.delete(r.host);
  }
  if (cleared.length) {
    // A short-wait host's row may still hold the day stored for it before this rule: its answer clears that too.
    await run(`update host_state set paused_until = null, updated_at = now() where host = any($1::text[]) and (paused_until <= now() or (host = any($2::text[]) and last_refusal_at < now() - interval '59 minutes'))`, [cleared, [...SHORT_WAIT_HOSTS]]);
    for (const h of cleared) s.cleared.delete(h);
  }
  if (s.newListed.size || s.newBans.size || s.notes.size || s.newWaits.size) {
    const listedAt = new Date(now).toISOString();
    const [hosts, bans, notes, waits] = [new Map(s.newListed), new Map(s.newBans), new Map(s.notes), new Map(s.newWaits)];
    await run(MERGE_LIST_SQL, [JSON.stringify({ hosts: Object.fromEntries([...hosts].map(([h, why]) => [h, { why, listedAt }])), bans: Object.fromEntries([...bans].map(([h, t]) => [h, new Date(t).toISOString()])), notes: Object.fromEntries(notes), waits: Object.fromEntries(waits) })]);
    for (const h of hosts.keys()) s.newListed.delete(h);
    for (const [h, t] of bans) if (s.newBans.get(h) === t) s.newBans.delete(h);
    for (const [h, w] of waits) if (s.newWaits.get(h) === w) s.newWaits.delete(h);
    for (const [h, n] of notes) if (s.notes.get(h) === n) s.notes.delete(h);
  }
  const rows = (await run(
    `select host, extract(epoch from paused_until)::float8 * 1000 as until, last_status as status, coalesce(last_challenge, false) as challenge, extract(epoch from last_refusal_at)::float8 * 1000 as refused from host_state where paused_until > now() - interval '48 hours'`,
    [],
  )) as Array<{ host: string; until: number | string; status: number | null; challenge: boolean; refused?: number | string | null }>;
  const [kept] = (await run(`select value->'hosts' as hosts, value->'bans' as bans, value->'waits' as waits from kv where key = '${LIST_KEY}'`, [])) as Array<{ hosts: Record<string, { why?: string }> | null; bans: Record<string, string> | null; waits?: Record<string, Wait | null> | null }>;
  const next = new Map<string, StoredPause>();
  const listed = new Map(Object.entries(kept?.hosts ?? {}).map(([h, v]) => [h, v?.why ?? "on the integrator's list"]));
  const bans = new Map(Object.entries(kept?.bans ?? {}).map(([h, t]) => [h, Date.parse(t)]));
  const waits = new Map(Object.entries(kept?.waits ?? {}).filter((e): e is [string, Wait] => e[1] != null && Number.isFinite(e[1].at) && e[1].n > 0));
  const noted = new Map<string, StoredPause>();
  for (const r of rows) {
    const status = r.status == null ? null : Number(r.status);
    if (status != null && !pausesHost(r.host, status, r.challenge === true)) continue;
    const row: StoredPause = { host: r.host, until: Number(r.until), status, challenge: r.challenge === true };
    if (!holdsEveryone(r.host, status, row.challenge)) {
      noted.set(r.host, row);
      continue;
    }
    if (shortBan(r.host, status, row.challenge)) {
      // The day a pause was stored for before this rule counts as its first hour.
      const w = waits.get(r.host);
      row.until = w ? w.at + waitFor(w.n) : Math.min(row.until, Number(r.refused ?? row.until - DAY) + HOUR);
    }
    const had = s.pauses.get(r.host);
    // Keep this process's own ask or wait while the stored pause is the same one (a pause is stored to the millisecond).
    if (had && Math.abs(had.until - row.until) < 1000) Object.assign(row, { waitUntil: had.waitUntil, asking: had.asking });
    next.set(r.host, row);
  }
  // A refusal or a clear seen while the read was out stands.
  for (const r of s.refused.values()) (holdsEveryone(r.host, r.status, r.challenge) ? next : noted).set(r.host, r);
  for (const h of s.cleared) next.delete(h);
  for (const [h, w] of s.newWaits) {
    if (w) waits.set(h, w);
    else waits.delete(h);
  }
  s.pauses = next;
  s.waits = waits;
  s.noted = noted;
  for (const [h, why] of s.newListed) listed.set(h, why);
  for (const [h, t] of s.newBans) bans.set(h, t);
  s.listed = listed;
  s.bans = bans;
  s.syncedAt = now;
}
