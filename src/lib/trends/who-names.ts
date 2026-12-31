// earn10: does a stored sentence of one company's paper name another listed company, and does it stand beside a word for a tie
// (customer, supplier, partner, rival)? It only COUNTS what is held, to know when a real finder can be written and judged
// (research/earn/round10.md). UNTESTED: no page uses it, and "beside a word" is not yet "is a customer of". Pure: no request, no store.

/** What stands behind a company's own name in a list of stocks and is not part of it. */
const SHARES = /\b(?:Common|Ordinary|Class [A-Z]\b|American Depositary|Depositary|Sponsored|ADR|ADS|Subordinate|Series [A-Z]\b|New York Registry|Units?\b|Shares?\b|Warrants?\b|Registered|each representing).*$/;
const ENDING = "(?:Incorporated|Inc|Corporation|Corp|Company|Co|Companies|Limited|Ltd|LLC|L\\.?P|plc|PLC|S\\.?A|SE|N\\.?V|AG|Group|Holdings?|Trust|Bancorp|S\\.p\\.A|A/S|ASA|AB|Oyj)";
const LAST = new RegExp(`(?:[\\s,]+${ENDING}\\.?|\\s+(?:and|&))$`), NEXT = new RegExp(`^,?\\s+(?:and |& )?${ENDING}(?![A-Za-z])`);
/** "Target Corporation" -> "Target": the name as others write it. */
export function shortName(name: string): string {
  let n = name.replace(/\([^)]*\)/g, " ").replace(SHARES, "").replace(/,/g, " ").replace(/\s+/g, " ").trim().replace(/^The /, "");
  for (let was = ""; was !== n; ) { was = n; n = n.replace(LAST, "").replace(/[\s.&-]+$/, ""); }
  return n;
}
/** Names that are also ordinary words, places or short letters: counted apart unless "Inc.", "Corporation" and the like follows. */
const ORDINARY = new Set("Accelerant Bancorp Acuity Affirm Agora Alamo Alight Allot Alphabet Amplitude Arm Assurant Ball Bandwidth Banner Block Booking Braze Brunswick Buckle Bullish Bumble Cabot Cactus Cadre Calumet Capital Capri Carlisle Carnival Celsius City Coherent Community Compass Cooper Copa Crane Crown Customers Dana Dave Deluxe Dole Dover Dow Eagle Eastern Elastic Employers Enact Enhanced Ensign Equitable Escalade Eve Exponent First Flex Fortis Fossil Fox Freedom Frontier Gap Glacier Grab Graham Griffon Happen Harmonic Harrow Hayward Hello Hilltop Hippo Home Honest Hope Horizon Hub Immersion Intel Inter Interface Landmark Lear Lemonade Lindsay Lineage Lionheart Lucid Marsh Match Maximus Mechanics Merchants Meridian Mosaic Nasdaq Navigator Neutron News Noah Northern Nova Opera Opportunity Orion Ouster Outdoor Pattern Pennant Penumbra People Perimeter Pioneer Plexus Polaris Pool Popular Porch Post Progressive Quantum Radian Redwood Reformation Reliance Repay Republic Revolve Rocket Root Sea Seaboard Seer Shell Sierra Silvia Snap Southern Spire Star Strategy Stride Strive Super Swarmer Tapestry Target Team Tenable Tidewater Timberland Toast Toro Torrid Unity Universal Upstart Versa Vertex Viking Vince Visa Washington Waters Winchester Wise Woodward".split(" ").concat(["Financial Institutions", "Principal Financial", "Investment Management", "First Capital", "Global Industrial"]));
const LETTERS = new Set(["AT&T", "GSK", "HSBC", "KKR", "TPG", "UBS"]);
const doubtful = (n: string) => ORDINARY.has(n) || (n.length <= 4 && n === n.toUpperCase() && !LETTERS.has(n));
/** Other ways the most named companies are written. */
const ALSO: Readonly<Record<string, readonly string[]>> = {
  AMZN: ["Amazon"], AMD: ["AMD"], BMY: ["Bristol Myers Squibb"], CVS: ["CVS"], GM: ["GM"], GOOGL: ["Google"], HPE: ["Hewlett Packard Enterprise"], IBM: ["IBM"], JPM: ["JPMorgan", "J.P. Morgan", "JPMorgan Chase"],
  LLY: ["Lilly"], META: ["Facebook", "Meta"], NVDA: ["Nvidia"], TSM: ["TSMC"], UPS: ["UPS"], XOM: ["ExxonMobil", "Exxon Mobil"], F: ["Ford"], TM: ["Toyota"], HMC: ["Honda"], HD: ["The Home Depot"], TMUS: ["T-Mobile"],
};
const SURE_LETTERS = new Set(["AMD", "CVS", "IBM", "TSMC", "UPS"]);

