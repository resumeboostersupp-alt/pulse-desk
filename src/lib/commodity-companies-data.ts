// Which listed companies are tied to each commodity, by role (2026-12-12; owner: "which companies stand to benefit").
// The source of data/commodity-companies.json (written by scripts/write-commodity-companies.mjs; a test keeps the two
// the same). Hand-made and dated, like strategic-data.ts.
//
// WHAT THE BASIS IS, HONESTLY. Each link's `basis` is one plain line on what the company does, written from its
// well-known principal business. It has NOT been checked against the wording of the company's own 10-K: sec.gov is not
// read from the builders' machine. So every link starts as `filing: null` ("filing not checked yet"), no SIC code is
// typed in by hand, and no revenue share is given unless a filing states one (none is recorded yet). The deployed
// SEC reader is the place to confirm a link (its SIC code, and that the newest 10-K names the commodity in Item 1 or
// its segment note); until it has, the page says "curated, filing not checked". The classification shown beside each
// company is the site's own stored one (the stock list's industry label).
//
// Roles: producer (mines, pumps or grows it: higher prices lift what it sells), services (equipment, inputs and
// services to producers), royalty (royalty and streaming holders), shipper (ships, stores, pipes or processes it; paid
// on volume or margin more than price), substitute (sells what buyers switch to), fund (a fund that holds the
// commodity or its futures directly, or a basket of its producers: flagged), hurt (a heavy buyer: higher prices raise
// its costs). Purity: pure (the commodity is most of the business), mostly (the largest part), diversified (one part
// among several). `foreign`: an ADR or a foreign company's US listing.

export type Role = "producer" | "services" | "royalty" | "shipper" | "substitute" | "fund" | "hurt";
export type Purity = "pure" | "mostly" | "diversified";
export type CompanyLink = {
  ticker: string;
  role: Role;
  purity: Purity;
  basis: string;
  /** ADR or a foreign company's US listing. */
  foreign?: boolean;
  /** For a fund: what it holds. */
  fundOf?: "the commodity or its futures" | "shares of producers";
  /** A name for a ticker that is not in the site's stock list (funds). */
  name?: string;
  /** Revenue share from the commodity as the company's filing states it; null: no filing figure recorded. */
  revenueShare: number | null;
  /** Set by the deployed reader when the newest 10-K is found to name the commodity; null: not checked. */
  filing: { checked: string; form: string; mentions: number } | null;
  /** SIC code from the company's SEC record; null until the deployed reader fills it. */
  sic: string | null;
};
export type CompanyGroup = {
  id: string;
  name: string;
  /** The tightness rows this group reads its level from (futures ids, or a "mineral:<id>" / "FERT" row). */
  rows: string[];
  /** The stored series the measured sensitivity is against: a future, or a fund where no future is read. */
  series: { symbol: string; label: string };
  /** The sector fund a producers' basket is compared with in the registered forward test. */
  benchmark: string;
  note?: string;
  links: CompanyLink[];
};

export const COMPANIES_CHECKED = "2026-12-12";

const l = (ticker: string, role: Role, purity: Purity, basis: string, extra: Partial<CompanyLink> = {}): CompanyLink => ({ ticker, role, purity, basis, revenueShare: null, filing: null, sic: null, ...extra });
const adr = { foreign: true } as const;
const holds = (name: string): Partial<CompanyLink> => ({ fundOf: "the commodity or its futures", name });
const basket = (name: string): Partial<CompanyLink> => ({ fundOf: "shares of producers", name });

const AIRLINES = (why: string): CompanyLink[] => [
  l("DAL", "hurt", "mostly", `airline; ${why}`),
  l("UAL", "hurt", "mostly", `airline; ${why}`),
  l("AAL", "hurt", "mostly", `airline; ${why}`),
  l("LUV", "hurt", "mostly", `airline; ${why}`),
  l("JBLU", "hurt", "mostly", `airline; ${why}`),
  l("ALK", "hurt", "mostly", `airline; ${why}`),
];

