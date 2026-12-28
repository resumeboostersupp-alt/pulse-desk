// The short squeeze watch: the collector step that builds it from the store, writes the forward record
// (2026-12-07-squeeze-watch-forward) and the squeeze alerts, the grader, and the loaders. The arithmetic is in squeeze.ts.
//
// NEVER READ ON A PAGE VIEW, AND NO NEW HOST. The step reads only what other readers already stored:
//   kv "explosive-board"          the Explosive board's rows for session D (charted rows carry the chart parts, BoardRow.sq)
//   kv "cheap-context"            the Under $10 context: chart digests (30 closes, the radar's rvol2 flag), SEC shares
//                                 outstanding and offering papers, FINRA daily short-sale files (5-day share)
//   kv "short-interest:<date>"    FINRA consolidated short interest, newest fully read settlement date (every site stock)
//   kv "catalysts-next"           the next company events per stock (earnings date, ex-dividend, split, lockup)
// It writes kv "squeeze-watch" (the view both tabs and the stock page read), kv "squeeze-alerts" (the day's two alert
// kinds, merged into the alerts row by the board step) and, once per session, the forward record (table estimates, kind
// "squeeze-watch-day"). The GRADER reads Yahoo's spark feed through the Explosive board's reader (explosive-board.server.ts
// spark()), honouring every Yahoo refusal record that reader honours and writing its refusal key on a refusal.
//
// Borrow: Interactive Brokers' public short-stock file (ftp3.interactivebrokers.com, user "shortstock") could not be
// reached from the machine this was built on (2026-12-06: TCP connect to port 21 failed), and the site's host cannot
// speak FTP through fetch, so no borrow reader exists. No other lender is tried.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { nextSession, previousSession, sessionCloseMs } from "./nyse-calendar.ts";
import { nyTallyDay } from "./squeeze-day.ts";
import { sessionsAway } from "./catalysts.ts";
import { shortFive, type FinraDay } from "./cheap-breakout.ts";
import type { BreakoutDigest } from "./cheap-breakout.ts";
import type { SharesDigest, FilingsDigest } from "./cheap-context.ts";
import type { BoardRow } from "./explosive-board.ts";
import type { AlertEvent } from "./board.ts";
import { normSymbol, type DateRows } from "./short-interest.ts";
import { reasonGroup } from "./halts.ts";
import { recordsReady, type ChartsFor } from "./audit26/chart-due.ts";
import { squeezeV2History } from "./squeeze-v2-results.ts";
import { squeezeV3History } from "./squeeze-v3-results.ts";
import { V3_VERSION, frozenV3, v3LabelsAfterDay, v3Parts, v3Tally, type V3Day, type V3Outcome, type V3Parts, type V3Tally } from "./squeeze-v3.ts";
import {
  V2_FORWARD_ID,
  V2_VERSION,
  brk20FromCloses,
  frozenV2,
  setupParts,
  shortVolTrend,
  stageBadge,
  thresholdFor,
  shortFiveFromStore,
  up3At,
  v1Up10,
  v2Tally,
  type ShortVolStore,
  type StageBadge,
  type ThresholdStore,
  type V2Day,
  type V2Outcome,
  type V2Parts,
  type V2Tally,
} from "./squeeze-v2.ts";
import {
  FORWARD_ID,
  FWD,
  NO_INPUTS,
  TARGETS,
  UNTESTED,
  VERSION,
  WATCH_MIN,
  above20At,
  above20BySession,
  percentileRanks,
  squeezeRow,
  up5At,
  up5BySession,
  watchTally,
  type LiveFacts,
  type SetupInputs,
  type SqueezeRow,
  type WatchDay,
  type WatchOutcome,
  type WatchTally,
} from "./squeeze.ts";

export const VIEW_KEY = "squeeze-watch";
export const ALERTS_KEY = "squeeze-alerts";
export const TALLY_KEY = "squeeze-watch-tally";
export const GRADE_STAGE_KEY = "squeeze-watch-grade-stage";
export const DAY_KIND = "squeeze-watch-day";
/** Squeeze-v2's forward record (2026-12-07-squeeze-v2-forward): kind, tally and grading stage keys, first day. */
export const V2_DAY_KIND = "squeeze-v2-day";
export const V2_TALLY_KEY = "squeeze-v2-tally";
export const V2_GRADE_STAGE_KEY = "squeeze-v2-grade-stage";
export const V2_FIRST_RECORD_DAY = "2026-12-08";
/** Squeeze-v3's forward record (2026-12-08-squeeze-v3-forward): kind, tally and grading stage keys, first day. */
export const V3_DAY_KIND = "squeeze-v3-day";
export const V3_TALLY_KEY = "squeeze-v3-tally";
export const V3_GRADE_STAGE_KEY = "squeeze-v3-grade-stage";
export const V3_FIRST_RECORD_DAY = "2026-12-09";
const THRESHOLD_KEY = "feed:squeeze-threshold";
const SHORTVOL_KEY = "feed:squeeze-shortvol";
/** The registered record starts with the 2026-12-07 session; nothing earlier is written or counted. */
export const FIRST_RECORD_DAY = "2026-12-07";
const BOARD_KEY = "explosive-board";
const CONTEXT_KEY = "cheap-context";
const CATALYST_KEY = "catalysts-next";
const SHUTS_UTC = "T13:30:00.000Z";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

// ------------------------------------------------------------------ the stored shapes this step reads (the parts it uses)

type BoardStore = { day: string | null; builtAt: string; rows: BoardRow[] };
type ContextStore = {
  symbols: Record<string, { breakout?: { at: number; data: BreakoutDigest | null }; shares?: { at: number; data: SharesDigest | null }; filings?: { at: number; data: FilingsDigest | null } }>;
  finraDays?: FinraDay[];
};
type Lite = { e?: [string, "b" | "a" | "-", 0 | 1]; x?: string; p?: string; s?: [string, string]; i?: string };
type NextStore = { at: string; day: string; recs: Record<string, Lite>; read: string[] };

