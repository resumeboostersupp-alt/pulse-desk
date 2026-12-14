// Small-company deals (smalldeals stage B, 2026-12-13; owner: "a tab that analyzes strategic investments in small
// companies ... target stocks between 0.01 cents and 5 bucks to start"). The band and the benchmark, one setting each.
// Pure.

/**
 * The price band. The owner wrote "0.01 cents"; it is read as $0.01 (a floor of $0.0001 would only add OTC shells, and
 * the site lists no OTC stock). Stocks the site lists only: US exchange-listed common stocks and ADRs from the Under
 * $10 wide list.
 */
export const BAND = Object.freeze({ min: 0.01, max: 5 });
export const BAND_WORDS = "$0.01 to $5, exchange-listed only";
export const BAND_NOTE =
  "The owner asked for stocks between 0.01 cents and 5 dollars; the band is read as $0.01 to $5.00. Only stocks listed on a US exchange are covered: the site has no over-the-counter listing.";

export function inBand(price: number | null | undefined, band: { min: number; max: number } = BAND): boolean {
  return typeof price === "number" && Number.isFinite(price) && price >= band.min && price <= band.max;
}

/** Where the sector is not known (about 62% of the band on 2026-12-11) the benchmark is the Russell 2000 fund. */
export const FALLBACK_BENCHMARK = "IWM";

/** Nasdaq sector words (the wide list's `sec`) to the SPDR sector fund; the same map as drivers.ts SECTOR_FUND. */
const SECTOR_FUND: Readonly<Record<string, string>> = {
  Technology: "XLK", "Health Care": "XLV", Finance: "XLF", Energy: "XLE", Industrials: "XLI", "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP", Utilities: "XLU", "Real Estate": "XLRE", Telecommunications: "XLC", "Basic Materials": "XLB",
};
const sectorFund = (sector: string | null | undefined): string | null => SECTOR_FUND[(sector ?? "").trim()] ?? null;

/** The fund a deal's return is measured against: its SPDR sector fund, else IWM. */
export function benchmarkFor(sector: string | null | undefined): { symbol: string; why: string } {
  const fund = sectorFund(sector);
  if (fund) return { symbol: fund, why: `its sector fund (${String(sector).trim()})` };
  return { symbol: FALLBACK_BENCHMARK, why: "the Russell 2000 fund: the company's sector is not stored" };
}

/** Every benchmark the recorder may need a close for. */
export const BENCHMARKS: readonly string[] = [FALLBACK_BENCHMARK, "XLK", "XLV", "XLF", "XLE", "XLI", "XLY", "XLP", "XLU", "XLRE", "XLC", "XLB"];
