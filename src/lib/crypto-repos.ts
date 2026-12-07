// Which public code each coin on the board is built from, its sector and the developer packages it ships (crypto
// round 2, 2026-12-07; owner: "add community and dev involvement per crypto project and analyze that").
//
// Reviewed by hand on 2026-12-07: every repository below answered `git ls-remote https://github.com/<repo> HEAD` that
// day, and every npm package answered `npm view <name> name`. The first repository is the coin's MAIN repository (the
// node or client that runs the chain, or the protocol's core contracts); it is the one the registered test reads
// (2026-12-07-crypto-dev-history). Up to two more are read for the page's figures only. Re-checked the same day for
// accuracy: renamed repositories keep their registered name (GitHub forwards it), archived ones were dropped, and coins
// whose main repository is finished code gained the repository where the work now happens, as an extra. A coin with no public
// repository says so: memecoins, closed-source projects, and coins this review could not tie to a repository with
// confidence (never guessed). Where the main repository is a software kit rather than the chain itself, `kind` says so,
// because a kit's commits are not comparable to a node's.
//
// The sector is a plain label for the Crypto tab's heatmap; "Other" means the review could not place the coin.
// Pure data and one pure helper (the heatmap grouping), no imports: the collector, the pages and the test script all read this one table.

export type Sector = "Layer 1" | "Layer 2" | "DeFi" | "Meme" | "AI" | "Real-world assets" | "Payments" | "Privacy" | "Infrastructure" | "Other";
export const SECTORS: readonly Sector[] = ["Layer 1", "Layer 2", "DeFi", "Payments", "Infrastructure", "AI", "Real-world assets", "Privacy", "Meme", "Other"];

export type RepoKind = "node" | "contracts" | "kit" | "none";

export type CoinProject = {
  coin: string;
  name: string;
  sector: Sector;
  /** owner/name on GitHub, main first; empty when there is no public repository. */
  repos: string[];
  kind: RepoKind;
  /** What the main repository is, or why there is none. */
  note: string;
  /** npm packages the project itself publishes for developers (an adoption proxy), largest first. */
  npm: string[];
};

const P = (coin: string, name: string, sector: Sector, kind: RepoKind, repos: string[], note: string, npm: string[] = []): CoinProject => ({ coin, name, sector, repos, kind, note, npm });
const NONE = (coin: string, name: string, sector: Sector, why: string): CoinProject => P(coin, name, sector, "none", [], why);

