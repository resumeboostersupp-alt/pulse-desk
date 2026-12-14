// Small-company deals: is this filing a deal, and is it strategic money or financing? (smalldeals stage B). Pure.
//
// The definition (research/smalldeals-plan.md section 4, written before any filing was read):
//   strategic       a named operating company (listed or not), its venture or corporate arm, or an industrial fund with a
//                   commercial tie buys common, preferred or a convertible; or a JV / licence / supply / distribution /
//                   offtake agreement comes with an equity purchase or a warrant.
//   financing       money from a buyer whose business is funding small issuers: equity line, convertible priced at a
//                   discount to the market, at-the-market sales, a registered direct or PIPE through a placement agent,
//                   a warrant inducement. Shown in "Financing, not strategic".
//   insider         the buyers are the company's own officers, directors or affiliates (related party).
//   commercial      a material agreement (8-K item 1.01) with no equity attached: counted, not a deal for the tab.
//   other           anything else (whole-company M&A, plain debt, a fund's passive 13D ...): not shown.
// Structured inputs first (form, item numbers, Form D fields, the 13D cover's reporting-person type), then the words.
//
// UNTESTED ON REAL PAPERS. The rules below were written from the definition and synthetic text. The hand-labelled sample
// (about 225 real filings, fetched by the deployed server once the owner switches it on) is scored per class before
// anything is shown; a class under 0.8 held-out precision or 15 held-out cases is shown as "possible" only.
import type { FormD, Thirteen } from "./edgar.ts";
import type { Terms } from "./terms.ts";

export type DealClass = "strategic" | "financing" | "insider" | "commercial" | "other";
export type Confidence = "firm" | "possible";
export type Verdict = { cls: DealClass; confidence: Confidence; reasons: string[] };

/**
 * Buyers and agents whose business is funding small issuers, as they are named in public filings. A match makes the
 * deal financing. Matching is on a normalised name (case, punctuation and legal suffixes ignored). Whether the page may
 * print these names is an owner decision (smalldeals-plan section 9, decision 3); the class is shown either way.
 */
export const FINANCING_HOUSES: readonly string[] = [
  // equity lines and convertible lenders
  "Lincoln Park Capital", "Alumni Capital", "Streeterville Capital", "YA II PN", "Yorkville Advisors", "Keystone Capital Partners",
  "White Lion Capital", "Tumim Stone Capital", "GHS Investments", "Mast Hill Fund", "Arena Investors", "Arena Business Solutions",
  "Lind Global", "Lind Partners", "High Trail", "ATW Partners", "Ayrton Capital", "Helena Global Investment Opportunities",
  "Leviston Resources", "Triton Funds", "Ionic Ventures", "Ascent Partners Fund", "L1 Capital Global Opportunities", "1800 Diagonal Lending",
  "Coventry Enterprises", "FirstFire Global", "Power Up Lending", "Auctus Fund", "EMA Financial", "Tikkun Capital", "B. Riley Principal Capital",
  "Chardan Capital Markets", "Square Gate Capital", "Hudson Global Ventures",
  // PIPE and registered-direct buyers
  "Armistice Capital", "Anson Investments", "Anson Funds", "Hudson Bay Master Fund", "Intracoastal Capital", "Iroquois Master Fund",
  "Iroquois Capital", "Sabby Volatility Warrant Master Fund", "Sabby Management", "Alpha Capital Anstalt", "3i, LP", "Cavalry Fund",
  "Bigger Capital", "District 2 Capital", "Boothbay", "Brio Capital", "CVI Investments", "Empery Asset Management", "Walleye",
  // placement agents and underwriters of small-cap offerings
  "H.C. Wainwright", "Maxim Group", "ThinkEquity", "Aegis Capital", "EF Hutton", "Spartan Capital", "Univest Securities", "Dawson James",
  "A.G.P./Alliance Global Partners", "Alliance Global Partners", "Ladenburg Thalmann", "Joseph Gunnar", "Boustead Securities",
  "Network 1 Financial", "D. Boral Capital", "Craft Capital", "Kingswood Capital", "Roth Capital Partners", "Titan Partners",
];

