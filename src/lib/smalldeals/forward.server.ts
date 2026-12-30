// Small-company deals: the forward test's store parts (smalldeals-4; register 2026-12-14-smalldeals-forward; migration
// 0128 small_deal_entries). Store only: no outside host is asked anywhere in this file.
//
//   writeEntries   called by the "small deal prices" step (house lane; no new collector step): each stored deal accepted
//                  from FORWARD_FROM gets one insert-only row in small_deal_entries once its entry session's close is
//                  stored (or once it is clear it never will be).
//   loadForward    the tab's read: counts only (entered, graded per arm and horizon) and the verdict once judged.
//   judgeForward   /api/jobs?mode=smalldeals-judge (smalldeals-backfill.yml, once a day): writes the verdict ONCE when
//                  the register's judging point is reached; never rewrites it.
import { lateAcceptedSql, trueAcceptedSql } from "../filings/clock.ts";
import { RIGHT_CLOCK_FROM } from "../filings/right-clock-records.ts";
import { BENCHMARKS } from "./band.ts";
import type { DealClass } from "./classify.ts";
import {
  FORWARD_FROM, HORIZONS, VERDICT_KEY, finalSession, gradeAt, planEntries, progressOf, readyToJudge, sessionsAfter, subsetReading, summarise, verdictOf,
  type AlsoReported, type Arm, type Close, type Entry, type EntryStatus, type ForwardVerdict, type GradedRow, type Progress, type Split,
} from "./forward.ts";
import { previousSession } from "../nyse-calendar.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const day10 = (x: unknown): string => (x instanceof Date ? x.toISOString().slice(0, 10) : String(x ?? "").slice(0, 10));
/** One record of entries: its table, the reading of the SEC's clock it goes by, and the moment from which a deal counts. */
export type DealsRecord = { table: "small_deal_entries" | "small_deal_entries_right"; at: (t: string) => string; from: string | null };
export const FIRST: DealsRecord = { table: "small_deal_entries", at: lateAcceptedSql, from: FORWARD_FROM };
/** Draft, off while its first day is null (filings/right-clock-records.ts). It has no judge yet. */
export const RIGHT: DealsRecord = { table: "small_deal_entries_right", at: trueAcceptedSql, from: RIGHT_CLOCK_FROM && `${RIGHT_CLOCK_FROM}T05:00:00Z` };
/** An entry session whose close is not stored this many sessions after it is written as 'no-close'. */
const WAIT_SESSIONS = 2;

async function kvValue<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  const v = row?.value;
  if (v == null) return null;
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
}

/** labels.ts's earned gate as it stands now (the same rule view.server.ts applies to the cards): hand labels plus, from
 * owneryes, machine labels (register 2026-12-14-smalldeals-firm-machine-labels; the forward entry itself is unchanged). */
async function firmGate(sql: Sql): Promise<(cls: DealClass) => boolean> {
  const g = await (await import("./machine-labels.server.ts")).firmGateOf(sql);
  return (cls) => g.firmOk(cls);
}

type WideRow = { s: string; p: number | null; dv?: number | null };

/** The stock's close for one session from the site's stores, in the register's order. */
async function closeFor(sql: Sql, symbol: string, day: string, wide: { day: string; rows: Map<string, WideRow> } | null): Promise<{ close: number; source: string; dv: number | null } | null> {
  if (wide && wide.day === day) {
    const r = wide.rows.get(symbol);
    if (r && typeof r.p === "number" && r.p > 0) return { close: r.p, source: "under10-wide", dv: typeof r.dv === "number" ? r.dv : null };
  }
  // The recorder's own copy of that session's wide list ranks with the list; its copies of the other two rank after
  // closes_daily, as the entry orders them (algo14: until 2026-12-28 every kept copy came first).
  const [kept] = await sql<{ close: number; source: string }>`select close::float8 as close, source from small_deal_prices where symbol = ${symbol} and day = ${day}::date`;
  if (kept && kept.close > 0 && kept.source === "under10-wide") return { close: Number(kept.close), source: kept.source, dv: null };
  const [cd] = await sql<{ close: number }>`select close::float8 as close from closes_daily where symbol = ${symbol} and day = ${day}::date`.catch(() => [] as Array<{ close: number }>);
  if (cd && cd.close > 0) return { close: Number(cd.close), source: "closes_daily", dv: null };
  const [un] = await sql<{ price: number }>`select price::float8 as price from universe_names where symbol = ${symbol} and price_day = ${day}::date and price > 0`.catch(() => [] as Array<{ price: number }>);
  if (un && un.price > 0) return { close: Number(un.price), source: "universe_names", dv: null };
  if (kept && kept.close > 0) return { close: Number(kept.close), source: kept.source || "small_deal_prices", dv: null };
  return null;
}

