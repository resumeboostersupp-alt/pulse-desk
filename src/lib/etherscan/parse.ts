// etherscan1 (owner 2026-12-20: "for etherscan - this is for personal use so please add"): the pure side of the
// Etherscan reader. Addresses, parsers and summaries; no request, no clock, no key value kept anywhere.
//
// One host, the V2 API: https://api.etherscan.io/v2/api?chainid=1&module=...&action=...&apikey=...
// Etherscan answers HTTP 200 for everything, with {status, message, result}: status "1" is a good answer, status "0"
// with message "No records found" is an empty one, and status "0" / "NOTOK" carries the error in `result` (a bad key,
// a rate limit). A rate-limit answer is treated as a refusal (the reader pauses a day), as a 429 would be.
//
// What is read (research/etherscan1/audit.md):
//   gastracker/gasoracle   safe, proposed and fast priority prices and the base fee, in gwei
//   stats/ethsupply2       Ether issued, staking rewards, burnt fees and withdrawn total, in wei
//   block/getblocknobytime the first block of the last 24 hours
//   logs/getLogs           USDC mints (Transfer from 0x0) and burns (Transfer to 0x0); USDT Issue and Redeem events
// Not read: stats/dailytx (the daily transaction count) is one of Etherscan's PRO endpoints, which the free plan does
// not include (its rate-limits page: PRO endpoints "Not available" on Free).

export const ES_HOST = "api.etherscan.io";
export const ES_BASE = `https://${ES_HOST}/v2/api`;
export const ES_CREDIT = "Powered by Etherscan.io APIs";
export const ES_PAGE = "https://etherscan.io";

/** One V2 request address on Ethereum mainnet (chain 1). The key travels in the address, as Etherscan requires. */
export function esUrl(params: Record<string, string | number>, key: string): string {
  const q = new URLSearchParams({ chainid: "1", ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), apikey: key });
  return `${ES_BASE}?${q.toString()}`;
}

export const gasUrl = (key: string) => esUrl({ module: "gastracker", action: "gasoracle" }, key);
export const supplyUrl = (key: string) => esUrl({ module: "stats", action: "ethsupply2" }, key);
export const blockAtUrl = (unixSec: number, key: string) => esUrl({ module: "block", action: "getblocknobytime", timestamp: Math.floor(unixSec), closest: "after" }, key);

// ------------------------------------------------------------------ answers
export type EsAnswer = { kind: "ok"; result: unknown } | { kind: "empty" } | { kind: "limited"; why: string } | { kind: "bad"; why: string };

/** Sorts one Etherscan answer. A rate-limit message is "limited" (a refusal); anything not in its shape is "bad". */
export function esAnswer(json: unknown): EsAnswer {
  if (!json || typeof json !== "object" || Array.isArray(json)) return { kind: "bad", why: "not an Etherscan answer" };
  const j = json as { status?: unknown; message?: unknown; result?: unknown };
  const status = String(j.status ?? "");
  const message = String(j.message ?? "");
  const resultText = typeof j.result === "string" ? j.result : "";
  if (/rate limit|max calls|too many/i.test(`${message} ${resultText}`)) return { kind: "limited", why: (resultText || message).slice(0, 120) };
  if (status === "1") return j.result == null ? { kind: "bad", why: "no result" } : { kind: "ok", result: j.result };
  if (status === "0" && /no records found/i.test(message)) return { kind: "empty" };
  // Error texts carry no key: "Invalid API Key", "Missing/Invalid API Key", "Free API access is not supported for this chain".
  return { kind: "bad", why: (resultText || message || "status 0").replace(/[A-Za-z0-9]{30,}/g, "…").slice(0, 120) };
}

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ------------------------------------------------------------------ gas
export type Gas = { safe: number; propose: number; fast: number; baseFee: number | null; block: number | null };
/** The gas oracle's three prices in gwei (safe <= propose <= fast), or null for any other shape. */
export function parseGas(result: unknown): Gas | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  const safe = num(r.SafeGasPrice), propose = num(r.ProposeGasPrice), fast = num(r.FastGasPrice);
  if (safe == null || propose == null || fast == null) return null;
  if (safe < 0 || fast > 10_000 || safe > propose + 1e-9 || propose > fast + 1e-9) return null;
  return { safe, propose, fast, baseFee: num(r.suggestBaseFee), block: num(r.LastBlock) };
}