/** Squeeze-v2's reading of one row (compact: the evidence lines are written on the page from it). */
export type V2Compact = {
  /** The eleven parts (null: not read). */
  p: V2Parts;
  badge: StageBadge | null;
  /** Days to cover in the report before and that report's settlement date. */
  dtcBefore: number | null;
  priorDate: string | null;
  /** Reg SHO threshold lists (context, not in the score). */
  th: ReturnType<typeof thresholdFor>;
  /** FINRA short-sale volume share, 5 vs 20 files (context, not in the score). */
  sv: ReturnType<typeof shortVolTrend>;
  /** Volatility pauses in the last 5 sessions (context, not in the score); null when the halts store was not read. */
  pz: { n: number; upDay: boolean | null; last: string | null } | null;
  /** Which chart read gave the ignition parts. */
  chart: "Explosive board chart" | "Under $10 chart digest" | null;
};

export type SqueezeViewRow = SqueezeRow & {
  lists: Array<"explosive" | "under10">;
  /** Shorts' VWAP scenarios (20/50/100 sessions) when the chart was read with volume; null each otherwise. */
  vwap: [number | null, number | null, number | null];
  /** EXPLODE_1D on the session and its day move, when known (display). */
  chg: number | null;
  /** Squeeze-v2 beside v1 (2026-12-07-squeeze-v2-history). Absent on views built before v2. */
  v2?: V2Compact | null;
  /** Squeeze-v3 (2026-12-08-squeeze-v3-direction-history): its sixteen parts, or what was not read. Absent on views built before v3. */
  v3?: { p: V3Parts | null; missing: string[] } | null;
  /** e2e4 (2026-12-25-e2e4-squeeze-chart-by-session): [above20, up5] counted by NYSE session, from the same chart read as the row's parts. Recorded beside v1 only. Absent on views built before e2e4. */
  ss?: [boolean | null, boolean | null] | null;
  /** e2e6 (2026-12-25-e2e6-squeeze-rvol2-by-session): the board chart's [RVOL2_S, sessions of the last 55 missing]; null for a row off the board. Absent on views built before e2e6. */
  sr?: [boolean | null, number | null] | null;
};

export type SqueezeView = {
  version: string;
  day: string | null;
  builtAt: string;
  siDate: string | null;
  siFirstSeen: string | null;
  siStocks: number;
  rows: SqueezeViewRow[];
  watchBefore: { day: string | null; symbols: string[] };
  sources: { board: string | null; under10: string | null; catalysts: string | null; threshold?: string | null; shortVol?: string | null; priorSi?: string | null };
  notes: string[];
};

export type SqueezeLoad = { view: SqueezeView | null; tally: WatchTally | null; v2tally?: V2Tally | null; v3tally?: V3Tally | null };

// ------------------------------------------------------------------ pure helpers (tested)

/** Days-to-cover ranks across every stored FINRA row of the date (999.99 and missing left out). */
export function dtcRanks(rows: DateRows): Map<string, number> {
  const syms: string[] = [];
  const vals: Array<number | null> = [];
  for (const [s, r] of Object.entries(rows)) {
    const d = r[3];
    if (d == null || !(d >= 0) || d >= 999.99) continue;
    syms.push(s);
    vals.push(d);
  }
  const ranks = percentileRanks(vals);
  return new Map(syms.map((s, i) => [s, ranks[i] as number]));
}

/** Whether the stored next earnings date lies in D+1..D+10 sessions; null when the stock was never read. */
export function catalystWithin10(day: string, lite: Lite | undefined, wasRead: boolean, boardEarnings: BoardRow["earnings"] | null | undefined): boolean | null {
  const e = lite?.e?.[0];
  if (e && e > day) {
    const n = sessionsAway(day, e, 30);
    if (n >= 1 && n <= 10) return true;
  }
  if (boardEarnings?.when === "ahead" && boardEarnings.date > day) return true;
  if (wasRead || boardEarnings) return false;
  return null;
}

/** The next dated company event on file (earnings, ex-dividend, split, lockup end) on or after `day`. */
export function nextCompanyEvent(day: string, lite: Lite | undefined): { date: string; what: string } | null {
  if (!lite) return null;
  const xs: Array<{ date: string; what: string }> = [];
  if (lite.e) xs.push({ date: lite.e[0], what: lite.e[2] ? "earnings (confirmed)" : "earnings (estimated)" });
  if (lite.x) xs.push({ date: lite.x, what: "ex-dividend" });
  if (lite.s) xs.push({ date: lite.s[0], what: `split ${lite.s[1]}` });
  if (lite.i) {
    const d = new Date(Date.parse(`${lite.i}T00:00:00Z`) + 180 * 86400_000).toISOString().slice(0, 10);
    xs.push({ date: d, what: "IPO lockup ends (estimated)" });
  }
  return xs.filter((x) => x.date >= day).sort((a, b) => (a.date < b.date ? -1 : 1))[0] ?? null;
}

/** Facts for one stock from what is stored. `chart` is the chart parts for session `day`, or null. */
export function factsOf(args: {
  symbol: string;
  day: string | null;
  close: number | null;
  chart: { above20: boolean | null; rvol2: boolean | null; up5: boolean | null } | null;
  si: { row: DateRows[string]; date: string } | null;
  rank: number | null;
  shares: SharesDigest | null;
  filings: FilingsDigest | null;
  shortVol: LiveFacts["shortVolShare"];
  catalyst: boolean | null;
  next: { date: string; what: string } | null;
  optionsTop: boolean | null;
}): LiveFacts {
  const r = args.si?.row ?? null;
  const split = r ? r[5].includes("S") : false;
  const inputs: SetupInputs = {
    ...NO_INPUTS,
    dtcRank: args.rank,
    siRising: r ? (r[1] == null || split ? null : r[0] > r[1]) : null,
    above20: args.chart?.above20 ?? null,
    rvol2: args.chart?.rvol2 ?? null,
    catalyst: args.catalyst,
    up5: args.chart?.up5 ?? null,
    optionsHot: args.optionsTop,
  };
  return {
    symbol: args.symbol,
    si: r && args.si ? { shares: r[0], previous: r[1], change: !split && r[1] != null && r[1] > 0 ? r[0] / r[1] - 1 : null, daysToCover: r[3] != null && r[3] < 999.99 ? r[3] : null, settlement: args.si.date, firstSeen: new Date(r[4] * 1000).toISOString() } : null,
    sharesOut: args.shares?.now != null ? { value: args.shares.now, asOf: args.shares.nowAsOf } : null,
    shortVolShare: args.shortVol,
    close: args.close,
    closeDay: args.day,
    inputs,
    nextCatalyst: args.next,
    dilution: args.shares || args.filings ? { growth: args.shares?.growth ?? null, offerings365: args.filings?.offerings365 ?? null } : null,
    options: args.optionsTop == null ? null : { label: args.optionsTop ? "calls-heavy (top fifth)" : "not calls-heavy", topFifth: args.optionsTop },
  };
}

