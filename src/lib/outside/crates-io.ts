// crates.io download counts for the Rust developer kits of a few chains (sources round 3, 2026-12-08): a second
// adoption sign beside npm. crates.io asks automated readers to name themselves and give a way to reach them in the
// User-Agent, and its own example accepts a site address ("my_crawler (my_crawler.com/info)"), so the site sends its
// product name and public address, never a person's name or email. At most one request a second; the site makes one
// a day, for all the kits at once:
//   GET https://crates.io/api/v1/crates?ids[]=solana-sdk&ids[]=…&per_page=50
//     -> { crates: [{ id, downloads, recent_downloads (last 90 days), updated_at, max_version }], meta: { total } }
// Daily snapshots are kept so a 7-day count can be worked out from the all-time totals. Context only, in no score.

export const CRATES_UA = "PulseDesk/1.0 (https://pulse-desk-kappa-two.vercel.app)";
export const CRATES_API = "https://crates.io/api/v1/crates";
export const CRATES_POLICY = "https://crates.io/data-access";

export const RUST_KITS: Array<{ crate: string; coin: string; chain: string }> = [
  { crate: "bitcoin", coin: "BTC", chain: "Bitcoin" },
  { crate: "alloy", coin: "ETH", chain: "Ethereum" },
  { crate: "solana-sdk", coin: "SOL", chain: "Solana" },
  { crate: "anchor-lang", coin: "SOL", chain: "Solana" },
  { crate: "near-sdk", coin: "NEAR", chain: "NEAR" },
  { crate: "cosmwasm-std", coin: "ATOM", chain: "Cosmos" },
  { crate: "sp-core", coin: "DOT", chain: "Polkadot" },
  { crate: "sui-sdk-types", coin: "SUI", chain: "Sui" },
  { crate: "aptos-sdk", coin: "APT", chain: "Aptos" },
];

export const cratesUrl = () => `${CRATES_API}?${RUST_KITS.map((k) => `ids%5B%5D=${encodeURIComponent(k.crate)}`).join("&")}&per_page=50`;

export type CrateRow = { crate: string; total: number; last90: number | null; updated: string | null; version: string | null };
export type CrateDay = { day: string; rows: CrateRow[] };

/** The kits' counts; a crate without an all-time count is left out (never zero). Pure. */
export function parseCrates(json: unknown): CrateRow[] {
  const list = (json as { crates?: unknown } | null)?.crates;
  if (!Array.isArray(list)) return [];
  const want = new Set(RUST_KITS.map((k) => k.crate));
  const out: CrateRow[] = [];
  for (const c of list as Array<Record<string, unknown>>) {
    const id = typeof c?.id === "string" ? c.id : "";
    if (!want.has(id) || typeof c.downloads !== "number" || !Number.isFinite(c.downloads) || c.downloads < 0) continue;
    out.push({
      crate: id,
      total: c.downloads,
      last90: typeof c.recent_downloads === "number" && Number.isFinite(c.recent_downloads) ? c.recent_downloads : null,
      updated: typeof c.updated_at === "string" ? c.updated_at.slice(0, 10) : null,
      version: typeof c.max_version === "string" ? c.max_version : null,
    });
  }
  return out;
}

/** Downloads over the last 7 days for a crate, from two kept all-time totals at least 7 days apart; null otherwise. Pure. */
export function weekDownloads(days: readonly CrateDay[], crate: string): { count: number; from: string; to: string } | null {
  const sorted = [...days].sort((a, b) => b.day.localeCompare(a.day));
  const newest = sorted[0];
  const a = newest?.rows.find((r) => r.crate === crate);
  if (!newest || !a) return null;
  const cut = new Date(Date.parse(`${newest.day}T00:00:00Z`) - 7 * 86400_000).toISOString().slice(0, 10);
  const then = sorted.find((d) => d.day <= cut && d.rows.some((r) => r.crate === crate));
  const b = then?.rows.find((r) => r.crate === crate);
  if (!then || !b || a.total < b.total) return null;
  return { count: a.total - b.total, from: then.day, to: newest.day };
}
