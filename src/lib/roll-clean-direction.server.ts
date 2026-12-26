// The roll-clean commodity direction record (register 2026-12-14-m6-commodity-direction-roll-clean-forward, written
// before this file existed; models6 audit F19, from dataaudit4 M14). It runs BESIDE the original record
// (explosive-direction-forward.server.ts, 2026-12-07-explosive-direction-commodity-forward), which is left as it is.
//
// WHY. The original record decides an "unusual move" from the continuous front-month bars' own day change and their
// 20-day volatility, so a contract roll (ZC=F +3.86% on 2026-12-14 while the contract itself moved -0.06%) can be
// written down as an event, and the roll jump sits in the volatility for 20 sessions. This record:
//   - takes the day change from the board's own print for the contract (the change dataaudit4 M14 shows on screen);
//   - marks a ROLL DAY where the bars' last-step change and the board's change for the same print differ by more than
//     0.2 percentage points (ROLL_LIMIT, the registered tolerance); a ROLL DAY is never an event;
//   - measures sd as the sample sd of the daily log returns of the 20 NYSE sessions ending at t, read from this
//     record's own stored rows, leaving out every ROLL DAY and every session it holds no checked row for (fewer than
//     15 left: no event that day, so the first events come about 15 sessions after the first record);
//   - keeps the 52-week edge leg as the original (the bars' place in their year, on a day that is not a roll);
//   - grades the 10 sessions after t as the chained daily returns of those sessions, a ROLL DAY's return taken from the
//     board's change for the contract, never from the continuous series' jump; a call with a session it cannot chain is
//     left ungraded and counted as such;
//   - counts one call per commodity per 10 sessions (the first), and is judged once at 120 graded calls or on
//     2027-12-31 against 50% and against always calling the move to continue.
// The model is the stored final fit of 2026-12-07-explosive-direction-logit-history, never refitted. Nothing here is
// advice. It reads no host the original step does not already read (Yahoo, through the Futures tab and the board).
import type { Sql } from "./db.ts";
import { lastClosedSession, nextSession, previousSession } from "./nyse-calendar.ts";
import { nyTallyDay } from "./squeeze-day.ts";
import { afterClose, SETTLE_MINUTES } from "./collector-rules.ts";
import { featuresOf, liveInputs, passedLogit, predictLogit, vixPctAt, DIR_RULE, type DirModelResults } from "./explosive-direction.ts";
import { futuresTradeDate } from "./futures-prior.ts";
import { SAME_PRINT } from "./tab-extras.ts";
import { commodityItems, sessionsAfter, KIND as OLD_KIND, type DirDay, type DirectionDeps } from "./explosive-direction-forward.server.ts";
import type { ExtraRow } from "./tab-extras.server.ts";
import type { AssetStore } from "./explosive-v3.ts";

export const ROLL_ID = "2026-12-14-m6-commodity-direction-roll-clean-forward";
export const ROLL_KIND = "explosive-direction-roll-clean-day";
/** The first session this record writes (the session after it was registered and built). */
export const ROLL_FIRST_DAY = "2026-12-15";
export const H = 10;
/** Bars' day change against the board's for the same print: more than this apart is a ROLL DAY (0.2 points, registered). */
export const ROLL_LIMIT = 0.002;
export const SD_WINDOW = 20;
export const SD_MIN = 15;
export const JUDGE_AT = 120;
export const TOO_FEW = 60;
export const JUDGE_BY = "2027-12-31";
const GIVE_UP_DAYS = 45;

/** The board's print for one contract: price, its own day change and when it was printed. */
export type BoardQuote = { id: string; price: number; change: number; asOf?: number };

