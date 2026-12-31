// kpm174 (register 2026-12-31-kpm174-half-hours-without-kalshi): the stored side of half-hours.ts. Two switches, both OFF until switched on:
//   start   no run of the exchanges' lane began in this half hour (GitHub gave the Watch no machine in time): the clock's own job,
//           which already has one, asks for that lane once, in minute 12. The lane's claim lets it run once a half hour, whoever asks.
//   pause   the lane met Kalshi's pause after a request limit: once that pause is over, and only if it ends before this run must,
//           two requests by name at the most. They stand for the two of the regular gap check, which did not go out.
// Kalshi is asked only through bets-guard's getJson: the site's one line, its pace, its pauses and its counts. A pause is never cut short.
//
// IMPORTS: relative ".ts" paths and "@/" for what is loaded late, as the other steps.
import type { Sql } from "../db.ts";
import { REFUSAL_LOG_KEY, refusalKind, type LoggedRefusal } from "../exchange-queue.ts";
import { claimJob, finishJob } from "../jobs/job-runs.ts";
import { LANE_MS, windowSlot } from "../jobs/lanes.ts";
import type { Switch } from "../kpm156/reading.server.ts";
import { HALF, halfHours, halfHourSays, HALF_HOUR, lateNames, latePlan, readNote, tally, type HalfHour, type LaneRow, type LateRow, type RunRow } from "./half-hours.ts";

export const START_SWITCH = "kpm174-late-start-switch", PAUSE_SWITCH = "kpm174-after-pause-switch", LATE_JOB = "kalshi-late-read", LIST_JOB = "kalshi-list-note";
/** How often the late read looks whether the exchanges' step is done. */
const LOOK_MS = 15_000;
const HOST = "api.elections.kalshi.com", KALSHI = `https://${HOST}/trade-api/v2`;
type Row = Record<string, unknown>;
const iso = (t: number) => new Date(t).toISOString();
const ms = (x: unknown): number => (x == null ? NaN : new Date(x as string).getTime());
const parsed = (v: unknown): unknown => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const switches = async (sql: Sql): Promise<{ start: Switch; pause: Switch }> => {
  const { readSwitch } = await import("../kpm156/reading.server.ts"), [start, pause] = await Promise.all([readSwitch(sql, START_SWITCH), readSwitch(sql, PAUSE_SWITCH)]);
  return { start, pause };
};
export async function setLate(sql: Sql, what: string | null, on: boolean) {
  if (what !== "start" && what !== "pause") return { ok: false, note: "what must be start (run the exchanges' lane late when none began) or pause (read by name once Kalshi's pause is over)" };
  const { setSwitch } = await import("../kpm156/reading.server.ts");
  return { ok: true, what, ...(await setSwitch(sql, what === "start" ? START_SWITCH : PAUSE_SWITCH, on)) };
}
/** Kalshi's kept refusals, the newest first. */
const keptRefusals = async (sql: Sql): Promise<LoggedRefusal[]> => {
  const [r] = (await sql.query(`select value from kv where key = $1`, [REFUSAL_LOG_KEY])) as Row[], v = parsed(r?.value);
  return (Array.isArray(v) ? (v as LoggedRefusal[]) : []).filter((x) => x?.host === HOST && Number.isFinite(Date.parse(x.at))).sort((a, b) => b.at.localeCompare(a.at));
};

/**
 * What the exchanges' step read, kept as soon as its list and its regular check are done (ledger.server.ts runBets). The step writes its
 * own note only at its end, and the lane often leaves it at its deadline before that: then nothing stored said what had been read.
 */
export async function keepListNote(sql: Sql, refreshed: string, watched: string, now = Date.now()): Promise<void> {
  const note = `${refreshed} · ${watched}`;
  if (!readNote(note)) return;
  const slot = windowSlot(now), holder = `list@${now}`;
  if (await claimJob(sql, { job: LIST_JOB, slot, lane: "bets", holder, leaseMs: 1000 })) await finishJob(sql, { job: LIST_JOB, slot, holder, status: "ok", ms: 0, note });
}

export type LateReport = { ok: boolean; ran: boolean; what: "lane" | "names" | null; note: string; asked: number; prices: number; requests: number };
type Opts = { now?: number; /** Tests only. */ wait?: (ms: number) => Promise<void>; lane?: () => Promise<{ ran: boolean; ok: boolean | null; note?: string }> };