export const COMMODITY_COMPANIES: CompanyGroup[] = [
  {
    id: "crude", name: "Crude oil", rows: ["CL", "BZ"], series: { symbol: "CL=F", label: "WTI crude front-month future" }, benchmark: "XLE",
    links: [
      l("XOM", "producer", "diversified", "integrated oil and gas: production, refining and chemicals"),
      l("CVX", "producer", "diversified", "integrated oil and gas: production and refining"),
      l("COP", "producer", "mostly", "oil and gas exploration and production, no refining"),
      l("OXY", "producer", "mostly", "oil and gas production, with a chemicals arm"),
      l("EOG", "producer", "mostly", "US shale oil and gas producer"),
      l("DVN", "producer", "mostly", "US shale oil and gas producer"),
      l("FANG", "producer", "pure", "Permian Basin oil producer"),
      l("PR", "producer", "pure", "Permian Basin oil producer"),
      l("MTDR", "producer", "pure", "Permian Basin oil producer"),
      l("CHRD", "producer", "pure", "Williston Basin oil producer"),
      l("APA", "producer", "mostly", "oil and gas producer, US and abroad"),
      l("OVV", "producer", "mostly", "oil and gas producer, US and Canada"),
      l("MUR", "producer", "mostly", "oil and gas producer, onshore and offshore"),
      l("SHEL", "producer", "diversified", "integrated oil and gas, large LNG business", adr),
      l("BP", "producer", "diversified", "integrated oil and gas", adr),
      l("TTE", "producer", "diversified", "integrated oil, gas and power", adr),
      l("EQNR", "producer", "mostly", "Norwegian oil and gas producer", adr),
      l("PBR", "producer", "mostly", "Brazil's state-controlled oil producer", adr),
      l("SU", "producer", "mostly", "Canadian oil sands producer and refiner", adr),
      l("CNQ", "producer", "mostly", "Canadian oil and gas producer", adr),
      l("CVE", "producer", "mostly", "Canadian oil sands producer and refiner", adr),
      l("TPL", "royalty", "mostly", "Permian land owner paid oil and gas royalties and water fees"),
      l("VNOM", "royalty", "pure", "owner of oil and gas mineral and royalty interests in the Permian"),
      l("SLB", "services", "mostly", "oilfield services and equipment"),
      l("HAL", "services", "mostly", "oilfield services, largest in US pressure pumping"),
      l("BKR", "services", "diversified", "oilfield services and energy equipment"),
      l("NOV", "services", "mostly", "drilling and oilfield equipment maker"),
      l("FTI", "services", "mostly", "subsea and surface oilfield equipment"),
      l("HP", "services", "pure", "land drilling contractor"),
      l("PTEN", "services", "pure", "land drilling and pressure pumping"),
      l("RIG", "services", "pure", "offshore drilling contractor"),
      l("NE", "services", "pure", "offshore drilling contractor"),
      l("LBRT", "services", "pure", "US pressure pumping"),
      l("FRO", "shipper", "pure", "crude oil tanker owner", adr),
      l("DHT", "shipper", "pure", "crude oil tanker owner", adr),
      l("INSW", "shipper", "pure", "crude and product tanker owner"),
      l("TNK", "shipper", "pure", "mid-size crude tanker owner", adr),
      l("EPD", "shipper", "diversified", "pipelines, storage and export docks for oil, gas liquids and gas"),
      l("ENB", "shipper", "diversified", "North America's largest crude pipeline network, plus gas", adr),
      l("USO", "fund", "pure", "holds near-month WTI crude futures", holds("United States Oil Fund")),
      l("BNO", "fund", "pure", "holds near-month Brent crude futures", holds("United States Brent Oil Fund")),
      ...AIRLINES("jet fuel is one of its two largest costs"),
      l("FDX", "hurt", "diversified", "air and ground parcel carrier; fuel is a large cost, partly passed on in surcharges"),
      l("UPS", "hurt", "diversified", "parcel carrier; fuel is a large cost, partly passed on in surcharges"),
      l("CCL", "hurt", "diversified", "cruise line; ship fuel is a large cost"),
      l("RCL", "hurt", "diversified", "cruise line; ship fuel is a large cost"),
    ],
  },
  {
    id: "natgas", name: "Natural gas (US)", rows: ["NG"], series: { symbol: "NG=F", label: "Henry Hub front-month future" }, benchmark: "XLE",
    links: [
      l("EQT", "producer", "pure", "largest US natural gas producer (Appalachia)"),
      l("EXE", "producer", "pure", "US natural gas producer (Haynesville and Appalachia)"),
      l("AR", "producer", "mostly", "Appalachian gas and gas-liquids producer"),
      l("RRC", "producer", "mostly", "Appalachian gas and gas-liquids producer"),
      l("CNX", "producer", "pure", "Appalachian gas producer"),
      l("CRK", "producer", "pure", "Haynesville gas producer"),
      l("GPOR", "producer", "pure", "Appalachian and Oklahoma gas producer"),
      l("LNG", "shipper", "pure", "largest US exporter of liquefied natural gas; paid mostly fixed fees"),
      l("NEXT", "shipper", "pure", "LNG export developer"),
      l("GLNG", "shipper", "pure", "floating LNG production owner", adr),
      l("FLNG", "shipper", "pure", "LNG carrier owner", adr),
      l("KMI", "shipper", "mostly", "gas pipelines and storage; paid mostly on volume"),
      l("WMB", "shipper", "pure", "gas pipelines (Transco); paid mostly on volume"),
      l("DTM", "shipper", "pure", "gas pipelines and storage"),
      l("AM", "shipper", "pure", "gas gathering and processing in Appalachia"),
      l("UNG", "fund", "pure", "holds near-month Henry Hub futures", holds("United States Natural Gas Fund")),
      l("CF", "hurt", "mostly", "nitrogen fertiliser maker; natural gas is its main feedstock"),
      l("LXU", "hurt", "mostly", "nitrogen chemicals maker; natural gas is its main feedstock"),
      l("VST", "hurt", "diversified", "power producer with a large gas-fired fleet; gas is fuel, power prices often follow it"),
    ],
  },
  {
    id: "products", name: "Gasoline and diesel", rows: ["RB", "HO"], series: { symbol: "HO=F", label: "heating oil (diesel) front-month future" }, benchmark: "XLE",
    note: "Refiners earn the margin between crude and fuel, not the fuel price itself: a fuel shortage with cheap crude helps them, dear crude hurts.",
    links: [
      l("MPC", "producer", "pure", "largest US refiner"),
      l("VLO", "producer", "pure", "US refiner, with renewable diesel"),
      l("PSX", "producer", "mostly", "refiner with pipelines and chemicals"),
      l("DINO", "producer", "pure", "US refiner"),
      l("PBF", "producer", "pure", "US refiner"),
      l("DK", "producer", "pure", "US refiner"),
      l("PARR", "producer", "pure", "US refiner (Hawaii, Rockies, Northwest)"),
      l("CVI", "producer", "mostly", "US refiner, with a nitrogen fertiliser arm"),
      l("STNG", "shipper", "pure", "refined-product tanker owner", adr),
      l("HAFN", "shipper", "pure", "refined-product tanker owner", adr),
      l("UGA", "fund", "pure", "holds near-month gasoline futures", holds("United States Gasoline Fund")),
      ...AIRLINES("jet fuel is a distillate priced off diesel"),
      l("UNP", "hurt", "diversified", "railroad; diesel is a large cost, partly passed on in surcharges"),
      l("CSX", "hurt", "diversified", "railroad; diesel is a large cost, partly passed on in surcharges"),
    ],
  },
  {
    id: "gold", name: "Gold", rows: ["GC"], series: { symbol: "GC=F", label: "gold front-month future" }, benchmark: "XME",
    links: [
      l("NEM", "producer", "mostly", "largest gold miner, with copper by-product"),
      l("B", "producer", "mostly", "gold and copper miner (Barrick)"),
      l("AEM", "producer", "pure", "gold miner, mostly Canada"),
      l("KGC", "producer", "pure", "gold miner"),
      l("AU", "producer", "pure", "gold miner, Africa, Australia and the Americas", adr),
      l("GFI", "producer", "pure", "South African-based gold miner", adr),
      l("HMY", "producer", "pure", "South African gold miner", adr),
      l("BTG", "producer", "pure", "gold miner", adr),
      l("EGO", "producer", "pure", "gold miner", adr),
      l("SSRM", "producer", "mostly", "gold and silver miner"),
      l("FNV", "royalty", "mostly", "gold-focused royalty and streaming company"),
      l("WPM", "royalty", "mostly", "gold and silver streaming company"),
      l("RGLD", "royalty", "mostly", "gold royalty and streaming company"),
      l("OR", "royalty", "mostly", "gold royalty company"),
      l("TFPM", "royalty", "mostly", "gold and silver streaming and royalty company"),
      l("GLD", "fund", "pure", "holds gold bars", holds("SPDR Gold Shares")),
      l("GDX", "fund", "pure", "holds shares of gold miners", basket("VanEck Gold Miners ETF")),
    ],
  },
  {
    id: "silver", name: "Silver", rows: ["SI"], series: { symbol: "SI=F", label: "silver front-month future" }, benchmark: "XME",
    links: [
      l("PAAS", "producer", "mostly", "silver and gold miner in the Americas"),
      l("AG", "producer", "mostly", "silver and gold miner in Mexico", adr),
      l("HL", "producer", "mostly", "largest US silver miner, with gold, lead and zinc"),
      l("CDE", "producer", "mostly", "silver and gold miner"),
      l("WPM", "royalty", "diversified", "streaming company; silver is its second metal after gold"),
      l("SLV", "fund", "pure", "holds silver bars", holds("iShares Silver Trust")),
    ],
  },
  {
    id: "copper", name: "Copper", rows: ["HG", "mineral:copper"], series: { symbol: "HG=F", label: "copper front-month future" }, benchmark: "XME",
    links: [
      l("FCX", "producer", "mostly", "copper miner (US, Indonesia, South America), with gold and molybdenum"),
      l("SCCO", "producer", "pure", "copper miner in Mexico and Peru"),
      l("HBM", "producer", "mostly", "copper miner in Peru, Canada and the US", adr),
      l("ERO", "producer", "pure", "copper miner in Brazil", adr),
      l("TECK", "producer", "mostly", "copper and zinc miner", adr),
      l("BHP", "producer", "diversified", "iron ore, copper and coal miner", adr),
      l("RIO", "producer", "diversified", "iron ore, aluminium and copper miner", adr),
      l("IE", "producer", "pure", "copper developer (no production yet)"),
      l("CPER", "fund", "pure", "holds copper futures", holds("United States Copper Index Fund")),
      l("COPX", "fund", "pure", "holds shares of copper miners", basket("Global X Copper Miners ETF")),
      l("MLI", "hurt", "mostly", "copper tube and fittings maker; copper is its main input, largely passed on"),
    ],
  },
  {
    id: "pgm", name: "Platinum and palladium", rows: ["PL", "PA"], series: { symbol: "PL=F", label: "platinum front-month future" }, benchmark: "XME",
    links: [
      l("SBSW", "producer", "mostly", "platinum-group metals and gold miner (South Africa, Montana)", adr),
      l("PLG", "producer", "pure", "palladium and platinum developer (no production yet)", adr),
      l("PPLT", "fund", "pure", "holds platinum bars", holds("abrdn Physical Platinum Shares")),
      l("PALL", "fund", "pure", "holds palladium bars", holds("abrdn Physical Palladium Shares")),
      l("GM", "hurt", "diversified", "carmaker; platinum-group metals go into exhaust catalysts"),
      l("F", "hurt", "diversified", "carmaker; platinum-group metals go into exhaust catalysts"),
    ],
  },
  {
    id: "aluminium", name: "Aluminium", rows: ["ALI"], series: { symbol: "ALI=F", label: "COMEX aluminium front-month future" }, benchmark: "XME",
    links: [
      l("AA", "producer", "pure", "bauxite, alumina and aluminium producer"),
      l("CENX", "producer", "pure", "US and Iceland aluminium smelter"),
      l("RIO", "producer", "diversified", "iron ore, aluminium and copper miner", adr),
      l("KALU", "hurt", "mostly", "aluminium rolled-products maker; buys metal, largely passed on"),
      l("BALL", "hurt", "mostly", "drinks-can maker; aluminium is its main input, largely passed on"),
      l("CCK", "hurt", "mostly", "can maker; aluminium and steel are its main inputs, largely passed on"),
    ],
  },
  {
    id: "steel", name: "Steel", rows: ["HRC"], series: { symbol: "HRC=F", label: "US hot-rolled coil front-month future" }, benchmark: "XME",
    links: [
      l("NUE", "producer", "pure", "largest US steelmaker (scrap-fed mini-mills)"),
      l("STLD", "producer", "pure", "US steelmaker (mini-mills), with an aluminium mill"),
      l("CLF", "producer", "pure", "US flat-rolled steelmaker and iron ore miner"),
      l("CMC", "producer", "pure", "US rebar and long-steel maker"),
      l("MT", "producer", "pure", "world steelmaker with its own iron ore", adr),
      l("TX", "producer", "pure", "Latin American flat-steel maker", adr),
      l("PKX", "producer", "mostly", "Korean steelmaker, with battery materials", adr),
      l("GGB", "producer", "pure", "Brazilian long-steel maker", adr),
      l("HCC", "services", "pure", "steelmaking (metallurgical) coal miner"),
      l("AMR", "services", "pure", "steelmaking (metallurgical) coal miner"),
      l("METC", "services", "mostly", "steelmaking coal miner, with a rare-earth project"),
      l("SXC", "services", "pure", "coke maker for blast furnaces"),
      l("GM", "hurt", "diversified", "carmaker; steel is a main input"),
      l("F", "hurt", "diversified", "carmaker; steel is a main input"),
      l("WHR", "hurt", "diversified", "appliance maker; steel is a main input"),
      l("CAT", "hurt", "diversified", "machinery maker; steel is a main input"),
      l("DE", "hurt", "diversified", "farm machinery maker; steel is a main input"),
    ],
  },
  {
    id: "corn", name: "Corn", rows: ["ZC"], series: { symbol: "ZC=F", label: "corn front-month future" }, benchmark: "MOO",
    note: "Farms that grow corn are not listed. The companies that gain when corn is dear sell to farmers; the ones hurt buy grain.",
    links: [
      l("CTVA", "services", "mostly", "seed and crop-protection maker; farm income drives its sales"),
      l("DE", "services", "mostly", "farm machinery maker; farm income drives its sales"),
      l("AGCO", "services", "pure", "farm machinery maker"),
      l("NTR", "services", "mostly", "fertiliser producer and farm retailer", adr),
      l("MOS", "services", "pure", "phosphate and potash producer"),
      l("CF", "services", "pure", "nitrogen fertiliser producer; corn is the largest user of nitrogen"),
      l("ADM", "shipper", "diversified", "grain handler and processor; paid on volume and margins"),
      l("BG", "shipper", "diversified", "grain handler and oilseed processor; paid on volume and margins"),
      l("CORN", "fund", "pure", "holds corn futures", holds("Teucrium Corn Fund")),
      l("TSN", "hurt", "diversified", "meat producer; corn is the main chicken and hog feed"),
      l("PPC", "hurt", "mostly", "chicken producer; corn and soybean meal are its main costs"),
      l("CALM", "hurt", "mostly", "egg producer; corn and soybean meal are its main costs"),
      l("HRL", "hurt", "diversified", "meat and food maker; feed grain raises hog and turkey costs"),
      l("GPRE", "hurt", "pure", "ethanol maker; corn is its feedstock"),
      l("REX", "hurt", "pure", "ethanol maker; corn is its feedstock"),
      l("INGR", "hurt", "mostly", "corn refiner (sweeteners and starches); corn is its feedstock, partly passed on"),
    ],
  },
  {
    id: "soybeans", name: "Soybeans, meal and oil", rows: ["ZS", "ZM", "ZL"], series: { symbol: "ZS=F", label: "soybean front-month future" }, benchmark: "MOO",
    links: [
      l("BG", "shipper", "mostly", "largest oilseed crusher; earns the crush margin, not the bean price"),
      l("ADM", "shipper", "diversified", "oilseed crusher and grain handler; earns the crush margin"),
      l("CTVA", "services", "mostly", "seed and crop-protection maker"),
      l("DE", "services", "mostly", "farm machinery maker"),
      l("SOYB", "fund", "pure", "holds soybean futures", holds("Teucrium Soybean Fund")),
      l("DAR", "substitute", "mostly", "renders fats and used cooking oil into renewable-diesel feedstock, which competes with soybean oil"),
      l("PPC", "hurt", "mostly", "chicken producer; soybean meal is a main feed"),
      l("TSN", "hurt", "diversified", "meat producer; soybean meal is a main feed"),
      l("CALM", "hurt", "mostly", "egg producer; soybean meal is a main feed"),
    ],
  },
  {
    id: "wheat", name: "Wheat", rows: ["ZW", "KE"], series: { symbol: "ZW=F", label: "Chicago wheat front-month future" }, benchmark: "MOO",
    links: [
      l("NTR", "services", "mostly", "fertiliser producer and farm retailer", adr),
      l("MOS", "services", "pure", "phosphate and potash producer"),
      l("DE", "services", "mostly", "farm machinery maker"),
      l("ADM", "shipper", "diversified", "grain handler and miller"),
      l("BG", "shipper", "diversified", "grain handler and miller"),
      l("WEAT", "fund", "pure", "holds wheat futures", holds("Teucrium Wheat Fund")),
      l("GIS", "hurt", "diversified", "cereal and flour maker; wheat is a main ingredient"),
      l("CPB", "hurt", "diversified", "soup, cracker and snack maker; wheat is a main ingredient"),
      l("CAG", "hurt", "diversified", "packaged-food maker; grains are a main ingredient"),
      l("KHC", "hurt", "diversified", "packaged-food maker; grains are one input among many"),
      l("POST", "hurt", "mostly", "cereal maker; grains are a main ingredient"),
      l("JJSF", "hurt", "mostly", "pretzel and snack maker; flour is a main ingredient"),
      l("DPZ", "hurt", "diversified", "pizza chain; flour and cheese are main food costs"),
    ],
  },
  {
    id: "coffee", name: "Coffee", rows: ["KC"], series: { symbol: "KC=F", label: "arabica front-month future" }, benchmark: "MOO",
    note: "No coffee grower is listed in the US, so there is no producer to show. The listed companies are buyers.",
    links: [
      l("SBUX", "hurt", "mostly", "coffee chain; buys arabica beans, hedged a year or more ahead"),
      l("KDP", "hurt", "mostly", "coffee pods and soft drinks; green coffee is a main input"),
      l("SJM", "hurt", "diversified", "food maker; Folgers coffee is its largest business"),
    ],
  },
  {
    id: "cocoa-sugar", name: "Cocoa and sugar", rows: ["CC", "SB"], series: { symbol: "CC=F", label: "cocoa front-month future" }, benchmark: "MOO",
    note: "No cocoa grower or world-market sugar producer is listed in the US. The listed companies are buyers.",
    links: [
      l("CANE", "fund", "pure", "holds sugar futures", holds("Teucrium Sugar Fund")),
      l("HSY", "hurt", "mostly", "chocolate maker; cocoa and sugar are its main ingredients"),
      l("MDLZ", "hurt", "diversified", "chocolate and biscuit maker; cocoa is a main ingredient"),
      l("TR", "hurt", "mostly", "confectioner; sugar and cocoa are its main ingredients"),
      l("KO", "hurt", "diversified", "soft drinks; sweeteners are one input among many"),
      l("PEP", "hurt", "diversified", "soft drinks and snacks; sweeteners are one input among many"),
    ],
  },
  {
    id: "cotton", name: "Cotton", rows: ["CT"], series: { symbol: "CT=F", label: "cotton front-month future" }, benchmark: "MOO",
    note: "No cotton grower is listed. The listed companies are clothing makers that buy cotton fabric.",
    links: [
      l("GIL", "hurt", "mostly", "T-shirt and basics maker that spins its own cotton yarn", adr),
      l("LEVI", "hurt", "mostly", "denim maker; cotton is its main fibre"),
      l("PVH", "hurt", "diversified", "clothing brands; cotton is a main fibre, a small part of the shelf price"),
      l("RL", "hurt", "diversified", "clothing brands; cotton is a main fibre, a small part of the shelf price"),
    ],
  },
  {
    id: "cattle-hogs", name: "Cattle and hogs", rows: ["LE", "GF", "HE"], series: { symbol: "LE=F", label: "live cattle front-month future" }, benchmark: "MOO",
    note: "Ranches and most hog farms are not listed. Packers buy animals, so dear cattle squeeze them unless meat prices follow.",
    links: [
      l("SFD", "producer", "mostly", "largest US hog producer and pork packer; raises about half its own hogs"),
      l("PPC", "substitute", "mostly", "chicken producer; buyers switch to chicken when beef and pork are dear"),
      l("TSN", "hurt", "diversified", "largest US beef packer; buys cattle"),
      l("JBS", "hurt", "diversified", "world's largest meat packer; buys cattle and hogs", adr),
      l("HRL", "hurt", "diversified", "pork and turkey products; buys hogs and pork"),
      l("MCD", "hurt", "diversified", "burger chain; beef is its largest food cost"),
      l("WEN", "hurt", "diversified", "burger chain; beef is its largest food cost"),
      l("TXRH", "hurt", "mostly", "steakhouse chain; beef is its largest food cost"),
      l("CMG", "hurt", "diversified", "restaurant chain; beef and chicken are large food costs"),
    ],
  },
  {
    id: "lumber", name: "Lumber", rows: ["LBR"], series: { symbol: "LBR=F", label: "lumber front-month future" }, benchmark: "WOOD",
    links: [
      l("WFG", "producer", "pure", "largest North American lumber and panel maker", adr),
      l("WY", "producer", "mostly", "timberland owner and lumber maker"),
      l("LPX", "producer", "mostly", "siding and oriented-strand-board maker"),
      l("RYN", "producer", "mostly", "timberland owner; sells logs"),
      l("BCC", "producer", "diversified", "plywood and engineered-wood maker and distributor"),
      l("WOOD", "fund", "pure", "holds shares of timber and forestry companies", basket("iShares Global Timber & Forestry ETF")),
      l("TREX", "substitute", "pure", "composite decking maker; competes with wood decking"),
      l("UFPI", "hurt", "mostly", "buys lumber to make treated wood, trusses and pallets; largely passed on"),
      l("BLDR", "hurt", "mostly", "building-materials distributor; lumber prices move its sales and margins both ways"),
      l("DHI", "hurt", "diversified", "homebuilder; framing lumber is a main material"),
      l("LEN", "hurt", "diversified", "homebuilder; framing lumber is a main material"),
      l("PHM", "hurt", "diversified", "homebuilder; framing lumber is a main material"),
      l("TOL", "hurt", "diversified", "homebuilder; framing lumber is a main material"),
      l("KBH", "hurt", "diversified", "homebuilder; framing lumber is a main material"),
    ],
  },
  {
    id: "fertiliser", name: "Fertiliser", rows: ["FERT"], series: { symbol: "MOS", label: "Mosaic's shares (no fertiliser future is read)" }, benchmark: "MOO",
    note: "No fertiliser future is read, so there is no price series to measure against; sensitivity here is against Mosaic's shares and says little. Farms, the buyers, are not listed.",
    links: [
      l("CF", "producer", "pure", "nitrogen fertiliser producer"),
      l("NTR", "producer", "mostly", "potash, nitrogen and phosphate producer and farm retailer", adr),
      l("MOS", "producer", "pure", "phosphate and potash producer"),
      l("IPI", "producer", "pure", "US potash producer"),
      l("ICL", "producer", "mostly", "potash, phosphate and specialty minerals producer", adr),
      l("LXU", "producer", "mostly", "nitrogen chemicals producer"),
      l("CVI", "producer", "diversified", "refiner with a nitrogen fertiliser arm"),
    ],
  },
  {
    id: "uranium", name: "Uranium", rows: ["mineral:uranium"], series: { symbol: "URNM", label: "a uranium miners' fund (no uranium price is free to read)" }, benchmark: "XME",
    note: "No uranium price is free to read (spot and term prices are licensed), so sensitivity is measured against a fund of uranium miners: it shows which shares move with the sector, not with the metal.",
    links: [
      l("CCJ", "producer", "mostly", "one of the two largest uranium miners, with fuel services and a stake in Westinghouse", adr),
      l("UEC", "producer", "pure", "US uranium miner"),
      l("URG", "producer", "pure", "US uranium miner (Wyoming)"),
      l("UUUU", "producer", "mostly", "US uranium miner and rare-earth processor"),
      l("NXE", "producer", "pure", "uranium developer in Canada (no production yet)", adr),
      l("DNN", "producer", "pure", "uranium developer in Canada", adr),
      l("LEU", "services", "pure", "uranium enrichment supplier"),
      l("BWXT", "services", "diversified", "nuclear components and fuel maker"),
      l("URNM", "fund", "pure", "holds shares of uranium miners and physical uranium trusts", basket("Sprott Uranium Miners ETF")),
      l("URA", "fund", "pure", "holds shares of uranium miners and nuclear suppliers", basket("Global X Uranium ETF")),
      l("CEG", "hurt", "diversified", "largest US nuclear plant owner; fuel is a small share of its costs, bought years ahead"),
      l("VST", "hurt", "diversified", "power producer with nuclear plants; fuel is a small share of its costs"),
    ],
  },
  {
    id: "lithium", name: "Lithium", rows: ["mineral:lithium"], series: { symbol: "LIT", label: "a lithium and battery fund (no lithium price is free to read)" }, benchmark: "XME",
    note: "No lithium price is free to read, so sensitivity is measured against a fund of lithium and battery companies.",
    links: [
      l("ALB", "producer", "mostly", "largest US-listed lithium producer, with bromine"),
      l("SQM", "producer", "mostly", "Chilean lithium, iodine and potash producer", adr),
      l("SGML", "producer", "pure", "lithium miner in Brazil", adr),
      l("LAC", "producer", "pure", "lithium developer in Nevada (no production yet)"),
      l("LIT", "fund", "pure", "holds shares of lithium miners and battery makers", basket("Global X Lithium & Battery Tech ETF")),
      l("TSLA", "hurt", "diversified", "electric-car maker; lithium is a main battery material"),
      l("GM", "hurt", "diversified", "carmaker; lithium is a main battery material for its electric cars"),
      l("ENS", "hurt", "diversified", "industrial battery maker"),
    ],
  },
  {
    id: "rare-earths", name: "Rare earths", rows: ["mineral:rare-earths"], series: { symbol: "REMX", label: "a rare-earth and strategic metals fund (no rare-earth price is free to read)" }, benchmark: "XME",
    note: "No rare-earth price is free to read, so sensitivity is measured against a fund of rare-earth and strategic-metal miners.",
    links: [
      l("MP", "producer", "pure", "owner of the only operating US rare-earth mine (Mountain Pass)"),
      l("UUUU", "producer", "diversified", "uranium miner that also separates rare earths"),
      l("USAR", "producer", "pure", "rare-earth magnet and mine developer (no production yet)"),
      l("CRML", "producer", "pure", "rare-earth developer in Greenland (no production yet)"),
      l("NB", "producer", "pure", "niobium, scandium and rare-earth developer in Nebraska (no production yet)"),
      l("REMX", "fund", "pure", "holds shares of rare-earth and strategic-metal miners", basket("VanEck Rare Earth and Strategic Metals ETF")),
      l("GM", "hurt", "diversified", "carmaker; rare-earth magnets go into motors"),
      l("F", "hurt", "diversified", "carmaker; rare-earth magnets go into motors"),
      l("TSLA", "hurt", "diversified", "electric-car maker; rare-earth magnets go into motors"),
    ],
  },
  {
    id: "antimony-graphite", name: "Antimony and graphite", rows: ["mineral:antimony", "mineral:graphite"], series: { symbol: "REMX", label: "a rare-earth and strategic metals fund (no antimony or graphite price is free to read)" }, benchmark: "XME",
    note: "No antimony or graphite price is free to read.",
    links: [
      l("UAMY", "producer", "pure", "US antimony smelter"),
      l("PPTA", "producer", "mostly", "gold and antimony developer in Idaho (no production yet)"),
      l("NMG", "producer", "pure", "graphite developer in Quebec (no production yet)", adr),
    ],
  },
  {
    id: "rare-gases", name: "Helium and neon", rows: [], series: { symbol: "LIN", label: "Linde's shares (no helium or neon price exists in public)" }, benchmark: "XLB",
    note: "No public price exists for helium, neon or the other rare gases, and no tightness score is made for them. The map is kept for when a shortage is in the news.",
    links: [
      l("LIN", "producer", "diversified", "industrial gases, including helium and rare gases"),
      l("APD", "producer", "diversified", "industrial gases, one of the largest helium suppliers"),
      l("INTC", "hurt", "diversified", "chipmaker; neon is used in lithography lasers, helium in cooling"),
      l("TSM", "hurt", "diversified", "chipmaker; neon is used in lithography lasers, helium in cooling", adr),
      l("MU", "hurt", "diversified", "memory-chip maker; neon and helium are process gases"),
      l("GFS", "hurt", "diversified", "chipmaker; neon and helium are process gases"),
      l("TXN", "hurt", "diversified", "chipmaker; neon and helium are process gases"),
      l("ASML", "hurt", "diversified", "lithography machine maker; its lasers use neon", adr),
    ],
  },
];

/** Funds used only as the comparison in the registered producers test (never shown as a holding). */
export const BENCHMARK_FUNDS: Record<string, string> = { XLE: "Energy Select Sector SPDR Fund", XME: "SPDR S&P Metals & Mining ETF", MOO: "VanEck Agribusiness ETF", WOOD: "iShares Global Timber & Forestry ETF", XLB: "Materials Select Sector SPDR Fund" };