export type RollRow = {
  id: string;
  close: number;
  /** The bars' own day change (the continuous series), as the original record reads it. */
  barD1: number | null;
  /** The board's day change for the same print, or null when the board gave no same print. */
  boardD1: number | null;
  /** The board was read on the print's own futures trade date, so its change is against the previous settlement of the
   *  same contract (after 18:00 New York time a settled session's change can fall back to the same session's last trade). */
  boardLive: boolean;
  /** true: a ROLL DAY; false: bars and board agree; null: no same print to check against. */
  roll: boolean | null;
  /** The sd the event line used (log returns), or null with fewer than SD_MIN usable sessions. */
  sd: number | null;
  s: 1 | -1 | 0;
  p: number | null;
  call: 1 | -1 | 0;
  /** e2e9 (2026-12-26-e2e9-futures-tab-kept-rolls-roll-clean, descriptive): kept contract rolls laid on the Futures tab's
   *  closes for this market, and the event without them. Absent when none was laid. */
  kj?: number;
  s0?: 1 | -1 | 0;
};
export type RollDay = { registerId: string; day: string; fitAt: string; rows: RollRow[] };
export type RollCall = { id: string; call: 1 | -1; s: 1 | -1; r: number };
export type RollGraded = { day: string; calls: RollCall[]; ungraded: string[] };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Bars against the board for one contract (pure). */
export function rollCheck(r: ExtraRow, q: BoardQuote | undefined, now: number): Pick<RollRow, "barD1" | "boardD1" | "boardLive" | "roll"> {
  // e2e9 (2026-12-26-e2e9-roll-clean-roll-day-raw-step): since commodities3 the Futures tab joins a roll at the newest bar
  // and its d1 is then the board's day change, so the bars' own last step is (1 + d1) x (1 + gap) - 1 (joinLastRoll
  // scales every earlier close by 1 + gap). Reading the joined d1 made every such roll day look checked.
  const joined = r.changes?.rollJoin;
  const d1 = fin(r.changes?.d1) && r.changes.d1 > -1 ? r.changes.d1 : null;
  const barD1 = d1 != null && joined && fin(joined.gap) && joined.gap > -1 ? (1 + d1) * (1 + joined.gap) - 1 : d1;
  const price = r.changes?.price;
  if (!q || !fin(q.price) || !(q.price > 0) || !fin(q.change) || !(q.change > -1) || !fin(price) || !(price > 0) || Math.abs(price / q.price - 1) > SAME_PRINT) {
    return { barD1, boardD1: null, boardLive: false, roll: null };
  }
  const printAt = fin(q.asOf) ? q.asOf : fin(r.changes.lastAt) ? r.changes.lastAt : null;
  const boardLive = printAt != null && futuresTradeDate(now) <= futuresTradeDate(printAt);
  const roll = barD1 == null ? true : Math.abs(barD1 - q.change) > ROLL_LIMIT;
  return { barD1, boardD1: q.change, boardLive, roll };
}

/**
 * The sd of the daily log returns of the SD_WINDOW sessions ending at `day` (pure): `history` maps each earlier
 * session to this record's row for the contract; today's row is passed apart. ROLL DAYS, unchecked rows and sessions
 * with no row are left out; fewer than SD_MIN left gives null.
 */
export function rollCleanSd(day: string, today: Pick<RollRow, "barD1" | "roll">, history: ReadonlyMap<string, Pick<RollRow, "barD1" | "roll">>, window = SD_WINDOW): number | null {
  const sessions: string[] = [];
  let d = day;
  for (let k = 1; k < window; k++) {
    d = previousSession(d);
    sessions.push(d);
  }
  const rows = [today, ...sessions.map((s) => history.get(s))];
  const r: number[] = [];
  for (const x of rows) if (x && x.roll === false && fin(x.barD1) && x.barD1 > -1) r.push(Math.log(1 + x.barD1));
  if (r.length < SD_MIN) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
}

/** The event under the registered roll-clean rule (pure). */
export function rollCleanEvent(x: Pick<RollRow, "boardD1" | "roll" | "sd">, place52: number | null | undefined): 1 | -1 | 0 {
  if (x.roll !== false || !fin(x.boardD1) || x.boardD1 === 0 || !(x.boardD1 > -1)) return 0;
  const s: 1 | -1 = x.boardD1 > 0 ? 1 : -1;
  if (!fin(x.sd) || !(x.sd > 0)) return 0;
  if (Math.abs(Math.log(1 + x.boardD1)) >= DIR_RULE.eventMove * x.sd) return s;
  return fin(place52) && (place52 >= DIR_RULE.yearEdgeHigh || place52 <= DIR_RULE.yearEdgeLow) ? s : 0;
}

