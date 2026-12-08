// How important each material in the Strategic materials tab is, in the government's own words: whether it is on the
// final 2025 USGS List of Critical Minerals, whether it is on DOE's Critical Materials List, how much of it the US
// imports (net import reliance, 2025, USGS Mineral Commodity Summaries 2026), which country mines the most, and the
// export controls USGS records (MCS 2026 table 4, data through November 21, 2025, plus each commodity's own page).
// Hand-checked on 2026-12-07 from the documents named below; nothing here is read at run time.
//
// Sources read for this file (2026-12-07):
//  - USGS, "Interior Department releases final 2025 List of Critical Minerals" (60 minerals, 2025-11-06; Federal
//    Register 90 FR 50494, 2025-11-07).
//  - DOE Critical Materials List, DOE/CM-3010 rev 3 (November 2026), which says its critical minerals are the USGS
//    2025 list; DOE adds its own energy materials (natural graphite among them).
//  - USGS Mineral Commodity Summaries 2026 (pubs.usgs.gov/periodicals/mcs2026/mcs2026.pdf): figure 2 (2025 net import
//    reliance), table 4 (export controls by country), and the lithium, rare earths, antimony, graphite (natural),
//    nickel, cobalt, copper, zinc and boron pages (world mine production 2025, estimated).
//  - USGS does not collect uranium data (MCS 2026 says so), so uranium has no import figure here.

export type MaterialId = "lithium" | "rare-earths" | "antimony" | "graphite" | "uranium" | "nickel" | "cobalt" | "copper" | "zinc" | "boron";

export type Importance = {
  id: MaterialId;
  label: string;
  /** On the final 2025 USGS List of Critical Minerals. */
  usgs2025: boolean;
  /** Added in 2025 (it was not on the 2022 list). */
  added2025: boolean;
  /** On DOE's Critical Materials List (rev 3, Nov 2026), which takes the USGS 2025 list as its critical minerals. */
  doe: boolean;
  /** Net import reliance in 2025, % of apparent consumption, for sorting: ">50" sorts as 50; null when USGS gives none or the US is a net exporter. */
  importPct: number | null;
  /** The figure as USGS writes it, in words. */
  importText: string;
  /** What the import figure covers (USGS splits some materials by form). */
  importBasis: string | null;
  /** The leading mine producer in 2025 (USGS estimate), with its share of world output when USGS gives a world total. */
  topProducer: string | null;
  /** Export controls USGS records for this material, dated; China first. Null when USGS records none. */
  chinaControl: string | null;
  otherControl: string | null;
  /** One plain sentence for the page. */
  sentence: string;
  source: string;
};

export const IMPORTANCE_CHECKED = "2026-12-07";
export const MCS_2026_URL = "https://pubs.usgs.gov/periodicals/mcs2026/mcs2026.pdf";
export const USGS_LIST_URL = "https://www.usgs.gov/news/science-snippet/interior-department-releases-final-2025-list-critical-minerals";
export const DOE_LIST_URL = "https://www.energy.gov/cmm/what-are-critical-materials-and-critical-minerals";

