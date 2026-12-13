// Writes data/commodity-companies.json from src/lib/commodity-companies-data.ts (the hand-made, dated source).
// Run: node --experimental-strip-types scripts/write-commodity-companies.mjs
// A test (src/lib/commodity-companies.test.ts) fails when the two differ, so the JSON cannot drift.
import { writeFileSync } from "node:fs";
import { BENCHMARK_FUNDS, COMMODITY_COMPANIES, COMPANIES_CHECKED } from "../src/lib/commodity-companies-data.ts";

export const companiesJson = () =>
  JSON.stringify(
    {
      about:
        "Which listed companies are tied to each commodity, by role. Hand-made and dated. 'basis' is one line on the company's principal business; it has NOT been checked against the company's own 10-K (filing: null), no SIC code is typed by hand (sic: null) and no revenue share is given unless a filing states one (revenueShare: null). Roles: producer, services, royalty, shipper, substitute, fund, hurt (a heavy buyer). Purity: pure, mostly, diversified. Not advice.",
      checked: COMPANIES_CHECKED,
      benchmarkFunds: BENCHMARK_FUNDS,
      groups: COMMODITY_COMPANIES,
    },
    null,
    1,
  ) + "\n";

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "\u0000")) {
  writeFileSync(new URL("../data/commodity-companies.json", import.meta.url), companiesJson());
  console.log(`data/commodity-companies.json: ${COMMODITY_COMPANIES.length} groups, ${COMMODITY_COMPANIES.reduce((s, g) => s + g.links.length, 0)} links`);
}
