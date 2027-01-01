// screener3 stage D: the Opportunities view's store reads, its once-a-session record and its grading (rules and the
// registered order in screener-opps.ts; register 2026-12-20-screener3-opportunities-forward). Store only: no outside
// host. The page reads today's BUY rows (a few hundred) and two small lists; the grading runs in the Screener's own
// grading job (screener-forward.server.ts), never in the collector.
import type { Sql } from "./db.ts";
import { lastClosedSession, sessionsBetween } from "./nyse-calendar.ts";
import { decidedShare, type LabelMap } from "./sig2/pack-splits.ts";
import { readUnlabelledLast } from "./sig2/unlabelled.server.ts";
import type { UnlabelledLast } from "./sig2/unlabelled.ts";
import { OPPS_ID, OPPS_KIND, gradeOpps, oppCost, rankOpps, recordRowOf, summariseOpps, type Opp, type OppInput, type OppOutcome, type OppRecordRow, type OppsSummary } from "./screener-opps.ts";
import { neweyWestT, sessionAfter } from "./signals/forward.ts";
import { oppsOwnCost, oppsOwnCostLine, oppsOwnCostSummary, type OppsOwnCost, type OppsOwnCostSummary } from "./sig5/own-cost-lines.ts";

export const OPPS_RECORD_KEY = "screener3-opps-record";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const page = (x: string) => x.replace(/\./g, "-");
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

