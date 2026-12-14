// "What's pushing this coin": the ten crypto price drivers as cards on every coin page, pure (owner 2026-12-06,
// pasted research: "factor it into each crypto symbol"). No network, no database: the loaders are in
// crypto-drivers.server.ts. Every reading carries its source and read time, "–" with the reason when missing
// ("paid data only" where no free source exists), and each card names its register tag (passed / no edge /
// inconclusive / untested). The outlook line shows a chance of rise or a range only for an arm and horizon that passed
// 2026-12-07-crypto-drivers-history (crypto-drivers-results.ts); otherwise "No tested edge". Nothing here is advice.
import { pctPlace } from "./ordinal.ts";
import { HORIZONS, WEIGHTS, combo4, type ArmADrivers, type CryptoDriversResults, type Feature, type Forecast, type Horizon } from "./crypto-drivers.ts";
import { fmtSignedPct } from "../components/ui/format.ts";
import { signedFixed } from "./signed-text.ts";
import { signedMinus } from "./signed-text.ts";

export const DASH = "–";
export const PAID = "paid data only";
export const CONTEXT = "Untested — shown as context, not used in any score.";
export const TABLES_CHECKED = "2026-12-06";

// ------------------------------------------------------------------ cited tables

/**
 * Each coin's main code repository on GitHub, for the developer-activity reading (weekly commits from the public
 * stats/commit_activity endpoint, at most one read a day per coin). Checked 2026-12-06 against each project's own site
 * or docs. A coin not listed has no single public main repository (memes, closed-source chains): "–" with that reason.
 */
export const COIN_REPOS: Readonly<Record<string, { repo: string; note: string }>> = {
  BTC: { repo: "bitcoin/bitcoin", note: "Bitcoin Core (bitcoin.org)" },
  ETH: { repo: "ethereum/go-ethereum", note: "Geth, the largest execution client (ethereum.org); one of several clients" },
  SOL: { repo: "anza-xyz/agave", note: "Agave validator (solana.com/docs); one of several clients" },
  XRP: { repo: "XRPLF/rippled", note: "XRP Ledger server (xrpl.org)" },
  BNB: { repo: "bnb-chain/bsc", note: "BNB Smart Chain client (bnbchain.org)" },
  DOGE: { repo: "dogecoin/dogecoin", note: "Dogecoin Core (dogecoin.com)" },
  LINK: { repo: "smartcontractkit/chainlink", note: "Chainlink node (chain.link)" },
  ADA: { repo: "IntersectMBO/cardano-node", note: "Cardano node (cardano.org)" },
  AVAX: { repo: "ava-labs/avalanchego", note: "AvalancheGo (avax.network)" },
  DOT: { repo: "paritytech/polkadot-sdk", note: "Polkadot SDK (polkadot.com)" },
  LTC: { repo: "litecoin-project/litecoin", note: "Litecoin Core (litecoin.org)" },
  UNI: { repo: "Uniswap/v4-core", note: "Uniswap v4 contracts (uniswap.org)" },
  ATOM: { repo: "cosmos/gaia", note: "Cosmos Hub node (cosmos.network)" },
  NEAR: { repo: "near/nearcore", note: "NEAR node (near.org)" },
  APT: { repo: "aptos-labs/aptos-core", note: "Aptos node (aptosfoundation.org)" },
  SUI: { repo: "MystenLabs/sui", note: "Sui (sui.io)" },
  TON: { repo: "ton-blockchain/ton", note: "TON node (ton.org)" },
  ZEC: { repo: "ZcashFoundation/zebra", note: "Zebra node (zfnd.org)" },
  XLM: { repo: "stellar/stellar-core", note: "Stellar Core (stellar.org)" },
  HBAR: { repo: "hiero-ledger/hiero-consensus-node", note: "Hedera consensus node, moved to the Hiero project (hedera.com)" },
  ALGO: { repo: "algorand/go-algorand", note: "Algorand node (algorand.co)" },
  ICP: { repo: "dfinity/ic", note: "Internet Computer (internetcomputer.org)" },
  FIL: { repo: "filecoin-project/lotus", note: "Lotus node (filecoin.io)" },
  AAVE: { repo: "aave-dao/aave-v3-origin", note: "Aave v3 contracts (aave.com)" },
  TAO: { repo: "opentensor/subtensor", note: "Bittensor chain (bittensor.com)" },
  ARB: { repo: "OffchainLabs/nitro", note: "Arbitrum Nitro (arbitrum.io)" },
  POL: { repo: "0xPolygon/bor", note: "Polygon PoS client (polygon.technology)" },
  STRK: { repo: "starkware-libs/sequencer", note: "Starknet sequencer (starknet.io)" },
  COMP: { repo: "compound-finance/comet", note: "Compound III contracts (compound.finance)" },
  CRV: { repo: "curvefi/curve-stablecoin", note: "Curve crvUSD and lending contracts (curve.fi)" },
};

export type ValueCapture = "fee burn" | "staking yield from fees" | "buybacks" | "fee share to stakers" | "none" | "unclear";

/**
 * How (or whether) the token captures the value of its network's use (owner's caveat: usage only counts if the token
 * captures value). Read 2026-12-06 from each project's own documentation; "unclear" where the mechanism is not
 * settled or could not be confirmed, never guessed.
 */
