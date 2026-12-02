import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COINGECKO_ENV,
  buildCapReads,
  coinsIn,
  levelIn,
  matchCapQuestion,
  parseGlobal,
  parseMarkets,
  readCoinGecko,
  resetCoinGecko,
} from "./coingecko.ts";
import type { OutsideQuestion } from "./types.ts";

// Shaped as CoinGecko's documented examples (https://docs.coingecko.com/v3.0.1/reference/crypto-global and
// /coins-markets); figures set by hand. No key was available, so nothing here is a captured live answer.
const GLOBAL = { data: { active_cryptocurrencies: 17000, total_market_cap: { btc: 34570737.2, eth: 1259418635.4, usd: 2621040321355.04 }, market_cap_percentage: { btc: 57.9539332566265, eth: 9.58227145398409, usdt: 7.223241338072757 }, updated_at: 1796220000 } };
const MARKETS = [
  { id: "bitcoin", symbol: "btc", name: "Bitcoin", current_price: 77671, market_cap: 1555886872303, market_cap_rank: 1, fully_diluted_valuation: 1555914058873, last_updated: "2026-12-02T14:49:21.599Z" },
  { id: "ethereum", symbol: "eth", name: "Ethereum", current_price: 2100, market_cap: 253000000000, market_cap_rank: 2, fully_diluted_valuation: 253000000000, last_updated: "2026-12-02T14:49:20.000Z" },
  { id: "tether", symbol: "usdt", name: "Tether", current_price: 1, market_cap: 189000000000, market_cap_rank: 3, fully_diluted_valuation: 189000000000, last_updated: "2026-12-02T14:49:00.000Z" },
  { id: "ripple", symbol: "xrp", name: "XRP", current_price: 1.9, market_cap: 114000000000, market_cap_rank: 4, fully_diluted_valuation: 190000000000, last_updated: "2026-12-02T14:49:00.000Z" },
  { id: "solana", symbol: "sol", name: "Solana", current_price: 140, market_cap: 76000000000, market_cap_rank: 6, fully_diluted_valuation: 86000000000, last_updated: "2026-12-02T14:49:00.000Z" },
  { id: "bitcoin-cash", symbol: "bch", name: "Bitcoin Cash", current_price: 400, market_cap: 8000000000, market_cap_rank: 20, fully_diluted_valuation: 8400000000, last_updated: "2026-12-02T14:49:00.000Z" },
  { id: "hyperliquid", symbol: "hype", name: "Hyperliquid", current_price: 30, market_cap: 10000000000, market_cap_rank: 14, fully_diluted_valuation: 30000000000, last_updated: "2026-12-02T14:49:00.000Z" },
  { id: "broken", symbol: "brk", name: "Broken", market_cap: null },
];
const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (title: string, over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title, category: "Crypto", closesAt: "2026-12-31T17:00:00Z", rules: "", outcomes: [{ label: "Yes", price: 0.5 }], ...over,
});

test("documented shapes parse; odd shapes give nothing", () => {
  const g = parseGlobal(GLOBAL)!;
  assert.equal(g.share.btc, 57.9539332566265);
  assert.equal(g.totalUsd, 2621040321355.04);
  assert.equal(g.updatedAt, 1796220000_000);
  assert.equal(parseGlobal({ status: { error_code: 429 } }), null);
  assert.equal(parseGlobal(null), null);
  const rows = parseMarkets(MARKETS);
  assert.equal(rows.length, 7);
  assert.equal(rows[3].name, "XRP");
  assert.deepEqual(parseMarkets({ error: "x" }), []);
});