export const CRYPTO_PROJECTS: readonly CoinProject[] = [
  P("BTC", "Bitcoin", "Layer 1", "node", ["bitcoin/bitcoin"], "Bitcoin Core, the reference node", ["bitcoinjs-lib"]),
  P("ETH", "Ethereum", "Layer 1", "node", ["ethereum/go-ethereum", "argotorg/solidity"], "Geth, the largest execution client (one of several), and the Solidity compiler", ["ethers", "viem", "web3"]),
  P("SOL", "Solana", "Layer 1", "node", ["anza-xyz/agave"], "Agave, the main validator client", ["@solana/web3.js", "@solana/kit"]),
  P("XRP", "XRP", "Payments", "node", ["XRPLF/rippled"], "rippled, the XRP Ledger server", ["xrpl"]),
  P("BNB", "BNB", "Layer 1", "node", ["bnb-chain/bsc"], "BNB Smart Chain client; much of its work happens on side branches, which GitHub's weekly count does not include"),
  P("DOGE", "Dogecoin", "Meme", "node", ["dogecoin/dogecoin"], "Dogecoin Core"),
  P("LINK", "Chainlink", "Infrastructure", "node", ["smartcontractkit/chainlink"], "Chainlink node", ["@chainlink/contracts"]),
  P("ADA", "Cardano", "Layer 1", "node", ["IntersectMBO/cardano-node"], "Cardano node", ["@emurgo/cardano-serialization-lib-nodejs"]),
  P("AVAX", "Avalanche", "Layer 1", "node", ["ava-labs/avalanchego"], "AvalancheGo node", ["@avalabs/avalanchejs"]),
  P("DOT", "Polkadot", "Layer 1", "node", ["paritytech/polkadot-sdk"], "Polkadot SDK (node and runtime)", ["@polkadot/api"]),
  P("LTC", "Litecoin", "Payments", "node", ["litecoin-project/litecoin"], "Litecoin Core"),
  P("BCH", "Bitcoin Cash", "Payments", "node", ["bitcoin-cash-node/bitcoin-cash-node"], "Bitcoin Cash Node; its GitHub copy of the project kept on GitLab"),
  P("UNI", "Uniswap", "DeFi", "contracts", ["Uniswap/v4-core", "Uniswap/contracts"], "Uniswap v4 core contracts (unchangeable once deployed, so they rarely change), and Uniswap's active contracts repository", ["@uniswap/sdk-core"]),
  P("ATOM", "Cosmos Hub", "Layer 1", "node", ["cosmos/gaia", "cosmos/cosmos-sdk"], "Gaia, the Cosmos Hub node, and the Cosmos SDK it is built on", ["@cosmjs/stargate"]),
  P("NEAR", "NEAR", "Layer 1", "node", ["near/nearcore"], "nearcore node", ["near-api-js"]),
  P("APT", "Aptos", "Layer 1", "node", ["aptos-labs/aptos-core"], "Aptos node and framework", ["@aptos-labs/ts-sdk"]),
  P("SUI", "Sui", "Layer 1", "node", ["MystenLabs/sui"], "Sui node and framework", ["@mysten/sui"]),
  P("TON", "Toncoin", "Layer 1", "node", ["ton-blockchain/ton"], "TON node", ["@ton/core"]),
  P("ZEC", "Zcash", "Privacy", "node", ["ZcashFoundation/zebra", "zcash/librustzcash"], "Zebra node, and the shared Rust libraries"),
  P("HYPE", "Hyperliquid", "DeFi", "kit", ["hyperliquid-dex/hyperliquid-python-sdk"], "The chain's own code is not public; this is the official Python kit, so its commits are not comparable to a node's"),
  P("XLM", "Stellar", "Payments", "node", ["stellar/stellar-core"], "Stellar Core", ["@stellar/stellar-sdk"]),
  NONE("VVV", "Venice Token", "AI", "No public repository for the Venice service"),
  P("TAO", "Bittensor", "AI", "node", ["opentensor/subtensor"], "Subtensor, the Bittensor chain (now kept at RaoFoundation/subtensor; GitHub forwards the old name)"),
  P("STRK", "Starknet", "Layer 2", "node", ["starkware-libs/sequencer", "starkware-libs/cairo"], "Starknet sequencer, and the Cairo language", ["starknet"]),
  P("HBAR", "Hedera", "Layer 1", "node", ["hiero-ledger/hiero-consensus-node"], "Hedera consensus node, moved to the Hiero project", ["@hashgraph/sdk"]),
  P("ALGO", "Algorand", "Layer 1", "node", ["algorand/go-algorand"], "go-algorand node", ["algosdk"]),
  NONE("QNT", "Quant", "Infrastructure", "Overledger is closed source"),
  P("AERO", "Aerodrome", "DeFi", "contracts", ["aerodrome-finance/contracts"], "Aerodrome contracts"),
  NONE("PEPE", "Pepe", "Meme", "A memecoin: no software of its own"),
  NONE("ENA", "Ethena", "DeFi", "No public main repository found for Ethena's contracts (not guessed)"),
  P("AAVE", "Aave", "DeFi", "contracts", ["aave-dao/aave-v3-origin", "aave/aave-v4"], "Aave v3 contracts (finished, rarely changed), and Aave v4, where the work is now", ["@aave/contract-helpers"]),
  P("LIGHTER", "Lighter", "DeFi", "kit", ["elliottech/lighter-python"], "The exchange's code is not public; this is its Python kit, so its commits are not comparable to a node's"),
  NONE("ONDO", "Ondo", "Real-world assets", "No public main repository found for Ondo's contracts (not guessed)"),
  NONE("PUMP", "Pump.fun", "Meme", "Only a public documents repository; the launchpad's code is closed"),
  P("ICP", "Internet Computer", "Layer 1", "node", ["dfinity/ic"], "Internet Computer replica and system code", ["@dfinity/agent"]),
  P("MON", "Monad", "Layer 1", "node", ["category-labs/monad", "category-labs/monad-bft"], "Monad execution client and consensus"),
  P("INJ", "Injective", "Layer 1", "node", ["InjectiveFoundation/injective-core"], "Injective chain", ["@injectivelabs/sdk-ts"]),
  NONE("RENDER", "Render", "AI", "The Render network's code is closed"),
  P("ZRO", "LayerZero", "Infrastructure", "contracts", ["LayerZero-Labs/LayerZero-v2"], "LayerZero v2 contracts", ["@layerzerolabs/lz-v2-utilities"]),
  P("COMP", "Compound", "DeFi", "contracts", ["compound-finance/comet"], "Compound III contracts"),
  NONE("TRUMP", "Official Trump", "Meme", "A memecoin: no software of its own"),
  P("MANTLE", "Mantle", "Layer 2", "node", ["mantlenetworkio/mantle-v2"], "Mantle v2 rollup (now kept at mantle-xyz/mantle-v2; GitHub forwards the old name)"),
  NONE("FARTCOIN", "Fartcoin", "Meme", "A memecoin: no software of its own"),
  NONE("WLFI", "World Liberty Financial", "DeFi", "No public repository"),
  P("FET", "Artificial Superintelligence Alliance", "AI", "node", ["fetchai/fetchd", "fetchai/uAgents"], "fetchd chain node, and the uAgents framework"),
  NONE("USELESS", "Useless Coin", "Meme", "A memecoin: no software of its own"),
  P("MORPHO", "Morpho", "DeFi", "contracts", ["morpho-org/morpho-blue"], "Morpho Blue contracts", ["@morpho-org/blue-sdk"]),
  NONE("PENGU", "Pudgy Penguins", "Meme", "A collectible-brand token: no software of its own"),
  P("SKY", "Sky", "DeFi", "contracts", ["sky-ecosystem/dss", "sky-ecosystem/spells-mainnet"], "The core Dai/USDS system contracts (formerly MakerDAO; finished code that changes rarely), and the governance changes Sky ships on-chain"),
  NONE("FIGHT", "FIGHT", "Other", "Not tied to a repository by this review"),
  P("DRV", "Derive", "DeFi", "contracts", ["derivexyz/v2-core"], "Derive (formerly Lyra) v2 contracts"),
  NONE("XPL", "Plasma", "Layer 1", "No public main repository found for the Plasma chain (not guessed)"),
  NONE("PONS", "PONS", "Other", "Not tied to a repository by this review"),
  P("CRV", "Curve", "DeFi", "contracts", ["curvefi/curve-stablecoin"], "Curve crvUSD and lending contracts"),
  NONE("SHIB", "Shiba Inu", "Meme", "No single public main repository for the token or Shibarium (not guessed)"),
  P("WLD", "Worldcoin", "AI", "node", ["worldcoin/world-chain", "worldcoin/world-id-contracts"], "World Chain client, and the World ID contracts"),
  NONE("CT", "CT", "Other", "Not tied to a repository by this review"),
  P("ARB", "Arbitrum", "Layer 2", "node", ["OffchainLabs/nitro"], "Arbitrum Nitro; its public main branch has been quiet since April 2026, so low figures here are real, not missing", ["@arbitrum/sdk"]),
  P("FIL", "Filecoin", "Infrastructure", "node", ["filecoin-project/lotus"], "Lotus node"),
  P("POL", "Polygon", "Layer 2", "node", ["0xPolygon/bor", "0xPolygon/heimdall-v2"], "Bor and Heimdall, the Polygon PoS clients"),
  NONE("PEARL", "PEARL", "Other", "Not tied to a repository by this review"),
  NONE("WIF", "dogwifhat", "Meme", "A memecoin: no software of its own"),
];