/** One session's rows (pure). `history` maps id → (session → that contract's earlier row). */
export function rollRows(day: string, now: number, extras: readonly ExtraRow[], board: readonly BoardQuote[], history: ReadonlyMap<string, ReadonlyMap<string, RollRow>>, assets: AssetStore | null, vixPct: number | null, logit: DirModelResults): RollRow[] {
  const lg = passedLogit(logit, "commodity");
  const quotes = new Map(board.map((q) => [q.id.toUpperCase(), q]));
  const readings = new Map((assets?.day === day ? assets.rows : []).map((r) => [r.id.toUpperCase(), r]));
  const out: RollRow[] = [];
  for (const r of extras) {
    const at = r.changes?.lastAt;
    if (!fin(r.changes?.price) || !fin(at) || new Date(at).toISOString().slice(0, 10) !== day) continue;
    const check = rollCheck(r, quotes.get(r.id.toUpperCase()), now);
    const sd = check.roll === false ? rollCleanSd(day, check, history.get(r.id) ?? new Map()) : null;
    const s = rollCleanEvent({ ...check, sd }, r.changes.place52);
    const reading = readings.get(r.id.toUpperCase())?.reading ?? null;
    let p: number | null = null;
    let call: RollRow["call"] = 0;
    if (s && lg && lg.cell.h === H && reading && fin(reading.r63) && fin(reading.sd)) {
      p = predictLogit(lg.fit, featuresOf(liveInputs("commodity", check.boardD1, r.changes.place52, reading, vixPct)));
      call = p > 0.5 ? s : p < 0.5 ? ((-s) as 1 | -1) : 0;
    }
    // e2e9 (2026-12-26-e2e9-futures-tab-kept-rolls-roll-clean, descriptive): with kept rolls laid, how many and the event
    // without them (only the 52-week leg reads the changed closes).
    const kj = r.rollsJoined?.length && r.withoutKept ? { kj: r.rollsJoined.length, s0: rollCleanEvent({ ...check, sd }, r.withoutKept.place52) } : {};
    out.push({ id: r.id, close: r.changes.price as number, ...check, sd: sd == null ? null : Math.round(sd * 1e6) / 1e6, s, p: p == null ? null : Math.round(p * 1e4) / 1e4, call, ...kj });
  }
  return out;
}

/** One session's chained factor for a contract: the bars' on a checked day, the board's (read live) on a ROLL DAY. */
export function dayFactor(x: RollRow | undefined): number | null {
  if (!x) return null;
  if (x.roll === false && fin(x.barD1) && x.barD1 > -1) return 1 + x.barD1;
  if (x.roll === true && x.boardLive && fin(x.boardD1) && x.boardD1 > -1) return 1 + x.boardD1;
  return null;
}

/** Grades a day from the records of the H sessions after it (pure). `after[k]` is the record of session t+k+1 or null. */
export function gradeRollDay(rec: RollDay, after: ReadonlyArray<RollDay | null>): RollGraded {
  const calls: RollCall[] = [];
  const ungraded: string[] = [];
  for (const r of rec.rows) {
    if (!r.call || !r.s) continue;
    let f = 1;
    let ok = after.length === H;
    for (const d of after) {
      const x = dayFactor(d?.rows.find((y) => y.id === r.id));
      if (x == null) {
        ok = false;
        break;
      }
      f *= x;
    }
    if (ok) calls.push({ id: r.id, call: r.call, s: r.s, r: f - 1 });
    else ungraded.push(r.id);
  }
  return { day: rec.day, calls, ungraded };
}

export type RollVerdict = "running" | "PASSED" | "DID NOT PASS" | "TOO FEW TO TELL";
export type RollTally = {
  written: number;
  graded: number;
  /** Graded calls counted (one per commodity per 10 sessions, the first). */
  calls: number;
  ungraded: number;
  correct: number;
  share: number | null;
  /** One-sided exact binomial p of at least `correct` of `calls` at 50%. */
  p: number | null;
  /** The always-continue rule's share on the same calls. */
  continueShare: number | null;
  /** Mean and standard error of the paired difference (model correct minus continue correct), per call. */
  diff: number | null;
  diffSe: number | null;
  rollDays: number;
  /** Events of the original record on a session and contract this record marks a ROLL DAY. */
  oldEventsOnRollDays: number;
  byCommodity: Array<{ id: string; calls: number; correct: number; continueCorrect: number; rollDays: number }>;
  judged: boolean;
  verdict: RollVerdict;
  first: string | null;
  judgeAt: number;
  judgeBy: string;
};

/** Exact one-sided binomial tail P(X >= k) for X ~ Bin(n, 1/2). */
export function binomTail(k: number, n: number): number {
  if (n <= 0) return 1;
  let lp = -n * Math.LN2;
  let acc = 0;
  // log C(n, i) built up from i = 0.
  let lc = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) lc += Math.log(n - i + 1) - Math.log(i);
    if (i >= k) acc += Math.exp(lc + lp);
  }
  return Math.min(1, acc);
}