/**
 * Write the forward entries the store can now settle. Deals are planned together (one entry per symbol and session, the
 * both-arms rule), and only rows not yet written are inserted; a row is never rewritten.
 */
export async function writeEntries(sql: Sql, now = Date.now(), rec: DealsRecord = FIRST): Promise<string> {
  if (!rec.from) return "";
  const fromDay = new Date(Date.parse(rec.from) - 2 * 86_400_000).toISOString().slice(0, 10);
  // earn3: the record was registered while the SEC's times were read 4 to 5 hours late. Its entries go on by that reading
  // until the owner decides; a deal from the middle of a session enters at the next close (research/earn/round3.md section 4).
  const deals = await sql.query<{ accession: string; symbol: string; filed: unknown; accepted_at: unknown; cls: string; confidence: string; prior_close: number | null; benchmark: string; rules: string }>(
    `select accession, symbol, filed, ${rec.at("d")} as accepted_at, cls, confidence, prior_close::float8 as prior_close, benchmark, rules from small_deals d where filed >= $1::date`, [fromDay]);
  if (!deals.length) return "forward entries: no deal filed since the test began";
  const done = new Set((await sql.query<{ accession: string }>(`select accession from ${rec.table}`)).map((r) => r.accession));
  const firmOk = await firmGate(sql);
  const plan = planEntries(
    deals.map((d) => ({ accession: d.accession, symbol: d.symbol, filed: day10(d.filed), acceptedAt: d.accepted_at == null ? null : new Date(d.accepted_at as string).toISOString(), cls: d.cls as DealClass, confidence: d.confidence, priorClose: d.prior_close, benchmark: d.benchmark, rules: d.rules })),
    firmOk,
    rec.from,
  );
  const today = finalSession(now);
  const { WIDE_VIEW_KEY } = await import("../under10-wide.ts");
  const view = await kvValue<{ day: string; rows: WideRow[] }>(sql, WIDE_VIEW_KEY);
  const wide = view?.day ? { day: view.day, rows: new Map(view.rows.map((r) => [r.s, r])) } : null;
  const rows: Array<Record<string, unknown>> = [];
  let waiting = 0;
  for (const p of plan) {
    if (done.has(p.accession)) continue;
    const base = { accession: p.accession, symbol: p.symbol, arm: p.arm, entry_day: p.entryDay, benchmark: p.benchmark, cls: p.cls, confidence: p.confidence, accepted_at: p.acceptedAt, rules: p.rules };
    if (p.status !== "entered") {
      rows.push({ ...base, status: p.status, entry_close: null, entry_source: null, bench_close: null, dollar_volume: null });
      continue;
    }
    if (p.entryDay > today) {
      waiting++;
      continue;
    }
    const c = await closeFor(sql, p.symbol, p.entryDay, wide);
    if (!c) {
      // Give the recorder a couple of sessions (a missed collector day) before calling it missing.
      if (sessionsAfter(p.entryDay, WAIT_SESSIONS) > today) {
        waiting++;
        continue;
      }
      rows.push({ ...base, status: "no-close" satisfies EntryStatus, entry_close: null, entry_source: null, bench_close: null, dollar_volume: null });
      continue;
    }
    const b = await closeFor(sql, p.benchmark, p.entryDay, null);
    rows.push({ ...base, status: "entered" satisfies EntryStatus, entry_close: c.close, entry_source: c.source, bench_close: b?.close ?? null, dollar_volume: c.dv });
  }
  if (!rows.length) return `forward entries: nothing new (${waiting} waiting for their first close)`;
  const got = await sql.query(
    `insert into ${rec.table} (accession, symbol, arm, status, entry_day, entry_close, entry_source, benchmark, bench_close, dollar_volume, cls, confidence, accepted_at, rules)
     select accession, symbol, arm, status, entry_day, entry_close, entry_source, benchmark, bench_close, dollar_volume, cls, confidence, accepted_at, rules
     from jsonb_to_recordset($1::jsonb) as x(accession text, symbol text, arm text, status text, entry_day date, entry_close float8, entry_source text, benchmark text, bench_close float8, dollar_volume float8, cls text, confidence text, accepted_at timestamptz, rules text)
     on conflict (accession) do nothing returning status`,
    [JSON.stringify(rows)],
  );
  const list = got as unknown as Array<{ status: string }>;
  const entered = list.filter((r) => r.status === "entered").length;
  return `forward entries: ${list.length} written (${entered} entered), ${waiting} waiting for their first close`;
}