// ------------------------------------------------------------------ supply and burn
export type Supply = { issuedEth: number; stakingEth: number; burntEth: number; withdrawnEth: number; supplyEth: number };
const wei = (v: unknown): number | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).trim();
  if (!/^\d{1,40}$/.test(s)) return null;
  // To Ether without losing the integer part: the last 18 digits are the fraction.
  const pad = s.padStart(19, "0");
  return Number(`${pad.slice(0, -18)}.${pad.slice(-18, -12)}`);
};
/**
 * ethsupply2's four totals in Ether. The supply shown is Etherscan's own sum: Ether issued plus staking rewards minus
 * the fees burnt (withdrawals move staked Ether back, they do not create it). Null outside 90M to 150M ETH.
 */
export function parseSupply(result: unknown): Supply | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  const issuedEth = wei(r.EthSupply), stakingEth = wei(r.Eth2Staking), burntEth = wei(r.BurntFees), withdrawnEth = wei(r.WithdrawnTotal);
  if (issuedEth == null || stakingEth == null || burntEth == null) return null;
  const supplyEth = issuedEth + stakingEth - burntEth;
  if (!(supplyEth > 90e6 && supplyEth < 150e6)) return null;
  return { issuedEth, stakingEth, burntEth, withdrawnEth: withdrawnEth ?? 0, supplyEth };
}

export type SupplySample = { at: number; supplyEth: number; burntEth: number; stakingEth: number };
/**
 * The change over about a day from the kept samples: the newest against the sample closest to 24 hours before it
 * (20 to 30 hours back only, else null). Burn is the growth of burnt fees; net is the supply's change.
 */
export function dayChange(samples: readonly SupplySample[]): { hours: number; burntEth: number; netEth: number; issuedEth: number } | null {
  if (samples.length < 2) return null;
  const sorted = [...samples].sort((a, b) => a.at - b.at);
  const last = sorted[sorted.length - 1];
  let best: SupplySample | null = null;
  for (const s of sorted) {
    const h = (last.at - s.at) / 3_600_000;
    if (h >= 20 && h <= 30 && (!best || Math.abs(h - 24) < Math.abs((last.at - best.at) / 3_600_000 - 24))) best = s;
  }
  if (!best) return null;
  const burnt = last.burntEth - best.burntEth;
  const net = last.supplyEth - best.supplyEth;
  if (burnt < 0) return null;
  return { hours: Math.round(((last.at - best.at) / 3_600_000) * 10) / 10, burntEth: burnt, netEth: net, issuedEth: net + burnt };
}
/** Keeps samples for 36 hours, at most one per 20 minutes. */
export function keepSamples(old: readonly SupplySample[], next: SupplySample): SupplySample[] {
  const kept = old.filter((s) => next.at - s.at <= 36 * 3_600_000 && next.at - s.at >= 20 * 60_000);
  return [...kept, next].sort((a, b) => a.at - b.at);
}

// ------------------------------------------------------------------ stablecoin mints and burns
export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const ISSUE_TOPIC = "0xcb8241adb0c3fdb35b70c24ce35c5eb0c17af7431c99f827d44a445ca624176a"; // Issue(uint256)
export const REDEEM_TOPIC = "0x702d5967f45f6513a38ffc42d6ba9bf230bd40e8f53b16363c7eb4fd2deb9a44"; // Redeem(uint256)
export const ZERO_TOPIC = `0x${"0".repeat(64)}`;
export const USDC = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
export const USDT = "0xdac17f958d2ee523a2206206994597c13d831ec7";
/** A mint or burn of at least this many dollars is listed one by one; smaller ones only count in the totals. */
export const LARGE_USD = 1_000_000;
export const LOG_PAGE = 1000;