/** Lower case, letters and digits only, legal suffixes dropped. */
export function normName(s: string): string {
  const drop = new Set(["inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited", "llc", "lp", "plc", "ag", "gmbh", "sa", "nv", "bv", "master", "the", "group"]);
  return String(s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bl\.\s?l\.\s?c\b|\bl\.\s?p\b/g, (m) => m.replace(/[^a-z]/g, ""))
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !drop.has(w))
    .join(" ");
}

const HOUSES = FINANCING_HOUSES.map((h) => normName(h)).filter((h) => h.length >= 2);

/** The financing house a name matches, or null. */
export function financingHouse(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = ` ${normName(name)} `;
  const i = HOUSES.findIndex((h) => n.includes(` ${h} `));
  return i >= 0 ? FINANCING_HOUSES[i] : null;
}

const CORPORATE = /\b(Inc\.?|Incorporated|Corp\.?|Corporation|Co\.|Company|Ltd\.?|Limited|PLC|plc|AG|GmbH|S\.A\.|SA|N\.V\.|K\.K\.|Pte\.? Ltd\.?|Holdings?|Industries|Technologies|Pharmaceuticals?|Therapeutics|Energy|Mining|Motors|Electronics)\b/;
const FUNDISH = /\b(Fund|Capital|Partners|Investments?|Investors|Ventures? Partners|Asset Management|Advisors|Opportunit(?:y|ies)|Master|Lending|Equity)\b/i;

export type ClassifyInput = {
  form: string;
  items: readonly string[];
  terms: Terms;
  formD?: FormD | null;
  thirteen?: Thirteen | null;
  /** True when the counterparty matched a listed company in the site's securities master. */
  counterpartyListed?: boolean;
};

const has = (items: readonly string[], i: string) => items.some((x) => x.trim() === i);