/** Chart parts from the Under $10 digest (30 closes and the radar's rvol2 event flag over 5 sessions). */
export function digestChart(d: BreakoutDigest | null | undefined): { above20: boolean | null; rvol2: boolean | null; up5: boolean | null } | null {
  if (!d || !Array.isArray(d.daily) || !d.daily.length) return null;
  const closes = d.daily.map((x) => x[1]);
  const t = closes.length - 1;
  return { above20: above20At(closes, t), rvol2: typeof d.flags?.rvol2 === "boolean" ? d.flags.rvol2 : null, up5: up5At(closes, t) };
}

/** e2e4 (2026-12-25-e2e4-squeeze-chart-by-session): the digest's [above20, up5] counted by NYSE session over its [day, close] pairs. */
export function digestSessions(d: BreakoutDigest | null | undefined): [boolean | null, boolean | null] | null {
  if (!d || !Array.isArray(d.daily) || !d.daily.length) return null;
  const days = d.daily.map((x) => x[0]);
  const closes = d.daily.map((x) => x[1]);
  const t = closes.length - 1;
  return [above20BySession(days, closes, t), up5BySession(days, closes, t)];
}

/** Squeeze-v2's ignition parts from the Under $10 digest: [brk20, gap10, up3] (30 closes, the newest bar's relative volume and gap). */
export function digestIgnition(d: BreakoutDigest | null | undefined): [boolean | null, boolean | null, boolean | null] | null {
  if (!d || !Array.isArray(d.daily) || !d.daily.length) return null;
  const closes = d.daily.map((x) => x[1]);
  return [brk20FromCloses(closes, d.rvol), d.gap == null || !Number.isFinite(d.gap) ? null : d.gap >= 0.1, up3At(closes, closes.length - 1)];
}

const b01 = (x: boolean | null | undefined): number | null => (x == null ? null : x ? 1 : 0);

/** Squeeze-v2's reading of one built row: the setup parts from FINRA (this report and the one before), the ignition parts from the chart read, and the context lines. */
export function v2Of(args: {
  row: SqueezeRow & { chg: number | null };
  siRow: DateRows[string] | null;
  prior: { date: string; rows: DateRows } | null;
  ignition: [boolean | null, boolean | null, boolean | null] | null;
  chart: V2Compact["chart"];
  threshold: ThresholdStore | null;
  shortVol: ShortVolStore | null;
  pauses: Array<{ day: string; code: string }> | null;
}): V2Compact {
  const { row: r, siRow } = args;
  const split = siRow ? siRow[5].includes("S") : false;
  const before = args.prior?.rows[normSymbol(r.s)];
  const dtcBefore = before && before[3] != null && before[3] >= 0 && before[3] < 999.99 ? before[3] : null;
  const sp = setupParts({ dtcRank: r.inputs.dtcRank, shares: siRow && !split ? siRow[0] : null, previous: siRow && !split ? siRow[1] : null, dtc: r.si?.daysToCover ?? null, dtcBefore, priorRead: args.prior != null, catalyst: r.inputs.catalyst });
  const ig = args.ignition;
  const p: V2Parts = { ...sp, above20: b01(r.inputs.above20), rvol2in5: b01(r.inputs.rvol2), up5: b01(r.inputs.up5), brk20: b01(ig?.[0]), gap10: b01(ig?.[1]), up3: b01(ig?.[2]) };
  const pz = args.pauses == null ? null : (() => {
    const xs = args.pauses!.filter((h) => reasonGroup(h.code) === "pause").sort((a, b) => (a.day < b.day ? 1 : -1));
    const onDay = r.day ? xs.some((h) => h.day === r.day) : false;
    return { n: xs.length, upDay: onDay && r.chg != null ? r.chg > 0 : null, last: xs[0]?.day ?? null };
  })();
  return { p, badge: stageBadge(p), dtcBefore, priorDate: args.prior?.date ?? null, th: thresholdFor(r.s, args.threshold), sv: shortVolTrend(r.s, args.shortVol), pz, chart: args.chart };
}

/** The day's two squeeze alert kinds. Early warning: a stock that joined the watch since the last stored day. Momentum: a watch stock up 10%+ in 5 sessions on 2x volume. */
export function squeezeEvents(day: string, rows: readonly SqueezeViewRow[], before: readonly string[]): AlertEvent[] {
  const was = new Set(before);
  const out: AlertEvent[] = [];
  for (const r of rows) {
    if (!r.watch) continue;
    if (!was.has(r.s)) out.push({ id: `${day}|squeeze-watch|${r.s}`, day, kind: "squeeze-watch", symbol: r.s, title: `${r.s} joined the short squeeze watch`, body: `Setup score ${r.score?.toFixed(1)} of 6. Early warning, not a forecast: most heavily shorted stocks don't squeeze. ${UNTESTED}` });
    if (r.inputs.up5 === true && r.inputs.rvol2 === true) out.push({ id: `${day}|momentum-confirmed|${r.s}`, day, kind: "momentum-confirmed", symbol: r.s, title: `${r.s}: squeeze watch with momentum`, body: `Up 10% or more in 5 sessions on 2x volume while on the watch. A move already under way, not a promise it continues. ${UNTESTED}` });
  }
  return out;
}

