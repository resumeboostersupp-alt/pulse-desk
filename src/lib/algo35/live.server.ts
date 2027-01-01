// algo35 (register 2027-01-01-algo35-lost-half-hours): the stored side of rules.ts. Two switches, both OFF until switched on:
//   catch-up  the exchanges' run, as its very last act, reads the pages of Kalshi's list that a lost half hour left unread;
//   stand-in  the second clock starts the half-hourly run when the first has stopped (scripts/rt-clock.mjs asks here).
// One reading a half hour of how old the stored prices are is kept without a switch: it asks nobody and changes nothing.
// Kalshi is asked only through bets.server.ts, in the site's one line and at its pace. No pause is cut short.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import { claimJob, finishJob } from "../jobs/job-runs.ts";
import { windowSlot } from "../jobs/lanes.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import { HALF_HOUR, readNote } from "../kpm174/half-hours.ts";
import { countHalfHours } from "../kpm174/late.server.ts";
import { CATCH, days, mayRead, owed, share, type Made, type Reading } from "./rules.ts";

export const CATCH_SWITCH = "algo35-catch-up-switch", STANDBY_SWITCH = "algo35-standby-switch", LIMIT_KEY = "algo35-requests-before";
export const AGE_JOB = "kalshi-price-age", CATCH_JOB = "kalshi-catch-up";
const HOST = "api.elections.kalshi.com", DAY = 48 * HALF_HOUR, iso = (t: number) => new Date(t).toISOString();
type Row = Record<string, unknown>;
const parsed = (v: unknown): unknown => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const sent = async (sql: Sql, from: number, to: number): Promise<number> => Number(((await sql.query(`select coalesce(sum(requests), 0)::int as n from api_tally_callers where host = $1 and hour >= $2::timestamptz and hour < $3::timestamptz`, [HOST, iso(from), iso(to)])) as Row[])[0]?.n ?? 0);
const limitKept = async (sql: Sql): Promise<number | null> => {
  const v = parsed(((await sql.query(`select value from kv where key = $1`, [LIMIT_KEY])) as Row[])[0]?.value) as { perDay?: unknown } | null | undefined;
  return typeof v?.perDay === "number" && v.perDay > 0 ? v.perDay : null;
};

/** The average of the seven whole UTC days before `now`, kept the first time the catch-up goes on and never raised after. */
export async function setLost(sql: Sql, what: string | null, on: boolean, now = Date.now()) {
  if (what !== "catch-up" && what !== "stand-in") return { ok: false, note: "what must be catch-up (read the pages a lost half hour left) or stand-in (the second clock starts a run the first did not)" };
  if (what === "catch-up" && on && (await limitKept(sql)) == null) {
    const today = Math.floor(now / DAY) * DAY, perDay = Math.floor((await sent(sql, today - 7 * DAY, today)) / 7);
    if (perDay <= 0) return { ok: false, note: "no count of the last seven days is stored: the limit cannot be set, so the switch stays off" };
    await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [LIMIT_KEY, JSON.stringify({ perDay, from: iso(today - 7 * DAY), to: iso(today) })]);
  }
  return { ok: true, what, ...(await setSwitch(sql, what === "catch-up" ? CATCH_SWITCH : STANDBY_SWITCH, on, now)), requestsADayAtMost: await limitKept(sql) };
}
export const standbyOn = async (sql: Sql): Promise<boolean> => (await readSwitch(sql, STANDBY_SWITCH)).on;

/** One reading a half hour, after the run's own read: the age within which half, and nine in ten, of the traded Kalshi questions were read. */
export async function keepAge(sql: Sql, refreshed: string, now = Date.now()): Promise<void> {
  if (!readNote(refreshed)) return;
  const slot = windowSlot(now), holder = `age@${now}`;
  if (!(await claimJob(sql, { job: AGE_JOB, slot, lane: "bets", holder, leaseMs: 1000 }))) return;
  const [r] = (await sql.query(`select count(*)::int as n, percentile_cont(0.5) within group (order by extract(epoch from $1::timestamptz - seen_at) / 60) as half, percentile_cont(0.9) within group (order by extract(epoch from $1::timestamptz - seen_at) / 60) as nine from bets where venue = 'kalshi' and volume_day > 0`, [iso(now)])) as Row[];
  if (!Number(r?.n)) return;
  const half = Math.max(0, Math.round(Number(r.half))), nine = Math.max(0, Math.round(Number(r.nine)));
  await finishJob(sql, { job: AGE_JOB, slot, holder, status: "ok", ms: 0, note: `half of the traded Kalshi questions read within ${half} min, nine in ten within ${nine}`, rows: Number(r.n), detail: { half, nine } });
}

