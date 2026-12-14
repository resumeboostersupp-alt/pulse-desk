import { lookbehindRegex } from "../safe-regex.ts";
// Small-company deals: the deal's terms, read from the paper's own words (smalldeals stage B). Pure.
//
// Every term carries the sentence it was read from (`quote`, at most 300 characters), so the page can show why. A term
// that is not found is absent: the page says "not stated", never a guess. The rules were written from the SEC's
// documented 8-K items and common agreement wording, tested on synthetic text only (labelled as such in the tests);
// their accuracy on real papers is measured on the hand-labelled sample before anything is shown.

export type Term<T> = { value: T; quote: string; /** dataaudit6 G12: a money figure the paper gives as a ceiling ("up to $50 million"), not money received. */ upTo?: true };

export type Terms = {
  counterparty?: Term<string>;
  gross?: Term<number>;
  shares?: Term<number>;
  price?: Term<number>;
  warrants?: Term<number>;
  strike?: Term<number>;
  prefunded?: Term<true>;
  convertible?: Term<true>;
  preferred?: Term<true>;
  /** Conversion or purchase priced at a share of a market price (e.g. 85% of the lowest VWAP): a financing mark. */
  discountToMarket?: Term<number>;
  ratchet?: Term<true>;
  equityLine?: Term<true>;
  registeredDirect?: Term<true>;
  atm?: Term<true>;
  inducement?: Term<true>;
  placementAgent?: Term<string>;
  lockup?: Term<string>;
  boardSeat?: Term<true>;
  commercial?: Term<string>;
  exclusivity?: Term<true>;
  controlTerms?: Term<string>;
  relatedParty?: Term<true>;
  strategicWords?: Term<true>;
  /** Wording that takes the company into a new market, region, customer group or a government or defence buyer (smalldeals-2). */
  newMarket?: Term<string>;
  premiumStated?: Term<number>;
};

/** The text split into sentences (a line break also ends one), each trimmed, at most 1,500 characters. */
export function sentences(text: string): string[] {
  return String(text ?? "")
    .replace(/\s*\n\s*/g, "\n")
    // A full stop ends a sentence unless it closes an initial ("H.C.") or a usual abbreviation ("Inc.", "Co.").
    .split(lookbehindRegex(String.raw`(?<=[.;])(?<!\b[A-Z]\.)(?<!\b(?:Inc|Corp|Co|Ltd|No|Nos|Mr|Ms|Mrs|Dr|St|Jr|Sr|vs|approx|Sec)\.)\s+(?=[A-Z("“])|\n`))
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 3)
    .map((s) => s.slice(0, 1500));
}

const quoteOf = (s: string, at = 0): string => {
  if (s.length <= 300) return s;
  const from = Math.max(0, Math.min(at - 100, s.length - 300));
  return `${from > 0 ? "..." : ""}${s.slice(from, from + 300).trim()}...`;
};

/** A money figure: "$5,000,000", "$5.0 million", "US$12 million", "$1.2 billion". */
export function money(s: string): number | null {
  const m = /(?:US)?\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(million|billion|thousand|[mbk]\b)?/i.exec(s);
  if (!m) return null;
  let n = Number(m[1].replace(/,/g, ""));
  const u = (m[2] ?? "").toLowerCase();
  if (u === "million" || u === "m") n *= 1e6;
  else if (u === "billion" || u === "b") n *= 1e9;
  else if (u === "thousand" || u === "k") n *= 1e3;
  return Number.isFinite(n) ? n : null;
}

const count = (s: string): number | null => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const NAME_END = /(?:,?\s+(?:Inc\.?|Incorporated|Corp\.?|Corporation|Co\.|Company|Ltd\.?|Limited|LLC|L\.L\.C\.|LP|L\.P\.|PLC|plc|AG|GmbH|S\.A\.|SA|N\.V\.|B\.V\.|K\.K\.|Pte\.? Ltd\.?|Holdings?|Group|Partners|Fund|Trust))+/;

/**
 * The counterparty: "with <Name> (the "Investor")" and its usual variants, or "<Name> agreed to purchase". The name
 * must start with a capital and is cut at its legal suffix where it has one.
 */
