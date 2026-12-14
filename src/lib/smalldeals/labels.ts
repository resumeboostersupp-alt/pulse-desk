// Small-company deals: the hand labels and the precision each class has earned (smalldeals-2, 2026-12-14; owner: "there
// must be accurate data here"). Pure.
//
// The labelling set is drawn BEFORE any label is written, by a fixed rule (planLabelSet): from the deals the server has
// stored, 15 per list (strategic, partnership / new market, financing, other), in the order of the accession's FNV-1a
// hash. The server stores the set's filing text (the "small deals sample" step); a person reads each filing and writes
// the class it really is into LABELS below, never looking at the reader's class first. A class whose precision on its
// labelled rows is below PRECISION_BAR, or that has fewer than MIN_LABELLED labelled rows, shows "possible" on every
// card: the reader's "firm" is earned, not assumed.
import type { DealClass } from "./classify.ts";

export const PRECISION_BAR = 0.8;
export const MIN_LABELLED = 10;
export const LABEL_SET_PER_LIST = 15;
/** The set is drawn once this many deals are stored, so every list has rows to draw from. */
export const LABEL_MIN_STORED = 120;

export const LABEL_RULE =
  "60 stored deals, 15 per list (strategic, partnership / new market, financing, other), in the order of the accession's FNV-1a hash; drawn once 120 deals are stored, before any label is written. Each filing is read in full and labelled without looking at the reader's class.";

export type LabelClass = DealClass | "not a deal";
/** source: "hand" (a person, LABELS below) or "machine" (machine-labels.ts; register 2026-12-14-smalldeals-firm-machine-labels). */
export type Label = { accession: string; cls: LabelClass; note?: string; source?: "hand" | "machine" };

/** kv key of the machine labels (written by /api/jobs?mode=smalldeals-label). */
export const MACHINE_LABELS_KEY = "smalldeals-labels-machine";

/** Hand labels plus machine labels for filings no person labelled; a hand label always wins. Each carries its source. */
export function combinedLabels(hand: readonly Label[], machine: ReadonlyArray<{ accession: string; cls: LabelClass }>): Array<Label & { source: "hand" | "machine" }> {
  const out: Array<Label & { source: "hand" | "machine" }> = hand.map((l) => ({ ...l, source: "hand" as const }));
  const seen = new Set(hand.map((l) => l.accession));
  for (const m of machine) if (!seen.has(m.accession)) {
    seen.add(m.accession);
    out.push({ accession: m.accession, cls: m.cls, source: "machine" });
  }
  return out;
}

/** Written by hand after the labelling set's text is stored. Empty until then: every class shows "possible". */
export const LABELS: readonly Label[] = [];

export type ListKey = "strategic" | "partnership" | "financing" | "other";
export const listOfClass = (cls: DealClass): ListKey => (cls === "strategic" ? "strategic" : cls === "commercial" ? "partnership" : cls === "financing" ? "financing" : "other");

export function fnv(acc: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < acc.length; i++) {
    h ^= acc.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The labelling set: per list, the first `per` stored deals by accession hash. Same input, same set. */
export function planLabelSet<T extends { accession: string; cls: DealClass }>(rows: readonly T[], per = LABEL_SET_PER_LIST): Array<T & { list: ListKey }> {
  const out: Array<T & { list: ListKey }> = [];
  for (const list of ["strategic", "partnership", "financing", "other"] as const) {
    const pick = rows.filter((r) => listOfClass(r.cls) === list).sort((a, b) => fnv(a.accession) - fnv(b.accession) || a.accession.localeCompare(b.accession)).slice(0, per);
    for (const r of pick) out.push({ ...r, list });
  }
  return out;
}

export type ClassPrecision = { cls: DealClass; labelled: number; right: number; precision: number | null; earned: boolean; bySource: { hand: number; machine: number } };

/** Precision per class the reader gave: of the labelled rows it put in a class, the share a person put there too. */
export function precisionOf(labels: readonly Label[], readerClass: ReadonlyMap<string, DealClass>): ClassPrecision[] {
  const classes: DealClass[] = ["strategic", "commercial", "financing", "insider", "other"];
  return classes.map((cls) => {
    const mine = labels.filter((l) => readerClass.get(l.accession) === cls);
    const right = mine.filter((l) => l.cls === cls).length;
    const precision = mine.length ? right / mine.length : null;
    const bySource = { hand: mine.filter((l) => l.source !== "machine").length, machine: mine.filter((l) => l.source === "machine").length };
    return { cls, labelled: mine.length, right, precision, earned: mine.length >= MIN_LABELLED && precision != null && precision >= PRECISION_BAR, bySource };
  });
}
