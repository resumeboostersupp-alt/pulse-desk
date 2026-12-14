// The filings forward record (register 2026-12-14-filings-d1-forward and its rows addendum). Store reads and one
// insert; no outside host. Written once per New York session after the close by the filings Actions job
// (/api/jobs?filings=forward), inside the database window: on the last session of a month, each company's A1 similarity
// quintile and C1 quintiles; on any session, the B1 events and B2 guidance classes whose entry session it is. Rows are
// never rewritten (unique kind, subject, slot). Graded once, at judgment (2027-12-31), by the registered scorer from
// closes_daily; the rows themselves are not graded one by one.
import { VERSION } from "./define.ts";
import { isSession, nextSession } from "../nyse-calendar.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FWD_KIND = "filings-fwd";
export const FWD_REGISTER = "2026-12-14-filings-d1-forward";
export const MEASURES = ["share_chg_12m", "accruals", "gross_prof", "asset_growth", "sue_xbrl", "fscore"] as const;
const MIN_COMPANIES = 100;

/** New York's calendar day at `ms`. */
export function newYorkDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
/** Whether `day` is the last session of its month. */
export function lastSessionOfMonth(day: string): boolean {
  return isSession(day) && nextSession(day).slice(0, 7) !== day.slice(0, 7);
}

/** Quintile 1..5 of each value among `rows` (ties share the lower rank); null below MIN_COMPANIES values. */
export function quintiles(rows: ReadonlyArray<[string, number]>): Map<string, number> | null {
  if (rows.length < MIN_COMPANIES) return null;
  const sorted = [...rows].sort((a, b) => a[1] - b[1]);
  const out = new Map<string, number>();
  sorted.forEach(([k], i) => out.set(k, Math.min(5, Math.floor((i * 5) / sorted.length) + 1)));
  return out;
}

type Reading = Record<string, number | string | string[]>;

export async function writeForward(sql: Sql, now = Date.now()): Promise<string> {
  const day = newYorkDay(now);
  if (!isSession(day)) return `filings forward: ${day} is not a session`;
  const nyHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date(now)));
  if (nyHour < 17) return "filings forward: written after 17:00 New York";
  const readings = new Map<string, Reading>();
  const put = (cik: string, k: string, v: number | string | string[]) => {
    const r = readings.get(cik) ?? {};
    r[k] = v;
    readings.set(cik, r);
  };
  if (lastSessionOfMonth(day)) {
    // A1: each company's latest 10-K or 10-Q accepted within 120 days, its year-over-year similarity.
    const sims = await sql<{ cik: string; v: number }>`
      select distinct on (f.cik) f.cik, (f.f->>'sim_doc_yoy')::float8 as v
      from filing_features f join filing_queue q on q.accession = f.accession
      where f.version = ${VERSION} and q.kind = 'periodic' and f.f ? 'sim_doc_yoy' and f.known_at <= ${new Date(now).toISOString()}::timestamptz
        and f.known_at > ${new Date(now - 120 * 86_400_000).toISOString()}::timestamptz
      order by f.cik, f.known_at desc`;
    const qs = quintiles(sims.filter((r) => Number.isFinite(r.v)).map((r) => [r.cik, r.v]));
    if (qs) for (const [cik, q] of qs) put(cik, "sim_q", q);
    // C1: each company's measures from its latest filing with figures, known by now and within 200 days.
    const ms = await sql<{ cik: string; f: unknown }>`
      select distinct on (f.cik) f.cik, f.f from filing_features f
      where f.version = ${VERSION} and f.f ? 'xbrl_end' and f.known_at <= ${new Date(now).toISOString()}::timestamptz
        and f.known_at > ${new Date(now - 200 * 86_400_000).toISOString()}::timestamptz
      order by f.cik, f.known_at desc`;
    for (const m of MEASURES) {
      const vals: Array<[string, number]> = [];
      for (const r of ms) {
        const f = (typeof r.f === "string" ? JSON.parse(r.f) : r.f) as Record<string, unknown>;
        const v = f[m];
        if (typeof v === "number" && Number.isFinite(v)) vals.push([r.cik, v]);
      }
      const q = quintiles(vals);
      if (q) for (const [cik, n] of q) put(cik, `${m}_q`, n);
    }
  }
  // B1 events and B2 guidance whose entry session is today.
  const evs = await sql<{ cik: string; arm: string }>`select cik, arm from filing_events where entry_session = ${day}::date`;
  for (const e of evs) put(e.cik, "events", [...((readings.get(e.cik)?.events as string[] | undefined) ?? []), e.arm]);
  const prs = await sql<{ cik: string; g: string }>`
    select f.cik, f.f->>'guidance' as g from filing_features f join filing_queue q on q.accession = f.accession
    where f.version = ${VERSION} and q.kind = 'pr' and f.entry_session = ${day}::date and f.f ? 'guidance'`;
  for (const p of prs) if (p.g === "RAISED" || p.g === "CUT") put(p.cik, "guidance", p.g);
  if (!readings.size) return `filings forward: nothing decided on ${day}`;
  const syms = await sql<{ cik: string; symbol: string | null }>`select cik, symbol from filing_companies where cik = any(${[...readings.keys()]}::text[])`;
  const symOf = new Map(syms.map((s) => [s.cik, s.symbol]));
  const rows = [...readings.entries()].filter(([cik]) => symOf.get(cik)).map(([cik, r]) => ({ subject: String(symOf.get(cik)), detail: { registerId: FWD_REGISTER, version: VERSION, cik, entry: nextSession(day), readings: r } }));
  const due = new Date(now + 180 * 86_400_000).toISOString();
  const got = await sql.query(
    `insert into estimates (kind, subject, slot, due_at, detail)
     select $1, x.subject, $2, $3::timestamptz, x.detail from jsonb_to_recordset($4::jsonb) as x(subject text, detail jsonb)
     on conflict (kind, subject, slot) do nothing returning id`,
    [FWD_KIND, day, due, JSON.stringify(rows)],
  );
  return `filings forward: ${(got as unknown[]).length} rows for ${day}`;
}