export const VALUE_CAPTURE: Readonly<Record<string, { kind: ValueCapture; note: string; source: string }>> = {
  BTC: { kind: "none", note: "Fees pay miners; nothing is burned or paid to holders. New supply halves every four years.", source: "bitcoin.org" },
  ETH: { kind: "fee burn", note: "The base fee of every transaction is burned (EIP-1559); stakers earn priority fees and issuance.", source: "ethereum.org (EIP-1559, staking)" },
  SOL: { kind: "fee burn", note: "Half of each base fee is burned; stakers earn priority fees and inflation.", source: "solana.com/docs (transaction fees)" },
  BNB: { kind: "fee burn", note: "Part of gas fees is burned in real time (BEP-95) and a quarterly auto-burn retires supply.", source: "bnbchain.org (BNB burn)" },
  XRP: { kind: "fee burn", note: "Transaction fees are destroyed, but they are tiny against supply.", source: "xrpl.org (transaction cost)" },
  AVAX: { kind: "fee burn", note: "Transaction fees are burned.", source: "build.avax.network (fees)" },
  NEAR: { kind: "fee burn", note: "70% of transaction fees are burned; the rest goes to contract developers.", source: "near.org (economics)" },
  APT: { kind: "fee burn", note: "Gas fees are burned.", source: "aptos.dev (gas and storage fees)" },
  TON: { kind: "fee burn", note: "Half of transaction fees are burned (since 2023).", source: "ton.org (tokenomics)" },
  FIL: { kind: "fee burn", note: "The base fee of each message is burned.", source: "docs.filecoin.io (gas)" },
  POL: { kind: "fee burn", note: "Base fees on Polygon PoS are burned (EIP-1559).", source: "polygon.technology" },
  ICP: { kind: "fee burn", note: "ICP is converted to cycles that are burned to pay for computation.", source: "internetcomputer.org (tokenomics)" },
  INJ: { kind: "buybacks", note: "A weekly auction buys and burns INJ with a share of protocol fees.", source: "injective.com (burn auction)" },
  HYPE: { kind: "buybacks", note: "The Assistance Fund buys HYPE on the market with exchange fees.", source: "hyperliquid.gitbook.io (fees)" },
  PUMP: { kind: "buybacks", note: "Pump.fun uses platform revenue to buy back PUMP.", source: "pump.fun (announcements)" },
  SKY: { kind: "buybacks", note: "The Smart Burn Engine buys SKY with surplus protocol revenue.", source: "sky.money (docs)" },
  AAVE: { kind: "buybacks", note: "The DAO buys back AAVE with protocol revenue (program voted 2025).", source: "governance.aave.com" },
  LINK: { kind: "buybacks", note: "The Chainlink Reserve buys LINK with service revenue (from 2025).", source: "chain.link (Chainlink Reserve)" },
  WLFI: { kind: "buybacks", note: "Protocol-owned liquidity fees buy back and burn WLFI (voted 2025).", source: "worldlibertyfinancial.com (governance)" },
  CRV: { kind: "fee share to stakers", note: "Locked CRV (veCRV) receives a share of trading fees.", source: "resources.curve.fi (veCRV)" },
  AERO: { kind: "fee share to stakers", note: "Locked AERO (veAERO) voters receive the pools' trading fees.", source: "aerodrome.finance (docs)" },
  RENDER: { kind: "fee burn", note: "Burn-and-mint: tokens paid for rendering are burned and new ones minted to node operators.", source: "renderfoundation.com (BME)" },
  SUI: { kind: "staking yield from fees", note: "Stakers earn gas fees plus a subsidy; storage fees go to a storage fund.", source: "docs.sui.io (tokenomics)" },
  ADA: { kind: "staking yield from fees", note: "Stakers earn fees and payouts from the reserve.", source: "cardano.org (staking)" },
  DOGE: { kind: "none", note: "Fixed new supply each year; fees pay miners.", source: "dogecoin.com" },
  LTC: { kind: "none", note: "Fees pay miners; halvings every four years.", source: "litecoin.org" },
  BCH: { kind: "none", note: "Fees pay miners; halvings every four years.", source: "bitcoincash.org" },
  ZEC: { kind: "none", note: "Fees pay miners; halvings every four years.", source: "z.cash" },
  UNI: { kind: "unclear", note: "A fee switch has been proposed and voted on in governance; check its current state before relying on it.", source: "gov.uniswap.org" },
  ENA: { kind: "unclear", note: "A fee switch for staked ENA has been discussed; not confirmed here.", source: "ethena.fi (governance)" },
};

export const valueCaptureOf = (coin: string) => VALUE_CAPTURE[coin] ?? { kind: "unclear" as ValueCapture, note: "Not in the site's table; whether the token captures the value of its use is not known here.", source: `site table, checked ${TABLES_CHECKED}` };

// ------------------------------------------------------------------ cards

export type DriverId = "supply-demand" | "exchange-flows" | "squeezes" | "institutional" | "tokenomics" | "network" | "macro" | "news" | "sentiment" | "liquidity";
export type Tag = { word: "passed" | "no edge" | "inconclusive" | "untested" | "running"; registerId: string | null; note: string };
export type Reading = { label: string; value: string; source: string; at: string | null; missing?: string };
export type DriverCard = { id: DriverId; n: number; title: string; weight: number | null; readings: Reading[]; bullish: string[]; bearish: string[]; tags: Tag[] };

/** Owner's weight for each card (illustrative, not validated). */
const CARD_WEIGHT: Record<DriverId, number | null> = {
  "supply-demand": WEIGHTS.spot, "exchange-flows": null, squeezes: WEIGHTS.derivatives, institutional: null, tokenomics: WEIGHTS.tokenomics,
  network: WEIGHTS.network, macro: WEIGHTS.macro, news: WEIGHTS.news, sentiment: WEIGHTS.sentiment, liquidity: WEIGHTS.liquidity,
};

