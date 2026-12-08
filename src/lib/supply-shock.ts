// Supply-shock watch for the Commodities tab (owner 2026-12-07 late: "show media sentiment of any potential supply
// shocks in the commodities tab"). Pure: the word rules, the commodity and region matchers, the daily counts and their
// baseline, the forward record's row writing and grading. No imports at load time except types, so the page, the
// collector and the tests share it.
//
// What it is: a count of headlines that use fixed, reviewed words for a supply disruption (strike, outage, fire,
// force majeure, export ban, sanctions, output cut, drought, frost, flood, storm, a shipping chokepoint, a mine
// accident, a disease outbreak) or for relief (resumes, restarts, ban lifted, bumper crop, reserves released), and
// that name a commodity. Headline counts, not a forecast. Whether a surge of them is followed by a move in the
// commodity's front future is the registered forward test 2026-12-07-commodity-shock-headlines-forward; until it is
// judged, nothing here says which way a price will go.
//
// The rules are frozen with that entry: SHOCK_RULES, RELIEF_RULES, NOT_SHOCK, COMMODITY_MATCHERS and SURGE as committed
// on 2026-12-07. A change to any of them is a new register entry.

// ------------------------------------------------------------------ commodities and the words that name them

/** A row on the watch: one future on the tab, or a group with no future here (fertilizer). */
export type ShockTarget = { id: string; name: string; group: ShockGroup; yahoo: string | null };
export type ShockGroup = "Crude and products" | "Natural gas and LNG" | "Metals" | "Grains and oilseeds" | "Softs" | "Livestock and dairy" | "Lumber" | "Fertilizer";
export const SHOCK_GROUPS: ShockGroup[] = ["Crude and products", "Natural gas and LNG", "Grains and oilseeds", "Softs", "Metals", "Livestock and dairy", "Fertilizer", "Lumber"];

export const SHOCK_TARGETS: ShockTarget[] = [
  { id: "CL", name: "WTI crude oil", group: "Crude and products", yahoo: "CL=F" },
  { id: "BZ", name: "Brent crude oil", group: "Crude and products", yahoo: "BZ=F" },
  { id: "RB", name: "RBOB gasoline", group: "Crude and products", yahoo: "RB=F" },
  { id: "HO", name: "Heating oil (ULSD)", group: "Crude and products", yahoo: "HO=F" },
  { id: "NG", name: "Natural gas (Henry Hub)", group: "Natural gas and LNG", yahoo: "NG=F" },
  { id: "GC", name: "Gold", group: "Metals", yahoo: "GC=F" },
  { id: "SI", name: "Silver", group: "Metals", yahoo: "SI=F" },
  { id: "HG", name: "Copper", group: "Metals", yahoo: "HG=F" },
  { id: "PL", name: "Platinum", group: "Metals", yahoo: "PL=F" },
  { id: "PA", name: "Palladium", group: "Metals", yahoo: "PA=F" },
  { id: "ALI", name: "Aluminium", group: "Metals", yahoo: "ALI=F" },
  { id: "HRC", name: "Steel (hot-rolled coil)", group: "Metals", yahoo: "HRC=F" },
  { id: "ZC", name: "Corn", group: "Grains and oilseeds", yahoo: "ZC=F" },
  { id: "ZW", name: "Wheat (Chicago)", group: "Grains and oilseeds", yahoo: "ZW=F" },
  { id: "KE", name: "Wheat (Kansas City)", group: "Grains and oilseeds", yahoo: "KE=F" },
  { id: "ZS", name: "Soybeans", group: "Grains and oilseeds", yahoo: "ZS=F" },
  { id: "ZM", name: "Soybean meal", group: "Grains and oilseeds", yahoo: "ZM=F" },
  { id: "ZL", name: "Soybean oil", group: "Grains and oilseeds", yahoo: "ZL=F" },
  { id: "ZO", name: "Oats", group: "Grains and oilseeds", yahoo: "ZO=F" },
  { id: "ZR", name: "Rough rice", group: "Grains and oilseeds", yahoo: "ZR=F" },
  { id: "KC", name: "Coffee", group: "Softs", yahoo: "KC=F" },
  { id: "SB", name: "Sugar", group: "Softs", yahoo: "SB=F" },
  { id: "CC", name: "Cocoa", group: "Softs", yahoo: "CC=F" },
  { id: "CT", name: "Cotton", group: "Softs", yahoo: "CT=F" },
  { id: "OJ", name: "Orange juice", group: "Softs", yahoo: "OJ=F" },
  { id: "LE", name: "Live cattle", group: "Livestock and dairy", yahoo: "LE=F" },
  { id: "GF", name: "Feeder cattle", group: "Livestock and dairy", yahoo: "GF=F" },
  { id: "HE", name: "Lean hogs", group: "Livestock and dairy", yahoo: "HE=F" },
  { id: "DC", name: "Class III milk", group: "Livestock and dairy", yahoo: "DC=F" },
  { id: "LBR", name: "Lumber", group: "Lumber", yahoo: "LBR=F" },
  { id: "FERT", name: "Fertilizer (potash, urea, phosphate)", group: "Fertilizer", yahoo: null },
];
export const shockTarget = (id: string) => SHOCK_TARGETS.find((t) => t.id === id);

