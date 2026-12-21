// Nightly reconciliation (pipeline4, owner 2026-12-20: "make sure all data is accurate and showing correctly"). Pure.
// The same figure is kept in several stores and shown on several tabs (a stock's close on Today, Stocks, the Screener,
// Dividends and Undervalued; an index's day change on the board and the overnight backdrop), and some figures have a
// second stored source (Marketstack's end-of-day bars beside Yahoo's closes). Each comparison here takes what the
// stores hold for one subject and kind, and lists the subjects whose copies are further apart than the kind's stated
// tolerance. reconcile.server.ts gathers the copies (stored rows only: no outside request) and keeps the result in kv
// "reconcile:v1" for Data status; .github/workflows/reconcile.yml runs it each night and opens one issue per new kind.

export type ReconcileKind = "close" | "day-change" | "index-day-change" | "close-second-source" | "coin-close-second-source" | "fx-second-source" | "futures-second-source" | "dividend-amount"
  // pipeline7: what a tab shows, worked out again from the stored rows (pipeline7/pages.server.ts).
  | "page-close" | "page-move" | "page-ratio" | "page-count" | "page-cost";

/** A copy of one figure: where it is kept (a store, or the tab that reads it) and its value in the kind's unit. */
export type Copy = { where: string; value: number };
export type Subject = { subject: string; day: string | null; copies: Copy[] };

/**
 * How far apart two copies may be. `rel`: a share of the larger value; `abs`: in the figure's own unit (day changes
 * are fractions, so 0.003 is 0.3 points). Stated once, shown on Data status with each kind.
 */
export const TOLERANCE: Readonly<Record<ReconcileKind, { rel?: number; abs?: number; words: string; label: string }>> = {
  close: { rel: 0.005, label: "A stock's close, store against store", words: "within 0.5%" },
  "day-change": { abs: 0.003, label: "A stock's day change, store against store", words: "within 0.3 points" },
  "index-day-change": { abs: 0.003, label: "An index's day change: the board against the overnight backdrop", words: "within 0.3 points" },
  "close-second-source": { rel: 0.01, label: "A stock's close against Marketstack's end-of-day bar (a second source)", words: "within 1%" },
  // pipeline5: coins, currencies, futures and dividends (reconcile/wider.ts says where each copy is kept).
  "coin-close-second-source": { rel: 0.005, label: "A coin's daily close: Yahoo against Coinbase (a second source)", words: "within 0.5%" },
  "fx-second-source": { rel: 0.005, label: "A currency's ECB reference rate against Yahoo's day range (a second source)", words: "within 0.5% of the day's range" },
  "futures-second-source": { rel: 0.03, label: "A future's daily close against Marketstack's stored price (a second source)", words: "within 3% (Marketstack does not name its contract month)" },
  "dividend-amount": { rel: 0.01, label: "A stock's last dividend: the Dividends tab against Marketstack on the same ex-day", words: "within 1%" },
  "page-close": { rel: 0.005, label: "Closes shown on the stock tabs, against the stored official close of the same session", words: "within 0.5%" },
  "page-move": { abs: 0.003, label: "Day and 20-session moves shown on the stock tabs, worked out again from the stored closes", words: "within 0.3 points" },
  "page-ratio": { rel: 0.01, label: "Ratios shown on the stock tabs (P/E, dividend yield and payments, days to cover), worked out again from the stored figures", words: "within 1%" },
  "page-count": { rel: 0.03, label: "How many stocks rose and fell, recounted from the stored closes", words: "within 3%" },
  "page-cost": { rel: 0.001, label: "Best bets' cost, worked out again from each side's price and fee", words: "within 0.1%" },
};

export type Apart = { subject: string; day: string | null; copies: Copy[]; spread: number };
export type KindResult = {
  kind: ReconcileKind; label: string; tolerance: string; compared: number; apart: number; top: Apart[];
  /** audit1: the subjects apart, counted by their named cause, with a few examples each (only when the kind names causes). */
  causes?: Record<string, { n: number; examples: string[] }>;
  /** audit1: subjects past the tolerance that a stated rule says agree (Marketstack's amount is the tab's rounded to the cent). */
  agreedBy?: Record<string, number>;
};