// ------------------------------------------------------------------ the collector step

export async function buildSqueezeView(sql: Sql, now: Date, opts: { siSeenBy?: number | null } = {}): Promise<SqueezeView> {
  const [board, ctx, next, prev, threshold, shortVol] = await Promise.all([kvGet<BoardStore>(sql, BOARD_KEY), kvGet<ContextStore>(sql, CONTEXT_KEY), kvGet<NextStore>(sql, CATALYST_KEY), kvGet<SqueezeView>(sql, VIEW_KEY), kvGet<ThresholdStore>(sql, THRESHOLD_KEY), kvGet<ShortVolStore>(sql, SHORTVOL_KEY)]);
  const si = await (await import("./short-interest.server.ts")).newestStoredRows(sql, { prior: true, seenBy: opts.siSeenBy ?? null });
  const ignition = new Map<string, { ig: [boolean | null, boolean | null, boolean | null] | null; chart: V2Compact["chart"] }>();
  // Squeeze-v3's closes (t-20..t) per symbol: the board's chart read, else the Under $10 digest's 30 closes.
  const closes21 = new Map<string, number[]>();
  const ranks = si ? dtcRanks(si.rows) : new Map<string, number>();
  const read = new Set(next?.read ?? []);
  const notes: string[] = [];
  if (!si) notes.push("No FINRA short-interest date is fully read yet.");
  if (!board?.rows?.length) notes.push("The Explosive board has not been built yet.");
  const out = new Map<string, SqueezeViewRow>();
  const siFor = (s: string) => {
    const k = normSymbol(s);
    const row = si?.rows[k];
    return row && si ? { row, date: si.meta.date } : null;
  };
  for (const r of board?.rows ?? []) {
    if (!r.charted || !r.sq) continue;
    const lite = next?.recs[r.s];
    const f = factsOf({
      symbol: r.s,
      day: board!.day,
      close: r.price,
      chart: { above20: r.sq.above20, rvol2: r.sq.rvol2in5, up5: r.sq.up5 },
      si: siFor(r.s),
      rank: ranks.get(normSymbol(r.s)) ?? null,
      shares: null,
      filings: null,
      // tabs3 A2: from the stored FINRA files (the Under $10 rows below take theirs from the digest).
      shortVol: shortFiveFromStore(r.s, shortVol),
      catalyst: board!.day ? catalystWithin10(board!.day, lite, read.has(r.s), r.earnings) : null,
      next: board!.day ? nextCompanyEvent(board!.day, lite) : null,
      optionsTop: r.options ? r.options.topFifth : null,
    });
    out.set(r.s, { ...squeezeRow(f, r.n), lists: ["explosive"], vwap: r.sq.vwap, chg: r.chg, ss: r.sq.ss ?? null, sr: r.sq.sr ?? null });
    ignition.set(r.s, { ig: r.sq.v2 ?? null, chart: "Explosive board chart" });
    if (r.sq.c21?.length === 21) closes21.set(r.s, r.sq.c21);
  }
  for (const [s, c] of Object.entries(ctx?.symbols ?? {})) {
    const d = c.breakout?.data ?? null;
    const chart = digestChart(d);
    if (!closes21.has(s) && d?.daily && d.daily.length >= 21) closes21.set(s, d.daily.slice(-21).map((x) => x[1]));
    const day = d?.day ?? null;
    const lite = next?.recs[s];
    const sv = shortFive(s, ctx?.finraDays);
    const f = factsOf({
      symbol: s,
      day,
      close: d?.close ?? null,
      chart,
      si: siFor(s),
      rank: ranks.get(normSymbol(s)) ?? null,
      shares: c.shares?.data ?? null,
      filings: c.filings?.data ?? null,
      shortVol: sv ? { share: sv.share, from: sv.from, to: sv.to } : null,
      catalyst: day ? catalystWithin10(day, lite, read.has(s), null) : null,
      next: day ? nextCompanyEvent(day, lite) : null,
      optionsTop: null,
    });
    const have = out.get(s);
    if (have) {
      // On both lists: the board's chart read stands; the Under $10 context adds shares, dilution and short volume.
      const merged = squeezeRow({ ...f, inputs: { ...have.inputs, catalyst: have.inputs.catalyst ?? f.inputs.catalyst }, close: have.price, closeDay: have.day, options: have.inputs.optionsHot == null ? null : { label: "", topFifth: have.inputs.optionsHot } }, have.name);
      out.set(s, { ...merged, lists: ["explosive", "under10"], vwap: have.vwap, chg: have.chg, ss: have.ss ?? null, sr: have.sr ?? null });
      if (!ignition.get(s)?.ig) ignition.set(s, { ig: digestIgnition(d), chart: "Under $10 chart digest" });
    } else {
      const ret1 = d?.ret1 ?? null;
      out.set(s, { ...squeezeRow(f, null), lists: ["under10"], vwap: [null, null, null], chg: ret1, ss: digestSessions(d) });
      ignition.set(s, { ig: digestIgnition(d), chart: "Under $10 chart digest" });
    }
  }
  if (si) for (const r of out.values()) if (!r.name) r.name = si.names.get(normSymbol(r.s)) ?? null;
  const rows = [...out.values()];
  const day = board?.day ?? null;
  // Volatility pauses in the last 5 sessions (the halts store; context only).
  let pauses: Map<string, Array<{ day: string; code: string }>> | null = null;
  if (day) {
    let from = day;
    for (let k = 0; k < 4; k++) from = previousSession(from);
    try {
      const hs = await sql<{ subject: string; slot: string; code: string | null }>`select subject, slot, detail->>'code' as code from estimates where kind = ${"halt"} and slot >= ${from} and slot < ${`${nextSession(day)}`}`;
      pauses = new Map();
      for (const h of hs) {
        const k = h.subject.toUpperCase();
        const xs = pauses.get(k) ?? [];
        xs.push({ day: h.slot.slice(0, 10), code: h.code ?? "" });
        pauses.set(k, xs);
      }
    } catch {
      pauses = null;
    }
  }
  for (const r of rows) {
    const ig = ignition.get(r.s);
    r.v2 = v2Of({ row: r, siRow: si?.rows[normSymbol(r.s)] ?? null, prior: si?.prior ?? null, ignition: ig?.ig ?? null, chart: ig?.chart ?? null, threshold, shortVol, pauses: pauses ? pauses.get(r.s.toUpperCase()) ?? [] : null });
    r.v3 = v3Of(r, si?.rows[normSymbol(r.s)] ?? null, closes21.get(r.s) ?? null);
  }
  if (!si?.prior) notes.push("Squeeze-v2: the FINRA report before is not stored, so days-to-cover change is not read.");
  // The watch before: the last stored view from a different day (kept forward until the day changes).
  const watchBefore = prev && prev.day && prev.day !== day ? { day: prev.day, symbols: prev.rows.filter((r) => r.watch).map((r) => r.s) } : (prev?.watchBefore ?? { day: null, symbols: [] });
  return {
    version: VERSION,
    day,
    builtAt: now.toISOString(),
    siDate: si?.meta.date ?? null,
    siFirstSeen: si?.meta.firstSeen ?? null,
    siStocks: ranks.size,
    rows,
    watchBefore,
    sources: { board: board?.builtAt ?? null, under10: ctx ? "cheap-context" : null, catalysts: next?.at ?? null, threshold: threshold?.at ?? null, shortVol: shortVol?.at ?? null, priorSi: si?.prior?.date ?? null },
    notes,
  };
}