/** Symbols the recorder must keep pricing: every entered deal until its last horizon has passed. */
export async function openEntrySymbols(sql: Sql, now = Date.now()): Promise<string[]> {
  const today = finalSession(now);
  const rows: Array<{ symbol: string; entry_day: unknown }> = [];
  for (const rec of [FIRST, RIGHT]) if (rec.from) rows.push(...(await sql.query<{ symbol: string; entry_day: unknown }>(`select symbol, entry_day from ${rec.table} where status = 'entered'`).catch(() => [])));
  const last = HORIZONS[HORIZONS.length - 1];
  // Keep pricing a little past the last horizon so a missing close at h can still be told from a delisting.
  return [...new Set(rows.filter((r) => sessionsAfter(day10(r.entry_day), last + 12) >= today).map((r) => r.symbol))];
}

/**
 * Prices for symbols the Under $10 wide list no longer carries (a stock that rose past $10, or dropped from the list), in
 * the entry's order: closes_daily for the wide list's session, else universe_names's newest close, dated by its own
 * price day (algo14: until 2026-12-28 the other way round; rows already stored are never rewritten).
 */
export async function fallbackCloses(sql: Sql, symbols: readonly string[], day: string): Promise<Array<{ symbol: string; day: string; close: number; source: string }>> {
  if (!symbols.length) return [];
  const out: Array<{ symbol: string; day: string; close: number; source: string }> = [];
  const got = new Set<string>();
  const cd = await sql<{ symbol: string; close: number }>`select symbol, close::float8 as close from closes_daily where day = ${day}::date and symbol in (select jsonb_array_elements_text(${JSON.stringify(symbols)}::jsonb))`.catch(() => [] as Array<{ symbol: string; close: number }>);
  for (const r of cd) {
    if (!(r.close > 0)) continue;
    out.push({ symbol: r.symbol, day, close: Number(r.close), source: "closes_daily" });
    got.add(r.symbol);
  }
  const rest = symbols.filter((s) => !got.has(s));
  if (!rest.length) return out;
  const un = await sql<{ symbol: string; price: number; price_day: unknown }>`
    select symbol, price::float8 as price, price_day from universe_names where symbol in (select jsonb_array_elements_text(${JSON.stringify(rest)}::jsonb)) and price > 0 and price_day is not null`.catch(() => [] as Array<{ symbol: string; price: number; price_day: unknown }>);
  for (const r of un) {
    const d = day10(r.price_day);
    // Only a close at most a few sessions old is a session's close; an older one would be a stale price on a new day.
    if (d > day || d < previousSession(previousSession(day))) continue;
    out.push({ symbol: r.symbol, day: d, close: Number(r.price), source: "universe_names" });
  }
  return out;
}

// ---------------------------------------------------------------- grading from the store

type EntryRow = { accession: string; symbol: string; arm: string | null; status: string; entry_day: unknown; entry_close: number | null; benchmark: string; bench_close: number | null; dollar_volume: number | null };

/**
 * The register's one-entry rules applied over the written rows too: a deal read late can add a row for a symbol and
 * session that already has one. Both arms on one symbol and session: neither counts; the same arm twice: the first.
 */