/** Everything the cards read, assembled by the server; any field may be missing. */
export type DriverInputs = {
  coin: string;
  today: string;
  // Coinbase and OKX order flow (coin-desk)
  takerImbalance24h?: number | null; takerAt?: string | null;
  tapeImbalance?: number | null; tapeSeconds?: number | null; tapeAt?: string | null;
  book?: { imbalance1: number | null; bid1: number; ask1: number; bid2: number; ask2: number; spreadBps: number; at: string | null } | null;
  volume24hUsd?: number | null; volumeAt?: string | null;
  // daily features (crypto-drivers.ts) from Coinbase daily candles and the market series
  features?: Partial<Record<Feature, number | null>> | null; featuresAt?: string | null;
  pct?: Partial<Record<Feature, number>> | null;
  vol30?: number | null;
  // stablecoins (DefiLlama)
  stables?: { total: number; change7d: number | null; change30d: number | null } | null; stablesAt?: string | null;
  // derivatives
  fundingOkx7d?: number | null; fundingAt?: string | null;
  fundingDeribit7d?: number | null; deribitAt?: string | null;
  oiChange7d?: number | null; oiAt?: string | null;
  liq?: { longUsd: number; shortUsd: number; minutes: number } | null; liqAt?: string | null;
  longShort?: { ratio: number | null; ratioWeekAgo: number | null } | null; longShortAt?: string | null;
  // institutional
  etf?: { sum5: number | null; sum20: number | null; through: string | null } | null; etfAt?: string | null;
  // supply
  circulating?: number | null; max?: number | null; inflation?: number | null; supplyAt?: string | null; supplyOff?: string | null;
  ethSupply30d?: number | null; ethSupplyAt?: string | null;
  halving?: { estDate: string; blocksLeft: number } | null;
  // network
  tvl?: { now: number | null; change30d: number | null; change90d: number | null } | null;
  fees?: { last30: number | null; change30d: number | null; change90d: number | null } | null;
  networkAt?: string | null; networkName?: string | null;
  dev?: { last4w: number | null; prior4w: number | null; last13w: number | null; prior13w: number | null } | null; devAt?: string | null; devNote?: string | null;
  // macro
  dxy30?: number | null; tnx30?: number | null; corrDxy90?: number | null; corrNasdaq90?: number | null; macroAt?: string | null;
  nextMacro?: string | null;
  // news / catalysts
  nextCatalyst?: string | null; catalystSource?: string | null;
  // sentiment
  fng?: number | null; fngWeekAgo?: number | null; fngAt?: string | null;
  mom7?: number | null; mom30?: number | null; price90?: number | null;
  // market
  btcDominance?: number | null; marketCap?: number | null; paprikaAt?: string | null;
  // register verdicts
  h8?: string; orderflow?: string;
};

// For figures already stored in percent points (DefiLlama stablecoin changes): no ×100.
export const pctPts = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? DASH : `${signedMinus(x, d)}%`);
const pct = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const logPct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.exp(x) - 1);
// A fall is written with the minus in front of the dollar sign (dataaudit W14).
const usdShort = (x: number | null | undefined): string => (x != null && Number.isFinite(x) && x < 0 ? `−${usdShortAbs(-x)}` : usdShortAbs(x));
const usdShortAbs = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : Math.abs(x) >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : Math.abs(x) >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : Math.abs(x) >= 1e3 ? `$${(x / 1e3).toFixed(0)}k` : `$${x.toFixed(0)}`);
const r = (label: string, value: string, source: string, at: string | null | undefined, missing?: string): Reading => ({ label, value: value === DASH && missing ? `${DASH} ${missing}` : value, source, at: at ?? null, ...(value === DASH && missing ? { missing } : {}) });

const UNTESTED: Tag = { word: "untested", registerId: null, note: CONTEXT };

/** The register tag of the history test for one owner's driver (arm A is the whole score; per-driver weights are not tested one by one). */
function historyTag(res: CryptoDriversResults | null): Tag {
  if (!res || res.status !== "scored") return { word: "untested", registerId: "2026-12-07-crypto-drivers-history", note: "History test registered; not yet scored." };
  const a = res.arms.filter((x) => x.arm === "A");
  const passed = a.filter((x) => x.verdict === "PASS").map((x) => `${x.h}d`);
  return passed.length
    ? { word: "passed", registerId: res.registerId, note: `The owner's weighted score passed at ${passed.join(", ")} (2026-12-07-crypto-drivers-history).` }
    : { word: "no edge", registerId: res.registerId, note: `In the owner's weighted score, which had no tested edge at 1, 7 or 30 days (2026-12-07-crypto-drivers-history).` };
}

