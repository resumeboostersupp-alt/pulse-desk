// Options display round (2026-12-08): blank chain columns hidden with a reason, the chain read's time budget, signed
// figures with the true minus and no sign on a zero, the open-interest change line in words, and the paper market
// maker's market counts.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fmtSigned as signedNum, fmtSignedPct as signedPct, fmtUsd as signedUsd } from "../components/ui/format.ts";
import { allBlank } from "./table-columns.ts";
import { blankChainColumns, ladder } from "./options-chain.ts";
import { chainRead, notRead } from "./options-chain-read.ts";
import { oiChangeLine } from "./options-card.ts";
import { moneyText } from "./options-flow-detail.ts";
import { chipText, type AhRow } from "./after-hours.ts";
import { mmStatus } from "./bets-strategy.ts";
import { mmNote } from "./board.server.ts";
import type { LiveContract } from "./outside/alpaca-options.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const contract = (o: Partial<LiveContract>): LiveContract => ({ id: "SPY261208C00720000", expiry: "2026-12-08", type: "C", strike: 720, bid: 4.5, ask: 4.6, bidSize: 10, askSize: 10, quoteAt: 1, last: 4.55, lastSize: 1, lastAt: 1, volume: 100, prevClose: 4, iv: null, delta: null, gamma: null, theta: null, vega: null, openInterest: 700, openInterestDate: "2026-12-04", ...o });

