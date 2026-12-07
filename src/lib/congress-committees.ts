// Committee seats and the site's own committee-to-sector map for the politicians' trades section. Pure data and
// lookups; no request is made here.
//
// SEATS come from the public-domain (CC0) unitedstates/congress-legislators project: committees-current.json (names
// and subcommittees), committee-membership-current.json (who sits where, with titles such as "Chair" and "Ranking
// Member") and legislators-current.json (Bioguide ids, names, terms, party, leadership roles). The project keeps only
// the CURRENT membership; a seat at a past date is the membership the site stored on or before that date (the
// collector keeps a dated copy whenever the file changes), or the earliest stored copy within the same Congress, and
// for an earlier Congress the copy the project's own history held at that Congress's midpoint (history test only).
//
// THE MAP below is this site's own reading of each committee's jurisdiction, written as data with a reason per row.
// It is NOT an official list: House Rule X sets jurisdiction in words, not in stock sectors. A stock's sector and
// industry come from the site's stock list (src/lib/cheap-universe-data.ts: Nasdaq's sector and industry fields),
// plus a few named tickers where Nasdaq's industry hides what a company does (defense primes filed under
// "Industrial Machinery", cyber-security firms under "Prepackaged Software"). "Committee overlap" = the traded
// stock carries a tag that a committee the member sat on at the trade date covers. Broad committees (taxes, all
// spending, oversight of everything) are shown as seats but never raise the overlap flag: every company is
// tax-sensitive, so the flag would mark every trade.

export type Tag =
  | "defense"
  | "aerospace"
  | "cyber"
  | "health"
  | "telecom"
  | "energy"
  | "utilities"
  | "autos"
  | "banks"
  | "brokers"
  | "insurance"
  | "fintech"
  | "real estate"
  | "agriculture"
  | "food"
  | "fertilizer"
  | "airlines"
  | "rail"
  | "trucking"
  | "shipping"
  | "construction"
  | "space"
  | "research"
  | "semiconductors"
  | "mining"
  | "oil and gas"
  | "timber"
  | "digital assets";

/** Named tickers whose Nasdaq industry hides the business (the site's own list; a comment per group). */
const NAMED: Record<string, Tag[]> = {
  // Defense primes and government-services contractors Nasdaq files under machinery, shipping or IT services.
  NOC: ["defense"], GD: ["defense"], LHX: ["defense"], HII: ["defense"], LDOS: ["defense"], SAIC: ["defense"], BAH: ["defense"], CACI: ["defense"], KTOS: ["defense"], PLTR: ["defense"], AVAV: ["defense"], TXT: ["defense"],
  // Cyber-security firms Nasdaq files under software or computer equipment.
  CRWD: ["cyber"], PANW: ["cyber"], FTNT: ["cyber"], ZS: ["cyber"], OKTA: ["cyber"], S: ["cyber"], CYBR: ["cyber"], CHKP: ["cyber"], QLYS: ["cyber"], TENB: ["cyber"], RPD: ["cyber"], VRNS: ["cyber"], NET: ["cyber"], GEN: ["cyber"],
  // Payments and fintech filed outside Finance.
  PYPL: ["fintech"], XYZ: ["fintech"], V: ["fintech"], MA: ["fintech"], FI: ["fintech"], FIS: ["fintech"], GPN: ["fintech"], AFRM: ["fintech"], SOFI: ["fintech", "banks"],
  // Airlines Nasdaq files as "Air Freight/Delivery Services" together with couriers.
  DAL: ["airlines"], UAL: ["airlines"], AAL: ["airlines"], LUV: ["airlines"], ALK: ["airlines"], JBLU: ["airlines"], ULCC: ["airlines"], SKYW: ["airlines"], ALGT: ["airlines"],
  // Wireless and wireline carriers filed as "Telecommunications Equipment".
  T: ["telecom"], VZ: ["telecom"], TMUS: ["telecom"],
  // Space companies.
  RKLB: ["space", "defense"], ASTS: ["space", "telecom"], LUNR: ["space"], PL: ["space"], IRDM: ["space", "telecom"], SATS: ["space", "telecom"],
};

