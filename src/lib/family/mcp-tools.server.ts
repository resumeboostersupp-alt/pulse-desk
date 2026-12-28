// The read-only tools the family's MCP server offers. Each one calls the same loaders the site's own tabs use (the
// createServerFn exports in src/lib/*.functions.ts, run server-side), so a tool reads the same stored data, from the
// same sources, with the same caveats as the page. Nothing here writes, trades, orders or sizes anything, and no tool
// adds an outside host the site does not already read.
//
// Every import is dynamic and inside a handler, so this file loads without the bundler (tests list the tools).
import { type Tool, type ToolResult, ToolInputError } from "./mcp.server.ts";
import { reachTools } from "./reach-tools.server.ts";

const READ_ONLY = "Read-only: it reads data Pulse Desk already shows; it cannot trade, order or change anything. Information only, not advice.";

function text(args: Record<string, unknown>, key: string, max = 60): string {
  const v = args[key];
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function symbolArg(args: Record<string, unknown>): string {
  const s = text(args, "symbol", 15).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.^=-]{0,14}$/.test(s)) throw new ToolInputError("Give a ticker symbol, for example AAPL. Use search_markets to find one.");
  return s;
}

/** Runs each part on its own, so one source that fails leaves the others standing. */
async function parts<T extends Record<string, () => Promise<unknown>>>(jobs: T): Promise<{ data: Record<keyof T, unknown>; failed: string[] }> {
  const keys = Object.keys(jobs) as Array<keyof T>;
  const settled = await Promise.allSettled(keys.map((k) => jobs[k]!()));
  const data = {} as Record<keyof T, unknown>;
  const failed: string[] = [];
  settled.forEach((s, i) => {
    const k = keys[i]!;
    if (s.status === "fulfilled") data[k] = s.value;
    else {
      data[k] = null;
      failed.push(String(k));
    }
  });
  return { data, failed };
}

function failedNote(failed: string[]): string[] {
  return failed.length ? [`Could not read just now: ${failed.join(", ")} (shown as "–").`] : [];
}

const UNTESTED = "Where a result has a test verdict, pass it on: only signals marked 'passed' have held up in Pulse Desk's own tests; 'untested', 'not yet run', 'too few to tell' and 'did not pass' mean the figure is context, not a reason to act.";

const noArgs = { type: "object", properties: {}, additionalProperties: false };

