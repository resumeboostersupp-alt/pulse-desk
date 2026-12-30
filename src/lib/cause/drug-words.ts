// cause6: the words of a drug or device company's page for an FDA decision or a first posting of trial results found beside a
// big one-day rise. "Beside" is all they say. The counts are the study's own (research/cause/cause6-score.json; a test holds
// them to it). Pure: the browser loads nothing but these.
import type { Kind } from "./drug-news.ts";

/** One thing found beside a rise; `url` is the register's own page. */
export type DrugFound = { text: string; day: string; url: string; source: "FDA" | "ClinicalTrials.gov" };
const WHAT: Record<Kind, string> = { "new-drug": "The FDA approved", "new-use": "The FDA approved a new use of", rejection: "The FDA declined to approve a drug", "device-approved": "The FDA approved the device", "device-cleared": "The FDA cleared the device", "results-posted": "Results of a trial were first posted" };
/** "ZUSDURI" as "Zusduri"; a name already written with small letters stays. */
const named = (s: string): string => (/[a-z]/.test(s) ? s : s.replace(/[A-Z]{4,}/g, (w) => w[0] + w.slice(1).toLowerCase()));
export const drugText = (kind: Kind, what: string): string => (kind === "rejection" ? `${WHAT[kind]} (letter to the company; most were made public later)` : kind === "results-posted" ? `${WHAT[kind]}: ${what}` : `${WHAT[kind]} ${named(what)}`);

/** What such news did in all cases, not only beside rises. */
export const ALL = { approved: { n: 199, jumped: 14, fell: 3, hardly: 145 }, refused: { n: 27, jumped: 1, fell: 10, hardly: 12 }, posted: { n: 4687, jumped: 9, fell: 5, hardly: 4489 } } as const;
export const allCases = `What such news did in all cases since 2019, without 2023 and 2024: of ${ALL.approved.n} FDA approvals with a news filing of the company that day or the next, ${ALL.approved.jumped} stocks jumped 15% or more, ${ALL.approved.fell} fell as much and ${ALL.approved.hardly} moved less than 5%. Of ${ALL.refused.n} refusals with such a filing, ${ALL.refused.fell} fell 15% or more and ${ALL.refused.jumped} jumped. Of ${ALL.posted.n.toLocaleString("en-US")} days with trial results first posted on the public register, ${ALL.posted.jumped} jumped and ${ALL.posted.fell} fell. Companies that no longer trade are missing.`;
/** Trades that make drugs, devices or tests, as the study chose them. */
export const isMaker = (sector: string | undefined, industry: string | undefined): boolean => sector === "Health Care" && /Biotechnology|Medical\/Dental|Medical Special|Medicinal|Industrial Specialties|Ophthalmic|Pharmaceutical|Medical Electronics|Precision Instr/.test(industry ?? "");
