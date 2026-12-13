// Collector step "under10 setup" (rules in src/lib/under10-setup.ts; register 2026-12-13-under10-setup-forward).
// NO OUTSIDE HOST: every figure is read from what other steps already stored:
//   kv "under10-wide-view"   the wide Under $10 list and each row's growth-card figures (under10-wide.server.ts);
//   closes_daily             stored daily closes (close x adj_factor for the trend, the close as traded for "under $1");
//   kv "squeeze-watch"       the squeeze watch's setup score, for the stocks it scored (squeeze.server.ts);
//   kv "catalysts-next"      stored report dates (catalysts.server.ts);
//   kv "cheap-context"       Form 4 digests and filings risks, for the stocks the Under $10 context step read.
// It writes kv "under10-setup-view" (one compact row a symbol; the page joins it to the wide view in the browser), the
// forward record (estimates kind "under10-setup-day", subject "wide", once per session from 2026-12-14, never
// rewritten), and grades a session at 20 and at 60 sessions from stored closes.
import type { Sql } from "./db.ts";
import { contextRow, type StoredContext } from "./cheap-context.ts";
import { nextReport } from "./growth-row.ts";
import { nextSession, sessionsBetween } from "./nyse-calendar.ts";
import { WIDE_VIEW_KEY, type WideView } from "./under10-wide.ts";
import {
  SETUP_FIRST_DAY, SETUP_KIND, SETUP_VIEW_KEY,
  compactOf, gradeH20, gradeH60, inputsOf, labelOf, setupOf, setupRecord, setupTally, trendFacts,
  type FilingRisks, type NameLabel, type SetupCompact, type SetupGrade, type SetupInputs, type SetupRec, type SetupTally,
} from "./under10-setup.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type SetupView = {
  v: 1;
  /** The wide list's session and the wide view's build time this was built from. */
  day: string;
  wideAt: string;
  builtAt: string;
  rows: Record<string, SetupCompact>;
  /** How many rows each source covered, for the page's "what was read" line. */
  read: { trend: number; squeeze: number; report: number; insider: number; filings: number; members: number };
  tally: SetupTally | null;
};

type SqueezeLite = { rows?: Array<{ s: string; score: number | null }> };
type NextLite = { recs?: Record<string, { e?: [string, string, 0 | 1] }> };

/** Trend facts for many symbols from stored closes: the newest 252 per symbol. */
async function trendsFor(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, ReturnType<typeof trendFacts>>> {
  const out = new Map<string, ReturnType<typeof trendFacts>>();
  if (!symbols.length) return out;
  const since = new Date(Date.parse(`${day}T00:00:00Z`) - 400 * 86400_000).toISOString().slice(0, 10);
  const rows = await sql<{ symbol: string; d: string[]; a: number[]; c: number[] }>`
    select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as a, array_agg(close order by day) as c
    from (
      select symbol, day, close, adj_factor, row_number() over (partition by symbol order by day desc) as rn
      from closes_daily
      where symbol in (select jsonb_array_elements_text(${JSON.stringify(symbols)}::jsonb)) and day >= ${since}::date and day <= ${day}::date
    ) t where rn <= 252 group by symbol`;
  for (const r of rows) {
    const t = trendFacts(r.d.map((x) => String(x).slice(0, 10)), r.a.map(Number), r.c.map(Number));
    // The register's rule: the newest stored close on or within 5 sessions before the list's session.
    out.set(r.symbol, t && sessionsBetween(t.day, day) <= 5 ? t : null);
  }
  return out;
}

/** Every member's stored inputs (tested). */
export function inputsFor(args: { view: WideView; trends: Map<string, ReturnType<typeof trendFacts>>; squeeze: SqueezeLite | null; next: NextLite | null; context: StoredContext | null; today: string }): Map<string, SetupInputs> {
  const sq = new Map((args.squeeze?.rows ?? []).filter((r) => r.score != null && Number.isFinite(r.score)).map((r) => [r.s, r.score as number]));
  const out = new Map<string, SetupInputs>();
  for (const r of args.view.rows) {
    const e = args.next?.recs?.[r.s]?.e;
    let report: SetupInputs["report"] = null;
    if (r.end) {
      const rep = nextReport(r.end, args.view.day, e ? { date: e[0], confirmed: e[2] === 1 } : null);
      report = { date: rep.date, basis: rep.basis === "usual filing time" ? "usual" : "stored", late: rep.late };
    } else if (e) report = { date: e[0], basis: "stored", late: e[0] < args.view.day };
    const stored = args.context?.symbols?.[r.s];
    let insider: SetupInputs["insider"] = null;
    let filings: FilingRisks | null = null;
    if (stored) {
      const ctx = contextRow(r.s, stored, args.context?.finra ?? null, null, null, args.today);
      if (ctx.insider) insider = { buys: ctx.insider.buys, sells: ctx.insider.sells };
      if (ctx.filings || ctx.concern) {
        filings = {
          concern: ctx.concern && ctx.concern.hits > 0 ? ctx.concern.newest?.date ?? "date not kept" : null,
          listingNotice: ctx.filings?.listingNotice?.date ?? null,
          offerings365: ctx.filings ? ctx.filings.offerings365 : null,
          reverseSplit: ctx.reverseSplit ? `${ctx.reverseSplit.numerator}-for-${ctx.reverseSplit.denominator} on ${ctx.reverseSplit.day}` : null,
        };
      }
    }
    out.set(r.s, {
      trend: args.trends.get(r.s) ?? null,
      squeeze: sq.get(r.s),
      report,
      reportRead: !!r.end || !!args.next?.recs?.[r.s],
      insider,
      filings,
    });
  }
  return out;
}

/** The NYSE sessions after `day`, `n` of them. */
export function sessionsAfter(day: string, n: number): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) out.push((d = nextSession(d)));
  return out;
}

