// cause6 (2026-12-30): from the name of a drug or device maker as a public register writes it to a company listed today.
// Plain rules, no guess: the same name once shortened words are written out and legal words are left off, or the same
// telling part of the name when only one listed maker has it. Two listed companies that fit: neither. Pure.
//
// The register's name is the holder's name as the register shows it now. A drug that was sold carries its new owner, so
// nothing may rest on a match alone: the event must also stand beside a paper the company itself filed (drug-news.ts).

/** Shortened words in the FDA's lists, and the words they stand for, brought to one spelling. */
const SAME: Readonly<Record<string, string>> = {
  pharms: "pharma", pharm: "pharma", pharmaceutical: "pharma", pharmaceuticals: "pharma", pharmaceutica: "pharma", pharmas: "pharma",
  theraps: "thera", therap: "thera", therapeutic: "thera", therapeutics: "thera", therapies: "thera", therapeutix: "thera",
  labs: "lab", laboratories: "lab", laboratory: "lab", hlthcare: "health", hlth: "health", healthcare: "health",
  biopharm: "pharma", biopharms: "pharma", biopharma: "pharma", biopharmaceutical: "pharma", biopharmaceuticals: "pharma", biotherapeutics: "biothera", biotherapies: "biothera", biotheraps: "biothera",
  biosciences: "biosci", bioscience: "biosci", sciences: "sci", science: "sci", scis: "sci", lifesciences: "lifesci", lifescience: "lifesci",
  med: "medical", medcl: "medical", meds: "medicines", medicine: "medicines", tech: "techs", technologies: "techs", technology: "techs", intl: "international", diag: "diagnostics", diagnostic: "diagnostics", sys: "systems", system: "systems",
  biologic: "biologics", biotech: "biotechs", biotechnology: "biotechs", biotechnologies: "biotechs", surg: "surgical", ortho: "orthopaedics", orthopedics: "orthopaedics", prods: "products", product: "products", devices: "device",
};
const LEGAL = new Set("inc incorporated corp corporation co company companies ltd limited llc lp plc sa sas ag nv bv ab se spa srl oyj asa gmbh kgaa pbc holdings holding group the and of its".split(" "));
const PLACE = new Set("usa us america americas american north ireland irl uk eu europe global worldwide canada israel australia am operating operations sub subsidiary res dev development".split(" "));
/** Words that say the trade and not the company. */
const TRADE = new Set("pharma thera lab health biothera biosci sci lifesci medical medicines techs diagnostics systems biologics biotechs surgical orthopaedics products device oncology genetics vaccines bio life specialty instruments solutions robotics vascular neuro international".split(" "));

