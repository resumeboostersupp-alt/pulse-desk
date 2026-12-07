// The weekly forward test of the frozen exploder score (register 2026-12-02-exploder-score-forward):
// the collector, the grader and the loader. The arithmetic is in src/lib/exploder-forward.ts,
// whose header fixes every choice the register left open.
//
// DESIGN
// The list is about 3,900 stocks and each needs about 270 daily bars with volume, which only
// Yahoo's v8 chart gives, one symbol a request. A serverless run has a short budget and the
// collector runs about every 30 minutes, so the read is spread over runs:
//
//   1. From 21:30 UTC on the week's last session (D) until 13:30 UTC on the next session, each
//      run spends at most `budgetMs` (default 20 s) reading. Progress is in kv:
//        "exploder-forward-stage"   { day, shutsAt, phase, cursor, retry, counts }   (small)
//        "exploder-forward-market"  SPY and the 11 sector funds, cut at D (read once a week)
//        "exploder-forward-readings:<D>:<n>"  the n-th run's slice: for each ELIGIBLE stock only
//                                   its close and its 14 condition readings (no raw bars), about
//                                   300 bytes a stock, about 1 MB a week, deleted once the picks
//                                   are written.
//      Stocks are read in symbol order from a cursor, two requests in flight with a 300 ms pause.
//   2. When every symbol is read (or refused by the feed as unknown, or failed three times), the
//      run gathers the slices, ranks every eligible stock and writes, in one go and before the
//      next session opens:
//        estimates kind "exploder-pick", subject = symbol, slot = D, quoted = close,
//                  detail = { day, close, score, rank, name, groups }        (one row per pick)
//        estimates kind "exploder-week", subject "week", slot = D, quoted = eligible count,
//                  detail = { day, listed, read, eligible, picks, symbols[], closes[] }
//      The week row carries EVERY eligible stock's symbol and close as two compact arrays, so
//      the base rate can be graded without storing anything else. It is written last, so its
//      presence means the week is complete. Inserts are "on conflict do nothing": a repeat run
//      is harmless and no written row is ever edited except to record its outcome.
//   3. A week not complete before the next open is SKIPPED: its week row is written with
//      detail.skipped and the reason, and counted. Weeks no run reached are written skipped too.
//   4. Grading (gradeExploderForward) starts once SPY has 63 sessions after D. It reads one
//      series per eligible stock (picks included) in the same spread-over-runs way, progress in
//      kv "exploder-forward-grade" (one character and one number per stock). When all are read
//      the week row gets a compact outcome { g, s, e, c, r } and each pick row gets its own;
//      then the tally over all graded weeks is recomputed and stored in kv
//      "exploder-forward-tally", which the page reads (the page never recomputes it).
//      Grading waits while a pick list is being read.
//
// Host: query1.finance.yahoo.com only, as the collector identifies itself. A 403, a 429 or a
// web page is a refusal: reads stop for 24 hours (kv "exploder-forward-refusal"), no other client
// or host is tried, and a pick week being read when it happens is skipped (the register's kill
// rule). The owner may record buyouts in kv "exploder-forward-bought-out" as
// { "SYM": "note", ... }; a no-price stock not listed there counts as a failure.
//
// This module imports only relative files and types, so its tests can run it with a fake
// database and a fake feed; the loader imports "@/lib/db" lazily.
import type { Sql } from "@/lib/db";
import { exploderForwardList } from "./exploder-forward-list.ts";
import { v2BarReading, type V2Bar } from "./explosive-v2-forward.ts";
import {
  FORWARD,
  FUNDS,
  REGISTER_ID,
  cutBars,
  dueAtFor,
  forwardTally,
  gradeDay,
  gradeMember,
  packOutcomes,
  parseBars,
  parseCloses,
  pickDaysBefore,
  pickWindow,
  readStock,
  scoreDay,
  sectorFund,
  toNumber,
  type Closes,
  type ForwardTally,
  type Member,
  type MemberOutcome,
  type Reading,
  type WeekOutcome,
  type WeekRecord,
} from "./exploder-forward.ts";