test("which questions match", () => {
  assert.deepEqual(matchCapQuestion(q("Bitcoin dominance above 60% on December 31?")), { kind: "dominance", coin: "btc" });
  assert.deepEqual(matchCapQuestion(q("ETH dominance above 10% by end of year?")), { kind: "dominance", coin: "eth" });
  assert.deepEqual(matchCapQuestion(q("Total crypto market cap above $3T on December 31?")), { kind: "total" });
  assert.deepEqual(matchCapQuestion(q("Will ETH flip BTC in 2026?")), { kind: "flip" });
  assert.deepEqual(matchCapQuestion(q("Hyperliquid FDV above $50B on December 31?")), { kind: "fdv" });
  assert.deepEqual(matchCapQuestion(q("Solana market cap above $100B by December 31?")), { kind: "cap" });
  assert.deepEqual(matchCapQuestion(q("Will XRP be the #3 crypto by market cap?")), { kind: "cap" });
  assert.deepEqual(matchCapQuestion(q("Will Solana be top 5 on December 31?")), { kind: "rank" });
  // Must not match.
  assert.equal(matchCapQuestion(q("Bitcoin above $80,000 on December 5?")), null, "a price question");
  assert.equal(matchCapQuestion(q("Nvidia market cap above $5T?", { category: "Business" })), null, "a company");
  assert.equal(matchCapQuestion(q("Largest company by market cap on December 31?", { category: "Economics" })), null, "no crypto");
  assert.equal(matchCapQuestion(q("Will Strategy (MSTR) hold more bitcoin? market cap", { category: "Crypto" })), null);
  assert.equal(matchCapQuestion(q("Who will rank #1 on the Billboard Hot 100?", { category: "Culture" })), null);
  // "#3" alone is a rank question (the "#" sat inside a word-boundary group and never matched before).
  assert.deepEqual(matchCapQuestion(q("Will XRP be #3 on December 31?")), { kind: "rank" });
  // Must NOT match: a token that has not launched is not on CoinGecko's list, so any coin found is the wrong one.
  assert.equal(matchCapQuestion(q("MegaETH FDV above $2B one day after launch?")), null, "pre-launch FDV");
  assert.equal(matchCapQuestion(q("Will the Solana airdrop token FDV top $1B?")), null, "airdrop");
  assert.equal(matchCapQuestion(q("Hyperliquid FDV above $50B at TGE?")), null, "TGE");
});

test("must NOT attach a coin's figure to the wrong question", () => {
  const rows = parseMarkets([
    ...MARKETS,
    { id: "story-2", symbol: "ip", name: "Story", current_price: 3, market_cap: 1e9, market_cap_rank: 90, fully_diluted_valuation: 3e9, last_updated: "2026-12-02T14:49:00.000Z" },
    { id: "flow", symbol: "flow", name: "Flow", current_price: 0.5, market_cap: 8e8, market_cap_rank: 110, fully_diluted_valuation: 8e8, last_updated: "2026-12-02T14:49:00.000Z" },
  ]);
  // Ordinary lower-case words that are also coin names are not coins.
  assert.deepEqual(coinsIn("Will the crypto story end with a top 10 market cap flow?", rows).map((r) => r.id), []);
  assert.deepEqual(coinsIn("Will Story market cap pass $2B?", rows).map((r) => r.id), ["story-2"]);
  // "ETH" inside another token's name is not Ether.
  assert.deepEqual(coinsIn("Will MegaETH market cap pass $2B?", rows).map((r) => r.id), []);
  assert.deepEqual(
    buildCapReads(q("Will MegaETH market cap pass $2B?"), { kind: "cap" }, null, rows, NOW),
    [],
    "no read for a coin the list does not hold",
  );
});

test("coins named in a title", () => {
  const rows = parseMarkets(MARKETS);
  assert.deepEqual(coinsIn("Will ETH flip BTC in 2026?", rows).map((r) => r.id), ["ethereum", "bitcoin"]);
  assert.deepEqual(coinsIn("Will Bitcoin Cash market cap pass $10B?", rows).map((r) => r.id), ["bitcoin-cash"]);
  assert.deepEqual(coinsIn("Will $SOL market cap pass $100B?", rows).map((r) => r.id), ["solana"]);
  assert.deepEqual(coinsIn("Will the sol market cap rise?", rows).map((r) => r.id), [], "a lower-case ticker is a word");
  assert.equal(levelIn("Solana market cap above $100B?"), 1e11);
  assert.equal(levelIn("Total crypto market cap above $3T?"), 3e12);
  assert.equal(levelIn("Bitcoin dominance above 60%?"), null);
});

