// Health reads for the Health/Science tab:
//  - openFDA (api.fda.gov, no key; without a key FDA allows 240 requests a minute and 1,000 a day, and the site
//    makes at most two every six hours):
//      /drug/drugsfda.json: original applications approved in the last 45 days (new drugs and new generics);
//      /drug/enforcement.json: the newest drug recalls, by report date.
//    openFDA's own disclaimer is shown: do not rely on it for medical decisions; results are unvalidated.
//  - CDC wastewater surveillance (NWSS, data.cdc.gov dataset j9g8-acpt, the sample-level SARS-CoV-2 and other
//    targets file, confirmed current on 2026-12-05: newest row updated 2026-12-04). The site reads the last four
//    weeks of SARS-CoV-2 samples and works out, per week, how many samples and sites reported, the share of samples
//    where the virus was found, and the median of the flow- and population-adjusted level. The filtered query below
//    was built from Socrata's query rules; only the plain row read was tried live.
// Delphi Epidata FluView is NOT read: on 2026-12-05 the API answered that it no longer serves data after
// 2026-09-22 and has been retired in favour of another service, so there was nothing current to show.
// Context only; not used in any score.

export const FDA_API = "https://api.fda.gov/drug";
export const FDA_DISCLAIMER = "From openFDA. FDA says: do not rely on openFDA to make decisions regarding medical care; assume all results are unvalidated.";
export const NWSS_DATASET = "j9g8-acpt";
export const NWSS_API = `https://data.cdc.gov/resource/${NWSS_DATASET}.json`;

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
const dash = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

export function fdaApprovalsUrl(now: number): string {
  const q = `submissions.submission_type:"ORIG" AND submissions.submission_status:"AP" AND submissions.submission_status_date:[${ymd(now - 45 * 86400_000)} TO ${ymd(now)}]`;
  return `${FDA_API}/drugsfda.json?search=${encodeURIComponent(q)}&limit=60`;
}
export const fdaRecallsUrl = () => `${FDA_API}/enforcement.json?sort=report_date:desc&limit=12`;

export type FdaApproval = { date: string; brand: string; ingredients: string; sponsor: string | null; kind: string | null; priority: boolean; application: string | null; letter: string | null };
export type FdaRecall = { date: string; firm: string; product: string; reason: string; classification: string | null; status: string | null; state: string | null };
export type FdaView = { approvals: FdaApproval[]; recalls: FdaRecall[]; updated: string | null; disclaimer: string };

const s = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);

/** drugsfda results: one line per application whose ORIG submission was approved in the window, newest first. Pure. */
export function parseFdaApprovals(json: unknown, now: number): FdaApproval[] {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  const from = ymd(now - 45 * 86400_000);
  const out: FdaApproval[] = [];
  for (const r of results as Array<Record<string, unknown>>) {
    const subs = Array.isArray(r?.submissions) ? (r.submissions as Array<Record<string, unknown>>) : [];
    const orig = subs.find((x) => x?.submission_type === "ORIG" && x?.submission_status === "AP" && typeof x.submission_status_date === "string" && x.submission_status_date >= from);
    if (!orig) continue;
    const products = Array.isArray(r.products) ? (r.products as Array<Record<string, unknown>>) : [];
    const brands = [...new Set(products.map((p) => s(p?.brand_name)).filter((x): x is string => !!x))];
    const ingredients = [...new Set(products.flatMap((p) => (Array.isArray(p?.active_ingredients) ? (p.active_ingredients as Array<Record<string, unknown>>).map((a) => s(a?.name)) : [])).filter((x): x is string => !!x))];
    const docs = Array.isArray(orig.application_docs) ? (orig.application_docs as Array<Record<string, unknown>>) : [];
    const letter = docs.map((d) => s(d?.url)).find((u) => !!u && /^https:\/\/www\.accessdata\.fda\.gov\//.test(u)) ?? null;
    const date = dash(String(orig.submission_status_date));
    if (!date) continue;
    out.push({
      date, brand: brands.join(", ") || "–", ingredients: ingredients.join(", ") || "–", sponsor: s(r.sponsor_name),
      kind: s(orig.submission_class_code_description), priority: orig.review_priority === "PRIORITY", application: s(r.application_number), letter,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.brand.localeCompare(b.brand));
}

/** enforcement results: newest recalls. Pure. */
export function parseFdaRecalls(json: unknown): FdaRecall[] {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  const out: FdaRecall[] = [];
  for (const r of results as Array<Record<string, unknown>>) {
    const date = dash(String(r?.report_date ?? ""));
    const firm = s(r?.recalling_firm);
    const product = s(r?.product_description);
    if (!date || !firm || !product) continue;
    out.push({ date, firm, product: product.length > 160 ? `${product.slice(0, 157)}…` : product, reason: s(r.reason_for_recall) ?? "–", classification: s(r.classification), status: s(r.status), state: s(r.state) });
  }
  return out;
}

export const fdaUpdated = (json: unknown): string | null => s((json as { meta?: { last_updated?: unknown } } | null)?.meta?.last_updated);

// ---------------------------------------------------------------- wastewater

export function nwssUrl(now: number): string {
  const since = new Date(now - 35 * 86400_000).toISOString().slice(0, 10);
  const p = new URLSearchParams({
    $select: "site,sample_collect_date,pcr_target_detect,pcr_target_flowpop_lin",
    $where: `pcr_target = 'sars-cov-2' AND sample_collect_date >= '${since}'`,
    $limit: "50000",
  });
  return `${NWSS_API}?${p.toString()}`;
}

export type WastewaterWeek = { weekStart: string; samples: number; sites: number; detectedShare: number | null; medianLevel: number | null };
export type Wastewater = { weeks: WastewaterWeek[]; newestSample: string | null; target: string };

const monday = (iso: string) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  const d = new Date(t).getUTCDay();
  return new Date(t - ((d + 6) % 7) * 86400_000).toISOString().slice(0, 10);
};
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/** NWSS rows to weekly figures (weeks start Monday), newest first, at most four. Pure. */
export function parseNwss(json: unknown): Wastewater | null {
  if (!Array.isArray(json)) return null;
  const weeks = new Map<string, { samples: number; sites: Set<string>; detected: number; known: number; levels: number[] }>();
  let newest: string | null = null;
  for (const r of json as Array<Record<string, unknown>>) {
    const day = typeof r?.sample_collect_date === "string" ? r.sample_collect_date.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    if (!newest || day > newest) newest = day;
    const w = monday(day);
    const e = weeks.get(w) ?? { samples: 0, sites: new Set<string>(), detected: 0, known: 0, levels: [] };
    e.samples += 1;
    if (r.site != null) e.sites.add(String(r.site));
    const det = typeof r.pcr_target_detect === "string" ? r.pcr_target_detect.toLowerCase() : "";
    if (det === "yes" || det === "no") {
      e.known += 1;
      if (det === "yes") e.detected += 1;
    }
    const lvl = Number(r.pcr_target_flowpop_lin);
    if (r.pcr_target_flowpop_lin != null && r.pcr_target_flowpop_lin !== "" && Number.isFinite(lvl) && lvl >= 0) e.levels.push(lvl);
    weeks.set(w, e);
  }
  if (!weeks.size) return null;
  const list = [...weeks.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 4).map(([weekStart, e]) => ({
    weekStart, samples: e.samples, sites: e.sites.size, detectedShare: e.known ? e.detected / e.known : null, medianLevel: median(e.levels),
  }));
  return { weeks: list, newestSample: newest, target: "SARS-CoV-2 (the virus that causes COVID-19)" };
}