/** The due time of a record: after the 20th session's close, with a session's slack. */
export function dueAt(day: string): string {
  let d = day;
  for (let k = 0; k < FWD.horizon + 1; k++) d = nextSession(d);
  return `${d}T21:00:00.000Z`;
}

/** The forward record for session D: every scored stock whose chart parts are for D. */
export function watchDayOf(view: SqueezeView, now: Date): WatchDay | null {
  if (!view.day) return null;
  const scored: WatchDay["scored"] = [];
  const notScored: Record<string, number> = {};
  const why = (k: string) => (notScored[k] = (notScored[k] ?? 0) + 1);
  for (const r of view.rows) {
    if (r.day !== view.day) why("chart not for this session");
    else if (r.price == null) why("no close");
    else if (r.score == null) why(r.si ? "a part was not read" : "no FINRA row");
    else scored.push([r.s, Math.round(r.score * 1e4) / 1e4, r.watch ? 1 : 0, r.price]);
  }
  return { day: view.day, version: VERSION, writtenAt: now.toISOString(), scored: scored.sort((a, b) => (a[0] < b[0] ? -1 : 1)), notScored };
}

/** Squeeze-v2's forward record for session D: every stock scored by both versions, with v1's frozen UP10_5 chance and v2's four frozen chances. Null before the history file is scored. */
export function v2DayOf(view: SqueezeView, now: Date): V2Day | null {
  if (!view.day || squeezeV2History.status !== "scored") return null;
  const scored: V2Day["scored"] = [];
  const notScored: Record<string, number> = {};
  const why = (k: string) => (notScored[k] = (notScored[k] ?? 0) + 1);
  for (const r of view.rows) {
    const v2 = r.v2 ?? null;
    const ps = v2 ? frozenV2(v2.p, squeezeV2History) : null;
    if (r.day !== view.day) why("chart not for this session");
    else if (r.price == null) why("no close");
    else if (r.score == null) why(r.si ? "a v1 part was not read" : "no FINRA row");
    else if (!v2 || !ps || !v2.badge) why("a v2 part was not read");
    else scored.push([r.s, Math.round(v1Up10(r.score) * 1e6) / 1e6, ps[0], ps[1], ps[2], ps[3], v2.badge, r.price]);
  }
  const fits = squeezeV2History.targets.map((t) => t.lastFit?.month ?? "–").join(",");
  return { day: view.day, version: V2_VERSION, writtenAt: now.toISOString(), fits, scored: scored.sort((a, b) => (a[0] < b[0] ? -1 : 1)), notScored };
}

/** Squeeze-v3's parts of one built row (its v2 parts, the FINRA row, the short-volume trend and 21 closes). */
export function v3Of(r: SqueezeViewRow, siRow: DateRows[string] | null, closes: readonly number[] | null): { p: V3Parts | null; missing: string[] } | null {
  const v2 = r.v2;
  if (!v2) return null;
  const split = siRow ? siRow[5].includes("S") : false;
  const { parts, missing } = v3Parts({
    dtcRank: r.inputs.dtcRank,
    shares: siRow && !split ? siRow[0] : null,
    previous: siRow && !split ? siRow[1] : null,
    dtc: r.si?.daysToCover ?? null,
    dtcBefore: v2.dtcBefore,
    sv: v2.sv,
    closes,
    brk20: v2.p.brk20,
    gap10: v2.p.gap10,
    up3: v2.p.up3,
    rvol2in5: v2.p.rvol2in5,
    catalyst: v2.p.catalyst,
  });
  return { p: parts, missing };
}

/** Squeeze-v3's forward record for session D: every stock with all sixteen parts read, with its frozen P(up | 25% move). Null before the history file is scored. */
export function v3DayOf(view: SqueezeView, now: Date): V3Day | null {
  if (!view.day || squeezeV3History.status !== "scored" || !squeezeV3History.fit) return null;
  const scored: V3Day["scored"] = [];
  const notScored: Record<string, number> = {};
  const why = (k: string) => (notScored[k] = (notScored[k] ?? 0) + 1);
  for (const r of view.rows) {
    const p = r.v3?.p ? frozenV3(r.v3.p, squeezeV3History) : null;
    if (r.day !== view.day) why("chart not for this session");
    else if (r.price == null) why("no close");
    else if (p == null) why("a v3 part was not read");
    else scored.push([r.s, p, r.price]);
  }
  return { day: view.day, version: V3_VERSION, writtenAt: now.toISOString(), fit: squeezeV3History.fit.month, base: squeezeV3History.fit.base, scored: scored.sort((a, b) => (a[0] < b[0] ? -1 : 1)), notScored };
}