export const IMPORTANCE: Record<MaterialId, Importance> = {
  lithium: {
    id: "lithium",
    label: "Lithium",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 50,
    importText: "more than 50%",
    importBasis: null,
    topProducer: "Australia (about 92,000 of 290,000 tons mined in 2025, 32%)",
    chinaControl: "China requires export licences for some lithium-battery items (2025)",
    otherControl: "Zimbabwe bans lithium ore exports (2022)",
    sentence: "The US imports more than half of its lithium, mostly from Chile and Argentina; Australia mines the most. China requires export licences for some lithium-battery items since 2025.",
    source: MCS_2026_URL,
  },
  "rare-earths": {
    id: "rare-earths",
    label: "Rare earths",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 67,
    importText: "67%",
    importBasis: "rare-earth compounds and metals (the US exports more ore concentrate than it imports)",
    topProducer: "China (about 270,000 of 390,000 tons mined in 2025, 69%)",
    chinaControl: "China tightened rare-earth export controls in April 2025; its October 2025 additions were suspended for a year in November 2025",
    otherControl: "Malaysia bans raw rare-earth exports (2025)",
    sentence: "The US imports 67% of its rare-earth compounds and metals, 71% of them from China, which mines about 69% of the world's supply. China tightened its export controls in April 2025.",
    source: MCS_2026_URL,
  },
  antimony: {
    id: "antimony",
    label: "Antimony",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 91,
    importText: "91%",
    importBasis: "antimony metal and oxide",
    topProducer: "China (about 40,000 of 110,000 tons mined in 2025, 36%), then Russia",
    chinaControl: "China restricted antimony exports in August 2024 and banned exports to the US in December 2024",
    otherControl: null,
    sentence: "The US imports 91% of its antimony metal and oxide, 55% of it from China; China restricted exports in August 2024 and banned exports to the US in December 2024.",
    source: MCS_2026_URL,
  },
  graphite: {
    id: "graphite",
    label: "Graphite",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 100,
    importText: "100%",
    importBasis: "natural graphite",
    topProducer: "China (about 1.4 million tons mined in 2025, far ahead of the next, Madagascar and Tanzania)",
    chinaControl: "China requires export licences for graphite (2023) and for artificial graphite anode materials (2025)",
    otherControl: null,
    sentence: "The US imports all of its natural graphite, 46% of it from China, which mines most of the world's supply; China has required export licences for graphite since 2023.",
    source: MCS_2026_URL,
  },
  uranium: {
    id: "uranium",
    label: "Uranium",
    usgs2025: true,
    added2025: true,
    doe: true,
    importPct: null,
    importText: "not published by USGS",
    importBasis: null,
    topProducer: null,
    chinaControl: null,
    otherControl: "Russia bans exports of enriched uranium (2022)",
    sentence: "Uranium was added to the critical minerals list in November 2025; USGS does not collect uranium figures, so no import share is shown. Russia bans enriched-uranium exports (2022).",
    source: USGS_LIST_URL,
  },
  nickel: {
    id: "nickel",
    label: "Nickel",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 41,
    importText: "41%",
    importBasis: null,
    topProducer: "Indonesia (about 2.6 million of 3.9 million tons mined in 2025, 67%)",
    chinaControl: null,
    otherControl: "Indonesia bans nickel ore exports (2020)",
    sentence: "The US imports 41% of its nickel, the largest share (44%) from Canada; Indonesia mines about two thirds of the world's supply and bans exports of the ore.",
    source: MCS_2026_URL,
  },
  cobalt: {
    id: "cobalt",
    label: "Cobalt",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 79,
    importText: "79%",
    importBasis: null,
    topProducer: "Congo (Kinshasa) (about 230,000 of 310,000 tons mined in 2025, 74%)",
    chinaControl: null,
    otherControl: "Congo (Kinshasa) banned cobalt exports in February 2025 and moved to an export quota in October 2025",
    sentence: "The US imports 79% of its cobalt; Congo (Kinshasa) mines about three quarters of the world's supply and replaced a 2025 export ban with a quota.",
    source: MCS_2026_URL,
  },
  copper: {
    id: "copper",
    label: "Copper",
    usgs2025: true,
    added2025: true,
    doe: true,
    importPct: 57,
    importText: "57%",
    importBasis: "refined copper",
    topProducer: "Chile mines the most (about 5.3 of 23 million tons in 2025, 23%); China refines the most",
    chinaControl: null,
    otherControl: "Indonesia bans copper concentrate exports (2023)",
    sentence: "Copper was added to the critical minerals list in 2025; the US imports 57% of its refined copper. Chile mines the most and China refines the most.",
    source: MCS_2026_URL,
  },
  zinc: {
    id: "zinc",
    label: "Zinc",
    usgs2025: true,
    added2025: false,
    doe: true,
    importPct: 73,
    importText: "73%",
    importBasis: "refined zinc (the US exports more zinc ore than it imports)",
    topProducer: "China (about 4.1 of 13 million tons mined in 2025, 32%)",
    chinaControl: null,
    otherControl: null,
    sentence: "The US imports 73% of its refined zinc, mostly from Canada; China mines about a third of the world's supply.",
    source: MCS_2026_URL,
  },
  boron: {
    id: "boron",
    label: "Boron",
    usgs2025: true,
    added2025: true,
    doe: true,
    importPct: null,
    importText: "net exporter",
    importBasis: null,
    topProducer: "Turkey (about 1.5 million tons of refined borates in 2025; USGS gives no world total)",
    chinaControl: null,
    otherControl: null,
    sentence: "Boron was added to the critical minerals list in November 2025; the US exports more boron than it imports, and Turkey produces the most.",
    source: MCS_2026_URL,
  },
};

export const MATERIAL_IDS = Object.keys(IMPORTANCE) as MaterialId[];
