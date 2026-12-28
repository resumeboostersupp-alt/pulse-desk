// The Swing setups tab's nightly list and its forward record (swing round, 2026-12-08; register
// 2026-12-08-swing-setups-forward).
//
// "swing setups" (collector step, after the scan): from the store, every scanned stock's closes are run through the
// five families' close-only parts (swing-rules.ts closeTrigger). Only the stocks those closes trigger get one Yahoo v8
// daily chart (3 months) through politeFetch, for ATR, 20-day dollar volume and the volume / open / range parts; SPY's
// 1-year chart is read once a session for M, RS, the backdrop and the grader. The reads carry over between runs in a
// kv stage, so a heavy day finishes over several runs; the list is published (and the session's forward record written,
// before any later close exists) once every stock was tried, or at 13:00 UTC on the next session at the latest.
// Any Yahoo refusal on record (the Explosive board's and the other Yahoo readers' refusal keys) pauses the reads for a
// day; a refusal here is written under its own key, which those readers honour too.
//
// "grade swing setups": from the store only (screen_days closes and the kept SPY closes), after each record's longest
// window; the same trade rules as the history test.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { nextSession } from "./nyse-calendar.ts";
import { politeFetch } from "./polite-fetch.ts";
import { FAMILIES, type FamilyId } from "./swing-rules.ts";
import { GIVE_UP_DAYS, judgeRow, ungradedNote, type Ungraded } from "./swing-grade.ts";
import { splitFactsFor } from "./swing-grade.server.ts";
import {
  FIRST_RECORD_DAY,
  FORWARD_ID,
  barsFromChart,
  candidatesFrom,
  gradeRow,
  prefilter,
  regimeOf,
  stillOpen,
  tallyOf,
  windowEnd,
  type Candidate,
  type GradedRow,
  type RecordRow,
  type SwingDay,
  type SwingOutcome,
  type SwingTally,
  type SwingView,
} from "./swing.ts";

export const VIEW_KEY = "swing-today";
export const STAGE_KEY = "swing-stage";
export const TALLY_KEY = "swing-tally";
export const SPY_KEY = "swing-spy";
export const REFUSAL_KEY = "swing-yahoo-refusal";
export const DAY_KIND = "swing-setups-day";
const YAHOO = "query1.finance.yahoo.com";
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSED = new Set([403, 418, 429, 451]);
/** The most chart reads one run makes (the rest carry over to the next run). */
export const READS_PER_RUN = 120;
const MAX_HOLD = Math.max(...FAMILIES.map((f) => f.hold));

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

type Stage = {
  day: string;
  startedAt: string;
  todo: string[];
  hits: Record<string, FamilyId[]>;
  rows: Candidate[];
  read: number;
  notRead: number;
  skippedOpen: number;
  shortHistory: Partial<Record<FamilyId, number>>;
  scanned: number;
  regime: SwingView["regime"];
  sectors: Record<string, number>;
  notes: string[];
};

export type FetchLike = (url: string, init: { headers: Record<string, string>; timeoutMs?: number }) => Promise<Response>;
type Market = { s: string; n: string; sec: string };
type Opts = { now?: Date; budgetMs?: number; fetch?: FetchLike; /** Tests pass a small universe; default src/lib/universe-data.ts. */ markets?: readonly Market[] };
const marketsOf = async (opts: Opts): Promise<readonly Market[]> => opts.markets ?? (await import("./universe-data.ts")).universe.markets;

class Refusal extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`${YAHOO} refused (${status})`);
    this.status = status;
  }
}

/** One daily chart. A refusal throws Refusal; anything else unreadable gives null. */
async function chart(fetcher: FetchLike, symbol: string, range: "3mo" | "1y"): Promise<ReturnType<typeof barsFromChart>> {
  const res = await fetcher(`https://${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`, { headers: HEADERS, timeoutMs: 8000 });
  if (REFUSED.has(res.status) || res.headers.get("cf-mitigated") === "challenge") throw new Refusal(res.status);
  if (!res.ok) return null;
  try {
    return barsFromChart(await res.json());
  } catch {
    return null;
  }
}

/** The next session's 13:00 UTC: the latest a session's list waits for unread charts. */
export function giveUpAt(day: string): string {
  return `${nextSession(day)}T13:00:00.000Z`;
}