export function effectiveEntries(rows: readonly EntryRow[]): Entry[] {
  const groups = new Map<string, EntryRow[]>();
  for (const r of rows) {
    if (r.status !== "entered" || !r.arm || !(Number(r.entry_close) > 0)) continue;
    const k = `${r.symbol}|${day10(r.entry_day)}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: Entry[] = [];
  for (const g of groups.values()) {
    if (new Set(g.map((r) => (r.arm === "F" ? "F" : "S"))).size > 1) continue;
    const r = [...g].sort((a, b) => (a.arm === "S" ? 0 : 1) - (b.arm === "S" ? 0 : 1) || a.accession.localeCompare(b.accession))[0];
    out.push({ accession: r.accession, symbol: r.symbol, arm: r.arm as Arm, entryDay: day10(r.entry_day), entryClose: Number(r.entry_close), benchmark: r.benchmark, benchClose: r.bench_close == null ? null : Number(r.bench_close), dollarVolume: r.dollar_volume == null ? null : Number(r.dollar_volume) });
  }
  return out;
}

async function gradeAll(sql: Sql, now: number): Promise<{ statuses: Array<{ status: EntryStatus; arm: Arm | null; entryDay: string }>; graded: Array<GradedRow & { accession: string }>; today: string }> {
  const today = finalSession(now);
  const rows = await sql<EntryRow>`select accession, symbol, arm, status, entry_day, entry_close::float8 as entry_close, benchmark, bench_close::float8 as bench_close, dollar_volume::float8 as dollar_volume from small_deal_entries`;
  const statuses = rows.map((r) => ({ status: r.status as EntryStatus, arm: (r.arm as Arm | null) ?? null, entryDay: day10(r.entry_day) }));
  const entries = effectiveEntries(rows);
  if (!entries.length) return { statuses, graded: [], today };
  const syms = [...new Set(entries.map((e) => e.symbol))];
  const funds = [...new Set([...entries.map((e) => e.benchmark), ...BENCHMARKS])];
  const since = entries.reduce((a, e) => (e.entryDay < a ? e.entryDay : a), entries[0].entryDay);
  const priceRows = await sql<{ symbol: string; day: unknown; close: number }>`
    select symbol, day, close::float8 as close from small_deal_prices where day >= ${since}::date and symbol in (select jsonb_array_elements_text(${JSON.stringify([...syms, ...funds])}::jsonb))`;
  const fundRows = await sql<{ symbol: string; day: unknown; close: number }>`
    select symbol, day, close::float8 as close from closes_daily where day >= ${since}::date and symbol in (select jsonb_array_elements_text(${JSON.stringify(funds)}::jsonb))`.catch(() => [] as Array<{ symbol: string; day: unknown; close: number }>);
  const splitRows = await sql<{ symbol: string; day: unknown; factor: number }>`
    select symbol, day, factor::float8 as factor from marketstack_splits where day > ${since}::date and symbol in (select jsonb_array_elements_text(${JSON.stringify(syms)}::jsonb))`.catch(() => [] as Array<{ symbol: string; day: unknown; factor: number }>);
  const closes = new Map<string, Map<string, number>>();
  const put = (s: string, d: string, c: number) => {
    if (!(c > 0)) return;
    const m = closes.get(s) ?? new Map<string, number>();
    if (!m.has(d)) m.set(d, c);
    closes.set(s, m);
  };
  for (const r of priceRows) put(r.symbol, day10(r.day), Number(r.close));
  for (const r of fundRows) put(r.symbol, day10(r.day), Number(r.close));
  const series = (s: string): Close[] => [...(closes.get(s) ?? new Map()).entries()].map(([day, close]) => ({ day, close }));
  const splits = new Map<string, Split[]>();
  for (const r of splitRows) splits.set(r.symbol, [...(splits.get(r.symbol) ?? []), { day: day10(r.day), factor: Number(r.factor) }]);
  const graded = entries.map((e) => ({ accession: e.accession, arm: e.arm, results: HORIZONS.map((h) => gradeAt(e, h, series(e.symbol), series(e.benchmark), splits.get(e.symbol) ?? [], today)) }));
  return { statuses, graded, today };
}

export type ForwardLoad = { progress: Progress; verdict: ForwardVerdict | null; today: string };

/** The tab's read: counts only until judged (no returns are handed to the page before the verdict). */
export async function loadForward(sql: Sql, now = Date.now()): Promise<ForwardLoad> {
  const verdict = await kvValue<ForwardVerdict>(sql, VERDICT_KEY);
  const g = await gradeAll(sql, now);
  return { progress: progressOf(g.statuses, g.graded), verdict, today: g.today };
}

/** The two part-readings and the counts the later entries ask for beside the verdict. A failure throws: no verdict without them. */
async function alsoReported(sql: Sql, graded: ReadonlyArray<GradedRow & { accession: string }>, today: string, why: ForwardVerdict["why"]): Promise<AlsoReported> {
  const { LABELS, MACHINE_LABELS_KEY } = await import("./labels.ts");
  const machine = await kvValue<{ at: string; labels: Array<{ accession: string; cls: string }> }>(sql, MACHINE_LABELS_KEY);
  const facts = new Map(
    (await sql<{ accession: string; seen: unknown; found_by: string | null }>`select e.accession, e.first_seen as seen, d.found_by from small_deal_entries e left join small_deals d on d.accession = e.accession where e.status = 'entered'`)
      .map((r) => [r.accession, { seen: new Date(r.seen as string).getTime(), foundBy: r.found_by }]),
  );
  const labelsAt = machine?.at ? Date.parse(machine.at) : Infinity;
  const byFoundBy: Record<string, number> = {};
  for (const r of graded) {
    const k = facts.get(r.accession)?.foundBy ?? "own walk";
    byFoundBy[k] = (byFoundBy[k] ?? 0) + 1;
  }
  const hand = new Set(LABELS.map((l) => l.accession));
  const labels = [
    ...LABELS.map((l) => ({ accession: l.accession, cls: l.cls as string, source: "hand" as const })),
    ...(machine?.labels ?? []).filter((l) => !hand.has(l.accession)).map((l) => ({ accession: l.accession, cls: l.cls, source: "machine" as const })),
  ];
  const read = new Map((await sql<{ accession: string; cls: string }>`select accession, cls from small_deals where accession in (select jsonb_array_elements_text(${JSON.stringify(labels.map((l) => l.accession))}::jsonb))`).map((r) => [r.accession, r.cls]));
  const tally = new Map<string, AlsoReported["precision"][number]>();
  for (const l of labels) {
    const cls = read.get(l.accession);
    if (!cls) continue;
    const k = `${cls}|${l.source}`;
    const t = tally.get(k) ?? { cls, source: l.source, labelled: 0, right: 0, precision: null };
    t.labelled++;
    if (l.cls === cls) t.right++;
    t.precision = t.right / t.labelled;
    tally.set(k, t);
  }
  return {
    machineLabelsAt: machine?.at ?? null,
    beforeMachineLabels: subsetReading("entries written before the machine labels", graded.filter((r) => (facts.get(r.accession)?.seen ?? Infinity) < labelsAt), today, why),
    ownWalk: subsetReading("deals found by the reader's own walk", graded.filter((r) => facts.has(r.accession) && facts.get(r.accession)!.foundBy == null), today, why),
    byFoundBy,
    precision: [...tally.values()].sort((a, b) => a.cls.localeCompare(b.cls) || a.source.localeCompare(b.source)),
  };
}

/** The judging job: writes the verdict once, at the register's judging point, and never again. */
export async function judgeForward(sql: Sql, now = Date.now()): Promise<{ ok: boolean; judged: boolean; note: string }> {
  const kept = await kvValue<ForwardVerdict>(sql, VERDICT_KEY);
  if (kept) return { ok: true, judged: false, note: `already judged on ${kept.judgedOn}: ${kept.verdict}` };
  const g = await gradeAll(sql, now);
  const per = summarise(g.graded);
  const why = readyToJudge(per, g.today);
  const last = per.find((x) => x.h === 120)!;
  if (!why) return { ok: true, judged: false, note: `not yet: at 120 sessions ${last.S.n} strategic and ${last.F.n} financing entries are graded (60 each needed), or wait for 2027-12-31` };
  const v: ForwardVerdict = { ...verdictOf(per, g.today, why), also: await alsoReported(sql, g.graded, g.today, why) };
  const got = await sql<{ key: string }>`insert into kv (key, value, at) values (${VERDICT_KEY}, ${JSON.stringify(v)}::jsonb, now()) on conflict (key) do nothing returning key`;
  return { ok: true, judged: got.length > 0, note: got.length ? `judged: ${v.verdict} (${v.note})` : "another call judged it first" };
}
