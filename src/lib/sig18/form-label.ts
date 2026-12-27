// sig18 (signals, round 18 of 50; register 2026-12-27-sig18-blank-check-form-label): a blank-check label for the
// near-$10 corpus from the SEC form history the site already stores (sec_filings), never from the name, the price, the
// listed directory or the SIC code. sig15's test labelled by SIC, and a blank check may file under its target
// industry's code; that verdict stands and nothing here re-scores it.
//   operating    any stored 8-K stating item 2.02 (results) or 5.06 (the end of shell company status);
//   blank check  else a listing prospectus P (earliest 424B1, 424B3, 424B4 or 424B8) with an S-1 or F-1 on or before it,
//                and 8-Ks filed from P to P + 14 days stating both 1.01 and 3.02;
//   unlabelled   else, with the reason. Counted, never scored.
// The rules, candidates, split and scorer are sig15's own (corpus.ts), imported and unchanged. Three gates come before
// any score: a failed gate returns counts only, so no half's scores can be seen and the label tuned to them.
// Pure and client-safe: no database, no network.
import { inTrustBand } from "../sig12/hand.ts";
import { BLANK_CHECK_SIC, CANDIDATES, MIN_LABELLED, MIN_MARKED_HELD, PASS_PRECISION, RULES, halfOf, score, type CorpusRow, type Label, type RuleId, type Score } from "../sig15/corpus.ts";

export const FORM_LABEL_ID = "2026-12-27-sig18-blank-check-form-label";
/** Days after the listing prospectus in which its 8-Ks are read, inclusive. */
export const LISTING_DAYS = 14;
/** The gates, fixed by the entry. */
export const GATES = { coverage: 0.95, labelled: MIN_LABELLED, perLabelPerHalf: 50, sicAgree: 0.9 } as const;

/** One stored filing: the form, its filing day (YYYY-MM-DD) and an 8-K's item numbers as the SEC lists them ("1.01,3.02,9.01"). */
export type Filing = { form: string; filed: string; items: string };
export type FormReason = "results 8-K" | "shell status ended" | "listing pattern" | "no CIK" | "no stored list" | "no listing prospectus" | "no registration before it" | "listing without the pattern";
export type FormLabel = { label: Label | null; reason: FormReason; listed: string | null };

const PROSPECTUS = /^424B[1348]$/;
const REGISTRATION = /^(S-1|F-1)(\/A)?$/;
const itemsOf = (f: Filing): string[] => f.items.split(/[,\s]+/).filter(Boolean);
const plusDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The label of one company. `filings` null = no CIK; an empty list = no stored list. */
export function formLabel(filings: readonly Filing[] | null): FormLabel {
  if (filings == null) return { label: null, reason: "no CIK", listed: null };
  if (!filings.length) return { label: null, reason: "no stored list", listed: null };
  const eightKs = filings.filter((f) => f.form === "8-K");
  const listed = filings.filter((f) => PROSPECTUS.test(f.form)).map((f) => f.filed).sort()[0] ?? null;
  if (eightKs.some((f) => itemsOf(f).includes("5.06"))) return { label: "operating", reason: "shell status ended", listed };
  if (eightKs.some((f) => itemsOf(f).includes("2.02"))) return { label: "operating", reason: "results 8-K", listed };
  if (!listed) return { label: null, reason: "no listing prospectus", listed };
  if (!filings.some((f) => REGISTRATION.test(f.form) && f.filed <= listed)) return { label: null, reason: "no registration before it", listed };
  const until = plusDays(listed, LISTING_DAYS);
  const at = new Set(eightKs.filter((f) => f.filed >= listed && f.filed <= until).flatMap(itemsOf));
  return at.has("1.01") && at.has("3.02") ? { label: "blank", reason: "listing pattern", listed } : { label: null, reason: "listing without the pattern", listed };
}

export type FormRow = CorpusRow & { filings: readonly Filing[] | null };
type Half = "learn" | "held";
export type Agreement = { sic6770: { blank: number; operating: number }; sicOther: { blank: number; operating: number }; noSic: { blank: number; operating: number } };
export type FormJudged = {
  corpus: number;
  withCik: number;
  withList: number;
  reasons: Record<string, number>;
  labelled: { all: number; learn: { blank: number; operating: number }; held: { blank: number; operating: number } };
  gates: { G1: boolean; G2: boolean; G3: boolean; coverage: number | null; sicAgreeLearn: number | null };
  /** This label against the SIC code: the learn half always, both halves only once the gates pass. */
  againstSic: { learn: Agreement; both: Agreement | null };
  judged: boolean;
  verdict: string;
  chosen: RuleId | null;
  cleared: boolean;
  scores: null | { learn: Record<RuleId, Score>; held: Record<RuleId, Score> };
  errors: null | { falsePositives: Partial<Record<RuleId, string[]>>; nameMisses: string[]; candidateMisses: string[] };
};

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