export type Name = { /** Every word but the legal ones and places, run together. */ full: string; /** Without the words of the trade; its words kept apart, so "Alpha Bio Tec" is not Alphatec. */ core: string; trade: ReadonlySet<string> };
export function nameOf(raw: string): Name {
  const cut = String(raw ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").split(/\bd\/?b\/?a\b|\(|, an? (?:indirect|wholly|sub)|, c\/o| c\/o /)[0]
    .replace(/&/g, " and ").replace(/\b([a-z])\.(?=[a-z]\.)/g, "$1").replace(/[^a-z0-9]+/g, " ").trim();
  // "S.A.", "N.V." written with dots
  const words = cut.replace(/\b(s a|a s|n v|b v|a g|p l c|l p|s e)$/g, "").split(" ").filter(Boolean).map((w) => SAME[w] ?? w).filter((w) => !LEGAL.has(w));
  const own = words.filter((w) => !PLACE.has(w)), use = own.length ? own : words, core = use.filter((w) => !TRADE.has(w));
  return { full: use.join(""), core: core.join(" "), trade: new Set(use.filter((w) => TRADE.has(w))) };
}

/** Makers owned by a listed company, or listed companies' own former names, where the name alone cannot tell. From the day the
 * owner had them. Written by hand from general knowledge and read again in the check of 200; kept short on purpose. */
export const OWNED: ReadonlyArray<readonly [name: string, symbol: string, from: string]> = [
  ["Janssen Biotech", "JNJ", "2011-01-01"], ["Janssen Pharmaceuticals", "JNJ", "2011-01-01"], ["Janssen Products", "JNJ", "2011-01-01"], ["Janssen Research & Development", "JNJ", "2011-01-01"],
  ["Merck Sharp & Dohme", "MRK", "2011-01-01"], ["Merck Sharp Dohme", "MRK", "2011-01-01"], ["MSD Merck Co", "MRK", "2011-01-01"], ["MSD Sub Merck", "MRK", "2011-01-01"], ["Celgene", "BMY", "2019-11-20"], ["Allergan", "ABBV", "2020-05-08"], ["Pharmacyclics", "ABBV", "2015-05-26"],
  ["Hospira", "PFE", "2015-09-03"], ["Array BioPharma", "PFE", "2019-07-30"], ["PF Prism CV", "PFE", "2011-01-01"], ["Wyeth Pharmaceuticals", "PFE", "2011-01-01"], ["Seagen", "PFE", "2023-12-14"], ["Immunomedics", "GILD", "2020-10-23"], ["Kite Pharma", "GILD", "2017-10-03"], ["Alexion Pharmaceuticals", "AZN", "2021-07-21"], ["Horizon Therapeutics", "AMGN", "2023-10-06"], ["Genzyme", "SNY", "2011-04-08"],
  // a maker of blood pressure monitors in Taiwan, not AVITA Medical
  ["Avita Corporation", "", "2011-01-01"],
  ["BeiGene", "ONC", "2016-02-03"], ["Lilly", "LLY", "2011-01-01"], ["Bristol", "BMY", "2011-01-01"], ["Bristol-Myers", "BMY", "2011-01-01"], ["Baxter Healthcare", "BAX", "2011-01-01"], ["Novo", "NVO", "2011-01-01"], ["Novo Nordisk", "NVO", "2011-01-01"], ["GlaxoSmithKline", "GSK", "2011-01-01"], ["Sanofi Aventis US", "SNY", "2011-01-01"], ["Teva Branded Pharm", "TEVA", "2011-01-01"], ["Boston Scientific Neuromodulation", "BSX", "2011-01-01"], ["Medtronic Vascular", "MDT", "2011-01-01"], ["Medtronic MiniMed", "MDT", "2011-01-01"], ["Abbott Vascular", "ABT", "2011-01-01"], ["Abbott Diabetes Care", "ABT", "2011-01-01"], ["Edwards Lifesciences", "EW", "2011-01-01"], ["Genentech", "RHHBY", "2011-01-01"],
];

export type Listed = { s: string; n: string; /** A maker of drugs or devices that we hold prices for. */ maker: boolean };
export type Book = { full: Map<string, string | null>; core: Map<string, Array<{ s: string; trade: ReadonlySet<string>; maker: boolean }>>; owned: Map<string, Array<{ s: string; from: string }>>; maker: Set<string> };
export function bookOf(listed: readonly Listed[]): Book {
  const b: Book = { full: new Map(), core: new Map(), owned: new Map(), maker: new Set(listed.filter((x) => x.maker).map((x) => x.s)) };
  for (const x of listed) {
    const n = nameOf(x.n.replace(/ - .*$/, "").replace(/\b(common (stock|shares?)|class [a-c]\b|ordinary shares?|american depositary shares?|new\b).*$/i, ""));
    if (n.full.length >= 3) b.full.set(n.full, b.full.has(n.full) && b.full.get(n.full) !== x.s ? null : x.s);
    if (n.core.length >= 4) b.core.set(n.core, [...(b.core.get(n.core) ?? []).filter((y) => y.s !== x.s), { s: x.s, trade: n.trade, maker: x.maker }]);
  }
  for (const [name, s, from] of OWNED) { const k = nameOf(name).full; b.owned.set(k, [...(b.owned.get(k) ?? []), { s, from }]); }
  return b;
}
export type Fit = { s: string; how: "owned" | "same name" | "telling part" };
/** The listed maker a register's name belongs to on a day; null when none does, or more than one could. */
export function makerOf(b: Book, raw: string, day: string): Fit | null {
  const n = nameOf(raw), held = b.owned.get(n.full);
  if (held) { const x = held.filter((o) => day >= o.from).at(-1); return x && b.maker.has(x.s) ? { s: x.s, how: "owned" } : null; }
  const same = b.full.get(n.full);
  if (same !== undefined) return same !== null && b.maker.has(same) ? { s: same, how: "same name" } : null;
  const near = n.core.length >= 4 ? b.core.get(n.core) ?? [] : [];
  // "Arcutis" is Arcutis Biotherapeutics; "Arcus Medical" is not Arcus Biosciences: the words of the trade may be missing, not different
  const fit = near.filter((x) => [...n.trade].every((w) => x.trade.has(w)) || [...x.trade].every((w) => n.trade.has(w)));
  return near.length === 1 && fit.length === 1 && fit[0].maker ? { s: fit[0].s, how: "telling part" } : null;
}