/** Industry (Nasdaq's words, exact) -> tags. Sector-wide rules follow in tagsFor. */
const INDUSTRY: Record<string, Tag[]> = {
  "Military/Government/Technical": ["defense"],
  "Ordnance And Accessories": ["defense"],
  Aerospace: ["aerospace", "defense"],
  "Auto Manufacturing": ["autos"],
  "Motor Vehicles": ["autos"],
  "Auto Parts:O.E.M.": ["autos"],
  "Farming/Seeds/Milling": ["agriculture", "food"],
  "Agricultural Chemicals": ["fertilizer", "agriculture"],
  "Meat/Poultry/Fish": ["food", "agriculture"],
  "Packaged Foods": ["food"],
  "Specialty Foods": ["food"],
  "Construction/Ag Equipment/Trucks": ["agriculture"],
  "Forest Products": ["timber"],
  Paper: ["timber"],
  Railroads: ["rail"],
  "Trucking Freight/Courier Services": ["trucking"],
  "Integrated Freight & Logistics": ["trucking"],
  "Air Freight/Delivery Services": ["trucking"],
  "Marine Transportation": ["shipping"],
  "Engineering & Construction": ["construction"],
  "Water Sewer Pipeline Comm & Power Line Construction": ["construction"],
  "Building Materials": ["construction"],
  "Biotechnology: Commercial Physical & Biological Resarch": ["research"],
  "Biotechnology: Laboratory Analytical Instruments": ["research"],
  Semiconductors: ["semiconductors"],
  "Metal Mining": ["mining"],
  "Precious Metals": ["mining"],
  "Other Metals and Minerals": ["mining"],
  "Coal Mining": ["mining"],
  "Mining & Quarrying of Nonmetallic Minerals (No Fuels)": ["mining"],
  "Steel/Iron Ore": ["mining"],
  "Oil & Gas Production": ["oil and gas"],
  "Integrated oil Companies": ["oil and gas"],
  "Oilfield Services/Equipment": ["oil and gas"],
  "Oil Refining/Marketing": ["oil and gas"],
  "Oil/Gas Transmission": ["oil and gas"],
  "Oil and Gas Field Machinery": ["oil and gas"],
  "Cable & Other Pay Television Services": ["telecom"],
  "Major Banks": ["banks"],
  Banks: ["banks"],
  "Commercial Banks": ["banks"],
  "Savings Institutions": ["banks"],
  "Investment Bankers/Brokers/Service": ["brokers"],
  "Investment Managers": ["brokers"],
  "Finance/Investors Services": ["brokers"],
  "Finance: Consumer Services": ["fintech"],
  "Finance Companies": ["fintech"],
  "Diversified Financial Services": ["fintech"],
  "Life Insurance": ["insurance"],
  "Property-Casualty Insurers": ["insurance"],
  "Specialty Insurers": ["insurance"],
  "Accident &Health Insurance": ["insurance", "health"],
  "Real Estate Investment Trusts": ["real estate"],
  Homebuilding: ["real estate"],
};

/** A stock's tags from its ticker, Nasdaq sector and industry (the site's stock list). */
export function tagsFor(ticker: string | null, sector: string | null, industry: string | null): Tag[] {
  const out = new Set<Tag>();
  for (const t of NAMED[(ticker ?? "").toUpperCase()] ?? []) out.add(t);
  for (const t of INDUSTRY[(industry ?? "").trim()] ?? []) out.add(t);
  const sec = (sector ?? "").trim();
  if (sec === "Health Care") out.add("health");
  if (sec === "Telecommunications") out.add("telecom");
  if (sec === "Energy") out.add("energy");
  if (sec === "Utilities") out.add("utilities");
  if (sec === "Energy" && !out.has("oil and gas") && /oil|gas/i.test(industry ?? "")) out.add("oil and gas");
  if (sec === "Finance" && ![...out].some((t) => ["banks", "brokers", "insurance", "fintech", "real estate"].includes(t))) out.add("fintech");
  if (sec === "Real Estate") out.add("real estate");
  return [...out];
}

export type JurisdictionRow = {
  /** Thomas id: a full committee ("HSAS") or one subcommittee ("HSAP02"). */
  code: string;
  name: string;
  tags: Tag[];
  /** Shown as a seat, never raises the overlap flag. */
  broad?: true;
  why: string;
};

