// etherscan1 (owner 2026-12-20: "for etherscan - this is for personal use so please add"): the Etherscan reader end to
// end against a fake host (no outside request): no key, key present, a 429 and a rate-limit answer (stop, paused a
// day), a bad answer (the last good copy kept), the site marked commercial, and the wiring. Dates are relative to the
// clock, so the suite passes on any day.
//
//   node --experimental-strip-types --test src/lib/outside/etherscan.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, memory, status } from "../__fixtures__/free-feeds/kit.ts";
import { QUOTA_RULES } from "../ingest/quota.ts";
import { KEYED_SOURCES, judgeQuotas } from "../api-quotas.ts";
import { ruleFor } from "../feed-classes.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { FEED_MAX_AGE_HOURS } from "../source-watch.ts";
import { CONNECTIONS, KEYED } from "../connections.ts";
import { WARM_JOBS } from "../feed-warm.server.ts";
import { FEED_SOURCES } from "../feed-sources.ts";
import { keyHealth5, s5ById } from "../sources5/catalog.ts";
import * as P from "../etherscan/parse.ts";
import { ES_JOBS, ES_KEYS, ES_TERMS_OFF, etherscanReaders, etherscanView, loadEtherscanChain, loadEtherscanStables, warmEtherscan } from "../etherscan.server.ts";

const NOW = Date.now();
const HOUR = 3_600_000;
const SECRET = "ES_TESTONLY_etherscan1_abcdef"; // a made-up value for the test. secret-scan: ignore
const KEY = { ETHERSCAN_API_KEY: SECRET };
const noDb = (() => {
  throw new Error("a switched-off reader may not read the database");
}) as never;

const ok = (result: unknown) => ({ status: "1", message: "OK", result });
const GAS = ok({ LastBlock: "21000000", SafeGasPrice: "0.8", ProposeGasPrice: "1.1", FastGasPrice: "2.5", suggestBaseFee: "0.75", gasUsedRatio: "0.4,0.5" });
// 120,500,000 ETH issued, 2,400,000 staking, 4,600,000 burnt: supply 118,300,000 ETH.
const wei = (eth: number) => `${BigInt(eth) * 10n ** 18n}`;
const supplyAnswer = (burnt: number) => ok({ EthSupply: wei(120_500_000), Eth2Staking: wei(2_400_000), BurntFees: wei(burnt), WithdrawnTotal: wei(1_000_000) });
const hex = (n: number) => `0x${n.toString(16)}`;
const amount = (usd: number) => `0x${(BigInt(Math.round(usd * 1e6))).toString(16).padStart(64, "0")}`;
const log = (address: string, usd: number, secAgo: number, i: number) => ({ address, topics: [], data: amount(usd), blockNumber: hex(21_000_000 - i), timeStamp: hex(Math.floor(NOW / 1000) - secAgo), transactionHash: `0x${String(i).padStart(64, "a")}` });

/** A fake Etherscan by query: the ask's action and topic decide the answer. */
function etherscan(over: Partial<Record<"gas" | "supply" | "block" | "usdcMint" | "usdcBurn" | "usdtMint" | "usdtBurn", unknown>> = {}) {
  return fakeFetch([[/api\.etherscan\.io/, (url: string) => {
    const q = new URL(url).searchParams;
    const a = q.get("action");
    let body: unknown;
    if (a === "gasoracle") body = over.gas ?? GAS;
    else if (a === "ethsupply2") body = over.supply ?? supplyAnswer(4_600_000);
    else if (a === "getblocknobytime") body = over.block ?? ok("20992800");
    else if (a === "getLogs") {
      const t0 = q.get("topic0");
      if (t0 === P.ISSUE_TOPIC) body = over.usdtMint ?? ok([log(P.USDT, 250_000_000, 3600, 1)]);
      else if (t0 === P.REDEEM_TOPIC) body = over.usdtBurn ?? { status: "0", message: "No records found", result: [] };
      else if (q.get("topic1")) body = over.usdcMint ?? ok([log(P.USDC, 5_000_000, 7200, 2), log(P.USDC, 20_000, 600, 3)]);
      else body = over.usdcBurn ?? ok([log(P.USDC, 1_500_000, 9000, 4)]);
    }
    return new Response(JSON.stringify(body ?? {}), { status: 200 });
  }]]);
}