/** Grade open records at 20 and at 60 sessions, from stored closes. At most two records a run. Returns how many grades were written. */
export async function gradeSetupRecords(sql: Sql, now: Date): Promise<number> {
  const [top] = await sql<{ d: string | null }>`select max(day)::text as d from closes_daily`;
  const newest = top?.d ? String(top.d).slice(0, 10) : null;
  if (!newest) return 0;
  const open = await sql<{ id: number; slot: string; detail: unknown; outcome: unknown }>`select id, slot, detail, outcome from estimates where kind = ${SETUP_KIND} and subject = 'wide' and graded_at is null order by slot limit 40`;
  let done = 0;
  for (const o of open) {
    if (done >= 2) break;
    const sessions = sessionsAfter(o.slot, 60);
    const grade: SetupGrade = o.outcome == null ? {} : asJson<SetupGrade>(o.outcome);
    const due20 = !grade.h20 && sessions[19] <= newest;
    const due60 = !grade.h60 && sessions[59] <= newest;
    if (!due20 && !due60) continue;
    const rec = asJson<SetupRec>(o.detail);
    const ids = rec.rows.map((r) => r[0]);
    const last = due60 ? sessions[59] : sessions[19];
    const rows = await sql<{ symbol: string; d: string[]; a: number[] }>`
      select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as a
      from closes_daily where symbol in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) and day >= ${rec.day}::date and day <= ${last}::date group by symbol`;
    const labels = new Map<string, NameLabel>();
    const formClose = new Map(rec.rows.map((r) => [r[0], r[1]]));
    for (const r of rows) {
      const m = new Map<string, number>();
      r.d.forEach((x, i) => m.set(String(x).slice(0, 10), Number(r.a[i])));
      // The formation close on the same share basis as the later closes (close x adj_factor of the formation day).
      labels.set(r.symbol, labelOf(m.get(rec.day) ?? null, m, sessions.slice(0, due60 ? 60 : 20), formClose.get(r.symbol) ?? 0));
    }
    const at = now.toISOString();
    if (due20 || (due60 && !grade.h20)) grade.h20 = gradeH20(rec, labels, at);
    if (due60) grade.h60 = gradeH60(rec, labels, at);
    if (grade.h60) {
      const hit = grade.h20 && grade.h20.top.mean != null && grade.h20.rest.mean != null ? grade.h20.top.mean > grade.h20.rest.mean : null;
      await sql`update estimates set graded_at = now(), hit = ${hit}, outcome = ${JSON.stringify(grade)}::jsonb where id = ${o.id} and graded_at is null`;
    } else await sql`update estimates set outcome = ${JSON.stringify(grade)}::jsonb where id = ${o.id} and graded_at is null`;
    done++;
  }
  return done;
}

