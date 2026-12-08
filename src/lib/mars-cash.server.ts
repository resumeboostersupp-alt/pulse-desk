// The USDA cash-price feed for the Commodities tab (2026-12-07): one kept copy in kv ("feed:commod-cash"), read through
// the shared feed loader (feed-cache.server.ts) from the keyless USDA AMS Livestock Mandatory Reporting data mart.
// House rules: one reader for the host, one request at a time; a 403/418/429/451 or a bot-check page pauses the whole
// feed for a day (the loader keeps the pause) and the remaining reports are not asked that run; the host and client are
// never switched; a failed read keeps the last figures. Read every 12 hours on weekdays (the Friday read stands over a
// weekend). Context only: in no score. Parsers: mars-cash.ts.
import { FeedRefused, loadFeed, type FeedDeps, type FeedView, type Getter } from "./feed-cache.server.ts";
import { looksLikeChallenge } from "./outside/commodity-supply.ts";
import { CASH_REPORTS, CASH_SOURCE, DATAMART_HOST, cashRefreshMs, cashUrl, parseBeef, parseDairy, parseHogs, parsePork, parseSteers, type CashData, type CashReport } from "./mars-cash.ts";

/** At least this many of the six reports must parse for a read to replace the kept copy. */
export const MIN_REPORTS = 4;

/** Reads the six reports one after another. A refusal throws (the loader pauses the feed); fewer than four parsed is a failed read. */
export async function readCash(get: Getter, now: number): Promise<CashData | null> {
  const out: CashData = { steersWeek: null, steersDay: null, hogs: null, beef: null, pork: null, dairy: null, failed: [] };
  for (const r of CASH_REPORTS) {
    const json = r.id === "NDPSR";
    const got = await get(cashUrl(r, now), { as: "text", headers: { Accept: json ? "application/json" : "application/xml, text/xml, */*" } });
    if (typeof got === "string" && looksLikeChallenge(got)) throw new FeedRefused(403, DATAMART_HOST);
    let parsed: unknown = null;
    if (typeof got === "string") {
      if (json) {
        try {
          parsed = JSON.parse(got) as unknown;
        } catch {
          parsed = null;
        }
      } else parsed = got;
    }
    const ok = take(out, r.id, parsed);
    if (!ok) out.failed.push(r.id);
  }
  return CASH_REPORTS.length - out.failed.length >= MIN_REPORTS ? out : null;
}

function take(out: CashData, id: CashReport, body: unknown): boolean {
  switch (id) {
    case "LM_CT150":
      return (out.steersWeek = parseSteers(body, "LM_CT150")) != null;
    case "LM_CT100":
      return (out.steersDay = parseSteers(body, "LM_CT100")) != null;
    case "LM_HG201":
      return (out.hogs = parseHogs(body)) != null;
    case "LM_XB403":
      return (out.beef = parseBeef(body)) != null;
    case "LM_PK602":
      return (out.pork = parsePork(body)) != null;
    case "NDPSR":
      return (out.dairy = parseDairy(body)) != null;
  }
}

export function loadCashPrices(deps: FeedDeps = {}): Promise<FeedView<CashData>> {
  const now = deps.now ?? Date.now();
  return loadFeed<CashData>({
    key: "feed:commod-cash", source: CASH_SOURCE, refreshMs: cashRefreshMs(now), budgetMs: 30000, timeoutMs: 12000,
    read: (get) => readCash(get, now),
  }, deps);
}
