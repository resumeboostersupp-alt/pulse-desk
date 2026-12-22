// Nightly reconciliation (pipeline4, owner 2026-12-20: "make sure all data is accurate and showing correctly"). Pure.
// The same figure is kept in several stores and shown on several tabs (a stock's close on Today, Stocks, the Screener,
// Dividends and Undervalued; an index's day change on the board and the overnight backdrop), and some figures have a
// second stored source (Marketstack's end-of-day bars beside Yahoo's closes). Each comparison here takes what the
// stores hold for one subject and kind, and lists the subjects whose copies are further apart than the kind's stated
// tolerance. reconcile.server.ts gathers the copies (stored rows only: no outside request) and keeps the result in kv
// "reconcile:v1" for Data status; .github/workflows/reconcile.yml runs it each night and opens one issue per new kind.

export type ReconcileKind = "close" | "day-change" | "index-day-change" | "close-second-source" | "coin-close-second-source" | "fx-second-source" | "futures-second-source" | "dividend-amount"
  // pipeline7: what a tab shows, worked out again from the stored rows (pipeline7/pages.server.ts).
  | "page-close" | "page-move" | "page-ratio" | "page-count" | "page-cost"
  // pipeline8: the tabs pipeline7 did not cover, one kind per tab family (pipeline8/figures.ts), and each recorded call's graded move.
  | "tab-weather" | "tab-politics" | "tab-sports" | "tab-macro" | "tab-crypto" | "tab-fx" | "tab-futures" | "call-move";

/** A copy of one figure: where it is kept (a store, or the tab that reads it) and its value in the kind's unit. */
export type Copy = { where: string; value: number };
/** `tol`: this figure's own tolerance, for a kind whose figures have different units (pipeline8); absent, the kind's. */
export type Subject = { subject: string; day: string | null; copies: Copy[]; tol?: { rel?: number; abs?: number }; /** Dividends: today's shares for each share the payment was made on, when a split since makes it other than 1. */ shares?: number };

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
  // pipeline8: units differ inside a tab, so each figure carries its own tolerance (figures.ts); these are the words and the fallback.
  "tab-weather": { rel: 0.01, label: "Weather: our centre and each contract's chance, worked out again from the forecast and its spread", words: "half a point of chance" },
  "tab-politics": { rel: 0.01, label: "Politics: polling averages from the stored polls, and listed chances from the stored bid and ask", words: "0.2 points of chance, 0.01 of a polling point" },
  "tab-sports": { rel: 0.01, label: "Sports: the favourites' record, counted again from the locked prices and final scores", words: "exact counts" },
  "tab-macro": { rel: 0.01, label: "Macro and Economy: yields, claims, policy rates and changes, against a second source or the figures they are made of", words: "each figure's own rounding" },
  "tab-crypto": { rel: 0.01, label: "Crypto: fund flows, open interest and shares, worked out again from the rows kept beside them", words: "each figure's own rounding; prices within 1%" },
  "tab-fx": { rel: 0.01, label: "Currencies: the Fed's noon rates against the site's stored prices, and each change from its two rates", words: "rates within 0.6%, changes to their rounding" },
  "tab-futures": { rel: 0.01, label: "Futures and Commodities: curves, spreads, ranges and changes, worked out again from the prices beside them", words: "each figure's own rounding; a price within 1% of a contract on its curve" },
  "call-move": { abs: 0.01, label: "What a call did: each graded record's move, worked out again from the stored closes", words: "within 1 point" },
};

export type Apart = { subject: string; day: string | null; copies: Copy[]; spread: number };
export type KindResult = {
  kind: ReconcileKind; label: string; tolerance: string; compared: number; apart: number; top: Apart[];
  /** audit1: the subjects apart, counted by their named cause, with a few examples each (only when the kind names causes). */
  causes?: Record<string, { n: number; examples: string[] }>;
  /** audit1: subjects past the tolerance that a stated rule says agree (Marketstack's amount is the tab's rounded to the cent). */
  agreedBy?: Record<string, number>;
  /**
   * pipeline11: set when nothing was compared, and why (the copies were not there, or never met). A kind that compares
   * nothing has checked nothing: it is never read as agreeing (reconcileSentence names it).
   */
  nothing?: string;
};

/** audit1: a kind's own rules beyond the tolerance. `agrees` names why two copies past the tolerance are the same figure. */
export type KindRules = { agrees?: (s: Subject) => string | null; causeOf?: (a: Apart) => string; /** pipeline11: why nothing was compared, when the caller knows. */ nothing?: string | null };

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
    const vs = copies.map((c) => c.value);
    // A figure with its own absolute tolerance is judged in its own unit; `spread` stays the kind's, for the list's order.
    const past = s.tol?.abs != null ? Math.max(...vs) - Math.min(...vs) > s.tol.abs + 1e-9 : spread > (s.tol?.rel ?? limit) + 1e-9;
    // A hair over the limit from float rounding is not a disagreement.
    if (!past) continue;
    const same = rules.agrees?.({ ...s, copies });
    if (same) agreedBy[same] = (agreedBy[same] ?? 0) + 1;
    else apart.push({ subject: s.subject, day: s.day, copies, spread });
  }
  apart.sort((a, b) => b.spread - a.spread || a.subject.localeCompare(b.subject));
  const out: KindResult = { kind, label: t.label, tolerance: t.words, compared, apart: apart.length, top: apart.slice(0, keep) };
  if (compared === 0) out.nothing = rules.nothing ?? (subjects.length ? `${subjects.length} subject${subjects.length === 1 ? "" : "s"} read, none with two copies to compare` : "no subject had a copy in both stores");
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
  // pipeline11: a kind that compared nothing checked nothing, so it is named and never counted as agreeing.
  const blind = v.kinds.filter((k) => k.compared === 0);
  const none = blind.length ? ` Compared nothing: ${blind.map((k) => `${k.label.toLowerCase()} (${k.nothing ?? "no copies to compare"})`).join("; ")}.` : "";
  const when = v.at.slice(0, 16).replace("T", " ");
  return bad.length
    ? `${when} UTC: ${n.toLocaleString("en-US")} figures compared; apart past their tolerance: ${bad.map((k) => `${k.label.toLowerCase()} ${k.apart}`).join("; ")}.${none}`
    : `${when} UTC: ${n.toLocaleString("en-US")} figures compared across stores; every copy compared agrees within its tolerance.${none}`;
}