export function counterpartyOf(sentence: string): string | null {
  const roles = "Investor|Investors|Purchaser|Purchasers|Buyer|Subscriber|Partner|Lender|Holder|Strategic Investor";
  const a = new RegExp(`\\bwith\\s+((?:[A-Z][\\w&.'-]*|of|and|the|de|du)(?:[\\s,]+(?:[A-Z][\\w&.'-]*|of|and|the|de|du|\\d+)){0,10}?)(?:,\\s+an?\\s+[^,()]{0,120}?)?,?\\s*\\((?:the\\s+|each,?\\s+an?\\s+|collectively,?\\s+the\\s+)?["“](?:${roles})["”]`).exec(sentence);
  const b = /\b((?:[A-Z][\w&.'-]*)(?:\s+(?:[A-Z][\w&.'-]*|of|and|the)){0,8}?(?:,?\s+(?:Inc\.?|Corp\.?|Corporation|Ltd\.?|Limited|LLC|L\.P\.|LP|PLC|AG|GmbH|Co\.,? Ltd\.?))?)\s+(?:has\s+)?agreed to (?:purchase|invest|acquire|subscribe)/.exec(sentence);
  let name = (a?.[1] ?? b?.[1] ?? "").trim().replace(/^(?:the|an?|certain)\s+/i, "");
  if (!name || /^(?:the Company|Company|We|It|Each|Such|Certain)$/i.test(name)) return null;
  const end = NAME_END.exec(name);
  if (end) name = name.slice(0, end.index + end[0].length);
  name = name.replace(/[,\s]+$/, "");
  return name.length >= 3 && name.length <= 120 ? name : null;
}

const COMMERCIAL = /\b(supply|distribution|licen[cs]e|licensing|offtake|off-take|collaboration|joint venture|strategic (?:partnership|alliance|cooperation|collaboration)|co-development|development and commercialization|commercialization|manufacturing|purchase and sale|reseller|services|teaming|partnership|co-marketing|channel partner|OEM)\s+agreement\b|\bjoint venture\b/i;

/**
 * A new market, region, customer group or government buyer, as the paper words it (owner 2026-12-14: "partnerships
 * that help companies expand into new markets"). The phrase is shown as the company's own words, never judged.
 */
