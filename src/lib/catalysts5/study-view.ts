// What history says about an event, for the Catalysts tab (catalysts5). Pure: reads the two stored runs only,
// catalysts4's earnings event study (src/lib/catalyst-study-results.ts) and catalysts5's explosion study
// (src/lib/catalysts5/study-results.ts, written by the GitHub Actions run). A size record, never a direction call.
import type { StudyResults } from "./study.ts";
import { recordWords as earningsRecordWords, STUDY_ID as EARNINGS_STUDY_ID, cellFor, bucketOf } from "../catalyst-study.ts";
import type { CatalystType } from "../catalyst-id/types.ts";
import type { EventType } from "./study.ts";

export type StoredStudy =
  | { status: "not run"; registered: [string, string] }
  | (StudyResults & { ranAt: string; commit: string | null; registerHash: string; dataHash: string; parts: number; congressMatched: number });

/** The upcoming-calendar kinds the tab lists for a company (catalysts.ts kinds plus catalysts5's own). */
export type CompanyKind = "earnings" | "lockup" | "ipo" | "trial" | "split" | "ex-dividend" | "dividend-pay" | "fda-adcomm" | "fda-decision" | "index-change";

/** Which study type, if any, an upcoming company kind maps to. */
export const KIND_TO_TYPE: Record<CompanyKind, EventType | null> = {
  earnings: "earnings", lockup: null, ipo: null, trial: null, split: "reverse-split", "ex-dividend": null, "dividend-pay": null, "fda-adcomm": null, "fda-decision": null, "index-change": null,
};

/** Which study type an identified catalyst (catalyst-id) maps to; null when the stores date no such history. */
export function typeOfIdentified(type: CatalystType, subtype: string): EventType | null {
  switch (type) {
    case "earnings": return "earnings";
    case "contract": case "partnership": return "agreement";
    case "mna": return subtype === "terminated" ? "agreement-ended" : "acquisition-done";
    case "offering": return "offering";
    case "reverse_split": return "reverse-split";
    case "activist": return "activist";
    case "insider": return "insider-buy";
    case "distress": return subtype === "delisting" || subtype === "notice" ? "listing-notice" : "bankruptcy";
    case "compliance": return "listing-notice";
    case "mgmt": return "exec-change";
    case "halt": return "halt";
    default: return null;
  }
}

/** Wilson 95% interval of a share. */
export function wilson(k: number, n: number): [number, number] | null {
  if (!n) return null;
  const z = 1.959964, p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

const pc1 = (x: number | null | undefined) => (x == null ? "–" : x < 0.1 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`);

/** One event's history line: a short chip, the long sentence, the figures, and whether a registered test passed. */
export type HistoryLine = {
  short: string;
  long: string;
  /** The 25%+ two-session share for earnings (catalysts4), or the explosion hit rate (catalysts5). */
  share: number | null;
  n: number | null;
  interval: [number, number] | null;
  tested: "passed" | "did not pass" | "too few to tell" | "not measured yet" | "not run yet";
  registerId: string | null;
};

export function precursorRow(study: StoredStudy, type: EventType) {
  return study.status === "scored" ? study.types.find((t) => t.type === type) ?? null : null;
}

/**
 * models9 (register 2026-12-14-m9-catalysts5-vol-companion): the same type against stocks equally volatile that day,
 * in the words the entry fixed. Empty when the run has no companion (a run before the companion existed).
 */
export function volCompanionWords(study: StoredStudy, type: EventType): string {
  if (study.status !== "scored" || !study.volCompanion) return "";
  const parent = precursorRow(study, type);
  const c = study.volCompanion.types.find((t) => t.type === type);
  if (!parent || !c || c.lift == null) return "";
  const lift = `${c.lift.toFixed(1)}x`;
  if (parent.verdict === "passed" && c.verdict !== "passed") return ` Against stocks equally volatile that day: ${lift} (${c.verdict}): more often than matched stocks of the same price and trading size, but not than equally volatile stocks, so mostly how volatile these stocks already were.`;
  return ` Against stocks equally volatile that day: ${lift} (${c.verdict}).`;
}

/** What history says about a company event of a kind, for a stock at a price. */
export function historyLine(study: StoredStudy, kind: CompanyKind | EventType, price: number | null): HistoryLine {
  const type: EventType | null = (kind in KIND_TO_TYPE ? KIND_TO_TYPE[kind as CompanyKind] : (kind as EventType)) ?? null;
  if (type === "earnings") {
    const w = earningsRecordWords("earnings", "", { price });
    const cell = cellFor("any", bucketOf({ price }));
    const fig = cell?.figures ?? null;
    const n = fig?.n ?? null;
    const share = fig?.share25 ?? null;
    const extra = precursorRow(study, "earnings");
    const x = extra ? ` Explosion study: a +50% run within 5 sessions followed ${pc1(extra.hitRate)} of ${extra.n.toLocaleString("en-US")} results filings (matched stocks: ${pc1(extra.n ? extra.expected / extra.n : null)}); ${extra.verdict}.${volCompanionWords(study, "earnings")}` : "";
    return {
      short: w.short ?? "earnings: record thin",
      long: w.long + x,
      share, n, interval: share != null && n ? wilson(Math.round(share * n), n) : null,
      tested: cell?.h1.verdict === "passed" ? "passed" : cell?.h1.verdict === "did not pass" ? "did not pass" : "too few to tell",
      registerId: EARNINGS_STUDY_ID,
    };
  }
  if (!type) return { short: "not measured yet", long: "No dated history of this kind of event is stored, so there is no record of how often it came before a big move.", share: null, n: null, interval: null, tested: "not measured yet", registerId: null };
  if (study.status !== "scored") return { short: "not run yet", long: "The explosion study that measures this kind of event is registered and runs on the deployed stores; it has not been run yet.", share: null, n: null, interval: null, tested: "not run yet", registerId: study.registered[0] };
  const r = precursorRow(study, type);
  if (!r || !r.n) return { short: "no events stored", long: `No ${type} events were in the stored history.`, share: null, n: 0, interval: null, tested: "too few to tell", registerId: study.registered[0] };
  const base = r.n ? r.expected / r.n : null;
  const lift = r.lift != null ? `${r.lift.toFixed(1)}x` : "–";
  const verdictWords = r.verdict === "passed" ? "passed its registered test" : r.verdict === "did not pass" ? "not a proven pattern (did not pass)" : "too few to tell";
  return {
    short: `${pc1(r.hitRate)} of ${r.n.toLocaleString("en-US")} (${lift})`,
    long: `${r.label}: a +50% run within 5 sessions followed ${pc1(r.hitRate)} of ${r.n.toLocaleString("en-US")} events (${r.hits} runs), against ${pc1(base)} for matched stocks on the same days: ${lift}; ${verdictWords}.${volCompanionWords(study, type)} Median ${r.leadMedian ?? "–"} sessions from the event to the run. Today's listings only.`,
    share: r.hitRate, n: r.n, interval: r.hitRate != null ? wilson(r.hits, r.n) : null,
    tested: r.verdict, registerId: study.registered[0],
  };
}

/** The tested set-up readings (empty until a member of the set-up lift entry passes). */
export function testedReadings(study: StoredStudy, population: "earnings" | "all events"): string[] {
  if (study.status !== "scored") return [];
  return study.setup.filter((r) => r.verdict === "passed" && r.population === population).map((r) => r.reading);
}
