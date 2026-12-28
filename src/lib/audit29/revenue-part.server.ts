// audit29: how many kept SEC copies hold only part of a company's revenue. The copy's reader takes the contract-revenue
// tag first, and a landlord's rent, a lender's interest and an insurer's premiums are outside that tag. Counts only, by
// sector, through GET /api/collect?only=audit1&family=audit29&step=revenue-part (cron secret; run by a person inside the
// database window). Store only: it reads the two kept figures of the same quarter, and asks no host for anything.
import type { Sql } from "../db.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const SEC = "sec-fundamentals:";
const NASDAQ = ["cheap-growth-figs:", "growth-any-figs:"] as const;
export const OFF_BY = 0.2;

export type SecQ = readonly [end: string, revenue: number | null, operatingCashFlow: number | null, netIncome: number | null];
export type OtherQ = { end: string; revenue: { lo: number; hi: number } | null };
export type Compared = { end: string; ratio: number; off: "below" | "above" | null };

/** The newest quarter both sources hold (ends within 10 days), and whether the copy is over 20% away from the other's figure. */
export function compareRevenue(sec: readonly SecQ[], other: readonly OtherQ[]): Compared | null {
  for (const [end, rev] of [...sec].sort((a, b) => (a[0] < b[0] ? 1 : -1))) {
    if (rev == null || !Number.isFinite(rev)) continue;
    const o = other.find((q) => q.revenue && q.revenue.hi > 0 && Math.abs(Date.parse(q.end) - Date.parse(end)) <= 10 * 86_400_000);
    if (!o) continue;
    const { lo, hi } = o.revenue!;
    // The other source rounds some figures to a range: the copy is measured from its near edge.
    const off = rev < lo * (1 - OFF_BY) ? "below" : rev > hi * (1 + OFF_BY) ? "above" : null;
    return { end, ratio: rev / ((lo + hi) / 2), off };
  }
  return null;
}
/** Cash from operations, or profit, above revenue in every one of the newest four quarters: the revenue cannot be whole. */
export function impossible(sec: readonly SecQ[]): boolean {
  const q = [...sec].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 4);
  return q.length === 4 && q.every(([, rev, ocf, ni]) => rev != null && Math.max(ocf ?? -Infinity, ni ?? -Infinity) > rev);
}

type Cell = { copies: number; compared: number; below: number; above: number; belowHalf: number; impossible: number; listed: number; listedBelow: number };
const cell = (): Cell => ({ copies: 0, compared: 0, below: 0, above: 0, belowHalf: 0, impossible: 0, listed: 0, listedBelow: 0 });

async function sectors(): Promise<Map<string, string>> {
  const [{ universe }, { cheapUniverse }, { listingSymbol }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts"), import("../day-listing.ts")]);
  const out = new Map<string, string>();
  for (const m of [...cheapUniverse.markets, ...universe.markets]) { const s = listingSymbol(m.s).replace(/\./g, "-"); out.set(s, m.sec || out.get(s) || ""); }
  return out;
}

export async function revenuePart(sql: Sql, sectorOf?: ReadonlyMap<string, string>) {
  const sec = sectorOf ?? (await sectors());
  const listed = new Set((await sql<{ symbol: string }>`select symbol from value_rows where rank is not null`.catch(() => [])).map((r) => String(r.symbol).replace(/\./g, "-")));
  const other = new Map<string, OtherQ[]>();
  for (const prefix of NASDAQ) {
    for (const r of await sql<{ s: string; q: unknown }>`select substr(key, ${prefix.length + 1}::int) as s, value->'figures'->'quarters' as q from kv where key like ${`${prefix}%`} and jsonb_typeof(value->'figures'->'quarters') = 'array'`) {
      const s = String(r.s).replace(/\./g, "-"), q = asJson<OtherQ[]>(r.q).filter((x) => x && typeof x.end === "string");
      const newest = (x: readonly OtherQ[] | undefined) => (x ?? []).filter((y) => y.revenue).reduce((a, y) => (y.end > a ? y.end : a), "");
      if (newest(q) > newest(other.get(s))) other.set(s, q);
    }
  }
  const bySector: Record<string, Cell> = {}, byTag: Record<string, { compared: number; below: number; above: number }> = {}, all = cell();
  const rows = await sql<{ s: string; tag: string | null; q: unknown }>`
    select substr(key, ${SEC.length + 1}::int) as s, value->'data'->'tags'->>'revenue' as tag,
      (select jsonb_agg(jsonb_build_array(x->'end', coalesce((select r->1 from jsonb_array_elements(coalesce(kv.value->'data'->'held'->'quarters', kv.value->'data'->'off'->'quarters')) r where r->0 = x->'end' limit 1), w.f->'revenue', x->'revenue'), coalesce(w.f->'operatingCashFlow', x->'operatingCashFlow'), coalesce(w.f->'netIncome', x->'netIncome'))) from jsonb_array_elements(value->'data'->'quarters') x
        left join lateral (select jsonb_object_agg(c->>1, c->2) as f from jsonb_array_elements(case when jsonb_typeof(kv.value->'data'->'wrong'->'cells') = 'array' then kv.value->'data'->'wrong'->'cells' else '[]'::jsonb end) c where c->>0 = 'q:' || (x->>'end')) w on true) as q
    from kv where key like ${`${SEC}%`} and jsonb_typeof(value->'data'->'quarters') = 'array'`;
  for (const r of rows) {
    const q = asJson<SecQ[] | null>(r.q) ?? [], c = compareRevenue(q, other.get(r.s) ?? []), bad = impossible(q), on = listed.has(r.s);
    const t = (byTag[r.tag ?? "none"] ??= { compared: 0, below: 0, above: 0 });
    for (const x of [all, (bySector[sec.get(r.s) || "not known"] ??= cell())]) {
      x.copies++;
      if (on) x.listed++;
      if (bad) x.impossible++;
      if (!c) continue;
      x.compared++;
      if (c.off === "below") { x.below++; if (c.ratio < 0.5) x.belowHalf++; if (on) x.listedBelow++; }
      if (c.off === "above") x.above++;
    }
    if (c) { t.compared++; if (c.off) t[c.off]++; }
  }
  return { at: new Date().toISOString(), offBy: OFF_BY, all, bySector, byTag };
}

export async function runAudit29(sql: Sql, params: URLSearchParams): Promise<unknown> {
  if (params.get("step") === "revenue-part") return revenuePart(sql);
  return { ok: false, error: "step must be revenue-part" };
}