export function classify(x: ClassifyInput): Verdict {
  const form = x.form.toUpperCase().replace(/\/A$/, "");
  const t = x.terms;
  const reasons: string[] = [];
  const cp = t.counterparty?.value ?? null;
  const house = financingHouse(cp) ?? financingHouse(t.placementAgent?.value) ?? (x.formD ? x.formD.salesRecipients.map((r) => financingHouse(r)).find(Boolean) ?? null : null);

  // ---------- is it a deal at all
  let equity = !!(t.shares || t.warrants || t.convertible || t.preferred || t.prefunded || t.equityLine || t.atm || t.registeredDirect || t.inducement);
  let deal = false;
  if (form === "8-K" || form === "6-K") {
    if (has(x.items, "3.02")) {
      deal = true;
      reasons.push("8-K item 3.02: unregistered sale of shares");
    }
    if (has(x.items, "1.01")) {
      if (equity) {
        deal = true;
        reasons.push("8-K item 1.01 with shares, warrants or a convertible in its terms");
      } else if (!deal) {
        const why = ["8-K item 1.01 with no shares, warrants or convertible in its terms"];
        if (t.commercial) why.push(`a ${t.commercial.value} agreement`);
        if (t.newMarket) why.push(`new-market wording: "${t.newMarket.value}"`);
        return { cls: "commercial", confidence: t.commercial ? "firm" : "possible", reasons: why };
      }
    }
    // A press release (8-K item 7.01 or 8.01, or a foreign issuer's 6-K) is a deal only when its papers name one.
    const press = form === "6-K" ? "a foreign issuer's report" : has(x.items, "7.01") || has(x.items, "8.01") ? `an 8-K press release (item ${has(x.items, "7.01") ? "7.01" : "8.01"})` : null;
    if (!deal && press && equity) {
      deal = true;
      reasons.push(`${press} naming shares, warrants or a convertible`);
    }
    if (!deal && press && (t.commercial || t.newMarket)) {
      const why = [press];
      if (t.commercial) why.push(`a ${t.commercial.value} agreement`);
      if (t.newMarket) why.push(`new-market wording: "${t.newMarket.value}"`);
      return { cls: "commercial", confidence: "possible", reasons: why };
    }
  } else if (form === "D") {
    if (x.formD?.pooledFund) return { cls: "other", confidence: "firm", reasons: ["Form D for a pooled investment fund"] };
    deal = true;
    equity = equity || !!(x.formD?.equity || x.formD?.option);
    reasons.push("Form D: an exempt sale of securities");
  } else if (form === "SC 13D" || form === "SCHEDULE 13D") {
    const th = x.thirteen;
    if (!th) return { cls: "other", confidence: "possible", reasons: ["Schedule 13D cover not read"] };
    if (th.types.includes("CO") && !th.types.some((c) => c === "IA" || c === "BD" || c === "IC")) {
      const name = th.persons[0] ?? "a company";
      const fh = financingHouse(name);
      if (fh) return { cls: "financing", confidence: "firm", reasons: [`13D holder ${name} matches the financing list (${fh})`] };
      return { cls: "strategic", confidence: th.funds.includes("WC") ? "firm" : "possible", reasons: [`13D by a corporation (${name})${th.funds.includes("WC") ? ", paid from its working capital" : ""}`] };
    }
    if (th.types.includes("IN")) return { cls: "other", confidence: "possible", reasons: ["13D by an individual"] };
    return { cls: "other", confidence: "possible", reasons: [`13D by a ${th.types.join("/") || "holder of unknown type"}`] };
  }
  if (!deal) return { cls: "other", confidence: "possible", reasons: ["no deal item, form or terms found"] };

  // ---------- financing marks
  const fin: string[] = [];
  if (house) fin.push(`a named financing house (${house})`);
  if (t.equityLine) fin.push("an equity line (the buyer buys on the company's call, at a market-linked price)");
  if (t.discountToMarket) fin.push(`priced at ${Math.round(t.discountToMarket.value * 100)}% of a market price`);
  if (t.atm) fin.push("at-the-market sales");
  if (t.registeredDirect) fin.push("a registered direct offering");
  if (t.inducement) fin.push("a warrant inducement");
  if (t.placementAgent) fin.push(`sold through a placement agent (${t.placementAgent.value})`);
  if (x.formD && x.formD.salesRecipients.length) fin.push("a broker or finder was paid (Form D)");
  if (t.prefunded) fin.push("pre-funded warrants (a fund-buyer mark)");

  // ---------- strategic marks
  const strat: string[] = [];
  const corporate = !!cp && CORPORATE.test(cp) && !FUNDISH.test(cp);
  if (t.commercial) strat.push(`a ${t.commercial.value} agreement attached`);
  if (t.strategicWords) strat.push('the paper calls it "strategic"');
  if (corporate) strat.push(`the buyer is a company (${cp})`);
  if (x.counterpartyListed) strat.push("the buyer is a listed company");

  if (t.relatedParty && !corporate) return { cls: "insider", confidence: fin.length || strat.length ? "possible" : "firm", reasons: [...reasons, "the buyers include the company's own directors, officers or affiliates"] };
  if (house || t.equityLine || t.atm) return { cls: "financing", confidence: "firm", reasons: [...reasons, ...fin] };
  if (strat.length && !fin.length) {
    const firm = !!t.commercial && corporate;
    return { cls: "strategic", confidence: firm ? "firm" : "possible", reasons: [...reasons, ...strat] };
  }
  if (strat.length && fin.length) {
    // A company buyer with financing terms (a discount, a placement agent): strategic only when the buyer is a company
    // AND a commercial agreement is attached; otherwise financing. Either way "possible".
    if (corporate && t.commercial) return { cls: "strategic", confidence: "possible", reasons: [...reasons, ...strat, `but also: ${fin.join("; ")}`] };
    return { cls: "financing", confidence: "possible", reasons: [...reasons, ...fin, `but also: ${strat.join("; ")}`] };
  }
  if (fin.length) return { cls: "financing", confidence: "firm", reasons: [...reasons, ...fin] };
  if (cp && FUNDISH.test(cp)) return { cls: "financing", confidence: "possible", reasons: [...reasons, `the buyer's name reads as a fund (${cp})`] };
  return { cls: "other", confidence: "possible", reasons: [...reasons, cp ? `buyer ${cp}: neither a company nor a known financing house` : "no buyer named"] };
}