/** A record is graded after its longest window (21 sessions after its day) has a stored close. */
export function dueAt(day: string): string {
  return `${nextSession(windowEnd(day, MAX_HOLD, nextSession))}T02:00:00.000Z`;
}

/** Median of finite numbers. */
const median = (xs: number[]) => {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

async function newStage(sql: Sql, day: string, fetcher: FetchLike, now: Date, markets: readonly Market[]): Promise<Stage | string> {
  const universe = { markets };
  const [have] = await sql<{ n: number }>`select count(*)::int as n from screen_days where day = ${day}::date`;
  if (Number(have?.n ?? 0) < universe.markets.length * 0.6) return `swing setups wait for the scan of ${day} (${have?.n ?? 0} of ${universe.markets.length} stored)`;
  const notes: string[] = [];
  // SPY: one chart a session; kept for the grader (merged with what was kept before).
  let spyMap: Map<string, number> | null = null;
  let spyCloses: number[] | null = null;
  const kept = await kvGet<{ days: string[]; closes: number[] }>(sql, SPY_KEY);
  const spyBars = await chart(fetcher, "SPY", "1y");
  if (spyBars) {
    const merged = new Map<string, number>((kept?.days ?? []).map((d, i) => [d, kept!.closes[i]]));
    spyBars.days.forEach((d, i) => merged.set(d, spyBars.close[i]));
    const days = [...merged.keys()].sort();
    await kvSet(sql, SPY_KEY, { days, closes: days.map((d) => merged.get(d)!), at: now.toISOString() });
    spyMap = new Map(days.filter((d) => d <= day).map((d) => [d, merged.get(d)!]));
    spyCloses = days.filter((d) => d <= day).map((d) => merged.get(d)!);
  } else notes.push("SPY's chart was not read, so the two families that compare with SPY (rebound, leader) were not checked.");
  // Every scanned stock's stored closes (about 290 sessions): the scan's own rows together with the long store the
  // scan fills from its two-year chart (closes-daily.server.ts, 2026-12-08; the scan's rows alone start 2026-11-04, so
  // the rules that need a year or 200 sessions had nothing to read). The grader keeps its registered basis.
  const union = await (await import("./closes-daily.server.ts")).loadUnion(sql, day);
  const rows = [...union.series].map(([symbol, x]) => ({ symbol, d: x.d, c: x.c }));
  const closesNote = (await import("./closes-daily.ts")).unionNote(union.report);
  if (closesNote) notes.push(`Stored closes${closesNote.slice("; stored closes".length)}.`);
  const info = new Map(universe.markets.map((m) => [m.s, m]));
  const hits: Record<string, FamilyId[]> = {};
  const shortHistory: Partial<Record<FamilyId, number>> = {};
  const forRegime: Array<{ close: number[] }> = [];
  const bySector = new Map<string, number[]>();
  const series = new Map<string, { d: string[]; c: number[] }>();
  let scanned = 0;
  for (const r of rows) {
    const d = (r.d ?? []).map((x) => String(x).slice(0, 10));
    const c = (r.c ?? []).map(Number);
    if (!d.length || d[d.length - 1] !== day || !info.has(r.symbol)) continue;
    scanned++;
    series.set(r.symbol, { d, c });
    forRegime.push({ close: c });
    const sec = info.get(r.symbol)!.sec || "Other";
    if (c.length > 20 && c[c.length - 21] > 0) bySector.set(sec, [...(bySector.get(sec) ?? []), c[c.length - 1] / c[c.length - 21] - 1]);
    const p = prefilter(c, d, spyMap);
    for (const f of p.short) shortHistory[f] = (shortHistory[f] ?? 0) + 1;
    if (p.hits.length) hits[r.symbol] = p.hits;
  }
  // The overlap rule: a trigger while an earlier one in the same stock and family is still open is skipped.
  let skippedOpen = 0;
  const prev = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${DAY_KIND} and slot >= ${new Date(Date.parse(`${day}T00:00:00Z`) - 45 * 86400_000).toISOString().slice(0, 10)} and slot < ${day} order by slot`;
  for (const p of prev) {
    const rec = asJson<SwingDay>(p.detail);
    for (const [s, fam, , atrValue] of rec.rows) {
      if (!hits[s]?.includes(fam)) continue;
      const ser = series.get(s);
      const hold = FAMILIES.find((f) => f.id === fam)!.hold;
      if (ser && stillOpen(rec.day, atrValue, hold, ser.d, ser.c, day)) {
        hits[s] = hits[s].filter((f) => f !== fam);
        skippedOpen++;
      }
    }
  }
  for (const s of Object.keys(hits)) if (!hits[s].length) delete hits[s];
  const sectors: Record<string, number> = {};
  for (const [sec, xs] of bySector) {
    const m = median(xs);
    if (m != null) sectors[sec] = Math.round(m * 1e4) / 1e4;
  }
  return {
    day,
    startedAt: now.toISOString(),
    todo: Object.keys(hits).sort(),
    hits,
    rows: [],
    read: 0,
    notRead: 0,
    skippedOpen,
    shortHistory,
    scanned,
    regime: regimeOf(forRegime, spyCloses),
    sectors,
    notes,
  };
}

/** The nightly list (collector step "swing setups"). */
export async function collectSwing(sql: Sql, opts: Opts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 30_000);
  const fetcher: FetchLike = opts.fetch ?? ((url, init) => politeFetch(url, init));
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return "swing setups: no scan stored yet";
  const view = await kvGet<SwingView>(sql, VIEW_KEY);
  if (view?.day === day && view.complete) return `swing setups done for ${day}`;
  const { yahooStop } = await import("./explosive-board.server.ts");
  const stop = await yahooStop(sql, now.getTime());
  let stage = await kvGet<Stage>(sql, STAGE_KEY);
  if (!stage || stage.day !== day) {
    if (stop) return `swing setups paused: ${stop}`;
    let made: Stage | string;
    try {
      made = await newStage(sql, day, fetcher, now, await marketsOf(opts));
    } catch (e) {
      if (e instanceof Refusal) {
        await kvSet(sql, REFUSAL_KEY, { host: YAHOO, status: e.status, at: now.toISOString() });
        return `swing setups stopped: ${e.message}`;
      }
      throw e;
    }
    if (typeof made === "string") return made;
    stage = made;
  }
  const info = new Map((await marketsOf(opts)).map((m) => [m.s, m]));
  const next = await kvGet<{ recs: Record<string, { e?: [string, string, number] }>; read: string[] }>(sql, "catalysts-next");
  const earnRead = new Set(next?.read ?? []);
  const spyKept = await kvGet<{ days: string[]; closes: number[] }>(sql, SPY_KEY);
  const spyMap = spyKept ? new Map(spyKept.days.map((d, i) => [d, spyKept.closes[i]])) : null;
  let note = "";
  let reads = 0;
  if (stop) note = `; reads paused: ${stop}`;
  else {
    while (stage.todo.length && Date.now() < until && reads < READS_PER_RUN) {
      const s = stage.todo[0];
      reads++;
      try {
        const bars = await chart(fetcher, s, "3mo");
        stage.todo.shift();
        if (!bars) {
          stage.notRead++;
          continue;
        }
        stage.read++;
        const m = info.get(s);
        const got = candidatesFrom({ symbol: s, name: m?.n ?? s, sector: m?.sec ?? "", fams: stage.hits[s] ?? [], bars, day, spy: spyMap, earnDate: next?.recs?.[s]?.e?.[0] ?? null, earnRead: earnRead.has(s), next: nextSession });
        stage.rows.push(...got.rows);
      } catch (e) {
        if (e instanceof Refusal) {
          await kvSet(sql, REFUSAL_KEY, { host: YAHOO, status: e.status, at: now.toISOString() });
          note = `; reads stopped: ${e.message}`;
          break;
        }
        stage.todo.shift();
        stage.notRead++;
      }
    }
  }
  // Swing round 2's step shares this step's cap of READS_PER_RUN charts a run: it reads only what is left (swing2.server.ts).
  await kvSet(sql, "swing-run-reads", { at: now.toISOString(), n: reads });
  const complete = stage.todo.length === 0 || now.toISOString() >= giveUpAt(day);
  const out: SwingView = {
    day,
    builtAt: now.toISOString(),
    complete,
    scanned: stage.scanned,
    prefiltered: Object.keys(stage.hits).length,
    read: stage.read,
    notRead: stage.notRead + (complete ? stage.todo.length : 0),
    shortHistory: stage.shortHistory,
    skippedOpen: stage.skippedOpen,
    candidates: [...stage.rows].sort((a, b) => (a.fam === b.fam ? b.dv - a.dv : FAMILIES.findIndex((f) => f.id === a.fam) - FAMILIES.findIndex((f) => f.id === b.fam))),
    regime: stage.regime,
    sectors: stage.sectors,
    notes: stage.notes,
  };
  await kvSet(sql, VIEW_KEY, out);
  let rec = "";
  if (complete) {
    if (day >= FIRST_RECORD_DAY && out.candidates.length) {
      const detail: SwingDay = { day, version: 1, writtenAt: now.toISOString(), rows: out.candidates.map((c): RecordRow => [c.s, c.fam, c.close, Math.round(c.atr * 1e6) / 1e6, c.sec]), skippedOpen: out.skippedOpen, notRead: out.notRead };
      const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, ${"day"}, ${day}, ${dueAt(day)}::timestamptz, ${out.candidates.length}::float8, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      if (res.length) rec = `; record for ${day} written (${out.candidates.length})`;
    }
    await sql`delete from kv where key = ${STAGE_KEY}`;
  } else await kvSet(sql, STAGE_KEY, stage);
  return `swing setups ${day}: ${out.candidates.length} candidates from ${out.prefiltered} triggered closes (${out.read} charts read, ${stage.todo.length} to go)${rec}${note}`;
}

/** The forward record's grader (collector step "grade swing setups"): store only. */
export async function gradeSwing(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const due = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${DAY_KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 60`;
  const spyKept = await kvGet<{ days: string[]; closes: number[] }>(sql, SPY_KEY);
  const spy = new Map((spyKept?.days ?? []).map((d, i) => [d, spyKept!.closes[i]]));
  let graded = 0;
  let open = 0;
  let waiting = 0;
  const left: Ungraded[] = [];
  // A session kept open for a waiting row is looked at again each run, so the read is not capped at the 5 oldest
  // (they would block every newer session); the clock bounds it instead.
  const stopAt = Date.now() + 8_000;
  for (const d of due) {
    if (Date.now() >= stopAt) break;
    const rec = asJson<SwingDay>(d.detail);
    const syms = [...new Set(rec.rows.map((r) => r[0]))];
    const until = new Date(Date.parse(`${rec.day}T00:00:00Z`) + 50 * 86400_000).toISOString().slice(0, 10);
    const series = await sql<{ symbol: string; d: string[]; c: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(close order by day) as c
      from screen_days where symbol = any(${syms}::text[]) and day >= ${rec.day}::date and day <= ${until}::date group by symbol`;
    const by = new Map(series.map((r) => [r.symbol, { d: r.d.map((x) => String(x).slice(0, 10)), c: r.c.map(Number) }]));
    const facts = await splitFactsFor(sql, syms, rec.day, until);
    // A row waits until its own window is stored; a session closes only when no row is waiting (swing-grade.ts).
    const pastGiveUp = now.toISOString() >= new Date(Date.parse(`${rec.day}T00:00:00Z`) + GIVE_UP_DAYS * 86400_000).toISOString();
    const trades: GradedRow[] = [];
    const ungraded: Ungraded[] = [];
    let waitingHere = 0;
    for (const row of rec.rows) {
      const ser = by.get(row[0]);
      const v = judgeRow({ recDay: rec.day, days: ser?.d ?? [], closes: ser?.c ?? [], atr: row[3], hold: FAMILIES.find((f) => f.id === row[1])?.hold, spy, facts: facts.get(row[0]), pastGiveUp });
      const g = v.state === "graded" ? gradeRow(row, ser!.d, ser!.c, spy) : null;
      if (g) trades.push(g);
      else if (v.state === "wait") waitingHere++;
      else ungraded.push([row[0], row[1], v.state === "graded" ? "no grade from its stored closes" : v.why]);
    }
    if (waitingHere) {
      waiting += waitingHere;
      open++;
      continue;
    }
    const out: SwingOutcome = { gradedAt: now.toISOString(), trades, missing: ungraded.length, ungraded };
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(out)}::jsonb where id = ${d.id} and graded_at is null`;
    graded++;
    left.push(...ungraded);
  }
  const tally = await refreshTally(sql, now);
  return `swing setups graded ${graded} session${graded === 1 ? "" : "s"}${open ? `; ${open} due session${open === 1 ? "" : "s"} kept open for ${waiting} row${waiting === 1 ? "" : "s"} whose window is not stored yet` : ""}${ungradedNote(left)}; ${tally.graded} trades graded of ${tally.written} written`;
}

export async function refreshTally(sql: Sql, now: Date): Promise<SwingTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY_KIND} order by slot`;
  const tally = tallyOf(rows.map((r) => ({ rec: asJson<SwingDay>(r.detail), out: r.outcome == null ? null : asJson<SwingOutcome>(r.outcome) })), now.toISOString().slice(0, 10));
  // algo12: each family is judged once; its first verdict stands.
  for (const [i, f] of tally.families.entries()) tally.families[i] = await keepVerdict(sql, `${FORWARD_ID}#${f.id}`, f, (x) => x.status !== "running");
  await kvSet(sql, TALLY_KEY, tally);
  return tally;
}