/** The tally and, when due, the verdict (pure). Days oldest first; `oldEvents` are (day, id) of the original record's events. */
export function rollTally(days: ReadonlyArray<{ rec: RollDay; graded: RollGraded | null }>, oldEvents: ReadonlyArray<{ day: string; id: string }>, today: string): RollTally {
  const sorted = [...days].sort((a, b) => a.rec.day.localeCompare(b.rec.day));
  const lastKept = new Map<string, string>();
  const kept: RollCall[] = [];
  let ungraded = 0;
  let graded = 0;
  const per = new Map<string, { id: string; calls: number; correct: number; continueCorrect: number; rollDays: number }>();
  const ensure = (id: string) => per.get(id) ?? (per.set(id, { id, calls: 0, correct: 0, continueCorrect: 0, rollDays: 0 }), per.get(id)!);
  const rollSet = new Set<string>();
  let rollDays = 0;
  for (const { rec, graded: g } of sorted) {
    for (const r of rec.rows) {
      if (r.roll === true) {
        rollDays++;
        ensure(r.id).rollDays++;
        rollSet.add(`${rec.day}|${r.id}`);
      }
    }
    if (!g) continue;
    graded++;
    ungraded += g.ungraded.length;
    for (const c of g.calls) {
      const last = lastKept.get(c.id);
      if (last && sessionsAfter(last, H) > rec.day) continue;
      lastKept.set(c.id, rec.day);
      kept.push(c);
      const b = ensure(c.id);
      b.calls++;
      if (c.call * c.r > 0) b.correct++;
      if (c.s * c.r > 0) b.continueCorrect++;
    }
  }
  const n = kept.length;
  const correct = kept.filter((c) => c.call * c.r > 0).length;
  const cont = kept.filter((c) => c.s * c.r > 0).length;
  const d = kept.map((c) => (c.call * c.r > 0 ? 1 : 0) - (c.s * c.r > 0 ? 1 : 0));
  const dm = n ? d.reduce((a, b) => a + b, 0) / n : null;
  const dse = n > 1 && dm != null ? Math.sqrt(d.reduce((a, b) => a + (b - dm) ** 2, 0) / (n - 1) / n) : null;
  const p = n ? binomTail(correct, n) : null;
  const judged = n >= JUDGE_AT || today >= JUDGE_BY;
  let verdict: RollVerdict = "running";
  if (judged) {
    if (n < TOO_FEW) verdict = "TOO FEW TO TELL";
    else verdict = correct / n > 0.5 && p != null && p <= 0.05 && dm != null && dm > 0 && (dse === 0 || (dse != null && dm >= 2 * dse)) ? "PASSED" : "DID NOT PASS";
  }
  return {
    written: sorted.length,
    graded,
    calls: n,
    ungraded,
    correct,
    share: n ? correct / n : null,
    p,
    continueShare: n ? cont / n : null,
    diff: dm,
    diffSe: dse,
    rollDays,
    oldEventsOnRollDays: oldEvents.filter((e) => rollSet.has(`${e.day}|${e.id}`)).length,
    byCommodity: [...per.values()].sort((a, b) => a.id.localeCompare(b.id)),
    judged,
    verdict,
    first: sorted[0]?.rec.day ?? null,
    judgeAt: JUDGE_AT,
    judgeBy: JUDGE_BY,
  };
}

export type RollDeps = DirectionDeps & { board?: () => Promise<BoardQuote[]> };