/** The site's own map (not an official one). One row per committee or subcommittee, with the reason. */
export const JURISDICTION: JurisdictionRow[] = [
  // Armed Services: the Pentagon's budget authority and weapons programs.
  { code: "HSAS", name: "Armed Services", tags: ["defense", "aerospace", "cyber", "shipping"], why: "Defense programs, weapons buying, military shipbuilding and cyber command." },
  // Energy and Commerce: the broadest product jurisdiction in the House (health, telecom, energy, autos).
  { code: "HSIF", name: "Energy and Commerce", tags: ["health", "telecom", "energy", "utilities", "autos"], why: "Drugs and devices (FDA), Medicaid, telecom (FCC), energy policy and the grid (FERC), motor-vehicle safety." },
  // Financial Services: banking, securities, insurance, housing finance, digital assets.
  { code: "HSBA", name: "Financial Services", tags: ["banks", "brokers", "insurance", "fintech", "real estate", "digital assets"], why: "Banks, securities markets (SEC), insurance, housing finance and digital assets." },
  // Agriculture: farm programs, commodities futures (CFTC), digital-asset commodities, forestry.
  { code: "HSAG", name: "Agriculture", tags: ["agriculture", "food", "fertilizer", "timber", "digital assets"], why: "Farm programs, food and nutrition, the futures regulator (CFTC, including digital-asset commodities) and forestry." },
  // Transportation and Infrastructure: aviation (FAA), rail, trucking, shipping, highways and water projects.
  { code: "HSPW", name: "Transportation and Infrastructure", tags: ["airlines", "aerospace", "rail", "trucking", "shipping", "construction"], why: "Aviation (FAA), railroads, trucking, maritime, highways, transit and water infrastructure." },
  // Science, Space, and Technology: NASA, federal research, CHIPS research programs.
  { code: "HSSY", name: "Science, Space, and Technology", tags: ["space", "aerospace", "research", "semiconductors"], why: "NASA, federal research agencies (NSF, NIST, DOE science) and research programs such as CHIPS." },
  // Homeland Security: cyber defense (CISA), border and transport security.
  { code: "HSHM", name: "Homeland Security", tags: ["cyber", "defense"], why: "Cyber-security (CISA), border and transport security contracting." },
  // Intelligence: the intelligence agencies' programs and budgets.
  { code: "HLIG", name: "Intelligence", tags: ["defense", "cyber", "space"], why: "Intelligence agencies' programs: defense contractors, cyber and satellite reconnaissance." },
  // Natural Resources: public lands, mining law, offshore oil and gas leasing, forests.
  { code: "HSII", name: "Natural Resources", tags: ["mining", "oil and gas", "timber"], why: "Mining on public lands, onshore and offshore oil and gas leasing, federal forests." },
  // Veterans' Affairs: the VA health system's purchases.
  { code: "HSVR", name: "Veterans' Affairs", tags: [], why: "The VA buys health care, but its jurisdiction does not single out listed sectors; shown as a seat only." },
  // Appropriations' Defense subcommittee: the Pentagon's money.
  { code: "HSAP02", name: "Appropriations: Defense", tags: ["defense", "aerospace"], why: "Writes the Pentagon's spending bill." },
  // Appropriations' Labor-HHS subcommittee: health agencies' money.
  { code: "HSAP07", name: "Appropriations: Labor, Health and Human Services", tags: ["health"], why: "Writes the health agencies' spending bill (NIH, CDC, CMS administration)." },
  // Appropriations' Energy and Water subcommittee.
  { code: "HSAP10", name: "Appropriations: Energy and Water", tags: ["energy", "utilities"], why: "Writes the Energy Department's and the Army Corps' spending bill." },
  // Appropriations' Agriculture-FDA subcommittee.
  { code: "HSAP01", name: "Appropriations: Agriculture and FDA", tags: ["agriculture", "food", "health"], why: "Writes the Agriculture Department's and the FDA's spending bill." },
  // Appropriations' Transportation-HUD subcommittee.
  { code: "HSAP20", name: "Appropriations: Transportation and Housing", tags: ["airlines", "rail", "construction", "real estate"], why: "Writes the transportation and housing spending bill." },
  // Ways and Means' Health subcommittee: Medicare.
  { code: "HSWM02", name: "Ways and Means: Health", tags: ["health"], why: "Medicare (with Energy and Commerce)." },
  // Broad: shown as seats, never an overlap.
  { code: "HSWM", name: "Ways and Means", tags: [], broad: true, why: "Taxes and trade reach every company; too broad to flag." },
  { code: "HSAP", name: "Appropriations", tags: [], broad: true, why: "Funds every agency; only its subcommittees above are mapped." },
  { code: "HSBU", name: "Budget", tags: [], broad: true, why: "Sets totals, not programs." },
  { code: "HSGO", name: "Oversight and Government Reform", tags: [], broad: true, why: "Investigates anything; no sector of its own." },
  { code: "JSEC", name: "Joint Economic", tags: [], broad: true, why: "Studies the economy; writes no bills." },
  { code: "JSTX", name: "Joint Taxation", tags: [], broad: true, why: "Tax scoring for every company." },
];