export function driverCards(i: DriverInputs, res: CryptoDriversResults | null): DriverCard[] {
  const f = i.features ?? {};
  const hist = historyTag(res);
  const orderflowTag: Tag = { word: "running", registerId: "2026-12-07-crypto-orderflow-forward", note: `Order flow: ${i.orderflow ?? "forward record filling in"}.` };
  const h8Tag: Tag = { word: "inconclusive", registerId: "2026-12-06-explosive-h8-crypto-flush-history", note: `Crowded funding before a flush (H8): ${i.h8 ?? "inconclusive"}.` };
  const indTag: Tag = { word: "no edge", registerId: "2026-12-06-indicator-direction-baselines", note: "Price indicators (momentum and the like) told the next week's direction no better than the base rate (coins included)." };
  const cards: DriverCard[] = [];
  const add = (id: DriverId, n: number, title: string, readings: Reading[], bullish: string[], bearish: string[], tags: Tag[]) => cards.push({ id, n, title, weight: CARD_WEIGHT[id], readings, bullish, bearish, tags });

  // 1 supply and demand
  {
    const b: string[] = [], s: string[] = [];
    if (i.takerImbalance24h != null) (i.takerImbalance24h > 0.05 ? b : i.takerImbalance24h < -0.05 ? s : []).push(`Takers ${i.takerImbalance24h > 0 ? "bought" : "sold"} more over 24 hours (${pct(i.takerImbalance24h)})`);
    if (i.book?.imbalance1 != null) (i.book.imbalance1 > 0.1 ? b : i.book.imbalance1 < -0.1 ? s : []).push(`${i.book.imbalance1 > 0 ? "More bid than offered" : "More offered than bid"} within 1% (${pct(i.book.imbalance1)})`);
    if (f.UPVOL7 != null) (f.UPVOL7 > 0.2 ? b : f.UPVOL7 < -0.2 ? s : []).push(`Volume on ${f.UPVOL7 > 0 ? "up" : "down"} days led the last week`);
    add("supply-demand", 1, "Supply and demand: who is aggressive, how much is resting", [
      r("Taker buy minus sell, OKX spot, 24 hours", pct(i.takerImbalance24h), "OKX", i.takerAt, "OKX does not list this coin's spot taker volume"),
      r("Tape sample, Coinbase (last 1,000 trades)", i.tapeImbalance == null ? DASH : `net ${i.tapeImbalance > 0 ? "buying" : i.tapeImbalance < 0 ? "selling" : "even"} ${(Math.abs(i.tapeImbalance) * 100).toFixed(1)}% of volume${i.tapeSeconds != null ? ` over ${i.tapeSeconds}s` : ""}`, "Coinbase Exchange", i.tapeAt, "not read yet"),
      r("Book within 1% of the mid", i.book?.imbalance1 == null ? DASH : `${pct(i.book.imbalance1)} (${usdShort(i.book.bid1)} bid, ${usdShort(i.book.ask1)} offered)`, "Coinbase Exchange", i.book?.at, "not read yet"),
      r("Up-day minus down-day volume, last 7 days (share of all volume)", f.UPVOL7 == null ? DASH : pct(f.UPVOL7, 0), "Coinbase Exchange", i.featuresAt, "fewer than 90 days of candles"),
    ], b, s, [orderflowTag, hist]);
  }
  // 2 exchange flows
  {
    const b: string[] = [], s: string[] = [];
    if (i.stables?.change30d != null) (i.stables.change30d > 0 ? b : s).push(`Dollar stablecoins ${i.stables.change30d > 0 ? "grew" : "shrank"} ${Math.abs(i.stables.change30d).toFixed(1)}% in 30 days (${i.stables.change30d > 0 ? "more" : "less"} cash on the sidelines)`);
    add("exchange-flows", 2, "Exchange inflows and outflows (coins and stablecoins)", [
      r("Coins moving onto or off exchanges (netflow, reserves)", DASH, "–", null, PAID),
      r("Dollar stablecoin supply, all chains", i.stables ? `${usdShort(i.stables.total)} · 7 days ${pctPts(i.stables.change7d)} · 30 days ${pctPts(i.stables.change30d)}` : DASH, "DefiLlama", i.stablesAt, "not read yet"),
    ], b, s, [hist]);
  }
  // 3 squeezes and liquidations
  {
    const b: string[] = [], s: string[] = [];
    const fr = i.fundingDeribit7d ?? i.fundingOkx7d;
    if (fr != null) (fr > 0.0001 ? s : fr < 0 ? b : []).push(fr > 0.0001 ? "Funding above 0.01% per 8 hours: longs pay to stay in (crowded)" : "Negative funding: shorts pay, fuel for a squeeze");
    if (i.liq && i.liq.longUsd + i.liq.shortUsd > 0) (i.liq.shortUsd > i.liq.longUsd ? b : s).push(`${i.liq.shortUsd > i.liq.longUsd ? "Shorts" : "Longs"} were forced out more in the last ${i.liq.minutes} minutes read`);
    if (i.oiChange7d != null && Math.abs(i.oiChange7d) > 0.1) s.push(`Open interest ${i.oiChange7d > 0 ? "up" : "down"} ${pct(i.oiChange7d, 0)} in a week (${i.oiChange7d > 0 ? "more leverage to unwind" : "leverage already flushed"})`);
    add("squeezes", 3, "Short squeezes and liquidations", [
      r("Funding, 7-day mean per 8 hours", fr == null ? DASH : `${(fr * 100).toFixed(4)}%`, i.fundingDeribit7d != null ? "Deribit" : "OKX", i.fundingDeribit7d != null ? i.deribitAt : i.fundingAt, "no perpetual read for this coin"),
      r("Open interest, 7 days (OKX futures)", pct(i.oiChange7d), "OKX", i.oiAt, "OKX lists no futures for this coin"),
      r("Forced closes, OKX perpetual (longs vs shorts)", i.liq ? `${usdShort(i.liq.longUsd)} longs · ${usdShort(i.liq.shortUsd)} shorts over ${i.liq.minutes} min` : DASH, "OKX", i.liqAt, "read for BTC and ETH only"),
      r("Accounts long per short (OKX)", i.longShort?.ratio != null ? `${i.longShort.ratio.toFixed(2)} (a week ago ${i.longShort.ratioWeekAgo?.toFixed(2) ?? DASH})` : DASH, "OKX", i.longShortAt, "read for BTC and ETH only"),
    ], b, s, [h8Tag, hist]);
  }
  // 4 institutional
  {
    const b: string[] = [], s: string[] = [];
    if (i.etf?.sum5 != null) (i.etf.sum5 > 0 ? b : s).push(`Spot ETFs ${i.etf.sum5 > 0 ? "took in" : "lost"} ${usdShort(Math.abs(i.etf.sum5))} over 5 days`);
    add("institutional", 4, "Institutional buying (ETFs, treasuries, funds)", [
      r("US spot ETF flows, 5 and 20 days", i.etf ? `${usdShort(i.etf.sum5)} · ${usdShort(i.etf.sum20)}${i.etf.through ? ` (through ${i.etf.through})` : ""}` : DASH, "TFTC ETF tracker", i.etfAt, i.coin === "BTC" ? "not read yet" : "read for Bitcoin only"),
      r("Company treasuries and fund holdings", DASH, "–", null, PAID),
    ], b, s, [UNTESTED]);
  }
  // 5 tokenomics
  {
    const b: string[] = [], s: string[] = [];
    if (i.inflation != null) (i.inflation < 0.01 ? b : s).push(`New supply ${pct(i.inflation, 2)} a year`);
    if (i.ethSupply30d != null) (i.ethSupply30d < 0 ? b : s).push(`Ether supply ${i.ethSupply30d < 0 ? "shrank" : "grew"} ${pct(i.ethSupply30d, 3)} in 30 days (burn vs issuance)`);
    const vc = valueCaptureOf(i.coin);
    add("tokenomics", 5, "Token supply: burns, staking, unlocks, issuance", [
      r("Circulating / maximum supply", i.circulating != null ? `${(i.circulating / 1e6).toFixed(1)}M${i.max ? ` of ${(i.max / 1e6).toFixed(1)}M` : " (no cap)"}` : DASH, "CoinGecko", i.supplyAt, i.supplyOff ?? "not read yet"),
      r("New supply a year", i.coin === "BTC" ? pct(i.inflation, 2) : DASH, "computed from the block reward", i.supplyAt, i.coin === "BTC" ? "needs the block height and the supply" : "no free issuance source is read for this coin"),
      ...(i.coin === "ETH" ? [r("Ether supply change, 30 days (burn minus issuance)", pct(i.ethSupply30d, 3), "ultrasound.money", i.ethSupplyAt, "not read yet")] : []),
      ...(i.halving ? [r("Next halving (estimated)", `${i.halving.estDate} · ${i.halving.blocksLeft.toLocaleString("en-US")} blocks`, "mempool.space height", null)] : []),
      r("Burn or yield from use", `${vc.kind}: ${vc.note}`, vc.source, null),
      r("Token unlocks and vesting", DASH, "–", null, PAID),
    ], b, s, [{ word: "untested", registerId: null, note: "No free history of burns, staking or unlocks: not in the history test (neutral 0.5 in the owner's score)." }]);
  }
  // 6 network
  {
    const b: string[] = [], s: string[] = [];
    const vc = valueCaptureOf(i.coin);
    const captures = vc.kind !== "none" && vc.kind !== "unclear";
    if (i.fees?.change30d != null) (i.fees.change30d > 0 ? b : s).push(`Fees ${i.fees.change30d > 0 ? "up" : "down"} ${pct(i.fees.change30d, 0)} on the month before${captures ? "" : " (but the token does not clearly capture them)"}`);
    if (i.tvl?.change30d != null) (i.tvl.change30d > 0 ? b : s).push(`Money locked ${i.tvl.change30d > 0 ? "up" : "down"} ${pct(i.tvl.change30d, 0)} in 30 days`);
    if (i.dev?.last13w != null && i.dev.prior13w != null && i.dev.prior13w > 0) {
      const ch = i.dev.last13w / i.dev.prior13w - 1;
      if (Math.abs(ch) > 0.15) (ch > 0 ? b : s).push(`Code commits ${ch > 0 ? "up" : "down"} ${pct(ch, 0)} on the quarter before`);
    }
    add("network", 6, "Network adoption and use", [
      r(`Money locked (TVL)${i.networkName ? `, ${i.networkName}` : ""}`, i.tvl?.now != null ? `${usdShort(i.tvl.now)} · 30 days ${pct(i.tvl.change30d)} · 90 days ${pct(i.tvl.change90d)}` : DASH, "DefiLlama", i.networkAt, i.networkName ? "not read yet" : "this coin is not a mapped chain"),
      r(`Fees paid, last 30 days${i.networkName ? `, ${i.networkName}` : ""}`, i.fees?.last30 != null ? `${usdShort(i.fees.last30)} · vs 30 days before ${pct(i.fees.change30d)} · 90 days ${pct(i.fees.change90d)}` : DASH, "DefiLlama", i.networkAt, i.networkName ? "not read yet" : "not mapped to a chain or protocol"),
      r("Code commits, main repository (4 weeks / 13 weeks)", i.dev?.last4w != null ? `${i.dev.last4w} (4 weeks before: ${i.dev.prior4w ?? DASH}) · ${i.dev.last13w ?? DASH} (quarter before: ${i.dev.prior13w ?? DASH})` : DASH, i.devNote ?? "GitHub", i.devAt, COIN_REPOS[i.coin] ? "GitHub has not answered yet (it computes these on request)" : "no single public main repository"),
      r("Active addresses and transactions", DASH, "–", null, PAID),
      r("Does the token capture this use?", `${vc.kind}`, vc.source, null),
    ], b, s, [hist]);
  }
  // 7 macro
  {
    const b: string[] = [], s: string[] = [];
    if (i.dxy30 != null) (i.dxy30 < 0 ? b : s).push(`Dollar ${i.dxy30 < 0 ? "down" : "up"} ${pct(logPct(i.dxy30))} in 30 days`);
    if (i.tnx30 != null) (i.tnx30 < 0 ? b : s).push(`10-year yield ${i.tnx30 < 0 ? "down" : "up"} ${Math.round(Math.abs(i.tnx30 * 100)) >= 1 ? `${Math.round(Math.abs(i.tnx30 * 100))} basis points` : "less than 1 basis point"} in 30 days`);
    add("macro", 7, "Macro: rates, the dollar, liquidity", [
      r("Dollar index, 30 days", pct(logPct(i.dxy30)), "Yahoo (DX-Y.NYB)", i.macroAt, "not read yet"),
      r("10-year Treasury yield, 30 days", i.tnx30 == null ? DASH : `${signedFixed(i.tnx30 * 100, 0)} bp`, "Yahoo (^TNX)", i.macroAt, "not read yet"),
      r("Correlation of daily moves with the dollar, 90 days", i.corrDxy90 == null ? DASH : i.corrDxy90.toFixed(2), "Coinbase and Yahoo", i.macroAt, "fewer than 60 shared days"),
      r("Correlation of daily moves with the Nasdaq, 90 days", i.corrNasdaq90 == null ? DASH : i.corrNasdaq90.toFixed(2), "Coinbase and Yahoo (^IXIC)", i.macroAt, "fewer than 60 shared days"),
      r("Next market-wide date", i.nextMacro ?? DASH, "site calendar", null, "none in 90 days"),
    ], b, s, [hist]);
  }
  // 8 news
  add("news", 8, "News and catalysts (better or worse than expected?)", [
    r("Next coin catalyst", i.nextCatalyst ?? DASH, i.catalystSource ?? "site table", null, "none known in 90 days"),
    r("Whether news beat expectations", DASH, "–", null, "no free consensus for crypto news is read"),
  ], [], [], [UNTESTED]);
  // 9 sentiment
  {
    const b: string[] = [], s: string[] = [];
    if (i.fng != null) (i.fng >= 75 ? s : i.fng <= 25 ? b : []).push(i.fng >= 75 ? `Extreme greed (${i.fng}): overheating` : `Extreme fear (${i.fng}): sellers may be spent`);
    if (i.mom30 != null) (i.mom30 > 0 ? b : s).push(`Price ${i.mom30 > 0 ? "up" : "down"} ${pct(logPct(i.mom30), 0)} in 30 days`);
    if (f.VOLTREND != null && Math.abs(f.VOLTREND) > 0.25) (f.VOLTREND > 0 ? b : s).push(`Spot volume ${f.VOLTREND > 0 ? "rising" : "fading"} (week vs quarter ${pct(logPct(f.VOLTREND), 0)})`);
    add("sentiment", 9, "Sentiment and speculation", [
      r("Crypto Fear and Greed Index", i.fng == null ? DASH : `${i.fng}${i.fngWeekAgo != null ? ` (a week ago ${i.fngWeekAgo})` : ""}`, "alternative.me", i.fngAt, "not read yet"),
      r("Price, 7 and 30 days", i.mom7 == null && i.mom30 == null ? DASH : `${pct(logPct(i.mom7))} · ${pct(logPct(i.mom30))}`, "Coinbase Exchange", i.featuresAt, "fewer than 30 days of candles"),
      r("Spot volume, last week vs last quarter (daily average)", pct(logPct(f.VOLTREND)), "Coinbase Exchange", i.featuresAt, "fewer than 90 days of candles"),
      r("Bitcoin's share of the crypto market", i.btcDominance == null ? DASH : `${i.btcDominance.toFixed(1)}%`, "CoinPaprika", i.paprikaAt, "not read yet"),
    ], b, s, [indTag, hist]);
  }
  // 10 liquidity
  {
    const b: string[] = [], s: string[] = [];
    if (i.book?.spreadBps != null && i.book.spreadBps > 20) s.push(`Wide spread (${i.book.spreadBps.toFixed(1)} bp): thin market`);
    if (f.ILLIQ != null && Math.abs(f.ILLIQ) > 0.3) (f.ILLIQ < 0 ? b : s).push(`Price impact per dollar ${f.ILLIQ < 0 ? "fell" : "rose"} (the market got ${f.ILLIQ < 0 ? "deeper" : "thinner"})`);
    add("liquidity", 10, "Liquidity and market structure", [
      r("Depth within 1% and 2% of the mid (bid + offered)", i.book ? `${usdShort(i.book.bid1 + i.book.ask1)} · ${usdShort(i.book.bid2 + i.book.ask2)}` : DASH, "Coinbase Exchange", i.book?.at, "not read yet"),
      r("Spread", i.book ? `${i.book.spreadBps.toFixed(2)} bp` : DASH, "Coinbase Exchange", i.book?.at, "not read yet"),
      r("24-hour volume / market value (turnover)", i.volume24hUsd != null && i.marketCap != null && i.marketCap > 0 ? pct(i.volume24hUsd / i.marketCap, 2) : DASH, "Coinbase volume, CoinGecko market value", i.volumeAt, i.supplyOff ? "needs CoinGecko's market value (key off)" : "not read yet"),
      r("Price impact per dollar traded, 30 vs 90 days", pct(logPct(f.ILLIQ), 0), "Coinbase Exchange daily candles", i.featuresAt, "fewer than 90 days of candles"),
      r("Whale concentration", DASH, "–", null, PAID),
    ], b, s, [hist]);
  }
  return cards;
}