export const PICK_KIND = "exploder-pick";
export const WEEK_KIND = "exploder-week";
const HOST = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const STAGE_KEY = "exploder-forward-stage";
const MARKET_KEY = "exploder-forward-market";
const READINGS_PREFIX = "exploder-forward-readings:";
const GRADE_KEY = "exploder-forward-grade";
const GRADE_TRY_KEY = "exploder-forward-grade-try";
const TALLY_KEY = "exploder-forward-tally";
const REFUSAL_KEY = "exploder-forward-refusal";
const BOUGHT_OUT_KEY = "exploder-forward-bought-out";
const COOL_OFF_MS = 24 * 3600 * 1000;
const PAUSE_MS = 300;
const IN_FLIGHT = 2;

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
/** `symbols` narrows the frozen list (tests only); `fetch` and `pauseMs` are for tests too. */
export type RunOptions = { now?: Date; budgetMs?: number; fetch?: Fetcher; pauseMs?: number; symbols?: readonly string[] };

class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${HOST} refused (${status})`);
    this.status = status;
  }
}
class NoData extends Error {}

const chartUrl = (symbol: string, range: string) => `https://${HOST}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;

/** One chart. Throws Refused (stop everything), NoData (the feed does not know it) or Error (try again). */
async function getChart(fetcher: Fetcher, symbol: string, range: string): Promise<unknown> {
  const res = await fetcher(chartUrl(symbol, range), { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 403 || res.status === 429 || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(res.status);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    throw new NoData(`${symbol}: not found`);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream ${res.status}`);
  }
  const json = (await res.json()) as { chart?: { result?: unknown[] | null } };
  if (!json?.chart?.result?.length) throw new NoData(`${symbol}: empty`);
  return json;
}

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

async function coolingOff(sql: Sql, now: Date): Promise<{ status: number; at: string } | null> {
  const row = await readKv<{ status: number; at: string }>(sql, REFUSAL_KEY);
  const at = row?.value?.at ? Date.parse(row.value.at) : NaN;
  return Number.isFinite(at) && now.getTime() - at < COOL_OFF_MS ? row!.value : null;
}

const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * The frozen stock list in a fixed order (symbol order). It is the test's own copy of the cheap list as built on
 * 2026-12-02 (src/lib/exploder-forward-list.ts), so rebuilding the cheap list for other pages does not stop the test.
 */
function universe(): Array<{ s: string; n: string; sec: string }> {
  const seen = new Set<string>();
  const out: Array<{ s: string; n: string; sec: string }> = [];
  for (const [s, n, sec] of exploderForwardList.markets) {
    if (seen.has(s)) continue;
    seen.add(s);
    out.push({ s, n, sec });
  }
  return out.sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
}

const frozenListOk = () => exploderForwardList.builtAt.slice(0, 10) === FORWARD.frozenListDate;
/** Where the collector writes why it has stopped for good, so the page can say so instead of "being tested". */
const STOPPED_KEY = "exploder-forward-stopped";

// ------------------------------------------------------------------ collector

export type Stage = {
  day: string;
  shutsAt: string;
  phase: "market" | "stocks" | "done" | "skipped";
  cursor: number;
  retry: Array<[symbol: string, attempts: number]>;
  read: number;
  eligible: number;
  ineligible: number;
  noData: number;
  failed: number;
  slices: number;
  note?: string;
};

type Market = { day: string; spy: Closes; funds: Record<string, Closes> };
type Slice = Record<string, [close: number, reading: Reading]>;

async function writeSkipped(sql: Sql, day: string, reason: string): Promise<void> {
  const detail = { day, registerId: REGISTER_ID, skipped: true, reason };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome) values (${WEEK_KIND}, ${"week"}, ${day}, now(), ${null}, ${JSON.stringify(detail)}::jsonb, now(), ${JSON.stringify({ skipped: true })}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

async function weekRowExists(sql: Sql, day: string): Promise<boolean> {
  const rows = await sql<{ slot: string }>`select slot from estimates where kind = ${WEEK_KIND} and subject = ${"week"} and slot = ${day}`;
  return rows.length > 0;
}

/** Weeks between the first pick day and `day` that have no row: no run reached them. */
async function backfillSkipped(sql: Sql, day: string): Promise<number> {
  const rows = await sql<{ slot: string }>`select slot from estimates where kind = ${WEEK_KIND} and subject = ${"week"}`;
  const have = new Set(rows.map((r) => r.slot));
  let n = 0;
  for (const d of pickDaysBefore(day)) {
    if (have.has(d)) continue;
    await writeSkipped(sql, d, "no collector run reached this week before the next open");
    n += 1;
  }
  return n;
}

async function clearReadings(sql: Sql): Promise<void> {
  await sql`delete from kv where key like ${`${READINGS_PREFIX}%`}`;
  // explosive-v2's readings ride this read (register 2026-12-07-explosive-v2-forward); they go with this test's own.
  await (await import("./explosive-v2.server.ts")).clearV2Readings(sql).catch(() => undefined);
}

async function skipStage(sql: Sql, stage: Stage, reason: string): Promise<string> {
  await writeSkipped(sql, stage.day, reason);
  await writeKv(sql, STAGE_KEY, { ...stage, phase: "skipped", note: reason } satisfies Stage);
  await clearReadings(sql);
  return `exploder-forward skipped ${stage.day}: ${reason}`;
}

/**
 * Once a week, between the week's last close and the next open: the score's top tenth written
 * down before any outcome exists. Spread over runs; each call reads for at most `budgetMs`.
 */
export async function collectExploderForward(sql: Sql, options: RunOptions = {}): Promise<string> {
  const now = options.now ?? new Date();
  const budgetMs = options.budgetMs ?? 20_000;
  const fetcher: Fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  if (!frozenListOk()) {
    const reason = `the stock list it reads was built ${exploderForwardList.builtAt.slice(0, 10)}, not on ${FORWARD.frozenListDate}, and the test reads only the frozen list`;
    await writeKv(sql, STOPPED_KEY, { reason, at: now.toISOString() });
    return `exploder-forward stopped: ${reason}`;
  }
  const win = pickWindow(now);
  if (!win) return "exploder-forward: no pick day yet";
  let stage = (await readKv<Stage>(sql, STAGE_KEY))?.value ?? null;

  // A week left unfinished past its open is skipped, whichever week it was.
  if (stage && (stage.phase === "market" || stage.phase === "stocks") && now.getTime() >= Date.parse(stage.shutsAt)) {
    const note = await skipStage(sql, stage, "the list was not complete before the next session opened");
    if (stage.day === win.day) return note;
    stage = null;
  }
  if (stage && stage.day === win.day && (stage.phase === "done" || stage.phase === "skipped")) return `exploder-forward ${stage.phase} for ${stage.day}`;
  const refusal = await coolingOff(sql, now);
  if (refusal) {
    if (stage && stage.day === win.day && win.open && stage.phase !== "done") return skipStage(sql, stage, `the price feed refused a request (${refusal.status})`);
    return `exploder-forward paused for a day after ${HOST} refused`;
  }

  if (!stage || stage.day !== win.day) {
    await backfillSkipped(sql, win.day);
    if (await weekRowExists(sql, win.day)) return `exploder-forward already written for ${win.day}`;
    const fresh: Stage = { day: win.day, shutsAt: win.shutsAt, phase: "market", cursor: 0, retry: [], read: 0, eligible: 0, ineligible: 0, noData: 0, failed: 0, slices: 0 };
    if (!win.open) return skipStage(sql, fresh, "no collector run reached this week before the next open");
    await clearReadings(sql);
    stage = fresh;
    await writeKv(sql, STAGE_KEY, stage);
  }

  const started = Date.now();
  try {
    if (stage.phase === "market") {
      const symbols = ["SPY", ...FUNDS];
      const got: Record<string, Closes> = {};
      for (let k = 0; k < symbols.length; k += IN_FLIGHT) {
        const batch = symbols.slice(k, k + IN_FLIGHT);
        const res = await Promise.allSettled(batch.map((s) => getChart(fetcher, s, "2y")));
        const refused = res.find((r) => r.status === "rejected" && r.reason instanceof Refused);
        if (refused) throw (refused as PromiseRejectedResult).reason;
        res.forEach((r, j) => {
          if (r.status === "fulfilled") got[batch[j]] = cutBars(parseCloses(r.value), stage!.day);
        });
        await pause(pauseMs);
      }
      const missing = symbols.filter((s) => !got[s]);
      if (missing.length) {
        await writeKv(sql, STAGE_KEY, { ...stage, note: `market series not read yet: ${missing.join(", ")}` });
        return `exploder-forward ${stage.day}: market series not read yet (${missing.join(", ")}); will try again`;
      }
      const spy = got.SPY;
      if (spy.days[spy.days.length - 1] !== stage.day) {
        await writeKv(sql, STAGE_KEY, { ...stage, note: `SPY has no bar for ${stage.day} yet` });
        return `exploder-forward ${stage.day}: SPY has no bar for that day yet; will try again`;
      }
      const funds: Record<string, Closes> = {};
      for (const f of FUNDS) funds[f] = got[f];
      await writeKv(sql, MARKET_KEY, { day: stage.day, spy, funds } satisfies Market);
      stage = { ...stage, phase: "stocks", note: undefined };
      await writeKv(sql, STAGE_KEY, stage);
    }

    const market = (await readKv<Market>(sql, MARKET_KEY))?.value;
    if (!market || market.day !== stage.day) {
      stage = { ...stage, phase: "market" };
      await writeKv(sql, STAGE_KEY, stage);
      return `exploder-forward ${stage.day}: market series missing; will read them again`;
    }
    const only = options.symbols ? new Set(options.symbols) : null;
    const list = only ? universe().filter((m) => only.has(m.s)) : universe();
    const bySymbol = new Map(list.map((m) => [m.s, m]));
    const slice: Slice = {};
    // explosive-v2's bar-only readings from the same bars (never a second request); a failure here never touches this test.
    const v2Slice: Record<string, V2Bar> = {};
    let refusedErr: Refused | null = null;

    const readOne = async (symbol: string): Promise<"ok" | "nodata" | "fail"> => {
      try {
        const json = await getChart(fetcher, symbol, "2y");
        const m = bySymbol.get(symbol)!;
        const fundSym = sectorFund(m.sec);
        const bars = parseBars(json);
        const r = readStock(bars, stage!.day, market.spy, fundSym ? market.funds[fundSym] : null);
        stage!.read += 1;
        if (r.status === "eligible") {
          slice[symbol] = [r.close, r.reading];
          stage!.eligible += 1;
          try {
            const v2 = v2BarReading(bars, stage!.day);
            if (v2) v2Slice[symbol] = v2;
          } catch {
            /* explosive-v2 only: this stock gets no v2 reading */
          }
        } else stage!.ineligible += 1;
        return "ok";
      } catch (error) {
        if (error instanceof Refused) {
          refusedErr = error;
          return "fail";
        }
        if (error instanceof NoData) {
          stage!.noData += 1;
          return "nodata";
        }
        return "fail";
      }
    };

    // Main pass in symbol order, then the retries.
    // At least one pair a run, so a slow database can never stall the read.
    let first = true;
    while (!refusedErr && (first || Date.now() - started < budgetMs) && (stage.cursor < list.length || stage.retry.length)) {
      first = false;
      const batch: Array<[string, number]> = [];
      while (batch.length < IN_FLIGHT && stage.cursor < list.length) batch.push([list[stage.cursor++].s, 0]);
      if (!batch.length) batch.push(...stage.retry.splice(0, IN_FLIGHT));
      const results = await Promise.all(batch.map(([s]) => readOne(s)));
      if (refusedErr) break;
      results.forEach((r, j) => {
        if (r !== "fail") return;
        const [s, attempts] = batch[j];
        if (attempts + 1 >= FORWARD.noPriceAttempts) stage!.failed += 1;
        else stage!.retry.push([s, attempts + 1]);
      });
      await pause(pauseMs);
    }
    if (Object.keys(slice).length) {
      await writeKv(sql, `${READINGS_PREFIX}${stage.day}:${stage.slices}`, slice);
      await (await import("./explosive-v2.server.ts")).writeV2Slice(sql, stage.day, stage.slices, v2Slice).catch(() => undefined);
      stage.slices += 1;
    }
    if (refusedErr) {
      await writeKv(sql, REFUSAL_KEY, { host: HOST, status: (refusedErr as Refused).status, at: now.toISOString() });
      return skipStage(sql, stage, `the price feed refused a request (${(refusedErr as Refused).status})`);
    }
    if (stage.cursor < list.length || stage.retry.length) {
      await writeKv(sql, STAGE_KEY, stage);
      return `exploder-forward ${stage.day}: read ${stage.read} of ${list.length}, ${list.length - stage.cursor + stage.retry.length} to go`;
    }
    // The clock is the run's `now` plus the time this run has spent.
    if (now.getTime() + (Date.now() - started) >= Date.parse(stage.shutsAt)) return skipStage(sql, stage, "the list was not complete before the next session opened");
    const written = await writePicks(sql, stage, list.length, bySymbol);
    await writeKv(sql, STAGE_KEY, { ...stage, phase: "done" } satisfies Stage);
    await clearReadings(sql);
    return written;
  } catch (error) {
    if (error instanceof Refused) {
      await writeKv(sql, REFUSAL_KEY, { host: HOST, status: error.status, at: now.toISOString() });
      return skipStage(sql, stage, `the price feed refused a request (${error.status})`);
    }
    // Reviewer fix: the stage is NOT saved here. Its cursor has already moved past stocks whose
    // readings live only in this run's unsaved slice (e.g. when the slice write itself failed),
    // so saving it would drop those stocks from the week without counting them. The last saved
    // stage is kept and the next run reads them again.
    throw error;
  }
}

async function writePicks(sql: Sql, stage: Stage, listed: number, bySymbol: Map<string, { s: string; n: string }>): Promise<string> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${`${READINGS_PREFIX}${stage.day}:%`}`;
  const members: Member[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const slice = asJson<Slice>(row.value);
    for (const [symbol, [close, reading]] of Object.entries(slice)) {
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      members.push({ symbol, close, reading: reading.map((x) => (x == null ? null : toNumber(x))) });
    }
  }
  members.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
  if (!members.length) return skipStage(sql, stage, "no listed stock was eligible (no readings were stored)");
  const { ranked, picks } = scoreDay(members, stage.day);
  const due = dueAtFor(stage.day);
  const pickRows = picks.map((p, k) => ({
    subject: p.symbol,
    quoted: p.close,
    detail: { day: stage.day, registerId: REGISTER_ID, close: p.close, score: p.score, rank: k + 1, name: bySymbol.get(p.symbol)?.n ?? p.symbol, groups: p.groups },
  }));
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) select ${PICK_KIND}, x.subject, ${stage.day}, ${due}::timestamptz, x.quoted, x.detail from jsonb_to_recordset(${JSON.stringify(pickRows)}::jsonb) as x(subject text, quoted float8, detail jsonb) on conflict (kind, subject, slot) do nothing`;
  const week = {
    day: stage.day,
    registerId: REGISTER_ID,
    listed,
    read: stage.read,
    noData: stage.noData,
    failed: stage.failed,
    eligible: members.length,
    picks: picks.map((p) => p.symbol),
    symbols: members.map((m) => m.symbol),
    closes: members.map((m) => m.close),
  };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${WEEK_KIND}, ${"week"}, ${stage.day}, ${due}::timestamptz, ${members.length}::float8, ${JSON.stringify(week)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  // explosive-v2's week, from this week's own ranking and the readings kept beside it; never stops this test.
  await (await import("./explosive-v2.server.ts")).writeV2Week(sql, stage.day, members, ranked).catch(() => undefined);
  return `exploder-forward wrote ${stage.day}: ${picks.length} picks of ${members.length} eligible (${stage.read} read, ${stage.noData} unknown to the feed, ${stage.failed} failed)`;
}

// ------------------------------------------------------------------ grader

type WeekDetail = { day: string; skipped?: boolean; reason?: string; listed?: number; read?: number; eligible?: number; picks?: string[]; symbols?: string[]; closes?: number[] };
type GradeStage = { day: string; g: string; cursor: number; retry: Array<[index: number, attempts: number]>; s: string[]; e: string[]; c: string[]; r: Array<number | null> };

/** Chart range that still holds D at grading time. */
const rangeFor = (day: string, now: Date) => {
  const age = (now.getTime() - Date.parse(`${day}T00:00:00Z`)) / 86400000;
  return age < 300 ? "1y" : age < 650 ? "2y" : "5y";
};

/**
 * Grades written weeks whose 60 later sessions are known: one series per eligible stock,
 * spread over runs. Then recomputes the tally the page shows.
 */
export async function gradeExploderForward(sql: Sql, options: RunOptions = {}): Promise<string> {
  const now = options.now ?? new Date();
  const budgetMs = options.budgetMs ?? 20_000;
  const fetcher: Fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  if (await coolingOff(sql, now)) return "exploder-forward grading paused after a refusal";
  const stage = (await readKv<Stage>(sql, STAGE_KEY))?.value ?? null;
  if (stage && (stage.phase === "market" || stage.phase === "stocks") && now.getTime() < Date.parse(stage.shutsAt)) return "exploder-forward grading waits while a pick list is read";

  let g = (await readKv<GradeStage>(sql, GRADE_KEY))?.value ?? null;
  const started = Date.now();
  try {
    if (!g) {
      const [row] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${WEEK_KIND} and subject = ${"week"} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 1`;
      if (!row) return "exploder-forward nothing to grade";
      const tried = (await readKv<{ day: string; at: string }>(sql, GRADE_TRY_KEY))?.value;
      if (tried && tried.day === row.slot && now.getTime() - Date.parse(tried.at) < 12 * 3600 * 1000) return `exploder-forward ${row.slot} not due yet`;
      const spy = parseCloses(await getChart(fetcher, "SPY", rangeFor(row.slot, now)));
      const day = gradeDay(spy, row.slot);
      if (!day) {
        await writeKv(sql, GRADE_TRY_KEY, { day: row.slot, at: now.toISOString() });
        return `exploder-forward ${row.slot} not due yet (SPY has fewer than ${FORWARD.horizon + FORWARD.gradeSpare} sessions after it)`;
      }
      const detail = asJson<WeekDetail>(row.detail);
      const n = detail.symbols?.length ?? 0;
      g = { day: row.slot, g: day, cursor: 0, retry: [], s: new Array(n).fill(""), e: new Array(n).fill(""), c: new Array(n).fill(""), r: new Array(n).fill(null) };
      await writeKv(sql, GRADE_KEY, g);
      await pause(pauseMs);
    }
    const [row] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${WEEK_KIND} and subject = ${"week"} and slot = ${g.day}`;
    const detail = asJson<WeekDetail>(row?.detail ?? {});
    const symbols = detail.symbols ?? [];
    const range = rangeFor(g.day, now);
    const put = (k: number, o: MemberOutcome) => {
      g!.s[k] = o.status;
      g!.e[k] = o.explode ? "1" : "0";
      g!.c[k] = o.collapse ? "1" : "0";
      g!.r[k] = o.ret60;
    };
    let refusedErr: Refused | null = null;
    let first = true;
    while ((first || Date.now() - started < budgetMs) && (g.cursor < symbols.length || g.retry.length)) {
      first = false;
      const batch: Array<[number, number]> = [];
      while (batch.length < IN_FLIGHT && g.cursor < symbols.length) batch.push([g.cursor++, 0]);
      if (!batch.length) batch.push(...g.retry.splice(0, IN_FLIGHT));
      const res = await Promise.allSettled(batch.map(([k]) => getChart(fetcher, symbols[k], range)));
      const refusedHere: Array<[number, number]> = [];
      res.forEach((r, j) => {
        const [k, attempts] = batch[j];
        if (r.status === "fulfilled") put(k, gradeMember(parseCloses(r.value), g!.day, g!.g));
        else if (r.reason instanceof Refused) {
          refusedErr = r.reason;
          refusedHere.push([k, attempts]);
        } else if (attempts + 1 >= FORWARD.noPriceAttempts) put(k, gradeMember(null, g!.day, g!.g));
        // An empty or not-found reply is retried like any other failure (after the rest of the week is read), so one
        // blip on a live stock is not recorded as a fall to nothing. Only a stock the feed still does not know after
        // every attempt counts as no price.
        else g!.retry.push([k, attempts + 1]);
      });
      if (refusedErr) {
        // Put back only the refused ones of this batch (the others are graded or already queued
        // for retry; reviewer fix: they used to be queued twice). Read again after the pause.
        g.retry.push(...refusedHere);
        await writeKv(sql, GRADE_KEY, g);
        await writeKv(sql, REFUSAL_KEY, { host: HOST, status: (refusedErr as Refused).status, at: now.toISOString() });
        return `exploder-forward grading stopped: ${(refusedErr as Refused).message}`;
      }
      await pause(pauseMs);
    }
    if (g.cursor < symbols.length || g.retry.length) {
      await writeKv(sql, GRADE_KEY, g);
      return `exploder-forward grading ${g.day}: ${g.cursor - g.retry.length} of ${symbols.length} read`;
    }
    const outcomes: MemberOutcome[] = symbols.map((_, k) => ({ status: (g!.s[k] || "n") as MemberOutcome["status"], explode: g!.e[k] === "1", collapse: g!.c[k] === "1", ret60: g!.r[k] ?? -1 }));
    const packed = packOutcomes(g.g, outcomes);
    const picks = new Set(detail.picks ?? []);
    const pickOutcomes = symbols
      .map((s, k) => ({ subject: s, k }))
      .filter((x) => picks.has(x.subject))
      .map(({ subject, k }) => ({ subject, hit: outcomes[k].explode, outcome: { g: g!.g, status: outcomes[k].status, explode: outcomes[k].explode, collapse: outcomes[k].collapse, ret60: packed.r[k] } }));
    await sql`update estimates as e set graded_at = now(), hit = x.hit, outcome = x.outcome from jsonb_to_recordset(${JSON.stringify(pickOutcomes)}::jsonb) as x(subject text, hit boolean, outcome jsonb) where e.kind = ${PICK_KIND} and e.slot = ${g.day} and e.subject = x.subject and e.graded_at is null`;
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(packed)}::jsonb where kind = ${WEEK_KIND} and subject = ${"week"} and slot = ${g.day} and graded_at is null`;
    await sql`delete from kv where key = ${GRADE_KEY}`;
    const tally = await recomputeTally(sql, now);
    return `exploder-forward graded ${g.day} (${symbols.length} stocks, ${picks.size} picks); ${tally.weeksGraded} weeks graded, ${tally.status}`;
  } catch (error) {
    if (error instanceof Refused) {
      if (g) await writeKv(sql, GRADE_KEY, g);
      await writeKv(sql, REFUSAL_KEY, { host: HOST, status: error.status, at: now.toISOString() });
      return `exploder-forward grading stopped: ${error.message}`;
    }
    if (g) await writeKv(sql, GRADE_KEY, g);
    throw error;
  }
}

