// sentiment-core / analyst-action: reads a broker's rating or price-target change out of a HEADLINE (sentiment3,
// 2026-12-12). Pure and dependency-free (the catalysts readers import it). It reads only what the headline says:
// "UBS Upgrades Goldman Sachs Group to Buy from Neutral", "Stifel Just Cut Its Lucid Target From $17 to $3".
// It is not a consensus: the site reads no analyst consensus (the Nasdaq analyst endpoints refused on 2026-12-08),
// and a headline is one firm on one day.
import { tidy } from "./text.ts";

export type AnalystActionKind = "upgrade" | "downgrade" | "initiate" | "reiterate" | "target-raise" | "target-cut";
export type AnalystAction = { firm: string | null; action: AnalystActionKind; dir: 1 | -1 | 0; from: string | null; to: string | null; targetFrom: number | null; targetTo: number | null; text: string };

const RATING = "strong buy|buy|outperform|overweight|market outperform|sector outperform|positive|accumulate|add|hold|neutral|equal[- ]weight|market perform|sector perform|in[- ]line|peer perform|underperform|underweight|sell|reduce|negative";
const UP_RATING = /^(?:strong buy|buy|outperform|overweight|market outperform|sector outperform|positive|accumulate|add)$/i;
const DOWN_RATING = /^(?:underperform|underweight|sell|reduce|negative)$/i;
/** Firms whose names open analyst headlines; anything capitalised before the verb is accepted too. */
export const ANALYST_FIRMS = /\b(?:Goldman Sachs|Morgan Stanley|JPMorgan|J\.P\. Morgan|Bank of America|BofA(?: Securities)?|Citi(?:group)?|Wells Fargo|UBS|Barclays|Deutsche Bank|HSBC|Jefferies|Evercore(?: ISI)?|Piper Sandler|Stifel|Raymond James|RBC(?: Capital)?|BMO(?: Capital)?|TD Cowen|Cowen|Oppenheimer|Needham|Wedbush|KeyBanc|Mizuho|Bernstein|Truist|Baird|William Blair|Canaccord(?: Genuity)?|BTIG|Cantor(?: Fitzgerald)?|Guggenheim|Wolfe(?: Research)?|Susquehanna|Rosenblatt|Benchmark|Loop Capital|Macquarie|Nomura|Daiwa|Citizens(?: JMP)?|JMP|H\.C\. Wainwright|HC Wainwright|Roth(?: Capital)?|Craig-Hallum|Lake Street|Northland|DA Davidson|D\.A\. Davidson|Scotiabank|CIBC|National Bank|Argus|CFRA|Morningstar|Melius|New Street|Redburn|Bernstein SocGen|KBW|Seaport|Leerink|Maxim|Telsey|Erste|Exane|BNP Paribas)\b/;

