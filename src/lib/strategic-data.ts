// The Strategic materials list: US-listed companies that mine, process, refine, recycle or make battery and magnet
// materials from a critical mineral, and that have federal support. A hand-checked, dated table: every row and every
// dollar figure was confirmed on 2026-12-07 from a primary source read that day, either USAspending.gov's award
// records (api.usaspending.gov, keyless) or the agency's or company's own release. Nothing was taken from memory or
// from news reports; rows that could not be confirmed were left out (see STRATEGIC_DROPPED).
//
// Amounts: USAspending's figure where an award is recorded there (a loan's face value, a grant's or contract's
// obligation), else the release's figure. A loan's conditional commitment and the loan that replaced it are listed
// once each but counted once (countInTotal: false on the superseded one); draws on a loan are never added to it.
// Dates: the date the award was signed as USAspending records it, or the release's date.
//
// The collector never edits this file: it only asks USAspending for awards to these recipients after STRATEGIC_CHECKED
// and shows "new award found since the list was checked" on the row (strategic.server.ts).

import type { MaterialId } from "./strategic-importance.ts";

export const STRATEGIC_CHECKED = "2026-12-07";

export type SupportKind = "equity" | "loan" | "grant" | "contract" | "price floor" | "offtake" | "purchase";
export type ActionStatus = "committed" | "closed" | "disbursed" | "conditional";
export type Stage = "producing" | "building" | "developing" | "permitting" | "exploring";

export type GovAction = {
  agency: string;
  kind: SupportKind;
  /** What the government did, in a few plain words. */
  what: string;
  /** Dollars; null for a price floor, offtake or warrant with no dollar figure. */
  amount: number | null;
  /** YYYY-MM-DD: signed (USAspending) or announced (release). */
  date: string;
  status: ActionStatus;
  /** Paid out so far, when USAspending records it. */
  paid?: number | null;
  sources: Array<{ name: string; url: string }>;
  note?: string;
  /** False for an action that a later one replaced (a conditional loan commitment), so it is not counted twice. */
  countInTotal?: boolean;
};

export type StrategicRow = {
  ticker: string;
  company: string;
  exchange: "NYSE" | "Nasdaq" | "NYSE American" | "OTC";
  materials: MaterialId[];
  project: string;
  place: string;
  /** Null when no source read this run says. */
  stage: Stage | null;
  /** The government's stake, in words; null when none. */
  stake: string | null;
  /** The stake as a % of the company, for sorting; null when none or not stated. */
  stakePct: number | null;
  actions: GovAction[];
  /** USAspending recipient names, for the daily new-award check (uppercase, as USAspending writes them). */
  recipients: string[];
  /** USAspending award ids already on the row: anything else found for these recipients is "new". */
  knownAwards: string[];
  checked: string;
};

const usa = (id: string) => ({ name: "USAspending.gov award record", url: `https://www.usaspending.gov/award/${id}` });
const DOE_LAC = { name: "DOE: Department of Energy Restructures Lithium Americas Deal (2025-09-30)", url: "https://www.energy.gov/articles/department-energy-restructures-lithium-americas-deal-protect-taxpayers-and-onshore" };
const LAC_AMEND = { name: "Lithium Americas: Finalizes DOE Loan Amendments (2025-10-07)", url: "https://www.lithiumamericas.com/news/news-details/2025/Lithium-Americas-Finalizes-DOE-Loan-Amendments-and-Provides-ATM-Update/default.aspx" };
const MP_DOD = { name: "MP Materials: public-private partnership with the Department of Defense (2025-07-10)", url: "https://mpmaterials.com/news/mp-materials-announces-transformational-public-private-partnership-with-the-department-of-defense-to-accelerate-u-s-rare-earth-magnet-independence/" };
const TMQ_LOI = { name: "Trilogy Metals: strategic investment by US federal government (2025-10-06)", url: "https://trilogymetals.com/news-and-media/news/trilogy-metals-announces-strategic-investment-by-us-federal-government/" };
const TMQ_DEF = { name: "Trilogy Metals: definitive agreements with the Department of War (2026-08-28)", url: "https://trilogymetals.com/news-and-media/news/trilogy-metals-announces-execution-of-definitive-agreements-for-strategic-equity-investment-by-the-u-s-department-of-war/" };
const TMQ_CLOSE = { name: "Trilogy Metals: closes US$35.6 million investment (2026-09-11)", url: "https://trilogymetals.com/news-and-media/news/trilogy-metals-closes-us35-6-million-strategic-equity-investment-by-the-u-s-department-of-war/" };
const IONR_YE = { name: "ioneer: year-end 2025 letter (2025-12-19)", url: "https://www.ioneer.com/wp-content/uploads/2025/12/Ioneer_Year_End_2025_Release_FINAL.pdf" };
const EXIM_TX = { name: "EXIM: project and structured finance transactions, FY1993-2026", url: "https://exim.gov/solutions/project-and-structured-finance/transactions" };
const NIST_USAR = { name: "NIST: CHIPS Program finalizes agreement with USA Rare Earth (2026-06-03)", url: "https://www.nist.gov/news-events/news/2026/06/department-commerces-chips-program-finalizes-definitive-agreement-usa-rare" };
const SLI_GRANT = { name: "Standard Lithium: Standard Lithium and Equinor finalize $225 million DOE grant (2025-01-16)", url: "https://www.standardlithium.com/news/standard-lithium-and-equinor-finalize-225-million-grant-from-the-us-department-of-energy-for-the-south-west-arkansas-project" };

