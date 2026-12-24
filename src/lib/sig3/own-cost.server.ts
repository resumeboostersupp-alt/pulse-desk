// sig3 (register 2026-12-24-sig3-own-cost-reread): the read-only re-read of the graded stock buy records at the site's
// own cost line. Reads only; nothing is written. Mounted as /api/jobs?mode=sig3-own-cost by the integrator (jobs.ts
// is another builder's file this round; the hunk is in the sig3 hand-back).
import type { Sql } from "../db.ts";
import { reread, rereadMean, type Reread } from "./own-cost.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day10 = (x: unknown) => String(x).slice(0, 10);

type Row = { slot: string; outcome: unknown; detail: unknown };

export async function sig3OwnCost(sql: Sql) {
  // Best buys: the top's names per horizon, closes from the session's record.
  const bestDays = new Map((await sql<Row>`select slot::text as slot, null as outcome, detail from estimates where kind = 'screener4-best-day' and subject = 'stocks'`).map((r) => [day10(r.slot), asJson<{ top?: Array<[string, string, number, number]> }>(r.detail)]));
  const best: Array<{ horizon: number; day: string } & Reread> = [];
  for (const h of [5, 20, 60]) {
    for (const r of await sql<Row>`select slot::text as slot, outcome, null as detail from estimates where kind = ${`screener4-best-${h}`} and subject = 'stocks' and outcome is not null order by slot`) {
      const o = asJson<{ names?: Array<[string, number]> }>(r.outcome);
      const closes = new Map((bestDays.get(day10(r.slot))?.top ?? []).map((t) => [String(t[0]), Number(t[3])]));
      best.push({ horizon: h, day: day10(r.slot), ...reread(o.names ?? [], closes) });
    }
  }
  // Every-listing record: the judged arm (liquid BUYs), 20 sessions on the day row, 60 on its own rows.
  const wideDays = await sql<Row>`select slot::text as slot, outcome, detail from estimates where kind = 'screener2-wide-day' and subject = 'stocks'`;
  const wideClose = new Map(wideDays.map((r) => [day10(r.slot), new Map((asJson<{ rows?: Array<[string, string, number, number]> }>(r.detail).rows ?? []).map((x) => [String(x[0]), Number(x[3])]))]));
  const wide: Array<{ horizon: number; day: string } & Reread> = [];
  const armOf = (o: unknown) => (asJson<{ names?: Array<[string, string, number]> }>(o).names ?? []).filter((x) => x[1] === "buyLiquid").map((x) => [x[0], x[2]] as const);
  for (const r of wideDays) if (r.outcome) wide.push({ horizon: 20, day: day10(r.slot), ...reread(armOf(r.outcome), wideClose.get(day10(r.slot)) ?? new Map()) });
  for (const r of await sql<Row>`select slot::text as slot, outcome, null as detail from estimates where kind = 'screener3-wide-60' and subject = 'stocks' and outcome is not null order by slot`) {
    wide.push({ horizon: 60, day: day10(r.slot), ...reread(armOf(r.outcome), wideClose.get(day10(r.slot)) ?? new Map()) });
  }
  // Opportunities: means only, so each group's labelled names come from the record less the outcome's unlabelled names.
  const opps = [];
  for (const r of await sql<Row>`select slot::text as slot, outcome, detail from estimates where kind = 'screener3-opps-day' and subject = 'stocks' and outcome is not null order by slot`) {
    const o = asJson<{ agree: { n: number; mean: number | null }; alone: { n: number; mean: number | null }; splitUnlabelled?: string[]; unlabelledLast?: Array<[string, ...unknown[]]> }>(r.outcome);
    const out = new Set([...(o.splitUnlabelled ?? []), ...(o.unlabelledLast ?? []).map((x) => String(x[0]))]);
    const rows = (asJson<{ rows?: Array<[string, number, string, number, string | null]> }>(r.detail).rows ?? []).filter((x) => x[4] === "liquid" && !out.has(String(x[0])));
    const agree = rereadMean(o.agree?.mean ?? null, o.agree?.n ?? 0, rows.filter((x) => x[1] >= 2).map((x) => Number(x[3])));
    const alone = rereadMean(o.alone?.mean ?? null, o.alone?.n ?? 0, rows.filter((x) => x[1] < 2).map((x) => Number(x[3])));
    const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : Math.round((a - b) * 1e6) / 1e6);
    opps.push({ day: day10(r.slot), agree, alone, diff: { recorded: diff(agree.recorded, alone.recorded), ownCost: diff(agree.ownCost, alone.ownCost) }, exact: agree.exact && alone.exact });
  }
  const sessions = (xs: ReadonlyArray<{ day: string }>) => new Set(xs.map((x) => x.day)).size;
  return {
    ok: true as const,
    registerId: "2026-12-24-sig3-own-cost-reread",
    costs: "records: 1% a round trip under $5, else 0.5%; site's line: 2% under $5, 1% from $5 to under $10, 0.5% at $10 or more",
    best, wide, opps,
    note: `Re-read at the site's own costs (descriptive, decides nothing): Best buys ${sessions(best)} graded sessions, every-listing record ${sessions(wide)}, Opportunities ${opps.length}.`,
  };
}