test("reads: dominance, total, coin value with its level, flip; never a chance", () => {
  const g = parseGlobal(GLOBAL);
  const rows = parseMarkets(MARKETS);
  const dom = buildCapReads(q("Bitcoin dominance above 60% on December 31?"), { kind: "dominance", coin: "btc" }, g, rows, NOW);
  assert.equal(dom.length, 1);
  assert.equal(dom[0].value, "57.95%");
  assert.match(dom[0].detail, /below the question's 60\.00% by 2\.05 points/);
  assert.equal(dom[0].url, "https://www.coingecko.com/en/global-charts");
  const tot = buildCapReads(q("Total crypto market cap above $3T on December 31?"), { kind: "total" }, g, rows, NOW);
  assert.match(tot[0].detail, /below the question's level of \$3\.00 trillion by 12\.6%/);
  const sol = buildCapReads(q("Solana market cap above $100B by December 31?"), { kind: "cap" }, null, rows, NOW);
  assert.equal(sol.length, 1);
  assert.equal(sol[0].value, "$76.0 billion, #6; fully diluted $86.0 billion");
  assert.match(sol[0].detail, /below the question's level of \$100 billion by 24\.0%/);
  assert.equal(sol[0].url, "https://www.coingecko.com/en/coins/solana");
  const fdv = buildCapReads(q("Hyperliquid FDV above $50B on December 31?"), { kind: "fdv" }, null, rows, NOW);
  assert.match(fdv[0].detail, /below the question's level of \$50\.0 billion by 40\.0%/);
  const flip = buildCapReads(q("Will ETH flip BTC in 2026?"), { kind: "flip" }, null, rows, NOW);
  assert.equal(flip.length, 3);
  assert.match(flip[2].value, /^16\.3% of Bitcoin's market value$/);
  for (const r of [...dom, ...tot, ...sol, ...fdv, ...flip]) {
    assert.equal(r.chance, undefined);
    assert.equal(r.source, "CoinGecko");
    assert.ok(r.url.startsWith("https://www.coingecko.com/"));
  }
  assert.deepEqual(buildCapReads(q("Will Dogecoin market cap pass $50B?"), { kind: "cap" }, null, rows, NOW), [], "a coin outside the list");
});

test("no key: nothing asked; with a key: header only, shared cache, stop on 429", async () => {
  const real = globalThis.fetch;
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  let status = 200;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, init });
    return new Response(JSON.stringify(url.includes("/global") ? GLOBAL : MARKETS), { status });
  }) as typeof fetch;
  try {
    resetCoinGecko();
    delete process.env[COINGECKO_ENV];
    assert.deepEqual(await readCoinGecko(q("Bitcoin dominance above 60% on December 31?"), NOW), []);
    assert.equal(seen.length, 0);
    process.env[COINGECKO_ENV] = "fake-cg-key";
    const a = await readCoinGecko(q("Bitcoin dominance above 60% on December 31?"), NOW);
    const b = await readCoinGecko(q("Solana market cap above $100B by December 31?"), NOW);
    const c = await readCoinGecko(q("Will ETH flip BTC in 2026?"), NOW + 60_000);
    assert.equal(a.length, 1);
    assert.equal(b.length, 1);
    assert.equal(c.length, 3);
    assert.equal(seen.length, 2);
    for (const s of seen) {
      assert.ok(!s.url.includes("fake-cg-key"));
      assert.equal((s.init?.headers as Record<string, string>)["x-cg-demo-api-key"], "fake-cg-key");
    }
    assert.ok(!JSON.stringify([a, b, c]).includes("fake-cg-key"));
    resetCoinGecko();
    status = 429;
    assert.deepEqual(await readCoinGecko(q("Bitcoin dominance above 60% on December 31?"), NOW), []);
    const n = seen.length;
    status = 200;
    assert.deepEqual(await readCoinGecko(q("Solana market cap above $100B by December 31?"), NOW), []);
    assert.equal(seen.length, n);
  } finally {
    globalThis.fetch = real;
    delete process.env[COINGECKO_ENV];
    resetCoinGecko();
  }
});