const CHECKED = STRATEGIC_CHECKED;

export const STRATEGIC: StrategicRow[] = [
  {
    ticker: "LAC",
    company: "Lithium Americas",
    exchange: "NYSE",
    materials: ["lithium"],
    project: "Thacker Pass lithium mine and processing plant (joint venture with GM)",
    place: "Nevada, US",
    stage: "building",
    stake: "5% of Lithium Americas and 5% of the Thacker Pass venture, as warrants at $0.01",
    stakePct: 5,
    actions: [
      { agency: "DOE Loan Programs Office", kind: "loan", what: "ATVM loan for the processing plant (principal)", amount: 1_970_000_002, date: "2024-03-12", status: "closed", sources: [usa("ASST_NON_DELP0000154_089"), LAC_AMEND], note: "USAspending records the $1.97 billion principal; the company gives $2.23 billion with capitalised interest. A $184 million deferral of debt service was agreed in October 2025." },
      { agency: "DoD (Air Force), Defense Production Act Title III", kind: "grant", what: "Thacker Pass mine acceleration plan", amount: 11_813_395, date: "2024-08-05", status: "committed", sources: [usa("ASST_NON_FA86502425531_097")] },
      { agency: "DOE", kind: "equity", what: "Warrants for 5% of the company and 5% of the venture, in the loan restructuring", amount: null, date: "2025-09-30", status: "closed", sources: [DOE_LAC, LAC_AMEND], note: "Announced by DOE on 2025-09-30; the amendments were finalized on 2025-10-07." },
    ],
    recipients: ["LITHIUM NEVADA CORP.", "LITHIUM AMERICAS CORP."],
    knownAwards: ["ASST_NON_DELP0000154_089", "ASST_NON_FA86502425531_097"],
    checked: CHECKED,
  },
  {
    ticker: "MP",
    company: "MP Materials",
    exchange: "NYSE",
    materials: ["rare-earths"],
    project: "Mountain Pass rare-earth mine and separation; magnet plants",
    place: "Mountain Pass, California, US",
    stage: "producing",
    stake: "Up to 15% as converted (preferred stock and a warrant at $30.03), the largest holder",
    stakePct: 15,
    actions: [
      { agency: "DoD (Air Force), Defense Production Act Title III", kind: "grant", what: "Rare-earth separation and processing", amount: 9_608_459, date: "2020-11-02", status: "committed", sources: [usa("ASST_NON_FA86502125502_097")] },
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Lanthanum storage and rotation", amount: 2_360_972, date: "2023-08-31", status: "committed", sources: [usa("CONT_AWD_SP800023C0010_9700_-NONE-_-NONE-")] },
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Neodymium and praseodymium oxide for the stockpile", amount: 10_986_002.7, date: "2024-07-31", status: "committed", sources: [usa("CONT_AWD_SP800024C0007_9700_-NONE-_-NONE-")] },
      { agency: "DoD", kind: "equity", what: "Convertible preferred stock and a warrant", amount: 400_000_000, date: "2025-07-10", status: "committed", sources: [MP_DOD], note: "The release said the purchase was scheduled to close on 2025-07-11." },
      { agency: "DoD", kind: "loan", what: "Loan to expand heavy rare-earth separation at Mountain Pass", amount: 150_000_000, date: "2025-07-10", status: "committed", sources: [MP_DOD] },
      { agency: "DoD", kind: "price floor", what: "10-year price floor of $110 per kg for NdPr products", amount: null, date: "2025-07-10", status: "committed", sources: [MP_DOD] },
      { agency: "DoD", kind: "offtake", what: "Buys 100% of the new 10X magnet plant's output for 10 years", amount: null, date: "2025-07-10", status: "committed", sources: [MP_DOD] },
    ],
    recipients: ["MP MINE OPERATIONS LLC", "MP MATERIALS CORP."],
    knownAwards: ["ASST_NON_FA86502125502_097", "CONT_AWD_SP800023C0010_9700_-NONE-_-NONE-", "CONT_AWD_SP800024C0007_9700_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "TMQ",
    company: "Trilogy Metals",
    exchange: "NYSE American",
    materials: ["copper", "zinc", "cobalt"],
    project: "Upper Kobuk Mineral Projects (Arctic and Bornite), reached by the planned Ambler Road",
    place: "Alaska, US",
    stage: "permitting",
    stake: "About 10% of Trilogy (non-diluted), with warrants at $0.01",
    stakePct: 10,
    actions: [
      { agency: "Department of War, Office of Strategic Capital", kind: "equity", what: "8,215,570 units at $2.17 (one share and three quarters of a warrant each)", amount: 17_827_787, date: "2025-10-06", status: "closed", sources: [TMQ_LOI, TMQ_DEF, TMQ_CLOSE], note: "Binding letter of intent 2025-10-06, definitive agreements 2026-08-28, closed 2026-09-11. The department paid South32 about the same again for existing Trilogy shares; that money did not go to Trilogy and is not counted." },
    ],
    recipients: ["TRILOGY METALS INC.", "AMBLER METALS LLC"],
    knownAwards: [],
    checked: CHECKED,
  },
  {
    ticker: "IONR",
    company: "ioneer",
    exchange: "Nasdaq",
    materials: ["lithium", "boron"],
    project: "Rhyolite Ridge lithium-boron project",
    place: "Nevada, US",
    stage: "developing",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE Loan Programs Office", kind: "loan", what: "Conditional loan commitment", amount: 700_000_002, date: "2023-01-11", status: "conditional", sources: [usa("ASST_NON_DELP0000140_089")], countInTotal: false, note: "Replaced by the loan closed in January 2025; not counted again." },
      { agency: "DOE Loan Programs Office", kind: "loan", what: "ATVM loan (principal)", amount: 968_000_000, date: "2025-01-17", status: "closed", sources: [usa("ASST_NON_DELP0000199_089"), IONR_YE], note: "The company gives $996 million: $968 million principal and $28 million capitalised interest, with conditions to the first draw." },
    ],
    recipients: ["IONEER RHYOLITE RIDGE LLC"],
    knownAwards: ["ASST_NON_DELP0000140_089", "ASST_NON_DELP0000199_089"],
    checked: CHECKED,
  },
  {
    ticker: "PPTA",
    company: "Perpetua Resources",
    exchange: "Nasdaq",
    materials: ["antimony"],
    project: "Stibnite Gold Project (gold and antimony)",
    place: "Idaho, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "Defense Logistics Agency", kind: "contract", what: "Two SBIR Phase I research contracts", amount: 199_996.79, date: "2022-09-09", status: "committed", sources: [usa("CONT_AWD_SP470122P0055_9700_-NONE-_-NONE-"), usa("CONT_AWD_SP470122P0056_9700_-NONE-_-NONE-")] },
      { agency: "Export-Import Bank of the US", kind: "loan", what: "Project loan for the Stibnite mine (two tranches)", amount: 2_904_068_042, date: "2026-05-21", status: "conditional", sources: [usa("ASST_NON_07768324XXZZ01_083"), usa("ASST_NON_07768324XXZZ03_083"), EXIM_TX], note: "EXIM lists the $2,906 million financing as authorized on 2026-05-21; the money is available once final documents are signed." },
    ],
    recipients: ["PERPETUA RESOURCES IDAHO INC", "PERPETUA RESOURCES CORP."],
    knownAwards: ["CONT_AWD_SP470122P0055_9700_-NONE-_-NONE-", "CONT_AWD_SP470122P0056_9700_-NONE-_-NONE-", "ASST_NON_07768324XXZZ01_083", "ASST_NON_07768324XXZZ03_083"],
    checked: CHECKED,
  },
  {
    ticker: "UAMY",
    company: "United States Antimony",
    exchange: "NYSE",
    materials: ["antimony"],
    project: "Antimony metal ingots for the national stockpile",
    place: "Thompson Falls, Montana, US",
    stage: "producing",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Antimony (MIL-A-159)", amount: 510_528, date: "2019-09-17", status: "committed", sources: [usa("CONT_AWD_SP800019C0014_9700_-NONE-_-NONE-")] },
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Antimony metal ingots for the stockpile, first delivery order", amount: 9_948_099, date: "2025-09-26", status: "committed", sources: [usa("CONT_AWD_SP800025F0009_9700_SP800025D0007_9700")] },
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Antimony metal ingots, delivery order 2", amount: 1_914_053.8, date: "2026-01-14", status: "committed", sources: [usa("CONT_AWD_SP800026F0004_9700_SP800025D0007_9700")] },
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Antimony metal, delivery order 3", amount: 15_453_506.22, date: "2026-06-09", status: "committed", sources: [usa("CONT_AWD_SP800026F0028_9700_SP800025D0007_9700")] },
      { agency: "Defense Logistics Agency", kind: "purchase", what: "Antimony metal, delivery order 4", amount: 29_978_736, date: "2026-06-26", status: "committed", sources: [usa("CONT_AWD_SP800026F0030_9700_SP800025D0007_9700")] },
    ],
    recipients: ["UNITED STATES ANTIMONY CORPORATION"],
    knownAwards: ["CONT_AWD_SP800019C0014_9700_-NONE-_-NONE-", "CONT_AWD_SP800025F0009_9700_SP800025D0007_9700", "CONT_AWD_SP800026F0004_9700_SP800025D0007_9700", "CONT_AWD_SP800026F0028_9700_SP800025D0007_9700", "CONT_AWD_SP800026F0030_9700_SP800025D0007_9700", "CONT_IDV_SP800025D0007_9700"],
    checked: CHECKED,
  },
  {
    ticker: "UUUU",
    company: "Energy Fuels",
    exchange: "NYSE American",
    materials: ["uranium", "rare-earths"],
    project: "Uranium and rare-earth oxides",
    place: "US",
    stage: "producing",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE", kind: "contract", what: "Production of mixed rare-earth oxides", amount: 1_900_000, date: "2020-09-15", status: "committed", paid: 875_000, sources: [usa("CONT_AWD_89243320CFE000051_8900_-NONE-_-NONE-")] },
      { agency: "DOE (NNSA), Uranium Reserve", kind: "purchase", what: "Sold uranium to the national Uranium Reserve", amount: 18_470_000, date: "2022-12-16", status: "disbursed", paid: 18_470_000, sources: [usa("CONT_AWD_89233123CNA000297_8900_-NONE-_-NONE-")] },
    ],
    recipients: ["ENERGY FUELS HOLDINGS CORP.", "ENERGY FUELS RESOURCES (USA) INC."],
    knownAwards: ["CONT_AWD_89243320CFE000051_8900_-NONE-_-NONE-", "CONT_AWD_89233123CNA000297_8900_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "URG",
    company: "Ur-Energy",
    exchange: "NYSE American",
    materials: ["uranium"],
    project: "Lost Creek in-situ uranium mine",
    place: "US",
    stage: "producing",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE (NNSA), Uranium Reserve", kind: "purchase", what: "Sold 100,000 pounds of uranium to the national Uranium Reserve", amount: 6_447_000, date: "2022-12-16", status: "disbursed", paid: 6_447_000, sources: [usa("CONT_AWD_89233123CNA000299_8900_-NONE-_-NONE-")] },
    ],
    recipients: ["LOST CREEK ISR LLC", "UR-ENERGY USA INC."],
    knownAwards: ["CONT_AWD_89233123CNA000299_8900_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "UEC",
    company: "Uranium Energy",
    exchange: "NYSE American",
    materials: ["uranium"],
    project: "Uranium mining",
    place: "US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE (NNSA), Uranium Reserve", kind: "purchase", what: "Sold uranium to the national Uranium Reserve", amount: 17_850_000, date: "2022-12-16", status: "disbursed", paid: 17_850_000, sources: [usa("CONT_AWD_89233123CNA000296_8900_-NONE-_-NONE-")] },
    ],
    recipients: ["URANIUM ENERGY CORP."],
    knownAwards: ["CONT_AWD_89233123CNA000296_8900_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "LEU",
    company: "Centrus Energy",
    exchange: "NYSE",
    materials: ["uranium"],
    project: "American Centrifuge Plant: high-assay low-enriched uranium (HALEU)",
    place: "Piketon, Ohio, US",
    stage: "producing",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE", kind: "grant", what: "American Centrifuge cascade demonstration", amount: 147_951_761, date: "2012-11-30", status: "committed", sources: [usa("ASST_NON_DENE0000530_089")] },
      { agency: "DOE", kind: "contract", what: "Letter contract for the HALEU demonstration", amount: 172_974_295.69, date: "2019-05-31", status: "committed", paid: 107_363_124.41, sources: [usa("CONT_AWD_89303519CNE000005_8900_-NONE-_-NONE-")] },
      { agency: "DOE", kind: "contract", what: "HALEU cascade completion and production", amount: 332_041_412.48, date: "2022-11-30", status: "committed", paid: 302_089_348.4, sources: [usa("CONT_AWD_89243223CNE000030_8900_-NONE-_-NONE-")] },
      { agency: "DOE", kind: "contract", what: "Task order for new commercial HALEU enrichment capacity", amount: 900_000_000, date: "2026-07-01", status: "committed", sources: [usa("CONT_AWD_89243226FNE400212_8900_89243225DNE000022_8900")] },
    ],
    recipients: ["AMERICAN CENTRIFUGE OPERATING, LLC", "CENTRUS ENERGY CORP."],
    knownAwards: ["ASST_NON_DENE0000530_089", "ASST_NON_DESC0003997_089", "CONT_AWD_89303519CNE000005_8900_-NONE-_-NONE-", "CONT_AWD_89243223CNE000030_8900_-NONE-_-NONE-", "CONT_AWD_89243226FNE400212_8900_89243225DNE000022_8900", "CONT_AWD_89243225FNE400178_8900_89243225DNE000026_8900", "CONT_IDV_89243225DNE000022_8900", "CONT_IDV_89243225DNE000016_8900", "CONT_IDV_89243225DNE000026_8900"],
    checked: CHECKED,
  },
  {
    ticker: "ALB",
    company: "Albemarle",
    exchange: "NYSE",
    materials: ["lithium"],
    project: "Kings Mountain lithium materials processing; lithium metal anode plant",
    place: "Kings Mountain, North Carolina, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE (Recovery Act)", kind: "grant", what: "Battery materials manufacturing", amount: 28_425_258, date: "2010-04-14", status: "committed", sources: [usa("ASST_NON_DEEE0003300_089")] },
      { agency: "DOE", kind: "grant", what: "Kings Mountain lithium materials processing", amount: 149_658_312, date: "2023-06-15", status: "committed", paid: 13_996_251.31, sources: [usa("ASST_NON_DEMS0000001_089")] },
      { agency: "DOE", kind: "grant", what: "Lithium metal anode for advanced batteries", amount: 67_075_044, date: "2024-12-30", status: "committed", paid: 356_692.77, sources: [usa("ASST_NON_DEMS0000113_089")] },
    ],
    recipients: ["ALBEMARLE U.S., INC.", "ALBEMARLE CORPORATION"],
    knownAwards: ["ASST_NON_DEEE0003300_089", "ASST_NON_DEMS0000001_089", "ASST_NON_DEMS0000113_089"],
    checked: CHECKED,
  },
  {
    ticker: "ABAT",
    company: "American Battery Technology",
    exchange: "Nasdaq",
    materials: ["lithium"],
    project: "Battery recycling plant and a lithium hydroxide demonstration",
    place: "Reno, Nevada, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE", kind: "grant", what: "Selective leaching field demonstration", amount: 2_272_112, date: "2021-09-24", status: "disbursed", paid: 2_272_111.98, sources: [usa("ASST_NON_DEEE0009430_089")] },
      { agency: "DOE", kind: "grant", what: "Battery-grade lithium hydroxide demonstration", amount: 57_744_831, date: "2023-08-15", status: "committed", paid: 6_364_313.13, sources: [usa("ASST_NON_DEMS0000010_089")] },
      { agency: "DOE", kind: "grant", what: "Advanced separation and processing", amount: 9_999_378, date: "2023-09-11", status: "committed", paid: 2_783_869.85, sources: [usa("ASST_NON_DEEE0010396_089")] },
      { agency: "DOE", kind: "grant", what: "Commercial-scale battery recycling plant", amount: 147_600_000, date: "2024-12-16", status: "committed", paid: 1_667_230.52, sources: [usa("ASST_NON_DEMS0000104_089")] },
    ],
    recipients: ["AMERICAN BATTERY TECHNOLOGY COMPANY"],
    knownAwards: ["ASST_NON_DEEE0009430_089", "ASST_NON_DEMS0000010_089", "ASST_NON_DEEE0010396_089", "ASST_NON_DEMS0000104_089"],
    checked: CHECKED,
  },
  {
    ticker: "USAR",
    company: "USA Rare Earth",
    exchange: "Nasdaq",
    materials: ["rare-earths"],
    project: "Round Top mine and processing; metal, alloy and magnet plants",
    place: "Texas, Oklahoma and South Carolina, US",
    stage: "building",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "Commerce (CHIPS Program)", kind: "grant", what: "Federal incentives, paid in phases against milestones", amount: 277_000_000, date: "2026-06-03", status: "committed", sources: [NIST_USAR], note: "Up to $277 million. The company reports issuing shares and warrants to Commerce; that release could not be read here (its site refused this machine), so no stake is shown." },
      { agency: "Commerce (CHIPS Program)", kind: "loan", what: "Senior secured loans for five plants (mine, processing, metal, magnets, strip casting)", amount: 1_300_000_000, date: "2026-06-03", status: "committed", sources: [NIST_USAR, usa("ASST_NON_USARE1_013"), usa("ASST_NON_USARE2_013"), usa("ASST_NON_USARE3_013"), usa("ASST_NON_USARE4_013"), usa("ASST_NON_USARE5_013")], note: "Up to $1.3 billion; USAspending records five loans dated 2026-06-09 adding to $1.3 billion." },
    ],
    recipients: ["USA RARE EARTH LLC", "USA RARE EARTH, INC."],
    knownAwards: ["ASST_NON_USARE1_013", "ASST_NON_USARE2_013", "ASST_NON_USARE3_013", "ASST_NON_USARE4_013", "ASST_NON_USARE5_013", "CONT_AWD_W912HZ24P0132_9700_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "SLI",
    company: "Standard Lithium",
    exchange: "NYSE American",
    materials: ["lithium"],
    project: "South West Arkansas lithium-from-brine project (55% Standard Lithium, 45% Equinor)",
    place: "Lafayette and Columbia Counties, Arkansas, US",
    stage: "developing",
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE (Manufacturing & Energy Supply Chains)", kind: "grant", what: "Grant for Phase 1 construction, to the joint venture SWA Lithium", amount: 225_000_000, date: "2025-01-15", status: "closed", paid: 16_445_895.51, sources: [usa("ASST_NON_DEMS0000099_089"), SLI_GRANT], note: "Paid to the venture as a reimbursement of building costs; Standard Lithium owns 55% of it." },
    ],
    recipients: ["SWA LITHIUM LLC", "STANDARD LITHIUM LTD."],
    knownAwards: ["ASST_NON_DEMS0000099_089"],
    checked: CHECKED,
  },
  {
    ticker: "NVX",
    company: "NOVONIX",
    exchange: "Nasdaq",
    materials: ["graphite"],
    project: "Synthetic graphite anode material plant",
    place: "Chattanooga, Tennessee, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE", kind: "grant", what: "Synthetic graphite anode material production", amount: 100_000_000, date: "2023-10-31", status: "committed", paid: 42_293_023.46, sources: [usa("ASST_NON_DEMS0000005_089")] },
      { agency: "DOE Loan Programs Office", kind: "loan", what: "ATVM loan (Project Kathari)", amount: 692_049_000, date: "2024-12-16", status: "closed", sources: [usa("ASST_NON_DELP0000182_089")] },
    ],
    recipients: ["NOVONIX ANODE MATERIALS LLC", "NOVONIX ENTERPRISE SOUTH LLC"],
    knownAwards: ["ASST_NON_DEMS0000005_089", "ASST_NON_DELP0000182_089", "ASST_NON_DEEE0009429_089"],
    checked: CHECKED,
  },
  {
    ticker: "GPHOF",
    company: "Graphite One",
    exchange: "OTC",
    materials: ["graphite"],
    project: "A US graphite supply chain, mine to battery anode",
    place: "Alaska, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DoD (Air Force), Defense Production Act Title III", kind: "grant", what: "Accelerated feasibility study for a US graphite anode supply chain", amount: 37_311_145, date: "2023-07-14", status: "committed", paid: 11_400_000, sources: [usa("ASST_NON_FA86502325517_097")] },
      { agency: "Defense Logistics Agency", kind: "contract", what: "Research award (Emergent IV)", amount: 4_727_125, date: "2023-09-08", status: "committed", sources: [usa("CONT_AWD_SP470123C0030_9700_-NONE-_-NONE-")] },
    ],
    recipients: ["GRAPHITE ONE (ALASKA) INC."],
    knownAwards: ["ASST_NON_FA86502325517_097", "CONT_AWD_SP470123C0030_9700_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "TLOFF",
    company: "Talon Metals",
    exchange: "OTC",
    materials: ["nickel"],
    project: "Tamarack nickel project and a battery minerals processing plant",
    place: "Tamarack, Minnesota, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE", kind: "grant", what: "Battery minerals processing plant (Project Double Play)", amount: 114_846_344, date: "2023-11-02", status: "committed", paid: 1_077_177.74, sources: [usa("ASST_NON_DEMS0000003_089")] },
      { agency: "Defense Logistics Agency", kind: "contract", what: "Research award (Emergent IV)", amount: 2_469_177, date: "2024-12-10", status: "committed", sources: [usa("CONT_AWD_SP470125C0014_9700_-NONE-_-NONE-")] },
    ],
    recipients: ["TALON NICKEL (USA) LLC"],
    knownAwards: ["ASST_NON_DEMS0000003_089", "CONT_AWD_SP470125C0014_9700_-NONE-_-NONE-"],
    checked: CHECKED,
  },
  {
    ticker: "SYAAF",
    company: "Syrah Resources",
    exchange: "OTC",
    materials: ["graphite"],
    project: "Vidalia active anode material plant",
    place: "Louisiana, US",
    stage: null,
    stake: null,
    stakePct: null,
    actions: [
      { agency: "DOE Loan Programs Office", kind: "loan", what: "ATVM loan for the Vidalia plant", amount: 109_200_000, date: "2022-04-08", status: "closed", sources: [usa("ASST_NON_DELP0000137_089")] },
    ],
    recipients: ["SYRAH TECHNOLOGIES LLC"],
    knownAwards: ["ASST_NON_DELP0000137_089"],
    checked: CHECKED,
  },
];