test("signed figures: true minus, a plus on a rise, no sign on a figure that rounds to zero", () => {
  assert.equal(signedPct(-0.0004), "0.0%"); // was "DAX −0.0%"
  assert.equal(signedPct(0.0004), "0.0%");
  assert.equal(signedPct(-0.034), "−3.4%");
  assert.equal(signedPct(0.012, 2), "+1.20%");
  assert.equal(signedPct(null), "–");
  assert.equal(signedPct(Number.NaN, 1, "not known"), "not known");
  assert.equal(signedNum(-0.04, 1, " pts"), "0.0 pts");
  assert.equal(signedNum(2.5), "+2.5");
  assert.equal(signedUsd(-3.5e8), "−$350M"); // was "$-350.00M" on the gamma axis
  assert.equal(signedUsd(1.4e9), "$1.4B");
  assert.equal(signedUsd(0), "$0");
  assert.equal(moneyText(-3.5e8), "−$350.0M");
  assert.equal(moneyText(2.5e6), "$2.5M");
  const row = { s: "DAX", ref: 100, last: 99.96, lastAt: 0, leg: "post", move: -0.0004, postMove: null, mult: null, usual: null, bars: 1, iex: null, usualIexV: null, reason: null, news: null } as unknown as AhRow;
  assert.equal(chipText(row), "After hours 0.0%");
  // The files the audit named carry no hand-made "+"/"−" sign on a percent any more.
  for (const f of ["components/after-hours.tsx", "lib/after-hours.ts", "components/options-flow.tsx", "components/ticker-header.tsx", "lib/options-flow-detail.ts", "components/options-unusual.tsx"]) {
    assert.ok(!/\? "\+" : "−"\}\$\{Math\.abs\(x \* 100\)/.test(src(f)), `${f}: signed percent by hand`);
    assert.ok(!/`\$\$\{\(x \/ 1e6\)/.test(src(f)), `${f}: "$-350M" money by hand`);
  }
});

test("allBlank: an empty table hides nothing; a column of dashes is blank", () => {
  assert.equal(allBlank([], (x) => x), false);
  assert.equal(allBlank([{ a: null }, { a: Number.NaN }, { a: " " }], (r) => r.a), true);
  assert.equal(allBlank([{ a: null }, { a: 0 }], (r) => r.a), false);
});

test("chain columns blank on every row are left out, each with its reason", () => {
  // Expiry day: Alpaca gives no IV or greeks (seen live 2026-12-08 on SPY's Dec 8 expiry; Dec 18 carried them).
  const rows = ladder([contract({}), contract({ id: "SPY261208P00720000", type: "P" })], "2026-12-08");
  const today = blankChainColumns(rows, { expiry: "2026-12-08", today: "2026-12-08", marketOpen: true, oiNote: null });
  assert.deepEqual([...today.hidden].sort(), ["IV", "Γ", "Δ", "Θ", "V"].sort());
  assert.match(today.reasons.join(" "), /IV, Δ, Γ, Θ, V: Alpaca's indicative feed gives no implied volatility or greeks for contracts on their expiry day\./);
  // Before the open: no trade, no daily bar, no open interest read.
  const shut = ladder([contract({ last: null, lastAt: null, volume: 0, openInterest: null, iv: 0.2, delta: 0.5, gamma: 0.01, theta: -0.1, vega: 0.3 })], "2026-12-08");
  const pre = blankChainColumns(shut, { expiry: "2026-12-08", today: "2026-12-07", marketOpen: false, oiNote: "Open interest paused until 15:00 UTC after a 429 from paper-api.alpaca.markets." });
  assert.deepEqual([...pre.hidden].sort(), ["Last", "OI", "Vol"].sort());
  const words = pre.reasons.join(" ");
  assert.match(words, /Last: no contract in this expiry has a trade on the feed\./);
  assert.match(words, /Vol: nothing in this expiry has traded in today's session \(the market is closed/);
  assert.match(words, /OI: Open interest paused/);
  // A full row hides nothing.
  const full = ladder([contract({ iv: 0.2, delta: 0.5, gamma: 0.01, theta: -0.1, vega: 0.3 })], "2026-12-08");
  assert.equal(blankChainColumns(full, { expiry: "2026-12-08", today: "2026-12-08", marketOpen: true, oiNote: null }).hidden.size, 0);
  // The table renders the kept columns only, and says why the others are gone.
  const ui = src("components/options-chain.tsx");
  assert.ok(ui.includes("cols.map((h) =>") && ui.includes("Left out, blank on every row:"));
});

test("the chain read ends in data or 'Not read: <why>' within its budget", async () => {
  assert.equal(notRead("Alpaca did not answer."), "Not read: Alpaca did not answer.");
  assert.equal(notRead("Not read: x"), "Not read: x.");
  const slow = await chainRead(() => new Promise(() => undefined), 20);
  assert.equal(slow.view, null);
  assert.match(slow.unavailable ?? "", /^Not read: the server did not answer within 0 s/);
  const threw = await chainRead(() => Promise.reject(new Error("fetch failed")), 1000);
  assert.equal(threw.unavailable, "Not read: fetch failed.");
  const refused = await chainRead(() => Promise.resolve({ view: null, unavailable: "Alpaca listed no option expiries for SPY in the next 120 days." }), 1000);
  assert.equal(refused.unavailable, "Not read: Alpaca listed no option expiries for SPY in the next 120 days.");
  // The first read no longer waits for the box to be scrolled on screen (the audit saw "Loading the chain…" for good).
  const ui = src("components/options-chain.tsx");
  assert.ok(ui.includes("if (!onScreen && !first) return;"));
  assert.ok(ui.includes("chainRead(() => fetchChain("));
});

test("open-interest change line says it in words, never 'since –'", () => {
  const day = (iso: string) => (iso === "2026-12-08" ? "Dec 8" : "Dec 7");
  const item = (o: { strike: number; calls: number; puts: number }) => `$${o.strike} calls ${o.calls}`;
  assert.equal(oiChangeLine({ oiChange: null, oiChangeSince: null, day: "2026-12-08" }, day, item), "Change in open interest by strike: needs a second day's read; first read Dec 8.");
  assert.equal(oiChangeLine({ oiChange: [{ strike: 720, calls: 5, puts: 0 }], oiChangeSince: "2026-12-07", day: "2026-12-08" }, day, item), "Change by strike since Dec 7: $720 calls 5");
  assert.equal(oiChangeLine({ oiChange: [], oiChangeSince: "2026-12-07", day: "2026-12-08" }, day, item), "Change by strike since Dec 7: no change");
  assert.ok(!src("components/options-unusual.tsx").includes("needs a second day read"));
});

test("paper market maker: the fills' markets are counted apart from the settled markets", () => {
  // 92 fills in 7 markets, none settled: the store's `markets` (settled) is 0, which the board printed as "0 markets".
  const fills = Array.from({ length: 92 }, (_, i) => ({ venue: "kalshi", id: `M${i % 7}`, at: i, side: "bought yes" as const, price: 0.5 }));
  const s = mmStatus(fills, new Map(), 0);
  assert.equal(s.fills, 92);
  assert.equal(s.markets, 0);
  assert.equal(s.fillMarkets, 7);
  assert.equal(mmNote(s), "92 paper fills in 7 markets; none settled yet, so no result.");
  // A store written before fillMarkets existed names no market count beside the fills.
  assert.equal(mmNote({ fills: 92, settled: 0, markets: 0 }), "92 paper fills; none settled yet, so no result.");
  assert.equal(mmNote({ fills: 50, fillMarkets: 10, settled: 50, markets: 10, all: { n: 50, mean: 0.01, t: 0.5 } as never }), "50 paper fills in 10 markets; 50 settled in 10 markets; settled result per contract so far +1.00% (t 0.50).");
});
