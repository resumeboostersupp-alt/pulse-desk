// sig21: the US-listed funds the study may use, one for each thing held; no borrowed money, no short funds. Fixed
// before any price of them was read for this study. A fund with too little history joins when it has enough.

export const COMMODITY_FUNDS = ["GLD", "SLV", "PPLT", "PALL", "CPER", "DBB", "USO", "UNG", "UGA", "CORN", "WEAT", "SOYB", "CANE"] as const;
export const CURRENCY_FUNDS = ["FXE", "FXB", "FXY", "FXA", "FXC", "FXF"] as const;
export const SECTOR_FUNDS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY", "XLRE", "XLC"] as const;
export const COUNTRY_FUNDS = ["EWA", "EWC", "EWD", "EWG", "EWH", "EWI", "EWJ", "EWK", "EWL", "EWM", "EWN", "EWO", "EWP", "EWQ", "EWS", "EWT", "EWU", "EWW", "EWY", "EWZ", "EZA", "TUR", "THD", "ECH", "EPU", "FXI", "INDA", "EIDO", "EPHE", "EPOL"] as const;
/** Bond funds: read from the kept charts, whose closes have the interest added back. */
export const BOND_FUNDS = ["IEF", "TLT", "LQD", "HYG"] as const;
export const OTHER_FUNDS = ["SPY", "BIL", "SHY", "TIP", "AGG", "EMB", "MUB", "SHV"] as const;
export const ALL_FUNDS: readonly string[] = [...COMMODITY_FUNDS, ...CURRENCY_FUNDS, ...SECTOR_FUNDS, ...COUNTRY_FUNDS, ...BOND_FUNDS, ...OTHER_FUNDS];