export const PROJECT_BY_COIN: ReadonlyMap<string, CoinProject> = new Map(CRYPTO_PROJECTS.map((p) => [p.coin, p]));

/** Every repository the collector reads, main repositories first (so a short budget covers the test's repos first). */
export const ALL_REPOS: readonly string[] = [...new Set([...CRYPTO_PROJECTS.flatMap((p) => p.repos.slice(0, 1)), ...CRYPTO_PROJECTS.flatMap((p) => p.repos.slice(1))])];

/** Every npm package, once. */
export const ALL_NPM: readonly string[] = [...new Set(CRYPTO_PROJECTS.flatMap((p) => p.npm))];

/** A coin's sector, "Other" for a coin outside the table. */
export const sectorOf = (coin: string): Sector => PROJECT_BY_COIN.get(coin.toUpperCase().replace(/-USD$/, ""))?.sector ?? "Other";

export type HeatInput = { coin: string; change: number | null; traded: number | null };

/** Equal-weight 24-hour change per group, from the exchange board's rows; coins outside the reviewed table are counted apart. */
export function sectorHeat(rows: readonly HeatInput[]): { groups: Array<{ sector: Sector; n: number; mean: number; best: HeatInput | null; worst: HeatInput | null; traded: number }>; unsorted: number } {
  const by = new Map<Sector, HeatInput[]>();
  let unsorted = 0;
  for (const r of rows) {
    if (!(typeof r.change === "number" && Number.isFinite(r.change))) continue;
    const p = PROJECT_BY_COIN.get(r.coin);
    if (!p) {
      unsorted++;
      continue;
    }
    const s = p.sector;
    by.set(s, [...(by.get(s) ?? []), r]);
  }
  const groups = [...by.entries()].map(([sector, xs]) => {
    const sorted = [...xs].sort((a, b) => (b.change ?? 0) - (a.change ?? 0));
    return { sector, n: xs.length, mean: xs.reduce((s, x) => s + (x.change ?? 0), 0) / xs.length, best: sorted[0] ?? null, worst: sorted[sorted.length - 1] ?? null, traded: xs.reduce((s, x) => s + (x.traded ?? 0), 0) };
  });
  groups.sort((a, b) => SECTORS.indexOf(a.sector) - SECTORS.indexOf(b.sector));
  return { groups, unsorted };
}
