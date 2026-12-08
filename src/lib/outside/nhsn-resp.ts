// CDC's weekly hospital respiratory data (NHSN Hospital Respiratory Data, data.cdc.gov dataset ua7e-t2fy, Socrata,
// keyless, public domain) in place of Delphi FluView, which serves nothing after 2026-09-22 (sources round 3,
// 2026-12-08). For the whole US ("USA" jurisdiction): new hospital admissions with confirmed flu, COVID-19 and RSV each
// week, and the share of hospitals that reported that week. The newest weeks are incomplete (fewer hospitals have
// reported) and are revised upward later, so the share is always shown beside the count.
//
//   GET https://data.cdc.gov/resource/ua7e-t2fy.json?$select=…&$where=jurisdiction='USA'&$order=weekendingdate DESC&$limit=60
// One request every 12 hours (the data change weekly, usually on Wednesday or Friday). Context only, in no score.
import type { OutsideQuestion, OutsideRead } from "./types.ts";

export const NHSN_DATASET = "ua7e-t2fy";
export const NHSN_PAGE = "https://data.cdc.gov/Public-Health-Surveillance/Weekly-Hospital-Respiratory-Data-HRD-Metrics-by-Ju/ua7e-t2fy";
export const NHSN_FIELDS = ["weekendingdate", "jurisdiction", "totalconfflunewadm", "totalconfc19newadm", "totalconfrsvnewadm", "totalconfflunewadmperchosprep"] as const;

export function nhsnUrl(limit = 60): string {
  const q = new URLSearchParams({ $select: NHSN_FIELDS.join(","), $where: "jurisdiction='USA'", $order: "weekendingdate DESC", $limit: String(limit) });
  return `https://data.cdc.gov/resource/${NHSN_DATASET}.json?${q.toString()}`;
}

export type RespWeek = { week: string; flu: number | null; covid: number | null; rsv: number | null; reportingPct: number | null };

const n = (x: unknown): number | null => {
  if (typeof x !== "string" && typeof x !== "number") return null;
  if (typeof x === "string" && !x.trim()) return null;
  const v = Number(x);
  return Number.isFinite(v) && v >= 0 ? v : null;
};

/** Weeks newest first; a week with no count at all is dropped, and a missing count stays null (never zero). Pure. */
export function parseNhsn(json: unknown): RespWeek[] {
  if (!Array.isArray(json)) return [];
  const by = new Map<string, RespWeek>();
  for (const r of json as Array<Record<string, unknown>>) {
    if (r?.jurisdiction !== "USA" || typeof r.weekendingdate !== "string") continue;
    const week = r.weekendingdate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) continue;
    const row: RespWeek = { week, flu: n(r.totalconfflunewadm), covid: n(r.totalconfc19newadm), rsv: n(r.totalconfrsvnewadm), reportingPct: n(r.totalconfflunewadmperchosprep) };
    if (row.flu == null && row.covid == null && row.rsv == null) continue;
    by.set(week, row);
  }
  return [...by.values()].sort((a, b) => b.week.localeCompare(a.week));
}

export type Virus = "flu" | "covid" | "rsv";
export const VIRUS_NAME: Record<Virus, string> = { flu: "flu", covid: "COVID-19", rsv: "RSV" };

/** Which virus a question about hospital admissions or hospitalisations asks about, or null. Pure. */
export function matchRespQuestion(q: Pick<OutsideQuestion, "title" | "rules">): Virus | null {
  const t = `${q.title ?? ""} ${q.rules ?? ""}`;
  if (!/hospitali[sz]|hospital admission|admissions/i.test(t)) return null;
  if (/\b(flu|influenza)\b/i.test(t)) return "flu";
  if (/\bcovid|sars-cov-2|coronavirus\b/i.test(t)) return "covid";
  if (/\brsv\b|respiratory syncytial/i.test(t)) return "rsv";
  return null;
}

/** The outside read for a matched question from the kept weeks. Pure. */
export function respRead(virus: Virus, weeks: readonly RespWeek[], readAt: string): OutsideRead | null {
  const w = weeks.find((x) => x[virus] != null);
  if (!w) return null;
  const prev = weeks.find((x) => x.week < w.week && x[virus] != null);
  const v = w[virus] as number;
  const change = prev && (prev[virus] as number) > 0 ? v / (prev[virus] as number) - 1 : null;
  return {
    id: `nhsn-${virus}`,
    source: "CDC NHSN hospital respiratory data",
    url: NHSN_PAGE,
    label: `US hospital admissions with confirmed ${VIRUS_NAME[virus]}, week ending ${w.week}`,
    value: `${Math.round(v).toLocaleString("en-US")}${change != null ? ` (${change >= 0 ? "+" : "−"}${Math.abs(change * 100).toFixed(0)}% on the week before)` : ""}`,
    detail: `CDC's weekly national count from hospitals reporting to NHSN${w.reportingPct != null ? `; ${w.reportingPct.toFixed(0)}% of hospitals had reported this week, so the count is usually revised up` : ""}. Check that the question settles on this same series and week before comparing. Context only.`,
    asOf: readAt,
  };
}