// ------------------------------------------------------------------ catalog and wiring
test("catalog and wiring: off until ETHERSCAN_API_KEY, one host, a cap at 60% of the free plan, a quota line, warmed rules, a lane host, a connection and a sign-up row", () => {
  const s = s5ById("etherscan")!;
  assert.equal(s.verdict, "off");
  assert.equal(s.host, "api.etherscan.io");
  assert.equal(s.credit, "Powered by Etherscan.io APIs");
  assert.deepEqual(s.keys, [ES_KEYS.chain, ES_KEYS.stables]);
  const rule = QUOTA_RULES.etherscan;
  // Free plan: 3 a second (180 a minute) and 100,000 a day; the site stops at about 60% of each.
  assert.ok(rule.perMinute! <= 0.6 * 180 && rule.perDay! <= 0.6 * 100_000, "cap at about 60%");
  assert.ok(KEYED_SOURCES.some((k) => k.id === "etherscan" && k.env[0] === "ETHERSCAN_API_KEY" && k.hosts.includes("api.etherscan.io")));
  assert.ok(STEP_PLAN["warm feeds"].hosts.includes("api.etherscan.io"));
  assert.ok(CONNECTIONS.some((c) => c.host === "api.etherscan.io" && c.needsKey === "ETHERSCAN_API_KEY"));
  assert.ok(KEYED.some((k) => k.env === "ETHERSCAN_API_KEY"));
  assert.ok(WARM_JOBS.etherscan, "its own warm job");
  for (const k of s.keys!) {
    assert.equal(ruleFor(k)?.cls, "warmed", k);
    assert.equal(ruleFor(k)?.job, "etherscan", k);
    assert.ok(FEED_MAX_AGE_HOURS[k] > 0, `${k} age limit`);
    assert.ok(ES_JOBS.some((j) => j.key === k), `${k} job`);
    assert.match(FEED_SOURCES[k.replace(/^feed:/, "")], /Etherscan/);
  }
  // A day's requests when on: 2 every 30 minutes and 5 every 3 hours.
  assert.equal(2 * 48 + 5 * 8, 136);
  assert.ok(136 < rule.perDay!);
  const lines = judgeQuotas({ hour: {}, day: {}, month: {} }, () => false);
  assert.match(lines.find((l) => l.id === "etherscan")!.text, /no key set/);
  const h = keyHealth5(KEY).find((x) => x.id === "etherscan")!;
  assert.equal(h.keyFound, true);
  assert.ok(!JSON.stringify(h).includes(SECRET));
  assert.match(keyHealth5({}).find((x) => x.id === "etherscan")!.line, /no key set: save ETHERSCAN_API_KEY/);
});

