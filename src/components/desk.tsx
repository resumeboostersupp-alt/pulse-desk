import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, Newspaper, RefreshCw, Search, Star } from "lucide-react";
import { listBoard, loadBoard, loadBtcPulse, loadCatalysts, loadCompanyNews, loadContext, loadEvents, loadGrowth, loadSeries, scanSetups, type BoardCard, type BtcPulse, type Catalyst, type CompanyNews, type ContextCard, type GrowthHit, type Headline, type Quote, type Series, type Setup } from "@/lib/market.functions";
import { analyze, fmt, pct, type Signal } from "@/lib/signals";
import { backtest, type TestRow } from "@/lib/backtest-results";
import { estimateBtc } from "@/lib/btc-estimate";
import { dailyVol, entryLevels, entryVerdict, exitLevels, planLevels, type EntryClass, type EntryLevel, type PlanLevel } from "@/lib/entry";
import { crowdResults } from "@/lib/crowd-results";
import { entryResults } from "@/lib/entry-results";
import { bandLabel } from "@/lib/events";
import { loadRecord, type RecordResult, type RecordRow } from "@/lib/ledger.functions";
import { LIVE_FEED_URL, previousClose, readFrame } from "@/lib/live-feed";
import { loadEconomy, loadPolitics, type EconEvent, type Field, type Politics } from "@/lib/odds.functions";
import { SCREENS } from "@/lib/screens";
import { screenResults } from "@/lib/screen-results";
import { loadScreener, searchUniverse, type Found, type ScreenerResult } from "@/lib/screener.functions";
import { TREND_RULES, monthEnds } from "@/lib/trend";
import { trendResults } from "@/lib/trend-results";
import { MACRO_STATES, MACRO_TARGETS } from "@/lib/macro";
import { loadMacro, type MacroReading } from "@/lib/macro.functions";
import { macroResults, type MacroRow } from "@/lib/macro-results";
import { loadNfl, type NflBoard, type NflPick } from "@/lib/nfl.functions";
import { POSITIONS, type Pos } from "@/lib/nfl-model";

type Tab = "today" | "equity" | "futures" | "crypto" | "fx" | "setups" | "screener" | "macro" | "econ" | "politics" | "nfl" | "record" | "report" | "markets" | "events";