/** Every week row as the tally reads it. */
async function weekRecords(sql: Sql): Promise<WeekRecord[]> {
  const rows = await sql<{ slot: string; detail: unknown; outcome: unknown; graded_at: string | null }>`select slot, detail, outcome, graded_at::text as graded_at from estimates where kind = ${WEEK_KIND} and subject = ${"week"} order by slot`;
  return rows.map((r) => {
    const d = asJson<WeekDetail>(r.detail);
    const o = r.outcome == null ? null : asJson<WeekOutcome & { skipped?: boolean }>(r.outcome);
    const skipped = d.skipped === true;
    return { day: r.slot, skipped, gradedAt: skipped ? null : r.graded_at, symbols: d.symbols ?? [], closes: d.closes ?? [], picks: d.picks ?? [], outcome: skipped || !o || o.skipped ? null : o };
  });
}

/** Recomputes the tally over every graded week and stores it for the page. */
export async function recomputeTally(sql: Sql, now: Date = new Date()): Promise<ForwardTally> {
  const weeks = await weekRecords(sql);
  const bought = (await readKv<Record<string, string>>(sql, BOUGHT_OUT_KEY))?.value ?? {};
  const tally = forwardTally(weeks, { today: now.toISOString().slice(0, 10), computedAt: now.toISOString(), boughtOut: new Set(Object.keys(bought)) });
  await writeKv(sql, TALLY_KEY, tally);
  return tally;
}

