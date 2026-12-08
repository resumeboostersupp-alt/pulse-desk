// The live quotes behind "The likeliest winners" (owner 2026-12-07). The board is built from the stored lists, and
// Kalshi's whole list takes about two and a half hours to go round (bets.server.ts BETS_EVERY_HOURS), so almost every
// stored Kalshi quote is older than the hour predict.ts allows and every row read "Thin or stale quote". Here the
// fourteen rows shown are asked of the exchanges once per board build (the board is kept ten minutes):
//   - Kalshi: ONE GET /markets?tickers=… (up to 100 tickers), through the paced queue in bets-guard (one reader,
//     400 ms apart, a refusal cools the host off for 15 minutes). Never called from a developer's machine.
//   - Polymarket: ONE GET gamma /markets?id=… (token ids, fee schedule, game start) and ONE POST clob /books for both
//     tokens of every market.
// At most three board keys (kalshi, polymarket, both) rebuild every ten minutes, so at most 12 Kalshi requests an hour
// (the Kalshi and Both boards) and 24 Polymarket requests an hour from this reader, and only while someone is looking.
import { getJson, timeLeft } from "@/lib/bets-guard";
import { kalshiQuote, polymarketQuote, readBooks, tokensOf, type TwoSidedQuote } from "@/lib/favourite-quote";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";

const safe = (id: string) => typeof id === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(id);

/** Live two-sided quotes by "venue|id". A market the exchange did not answer for is simply absent. */
export async function winnerQuotes(ids: { kalshi: string[]; polymarket: string[] }, deadline = Date.now() + 8000): Promise<{ quotes: Map<string, TwoSidedQuote>; refused: boolean; requests: number }> {
  const quotes = new Map<string, TwoSidedQuote>();
  let refused = false;
  let requests = 0;
  const kalshi = [...new Set(ids.kalshi.filter(safe))].slice(0, 100);
  const poly = [...new Set(ids.polymarket.filter(safe))].slice(0, 100);
  const at = () => new Date().toISOString();
  const kalshiRead = async () => {
    if (!kalshi.length || timeLeft(deadline) < 1500) return;
    requests++;
    const { status, body } = await getJson(`${KALSHI}/markets?limit=100&tickers=${kalshi.map(encodeURIComponent).join(",")}`, { timeoutMs: Math.min(6000, timeLeft(deadline)), share: "live" });
    if (status === 429 || status === 403) refused = true;
    const readAt = at();
    for (const m of (body as { markets?: unknown[] } | null)?.markets ?? []) {
      const q = kalshiQuote(m, readAt);
      const ticker = (m as { ticker?: string }).ticker;
      if (q && ticker) quotes.set(`kalshi|${ticker}`, q);
    }
  };
  const polyRead = async () => {
    if (!poly.length || timeLeft(deadline) < 1500) return;
    requests++;
    const g = await getJson(`${GAMMA}/markets?limit=100&${poly.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`, { timeoutMs: Math.min(5000, timeLeft(deadline)), share: "live" });
    if (g.status === 429 || g.status === 403) refused = true;
    const markets = (Array.isArray(g.body) ? g.body : []) as Array<Record<string, unknown>>;
    const tokens = markets.flatMap((m) => {
      const t = tokensOf(m);
      return t ? [t.yes, t.no] : [];
    });
    if (!tokens.length || timeLeft(deadline) < 1200) return;
    requests++;
    const b = await getJson(`${CLOB}/books`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(tokens.map((token_id) => ({ token_id }))), timeoutMs: Math.min(5000, timeLeft(deadline)), share: "live" });
    if (b.status === 429 || b.status === 403) refused = true;
    const books = readBooks(b.body);
    const readAt = at();
    for (const m of markets) {
      const q = polymarketQuote(m, books, readAt);
      if (q && m.id != null) quotes.set(`polymarket|${String(m.id)}`, q);
    }
  };
  // The two exchanges are different hosts, so they are asked side by side; each host still has one reader.
  await Promise.all([kalshiRead().catch(() => undefined), polyRead().catch(() => undefined)]);
  return { quotes, refused, requests };
}
