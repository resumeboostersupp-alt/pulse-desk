// What the site carries, by kind: how many rows the board lists, how many open in Find (search), the chart and the
// asset panel, and how many the free official list for that kind has. No network: counts only.
// Run: node --experimental-strip-types scripts/measure-asset-coverage.mjs
// (Live prices are measured by scripts/measure-board-load.mjs, which prices the board once.)
import { aliasImports } from "../src/lib/test-pglite.ts";

aliasImports();
const m = await import("../src/lib/market.functions.ts");
const { listedDirectory } = await import("../src/lib/listed-directory-data.ts");
const { cheapUniverse } = await import("../src/lib/cheap-universe-data.ts");
const { exchangeOfListing } = await import("../src/lib/world-exchanges.ts");
const { WORLD_BUILD_NOTES } = await import("../src/lib/world-listings-data.ts");

const items = m.wideBoardItems();
const count = (f) => items.filter(f).length;
const us = (i) => i.kind === "equity" && !exchangeOfListing(i.id);
const fundGroup = (i) => /fund|ETF/i.test(i.group ?? "") || /\bETF\b/.test(i.name);
const dirKind = (k) => listedDirectory.rows.filter((r) => r[3] === k).length;
const rows = [
  ["US stocks and ADRs", count((i) => us(i) && !fundGroup(i)), dirKind("s") + dirKind("a"), `${dirKind("s") + dirKind("a")} (Nasdaq Trader)`],
  ["US funds (ETFs)", count((i) => us(i) && fundGroup(i)), dirKind("f"), `${dirKind("f")} (Nasdaq Trader)`],
  ["Under $10 (cheap list, $100M+)", "Under $10 tab", cheapUniverse.markets.length, `${cheapUniverse.under10AtBuild} under $10 at build`],
  ["Canada (Toronto)", count((i) => i.kind === "equity" && exchangeOfListing(i.id)?.code === "TO"), count((i) => i.kind === "equity" && exchangeOfListing(i.id)?.code === "TO"), "TMX list of TSX issuers"],
  ["Other world listings", count((i) => i.kind === "equity" && exchangeOfListing(i.id) && exchangeOfListing(i.id).code !== "TO"), count((i) => i.kind === "equity" && exchangeOfListing(i.id) && exchangeOfListing(i.id).code !== "TO"), Object.entries(WORLD_BUILD_NOTES).map(([k, v]) => `${k} ${v.kept}/${v.read}`).join(" ")],
  ["Coins", count((i) => i.kind === "crypto"), "board + every Coinbase USD product", "Coinbase USD products + Kraken USD pairs"],
  ["Futures", count((i) => i.kind === "futures" && /=F$/.test(i.id)), count((i) => i.kind === "futures" && /=F$/.test(i.id)), "Yahoo front months"],
  ["Currencies", count((i) => i.kind === "fx"), count((i) => i.kind === "fx"), "Yahoo pairs"],
  ["Indexes", count((i) => i.group === "World stock indexes"), count((i) => i.group === "World stock indexes"), "Yahoo index levels"],
  ["Rates (Treasury yields)", count((i) => i.group === "Treasury yields"), count((i) => i.group === "Treasury yields"), "Cboe yield indexes"],
];
console.log("kind | on the board | opens in Find, chart and panel | official list");
for (const r of rows) console.log(r.join(" | "));
console.log(`board rows in all: ${items.length}`);