/** Words that name a commodity in a headline, and the rows they count for. Frozen with the register entry. */
export const COMMODITY_MATCHERS: Array<{ re: RegExp; ids: string[] }> = [
  { re: /\b(crude|brent|wti|opec\+?|oilfields?|oil ?(?:price|prices|market|markets|output|production|supply|supplies|exports?|imports?|fields?|tankers?|terminals?|major|majors|company|companies|giant|wells?|pipeline|pipelines|flows?|refiner\w*|sanctions|exporter|producers?|platform|rig|rigs)|barrels?|petroleum|shale)\b/i, ids: ["CL", "BZ"] },
  { re: /\b(gasoline|petrol|refiner(?:y|ies)|refining)\b/i, ids: ["RB", "HO"] },
  { re: /\b(diesel|heating oil|distillates?|jet fuel|gasoil)\b/i, ids: ["HO"] },
  { re: /\b(natural gas|nat-?gas|lng|henry hub|ttf|gas (?:pipeline|pipelines|field|fields|supply|supplies|exports?|imports?|flows?|prices?|storage|output|production|plant|terminal))\b/i, ids: ["NG"] },
  { re: /\bgold\b/i, ids: ["GC"] },
  { re: /\bsilver\b/i, ids: ["SI"] },
  { re: /\bcopper\b/i, ids: ["HG"] },
  { re: /\bplatinum\b/i, ids: ["PL"] },
  { re: /\bpalladium\b/i, ids: ["PA"] },
  { re: /\b(alumin(?:i)?um|bauxite|alumina|smelters?)\b/i, ids: ["ALI"] },
  { re: /\b(steel|iron ore)\b/i, ids: ["HRC"] },
  { re: /\b(corn|maize)\b/i, ids: ["ZC"] },
  { re: /\bwheat\b/i, ids: ["ZW", "KE"] },
  { re: /\b(soybeans?|soy|soya)\b(?! ?(?:meal|oil))/i, ids: ["ZS"] },
  { re: /\b(soy(?:bean)? ?meal|soymeal)\b/i, ids: ["ZM"] },
  { re: /\b(soy(?:bean)? ?oil|soyoil|palm oil|vegetable oils?)\b/i, ids: ["ZL"] },
  { re: /\boats\b/i, ids: ["ZO"] },
  { re: /\b(rice (?:crop|crops|harvest|exports?|imports?|prices?|farmers|output|production|supply|supplies|shortage|stocks)|(?:export|import)s? of rice|basmati|paddy)\b/i, ids: ["ZR"] },
  { re: /\b(grains?|grain (?:exports?|shipments?|corridor))\b/i, ids: ["ZC", "ZW", "KE"] },
  { re: /\b(coffee|arabica|robusta)\b/i, ids: ["KC"] },
  { re: /\b(sugar|sugarcane|cane crush)\b/i, ids: ["SB"] },
  { re: /\b(cocoa|cacao)\b(?! beach)/i, ids: ["CC"] },
  { re: /\bcotton\b/i, ids: ["CT"] },
  { re: /\b(orange juice|oranges|citrus)\b/i, ids: ["OJ"] },
  { re: /\b(cattle|beef|cow herd|screwworm)\b/i, ids: ["LE", "GF"] },
  { re: /\b(hogs?|pork|swine|pigs?)\b/i, ids: ["HE"] },
  { re: /\b(milk|dairy)\b/i, ids: ["DC"] },
  { re: /\b(lumber|timber|sawmills?|softwood)\b/i, ids: ["LBR"] },
  { re: /\b(fertili[sz]ers?|potash|urea|phosphates?|ammonia)\b/i, ids: ["FERT"] },
];

/** The rows a headline names. */
export function commoditiesIn(title: string): string[] {
  const out = new Set<string>();
  for (const m of COMMODITY_MATCHERS) if (m.re.test(title)) for (const id of m.ids) out.add(id);
  return [...out];
}

// ------------------------------------------------------------------ the word rules

export type ShockRule = { id: string; label: string; re: RegExp };

/** Disruption words. Each names what it catches; the page shows the matched rule beside each headline. */
export const SHOCK_RULES: ShockRule[] = [
  { id: "strike", label: "strike or walkout", re: /\b(strikes?|striking|walkouts?|work stoppages?|labou?r (?:action|dispute|unrest))\b/i },
  { id: "outage", label: "outage or shutdown", re: /\b(outages?|shutdowns?|shut-?ins?|shuts? (?:down|in)|shut down|offline|halt(?:s|ed|ing)? (?:output|production|operations|exports?|shipments?|loadings?|flows?|mining|work)|(?:output|production|operations|exports?|shipments?|loadings?|flows?|mining) (?:halted|suspended|stopped|disrupted)|suspend(?:s|ed|ing)? (?:output|production|operations|exports?|shipments?|loadings?|flows?)|disrupt(?:s|ed|ing|ions?)?)\b/i },
  { id: "fire", label: "fire or explosion", re: /\b(fires?|blaze|explosions?|blasts?)\b/i },
  { id: "leak", label: "leak, spill or rupture", re: /\b(leaks?|leaking|spills?|ruptures?d?)\b/i },
  { id: "force-majeure", label: "force majeure", re: /\bforce majeure\b/i },
  { id: "export-ban", label: "export ban or quota", re: /\b(export (?:bans?|curbs?|restrictions?|quotas?|taxe?s?|dut(?:y|ies)|limits?|halts?)|ban(?:s|ned|ning)? (?:on )?(?:\w+ )?exports?|halts? (?:\w+ )?exports|restrict(?:s|ed|ing)? (?:\w+ )?exports)\b/i },
  { id: "sanctions", label: "sanctions or embargo", re: /\b(sanction(?:s|ed|ing)?|embargo(?:es|ed)?|price cap|blacklist(?:s|ed)?)\b/i },
  { id: "output-cut", label: "output cut", re: /\b((?:output|production|supply|supplies) cuts?|cuts? (?:to )?(?:output|production|supply|supplies)|curbs? (?:output|production)|(?:output|production|supply) (?:falls?|fell|drops?|dropped|slumps?|plunges?|declines?|shrinks?)|lower (?:output|production|crops?|harvests?)|smaller (?:crops?|harvests?))\b/i },
  { id: "drought", label: "drought or heat", re: /\b(droughts?|dry (?:weather|spell|conditions)|dryness|heat ?waves?|heatwaves?|el ni[nñ]o|la ni[nñ]a|water shortages?|low water|record low water)\b/i },
  { id: "frost", label: "frost or freeze", re: /\b(frosts?|freezes?|freezing|cold snaps?|winterkill|winter storms?|arctic blast)\b/i },
  { id: "flood", label: "flood or heavy rain", re: /\b(floods?|flooding|flooded|heavy rains?|torrential|excess(?:ive)? rain)\b/i },
  { id: "storm", label: "hurricane or storm", re: /\b(hurricanes?|typhoons?|cyclones?|tropical storms?|storms?)\b/i },
  { id: "chokepoint", label: "shipping chokepoint or attack", re: /\b(red sea|hormuz|houthis?|bab el-mandeb|suez|black sea|blockades?|attacks?|attacked|drones?|missiles?|seized?|seizes|seizure|shelling|airstrikes?)\b/i },
  { id: "port", label: "port or shipping closure", re: /\b(port (?:closures?|closed|shut|congestion|blockade)|ports? (?:closed|shut)|closes? (?:the )?(?:port|ports|mine|plant|refinery|pipeline|strait|border|canal)|canal (?:restrictions?|draft limits?)|shipping (?:halt|halted|suspended|disrupted|disruptions?))\b/i },
  { id: "mine", label: "mine accident", re: /\b(mine (?:accident|collapse|collapsed|flood(?:ing|ed)?|fire|blast|deaths?|halt(?:ed|s)?|closure|closed)|(?:collapse|accident|landslide|mudslide) at (?:\w+ ){0,4}mine|landslides?|mudslides?|tailings dam)\b/i },
  { id: "disease", label: "disease or pests", re: /\b(outbreaks?|swine fever|bird flu|avian (?:flu|influenza)|screwworm|foot-and-mouth|blight|pests?|locusts?|diseases?|black pod|fungus|swollen shoot|virus)\b/i },
  { id: "shortage", label: "shortage or supply fears", re: /\b(shortages?|supply (?:crunch|squeeze|shock|shocks|concerns?|fears?|worries|risks?|threat|threats|deficit|deficits|gap|tightness)|(?:market|production|output) deficits?|tight(?:er|ening)? supplies|scarcity|rationing)\b/i },
];

