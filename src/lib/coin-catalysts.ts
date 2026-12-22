// Coin catalysts, pure (owner 2026-12-06: "look at tech catalysts and supply and demand dynamics", not earnings).
// A coin has no earnings, dividends or splits; what moves on a date is the network itself (upgrades, hard forks, the
// Bitcoin halving), derivatives expiries, and the market-wide macro days. No network, no database.
//
//   network      NETWORK_UPGRADES: a hand-entered table, each row with its source, read TABLE_CHECKED. Rows whose date
//                is a developer target and not locked are marked "estimated". More than 60 days after TABLE_CHECKED
//                each row says so and reads "estimated" (pipeline12; no test fails on the calendar any more), and
//                /api/health's hand:network item asks for a re-read before then (hand-tables.ts).
//   halving      computed from the Bitcoin block height (mempool.space): every 210,000 blocks; ten minutes a block is
//                the protocol's target, so the date is an estimate.
//   derivatives  Deribit monthly expiries (last Friday of each month, 08:00 UTC; March, June, September and December
//                are the quarterlies) and CME Bitcoin / Ether futures (last Friday of the month, 4:00 PM London; moved
//                to the US session before when that Friday is a US exchange holiday; London holidays are not applied).
//                Computed by rule; cmegroup.com is not read.
//   unlocks      no free unlock calendar is read: "–" with "paid data only".
//   ETF          spot-ETF decision dates are entered only from a primary source (an SEC or exchange filing); none is
//                entered now, so the list says so.
//   macro        FOMC, CPI and the jobs report from the shared catalyst tables (catalysts.ts), shown as "market-wide".
// Every item is context: "Untested — shown as context, not used in any score."
import { macroCatalysts, lastFriday, daysAway, type Confidence } from "./catalysts.ts";
import { addDays, isSession, previousSession } from "./nyse-calendar.ts";

export const COIN_CATALYST_DAYS = 90;
/**
 * pipeline12 (2026-12-22): the ETH rows were re-read on ethereum.org/roadmap/glamsterdam (mainnet "January 26, 2027 ·
 * Date not yet confirmed"; it still lists the Hoodi fork of 2026-12-15 as the next milestone, so whether that fork went
 * cleanly is not known from it). solana.com answered 429 and was not asked again; its one row (Alpenglow, 2026-10-21)
 * is past and outside every window shown.
 */
export const TABLE_CHECKED = "2026-12-22";
/** Days after TABLE_CHECKED from which each network row says plainly that it was not re-checked (no failing test). */
export const STALE_AFTER_DAYS = 60;