async function realBoard(): Promise<BoardQuote[]> {
  const { wideBoard } = await import("./market.functions.ts");
  return (await wideBoard("futures")).map((q) => ({ id: q.id, price: q.price, change: q.change, asOf: q.asOf }));
}
async function realFutures(items: ReturnType<typeof commodityItems>): Promise<ExtraRow[]> {
  const { loadFuturesExtra } = await import("./tab-extras.server.ts");
  return (await loadFuturesExtra({ items })).rows;
}
async function realAssets(sql: Sql): Promise<AssetStore | null> {
  const { ASSET_READINGS_KEY } = await import("./explosive-v3.ts");
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ASSET_READINGS_KEY}`;
  if (!row) return null;
  return (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as AssetStore;
}
async function realVix(sql: Sql) {
  const { loadVixFamily } = await import("./sentiment-gauges.server.ts");
  return (await loadVixFamily({ sql })).data?.["^VIX"] ?? null;
}

const parse = <T>(v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as T;

/** Collector step "roll-clean direction record": after the close, before the next open. Never rewrites a day. */
export async function collectRollCleanRecord(sql: Sql, opts: { now?: Date; deps?: RollDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const deps = opts.deps ?? {};
  const day = lastClosedSession(now.getTime(), SETTLE_MINUTES);
  if (day < ROLL_FIRST_DAY) return `roll-clean direction record: first record is ${ROLL_FIRST_DAY}`;
  if (!afterClose(now.getTime())) return "roll-clean direction record: waiting for the close";
  if (now.toISOString() >= `${nextSession(day)}T13:30:00.000Z`) return `roll-clean direction record: the window for ${day} has shut`;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${ROLL_KIND} and slot = ${day}`;
  if ((have?.n ?? 0) > 0) return `roll-clean direction record: ${day} already written`;
  const logit = deps.logit ? await deps.logit() : (await import("./explosive-direction-results.ts")).explosiveDirectionLogit;
  const assets = await (deps.assets ?? realAssets)(sql).catch(() => null);
  if (assets?.day !== day) return `roll-clean direction record: the after-close readings for ${day} are not written yet; waiting`;
  const board = await (deps.board ?? realBoard)().catch(() => [] as BoardQuote[]);
  if (!board.length) return `roll-clean direction record: no board prints for the futures yet; waiting`;
  const extras = await (deps.futures ?? realFutures)(commodityItems());
  const vix = await (deps.vix ?? (() => realVix(sql)))().catch(() => null);
  const vixVals = (vix ?? []).filter(([d]) => d <= day).map(([, v]) => v);
  const vixPct = vixVals.length ? vixPctAt(vixVals, vixVals.length - 1) : null;
  const past = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${ROLL_KIND} and slot < ${day} order by slot desc limit ${SD_WINDOW + 5}`;
  const history = new Map<string, Map<string, RollRow>>();
  for (const p of past) for (const r of parse<RollDay>(p.detail).rows) (history.get(r.id) ?? history.set(r.id, new Map()).get(r.id)!).set(p.slot, r);
  const rows = rollRows(day, now.getTime(), extras, board, history, assets, vixPct, logit);
  if (rows.length < Math.ceil(commodityItems().length / 2)) return `roll-clean direction record: only ${rows.length} commodities have ${day}'s close yet; waiting`;
  const fitAt = (await import("./explosive-direction-results.ts")).explosiveDirectionResults.generatedAt;
  const rec: RollDay = { registerId: ROLL_ID, day, fitAt, rows };
  const due = `${sessionsAfter(day, H)}T23:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${ROLL_KIND}, ${"explosive-direction-roll-clean"}, ${day}, ${due}::timestamptz, ${rows.filter((r) => r.call).length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `roll-clean direction record: ${rows.length} commodities, ${rows.filter((r) => r.roll === true).length} roll days, ${rows.filter((r) => r.call).length} calls written for ${day}`;
}

/** Collector step "grade roll-clean direction": a due day graded from the records of the 10 sessions after it. */
export async function gradeRollCleanRecord(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const due = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${ROLL_KIND} and graded_at is null and due_at <= ${now.toISOString()}::timestamptz order by slot limit 1`;
  if (!due.length) return "grade roll-clean direction: nothing due";
  const rec = parse<RollDay>(due[0].detail);
  const slots: string[] = [];
  for (let k = 1; k <= H; k++) slots.push(sessionsAfter(rec.day, k));
  const got = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${ROLL_KIND} and slot > ${rec.day} and slot <= ${slots[H - 1]}`;
  const bySlot = new Map(got.map((g) => [g.slot, parse<RollDay>(g.detail)]));
  const target = slots[H - 1];
  if (!bySlot.has(target) && Date.parse(`${rec.day}T00:00:00Z`) >= now.getTime() - GIVE_UP_DAYS * 86400_000) return `grade roll-clean direction: waiting for the ${target} record`;
  const g = gradeRollDay(rec, slots.map((s) => bySlot.get(s) ?? null));
  await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify(g)}::jsonb where kind = ${ROLL_KIND} and slot = ${rec.day}`;
  return `grade roll-clean direction: ${rec.day} graded (${g.calls.length} calls, ${g.ungraded.length} not chainable)`;
}

/** For the page and the ledger: the tally, read from this record and the original record's events. */
// The tally's day is New York's (2026-12-14-m7-forward-judge-day-ny, as dataaudit6 G3 did for the squeeze tallies): the
// UTC date reads tomorrow from 19:00 or 20:00 New York time, so on JUDGE_BY a verdict could be read before that session
// is graded. Nothing has been judged (the record starts 2026-12-15), so no verdict changes.
export async function readRollCleanTally(sql: Sql, today = nyTallyDay(new Date())): Promise<RollTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${ROLL_KIND} order by slot`;
  const old = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${OLD_KIND} and slot >= ${ROLL_FIRST_DAY} order by slot`;
  const oldEvents = old.flatMap((o) => parse<DirDay>(o.detail).rows.filter((r) => r.s !== 0).map((r) => ({ day: o.slot, id: r.id })));
  const days = rows.map((r) => ({ rec: parse<RollDay>(r.detail), graded: r.outcome == null ? null : parse<RollGraded>(r.outcome) }));
  return rollTally(days.filter((d) => d.graded == null || Array.isArray(d.graded.calls)), oldEvents, today);
}