// ------------------------------------------------------------------ parsers
test("parsers: Etherscan's three answer kinds, gas in order, supply in Ether, the day's burn from kept samples, mints and burns by coin", () => {
  assert.equal(P.esAnswer(GAS).kind, "ok");
  assert.equal(P.esAnswer({ status: "0", message: "No records found", result: [] }).kind, "empty");
  assert.equal(P.esAnswer({ status: "0", message: "NOTOK", result: "Max calls per sec rate limit reached (3/sec)" }).kind, "limited");
  assert.equal(P.esAnswer({ status: "0", message: "NOTOK", result: "Max daily rate limit reached." }).kind, "limited");
  assert.equal(P.esAnswer({ status: "0", message: "NOTOK", result: "Invalid API Key" }).kind, "bad");
  assert.equal(P.esAnswer("<html>").kind, "bad");
  assert.deepEqual(P.parseGas((GAS as { result: unknown }).result), { safe: 0.8, propose: 1.1, fast: 2.5, baseFee: 0.75, block: 21_000_000 });
  assert.equal(P.parseGas({ SafeGasPrice: "5", ProposeGasPrice: "2", FastGasPrice: "9" }), null, "out of order");
  assert.equal(P.parseGas({ SafeGasPrice: "x" }), null);
  const sup = P.parseSupply((supplyAnswer(4_600_000) as { result: unknown }).result)!;
  assert.equal(sup.supplyEth, 118_300_000);
  assert.equal(P.parseSupply({ EthSupply: "12", Eth2Staking: "0", BurntFees: "0" }), null, "outside 90M to 150M ETH");
  const s0 = { at: NOW - 24 * HOUR, supplyEth: 118_300_000, burntEth: 4_600_000, stakingEth: 2_400_000 };
  const s1 = { at: NOW, supplyEth: 118_300_500, burntEth: 4_601_000, stakingEth: 2_401_500 };
  assert.deepEqual(P.dayChange([s0, s1]), { hours: 24, burntEth: 1000, netEth: 500, issuedEth: 1500 });
  assert.equal(P.dayChange([{ ...s0, at: NOW - 3 * HOUR }, s1]), null, "no sample about a day back");
  assert.equal(P.keepSamples([{ ...s0, at: NOW - 40 * HOUR }, s0], s1).length, 2, "older than 36 hours dropped");
  assert.equal(P.keepSamples([{ ...s0, at: NOW - 5 * 60_000 }], s1).length, 1, "one sample per 20 minutes");
  const ask = P.STABLE_ASKS[0];
  const evs = P.parseLogs([log(P.USDC, 5_000_000, 60, 1), { address: P.USDT, data: "0x1" }, { address: P.USDC, data: "zz" }], ask)!;
  assert.equal(evs.length, 1);
  assert.equal(evs[0].usd, 5_000_000);
  assert.equal(P.parseLogs("Error!", ask), null);
  const day = P.stablesDay([...evs, { ...evs[0], side: "burn", usd: 2_000_000 }], 1, new Date(NOW).toISOString(), new Set(["USDT:mint"]));
  assert.deepEqual(day.coins.map((c) => [c.coin, c.minted, c.burnt, c.net, c.full]), [["USDT", 0, 0, 0, false], ["USDC", 5_000_000, 2_000_000, 3_000_000, true]]);
  assert.equal(day.large.length, 2);
  // The key is only ever in the request address, as its last parameter.
  assert.match(P.gasUrl("K123"), /^https:\/\/api\.etherscan\.io\/v2\/api\?chainid=1&module=gastracker&action=gasoracle&apikey=K123$/);
});

// ------------------------------------------------------------------ the readers
test("no key: no request and no database read; Data status's line names the key; the warm step reports it off", async () => {
  const { fetch, calls } = fakeFetch([[/./, {}]]);
  for (const load of [loadEtherscanChain, loadEtherscanStables]) {
    const v = await load({ fetch, sql: noDb, env: {}, now: NOW, nonCommercial: true });
    assert.equal(v.data, null);
    assert.match(v.off ?? "", /save ETHERSCAN_API_KEY/);
  }
  const note = await warmEtherscan(Date.now() + 60_000, { fetch, sql: noDb, env: {}, now: NOW, nonCommercial: true });
  assert.match(note, /Etherscan gas and supply off \(no key\).*Etherscan stablecoin mints and burns off \(no key\)/);
  assert.equal(calls.length, 0);
});

test("the site marked commercial: off even with a key, no request", async () => {
  const { fetch, calls } = fakeFetch([[/./, {}]]);
  const v = await loadEtherscanChain({ fetch, sql: noDb, env: KEY, now: NOW, nonCommercial: false });
  assert.equal(v.off, ES_TERMS_OFF);
  assert.equal(calls.length, 0);
});

test("key present: gas and supply in two requests to its own host, the key only in the address; the day's burn after a day of reads; the page view holds no key", async () => {
  const sql = await memory();
  const { fetch, calls } = etherscan();
  const deps = { fetch, sql, env: KEY, gapMs: 0, nonCommercial: true };
  const a = await loadEtherscanChain({ ...deps, now: NOW - 24 * HOUR });
  assert.equal(calls.length, 2);
  assert.deepEqual([...new Set(calls.map((c) => new URL(c.url).host))], ["api.etherscan.io"]);
  for (const c of calls) {
    assert.equal(new URL(c.url).searchParams.get("apikey"), SECRET);
    assert.ok(!JSON.stringify(c.headers).includes(SECRET), "never in a header");
  }
  const row = a.data!.rows[0];
  assert.equal(row.gas!.fast, 2.5);
  assert.equal(row.supply!.supplyEth, 118_300_000);
  assert.equal(row.day, null, "one sample: no day yet");
  // A day later the burnt total is 1,200 ETH higher.
  const after = etherscan({ supply: supplyAnswer(4_601_200) });
  const b = await loadEtherscanChain({ ...deps, fetch: after.fetch, now: NOW });
  assert.equal(b.data!.rows[0].day!.burntEth, 1200);
  assert.equal(b.data!.rows[0].day!.netEth, -1200);
  const view = await etherscanView({ sql, env: KEY, now: NOW, nonCommercial: true });
  assert.equal(view.chain.data!.gas!.propose, 1.1);
  assert.ok(!("samples" in (view.chain.data as object)), "samples stay server-side");
  assert.ok(!JSON.stringify(view).includes(SECRET));
});