/** Candidates checked on 2026-12-07 and left out, with the reason. */
export const STRATEGIC_DROPPED: Array<{ name: string; why: string }> = [
  { name: "NioCorp (NB)", why: "No federal award found on USAspending; its own site refused this machine (403), so no release could be read." },
  { name: "Piedmont Lithium / Elevra (ELVR)", why: "No federal award to Piedmont Lithium found on USAspending." },
  { name: "Ramaco Resources (METC)", why: "Only export credit insurance for coal sales (EXIM) found; no federal award for its Brook Mine rare earths; its site refused this machine (403)." },
  { name: "Ucore Rare Metals (OTC)", why: "No federal award found on USAspending; its site refused this machine (403)." },
  { name: "Jervois", why: "No US listing and no federal award found on USAspending." },
  { name: "Westwin Elements", why: "Not listed (private)." },
  { name: "Nouveau Monde Graphite (NMG)", why: "No US federal award found on USAspending." },
  { name: "Westwater Resources (WWR)", why: "EXIM records $27.7 million of export credit coverage (2026-08-06), but no source read this run says what it is for." },
  { name: "Freeport-McMoRan (FCX)", why: "No federal support for its US copper found; left out rather than shown as size context." },
  { name: "Perpetua's DoD Defense Production Act award (about $59 million)", why: "Not on USAspending under Perpetua's name and the company's site refused this machine (403), so it is not counted." },
  { name: "Albemarle's DoD Kings Mountain award", why: "Not found on USAspending under Albemarle's name; not counted." },
  { name: "Talon Metals' DoD Defense Production Act award", why: "Not found on USAspending under Talon's name; not counted." },
];