/** The one late call of a half hour (the clock, minute 12). Its caller has checked the lanes' window; it is checked again here. */
export async function runLate(sql: Sql, opts: Opts = {}): Promise<LateReport> {
  const now = opts.now ?? Date.now(), slot = windowSlot(now), none: LateReport = { ok: true, ran: false, what: null, note: "", asked: 0, prices: 0, requests: 0 };
  const sw = await switches(sql);
  if (!sw.start.on && !sw.pause.on) return { ...none, note: "switched off" };
  const { loadRefusals, saveRefusals } = await import("@/lib/bets.server"), { getJson, isRefusal, pausesNow } = await import("@/lib/bets-guard");
  const wait = opts.wait ?? ((n: number) => new Promise<void>((r) => setTimeout(r, n))), until = () => pausesNow()[HOST]?.until ?? null, end = now + LANE_MS - HALF.spareMs;
  const look = async () => {
    const rows = (await sql.query(`select job, status, note from job_runs where slot = $1::timestamptz and job = any($2::text[])`, [slot, ["lane:bets", LIST_JOB]])) as Row[];
    const lane = rows.find((r) => r.job === "lane:bets"), list = rows.find((r) => r.job === LIST_JOB), last = (await keptRefusals(sql))[0] ?? null;
    await loadRefusals(sql);
    return latePlan({ now, start: sw.start.on, pause: sw.pause.on, lane: lane ? { status: String(lane.status) } : null, bets: list?.note == null ? null : String(list.note), refusedAt: last ? Date.parse(last.at) : null, until: until(), limit: last ? refusalKind(last.status, last.challenge) === "limit" : null });
  };
  let plan = await look();
  // The lane keeps the database awake meanwhile. Not past this run's own time.
  while (plan.do === "wait" && Date.now() + LOOK_MS < end) {
    await wait(LOOK_MS);
    plan = await look();
  }
  if (plan.do === "wait") return { ...none, note: plan.why };
  if (plan.do === "nothing") return { ...none, note: plan.why };
  if (plan.do === "lane") {
    const r = await (opts.lane ?? (async () => (await import("../jobs/run-lane.server.ts")).runLane("bets", { source: "late start", started: now })))();
    return { ...none, ok: r.ok !== false, ran: r.ran, what: "lane", note: r.ran ? "no run of the exchanges' lane had begun: it ran late" : (r.note ?? "the lane did not run") };
  }
  // What is read by name is kept in the reading plan's store, which visitors' lists read; with that plan off nobody would see it.
  const { keepPlanQuotes, readPlanSwitch } = await import("@/lib/reading-plan.server");
  if (!(await readPlanSwitch(sql)).on) return { ...none, note: "the reading plan is off: there is nowhere to keep these prices" };
  const batches = lateNames(await coinNames(sql, now), await soonNames(sql, now));
  if (!batches.length) return { ...none, note: "no open question to ask about" };
  const holder = `late@${now}-${Math.floor(Math.random() * 1e6)}`;
  if (!(await claimJob(sql, { job: LATE_JOB, slot, lane: "bets", holder, leaseMs: LANE_MS + 60_000 }))) return { ...none, note: "the late read already ran in this half hour" };
  const t0 = Date.now();
  let asked = 0, prices = 0, requests = 0, refused = false, why = "";
  try {
    const pause = plan.at - Date.now();
    // One second past the pause's end, never before it.
    if (pause > 0) await wait(pause + 1000);
    const { readPairAnswer } = await import("@/lib/pair-quotes");
    for (const ids of batches) {
      // Another server may have been refused while this one waited: that pause is kept too.
      await loadRefusals(sql);
      if ((until() ?? 0) > Date.now()) { why = "Kalshi is pausing again"; break; }
      if (end - Date.now() < 3000) { why = "out of time"; break; }
      const got = await getJson(`${KALSHI}/markets?limit=${HALF.perRequest}&tickers=${ids.map(encodeURIComponent).join(",")}`, { timeoutMs: Math.min(8000, end - Date.now()), share: "live" });
      if (got.skipped) { why = "no turn in the site's line"; break; }
      requests += 1;
      asked += ids.length;
      if (isRefusal(got.status)) { refused = true; why = "Kalshi refused"; break; }
      if (got.status !== 200) { why = "Kalshi did not answer"; continue; }
      const a = readPairAnswer(ids, got.body, Date.now());
      prices += await keepPlanQuotes(sql, a.quotes, a.shut);
    }
    await saveRefusals(sql);
  } catch (error) {
    why = `failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
  const note = `asked by name about ${asked} questions in ${requests} request${requests === 1 ? "" : "s"} once the pause was over, ${prices} prices kept${why ? `; ${why}` : ""}`;
  await finishJob(sql, { job: LATE_JOB, slot, holder, status: why ? "degraded" : "ok", ms: Date.now() - t0, note, rows: prices, hosts: { [HOST]: { requests, refusals: refused ? 1 : 0 } } }).catch(() => undefined);
  return { ok: true, ran: true, what: "names", note, asked, prices, requests };
}

/** Our open Bitcoin and Ether questions on Kalshi that can have a card, the most open first (card3's own order). */
async function coinNames(sql: Sql, now: number): Promise<string[]> {
  try {
    const [{ shownCoins }, { readShut }, { coinWants }] = await Promise.all([import("@/lib/kpm158/live.server"), import("@/lib/shut-markets.server"), import("../card3/places.ts")]);
    const kept = await shownCoins(sql, now);
    return kept ? coinWants(kept.rows as Parameters<typeof coinWants>[0], await readShut(sql), now).kalshi : [];
  } catch {
    return [];
  }
}
/** Open Kalshi questions traded in the last day, the soonest to close first; none known to be over. */
async function soonNames(sql: Sql, now: number): Promise<string[]> {
  const { readShut } = await import("@/lib/shut-markets.server"), shut = await readShut(sql);
  const rows = (await sql.query(
    `select id from bets where venue = 'kalshi' and price is not null and volume_day > 0 and closes_at > $1::timestamptz and seen_at > now() - interval '12 hours' order by closes_at, volume_day desc, id limit 600`,
    [iso(now + HALF.leastMin * 60_000)])) as Row[];
  return rows.map((r) => String(r.id)).filter((id) => !shut[`kalshi|${id}`]);
}

// ------------------------------------------------------------------ the count

async function facts(sql: Sql, from: number): Promise<{ runs: RunRow[]; lanes: LaneRow[]; late: LateRow[]; refusals: LoggedRefusal[] }> {
  const [runs, jobs, refusals] = await Promise.all([
    // collector_runs holds the lanes' notes and, before the lanes, the single collector's; only the exchanges' part is taken.
    sql.query(`select at, coalesce(substring(note from 'bets stored [0-9]+ Kalshi.*'), substring(note from 'bets: nothing read.*'), substring(note from 'bets:? [^·]*(?:out of time|too little time)[^·]*')) as note
      from collector_runs where at > $1::timestamptz and note like '%bets%' and note not like 'started%'`, [iso(from)]) as Promise<unknown>,
    sql.query(`select job, slot, started_at, status, note, rows from job_runs where slot >= $1::timestamptz and job = any($2::text[])`, [iso(from), ["lane:bets", LATE_JOB, LIST_JOB]]) as Promise<unknown>,
    keptRefusals(sql).catch(() => []),
  ]);
  const js = jobs as Row[];
  return {
    runs: [...(runs as Row[]).filter((r) => r.note != null).map((r) => ({ end: ms(r.at), note: String(r.note) })), ...js.filter((r) => r.job === LIST_JOB && r.note != null).map((r) => ({ end: ms(r.started_at), note: String(r.note) }))],
    lanes: js.filter((r) => r.job === "lane:bets").map((r) => ({ slot: ms(r.slot), began: ms(r.started_at), status: String(r.status), note: String(r.note ?? "") })),
    late: js.filter((r) => r.job === LATE_JOB).map((r) => ({ slot: ms(r.slot), prices: Number(r.rows) || 0 })),
    refusals,
  };
}
export async function countHalfHours(sql: Sql, days: number, now = Date.now()): Promise<HalfHour[]> {
  const from = now - days * 48 * HALF_HOUR;
  return halfHours(await facts(sql, from), from, now);
}

/** One row on the health page, amber at worst. */
export async function halfHourCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string }> {
  const list = await countHalfHours(sql, 1, now), s = halfHourSays(list), lastRead = [...list].reverse().find((h) => h.how !== "without a read");
  return { id: "kalshi-half-hours", ok: s.ok, level: s.ok ? "green" : "amber", ageHours: lastRead ? Math.round(((now - Date.parse(lastRead.slot)) / 3600_000) * 10) / 10 : null, limitHours: HALF.amberInARow / 2, text: s.text };
}

/** Counts only: the switches, 14 days by day and cause, the half hours without a read, the last late reads. */
export async function lateStatus(sql: Sql, now = Date.now()) {
  const list = await countHalfHours(sql, 14, now), byDay: Record<string, ReturnType<typeof tally>> = {}, sw = await switches(sql);
  for (const d of [...new Set(list.map((h) => h.slot.slice(0, 10)))]) byDay[d] = tally(list.filter((h) => h.slot.startsWith(d)));
  const late = (await sql.query(`select slot, status, rows, note from job_runs where job = $1 order by slot desc limit 12`, [LATE_JOB])) as Row[];
  const lateStarts = (await sql.query(`select count(*)::int as n from collector_runs where at > $1::timestamptz and note like 'via lane bets (late start)%'`, [iso(now - 14 * 48 * HALF_HOUR)])) as Row[];
  return { ok: true, at: iso(now), switches: sw, health: await halfHourCheck(sql, now), total: tally(list), byDay, without: list.filter((h) => h.how === "without a read" || h.how === "read by name").slice(-60).reverse(), lateReads: late, lateStarts: Number(lateStarts[0]?.n ?? 0), refusalsKeptSince: (await keptRefusals(sql)).at(-1)?.at ?? null, note: "Counts only. No price and no result is given out." };
}