// ------------------------------------------------------------------ the owner's combination (display only, untested)

export function comboParts(i: DriverInputs): ComboView {
  const f = i.features ?? {};
  const c = combo4(
    { UPVOL7: null, VOLTREND: f.VOLTREND ?? null, ILLIQ: null, MOM7: null, MOM30: null, FNG: null, STABLE30: null, NET30: f.NET30 ?? null, FUND7: f.FUND7 ?? null, DXY30: f.DXY30 ?? null, TNX30: null },
    f.FUND7 != null ? (i.pct?.FUND7 ?? null) : null,
  );
  const fr = i.fundingDeribit7d ?? i.fundingOkx7d;
  const fundingOk = c.funding ?? (fr == null ? null : fr <= 0.0001);
  const parts: ComboView["parts"] = [
    { id: "network", label: "Network growth", present: c.network, reading: f.NET30 == null ? `${DASH} not a mapped chain or protocol` : `usage ${pct(logPct(f.NET30), 0)} on the month before` },
    { id: "reserves", label: "Exchange reserves falling", present: null, reading: `${DASH} ${PAID}` },
    { id: "spotVolume", label: "Spot volume rising", present: c.spotVolume, reading: f.VOLTREND == null ? DASH : `week vs quarter ${pct(logPct(f.VOLTREND), 0)}` },
    { id: "funding", label: "Derivatives not overheated", present: fundingOk, reading: fr == null ? `${DASH} no perpetual read` : `funding ${(fr * 100).toFixed(4)}% per 8 h${c.funding != null ? ` (${pctPlace((i.pct?.FUND7 ?? 0.5))} percentile of the year)` : " (line: 0.01%)"}` },
    { id: "unlock", label: "No big unlock coming", present: null, reading: `${DASH} ${PAID}` },
    { id: "macro", label: "Macro favourable (dollar falling)", present: c.macro, reading: f.DXY30 == null ? DASH : `dollar ${pct(logPct(f.DXY30))} in 30 days` },
  ];
  return { parts, present: parts.filter((p) => p.present === true).length, known: parts.filter((p) => p.present != null).length };
}
export type ComboView = { parts: Array<{ id: string; label: string; present: boolean | null; reading: string }>; present: number; known: number };

