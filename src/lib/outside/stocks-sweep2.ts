// Free-data sweep 2 (2026-12-06), Stocks, Under $10 and Before a sharp rise tabs. Pure parsers, no request here.
//
//  - ClinicalTrials.gov API v2 (clinicaltrials.gov/api/v2/studies, no key): industry-sponsored phase 3 trials whose
//    primary completion date falls in the next 30 days, soonest first, with the total count. Primary completion is
//    when the last patient's main measurement is taken, a date the sponsor estimates; results usually come later and
//    are not promised on that day. Shape confirmed live on 2026-12-05. ClinicalTrials.gov (National Library of
//    Medicine) data are free to use; the site is credited.
//  - USAspending.gov (api.usaspending.gov/api/v2/search/spending_by_award/, POST, no key): the largest new federal
//    contracts whose award starts in the last ten days. Agencies report with a lag of days to weeks, so the newest
//    days are thin. Shape confirmed live on 2026-12-05. US government data, public domain. Recipients are named as
//    reported; they are often a subsidiary, not the listed parent.
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const CTGOV_PAGE = "https://clinicaltrials.gov/";
export const CTGOV_CREDIT = "Data: ClinicalTrials.gov, US National Library of Medicine.";

/** Phase 3, industry-led trials with primary completion between two dates (YYYY-MM-DD), soonest first. */
export function trialsUrl(from: string, to: string): string {
  const adv = `AREA[Phase]PHASE3 AND AREA[LeadSponsorClass]INDUSTRY AND AREA[PrimaryCompletionDate]RANGE[${from},${to}]`;
  // Built by hand so spaces travel as %20 (the form the live check used), not "+".
  const q: Array<[string, string]> = [
    ["filter.advanced", adv],
    ["filter.overallStatus", "ACTIVE_NOT_RECRUITING,COMPLETED,RECRUITING,ENROLLING_BY_INVITATION"],
    ["sort", "PrimaryCompletionDate:asc"],
    ["countTotal", "true"],
    ["pageSize", "40"],
    ["fields", "NCTId,BriefTitle,LeadSponsorName,PrimaryCompletionDate,Phase,Condition,OverallStatus,EnrollmentCount"],
  ];
  return `https://clinicaltrials.gov/api/v2/studies?${q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",").replace(/%3A/g, ":")}`).join("&")}`;
}
export const trialPage = (nct: string) => `https://clinicaltrials.gov/study/${nct}`;

export type TrialRow = { nct: string; title: string; sponsor: string; date: string; estimated: boolean; status: string; enrollment: number | null; conditions: string[] };
export type TrialsView = { total: number | null; rows: TrialRow[] };

/** The trials, soonest first; month-only dates sort to that month's end. Null when the reply has no study list. Pure. */
export function parseTrials(json: unknown): TrialsView | null {
  const j = json as { studies?: unknown; totalCount?: unknown } | null;
  if (!j || !Array.isArray(j.studies)) return null;
  const rows: TrialRow[] = [];
  for (const s of j.studies as Array<{ protocolSection?: Record<string, Record<string, unknown>> }>) {
    const p = s.protocolSection;
    const nct = p?.identificationModule?.nctId;
    const dt = p?.statusModule?.primaryCompletionDateStruct as { date?: unknown; type?: unknown } | undefined;
    if (typeof nct !== "string" || typeof dt?.date !== "string") continue;
    const sponsor = (p?.sponsorCollaboratorsModule?.leadSponsor as { name?: unknown } | undefined)?.name;
    const conds = p?.conditionsModule?.conditions;
    rows.push({
      nct,
      title: String(p?.identificationModule?.briefTitle ?? ""),
      sponsor: typeof sponsor === "string" ? sponsor : "–",
      date: dt.date,
      estimated: dt.type === "ESTIMATED",
      status: String(p?.statusModule?.overallStatus ?? "").replace(/_/g, " ").toLowerCase(),
      enrollment: num((p?.designModule?.enrollmentInfo as { count?: unknown } | undefined)?.count),
      conditions: Array.isArray(conds) ? (conds as unknown[]).filter((c): c is string => typeof c === "string").slice(0, 3) : [],
    });
  }
  const key = (d: string) => (d.length === 7 ? `${d}-31` : d);
  rows.sort((a, b) => key(a.date).localeCompare(key(b.date)));
  return { total: num(j.totalCount), rows };
}

// ---------------------------------------------------------------- USAspending

export const USASPENDING_URL = "https://api.usaspending.gov/api/v2/search/spending_by_award/";
export const USASPENDING_PAGE = "https://www.usaspending.gov/search";
export const awardPage = (generatedId: string) => `https://www.usaspending.gov/award/${encodeURIComponent(generatedId)}`;

/** The request body: new contracts (types A to D) starting between two dates, largest first. */
export function awardsBody(from: string, to: string): string {
  return JSON.stringify({
    filters: { award_type_codes: ["A", "B", "C", "D"], time_period: [{ start_date: from, end_date: to, date_type: "new_awards_only" }] },
    fields: ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "Awarding Sub Agency", "Start Date", "Description"],
    sort: "Award Amount",
    order: "desc",
    limit: 15,
    page: 1,
  });
}

export type AwardRow = { id: string; recipient: string; amount: number; agency: string; start: string | null; description: string; link: string | null };

/** The new awards, largest first. Null when the reply has no result list. Pure. */
export function parseAwards(json: unknown): AwardRow[] | null {
  const r = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(r)) return null;
  const out: AwardRow[] = [];
  for (const a of r as Array<Record<string, unknown>>) {
    const amount = num(a["Award Amount"]);
    if (amount == null || typeof a["Recipient Name"] !== "string") continue;
    const desc = String(a.Description ?? "").replace(/\s+/g, " ").trim();
    out.push({
      id: String(a["Award ID"] ?? ""),
      recipient: a["Recipient Name"] as string,
      amount,
      agency: String(a["Awarding Agency"] ?? "–"),
      start: typeof a["Start Date"] === "string" ? (a["Start Date"] as string) : null,
      description: desc.length > 140 ? `${desc.slice(0, 137)}…` : desc,
      link: typeof a.generated_internal_id === "string" ? awardPage(a.generated_internal_id) : null,
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