const madeSince = async (sql: Sql, from: number): Promise<Array<{ slot: string; pages: number; made: Made }>> =>
  ((await sql.query(`select slot, rows, detail from job_runs where job = $1 and slot >= $2::timestamptz order by slot`, [CATCH_JOB, iso(from)])) as Row[]).map((r) => ({ slot: new Date(r.slot as string).toISOString(), pages: Number(r.rows) || 0, made: ((parsed(r.detail) as { made?: Made } | null)?.made ?? {}) as Made }));

type More = (sql: Sql, most: number, deadline: number) => Promise<{ pages: number; prices: number; refused: boolean }>;
/** The run's last act. `refreshed`: what its own read said. Returns words for the run's note, "" when there was nothing to do. */
export async function catchUp(sql: Sql, refreshed: string, leftMs: number, opts: { now?: number; more?: More; after?: () => Promise<unknown> } = {}): Promise<string> {
  if (!(await readSwitch(sql, CATCH_SWITCH)).on) return "";
  const now = opts.now ?? Date.now(), slot = windowSlot(now), at = Date.parse(slot), from = at - CATCH.back * HALF_HOUR;
  const { loadRefusals } = await import("@/lib/bets.server"), { pausesNow } = await import("@/lib/bets-guard");
  await loadRefusals(sql);
  const made: Record<string, number> = {};
  for (const r of await madeSince(sql, from)) for (const [s, n] of Object.entries(r.made)) made[s] = (made[s] ?? 0) + Number(n);
  const list = owed(await countHalfHours(sql, 1, now), made, at);
  const may = mayRead({ on: true, read: readNote(refreshed), owed: list, until: pausesNow()[HOST]?.until ?? null, now, leftMs, sentDay: await sent(sql, now - DAY, now + HALF_HOUR), limitDay: await limitKept(sql) });
  if (!may.pages) return list.length ? `catch-up: none (${may.why})` : "";
  const holder = `catch-up@${now}-${Math.floor(Math.random() * 1e6)}`;
  if (!(await claimJob(sql, { job: CATCH_JOB, slot, lane: "bets", holder, leaseMs: 120_000 }))) return "catch-up: already done in this half hour";
  const t0 = Date.now(), got = await (opts.more ?? (await import("@/lib/bets.server")).readMoreKalshi)(sql, may.pages, t0 + CATCH.askMs);
  const note = `catch-up: ${got.pages} more pages of Kalshi's list, ${got.prices} prices${got.refused ? ", until Kalshi asked us to wait" : ""}`;
  await finishJob(sql, { job: CATCH_JOB, slot, holder, status: "ok", ms: Date.now() - t0, note, rows: got.pages, hosts: { [HOST]: { requests: got.pages + (got.refused ? 1 : 0), refusals: got.refused ? 1 : 0 } }, detail: { made: share(list, got.pages) } });
  // The lists read the grouping and the counts: worked out again for the rows just stored, as after the run's own read.
  if (got.prices) await (opts.after ?? (async () => { await (await import("@/lib/bets.server")).refreshBetFields(sql); await (await import("@/lib/bets-health.server")).storeListSummary(sql); }))().catch(() => undefined);
  return note;
}

/** Counts only: the switches, the limit, 16 days of lost half hours, ages and catch-up pages. */
export async function lostStatus(sql: Sql, now = Date.now()) {
  const from = now - 16 * DAY, [catching, standIn, list, ages, caught, perDay, sentDay] = await Promise.all([
    readSwitch(sql, CATCH_SWITCH), readSwitch(sql, STANDBY_SWITCH), countHalfHours(sql, 14, now),
    sql.query(`select slot, detail from job_runs where job = $1 and slot >= $2::timestamptz and detail is not null order by slot`, [AGE_JOB, iso(from)]) as Promise<unknown>,
    madeSince(sql, from), limitKept(sql), sent(sql, now - DAY, now + HALF_HOUR),
  ]);
  const readings = (ages as Row[]).map((r) => ({ slot: new Date(r.slot as string).toISOString(), ...(parsed(r.detail) as { half: number; nine: number }) })) as Reading[];
  return {
    ok: true, at: iso(now), switches: { catchUp: catching, standIn }, requests: { last24h: sentDay, atMostADay: perDay },
    days: days(list, readings, caught, now).reverse(), lastCatchUps: caught.slice(-12).reverse().map((c) => ({ slot: c.slot, pages: c.pages, for: c.made })),
    note: "Counts only, from stored rows; nobody is asked. half: the middle of the day's readings of the age in minutes within which half of the traded Kalshi questions had been read. A half hour without a reading counts as the one before it plus 30 minutes.",
  };
}