/** The plain dating a network row carries once the table is older than STALE_AFTER_DAYS on `day`, else null. */
export function staleTableText(day: string): string | null {
  const age = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${TABLE_CHECKED}T12:00:00Z`)) / 86_400_000);
  return age > STALE_AFTER_DAYS ? `Not re-checked since ${TABLE_CHECKED} (${age} days): the date may have moved.` : null;
}

export type CoinCatalystKind = "network-upgrade" | "testnet-upgrade" | "halving" | "deribit-quarterly" | "deribit-monthly" | "cme-expiry" | "token-unlock" | "etf-decision" | "fomc" | "cpi" | "jobs";
export type CoinCatalystScope = "network" | "derivatives" | "market-wide";

export type CoinCatalyst = {
  kind: CoinCatalystKind;
  scope: CoinCatalystScope;
  /** Coin it belongs to, or null for every coin (market-wide). */
  coin: string | null;
  title: string;
  date: string;
  time: string | null;
  confidence: Confidence;
  source: string;
  url: string | null;
  detail?: string | null;
};

export const COIN_KIND_WORD: Record<CoinCatalystKind, string> = {
  "network-upgrade": "Network upgrade",
  "testnet-upgrade": "Testnet upgrade",
  halving: "Halving",
  "deribit-quarterly": "Deribit quarterly expiry",
  "deribit-monthly": "Deribit monthly expiry",
  "cme-expiry": "CME futures expiry",
  "token-unlock": "Token unlock",
  "etf-decision": "ETF decision",
  fomc: "Fed decision",
  cpi: "CPI",
  jobs: "Jobs report",
};

/**
 * Network upgrades and hard forks with a date, read 2026-12-06. Past rows are kept so the table shows what it knew.
 *  - ETH Glamsterdam: the Hoodi testnet fork is scheduled for 2026-12-15 19:12 UTC; core developers pencilled mainnet
 *    for Tuesday 2027-01-26 (epoch 505600, about 14:40 UTC) on the 2026-12-03 All Core Devs call, NOT locked: it waits
 *    on a clean Hoodi fork (Bankless, 2026-12-03; ethereum.org's roadmap page still listed it as unconfirmed).
 *  - SOL Alpenglow (Votor consensus) went live on mainnet 2026-10-21 (solana.com/upgrades/alpenglow, "Live on
 *    Mainnet"); its Rotor half has no date.
 *  - BTC: no soft fork is scheduled; the next event is the halving (computed below).
 */
export const NETWORK_UPGRADES: ReadonlyArray<{ coin: string; kind: "network-upgrade" | "testnet-upgrade"; name: string; date: string; time: string | null; confidence: Confidence; source: string; url: string; detail?: string }> = [
  { coin: "SOL", kind: "network-upgrade", name: "Alpenglow (Votor consensus) live on mainnet", date: "2026-10-21", time: "about 13:54 UTC", confidence: "confirmed", source: "Solana, solana.com/upgrades/alpenglow (\"Live on Mainnet\")", url: "https://solana.com/upgrades/alpenglow", detail: "Rotor, the other half, has no date." },
  { coin: "ETH", kind: "testnet-upgrade", name: "Glamsterdam fork on the Hoodi testnet", date: "2026-12-15", time: "19:12 UTC", confidence: "scheduled", source: "Ethereum core developers (Bankless report of the 2026-12-03 All Core Devs call)", url: "https://www.bankless.com/read/news/ethereum-devs-pencil-in-jan-26th-for-glamsterdam-mainnet", detail: "Mainnet is confirmed only after this fork goes cleanly." },
  { coin: "ETH", kind: "network-upgrade", name: "Glamsterdam on mainnet (pencilled in, not locked)", date: "2027-01-26", time: "about 14:40 UTC (epoch 505600)", confidence: "estimated", source: "Ethereum core developers (Bankless report of the 2026-12-03 All Core Devs call); ethereum.org/roadmap/glamsterdam", url: "https://ethereum.org/roadmap/glamsterdam/", detail: "Separates block building from proposing (ePBS) and adds block-level access lists; a 200M gas limit is targeted." },
];

/** Coins the network table has been checked for (a coin not listed here says "not checked" rather than "none known"). */
export const CHECKED_COINS: readonly string[] = ["BTC", "ETH", "SOL"];

// ------------------------------------------------------------------ the halving

export const HALVING_INTERVAL = 210_000;
export const BLOCK_MINUTES = 10;

/** Block reward (BTC) at a height. */
export const subsidyAt = (height: number) => 50 / 2 ** Math.floor(height / HALVING_INTERVAL);

/** Next halving height, blocks left and an estimated date at ten minutes a block. */
export function halvingCountdown(height: number | null | undefined, nowMs: number): { height: number; nextHeight: number; blocksLeft: number; estDate: string; subsidyNow: number; subsidyNext: number } | null {
  if (height == null || !Number.isFinite(height) || height < 0) return null;
  const h = Math.floor(height);
  const nextHeight = (Math.floor(h / HALVING_INTERVAL) + 1) * HALVING_INTERVAL;
  const blocksLeft = nextHeight - h;
  return { height: h, nextHeight, blocksLeft, estDate: new Date(nowMs + blocksLeft * BLOCK_MINUTES * 60_000).toISOString().slice(0, 10), subsidyNow: subsidyAt(h), subsidyNext: subsidyAt(nextHeight) };
}

/** Bitcoin's yearly new supply at today's subsidy, as a share of the coins in circulation. */
export function btcInflation(height: number | null | undefined, circulating: number | null | undefined): number | null {
  if (height == null || circulating == null || !(circulating > 0)) return null;
  return (subsidyAt(height) * 6 * 24 * 365) / circulating;
}

// ------------------------------------------------------------------ expiries

const inWindow = (d: string, from: string, to: string) => d >= from && d <= to;

/** Deribit monthly and quarterly expiries (08:00 UTC, last Friday) in the window. */
export function deribitExpiries(from: string, days = COIN_CATALYST_DAYS): CoinCatalyst[] {
  const to = addDays(from, days);
  const out: CoinCatalyst[] = [];
  const y0 = Number(from.slice(0, 4));
  for (const y of [y0, y0 + 1]) {
    for (let m0 = 0; m0 < 12; m0++) {
      const d = lastFriday(y, m0);
      if (!inWindow(d, from, to)) continue;
      const q = m0 % 3 === 2;
      out.push({ kind: q ? "deribit-quarterly" : "deribit-monthly", scope: "derivatives", coin: null, title: q ? "Deribit quarterly options and futures expiry (BTC, ETH)" : "Deribit monthly options expiry (BTC, ETH)", date: d, time: "08:00 UTC", confidence: "computed", source: "Deribit rule: last Friday of the month, 08:00 UTC", url: "https://www.deribit.com/kb/deribit-introduction-to-options" });
    }
  }
  return out;
}

/** CME Bitcoin and Ether futures last trading days (last Friday of each month, 4:00 PM London). */
export function cmeExpiries(from: string, days = COIN_CATALYST_DAYS): CoinCatalyst[] {
  const to = addDays(from, days);
  const out: CoinCatalyst[] = [];
  const y0 = Number(from.slice(0, 4));
  for (const y of [y0, y0 + 1]) {
    for (let m0 = 0; m0 < 12; m0++) {
      const lf = lastFriday(y, m0);
      const d = isSession(lf) ? lf : previousSession(lf);
      if (!inWindow(d, from, to)) continue;
      out.push({ kind: "cme-expiry", scope: "derivatives", coin: null, title: `CME Bitcoin and Ether futures expire (${new Date(Date.UTC(y, m0, 15)).toLocaleString("en-US", { month: "long", timeZone: "UTC" })} contract)`, date: d, time: "4:00 PM London", confidence: "computed", source: d === lf ? "CME rule: last Friday of the contract month (computed; cmegroup.com not read)" : "CME rule: last Friday of the month, moved to the US session before a holiday (computed; cmegroup.com not read)", url: null });
    }
  }
  return out;
}

// ------------------------------------------------------------------ one coin's list

const ORDER: CoinCatalystKind[] = ["network-upgrade", "halving", "etf-decision", "token-unlock", "fomc", "cpi", "jobs", "deribit-quarterly", "cme-expiry", "deribit-monthly", "testnet-upgrade"];

/** Every catalyst for one coin between `from` and `from + days`, in date order. `height` is Bitcoin's block height (for the halving). */
export function coinCatalysts(coin: string, from: string, opts: { days?: number; height?: number | null; nowMs?: number } = {}): CoinCatalyst[] {
  const days = opts.days ?? COIN_CATALYST_DAYS;
  const to = addDays(from, days);
  const c = coin.toUpperCase();
  const out: CoinCatalyst[] = [];
  for (const u of NETWORK_UPGRADES) {
    if (u.coin !== c || !inWindow(u.date, from, to)) continue;
    const stale = staleTableText(from);
    out.push({ kind: u.kind, scope: "network", coin: c, title: `${u.coin} ${u.name}`, date: u.date, time: u.time, confidence: stale ? "estimated" : u.confidence, source: `${u.source} (read ${TABLE_CHECKED})`, url: u.url, detail: stale ? `${stale}${u.detail ? ` ${u.detail}` : ""}` : (u.detail ?? null) });
  }
  if (c === "BTC") {
    const h = halvingCountdown(opts.height ?? null, opts.nowMs ?? Date.parse(`${from}T12:00:00Z`));
    if (h && inWindow(h.estDate, from, to)) out.push({ kind: "halving", scope: "network", coin: "BTC", title: `Bitcoin halving at block ${h.nextHeight.toLocaleString("en-US")} (reward ${h.subsidyNow} -> ${h.subsidyNext} BTC)`, date: h.estDate, time: null, confidence: "estimated", source: "Computed from the block height (mempool.space), ten minutes a block", url: "https://mempool.space" });
  }
  // Deribit lists BTC and ETH (and SOL, XRP in USDC-settled form); CME lists BTC and ETH futures.
  if (c === "BTC" || c === "ETH") out.push(...deribitExpiries(from, days), ...cmeExpiries(from, days));
  for (const m of macroCatalysts(from, days)) {
    if (m.kind !== "fomc" && m.kind !== "cpi" && m.kind !== "jobs") continue;
    out.push({ kind: m.kind, scope: "market-wide", coin: null, title: m.title, date: m.date, time: m.time, confidence: m.confidence, source: m.source, url: m.url });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** The next network-level catalyst (upgrade or halving), else null. */
export function nextTechCatalyst(list: readonly CoinCatalyst[]): CoinCatalyst | null {
  return list.find((x) => x.scope === "network") ?? null;
}

/** What the list says when a coin has no network event in the window. */
export function noneKnownText(coin: string, days = COIN_CATALYST_DAYS): string {
  return CHECKED_COINS.includes(coin.toUpperCase())
    ? `No network upgrade or hard fork with a date is known for ${coin.toUpperCase()} in the next ${days} days (table checked ${TABLE_CHECKED}).`
    : `– Network upgrades for ${coin.toUpperCase()} are not in the site's table (checked for BTC, ETH and SOL only).`;
}

export const UNLOCKS_TEXT = "– Token unlocks: paid data only (no free unlock calendar is read).";
export const ETF_TEXT = "– ETF decision dates: none entered. Dates are added only from a primary source (an SEC or exchange filing).";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Network upgrade Tue · 51 days". */
export function coinChipText(x: CoinCatalyst, today: string): string {
  const k = daysAway(today, x.date);
  return `${COIN_KIND_WORD[x.kind]} ${WEEKDAY[new Date(`${x.date}T12:00:00Z`).getUTCDay()]} · ${k <= 0 ? "today" : k === 1 ? "tomorrow" : `${k} days`}`;
}
