// e2e6: read-only checks, through GET /api/collect?only=audit1&family=e2e6&step=<step> (cron secret; run by a person
// inside the database window). Store reads only, nothing written, no outside request.
//   step=write-counts&day=YYYY-MM-DD   the Opportunities and Best buys records of a session: the counts each kept at its
//                                      write (2026-12-25-e2e6-record-write-counts; absent on records written before it),
//                                      beside the same counts from today's rows, with the outside-the-record BUYs split
//                                      by cause (Marketstack's history, more than 400 days of closes, neither now)
//   step=ttm-past-year[&offset=0&limit=800]  the kept SEC copies whose twelve months a year-plus-year-to-date rule could
//                                      reach: four quarters in a row that are not the fiscal year and lack a figure, and
//                                      copies with no twelve months because the quarters are not four in a row
import type { Sql } from "../db.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import { sameTwelveYear, TTM_FIELDS } from "../e2e4/ttm-year.ts";
import { countsAddUp, writeCountsLine, type WriteCounts } from "./write-counts.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function writeCountsCheck(sql: Sql, day: string): Promise<unknown> {
  if (!DAY.test(day)) return { ok: false, error: "day must be YYYY-MM-DD" };
  const [{ readOppInputs, sessionCoverage, writeCountsOf }, { readBestInputs }, { OUTSIDE_RECORD_NOTE }, { OPPS_KIND }, { BEST_KIND }, { rankBest }] = await Promise.all([
    import("../screener-opps.server.ts"), import("../screener-best.server.ts"), import("../screener-scan.ts"), import("../screener-opps.ts"), import("../screener-best.ts"), import("../screener-best.ts"),
  ]);
  const stored = await sql<{ kind: string; quoted: number | null; made_at: string | null; wc: unknown }>`
    select kind, quoted, made_at::text as made_at, detail->'writeCounts' as wc from estimates where kind = any(${[OPPS_KIND, BEST_KIND]}::text[]) and subject = 'stocks' and slot = ${day}`;
  const of = (k: string) => stored.find((r) => r.kind === k);
  // Today's rows through the writers' own filters (what a record written now would keep).
  const { coverage } = await sessionCoverage(sql, day);
  const one = (await import("../sig7/one-class.server.ts")).oneClassOf;
  // sig13 (2026-12-25-sig13-blank-check-trust-band): the writers leave trust-band blank-check listings out, so "now" does too.
  const { leaveOutTrustBand } = await import("../sig13/trust-band.ts");
  const opp = await readOppInputs(sql, day);
  const oppDay = opp.inputs.filter((x) => x.day === day);
  const oppOut = oppDay.filter((x) => (x.reason ?? "").includes(OUTSIDE_RECORD_NOTE)).map((x) => x.symbol);
  const oppTrust = leaveOutTrustBand(oppDay.filter((x) => !(x.reason ?? "").includes(OUTSIDE_RECORD_NOTE)));
  const oppOne = await one(sql, oppTrust.kept);
  const oppNow = await writeCountsOf(sql, { at: Date.now(), buysRead: opp.inputs.length, otherSession: opp.inputs.length - oppDay.length, outside: oppOut, trustBand: oppTrust.left.length, oneClass: oppOne.dropped.length, kept: oppOne.kept.length, coverage });
  const best = await readBestInputs(sql, day);
  const bestDay = best.inputs.filter((x) => x.day === day);
  const bestTrust = leaveOutTrustBand(bestDay);
  const bestOne = await one(sql, bestTrust.kept);
  const ranked = rankBest(bestOne.kept);
  const bestOut = bestOne.kept.filter((x) => (x.reason ?? "").includes(OUTSIDE_RECORD_NOTE)).map((x) => x.symbol);
  const bestNow = await writeCountsOf(sql, { at: Date.now(), buysRead: best.inputs.length, otherSession: best.inputs.length - bestDay.length, outside: bestOut, trustBand: bestTrust.left.length, oneClass: bestOne.dropped.length, kept: ranked.length, coverage, notTradable: ranked.filter((b) => !b.tradable).length, pool: ranked.filter((b) => b.tradable).length });
  const rec = (k: string, kind: "opportunities" | "best") => {
    const r = of(k);
    const wc = r?.wc ? asJson<WriteCounts>(r.wc) : null;
    return { written: !!r, madeAt: r?.made_at ?? null, count: r ? Number(r.quoted ?? 0) : null, writeCounts: wc, line: wc ? writeCountsLine(wc, kind) : r ? "written before e2e6: no counts kept at the write" : "no stored record for that session", addsUp: wc ? countsAddUp(wc, kind === "opportunities") : null };
  };
  return {
    day,
    opportunities: { stored: rec(OPPS_KIND, "opportunities"), now: oppNow, nowLine: writeCountsLine(oppNow, "opportunities"), outsideExamples: oppOut.slice(0, 40) },
    best: { stored: rec(BEST_KIND, "best"), now: bestNow, nowLine: writeCountsLine(bestNow, "best") },
  };
}