// ------------------------------------------------------------------ loaders

/** One row of the track record: a written candidate and, once graded, how its trade ended. */
export type TrackRow = { day: string; s: string; fam: FamilyId; close: number; status: "open" | "graded" | "no close"; exitDay?: string; how?: "T" | "S" | "W"; netR?: number; excess?: number; /** Why a row of a closed session has no grade (records closed from 2026-12-09). */ why?: string };
export type SwingLoad = { view: SwingView | null; tally: SwingTally | null; track: TrackRow[]; trackDays: number };

/** The tab's one read: the list, the tally and the last 60 written sessions of the record. */
export async function readSwing(sql: Sql): Promise<SwingLoad> {
  const kv = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${VIEW_KEY}, ${TALLY_KEY})`;
  const by = new Map(kv.map((r) => [r.key, r.value]));
  const recs = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY_KIND} order by slot desc limit 60`;
  const track: TrackRow[] = [];
  for (const r of recs) {
    const rec = asJson<SwingDay>(r.detail);
    const out = r.outcome == null ? null : asJson<SwingOutcome>(r.outcome);
    const g = new Map((out?.trades ?? []).map((t) => [`${t[0]}|${t[1]}`, t]));
    const why = new Map((out?.ungraded ?? []).map((u) => [`${u[0]}|${u[1]}`, u[2]]));
    for (const [s, fam, close] of rec.rows) {
      const t = g.get(`${s}|${fam}`);
      track.push(t ? { day: rec.day, s, fam, close, status: "graded", exitDay: t[3], how: t[4], netR: t[6], excess: t[8] } : out ? { day: rec.day, s, fam, close, status: "no close", why: why.get(`${s}|${fam}`) } : { day: rec.day, s, fam, close, status: "open" });
    }
  }
  return { view: by.has(VIEW_KEY) ? asJson<SwingView>(by.get(VIEW_KEY)) : null, tally: by.has(TALLY_KEY) ? asJson<SwingTally>(by.get(TALLY_KEY)) : null, track, trackDays: recs.length };
}

