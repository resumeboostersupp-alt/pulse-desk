import { createFileRoute } from "@tanstack/react-router";

// The fast lane (assets2-a, 2026-12-14; rules in src/lib/fast-lane.ts). Off unless REALTIME_FAST_LANE=on, when it
// answers 404 fast_lane_off and the page keeps its server-function reads.
//   ?s=A,B,…        prices for up to 20 symbols (the page asks in fixed sorted groups, so pages share the edge copy);
//   ?board=all|kind the widened board's rows;
//   ?coinbases=1    the Kraken coins' half-hourly prices of the last 26 hours (e2e13), kept by the edge for 12 hours so a
//                   server that has just started can measure a 24-hour change without the database;
//   ?futurebases=1  each future's settlement before its session, as kept while it traded (e2e14), kept by the edge for two
//                   hours: what a finished future's day change is measured from on a server that has just started;
//                   Either answers 204 when nothing is held (weak46);
//   ?copy=name      one shared read of Yahoo for every server instance (src21-c, src/lib/src21/copies.ts): a board group,
//                   a daily chart, the VIX card, the 15-minute Bitcoin card, or ten currency pairs' closes. Asked by the
//                   site's own servers; the edge keeps it exactly as long as the copy itself says it may be used;
//   ?status=1       what this server instance holds and has asked this hour, per host, against the ceilings.
// No database on the request path of a price: quotes never touch it (coinbases and futurebases read one kv row each, only
// inside the window and only when the edge has no copy), and the board's kv copy is written only inside the
// collector's database window, after the answer. Answers are public and the edge keeps them 15 s (a signed-in site
// marks them private in server/middleware/family-gate.ts, so then only the browser's own copy applies).
const ENDPOINT = "/api/quotes";
export const Route = createFileRoute("/api/quotes")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [{ apiError, apiJson, checkQuery, limitOutside }, lane] = await Promise.all([import("@/lib/api-http"), import("@/lib/fast-lane")]);
        if (!lane.fastLaneOn(process.env)) return apiError(ENDPOINT, 404, "fast_lane_off", "The fast lane is switched off (REALTIME_FAST_LANE).");
        const url = new URL(request.url);
        // The site's servers share a few addresses, so their reads of shared copies have their own, larger allowance.
        const limited = url.searchParams.has("copy") ? limitOutside(request, `${ENDPOINT}?copy`, Date.now(), 600) : limitOutside(request, ENDPOINT);
        if (limited) return limited;
        const copies = await import("@/lib/src21/copies");
        const bad = checkQuery(url, {
          s: { pattern: /^[A-Za-z0-9.^=,-]{1,520}$/, says: `up to ${lane.FAST_LANE.group} comma-separated symbols` },
          board: { pattern: /^(all|equity|crypto|futures|fx)$/, says: "all, equity, crypto, futures or fx" },
          coinbases: { pattern: /^1$/, says: "1" },
          futurebases: { pattern: /^1$/, says: "1" },
          copy: { pattern: copies.COPY_NAME, says: "a shared copy's name" },
          status: { pattern: /^1$/, says: "1" },
        });
        if (bad) return apiError(ENDPOINT, 400, "bad_query", bad);
        const copy = url.searchParams.get("copy");
        if (copy) {
          try {
            const kept = await (await import("@/lib/src21/copies.server")).copyAnswer(copy);
            if (!kept) return apiError(ENDPOINT, 502, "no_answer", "The source gave no answer for this copy just now.");
            const seconds = copies.edgeSeconds(kept, Date.now());
            return new Response(JSON.stringify(kept), { headers: { "content-type": "application/json", ...(seconds > 0 ? lane.sharedCache(seconds, 0) : { "cache-control": "no-store" }) } });
          } catch {
            return apiError(ENDPOINT, 504, "source_failed", "The source could not be read for this copy just now.");
          }
        }
        // weak46: "nothing held just now" is an ordinary answer (204), never an error; a store that did not answer is one.
        const { keepIntoWindow } = await import("@/lib/weak46/stored-prices");
        const keptCopy = async (read: () => Promise<unknown>, keepS: number, code: string, says: string) => {
          try {
            const kept = await read();
            if (!kept) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
            return new Response(JSON.stringify(kept), { headers: { "content-type": "application/json", ...lane.sharedCache(keepIntoWindow(Date.now(), keepS), 0) } });
          } catch {
            return apiError(ENDPOINT, 503, code, says);
          }
        };
        if (url.searchParams.get("coinbases") === "1") {
          const { coinEdgeAnswer, COIN_EDGE_KEEP_S } = await import("@/lib/e2e3/coin-day-base.server");
          return keptCopy(() => coinEdgeAnswer(Date.now()), COIN_EDGE_KEEP_S, "no_day_back_prices", "The stored coin prices could not be read just now.");
        }
        if (url.searchParams.get("futurebases") === "1") {
          const { futuresEdgeAnswer, FUTURES_EDGE_KEEP_S } = await import("@/lib/futures-session-prev.server");
          return keptCopy(() => futuresEdgeAnswer(Date.now()), FUTURES_EDGE_KEEP_S, "no_settlements", "The futures' stored settlements cannot be read just now.");
        }
        const monitor = await import("@/lib/live-monitor.functions");
        if (url.searchParams.get("status") === "1") {
          return apiJson(request, ENDPOINT, { ok: true, lane: "on", ceilings: lane.FAST_LANE.ceilings, ...monitor.laneStatus() }, { cache: "no-store", asOf: new Date().toISOString(), source: "this server instance's memory" });
        }
        const board = url.searchParams.get("board");
        if (board) {
          const { wideBoard } = await import("@/lib/market.functions");
          const rows = await wideBoard(board === "all" ? null : (board as "equity" | "crypto" | "futures" | "fx"), { fast: true, origin: url.origin });
          if (!rows.length) return apiError(ENDPOINT, 503, "no_prices", "No board prices could be read just now.");
          return new Response(JSON.stringify(rows), { headers: { "content-type": "application/json", ...lane.sharedCache(lane.FAST_LANE.boardMaxAgeS, lane.FAST_LANE.boardSwrS) } });
        }
        const symbols = lane.parseSymbols(url.searchParams.get("s"));
        if (!symbols) return apiError(ENDPOINT, 400, "bad_query", `Give s: 1 to ${lane.FAST_LANE.group} comma-separated symbols, or board, coinbases=1, futurebases=1 or status=1.`);
        const snap = await monitor.snapshotFor(symbols, { bases: false, budget: monitor.laneBudget, origin: url.origin, rest: true });
        // An answer with nothing in it is not shared, so the next ask tries again rather than the edge keeping a gap.
        const shared = snap.quotes.length > 0 && !snap.failed.length;
        // src21-c: when every symbol's exchange is shut and was read after its close, the edge keeps the answer longer.
        const rest = shared ? monitor.restSeconds(symbols, Date.now()) : 0;
        const kept = rest > lane.FAST_LANE.quoteMaxAgeS ? lane.sharedCache(rest, 0) : lane.sharedCache(lane.FAST_LANE.quoteMaxAgeS, lane.FAST_LANE.quoteSwrS);
        return new Response(JSON.stringify(snap), { headers: { "content-type": "application/json", ...(shared ? kept : { "cache-control": "no-store" }) } });
      },
    },
  },
});