/** audit1: a kind's own rules beyond the tolerance. `agrees` names why two copies past the tolerance are the same figure. */
export type KindRules = { agrees?: (s: Subject) => string | null; causeOf?: (a: Apart) => string };

/** How far apart the copies are in the kind's terms: a share of the larger value (rel) or a plain difference (abs). */
export function spreadOf(kind: ReconcileKind, copies: readonly Copy[]): number {
  const vs = copies.map((c) => c.value).filter((v) => Number.isFinite(v));
  if (vs.length < 2) return 0;
  const hi = Math.max(...vs);
  const lo = Math.min(...vs);
  if (TOLERANCE[kind].abs != null) return hi - lo;
  const big = Math.max(Math.abs(hi), Math.abs(lo));
  return big > 0 ? (hi - lo) / big : 0;
}

/** The subjects of one kind compared (two or more copies) and those apart by more than the tolerance, widest first. */
export function reconcileKind(kind: ReconcileKind, subjects: readonly Subject[], keep = 20, rules: KindRules = {}): KindResult {
  const t = TOLERANCE[kind];
  const limit = t.abs ?? t.rel ?? 0;
  let compared = 0;
  const apart: Apart[] = [];
  const agreedBy: Record<string, number> = {};
  for (const s of subjects) {
    const copies = s.copies.filter((c) => Number.isFinite(c.value));
    if (copies.length < 2) continue;
    compared++;
    const spread = spreadOf(kind, copies);
    // A hair over the limit from float rounding is not a disagreement.
    if (!(spread > limit + 1e-9)) continue;
    const same = rules.agrees?.({ ...s, copies });
    if (same) agreedBy[same] = (agreedBy[same] ?? 0) + 1;
    else apart.push({ subject: s.subject, day: s.day, copies, spread });
  }
  apart.sort((a, b) => b.spread - a.spread || a.subject.localeCompare(b.subject));
  const out: KindResult = { kind, label: t.label, tolerance: t.words, compared, apart: apart.length, top: apart.slice(0, keep) };
  if (rules.agrees) out.agreedBy = agreedBy;
  if (rules.causeOf) {
    const causes: NonNullable<KindResult["causes"]> = {};
    for (const a of apart) {
      const c = (causes[rules.causeOf(a)] ??= { n: 0, examples: [] });
      c.n++;
      if (c.examples.length < 12) c.examples.push(`${a.subject} ${a.day ?? ""}: ${a.copies.map((x) => `${x.where} ${x.value}`).join(" / ")}`);
    }
    out.causes = causes;
  }
  return out;
}

/** Copies of one figure by subject, from several stores' maps (subject → value); a store without the subject adds nothing. */
export function bySubject(day: string | null, stores: ReadonlyArray<{ where: string; values: ReadonlyMap<string, number> }>): Subject[] {
  const out = new Map<string, Subject>();
  for (const st of stores) {
    for (const [subject, value] of st.values) {
      if (!Number.isFinite(value)) continue;
      const s = out.get(subject) ?? { subject, day, copies: [] };
      s.copies.push({ where: st.where, value });
      out.set(subject, s);
    }
  }
  return [...out.values()];
}

/** The listing forms the stores use for one symbol (BRK-B, BRK.B, BRK/B) folded to one key. */
export const symbolKey = (s: string): string => String(s ?? "").trim().toUpperCase().replace(/[./]/g, "-");

export type ReconcileView = { at: string; day: string | null; kinds: KindResult[]; notes: string[] };

/** One line for Data status and the job log. */
export function reconcileSentence(v: ReconcileView | null): string {
  if (!v) return "No reconciliation stored yet: the nightly job writes one after its first run.";
  const bad = v.kinds.filter((k) => k.apart > 0);
  const n = v.kinds.reduce((a, k) => a + k.compared, 0);
  return bad.length
    ? `${v.at.slice(0, 16).replace("T", " ")} UTC: ${n.toLocaleString("en-US")} figures compared; apart past their tolerance: ${bad.map((k) => `${k.label.toLowerCase()} ${k.apart}`).join("; ")}.`
    : `${v.at.slice(0, 16).replace("T", " ")} UTC: ${n.toLocaleString("en-US")} figures compared across stores; every copy agrees within its tolerance.`;
}
