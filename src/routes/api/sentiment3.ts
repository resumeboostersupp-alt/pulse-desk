import { createFileRoute } from "@tanstack/react-router";

// "What people are saying" as JSON (sentiment3, 2026-12-12). Store only: never asks an outside host.
//   /api/sentiment3?part=coverage                  how much of the news store each column can stand on, and the
//                                                  measured accuracy of the reading rules
//   /api/sentiment3?symbol=AAPL&kind=equity        one asset's view, as its market page shows it
//   /api/sentiment3?part=board                     the newest daily record as the Sentiment boards read it, the
//                                                  market-wide summary, and the forward tests' running tallies
//   /api/sentiment3?part=gaps                      media7's coverage audit: per market-value tier, how many listed
//                                                  stocks have a story (7 and 37 days), an independent one, a
//                                                  sentiment level and a catalyst date; stories by source; the 25
//                                                  most traded stocks with no story (kept 6 hours)
//   /api/sentiment3?part=sources                   sentiment5's source audit, database window only (409 outside it):
//                                                  per news source items, stories, undated items, tags and newest
//                                                  times (37 days), bet_news (7 days), Yahoo company reads by age,
//                                                  bet_media and bet_mood by age, each kept sentiment copy's time
//   /api/sentiment3?part=corpus&symbol=GC=F        sentiment7, database window only: one futures, index, currency or
//                                                  rates row's stored headlines as its store query returns them
//                                                  (newest 400 in 37 days), with no matching fields, for the corpus
//   /api/sentiment3?part=events                    sentiment7, window only: the media score's change across dated
//                                                  company events on the stored daily records (descriptive)
//   /api/sentiment3?part=betstance                 sentiment7, window only: bet story stance against the price move
//                                                  before and after the site first saw the story (descriptive)
//   /api/sentiment3?part=live                      sentiment7, window only: the live record of the shown tone, its
//                                                  records by state and class and its running tally
const KINDS = "equity|crypto|futures|fx";
export const Route = createFileRoute("/api/sentiment3")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiJson, apiError, checkQuery, limitOutside } = await import("@/lib/api-http");
        const limited = limitOutside(request, "/api/sentiment3");
        if (limited) return limited;
        const url = new URL(request.url);
        const bad = checkQuery(url, { part: { pattern: /^(coverage|board|gaps|sources|corpus|events|betstance|live)$/, says: "coverage, board, gaps, sources, corpus, events, betstance or live" }, symbol: { pattern: /^[A-Za-z0-9^][A-Za-z0-9.=^-]{0,14}$/, says: "a symbol such as AAPL, BTC-USD, CL=F or EURUSD=X" }, kind: { pattern: new RegExp(`^(${KINDS})$`), says: KINDS.split("|").join(", ") } });
        if (bad) return apiError("/api/sentiment3", 400, "bad_query", bad);
        try {
          const [{ getSql }, s3] = await Promise.all([import("@/lib/db"), import("@/lib/sentiment3.server")]);
          const sql = await getSql();
          const symbol = url.searchParams.get("symbol");
          if (url.searchParams.get("part") === "board") {
            const { loadSentimentBoard } = await import("@/lib/sentiment3-day.server");
            const board = await loadSentimentBoard(sql);
            return apiJson(request, "/api/sentiment3", { ok: true, part: "board", board }, { cache: { maxAgeS: 300, swrS: 900 }, asOf: board?.writtenAt ?? null, source: "the site's daily sentiment record (estimates kind sentiment3-day)" });
          }
          if (url.searchParams.get("part") === "sources") {
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return apiError("/api/sentiment3", 409, "outside_window", "The source audit reads the database only in its window (minutes 0-9 and 30-39).");
            const { sentimentAudit } = await import("@/lib/sentiment5/audit.server");
            const sources = await sentimentAudit(sql);
            return apiJson(request, "/api/sentiment3", { ok: true, part: "sources", sources }, { cache: { maxAgeS: 600, swrS: 1200 }, asOf: sources.at, source: "the site's own stores (news_items, bet_news, kv, bet_media, bet_mood, sent_links, entity_sentiment_features)" });
          }
          const part7 = url.searchParams.get("part");
          if (part7 === "corpus" || part7 === "events" || part7 === "betstance" || part7 === "live") {
            // sentiment7: read only, database window only (409 outside it).
            const { tickWindowOpen } = await import("@/lib/tick-window");
            if (!tickWindowOpen(new Date())) return apiError("/api/sentiment3", 409, "outside_window", "This part reads the database only in its window (minutes 0-9 and 30-39).");
            if (part7 === "corpus") {
              if (!symbol) return apiError("/api/sentiment3", 400, "bad_query", "part=corpus needs symbol, a futures, index, currency or rates row such as GC=F.");
              const corpus = await s3.corpusRows(sql, symbol);
              if (!corpus) return apiError("/api/sentiment3", 404, "unknown_asset", "Not a futures, index, currency or rates row.");
              return apiJson(request, "/api/sentiment3", { ok: true, part: "corpus", corpus }, { cache: { maxAgeS: 600, swrS: 1200 }, asOf: new Date().toISOString(), source: "the site's own news store (news_items)" });
            }
            if (part7 === "events") {
              const { eventsRead } = await import("@/lib/sentiment7/descriptive.server");
              const events = await eventsRead(sql);
              return apiJson(request, "/api/sentiment3", { ok: true, part: "events", events }, { cache: { maxAgeS: 600, swrS: 1200 }, asOf: events.at, source: "the site's own stores (estimates sentiment3-day and sentiment4-events, news_items, filing_queue, catalyst_filings)" });
            }
            if (part7 === "betstance") {
              const { betStanceRead } = await import("@/lib/sentiment7/descriptive.server");
              const betstance = await betStanceRead(sql);
              return apiJson(request, "/api/sentiment3", { ok: true, part: "betstance", betstance }, { cache: { maxAgeS: 600, swrS: 1200 }, asOf: betstance.at, source: "the site's own stores (sent_bet_stance, sent_links, bet_ticks, bet_marks)" });
            }
            const { liveStatus } = await import("@/lib/sentiment7/live.server");
            const live = await liveStatus(sql);
            return apiJson(request, "/api/sentiment3", { ok: true, part: "live", live }, { cache: { maxAgeS: 300, swrS: 900 }, asOf: live.at, source: "the site's own store (estimates sentiment7-live, kv sentiment7-live-tally)" });
          }
          if (url.searchParams.get("part") === "gaps") {
            const { coverageAudit } = await import("@/lib/media7/coverage.server");
            const gaps = await coverageAudit(sql);
            return apiJson(request, "/api/sentiment3", { ok: true, part: "gaps", gaps }, { cache: { maxAgeS: 900, swrS: 3600 }, asOf: gaps.at, source: "the site's own stores (screener_rows, news_items, entity_sentiment_features, the Catalysts calendar)" });
          }
          if (url.searchParams.get("part") === "coverage" || !symbol) {
            const coverage = await s3.sentiment3Coverage(sql);
            return apiJson(request, "/api/sentiment3", { ok: true, part: "coverage", coverage }, { cache: { maxAgeS: 300, swrS: 900 }, asOf: coverage.at, source: "the site's own news store (news_items, kv)" });
          }
          const kind = (url.searchParams.get("kind") ?? "equity") as "equity" | "crypto" | "futures" | "fx";
          const view = await s3.sentiment3For(sql, { symbol, kind, reader: "rules-v4" });
          if (!view) return apiError("/api/sentiment3", 404, "unknown_asset", "No such asset.");
          return apiJson(request, "/api/sentiment3", { ok: true, part: "asset", view }, { cache: { maxAgeS: 120, swrS: 600 }, asOf: view.at, source: "the site's own stores (news_items, kv, estimates)" });
        } catch {
          return apiError("/api/sentiment3", 503, "store_unavailable", "The database did not answer.");
        }
      },
    },
  },
});
