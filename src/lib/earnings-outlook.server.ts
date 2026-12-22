// One company's earnings outlook for its stock page: the chance it beats analysts' forecast at its next report
// (register 2026-12-02-earnings-beat), the expected date, its last four results and which way analysts have moved
// the forecast. Three requests to Nasdaq's public pages when a person opens a stock, kept a day per stock, silent
// for a day after any refusal by that host (the pause is shared with the site's other Nasdaq readers).
// Each chance is stored once per company per quarter and graded when that quarter's result appears.
import { beatChance, isBeat, parseForecasts, parseRevisions, type BeatChance, type BeatResults, type ForecastRow } from "./earnings-beat.ts";
import { parseEarningsDate, parseSurprises, type NextEarnings, type Surprise } from "./outside/earnings-calendar.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Fetcher = typeof fetch;
export type Revisions = NonNullable<ReturnType<typeof parseRevisions>>;
export type EarningsOutlook = {
  symbol: string;
  /** "ok": figures below. "none": Nasdaq lists no earnings for it (a fund, or too new). "paused"/"unanswered": not read. */
  status: "ok" | "none" | "paused" | "unanswered";
  note: string | null;
  chance: BeatChance | null;
  quarters: Surprise[];
  next: NextEarnings | null;
  revisions: Revisions | null;
  /** Analysts' forecasts for the coming quarters and years, as Nasdaq lists them. */
  forecasts?: { quarterly: ForecastRow[]; yearly: ForecastRow[] } | null;
  readAt: string | null;
  forward: { graded: number; hits: number; open: number };
};

const KIND = "earnings-beat";
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)", Accept: "application/json" };
const API = "https://api.nasdaq.com/api";
const DAY = 86400_000;
const NASDAQ_REFUSAL = "analyst-insider-refusal";
const SYMBOL = /^[A-Z]{1,5}$/;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function readKv<T>(sql: Sql, key: string): Promise<{ value: T } | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value) } : null;
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

type Got = { json: unknown } | { refused: number } | null;
async function get(url: string, fetchImpl: Fetcher): Promise<Got> {
  try {
    const res = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status === 403 || res.status === 429) return { refused: res.status };
    if (res.status !== 200) return null;
    const text = await res.text();
    if (/^\s*</.test(text)) return { refused: res.status };
    return { json: JSON.parse(text) as unknown };
  } catch {
    return null;
  }
}

/**
 * The line every surface of the earnings-beat record shows while its source is refused (bets13): since when, what is
 * stored and waiting, and that the site does not switch hosts on a refusal. Pure.
 */
export function earningsHeldNote(since: string | null, f: { graded: number; open: number }): string {
  return `Not grading: source refused since ${since ?? "an earlier day"} (Nasdaq's earnings pages refused this site's server, and the site does not ask again or switch to another source). ${f.open} stored ${f.open === 1 ? "chance waits" : "chances wait"} to be graded, ${f.graded} graded; no new chance is worked out until the owner allows a source.`;
}

async function forwardTally(sql: Sql | null): Promise<EarningsOutlook["forward"]> {
  if (!sql) return { graded: 0, hits: 0, open: 0 };
  try {
    const [r] = await sql<{ graded: number; hits: number; open: number }>`select count(*) filter (where graded_at is not null and hit is not null)::int as graded, count(*) filter (where hit)::int as hits, count(*) filter (where graded_at is null)::int as open from estimates where kind = ${KIND}`;
    return { graded: r?.graded ?? 0, hits: r?.hits ?? 0, open: r?.open ?? 0 };
  } catch {
    return { graded: 0, hits: 0, open: 0 };
  }
}