test("key present: stablecoin mints and burns from the first block of the last day, four log asks, large ones listed", async () => {
  const sql = await memory();
  const { fetch, calls } = etherscan();
  const v = await loadEtherscanStables({ fetch, sql, env: KEY, now: NOW, gapMs: 0, nonCommercial: true });
  assert.equal(calls.length, 5);
  const first = new URL(calls[0].url).searchParams;
  assert.equal(first.get("action"), "getblocknobytime");
  assert.ok(Math.abs(Number(first.get("timestamp")) - Math.floor((NOW - 24 * HOUR) / 1000)) <= 1);
  for (const c of calls.slice(1)) assert.equal(new URL(c.url).searchParams.get("fromBlock"), "20992800");
  const d = v.data!.rows[0];
  assert.deepEqual(d.coins.map((c) => [c.coin, c.minted, c.burnt]), [["USDT", 250_000_000, 0], ["USDC", 5_020_000, 1_500_000]]);
  assert.deepEqual(d.large.map((e) => [e.coin, e.side, e.usd]), [["USDT", "mint", 250_000_000], ["USDC", "mint", 5_000_000], ["USDC", "burn", 1_500_000]]);
});

test("a 429, and Etherscan's own rate-limit answer: the read stops at once, asks no other host and is paused for a day", async () => {
  for (const make of [() => fakeFetch([[/./, status(429)]]), () => etherscan({ gas: { status: "0", message: "NOTOK", result: "Max daily rate limit reached." } })]) {
    const sql = await memory();
    const { fetch, calls } = make();
    const deps = { fetch, sql, env: KEY, gapMs: 0, nonCommercial: true };
    const v = await loadEtherscanChain({ ...deps, now: NOW });
    assert.match(v.note ?? "", /turned a request down/);
    assert.equal(calls.length, 1, "one request, then stopped");
    assert.deepEqual([...new Set(calls.map((c) => new URL(c.url).host))], ["api.etherscan.io"]);
    await loadEtherscanChain({ ...deps, now: NOW + 3 * HOUR });
    assert.equal(calls.length, 1, "paused for a day");
    const later = await loadEtherscanChain({ ...deps, now: NOW + 3 * HOUR });
    assert.match(later.note ?? "", /not asking it again for a day/);
  }
});

test("a bad answer keeps the last good copy: an invalid key, a page that is not JSON, a part-read day of mints", async () => {
  const sql = await memory();
  const good = etherscan();
  const deps = { sql, env: KEY, gapMs: 0, nonCommercial: true };
  await loadEtherscanChain({ ...deps, fetch: good.fetch, now: NOW });
  await loadEtherscanStables({ ...deps, fetch: good.fetch, now: NOW });
  const bad = etherscan({ gas: { status: "0", message: "NOTOK", result: "Invalid API Key" }, supply: "<html>", usdtBurn: { status: "0", message: "NOTOK", result: "Error! Invalid block range" } });
  const c = await loadEtherscanChain({ ...deps, fetch: bad.fetch, now: NOW + HOUR });
  assert.match(c.note ?? "", /could not be read just now; the figures below are the last ones read/);
  assert.equal(c.data!.rows[0].gas!.fast, 2.5);
  const s = await loadEtherscanStables({ ...deps, fetch: bad.fetch, now: NOW + 4 * HOUR });
  assert.match(s.note ?? "", /last ones read/);
  assert.equal(s.data!.rows[0].coins[0].minted, 250_000_000, "a day with one ask unanswered is not kept");
  // Health: names and states only.
  const h = await etherscanReaders({ sql, env: KEY, now: NOW + 4 * HOUR, nonCommercial: true });
  assert.deepEqual(h.map((r) => r.name), ES_JOBS.map((j) => j.name));
  assert.ok(!JSON.stringify(h).includes(SECRET));
  const off = await etherscanReaders({ sql, env: {}, now: NOW, nonCommercial: true });
  assert.ok(off.every((r) => r.state === "off: no key set"));
});