// ------------------------------------------------------------------ price vs fundamentals divergence

export type Divergence = { rows: Array<{ label: string; usage30: number | null; usage90: number | null }>; price30: number | null; price90: number | null; reading: string; capture: ReturnType<typeof valueCaptureOf> };

export function divergence(i: DriverInputs): Divergence {
  const rows = [
    { label: "Fees", usage30: i.fees?.change30d ?? null, usage90: i.fees?.change90d ?? null },
    { label: "Money locked (TVL)", usage30: i.tvl?.change30d ?? null, usage90: i.tvl?.change90d ?? null },
    { label: "Code commits", usage30: i.dev?.last4w != null && i.dev.prior4w ? i.dev.last4w / i.dev.prior4w - 1 : null, usage90: i.dev?.last13w != null && i.dev.prior13w ? i.dev.last13w / i.dev.prior13w - 1 : null },
  ];
  const price30 = logPct(i.mom30), price90 = i.price90 ?? null;
  const capture = valueCaptureOf(i.coin);
  const use = rows.map((x) => x.usage30).filter((x): x is number => x != null);
  const u = use.length ? use.reduce((s, x) => s + x, 0) / use.length : null;
  let reading = `${DASH} needs a usage figure and the price`;
  if (u != null && price30 != null) {
    const gap = u - price30;
    reading = Math.abs(gap) < 0.1 ? "Usage and price moved together over 30 days." : gap > 0 ? `Usage ran ahead of the price by ${pct(gap, 0)} over 30 days (usage up, price behind).` : `The price ran ahead of usage by ${pct(-gap, 0)} over 30 days.`;
    if (capture.kind === "none" || capture.kind === "unclear") reading += ` The token ${capture.kind === "none" ? "does not capture" : "may not capture"} this use, so the gap may not matter.`;
  }
  return { rows, price30, price90, reading, capture };
}