/** Relief words: supply coming back or more of it. */
export const RELIEF_RULES: ShockRule[] = [
  { id: "resume", label: "resumes or restarts", re: /\b(resum(?:e|es|ed|ing|ption)|restart(?:s|ed|ing)?|reopen(?:s|ed|ing)?|back online|returns? to (?:service|production|normal))\b/i },
  { id: "ban-lifted", label: "ban or sanctions lifted", re: /\b((?:bans?|sanctions?|embargo(?:es)?|curbs?|restrictions?|quotas?|tariffs?) (?:lifted|eased|removed|scrapped|relaxed|waived|ends?|ended)|(?:lift|lifts|lifted|lifting|ease|eases|eased|easing|scrap|scraps|scrapped|relax|relaxes|relaxed|end|ends|ended) (?:the |its |a |an )?(?:\w+ )?(?:bans?|sanctions?|embargo(?:es)?|curbs?|restrictions?|quotas?))\b/i },
  { id: "bumper", label: "bumper or record crop", re: /\b(bumper|record (?:crops?|harvests?|output|production|exports?|supply|supplies)|(?:higher|bigger|larger) (?:crops?|harvests?|output|production)|(?:output|production|supply|supplies) (?:rises?|rose|jumps?|jumped|climbs?|climbed|increases?|increased|surges?|surged|hits? record)|(?:raise|raises|raised|boost|boosts|boosted|increase|increases|increased|hike|hikes|hiked) (?:\w+ )?(?:output|production|supply|supplies))\b/i },
  { id: "flows-back", label: "flows pick up or curbs waived", re: /\b((?:exports?|shipments?|flows?|loadings?|supplies|output|production) (?:pick(?:s|ed)? up|ramps? up|rebound(?:s|ed)?|recover(?:s|ed|ing)?|hits? (?:a |its )?(?:highest|record))|(?:ramp(?:s|ed)? up|lift(?:s|ed)?|increas(?:es|ed)|boost(?:s|ed)?|rais(?:es|ed)|offers? more) (?:\w+ ){0,2}(?:exports?|shipments?|crude|oil|supply|supplies|output)|waiv(?:e|es|ed|er|ers)|repeal(?:s|ed)?|(?:sanctions?|tariff) relief|(?:temporarily|partly|partially) lifted|authori[sz](?:es|ed) (?:\w+ ){0,3}(?:transactions|exports|imports|sales)|pauses? (?:\w+ )?(?:attacks?|strikes?))\b/i },
  { id: "glut", label: "glut or surplus", re: /\b(gluts?|surplus(?:es)?|oversuppl(?:y|ied)|ample supplies|plentiful|well supplied)\b/i },
  { id: "reserves", label: "release from reserves", re: /\b(release(?:s|d)? (?:\w+ )?(?:from|of) (?:\w+ )?(?:reserves?|stockpiles?|stocks)|spr release|reserve release|tap(?:s|ped)? (?:\w+ )?(?:reserves?|stockpiles?))\b/i },
  { id: "deal", label: "strike ends or ceasefire", re: /\b(ceasefire|cease-fire|truce|peace (?:deal|talks|plan)|(?:strike|walkout|dispute|blockade) (?:ends?|ended|called off|averted|suspended|is over)|end(?:s|ed)? (?:the )?(?:strike|walkout|blockade)|deal (?:to )?end)\b/i },
  { id: "rain-relief", label: "rain brings relief", re: /\b(rains? (?:ease|eases|eased|relieve|relieves|relieved|boost|boosts|boosted|help|helps|helped)|beneficial rains?|drought (?:eases|eased|ends|ended|relief))\b/i },
];