export type StableAsk = { coin: "USDC" | "USDT"; side: "mint" | "burn"; address: string; topics: Record<string, string> };
/** The four log queries of a read: USDC by Transfer from/to the zero address, USDT by its own Issue and Redeem events. */
export const STABLE_ASKS: readonly StableAsk[] = [
  { coin: "USDC", side: "mint", address: USDC, topics: { topic0: TRANSFER_TOPIC, topic0_1_opr: "and", topic1: ZERO_TOPIC } },
  { coin: "USDC", side: "burn", address: USDC, topics: { topic0: TRANSFER_TOPIC, topic0_2_opr: "and", topic2: ZERO_TOPIC } },
  { coin: "USDT", side: "mint", address: USDT, topics: { topic0: ISSUE_TOPIC } },
  { coin: "USDT", side: "burn", address: USDT, topics: { topic0: REDEEM_TOPIC } },
];
export const logsUrl = (ask: StableAsk, fromBlock: number, key: string) =>
  esUrl({ module: "logs", action: "getLogs", address: ask.address, fromBlock, toBlock: "latest", ...ask.topics, page: 1, offset: LOG_PAGE }, key);

export type StableEvent = { coin: "USDC" | "USDT"; side: "mint" | "burn"; usd: number; at: string; tx: string; block: number };
const hexNum = (v: unknown): number | null => (typeof v === "string" && /^0x[0-9a-f]{1,16}$/i.test(v) ? parseInt(v, 16) : typeof v === "string" && /^\d{1,16}$/.test(v) ? Number(v) : null);
/** The logs of one ask as events (6 decimals for both coins). A log not in its shape is skipped; a non-list is null. */
export function parseLogs(result: unknown, ask: StableAsk): StableEvent[] | null {
  if (!Array.isArray(result)) return null;
  const out: StableEvent[] = [];
  for (const l of result as Array<Record<string, unknown>>) {
    if (!l || typeof l !== "object" || String(l.address ?? "").toLowerCase() !== ask.address) continue;
    const data = typeof l.data === "string" && /^0x[0-9a-f]{1,64}$/i.test(l.data) ? l.data : null;
    const ts = hexNum(l.timeStamp), block = hexNum(l.blockNumber);
    const tx = typeof l.transactionHash === "string" && /^0x[0-9a-f]{64}$/i.test(l.transactionHash) ? l.transactionHash.toLowerCase() : null;
    if (!data || ts == null || block == null || !tx) continue;
    const usd = Number(BigInt(data)) / 1e6;
    if (!Number.isFinite(usd) || usd <= 0) continue;
    out.push({ coin: ask.coin, side: ask.side, usd, at: new Date(ts * 1000).toISOString(), tx, block });
  }
  return out;
}

export type CoinDay = { coin: "USDC" | "USDT"; minted: number; burnt: number; mints: number; burns: number; net: number; full: boolean };
export type StablesDay = { fromBlock: number; readAt: string; coins: CoinDay[]; large: StableEvent[] };
/** The day's totals per coin and the large events, largest first (at most 12). `full` is false when a page was full. */
export function stablesDay(events: readonly StableEvent[], fromBlock: number, readAt: string, fullPages: ReadonlySet<string> = new Set()): StablesDay {
  const coins: CoinDay[] = (["USDT", "USDC"] as const).map((coin) => {
    const mine = events.filter((e) => e.coin === coin);
    const minted = mine.filter((e) => e.side === "mint").reduce((a, e) => a + e.usd, 0);
    const burnt = mine.filter((e) => e.side === "burn").reduce((a, e) => a + e.usd, 0);
    return { coin, minted, burnt, mints: mine.filter((e) => e.side === "mint").length, burns: mine.filter((e) => e.side === "burn").length, net: minted - burnt, full: !fullPages.has(`${coin}:mint`) && !fullPages.has(`${coin}:burn`) };
  });
  const large = events.filter((e) => e.usd >= LARGE_USD).sort((a, b) => b.usd - a.usd || a.at.localeCompare(b.at)).slice(0, 12);
  return { fromBlock, readAt, coins, large };
}