// ------------------------------------------------------------------ outlook (tested only)

export type OutlookRow = { h: Horizon; tested: boolean; chance: number | null; move: number | null; low: number | null; high: number | null; text: string };

/** The outlook per horizon: a chance or range only where the history test passed; otherwise "No tested edge" with context. */
export function outlook(res: CryptoDriversResults | null, fc: readonly Forecast[] | null, scoreA: number | null): { rows: OutlookRow[]; context: string | null } {
  const rows: OutlookRow[] = HORIZONS.map((h) => {
    const armPass = res?.arms.find((a) => a.h === h && a.verdict === "PASS" && (a.arm === "B" || a.arm === "A")) ?? null;
    const qPass = res?.quantiles.find((q) => q.h === h && q.verdict === "PASS") ?? null;
    const f = fc?.find((x) => x.h === h) ?? null;
    const chance = armPass && f ? (armPass.arm === "B" ? f.pB : f.pA) : null;
    const move = qPass && f?.q50 != null ? Math.exp(f.q50) - 1 : null;
    const low = qPass && f?.q10 != null ? Math.exp(f.q10) - 1 : null;
    const high = qPass && f?.q90 != null ? Math.exp(f.q90) - 1 : null;
    const tested = chance != null || move != null;
    const text = tested
      ? [chance != null ? `Chance of rise ${Math.round(chance * 100)}%` : null, move != null ? `typical move ${pct(move)} (10-90%: ${pct(low)} to ${pct(high)})` : null].filter(Boolean).join(" · ")
      : "No tested edge";
    return { h, tested, chance, move, low, high, text };
  });
  let context: string | null = null;
  if (res?.status === "scored" && scoreA != null && res.quintiles.length) {
    const q = res.quintiles.find((x) => (x.from == null || scoreA >= x.from) && (x.to == null || scoreA < x.to)) ?? null;
    if (q?.up7 != null) context = `In the history test (${res.span.scoredFrom ?? DASH} to ${res.span.scoredTo ?? DASH}), coins with a driver score like today's went up ${Math.round(q.up7 * 100)} in 100 times over the next 7 days (all coin-days: ${Math.round((res.baseRates.h7 ?? 0) * 100)} in 100).`;
  }
  return { rows, context };
}

