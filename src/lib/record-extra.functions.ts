import { createServerFn } from "@tanstack/react-start";
import { PRICE_BANDS } from "@/lib/events";
import { plainUnavailable } from "./plain-unavailable.ts";

// Read-only views for the Record page of things the collector already stores and the page did not show: the settled
// crowd contracts split by the page they came from, the ones closed without a score, the newest settled rows in full,
// and what is held for each market in `price_points`. Nothing here writes or grades.

export type CrowdBand = { band: number; n: number; yes: number; price: number | null };
export type CrowdGroup = { group: string; settled: number; /** Closed with no yes-or-no result, so never scored. */ voided: number; waiting: number; bands: CrowdBand[] };
export type SettledRow = {
  ticker: string;
  /** The day the price was written down. */
  day: string;
  gradedAt: string | null;
  group: string;
  title: string;
  label: string;
  /** The crowd's price for "yes" when written down, 0 to 1. */
  quoted: number | null;
  /** This site's own chance on the same row, when it gave one. */
  ours: number | null;
  /** Hours left before the contract closed when the price was written down. */
  hoursLeft: number | null;
  /** true = it happened, false = it did not, null = closed without a score. */
  hit: boolean | null;
  /** The figure the exchange settled on, when it published one. */
  value: string | null;
};
export type PriceMark = { symbol: string; kind: string; points: number; first: string | null; last: string | null; price: number | null };
export type RecordExtra = {
  crowd: { groups: CrowdGroup[]; voided: number; newest: SettledRow[] } | null;
  marks: { symbols: number; rows: PriceMark[] } | null;
  unavailable: string | null;
};

const NEWEST = 60;
const MARKS_CAP = 200;
const groupOf = (g: unknown) => (g === "Climate" ? "Weather" : typeof g === "string" && g ? g : "Other");
const numOrNull = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export const loadRecordExtra = createServerFn({ method: "GET" }).handler(async (): Promise<RecordExtra> => {
  let sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
  try {
    sql = await (await import("@/lib/db")).getSql();
  } catch (error) {
    return { crowd: null, marks: null, unavailable: plainUnavailable(error, "The database did not answer.", "record-extra.functions.ts") };
  }
  let crowd: RecordExtra["crowd"] = null;
  try {
    const counts = await sql<{ grp: string | null; settled: number; voided: number; waiting: number }>`
      select detail->>'group' as grp,
        count(*) filter (where hit is not null) as settled,
        count(*) filter (where graded_at is not null and hit is null) as voided,
        count(*) filter (where graded_at is null) as waiting
      from estimates where kind = 'crowd' group by 1`;
    // Bucketed in the database over every settled row, with the same band edges as the Record headline table, so the
    // two tables agree (audit M5; this used to read the newest 50,000 rows).
    const { BAND_EDGES, BAND_TOP } = await import("@/lib/ledger-sql");
    const settled = await sql.query<{ grp: string | null; band: number; n: number; yes: number; total: number }>(
      `select detail->>'group' as grp, width_bucket(quoted, $1::float8[]) as band, count(*)::int as n, count(*) filter (where hit)::int as yes, sum(quoted) as total
       from estimates where kind = 'crowd' and hit is not null and quoted >= 0 and quoted < $2 group by 1, 2`,
      [BAND_EDGES, BAND_TOP],
    );
    const groups = new Map<string, CrowdGroup & { sums: number[] }>();
    const cell = (name: string) => {
      let g = groups.get(name);
      if (!g) groups.set(name, (g = { group: name, settled: 0, voided: 0, waiting: 0, bands: PRICE_BANDS.map((_, band) => ({ band, n: 0, yes: 0, price: null })), sums: PRICE_BANDS.map(() => 0) }));
      return g;
    };
    for (const row of counts) {
      const g = cell(groupOf(row.grp));
      g.settled += Number(row.settled) || 0;
      g.voided += Number(row.voided) || 0;
      g.waiting += Number(row.waiting) || 0;
    }
    for (const row of settled) {
      const band = Number(row.band);
      const g = cell(groupOf(row.grp));
      if (!g.bands[band]) continue;
      g.bands[band].n += Number(row.n) || 0;
      g.sums[band] += Number(row.total) || 0;
      g.bands[band].yes += Number(row.yes) || 0;
    }
    const newest = await sql<Record<string, unknown>>`
      select subject, slot, to_char(graded_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as graded, quoted, hit,
        detail->>'group' as grp, detail->>'title' as title, detail->>'label' as label, detail->>'ours' as ours, detail->>'hoursLeft' as hours_left,
        outcome->>'value' as value
      from estimates where kind = 'crowd' and graded_at is not null order by graded_at desc, id desc limit ${NEWEST}`;
    const list = [...groups.values()].map(({ sums, ...g }) => ({ ...g, bands: g.bands.map((b, i) => ({ ...b, price: b.n ? sums[i] / b.n : null })) })).sort((a, b) => b.settled - a.settled);
    crowd = {
      groups: list,
      voided: list.reduce((sum, g) => sum + g.voided, 0),
      newest: newest.map((r) => ({
        ticker: String(r.subject ?? ""),
        day: String(r.slot ?? "").slice(0, 10),
        gradedAt: r.graded == null ? null : String(r.graded),
        group: groupOf(r.grp),
        title: typeof r.title === "string" ? r.title : "",
        label: typeof r.label === "string" ? r.label : "",
        quoted: numOrNull(r.quoted),
        ours: numOrNull(r.ours),
        hoursLeft: numOrNull(r.hours_left),
        hit: r.hit == null ? null : !!r.hit,
        value: typeof r.value === "string" && r.value.trim() ? r.value.trim().slice(0, 40) : null,
      })),
    };
  } catch {
    crowd = null;
  }
  let marks: RecordExtra["marks"] = null;
  try {
    const [{ n }] = await sql<{ n: number }>`select count(distinct symbol) as n from price_points`;
    const rows = await sql<Record<string, unknown>>`
      select p.symbol, p.kind, p.n, to_char(p.first_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as first, to_char(p.last_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as last, l.price
      from (select symbol, max(kind) as kind, count(*) as n, min(at) as first_at, max(at) as last_at from price_points group by symbol) p
      join price_points l on l.symbol = p.symbol and l.at = p.last_at
      order by p.n desc, p.symbol limit ${MARKS_CAP}`;
    marks = {
      symbols: Number(n) || 0,
      rows: rows.map((r) => ({ symbol: String(r.symbol), kind: String(r.kind ?? ""), points: Number(r.n) || 0, first: r.first == null ? null : String(r.first), last: r.last == null ? null : String(r.last), price: numOrNull(r.price) })),
    };
  } catch {
    marks = null;
  }
  return { crowd, marks, unavailable: null };
});