/** Store this quarter's chance once, and grade any earlier stored chance whose quarter has now been reported. */
async function logAndGrade(sql: Sql, symbol: string, o: { chance: BeatChance; quarters: Surprise[]; next: NextEarnings | null }, now: Date): Promise<void> {
  const newest = o.quarters[0];
  const open = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${KIND} and subject = ${symbol} and graded_at is null`;
  for (const row of open) {
    const d = asJson<{ lastQuarter?: string }>(row.detail);
    if (newest && d?.lastQuarter && d.lastQuarter !== newest.fiscalQuarter) {
      await sql`update estimates set graded_at = now(), hit = ${isBeat(newest)}, outcome = ${JSON.stringify({ quarter: newest.fiscalQuarter, eps: newest.eps, consensus: newest.consensus, reported: newest.reported })}::jsonb where id = ${row.id} and graded_at is null`;
    }
  }
  if (o.chance.chance == null || !newest) return;
  const slot = `after ${newest.fiscalQuarter}`;
  const dueMs = o.next?.date ? Date.parse(`${o.next.date}T00:00:00Z`) + 3 * DAY : now.getTime() + 100 * DAY;
  const due = new Date(Number.isFinite(dueMs) && dueMs > now.getTime() ? dueMs : now.getTime() + 100 * DAY).toISOString();
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values (${KIND}, ${symbol}, ${slot}, ${now.toISOString()}::timestamptz, ${due}::timestamptz, ${o.chance.chance}::float8, ${JSON.stringify({ lastQuarter: newest.fiscalQuarter, k: o.chance.k, basis: o.chance.basis, expected: o.next?.date ?? null, forQuarter: o.next?.fiscalQuarter ?? null })}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

/** The outlook for one stock. Never throws. `sqlIn` null means no database: nothing is kept, stored or graded. */
export async function loadEarningsOutlook(symbolIn: string, now: Date = new Date(), fetchImpl: Fetcher = fetch, sqlIn?: Sql | null, resultsIn?: BeatResults): Promise<EarningsOutlook> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const blank = (status: EarningsOutlook["status"], note: string): EarningsOutlook => ({ symbol, status, note, chance: null, quarters: [], next: null, revisions: null, readAt: null, forward: { graded: 0, hits: 0, open: 0 } });
  if (!SYMBOL.test(symbol)) return blank("none", "No earnings figure: this is not a plain company symbol.");
  let sql: Sql | null = sqlIn ?? null;
  if (sqlIn === undefined) {
    try {
      sql = await (await import("@/lib/db")).getSql();
    } catch {
      sql = null;
    }
  }
  const R: BeatResults = resultsIn ?? ((await import("./earnings-beat-results.ts")).earningsBeatResults as unknown as BeatResults);
  const t = now.getTime();
  const key = `earnings-outlook:${symbol}`;
  type Stored = { at: string; quarters: Surprise[]; next: NextEarnings | null; revisions: Revisions | null; forecasts?: { quarterly: ForecastRow[]; yearly: ForecastRow[] } | null };
  let stored: Stored | null = sql ? ((await readKv<Stored>(sql, key).catch(() => null))?.value ?? null) : null;
  if (stored && (t - Date.parse(stored.at) >= DAY || stored.forecasts === undefined)) stored = null;
  if (!stored) {
    // bets13 (2026-12-22): the host is on the gated refused list (refused the deployed server on 2026-12-08). The gate
    // answers for it, so asking only wrote a new refusal record with that day's date (the Track record then said "since
    // 2026-12-21"). Now nothing is asked or written, and every surface says since when the source has refused.
    if (fetchImpl === fetch) {
      const gate = (await import("./ingest/refused-hosts.ts")).gatedHost(new URL(API).host);
      if (gate) return { ...blank("paused", earningsHeldNote(gate.since ?? null, await forwardTally(sql))), forward: await forwardTally(sql) };
    }
    if (sql) {
      const refusal = await readKv<{ at?: string }>(sql, NASDAQ_REFUSAL).catch(() => null);
      const at = refusal?.value?.at ? Date.parse(refusal.value.at) : NaN;
      if (Number.isFinite(at) && t - at < DAY) return { ...blank("paused", "Earnings not read: the source refused a request in the last day, so the site is not asking it."), forward: await forwardTally(sql) };
    }
    const urls = [`${API}/company/${symbol}/earnings-surprise`, `${API}/analyst/${symbol}/earnings-date`, `${API}/analyst/${symbol}/earnings-forecast`];
    const got: Got[] = [];
    for (const u of urls) {
      const g = await get(u, fetchImpl);
      got.push(g);
      if (g && "refused" in g) {
        if (sql) await writeKv(sql, NASDAQ_REFUSAL, { host: "api.nasdaq.com", status: g.refused, at: now.toISOString() }).catch(() => undefined);
        return { ...blank("paused", "Earnings not read: the source refused the request. The site will not ask again for a day."), forward: await forwardTally(sql) };
      }
    }
    if (!got[0]) return { ...blank("unanswered", "Earnings not read: the source did not answer."), forward: await forwardTally(sql) };
    const json = (g: Got) => (g && "json" in g ? g.json : null);
    stored = { at: now.toISOString(), quarters: parseSurprises(json(got[0])), next: parseEarningsDate(json(got[1]), symbol), revisions: parseRevisions(json(got[2])), forecasts: parseForecasts(json(got[2])) };
    if (sql) await writeKv(sql, key, stored).catch(() => undefined);
  }
  if (!stored.quarters.length) return { ...blank("none", "Nasdaq lists no earnings reports for this symbol. Funds do not report earnings, and a newly listed company has no record yet."), readAt: stored.at, forward: await forwardTally(sql) };
  const chance = beatChance(stored.quarters, R);
  if (sql) await logAndGrade(sql, symbol, { chance, quarters: stored.quarters, next: stored.next }, now).catch(() => undefined);
  return { symbol, status: "ok", note: null, chance, quarters: stored.quarters, next: stored.next, revisions: stored.revisions, forecasts: stored.forecasts ?? null, readAt: stored.at, forward: await forwardTally(sql) };
}

/** Collector step: re-read up to three companies whose stored chance is past due, so it gets graded. */
export async function gradeEarningsBeat(sql: Sql, now: Date = new Date(), fetchImpl: Fetcher = fetch): Promise<string> {
  const due = await sql<{ subject: string }>`select subject from estimates where kind = ${KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by due_at limit 3`;
  let graded = 0;
  // Bug sweep 3: the reader's host is on the refused list (ingest/refused-hosts.ts), so nothing can be read. Before
  // this the kept copy of the first due company was deleted and the note said only "the source is paused", which the
  // run log files as a NEW failure on every run once one chance is past due. Now nothing is deleted and the note names
  // the host, so it is listed with the other standing refusals.
  const host = new URL(API).host;
  if (due.length && fetchImpl === fetch && (await import("./ingest/refused-hosts.ts")).gatedHost(host)) {
    const gate = (await import("./ingest/refused-hosts.ts")).gatedHost(host);
    return `grade earnings beat stopped: not grading: source refused since ${gate?.since ?? "an earlier day"} (${host}); not asked again until the owner clears it, and never switched to another host; ${due.length} due and not graded`;
  }
  for (const row of due) {
    await sql`delete from kv where key = ${`earnings-outlook:${row.subject}`}`;
    const o = await loadEarningsOutlook(row.subject, now, fetchImpl, sql);
    if (o.status === "paused") return `grade earnings beat stopped: the source is paused; ${graded} graded`;
    const [still] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${KIND} and subject = ${row.subject} and graded_at is null and due_at < ${now.toISOString()}::timestamptz`;
    if (!still?.n) graded += 1;
    // Not yet reported: look again in a week rather than every run.
    else await sql`update estimates set due_at = ${new Date(now.getTime() + 7 * DAY).toISOString()}::timestamptz where kind = ${KIND} and subject = ${row.subject} and graded_at is null`;
  }
  const f = await forwardTally(sql);
  // Named (bug sweep 3): the run log showed "0 due, 0 graded; …" with nothing to say which step wrote it.
  return `grade earnings beat: ${due.length} due, ${graded} graded; ${f.graded} graded in all (${f.hits} beat), ${f.open} waiting`;
}