export type SwingFor = { symbol: string; days: string[]; closes: number[]; shortInterest: { pctOut: number | null; date: string | null } | null };

/** A candidate's drawer: its last 90 stored closes and its short interest on file (store only). */
export async function readSwingFor(sql: Sql, symbol: string): Promise<SwingFor> {
  // pipeline7: on today's share basis, and from the long store too (the scan's own rows began in November 2026).
  const [top] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days where symbol = ${symbol}`;
  const to = top?.day ? String(top.day).slice(0, 10) : null;
  const { closeSeries } = await import("./close-series.server.ts");
  const rows = to ? (await closeSeries(sql, symbol, new Date(Date.parse(`${to}T00:00:00Z`) - 140 * 86_400_000).toISOString().slice(0, 10), to)).slice(-90) : [];
  let shortInterest: SwingFor["shortInterest"] = null;
  try {
    const { readSqueezeFor } = await import("./squeeze.server.ts");
    const r = await readSqueezeFor(sql, symbol);
    if (r.row) shortInterest = { pctOut: r.row.siPctOut ?? null, date: r.siDate };
  } catch {
    shortInterest = null;
  }
  return { symbol, days: rows.map((r) => String(r.day).slice(0, 10)), closes: rows.map((r) => Number(r.close)), shortInterest };
}