/** Phrases that look like a disruption word and are not one. Removed before the rules are read. */
export const NOT_SHOCK: RegExp[] = [
  /\bstrikes? (?:a |an |the )?(?:deal|deals|agreement|accord|balance|tone|chord|gold)\b/gi,
  /\bstrike prices?\b/gi,
  /\bstriking (?:gold|a deal|a balance)\b/gi,
  /\b(?:under|on|catch(?:es)?|caught|set|sets) fire\b/gi,
  /\bfires? (?:back|up|off|away|sale|sales)\b/gi,
  /\bfired\b/gi,
  /\bblasts? (?:past|through|higher|off)\b/gi,
  /\bprice (?:storms?|war)\b/gi,
  /\b(?:perfect|brewing|market|political|trade|tariff|media|twitter|social media) storms?\b/gi,
  /\bstorms? (?:higher|ahead|back|past|into)\b/gi,
  /\bweather(?:s|ed|ing)? (?:the |a )?storms?\b/gi,
  /\b(?:prices?|rally|rallies|markets?|stocks?|shares|gold|silver|copper) (?:freezes?|frozen)\b/gi,
  /\bhiring freeze\b/gi,
  /\b(?:price|valuation|bubble) fears?\b/gi,
  /\b(?:chip|talent|labou?r|housing|staff|worker|teacher|nurse|driver) shortages?\b/gi,
  /\btrade (?:deficits?|disruptions?)\b/gi,
  /\b(?:budget|fiscal|current account) deficits?\b/gi,
  /\bleaked\b/gi,
  /\b(?:heart|cyber|panic) attacks?\b/gi,
  /\bdisrupt(?:s|ed|ing|ion|ions)? (?:the )?(?:industry|market|markets|sector|business)\b/gi,
  /\bgold (?:standard|medal|medals|rush)\b/gi,
  // Mineral exploration's "strike": the length of a mineralised zone, or a company named Strike.
  /\b(?:along |the |its |doubles? (?:the )?(?:\w+ )?|extends? (?:\w+ )?)?strike (?:length|lengths|extent|extension|of)\b/gi,
  /\bstrike (?:copper|gold|resources|energy|minerals|metals)\b/gi,
  // Drilling results: a company "strikes" gold grades, ounces or metres; a deal is "struck".
  /\bstrik(?:e|es|ing) (?:\w+ ){0,3}(?:grades?|g\/t|ounces|oz|metres|meters|intercepts?|mineraliz\w+|mineralis\w+|joint venture|jv|partnership|pact|agreement|deal)\b/gi,
  // Idioms: fuel on the fire.
  /\b(?:gasoline|petrol|fuel|oil) (?:on|to) (?:the )?fire\b/gi,
  /\bfire with (?:gasoline|petrol|fuel)\b/gi,
  /\b(?:copper|metal) (?:thieves|theft|thefts)\b/gi,
];

/**
 * Headlines about an incident's aftermath (insurance, fines, lawsuits) or a local accident (gallons spilled on a road,
 * a motel fire, an arrest): they carry disruption words but report no supply disruption. Read as "none".
 */
export const AFTERMATH = /\b(insurance|insurers?|payouts?|fined|fines|lawsuits?|sued|settlements?|anniversary|years after|gallons?|overturned|motel|arrest(?:s|ed)?|thieves|theft|extinguished)\b/i;

export type ShockKind = "shock" | "relief" | "mixed" | "none";
export type ShockRead = { kind: ShockKind; shock: string[]; relief: string[] };

/** A headline's kind: disruption words only (shock), relief words only (relief), both (mixed), or neither. */
export function readHeadline(title: string): ShockRead {
  let t = ` ${String(title ?? "")} `;
  if (AFTERMATH.test(t)) return { kind: "none", shock: [], relief: [] };
  for (const re of NOT_SHOCK) t = t.replace(re, " ");
  const relief = RELIEF_RULES.filter((r) => r.re.test(t)).map((r) => r.id);
  // A relief phrase can carry a shock word ("strike ends", "ban lifted", "drought eases"): the words inside a relief
  // phrase are not read as a disruption as well.
  let rest = t;
  for (const r of RELIEF_RULES) rest = rest.replace(new RegExp(r.re.source, "gi"), " ");
  const shock = SHOCK_RULES.filter((r) => r.re.test(rest)).map((r) => r.id);
  const kind: ShockKind = shock.length && relief.length ? "mixed" : shock.length ? "shock" : relief.length ? "relief" : "none";
  return { kind, shock, relief };
}

export const ruleLabel = (id: string) => [...SHOCK_RULES, ...RELIEF_RULES].find((r) => r.id === id)?.label ?? id;

// ------------------------------------------------------------------ regions