const money = (s: string | undefined): number | null => {
  if (!s) return null;
  const n = Number(s.replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** The analyst action a headline reports, or null. */
export function analystActionOf(headline: string): AnalystAction | null {
  const h = tidy(headline);
  const firmHit = ANALYST_FIRMS.exec(h);
  const lead = /^((?:[A-Z][\w.&'-]*\s){1,3}?)(?:just |has |have )?(?:upgrade|downgrade|initiate|reiterate|maintain|raise|lift|boost|hike|cut|lower|slash|trim|reduce|start)/i.exec(h);
  const firm = firmHit ? firmHit[0] : lead && !/^(?:Why|What|How|Is|Are|We|Analysts?|Here)\b/.test(lead[1]) ? lead[1].trim() : null;
  const toRating = new RegExp(`\\bto (?:an? )?(${RATING})\\b`, "i").exec(h);
  const fromRating = new RegExp(`\\bfrom (?:an? )?(${RATING})\\b`, "i").exec(h);
  const out = (action: AnalystActionKind, dir: 1 | -1 | 0, tf: number | null = null, tt: number | null = null): AnalystAction => ({ firm, action, dir, from: fromRating ? fromRating[1] : null, to: toRating ? toRating[1] : null, targetFrom: tf, targetTo: tt, text: h });
  if (/\bupgrad(?:e|es|ed|ing)\b/i.test(h) && !/\b(?:software|network|system|mainnet|protocol|credit rating) upgrade|upgrade (?:cycle|nears|goes live)/i.test(h)) return out("upgrade", 1);
  if (/\bdowngrad(?:e|es|ed|ing)\b/i.test(h) && !/\bcredit rating\b/i.test(h)) return out("downgrade", -1);
  const target = /\b(?:price )?(?:target|objective|PT)\b/i.test(h);
  if (target) {
    const span = /\bfrom \$?([\d,.]+)\s+to \$?([\d,.]+)/i.exec(h) ?? /\bto \$?([\d,.]+)\s+from \$?([\d,.]+)/i.exec(h);
    let tf: number | null = null;
    let tt: number | null = money(/\b(?:target|objective|PT)\b[^.]{0,24}?\bto \$?([\d,.]+)/i.exec(h)?.[1]);
    if (span) {
      const toFirst = /\bto \$?[\d,.]+\s+from/i.test(span[0]);
      tf = money(toFirst ? span[2] : span[1]);
      tt = money(toFirst ? span[1] : span[2]);
    }
    const up = /\b(?:rais(?:e|es|ed|ing)|lift(?:s|ed|ing)?|boost(?:s|ed|ing)?|hik(?:e|es|ed|ing)|increas(?:e|es|ed|ing)|bump(?:s|ed)?)\b/i.test(h);
    const down = /\b(?:cut(?:s|ting)?|lower(?:s|ed|ing)?|slash(?:es|ed|ing)?|trim(?:s|med|ming)?|reduc(?:e|es|ed|ing))\b/i.test(h);
    if (tf != null && tt != null && tf !== tt) return out(tt > tf ? "target-raise" : "target-cut", tt > tf ? 1 : -1, tf, tt);
    if (up !== down) return out(up ? "target-raise" : "target-cut", up ? 1 : -1, tf, tt);
  }
  if (/\b(?:initiat(?:e|es|ed|ing)|starts?|began|begins|assum(?:e|es|ed)|resum(?:e|es|ed)) (?:\w+ ){0,4}?(?:coverage|at|with)\b/i.test(h) && (toRating || new RegExp(`\\b(?:at|with) (?:an? )?(${RATING})\\b`, "i").test(h))) {
    const r = (new RegExp(`\\b(?:at|with) (?:an? )?(${RATING})\\b`, "i").exec(h) ?? toRating)![1];
    return { ...out("initiate", UP_RATING.test(r) ? 1 : DOWN_RATING.test(r) ? -1 : 0), to: r };
  }
  if (/\b(?:reiterat(?:e|es|ed)|maintain(?:s|ed)?|reaffirm(?:s|ed)?|keeps?)\b/i.test(h)) {
    const r = new RegExp(`\\b(${RATING})\\b(?: rating)?`, "i").exec(h.replace(/^[^,:]*?(?:reiterat\w+|maintain\w*|reaffirm\w*|keeps?)/i, ""));
    if (r && (firm || /\brating\b/i.test(h))) return { ...out("reiterate", UP_RATING.test(r[1]) ? 1 : DOWN_RATING.test(r[1]) ? -1 : 0), to: r[1] };
  }
  return null;
}

/** "UBS upgraded to Buy from Neutral", "Stifel cut its target to $3 from $17". */
export function analystActionText(a: AnalystAction): string {
  const who = a.firm ?? "An analyst";
  const money2 = (n: number) => `$${n}`;
  switch (a.action) {
    case "upgrade":
      return `${who} upgraded${a.to ? ` to ${a.to}` : ""}${a.from ? ` from ${a.from}` : ""}`;
    case "downgrade":
      return `${who} downgraded${a.to ? ` to ${a.to}` : ""}${a.from ? ` from ${a.from}` : ""}`;
    case "initiate":
      return `${who} started coverage${a.to ? ` at ${a.to}` : ""}`;
    case "reiterate":
      return `${who} kept its rating${a.to ? ` at ${a.to}` : ""}`;
    case "target-raise":
      return `${who} raised its price target${a.targetTo != null ? ` to ${money2(a.targetTo)}` : ""}${a.targetFrom != null ? ` from ${money2(a.targetFrom)}` : ""}`;
    case "target-cut":
      return `${who} cut its price target${a.targetTo != null ? ` to ${money2(a.targetTo)}` : ""}${a.targetFrom != null ? ` from ${money2(a.targetFrom)}` : ""}`;
  }
}