const BY_CODE = new Map(JURISDICTION.map((r) => [r.code, r]));
export const jurisdictionOf = (code: string) => BY_CODE.get(code) ?? null;

// ------------------------------------------------------------------ seats

export type Seat = {
  /** Thomas id of the full committee ("HSAS") or of a subcommittee ("HSAS25"). */
  code: string;
  /** Full committee's thomas id. */
  committee: string;
  name: string;
  /** "Chair", "Ranking Member", "Vice Chair", "Ex Officio"... or null for a member. */
  title: string | null;
};

type CommitteeJson = Array<{ type?: string; name?: string; thomas_id?: string; subcommittees?: Array<{ name?: string; thomas_id?: string }> }>;
type MembershipJson = Record<string, Array<{ bioguide?: string; title?: string; name?: string }>>;

const shortName = (n: string) => n.replace(/^(House|Joint|Senate)\s+(Permanent\s+)?(Select\s+)?(Committee|Subcommittee)\s+on\s+(the\s+)?/i, "").replace(/^House\s+/i, "").trim();

/** bioguide -> House (and joint) seats, from the project's committees and membership files. */
export function seatsFrom(committees: CommitteeJson, membership: MembershipJson): Map<string, Seat[]> {
  const names = new Map<string, { name: string; committee: string }>();
  for (const c of committees ?? []) {
    if (!c.thomas_id || !/^(H|J)/.test(c.thomas_id)) continue;
    const full = shortName(c.name ?? c.thomas_id);
    names.set(c.thomas_id, { name: full, committee: c.thomas_id });
    for (const s of c.subcommittees ?? []) if (s.thomas_id) names.set(`${c.thomas_id}${s.thomas_id}`, { name: `${full}: ${s.name ?? s.thomas_id}`, committee: c.thomas_id });
  }
  const out = new Map<string, Seat[]>();
  for (const [code, members] of Object.entries(membership ?? {})) {
    if (!/^(H|J)/.test(code)) continue;
    const committee = code.slice(0, 4);
    const known = names.get(code);
    for (const m of members ?? []) {
      if (!m.bioguide) continue;
      const list = out.get(m.bioguide) ?? [];
      list.push({ code, committee, name: known?.name ?? code, title: m.title?.trim() || null });
      out.set(m.bioguide, list);
    }
  }
  return out;
}

/** Whether a seat is a leadership seat: chair or ranking member of a full committee. */
export const isLeadSeat = (s: Seat) => s.code === s.committee && /^(chair|chairman|chairwoman|ranking member)$/i.test(s.title ?? "");

/** The mapped rows a seat falls under: its own code, else its full committee. */
function rowsFor(seat: Seat): JurisdictionRow[] {
  const own = BY_CODE.get(seat.code);
  const full = BY_CODE.get(seat.committee);
  return [own, seat.code !== seat.committee ? full : null].filter((r): r is JurisdictionRow => !!r);
}

/** The seats (codes) whose mapped jurisdiction covers any of the stock's tags; broad rows never count. */
export function overlapSeats(seats: Seat[], tags: Tag[], assetType: string | null = null): string[] {
  const want = new Set<Tag>(tags);
  if (assetType === "crypto") want.add("digital assets");
  if (!want.size) return [];
  const out: string[] = [];
  for (const s of seats) {
    if (rowsFor(s).some((r) => !r.broad && r.tags.some((t) => want.has(t)))) out.push(s.code);
  }
  return out;
}

// ------------------------------------------------------------------ the member

export type Legislator = {
  bioguide: string;
  last: string;
  first: string;
  nickname: string | null;
  full: string;
  party: string | null;
  terms: Array<{ type: string; start: string; end: string; state: string; district: number | null; party: string | null }>;
  /** House leadership titles with dates (Speaker, leaders, whips, conference chairs). */
  leadership: Array<{ title: string; start: string; end: string | null }>;
};

type LegislatorJson = Array<{
  id?: { bioguide?: string };
  name?: { first?: string; last?: string; nickname?: string; official_full?: string };
  terms?: Array<{ type?: string; start?: string; end?: string; state?: string; district?: number; party?: string }>;
  leadership_roles?: Array<{ title?: string; chamber?: string; start?: string; end?: string }>;
}>;

