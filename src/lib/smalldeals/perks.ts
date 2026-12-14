// Small-company deals: the perks and cons of one deal for the company (smalldeals stage B). Pure.
//
// Each line is a sourced fact: from the paper (with its quoted sentence), from the company's own SEC figures, or one of
// the Under $10 risk flags (under10-setup.ts riskFlags, reused as they are, never re-derived). Nothing is guessed: a
// term that is not in the paper is listed under "not stated". "Operational advantage" is the company's claim and is
// always worded as one. Display only: nothing here ranks deals or feeds a model.
import type { Flag } from "../under10-setup.ts";
import type { Verdict } from "./classify.ts";
import type { Terms } from "./terms.ts";

export type Source = "paper" | "company figures" | "site flag" | "site price";
export type Line = { key: string; text: string; source: Source; quote?: string };

export type CompanyFacts = {
  /** Shares outstanding before the deal (the newest cover-page or balance-sheet count). */
  sharesOut: number | null;
  sharesAsOf: string | null;
  cash: number | null;
  /** Cash used by operations in the newest quarter, as a positive number; null when the company made cash or it is unknown. */
  burnPerQuarter: number | null;
  /** The close of the session before the filing became public. */
  priorClose: number | null;
  priorCloseDay: string | null;
  /** The Under $10 risk flags of the company (riskFlags), as they stood when the deal was read. */
  flags: readonly Flag[];
};

export type Partner = { name: string | null; listedSymbol: string | null; sector: string | null };

export type DealNumbers = {
  gross: number | null;
  /** New shares (including those the warrants and pre-funded warrants can buy) as a share of shares outstanding before. */
  dilution: number | null;
  dilutionWithWarrants: number | null;
  /** Price per share over the prior close, minus 1: positive is a premium, negative a discount. */
  vsMarket: number | null;
  /** Quarters of cash use the deal's money covers at the newest quarter's rate. */
  runwayAdded: number | null;
};

export type Reading = { perks: Line[]; cons: Line[]; notStated: string[]; claim: string | null; numbers: DealNumbers };

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const usd = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)} billion` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)} million` : x >= 1e3 ? `$${Math.round(x / 1e3)} thousand` : `$${Math.round(x)}`);
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * dataaudit6 G11: a share count is "the shares there were before" only when it is dated before the filing. The count
 * stored is the newest one when the deal is read (a year of filings is read back): after a 1-for-50 reverse split, or
 * once the deal's own shares are in it, "new shares add N%" was wrong by the factor. Unknown date: kept (dated on the card).
 */
export const countIsBefore = (sharesAsOf: string | null | undefined, filed: string | null | undefined): boolean => !sharesAsOf || !filed || sharesAsOf.slice(0, 10) < filed.slice(0, 10);

export function dealNumbers(t: Terms, c: CompanyFacts, filed?: string | null): DealNumbers {
  const gross = t.gross?.value ?? (t.shares && t.price ? t.shares.value * t.price.value : null);
  const out = fin(c.sharesOut) && c.sharesOut > 0 && countIsBefore(c.sharesAsOf, filed) ? c.sharesOut : null;
  const shares = t.shares?.value ?? null;
  const dilution = out && shares ? shares / out : null;
  const dilutionWithWarrants = out && (shares || t.warrants) ? ((shares ?? 0) + (t.warrants?.value ?? 0)) / out : null;
  const vsMarket = t.price && fin(c.priorClose) && c.priorClose > 0 ? t.price.value / c.priorClose - 1 : null;
  // A ceiling ("up to $50 million", an equity line) is not cash in: no runway is worked out from it (dataaudit6 G12).
  const runwayAdded = fin(gross) && !t.gross?.upTo && fin(c.burnPerQuarter) && c.burnPerQuarter > 0 ? gross / c.burnPerQuarter : null;
  return { gross: fin(gross) ? gross : null, dilution, dilutionWithWarrants, vsMarket, runwayAdded };
}