export const FAMILY_TOOLS: Tool[] = [
  {
    name: "search_markets",
    title: "Search markets",
    description: `Find stocks, funds, coins, currencies and futures Pulse Desk knows by name or ticker. Returns up to 15 matches with symbol, name, sector and kind. ${READ_ONLY}`,
    inputSchema: { type: "object", properties: { query: { type: "string", description: "A company name or ticker, e.g. 'apple' or 'AAPL'." } }, required: ["query"], additionalProperties: false },
    run: async (args): Promise<ToolResult> => {
      const q = text(args, "query", 40);
      if (!q) throw new ToolInputError("Give a name or ticker to search for.");
      const { searchUniverse } = await import("@/lib/screener.functions");
      const found = await searchUniverse({ data: { q } });
      return { data: found.map((f) => ({ symbol: f.s, name: f.n, sector: f.sec || "–", industry: f.ind || "–", marketCap: f.cap, kind: f.k ?? "equity" })) };
    },
  },
  {
    name: "get_stock",
    title: "Stock details",
    description: `Everything Pulse Desk shows for one US-listed stock: latest price and change, stored facts (halts, short interest, analyst and insider notes, options activity, which lists it is on), its ratings with their evidence (Signal card or Every stock, Undervalued, model), options-implied move, SEC fundamentals, insider filings, the options lean (being tested, not used in any score) and which of the site's tests apply to it with their verdicts. ${READ_ONLY}`,
    inputSchema: { type: "object", properties: { symbol: { type: "string", description: "Ticker, e.g. AAPL." } }, required: ["symbol"], additionalProperties: false },
    run: async (args) => {
      const symbol = symbolArg(args);
      const { searchUniverse } = await import("@/lib/screener.functions");
      const found = (await searchUniverse({ data: { q: symbol.toLowerCase() } })).find((f) => f.s.toUpperCase() === symbol);
      const kind = found?.k ?? "equity";
      if (kind !== "equity") throw new ToolInputError(`${symbol} is a ${kind} market; use market_board for crypto, currencies and futures.`);
      const name = found?.n ?? symbol;
      const quote = await (async () => {
        const { loadSeries } = await import("@/lib/market.functions");
        const s = await loadSeries({ data: { id: symbol, kind: "equity", symbol, name } });
        // pipeline9: a day change needs the session before; without its bar there is none, and the answer says so.
        const [{ sessionMissing }, { newYorkNow }] = await Promise.all([import("@/lib/prev-close"), import("@/lib/nyse-calendar")]);
        const two = s.bars.slice(-2);
        const gap = two.length === 2 && !/[.^=]/.test(symbol) ? sessionMissing(newYorkNow(two[0].t).day, newYorkNow(two[1].t).day) : null;
        return { price: s.price, change: gap ? null : s.change, ...(gap ? { changeNote: `No day change: the price history has no close for ${gap}, the session before.` } : {}), recentBars: s.bars.slice(-5) };
      })().catch(() => null);
      const price = quote && Number.isFinite(quote.price) ? quote.price : null;
      const { data, failed } = await parts({
        facts: async () => (await (await import("@/lib/stock-facts.functions")).loadStockFacts({ data: { symbols: [symbol] } }))[symbol] ?? null,
        impliedMove: async () => (await import("@/lib/implied-move.functions")).loadImpliedMoveView({ data: { symbol, price } }),
        fundamentals: async () => (await import("@/lib/company-fundamentals.functions")).loadCompanyFundamentals({ data: { symbol, price } }),
        insiderFilings: async () => (await import("@/lib/insider-filings.functions")).loadInsiderFilingsView({ data: { symbol } }),
        optionsLean: async () => (await import("@/lib/options-lean.functions")).loadOptionsLeanView({ data: { symbol } }),
        // ratings4: the stock's own ratings as the pages show them, each with its evidence line (rating-evidence.ts).
        ratings: async () => (await import("@/lib/rating-tool.server")).ratingsFor(await (await import("@/lib/db")).getSql(), symbol),
        tests: async () => {
          const { testedAbout } = await import("@/lib/market-card");
          return testedAbout({ id: symbol, symbol, name, kind: "equity" }).map((r) => ({ id: r.id, asked: r.asked, found: r.found, verdict: r.pill, passed: r.pass }));
        },
      });
      return {
        data: { symbol, name, known: !!found, quote: quote ?? "–", ...data },
        caveats: [
          ...(found ? [] : [`${symbol} is not in Pulse Desk's lists; figures may be missing.`]),
          ...(quote ? [] : ["The price could not be read just now."]),
          "optionsLean is being tested, not used in any score.",
          "ratings: each rating's word as the site shows it, with its evidence line; pass the evidence on with the word. LEANS UP means the rating's record has not passed: not a proven edge.",
          UNTESTED,
          ...failedNote(failed),
        ],
      };
    },
  },
  {
    name: "under_10_lists",
    title: "Under $10 lists",
    description: `The current Under $10 stock lists as the site shows them: the forward record's lists, the business-note lists, today's context (moves, sectors, options and short-sale days) and the exploder forward test, each with its register id, stage and tally. ${READ_ONLY}`,
    inputSchema: noArgs,
    run: async () => {
      const { data, failed } = await parts({
        cheap: async () => {
          const r = await (await import("@/lib/cheap.functions")).loadCheapBoard();
          return { board: r.board, unavailable: r.unavailable };
        },
        businessNotes: async () => (await import("@/lib/cheap-growth.functions")).loadCheapGrowthBoard(),
        context: async () => (await import("@/lib/cheap-context.functions")).loadCheapContextBoard(),
        exploderForward: async () => (await import("@/lib/exploder-forward.functions")).loadExploderForwardBoard(),
      });
      return { data, caveats: ["These lists are forward tests in progress: a stock being on a list is not a recommendation.", UNTESTED, ...failedNote(failed)] };
    },
  },
  {
    name: "options_lean",
    title: "Options lean",
    description: `Whether recent listed options volume for a stock leans to calls or puts, against its own usual share, with the evidence status. Being tested, not used in any score. ${READ_ONLY}`,
    inputSchema: { type: "object", properties: { symbol: { type: "string", description: "Ticker, e.g. AAPL." } }, required: ["symbol"], additionalProperties: false },
    run: async (args) => {
      const symbol = symbolArg(args);
      const view = await (await import("@/lib/options-lean.functions")).loadOptionsLeanView({ data: { symbol } });
      return { data: view ?? "–", caveats: ["Options lean is being tested, not used in any score. Report its evidence status with it.", UNTESTED] };
    },
  },
  {
    name: "screener_and_patterns",
    title: "Screener, plays and volume spikes",
    description: `The stored daily screen (biggest moves, surges, plunges, 63-day highs and lows, with the screen's own record), the current plays and their record, and volume spikes. ${READ_ONLY}`,
    inputSchema: noArgs,
    run: async () => {
      const { data, failed } = await parts({
        screener: async () => {
          const r = await (await import("@/lib/screener.functions")).loadScreener();
          return { board: r.board, unavailable: r.unavailable };
        },
        plays: async () => (await import("@/lib/plays.functions")).loadPlays(),
        volumeSpikes: async () => (await import("@/lib/volume.functions")).loadSpikes(),
      });
      return { data, caveats: ["A screen or pattern flags what moved; each comes with its own record, which you must report.", UNTESTED, ...failedNote(failed)] };
    },
  },
  {
    name: "macro_snapshot",
    title: "Macro snapshot",
    description: `The economy readings Pulse Desk shows: rates, inflation, jobs and the like with their dates, plus the extra macro panel. ${READ_ONLY}`,
    inputSchema: noArgs,
    run: async () => {
      const { data, failed } = await parts({
        readings: async () => (await import("@/lib/macro.functions")).loadMacro(),
        extra: async () => (await import("@/lib/macro-extra.functions")).loadMacroExtraFn(),
      });
      return { data, caveats: ["Readings carry their own dates; a snapshotAt means the stored copy was used.", ...failedNote(failed)] };
    },
  },
  {
    name: "market_board",
    title: "Crypto, futures and currency boards",
    description: `The price board for one kind of market: crypto, futures, fx (currencies) or equity, with price and change. Crypto also includes the crypto mood and derivatives panels. ${READ_ONLY}`,
    inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["crypto", "futures", "fx", "equity"] } }, required: ["kind"], additionalProperties: false },
    run: async (args) => {
      const kind = text(args, "kind", 10) as "crypto" | "futures" | "fx" | "equity";
      if (!["crypto", "futures", "fx", "equity"].includes(kind)) throw new ToolInputError("kind must be crypto, futures, fx or equity.");
      const { data, failed } = await parts({
        board: async () => (await (await import("@/lib/market.functions")).listBoard({ data: { kind } })).map((q) => ({ symbol: q.symbol, name: q.name, price: q.price, change: q.change, ...(q.kind === "crypto" ? { changeBasis: q.dayBasis === "utc-day" ? "since 00:00 UTC" : "last 24 h" } : q.sinceLastTrade ? { changeBasis: "since the session's last trade: the settlement before it is not known yet, so not a day change" } : {}), group: q.group ?? "–", asOf: q.asOf ? new Date(q.asOf).toISOString() : "–" })),
        ...(kind === "crypto"
          ? {
              mood: async () => (await import("@/lib/macro-extra.functions")).loadCryptoMoodFn(),
              derivatives: async () => (await import("@/lib/crypto-derivatives.functions")).loadCryptoDerivativesView(),
            }
          : {}),
      });
      return { data, caveats: [kind === "crypto" ? "change is each coin's move over the last 24 hours (changeBasis says 'since 00:00 UTC' where only that could be read), as a fraction as the site stores it." : "change is the move since the previous close, as a fraction or percent as the site stores it.", ...failedNote(failed)] };
    },
  },
  {
    name: "search_bets",
    title: "Prediction markets",
    description: `Search the stored Kalshi and Polymarket question lists by words, with the crowd's prices, volume and closing time; optionally the venue's own record and the 'where the crowd was wrong' board. ${READ_ONLY}`,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to look for, e.g. 'fed rates' or 'super bowl'." },
        venue: { type: "string", enum: ["kalshi", "polymarket"] },
        includeRecord: { type: "boolean", description: "Also return the venue's record and the crowd-wrong board." },
      },
      additionalProperties: false,
    },
    run: async (args) => {
      const q = text(args, "query", 80);
      const venueRaw = text(args, "venue", 12);
      const venue = venueRaw === "kalshi" || venueRaw === "polymarket" ? venueRaw : undefined;
      const bets = await import("@/lib/bets.functions");
      const { data, failed } = await parts({
        questions: async () => {
          const r = await bets.loadQuestions({ data: { q: q || undefined, venue } });
          return { rows: r.rows, total: r.total, asOf: r.asOf, unavailable: r.unavailable };
        },
        ...(args.includeRecord === true
          ? {
              record: async () => bets.loadBetRecord({ data: { venue: venue ?? "kalshi" } }),
              crowdWrong: async () => (await import("@/lib/mispriced.functions")).loadWrongBoard({ data: { venue } }),
            }
          : {}),
      });
      return { data, caveats: ["Prices are the crowd's odds as last stored (see asOf), not Pulse Desk's forecast. Any model edge is only meaningful where its test passed.", UNTESTED, ...failedNote(failed)] };
    },
  },
  {
    name: "weather",
    title: "Weather",
    description: `The weather desk: each city's forecast and the exchanges' temperature questions as the site shows them, plus the weather forward record. ${READ_ONLY}`,
    inputSchema: noArgs,
    run: async () => {
      const { data, failed } = await parts({
        cities: async () => (await import("@/lib/weather.functions")).loadWeather(),
        forwardRecord: async () => (await import("@/lib/weather-forward.functions")).loadWeatherForward(),
      });
      return { data, caveats: ["Forecasts are probabilities, and the forward record says how the site's own weather reads have done so far.", UNTESTED, ...failedNote(failed)] };
    },
  },
  {
    name: "news",
    title: "News",
    description: `Headlines: the site's news board, or a company's recent headlines when a symbol is given. ${READ_ONLY}`,
    inputSchema: { type: "object", properties: { symbol: { type: "string", description: "Optional ticker for company news." } }, additionalProperties: false },
    run: async (args) => {
      if (text(args, "symbol")) {
        const symbol = symbolArg(args);
        const news = await (await import("@/lib/market.functions")).loadCompanyNews({ data: { symbol } });
        return { data: news, caveats: ["Headlines are from public feeds; the lean is a word count, not a test-backed signal."] };
      }
      const board = await (await import("@/lib/news-board.functions")).loadNewsBoard();
      return { data: board ?? "–", caveats: ["Headlines are from public feeds as last read (see at)."] };
    },
  },
  {
    name: "test_results",
    title: "Test results",
    description: `Pulse Desk's register of pre-registered tests and each one's verdict (passed, passed in part, did not pass, too few to tell, running, not yet run…). Filter by words or give an id. ${READ_ONLY}`,
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Words to match in the id or claim." }, id: { type: "string", description: "An exact register id." } }, additionalProperties: false },
    run: async (args) => {
      const { registeredTests } = await import("@/lib/model.functions");
      const all = await registeredTests();
      const id = text(args, "id", 120);
      const q = text(args, "query", 80).toLowerCase();
      const rows = all
        .filter((t) => (id ? t.id === id : q ? `${t.id} ${t.claimFull}`.toLowerCase().includes(q) : true))
        .map((t) => ({ id: t.id, registered: t.date, claim: id ? t.claimFull : t.claim, verdict: t.verdict, said: t.said, parts: t.parts, name: t.name }));
      const counts: Record<string, number> = {};
      for (const t of all) counts[t.verdict] = (counts[t.verdict] ?? 0) + 1;
      return { data: { total: all.length, verdictCounts: counts, matches: rows.length, tests: rows }, caveats: ["Only 'passed' means a rule held up in its pre-registered test; report the verdict with any claim."] };
    },
  },
  {
    name: "feed_health",
    title: "Feed health",
    description: `The site's own daily health check: whether the collector, stored data, forward records and outside sources were healthy at the last check, item by item (red first). ${READ_ONLY}`,
    inputSchema: noArgs,
    run: async () => {
      const view = await (await import("@/lib/health-daily.functions")).loadDailyHealthView();
      return { data: view, caveats: ["This is the stored result of the last daily check (see at and ageHours), not a fresh run."] };
    },
  },  // reach (nextlevel bet 11): the token's own person's My day and alerts.
  ...reachTools(async () => (await import("@/lib/db")).getSql()),
];