export const REGIONS: Array<{ id: string; re: RegExp }> = [
  { id: "Middle East", re: /\b(iran\w*|iraq\w*|saudi\w*|gulf states|persian gulf|hormuz|red sea|yemen\w*|houthis?|israel\w*|qatar\w*|uae|emirates|kuwait\w*|oman|syria\w*|lebanon|gaza)\b/i },
  { id: "Russia and Ukraine", re: /\b(russia\w*|ukrain\w*|black sea|kremlin|moscow|kyiv|kazakh\w*|belarus\w*)\b/i },
  { id: "United States", re: /\b(u\.?s\.?|united states|america\w*|texas|gulf of mexico|gulf coast|louisiana|permian|midwest|corn belt|plains|alaska|california|florida|iowa|illinois|kansas|nebraska|usda|eia)\b/i },
  { id: "Canada", re: /\b(canad\w*|alberta|saskatchewan|british columbia|ontario|quebec)\b/i },
  { id: "Latin America", re: /\b(brazil\w*|argentin\w*|chile\w*|peru\w*|venezuel\w*|mexic\w*|colombia\w*|panama|ecuador\w*|bolivia\w*|guyana)\b/i },
  { id: "Africa", re: /\b(nigeria\w*|libya\w*|ivory coast|c[oô]te d'ivoire|ivorian|ghana\w*|south africa\w*|congo\w*|drc|zambia\w*|guinea|angola\w*|sudan\w*|egypt\w*|morocc\w*|mozambique|kenya\w*|ethiopia\w*|cameroon|tanzania\w*)\b/i },
  { id: "Asia and Pacific", re: /\b(china|chinese|beijing|india\w*|indonesia\w*|malaysia\w*|vietnam\w*|thai\w*|philippin\w*|japan\w*|korea\w*|australia\w*|myanmar|bangladesh\w*|pakistan\w*|taiwan\w*|new zealand)\b/i },
  { id: "Europe", re: /\b(europe\w*|eu|norw\w*|north sea|netherlands|dutch|german\w*|france|french|britain|british|uk|poland|polish|ital\w*|spain|spanish|romania\w*|hungar\w*)\b/i },
];

export const regionsIn = (title: string): string[] => REGIONS.filter((r) => r.re.test(title)).map((r) => r.id);

// ------------------------------------------------------------------ the search topics (Google News, through bet-media's reader)

/** One targeted search: the words that name the commodities and the disruption and relief words most used for them. */
export type ShockTopic = { id: string; query: string; ids: string[] };
const SHOCK_WORDS = "(strike OR outage OR shutdown OR disruption OR sanctions OR ban OR drought OR frost OR flood OR storm OR attack OR shortage OR resumes OR restart OR bumper)";
export const SHOCK_TOPICS: ShockTopic[] = [
  { id: "crude", query: `(crude OR "oil supply" OR OPEC OR "oil exports") ${SHOCK_WORDS}`, ids: ["CL", "BZ"] },
  { id: "products", query: `(refinery OR gasoline OR diesel OR "jet fuel") (fire OR outage OR shutdown OR strike OR shortage OR restart OR resumes OR sanctions OR attack)`, ids: ["RB", "HO"] },
  { id: "natgas", query: `("natural gas" OR LNG) ${SHOCK_WORDS}`, ids: ["NG"] },
  { id: "precious", query: `(gold OR silver OR platinum OR palladium) (mine OR mining OR refinery) (strike OR outage OR halt OR accident OR flood OR sanctions OR shortage OR resumes)`, ids: ["GC", "SI", "PL", "PA"] },
  { id: "base", query: `(copper OR aluminium OR aluminum OR smelter OR "iron ore" OR steel) (strike OR outage OR halt OR accident OR "force majeure" OR sanctions OR ban OR shortage OR resumes OR restart)`, ids: ["HG", "ALI", "HRC"] },
  { id: "grains", query: `(wheat OR corn OR maize OR grain) (drought OR frost OR flood OR "export ban" OR "export curbs" OR quota OR harvest OR "Black Sea" OR shortage OR bumper)`, ids: ["ZC", "ZW", "KE"] },
  { id: "oilseeds", query: `(soybean OR soybeans OR soymeal OR soyoil OR "palm oil") (drought OR flood OR "export ban" OR strike OR harvest OR shortage OR bumper OR tariff)`, ids: ["ZS", "ZM", "ZL"] },
  { id: "rice-oats", query: `(rice OR oats) (drought OR flood OR "export ban" OR "export curbs" OR harvest OR shortage OR bumper)`, ids: ["ZR", "ZO"] },
  { id: "coffee", query: `(coffee OR arabica OR robusta) (drought OR frost OR rain OR harvest OR shortage OR crop OR bumper)`, ids: ["KC"] },
  { id: "cocoa", query: `(cocoa) (drought OR rain OR disease OR harvest OR shortage OR crop OR "swollen shoot" OR bumper)`, ids: ["CC"] },
  { id: "sugar", query: `(sugar OR sugarcane) (drought OR monsoon OR frost OR "export ban" OR harvest OR shortage OR crop OR bumper)`, ids: ["SB"] },
  { id: "cotton-oj", query: `(cotton OR "orange juice" OR citrus) (drought OR hurricane OR freeze OR disease OR harvest OR shortage OR crop)`, ids: ["CT", "OJ"] },
  { id: "livestock", query: `(cattle OR beef OR hogs OR pork OR "swine fever" OR screwworm) (outbreak OR ban OR drought OR shortage OR "plant closure" OR strike OR resumes)`, ids: ["LE", "GF", "HE"] },
  { id: "dairy", query: `(milk OR dairy) (outbreak OR "bird flu" OR drought OR shortage OR strike OR ban)`, ids: ["DC"] },
  { id: "lumber", query: `(lumber OR sawmill OR softwood) (wildfire OR mill closure OR curtailment OR strike OR tariff OR shortage OR flood)`, ids: ["LBR"] },
  { id: "fertilizer", query: `(fertilizer OR potash OR urea OR phosphate OR ammonia) ("export ban" OR "export curbs" OR sanctions OR outage OR shutdown OR shortage OR strike OR quota)`, ids: ["FERT"] },
];
/** Each topic is searched at most this often; at most TOPICS_PER_RUN searches a collector run. */
export const TOPIC_EVERY_HOURS = 6;
export const TOPICS_PER_RUN = 3;
/** The window each search asks for. */
export const TOPIC_WINDOW_DAYS = 2;

/** The topics due now, oldest search first, at most `max`. */
export function dueTopics(last: Record<string, string | undefined>, nowMs: number, max = TOPICS_PER_RUN): ShockTopic[] {
  const age = (id: string) => {
    const t = Date.parse(last[id] ?? "");
    return Number.isFinite(t) ? nowMs - t : Number.POSITIVE_INFINITY;
  };
  return SHOCK_TOPICS.filter((t) => age(t.id) >= TOPIC_EVERY_HOURS * 3600_000)
    .sort((a, b) => age(b.id) - age(a.id))
    .slice(0, Math.max(0, max));
}

// ------------------------------------------------------------------ stored headlines and daily counts

export type ShockItem = {
  /** syndication-free key of the title (one stored row per story). */
  key: string;
  title: string;
  outlet: string;
  url: string;
  /** Publication time (ISO). */
  at: string;
  /** New York calendar day of `at`. */
  day: string;
  /** Where it was read: "google-news" or a news pipeline source id. */
  via: string;
  ids: string[];
  kind: ShockKind;
  shock: string[];
  relief: string[];
  regions: string[];
};

/** The syndication-free key of a title: the outlet suffix removed, letters and digits only. */
export function storyKey(title: string): string {
  return String(title ?? "")
    .replace(/\s+[-–—|]\s+[^-–—|]{2,40}$/, "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export const nyDay = (ms: number): string => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** A raw headline as a stored item, or null when it names no commodity or carries no shock or relief word. */
export function toItem(raw: { title: string; outlet: string; url: string; date: string }, via: string): ShockItem | null {
  const t = Date.parse(raw.date);
  if (!raw.title || !Number.isFinite(t) || !/^https?:\/\//.test(raw.url)) return null;
  const ids = commoditiesIn(raw.title);
  if (!ids.length) return null;
  const r = readHeadline(raw.title);
  if (r.kind === "none") return null;
  const key = storyKey(raw.title);
  if (!key) return null;
  return { key, title: raw.title.slice(0, 300), outlet: (raw.outlet || "Unknown outlet").slice(0, 80), url: raw.url.slice(0, 600), at: new Date(t).toISOString(), day: nyDay(t), via, ids, kind: r.kind, shock: r.shock, relief: r.relief, regions: regionsIn(raw.title) };
}

/** Adds new items to the kept list (first copy of a story wins), drops those older than `keepDays`, newest first. */
export function mergeItems(kept: readonly ShockItem[], fresh: readonly ShockItem[], nowMs: number, keepDays = 120, cap = 6000): { items: ShockItem[]; added: ShockItem[] } {
  const since = nowMs - keepDays * 86400_000;
  const have = new Set(kept.map((i) => i.key));
  const added: ShockItem[] = [];
  for (const f of fresh) {
    if (have.has(f.key) || Date.parse(f.at) < since || Date.parse(f.at) > nowMs + 86400_000) continue;
    have.add(f.key);
    added.push(f);
  }
  const items = [...kept, ...added].filter((i) => Date.parse(i.at) >= since).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, cap);
  return { items, added };
}

/** Per row and New York day: distinct shock, relief and mixed headlines. */
export type DayCounts = Record<string, Record<string, { s: number; r: number; m: number }>>;

/** Adds newly stored items to the day counts (each story counts once, on the day it was published). */
export function addCounts(counts: DayCounts, added: readonly ShockItem[]): DayCounts {
  const out: DayCounts = { ...counts };
  for (const i of added) {
    const day = { ...(out[i.day] ?? {}) };
    for (const id of i.ids) {
      const c = { ...(day[id] ?? { s: 0, r: 0, m: 0 }) };
      if (i.kind === "shock") c.s++;
      else if (i.kind === "relief") c.r++;
      else if (i.kind === "mixed") c.m++;
      day[id] = c;
    }
    out[i.day] = day;
  }
  return out;
}

/** The first day that counts towards a baseline: the collector's counting began on this day. */
export const COUNT_START = "2026-12-08";
/** Days of baseline before a day's count is compared with it, and the most used. */
export const BASE_MIN_DAYS = 30;
export const BASE_MAX_DAYS = 90;

/**
 * The surge rule, frozen with the register entry: a day's distinct shock headlines n for a row against the row's own
 * previous days (every day from COUNT_START with a stored count, zero when none, up to 90): z = (n − mean) ÷ max(sd, 1),
 * and a surge is z ≥ 2 with n ≥ 3. Fewer than 30 baseline days: no z and no surge ("collecting").
 */
export const SURGE = { z: 2, minCount: 3, sdFloor: 1 } as const;

export function addDaysIso(day: string, n: number): string {
  const t = Date.parse(`${day}T12:00:00Z`) + n * 86400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export type Baseline = { days: number; mean: number | null; sd: number | null; z: number | null; surge: boolean };

/** One row's count on `day` against its own baseline (the days before it, from COUNT_START). */
export function baselineFor(counts: DayCounts, id: string, day: string, collectingFrom = COUNT_START): Baseline {
  const n = counts[day]?.[id]?.s ?? 0;
  const xs: number[] = [];
  for (let d = addDaysIso(day, -1); d >= collectingFrom && xs.length < BASE_MAX_DAYS; d = addDaysIso(d, -1)) xs.push(counts[d]?.[id]?.s ?? 0);
  if (xs.length < BASE_MIN_DAYS) return { days: xs.length, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, sd: null, z: null, surge: false };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
  const z = (n - mean) / Math.max(sd, SURGE.sdFloor);
  return { days: xs.length, mean, sd, z, surge: z >= SURGE.z && n >= SURGE.minCount };
}

// ------------------------------------------------------------------ the watch the page shows

export type WatchHeadline = {
  title: string;
  outlet: string;
  url: string;
  at: string;
  kind: ShockKind;
  rules: string[];
  regions: string[];
  /** The other rows' names this same story is listed under (one headline naming gasoline sits under RBOB and heating oil). */
  alsoUnder: string[];
};
export type WatchRow = {
  id: string;
  name: string;
  group: ShockGroup;
  yahoo: string | null;
  today: number;
  week: number;
  relief7: number;
  mixed7: number;
  /** (shock − relief) ÷ (shock + relief) over 7 days, −1 to 1; null without either. */
  tone: number | null;
  toneLabel: "mostly disruption" | "mixed" | "mostly relief" | "–";
  base: Baseline;
  /** Today's count against the baseline once there is one, else the plain "collecting" state. */
  heat: number;
  regions: Array<{ id: string; n: number }>;
  rules: Array<{ id: string; n: number }>;
  headlines: WatchHeadline[];
};

const toneOf = (s: number, r: number) => (s + r > 0 ? (s - r) / (s + r) : null);
const toneLabel = (t: number | null): WatchRow["toneLabel"] => (t == null ? "–" : t >= 0.34 ? "mostly disruption" : t <= -0.34 ? "mostly relief" : "mixed");

/** The rows the page shows: every target, its counts, tone, baseline and leading headlines, busiest first. */
export function watchRows(items: readonly ShockItem[], counts: DayCounts, nowMs: number, collectingFrom = COUNT_START): WatchRow[] {
  const today = nyDay(nowMs);
  const weekFrom = addDaysIso(today, -6);
  return SHOCK_TARGETS.map((t) => {
    const mine = items.filter((i) => i.ids.includes(t.id) && i.day >= weekFrom && i.day <= today);
    const week = mine.filter((i) => i.kind === "shock").length;
    const relief7 = mine.filter((i) => i.kind === "relief").length;
    const mixed7 = mine.filter((i) => i.kind === "mixed").length;
    const todayN = mine.filter((i) => i.kind === "shock" && i.day === today).length;
    const base = baselineFor(counts, t.id, today, collectingFrom);
    const tally = (xs: string[]) => {
      const m = new Map<string, number>();
      for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
      return [...m].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n);
    };
    const tone = toneOf(week, relief7);
    // Heat: 0 to 1 for the bar. With a baseline, today's z over 4; before it, the 7-day shock count over 20.
    const heat = base.z != null ? Math.max(0, Math.min(1, base.z / 4)) : Math.min(1, week / 20);
    const order = (k: ShockKind) => (k === "shock" ? 0 : k === "mixed" ? 1 : 2);
    return {
      id: t.id,
      name: t.name,
      group: t.group,
      yahoo: t.yahoo,
      today: todayN,
      week,
      relief7,
      mixed7,
      tone,
      toneLabel: toneLabel(tone),
      base,
      heat,
      regions: tally(mine.flatMap((i) => i.regions)).slice(0, 4),
      rules: tally(mine.flatMap((i) => [...i.shock, ...i.relief])).slice(0, 4),
      headlines: [...mine]
        .sort((a, b) => order(a.kind) - order(b.kind) || Date.parse(b.at) - Date.parse(a.at))
        .slice(0, 4)
        .map((i) => ({ title: i.title, outlet: i.outlet, url: i.url, at: i.at, kind: i.kind, rules: [...i.shock, ...i.relief], regions: i.regions, alsoUnder: i.ids.filter((x) => x !== t.id).map((x) => shockTarget(x)?.name ?? x) })),
    };
  }).sort((a, b) => b.heat - a.heat || b.week - a.week || b.relief7 - a.relief7 || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ the forward record (2026-12-07-commodity-shock-headlines-forward)

export const RECORD_RULE = {
  id: "2026-12-07-commodity-shock-headlines-forward",
  firstDay: "2026-12-08",
  horizons: [5, 20] as const,
  /** Two stored closes further apart than this (calendar days) break a horizon: it is marked missing, not graded. */
  maxGapDays: 5,
  judgeAtSurges: 100,
  judgeBy: "2027-12-31",
  minSurgeDays: 30,
} as const;

/** A stored front-future close: the session's UTC date and its close. */
export type StoredClose = { d: string; c: number };
export type CloseLog = Record<string, StoredClose[]>;

/** Adds each row's newest close (from the Commodities tab's kept price feed) to the log once per session date. */
export function addCloses(log: CloseLog, latest: ReadonlyArray<{ id: string; price: number | null; lastAt: number | null }>, keep = 400): CloseLog {
  const out: CloseLog = { ...log };
  for (const l of latest) {
    if (typeof l.price !== "number" || !Number.isFinite(l.price) || l.price <= 0 || typeof l.lastAt !== "number" || !Number.isFinite(l.lastAt)) continue;
    const d = new Date(l.lastAt).toISOString().slice(0, 10);
    const list = [...(out[l.id] ?? [])];
    const at = list.findIndex((x) => x.d === d);
    if (at >= 0) list[at] = { d, c: l.price };
    else list.push({ d, c: l.price });
    list.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    out[l.id] = list.slice(-keep);
  }
  return out;
}

/** One commodity-day, written after the New York day has ended and before any later close is stored. */
export type RecordRow = {
  day: string;
  id: string;
  n: number;
  baseDays: number;
  mean: number | null;
  sd: number | null;
  z: number | null;
  surge: boolean;
  writtenAt: string;
  /** The entry: the first stored close dated after `day` (filled at grading). */
  entryDay?: string;
  entry?: number;
  r5?: number;
  r20?: number;
  m5?: boolean;
  m20?: boolean;
  done?: boolean;
};

/** Rows for every row with a future on `day` (surge or not, so each commodity's own base rate comes from the same record). */
export function recordRowsFor(counts: DayCounts, day: string, nowMs: number, collectingFrom = COUNT_START): RecordRow[] {
  return SHOCK_TARGETS.filter((t) => t.yahoo).map((t) => {
    const b = baselineFor(counts, t.id, day, collectingFrom);
    return { day, id: t.id, n: counts[day]?.[t.id]?.s ?? 0, baseDays: b.days, mean: b.mean, sd: b.sd, z: b.z, surge: b.surge, writtenAt: new Date(nowMs).toISOString() };
  });
}

/** Fills each open row's entry and 5- and 20-session returns from the close log. Returns how many horizons it graded. */
export function gradeRows(rows: RecordRow[], log: CloseLog, nowMs: number): number {
  let graded = 0;
  const today = new Date(nowMs).toISOString().slice(0, 10);
  for (const r of rows) {
    if (r.done) continue;
    const closes = log[r.id] ?? [];
    const i = closes.findIndex((c) => c.d > r.day);
    if (i < 0) continue;
    // The entry is the first close dated after the counted day, so the count was complete before the entry price.
    r.entryDay = closes[i].d;
    r.entry = closes[i].c;
    for (const h of RECORD_RULE.horizons) {
      const key = `r${h}` as const;
      const miss = `m${h}` as const;
      if (r[key] != null || r[miss]) continue;
      // A close dated today (UTC) may still be the live price, not the settlement: only earlier dates are exits.
      const exit = closes[i + h] && closes[i + h].d < today ? closes[i + h] : undefined;
      if (!exit) {
        // No exit after twice the calendar span it needs: the log has a hole there.
        if (today > addDaysIso(r.entryDay, Math.ceil(h * 1.6) + 14)) r[miss] = true;
        continue;
      }
      let gap = false;
      for (let k = i; k < i + h; k++) if (Date.parse(`${closes[k + 1].d}T00:00:00Z`) - Date.parse(`${closes[k].d}T00:00:00Z`) > RECORD_RULE.maxGapDays * 86400_000) gap = true;
      if (gap) r[miss] = true;
      else {
        r[key] = exit.c / r.entry - 1;
        graded++;
      }
    }
    if (RECORD_RULE.horizons.every((h) => r[`r${h}` as const] != null || r[`m${h}` as const])) r.done = true;
  }
  return graded;
}

export type Unit = { label: string; h: number; measure: "direction" | "size"; surgeRows: number; surgeDays: number; mean: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; verdict: "PASSED" | "DID NOT PASS" | "TOO FEW TO TELL" | "not judged" };
export type RecordTally = {
  daysWritten: number;
  rows: number;
  surges: number;
  graded20: number;
  units: Unit[];
  /** Up-share after surges against each commodity's own up-share, per horizon (a plain-words figure for the page). */
  upShares: Array<{ h: number; after: number | null; usual: number | null; n: number }>;
  judged: boolean;
  verdict: "running" | "too few to tell" | "passed" | "passed in part" | "did not pass";
  said: string;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function tOf(xs: number[]): number | null {
  if (xs.length < 3) return null;
  const m = mean(xs)!;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
  return sd > 0 ? m / (sd / Math.sqrt(xs.length)) : null;
}

/**
 * The tally the page and the Tests tab read, by the register entry's rule. Per horizon (5 and 20 sessions) and measure:
 * "direction" is each surge row's return less the mean return of the same commodity's non-surge rows (its own base
 * rate); "size" the same for the absolute return. Averaged within each surge day first, then over days; t over days;
 * first and second halves of the days in date order. Judged once, at the first read with 100 surge rows graded at 20
 * sessions or on 2027-12-31; a unit with fewer than 30 surge days is too few to tell; a unit passes when |t| >= 2
 * and both halves have the overall mean's sign.
 */
export function recordTally(rows: readonly RecordRow[], daysWritten: number, nowMs: number): RecordTally {
  const surges = rows.filter((r) => r.surge);
  const graded20 = surges.filter((r) => typeof r.r20 === "number").length;
  const judged = new Date(nowMs).toISOString().slice(0, 10) >= RECORD_RULE.judgeBy || graded20 >= RECORD_RULE.judgeAtSurges;
  const units: Unit[] = [];
  const upShares: RecordTally["upShares"] = [];
  for (const h of RECORD_RULE.horizons) {
    const key = `r${h}` as const;
    const graded = rows.filter((r) => typeof r[key] === "number");
    const base = new Map<string, { m: number | null; abs: number | null; up: number | null }>();
    for (const id of new Set(graded.map((r) => r.id))) {
      const xs = graded.filter((r) => r.id === id && !r.surge).map((r) => r[key] as number);
      base.set(id, { m: mean(xs), abs: mean(xs.map(Math.abs)), up: xs.length ? xs.filter((x) => x > 0).length / xs.length : null });
    }
    const s = graded.filter((r) => r.surge && base.get(r.id)?.m != null);
    upShares.push({ h, after: s.length ? s.filter((r) => (r[key] as number) > 0).length / s.length : null, usual: mean(s.map((r) => base.get(r.id)!.up).filter((x): x is number => x != null)), n: s.length });
    for (const measure of ["direction", "size"] as const) {
      const byDay = new Map<string, number[]>();
      for (const r of s) {
        const b = base.get(r.id)!;
        const x = measure === "direction" ? (r[key] as number) - (b.m as number) : Math.abs(r[key] as number) - (b.abs as number);
        byDay.set(r.day, [...(byDay.get(r.day) ?? []), x]);
      }
      const days = [...byDay.keys()].sort();
      const xs = days.map((d) => mean(byDay.get(d)!) as number);
      const half = Math.floor(xs.length / 2);
      const m = mean(xs);
      const t = tOf(xs);
      const firstHalf = mean(xs.slice(0, half));
      const secondHalf = mean(xs.slice(half));
      let verdict: Unit["verdict"] = "not judged";
      if (judged) {
        if (days.length < RECORD_RULE.minSurgeDays) verdict = "TOO FEW TO TELL";
        else verdict = t != null && Math.abs(t) >= 2 && m != null && firstHalf != null && secondHalf != null && Math.sign(firstHalf) === Math.sign(m) && Math.sign(secondHalf) === Math.sign(m) ? "PASSED" : "DID NOT PASS";
      }
      units.push({ label: `${measure === "direction" ? "which way" : "how far"} over ${h} sessions`, h, measure, surgeRows: s.length, surgeDays: days.length, mean: m, t, firstHalf, secondHalf, verdict });
    }
  }
  let verdict: RecordTally["verdict"] = "running";
  let said = `Running since ${RECORD_RULE.firstDay}: ${daysWritten} day${daysWritten === 1 ? "" : "s"} written, ${surges.length} surge${surges.length === 1 ? "" : "s"} so far, ${graded20} graded at 20 sessions. Nothing has been judged, so a surge in shock headlines says nothing yet about which way a price goes.`;
  if (judged) {
    const passed = units.filter((u) => u.verdict === "PASSED");
    const tooFew = units.filter((u) => u.verdict === "TOO FEW TO TELL");
    verdict = tooFew.length === units.length ? "too few to tell" : passed.length === units.length ? "passed" : passed.length ? "passed in part" : "did not pass";
    said =
      verdict === "too few to tell"
        ? `Judged: too few surge days to tell (${RECORD_RULE.minSurgeDays} needed for each part).`
        : verdict === "did not pass"
          ? "Judged: after a surge in shock headlines, prices moved no differently from their usual; the headlines cannot tell you which way a price goes."
          : `Judged: passed for ${passed.map((u) => u.label).join(", ")}${passed.some((u) => u.measure === "direction") ? ` (after a surge, prices ${(passed.find((u) => u.measure === "direction")!.mean ?? 0) > 0 ? "rose" : "fell"} more than usual)` : ""}; not for the rest.`;
  }
  return { daysWritten, rows: rows.length, surges: surges.length, graded20, units, upShares, judged, verdict, said };
}