export function readDeal(verdict: Verdict, t: Terms, c: CompanyFacts, partner: Partner, filed?: string | null): Reading {
  const perks: Line[] = [];
  const cons: Line[] = [];
  const notStated: string[] = [];
  const n = dealNumbers(t, c, filed);

  // ---------------- who the partner is
  if (partner.name) {
    const what = partner.listedSymbol ? `a listed company (${partner.listedSymbol}${partner.sector ? `, ${partner.sector}` : ""})` : "not found among listed companies";
    (verdict.cls === "strategic" ? perks : cons).push({ key: "partner", text: `Partner: ${partner.name}, ${what}`, source: "paper", quote: t.counterparty?.quote });
  } else notStated.push("who the buyer is");

  // ---------------- money and price
  if (n.gross != null) {
    perks.push({ key: "cash", text: t.gross?.upTo ? `Money in: up to ${usd(n.gross)} (a ceiling the paper sets, not cash received)` : `Cash in: ${usd(n.gross)}`, source: "paper", quote: t.gross?.quote ?? t.price?.quote });
    if (n.runwayAdded != null) perks.push({ key: "runway", text: `Covers about ${n.runwayAdded < 1 ? "under 1 quarter" : `${n.runwayAdded.toFixed(1)} quarters`} of cash use at the newest quarter's rate (${usd(c.burnPerQuarter!)} a quarter)`, source: "company figures" });
    else notStated.push(c.burnPerQuarter == null ? "months of cash this adds (the company's cash use is not stored or it made cash)" : "months of cash this adds");
  } else notStated.push("how much money comes in");
  if (n.vsMarket != null) {
    const line = { key: "price", text: `Price $${t.price!.value} a share: ${n.vsMarket >= 0 ? `${pct(n.vsMarket)} above` : `${pct(-n.vsMarket)} below`} the prior close of $${c.priorClose}${c.priorCloseDay ? ` (${c.priorCloseDay})` : ""}`, source: "site price" as Source, quote: t.price!.quote };
    (n.vsMarket >= 0 ? perks : cons).push(line);
  } else if (t.premiumStated) perks.push({ key: "price", text: `The paper states a premium of ${pct(t.premiumStated.value)}`, source: "paper", quote: t.premiumStated.quote });
  else notStated.push(t.price ? "the price against the market (no stored close before the filing)" : "the price per share");

  // ---------------- what comes with the money
  if (t.commercial) perks.push({ key: "commercial", text: `Comes with a ${t.commercial.value} agreement`, source: "paper", quote: t.commercial.quote });
  if (t.newMarket) perks.push({ key: "new-market", text: `New market, in the company's words: "${t.newMarket.value}"`, source: "paper", quote: t.newMarket.quote });
  if (t.boardSeat) perks.push({ key: "board", text: "The partner gets a board seat or observer", source: "paper", quote: t.boardSeat.quote });
  if (t.lockup) perks.push({ key: "lockup", text: `The buyer agreed not to sell for ${t.lockup.value}`, source: "paper", quote: t.lockup.quote });
  else notStated.push("a lock-up");
  if (t.exclusivity) {
    // Exclusivity is both: a committed partner, and a cap on dealing with others.
    perks.push({ key: "exclusive", text: "Exclusive rights or a right of first refusal are part of the deal", source: "paper", quote: t.exclusivity.quote });
    cons.push({ key: "exclusive-cap", text: "Exclusivity or a first-refusal right can limit later deals with others", source: "paper", quote: t.exclusivity.quote });
  }

  // ---------------- cons from the paper
  if (n.dilution != null) cons.push({ key: "dilution", text: `New shares: ${pct(n.dilution)} of the ${Math.round(c.sharesOut!).toLocaleString("en-US")} shares outstanding${c.sharesAsOf ? ` (${c.sharesAsOf})` : ""}${n.dilutionWithWarrants != null && n.dilutionWithWarrants > n.dilution + 0.0005 ? `; ${pct(n.dilutionWithWarrants)} with the warrants` : ""}`, source: "paper", quote: t.shares?.quote });
  else if (t.shares) notStated.push("dilution (shares outstanding not stored)");
  if (t.warrants) cons.push({ key: "warrants", text: `Warrants for ${Math.round(t.warrants.value).toLocaleString("en-US")} more shares${t.strike ? ` at $${t.strike.value}` : ""}`, source: "paper", quote: t.warrants.quote });
  if (t.prefunded) cons.push({ key: "prefunded", text: "Pre-funded warrants: shares the buyer can take at almost no further cost", source: "paper", quote: t.prefunded.quote });
  if (t.discountToMarket) cons.push({ key: "discount", text: `Priced at ${Math.round(t.discountToMarket.value * 100)}% of a market price: the more the stock falls, the more shares it takes`, source: "paper", quote: t.discountToMarket.quote });
  if (t.ratchet) cons.push({ key: "ratchet", text: "A reset or price-protection term: the price can be cut later", source: "paper", quote: t.ratchet.quote });
  if (t.equityLine) cons.push({ key: "equity-line", text: "An equity line: the company can sell shares to the buyer over time, usually sold on into the market", source: "paper", quote: t.equityLine.quote });
  if (t.relatedParty) cons.push({ key: "related", text: "Related party: insiders are among the buyers", source: "paper", quote: t.relatedParty.quote });
  if (t.controlTerms) cons.push({ key: "control", text: `Control terms (${t.controlTerms.value}) can cap a later takeover price or the partner's exit`, source: "paper", quote: t.controlTerms.quote });
  if (t.placementAgent) cons.push({ key: "agent", text: `Sold through a placement agent (${t.placementAgent.value}): fees come out of the money raised`, source: "paper", quote: t.placementAgent.quote });

  // ---------------- the company's standing risks (u10explode's flags, as they are)
  for (const f of c.flags) cons.push({ key: `flag-${f.key}`, text: f.text, source: "site flag" });

  const claimQuote = t.commercial?.quote ?? t.newMarket?.quote ?? (t.strategicWords ? t.strategicWords.quote : null);
  const claim = (verdict.cls === "strategic" || verdict.cls === "commercial") && claimQuote ? "Any operating advantage is the company's claim, untested: the page shows the agreement as stated." : null;
  return { perks, cons, notStated, claim, numbers: n };
}