type Known = { symbol: string; name: string; sure: boolean };
export type NameList = { byWord: ReadonlyMap<string, readonly Known[]>; own: ReadonlyMap<string, string> };
const WORD = /[A-Z0-9][A-Za-z0-9&'’.-]*/g, firstWord = (s: string) => (s.match(/^\S+/)?.[0] ?? "").replace(/[.,]+$/, "");
/** The list to look names up in. The first ticker given for a name keeps it, so two share classes are one company. */
export function nameList(companies: Iterable<readonly [symbol: string, name: string]>): NameList {
  const byWord = new Map<string, Known[]>(), own = new Map<string, string>(), had = new Set<string>();
  const add = (symbol: string, name: string, sure: boolean) => { if (had.has(name)) return; had.add(name); const w = firstWord(name), l = byWord.get(w); if (l) l.push({ symbol, name, sure }); else byWord.set(w, [{ symbol, name, sure }]); };
  for (const [symbol, full] of companies) {
    const n = shortName(full); if (n.length < 3 || n === "U.S") continue;
    own.set(symbol, n); add(symbol, n, !doubtful(n));
    for (const a of ALSO[symbol] ?? []) add(symbol, a, !doubtful(a) || SURE_LETTERS.has(a));
  }
  for (const l of byWord.values()) l.sort((a, b) => b.name.length - a.name.length);
  return { byWord, own };
}
export type Named = { symbol: string; name: string; at: number; /** false: the name is an ordinary word too and nothing beside it says it is a company */ sure: boolean };
/** The other companies a sentence names, each once. `self`: the ticker of the company whose paper it is; companies that share its first word (a parent, a sister) are left out. */
export function namedIn(sentence: string, list: NameList, self: string): Named[] {
  const mine = firstWord(list.own.get(self) ?? "").toLowerCase(), out = new Map<string, Named>(); let past = 0;
  for (const m of sentence.matchAll(WORD)) {
    if (m.index < past || (m.index > 0 && /[\w/&-]/.test(sentence[m.index - 1] ?? ""))) continue;
    const word = m[0].replace(/['’]s$/, "").replace(/[.'’-]+$/, "");
    const hit = (list.byWord.get(word) ?? []).find((k) => sentence.startsWith(k.name, m.index) && !/^(?:[A-Za-z0-9]|[-/&][A-Za-z0-9])/.test(sentence.slice(m.index + k.name.length, m.index + k.name.length + 2)));
    if (!hit) continue;
    past = m.index + hit.name.length;
    if (hit.symbol === self || (mine && firstWord(hit.name).toLowerCase() === mine)) continue;
    // "Cornerstone Community Bancorp" and "the \"Target Company\"" are no listed company: an ordinary word must begin its name, outside quotes
    const sure = hit.sure || (NEXT.test(sentence.slice(past, past + 24)) && !/(?:["“]|\b(?!The |And |By |For |From |In |To |With )[A-Z][\w'’-]* )$/.test(sentence.slice(0, m.index))), old = out.get(hit.symbol);
    if (!old) out.set(hit.symbol, { symbol: hit.symbol, name: hit.name, at: m.index, sure }); else if (sure) old.sure = true;
  }
  return [...out.values()];
}

export const TIES = ["customer", "supplier", "partner", "rival"] as const;
export type Tie = (typeof TIES)[number];
const SAYS: Readonly<Record<Tie, RegExp>> = {
  customer: /\bcustomers?\b|\b(?:sales|sold|shipments|shipped) to\b|\d%\s+of\s+(?:\w+\s+){0,4}(?:revenues?|sales)\b/i,
  supplier: /\bsuppliers?\b|\bsuppl(?:y|ied|ies) (?:agreement|contract|by|from)\b|\bvendors?\b|\b(?:purchased?|sourced?|manufactured) (?:from|by|for us by)\b/i,
  partner: /\bcollaborat\w+|\bjoint ventures?\b|\blicen[sc](?:e|ed|es|ing) (?:and \w+ )?(?:agreement|to|from)\b|\bpartner(?:ed|ing|ship|ships)? with\b|\b(?:strategic|commercial|development|distribution|channel|technology) partner(?:s|ship)?\b/i,
  rival: /\bcompet(?:e|es|ed|ing|itors?|ition)\b/i,
};
/** Said of banks as lenders, of mergers and of courts: a tie too, but none of the four. */
const OTHER: Readonly<Record<"lender" | "deal" | "court", RegExp>> = {
  lender: /\b(?:credit (?:agreement|facility)|administrative agent|lenders?|term loan|revolv\w+|sales agents?|underwriters?|notes due|letter of credit)\b/i,
  deal: /\b(?:merger|acquir(?:ed|es|ing)|acquisition|asset purchase|divest\w*|spin-?off)\b/i,
  court: /\b(?:court|plaintiffs?|defendants?|lawsuit|complaint|litigation|patent infringement)\b/i,
};
export const OTHERS = ["lender", "deal", "court"] as const;
export const tiesIn = (s: string): Tie[] => TIES.filter((t) => SAYS[t].test(s));
export const othersIn = (s: string) => OTHERS.filter((t) => OTHER[t].test(s));

/** What a later round needs before a finder can be judged: a lot of 300 sentences, at most two a company, and 24 of each kind, so that
 *  12 can stand in the half kept apart. The words miss more ties than they get wrong (round10.md, section 3), so 24 by words should
 *  hold at least 24 real ones. */
export const NEEDED = Object.freeze({ sentences: 300, aCompany: 2, aKind: 24 });
export type Count = {
  sentences: number; naming: number; namingCompanies: number; onlyOrdinary: number; tied: number; tiedCompanies: number;
  /** naming sentences, but for those only of lenders, mergers or courts; a company's repeats left out, at most two a company: the lot that could be drawn */ lot: number;
  /** the same for the tied ones alone */ usable: number;
  /** the same, at most two a company of each kind */ usableBy: Record<Tie, number>;
  pairs: number; ties: Record<Tie, number>; other: Record<(typeof OTHERS)[number] | "none", number>;
};
export function counter(list: NameList) {
  const c: Count = { sentences: 0, naming: 0, namingCompanies: 0, onlyOrdinary: 0, tied: 0, tiedCompanies: 0, lot: 0, usable: 0, usableBy: { customer: 0, supplier: 0, partner: 0, rival: 0 }, pairs: 0, ties: { customer: 0, supplier: 0, partner: 0, rival: 0 }, other: { lender: 0, deal: 0, court: 0, none: 0 } };
  const naming = new Set<string>(), pairs = new Set<string>(), perCompany = new Map<string, Map<string, readonly Tie[]>>(), forLot = new Map<string, Set<string>>();
  return {
    add(self: string, sentence: string): { named: Named[]; ties: Tie[] } | null {
      c.sentences++;
      const all = namedIn(sentence, list, self), named = all.filter((n) => n.sure);
      if (!named.length) { if (all.length) c.onlyOrdinary++; return null; }
      c.naming++; naming.add(self);
      const ties = tiesIn(sentence), other = ties.length ? [] : othersIn(sentence), who = named.map((n) => n.symbol).sort().join(",");
      if (!other.length) { const l = forLot.get(self), key = `${who}|${ties.join()}`; if (l) l.add(key); else forLot.set(self, new Set([key])); }
      if (ties.length) {
        c.tied++;
        for (const t of ties) c.ties[t]++;
        for (const n of named) pairs.add(`${self}>${n.symbol}`);
        // the same sentence comes back each quarter with other figures: one for each set of companies and kinds
        const key = `${who}|${ties.join()}`, had = perCompany.get(self);
        if (had) had.set(key, ties); else perCompany.set(self, new Map([[key, ties]]));
      } else if (other.length) for (const k of other) c.other[k]++; else c.other.none++;
      return { named, ties };
    },
    done(): Count {
      let usable = 0, lot = 0; for (const s of forLot.values()) lot += Math.min(NEEDED.aCompany, s.size);
      const usableBy: Record<Tie, number> = { customer: 0, supplier: 0, partner: 0, rival: 0 };
      for (const s of perCompany.values()) { usable += Math.min(NEEDED.aCompany, s.size); for (const t of TIES) usableBy[t] += Math.min(NEEDED.aCompany, [...s.values()].filter((v) => v.includes(t)).length); }
      return { ...c, lot, usable, usableBy, namingCompanies: naming.size, tiedCompanies: perCompany.size, pairs: pairs.size };
    },
  };
}
export const enough = (c: Count): boolean => c.lot >= NEEDED.sentences && TIES.every((t) => c.usableBy[t] >= NEEDED.aKind);