export function Desk() {
  const fetchBoard = useServerFn(listBoard);
  const fetchSeries = useServerFn(loadSeries);
  const fetchEvents = useServerFn(loadEvents);
  const fetchSetups = useServerFn(scanSetups);
  const fetchContext = useServerFn(loadContext);
  const fetchBoardCards = useServerFn(loadBoard);
  const fetchGrowth = useServerFn(loadGrowth);
  const fetchNews = useServerFn(loadCompanyNews);
  const fetchPulse = useServerFn(loadBtcPulse);
  const fetchCatalysts = useServerFn(loadCatalysts);
  const fetchMacro = useServerFn(loadMacro);
  const fetchNfl = useServerFn(loadNfl);
  const fetchRecord = useServerFn(loadRecord);
  const fetchScreener = useServerFn(loadScreener);
  const fetchEconomy = useServerFn(loadEconomy);
  const fetchPolitics = useServerFn(loadPolitics);
  const [economy, setEconomy] = useState<EconEvent[] | null>(null);
  const [politics, setPolitics] = useState<Politics | null>(null);
  const [screener, setScreener] = useState<ScreenerResult | null>(null);
  const [record, setRecord] = useState<RecordResult | null>(null);
  const [nfl, setNfl] = useState<NflBoard | null>(null);
  const [nflError, setNflError] = useState<string | null>(null);
  const [macro, setMacro] = useState<MacroReading[] | null>(null);
  const [catalysts, setCatalysts] = useState<Catalyst[] | null>(null);

  const [tab, setTab] = useState<Tab>("today");
  const [watch, setWatch] = useState<WatchItem[]>([]);
  const [showFeeds, setShowFeeds] = useState(false);
  const [setups, setSetups] = useState<Setup[] | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [board, setBoard] = useState<Quote[] | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Quote | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [news, setNews] = useState<CompanyNews | null>(null);
  const [pulse, setPulse] = useState<BtcPulse | null>(null);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [events, setEvents] = useState<Headline[] | null>(null);
  const [spyBars, setSpyBars] = useState<Series["bars"] | null>(null);
  const [btcBars, setBtcBars] = useState<Series["bars"] | null>(null);
  const [context, setContext] = useState<ContextCard[] | null>(null);
  const [calls, setCalls] = useState<BoardCard[] | null>(null);
  const [growth, setGrowth] = useState<GrowthHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<string[]>([]);
  const [quoteQuery, setQuoteQuery] = useState("");
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const priorClose = useRef(new Map<string, number>());
  const liveTicks = useRef(new Map<string, { price: number; asOf: number }>());
  const [liveIds, setLiveIds] = useState<string[]>([]);
  const [socket, setSocket] = useState<"connecting" | "live" | "down">("connecting");
  const [tape, setTape] = useState<"connecting" | "live" | "down">("connecting");
  // A market counts as streaming only while its last tick is under 90 seconds old.
  const freshIds = () => {
    const cut = Date.now() - 90_000;
    return [...liveTicks.current.entries()].filter(([, tick]) => tick.asOf >= cut).map(([id]) => id);
  };
  const [now, setNow] = useState(() => Date.now());

  function takeBoard(rows: Quote[]) {
    for (const row of rows) {
      if (row.kind !== "crypto") continue;
      const prev = priorCloseOf(row);
      if (prev) priorClose.current.set(row.id, prev);
    }
    setBoard(rows.map((row) => {
      const tick = liveTicks.current.get(row.id);
      if (!tick || (row.asOf != null && tick.asOf < row.asOf)) return row;
      const prev = priorClose.current.get(row.id);
      return prev ? { ...row, price: tick.price, asOf: tick.asOf, change: tick.price / prev - 1 } : { ...row, price: tick.price, asOf: tick.asOf };
    }));
    setCheckedAt(Date.now());
    setLiveIds(freshIds());
  }
  const [span, setSpan] = useState<60 | 120 | 250 | 500 | 1260 | 2520>(1260);
  const [show20, setShow20] = useState(true);
  const [show50, setShow50] = useState(true);
  const [show200, setShow200] = useState(false);
  const [showLevels, setShowLevels] = useState(true);

  async function refresh() {
    setBusy(true);
    setBoardError(null);
    const notes: string[] = [];
    // Each feed reports as it lands, so the list in the sidebar fills in live.
    const note = (line: string) => {
      notes.push(line);
      setHealth([...notes]);
    };
    setHealth([]);
    // Prices come first: every other screen opens faster once the board is in.
    try {
      const rows = await fetchBoard();
      takeBoard(rows);
      setSelected((cur) => cur ?? rows.find((r) => r.symbol === "SPY") ?? rows[0] ?? null);
      note(`Prices ${rows.length}`);
    } catch (err) {
      setBoardError(err instanceof Error ? err.message : "Could not load markets");
      note("Prices failed");
    } finally {
      setBusy(false);
    }
    // The rest do not depend on each other, so they load side by side.
    await Promise.all([
      fetchSeries({ data: { id: "SPY", kind: "equity", symbol: "SPY", name: "S&P 500 ETF" } }).then((spy) => setSpyBars(spy.bars)).catch(() => setSpyBars(null)),
      fetchSeries({ data: { id: "BTC-USD", kind: "crypto", symbol: "BTC", name: "Bitcoin" } }).then((btc) => setBtcBars(btc.bars)).catch(() => setBtcBars(null)),
      fetchRecord().then((result) => {
        setRecord(result);
        note(result.record ? "Record" : "Record: no database");
      }).catch(() => note("Record failed")),
      fetchPulse().then((row) => {
        setPulse(row);
        note("Bitcoin 15m");
      }).catch(() => {
        setPulse(null);
        note("Bitcoin 15m failed");
      }),
      fetchScreener().then((found) => {
        setScreener(found);
        note(found.board ? `Screener ${found.board.scanned}` : "Screener: no database");
      }).catch(() => note("Screener failed")),
      (async () => {
        try {
          setNflError(null);
          const slate = await fetchNfl();
          setNfl(slate);
          note(`NFL ${slate.games.length}`);
        } catch (err) {
          setNflError(err instanceof Error ? err.message : "NFL feed unavailable");
          note("NFL failed");
        }
      })(),
      fetchEconomy().then((rows) => {
        setEconomy(rows);
        note(`Economy ${rows.length}`);
      }).catch(() => {
        setEconomy([]);
        note("Economy failed");
      }),
      fetchPolitics().then((data) => {
        setPolitics(data);
        note(`Politics ${data.kalshi.length + data.poly.length}`);
      }).catch(() => {
        setPolitics({ kalshi: [], poly: [], matches: [] });
        note("Politics failed");
      }),
      fetchMacro().then((readings) => {
        setMacro(readings);
        note(`Macro ${readings.length}`);
      }).catch(() => {
        setMacro([]);
        note("Macro failed");
      }),
      fetchCatalysts().then((upcoming) => {
        setCatalysts(upcoming);
        note(`Catalysts ${upcoming.length}`);
      }).catch(() => {
        setCatalysts([]);
        note("Catalysts failed");
      }),
      fetchContext().then((strip) => {
        setContext(strip);
        note(`Context ${strip.length}`);
      }).catch(() => {
        setContext([]);
        note("Context failed");
      }),
      fetchEvents().then((headlines) => {
        setEvents(headlines);
        note(`News ${headlines.length}`);
      }).catch(() => {
        setEvents([]);
        note("News failed");
      }),
      fetchBoardCards().then((boardCards) => {
        setCalls(boardCards);
        note(`Forecasts ${boardCards.length}`);
      }).catch(() => {
        setCalls([]);
        note("Forecasts failed");
      }),
      fetchGrowth().then((filings) => {
        setGrowth(filings);
        note(`Filings ${filings.length}`);
      }).catch(() => {
        setGrowth([]);
        note("Filings failed");
      }),
      (async () => {
        try {
          setSetupError(null);
          const scanned = await fetchSetups();
          setSetups(scanned);
          note(`Scan ${scanned.length}`);
        } catch (err) {
          setSetupError(err instanceof Error ? err.message : "Scan failed");
          note("Scan failed");
        }
      })(),
    ]);
  }

  // The address bar carries the open tab and market, so a page can be linked to and Back works.
  const linked = useRef(false);
  useEffect(() => {
    const read = () => {
      const params = new URLSearchParams(window.location.search);
      const wanted = params.get("tab");
      setTab(wanted && (TAB_IDS as string[]).includes(wanted) ? (wanted as Tab) : "today");
      const id = params.get("s");
      const kind = params.get("k");
      if (id) {
        setSelected((cur) => (cur?.id === id ? cur : { id, symbol: params.get("sym") ?? id, name: params.get("n") ?? id, kind: kind === "crypto" || kind === "fx" || kind === "futures" ? kind : "equity", price: 0, change: 0 }));
      }
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    if (!linked.current) {
      linked.current = true;
      return;
    }
    const params = new URLSearchParams();
    if (tab !== "today") params.set("tab", tab);
    if (tab === "markets" && selected) {
      params.set("s", selected.id);
      params.set("k", selected.kind);
      if (selected.symbol !== selected.id) params.set("sym", selected.symbol);
      if (selected.name !== selected.id) params.set("n", selected.name);
    }
    const query = params.toString();
    const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, "", next);
  }, [tab, selected]);

  useEffect(() => {
    setWatch(loadWatch());
  }, []);
  const toggleWatch = (quote: Quote) => {
    setWatch((cur) => {
      const next = cur.some((item) => item.id === quote.id) ? cur.filter((item) => item.id !== quote.id) : [...cur, { id: quote.id, symbol: quote.symbol, name: quote.name, kind: quote.kind }];
      try {
        window.localStorage.setItem("pulse-desk-watch", JSON.stringify(next));
      } catch { /* a private window cannot store it; the list still works until the page closes */ }
      return next;
    });
  };
  const openMarket = (quote: Quote) => {
    setSelected(board?.find((row) => row.id === quote.id) ?? quote);
    setTab("markets");
  };

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const polling = useRef(false);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (polling.current) return;
      polling.current = true;
      void fetchBoard()
        .then((rows) => {
          if (rows.length) takeBoard(rows);
        })
        .catch(() => {})
        .finally(() => {
          polling.current = false;
        });
      void fetchPulse().then((row) => setPulse(row)).catch(() => {});
    }, 15_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stop = false;
    let retry = 0;
    let flush = 0;
    const paint = () => {
      flush = 0;
      setBoard((cur) => (cur ? cur.map((row) => {
        const tick = liveTicks.current.get(row.id);
        if (!tick || (row.asOf != null && tick.asOf < row.asOf)) return row;
        const prev = priorClose.current.get(row.id);
        return prev ? { ...row, price: tick.price, asOf: tick.asOf, change: tick.price / prev - 1 } : { ...row, price: tick.price, asOf: tick.asOf };
      }) : cur));
      setLiveIds(freshIds());
      setSocket("live");
    };
    const connect = () => {
      if (stop) return;
      ws = new WebSocket("wss://ws-feed.exchange.coinbase.com");
      setSocket("connecting");
      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: "subscribe", product_ids: COIN_IDS, channels: ["ticker"] }));
      };
      ws.onmessage = (event) => {
        let msg: { type?: string; product_id?: string; price?: string; time?: string };
        try {
          msg = JSON.parse(String(event.data)) as typeof msg;
        } catch {
          return;
        }
        if (msg.type !== "ticker" || !msg.product_id || !msg.price) return;
        const price = Number(msg.price);
        if (!Number.isFinite(price)) return;
        const asOf = msg.time ? Date.parse(msg.time) : Date.now();
        liveTicks.current.set(msg.product_id, { price, asOf: Number.isFinite(asOf) ? asOf : Date.now() });
        if (!flush) flush = window.setTimeout(paint, 1000);
      };
      ws.onclose = () => {
        setSocket("down");
        if (!stop) retry = window.setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      stop = true;
      window.clearTimeout(retry);
      window.clearTimeout(flush);
      ws?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stocks, funds, futures and currencies: one socket for every row on the board.
  const feedKey = (board ?? []).filter((quote) => quote.kind !== "crypto" && quote.feed).map((quote) => `${quote.feed}>${quote.id}`).join(",");
  useEffect(() => {
    if (!feedKey) return;
    const byFeed = new Map(feedKey.split(",").map((pair) => pair.split(">") as [string, string]));
    let ws: WebSocket | null = null;
    let stop = false;
    let retry = 0;
    let flush = 0;
    const paint = () => {
      flush = 0;
      setBoard((cur) => (cur ? cur.map((row) => {
        const tick = liveTicks.current.get(row.id);
        if (!tick || (row.asOf != null && tick.asOf < row.asOf)) return row;
        const prev = priorClose.current.get(row.id);
        return prev ? { ...row, price: tick.price, asOf: tick.asOf, change: tick.price / prev - 1 } : { ...row, price: tick.price, asOf: tick.asOf };
      }) : cur));
      setLiveIds(freshIds());
    };
    const connect = () => {
      if (stop) return;
      ws = new WebSocket(LIVE_FEED_URL);
      setTape("connecting");
      ws.onopen = () => {
        setTape("live");
        ws?.send(JSON.stringify({ subscribe: [...byFeed.keys()] }));
      };
      ws.onmessage = (event) => {
        const tick = readFrame(String(event.data));
        const id = tick ? byFeed.get(tick.id) : undefined;
        if (!tick || !id) return;
        liveTicks.current.set(id, { price: tick.price, asOf: tick.time });
        const prev = previousClose(tick);
        if (prev) priorClose.current.set(id, prev);
        if (!flush) flush = window.setTimeout(paint, 1000);
      };
      ws.onclose = () => {
        setTape("down");
        if (!stop) retry = window.setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      stop = true;
      window.clearTimeout(retry);
      window.clearTimeout(flush);
      ws?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedKey]);

  useEffect(() => {
    if (!selected) return;
    let cancel = false;
    setLoadingSeries(true);
    setSeriesError(null);
    setSeries(null);
    setNews(null);
    void fetchSeries({
      data: { id: selected.id, kind: selected.kind, symbol: selected.symbol, name: selected.name },
    })
      .then((s) => {
        if (!cancel) setSeries(s);
      })
      .catch((err: unknown) => {
        if (!cancel) {
          setSeries(null);
          setSeriesError(err instanceof Error ? err.message : "History unavailable");
        }
      })
      .finally(() => {
        if (!cancel) setLoadingSeries(false);
      });
    if (selected.kind === "equity") {
      void fetchNews({ data: { symbol: selected.symbol } })
        .then((row) => {
          if (!cancel) setNews(row);
        })
        .catch(() => {
          if (!cancel) setNews(null);
        });
    }
    return () => {
      cancel = true;
    };
  }, [selected]);

  const signal: Signal | null = useMemo(
    () => {
      if (!series) return null;
      // A coin is read against Bitcoin and a stock against the S&P, the same as the scan.
      // Futures and currencies have no benchmark here, so none is claimed.
      if (series.kind === "crypto") return analyze(series.bars, series.id === "BTC-USD" ? undefined : btcBars ?? undefined, "Bitcoin");
      if (series.kind === "equity") return analyze(series.bars, series.id === "SPY" ? undefined : spyBars ?? undefined);
      return analyze(series.bars);
    },
    [series, spyBars, btcBars],
  );

  const entry = useMemo(() => {
    if (!series) return null;
    const scored = entryResults.classes.find((cls) => cls.kind === series.kind);
    const closes = series.bars.map((bar) => bar.c).filter((c) => Number.isFinite(c) && c > 0);
    const vol = dailyVol(closes, closes.length - 1, 20);
    if (!scored || !vol) return null;
    const last = closes[closes.length - 1];
    return { scored, levels: entryLevels(scored.grid, last, vol), exits: exitLevels(scored.riseGrid, last, vol), plans: planLevels(last, vol) };
  }, [series]);

  const chartData = useMemo(() => {
    const bars = series?.bars ?? [];
    const closes = bars.map((b) => b.c);
    const roll = (n: number, i: number) => {
      if (i + 1 < n) return null;
      let s = 0;
      for (let k = i - n + 1; k <= i; k++) s += closes[k];
      return s / n;
    };
    return bars.slice(-span).map((b, idx) => {
      const i = closes.length - Math.min(bars.length, span) + idx;
      return {
        label: new Date(b.t).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        c: b.c,
        sma20: roll(20, i),
        sma50: roll(50, i),
        sma200: roll(200, i),
      };
    });
  }, [series, span]);

  const needle = quoteQuery.trim().toLowerCase();
  const shownQuotes = (board ?? []).filter((quote) => !needle || quote.symbol.toLowerCase().includes(needle) || quote.name.toLowerCase().includes(needle));
  const quoteGroups: Array<[string, Quote[]]> = [
    ["Stocks", shownQuotes.filter((quote) => quote.kind === "equity")],
    ["Futures", shownQuotes.filter((quote) => quote.kind === "futures")],
    ["Crypto", shownQuotes.filter((quote) => quote.kind === "crypto")],
    ["FX", shownQuotes.filter((quote) => quote.kind === "fx")],
  ];

  return (
    <div className="min-h-screen bg-bg text-fg lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="border-b border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r">
        <button type="button" onClick={() => setTab("today")} className="flex w-full items-center gap-3 px-4 py-4 text-left">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-ink">
            <Activity size={18} />
          </span>
          <span>
            <span className="block text-base font-semibold tracking-tight">Pulse Desk</span>
            <span className="block font-mono text-[11px] text-muted">
              {liveIds.length ? `${liveIds.length} markets streaming` : tape === "live" ? "Connected · markets closed" : "No live tape"}
            </span>
          </span>
        </button>
        <nav aria-label="Sections" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:overflow-y-auto">
          {NAV.map((group) => (
            <Fragment key={group.label || "home"}>
              {group.label && <p className="hidden px-3 pb-1 pt-4 text-[10px] uppercase tracking-wider text-muted lg:block">{group.label}</p>}
              {group.items.map((item) => (
                <TabButton
                  key={item.id}
                  active={tab === item.id}
                  onClick={() => setTab(item.id)}
                  label={item.id === "markets" && selected ? `${selected.symbol} chart` : item.label}
                />
              ))}
            </Fragment>
          ))}
        </nav>
        <div className="hidden border-t border-border px-4 py-3 lg:block">
          <button type="button" onClick={() => setShowFeeds((open) => !open)} aria-expanded={showFeeds} className="flex w-full items-center justify-between text-xs text-muted hover:text-fg">
            <span>
              {health.some((line) => line.endsWith("failed")) ? <span className="text-down">{health.filter((line) => line.endsWith("failed")).length} feeds failed</span> : health.length >= 14 ? `${health.length} feeds loaded` : `Loading feeds… ${health.length} of 14`}
            </span>
            <span className="font-mono text-[11px]">{showFeeds ? "hide" : "show"}</span>
          </button>
          {showFeeds && (
            <ul className="mt-2 space-y-1">
              {health.map((line) => (
                <li key={line} className={`font-mono text-[11px] ${line.endsWith("failed") ? "text-down" : "text-muted"}`}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-bg/90 px-4 py-3 backdrop-blur lg:px-8">
          <div className="min-w-0 max-w-xl flex-1">
            <MarketSearch board={board ?? []} onPick={openMarket} />
          </div>
          <span className="hidden items-center gap-2 font-mono text-[11px] text-muted sm:flex">
            <span className={`h-2 w-2 rounded-full ${liveIds.length ? "bg-up" : "bg-muted"}`} />
            {liveIds.length ? "Live" : "Closed"}
          </span>
          <button type="button" onClick={() => void refresh()} aria-label="Refresh every feed" title="Refresh every feed" className="rounded-md border border-border p-2 text-muted hover:text-fg">
            <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
          </button>
        </header>
        <main className="px-4 py-5 lg:px-8">
        {tab === "today" && (
          <Today
            board={board}
            record={record}
            screener={screener}
            nfl={nfl}
            macro={macro}
            catalysts={catalysts}
            pulse={pulse}
            context={context}
            now={now}
            watch={watch}
            onGo={setTab}
            onOpen={openMarket}
          />
        )}
        {tab === "crypto" && <BtcCard price={board?.find((quote) => quote.id === "BTC-USD")?.price ?? null} pulse={pulse} now={now} />}

        {tab === "equity" || tab === "futures" || tab === "crypto" || tab === "fx" ? (
          <>
            <PriceBook
              title={assetPage[tab].title}
              blurb={assetPage[tab].blurb}
              groups={[[assetPage[tab].title, shownQuotes.filter((quote) => quote.kind === tab)]]}
              allQuotes={board ?? []}
              total={shownQuotes.filter((quote) => quote.kind === tab).length}
              loading={!board && !boardError}
              error={boardError}
              query={quoteQuery}
              onQuery={setQuoteQuery}
              checkedAt={checkedAt}
              liveIds={liveIds}
              socket={socket}
              tape={tape}
              now={now}
              stockAsOf={sessionDate(board, tab === "crypto" ? "crypto" : tab === "fx" ? "fx" : tab === "futures" ? "futures" : "equity")}
              onOpen={(quote) => {
                setSelected(quote);
                setTab("markets");
              }}
            />
            {tab === "equity" && (
              <>
                <Conviction />
                <CatalystList rows={catalysts} />
                <CallBoard cards={calls} />
              </>
            )}
          </>
        ) : tab === "events" ? (
          <Events events={events} />
        ) : tab === "macro" ? (
          <Macro readings={macro} />
        ) : tab === "nfl" ? (
          <Nfl board={nfl} error={nflError} />
        ) : tab === "econ" ? (
          <Economy events={economy} />
        ) : tab === "politics" ? (
          <PoliticsPage data={politics} />
        ) : tab === "screener" ? (
          <Screener
            result={screener}
            onOpen={(market, price, change) => {
              setSelected({ id: market.s, symbol: market.s, name: market.n, kind: "equity", price, change });
              setTab("markets");
            }}
          />
        ) : tab === "record" ? (
          <RecordPage record={record} />
        ) : tab === "setups" ? (
          <Setups
            setups={setups}
            error={setupError}
            growth={growth}
            spyCloses={spyBars?.map((bar) => bar.c) ?? null}
            onOpen={(s) => {
              const match = board?.find((q) => q.id === s.id);
              setSelected(
                match ?? { id: s.id, symbol: s.symbol, name: s.name, kind: s.kind, price: s.last, change: 0 },
              );
              setTab("markets");
            }}
          />
        ) : tab === "report" ? (
          <Report setups={setups} error={setupError} growth={growth} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            <aside className="rounded-xl border border-border bg-surface">
              <p className="border-b border-border px-4 py-3 text-xs font-medium uppercase tracking-wider text-muted">
                Prices
              </p>
              <div className="border-b border-border px-3 py-2">
                <input
                  value={quoteQuery}
                  onChange={(event) => setQuoteQuery(event.target.value)}
                  placeholder="Filter symbol or name"
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none"
                />
              </div>
              {boardError && <p className="px-4 py-6 text-sm text-down">{boardError}</p>}
              {!board && !boardError && <p className="px-4 py-6 text-sm text-muted">Loading public quotes…</p>}
              {board && shownQuotes.length === 0 && <p className="px-4 py-6 text-sm text-muted">No symbol matches.</p>}
              <div className="max-h-[70vh] overflow-auto">
                {quoteGroups.map(([label, rows]) =>
                  rows.length ? (
                    <div key={label}>
                      <p className="px-4 pt-3 text-[11px] uppercase tracking-wider text-muted">{label}</p>
                      <ul>
                        {rows.map((q) => (
                          <li key={q.id}>
                            <button
                              type="button"
                              onClick={() => setSelected(q)}
                              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left ${
                                selected?.id === q.id ? "bg-surface-2" : "hover:bg-surface-2"
                              }`}
                            >
                              <span>
                                <span className="block text-sm font-medium">{q.symbol}</span>
                                <span className="block text-xs text-muted">{q.name}</span>
                              </span>
                              <span className="text-right">
                                <span className="block font-mono text-sm">{q.price ? fmt(q.price) : "—"}</span>
                                <span className={`block font-mono text-xs ${q.change >= 0 ? "text-up" : "text-down"}`}>
                                  {q.price ? pct(q.change) : ""}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null,
                )}
              </div>
            </aside>

            <section className="rounded-xl border border-border bg-surface p-4">
              {!selected && <p className="text-sm text-muted">Pick a market.</p>}
              {selected && (
                <>
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-muted">{selected.kind}</p>
                      <h1 className="text-2xl font-semibold tracking-tight">
                        {selected.symbol}
                        <span className="ml-2 text-base font-normal text-muted">{selected.name}</span>
                        <button
                          type="button"
                          onClick={() => toggleWatch(selected)}
                          aria-pressed={watch.some((item) => item.id === selected.id)}
                          aria-label={watch.some((item) => item.id === selected.id) ? "Remove from watchlist" : "Add to watchlist"}
                          title={watch.some((item) => item.id === selected.id) ? "Remove from watchlist" : "Add to watchlist"}
                          className="ml-3 inline-flex align-middle text-muted hover:text-primary"
                        >
                          <Star size={18} className={watch.some((item) => item.id === selected.id) ? "fill-primary text-primary" : ""} />
                        </button>
                      </h1>
                    </div>
                    <p className="font-mono text-2xl">
                      {fmt(series?.price ?? selected.price)}
                      <span
                        className={`ml-2 text-sm ${(series?.change ?? selected.change) >= 0 ? "text-up" : "text-down"}`}
                      >
                        {pct(series?.change ?? selected.change)}
                      </span>
                    </p>
                  </div>

                  <div className="mb-3 flex flex-wrap gap-2">
                    {([
                      [60, "3M"],
                      [120, "6M"],
                      [250, "1Y"],
                      [500, "2Y"],
                      [1260, "5Y"],
                      [2520, "10Y"],
                    ] as const).map(([days, label]) => (
                      <button key={label} type="button" onClick={() => setSpan(days)} className={`rounded-md border px-2 py-1 font-mono text-[11px] ${span === days ? "border-primary bg-primary text-primary-ink" : "border-border text-muted"}`}>{label}</button>
                    ))}
                    <button type="button" onClick={() => setShow20((v) => !v)} className={`rounded-md border px-2 py-1 font-mono text-[11px] ${show20 ? "border-primary text-primary" : "border-border text-muted"}`}>20-day</button>
                    <button type="button" onClick={() => setShow50((v) => !v)} className={`rounded-md border px-2 py-1 font-mono text-[11px] ${show50 ? "border-primary text-fg" : "border-border text-muted"}`}>50-day</button>
                    <button type="button" onClick={() => setShow200((v) => !v)} className={`rounded-md border px-2 py-1 font-mono text-[11px] ${show200 ? "border-primary text-fg" : "border-border text-muted"}`}>200-day</button>
                    <button type="button" onClick={() => setShowLevels((v) => !v)} className={`rounded-md border px-2 py-1 font-mono text-[11px] ${showLevels ? "border-primary text-fg" : "border-border text-muted"}`}>1.5× / 2.2×</button>
                  </div>
                  <div className="h-72 w-full">
                    {loadingSeries && <p className="text-sm text-muted">Loading history…</p>}
                    {seriesError && <p className="text-sm text-down">{seriesError}</p>}
                    {!loadingSeries && !seriesError && chartData.length === 0 && (
                      <p className="text-sm text-muted">No daily history came back for this symbol.</p>
                    )}
                    {!loadingSeries && chartData.length > 0 && (
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                          <XAxis dataKey="label" hide />
                          <YAxis domain={["auto", "auto"]} hide />
                          <Tooltip
                            contentStyle={{
                              background: "#181e1a",
                              border: "1px solid #2c352f",
                              borderRadius: 8,
                              fontSize: 12,
                            }}
                            labelStyle={{ color: "#8d988f" }}
                          />
                          {showLevels && signal?.stop != null && (
                            <ReferenceLine y={signal.stop} stroke="#e15d4f" strokeDasharray="4 4" />
                          )}
                          {showLevels && signal?.target != null && (
                            <ReferenceLine y={signal.target} stroke="#3cbe78" strokeDasharray="4 4" />
                          )}
                          {showLevels && entry?.levels.map((level) => (
                            <ReferenceLine key={level.odds} y={level.price} stroke="#d6f25c" strokeOpacity={0.55} strokeDasharray="2 6" />
                          ))}
                          {show50 && <Line type="monotone" dataKey="sma50" stroke="#8d988f" dot={false} strokeWidth={1} />}
                          {show200 && <Line type="monotone" dataKey="sma200" stroke="#6f8f9a" dot={false} strokeWidth={1} />}
                          {show20 && <Line type="monotone" dataKey="sma20" stroke="#d6f25c" dot={false} strokeWidth={1.5} />}
                          <Area type="monotone" dataKey="c" stroke="#e7efe8" fill="#e7efe8" fillOpacity={0.06} strokeWidth={2} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                  <p className="mt-2 font-mono text-[11px] text-muted">White price{show20 ? " · lime 20-day" : ""}{show50 ? " · gray 50-day" : ""}{show200 ? " · blue 200-day" : ""}{showLevels ? " · green 2.2× move · red 1.5× move · dotted lime entry levels" : ""}. Ten years of daily closes are loaded. The green line is not a price target.</p>

                  {entry && <EntryLevels levels={entry.levels} scored={entry.scored} />}
                  {entry && <ExitLevels exits={entry.exits} plans={entry.plans} scored={entry.scored} />}
                  {series && <TrendNote bars={series.bars} kind={series.kind} />}
                  {signal && <Plan signal={signal} />}
                  {news && <NewsLean news={news} change20={signal?.change20 ?? null} />}
                  {selected.kind === "fx" && (
                    <p className="mt-3 text-xs text-muted">FX quotes are spot levels. Change may be session-only.</p>
                  )}
                  {selected.kind === "futures" && (
                    <p className="mt-3 text-xs text-muted">Futures are the front contract. A price here is not an entry.</p>
                  )}
                </>
              )}
            </section>
          </div>
        )}
        </main>
      </div>
    </div>
  );
}

type WatchItem = { id: string; symbol: string; name: string; kind: Quote["kind"] };

function loadWatch(): WatchItem[] {
  try {
    const raw = window.localStorage.getItem("pulse-desk-watch");
    const parsed = raw ? (JSON.parse(raw) as WatchItem[]) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string" && typeof item.symbol === "string").slice(0, 60) : [];
  } catch {
    return [];
  }
}

const NAV: Array<{ label: string; items: Array<{ id: Tab; label: string }> }> = [
  { label: "", items: [{ id: "today", label: "Today" }] },
  { label: "Markets", items: [{ id: "equity", label: "Stocks" }, { id: "futures", label: "Futures" }, { id: "crypto", label: "Crypto" }, { id: "fx", label: "Currencies" }, { id: "markets", label: "Chart" }] },
  { label: "Find", items: [{ id: "screener", label: "Screener" }, { id: "setups", label: "Patterns" }] },
  { label: "Events", items: [{ id: "econ", label: "Economy" }, { id: "politics", label: "Politics" }, { id: "nfl", label: "NFL" }, { id: "macro", label: "Macro" }, { id: "events", label: "News" }] },
  { label: "Proof", items: [{ id: "record", label: "Record" }, { id: "report", label: "Tests" }] },
];
const TAB_IDS: Tab[] = NAV.flatMap((group) => group.items.map((item) => item.id));

/** How much a figure has earned: scored on unseen history, scored and found empty, or still waiting. */
function Badge({ tone, children }: { tone: "scored" | "none" | "pending"; children: ReactNode }) {
  const look = tone === "scored" ? "border-up/40 text-up" : tone === "pending" ? "border-primary/40 text-primary" : "border-border text-muted";
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${look}`}>{children}</span>;
}

function Card({ title, badge, action, onAction, children }: { title: string; badge?: ReactNode; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-xl border border-border bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">{title}</h2>
        {badge}
      </div>
      <div className="flex-1 px-4 py-3">{children}</div>
      {action && onAction && (
        <button type="button" onClick={onAction} className="border-t border-border px-4 py-2 text-left text-xs text-primary hover:bg-surface-2">
          {action} →
        </button>
      )}
    </section>
  );
}

function QuoteRow({ symbol, name, price, change, onClick }: { symbol: string; name: string; price: number | null; change: number | null; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-baseline justify-between gap-3 py-1.5 text-left hover:text-primary">
        <span className="min-w-0 truncate">
          <span className="font-mono text-sm">{symbol}</span>
          <span className="ml-2 text-xs text-muted">{name}</span>
        </span>
        <span className="shrink-0 text-right font-mono text-xs">
          {price ? fmt(price, price < 20 ? 4 : 2) : ""}
          {change != null && price ? <span className={`ml-2 ${change >= 0 ? "text-up" : "text-down"}`}>{pct(change)}</span> : null}
        </span>
      </button>
    </li>
  );
}

function Today({
  board,
  record,
  screener,
  nfl,
  macro,
  catalysts,
  pulse,
  context,
  now,
  watch,
  onGo,
  onOpen,
}: {
  board: Quote[] | null;
  record: RecordResult | null;
  screener: ScreenerResult | null;
  nfl: NflBoard | null;
  macro: MacroReading[] | null;
  catalysts: Catalyst[] | null;
  pulse: BtcPulse | null;
  context: ContextCard[] | null;
  now: number;
  watch: WatchItem[];
  onGo: (tab: Tab) => void;
  onOpen: (quote: Quote) => void;
}) {
  const rec = record?.record ?? null;
  const levels = rec ? [...rec.entry, ...rec.exit] : [];
  const graded = rec ? levels.reduce((sum, row) => sum + row.graded, 0) + rec.btc.graded + rec.nfl.reduce((sum, row) => sum + row.graded, 0) : 0;
  const waiting = rec ? levels.reduce((sum, row) => sum + row.pending, 0) + rec.btc.pending + rec.nfl.reduce((sum, row) => sum + row.pending, 0) : 0;
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(0)}%` : "—");

  const movers = [...(board ?? [])].filter((quote) => quote.price && Number.isFinite(quote.change)).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6);
  const btcLive = board?.find((quote) => quote.id === "BTC-USD")?.price ?? pulse?.last ?? null;
  const left = pulse ? Math.round((Date.parse(pulse.settle) - now) / 1000) : null;
  const est = pulse?.model && btcLive != null && left != null && left > 0 ? estimateBtc(pulse.model, pulse.line, btcLive, left) : null;

  const scan = screener?.board ?? null;
  const surges = scan ? scan.rows.filter((row) => row.surge || row.plunge).sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0)).slice(0, 5) : [];
  const games = (nfl?.games ?? []).filter((game) => game.state === "pre").slice(0, 3);
  const statesOn = (macro ?? []).flatMap((reading) => reading.states.filter((state) => state.on).map((state) => state.label));
  const soon = (catalysts ?? []).slice(0, 5);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Today</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          What is moving, what is coming up, and how the site's own estimates have held up. A green badge means the figure was scored on history it was not built on. Grey means it was scored and showed nothing.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Track record" badge={<Badge tone={graded ? "scored" : "pending"}>{graded ? "Graded live" : "Filling in"}</Badge>} action="See the full record" onAction={() => onGo("record")}>
          {!record && <p className="text-sm text-muted">Loading…</p>}
          {record && !rec && <p className="text-sm text-down">No database is attached, so nothing is being recorded.</p>}
          {rec && (
            <>
              <p className="font-mono text-3xl tracking-tight text-primary">{graded.toLocaleString()}</p>
              <p className="text-sm">estimates graded, {waiting.toLocaleString()} waiting on their outcome.</p>
              <ul className="mt-3 space-y-1 font-mono text-xs text-muted">
                <li>Bitcoin side called right: {share(rec.btc.hits, rec.btc.graded)} of {rec.btc.graded}</li>
                <li>Bitcoin 80% range held: {share(rec.btc.inRange, rec.btc.graded)}</li>
                <li>{rec.prices.points.toLocaleString()} price points stored</li>
              </ul>
            </>
          )}
        </Card>

        <Card title="Bitcoin, this 15 minutes" badge={<Badge tone="scored">Range scored</Badge>} action="Open crypto" onAction={() => onGo("crypto")}>
          {!est && <p className="text-sm text-muted">{btcLive ? "Waiting for the next window." : "Waiting for the live print."}</p>}
          {est && left != null && (
            <>
              <p className="font-mono text-3xl tracking-tight">{fmt(est.mid)}</p>
              <p className="text-sm">estimated close in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.</p>
              <ul className="mt-3 space-y-1 font-mono text-xs text-muted">
                <li>80% range {fmt(est.low)} to {fmt(est.high)}</li>
                <li>
                  Closes above its open: <span className={est.pAbove >= 0.5 ? "text-up" : "text-down"}>{Math.round(est.pAbove * 100)}%</span>
                </li>
              </ul>
            </>
          )}
        </Card>

        <Card title="Your watchlist" action={watch.length ? undefined : "Find a market"} onAction={() => onGo("screener")}>
          {!watch.length && <p className="text-sm text-muted">Nothing starred yet. Open any market's chart and press the star to keep it here.</p>}
          <ul className="divide-y divide-border">
            {watch.map((item) => {
              const live = board?.find((quote) => quote.id === item.id);
              return <QuoteRow key={item.id} symbol={item.symbol} name={item.name} price={live?.price ?? null} change={live?.change ?? null} onClick={() => onOpen({ ...item, price: live?.price ?? 0, change: live?.change ?? 0 })} />;
            })}
          </ul>
        </Card>

        <Card title="Biggest moves on the board" action="All stocks" onAction={() => onGo("equity")}>
          {!board && <p className="text-sm text-muted">Loading prices…</p>}
          <ul className="divide-y divide-border">
            {movers.map((quote) => (
              <QuoteRow key={quote.id} symbol={quote.symbol} name={quote.name} price={quote.price} change={quote.change} onClick={() => onOpen(quote)} />
            ))}
          </ul>
        </Card>

        <Card
          title={scan?.day ? `Unusual days, ${scan.day}` : "Unusual days"}
          badge={<Badge tone="none">No edge on history</Badge>}
          action={scan ? `All ${scan.scanned.toLocaleString()} stocks scanned` : "Open the screener"}
          onAction={() => onGo("screener")}
        >
          {!screener && <p className="text-sm text-muted">Loading the scan…</p>}
          {screener && !scan?.day && <p className="text-sm text-muted">No scan stored yet.</p>}
          <ul className="divide-y divide-border">
            {surges.map((row) => {
              const market = screener?.names[row.symbol];
              return (
                <li key={row.symbol}>
                  <button type="button" onClick={() => onOpen({ id: row.symbol, symbol: row.symbol, name: market?.n ?? row.symbol, kind: "equity", price: row.close, change: row.ret1 })} className="flex w-full items-baseline justify-between gap-3 py-1.5 text-left hover:text-primary">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-sm">{row.symbol}</span>
                      <span className="ml-2 text-xs text-muted">{market?.n ?? ""}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs">
                      <span className={row.ret1 >= 0 ? "text-up" : "text-down"}>{pct(row.ret1)}</span>
                      <span className="ml-2 text-muted">{row.z != null ? `${Math.abs(row.z).toFixed(1)}×` : ""}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title="Next games" badge={<Badge tone="scored">Picks scored</Badge>} action="All games" onAction={() => onGo("nfl")}>
          {!nfl && <p className="text-sm text-muted">Loading games…</p>}
          {nfl && !games.length && <p className="text-sm text-muted">No games left to kick off this week.</p>}
          <ul className="space-y-3">
            {games.map((game) => (
              <li key={game.id}>
                <p className="text-sm font-medium">
                  {game.away} at {game.home}
                  <span className="ml-2 font-mono text-[11px] font-normal text-muted" suppressHydrationWarning>
                    {new Date(game.when).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {(["RB", "WR", "TE"] as const).map((position) => (game.picks[position][0] ? `${position} ${game.picks[position][0].name}` : null)).filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Macro states on now" badge={<Badge tone="none">No edge on history</Badge>} action="Open macro" onAction={() => onGo("macro")}>
          {!macro && <p className="text-sm text-muted">Loading readings…</p>}
          {macro && !statesOn.length && <p className="text-sm text-muted">None of the thirteen states is on.</p>}
          <ul className="space-y-1.5 text-sm">
            {statesOn.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </Card>

        <Card title="Coming up" action="Earnings and the Fed" onAction={() => onGo("equity")}>
          {!catalysts && <p className="text-sm text-muted">Loading the calendar…</p>}
          {catalysts && !soon.length && <p className="text-sm text-muted">Nothing scheduled for the names on this desk in the next eight sessions.</p>}
          <ul className="space-y-2">
            {soon.map((row) => (
              <li key={`${row.when}-${row.name}`} className="flex items-baseline justify-between gap-3 text-sm">
                <span>{row.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-muted">{row.when}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <ContextStrip cards={context} />
    </div>
  );
}

function Metric({ label, value, detail, note }: { label: string; value: string; detail: string; note: string }) {
  return (
    <article className="rounded-xl border border-border bg-surface px-5 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-2 font-mono text-4xl tracking-tight text-primary">{value}</p>
      <p className="mt-2 text-sm text-fg">{detail}</p>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </article>
  );
}

function TabButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm lg:w-full ${active ? "bg-primary text-primary-ink" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
    >
      {label}
    </button>
  );
}

function NewsLean({ news, change20 }: { news: CompanyNews; change20: number | null }) {
  const tone = news.lean === "positive" ? "text-up" : news.lean === "negative" ? "text-down" : "text-muted";
  const label = news.lean === "positive" ? "Positive lean" : news.lean === "negative" ? "Negative lean" : news.lean === "mixed" ? "Mixed headlines" : "No clear lean";
  const priceNote = change20 == null
    ? "The latest headlines are not an entry. There is no headline archive in this desk, so the word list was not in the accuracy test."
    : `The last 20 sessions are ${change20 >= 0 ? "up" : "down"} ${(Math.abs(change20) * 100).toFixed(1)}%. Headlines lean ${news.lean}. That comparison is the current tape, not a tested forecast. Yahoo's feed has no old headlines, and the news archive that could have been scored returned a rate limit, so media is not allowed to create a buy.`;
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-xs uppercase tracking-wider text-muted">Company headlines</p>
      <p className={`mt-1 text-sm font-medium ${tone}`}>{label}</p>
      <p className="mt-1 text-xs text-muted">
        Counted from a fixed word list on the latest Yahoo headlines for {news.symbol}. {priceNote}
      </p>
      <ul className="mt-3 space-y-2">
        {news.headlines.map((item) => (
          <li key={item.url} className="text-sm">
            <a href={item.url} target="_blank" rel="noreferrer" className="hover:underline">
              {item.title}
            </a>
          </li>
        ))}
      </ul>
      {!news.headlines.length && <p className="mt-2 text-sm text-muted">No headlines returned.</p>}
    </div>
  );
}

const KIND_NAME: Record<string, string> = { equity: "stocks and funds", crypto: "coins", fx: "currencies", futures: "futures" };

function EntryLevels({ levels, scored }: { levels: EntryLevel[]; scored: EntryClass }) {
  const mid = scored.rows.find((row) => row.odds === 0.5) ?? scored.rows[0];
  const verdict = mid ? entryVerdict(mid) : "no difference";
  const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
  return (
    <div className="mt-4 rounded-xl border border-primary/40 bg-surface-2 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Entry levels, next {entryResults.horizon} sessions</p>
        <Badge tone="scored">Fill odds scored</Badge>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {levels.map((level) => {
          const row = scored.rows.find((r) => r.odds === level.odds);
          return (
            <div key={level.odds} className="rounded-xl border border-border bg-bg px-3 py-3">
              <p className="text-[11px] uppercase tracking-wider text-muted">{Math.round(level.odds * 100)}% chance to fill</p>
              <p className="mt-1 font-mono text-lg">{fmt(level.price, level.price < 20 ? 4 : 2)}</p>
              <p className="font-mono text-[11px] text-muted">
                {level.below < 0.0005 ? "at the market" : `${(level.below * 100).toFixed(2)}% below`}
                {row ? ` · filled ${((100 * row.fills.hits) / Math.max(1, row.fills.n)).toFixed(0)}% when scored` : ""}
              </p>
            </div>
          );
        })}
      </div>
      {mid && (
        <p className="mt-3 text-sm text-muted">
          Scored on {scored.cases.toLocaleString()} cases across {scored.names} {KIND_NAME[scored.kind] ?? scored.kind} that the levels were not built on ({scored.from} to {scored.to}). These say how likely a price is to trade, not which way the market goes next.{" "}
          {verdict === "costs"
            ? `In ${KIND_NAME[scored.kind] ?? scored.kind}, waiting at the 50% level instead of buying at once made the average entry worse by ${signed(mid.improvement).slice(1)}: when the order did not fill, the market had usually moved up without it.`
            : verdict === "pays"
              ? `In ${KIND_NAME[scored.kind] ?? scored.kind}, waiting at the 50% level instead of buying at once improved the average entry by ${signed(mid.improvement).slice(1)} (give or take ${(mid.improvementSe * 100).toFixed(2)}%). That is one stretch of history and the margin is thin.`
              : `In ${KIND_NAME[scored.kind] ?? scored.kind}, waiting at the 50% level instead of buying at once made no measurable difference to the average entry (${signed(mid.improvement)}, give or take ${(mid.improvementSe * 100).toFixed(2)}%).`}
        </p>
      )}
    </div>
  );
}

function TrendNote({ bars, kind }: { bars: Series["bars"]; kind: string }) {
  const months = monthEnds(bars.filter((bar) => Number.isFinite(bar.c) && bar.c > 0).map((bar) => ({ d: new Date(bar.t).toISOString().slice(0, 10), c: bar.c })));
  const closes = months.map((month) => month.c);
  const readings = TREND_RULES.map((rule) => ({ rule, up: rule.up(closes, closes.length - 1) })).filter((row) => row.up != null);
  if (!readings.length) return null;
  const scored = trendResults.rows.find((row) => row.kind === kind && row.rule === "mom12");
  const held = trendResults.rows.filter((row) => row.kind === kind && row.verdict === "holds in both halves").length;
  const pc = (x: number) => `${(x * 100).toFixed(0)}%`;
  return (
    <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Trend</p>
        <Badge tone="none">No edge on direction</Badge>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {readings.map(({ rule, up }) => (
          <span key={rule.id} className={`rounded-md border border-border bg-bg px-2 py-1 font-mono text-[11px] ${up ? "text-up" : "text-down"}`}>
            {rule.label}: {up ? "yes" : "no"}
          </span>
        ))}
      </div>
      {scored && (
        <p className="mt-3 text-sm text-muted">
          {held
            ? `${held} of these rules separated up months from down months in both halves of history for ${KIND_NAME[kind] ?? kind}.`
            : `None of these rules told the next month's direction in ${KIND_NAME[kind] ?? kind}: months after an up reading were not reliably better than months after a down one.`}{" "}
          Holding {KIND_NAME[kind] ?? kind} only while higher than 12 months ago returned {pc(scored.trend.yearly)} a year with a worst fall of {pc(Math.abs(scored.trend.worstFall))}, against {pc(scored.always.yearly)} and {pc(Math.abs(scored.always.worstFall))} for always holding ({scored.from} to {scored.to}).
        </p>
      )}
    </div>
  );
}

function TrendTests() {
  const pc = (x: number, digits = 1) => `${x >= 0 ? "" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;
  const label = (id: string) => TREND_RULES.find((rule) => rule.id === id)?.label ?? id;
  const held = trendResults.rows.filter((row) => row.verdict === "holds in both halves").length;
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">Trend-following, scored</p>
      <p className="mt-2 text-sm">
        {held ? `${held} of ${trendResults.rows.length} rule-and-class pairs separated up months from down months in both halves of history.` : `No trend rule told the next month's direction in any asset class.`} The gap columns are the average next-month return after an up reading minus after a down reading; a rule needs a gap two standard errors above zero in both halves. The last columns compare always holding with holding only while the trend is up. Run on {trendResults.generatedAt.slice(0, 10)}.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Class</th>
              <th className="py-1 pr-3 font-medium">Rule</th>
              <th className="py-1 pr-3 font-medium">Gap, first half</th>
              <th className="py-1 pr-3 font-medium">Gap, second half</th>
              <th className="py-1 pr-3 font-medium">Always: a year / worst fall</th>
              <th className="py-1 pr-3 font-medium">Trend: a year / worst fall</th>
              <th className="py-1 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {trendResults.rows.map((row) => (
              <tr key={`${row.kind}-${row.rule}`} className="border-t border-border">
                <td className="py-2 pr-3 font-sans">{KIND_NAME[row.kind] ?? row.kind} ({row.names})</td>
                <td className="py-2 pr-3 font-sans text-muted">{label(row.rule)}</td>
                <td className="py-2 pr-3">{pc(row.first.gap)} ({row.first.t.toFixed(1)} se)</td>
                <td className="py-2 pr-3">{pc(row.second.gap)} ({row.second.t.toFixed(1)} se)</td>
                <td className="py-2 pr-3">{pc(row.always.yearly, 0)} / {pc(row.always.worstFall, 0)}</td>
                <td className="py-2 pr-3">{pc(row.trend.yearly, 0)} / {pc(row.trend.worstFall, 0)}</td>
                <td className={`py-2 font-sans ${row.verdict.startsWith("holds") ? "text-up" : "text-muted"}`}>{row.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-1 text-xs text-muted">
        {trendResults.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
        <li>Re-run with <span className="font-mono">npm run backtest:trend</span>.</li>
      </ul>
    </section>
  );
}

function ExitLevels({ exits, plans, scored }: { exits: EntryLevel[]; plans: PlanLevel[]; scored: EntryClass }) {
  const digits = (price: number) => (price < 20 ? 4 : 2);
  const pc = (hits: number, n: number) => `${Math.round((100 * hits) / Math.max(1, n))}%`;
  const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
  return (
    <div className="mt-4 rounded-xl border border-border bg-surface-2 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Exit levels, next {entryResults.horizon} sessions</p>
        <Badge tone="scored">Odds scored</Badge>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {exits.map((level) => {
          const row = scored.exits.find((r) => r.odds === level.odds);
          return (
            <div key={level.odds} className="rounded-xl border border-border bg-bg px-3 py-3">
              <p className="text-[11px] uppercase tracking-wider text-muted">{Math.round(level.odds * 100)}% chance to trade</p>
              <p className="mt-1 font-mono text-lg">{fmt(level.price, digits(level.price))}</p>
              <p className="font-mono text-[11px] text-muted">
                {level.below > -0.0005 ? "at the market" : `${(-level.below * 100).toFixed(2)}% above`}
                {row ? ` · traded ${pc(row.fills.hits, row.fills.n)} when scored` : ""}
              </p>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-sm font-semibold uppercase tracking-wider text-primary">Stop and target, bought at this price</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Plan</th>
              <th className="py-1 pr-3 font-medium">Stop</th>
              <th className="py-1 pr-3 font-medium">Target</th>
              <th className="py-1 pr-3 font-medium">Target first</th>
              <th className="py-1 pr-3 font-medium">Stop first</th>
              <th className="py-1 pr-3 font-medium">Neither</th>
              <th className="py-1 font-medium">Average result</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {plans.map((plan) => {
              const row = scored.plans.find((r) => r.id === plan.id);
              if (!row) return null;
              const none = row.target.n - row.target.hits - row.stop.hits;
              return (
                <tr key={plan.id} className="border-t border-border">
                  <td className="py-2 pr-3 font-sans">{plan.label}</td>
                  <td className="py-2 pr-3 text-down">{fmt(plan.stopPrice, digits(plan.stopPrice))}</td>
                  <td className="py-2 pr-3 text-up">{fmt(plan.targetPrice, digits(plan.targetPrice))}</td>
                  <td className="py-2 pr-3">{pc(row.target.hits, row.target.n)}</td>
                  <td className="py-2 pr-3">{pc(row.stop.hits, row.stop.n)}</td>
                  <td className="py-2 pr-3 text-muted">{pc(none, row.target.n)}</td>
                  <td className="py-2">{signed(row.average)} ± {(row.averageSe * 100).toFixed(2)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">
        The odds are what happened on {scored.cases.toLocaleString()} cases the levels were not built on. A session that touched both stop and target is counted as the stop. Simply holding {KIND_NAME[scored.kind] ?? scored.kind} for the same {entryResults.horizon} sessions averaged {signed(scored.hold)}, so a plan's average result only means something next to that: none of these plans picks a direction, they only cut the range of outcomes.
      </p>
    </div>
  );
}

function CrowdTests() {
  const pc = (x: number | null, digits = 1) => (x == null ? "—" : `${(x * 100).toFixed(digits)}%`);
  const h = crowdResults.headToHead;
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs uppercase tracking-wider text-muted">The crowd on weather contracts, scored</p>
        <Badge tone="scored">Crowd is calibrated</Badge>
      </div>
      <p className="mt-2 text-sm">
        {crowdResults.contracts.toLocaleString()} settled daily-high contracts in {crowdResults.cities.join(", ")}, {crowdResults.from} to {crowdResults.to}. Each price was read about {crowdResults.leadHours} hours before the contract closed. If the crowd is honest, a contract priced near 20% should happen about one time in five.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Priced</th>
              <th className="py-1 pr-3 font-medium">Average price</th>
              <th className="py-1 pr-3 font-medium">Happened</th>
              <th className="py-1 font-medium">Contracts</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {crowdResults.bands.map((band) => (
              <tr key={band.band} className="border-t border-border">
                <td className="py-2 pr-3">{bandLabel(band.band)}</td>
                <td className="py-2 pr-3">{pc(band.price)}</td>
                <td className="py-2 pr-3 text-primary">{band.n ? pc(band.yes / band.n) : "—"}</td>
                <td className="py-2">{band.n.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">
        Against a forecast: on the same {h.contracts.toLocaleString()} contracts the crowd's miss score was {h.crowd?.toFixed(3)} and a day-ahead forecast blurred by {h.spread}°F scored {h.ours?.toFixed(3)} (lower is better; always saying 50% scores 0.250). The forecast was worse by {h.gap?.toFixed(3)}, give or take {h.gapSe?.toFixed(3)}. Where a forecast and the crowd disagree, the crowd has usually been right, so a disagreement is not an opening by itself.
      </p>
      <p className="mt-2 text-xs text-muted">Re-run with <span className="font-mono">npm run backtest:crowd</span>.</p>
    </section>
  );
}

function EntryTests() {
  const pc = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">Entry levels, scored</p>
      <p className="mt-2 text-sm">
        A level is quoted with a chance of trading in the next {entryResults.horizon} sessions. The first two columns should match. The last column is the average entry price against buying at once, when an order that never fills is bought at the final close instead. Run on {entryResults.generatedAt.slice(0, 10)}.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Class</th>
              <th className="py-1 pr-3 font-medium">Quoted</th>
              <th className="py-1 pr-3 font-medium">Filled</th>
              <th className="py-1 pr-3 font-medium">Cases</th>
              <th className="py-1 pr-3 font-medium">Discount when filled</th>
              <th className="py-1 pr-3 font-medium">Waiting vs buying at once</th>
              <th className="py-1 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {entryResults.classes.flatMap((cls) =>
              cls.rows.map((row) => {
                const verdict = entryVerdict(row);
                return (
                  <tr key={`${cls.kind}-${row.odds}`} className="border-t border-border">
                    <td className="py-2 pr-3 font-sans">{KIND_NAME[cls.kind] ?? cls.kind} ({cls.names})</td>
                    <td className="py-2 pr-3">{pc(row.odds, 0)}</td>
                    <td className="py-2 pr-3 text-primary">{pc(row.fills.hits / Math.max(1, row.fills.n))}</td>
                    <td className="py-2 pr-3">{row.fills.n.toLocaleString()}</td>
                    <td className="py-2 pr-3">{pc(row.discount, 2)}</td>
                    <td className="py-2 pr-3">{row.improvement >= 0 ? "+" : "−"}{pc(Math.abs(row.improvement), 2)} ± {pc(row.improvementSe, 2)}</td>
                    <td className={`py-2 font-sans ${verdict === "pays" ? "text-up" : verdict === "costs" ? "text-down" : "text-muted"}`}>waiting {verdict === "no difference" ? "made no difference" : verdict}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-1 text-xs text-muted">
        {entryResults.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
        <li>Re-run with <span className="font-mono">npm run backtest:entry</span>.</li>
      </ul>
      <p className="mt-4 text-xs uppercase tracking-wider text-muted">Exit levels and plans</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Class</th>
              <th className="py-1 pr-3 font-medium">Exit 75 / 50 / 25 traded</th>
              <th className="py-1 pr-3 font-medium">Tight: target / stop first</th>
              <th className="py-1 pr-3 font-medium">Reach</th>
              <th className="py-1 pr-3 font-medium">Wide</th>
              <th className="py-1 font-medium">Holding averaged</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {entryResults.classes.map((cls) => (
              <tr key={cls.kind} className="border-t border-border">
                <td className="py-2 pr-3 font-sans">{KIND_NAME[cls.kind] ?? cls.kind}</td>
                <td className="py-2 pr-3 text-primary">{cls.exits.map((row) => pc(row.fills.hits / Math.max(1, row.fills.n))).join(" / ")}</td>
                {cls.plans.map((plan) => (
                  <td key={plan.id} className="py-2 pr-3">
                    {pc(plan.target.hits / Math.max(1, plan.target.n), 0)} / {pc(plan.stop.hits / Math.max(1, plan.stop.n), 0)}
                    <span className="text-muted"> (learned {pc(plan.learned.target, 0)} / {pc(plan.learned.stop, 0)})</span>
                  </td>
                ))}
                <td className="py-2">{cls.hold >= 0 ? "+" : "−"}{pc(Math.abs(cls.hold), 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Plan({ signal }: { signal: Signal }) {
  const tone =
    signal.stance === "enter" ? "text-up" : "text-primary";
  const risk = signal.stop != null ? signal.last - signal.stop : null;
  const reward = signal.target != null ? signal.target - signal.last : null;
  const rr = risk && reward && risk > 0 ? reward / risk : null;
  return (
    <div className="mt-4 space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Level k="1.5× below" v={fmt(signal.stop)} tone="text-down" />
        <Level k="Last close" v={fmt(signal.last)} tone="text-fg" />
        <Level k="2.2× above" v={fmt(signal.target)} tone="text-up" />
      </div>
      <div className="rounded-xl bg-surface-2 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className={`text-sm font-semibold uppercase tracking-wider ${tone}`}>{signal.title}</p>
          <p className="font-mono text-xs text-muted">
            {rr == null ? "R —" : `${rr.toFixed(1)}R`} · checklist {signal.score}/6, not a probability
          </p>
        </div>
        <p className="mt-2 text-sm">{signal.why}</p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(signal.reads ?? []).map((rd) => (
            <div key={rd.name} className="rounded-lg border border-border bg-bg px-3 py-2">
              <p className="text-[11px] uppercase tracking-wider text-muted">{rd.name}</p>
              <p className={`font-mono text-xs ${rd.bias === "up" ? "text-up" : rd.bias === "down" ? "text-down" : "text-primary"}`}>
                {rd.bias === "up" ? "Supports long" : rd.bias === "down" ? "Against long" : "Neutral"}
              </p>
              <p className="text-xs text-muted">{rd.detail}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">
          {signal.kept[0] ?? "Not enough later-half history to score the five-day read."}
          {" "}The green line is not a forecast. It is the last close plus 2.2 times the average day-to-day move over the last 14 sessions. The red line is 1.5 times that move below the close. The entry test that used these lines did not replicate, so they are not prices to aim at.
        </p>
      </div>
    </div>
  );
}

function Level({ k, v, tone }: { k: string; v: string; tone: string }) {
  return (
    <div className="rounded-xl border border-border bg-bg px-3 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted">{k}</p>
      <p className={`mt-1 font-mono text-lg ${tone}`}>{v}</p>
    </div>
  );
}

function crowdPct(n: number): string {
  if (n >= 0.995) return ">99%";
  if (n <= 0.005) return "<1%";
  return `${Math.round(n * 100)}%`;
}

function Conviction() {
  return (
    <section className="mb-6 rounded-xl border border-down/40 bg-surface px-5 py-5">
      <p className="text-xs uppercase tracking-wider text-down">High conviction</p>
      <h2 className="mt-1 text-2xl font-semibold">Nothing here is a large bet.</h2>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        A large bet needs a rule that made more money than simply holding, on data it was not built on, without a drop you cannot sit through. No name on this desk clears that.
      </p>
      <ul className="mt-4 space-y-2 text-sm">
        <li>{stateLine("pull5", "B")}</li>
        <li>{stateLine("above200", "B")}</li>
        <li>A weather line that disagrees with the crowd is a one-degree forecast, not a contract that pays often enough to size up.</li>
      </ul>
    </section>
  );
}

const COIN_IDS = ["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "BNB-USD", "DOGE-USD", "LINK-USD", "ADA-USD", "AVAX-USD", "DOT-USD", "LTC-USD", "BCH-USD", "UNI-USD", "ATOM-USD", "NEAR-USD", "APT-USD", "SUI-USD", "TON-USD"];

function priorCloseOf(row: Quote): number | null {
  if (!Number.isFinite(row.price) || !Number.isFinite(row.change) || row.change <= -0.999) return null;
  const prev = row.price / (1 + row.change);
  return Number.isFinite(prev) && prev > 0 ? prev : null;
}

const assetPage: Record<"equity" | "futures" | "crypto" | "fx", { title: string; blurb: string }> = {
  equity: {
    title: "Stocks",
    blurb: "Stocks and funds. Prices stream while the exchange is open. Outside those hours a row holds its last print.",
  },
  futures: {
    title: "Futures",
    blurb: "Front contracts. They trade from Sunday evening, on a delay. A price is not an entry.",
  },
  crypto: {
    title: "Crypto",
    blurb: "Coinbase streams these on a live socket. The row is about a second behind that tape.",
  },
  fx: {
    title: "FX",
    blurb: "Spot quotes. They sit still until the FX week reopens, about Sunday 5 PM ET.",
  },
};

function sessionDate(board: Quote[] | null, kind: Quote["kind"]): string | null {
  const stamp = board?.find((quote) => quote.kind === kind && quote.asOf)?.asOf;
  return stamp ? new Date(stamp).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
}

type PriceAlert = { id: string; symbol: string; side: "above" | "below"; level: number };

function loadAlerts(): PriceAlert[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("pulse-desk-alerts");
    const parsed = raw ? (JSON.parse(raw) as PriceAlert[]) : [];
    return Array.isArray(parsed)
      ? parsed.filter((row) => row && typeof row.symbol === "string" && (row.side === "above" || row.side === "below") && Number.isFinite(row.level))
      : [];
  } catch {
    return [];
  }
}

function PriceAlerts({ quotes }: { quotes: Quote[] }) {
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [ready, setReady] = useState(false);
  const [symbol, setSymbol] = useState("");
  const [side, setSide] = useState<"above" | "below">("above");
  const [level, setLevel] = useState("");
  useEffect(() => {
    setAlerts(loadAlerts());
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem("pulse-desk-alerts", JSON.stringify(alerts));
  }, [alerts, ready]);
  const add = () => {
    const price = Number(level);
    const name = symbol.trim().toUpperCase();
    if (!name || !Number.isFinite(price) || price <= 0) return;
    setAlerts((rows) => [...rows, { id: `${name}-${side}-${price}-${Date.now()}`, symbol: name, side, level: price }]);
    setSymbol("");
    setLevel("");
  };
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Price alerts</h2>
        <p className="text-xs text-muted">Your level, checked against the free print every 15 seconds. Saved in this browser only. An alert is not a buy.</p>
      </div>
      <form
        className="flex flex-wrap items-center gap-2 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="Symbol" className="w-28 rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-sm outline-none" />
        <select value={side} onChange={(event) => setSide(event.target.value === "below" ? "below" : "above")} className="rounded-md border border-border bg-bg px-2 py-1.5 text-sm">
          <option value="above">Above</option>
          <option value="below">Below</option>
        </select>
        <input value={level} onChange={(event) => setLevel(event.target.value)} inputMode="decimal" placeholder="Price" className="w-28 rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-sm outline-none" />
        <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-ink">Set alert</button>
      </form>
      {!alerts.length && <p className="px-4 pb-3 text-sm text-muted">No alerts yet.</p>}
      {!!alerts.length && (
        <ul className="divide-y divide-border border-t border-border">
          {alerts.map((alert) => {
            const quote = quotes.find((row) => row.symbol.toUpperCase() === alert.symbol || row.id.toUpperCase() === alert.symbol);
            const hit = quote != null && (alert.side === "above" ? quote.price >= alert.level : quote.price <= alert.level);
            return (
              <li key={alert.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span>
                  <span className="font-mono text-sm">{alert.symbol}</span>
                  <span className="ml-2 text-sm text-muted">{alert.side} {fmt(alert.level)}</span>
                  <span className={`ml-2 font-mono text-xs ${hit ? "text-primary" : "text-muted"}`}>
                    {quote ? `${hit ? "Hit" : "Waiting"} · last ${fmt(quote.price)}` : "Not on this desk"}
                  </span>
                </span>
                <button type="button" onClick={() => setAlerts((rows) => rows.filter((row) => row.id !== alert.id))} className="text-xs text-muted hover:text-fg">Remove</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PriceBook({
  title,
  blurb,
  groups,
  allQuotes,
  total,
  loading,
  error,
  query,
  onQuery,
  checkedAt,
  liveIds,
  socket,
  tape,
  now,
  stockAsOf,
  onOpen,
}: {
  title: string;
  blurb: string;
  groups: Array<[string, Quote[]]>;
  allQuotes: Quote[];
  total: number;
  loading: boolean;
  error: string | null;
  query: string;
  onQuery: (value: string) => void;
  checkedAt: number | null;
  liveIds: string[];
  socket: "connecting" | "live" | "down";
  tape: "connecting" | "live" | "down";
  now: number;
  stockAsOf: string | null;
  onOpen: (quote: Quote) => void;
}) {
  const [movers, setMovers] = useState(false);
  const ordered = groups.map(([label, rows]) => [
    label,
    [...rows].sort((a, b) => (movers ? Math.abs(b.change) - Math.abs(a.change) : a.symbol.localeCompare(b.symbol))),
  ] as [string, Quote[]]);
  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {loading ? "Loading the latest print for each name…" : `${total} names. ${blurb}`}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setMovers(false)} className={`rounded-md border px-2 py-1 text-xs ${movers ? "border-border text-muted" : "border-primary text-primary"}`}>A–Z</button>
          <button type="button" onClick={() => setMovers(true)} className={`rounded-md border px-2 py-1 text-xs ${movers ? "border-primary text-primary" : "border-border text-muted"}`}>Biggest move</button>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <p className="text-xs uppercase tracking-wider text-primary">Live</p>
          <p className="mt-1 text-sm">
            {socket === "live" ? `${allQuotes.filter((quote) => quote.kind === "crypto" && liveIds.includes(quote.id)).length} coins are on the Coinbase socket. A row marked Live is the tape, a second or two old.` : socket === "down" ? "The coin socket dropped. Those rows show the last print until it reconnects." : "Connecting to the coin socket."}
          </p>
          <p className="mt-1 font-mono text-xs text-muted" suppressHydrationWarning>Page clock {new Date(now).toLocaleTimeString()}</p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <p className="text-xs uppercase tracking-wider text-muted">Streaming when open</p>
          <p className="mt-1 text-sm">
            Stocks, futures and currencies stream on a second socket while their markets trade{stockAsOf ? `. The last print on this tab is ${stockAsOf}` : ""}.{" "}
            {tape === "live" ? "It is connected, and a row ticks only when that market trades." : tape === "down" ? "It dropped and is reconnecting. Rows show the 15-second check until it is back." : "It is connecting."}{" "}
            Every row is also checked every 15 seconds{checkedAt ? `, last at ${new Date(checkedAt).toLocaleTimeString()}` : ""}.
          </p>
        </div>
      </div>
      <input
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder="Filter by symbol or name"
        className="mt-3 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none"
      />
      <PriceAlerts quotes={allQuotes} />
      {error && <p className="mt-3 text-sm text-down">{error}</p>}
      {!loading && ordered.map(([label, rows]) => (
        <div key={label} className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
          <h2 className="border-b border-border px-4 py-2 text-xs uppercase tracking-wider text-muted">{label} · {rows.length}</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                <th className="px-4 py-2 font-medium">Symbol</th>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">Last print</th>
                <th className="px-4 py-2 text-right font-medium">Vs prior close</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((quote) => (
                <tr key={quote.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-2">
                    <button type="button" onClick={() => onOpen(quote)} className="font-mono font-medium hover:underline">{quote.symbol}</button>
                  </td>
                  <td className="px-4 py-2 text-muted">{quote.name}</td>
                  <td className="px-4 py-2 font-mono text-xs">{quote.asOf && liveIds.includes(quote.id) ? <span className="text-primary">Live · {Math.max(0, Math.round((now - quote.asOf) / 1000))}s</span> : <span className="text-muted">Last print · {quote.asOf ? new Date(quote.asOf).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "no print"}</span>}</td>
                  <td className="px-4 py-2 text-right font-mono">{fmt(quote.price)}</td>
                  <td className={`px-4 py-2 text-right font-mono ${quote.change >= 0 ? "text-up" : "text-down"}`}>{pct(quote.change)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="px-4 py-3 text-sm text-muted">Nothing matches.</p>}
        </div>
      ))}
    </section>
  );
}

function CatalystList({ rows }: { rows: Catalyst[] | null }) {
  return (
    <section className="mb-6 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Upcoming catalysts</h2>
        <p className="text-xs text-muted">Report dates and the next Fed meeting for names on this desk. An earnings beat is not predicted.</p>
      </div>
      {!rows && <p className="px-4 py-4 text-sm text-muted">Reading the public calendar…</p>}
      {rows && !rows.length && <p className="px-4 py-4 text-sm text-muted">No covered company reports in the next eight sessions, and the Fed date did not load.</p>}
      <ul>
        {(rows ?? []).map((row) => (
          <li key={`${row.when}-${row.name}`} className="border-b border-border px-4 py-3 last:border-0">
            <p className="font-mono text-[11px] text-muted">{row.when}</p>
            <p className="text-sm font-medium">{row.name}</p>
            <p className="mt-1 text-xs text-muted">{row.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function bestReads(cards: BoardCard[]) {
  return cards
    .filter((card) => card.group === "Climate" && card.forecastF != null)
    .map((card) => {
      const forecast = card.rows.find((row) => row.forecast);
      const favorite = [...card.rows].sort((a, b) => b.crowd - a.crowd)[0];
      return forecast && favorite ? { card, forecast, favorite, gap: favorite.label === forecast.label ? 0 : favorite.crowd - forecast.crowd } : null;
    })
    .filter((row): row is NonNullable<typeof row> => row != null && row.forecast.crowd > 0.02 && row.forecast.crowd < 0.9)
    .sort((a, b) => b.gap - a.gap);
}

function CallBoard({ cards }: { cards: BoardCard[] | null }) {
  if (!cards) return <p className="text-sm text-muted">Loading crowd prices and the record model…</p>;
  if (!cards.length) return <p className="text-sm text-muted">Event prices did not load.</p>;
  const groups = ["Climate", "PredictIt", "Rates", "Inflation", "Jobs", "Fuel", "NFL", "NBA"];
  const reads = bestReads(cards);
  const disagreements = reads.filter((row) => row.gap >= 0.08);
  return (
    <div className="space-y-6">
      <div className="mb-4">
        <h1 className="text-xl font-semibold">Best reads</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          No stock rule is on this list. What is listed is a Weather Service number against a live crowd price that is still contested. A day-ahead high is often within 2°F and still misses the exact 2°F bucket, so this is not a payout.
        </p>
      </div>
      <section className="space-y-3">
        <h2 className="text-xs uppercase tracking-wider text-muted">{disagreements.length ? "Forecast cheaper than the crowd favorite" : "No cheap disagreement right now"}</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {(disagreements.length ? disagreements : reads).slice(0, 4).map(({ card, forecast, favorite, gap }) => (
            <article key={`read-${card.id}`} className="rounded-xl border border-primary/40 bg-surface p-4">
              <p className="text-sm font-medium">{card.title}</p>
              <p className="mt-2 font-mono text-lg text-primary">{card.forecastF}°F · {forecast.label}</p>
              <p className="mt-1 text-sm">That line is priced at {crowdPct(forecast.crowd)}.{gap >= 0.08 ? ` The crowd is paying ${crowdPct(favorite.crowd)} for ${favorite.label}.` : " The crowd is already on this line."}</p>
              {card.ours && <p className="mt-2 text-xs text-muted">{card.ours}</p>}
            </article>
          ))}
          {!reads.length && <p className="text-sm text-muted">No contested forecast is loaded. A book already near 99% is a print, not a read.</p>}
        </div>
      </section>
      {groups.map((group) => {
        const rows = cards.filter((c) => c.group === group);
        if (!rows.length) return null;
        return (
          <section key={group} className="space-y-3">
            <h2 className="text-xs uppercase tracking-wider text-muted">{group}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {rows.map((card) => (
                <article key={card.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-medium">{card.title}</p>
                    {card.forecastF != null && <p className="font-mono text-sm text-primary">{card.forecastF}°F</p>}
                  </div>
                  {card.when ? <p className="font-mono text-[11px] text-muted">{card.when} UTC</p> : null}
                  <ul className="mt-3 space-y-2">
                    {card.rows.map((row) => (
                      <li key={row.label} className={`flex items-center gap-3 ${row.forecast ? "rounded-md bg-primary/10 px-2 py-1" : ""}`}>
                        <span className="min-w-0 flex-1 text-sm">
                          {row.label}
                          {row.forecast ? <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-primary">Forecast</span> : null}
                        </span>
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                          <span className={`block h-full rounded-full ${row.forecast ? "bg-primary" : "bg-up/70"}`} style={{ width: `${Math.round(row.crowd * 100)}%` }} />
                        </span>
                        <span className="w-12 text-right font-mono text-sm text-up">{crowdPct(row.crowd)}</span>
                        {row.ours != null && (
                          <span className="w-16 text-right font-mono text-[11px] text-muted" title="What 81 ensemble forecasts say">
                            ours {crowdPct(row.ours)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {card.ours && <p className="mt-3 text-xs text-muted">{card.ours}</p>}
                  {card.players && <p className="mt-1 text-xs text-fg">Season leaders: {card.players}</p>}
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ContextStrip({ cards }: { cards: ContextCard[] | null }) {
  if (!cards) return <p className="mb-5 text-sm text-muted">Loading weather, pump gasoline, and rates…</p>;
  if (!cards.length) return <p className="mb-5 text-sm text-muted">Weather and rates did not load.</p>;
  return (
    <div className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <article key={card.label} className="rounded-xl border border-border bg-surface px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-muted">{card.label}</p>
          <p className="mt-1 font-mono text-lg">{card.value}</p>
          <p className="text-xs text-muted">{card.detail}</p>
        </article>
      ))}
    </div>
  );
}

const pct1 = (n: number | null) => (n == null ? "—" : `${(n * 100).toFixed(1)}%`);

function testRow(id: string, group: string): TestRow | undefined {
  return backtest.rows.find((row) => row.id === id && row.group === group);
}

/** One sentence for a scored state, read from the generated results. */
function stateLine(id: string, group: string): string {
  const row = testRow(id, group);
  if (!row || row.rate == null) return "This state has no scored result yet. Run the tests.";
  const names = backtest.groups[group]?.length ?? 0;
  return `${row.label}: ${row.question.toLowerCase()} ${pct1(row.rate)} of the time on ${names} names (${row.n.toLocaleString()} cases, 95% range ${pct1(row.low)} to ${pct1(row.high)}). Any day did the same ${pct1(row.baseRate)}. Verdict: ${row.verdict}.`;
}

function TestMetric({ id, label }: { id: string; label: string }) {
  const row = testRow(id, "B");
  if (!row) return null;
  return (
    <Metric
      label={label}
      value={pct1(row.rate)}
      detail={`${row.hits.toLocaleString()} of ${row.n.toLocaleString()} cases on ${backtest.groups.B?.length ?? 0} names, each counted once.`}
      note={`Any day did the same ${pct1(row.baseRate)} of the time. Verdict: ${row.verdict}.`}
    />
  );
}

function StatsContext() {
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">Scored by this code</p>
      <p className="mt-2 text-sm">
        Run on {backtest.generatedAt.slice(0, 10)}, scoring {backtest.window.from} to {backtest.window.to}. Group A is {backtest.groups.A?.length ?? 0} names and group B is {backtest.groups.B?.length ?? 0} other names. {backtest.source}.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Group</th>
              <th className="py-1 pr-3 font-medium">State</th>
              <th className="py-1 pr-3 font-medium">Question</th>
              <th className="py-1 pr-3 font-medium">Result</th>
              <th className="py-1 pr-3 font-medium">Cases</th>
              <th className="py-1 pr-3 font-medium">95% range</th>
              <th className="py-1 pr-3 font-medium">Any day</th>
              <th className="py-1 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {backtest.rows.map((row) => (
              <tr key={`${row.group}-${row.id}`} className="border-t border-border">
                <td className="py-2 pr-3">{row.group}</td>
                <td className="py-2 pr-3 font-sans">{row.label}</td>
                <td className="py-2 pr-3 font-sans text-muted">{row.question}</td>
                <td className="py-2 pr-3">{pct1(row.rate)}</td>
                <td className="py-2 pr-3">{row.n.toLocaleString()}</td>
                <td className="py-2 pr-3">{pct1(row.low)} to {pct1(row.high)}</td>
                <td className="py-2 pr-3">{pct1(row.baseRate)}</td>
                <td className={`py-2 font-sans ${row.verdict.startsWith("beats") ? "text-up" : "text-muted"}`}>{row.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-1 text-xs text-muted">
        {backtest.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
        <li>Re-run with <span className="font-mono">npm run backtest</span>. A state counts only if the bottom of its range clears the any-day rate.</li>
      </ul>
    </section>
  );
}

function Report({ setups, error, growth }: { setups: Setup[] | null; error: string | null; growth: GrowthHit[] | null }) {
  return (
    <div className="space-y-4">
      <EntryTests />
      <CrowdTests />
      <TrendTests />
      <StatsContext />
      <section className="rounded-xl border border-down/40 bg-surface px-5 py-4">
        <p className="text-xs uppercase tracking-wider text-down">Not reproduced</p>
        <p className="mt-2 text-sm">
          Everything below this box was typed in during earlier sessions. No code in this project produces those numbers, so they cannot be re-run or checked. Read them as notes until each one has a test in the script that fills the table above.
        </p>
      </section>
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">What the tests kept</h2>
          <p className="text-xs text-muted">A rule is kept only if the later sample still beat its own base rate after each bet was counted once. None of these did. The model was not given a new entry.</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
              <th className="px-4 py-2 font-medium">Test</th>
              <th className="px-4 py-2 font-medium">Later result</th>
              <th className="px-4 py-2 font-medium">Kept</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Pullback on fresh stocks", "41.8%, floor 33%", "No"],
              ["Down 5%, counted once", "49% on the names where it had looked best", "No"],
              ["Two-sigma drop", "Floor 39% to 45%", "No"],
              ["Sector leader next month", "52%, ahead by 0.45 points", "No"],
              ["Next day after a down day", "Same as any day", "No"],
              ["Bonds after a down month", "Did not repeat", "No"],
              ["Buy after a +5% earnings day", "Floor 51%, under the 54% base rate", "No"],
              ["High days-to-cover", "Lost money in 2024, gained in 2025", "No"],
            ].map(([test, later, kept]) => (
              <tr key={test} className="border-b border-border last:border-0">
                <td className="px-4 py-2">{test}</td>
                <td className="px-4 py-2 text-muted">{later}</td>
                <td className="px-4 py-2 font-mono text-down">{kept}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {!setups && !error && <p className="text-sm text-muted">Waiting for the scan to finish. The table above does not depend on it.</p>}
      {error && <p className="text-sm text-down">{error}</p>}
      {setups && (
        <>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Moving-average comparison</h2>
              <p className="text-xs text-muted">Later 40% of five years, nine markets (S&P, Nasdaq, Russell, developed markets, gold, long Treasuries, Apple, Microsoft, Exxon). A hit is a higher close 20 sessions later. Days overlap, so the counts are not separate bets.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Rule</th>
                  <th className="px-4 py-2 font-medium">Up 20 days later</th>
                  <th className="px-4 py-2 font-medium">Average change</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Any day", "57.8%", "1.11%"],
                  ["Close above the 20-day", "57.5%", "0.98%"],
                  ["Close above the 50-day", "60.1%", "1.02%"],
                  ["Close above the 200-day", "59.8%", "1.00%"],
                  ["20-day above the 50-day", "60.1%", "0.98%"],
                  ["50-day above the 200-day", "57.2%", "0.81%"],
                ].map(([rule, hit, avg]) => (
                  <tr key={rule} className="border-b border-border last:border-0">
                    <td className="px-4 py-2">{rule}</td>
                    <td className="px-4 py-2 font-mono">{hit}</td>
                    <td className="px-4 py-2 font-mono">{avg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">Above the 50-day was up a bit more often than any day, and the average change was smaller, not larger. The 50-day crossing above the 200-day was the worst of the set. None of these replaces the failed pullback, and none is a buy.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Risk-adjusted, same nine markets</h2>
              <p className="text-xs text-muted">Equal weight of those nine, last 501 sessions. In cash the day after a rule says out, and cash earns nothing here, not a Treasury bill. Sharpe is annualized return divided by the annualized daily swing, with no bill rate subtracted.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Rule</th>
                  <th className="px-4 py-2 font-medium">Per year</th>
                  <th className="px-4 py-2 font-medium">Swing</th>
                  <th className="px-4 py-2 font-medium">Sharpe</th>
                  <th className="px-4 py-2 font-medium">Worst drop</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Always invested", "14.1%", "13.8%", "0.95", "−14.9%"],
                  ["Above the 20-day", "5.4%", "6.8%", "0.78", "−5.6%"],
                  ["Above the 50-day", "8.3%", "7.2%", "1.11", "−5.6%"],
                  ["Above the 200-day", "9.9%", "8.3%", "1.14", "−5.7%"],
                  ["20-day above the 50-day", "6.8%", "7.8%", "0.83", "−6.6%"],
                  ["50-day above the 200-day", "7.2%", "9.9%", "0.70", "−11.5%"],
                ].map(([rule, ret, vol, sharpe, dd]) => (
                  <tr key={rule} className="border-b border-border last:border-0">
                    <td className="px-4 py-2">{rule}</td>
                    <td className="px-4 py-2 font-mono">{ret}</td>
                    <td className="px-4 py-2 font-mono">{vol}</td>
                    <td className="px-4 py-2 font-mono">{sharpe}</td>
                    <td className="px-4 py-2 font-mono">{dd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">Staying invested made the most money and took the deepest drop. Sitting out below the 200-day had the best return per unit of swing and about a third of the drop, and it also made less money. That is a smoother path, not a new buy list.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Latest five-day test</h2>
              <p className="text-xs text-muted">A day counts if the close was higher five sessions later, on the later 40% of five years. The first pass counted every day inside the same drop, so one selloff became several hits. The retest keeps one day out of every five.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Rule</th>
                  <th className="px-4 py-2 font-medium">First 15, one day in five</th>
                  <th className="px-4 py-2 font-medium">Next 15, one day in five</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Any day</td>
                  <td className="px-4 py-2 font-mono">54.4% · n=1500</td>
                  <td className="px-4 py-2 font-mono">51.3% · n=1500</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Down 5% over five sessions</td>
                  <td className="px-4 py-2 font-mono">49.0% · n=51 · floor 36%</td>
                  <td className="px-4 py-2 font-mono">51.0% · n=147 · floor 43%</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">Two-sigma drop, that name's own volatility</td>
                  <td className="px-4 py-2 font-mono">65.2% · n=23 · floor 45%</td>
                  <td className="px-4 py-2 font-mono">57.1% · n=28 · floor 39%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">The old 63.7% used every day of the same drop. Counted once, it is 49% on the first 15, worse than any day. A 5% drop is a shock for a calm stock and noise for a wild one, so the retest used a two-standard-deviation drop in that name's own 20-day volatility. The point estimate is higher, and the floor is 39% to 45% because there are only 23 and 28 bets. It does not clear the base rate. No rule was added.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Weak spot: one shock counted many times</h2>
              <p className="text-xs text-muted">A drop in one stock is not a drop in the market. Scored once every five sessions. A market shock is the S&P down at least 1.5 standard deviations on its own 20-day volatility. A lone drop is the stock down 1.5 of its own, while the S&P is not.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">What happened</th>
                  <th className="px-4 py-2 font-medium">First 15 names</th>
                  <th className="px-4 py-2 font-medium">Next 15 names</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Any week</td>
                  <td className="px-4 py-2 font-mono">54.4%</td>
                  <td className="px-4 py-2 font-mono">51.3%</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Market down, stock higher 5 sessions later</td>
                  <td className="px-4 py-2 font-mono">74% of 42 rows</td>
                  <td className="px-4 py-2 font-mono">63% of 60 rows</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">That stock alone was down</td>
                  <td className="px-4 py-2 font-mono">42.5% · floor 29%</td>
                  <td className="px-4 py-2 font-mono">53.7% · floor 41%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">The 42 and 60 rows are not 42 and 60 events. They are 5 weeks in the first slice and 5 weeks in the next, repeated because the names move together. The S&P itself was higher five sessions later in 4 of those 5 weeks, both times. Ten weeks is not a model. A stock falling on its own did not bounce. No rule was added.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Sector rotation</h2>
              <p className="text-xs text-muted">Eleven sector funds, one month at a time, from November 2021 through November 2026. A month is 20 sessions and the next month does not overlap it.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Question</th>
                  <th className="px-4 py-2 font-medium">First 36 months</th>
                  <th className="px-4 py-2 font-medium">Later 25 months</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Last month's leader beat the S&P next month</td>
                  <td className="px-4 py-2 font-mono">53% · +0.20 pts</td>
                  <td className="px-4 py-2 font-mono">52% · +0.45 pts</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Last month's laggard beat the S&P next month</td>
                  <td className="px-4 py-2 font-mono">53% · +0.11 pts</td>
                  <td className="px-4 py-2 font-mono">56% · +0.50 pts</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">S&P when leadership changed, versus when it did not</td>
                  <td className="px-4 py-2 font-mono">+0.91% vs +1.47%</td>
                  <td className="px-4 py-2 font-mono">+0.43% vs +2.12%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">Buying the sector that just led, or the one that just lagged, did not beat the S&P often enough to matter. The S&P was stronger in the 7 months leadership stayed put than in the months it changed. Seven months is not a sample. No rotation rule was added.</p>
            <div className="border-t border-border px-4 py-3">
              <p className="text-xs uppercase tracking-wider text-muted">Last 20 closes, Oct 29 to Nov 27</p>
              <p className="mt-1 text-sm">The S&P was −5.3%. Communication +6.2% and staples +5.1% led. Technology −15.1% and energy −10.2% lagged. That is the recent ranking, not a prediction for the next month.</p>
            </div>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Mean reversion</h2>
              <p className="text-xs text-muted">Ten years of the S&P and of developed markets, one series at a time so the same week is not counted twice. A month is 20 sessions and does not overlap the next one.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Test</th>
                  <th className="px-4 py-2 font-medium">S&P, later 40%</th>
                  <th className="px-4 py-2 font-medium">Developed markets, later 40%</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Any next day up</td>
                  <td className="px-4 py-2 font-mono">54.8%</td>
                  <td className="px-4 py-2 font-mono">52.8%</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Next day, after a down day</td>
                  <td className="px-4 py-2 font-mono">54.3% · floor 50%</td>
                  <td className="px-4 py-2 font-mono">56.0% · floor 51%</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Next day, after a −1.5 sigma day</td>
                  <td className="px-4 py-2 font-mono">54.2% · floor 43%</td>
                  <td className="px-4 py-2 font-mono">48.1% · floor 37%</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Any next month up</td>
                  <td className="px-4 py-2 font-mono">72% · floor 58%</td>
                  <td className="px-4 py-2 font-mono">62% · floor 48%</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">Next month, after a down month</td>
                  <td className="px-4 py-2 font-mono">77% of 13 · floor 50%</td>
                  <td className="px-4 py-2 font-mono">79% of 19 · floor 57%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">A down day does not make the next day more likely to be up. A very down day does not either. After a down month, developed markets were up the next month in both halves of the ten years (79% of 19 later months, floor 57%, against a 62% base rate). The S&P went the same way and its floor did not beat the fact that most months are up anyway. Nineteen months is the whole sample. It is not a stock pick and it was not added as a buy.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Mean reversion in bonds</h2>
              <p className="text-xs text-muted">Ten years of long Treasuries (TLT) and intermediate Treasuries (IEF). Same rules as the stock test: one fund at a time, and a month is 20 sessions that do not overlap.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Test</th>
                  <th className="px-4 py-2 font-medium">Long bonds, later 40%</th>
                  <th className="px-4 py-2 font-medium">Intermediate, later 40%</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Any next day up</td>
                  <td className="px-4 py-2 font-mono">49.6%</td>
                  <td className="px-4 py-2 font-mono">49.6%</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Next day, after a down day</td>
                  <td className="px-4 py-2 font-mono">51.0% · floor 47%</td>
                  <td className="px-4 py-2 font-mono">50.5% · floor 46%</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Any next month up</td>
                  <td className="px-4 py-2 font-mono">46% · floor 33%</td>
                  <td className="px-4 py-2 font-mono">50% · floor 37%</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">Next month, after a down month</td>
                  <td className="px-4 py-2 font-mono">54% of 28 · floor 36%</td>
                  <td className="px-4 py-2 font-mono">48% of 25 · floor 30%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">A down day in bonds does not make the next day more likely to rise. The floor sits on the base rate. After a down month, long bonds rose 54% of the time in the later half and the average gain was +0.52%. In the first half that average was −0.75%, so the bounce did not repeat. Intermediate bonds were no higher after a down month than after any month. No bond rule was added.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">News that moves a stock</h2>
              <p className="text-xs text-muted">Yahoo headlines have no history, and the news archive returned a rate limit. The dated record is the earnings 8-K (item 2.02) for 20 large stocks, 517 filings. The move is measured on the session that can actually trade the release.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">What happened</th>
                  <th className="px-4 py-2 font-medium">Earlier filings</th>
                  <th className="px-4 py-2 font-medium">Filings after Mar 2024</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">Earnings session moved 5% or more</td>
                  <td className="px-4 py-2 font-mono">31% of 310</td>
                  <td className="px-4 py-2 font-mono">42% of 207</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">After a +5% earnings day, higher five sessions later</td>
                  <td className="px-4 py-2 font-mono">70% of 54 · floor 57%</td>
                  <td className="px-4 py-2 font-mono">69% of 32 · floor 51%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">About 3% of ordinary days move 5%. An earnings session does it 31% to 42% of the time, so the filing and the explosion are the same day. That is a reaction, not a warning. Only 18% of all 5% days were one of these filings. The other large days have no headline history here. Buying the day after a +5% earnings move was higher five sessions later about 70% of the time, and on the later filings the floor is 51%, under the 54% base rate. It was not added as a buy.</p>
          </section>
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Short interest</h2>
              <p className="text-xs text-muted">A squeeze is shorts buying shares back while the price is already rising. FINRA publishes the shares still short about a week after the settlement date. Days to cover is that share count divided by typical daily volume. The return below starts ten days after settlement, for the next 20 sessions. Thirty names with volume of at least 500,000 shares.</p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Print</th>
                  <th className="px-4 py-2 font-medium">Days to cover 10 or more</th>
                  <th className="px-4 py-2 font-medium">Days to cover 2 or less</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-4 py-2">November 2024</td>
                  <td className="px-4 py-2 font-mono">24% up · avg −3.0% · 2 of 25 rose 20%</td>
                  <td className="px-4 py-2 font-mono">36% up · avg +2.2%</td>
                </tr>
                <tr>
                  <td className="px-4 py-2">November 2025</td>
                  <td className="px-4 py-2 font-mono">62% up · avg +7.9% · 5 of 29 rose 20%</td>
                  <td className="px-4 py-2 font-mono">23% up · avg −17.4%</td>
                </tr>
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted">High days-to-cover lost money after the 2024 print and made money after the 2025 print. The same names move together, so 29 rows are not 29 separate squeezes. Most of them never rose 20%. The daily short-sale tape is a different number, the share of that day's selling that was short, and it is not the shares still borrowed. No squeeze list was added.</p>
          </section>
          {growth && growth.length > 0 && (
            <section className="rounded-xl border border-border bg-surface px-4 py-3">
              <h2 className="text-sm font-medium">Filings where revenue jumped and price lagged</h2>
              <ul className="mt-2 space-y-1">
                {growth.map((row) => (
                  <li key={row.symbol} className="font-mono text-xs">
                    {row.symbol} revenue {(row.qoq * 100).toFixed(0)}% · 63 sessions {(row.priceChange * 100).toFixed(0)}%
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function GrowthList({ rows, onOpen }: { rows: GrowthHit[] | null; onOpen: (s: Setup) => void }) {
  if (!rows) return <p className="text-sm text-muted">Reading the latest 10-Q revenue lines…</p>;
  if (!rows.length) return <p className="mb-3 text-sm text-muted">No scanned filing showed quarterly revenue up at least 10% while the stock lagged that jump.</p>;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Revenue jumped, price did not</h2>
        <p className="text-xs text-muted">Quarterly revenue from the latest 10-Q or 10-K, versus the share price over the last 63 sessions. A one-day move is not used.</p>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.symbol}>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2"
              onClick={() =>
                onOpen({
                  id: row.symbol,
                  symbol: row.symbol,
                  name: row.name,
                  kind: "equity",
                  stance: "wait",
                  pattern: "none",
                  title: "Filing lag",
                  score: 0,
                  last: 0,
                  above50: false,
                  stop: null,
                  target: null,
                  exitHitRate: null,
                  exitSamples: 0,
                  exitRight: 0,
                  exitBaseRate: null,
                  upOdds: null,
                  why: "",
                })
              }
            >
              <span>
                <span className="font-mono text-sm">{row.symbol}</span>
                <span className="ml-2 text-xs text-muted">{row.name}</span>
                <span className="mt-1 block text-xs text-muted">
                  {row.form} through {row.period}
                </span>
              </span>
              <span className="text-right font-mono text-xs">
                <span className="block text-up">revenue {row.qoq >= 0 ? "+" : ""}{(row.qoq * 100).toFixed(0)}%</span>
                <span className="block text-muted">63 sessions {row.priceChange >= 0 ? "+" : ""}{(row.priceChange * 100).toFixed(0)}%</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BtcCard({ price, pulse, now }: { price: number | null; pulse: BtcPulse | null; now: number }) {
  const live = price ?? pulse?.last ?? null;
  const settle = pulse ? Date.parse(pulse.settle) : null;
  const left = settle == null ? null : Math.round((settle - now) / 1000);
  const model = pulse?.model ?? null;
  const running = live != null && pulse != null && left != null && left > 0;
  const est = running && model ? estimateBtc(model, pulse.line, live, left) : null;
  const share = (t: { hits: number; n: number }) => (t.n ? `${((100 * t.hits) / t.n).toFixed(1)}%` : "—");
  return (
    <section className="mb-5 rounded-xl border border-border bg-surface px-5 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">
        Bitcoin, this 15-minute window
        {settle != null ? ` · closes ${new Date(settle).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : ""}
        {running ? ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left` : ""}
      </p>
      {(live == null || !pulse) && <p className="mt-2 text-sm text-muted">Waiting for the live print.</p>}
      {live != null && pulse && !running && <p className="mt-2 text-sm text-muted">This window has closed. The next one loads within 15 seconds.</p>}
      {running && !est && (
        <p className="mt-2 text-sm">
          Live <span className="font-mono">{fmt(live)}</span>, opened at <span className="font-mono">{fmt(pulse.line)}</span>. Too little 5-minute history came back to fit and score an estimate, so none is shown.
        </p>
      )}
      {running && est && model && (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted">Estimated close</p>
              <p className="font-mono text-3xl font-semibold tracking-tight">{fmt(est.mid)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted">80% range</p>
              <p className="font-mono text-lg">{fmt(est.low)} to {fmt(est.high)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted">Closes above its open</p>
              <p className={`font-mono text-lg ${est.pAbove >= 0.5 ? "text-up" : "text-down"}`}>{Math.round(est.pAbove * 100)}%</p>
            </div>
          </div>
          <p className="mt-3 text-sm">
            Live <span className="font-mono">{fmt(live)}</span>. The window opened at <span className="font-mono">{fmt(pulse.line)}</span>, so price is {fmt(Math.abs(live - pulse.line))} {live >= pulse.line ? "above" : "below"} it. The estimate moves with every print and the range narrows as the window runs out.
          </p>
          <p className="mt-2 text-xs text-muted">
            Fitted on the older 60% of {model.windows.toLocaleString()} windows from the last {pulse.days} days, then scored on the {model.testWindows.toLocaleString()} it had not seen. The 80% range held the close {share(model.cover80)} of the time ({model.cover80.hits.toLocaleString()} of {model.cover80.n.toLocaleString()}). When it gave one side 70% or more, that side won {share(model.conf70)} of {model.conf70.n.toLocaleString()} times. Its error score is {model.brier.toFixed(3)} against {model.brierFlat.toFixed(3)} for always saying 50%.
          </p>
          <p className="mt-1 text-xs text-muted">
            Nearly all of that comes from where price already sits against the open, which anyone trading this window can also see. It is a best estimate of the close, not an entry.
          </p>
        </>
      )}
    </section>
  );
}

function MarketSearch({ board, onPick }: { board: Quote[]; onPick: (quote: Quote) => void }) {
  const search = useServerFn(searchUniverse);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const box = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    // Ctrl or Command with K jumps to the search box from anywhere.
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        box.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const text = q.trim();
    if (!text) {
      setFound(null);
      return;
    }
    let stale = false;
    // Wait for a pause in typing before asking.
    const timer = window.setTimeout(() => {
      void search({ data: { q: text } }).then((rows) => {
        if (!stale) setFound(rows);
      }).catch(() => {
        if (!stale) setFound([]);
      });
    }, 250);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const text = q.trim().toLowerCase();
  // Coins, currencies and futures live on the board, not in the stock list.
  const others = text ? board.filter((quote) => quote.kind !== "equity" && (quote.symbol.toLowerCase().startsWith(text) || quote.name.toLowerCase().includes(text))).slice(0, 4) : [];
  const stocks: Quote[] = (found ?? []).map((market) => board.find((quote) => quote.id === market.s) ?? { id: market.s, symbol: market.s, name: market.n, kind: "equity" as const, price: 0, change: 0 });
  const results = [...others, ...stocks.filter((quote) => !others.some((other) => other.id === quote.id))];
  const sectors = new Map((found ?? []).map((market) => [market.s, market.sec]));
  const pick = (quote: Quote) => {
    setQ("");
    setFound(null);
    box.current?.blur();
    onPick(quote);
  };
  return (
    <div className="relative">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        ref={box}
        value={q}
        onChange={(event) => setQ(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setQ("");
          if (event.key === "Enter" && results[0]) pick(results[0]);
        }}
        placeholder="Search any stock, coin, currency or future"
        aria-label="Search any stock, coin, currency or future"
        className="w-full rounded-md border border-border bg-surface py-2 pl-9 pr-3 text-sm outline-none focus:border-primary"
      />
      {text && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-96 overflow-auto rounded-md border border-border bg-surface shadow-xl">
          {found == null && !others.length && <p className="px-3 py-2 text-xs text-muted">Searching…</p>}
          {found != null && !results.length && <p className="px-3 py-2 text-xs text-muted">No match. Stocks worth under $1 billion are not tracked.</p>}
          <ul className="divide-y divide-border">
            {results.map((quote) => (
              <li key={quote.id}>
                <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => pick(quote)} className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-surface-2">
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-sm">{quote.symbol}</span>
                    <span className="ml-2 text-sm">{quote.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{quote.kind === "equity" ? sectors.get(quote.id) ?? "Stock" : KIND_NAME[quote.kind] ?? quote.kind}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Screener({ result, onOpen }: { result: ScreenerResult | null; onOpen: (market: Found, price: number, change: number) => void }) {
  if (!result) return <p className="text-sm text-muted">Loading the latest scan…</p>;
  const board = result.board;
  const pc = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(1)}%` : "—");
  const signed = (x: number, digits = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;
  const column: Record<string, "surge" | "plunge" | "high63" | "low63"> = { surge: "surge", plunge: "plunge", high: "high63", low: "low63" };
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Screener</p>
        <h1 className="mt-1 text-2xl font-semibold">
          {board?.day ? `${board.scanned.toLocaleString()} stocks scanned for ${board.day}` : "No scan stored yet"}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Every US-listed stock worth $1 billion or more is measured after each close: {result.universe.markets.toLocaleString()} of the {result.universe.listed.toLocaleString()} listed. A flag says something measurable happened today. Whether it has meant anything afterwards is shown beside each one, on history and since this scan began. Use the search bar at the top to open any of them.
        </p>
        {result.unavailable && <p className="mt-3 text-sm text-down">No database is attached, so scans cannot be stored. {result.unavailable}</p>}
      </section>

      {board && board.day && (
        <div className="grid gap-4 xl:grid-cols-2">
          {SCREENS.map((screen) => {
            const rows = board.rows
              .filter((row) => row[column[screen.id]])
              .sort((a, b) => (result.names[b.symbol]?.cap ?? 0) - (result.names[a.symbol]?.cap ?? 0));
            const past = screenResults.rows.find((row) => row.id === screen.id);
            const live = board.record.find((row) => row.id === screen.id);
            const pastN = past ? past.first.n + past.second.n : 0;
            const pastBaseN = past ? past.first.baseN + past.second.baseN : 0;
            return (
              <section key={screen.id} className="rounded-xl border border-border bg-surface">
                <div className="border-b border-border px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-medium">{screen.label}</h2>
                    <span className="flex items-center gap-2">
                      {past && <Badge tone={past.verdict.includes("both halves") ? "scored" : "none"}>{past.verdict.includes("both halves") ? "Held up" : "No edge"}</Badge>}
                      <span className="font-mono text-xs text-primary">{rows.length} today</span>
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{screen.blurb}</p>
                  {past && (
                    <p className="mt-2 text-xs text-muted">
                      On ten years of {screenResults.names} large markets: higher {screenResults.horizon} sessions later {pc(past.first.hits + past.second.hits, pastN)} of {pastN.toLocaleString()} times, against {pc(past.first.baseHits + past.second.baseHits, pastBaseN)} on any day. Verdict: {past.verdict}.
                    </p>
                  )}
                  <p className="mt-1 text-xs text-muted">
                    {live && live.flagged
                      ? `Since this scan began: higher ${pc(live.up, live.flagged)} of ${live.flagged.toLocaleString()} flags, against ${pc(board.base.up, board.base.n)} for every stock scanned.`
                      : `Since this scan began: nothing graded yet. A flag is graded ${screenResults.horizon} sessions after it is raised.`}
                  </p>
                </div>
                {!rows.length && <p className="px-4 py-6 text-sm text-muted">None today.</p>}
                <ul className="max-h-[26rem] divide-y divide-border overflow-auto">
                  {rows.slice(0, 60).map((row) => {
                    const market = result.names[row.symbol] ?? { s: row.symbol, n: row.symbol, sec: "", ind: "", cap: 0 };
                    return (
                      <li key={row.symbol}>
                        <button type="button" onClick={() => onOpen(market, row.close, row.ret1)} className="grid w-full grid-cols-[1fr_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2">
                          <span className="min-w-0">
                            <span className="font-mono text-sm">{row.symbol}</span>
                            <span className="ml-2 truncate text-xs text-muted">{market.n}</span>
                            <span className="block text-[11px] text-muted">{market.sec}{market.cap ? ` · $${market.cap >= 1000 ? `${(market.cap / 1000).toFixed(0)}B` : `${market.cap}M`}` : ""}</span>
                          </span>
                          <span className="text-right font-mono text-xs">
                            <span className={row.ret1 >= 0 ? "text-up" : "text-down"}>{signed(row.ret1)}</span>
                            <span className="block text-[11px] text-muted">{row.z != null ? `${Math.abs(row.z).toFixed(1)}× usual` : ""} · 20d {signed(row.ret20, 0)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {rows.length > 60 && <p className="border-t border-border px-4 py-2 text-xs text-muted">Showing the 60 largest of {rows.length}.</p>}
              </section>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted">
        {board?.days ? `${board.days} session${board.days === 1 ? "" : "s"} stored so far. ` : ""}The scan runs once a day after the US close. Refresh the list of stocks with <span className="font-mono">npm run universe:update</span>, and re-score the screens with <span className="font-mono">npm run backtest:screens</span>.
      </p>
    </div>
  );
}

function OddsBar({ label, p, note }: { label: string; p: number; note?: string }) {
  return (
    <li className="flex items-center gap-3">
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-border">
        <span className="block h-full rounded-full bg-up/70" style={{ width: `${Math.round(p * 100)}%` }} />
      </span>
      <span className="w-10 shrink-0 text-right font-mono text-sm text-up">{crowdPct(p)}</span>
      {note ? <span className="w-20 shrink-0 text-right font-mono text-[11px] text-muted">{note}</span> : null}
    </li>
  );
}

function Economy({ events }: { events: EconEvent[] | null }) {
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Time not posted");
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Economy</p>
          <Badge tone="pending">Being graded</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">What is coming out, when, and what the crowd expects</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Each card is the next release of one number, in the order they arrive, with the prices people are paying on it. For a ladder of "above X" contracts the crowd's middle is the value it puts even money on. This desk makes no forecast of its own here. On weather contracts the same crowd was well calibrated; these prices are being written down so the same check can be made on economic releases.
        </p>
      </section>
      {!events && <p className="text-sm text-muted">Loading the next releases…</p>}
      {events && !events.length && <p className="text-sm text-down">No economic contracts loaded.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {(events ?? []).map((event) => (
          <section key={event.id} className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">{event.title}</h2>
              <p className="mt-0.5 font-mono text-[11px] text-muted" suppressHydrationWarning>{when(event.when)}</p>
            </div>
            <div className="px-4 py-3">
              {event.middle != null && (
                <p className="mb-3 text-sm">
                  Crowd's middle: <span className="font-mono text-lg text-primary">{event.middle.toLocaleString(undefined, { maximumFractionDigits: Math.abs(event.middle) >= 1000 ? 0 : 2 })}</span>
                  <span className="ml-2 text-xs text-muted">as likely to come in above as below</span>
                </p>
              )}
              {event.favorite && (
                <p className="mb-3 text-sm">
                  Crowd's favorite: <span className="font-medium text-primary">{event.favorite}</span>
                </p>
              )}
              <ul className="space-y-2">
                {event.rows.map((row) => (
                  <OddsBar key={row.ticker} label={row.label} p={row.crowd} />
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function FieldCard({ field }: { field: Field }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-medium">{field.title}</h3>
        <p className="mt-0.5 font-mono text-[11px] text-muted" suppressHydrationWarning>
          {field.venue}
          {field.closes ? ` · closes ${new Date(field.closes).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : ""}
        </p>
      </div>
      <ul className="space-y-2 px-4 py-3">
        {field.outcomes.map((outcome) => (
          <OddsBar key={outcome.name} label={outcome.name} p={outcome.p} />
        ))}
      </ul>
    </section>
  );
}

function PoliticsPage({ data }: { data: Politics | null }) {
  if (!data) return <p className="text-sm text-muted">Loading political markets from two venues…</p>;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Politics</p>
          <Badge tone="pending">Being graded</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">What two markets are paying on the same contests</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          The busiest political markets on Kalshi and Polymarket. Where both list at least three of the same names under titles that share words, the prices are set side by side. This desk has no forecast of its own for politics: the numbers are what people are paying.
        </p>
      </section>

      <section className="rounded-xl border border-primary/40 bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Same names on both venues</h2>
          <p className="text-xs text-muted">Paired by the names they list and the words in their titles, not by reading the rules. The two questions are worded differently and can settle differently, so a gap is a prompt to read both, not free money.</p>
        </div>
        {!data.matches.length && <p className="px-4 py-6 text-sm text-muted">No pair of events shares three names right now.</p>}
        <div className="grid gap-x-8 lg:grid-cols-2">
          {data.matches.map((match) => (
            <div key={`${match.kalshi.id}-${match.poly.id}`} className="border-b border-border px-4 py-3">
              <p className="text-sm font-medium">{match.kalshi.title}</p>
              <p className="text-xs text-muted">Polymarket: {match.poly.title}</p>
              <table className="mt-2 w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Name</th>
                    <th className="py-1 pr-3 text-right font-medium">Kalshi</th>
                    <th className="py-1 pr-3 text-right font-medium">Polymarket</th>
                    <th className="py-1 text-right font-medium">Gap</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {match.shared.map((row) => (
                    <tr key={row.name} className="border-t border-border">
                      <td className="py-1.5 pr-3 font-sans">{row.name}</td>
                      <td className="py-1.5 pr-3 text-right">{crowdPct(row.kalshi)}</td>
                      <td className="py-1.5 pr-3 text-right">{crowdPct(row.poly)}</td>
                      <td className={`py-1.5 text-right ${Math.abs(row.gap) >= 0.05 ? "text-primary" : "text-muted"}`}>{row.gap >= 0 ? "+" : "−"}{Math.abs(row.gap * 100).toFixed(0)} pts</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-xs uppercase tracking-wider text-muted">Kalshi, busiest today</h2>
          {!data.kalshi.length && <p className="text-sm text-down">Nothing loaded from Kalshi.</p>}
          {data.kalshi.map((field) => (
            <FieldCard key={field.id} field={field} />
          ))}
        </div>
        <div className="space-y-3">
          <h2 className="text-xs uppercase tracking-wider text-muted">Polymarket, busiest today</h2>
          {!data.poly.length && <p className="text-sm text-down">Nothing loaded from Polymarket.</p>}
          {data.poly.map((field) => (
            <FieldCard key={field.id} field={field} />
          ))}
        </div>
      </div>
    </div>
  );
}

function RecordTable({ rows, quotedHead }: { rows: RecordRow[]; quotedHead: string }) {
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(1)}%` : "—");
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-[11px] uppercase tracking-wider text-muted">
        <tr className="border-b border-border">
          <th className="px-4 py-2 font-medium">What</th>
          <th className="px-4 py-2 font-medium">{quotedHead}</th>
          <th className="px-4 py-2 font-medium">Happened</th>
          <th className="px-4 py-2 font-medium">Graded</th>
          <th className="px-4 py-2 font-medium">Waiting</th>
        </tr>
      </thead>
      <tbody className="font-mono text-xs">
        {rows.map((row) => (
          <tr key={`${row.group}-${row.label}`} className="border-t border-border">
            <td className="px-4 py-2 font-sans">{row.group === "nfl" ? POSITION_NAME[row.label as Pos] ?? row.label : `${KIND_NAME[row.group] ?? row.group}, ${row.label}`}</td>
            <td className="px-4 py-2 text-muted">{row.quoted != null ? `${Math.round(row.quoted * 100)}%` : "best in game"}</td>
            <td className="px-4 py-2 text-primary">{share(row.hits, row.graded)}</td>
            <td className="px-4 py-2">{row.graded.toLocaleString()}</td>
            <td className="px-4 py-2 text-muted">{row.pending.toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RecordPage({ record: result }: { record: RecordResult | null }) {
  if (!result) return <p className="text-sm text-muted">Loading the record…</p>;
  if (!result.record) {
    return (
      <section className="rounded-xl border border-down/40 bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-down">Record</p>
        <h1 className="mt-1 text-2xl font-semibold">No database is attached, so nothing is being recorded.</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          The collector is built and scheduled, but this host has nowhere to keep what it collects. Attach a Postgres database to the project (it must provide DATABASE_URL) and redeploy. From then on every price and every estimate is stored and graded here.
        </p>
        <p className="mt-2 font-mono text-[11px] text-muted">{result.unavailable}</p>
      </section>
    );
  }
  const record = result.record;
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(1)}%` : "—");
  const graded = [...record.entry, ...record.exit].reduce((sum, row) => sum + row.graded, 0) + record.btc.graded + record.nfl.reduce((sum, row) => sum + row.graded, 0);
  const waiting = [...record.entry, ...record.exit].reduce((sum, row) => sum + row.pending, 0) + record.btc.pending + record.nfl.reduce((sum, row) => sum + row.pending, 0);
  const lastRun = record.runs[0];
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Record</p>
        <h1 className="mt-1 text-2xl font-semibold">{graded.toLocaleString()} estimates graded, {waiting.toLocaleString()} waiting on their outcome</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Every estimate this site shows is written down before its outcome exists and graded afterwards. Nothing here is a backtest: a row only fills in as time passes. The Tests tab is what the methods did on past data; this is what they have done since.
        </p>
        {!record.persistent && (
          <p className="mt-3 text-sm text-down">
            No database is attached, so this record lives in memory and is lost whenever the server restarts. Attach one and it becomes permanent.
          </p>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <Metric
          label="Price points stored"
          value={record.prices.points.toLocaleString()}
          detail={`${record.prices.markets.toLocaleString()} markets.`}
          note={record.prices.first && record.prices.last ? `From ${record.prices.first.slice(0, 16)} to ${record.prices.last.slice(0, 16)} UTC.` : "Nothing collected yet."}
        />
        <Metric
          label="Bitcoin, side called"
          value={share(record.btc.hits, record.btc.graded)}
          detail={`${record.btc.hits.toLocaleString()} of ${record.btc.graded.toLocaleString()} windows closed on the side the estimate favored.`}
          note={record.btc.quoted != null ? `It quoted ${(record.btc.quoted * 100).toFixed(1)}% on average, so that is the number to match. ${record.btc.pending} waiting.` : `${record.btc.pending} waiting.`}
        />
        <Metric
          label="Bitcoin, 80% range"
          value={share(record.btc.inRange, record.btc.graded)}
          detail={`${record.btc.inRange.toLocaleString()} of ${record.btc.graded.toLocaleString()} closes landed inside the range.`}
          note="A range quoted at 80% should hold about four closes in five."
        />
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Entry levels</h2>
          <p className="text-xs text-muted">Written once a day after the US close for every market on the board, graded five sessions later against each session's low. "Happened" should match "Quoted".</p>
        </div>
        {record.entry.length ? <RecordTable rows={record.entry} quotedHead="Quoted" /> : <p className="px-4 py-6 text-sm text-muted">None written yet.</p>}
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Exit levels</h2>
          <p className="text-xs text-muted">The sell-side mirror, graded five sessions later against each session's high.</p>
        </div>
        {record.exit.length ? <RecordTable rows={record.exit} quotedHead="Quoted" /> : <p className="px-4 py-6 text-sm text-muted">None written yet.</p>}
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">NFL top picks</h2>
          <p className="text-xs text-muted">The projected best player at each position, written before kickoff and graded from the box score.</p>
        </div>
        {record.nfl.length ? <RecordTable rows={record.nfl} quotedHead="Claim" /> : <p className="px-4 py-6 text-sm text-muted">None written yet.</p>}
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Event contracts: the crowd's price against what happened</h2>
          <p className="text-xs text-muted">Every event contract on the board is written down once a day with its price, and read back when it settles. {record.crowd.pending.toLocaleString()} waiting.</p>
        </div>
        {record.crowd.graded ? (
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Priced</th>
                <th className="px-4 py-2 font-medium">Average price</th>
                <th className="px-4 py-2 font-medium">Happened</th>
                <th className="px-4 py-2 font-medium">Contracts</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {record.crowd.bands.filter((band) => band.n).map((band) => (
                <tr key={band.band} className="border-t border-border">
                  <td className="px-4 py-2">{bandLabel(band.band)}</td>
                  <td className="px-4 py-2 text-muted">{band.price != null ? `${(band.price * 100).toFixed(1)}%` : "—"}</td>
                  <td className="px-4 py-2 text-primary">{share(band.yes, band.n)}</td>
                  <td className="px-4 py-2">{band.n.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="px-4 py-6 text-sm text-muted">None settled yet. Daily weather contracts settle the next morning.</p>
        )}
        {record.crowd.weather.n > 0 && (
          <p className="border-t border-border px-4 py-3 text-xs text-muted">
            Weather buckets where the site also gave its own odds ({record.crowd.weather.n.toLocaleString()} settled): crowd miss score {record.crowd.weather.crowd?.toFixed(3)}, ours {record.crowd.weather.ours?.toFixed(3)}. Lower is better.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-border bg-surface px-4 py-3">
        <h2 className="text-sm font-medium">Games: the betting line's favorite</h2>
        <p className="mt-1 text-sm">
          {record.games.graded
            ? `The favorite won ${share(record.games.hits, record.games.graded)} of ${record.games.graded} games. The line gave it ${record.games.quoted != null ? `${(record.games.quoted * 100).toFixed(1)}%` : "—"} on average.`
            : "No game graded yet."}{" "}
          <span className="text-muted">{record.games.pending} waiting.</span>
        </p>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Collector</h2>
          <p className="text-xs text-muted">{lastRun ? `Last ran ${lastRun.at.slice(0, 16)} UTC and took ${(lastRun.ms / 1000).toFixed(1)} seconds.` : "It has not run yet."}</p>
        </div>
        <ul className="divide-y divide-border">
          {record.runs.map((run) => (
            <li key={run.at} className="px-4 py-2 font-mono text-[11px]">
              <span className={run.ok ? "text-muted" : "text-down"}>{run.at.slice(0, 16)}</span> · {run.note}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

const POSITION_NAME: Record<Pos, string> = { RB: "Running backs", WR: "Wide receivers", TE: "Tight ends" };
const VARIANT_NAME: Record<string, string> = {
  "season-average": "each player's season average",
  "recent-form": "recent form (newer games count more)",
  "recent+defense": "recent form adjusted for the opposing defense",
  "recent+game-total": "recent form adjusted for the betting total",
  "recent+defense+game-total": "recent form adjusted for the defense and the betting total",
  "expected-touchdowns": "season average, with touchdowns estimated from red-zone looks",
  "season+absences": "season average, plus work freed by missing teammates",
  "expected-touchdowns+absences": "red-zone touchdowns, plus work freed by missing teammates",
};

function NflPlayer({ pick, rank }: { pick: NflPick; rank: number }) {
  const tilt = (x: number) => `${x >= 1 ? "+" : "−"}${Math.abs(Math.round((x - 1) * 100))}%`;
  return (
    <li className="flex items-baseline justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className={`text-sm ${rank === 0 ? "font-semibold" : ""}`}>{pick.name}</span>
        <span className="ml-2 font-mono text-[11px] text-muted">{pick.team}</span>
        {pick.status && <span className="ml-2 text-[11px] text-down">{pick.status}</span>}
        <span className="mt-0.5 block font-mono text-[11px] text-muted">
          {pick.looks.toFixed(1)} looks a game{pick.share != null ? ` (${Math.round(pick.share * 100)}% of the position's)` : ""} · {pick.redZone.toFixed(1)} inside the 20 · {pick.games} games
        </span>
        <span className="block font-mono text-[11px] text-muted">
          defense {tilt(pick.defense)} · game {tilt(pick.gameTotal)}{pick.absence >= 0.3 ? ` · teammate out +${pick.absence.toFixed(1)}` : ""}
        </span>
      </span>
      <span className={`font-mono text-sm ${rank === 0 ? "text-primary" : ""}`}>{pick.proj.toFixed(1)}</span>
    </li>
  );
}

function Nfl({ board, error }: { board: NflBoard | null; error: string | null }) {
  if (error) return <p className="text-sm text-down">{error}</p>;
  if (!board) return <p className="text-sm text-muted">Loading this week's games, lines and injury reports…</p>;
  const scores = board.scores;
  const used = scores?.variants.find((v) => v.variant === board.variant) ?? null;
  const share = (t: { hits: number; n: number }) => (t.n ? `${Math.round((100 * t.hits) / t.n)}%` : "—");
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">NFL · {board.year} week {board.week}</p>
        <h1 className="mt-1 text-2xl font-semibold">Likely best back, receiver and tight end in each game</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          A player's number is a tenth of a point per yard, six per touchdown and half a point per catch. A look is a carry or a target. {scores?.variants.length ?? 0} ways of projecting were scored week by week, each week from earlier weeks only. The ranking uses the one that missed by the least: {VARIANT_NAME[board.variant] ?? board.variant}.
        </p>
        {board.stale && (
          <p className="mt-3 text-sm text-down">
            The box scores stop at week {board.throughWeek}. Run <span className="font-mono">npm run nfl:update</span> to bring in the weeks since.
          </p>
        )}
      </section>

      {scores && used && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">How often the top pick was right</h2>
            <p className="text-xs text-muted">
              Weeks {scores.fromWeek} to {scores.toWeek}. In each game the projected best player at a position was compared with who really was best, among players who took the field.
            </p>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Position</th>
                <th className="px-4 py-2 font-medium">Was the best</th>
                <th className="px-4 py-2 font-medium">In the top two</th>
                <th className="px-4 py-2 font-medium">Picking at random</th>
                <th className="px-4 py-2 font-medium">Games</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {POSITIONS.map((p) => (
                <tr key={p} className="border-t border-border">
                  <td className="px-4 py-2 font-sans">{POSITION_NAME[p]}</td>
                  <td className="px-4 py-2 text-primary">{share(used.top1[p])}</td>
                  <td className="px-4 py-2">{share(used.top2[p])}</td>
                  <td className="px-4 py-2 text-muted">{Math.round(scores.random1[p] * 100)}% / {Math.round(scores.random2[p] * 100)}%</td>
                  <td className="px-4 py-2 text-muted">{used.top1[p].n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-border px-4 py-3">
            <p className="text-xs text-muted">Average miss per player, by method (lower is better):</p>
            <ul className="mt-1 grid gap-x-6 font-mono text-xs sm:grid-cols-2">
              {scores.variants.map((v) => (
                <li key={v.variant} className={v.variant === board.variant ? "text-primary" : "text-muted"}>
                  {v.miss.toFixed(2)} · {VARIANT_NAME[v.variant] ?? v.variant}{v.variant === board.variant ? " (used)" : ""}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              The defense, betting-total and missing-teammate figures beside each player are shown for context. They move the ranking only when the method in use includes them, which it does when that method has the smallest miss. Snap counts are not published in any free feed, so a player's share of carries and targets stands in for them. A scratch announced after the injury report, or a role change this week, is not in any of this.
            </p>
          </div>
        </section>
      )}

      {!board.games.length && <p className="text-sm text-muted">No games are on this week's schedule.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {board.games.map((game) => (
          <section key={game.id} className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold">{game.away} at {game.home}</h2>
                <p className="font-mono text-[11px] text-muted" suppressHydrationWarning>
                  {game.state === "post" ? "Final" : game.state === "in" ? "In progress" : new Date(game.when).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted">
                {game.line ? `${game.line}, total ${game.total ?? "—"}` : "No betting line posted"}
                {game.homeImplied != null && game.awayImplied != null ? ` · implied ${game.away} ${game.awayImplied.toFixed(1)}, ${game.home} ${game.homeImplied.toFixed(1)}` : ""}
                {" · "}{game.indoor ? "Indoors" : game.weather ?? "Outdoors, no forecast posted"}
              </p>
              {game.homeWin != null && (
                <p className="mt-1 text-xs">
                  The line makes {game.homeWin >= 0.5 ? game.home : game.away} the favorite at{" "}
                  <span className="font-mono text-primary">{Math.round(Math.max(game.homeWin, 1 - game.homeWin) * 100)}%</span> to win.
                </p>
              )}
              {game.state !== "pre" && <p className="mt-1 text-xs text-muted">Projections are from before kickoff and do not change during the game.</p>}
            </div>
            <div className="grid gap-x-6 px-4 py-2 sm:grid-cols-3">
              {POSITIONS.map((p) => (
                <div key={p}>
                  <p className="pt-2 text-[11px] uppercase tracking-wider text-muted">{POSITION_NAME[p]}</p>
                  {game.picks[p].length ? (
                    <ul className="divide-y divide-border">
                      {game.picks[p].map((pick, i) => (
                        <NflPlayer key={pick.pid} pick={pick} rank={i} />
                      ))}
                    </ul>
                  ) : (
                    <p className="py-2 text-xs text-muted">No one with two games played.</p>
                  )}
                </div>
              ))}
            </div>
            {game.missing.length > 0 && <p className="border-t border-border px-4 py-2 text-xs text-muted">Left out: {game.missing.join(", ")}.</p>}
            {game.notes.map((note) => (
              <p key={note} className="border-t border-border px-4 py-2 text-xs text-down">{note}</p>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function Macro({ readings }: { readings: MacroReading[] | null }) {
  const byKey = new Map<string, MacroRow>(macroResults.rows.map((row) => [`${row.state}|${row.target}`, row]));
  const kept = macroResults.rows.filter((row) => row.verdict.includes("both halves"));
  const onNow = new Set((readings ?? []).flatMap((reading) => reading.states.filter((state) => state.on).map((state) => state.id)));
  const points = (row: MacroRow | undefined) => {
    if (!row || row.verdict === "too few") return null;
    const n = row.first.n + row.second.n;
    const baseN = row.first.baseN + row.second.baseN;
    if (!n || !baseN) return null;
    return 100 * ((row.first.hits + row.second.hits) / n - (row.first.baseHits + row.second.baseHits) / baseN);
  };
  const tooFew = macroResults.tests - macroResults.scored;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Macro</p>
        <h1 className="mt-1 text-2xl font-semibold">
          {kept.length ? `${kept.length} macro ${kept.length === 1 ? "state" : "states"} held up` : "No macro state has earned an entry."}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          {MACRO_STATES.length} states were written down first, then each was scored on {MACRO_TARGETS.length} markets: was the market higher {macroResults.horizon} sessions later more often than on any day? That is {macroResults.tests} tests. {macroResults.scored} had enough cases to judge and {tooFew} did not. A row counts only if it shows in both halves of history, because with this many tests one lucky half is expected. Chance alone would pass about {macroResults.expectedByChance}. Scored {macroResults.generatedAt.slice(0, 10)}.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Where each indicator is now</h2>
          <p className="text-xs text-muted">The newest reading that is already public, using the same publication delay the scoring used.</p>
        </div>
        {!readings && <p className="px-4 py-6 text-sm text-muted">Loading the latest readings…</p>}
        {readings && !readings.length && <p className="px-4 py-6 text-sm text-down">No macro series loaded.</p>}
        {readings?.some((reading) => reading.snapshotAt) && (
          <p className="border-b border-border px-4 py-2 text-xs text-down">
            The live source refused this server, so some readings come from a copy saved on {readings.find((reading) => reading.snapshotAt)?.snapshotAt?.slice(0, 10)}. Each row shows the date of its reading.
          </p>
        )}
        <ul className="divide-y divide-border">
          {(readings ?? []).map((reading) => {
            const active = reading.states.filter((state) => state.on);
            return (
              <li key={reading.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_auto] sm:items-baseline">
                <span>
                  <span className="text-sm font-medium">{reading.name}</span>
                  <span className="mt-1 block text-xs text-muted">
                    {active.length ? active.map((state) => state.label).join(" · ") : "None of its states is on."} {reading.note}
                  </span>
                </span>
                <span className="text-right font-mono text-sm">
                  {reading.unit === "$" ? "$" : ""}{reading.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}{reading.unit && reading.unit !== "$" ? ` ${reading.unit}` : ""}
                  <span className="block text-[11px] text-muted">{reading.date}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {kept.length > 0 && (
        <section className="rounded-xl border border-primary/40 bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">Held in both halves</h2>
            <p className="text-xs text-muted">Each is still a tendency over {macroResults.horizon} sessions, not a price target.</p>
          </div>
          <ul className="divide-y divide-border">
            {kept.map((row) => (
              <li key={`${row.state}-${row.target}`} className="px-4 py-3 text-sm">
                <span className="font-medium">{MACRO_STATES.find((state) => state.id === row.state)?.label}</span> → {row.targetName} ({row.target}) {row.verdict}
                {onNow.has(row.state) ? <span className="ml-2 text-xs text-primary">on now</span> : null}
                <span className="mt-1 block font-mono text-xs text-muted">
                  first half {row.first.hits} of {row.first.n} vs {row.first.baseHits} of {row.first.baseN} on any day · second half {row.second.hits} of {row.second.n} vs {row.second.baseHits} of {row.second.baseN}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Every state against every market</h2>
          <p className="text-xs text-muted">
            Each cell is how many points more (or fewer) often the market was higher {macroResults.horizon} sessions later while the state was on, against any day. A dot means too few cases. Grey numbers did not repeat in both halves, so they are noise until they do.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">State</th>
                {MACRO_TARGETS.map(([symbol]) => (
                  <th key={symbol} className="px-2 py-2 text-right font-medium">{symbol}</th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono">
              {MACRO_STATES.map((state) => (
                <tr key={state.id} className="border-t border-border">
                  <td className="px-4 py-2 font-sans">
                    {state.label}
                    {onNow.has(state.id) ? <span className="ml-2 text-primary">on now</span> : null}
                  </td>
                  {MACRO_TARGETS.map(([symbol]) => {
                    const row = byKey.get(`${state.id}|${symbol}`);
                    const gap = points(row);
                    const held = row?.verdict.includes("both halves");
                    return (
                      <td key={symbol} className={`px-2 py-2 text-right ${held ? (row?.verdict.startsWith("higher") ? "font-semibold text-up" : "font-semibold text-down") : "text-muted"}`}>
                        {gap == null ? "·" : `${gap >= 0 ? "+" : ""}${gap.toFixed(0)}`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-3 text-xs text-muted">
          Blocks are {macroResults.horizon} sessions apart so no two cases share a day. Sectors move together, so one macro state is closer to one bet than to {MACRO_TARGETS.length}. Re-run with <span className="font-mono">npm run backtest:macro</span>. To try an idea, add a state to <span className="font-mono">src/lib/macro.ts</span> and score it before it is shown.
        </p>
      </section>
    </div>
  );
}

function marketState(closes: number[] | null): { up: boolean; last: number; line: number } | null {
  if (!closes || closes.length < 50) return null;
  const last = closes[closes.length - 1];
  let sum = 0;
  for (let i = closes.length - 50; i < closes.length; i++) sum += closes[i];
  const line = sum / 50;
  return { up: last > line, last, line };
}

function BuyStatus({
  market,
  entries,
  blocked,
  onOpen,
}: {
  market: { up: boolean; last: number; line: number } | null;
  entries: Setup[];
  blocked: Setup[];
  onOpen: (s: Setup) => void;
}) {
  if (!market) return <p className="text-sm text-muted">Checking whether the S&P is above its 50-day.</p>;
  const flagged = entries.length > 0 && (
    <>
      <p className="mt-4 text-sm font-medium">These still carry a get-in flag. The tests did not replicate, so they are not buys.</p>
      <ul className="mt-2 divide-y divide-border">
        {entries.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onOpen(s)} className="flex w-full items-baseline justify-between py-2 text-left">
              <span>
                <span className="font-mono text-sm">{s.symbol}</span>
                <span className="ml-2 text-xs text-muted">{s.name}</span>
              </span>
              <span className="font-mono text-xs text-muted">{s.last ? s.last.toFixed(2) : ""}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
  if (!market.up) {
    return (
      <section className="rounded-xl border border-down/40 bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-down">No buy</p>
        <h2 className="mt-1 text-2xl font-semibold">No stock rule beat its base rate.</h2>
        <p className="mt-2 text-sm">
          {stateLine("pull5", "B")} SPY is {market.last.toFixed(0)} versus a 50-day of {market.line.toFixed(0)}, which does not change that result.
        </p>
      {blocked.length > 0 && (
          <>
            <p className="mt-4 text-sm font-medium">These match the old pullback. They are listed so you can see them. They are not buys.</p>
            <ul className="mt-2 divide-y divide-border">
              {blocked.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onOpen(s)} className="flex w-full items-baseline justify-between py-2 text-left">
                    <span>
                      <span className="font-mono text-sm">{s.symbol}</span>
                      <span className="ml-2 text-xs text-muted">{s.name}</span>
                    </span>
                    <span className="font-mono text-xs text-muted">{s.last ? s.last.toFixed(2) : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {flagged}
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-5">
      <p className="text-xs uppercase tracking-wider text-down">No buy</p>
      <h2 className="mt-1 text-2xl font-semibold">No stock rule beat its base rate.</h2>
      <p className="mt-2 text-sm">The S&P is above its 50-day ({market.last.toFixed(0)} vs {market.line.toFixed(0)}). {stateLine("pull5", "B")}</p>
      {blocked.length > 0 && (
        <>
          <p className="mt-4 text-sm font-medium">These match the old pullback. They are not buys.</p>
          <ul className="mt-2 divide-y divide-border">
            {blocked.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onOpen(s)} className="flex w-full items-baseline justify-between py-2 text-left">
                  <span>
                    <span className="font-mono text-sm">{s.symbol}</span>
                    <span className="ml-2 text-xs text-muted">{s.name}</span>
                  </span>
                  <span className="font-mono text-xs text-muted">{s.last ? s.last.toFixed(2) : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {flagged}
    </section>
  );
}

function Setups({
  setups,
  error,
  growth,
  spyCloses,
  onOpen,
}: {
  setups: Setup[] | null;
  error: string | null;
  growth: GrowthHit[] | null;
  spyCloses: number[] | null;
  onOpen: (s: Setup) => void;
}) {
  const entries = (setups ?? []).filter((s) => s.stance === "enter" && s.kind !== "crypto");
  const coins = (setups ?? []).filter((s) => s.stance === "enter" && s.kind === "crypto");
  const blocked = (setups ?? []).filter((s) => s.pattern === "pullback" && s.kind !== "crypto");
  const coinsBlocked = (setups ?? []).filter((s) => s.pattern === "pullback" && s.kind === "crypto");
  const exits = (setups ?? []).filter((s) => s.stance === "exit");
  const waits = (setups ?? []).filter((s) => s.stance === "wait" && s.pattern !== "pullback");
  const market = marketState(spyCloses);
  return (
    <div className="space-y-4">
      <Conviction />
      <BuyStatus market={market} entries={entries} blocked={blocked} onOpen={onOpen} />
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Crypto</p>
        <h2 className="mt-1 text-xl font-semibold">{coins.length ? `${coins.length} passed` : "No crypto passes"}</h2>
        <p className="mt-2 text-sm text-muted">
          Same shape as the stock pullback, with Bitcoin as the market. The stock version failed on a second set of names, and this coin version was never in that test. A coin is not a buy.
        </p>
        {!!coins.length && (
          <ul className="mt-3 divide-y divide-border">
            {coins.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onOpen(s)} className="flex w-full items-baseline justify-between py-2 text-left">
                  <span>
                    <span className="font-mono text-sm">{s.symbol}</span>
                    <span className="ml-2 text-xs text-muted">{s.name}</span>
                  </span>
                  <span className="font-mono text-xs">stop {s.stop?.toFixed(2)} · target {s.target?.toFixed(2)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!!coinsBlocked.length && (
          <>
            <p className="mt-4 text-sm">These coins are pullbacks, but Bitcoin is under its 50-day. Not buys.</p>
            <ul className="mt-2 divide-y divide-border">
              {coinsBlocked.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onOpen(s)} className="flex w-full items-baseline justify-between py-2 text-left">
                    <span className="font-mono text-sm">{s.symbol}</span>
                    <span className="text-xs text-muted">{s.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {!setups && !error && (
        <p className="text-sm text-muted">Scoring the full list on ten years of daily prices. This pass takes a couple of minutes.</p>
      )}
      <GrowthList rows={growth} onOpen={onOpen} />
      <StatsContext />
      {error && <p className="text-sm text-down">{error}</p>}
      {setups && (
        <section className="grid gap-3 sm:grid-cols-2">
          <TestMetric id="pullTarget" label="Pullback: up 2.2 moves before down 1.5" />
          <TestMetric id="breakDrop" label="Trend break: down 1 move before up 1.2" />
        </section>
      )}
    <div className="space-y-3">
      <p className="font-mono text-xs text-muted">{(setups ?? []).length} names scored. No name here is a buy or a sell.</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <SetupGroup title={`Trend break (${exits.length})`} hint="A description, not a sell. Each row shows how often a break was followed by a drop, against any day." rows={exits} onOpen={onOpen} />
        <SetupGroup title={`Stand aside (${waits.length})`} hint="No entry and no exit" rows={waits} onOpen={onOpen} />
      </div>
    </div>
    </div>
  );
}

function SetupGroup({
  title,
  hint,
  rows,
  onOpen,
}: {
  title: string;
  hint: string;
  rows: Setup[];
  onOpen: (s: Setup) => void;
}) {
  if (!rows.length) {
    return (
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="text-xs text-muted">{hint}</p>
        </div>
        <p className="px-4 py-6 text-sm text-muted">None right now.</p>
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <ul>
        {rows.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onOpen(s)}
              className="grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
            >
              <span className="min-w-0">
                <span className="flex items-baseline gap-2">
                  <span className="font-mono text-sm font-medium">{s.symbol}</span>
                  <span className="truncate text-xs text-muted">{s.name}</span>
                </span>
                <span className="mt-1 block text-xs text-muted">{s.title}</span>
              </span>
              <span className="text-right">
                <span className="block font-mono text-sm">{fmt(s.last)}</span>
                <span className="mt-1 block font-mono text-[11px] text-muted">
                  {s.stance === "exit" && s.exitHitRate != null && s.exitBaseRate != null
                    ? `Dropped first ${Math.round(s.exitHitRate * 100)}% of ${s.exitSamples} · any day ${Math.round(s.exitBaseRate * 100)}%`
                    : s.upOdds != null && s.above50
                      ? `Above 50-day, later history ${Math.round(s.upOdds * 100)}%`
                      : "No scored edge"}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Events({ events }: { events: Headline[] | null }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Newspaper size={16} className="text-primary" />
        <h2 className="text-sm font-medium">World and market headlines</h2>
        <span className="ml-auto font-mono text-[11px] text-muted">BBC Business</span>
      </div>
      {!events && <p className="px-4 py-6 text-sm text-muted">Scanning public news…</p>}
      <ul>
        {(events ?? []).map((e) => (
          <li key={e.url} className="border-b border-border last:border-0">
            <a href={e.url} target="_blank" rel="noreferrer" className="block px-4 py-3 hover:bg-surface-2">
              <p className="text-sm font-medium">{e.title}</p>
              <p className="mt-1 font-mono text-[11px] text-muted">
                {e.source}
                {e.date ? ` · ${e.date.slice(0, 8)}` : ""}
              </p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