// ------------------------------------------------------------------ the compact strip (Crypto tab table, Explosive coin rows)

export type StripItem = { id: string; label: string; tone: "up" | "down" | "flat" | "missing"; title: string };

/** The compact strip: one chip per driver group with a reading, from a daily snapshot. */
export function driverStrip(s: { drivers: ArmADrivers | null; fng: number | null; net30: number | null; voltrend: number | null; dxy30: number | null; fund7: number | null; combo: number | null; comboKnown: number | null }): StripItem[] {
  const tone = (x: number | null | undefined, lo = 0.4, hi = 0.6): StripItem["tone"] => (x == null ? "missing" : x >= hi ? "up" : x <= lo ? "down" : "flat");
  const d = s.drivers;
  return [
    { id: "spot", label: "Flows", tone: tone(d?.spot), title: d ? `Spot flows ${pctPlace(d.spot)} percentile of the coin's year (up-day volume share and stablecoin supply)` : "Spot flows: –" },
    { id: "network", label: "Network", tone: s.net30 == null ? "missing" : s.net30 > 0 ? "up" : "down", title: s.net30 == null ? "Network: – not a mapped chain or protocol" : `Network usage ${pct(logPct(s.net30), 0)} on the month before (DefiLlama)` },
    { id: "liquidity", label: "Liquidity", tone: tone(d?.liquidity), title: d ? `Liquidity ${pctPlace(d.liquidity)} percentile (price impact per dollar, lower is deeper)` : "Liquidity: –" },
    { id: "derivatives", label: "Funding", tone: s.fund7 == null ? "missing" : s.fund7 > 0.0001 ? "down" : "flat", title: s.fund7 == null ? "Funding: – no long funding history read for this coin" : `Deribit funding ${(s.fund7 * 100).toFixed(4)}% per 8 h (7-day mean)` },
    { id: "macro", label: "Macro", tone: s.dxy30 == null ? "missing" : s.dxy30 < 0 ? "up" : "down", title: s.dxy30 == null ? "Macro: –" : `Dollar ${pct(logPct(s.dxy30))} in 30 days` },
    { id: "sentiment", label: "Mood", tone: s.fng == null ? "missing" : s.fng >= 75 ? "down" : s.fng <= 25 ? "up" : "flat", title: s.fng == null ? "Fear and Greed: –" : `Fear and Greed ${s.fng} (extremes read as overheating or capitulation)` },
    { id: "combo", label: s.combo == null ? "Combo –" : `Combo ${s.combo}/${s.comboKnown ?? 4}`, tone: s.combo == null ? "missing" : "flat", title: "The owner's combination: how many of its testable parts are present today (display only, untested)" },
  ];
}

/**
 * One summary of the strip for a table cell (tabs1-review: seven unexplained chips on every Crypto row): the read
 * drivers counted by tone, the combo kept apart. "up" reads as a tailwind for the coin, "down" as a headwind.
 */
export function stripSummary(items: readonly StripItem[]): { up: number; down: number; flat: number; read: number; of: number; combo: string | null; text: string } {
  const drivers = items.filter((i) => i.id !== "combo");
  const combo = items.find((i) => i.id === "combo");
  const n = (t: StripItem["tone"]) => drivers.filter((i) => i.tone === t).length;
  const up = n("up"), down = n("down"), flat = n("flat");
  const read = up + down + flat;
  const of = drivers.length;
  const parts = [up ? `${up} up` : "", down ? `${down} down` : "", flat ? `${flat} flat` : ""].filter(Boolean).join(" · ");
  const text = of === 0 ? "none read" : read === 0 ? `none of ${of} read` : `${parts} (${read} of ${of} read)`;
  return { up, down, flat, read, of, combo: combo && combo.tone !== "missing" ? combo.label : null, text };
}

/** Correlation of daily log changes over the last N days both series have (coin day d against the index's day d); null under 60. */
export function corrReturns(a: ReadonlyArray<[number, number]>, b: ReadonlyArray<[number, number]>, days = 90): number | null {
  if (!a.length || !b.length) return null;
  const chg = (s: ReadonlyArray<[number, number]>) => {
    const m = new Map<number, number>();
    for (let i = 1; i < s.length; i++) if (s[i - 1][1] > 0 && s[i][1] > 0) m.set(s[i][0], Math.log(s[i][1] / s[i - 1][1]));
    return m;
  };
  const ca = chg(a), cb = chg(b);
  const last = a[a.length - 1][0];
  const xs: number[] = [], ys: number[] = [];
  for (const [d, x] of ca) if (d > last - days && cb.has(d)) {
    xs.push(x);
    ys.push(cb.get(d)!);
  }
  if (xs.length < 60) return null;
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, x) => s + x, 0) / ys.length;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}