/** Today's BUYs with their other readings. `also` (buys9, the pages only): stocks read whatever their row's reading is. */
export async function readOppInputs(sql: Sql, last: string, also: readonly string[] = []): Promise<{ inputs: OppInput[]; valueAsOf: string | null; laggardAsOf: string | null }> {
  const rows = await sql<{ symbol: string; name: string; close: number; day: string; verdict: number; liquidity: string | null; dollar_vol: number | null; dv_basis: string | null; insider_buys: number | null; in_scan: boolean; sector: string | null; reason: string | null }>`
    select symbol, name, close, day::text as day, verdict, liquidity, dollar_vol, dv_basis, insider_buys, in_scan, sector, reason from screener_rows
    where day >= ${last}::date and (verdict in (1, 2) or symbol = any(${[...also]}::text[])) and kind in ('stock', 'adr')`;
  let value = new Set<string>();
  let valueAsOf: string | null = null;
  try {
    // sig4 (register 2026-12-24-sig4-value-list-in-force): the list in force on the session, built for an earlier
    // session by its close, never the newest build (which can be on later closes or later filings).
    const v = await (await import("./sig4/value-in-force.server.ts")).readValueInForce(sql, last);
    value = new Set([...v.buys].map((s) => page(s)));
    valueAsOf = v.asOf;
  } catch {
    /* no Undervalued list */
  }
  let laggard = new Set<string>();
  let laggardAsOf: string | null = null;
  try {
    // sig3 (register 2026-12-23-sig3-laggard-list-in-force): the list in force on the session, never a later month's.
    const [l] = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'learn2-laggard-list' and subject = 'stocks' and slot::text <= ${last} order by slot desc limit 1`;
    const d = l ? asJson<{ rows?: Array<[string, ...unknown[]]>; skipped?: boolean }>(l.detail) : null;
    if (d?.rows?.length) {
      laggard = new Set(d.rows.map((r) => page(String(r[0]))));
      laggardAsOf = String(l.slot).slice(0, 10);
    }
  } catch {
    /* no laggard list yet (the first is for the 2027-01-04 session) */
  }
  return {
    inputs: rows.map((r) => ({
      symbol: String(r.symbol), name: String(r.name ?? ""), close: Number(r.close), day: String(r.day).slice(0, 10), verdict: Number(r.verdict), liquidity: r.liquidity ?? null,
      dollarVol: num(r.dollar_vol), dvBasis: r.dv_basis ?? null, value: value.has(String(r.symbol)), insiders: r.insider_buys == null ? null : Number(r.insider_buys), laggard: laggard.has(String(r.symbol)),
      inScan: Boolean(r.in_scan), sector: r.sector ?? null, reason: r.reason ?? null,
    })),
    valueAsOf,
    laggardAsOf,
  };
}

export type OppsPage = {
  last: string; total: number; tradable: number; byEvidence: Record<string, number>; rows: Opp[]; hard: Opp[];
  valueAsOf: string | null; laggardAsOf: string | null; record: OppsSummary | null; recordWritten: number; firstGradeDay: string | null;
  /** sig5: the record at the site's own costs, null until RECORD_SHOW_MIN graded sessions kept a re-read. */
  ownCostLine?: string | null;
  /** sig7: [left-out class, the class kept] for companies with more than one class among the BUYs. */
  oneClass?: Array<[string, string]>;
  /** sig13: blank-check listings in the trust band, not read and left out (sorted symbols). */
  trustBand?: string[];
  /** buys6: what the list rests on, and its words when it is empty. */
  strictNote?: string; empty?: string;
};
/** The page's names in its order, and nothing of how any list did (proof1 keeps the list from here). */
export async function shownOpps(sql: Sql, now: number = Date.now()) {
  // buys6: the page lists the shown BUYs (the stricter rule); the record below keeps its own registered input. buys9:
  // until the newest close is checked the list stands on the last finished session, each word with its own date.
  const [{ readStrictDays }, { shownBuysOf }, { listDay, shownNames }] = await Promise.all([import("./buys6/shown.server.ts"), import("./buys6/shown-views.ts"), import("./buys6/shown.ts")]);
  const strict = await readStrictDays(sql), last = listDay(strict, lastClosedSession(now, 15));
  const got = await readOppInputs(sql, last, shownNames(strict, last).map((x) => x.symbol));
  // sig13 (2026-12-25-sig13-blank-check-trust-band): trust-band blank-check listings are not read.
  const trust = (await import("./sig13/trust-band.ts")).leaveOutTrustBand(shownBuysOf(got.inputs, strict));
  // sig7 (2026-12-24-sig7-one-class-per-company): one share class per company, the most liquid kept.
  const one = await (await import("./sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const ranked = rankOpps(one.kept);
  return { strict, last, got, trust, one, ranked };
}
/** The page: the first 100 tradable names and the first 40 that are not, in the registered order. */
export async function opportunitiesPage(sql: Sql, now: number = Date.now()): Promise<OppsPage> {
  const [{ strict, last, got, trust, one, ranked }, { emptyLine, strictNote }] = await Promise.all([shownOpps(sql, now), import("./buys6/shown.ts")]);
  const byEvidence: Record<string, number> = {};
  for (const o of ranked) if (o.tradable) byEvidence[String(o.evidence)] = (byEvidence[String(o.evidence)] ?? 0) + 1;
  const [rec] = await sql<{ value: unknown }>`select value from kv where key = ${OPPS_RECORD_KEY}`.catch(() => []);
  const r = rec ? asJson<{ summary: OppsSummary | null; written: number; firstGradeDay: string | null; ownCost?: OppsOwnCostSummary | null }>(rec.value) : null;
  return {
    last, total: ranked.length, tradable: ranked.filter((o) => o.tradable).length, byEvidence,
    rows: ranked.filter((o) => o.tradable).slice(0, 100), hard: ranked.filter((o) => !o.tradable).slice(0, 40),
    valueAsOf: got.valueAsOf, laggardAsOf: got.laggardAsOf, record: r?.summary ?? null, recordWritten: r?.written ?? 0, firstGradeDay: r?.firstGradeDay ?? null,
    ownCostLine: oppsOwnCostLine(r?.ownCost),
    oneClass: one.dropped,
    trustBand: trust.left,
    strictNote: strictNote(strict, last), empty: emptyLine(strict, last),
  };
}

/**
 * ratings2 (amendment 2026-12-21-ratings2-opportunities-unread-session): null when both halves of the Screener were read
 * for the session (at least half of the $1B+ stocks, and of the other listings the rule can read), else what is missing.
 * The Opportunities and Best buys records are written once, so a session read by halves waits for the next lap.
 */
export async function sessionUnread(sql: Sql, last: string): Promise<string | null> {
  return (await sessionCoverage(sql, last)).unread;
}

/** sessionUnread's four counts with its answer (e2e6: the records keep the counts they were written on). */
export async function sessionCoverage(sql: Sql, last: string): Promise<{ unread: string | null; coverage: import("./e2e6/write-counts.ts").Coverage }> {
  const [{ recordReady }, { RULE }] = await Promise.all([import("./signals/today.server.ts"), import("./signals/asset-signal.ts")]);
  const [c] = await sql<{ big: number; big_read: number; rest: number; rest_read: number }>`
    select count(*) filter (where in_scan)::int as big, count(*) filter (where in_scan and day = ${last}::date and verdict is not null)::int as big_read,
      count(*) filter (where not in_scan and day = ${last}::date and (bars >= ${RULE.minBars} or verdict is not null))::int as rest,
      count(*) filter (where not in_scan and day = ${last}::date and verdict is not null)::int as rest_read
    from screener_rows where kind in ('stock', 'adr')`;
  const [big, bigRead, rest, restRead] = [Number(c?.big ?? 0), Number(c?.big_read ?? 0), Number(c?.rest ?? 0), Number(c?.rest_read ?? 0)];
  const coverage = { big, bigRead, rest, restRead };
  if (recordReady(bigRead, big) && recordReady(restRead, rest)) return { unread: null, coverage };
  return { unread: `the rule read ${bigRead} of ${big} of the $1B+ stocks and ${restRead} of ${rest} other listings on ${last} (half of each is needed)`, coverage };
}

/**
 * e2e6 (register 2026-12-25-e2e6-record-write-counts): the counts a record keeps at its write. `outside` are the session's
 * BUYs read outside the registered data; their packs are read once to name the cause (null when that read fails).
 */
export async function writeCountsOf(
  sql: Sql,
  a: { at: number; buysRead: number; otherSession: number; outside: readonly string[]; oneClass: number; kept: number; coverage: import("./e2e6/write-counts.ts").Coverage | null; notTradable?: number; pool?: number; trustBand?: number },
): Promise<import("./e2e6/write-counts.ts").WriteCounts> {
  const { WRITE_COUNTS_VERSION, outsideByOf } = await import("./e2e6/write-counts.ts");
  let outsideBy: import("./e2e6/write-counts.ts").OutsideBy | null = null;
  if (a.outside.length) {
    try {
      const packs = await (await import("./screener-every.server.ts")).readPacks(sql, a.outside);
      outsideBy = outsideByOf(a.outside, (s) => packs.get(s)?.pack ?? null);
    } catch {
      outsideBy = null;
    }
  } else outsideBy = { marketstack: 0, longSpan: 0, notNow: 0 };
  return {
    v: WRITE_COUNTS_VERSION, at: new Date(a.at).toISOString(), buysRead: a.buysRead, otherSession: a.otherSession, outsideRecord: a.outside.length, outsideBy,
    ...(a.trustBand != null ? { trustBand: a.trustBand } : {}), oneClass: a.oneClass, kept: a.kept, ...(a.notTradable != null ? { notTradable: a.notTradable } : {}), ...(a.pool != null ? { pool: a.pool } : {}), coverage: a.coverage,
  };
}

/** Once per session (the same settle rule as the screener2 record): every BUY with its evidence. On conflict nothing. */
export async function writeOpps(sql: Sql, last: string, now: number): Promise<string> {
  const { FORWARD_FROM, FORWARD_SETTLE_MS } = await import("./screener-every.server.ts");
  if (last < FORWARD_FROM) return "";
  const { sessionCloseMs } = await import("./nyse-calendar.ts");
  const close = sessionCloseMs(last);
  if (close == null || now - close < FORWARD_SETTLE_MS) return "";
  const [had] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${OPPS_KIND} and subject = 'stocks' and slot = ${last}`;
  if (Number(had?.n ?? 0)) return "";
  const { unread, coverage } = await sessionCoverage(sql, last);
  if (unread) return `; opportunities record waits: ${unread}`;
  // screener4: a BUY read on more than a year of closes or on Marketstack's history is outside the registered data.
  const { OUTSIDE_RECORD_NOTE } = await import("./screener-scan.ts");
  const read = await readOppInputs(sql, last);
  const onDay = read.inputs.filter((x) => x.day === last);
  const outside = onDay.filter((x) => (x.reason ?? "").includes(OUTSIDE_RECORD_NOTE));
  // sig13 (2026-12-25-sig13-blank-check-trust-band): from the first session written with it, after the rows read outside
  // the registered data and before one class per company, trust-band blank-check listings are left out.
  const trust = (await import("./sig13/trust-band.ts")).leaveOutTrustBand(onDay.filter((x) => !(x.reason ?? "").includes(OUTSIDE_RECORD_NOTE)));
  // sig7 (2026-12-24-sig7-one-class-per-company): from the first session written with it, one class per company.
  const one = await (await import("./sig7/one-class.server.ts")).oneClassOf(sql, trust.kept);
  const list = rankOpps(one.kept).map(recordRowOf);
  // e2e6 (2026-12-25-e2e6-record-write-counts, descriptive): what was read and what was left out, kept with the record.
  const writeCounts = await writeCountsOf(sql, { at: now, buysRead: read.inputs.length, otherSession: read.inputs.length - onDay.length, outside: outside.map((x) => x.symbol), trustBand: trust.left.length, oneClass: one.dropped.length, kept: list.length, coverage });
  const due = new Date(Date.parse(`${last}T21:00:00Z`) + 35 * 86_400_000).toISOString();
  const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${OPPS_KIND}, 'stocks', ${last}, ${due}::timestamptz, ${list.length}::float8, ${JSON.stringify(Object.assign({ registerId: OPPS_ID, day: last, columns: ["symbol", "evidence", "parts", "close", "liquidity", "dollarVol", "dvBasis"], oneClass: one.dropped, trustBand: trust.left, rows: list, valueAsOf: read.valueAsOf, laggardAsOf: read.laggardAsOf }, { writeCounts }))}::jsonb)
    on conflict (kind, subject, slot) do nothing returning id`;
  return got.length ? `; opportunities record written (${list.length} BUYs)` : "";
}

/**
 * Grades every recorded session whose 20th later session is stored (outcome written once), then keeps the live
 * record (kv screener3-opps-record), with the verdict once due. `closesFor`: each name's own pack closes on two days.
 */
export async function gradeOppsRecords(
  sql: Sql,
  opts: {
    stored: string | null; until: number; today: string; closesFor: (symbols: readonly string[], a: string, b: string) => Promise<Map<string, [number | null, number | null]>>; spyFor: (days: readonly string[]) => Promise<Map<string, number>>;
    /** sig2: the last-close read of unlabelled names (tests inject it); default: the store. */
    lastFor?: (names: ReadonlyArray<readonly [string, number]>, day: string, h: string) => Promise<UnlabelledLast[]>;
  },
): Promise<{ graded: number; waiting: number }> {
  const all = await sql<{ id: number; slot: string; graded: boolean; outcome: unknown }>`
    select id, slot::text as slot, graded_at is not null as graded, outcome from estimates where kind = ${OPPS_KIND} and subject = 'stocks' order by slot`;
  let graded = 0;
  let waiting = 0;
  for (const row of all) {
    if (row.graded) continue;
    const day = String(row.slot).slice(0, 10);
    const h = sessionAfter(day, 20);
    if (!opts.stored || h > opts.stored || Date.now() > opts.until) {
      waiting++;
      continue;
    }
    const [d] = await sql<{ detail: unknown }>`select detail from estimates where id = ${row.id}`;
    const rows = d ? (asJson<{ rows?: OppRecordRow[] }>(d.detail).rows ?? []) : [];
    const closes = await opts.closesFor(rows.map((r) => r[0]), day, h);
    // sig2 (2026-12-23-sig2-pack-label-splits): a name left out only by a split counts as decided for the wait.
    const split = (closes as LabelMap).split ?? [];
    if (rows.length && decidedShare(rows.map((r) => r[0]), closes, split) < 0.95 && sessionsBetween(h, opts.stored) < 3) {
      waiting++;
      continue;
    }
    const spy = await opts.spyFor([day, h]);
    const out = gradeOpps(day, h, rows, closes, [spy.get(day) ?? null, spy.get(h) ?? null]);
    if (!out) {
      waiting++;
      continue;
    }
    if (split.length) out.splitUnlabelled = split;
    // sig2 (descriptive, 2026-12-23-sig2-unlabelled-last-close-read): tradable names with no horizon close, not split.
    const sp = new Set(split);
    const unl = rows.filter((r) => r[4] === "liquid" && !sp.has(r[0]) && !((closes.get(r[0])?.[0] ?? 0) > 0 && (closes.get(r[0])?.[1] ?? 0) > 0)).map((r) => [r[0], r[3]] as const);
    if (unl.length) out.unlabelledLast = await (opts.lastFor ?? ((n, a, b) => readUnlabelledLast(sql, n, a, b, oppCost)))(unl, day, h).catch(() => []);
    // sig5 (descriptive, 2026-12-24-sig3-own-cost-reread): the groups re-read at the site's own costs, kept with the grade.
    (out as OppOutcome & { ownCost?: OppsOwnCost }).ownCost = oppsOwnCost(rows, (s) => !sp.has(s) && (closes.get(s)?.[0] ?? 0) > 0 && (closes.get(s)?.[1] ?? 0) > 0, out);
    await sql`update estimates set graded_at = now(), hit = null, outcome = ${JSON.stringify(out)}::jsonb where id = ${row.id} and graded_at is null`;
    row.graded = true;
    row.outcome = out;
    graded++;
  }
  const outcomes = all.filter((r) => r.graded && r.outcome).map((r) => asJson<OppOutcome>(r.outcome));
  const [had] = await sql<{ value: unknown }>`select value from kv where key = ${OPPS_RECORD_KEY}`;
  const before = had ? asJson<{ summary: OppsSummary | null }>(had.value).summary : null;
  // A verdict, once written, is kept as it was (judged once).
  const summary = before?.verdict ? before : outcomes.length ? summariseOpps(outcomes, opts.today, neweyWestT) : null;
  const first = all[0] ? String(all[0].slot).slice(0, 10) : null;
  await sql`insert into kv (key, value, at) values (${OPPS_RECORD_KEY}, ${JSON.stringify({ registerId: OPPS_ID, written: all.length, graded: outcomes.length, firstGradeDay: first ? sessionAfter(first, 20) : null, summary, ownCost: oppsOwnCostSummary(outcomes as Array<OppOutcome & { ownCost?: OppsOwnCost }>) })}::jsonb, now())
    on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { graded, waiting };
}
