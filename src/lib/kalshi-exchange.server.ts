// Kalshi's exchange status, maintenance schedule and announcements (owner 2026-12-07: "every kalshi source"). Three
// GETs through the paced queue, kept thirty minutes per server instance: about six requests an hour per instance, and
// only while someone has the Kalshi tab open. Never read from a developer's machine.
import { getJson, isRefusal } from "@/lib/bets-guard";
import { parseAnnouncements, parseExchangeStatus, parseMaintenance, type ExchangeState } from "@/lib/kalshi-sources";

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
export const EXCHANGE_KEPT_MS = 30 * 60_000;
let kept: { at: number; p: Promise<(ExchangeState & { readAt: string }) | null> } | null = null;

export function kalshiExchange(now = Date.now()): Promise<(ExchangeState & { readAt: string }) | null> {
  if (kept && now - kept.at < EXCHANGE_KEPT_MS) return kept.p;
  const p = (async () => {
    const [status, schedule, news] = await Promise.all([
      getJson(`${KALSHI}/exchange/status`, { timeoutMs: 5000, share: "live" }),
      getJson(`${KALSHI}/exchange/schedule`, { timeoutMs: 5000, share: "live" }),
      getJson(`${KALSHI}/exchange/announcements`, { timeoutMs: 5000, share: "live" }),
    ]);
    if ([status, schedule, news].some((g) => isRefusal(g.status)) || status.status !== 200) return null;
    return { ...parseExchangeStatus(status.body), maintenance: parseMaintenance(schedule.body, Date.now()), announcements: parseAnnouncements(news.body), readAt: new Date().toISOString() };
  })();
  kept = { at: now, p };
  p.catch(() => (kept = null));
  return p;
}