const NEW_MARKET = /\b(?:expand(?:s|ed|ing)?|extend(?:s|ed|ing)?) (?:its|our|the Company's) (?:presence|reach|footprint|operations|business|distribution|sales|market access)\s+(?:in|into|to|across|throughout)\s+[^.;,]{2,60}|\b(?:enter(?:s|ed|ing)?|entry into) (?:the )?[A-Z]?[^.;,]{0,40}? markets?\b|\bnew (?:geographic )?markets?\b|\bexclusive (?:distributor|distribution rights|rights to (?:sell|distribute|market))\b|\bdistribution rights\b|\b(?:awarded|was awarded|award of|received|secured|won) (?:a |an |the )?[^;]{0,40}?\b(?:contract|purchase order|task order|framework agreement)\b|\b(?:U\.S\. )?Department of (?:Defense|Energy|Homeland Security|the (?:Army|Navy|Air Force))\b|\bU\.S\. (?:Army|Navy|Air Force|Space Force|Marine Corps)\b|\bMinistry of Defen[cs]e\b|\bNATO\b|\bGeneral Services Administration\b/;

export function readTerms(text: string): Terms {
  const t: Terms = {};
  const set = <K extends keyof Terms>(k: K, v: NonNullable<Terms[K]>) => {
    if (!t[k]) t[k] = v;
  };
  for (const s of sentences(text)) {
    let m: RegExpExecArray | null;
    const q = (at = 0) => quoteOf(s, at);
    if (!t.counterparty) {
      const c = counterpartyOf(s);
      if (c) set("counterparty", { value: c, quote: q(s.indexOf(c)) });
    }
    if ((m = /aggregate (?:gross )?(?:purchase price|proceeds|subscription amount|investment|consideration|amount)[^$.]{0,80}?((?:US)?\$\s?[\d,.]+\s*(?:million|billion|thousand|[mbk]\b)?)/i.exec(s)) || (m = /gross proceeds (?:to the Company )?of (?:approximately |about |up to )?((?:US)?\$\s?[\d,.]+\s*(?:million|billion|thousand|[mbk]\b)?)/i.exec(s)) || (m = /(?:invest|investment of|purchase price of)\s+(?:approximately |up to )?((?:US)?\$\s?[\d,.]+\s*(?:million|billion|thousand|[mbk]\b)?)/i.exec(s))) {
      // dataaudit6 G12: "HK$78 million" (or C$, A$, S$, R$) is not dollars: a letter right before the "$" of the figure
      // names another currency, and the figure is left unread. "Up to" before the figure makes it a ceiling.
      const at = m.index + m[0].length - m[1].length;
      const foreign = /[A-Za-z]$/.test(s.slice(Math.max(0, at - 1), at));
      const upTo = /\bup to\b/i.test(s.slice(m.index, at));
      const v = foreign ? null : money(m[1]);
      if (v && v >= 1000) set("gross", upTo ? { value: v, quote: q(m.index), upTo: true } : { value: v, quote: q(m.index) });
    }
    if ((m = /(?:issue|issued|sell|sold|purchase|purchased|subscribe for|acquire|sale of|issuance of)\s+(?:and sell\s+)?(?:an aggregate of\s+|up to\s+|a total of\s+)?([\d,]{3,})\s+(?:newly issued\s+|restricted\s+|unregistered\s+)?(?:shares|ordinary shares|American Depositary Shares)/i.exec(s))) {
      const v = count(m[1]);
      if (v) set("shares", { value: v, quote: q(m.index) });
    }
    if ((m = /(?:purchase|offering|subscription|issue|sale)?\s*price (?:of|equal to)\s+\$\s?(\d+(?:\.\d+)?)\s+per (?:share|unit|ADS)/i.exec(s)) || (m = /at (?:a price of )?\$\s?(\d+(?:\.\d+)?)\s+per (?:share|unit|ADS)/i.exec(s))) {
      const v = Number(m[1]);
      // dataaudit6 G12: "C$0.50 per share" is not a dollar price.
      const dollar = m[0].indexOf("$");
      const foreign = /[A-Za-z]$/.test(s.slice(Math.max(0, m.index + dollar - 1), m.index + dollar)) && !/US$/.test(s.slice(Math.max(0, m.index + dollar - 2), m.index + dollar));
      if (v > 0 && !foreign) set("price", { value: v, quote: q(m.index) });
    }
    if ((m = /warrants?\s+to\s+(?:purchase|acquire)\s+(?:up to\s+)?(?:an aggregate of\s+)?([\d,]{3,})\s+(?:shares|ordinary shares)/i.exec(s))) {
      const v = count(m[1]);
      if (v) set("warrants", { value: v, quote: q(m.index) });
    }
    if ((m = /exercise price (?:of|equal to)\s+\$\s?(\d+(?:\.\d+)?)/i.exec(s))) set("strike", { value: Number(m[1]), quote: q(m.index) });
    if ((m = /pre-?funded warrants?/i.exec(s))) set("prefunded", { value: true, quote: q(m.index) });
    if ((m = /convertible (?:promissory )?(?:note|debenture|preferred)|senior secured convertible/i.exec(s))) set("convertible", { value: true, quote: q(m.index) });
    if ((m = /series [a-z0-9-]+ (?:convertible )?preferred stock|preferred shares/i.exec(s))) set("preferred", { value: true, quote: q(m.index) });
    if ((m = /(\d{2}(?:\.\d+)?)\s*%\s+of\s+the\s+(?:lowest|average|lower of|volume[- ]weighted|daily|closing|market)[^.;]{0,60}?(?:VWAP|volume[- ]weighted average price|closing price|trading price|bid price)/i.exec(s))) {
      const v = Number(m[1]);
      if (v > 0 && v < 100) set("discountToMarket", { value: v / 100, quote: q(m.index) });
    }
    if ((m = /full[- ]ratchet|price protection|reset (?:of the )?(?:conversion|exercise) price|(?:conversion|exercise) price (?:shall|will) be (?:reduced|adjusted downward|reset)|alternate conversion price|most favou?red nation/i.exec(s))) set("ratchet", { value: true, quote: q(m.index) });
    if ((m = /equity purchase agreement|standby equity|equity line|commitment amount|common stock purchase agreement[^.]{0,120}(?:up to|aggregate)|purchase notices?|advance notices?/i.exec(s))) set("equityLine", { value: true, quote: q(m.index) });
    if ((m = /registered direct offering/i.exec(s))) set("registeredDirect", { value: true, quote: q(m.index) });
    if ((m = /at[- ]the[- ]market (?:offering|issuance|program)|sales agreement with|equity distribution agreement/i.exec(s))) set("atm", { value: true, quote: q(m.index) });
    if ((m = /inducement (?:letter|offer|agreement)|warrant (?:exercise )?inducement/i.exec(s))) set("inducement", { value: true, quote: q(m.index) });
    if ((m = /([A-Z][\w&.,' ]{2,60}?(?:LLC|Inc\.?|L\.P\.|Ltd\.?|Corp\.?|Securities|Capital|Partners))\s*(?:\([^)]*\)\s*)?(?:acted|is acting|will act|served|agreed to act) as (?:the )?(?:exclusive |sole |lead )?(?:placement agent|underwriter)/.exec(s)) || (m = /(?:engaged|retained)\s+([A-Z][\w&.,' ]{2,60}?(?:LLC|Inc\.?|L\.P\.|Ltd\.?|Corp\.?|Securities|Capital|Partners))[^.]{0,40}?(?:as|to act as) (?:the )?(?:exclusive |sole |lead )?(?:placement agent|underwriter)/.exec(s))) set("placementAgent", { value: m[1].replace(/^(?:The|the)\s+/, "").trim(), quote: q(m.index) });
    if ((m = /lock-?up[^.;]{0,160}?(\d{1,3})\s*(days?|months?|years?)|(?:shall|will|agreed to) not (?:sell|transfer|dispose)[^.;]{0,160}?for a period of\s+(\d{1,3})\s*(days?|months?|years?)/i.exec(s))) set("lockup", { value: `${m[1] ?? m[3]} ${m[2] ?? m[4]}`, quote: q(m.index) });
    if ((m = /right to (?:nominate|designate|appoint)[^.;]{0,100}?(?:director|board)|board observer|(?:nominee|designee)[^.;]{0,60}?(?:appointed|elected) to the (?:Company's )?board/i.exec(s))) set("boardSeat", { value: true, quote: q(m.index) });
    if ((m = COMMERCIAL.exec(s))) set("commercial", { value: m[1] ? m[1].toLowerCase().replace("licence", "license") : "joint venture", quote: q(m.index) });
    if ((m = /\bexclusiv(?:e|ity)\b[^.;]{0,80}?(?:right|licen|distribut|supply|territor)|right of first (?:refusal|offer|negotiation)/i.exec(s))) set("exclusivity", { value: true, quote: q(m.index) });
    if ((m = /\b(standstill|change of control|change in control|right to match|top-?up right|participation right|pre-?emptive right)/i.exec(s))) set("controlTerms", { value: m[1].toLowerCase(), quote: q(m.index) });
    if ((m = /(?:purchaser|investor|buyer|subscriber)s?[^.;]{0,80}?(?:is|are|includes?)\s+(?:an?\s+)?(?:director|officer|affiliate|chief executive|related part|existing (?:stock|share)holder|insider)|(?:director|officer|chief executive officer|chairman|affiliate)s?\s+(?:of the Company\s+)?(?:purchased|participated|subscribed|invested)|related[- ]party transaction/i.exec(s))) set("relatedParty", { value: true, quote: q(m.index) });
    if ((m = /strategic (?:investment|investor|equity investment|partner(?:ship)?|alliance|collaboration)/i.exec(s))) set("strategicWords", { value: true, quote: q(m.index) });
    if ((m = NEW_MARKET.exec(s))) set("newMarket", { value: m[0].replace(/\s+/g, " ").trim().slice(0, 100), quote: q(m.index) });
    if ((m = /(?:a\s+)?(?:premium of|(\d+(?:\.\d+)?)\s*% premium)\s*(?:approximately\s+)?(\d+(?:\.\d+)?)?\s*%?/i.exec(s))) {
      const v = Number(m[1] ?? m[2]);
      if (v > 0 && v < 1000) set("premiumStated", { value: v / 100, quote: q(m.index) });
    }
  }
  return t;
}