// ------------------------------------------------------------------ the page

export type ExploderForwardPick = { symbol: string; name: string; close: number; score: number; rank: number };

/** One graded pick as stored on its own row: what it was at the list, and how its 60 sessions went. */
export type GradedPick = { symbol: string; name: string; close: number | null; rank: number | null; status: "o" | "s" | "n"; explode: boolean; collapse: boolean; ret60: number | null };
/** One graded week's picks, with the session each was graded at. Display only. */
export type GradedWeek = { day: string; gradedThrough: string | null; picks: GradedPick[] };

export type ExploderForwardBoard = {
  registerId: string;
  /** Every graded week's picks with their stored outcomes, newest week first. */
  gradedWeeks: GradedWeek[];
  /** The latest week with a written list. */
  day: string | null;
  eligible: number;
  picks: ExploderForwardPick[];
  weeksWritten: number;
  weeksSkipped: number;
  weeksGraded: number;
  skipped: Array<{ day: string; reason: string }>;
  tally: ForwardTally | null;
  stage: { day: string; phase: Stage["phase"]; read: number; toGo: number; shutsAt: string; note: string | null } | null;
  grading: { day: string; read: number; of: number } | null;
  refusal: { status: number; at: string } | null;
  /** Set when the collector has stopped the test for good, with why. */
  stopped: { reason: string; at: string } | null;
};