export async function readSetupTally(sql: Sql, now: Date): Promise<SetupTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${SETUP_KIND} and subject = 'wide' and slot >= ${SETUP_FIRST_DAY} order by slot`;
  return setupTally(rows.map((r) => ({ rec: asJson<SetupRec>(r.detail), grade: r.outcome == null ? null : asJson<SetupGrade>(r.outcome) })), now.toISOString());
}

/** The 60th session after formation and a day: the record is fully graded by then when closes are stored. */
function dueAt(day: string): string {
  return `${sessionsAfter(day, 60)[59]}T23:00:00Z`;
}

/** Rebuilt when the wide view is newer than what this was built from, or every 6 hours. */
const REBUILD_MS = 6 * 3600_000;

/**
 * Collector step "under10 setup": build the page's view from the store, write the session's record once (from
 * SETUP_FIRST_DAY), grade what is due.
 */
export async function collectUnder10Setup(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const notes: string[] = [];
  const [wide, prev] = await Promise.all([kvGet<WideView>(sql, WIDE_VIEW_KEY), kvGet<SetupView>(sql, SETUP_VIEW_KEY).catch(() => null)]);
  if (!wide || !wide.rows?.length) {
    const graded = await gradeSetupRecords(sql, now).catch(() => 0);
    return `under10 setup: the wide list has not been built yet${graded ? `; ${graded} graded` : ""}`;
  }
  const fresh = prev && prev.day === wide.day && prev.wideAt === wide.at && now.getTime() - Date.parse(prev.builtAt) < REBUILD_MS;
  let view: SetupView;
  if (fresh) view = prev!;
  else {
    const [squeeze, next, context] = await Promise.all([
      kvGet<SqueezeLite>(sql, "squeeze-watch").catch(() => null),
      kvGet<NextLite>(sql, "catalysts-next").catch(() => null),
      kvGet<StoredContext>(sql, "cheap-context").catch(() => null),
    ]);
    const trends = await trendsFor(sql, wide.rows.map((r) => r.s), wide.day).catch(() => new Map());
    const inputs = inputsFor({ view: wide, trends, squeeze, next, context, today: now.toISOString().slice(0, 10) });
    const rows: Record<string, SetupCompact> = {};
    const read = { trend: 0, squeeze: 0, report: 0, insider: 0, filings: 0, members: wide.rows.length };
    for (const [s, x] of inputs) {
      rows[s] = compactOf(x);
      if (x.trend) read.trend++;
      if (x.squeeze != null) read.squeeze++;
      if (x.reportRead) read.report++;
      if (x.insider) read.insider++;
      if (x.filings) read.filings++;
    }
    view = { v: 1, day: wide.day, wideAt: wide.at, builtAt: now.toISOString(), rows, read, tally: prev?.tally ?? null };
    notes.push(`${wide.rows.length} rows for ${wide.day} (closes ${read.trend}, squeeze ${read.squeeze}, report ${read.report}, insider ${read.insider}, filings ${read.filings})`);
  }
  if (wide.day >= SETUP_FIRST_DAY) {
    const [had] = await sql<{ id: number }>`select id from estimates where kind = ${SETUP_KIND} and subject = 'wide' and slot = ${wide.day} limit 1`;
    if (!had) {
      const rec = setupRecord(wide.day, wide.rows.map((r) => ({ s: r.s, close: r.p, above: !!r.above, setup: setupOf(r, inputsOf(view.rows[r.s]), wide.day) })));
      const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${SETUP_KIND}, 'wide', ${wide.day}, ${dueAt(wide.day)}::timestamptz, ${rec.rows.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
      if (res.length) notes.push(`record for ${wide.day} written (${rec.rows.length} names)`);
    }
  }
  const graded = await gradeSetupRecords(sql, now).catch(() => 0);
  if (graded) notes.push(`${graded} grade${graded === 1 ? "" : "s"} written`);
  view.tally = await readSetupTally(sql, now).catch(() => view.tally);
  await kvSet(sql, SETUP_VIEW_KEY, view);
  return `under10 setup: ${notes.length ? notes.join("; ") : "view current"}`;
}

/** The page's one read. */
export async function readUnder10Setup(sql: Sql): Promise<SetupView | null> {
  return kvGet<SetupView>(sql, SETUP_VIEW_KEY);
}