/** The due time of a v3 record: after the 10th session's close, with a session's slack. */
export function dueAtV3(day: string): string {
  let d = day;
  for (let k = 0; k < 11; k++) d = nextSession(d);
  return `${d}T21:00:00.000Z`;
}

/**
 * sig3: the view a session's records are built from. The page's view when its FINRA report was first seen by the
 * session's close (most sessions); else the same build from the reports seen by then.
 */
export async function recordViewOf(sql: Sql, view: SqueezeView, now: Date): Promise<SqueezeView> {
  const close = view.day ? sessionCloseMs(view.day) : null;
  const seen = view.siFirstSeen ? Date.parse(view.siFirstSeen) : NaN;
  if (close == null || !Number.isFinite(seen) || seen <= close) return view;
  return buildSqueezeView(sql, now, { siSeenBy: close });
}

export async function collectSqueezeWatch(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const view = await buildSqueezeView(sql, now);
  await kvSet(sql, VIEW_KEY, view);
  const events = view.day ? squeezeEvents(view.day, view.rows, view.watchBefore.symbols) : [];
  await kvSet(sql, ALERTS_KEY, { at: now.toISOString(), day: view.day, events });
  let rec = "";
  if (view.day && view.day >= FIRST_RECORD_DAY && now.toISOString() < `${nextSession(view.day)}${SHUTS_UTC}` && now.toISOString() >= `${view.day}T20:20:00.000Z`) {
    // audit26 (register 2026-12-26-audit26-squeeze-under10-chart-for-session): the records of D wait until the Under $10
    // context step has read every tracked chart after D settled, at most until D's close + 6 hours.
    const [cfRow] = await sql<{ cf: unknown }>`select value->'chartsFor' as cf from kv where key = ${CONTEXT_KEY}`;
    // No Under $10 context stored at all: no Under $10 row to wait for.
    const ready = !cfRow ? { ready: true, due: null, why: "no Under $10 context stored" } : recordsReady(cfRow.cf == null ? null : asJson<ChartsFor>(cfRow.cf), view.day, now.getTime());
    if (!ready.ready) rec = `; records for ${view.day} wait: ${ready.why}`;
    else {
      // sig3 (register 2026-12-23-sig3-squeeze-si-known-by-close): the records of D read only a FINRA report this site had
      // first seen by D's close; the page above keeps the newest. Each record names the report it read.
      const rv = await recordViewOf(sql, view, now);
      const si = { siDate: rv.siDate, siFirstSeen: rv.siFirstSeen, under10Due: ready.due };
      const day = watchDayOf(rv, now);
      if (day && day.scored.length) {
        const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, ${"day"}, ${day.day}, ${dueAt(day.day)}::timestamptz, ${day.scored.filter((x) => x[2] === 1).length}::float8, ${JSON.stringify({ ...day, ...si })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
        rec = res.length ? `; record for ${day.day} written (${day.scored.length} scored, ${day.scored.filter((x) => x[2] === 1).length} on the watch)` : "";
        // e2e4 (2026-12-25-e2e4-squeeze-chart-by-session): the same stocks' two chart parts counted by NYSE session, beside v1.
        // audit26: only in the run that wrote v1's record, so it holds exactly the stocks v1 stored (12-24's was written
        // a day later from the view rebuilt then: 313 rows against v1's 71).
        if (res.length) rec += await writeSessionsDay(sql, rv, day, now, { under10Due: ready.due }).catch((e) => `; session-counted parts: ${e instanceof Error ? e.message.slice(0, 80) : "not written"}`);
      }
      const d2 = view.day >= V2_FIRST_RECORD_DAY ? v2DayOf(rv, now) : null;
      if (d2 && d2.scored.length) {
        const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${V2_DAY_KIND}, ${"day"}, ${d2.day}, ${dueAt(d2.day)}::timestamptz, ${d2.scored.length}::float8, ${JSON.stringify({ ...d2, ...si })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
        if (res.length) rec += `; v2 record for ${d2.day} written (${d2.scored.length} scored)`;
      }
      const d3 = view.day >= V3_FIRST_RECORD_DAY ? v3DayOf(rv, now) : null;
      if (d3 && d3.scored.length) {
        const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${V3_DAY_KIND}, ${"day"}, ${d3.day}, ${dueAtV3(d3.day)}::timestamptz, ${d3.scored.length}::float8, ${JSON.stringify({ ...d3, ...si })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
        if (res.length) rec += `; v3 record for ${d3.day} written (${d3.scored.length} scored)`;
      }
    }
  }
  // sig4 (register 2026-12-24-sig4-si-change-forward): the short-interest change record, once per new FINRA report.
  rec += await (await import("./sig4/si-change.server.ts")).writeSiChange(sql, now).catch((e) => `; short-interest change record: ${e instanceof Error ? e.message : "not written"}`);
  const watch = view.rows.filter((r) => r.watch).length;
  return `squeeze watch ${view.day ?? "–"}: ${view.rows.length} rows, ${watch} on the watch, ${events.length} alert events${rec}${view.notes.length ? `; ${view.notes.join(" ")}` : ""}`;
}

/** e2e4: kind "squeeze-sessions-day", once per session (on conflict nothing), from the same view and stocks as v1's record. */
export async function writeSessionsDay(sql: Sql, view: SqueezeView, v1: WatchDay, now: Date, extra: { under10Due?: number | null } = {}): Promise<string> {
  const { SESSIONS_DAY_KIND, sessionsDayOf } = await import("./e2e4/squeeze-sessions.ts");
  const rec = sessionsDayOf(view, v1, now);
  if (!rec) return "";
  const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${SESSIONS_DAY_KIND}, ${"day"}, ${rec.day}, ${dueAt(rec.day)}::timestamptz, ${rec.counts.rows}::float8, ${JSON.stringify({ ...rec, siDate: view.siDate, siFirstSeen: view.siFirstSeen, ...extra })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
  return res.length ? `; session-counted parts for ${rec.day} written (${rec.counts.rows} rows, above20 differs on ${rec.counts.above20.differ}, up5 on ${rec.counts.up5.differ}${rec.counts.rvol2 ? `, rvol2 on ${rec.counts.rvol2.differ}` : ""}${rec.counts.missing55 ? `; ${rec.counts.missing55.withGap} of ${rec.counts.missing55.read} board rows miss a session in their last 55` : ""})` : "";
}

// ------------------------------------------------------------------ the grader

type GradeStage = { days: string[]; todo: string[]; labels: Record<string, Record<string, number[]>>; startedAt: string };

/** The four labels after `day` from a daily close series; null when the 20 sessions are not covered. */
export function labelsAfterDay(days: readonly string[], closes: readonly number[], day: string): [0 | 1, 0 | 1, 0 | 1, 0 | 1] | null {
  const i = days.indexOf(day);
  if (i < 0 || i + FWD.horizon > closes.length - 1) return null;
  const out = TARGETS.map((t) => {
    for (let k = i + 1; k <= i + t.h; k++) {
      const r = closes[k] / closes[i] - 1;
      if (t.move >= 0 ? r >= t.move : r <= t.move) return 1;
    }
    return 0;
  });
  return out as [0 | 1, 0 | 1, 0 | 1, 0 | 1];
}

type GradeOpts = { now?: Date; budgetMs?: number; fetch?: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>; pauseMs?: number };

/**
 * Grades due records of one kind (v1 "squeeze-watch-day" or v2 "squeeze-v2-day"): reads the scored symbols' closes
 * through the Explosive board's Yahoo spark reader (its refusal records honoured and written), keeps a stage in kv
 * between runs, and writes each record's four labels once every symbol was tried. Both kinds share this code.
 */
async function gradeRecords(sql: Sql, cfg: { kind: string; firstDay: string; stageKey: string; label?: (days: readonly string[], closes: readonly number[], day: string) => number[] | null }, opts: GradeOpts): Promise<{ graded: number; closed: number; note: string }> {
  const label = cfg.label ?? labelsAfterDay;
  const now = opts.now ?? new Date();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 20_000);
  const { spark, yahooStop, Refused, YAHOO_REFUSAL_KEY } = await import("./explosive-board.server.ts");
  const fetcher = opts.fetch ?? ((url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => fetch(url, init));
  const due = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${cfg.kind} and slot >= ${cfg.firstDay} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 3`;
  let graded = 0;
  let closed = 0;
  let note = "";
  if (due.length) {
    const recs = due.map((d) => ({ id: d.id, rec: asJson<{ day: string; scored: Array<[string, ...unknown[]]> }>(d.detail) }));
    const days = recs.map((r) => r.rec.day);
    let gs = await kvGet<GradeStage>(sql, cfg.stageKey);
    if (!gs || gs.days.join() !== days.join()) {
      const syms = new Set<string>();
      for (const { rec } of recs) for (const [s] of rec.scored) syms.add(s);
      gs = { days, todo: [...syms].sort(), labels: {}, startedAt: now.toISOString() };
    }
    const stop = await yahooStop(sql, now.getTime());
    if (stop) note = `; grading paused: ${stop}`;
    else {
      while (gs.todo.length && Date.now() < until) {
        const chunk = gs.todo.slice(0, 20);
        try {
          const got = await spark(fetcher, chunk);
          for (const s of chunk) {
            const ser = got.get(s);
            gs.labels[s] = {};
            for (const d of days) {
              const l = ser ? label(ser.days, ser.closes, d) : null;
              if (l) gs.labels[s][d] = l;
            }
          }
        } catch (e) {
          if (e instanceof Refused) {
            await kvSet(sql, YAHOO_REFUSAL_KEY, { host: "query1.finance.yahoo.com", status: e.status, at: now.toISOString() });
            note = `; grading stopped: ${e.message}`;
            break;
          }
          for (const s of chunk) gs.labels[s] ??= {};
        }
        gs.todo = gs.todo.slice(chunk.length);
        await new Promise((r) => setTimeout(r, opts.pauseMs ?? 1000));
      }
    }
    await kvSet(sql, cfg.stageKey, gs);
    if (!gs.todo.length) {
      for (const { id, rec } of recs) {
        const labels: Record<string, number[]> = {};
        let missing = 0;
        for (const [s] of rec.scored) {
          const l = gs.labels[s]?.[rec.day];
          if (l) labels[s] = l;
          else missing++;
        }
        const nothing = rec.scored.length > 0 && missing === rec.scored.length;
        const giveUp = new Date(Date.parse(`${rec.day}T00:00:00Z`) + FWD.giveUpDays * 86400_000).toISOString();
        if (nothing && now.toISOString() < giveUp) continue;
        const out = { gradedAt: now.toISOString(), labels, missing };
        await sql`update estimates set graded_at = now(), hit = ${null}, outcome = ${JSON.stringify(nothing ? { noPrice: true } : out)}::jsonb where id = ${id} and graded_at is null`;
        if (nothing) closed++;
        else graded++;
      }
      await sql`delete from kv where key = ${cfg.stageKey}`;
    }
  }
  return { graded, closed, note };
}

export async function gradeSqueezeWatch(sql: Sql, opts: GradeOpts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const { graded, closed, note } = await gradeRecords(sql, { kind: DAY_KIND, firstDay: FIRST_RECORD_DAY, stageKey: GRADE_STAGE_KEY }, opts);
  const tally = await refreshTally(sql, now);
  return `squeeze watch graded ${graded}${closed ? `, ${closed} closed without prices` : ""}${note}; ${tally.verdict.toLowerCase()} (${tally.counted} counted sessions)`;
}

/** Squeeze-v2's forward record (2026-12-07-squeeze-v2-forward): the same grader, its own kind and stage. */
export async function gradeSqueezeV2(sql: Sql, opts: GradeOpts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const { graded, closed, note } = await gradeRecords(sql, { kind: V2_DAY_KIND, firstDay: V2_FIRST_RECORD_DAY, stageKey: V2_GRADE_STAGE_KEY }, opts);
  const tally = await refreshV2Tally(sql, now);
  return `squeeze v2 graded ${graded}${closed ? `, ${closed} closed without prices` : ""}${note}; ${tally.verdict.toLowerCase()} (${tally.counted} counted sessions)`;
}

/** Squeeze-v3's forward record (2026-12-08-squeeze-v3-forward): the same grader and reader, 10-session up/down labels. */
export async function gradeSqueezeV3(sql: Sql, opts: GradeOpts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const { graded, closed, note } = await gradeRecords(sql, { kind: V3_DAY_KIND, firstDay: V3_FIRST_RECORD_DAY, stageKey: V3_GRADE_STAGE_KEY, label: v3LabelsAfterDay }, opts);
  const tally = await refreshV3Tally(sql, now);
  return `squeeze v3 graded ${graded}${closed ? `, ${closed} closed without prices` : ""}${note}; ${tally.verdict.toLowerCase()} (${tally.big} big movers graded)`;
}

export async function refreshV3Tally(sql: Sql, now: Date): Promise<V3Tally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${V3_DAY_KIND} and slot >= ${V3_FIRST_RECORD_DAY} order by slot`;
  const days = rows.map((r) => {
    const o = r.outcome == null ? null : asJson<V3Outcome & { noPrice?: boolean }>(r.outcome);
    return { rec: asJson<V3Day>(r.detail), out: o && !o.noPrice ? o : null };
  });
  const fresh = v3Tally(days, nyTallyDay(now));
  const tally = await keepVerdict(sql, fresh.registerId, fresh, (x) => x.verdict !== "COLLECTING");
  await kvSet(sql, V3_TALLY_KEY, tally);
  return tally;
}

export async function refreshV2Tally(sql: Sql, now: Date): Promise<V2Tally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${V2_DAY_KIND} and slot >= ${V2_FIRST_RECORD_DAY} order by slot`;
  const days = rows.map((r) => {
    const o = r.outcome == null ? null : asJson<V2Outcome & { noPrice?: boolean }>(r.outcome);
    return { rec: asJson<V2Day>(r.detail), out: o && !o.noPrice ? o : null };
  });
  const fresh = v2Tally(days, nyTallyDay(now));
  const tally = await keepVerdict(sql, fresh.registerId, fresh, (x) => x.verdict !== "COLLECTING");
  await kvSet(sql, V2_TALLY_KEY, tally);
  return tally;
}

export async function refreshTally(sql: Sql, now: Date): Promise<WatchTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY_KIND} and slot >= ${FIRST_RECORD_DAY} order by slot`;
  const days = rows.map((r) => {
    const o = r.outcome == null ? null : asJson<WatchOutcome & { noPrice?: boolean }>(r.outcome);
    return { rec: asJson<WatchDay>(r.detail), out: o && !o.noPrice ? o : null };
  });
  const fresh = watchTally(days, nyTallyDay(now));
  const tally = await keepVerdict(sql, fresh.registerId, fresh, (x) => x.verdict !== "COLLECTING");
  await kvSet(sql, TALLY_KEY, tally);
  return tally;
}

// ------------------------------------------------------------------ loaders (one query each)

export async function readSqueezeView(sql: Sql): Promise<SqueezeLoad> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${VIEW_KEY}, ${TALLY_KEY}, ${V2_TALLY_KEY}, ${V3_TALLY_KEY})`;
  const by = new Map(rows.map((r) => [r.key, r.value]));
  return { view: by.has(VIEW_KEY) ? asJson<SqueezeView>(by.get(VIEW_KEY)) : null, tally: by.has(TALLY_KEY) ? asJson<WatchTally>(by.get(TALLY_KEY)) : null, v2tally: by.has(V2_TALLY_KEY) ? asJson<V2Tally>(by.get(V2_TALLY_KEY)) : null, v3tally: by.has(V3_TALLY_KEY) ? asJson<V3Tally>(by.get(V3_TALLY_KEY)) : null };
}

/** One stock's row for its page: the stored view's row when it has one; otherwise FINRA and catalysts only (no chart). */
export async function readSqueezeFor(sql: Sql, symbolIn: string): Promise<{ row: SqueezeViewRow | null; siDate: string | null; day: string | null }> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const [row] = await sql<{ r: unknown; si: string | null; day: string | null }>`
    select (select e from jsonb_array_elements(value->'rows') as x(e) where e->>'s' = ${symbol} limit 1) as r, value->>'siDate' as si, value->>'day' as day
    from kv where key = ${VIEW_KEY}`;
  if (row?.r) return { row: asJson<SqueezeViewRow>(row.r), siDate: row.si, day: row.day };
  const si = await (await import("./short-interest.server.ts")).newestStoredRows(sql);
  if (!si) return { row: null, siDate: null, day: row?.day ?? null };
  const k = normSymbol(symbol);
  const r = si.rows[k];
  if (!r) return { row: null, siDate: si.meta.date, day: row?.day ?? null };
  const next = await kvGet<NextStore>(sql, CATALYST_KEY);
  const day = row?.day ?? next?.day ?? null;
  const lite = next?.recs[symbol];
  const f = factsOf({ symbol, day, close: null, chart: null, si: { row: r, date: si.meta.date }, rank: dtcRanks(si.rows).get(k) ?? null, shares: null, filings: null, shortVol: null, catalyst: day ? catalystWithin10(day, lite, (next?.read ?? []).includes(symbol), null) : null, next: day ? nextCompanyEvent(day, lite) : null, optionsTop: null });
  return { row: { ...squeezeRow(f, si.names.get(k) ?? null), lists: [], vwap: [null, null, null], chg: null }, siDate: si.meta.date, day };
}

export { FORWARD_ID, WATCH_MIN, V2_FORWARD_ID };