export async function loadExploderForward(now: Date = new Date()): Promise<ExploderForwardBoard> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const weeks = await sql<{ slot: string; quoted: number | null; skipped: string | null; reason: string | null; graded: boolean }>`
    select slot, quoted, detail->>'skipped' as skipped, detail->>'reason' as reason, (graded_at is not null) as graded
    from estimates where kind = ${WEEK_KIND} and subject = ${"week"} order by slot`;
  const written = weeks.filter((w) => w.skipped !== "true");
  const latest = written[written.length - 1] ?? null;
  const pickRows = latest
    ? await sql<{ subject: string; quoted: number | null; detail: unknown }>`select subject, quoted, detail from estimates where kind = ${PICK_KIND} and slot = ${latest.slot}`
    : [];
  const picks = pickRows
    .map((r) => {
      const d = asJson<{ close: number; score: number; rank: number; name: string }>(r.detail);
      return { symbol: r.subject, name: d.name, close: d.close, score: d.score, rank: d.rank };
    })
    .sort((a, b) => a.rank - b.rank);
  // The graded picks, as the grader stored them on each pick's own row. Read-only.
  const gradedRows = await sql<{ subject: string; slot: string; detail: unknown; outcome: unknown }>`select subject, slot, detail, outcome from estimates where kind = ${PICK_KIND} and graded_at is not null and outcome is not null order by slot desc`;
  const byWeek = new Map<string, GradedWeek>();
  const numOr = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  for (const r of gradedRows) {
    const d = (r.detail == null ? null : asJson<{ close?: number; rank?: number; name?: string }>(r.detail)) ?? {};
    const o = asJson<{ g?: string; status?: string; explode?: boolean; collapse?: boolean; ret60?: number }>(r.outcome);
    if (!o || typeof o.explode !== "boolean") continue;
    let w = byWeek.get(r.slot);
    if (!w) {
      w = { day: r.slot, gradedThrough: typeof o.g === "string" ? o.g : null, picks: [] };
      byWeek.set(r.slot, w);
    }
    w.picks.push({ symbol: r.subject, name: typeof d.name === "string" ? d.name : r.subject, close: numOr(d.close), rank: numOr(d.rank), status: o.status === "s" || o.status === "n" ? o.status : "o", explode: o.explode, collapse: o.collapse === true, ret60: numOr(o.ret60) });
  }
  const gradedWeeks = [...byWeek.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
  for (const w of gradedWeeks) w.picks.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
  const stage = (await readKv<Stage>(sql, STAGE_KEY))?.value ?? null;
  const grade = (await readKv<GradeStage>(sql, GRADE_KEY))?.value ?? null;
  const tally = (await readKv<ForwardTally>(sql, TALLY_KEY))?.value ?? null;
  const refusal = await coolingOff(sql, now);
  const stopped = (await readKv<{ reason: string; at: string }>(sql, STOPPED_KEY))?.value ?? null;
  const listed = universe().length;
  return {
    registerId: REGISTER_ID,
    gradedWeeks,
    day: latest?.slot ?? null,
    eligible: latest?.quoted == null ? 0 : Number(latest.quoted),
    picks,
    weeksWritten: written.length,
    weeksSkipped: weeks.length - written.length,
    weeksGraded: written.filter((w) => w.graded).length,
    skipped: weeks.filter((w) => w.skipped === "true").map((w) => ({ day: w.slot, reason: w.reason ?? "" })),
    tally,
    stage: stage ? { day: stage.day, phase: stage.phase, read: stage.read, toGo: Math.max(0, listed - stage.cursor) + stage.retry.length, shutsAt: stage.shutsAt, note: stage.note ?? null } : null,
    grading: grade ? { day: grade.day, read: grade.cursor - grade.retry.length, of: grade.s.length } : null,
    refusal,
    stopped,
  };
}