export function legislatorsFrom(json: LegislatorJson): Legislator[] {
  const out: Legislator[] = [];
  for (const l of json ?? []) {
    const id = l.id?.bioguide;
    if (!id || !l.name?.last) continue;
    const terms = (l.terms ?? []).filter((t) => t.start && t.end && t.state).map((t) => ({ type: t.type ?? "", start: t.start!, end: t.end!, state: t.state!, district: typeof t.district === "number" ? t.district : null, party: t.party ?? null }));
    out.push({
      bioguide: id,
      last: l.name.last,
      first: l.name.first ?? "",
      nickname: l.name.nickname ?? null,
      full: l.name.official_full ?? `${l.name.first ?? ""} ${l.name.last}`.trim(),
      party: terms[terms.length - 1]?.party ?? null,
      terms,
      leadership: (l.leadership_roles ?? []).filter((r) => r.chamber === "house" && r.title && r.start).map((r) => ({ title: r.title!, start: r.start!, end: r.end ?? null })),
    });
  }
  return out;
}

/** Lower case, accents and punctuation gone: "Sánchez" -> "sanchez", "McCaul" -> "mccaul". */
export const plainName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** "GA12" -> { state: "GA", district: 12 }; "AK00" / "AKAL" -> district 0. */
export function stateDistrict(sd: string): { state: string; district: number } | null {
  const m = /^([A-Z]{2})(\d{1,2}|AL)$/.exec((sd ?? "").trim().toUpperCase());
  if (!m) return null;
  return { state: m[1], district: m[2] === "AL" ? 0 : Number(m[2]) };
}

const lastNames = (l: Legislator) => {
  const s = new Set([plainName(l.last)]);
  // Compound surnames: "Wasserman Schultz" also matches "Schultz"; hyphenated "Ocasio-Cortez" matches either part.
  for (const part of l.last.split(/[\s-]+/)) if (part.length > 2) s.add(plainName(part));
  return s;
};

/**
 * The filer's Bioguide id: a House term covering the date in the same state and district AND the same last name;
 * else a House term in the same state covering the date with the same last name and first name or nickname
 * (redistricting). Anything else is unmatched (null), never guessed.
 */
export function matchFiler(filer: { last: string; first: string; stateDst: string }, legislators: Legislator[], date: string): Legislator | null {
  const sd = stateDistrict(filer.stateDst);
  if (!sd) return null;
  const last = plainName(filer.last);
  const lastParts = filer.last.split(/[\s-]+/).map(plainName).filter((x) => x.length > 2);
  const firsts = filer.first.split(/[\s.]+/).map(plainName).filter((x) => x.length > 1);
  const inOffice = (l: Legislator, districtToo: boolean) => l.terms.some((t) => t.type === "rep" && t.state === sd.state && (!districtToo || (t.district ?? 0) === sd.district) && t.start <= date && date < t.end);
  const sameLast = (l: Legislator) => {
    const names = lastNames(l);
    return names.has(last) || lastParts.some((p) => names.has(p));
  };
  const a = legislators.filter((l) => inOffice(l, true) && sameLast(l));
  if (a.length === 1) return a[0];
  const b = legislators.filter((l) => inOffice(l, false) && sameLast(l) && firsts.some((f) => plainName(l.first).startsWith(f) || f.startsWith(plainName(l.first)) || (l.nickname && plainName(l.nickname) === f)));
  return b.length === 1 ? b[0] : null;
}

export const partyLetter = (p: string | null) => (p == null ? "–" : /^dem/i.test(p) ? "D" : /^rep/i.test(p) ? "R" : /^ind/i.test(p) ? "I" : p.slice(0, 1).toUpperCase());

/** The party on a date (from the term covering it), else the latest. */
export function partyOn(l: Legislator, date: string): string | null {
  const t = l.terms.find((x) => x.start <= date && date < x.end);
  return t?.party ?? l.party;
}

/** A House leadership title held on the date, if any. */
export function leadershipOn(l: Legislator, date: string): string | null {
  return l.leadership.find((r) => r.start <= date && (r.end == null || date < r.end))?.title ?? null;
}

/** The Congress number a date falls in (each starts on January 3 of an odd year). */
export function congressOf(date: string): number {
  const y = Number(date.slice(0, 4));
  const startYear = y % 2 === 1 ? (date.slice(5) >= "01-03" ? y : y - 2) : y - 1;
  return (startYear - 1789) / 2 + 1;
}
