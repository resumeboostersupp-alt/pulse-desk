// tests2: writes src/lib/tests2/under10-traded-results.ts from the two Actions runs' own output (registers
// 2026-12-29-tests2-under-ten-band-on-traded-prices and 2026-12-29-tests2-under-ten-same-close-on-traded-prices).
//   node research/tests/round2-under10-ts.mjs <traded-band.json> <its run id> <same-close.json> <its run id>
import { readFileSync, writeFileSync } from "node:fs";
const [bandFile, bandRun, closeFile, closeRun] = process.argv.slice(2);
const band = JSON.parse(readFileSync(bandFile, "utf8")), close = JSON.parse(readFileSync(closeFile, "utf8"));
if (!close.matchesPublished || !close.traded?.arms?.length) throw new Error("the same-close run did not give back the published figures first");
const { group, flags, stocks, withASplit, notInExport } = band;
const out = { band: { registerId: band.registerId, actionsRun: Number(bandRun), ranAt: band.ranAt, stocks, withASplit, notInExport, group, flags }, close: { registerId: close.registerId, actionsRun: Number(closeRun), ranAt: close.ranAt }, sameClose: close.traded, nextOpen: band.traded.m6, volMatched: band.traded.m7 };
writeFileSync(new URL("../../src/lib/tests2/under10-traded-results.ts", import.meta.url), `// Written by research/tests/round2-under10-ts.mjs from Actions runs ${bandRun} and ${closeRun}. Do not edit by hand.
// The two Under $10 history tests with the $1 to $10 group chosen on prices as they traded; read through under10-traded.ts.
export const under10TradedResults = ${JSON.stringify(out, null, 1)};
`);