export function judgeForms(input: readonly FormRow[]): FormJudged {
  const rows = input.filter((r) => (r.kind === "stock" || r.kind === "adr") && inTrustBand(r.close)).map((r) => ({ ...r, form: formLabel(r.filings), half: halfOf(r.symbol) as Half }));
  const lab = rows.flatMap((r) => (r.form.label ? [{ ...r, label: r.form.label }] : []));
  const count = (half: Half, label: Label) => lab.filter((r) => r.half === half && r.label === label).length;
  const labelled = { all: lab.length, learn: { blank: count("learn", "blank"), operating: count("learn", "operating") }, held: { blank: count("held", "blank"), operating: count("held", "operating") } };
  const withCik = rows.filter((r) => r.filings != null).length;
  const withList = rows.filter((r) => r.filings?.length).length;
  const reasons: Record<string, number> = {};
  for (const r of rows) reasons[r.form.reason] = (reasons[r.form.reason] ?? 0) + 1;
  const agree = (set: typeof lab): Agreement => {
    const of = (test: (sic: string) => boolean) => {
      const s = set.filter((r) => test(String(r.sic ?? "").trim()));
      return { blank: s.filter((r) => r.label === "blank").length, operating: s.filter((r) => r.label === "operating").length };
    };
    const code = (s: string) => /^\d{3,4}$/.test(s);
    return { sic6770: of((s) => s === BLANK_CHECK_SIC), sicOther: of((s) => code(s) && s !== BLANK_CHECK_SIC), noSic: of((s) => !code(s)) };
  };
  const learnSic = agree(lab.filter((r) => r.half === "learn"));
  const decisive = learnSic.sic6770.blank + learnSic.sic6770.operating;
  const coverage = withCik ? withList / withCik : null;
  const sicAgreeLearn = decisive ? learnSic.sic6770.blank / decisive : null;
  const gates = {
    G1: coverage != null && coverage >= GATES.coverage,
    G2: lab.length >= GATES.labelled && [labelled.learn, labelled.held].every((h) => h.blank >= GATES.perLabelPerHalf && h.operating >= GATES.perLabelPerHalf),
    G3: sicAgreeLearn != null && sicAgreeLearn >= GATES.sicAgree,
    coverage,
    sicAgreeLearn,
  };
  const base = { corpus: rows.length, withCik, withList, reasons, labelled, gates };
  const stop = (verdict: string): FormJudged => ({ ...base, againstSic: { learn: learnSic, both: null }, judged: false, verdict, chosen: null, cleared: false, scores: null, errors: null });
  if (!gates.G1) return stop(`not judged yet (G1): ${withList} of ${withCik} companies with a CIK have a stored filing list${coverage == null ? "" : ` (${pct(coverage)})`}, and the entry needs ${pct(GATES.coverage)}`);
  if (!gates.G2) return stop(`not judged yet (G2): ${lab.length} labelled rows; the entry needs ${GATES.labelled}, with ${GATES.perLabelPerHalf} of each label in each half`);
  if (!gates.G3) return stop(`not judged, for good (G3): ${sicAgreeLearn == null ? "no" : pct(sicAgreeLearn)} of the learn rows the SEC codes 6770 read blank check, and the entry needs ${pct(GATES.sicAgree)}`);

  const ids = Object.keys(RULES) as RuleId[];
  const per = (half: Half) => Object.fromEntries(ids.map((id) => [id, score(lab.filter((r) => r.half === half), RULES[id])])) as Record<RuleId, Score>;
  const scores = { learn: per("learn"), held: per("held") };
  // The choice reads the learn half only; only the chosen candidate meets the held-out bar.
  const ok = CANDIDATES.filter((id) => (scores.learn[id].precision ?? 0) >= PASS_PRECISION);
  const chosen = ok.length ? ok.reduce((a, b) => ((scores.learn[b].recall ?? 0) > (scores.learn[a].recall ?? 0) ? b : a)) : null;
  let cleared = false;
  let verdict = `not cleared: no candidate reaches ${PASS_PRECISION} precision on the learn half`;
  if (chosen) {
    const h = scores.held[chosen];
    const adds = h.tp - scores.held.name.tp;
    cleared = h.marked >= MIN_MARKED_HELD && (h.precision ?? 0) >= PASS_PRECISION && adds > 0;
    verdict = `${cleared ? "cleared" : "not cleared"}: ${chosen} on the held-out half is right on ${h.tp} of ${h.marked} marked rows (precision ${h.precision == null ? "none" : h.precision.toFixed(3)}), ${adds} more blank checks than the name rule`;
  }
  const falsePositives: Partial<Record<RuleId, string[]>> = {};
  for (const id of ids) {
    const fps = lab.filter((r) => r.label !== "blank" && RULES[id](r)).map((r) => r.symbol).sort();
    if (fps.length) falsePositives[id] = fps.slice(0, 60);
  }
  const misses = (id: RuleId) => lab.filter((r) => r.label === "blank" && !RULES[id](r)).map((r) => r.symbol).sort().slice(0, 60);
  return { ...base, againstSic: { learn: learnSic, both: agree(lab) }, judged: true, verdict, chosen, cleared, scores, errors: { falsePositives, nameMisses: misses("name"), candidateMisses: misses(chosen ?? "widen-unit") } };
}
