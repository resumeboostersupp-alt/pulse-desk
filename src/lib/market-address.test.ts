// The market an address asks for (dataaudit W15).
//
//   node --experimental-strip-types --test src/lib/market-address.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { askedMarket, kindOfSymbol, marketHref, matchesAddress, shortAddressTarget } from "./market-address.ts";

test("the address names the market to open, and SPY is never a match for another symbol", () => {
  assert.deepEqual(askedMarket("?tab=markets&s=ECVT"), { id: "ECVT", symbol: "ECVT", name: "ECVT", kind: "equity", price: 0, change: 0 });
  assert.equal(askedMarket("?tab=markets&s=BTC-USD&k=crypto&n=Bitcoin")?.kind, "crypto");
  assert.equal(askedMarket("?tab=markets&s=BTC-USD&k=crypto&n=Bitcoin")?.name, "Bitcoin");
  assert.equal(askedMarket("", "/s/ECVT")?.id, "ECVT");
  assert.equal(askedMarket("?tab=markets"), null);
  assert.equal(askedMarket("?s=%3Cscript%3E"), null);
  assert.equal(matchesAddress("SPY", "?tab=markets&s=ECVT"), false, "the page drew SPY for this address once");
  assert.equal(matchesAddress("ECVT", "?tab=markets&s=ECVT"), true);
  assert.equal(matchesAddress("SPY", "?tab=markets"), true);
  assert.equal(matchesAddress(null, "?tab=markets&s=ECVT"), false);
});

test("a symbol's own shape names its kind when the address does not (debugall B2)", () => {
  // /s/CL=F used to open crude oil as a stock ("Next earnings", an earnings-growth line on a futures page).
  assert.equal(kindOfSymbol("CL=F"), "futures");
  assert.equal(kindOfSymbol("EURUSD=X"), "fx");
  assert.equal(kindOfSymbol("BTC-USD"), "crypto");
  assert.equal(kindOfSymbol("AAPL"), "equity");
  assert.equal(kindOfSymbol("^GSPC"), "futures", "dataaudit2 W2: an index is filed with the futures, never as a stock");
  assert.equal(kindOfSymbol("BRK-B"), "equity");
  assert.equal(askedMarket("?tab=markets&s=CL%3DF")?.kind, "futures");
  assert.equal(askedMarket("", "/s/EURUSD%3DX")?.kind, "fx");
  assert.equal(askedMarket("?tab=markets&s=CL%3DF&k=equity")?.kind, "equity", "an explicit kind still wins");
});

test("every market link the site builds is the long address with its kind, never a /s/^ path that loops (debugall B1)", () => {
  // /s/^GSPC answered 307 to itself forever: My desk's pinned indexes were dead links.
  assert.equal(marketHref("^GSPC"), "/?tab=markets&s=%5EGSPC&k=futures");
  assert.equal(marketHref("CL=F"), "/?tab=markets&s=CL%3DF&k=futures");
  assert.equal(marketHref("BTC-USD"), "/?tab=markets&s=BTC-USD&k=crypto");
  assert.equal(marketHref("AAPL", "fx"), "/?tab=markets&s=AAPL&k=fx");
  for (const s of ["^GSPC", "^VIX", "CL=F", "EURUSD=X", "BTC-USD", "AAPL", "BRK.B"]) {
    const a = askedMarket(new URL(marketHref(s), "https://x.example").search);
    assert.equal(a?.id, s, `${s} round-trips`);
    assert.equal(a?.kind, kindOfSymbol(s));
  }
  assert.equal(shortAddressTarget("^gspc"), "/?tab=markets&s=%5EGSPC&k=futures");
  assert.equal(shortAddressTarget("cl=f"), "/?tab=markets&s=CL%3DF&k=futures");
  assert.equal(shortAddressTarget("<x>"), "/?tab=markets&s=X&k=equity");
  assert.equal(shortAddressTarget(""), "/");
});

test("no component links a market through /s/ (debugall B1)", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../components/", import.meta.url);
  const offenders = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx")).filter((f) => /href=\{`\/s\/\$\{/.test(readFileSync(new URL(f, dir), "utf8")));
  assert.deepEqual(offenders, []);
});

test("dataaudit2 W2: every index, yield and board currency pair opens with its own kind, never as a stock", async () => {
  const { WORLD_INDEXES, TREASURY_YIELDS, ADDED_FX } = await import("./market-lists.ts");
  for (const x of [...WORLD_INDEXES, ...TREASURY_YIELDS]) assert.equal(kindOfSymbol(x.id), "futures", x.id);
  for (const id of ["EURUSD", "USDJPY", "GBPUSD", "AUDUSD", "USDCHF", "USDCAD", "NZDUSD", ...ADDED_FX.map((x) => x.id)]) assert.equal(kindOfSymbol(id), "fx", id);
  assert.equal(askedMarket("?tab=markets&s=%5EVIX")?.kind, "futures");
  // Stocks keep theirs, including six-letter-looking ones that are not two currency codes.
  for (const s of ["AAPL", "GOOGL", "BRK-B", "BRK.B", "SHOP.TO", "RY.TO", "USDX", "EURN"]) assert.equal(kindOfSymbol(s), "equity", s);
  assert.equal(kindOfSymbol("eurusd"), "fx");
});
