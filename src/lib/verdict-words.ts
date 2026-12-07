// The words each results file writes in the verdict fields that the ledger (test-ledger.ts) and the pages decide on,
// and one way to compare them. A results script that starts writing "Pass" or "VOIDED" must not turn a pass into a
// fail without anyone noticing, so:
//   - readWord / readLead THROW on a word outside the field's fixed list. The ledger catches that and shows "see
//     results file", and test-ledger.test.ts fails, so a new word is seen the day it is written;
//   - wordIs is the page form: it never throws (a page must still render), and its target must be one of the field's
//     words, so a typo in a page's comparison does not compile;
//   - verdict-words.test.ts checks every listed field of every results file against its list.
// Each list is the set of words the producing script can write (read from the script), not only the ones written now.
// Pure: no imports, so node tests and the browser can both load it.

export class UnknownVerdictWord extends Error {
  readonly what: string;
  readonly value: unknown;
  constructor(what: string, value: unknown) {
    super(`${what}: "${String(value)}" is not one of the words its results script writes`);
    this.name = "UnknownVerdictWord";
    this.what = what;
    this.value = value;
  }
}

/** Every field's fixed list. "lead" lists are matched on how the text starts (the script adds figures after them). */
export const WORDS = {
  passFailVoid: ["PASS", "FAIL", "VOID"],
  passFail: ["PASS", "FAIL"],
  passNoEdgeVoid: ["PASS", "NO EDGE", "VOID"],
  passNoEdgeTooFew: ["PASS", "NO EDGE", "TOO FEW"],
  onHistory: ["PASS ON HISTORY", "NO EDGE", "VOID"],
  swingWithin: ["PASS", "VOID", "no clear swing difference on foreign markets"],
  flipRecal: ["PASS", "VOID", "no chance is shown"],
  pullbackRepeat: ["repeated", "partly", "not repeated"],
  levelsFill: ["odds hold", "odds do not hold", "too few to tell", "decided nothing", "holds as stated"],
  rangeCalibration: ["calibrated", "not calibrated", "too few to tell"],
  levelsWait: ["waiting cost", "waiting saved", "no clear difference", "decided nothing"],
  weatherPick: ["BEAT", "TIE", "LOSES", "VOID"],
  exploderCandidate: ["CONFIRMED", "NOT REPEATED", "NOT CARRIED", "VOID", "DROPPED"],
  entrySpread: ["PASSES", "DOES NOT PASS", "TOO FEW TO TELL", "VOID"],
  h9Cell: ["PASSES", "LOSES", "NO USABLE LEAN", "VOID"],
  pmLadderArm: ["EDGE FOUND", "NO EDGE", "NOT ENOUGH DATA", "VOID"],
} as const;

export const LEADS = {
  /** comovement-search: "CONFIRMED", "CONFIRMED and USABLE", "CONFIRMED: a statistical lean…", and the not-confirmed kinds. */
  comovementCandidate: ["CONFIRMED", "not seen on early data", "carried, report-only", "carried, but its placebo", "found on early data, not repeated"],
  /** stock-ranges: "VOID: …", "calibrated for large US stocks…", "too few to tell", "not shown calibrated (…)", "not calibrated". */
  stockRanges: ["VOID", "calibrated", "too few to tell", "not shown calibrated", "not calibrated"],
  /** century-trend rules: each starts with what the rule decided. */
  centuryRule: ["decided nothing", "PASS", "BELOW", "not shown to beat holding less"],
} as const;

export type WordList = keyof typeof WORDS;
export type LeadList = keyof typeof LEADS;
export type WordOf<L extends WordList> = (typeof WORDS)[L][number];
export type LeadOf<L extends LeadList> = (typeof LEADS)[L][number];

/** The field's word, checked against its list; throws UnknownVerdictWord on anything else. */
export function readWord<L extends WordList>(value: unknown, list: L, what = list): WordOf<L> {
  const words = WORDS[list] as readonly string[];
  if (typeof value === "string" && words.includes(value)) return value as WordOf<L>;
  throw new UnknownVerdictWord(what, value);
}

/** Which of the list's leads the text starts with (the longest that fits); throws UnknownVerdictWord when none does. */
export function readLead<L extends LeadList>(value: unknown, list: L, what = list): LeadOf<L> {
  const leads = [...(LEADS[list] as readonly string[])].sort((a, b) => b.length - a.length);
  if (typeof value === "string") {
    const hit = leads.find((l) => value === l || value.startsWith(l));
    if (hit) return hit as LeadOf<L>;
  }
  throw new UnknownVerdictWord(what, value);
}

/** Page form: whether the field holds `target`. Never throws; an unknown word is simply not the target. */
export function wordIs<L extends WordList>(value: unknown, list: L, target: WordOf<L>): boolean {
  try {
    return readWord(value, list) === target;
  } catch {
    return false;
  }
}

/** Page form of readLead: whether the text starts with `target` (by the longest matching lead). Never throws. */
export function leadIs<L extends LeadList>(value: unknown, list: L, target: LeadOf<L>): boolean {
  try {
    return readLead(value, list) === target;
  } catch {
    return false;
  }
}