export type PastYear = {
  read: number; offset: number; next: number | null;
  fourQuarters: number; sameYear: number; notSameYear: number;
  /** Four quarters in a row, not the fiscal year, at least one figure not known (the pool a year-plus-year-to-date rule could reach). */
  notSameYearLacking: number; lackingRevenue: number; byField: Record<string, number>;
  /** No twelve months at all: quarters on file but not four in a row, and the newest year older than the newest quarter. */
  noTwelveMonths: number;
  examples: Array<{ s: string; end: string | null; fields: string[] }>;
  lines: string[];
};

/** Pure: one kept copy's case for the past-the-year question. */
export function pastYearCase(f: Pick<Fundamentals, "quarters" | "years" | "ttm"> | null | undefined): { four: boolean; sameYear: boolean; lacking: string[]; noTwelve: boolean } {
  if (!f) return { four: false, sameYear: false, lacking: [], noTwelve: false };
  const quarters = f.quarters ?? [];
  const years = f.years ?? [];
  if (!f.ttm || f.ttm.basis == null) return { four: false, sameYear: false, lacking: [], noTwelve: quarters.length > 0 };
  if (f.ttm.basis !== "four quarters") return { four: false, sameYear: false, lacking: [], noTwelve: false };
  const sameYear = sameTwelveYear(quarters, years) != null;
  const lacking = sameYear ? [] : TTM_FIELDS.filter((k) => !(typeof f.ttm![k] === "number" && Number.isFinite(f.ttm![k] as number)));
  return { four: true, sameYear, lacking: [...lacking], noTwelve: false };
}

export async function pastYearCorpus(sql: Sql, offset: number, limit: number): Promise<PastYear> {
  const off = Math.max(0, Math.floor(offset) || 0);
  const lim = Math.max(1, Math.min(2000, Math.floor(limit) || 800));
  const rows = await sql<{ key: string; q: unknown; y: unknown; t: unknown }>`
    select key, value->'data'->'quarters' as q, value->'data'->'years' as y, value->'data'->'ttm' as t from kv
    where key like 'sec-fundamentals:%' order by key offset ${off} limit ${lim}`;
  const out: PastYear = { read: rows.length, offset: off, next: rows.length === lim ? off + lim : null, fourQuarters: 0, sameYear: 0, notSameYear: 0, notSameYearLacking: 0, lackingRevenue: 0, byField: {}, noTwelveMonths: 0, examples: [], lines: [] };
  for (const r of rows) {
    const q = asJson<Fundamentals["quarters"]>(r.q);
    const y = asJson<Fundamentals["years"]>(r.y);
    const c = pastYearCase(Array.isArray(q) && Array.isArray(y) ? { quarters: q, years: y, ttm: asJson<Fundamentals["ttm"]>(r.t) } : null);
    if (c.noTwelve) out.noTwelveMonths++;
    if (!c.four) continue;
    out.fourQuarters++;
    if (c.sameYear) out.sameYear++;
    else out.notSameYear++;
    if (!c.lacking.length) continue;
    out.notSameYearLacking++;
    if (c.lacking.includes("revenue")) out.lackingRevenue++;
    for (const k of c.lacking) out.byField[k] = (out.byField[k] ?? 0) + 1;
    if (out.examples.length < 60) out.examples.push({ s: r.key.slice("sec-fundamentals:".length), end: asJson<Fundamentals["ttm"]>(r.t)?.end ?? null, fields: c.lacking });
  }
  const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(2)}%` : "–");
  out.lines.push(`${out.read} kept copies read (from ${off}); ${out.fourQuarters} with four-quarter twelve months, ${out.notSameYear} not the newest fiscal year; ${out.notSameYearLacking} of those lack a figure (${pct(out.notSameYearLacking, out.fourQuarters)} of four-quarter copies), ${out.lackingRevenue} revenue; ${out.noTwelveMonths} copies have no twelve months at all`);
  out.lines.push("An upper bound: a kept copy holds three-month quarters and fiscal years only, so whether the filings' year-to-date figures would fill a gap is not readable from the store.");
  if (out.next != null) out.lines.push(`more copies: read again with offset=${out.next}`);
  return out;
}

export async function runE2e6(sql: Sql, params: URLSearchParams): Promise<unknown> {
  const step = params.get("step") ?? "";
  const at = new Date().toISOString();
  if (step === "write-counts") return { at, ...((await writeCountsCheck(sql, params.get("day") ?? "")) as object) };
  if (step === "ttm-past-year") return { at, ...(await pastYearCorpus(sql, Number(params.get("offset") ?? 0), Number(params.get("limit") ?? 800))) };
  return { ok: false, error: "step must be one of write-counts, ttm-past-year" };
}
