import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTrackRecord } from "@/components/models8-scorecard";
import { ProofStrip } from "@/components/holds-up";
import { PartLoading, TabShell } from "@/components/tab-shell";
import { Skeleton } from "@/components/ui/states";
import { afterPaint } from "@/lib/after-paint";
import { TAB_SWITCH_EVENT } from "@/lib/version-check";
import { withTick } from "@/lib/kpi";
import { askedKind, askedMarket } from "@/lib/market-address";
import { addressMarketUpdate, firstMarketUpdate, marketKey } from "@/lib/selected-market";
import { forecastIssueNote } from "@/lib/display-text";
import { CopyNote } from "@/components/ui/stored-copy";
import { useUrlText } from "@/components/ui/use-url-state";
import { CsvButton } from "@/components/ui/csv-button";
import { WindowedTable } from "@/components/ui/windowed-table";
import { DeskCard, DeskGrid, DeskLayoutProvider } from "@/components/ui/desk-grid";
import { DensityToggle, MyDesk, renderDeskCard, type DeskCardDef } from "@/components/my-desk";
import { TabOpenCounter } from "@/components/tab-open-counter";
import { RangeFirst } from "@/components/range-first";
import { ServiceWorkerSetup } from "@/components/service-worker-setup";
import { KpiRow } from "@/components/ui/kpi-row";
import { boardKpis } from "@/components/board-kpis";
import { useTableKeys } from "@/components/ui/table-keys";
import { PageTabs } from "@/components/ui/page-tabs";
import { useCatalystIndex } from "@/components/catalysts";
import { recordOfLite } from "@/lib/catalysts";
import { newerPrint } from "@/lib/kpi";
import { browserStore, readCopy, writeCopy } from "@/lib/stored-copy";
import { arrowOf } from "@/components/ui/answer-line-text";
import { AnswerLine } from "@/components/ui/answer-line";
import { bookLead } from "@/lib/markets-lead";
import { PatternMatchLine, PatternThumbs } from "@/components/patterns-extra";
import { Opportunities } from "@/components/screener-opps";
import { BestBuys, BestBuysRecord } from "@/components/screener-best";
import { ScansToday } from "@/components/screener-scans";
import { loadEveryCounts } from "@/lib/screener-every.functions";
import { coverageLine, newerWords } from "@/lib/screener-every";
import type { SnapRow } from "@/lib/screen-all";
import { TodayDigest } from "@/components/today-digest";
import { TabBuyLine } from "@/components/tab-buy-line";
import { HistoryTodayLines } from "@/components/history-today";
import { WhatChangedToday } from "@/components/what-changed";
import { useServerFn } from "@tanstack/react-start";
import { HeaderVerdict, SignalCard } from "@/components/signal-card";
import { StrategiesFound } from "@/components/strategies-found";
import { BuysOnlyToggle, SignalCellView, SignalsToday, StockBuyState, buysOnly, bySignal, useSignalCells } from "@/components/signals-today";
import { noBuysHere } from "@/lib/buys6/shown";
import { sharedLane } from "@/lib/fast-lane";
import { cryptoArrival } from "@/lib/asset-notes";
import { SessionLine } from "@/components/ui/session-line";
import { Activity, ChevronRight, Clock, Gauge, Home as HomeIcon, LayoutGrid, Menu, Newspaper, PanelLeftClose, PanelLeftOpen, Pin, RefreshCw, Search, Star, Sun, Target, Wallet, X } from "lucide-react";
import { AppFooter, GROUP_ICON, HeaderStatus } from "@/components/app-shell";
import { Tooltip } from "@/components/ui/tooltip";
import { fundLabel, looksLikeFund, marketClock, fmtSigned, fmtSignedPct, toneOfText } from "@/components/ui/format";
import { CommandPalette, marketEntry, suggestionEntries, type BoardQuote } from "@/components/ui/command-palette";
import { groupOpen, parseIds, pushRecent, togglePin, type FinderItem } from "@/components/ui/tab-finder-logic";
import { MENU, NAV, TAB_IDS, sidebarGroups, familyOf, familyTarget, menuIdOf, navItem, pageTitle, recentToShow, resolveTab, type Tab } from "@/lib/nav";
import { FamilyBar } from "@/components/ui/family-bar";
import { runFailureLabel } from "@/lib/collector-budget";
import { isStripTab } from "@/lib/signals/registry";
import { pageEntries, pushRecentKey, type PaletteEntry } from "@/lib/palette";
import { requestBetSearch } from "@/lib/bet-search-request";
import { GO_EVENT, type GoDetail } from "@/lib/go-event";
import { addressWrite } from "@/lib/url-state";
import { JumpBar, reservesJumpBar, jumpToHeading, jumpToId, loadSeenSections, SEEN_KEY } from "@/components/ui/page-sections";
import { boardReadAt } from "@/lib/src21/copies";
import { listBoard, loadBoard, loadBtcPulse, loadCatalysts, loadCompanyNews, loadContext, loadEvents, loadSeries, scanSetups, type BoardCard, type BtcPulse, type Catalyst, type CompanyNews, type ContextCard, type Headline, type Quote, type Series, type Setup } from "@/lib/market.functions";
import { analyze, fmt, pct, pullbackMarketDown, type Signal } from "@/lib/signals";
import { changeText, isTreasuryYield } from "@/lib/yield-change";
import { SINCE_LAST_TRADE } from "@/lib/futures-prior";
import { RecentStrip } from "@/components/recent-strip";
import { STRIP_TABS } from "@/lib/recent-strip";
import { isMarketOpen, lastClosedSession, newYorkNow, sessionsBetween, weekdaysBetween } from "@/lib/nyse-calendar";
import { RUN_LIMIT_MIN } from "@/lib/health";
import { HealthDot, HealthPanel } from "@/components/health-dot";
import { SiteStatusPanel } from "@/components/site-status";
import { HealthPill } from "@/components/health-pill";
import { backtest, type TestRow } from "@/lib/backtest-results";
import { estimateBtc } from "@/lib/btc-estimate";
import { entryVerdict } from "@/lib/entry";
import { crowdResults } from "@/lib/crowd-results";
import type { EntryResults } from "@/lib/entry-results";
import { useLoaded } from "@/components/use-loaded";
import { bandLabel } from "@/lib/events";
import { loadRecord, type RecordResult, type RecordRow } from "@/lib/ledger.functions";
import { loadPickRecord, type PickTally } from "@/lib/ledger.functions";
import { betterPick, betterPickRuleLine } from "@/lib/pick-record";
import { YEARLY_BASIS } from "@/lib/model-portfolio";
import { PriceTarget } from "@/components/price-target";
import { StockFactsCard } from "@/components/stock-facts";
import { EarningsOutlook, NoEarnings } from "@/components/earnings-outlook";
import { AssetContext } from "@/components/asset-context";
import { BackdropStrip } from "@/components/backdrop-strip";
import { TiltChip } from "@/components/tilt-chip";
import { EntryOpenClose } from "@/components/entry-open-close";
import { EntrySpread } from "@/components/entry-spread";
import { EntryEarnings } from "@/components/entry-earnings";
import { BigCallsToday, OptionsFlowCard } from "@/components/options-flow";
import { OptionsLeanCard, OptionsLeanTabEvidence } from "@/components/options-lean";
import { SentimentCard, SentimentToday } from "@/components/sentiment";
import { SentimentGauges } from "@/components/sentiment-gauges";
import { CatalystCalendar, StockCatalystsCard } from "@/components/catalysts";
import { StockCatalystIds } from "@/components/catalyst-id-chips";
import { jumpedToday } from "@/lib/rise/beside-words";
import { Halts } from "@/components/halts";
import { ShortInterestSection } from "@/components/short-interest";
import { AnalystInsider } from "@/components/analyst-insider";
import { FeedFailedNote } from "@/components/tabs-upgrade";
import { barLabel } from "@/lib/tabs35/bar-label";
import { findBoardRow, liveKindToQuoteKind, readSavedView, showingLine, type FeedFailures } from "@/lib/tabs-upgrade";
import { pickLine } from "@/lib/pick-record";
import { loadEconomy, loadPolitics, type CardReadFull, type EconEvent, type Field, type Politics } from "@/lib/odds.functions";
import { FACTORS } from "@/lib/factors";
import { factorResults } from "@/lib/factor-results";
import { rotationResults } from "@/lib/rotation-results";
import { playsCompare } from "@/lib/plays-compare";
import { buyWindow, gainSpan } from "@/lib/buy-window";
import { SURVIVOR_NOTE, outsideCheck } from "@/lib/outside-check";
import { frenchResults } from "@/lib/french-results";
import { signalResults } from "@/lib/signal-results";
import { fundTrendResults } from "@/lib/fund-trend-results";
import { loadPlays, type PlaysResult } from "@/lib/plays.functions";
import { addHolding as addHoldingTo, parseHoldings, type Holding } from "@/lib/holdings";
import { GlossaryPage } from "@/components/plain/glossary-page";
import { HowToRead } from "@/components/plain/plain";
import { NewHere } from "@/components/plain/new-here";
import { ReadingModeRoot, ReadingSwitch } from "@/components/plain/reading";
import { HOW_TO_READ } from "@/lib/plain/how-to-read";
import { BADGE_EVENT, navBadges, nyDay, type AlertsToday } from "@/lib/nav-badges";
import { SourcesPage } from "@/components/sources";
import { StatusStrip } from "@/components/status-strip";
import { ActionBoard } from "@/components/action-board";
import { MarketCard } from "@/components/market-card";
import { PriceChart, spanBarsOf, type Span } from "@/components/price-chart";
import { BudgetExceeded, historyDeadline, withTimeBudget } from "@/lib/time-budget";
import { basisWordsFor } from "@/lib/day-basis";
import { CATALYST_ONLY_PARAM, CATALYST_PARAM } from "@/lib/chart-catalysts";
import { MARKET_WAIT_HOLD, marketBlocks, marketKindWord } from "@/lib/market-layout";
import { SIDE_GROUP_STEP, capSideGroups, sideListGroups } from "@/lib/side-list-order";
import { bookDefaultSort, groupsInOrder, usFirst } from "@/lib/tabs2-a";
import { RECORD_PHONE_ROWS } from "@/lib/tabs2-b";
import { RelatedRow } from "@/components/related-row";
import { KeyStats, RelatedTickers, TickerPrice, TickerStrip, compareIdOf, profileFlags, useCompareBars, useTickerProfile } from "@/components/ticker-header";
import { DaySpark } from "@/components/day-spark";
import { CoinDesk } from "@/components/coin-desk";
import { CoinDrivers, CoinDriverStrip } from "@/components/coin-drivers";
import { LadderCurve } from "@/components/ladder-curve";
import { Fold } from "@/components/ui/fold";
import { PhoneFold, PhoneList, usePhoneRows } from "@/components/ui/phone-list";
import { ExchangePauseNote } from "@/components/ui/exchange-pause-note";
import { levelsWait } from "@/lib/levels-wait-results";
import { levelsFill } from "@/lib/levels-fill-results";
import { ownCallWord, weatherShownPick } from "@/lib/stack";
import { TodayReadings } from "@/components/today-readings";
import { BoardTab, ForwardScoreboard } from "@/components/board";
import { BuyingWindowsTab, BuyingWindowsToday, type WindowZone } from "@/components/buying-windows";
import { TodayBestPlays } from "@/components/uiux9/today-best-plays";
import { frameUnderHeader } from "@/lib/uiux9/lead";
import { AlertsPoller, BuyFlipWatcher } from "@/components/alerts-poller";
import { HOME_EVENT, HOME_KEY, canBeHome, homeTabOf } from "@/lib/home-tab";
import { WatchSync } from "@/components/watch-sync";
import { MyDay } from "@/components/my-day";
import { WATCH_EVENT } from "@/components/watch-star";
import { Panel, PanelLink } from "@/components/ui/panel";
import { PageHeader } from "@/components/ui/page-header";
import { DocTitle } from "@/components/doc-title";
import { crumbOf } from "@/lib/uiux8/wayfinding";
import { BackToTop, Boxed, DefaultIsEmpty, PageViewsProvider, View, ViewBar, ViewCrumb, requestView, usePageView } from "@/components/ui/page-views";
import { movedView, VIEW_PARAM, viewsOf } from "@/lib/page-views";
import { Pill } from "@/components/ui/pill";
import { marketStatus } from "@/lib/status";
import { CombineNote } from "@/components/combine-note";
import { PORTFOLIO_ASSETS, RULES } from "@/lib/portfolio";
import { loadPortfolio, type PortfolioNow } from "@/lib/portfolio.functions";
import { portfolioResults } from "@/lib/portfolio-results";
import { recommendEvent, type Recommendation } from "@/lib/recommend";
import { loadProps, type PropBoard } from "@/lib/props.functions";
import { seasonBehindText } from "@/lib/models2/season-age";
import { propsResults } from "@/lib/props-results";
import { loadWeather, type WeatherCity } from "@/lib/weather.functions";
import { asShown, passedWords } from "@/lib/algo22/weather-yes";
import { decidedLine, leadDay, splitDecided } from "@/lib/weather-days";
import { quietCards, quietLine } from "@/lib/quiet-today";
import { SCREENS } from "@/lib/screens";
import { screenResults } from "@/lib/screen-results";
import { nyClock, PREMARKET_MULTIPLE } from "@/lib/premarket";
import { loadScreener, type Found, type ScreenerResult, type ScreenRow } from "@/lib/screener.functions";
import { TREND_RULES, monthEnds } from "@/lib/trend";
import { trendResults } from "@/lib/trend-results";
import { MACRO_STATES, MACRO_TARGETS } from "@/lib/macro";
import { loadMacro, type MacroReading } from "@/lib/macro.functions";
import { sharedPageRead } from "@/lib/shared-read";
import type { MacroResults, MacroRow } from "@/lib/macro-results";
import { loadNfl, type NflBoard, type NflPick } from "@/lib/nfl.functions";
import { POSITIONS, type Pos } from "@/lib/nfl-model";
import { ScreenHistory } from "@/components/screen-history";
import { WeatherLiveSources } from "@/components/weather-live-sources";
import { Hazards } from "@/components/hazards";
import { RatesExtra } from "@/components/rates-extra";
import { MarketWide } from "@/components/market-wide";
import { ActivityIndex } from "@/components/activity-index";
import { CryptoDerivatives } from "@/components/crypto-derivatives";
import { BitcoinNetwork } from "@/components/bitcoin-network";
import { PolymarketHistory } from "@/components/polymarket-history";
import { EconModelVsMarket, ModelVsMarketPanel, WeatherModelVsMarket } from "@/components/model-vs-market";
import { AiAttention } from "@/components/ai-attention";
import { HealthSignals } from "@/components/health-signals";
import { CensusIndicators, CropProgress, FilmCalendar, CollegeFootball, FinraOtcWeekly } from "@/components/keyed-sources";
import { CryptoMood } from "@/components/crypto-mood";
import { CoinDevCard, CryptoDevTable, CryptoGlanceCard } from "@/components/crypto-dev";
import { ListedDirectory } from "@/components/listed-directory";
import { ListingClose, WideDirectory } from "@/components/wide-directory";
import { MarketstackLiveLine } from "@/components/marketstack-live";
import { MarketstackFacts, MarketstackMarkets } from "@/components/marketstack-views";
import { WideScanSection } from "@/components/coverage";
import { futuresPageNote } from "@/lib/market-lists";
import { listingCurrency } from "@/lib/world-exchanges";
import { PriceAt } from "@/components/ui/price-at";
import { LiveQuote, StreamStatusLine } from "@/components/ui/live-quote";
import { NowCell } from "@/components/ui/now-cell";
import { boardStreamPriority, boardWatchList, kindOfTab, throttleLatest, useVisibleIds } from "@/lib/use-visible-ids";
import { rowStatus } from "@/lib/row-status";
import { STREAM_LIVE_MS, tableSplitText } from "@/lib/stream-hub";
import { sharedStreamClient } from "@/lib/stream-client";
import { nyTime } from "@/lib/feed-freshness";
import { AttentionCard } from "@/components/attention-card";
import { ImpliedMove } from "@/components/implied-move";
import { CompanyFundamentals } from "@/components/company-fundamentals";
import { FilingsPanel } from "@/components/filings-panel";
import { InsiderFilings } from "@/components/insider-filings";
import { CongressChip, CongressLine, CongressToday, CongressTradesTab } from "@/components/congress-trades";
import { PmEdgeTable } from "@/components/pm-edge";
import { WeatherNormals } from "@/components/weather-normals";
import { FuturesExtra } from "@/components/futures-extra";
import { FxExtra } from "@/components/fx-extra";
import { FuturesMacro, WhatMoves } from "@/components/macro-markets";
import { HoldingsExtra } from "@/components/holdings-extra";
import { NewsByTicker } from "@/components/news-by-ticker";
import { WeatherToday } from "@/components/weather-today";
import { PoliticsGroups } from "@/components/tabs35-doors";
import { NewsBoard } from "@/components/news-board";
import { AssetNews, NewsStream } from "@/components/news-stream";
import { RevenueLag } from "@/components/revenue-lag";
import { WeatherPickTables } from "@/components/tabs35-doors";
import { weatherPick } from "@/lib/weather-pick-results";
import { ReadAt } from "@/components/ui/read-at";
import { EconomyExtras } from "@/components/economy-extras";
import { EconLead, MacroLead, RegisterLead } from "@/components/proof-tabs";
import { Standing } from "@/components/standing";
import { WideTable } from "@/components/ui/wide-table";
import { WeatherOutlooks } from "@/components/weather-outlooks";
import { PoliticsLead, WeatherLead } from "@/components/bet-tab-leads";
import { crowdFavourite } from "@/lib/bet-tab-leads";
import { LaggardList } from "@/components/laggard-warning";
// tabs35: the free-sweep cards, Politics' groups and the Weather pick's tables load when a view draws them (tabs35-doors.tsx).
import { CryptoSweep2Card, EconomySweep2Card, FuturesSweep2Card, FxSweep2Card, LiveSweep2Card, MacroSweep2Card, NflSweep2Card, OptionsSweep2Card, PoliticsSweep2Card, StocksSweep2Card, TodaySweep2Card, TrialsSweep2Card, WeatherSweep2Card } from "@/components/tabs35-doors";
import { BetsStrategy } from "@/components/bets-strategy";
import { CheapSweepCard, CryptoSweepCard, EconomySweepCard, FuturesSweepCard, FxSweepCard, NflSweepCard, OptionsSweepCard, PoliticsSweepCard, WeatherSweepCard } from "@/components/tabs35-doors";
import { Sweep3EconomyCard } from "@/components/sweep3";
import { FedMoneyCard } from "@/components/fed-money";
import { WorldEconomyCard } from "@/components/global-macro";
import { loadSpikes, type SpikesResult } from "@/lib/volume.functions";
import { loadBoardTrends, loadSinceDay, type BoardTrends, type SinceDay } from "@/lib/board-trends.functions";
import { TabLead } from "@/components/ui/tab-lead";
import { todayLead } from "@/lib/tab-leads";
import { changeSince, finishedRangeStats, groupAverages, printAge, rangeSourceText, relativeChange, byShownGap, gapsAtLeast, shownGapPts, signedPct, widestShownGap, sortQuotes, yearBarsOf, yearWindowLabel, type SortKey } from "@/lib/desk-figures";
import { loadRecordExtra, type RecordExtra } from "@/lib/record-extra.functions";
import { readWithin } from "@/components/client-watch";
import { BOARD_DEADLINE_MS, FEED_DEADLINE_MS, failedWords } from "@/lib/deadline";
import { FEED_HOLD_MS, feedHold } from "@/lib/feed-hold";
import { sharedPoller } from "@/lib/visible-poll";
import { useFundPrices } from "@/lib/use-fund-prices";
import { roomToLevel } from "@/lib/portfolio-readings";
import { sureHalves } from "@/lib/buys13/sure";

/** tabs11: the 34 world stock indexes are read by their own collector step ("signals world"); until an index's first reading is stored (or when its reason is missing), the cell says so instead of a bare dash. */
const WORLD_INDEX_NOT_READ = "No stored reading yet: the world-index step reads each index once a session after the close. Its market page reads the rule from the chart's own daily closes.";
// The exploder study is large and only read when its tab opens (audit L15).
// tabs32 (speed): each of these pages is drawn on its own tab only, so its code is fetched when that tab opens, not
// with every page's first load (a like-for-like bundle of desk.tsx: research/tabs32/audit.md, part 4). The changelog's
// 900 KB list is read after the first paint for the sidebar's "new today" mark (below).
const ModelPortfolio = lazy(() => import("@/components/model-portfolio").then((m) => ({ default: m.ModelPortfolio })));
const Picks = lazy(() => import("@/components/picks").then((m) => ({ default: m.Picks })));
const HoldingsPage = lazy(() => import("@/components/holdings").then((m) => ({ default: m.HoldingsPage })));
const ChallengePage = lazy(() => import("@/components/challenge").then((m) => ({ default: m.ChallengePage })));
const ModelPage = lazy(() => import("@/components/model-page").then((m) => ({ default: m.ModelPage })));
const WorksPage = lazy(() => import("@/components/works").then((m) => ({ default: m.WorksPage })));
const BetsPage = lazy(() => import("@/components/bets").then((m) => ({ default: m.BetsPage })));
const NflDesk = lazy(() => import("@/components/nfl-desk").then((m) => ({ default: m.NflDesk })));
const PropsWeek = lazy(() => import("@/components/props-week").then((m) => ({ default: m.PropsWeek })));
const ChangelogPage = lazy(() => import("@/components/changelog").then((m) => ({ default: m.ChangelogPage })));
// tabs33 (speed): sixteen more parts drawn on one tab each (Under $10, Commodities, Strategic, Live movers, Options,
// Screener's tables, Economy's calendar and published figures, coins, NFL usage, Spikes, Sports, props, the weather
// record) are fetched when their tab opens, not with every page's first load (research/tabs33/audit.md, part 4).
const CheapStocks = lazy(() => import("@/components/cheap-stocks").then((x) => ({ default: x.CheapStocks })));
const Commodities = lazy(() => import("@/components/commodities").then((x) => ({ default: x.Commodities })));
const StrategicMaterials = lazy(() => import("@/components/strategic").then((x) => ({ default: x.StrategicMaterials })));
const LiveMonitorPage = lazy(() => import("@/components/live-monitor").then((x) => ({ default: x.LiveMonitorPage })));
const OptionsActivity = lazy(() => import("@/components/options-activity").then((x) => ({ default: x.OptionsActivity })));
const ScreenAll = lazy(() => import("@/components/screen-all").then((x) => ({ default: x.ScreenAll })));
const EveryStock = lazy(() => import("@/components/screener-every").then((x) => ({ default: x.EveryStock })));
const MacroExtraSection = lazy(() => import("@/components/macro-extra").then((x) => ({ default: x.MacroExtraSection })));
const CryptoBoard = lazy(() => import("@/components/crypto-board").then((x) => ({ default: x.CryptoBoard })));
const EconCalendar = lazy(() => import("@/components/econ-calendar").then((x) => ({ default: x.EconCalendar })));
const NflverseUsage = lazy(() => import("@/components/nflverse-usage").then((x) => ({ default: x.NflverseUsage })));
const SpikesPanel = lazy(() => import("@/components/spikes").then((x) => ({ default: x.SpikesPanel })));
const SportsSlate = lazy(() => import("@/components/sports-slate").then((x) => ({ default: x.SportsSlate })));
const PropsBook = lazy(() => import("@/components/props-book").then((x) => ({ default: x.PropsBook })));
const WeatherForwardRecord = lazy(() => import("@/components/weather-forward-record").then((x) => ({ default: x.WeatherForwardRecord })));
const ScreenerTable = lazy(() => import("@/components/screener-table").then((x) => ({ default: x.ScreenerTable })));
const Under10Wide = lazy(() => import("@/components/under10-wide").then((m) => ({ default: m.Under10Wide })));
const Under10Today = lazy(() => import("@/components/under10-today").then((m) => ({ default: m.Under10Today })));
const GrowthCardFor = lazy(() => import("@/components/growth-card").then((m) => ({ default: m.GrowthCardFor })));
const GrowthCardSummary = lazy(() => import("@/components/growth-card").then((m) => ({ default: m.GrowthCardSummary })));
const CommodityExposure = lazy(() => import("@/components/commodity-companies").then((m) => ({ default: m.CommodityExposure })));
const OptionsChain = lazy(() => import("@/components/options-chain").then((m) => ({ default: m.OptionsChain })));
const UnusualOptions = lazy(() => import("@/components/options-unusual").then((m) => ({ default: m.UnusualOptions })));
const OptionsExplorer = lazy(() => import("@/components/options-explorer").then((m) => ({ default: m.OptionsExplorer })));
const OptionsCardPanel = lazy(() => import("@/components/options-unusual").then((m) => ({ default: m.OptionsCardPanel })));
const ExploderStudy = lazy(() => import("@/components/exploder-study").then((m) => ({ default: m.ExploderStudy })));
const SwingTab = lazy(() => import("@/components/swing-tab").then((m) => ({ default: m.SwingTab })));
const SmallDealsTab = lazy(() => import("@/components/small-deals").then((m) => ({ default: m.SmallDealsTab })));
const CatalystsTab = lazy(() => import("@/components/catalysts-tab").then((m) => ({ default: m.CatalystsTab })));
const CatalystTimelineCard = lazy(() => import("@/components/catalysts-tab").then((m) => ({ default: m.CatalystTimelineCard })));
// Small-company deals (smalldeals, 2026-12-13): the company page's Deals block; renders nothing without a stored deal.
const SmallDealsBlock = lazy(() => import("@/components/small-deals").then((m) => ({ default: m.SmallDealsBlock })));
const DividendsTab = lazy(() => import("@/components/dividends-tab").then((m) => ({ default: m.DividendsTab })));
// value1 (2026-12-14): the Undervalued list, and the stock page's small Value block (BUY / NOT A BUY).
const UndervaluedTab = lazy(() => import("@/components/undervalued-tab").then((m) => ({ default: m.UndervaluedTab })));
const FundsTab = lazy(() => import("@/components/funds-tab").then((m) => ({ default: m.FundsTab })));
const FundLine = lazy(() => import("@/components/funds-tab").then((m) => ({ default: m.FundLine })));
const ValueBlock = lazy(() => import("@/components/undervalued-tab").then((m) => ({ default: m.ValueBlock })));
// "What to buy and bet on" (picks round, 2026-12-08): the page, its Today card and the market page's risk strip.
// card45: one line on every page while a practice card is open; nothing while its switch is off.
const CardLine = lazy(() => import("@/components/card-line").then((m) => ({ default: m.CardLine })).catch(() => ({ default: () => <></> })));
const TopPicksTab = lazy(() => import("@/components/top-picks").then((m) => ({ default: m.TopPicksTab })));
const TopPicksToday = lazy(() => import("@/components/top-picks").then((m) => ({ default: m.TopPicksToday })));
// rise5: what the stock did in each past market fall, read only when opened.
const PastFallsTable = lazy(() => import("@/components/past-falls").then((m) => ({ default: m.PastFallsTable })));
// rise6: its filed accounts beside those of past long, slow winners, read only when opened.
const OwnAccountsTable = lazy(() => import("@/components/own-accounts").then((m) => ({ default: m.OwnAccountsTable })));
// rise7: its big one-day rises and what was found beside each, or that nothing was; read only when opened.
const BesideRisesTable = lazy(() => import("@/components/beside-rises").then((m) => ({ default: m.BesideRisesTable })));
const RiskStripFor = lazy(() => import("@/components/risk-strip").then((m) => ({ default: m.RiskStripFor })));
const EvidenceBlock = lazy(() => import("@/components/evidence-block").then((m) => ({ default: m.EvidenceBlock })));
const OneHere = lazy(() => import("@/components/one-reading").then((m) => ({ default: m.OneHere })));
const SayingBlock = lazy(() => import("@/components/saying-block").then((m) => ({ default: m.SayingBlock })));
const BetMoodBoard = lazy(() => import("@/components/bet-mood-board").then((m) => ({ default: m.BetMoodBoard })));
const NewsSignals = lazy(() => import("@/components/news-signals").then((m) => ({ default: m.NewsSignals })));
const SentimentBoard = lazy(() => import("@/components/sentiment-board").then((m) => ({ default: m.SentimentBoard })));
const TodaySentiment = lazy(() => import("@/components/sentiment-board").then((m) => ({ default: m.TodaySentiment })));
const CallScorecardPanel = lazy(() => import("@/components/call-scorecard").then((m) => ({ default: m.CallScorecardPanel })));
// sig17: the weekly progress scorecard (register 2026-12-27-sig17-weekly-scorecard-read), first on the calls view.
const WeeklyScorecardPanel = lazy(() => import("@/components/weekly-scorecard").then((m) => ({ default: m.WeeklyScorecardPanel })));
// ux2 C: the same skeleton while the scorecard's code loads (it was nothing, then a line, then the card).
function CallScorecardSkeletonLazy() {
  return (
    <section className="min-h-[100dvh] rounded-xl border border-border bg-surface" aria-label="How our calls are doing" data-call-scorecard="pending">
      <header className="px-4 pt-4">
        <p className="t-label text-muted">How our calls are doing</p>
        <p className="mt-1 text-sm text-muted" role="status">Reading how the calls are doing…</p>
      </header>
    </section>
  );
}
const HeadingBlock = lazy(() => import("@/components/heading-block").then((m) => ({ default: m.HeadingBlock })));
const BtcTestLine = lazy(() => import("@/components/models5-lines").then((m) => ({ default: m.BtcTestLine })));
const BreakoutChecklist = lazy(() => import("@/components/breakout").then((m) => ({ default: m.BreakoutChecklist })));
const ExplosionRadar = lazy(() => import("@/components/breakout").then((m) => ({ default: m.ExplosionRadar })));
const BreakoutWatchlist = lazy(() => import("@/components/breakout").then((m) => ({ default: m.BreakoutWatchlist })));
const ExplosiveResearch = lazy(() => import("@/components/explosive-research").then((m) => ({ default: m.ExplosiveResearch })));
const ExplosiveBoard = lazy(() => import("@/components/explosive-board").then((m) => ({ default: m.ExplosiveBoard })));
const ExplosiveAssets = lazy(() => import("@/components/explosive-assets").then((m) => ({ default: m.ExplosiveAssets })));
const ExplosiveV3 = lazy(() => import("@/components/explosive-v3").then((m) => ({ default: m.ExplosiveV3 })));
const ExplosiveV2 = lazy(() => import("@/components/explosive-v2").then((m) => ({ default: m.ExplosiveV2 })));
// Explosive round 4 (2026-12-08): the ranked "Most likely to move big" lists and the market page's line.
const ExplosiveToday = lazy(() => import("@/components/explosive-today").then((m) => ({ default: m.ExplosiveToday })));
const BigMoveList = lazy(() => import("@/components/explosive4").then((m) => ({ default: m.BigMoveList })));
const WhatMovesStocks = lazy(() => import("@/components/catalyst-study").then((m) => ({ default: m.WhatMovesStocks })));
const ExplodeNext = lazy(() => import("@/components/catalyst-explode").then((m) => ({ default: m.ExplodeNext })));
const JustHappened = lazy(() => import("@/components/catalyst-explode").then((m) => ({ default: m.JustHappened })));
const BigMoveLine = lazy(() => import("@/components/explosive4").then((m) => ({ default: m.BigMoveLine })));
// The "Signals firing" strip (signals2, 2026-12-08): every tab that lists markets, and the stock page.
const SignalsStrip = lazy(() => import("@/components/signals-strip").then((m) => ({ default: m.SignalsStrip })));
const SqueezeWatch = lazy(() => import("@/components/squeeze-watch").then((m) => ({ default: m.SqueezeWatch })));
const StockSqueezeCard = lazy(() => import("@/components/squeeze-watch").then((m) => ({ default: m.StockSqueezeCard })));
const StockAfterHoursCard = lazy(() => import("@/components/after-hours").then((m) => ({ default: m.StockAfterHoursCard })));
const DriversBoard = lazy(() => import("@/components/drivers-panel").then((m) => ({ default: m.DriversBoard })));
const StockDriversCard = lazy(() => import("@/components/drivers-panel").then((m) => ({ default: m.StockDriversCard })));

/**
 * The pages that show board prices; the 15-second board poll runs only while one of them is open. fresh1: My desk and
 * Explosive draw board prices too (watchlists, the coins-and-assets table), so they poll as well.
 */
const PRICE_TABS: ReadonlySet<string> = new Set(["today", "equity", "futures", "crypto", "fx", "markets", "holdings", "setups", "desk", "exploder"]);
/** The stored-answer pages' figures change when the collector runs (twice an hour). */
const STORED_PAGE_EVERY_MS = 30 * 60_000;


/** The feeds refresh() loads at start, by name. */
type FeedKey = "spy" | "btc" | "record" | "pulse" | "screener" | "nfl" | "economy" | "politics" | "macro" | "catalysts" | "context" | "events" | "plays" | "portfolio" | "weather" | "props" | "setups";
/** What each tab shows from those feeds, so the open tab's feeds load first (the rest follow, a few at a time). */
const TAB_FEEDS: Partial<Record<Tab, readonly FeedKey[]>> = {
  today: ["nfl", "macro", "catalysts", "pulse", "context", "plays", "portfolio", "screener", "record", "spy", "btc"],
  // tabs15: SPY's and Bitcoin's daily bars are the chart's and the Signal card's benchmark; read after the board they
  // arrived seconds after the market's own bars, and the chart's BUY history replayed a second time from the start.
  markets: ["catalysts", "events", "portfolio", "record", "pulse", "spy", "btc"],
  equity: ["catalysts"],
  futures: ["catalysts"],
  crypto: ["catalysts", "pulse"],
  fx: ["catalysts"],
  events: ["events"],
  macro: ["macro"],
  nfl: ["nfl"],
  plays: ["plays"],
  holdings: ["plays"],
  portfolio: ["portfolio"],
  works: ["portfolio"],
  weather: ["weather"],
  props: ["props"],
  econ: ["economy", "events"],
  politics: ["politics"],
  live: ["screener"],
  // tabs32: the Screener tab read its own scan only after the price board and two rounds of other tabs' feeds (live
  // check after tabs31: screener/unusual settled at 4.75 s); it now starts with the board, as every other tab's own feed.
  screener: ["screener"],
  record: ["record"],
  setups: ["setups", "spy"],
  report: ["nfl", "screener", "record"],
};

export function Desk({ initialTab = "today", initialView = null }: { initialTab?: Tab; /** tabs21: the address's ?v=, drawn from the first paint. */ initialView?: string | null } = {}) {
  const fetchBoardFn = useServerFn(listBoard);
  // The fast lane's cached GET when it is switched on (fast-lane.ts); the server function otherwise.
  const fetchBoard = useCallback(async (): Promise<Quote[]> => {
    const lane = sharedLane();
    if (lane && !lane.off) {
      try {
        const rows = await lane.board<Quote>(null);
        if (rows.length) return rows;
      } catch {
        // Off (latched), or a failed answer: the server function answers this time.
      }
    }
    return fetchBoardFn();
  }, [fetchBoardFn]);
  const fetchSeries = useServerFn(loadSeries);
  const fetchEvents = useServerFn(loadEvents);
  const fetchSetups = useServerFn(scanSetups);
  const fetchContext = useServerFn(loadContext);
  const fetchBoardCards = useServerFn(loadBoard);
  const fetchNews = useServerFn(loadCompanyNews);
  const fetchPulse = useServerFn(loadBtcPulse);
  const fetchCatalysts = useServerFn(loadCatalysts);
  const fetchMacro = useServerFn(loadMacro);
  const fetchNfl = useServerFn(loadNfl);
  const fetchRecord = useServerFn(loadRecord);
  const fetchScreener = useServerFn(loadScreener);
  const fetchEconomy = useServerFn(loadEconomy);
  const fetchPolitics = useServerFn(loadPolitics);
  const askWeather = useServerFn(loadWeather);
  const fetchWeather = () => askWeather().then((cities) => asShown(cities));
  const fetchPlays = useServerFn(loadPlays);
  const fetchPortfolio = useServerFn(loadPortfolio);
  const [plays, setPlays] = useState<PlaysResult | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioNow | null | undefined>(undefined);
  const fetchProps = useServerFn(loadProps);
  const [weather, setWeather] = useState<WeatherCity[] | null>(null);
  const [props, setProps] = useState<PropBoard | null>(null);
  const [economy, setEconomy] = useState<EconEvent[] | null>(null);
  const [politics, setPolitics] = useState<Politics | null>(null);
  const [screener, setScreener] = useState<ScreenerResult | null>(null);
  const screenerRef = useRef<ScreenerResult | null>(null);
  screenerRef.current = screener;
  const [record, setRecord] = useState<RecordResult | null>(null);
  // clientwatch: the record's read failing (or never answering) left Today's Track record card on "Loading…" for good.
  const [recordFailed, setRecordFailed] = useState<string | null>(null);
  const [nfl, setNfl] = useState<NflBoard | null>(null);
  const [nflError, setNflError] = useState<string | null>(null);
  const [macro, setMacro] = useState<MacroReading[] | null>(null);
  const [catalysts, setCatalysts] = useState<Catalyst[] | null>(null);

  // The page in the address is the first page drawn, on the server too (stocks round 5): a deep link no longer paints
  // Today and then swaps to its own page.
  const [tab, setTab] = useState<Tab>(initialTab);
  // A page switch paints the page's shell first (title, question, sections coming, what is loading) and draws the
  // heavy body on the next task, after that paint (src/lib/after-paint.ts), so the body is never blank while a big page builds. Before the
  // first client paint, pages other than Today show their shell too (the server's HTML included). A plain timer, not a
  // React transition: the price stream's frequent updates would keep restarting a transition render.
  const [bodyTab, setBodyTab] = useState<Tab>(initialTab);
  const [painted, setPainted] = useState(false);
  // afterPaint does not depend on a repaint happening: a tab opened in the background (or read by a crawler) never
  // repaints, and used to stay on the shell for ever (2026-12-12).
  useEffect(() => afterPaint(() => setPainted(true)), []);
  useEffect(() => {
    if (bodyTab === tab) return;
    return afterPaint(() => setBodyTab(tab));
  }, [tab, bodyTab]);
  const shell = (!painted && tab !== "today") || bodyTab !== tab;
  const [liveSeen, setLiveSeen] = useState(false);
  useEffect(() => {
    if (tab === "live") setLiveSeen(true);
  }, [tab]);
  const [watch, setWatch] = useState<WatchItem[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [showFeeds, setShowFeeds] = useState(false);
  /** The phone's list of every page, opened from More on the bottom bar. */
  const [moreOpen, setMoreOpen] = useState(false);
  // The page finder and the menu's memory (UI/UX round 2, 2026-12-07): pinned and recent pages and which groups the
  // reader opened, all kept in this browser only.
  const [finderOpen, setFinderOpen] = useState(false);
  // What the palette opens with: an unknown address's words and a "did you mean" line (round 4).
  const [paletteSeed, setPaletteSeed] = useState<{ query: string; notice: { text: string; suggestions: PaletteEntry[] } | null } | null>(null);
  // Markets opened lately, so the palette can offer them first (kept in this browser only).
  const [recentMarkets, setRecentMarkets] = useState<BoardQuote[]>([]);
  // The site map's headings, read the first time the palette opens (src/lib/site-map.ts, generated from the pages).
  const [siteSections, setSiteSections] = useState<Readonly<Record<string, readonly string[]>>>({});
  const [pins, setPins] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // Headings seen inside each page (page-sections.tsx), added to the list shipped with the site, so the finder
  // finds sections as well as pages.
  const [seenSections, setSeenSections] = useState<Record<string, string[]>>({});
  const onSeenSections = useCallback((page: string, headings: string[]) => {
    setSeenSections((was) => {
      if ((was[page] ?? []).join("|") === headings.join("|")) return was;
      const next = { ...was, [page]: headings.slice(0, 40) };
      try {
        window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch {
        /* storage full or off: the finder still has the shipped list */
      }
      return next;
    });
  }, []);
  const sectionIndex = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const id of new Set([...Object.keys(siteSections), ...Object.keys(seenSections)])) out[id] = [...new Set([...(seenSections[id] ?? []), ...(siteSections[id] ?? [])])];
    return out;
  }, [seenSections, siteSections]);
  useEffect(() => {
    if (!finderOpen || Object.keys(siteSections).length) return;
    void import("@/lib/site-map").then((m) => setSiteSections(m.SITE_SECTIONS)).catch(() => {});
  }, [finderOpen, siteSections]);
  // The sticky header's height, for anything that sticks under it (the "On this page" row) and for jump offsets.
  const headRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--desk-head", `${Math.round(el.getBoundingClientRect().height)}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // The side column folds to an icon rail (round 3); the choice is kept in this browser.
  const [rail, setRail] = useState(false);
  useEffect(() => {
    try {
      setRail(window.localStorage.getItem("pulse-desk-rail") === "1");
    } catch {
      /* storage off: the column starts open */
    }
  }, []);
  const setRailSaved = useCallback((on: boolean) => {
    setRail(on);
    try {
      window.localStorage.setItem("pulse-desk-rail", on ? "1" : "0");
    } catch {
      /* storage off: the choice lasts this visit */
    }
  }, []);
  const mainRef = useRef<HTMLElement>(null);
  // UI round 5: j/k and the arrows move between the rows of any table on the page; Enter opens the row.
  useTableKeys(mainRef);
  const navReady = useRef(false);
  useEffect(() => {
    const valid = new Set<string>(TAB_IDS);
    setPins(parseIds(window.localStorage.getItem("pulse-desk-pins"), valid));
    setRecent(parseIds(window.localStorage.getItem("pulse-desk-recent"), valid, 6));
    setSeenSections(loadSeenSections());
    try {
      const raw = JSON.parse(window.localStorage.getItem("pulse-desk-recent-markets") ?? "[]") as unknown;
      if (Array.isArray(raw)) setRecentMarkets(raw.filter((m): m is BoardQuote => !!m && typeof m.id === "string" && typeof m.symbol === "string" && typeof m.name === "string" && ["equity", "crypto", "futures", "fx"].includes(m.kind)).slice(0, 6));
    } catch {
      /* a malformed entry reads as none */
    }
    try {
      const raw = JSON.parse(window.localStorage.getItem("pulse-desk-groups") ?? "{}") as unknown;
      if (raw && typeof raw === "object" && !Array.isArray(raw)) setOpenGroups(Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>);
    } catch {
      /* a malformed entry reads as nothing opened */
    }
    navReady.current = true;
  }, []);
  useEffect(() => {
    if (!navReady.current) return;
    setRecent((list) => {
      const next = pushRecent(list, tab, 6);
      window.localStorage.setItem("pulse-desk-recent", JSON.stringify(next));
      return next;
    });
  }, [tab]);
  const togglePinned = (id: string) =>
    setPins((list) => {
      const next = togglePin(list, id);
      window.localStorage.setItem("pulse-desk-pins", JSON.stringify(next));
      return next;
    });
  const toggleGroup = (label: string, open: boolean) =>
    setOpenGroups((map) => {
      const next = { ...map, [label]: open };
      window.localStorage.setItem("pulse-desk-groups", JSON.stringify(next));
      return next;
    });
  // Cmd/Ctrl-K, or "/" when not typing, opens the page finder from anywhere.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setFinderOpen((open) => !open);
      } else if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setFinderOpen(true);
      } else if ((event.key === "[" || event.key === "]") && !typing && !event.metaKey && !event.ctrlKey && !event.altKey && !(event.target instanceof HTMLElement && event.target.closest("[role=dialog]"))) {
        // nav2: [ and ] step to the previous and next page in the menu's order.
        event.preventDefault();
        setTab((cur) => {
          const at = TAB_IDS.indexOf(cur);
          return TAB_IDS[(at + (event.key === "]" ? 1 : -1) + TAB_IDS.length) % TAB_IDS.length];
        });
        window.scrollTo({ top: 0 });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // ux1: a plain "#id" link whose target sits in a sub-tab not open (or not mounted yet: sub-tabs mount on first open)
  // opens that sub-tab and lands on it, instead of doing nothing.
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const a = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href^='#']") : null;
      const id = a ? decodeURIComponent(a.getAttribute("href")!.slice(1)) : "";
      if (!id || id === "main") return;
      const el = document.getElementById(id);
      if (el && !el.closest("[data-view][hidden]")) return;
      event.preventDefault();
      jumpToId(id);
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, []);
  const [setups, setSetups] = useState<Setup[] | null>(null);
  // Stocks round 5: the Screener, Chart patterns and Top-ranked pages show this browser's last copy at once (marked
  // with its time) while their fresh reads are out; a fresh answer replaces it.
  const [copies, setCopies] = useState<{ screener?: number; plays?: number; setups?: number }>({});
  useEffect(() => {
    const store = browserStore();
    const now = Date.now();
    const sc = readCopy<ScreenerResult>(store, "screener", now);
    const pl = readCopy<PlaysResult>(store, "plays", now);
    const se = readCopy<Setup[]>(store, "setups", now);
    if (sc) setScreener((cur) => cur ?? sc.value);
    if (pl) setPlays((cur) => cur ?? pl.value);
    if (se) setSetups((cur) => cur ?? se.value);
    setCopies({ screener: sc?.at, plays: pl?.at, setups: se?.at });
  }, []);
  const keepCopy = (key: "screener" | "plays" | "setups", value: unknown) => {
    writeCopy(browserStore(), key, value, Date.now());
    setCopies((c) => ({ ...c, [key]: undefined }));
  };
  const [setupError, setSetupError] = useState<string | null>(null);
  const [board, setBoard] = useState<Quote[] | null>(null);
  const boardRef = useRef<Quote[] | null>(null);
  boardRef.current = board;
  const [boardError, setBoardError] = useState<string | null>(null);
  // tabs33: when the board's read failed, so the failed-board line can say at what time (and offer Try again).
  const [boardFailedAt, setBoardFailedAt] = useState<number | null>(null);
  const [selected, setSelected] = useState<Quote | null>(null);
  // The buying window a card was opened from, so the chart can shade its zone (cleared when another market is opened).
  const [windowZone, setWindowZone] = useState<{ id: string; zone: WindowZone } | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [news, setNews] = useState<CompanyNews | null>(null);
  // The news pipeline's event flags for the open asset's chart (news-stream.tsx AssetNews hands them up).
  const [newsFlags, setNewsFlags] = useState<Array<{ t: number; text: string }>>([]);
  const [pulse, setPulse] = useState<BtcPulse | null>(null);
  const [loadingSeries, setLoadingSeries] = useState(false);
  // dataaudit5 D3: "Ask again" after the history's time budget ran out bumps this, which reads the series afresh.
  const [seriesTry, setSeriesTry] = useState(0);
  const seriesDeadlines = useRef(new Map<string, number>());
  const [events, setEvents] = useState<Headline[] | null>(null);
  const [spyBars, setSpyBars] = useState<Series["bars"] | null>(null);
  const [spyFailed, setSpyFailed] = useState(false);
  const [btcBars, setBtcBars] = useState<Series["bars"] | null>(null);
  const [context, setContext] = useState<ContextCard[] | null>(null);
  const [calls, setCalls] = useState<BoardCard[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<string[]>([]);
  const [quoteQuery, setQuoteQuery] = useState("");
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const priorClose = useRef(new Map<string, number>());
  /** Each non-coin row's prior close as the 15-second poll gives it (the close before the last regular session). */
  const pollPrior = useRef(new Map<string, number>());
  const liveTicks = useRef(new Map<string, { price: number; asOf: number }>());
  const [liveIds, setLiveIds] = useState<string[]>([]);
  const [socket, setSocket] = useState<"connecting" | "live" | "down">("connecting");
  const [tape, setTape] = useState<"connecting" | "live" | "down">("connecting");
  const [krakenSocket, setKrakenSocket] = useState<"connecting" | "live" | "down">("connecting");
  // A market counts as streaming only while its last tick is as recent as a price shown "Live" (STREAM_LIVE_MS,
  // stream-hub.ts): one threshold for the header count, the row label and the age line (backlog, from realtime-design).
  const freshIds = () => {
    const cut = Date.now() - STREAM_LIVE_MS;
    return [...liveTicks.current.entries()].filter(([, tick]) => tick.asOf >= cut).map(([id]) => id);
  };

  function takeBoard(fresh: Quote[], keepMissing = false) {
    // A poll that lost part of the list (one upstream batch failed) must not drop those markets from the board.
    const got = new Set(fresh.map((row) => row.id));
    const rows = keepMissing ? [...fresh, ...(boardRef.current ?? []).filter((row) => !got.has(row.id))].sort((a, b) => a.symbol.localeCompare(b.symbol)) : fresh;
    for (const row of rows) {
      const prev = priorCloseOf(row);
      if (row.kind !== "crypto") {
        // The poll's own prior close, kept for after-hours ticks (see the Yahoo watch below).
        if (prev && got.has(row.id)) pollPrior.current.set(row.id, prev);
        continue;
      }
      if (prev) priorClose.current.set(row.id, prev);
    }
    setBoard(rows.map((row) => {
      const tick = liveTicks.current.get(row.id);
      return withTick(row, tick, priorClose.current.get(row.id));
    }));
    // src21-c: when the prices were really read, not when this page got them.
    setCheckedAt(boardReadAt(fresh, Date.now()));
    setLiveIds(freshIds());
  }
  const [span, setSpan] = useState<Span>(1260);

  /** Starts the named start-up feeds now if they have not started (set by refresh()). */
  const startFeeds = useRef<(keys: readonly FeedKey[]) => void>(() => {});
  /** How many lines the start-up feeds write to the sidebar list in all (set by refresh()). */
  const [feedTotal, setFeedTotal] = useState(18);
  useEffect(() => {
    startFeeds.current(TAB_FEEDS[tab] ?? []);
  }, [tab]);
  /**
   * Feeds whose last read failed, with when and why, so a page can say "this did not load" instead of showing an empty
   * list as if there were nothing (tabs upgrade 2026-12-07). Cleared when the feed next answers.
   */
  const [feedFailed, setFeedFailed] = useState<FeedFailures>({});
  /** Reads one start-up feed again (set by refresh()). */
  const retryFeed = useRef<(key: FeedKey) => void>(() => {});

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
    // tabs22: answers to the feeds for OTHER tabs are held while the open page draws, then land together in one render.
    // Each answer re-rendered the whole desk at the default priority, about one every 200 ms for 3 s, and React's
    // retries of a section that had shown its "Loading…" placeholder (a lazy part, the Options cards, a market page's
    // context card) run at a lower priority that never expires: each new answer threw the half-done retry away, so the
    // open page's own parts mounted and asked for their data only once the queue was empty (Options' cards at 6.0-6.2 s,
    // a stock page's name settling at 7.3 s, in live check 50713420589). The feeds still start at the same time; only
    // when their answers are drawn changes. Released when the queue is done, when another tab opens (startFeeds), on a
    // retry, or after FEED_HOLD_MS at the latest.
    const hold = feedHold(FEED_HOLD_MS);
    const held = <T,>(read: Promise<T>): Promise<T> => hold.wrap(read);
    const failed = (key: FeedKey) => (err: unknown) => setFeedFailed((cur) => ({ ...cur, [key]: { at: Date.now(), why: err instanceof Error && err.message ? err.message.slice(0, 160) : "no answer" } }));
    const answered = (key: FeedKey) => setFeedFailed((cur) => (cur[key] ? Object.fromEntries(Object.entries(cur).filter(([k]) => k !== key)) : cur));
    // The rest do not depend on each other. The open tab's own feeds load first; every other feed follows a moment
    // later, three at a time, so the page the visitor is looking at is never waiting behind feeds for other tabs
    // (owner 2026-12-07: "This takes a really long time to load").
    const tasks: Record<FeedKey, () => Promise<unknown>> = {
      spy: () => held(fetchSeries({ data: { id: "SPY", kind: "equity", symbol: "SPY", name: "S&P 500 ETF" } }))
        .then((spy) => {
          setSpyBars(spy.bars);
          setSpyFailed(false);
          note("S&P 500 chart");
        })
        .catch(() => {
          setSpyBars(null);
          setSpyFailed(true);
          note("S&P 500 chart failed");
        }),
      btc: () => held(fetchSeries({ data: { id: "BTC-USD", kind: "crypto", symbol: "BTC", name: "Bitcoin" } })).then((btc) => {
        setBtcBars(btc.bars);
        note("Bitcoin chart");
      }).catch(() => {
        setBtcBars(null);
        note("Bitcoin chart failed");
      }),
      record: () => held(fetchRecord()).then((result) => {
        setRecord(result);
        setRecordFailed(null);
        answered("record");
        note(result.record ? "Record" : "Record: no database");
      }).catch((err: unknown) => {
        setRecordFailed(failedWords(err, "The track record could not be read just now."));
        // tabs35: recorded as a failed feed too, so Track record says so with Try again instead of "Loading the record…" for good.
        failed("record")(err);
        note("Record failed");
      }),
      pulse: () => held(fetchPulse()).then((row) => {
        setPulse(row);
        note("Bitcoin 15m");
      }).catch(() => {
        setPulse(null);
        note("Bitcoin 15m failed");
      }),
      screener: () => held(fetchScreener()).then((found) => {
        setScreener(found);
        answered("screener");
        if (found.board) keepCopy("screener", found);
        note(found.board ? `Screener ${found.board.scanned}` : "Screener: no database");
      }).catch((err) => {
        // tabs32: recorded as a failed feed, so the Screener tab says so (with Try again) instead of "Loading…" for good.
        failed("screener")(err);
        note("Screener failed");
      }),
      nfl: () => (async () => {
        try {
          setNflError(null);
          const slate = await held(fetchNfl());
          setNfl(slate);
          note(`NFL ${slate.games.length}`);
        } catch (err) {
          setNflError(err instanceof Error ? err.message : "NFL feed unavailable");
          note("NFL failed");
        }
      })(),
      economy: () => held(fetchEconomy()).then((rows) => {
        setEconomy(rows);
        answered("economy");
        note(`Economy ${rows.length}`);
      }).catch((err) => {
        failed("economy")(err);
        setEconomy([]);
        note("Economy failed");
      }),
      politics: () => held(fetchPolitics()).then((data) => {
        setPolitics(data);
        answered("politics");
        note(`Politics ${data.kalshi.length + data.poly.length}`);
      }).catch((err) => {
        failed("politics")(err);
        setPolitics({ kalshi: [], poly: [], matches: [] });
        note("Politics failed");
      }),
      macro: () => held(sharedPageRead("macro-readings", () => fetchMacro())).then((readings) => {
        setMacro(readings);
        answered("macro");
        note(`Macro ${readings.length}`);
      }).catch((err) => {
        failed("macro")(err);
        setMacro([]);
        note("Macro failed");
      }),
      catalysts: () => held(fetchCatalysts()).then((upcoming) => {
        setCatalysts(upcoming);
        answered("catalysts");
        note(`Catalysts ${upcoming.length}`);
      }).catch((err) => {
        failed("catalysts")(err);
        setCatalysts([]);
        note("Catalysts failed");
      }),
      context: () => held(fetchContext()).then((strip) => {
        setContext(strip);
        note(`Context ${strip.length}`);
      }).catch(() => {
        setContext([]);
        note("Context failed");
      }),
      events: () => held(fetchEvents()).then((headlines) => {
        setEvents(headlines);
        answered("events");
        note(`News ${headlines.length}`);
      }).catch((err) => {
        failed("events")(err);
        setEvents([]);
        note("News failed");
      }),
      plays: () => held(fetchPlays()).then((result) => {
        setPlays(result);
        answered("plays");
        if (result.plays) keepCopy("plays", result);
        note(result.plays ? `Plays ${result.plays.stocks}` : "Plays: none yet");
      }).catch((err) => {
        failed("plays")(err);
        note("Plays failed");
      }),
      portfolio: () => held(fetchPortfolio()).then((now) => {
        setPortfolio(now);
        note(now ? "Portfolio" : "Portfolio failed");
      }).catch(() => {
        setPortfolio(null);
        note("Portfolio failed");
      }),
      weather: () => held(fetchWeather()).then((cities) => {
        setWeather(cities);
        answered("weather");
        note(`Weather ${cities.filter((city) => city.days.length).length}`);
      }).catch((err) => {
        failed("weather")(err);
        setWeather([]);
        note("Weather failed");
      }),
      props: () => held(fetchProps()).then((board) => {
        setProps(board);
        note(`Props ${board.contracts}`);
      }).catch(() => {
        setProps({ games: [], contracts: 0, throughWeek: 0 });
        note("Props failed");
      }),
      setups: () => (async () => {
        try {
          setSetupError(null);
          const scanned = await held(fetchSetups());
          setSetups(scanned);
          if (scanned.length) keepCopy("setups", scanned);
          note(`Scan ${scanned.length}`);
        } catch (err) {
          setSetupError(err instanceof Error ? err.message : "Scan failed");
          note("Scan failed");
        }
      })(),
    };
    // Every feed above reports one line, as does the price board, so the sidebar's count knows when all are in (it
    // used to say "Loading feeds… 16 of 17" for good: two feeds never reported; debug 2026-12-07).
    setFeedTotal(1 + Object.keys(tasks).length);
    // The open tab, from the address bar (it always carries the open tab; on first load the tab state is still the
    // default when this runs).
    const linkedParams = new URLSearchParams(window.location.search);
    const linkedRoute = resolveTab(linkedParams.get("tab"));
    const open: Tab = linkedRoute.kind === "page" ? linkedRoute.tab : linkedRoute.kind === "none" && linkedParams.get("s") ? "markets" : "today";
    const first = new Set<FeedKey>(TAB_FEEDS[open] ?? []);
    const later = (Object.keys(tasks) as FeedKey[]).filter((k) => !first.has(k));
    const started = new Set<FeedKey>();
    // Opening another tab while feeds are still queued starts that tab's feeds at once (the effect below).
    // clientwatch: three lanes take the feeds in turn, so three feeds that never answered held every later feed (and the
    // cards waiting on them) for good. Past FEED_DEADLINE_MS a feed is marked failed and its lane moves on; a late
    // answer still lands through the task's own handlers.
    const run = (k: FeedKey): Promise<unknown> => {
      if (started.has(k)) return Promise.resolve();
      started.add(k);
      const task = tasks[k]();
      // tabs22: a held feed's lane moves on when its read has answered, not when the answer is drawn (feed-hold.ts).
      const answered = hold.takeHeld();
      const watched = readWithin(task, `The ${k} feed`, FEED_DEADLINE_MS).catch((err: unknown) => {
        failed(k)(err);
        if (k === "record") setRecordFailed(failedWords(err, "The track record could not be read just now."));
        // "Reading the funds…" (Today's first card) waits on undefined: a feed past its deadline reads as not loaded.
        if (k === "portfolio") setPortfolio((cur) => (cur === undefined ? null : cur));
        note(`${k} did not answer`);
      });
      return answered ? Promise.race([answered, watched]) : watched;
    };
    startFeeds.current = (keys) => {
      // A tab opened while the other feeds are held: everything held lands now, and that tab's feeds are not held.
      if (keys.length) hold.release();
      keys.forEach((k) => void run(k));
    };
    retryFeed.current = (k) => {
      hold.release();
      void tasks[k]();
    };
    // tabs8 (2026-12-19): the open tab's own feeds start together with the price board instead of after it. None of
    // them reads the board, and the wait made a chain: Today's "Start here" (the funds feed) and "Since the close"
    // (SPY's chart) settled at 7-8 s in the live check of ff6f7bd2 while its other views took 2-4 s. Feeds for other
    // tabs still wait for the board and then go three at a time.
    const firstFeeds = Promise.all([...first].map(run));
    // Prices first among everything not on the open tab: every other screen opens faster once the board is in.
    try {
      // clientwatch: every other start-up feed waits behind this read, so a board that never answers held all of Today on
      // "Loading…"; past BOARD_DEADLINE_MS the board says so and the feeds start without it.
      const rows = await readWithin(fetchBoard(), "The price board", BOARD_DEADLINE_MS);
      takeBoard(rows);
      // The address's own market first (dataaudit W15): SPY is only for an address that names none.
      // tabs7: the update's market is built once, so React re-applying it (while the address's own update waits) gives
      // the same object, never a new one per render (selected-market.ts).
      setSelected(firstMarketUpdate(rows, window.location.search, window.location.pathname));
      note(`Prices ${rows.length}`);
    } catch (err) {
      setBoardError(err instanceof Error ? err.message : "Could not load markets");
      setBoardFailedAt(Date.now());
      note("Prices failed");
    } finally {
      setBusy(false);
    }
    await firstFeeds;
    await new Promise<void>((resolve) => {
      const idle = (window as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (idle) idle(() => resolve(), { timeout: 1500 });
      else window.setTimeout(resolve, 300);
    });
    let next = 0;
    const lane = async () => {
      while (next < later.length) await run(later[next++]);
    };
    hold.start();
    try {
      await Promise.all([lane(), lane(), lane()]);
    } finally {
      hold.release();
    }
  }

  // The address bar carries the open tab and market, so a page can be linked to and Back works.
  const linked = useRef(false);
  useEffect(() => {
    let firstRead = true;
    const read = () => {
      const params = new URLSearchParams(window.location.search);
      // Round 4: an old or guessed id (?tab=explosive, ?tab=chart) opens its page and the address is corrected; an
      // unknown one opens the search with "No page called X" and the nearest pages, never a silent jump to Today.
      // ?s=AAPL alone (or /s/AAPL) opens that market's page.
      const route = resolveTab(params.get("tab"));
      const id = params.get("s");
      // tabs11: a sub-tab that moved to another page (Track record's edge table, now under Proof › Tests) keeps its links.
      const moved = route.kind === "page" ? movedView(route.tab, params.get(VIEW_PARAM), decodeURIComponent(window.location.hash.slice(1))) : null;
      if (moved) {
        params.set("tab", moved.tab);
        params.set(VIEW_PARAM, moved.v);
        setTab(moved.tab);
        window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      } else if (route.kind === "page") {
        setTab(route.tab);
        if (route.aliased) {
          params.set("tab", route.tab);
          window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
        }
      } else if (route.kind === "none") {
        // ux2: an address naming no page opens this browser's start page, on the first read only (Back to "/" stays Today).
        let home: Tab | null = null;
        if (!id && firstRead) {
          try {
            home = homeTabOf(window.localStorage.getItem(HOME_KEY));
          } catch {
            home = null;
          }
        }
        setTab(id ? "markets" : home ?? "today");
      } else {
        setTab("today");
        setPaletteSeed({ query: route.asked, notice: { text: `No page called “${route.asked}”.${route.suggestions.length ? "" : " Search for it below."}`, suggestions: suggestionEntries(route.suggestions) } });
        setFinderOpen(true);
      }
      const hash = decodeURIComponent(window.location.hash.slice(1));
      // A section's own address (#sec-…) is handled by the page's section bar; any other names an item to open.
      if (hash && !hash.startsWith("sec-")) {
        stopJump.current?.();
        stopJump.current = jumpToId(hash);
      }
      const kind = params.get("k");
      if (id) {
        // The kind from ?k=, else from the symbol's shape; a new kind for the same id is taken too (debugall B2).
        const k = askedKind(id, kind);
        setSelected(addressMarketUpdate(params, id, k));
      }
    };
    read();
    firstRead = false;
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    if (!linked.current) {
      linked.current = true;
      return;
    }
    // Never rewrite the address without the market it asks for while that market is not the open one yet (W15).
    if (tab === "markets" && !selected && askedMarket(window.location.search, window.location.pathname)) return;
    const params = new URLSearchParams();
    if (tab !== "today") params.set("tab", tab);
    if (tab === "markets" && selected) {
      params.set("s", selected.id);
      params.set("k", selected.kind);
      if (selected.symbol !== selected.id) params.set("sym", selected.symbol);
      if (selected.name !== selected.id) params.set("n", selected.name);
    }
    // nav2: the open sub-tab (?v=) stays in the address while the page it belongs to stays open.
    const cur = new URLSearchParams(window.location.search);
    const curView = cur.get("v");
    if (curView && (cur.get("tab") ?? (cur.has("s") ? "markets" : "today")) === tab) params.set("v", curView);
    // The price chart's catalyst chips live in the address too (chart-catalysts.ts): another market keeps them.
    if (tab === "markets") {
      const had = new URLSearchParams(window.location.search);
      for (const name of [CATALYST_PARAM, CATALYST_ONLY_PARAM]) if (had.get(name)) params.set(name, had.get(name) as string);
    }
    const query = params.toString();
    const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
    // dataaudit7 A1: a new entry only for another page or market; the same one is left as it is, so Back keeps Forward.
    if (addressWrite(window.location.search, query ? `?${query}` : "") === "push") {
      window.history.pushState(null, "", next);
      // An old page asks whether a new build is out before it asks for this tab's code (src/lib/version-check.ts).
      window.dispatchEvent(new Event(TAB_SWITCH_EVENT));
    }
  }, [tab, selected]);

  useEffect(() => {
    setWatch(loadWatch());
    // A star on another part of the page (components/watch-star.tsx) writes the same list and says so.
    const rereadWatch = () => setWatch(loadWatch());
    window.addEventListener(WATCH_EVENT, rereadWatch);
    try {
      setHoldings(parseHoldings(window.localStorage.getItem("pulse-desk-holdings")));
    } catch { /* a private window has no storage; the list starts empty */ }
    return () => window.removeEventListener(WATCH_EVENT, rereadWatch);
  }, []);
  // What the visitor holds lives in this browser only.
  const saveHoldings = (change: (cur: Holding[]) => Holding[]) => {
    setHoldings((cur) => {
      const next = change(cur);
      try {
        window.localStorage.setItem("pulse-desk-holdings", JSON.stringify(next));
      } catch { /* the list still works until the page closes */ }
      return next;
    });
  };
  const [holdingNote, setHoldingNote] = useState<string | null>(null);
  const addHolding = (market: { id: string; symbol: string; name: string; kind: Quote["kind"] }, paid: number) => {
    // The cap is checked when adding, so nothing shown is dropped on reload; the date is the visitor's own (audit M10, L6).
    const { list, refused } = addHoldingTo(holdings, market, paid);
    setHoldingNote(refused);
    if (list !== holdings) saveHoldings(() => list);
  };
  const toggleWatch = (quote: Quote) => {
    setWatch((cur) => {
      const next = cur.some((item) => item.id === quote.id) ? cur.filter((item) => item.id !== quote.id) : [...cur, { id: quote.id, symbol: quote.symbol, name: quote.name, kind: quote.kind }];
      try {
        window.localStorage.setItem("pulse-desk-watch", JSON.stringify(next));
      } catch { /* a private window cannot store it; the list still works until the page closes */ }
      window.setTimeout(() => window.dispatchEvent(new Event(WATCH_EVENT)), 0);
      return next;
    });
  };
  const rememberMarket = (q: { id: string; symbol: string; name: string; kind: Quote["kind"] }) =>
    setRecentMarkets((list) => {
      const next = [{ id: q.id, symbol: q.symbol, name: q.name, kind: q.kind }, ...list.filter((m) => m.id !== q.id)].slice(0, 6);
      try {
        window.localStorage.setItem("pulse-desk-recent-markets", JSON.stringify(next));
      } catch {
        /* storage off: the list lasts this visit */
      }
      return next;
    });
  const openMarket = (quote: Quote) => {
    setSelected(board?.find((row) => row.id === quote.id) ?? quote);
    setWindowZone(null);
    setTab("markets");
    rememberMarket(quote);
  };
  // The Live page's rows open the Chart; stable so its memoised rows do not redraw on every board poll.
  const openFromLive = useRef((row: { id: string; symbol: string; name: string; kind: string }) => {
    const onBoard = findBoardRow(boardRef.current, row.id);
    setSelected(onBoard ?? { id: row.id, symbol: row.symbol, name: row.name, kind: liveKindToQuoteKind(row.kind), price: 0, change: 0 });
    setWindowZone(null);
    setTab("markets");
  }).current;
  /** Opens a board market by its id (the Futures and Currencies tables' rows). */
  const openBoardId = (id: string) => {
    const row = findBoardRow(board, id);
    if (row) openMarket(row);
  };
  const failedNote = (feeds: ReadonlyArray<readonly [FeedKey, string]>) => <FeedFailedNote failures={feedFailed} feeds={feeds} onRetry={(key) => retryFeed.current(key as FeedKey)} />;
  // tabs33: the price board asked again on its own (Try again), without the whole page's refresh of every feed.
  const retryBoard = () => {
    setBoardError(null);
    setBoardFailedAt(null);
    void readWithin(fetchBoard(), "The price board", BOARD_DEADLINE_MS)
      .then((rows) => takeBoard(rows))
      .catch((err) => {
        setBoardError(err instanceof Error ? err.message : "Could not load markets");
        setBoardFailedAt(Date.now());
      });
  };
  /** The failed price board's line with Try again (Today's tiles, the price lists, the market list); nothing otherwise. */
  const boardNote = boardError && boardFailedAt != null && !board ? <FeedFailedNote failures={{ board: { at: boardFailedAt, why: boardError } }} feeds={[["board", "price board"]]} onRetry={retryBoard} /> : null;
  const openWindow = (symbol: string, name: string | null, kind: string, zone: WindowZone | null) => {
    const k = (kind === "futures" || kind === "crypto" || kind === "fx" ? kind : "equity") as Quote["kind"];
    openMarket({ id: symbol, symbol: k === "crypto" ? symbol.replace(/-USD$/, "") : symbol, name: name ?? symbol, kind: k, price: 0, change: 0 });
    setWindowZone(zone ? { id: symbol, zone } : null);
  };
  const openBreakout = (m: { id: string; name: string; kind: "equity" | "crypto" | "futures" }) =>
    openMarket({ id: m.id, symbol: m.kind === "crypto" ? m.id.replace(/-USD$/, "") : m.id, name: m.name, kind: m.kind, price: 0, change: 0 });
  // Sentiment boards (sentiment3): a row opens the asset's own page, the board's quote when the desk has one.
  const openSentiment = (symbol: string, kind: string, name: string) => {
    const row = findBoardRow(board, symbol);
    if (row) return openMarket(row);
    const k = (kind === "futures" || kind === "crypto" || kind === "fx" ? kind : "equity") as Quote["kind"];
    openMarket({ id: symbol, symbol: k === "crypto" ? symbol.replace(/-USD$/, "") : symbol, name, kind: k, price: 0, change: 0 });
  };

  // Open pages no longer nudge the collector (2026-12-05): each nudge woke the database, and open tabs kept it awake
  // until the free compute quota ran out. The timed pinger and the scheduled jobs keep the collector on time.

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The events pages are read once, on load or the refresh button. When the tab comes back into view and a page's
  // read is older than the server keeps it, that page is read again; a failed read keeps what is on screen (audit H4).
  const reads = useRef({ weather, economy, politics, props, nfl, events });
  reads.current = { weather, economy, politics, props, nfl, events };
  useEffect(() => {
    const older = (at: string | null | undefined, ms: number) => {
      const t = at ? Date.parse(at) : NaN;
      return Number.isFinite(t) && Date.now() - t > ms;
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      const r = reads.current;
      if (older(r.weather?.[0]?.readAt, 10 * 60_000)) fetchWeather().then((cities) => cities.length && setWeather(cities)).catch(() => {});
      if (older(r.economy?.[0]?.readAt, 15 * 60_000)) fetchEconomy().then((rows) => rows.length && setEconomy(rows)).catch(() => {});
      if (older(r.politics?.readAt, 10 * 60_000)) fetchPolitics().then((data) => (data.kalshi.length || data.poly.length) && setPolitics(data)).catch(() => {});
      if (older(r.props?.readAt, 10 * 60_000)) fetchProps().then((board) => board.games.length && setProps(board)).catch(() => {});
      if (older(r.nfl?.readAt, 5 * 60_000)) fetchNfl().then((slate) => setNfl(slate)).catch(() => {});
      if (older(r.events?.[0]?.readAt, 5 * 60_000)) fetchEvents().then((headlines) => headlines.length && setEvents(headlines)).catch(() => {});
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // fresh1 (2026-12-14): while one of the stored-answer pages is open and shown, it is re-read just after each collector
  // run (the shared poller's window-aligned read, visible-poll.ts), so its figures and "as of" line keep up without the
  // page waking the database between the collector's windows. Paused while the browser tab is hidden.
  useEffect(() => {
    const poller = sharedPoller();
    if (!poller) return;
    const r = reads.current;
    const seed = (at: string | null | undefined) => {
      const t = at ? Date.parse(at) : NaN;
      return Number.isFinite(t) ? t : null;
    };
    const plan: Partial<Record<Tab, { at: string | null | undefined; read: () => Promise<unknown> }>> = {
      weather: { at: r.weather?.[0]?.readAt, read: () => fetchWeather().then((cities) => (cities.length && setWeather(cities), cities)) },
      econ: { at: r.economy?.[0]?.readAt, read: () => fetchEconomy().then((rows) => (rows.length && setEconomy(rows), rows)) },
      politics: { at: r.politics?.readAt, read: () => fetchPolitics().then((data) => ((data.kalshi.length || data.poly.length) && setPolitics(data), data)) },
      props: { at: r.props?.readAt, read: () => fetchProps().then((board) => (board.games.length && setProps(board), board)) },
      nfl: { at: r.nfl?.readAt, read: () => fetchNfl().then((slate) => (setNfl(slate), slate)) },
      events: { at: r.events?.[0]?.readAt, read: () => fetchEvents().then((headlines) => (headlines.length && setEvents(headlines), headlines)) },
    };
    const job = plan[tab];
    if (!job) return;
    return poller.subscribe(`desk:${tab}`, () => job.read().catch(() => null), STORED_PAGE_EVERY_MS, () => undefined, { aligned: true, seededAt: seed(job.at) ?? Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // The Screener re-reads its lists when its tab opens and every ten minutes while it stays open, so a scan stored
  // after the page loaded shows up (audit H5).
  useEffect(() => {
    if (tab !== "screener") return;
    const read = () => {
      if (document.hidden) return;
      fetchScreener().then((found) => (found.board || !screenerRef.current?.board) && setScreener(found)).catch(() => {});
    };
    read();
    const id = window.setInterval(read, 10 * 60_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const polling = useRef(false);
  const tabRef = useRef<Tab>(tab);
  tabRef.current = tab;
  useEffect(() => {
    const id = window.setInterval(() => {
      // A hidden browser tab, or a page that shows no prices, does not need the board every 15 seconds (audit M4).
      if (polling.current || document.hidden || !PRICE_TABS.has(tabRef.current)) return;
      polling.current = true;
      void fetchBoard()
        .then((rows) => {
          if (rows.length) takeBoard(rows, true);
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

  // Board prices ride the tab's shared stream (stream-client.ts), shared with every LiveQuote on the page. Every row
  // on the board is asked for from the moment it loads, so a row scrolled into view is already streaming. A stream that drops is retried
  // with a growing wait; meanwhile the 15-second poll above keeps the board priced.
  const paintTicks = useRef<() => void>(() => {});
  paintTicks.current = () => {
    setBoard((cur) => (cur ? cur.map((row) => {
      const tick = liveTicks.current.get(row.id);
      return withTick(row, tick, priorClose.current.get(row.id));
    }) : cur));
    setLiveIds(freshIds());
  };
  useEffect(() => {
    const client = sharedStreamClient();
    if (!client) return;
    const state = () => {
      const map = (f: string): "connecting" | "live" | "down" => (f === "up" ? "live" : f === "down" || f === "gave up" ? "down" : "connecting");
      setSocket(map(client.feedState("coinbase")));
      setTape(map(client.feedState("yahoo")));
      setKrakenSocket(map(client.feedState("kraken")));
    };
    state();
    return client.onStats(state);
  }, []);
  const watchList = boardWatchList(board ?? []);
  // More rows than the stream carries (about 1,500 stream symbols against 1,400 places): the active tab's kind gets the
  // room first, its rows on screen ahead of the rest, then the other kinds (use-visible-ids.ts boardStreamPriority). The
  // order is re-planned at most every 2 seconds and only the difference is re-subscribed (stream-client.ts setPriority).
  const { visible: visibleRows, track: trackRow } = useVisibleIds();
  const boardForPriority = useRef<Quote[] | null>(null);
  boardForPriority.current = board;
  const pushPriority = useRef<((ids: string[]) => void) | null>(null);
  const [streaming, setStreaming] = useState<{ yahoo: ReadonlySet<string>; coinbase: ReadonlySet<string> }>(() => ({ yahoo: new Set(), coinbase: new Set() }));
  useEffect(() => {
    const client = sharedStreamClient();
    if (!client) return;
    const timers = { now: () => Date.now(), set: (fn: () => void, ms: number) => window.setTimeout(fn, ms), clear: (h: unknown) => window.clearTimeout(h as number) };
    const plan = throttleLatest<string[]>((ids) => client.setPriority("yahoo", ids), 2000, timers);
    pushPriority.current = plan.push;
    // Which rows ride a socket, for the tables' "N stream, M on the poll" line; repainted at most once a second.
    const seen = throttleLatest<null>(() => setStreaming({ yahoo: client.streamingSet("yahoo"), coinbase: client.streamingSet("coinbase") }), 1000, timers);
    seen.push(null);
    const stop = client.onStats(() => seen.push(null));
    return () => {
      plan.cancel();
      seen.cancel();
      stop();
      pushPriority.current = null;
    };
  }, []);
  const coinKey = watchList.coins.join(",");
  useEffect(() => {
    const client = sharedStreamClient();
    if (!client || !coinKey) return;
    let flush = 0;
    const later = () => {
      if (!flush) flush = window.setTimeout(() => {
        flush = 0;
        paintTicks.current();
      }, 1000);
    };
    const stops = coinKey.split(",").map((id) => client.watch("coinbase", id, (q) => {
      liveTicks.current.set(id, { price: q.price, asOf: q.asOf });
      later();
    }));
    return () => {
      window.clearTimeout(flush);
      for (const stop of stops) stop();
    };
  }, [coinKey]);

  // Stocks, funds, futures and currencies: every row on the board.
  const feedKey = watchList.feeds.map(([feed, id]) => `${feed}>${id}`).join(",");
  useEffect(() => {
    pushPriority.current?.(boardStreamPriority(boardForPriority.current ?? [], kindOfTab(tab), visibleRows, new Set(selected ? [selected.id] : [])));
  }, [feedKey, tab, visibleRows, selected?.id]);
  useEffect(() => {
    const client = sharedStreamClient();
    if (!feedKey || !client) return;
    const byFeed = new Map(feedKey.split(",").map((pair) => pair.split(">") as [string, string]));
    let flush = 0;
    const stops = [...byFeed].map(([feed, id]) => client.watch("yahoo", feed, (q) => {
      liveTicks.current.set(id, { price: q.price, asOf: q.asOf });
      // After the close (session 2) and overnight (3) Yahoo measures its change from the session's own close, so the
      // board's "vs prior close" column read the after-hours move for streamed rows and the day's move for the rest
      // (2026-12-07: AAPL showed −0.08% on Stocks and +1.04% on Live). Out of hours a streamed row keeps the poll's prior
      // close, so every row in the column is measured from the same close.
      const outOfHours = q.session === 2 || q.session === 3;
      // A future's stream measures its change from the same session's last trade once the session has settled (CT=F
      // read -0.17% on a +1.03% day): a future always keeps the poll's prior, which is the settlement before its session
      // (dataaudit3 item 1, futures-prior.ts).
      const future = feed.endsWith("=F");
      const polled = pollPrior.current.get(id);
      if ((outOfHours || future) && polled) priorClose.current.set(id, polled);
      else if (!future && !outOfHours && q.change != null && q.change > -0.999) {
        const prev = q.price / (1 + q.change);
        if (Number.isFinite(prev) && prev > 0) priorClose.current.set(id, prev);
      }
      if (!flush) flush = window.setTimeout(() => {
        flush = 0;
        paintTicks.current();
      }, 1000);
    }));
    return () => {
      window.clearTimeout(flush);
      for (const stop of stops) stop();
    };
  }, [feedKey]);

  // Reopening a market read in the last ten minutes shows the series already held instead of clearing it and reading
  // it again (audit upgrade); an older one is shown at once and refreshed behind it.
  const seriesCache = useRef(new Map<string, { at: number; series: Series; news: CompanyNews | null }>());
  useEffect(() => {
    if (series && selected && series.id === selected.id) {
      const prev = seriesCache.current.get(series.id);
      seriesCache.current.set(series.id, { at: prev?.series === series ? prev.at : Date.now(), series, news });
    }
  }, [series, news, selected]);
  const selectedKey = marketKey(selected);
  useEffect(() => {
    if (!selected) return;
    let cancel = false;
    const held = seriesCache.current.get(selected.id);
    setSeriesError(null);
    if (held) {
      setSeries(held.series);
      setNews(held.news);
      setLoadingSeries(false);
      if (Date.now() - held.at < 10 * 60_000) return;
    } else {
      setLoadingSeries(true);
      setSeries(null);
      setNews(null);
    }
    // dataaudit5 D3: a time budget. A read with no answer after half its budget is asked again beside the first; past
    // the budget the page says the history did not arrive and offers to ask again, never "Loading" for ever.
    // dataaudit8 H0: the first read ends by 11 s from navigation (the live check judges at 15 s and the redraw of this
    // page can take a second on a busy machine); the same market asked again keeps its deadline; an answer that lands
    // after the note replaces it with the chart.
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    const total = historyDeadline(seriesDeadlines.current, selected.id, now);
    void withTimeBudget(() => fetchSeries({
      data: { id: selected.id, kind: selected.kind, symbol: selected.symbol, name: selected.name },
    }), {
      askAgainMs: Math.min(5_500, Math.round(total / 2)),
      totalMs: total,
      onLate: (s) => {
        if (cancel) return;
        setSeriesError(null);
        setSeries(s);
      },
    })
      .then((s) => {
        if (!cancel) setSeries(s);
      })
      .catch((err: unknown) => {
        // A failed refresh keeps the series already on screen.
        if (!cancel && !held) {
          setSeries(null);
          setSeriesError(err instanceof BudgetExceeded ? `The price history ${err.message}.` : err instanceof Error ? err.message : "History unavailable");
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
          if (!cancel && !held) setNews(null);
        });
    }
    return () => {
      cancel = true;
    };
    // tabs7: keyed on the market (id and kind), not the object: a new object for the same market never cancels the read
    // in flight and starts it again (the currency page asked 16 times in 16 s on a slow machine and kept none).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, seriesTry]);

  const signal: Signal | null = useMemo(
    () => {
      if (!series || (selected && series.id !== selected.id)) return null;
      // A coin is read against Bitcoin and a stock against the S&P, the same as the scan.
      // Futures and currencies have no benchmark here, so none is claimed.
      if (series.kind === "crypto") return analyze(series.bars, series.id === "BTC-USD" ? undefined : btcBars ?? undefined, "Bitcoin");
      if (series.kind === "equity") return analyze(series.bars, series.id === "SPY" ? undefined : spyBars ?? undefined);
      return analyze(series.bars);
    },
    [series, selected, spyBars, btcBars],
  );

  // The live price for the open chart: the tape when it is streaming, else the last print.
  // The loaded chart, only while it is the open market's: another market's series is never read for this page (W15).
  const seriesHere = series && selected && series.id === selected.id ? series : null;
  // The newer of the list's print and the chart's own (dataaudit M25): a thin stock's row can hold a morning print.
  const headPrint = selected ? newerPrint(board?.find((row) => row.id === selected.id) ?? null, seriesHere) : null;
  const livePrice = headPrint?.price ?? null;
  // The header follows the board as it streams; before anything is known it shows "–", never 0.00 (audit M1, M2).
  const headPrice = livePrice != null && livePrice > 0 ? livePrice : selected && selected.price > 0 ? selected.price : null;
  // The open chart's daily closes, for a stock's or fund's factor tilt on its backdrop (undefined while the chart loads).
  const chartCloses = useMemo<Array<[string, number]> | null | undefined>(() => {
    if (!selected || selected.kind !== "equity") return null;
    if (series && series.id === selected.id) return series.bars.filter((b) => Number.isFinite(b.c) && b.c > 0).slice(-600).map((b) => [new Date(b.t).toISOString().slice(0, 10), b.c] as [string, number]);
    // No chart for this one (its history failed): the backdrop goes ahead with the stored tilt.
    return seriesError && !loadingSeries ? null : undefined;
  }, [selected, series, loadingSeries, seriesError]);
  // The chart's daily volumes and split days, for FINRA's week-matched dark-pool share (finra-ats.ts).
  const chartVolumes = useMemo(() => (selected && selected.kind === "equity" && series && series.id === selected.id ? series.bars.filter((b) => typeof b.v === "number" && Number.isFinite(b.v)).slice(-80).map((b) => [new Date(b.t).toISOString().slice(0, 10), b.v as number] as const) : null), [selected, series]);
  const chartSplitDays = useMemo(() => (series?.events?.splits ?? []).map((sp) => new Date(sp.t).toISOString().slice(0, 10)), [series]);
  // tabs43 (e2e1's finding): a market opened from a row that had a price but no day's change carried change 0 and the
  // header read "0.00%" until the live print arrived; such rows now pass Number.NaN (not read), which reads as a dash.
  const headChange = selected ? (headPrint?.change ?? (selected.price > 0 && Number.isFinite(selected.change) ? selected.change : null)) : null;
  const status = useMemo(() => {
    if (!series || !selected || series.id !== selected.id) return null;
    const bars = series.bars.filter((bar) => Number.isFinite(bar.c) && bar.c > 0);
    const months = monthEnds(bars.map((bar) => ({ d: new Date(bar.t).toISOString().slice(0, 10), c: bar.c })));
    // The running month is unfinished, so the line is read from the months before it.
    const thisMonth = new Date().toISOString().slice(0, 7);
    const finished = months.filter((month) => month.m < thisMonth).map((month) => month.c);
    const list = plays?.plays?.lists.momentum ?? [];
    const pick = series.kind === "equity" ? list.find((row) => row.symbol === series.id) : undefined;
    return marketStatus({
      kind: series.kind,
      symbol: series.symbol,
      monthCloses: finished,
      price: livePrice != null && livePrice > 0 ? livePrice : (bars.at(-1)?.c ?? null),
      trend: trendResults.rows.find((row) => row.kind === series.kind && row.rule === "avg10"),
      listed: pick && pick.rank != null && plays?.plays ? { rank: pick.rank, of: plays.plays.stocks, months: pick.months ?? 1 } : null,
      left: series.kind === "equity" && (plays?.plays?.left ?? []).some((row) => row.symbol === series.id),
      listKnown: list.length > 0,
      window: plays?.plays ? buyWindow(plays.plays.asOf, new Date()) : null,
      listConfirmed: outsideCheck().confirmed,
      fund: PORTFOLIO_ASSETS.some(([symbol]) => symbol === series.id),
      fundRecord: (() => {
        const rule = fundTrendResults.rows.find((row) => row.id === "ma10");
        const always = fundTrendResults.rows.find((row) => row.id === "always");
        return rule && always ? { rule: rule.all.worstFall, always: always.all.worstFall, from: fundTrendResults.from } : null;
      })(),
      // The unregistered entry-level check is not read on a market page (2026-12-02-levels-fill-odds retired it).
      entry: null,
    });
  }, [series, selected, plays, livePrice]);

  // The market against its benchmark (the S&P 500 fund for stocks, Bitcoin for coins), drawn on the chart when asked.
  const benchBars = seriesHere?.kind === "crypto" ? (seriesHere.id === "BTC-USD" ? null : btcBars) : seriesHere?.kind === "equity" ? (seriesHere.id === "SPY" ? null : spyBars) : null;
  const benchName = seriesHere?.kind === "crypto" ? "Bitcoin" : "the S&P 500 (SPY)";
  // sig10: finished sessions only (desk-figures finishedRangeStats): the running bar is not a close.
  const stats = useMemo(() => (series && selected && series.id === selected.id ? finishedRangeStats(series.bars, series.kind, livePrice, Date.now(), yearBarsOf(series.kind)) : null), [series, selected, livePrice]);
  const statYear = yearBarsOf(seriesHere?.kind);
  const statUnit = seriesHere?.kind === "crypto" ? "day" : "session";
  const relWindow = useMemo(() => (seriesHere && benchBars ? relativeChange(seriesHere.bars, benchBars, spanBarsOf(span, seriesHere.bars, seriesHere.kind)) : null), [seriesHere, benchBars, span]);
  // The ticker header (ticker-header.tsx): one store-only profile read per stock, and the compare-with market's bars.
  const tickerProfile = useTickerProfile(selected?.symbol, selected?.kind);
  const [compare, setCompare] = useState<{ id: string; kind: Quote["kind"] } | null>(null);
  useEffect(() => setCompare(null), [selected?.id]);
  const compareSeries = useCompareBars(compare);
  const chartFlags = useMemo(() => [...newsFlags, ...profileFlags(tickerProfile)], [newsFlags, tickerProfile]);
  /** The open market is a listed fund (Yahoo's chart answer says ETF): the company-only cards are skipped for it. */
  const fundHere = selected?.kind === "equity" && (seriesHere?.meta?.type ?? "").toUpperCase() === "ETF";
  // uiux7: a market opened from a link carries its symbol as its name ("CL=F"); the board knows the real one.
  const nameHere = selected ? (selected.name && selected.name !== selected.symbol ? selected.name : (board?.find((q) => q.id === selected.id)?.name ?? selected.name)) : "";

  const needle = quoteQuery.trim().toLowerCase();
  const shownQuotes = (board ?? []).filter((quote) => !needle || quote.symbol.toLowerCase().includes(needle) || quote.name.toLowerCase().includes(needle));
  // The rows a price page shows, for the signals strip (it cuts each signal's list to them).
  // tabs12: Crypto's first line, which coins read BUY today (the same cells as the Signal column: symbol or id).
  const coinItems = useMemo(() => (tab === "crypto" ? (board ?? []).filter((quote) => quote.kind === "crypto").map((quote) => ({ show: quote.symbol, keys: [quote.id, quote.symbol] })) : []), [board, tab]);
  const stripSymbols = useMemo(() => (board ?? []).filter((quote) => quote.kind === tab && (!needle || quote.symbol.toLowerCase().includes(needle) || quote.name.toLowerCase().includes(needle))).map((quote) => quote.symbol), [board, needle, tab]);
  // uiux9 item 4 (focus G3, framing before the answer): on the market page (once a market is open), the Screener and the
  // Bets pages, the How-to-read row and the Signals strip sit under the page's own header instead of above it.
  const frameUnder = frameUnderHeader(tab, !!selected);
  const frameNode = frameUnder ? (
    <>
      <HowToRead tab={tab} />
      {isStripTab(tab) ? (
        <Suspense fallback={<section aria-label="Signals firing" className="card mb-4"><Fold hintLine summary="Signals firing on this page (–)" hint="reading…"><span /></Fold></section>}>
          <SignalsStrip tab={tab} symbols={tab === "markets" && selected ? [selected.symbol] : null} />
        </Suspense>
      ) : null}
    </>
  ) : null;
  // uiux7 B: the side list opens on the watched names, then US stocks, then the world (side-list-order.ts).
  const quoteGroupsAll: Array<[string, Quote[]]> = sideListGroups(shownQuotes, watch.map((w) => w.id));
  // tabs9: each group shows its first rows (and the open market); a typed filter or "Show all" shows every row.
  const [sideOpen, setSideOpen] = useState<ReadonlySet<string>>(() => new Set());
  const quoteGroups = capSideGroups(quoteGroupsAll, SIDE_GROUP_STEP, { keepId: selected?.id ?? null, open: sideOpen, all: !!needle });

  /** Opening a section from the navigation starts it at the top and closes the phone's page list. */
  const go = (next: Tab) => {
    setMoreOpen(false);
    if (next !== tab) {
      setTab(next);
      window.scrollTo({ top: 0 });
    }
  };
  /** Open a page and, for a section the finder found, scroll to that heading once the page has drawn it. */
  const stopJump = useRef<(() => void) | null>(null);
  /** Open what the palette (or a link anywhere on the site) points at: a page, a market, and a place inside it. */
  const pickEntry = (e: Pick<PaletteEntry, "tab" | "section" | "anchor" | "market" | "view" | "betQuery">) => {
    setPaletteSeed(null);
    // ux1: a bet hit opens the bet list with its words in the search box.
    if (e.betQuery) requestBetSearch(e.betQuery);
    // nav2: a search hit or link that names a sub-tab opens it (kept until the page is up when it is another tab's).
    if (e.view) requestView(e.tab, e.view);
    if (e.market) openMarket({ ...e.market, price: 0, change: 0 });
    else go(e.tab);
    stopJump.current?.();
    stopJump.current = e.anchor ? jumpToId(e.anchor) : e.section ? jumpToHeading(e.section) : null;
  };
  const pickRef = useRef(pickEntry);
  pickRef.current = pickEntry;
  // A link anywhere on the site (go-event.ts SiteLink) opens its page and place through the same path.
  useEffect(() => {
    const onGo = (event: Event) => {
      const d = (event as CustomEvent<GoDetail>).detail;
      if (d && typeof d.tab === "string") pickRef.current({ tab: d.tab, anchor: d.anchor, section: d.section, market: d.market, view: d.view });
    };
    window.addEventListener(GO_EVENT, onGo);
    return () => window.removeEventListener(GO_EVENT, onGo);
  }, []);
  useEffect(() => {
    if (!moreOpen) return;
    const shut = (event: KeyboardEvent) => event.key === "Escape" && setMoreOpen(false);
    window.addEventListener("keydown", shut);
    return () => window.removeEventListener("keydown", shut);
  }, [moreOpen]);
  // tabs1: a part of a merged tab sits where its family's entry sits (Model lists' $1K challenge: Find stocks, not Yours).
  const here = NAV.find((group) => group.items.some((item) => item.id === menuIdOf(tab)));
  // The same group as the menu draws it (tabs1: one entry per merged tab).
  const hereMenu = here ? MENU.find((group) => group.label === here.label) : undefined;
  // Each page names itself in the browser tab and history: uiux8's <DocTitle> below, inside the sub-tab provider.
  // A page fades in when it opens (styles.css .page-in; none for readers who ask for less motion).
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    el.classList.remove("page-in");
    void el.offsetWidth;
    el.classList.add("page-in");
  }, [tab]);
  // Every page as the finder sees it: name, line and group (the Chart page carries the open market's symbol).
  // tabs1: a part of a merged tab is listed on its own (pins, recents) as "Bets › Polymarket".
  const finderItems: FinderItem[] = NAV.flatMap((group) => group.items.map((item) => ({ id: item.id, label: item.id === "markets" && selected ? `${selected.symbol} page` : familyOf(item.id) ? pageTitle(item.id) : item.label, hint: item.hint, group: group.label || "Start" })));
  // The menu's own entries: one per family (under the family's name), so the side column and the phone's sheet are shorter.
  const menuById = new Map(MENU.flatMap((group) => group.items.map((item) => [item.id, { id: item.id, label: item.id === "markets" && selected ? `${selected.symbol} page` : item.label, hint: item.hint, group: group.label || "Start" } as FinderItem] as const)));
  const finderById = new Map(finderItems.map((item) => [item.id, item]));
  const pinnedItems = pins.map((id) => finderById.get(id)).filter((item): item is FinderItem => !!item);
  // Recent leaves out what is already on screen: the open page, pins, and every page of a group shown open (round 4).
  const hereLabel = here ? here.label || "Start" : undefined;
  const visibleIds = MENU.filter((group) => !group.label || groupOpen(group.label, hereLabel, openGroups, false)).flatMap((group) => group.items.map((item) => item.id));
  const recentItems = recentToShow(recent, { current: tab, pinned: pins, visible: visibleIds, max: 4 }).map((id) => finderById.get(id)).filter((item): item is FinderItem => !!item);
  const recentPhone = recent.filter((id) => id !== tab && !pins.includes(id)).slice(0, 4).map((id) => finderById.get(id)).filter((item): item is FinderItem => !!item);
  const paletteRef = useRef<{ selected: string | null; pages: PaletteEntry[] }>({ selected: null, pages: [] });
  const marketLabel = selected ? `${selected.symbol} page` : null;
  if (paletteRef.current.selected !== marketLabel || !paletteRef.current.pages.length) paletteRef.current = { selected: marketLabel, pages: pageEntries((id, plain) => (id === "markets" && marketLabel ? `${plain}: ${marketLabel}` : plain)) };
  const paletteRecent = useMemo(() => [...recentMarkets.slice(0, 3).map((m) => `market:${m.id}`), ...recent.map((id) => `page:${id}`)], [recentMarkets, recent]);
  const paletteRecentEntries = useMemo(() => recentMarkets.map((m) => marketEntry(m)), [recentMarkets]);
  const boardQuotes = board as BoardQuote[] | null;
  const openPalette = () => {
    setPaletteSeed(null);
    setFinderOpen(true);
  };
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  // nav2c: "new today" marks, drawn only from what the browser already holds (the watchlist's stored alerts the
  // poller reads, and the changelog's own dates), and only when that fact is dated today in New York.
  const [alertsToday, setAlertsToday] = useState<AlertsToday | null>(null);
  const [nyToday, setNyToday] = useState("");
  useEffect(() => {
    const tick = () => setNyToday(nyDay(Date.now()));
    tick();
    const timer = window.setInterval(tick, 10 * 60_000);
    const onAlerts = (event: Event) => setAlertsToday((event as CustomEvent<AlertsToday>).detail ?? null);
    window.addEventListener(BADGE_EVENT, onAlerts);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(BADGE_EVENT, onAlerts);
    };
  }, []);
  // tabs32: the changelog (about 900 KB of text) was in every page's first load only for this count; it is read after.
  const [releaseDates, setReleaseDates] = useState<ReadonlyArray<{ date: string }>>([]);
  useEffect(() => {
    let alive = true;
    void import("@/lib/changelog").then((m) => alive && setReleaseDates(m.CHANGELOG.map((r) => ({ date: r.date })))).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const badges = useMemo(() => navBadges({ today: nyToday, alerts: alertsToday, releases: releaseDates }), [nyToday, alertsToday, releaseDates]);
  /** One page in the side column: the page button, and a pin that shows on hover (always, once pinned). */
  /** `asMenu`: the entry stands for its whole family (tabs1): it opens the part used last and is current on any part. */
  const navEntry = (item: FinderItem, withHint: boolean, asMenu = false) => {
    const pinned = pins.includes(item.id);
    const fam = asMenu ? familyOf(item.id) : null;
    const family = fam && fam.host === item.id ? fam : null;
    const familyCount = family ? family.parts.reduce((sum, p) => sum + (badges[p.tab]?.count ?? 0), 0) : 0;
    const badge = family ? (familyCount ? { count: familyCount, why: `${familyCount} new today in ${family.label}` } : undefined) : badges[item.id as Tab];
    const current = family ? menuIdOf(tab) === item.id : tab === item.id;
    return (
      <div key={item.id} className="group/nav relative">
        {/* Round 3: the nav is label only; the page's line is its tooltip (and the finder's text), so the column is not a wall of words. */}
        <button
          type="button"
          onClick={() => go(family ? familyTarget(item.id as Tab, recent) : (item.id as Tab))}
          aria-current={current ? "page" : undefined}
          title={item.hint}
          className="nav-item pr-8"
        >
          <span className="min-w-0 truncate">{item.label}</span>
          {badge && <span className="nav-badge" title={badge.why}><span aria-hidden="true">{badge.count}</span><span className="sr-only">, {badge.why}</span></span>}
          {withHint && <span className="sr-only">: {item.hint}</span>}
        </button>
        <button
          type="button"
          onClick={() => togglePinned(item.id)}
          aria-pressed={pinned}
          aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label} to the top`}
          title={pinned ? "Unpin" : "Pin to the top"}
          className={`absolute right-0.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded hover:bg-surface-3 focus-visible:opacity-100 ${pinned ? "text-primary opacity-100" : "text-muted opacity-0 group-hover/nav:opacity-100"}`}
        >
          <Pin size={12} aria-hidden="true" className={pinned ? "fill-current" : ""} />
        </button>
      </div>
    );
  };
  // The open page's entry stays in view: in the side column on a computer, and in the section strip on a phone.
  useEffect(() => {
    for (const sel of ['nav[aria-label="Sections"] [aria-current="page"]', 'header nav [aria-current="page"]']) {
      const el = document.querySelector(sel);
      if (el && el.getBoundingClientRect().width > 0) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [tab]);
  // Whether US stocks trade now, by the exchange calendar: before the first tick arrives the header says it is waiting,
  // never "closed" during the session (it said "Closed" for the first seconds after every load at 9:54 AM on 12-07).
  const stocksOpen = isMarketOpen(Date.now());
  const tapeLine = liveIds.length ? `${liveIds.length} markets streaming` : tape === "live" ? (stocksOpen ? "Connected · waiting for the first trade" : "Connected · markets closed") : "No live tape";
  // The header's stream line counts the board's own sockets and the shared stream (stream-client.ts) once each.
  const boardLive = (() => {
    const live = new Set(liveIds);
    const stocks: string[] = [];
    const coins: string[] = [];
    for (const row of board ?? []) {
      if (!live.has(row.id)) continue;
      if (row.kind === "crypto") coins.push(row.id);
      else stocks.push(row.feed ?? row.id);
    }
    let newest: number | null = null;
    for (const id of liveIds) {
      const t = liveTicks.current.get(id)?.asOf;
      if (t != null && (newest == null || t > newest)) newest = t;
    }
    return { stocks, coins, newestTickAt: newest };
  })();
  const failed = health.filter((line) => line.endsWith("failed"));
  const feeds = (
    <>
      <button type="button" onClick={() => setShowFeeds((open) => !open)} aria-expanded={showFeeds} className="flex min-h-9 w-full items-center justify-between text-xs text-muted hover:text-fg">
        <span>{failed.length ? <span className="text-down">{failed.length} feeds failed</span> : health.length >= feedTotal ? `${health.length} feeds loaded` : `Loading feeds… ${health.length} of ${feedTotal}`}</span>
        <span className="font-mono">{showFeeds ? "hide" : "show"}</span>
      </button>
      {showFeeds && (
        <ul className="mt-2 space-y-1">
          {health.map((line) => (
            <li key={line} className={`font-mono text-xs ${line.endsWith("failed") ? "text-down" : "text-muted"}`}>{line}</li>
          ))}
        </ul>
      )}
    </>
  );

  // UI round 5 (2026-12-08): every card a tab draws on the dashboard grid, by "tab:id". The same entry draws the card
  // on its own tab and on My desk when pinned, so a pinned card is the same card with the same sources and times.
  const deskCards: Record<string, DeskCardDef> = Object.fromEntries(
    ([
      // reach (nextlevel bet 3): My day is Today's first section; the "What holds up" strip is its own card (proof builder).
      { tab: "today", id: "myday", title: "My day", node: <MyDay onGo={(t) => go(t as Tab)} onOpenSymbol={(symbol) => openMarket({ id: symbol, symbol, name: symbol, kind: "equity", price: 0, change: 0 })} /> },
      { tab: "today", id: "action", title: "What the tested rule says now", node: <ActionBoard portfolio={portfolio} onGo={go} /> },
      // uiux9 (owner yes 2026-12-25): Today's lead card shows Best plays only; the open windows follow it.
      { tab: "today", id: "bestplays", title: "Best plays", node: <TodayBestPlays onGo={() => go("windows")} /> },
      { tab: "today", id: "windows", title: "Open buying windows", node: <BuyingWindowsToday onGo={() => go("windows")} onOpen={openWindow} /> },
      { tab: "today", id: "buybet", title: "What to buy and bet on", node: <Suspense fallback={<PartLoading name="What to buy and bet on" rows={4} />}><TopPicksToday onGo={() => go("buy")} /></Suspense> },
      { tab: "today", id: "changed", title: "What changed", node: <WhatChangedToday /> },
      { tab: "today", id: "digest", title: "Since the last close", node: <><HistoryTodayLines spyBars={spyBars} /><TodayDigest onGo={(t) => go(t as Tab)} onOpenSymbol={(symbol) => openMarket({ id: symbol, symbol, name: symbol, kind: "equity", price: 0, change: 0 })} /></> },
      { tab: "today", id: "readings", title: "Where things stand", node: <TodayReadings portfolio={portfolio} holdings={holdings} watch={watch} board={board} plays={plays} onGo={go} onOpen={openMarket} /> },
      { tab: "equity", id: "sentiment", title: "What people are saying", cap: true, node: <Suspense fallback={<PartLoading name="What people are saying" rows={8} />}><SentimentBoard list="stocks" onOpen={openSentiment} /></Suspense> },
      { tab: "crypto", id: "sentiment", title: "What people are saying", cap: true, node: <Suspense fallback={<PartLoading name="What people are saying" rows={8} />}><SentimentBoard list="crypto" onOpen={openSentiment} /></Suspense> },
      { tab: "equity", id: "signals", title: "News signals: mood, buzz and tests", node: <Suspense fallback={<PartLoading name="News signals" rows={6} />}><NewsSignals cls="e" /></Suspense> },
      { tab: "crypto", id: "signals", title: "News signals: mood, buzz and tests", node: <Suspense fallback={<PartLoading name="News signals" rows={6} />}><NewsSignals cls="c" /></Suspense> },
      { tab: "futures", id: "sentiment", title: "What people are saying", cap: true, node: <Suspense fallback={<PartLoading name="What people are saying" rows={8} />}><SentimentBoard list="futures" onOpen={openSentiment} /></Suspense> },
      { tab: "fx", id: "sentiment", title: "What people are saying", cap: true, node: <Suspense fallback={<PartLoading name="What people are saying" rows={8} />}><SentimentBoard list="fx" onOpen={openSentiment} /></Suspense> },
      { tab: "cheap", id: "sentiment", title: "What people are saying (under $10)", cap: true, node: <Suspense fallback={<PartLoading name="What people are saying" rows={8} />}><SentimentBoard list="under10" onOpen={openSentiment} /></Suspense> },
      { tab: "equity", id: "catalysts", title: "Upcoming catalysts", span: 6, node: <>{failedNote([["catalysts", "earnings and events calendar"]])}<CatalystList rows={catalysts} /></> },
      { tab: "equity", id: "sweep2", title: "More stock readings", span: 6, node: <StocksSweep2Card /> },
      { tab: "equity", id: "laggards", title: "Likely laggards (a sell-side warning: led its history test but did not pass it; live record running)", span: 6, node: <LaggardList onOpen={(symbol) => openMarket({ id: symbol, symbol, name: symbol, kind: "equity", price: 0, change: 0 })} /> },
      { tab: "equity", id: "directory", title: "Every US-listed stock, ADR and fund", cap: true, node: <><ListedDirectory onOpen={(row) => openMarket({ id: row.id, symbol: row.symbol, name: row.name, kind: "equity", price: 0, change: 0 })} /><WideDirectory onOpen={(row) => openMarket({ id: row.symbol, symbol: row.symbol, name: row.name, kind: "equity", price: row.price ?? 0, change: row.change ?? Number.NaN })} /></> },
      { tab: "equity", id: "finra", title: "Dark-pool volume by stock (FINRA)", cap: true, node: <FinraOtcWeekly /> },
      { tab: "crypto", id: "bigmove", title: "Coins ranked for a big move (the test did not pass)", cap: true, node: <Suspense fallback={<PartLoading name="Coins ranked for a big move (the test did not pass)" rows={8} />}><BigMoveList groups={["coins"]} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "crypto", id: "mood", title: "Crypto mood and fund flows", span: 6, node: <CryptoMood /> },
      { tab: "crypto", id: "btc", title: "Bitcoin, this 15 minutes", span: 6, node: <BtcCard price={board?.find((quote) => quote.id === "BTC-USD")?.price ?? null} pulse={pulse} /> },
      { tab: "crypto", id: "glance", title: "Crypto developer activity at a glance", node: (<>
        <button type="button" onClick={() => go("cryptodev")} className="mb-4 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 px-4 py-3 text-left hover:bg-primary/10">
          <span>
            <span className="block text-sm font-semibold">Crypto dev ranking: which coins have the most coding work</span>
            <span className="block text-xs text-muted">Commits, developers, work done and releases for every coin, ranked, with each repository on its own</span>
          </span>
          <span aria-hidden className="text-primary">→</span>
        </button>
        <CryptoGlanceCard />
      </>) },
      { tab: "crypto", id: "coins", title: "Every coin on Coinbase", cap: true, node: <Suspense fallback={<PartLoading name="Every coin" rows={8} />}><CryptoBoard /></Suspense> },
      { tab: "crypto", id: "sweep2", title: "More crypto readings", node: <CryptoSweep2Card /> },
      { tab: "crypto", id: "more", title: "More data: network, derivatives, the whole market", pinnable: false, node: (
        <Fold summary="More data" hint="network, derivatives and the whole crypto market" className="rounded-xl border border-border bg-surface">
          <div className="space-y-4"><BitcoinNetwork /><CryptoDerivatives /><CryptoSweepCard /></div>
        </Fold>
      ) },
      { tab: "futures", id: "bigmove", title: "Futures ranked for a big move (the test did not pass)", cap: true, node: <Suspense fallback={<PartLoading name="Futures ranked for a big move (the test did not pass)" rows={8} />}><BigMoveList groups={["futures"]} classes={["commodity", "index", "rates"]} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "futures", id: "context", title: "Futures in context", node: <FuturesExtra board={board} onOpen={openBoardId} /> },
      { tab: "futures", id: "macro", title: "Futures and the economy", node: <FuturesMacro board={board} /> },
      { tab: "futures", id: "sweep2", title: "More futures readings", node: <FuturesSweep2Card /> },
      { tab: "futures", id: "more", title: "More data: crops and positioning", pinnable: false, node: (
        <Fold summary="More data" hint="crop progress and fund positioning" className="rounded-xl border border-border bg-surface">
          <div className="space-y-4"><CropProgress /><FuturesSweepCard /></div>
        </Fold>
      ) },
      { tab: "fx", id: "bigmove", title: "Currencies ranked for a big move (the test did not pass)", cap: true, node: <Suspense fallback={<PartLoading name="Currencies ranked for a big move (the test did not pass)" rows={8} />}><BigMoveList groups={["futures"]} classes={["currency"]} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "commodities", id: "bigmove", title: "Commodities ranked for a big move (the test did not pass)", cap: true, node: <Suspense fallback={<PartLoading name="Commodities ranked for a big move (the test did not pass)" rows={8} />}><BigMoveList groups={["futures"]} classes={["commodity"]} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "fx", id: "context", title: "Currencies in context", node: <FxExtra board={board} onOpen={openBoardId} /> },
      { tab: "fx", id: "sweep2", title: "More currency readings", span: 6, node: <FxSweep2Card /> },
      { tab: "fx", id: "sweep", title: "Central banks and carry", span: 6, node: <FxSweepCard /> },
      // u10explode (2026-12-13, after catalysts4 landed): Today's 10 leads; catalysts4's "Most likely to explode next" and "Just happened" follow it (a different question: which names have an event behind them, not which move most); then the full lists; "What moves stocks most" and the trials card before the research fold, which stays last. Nothing is removed.
      { tab: "exploder", id: "today", title: "Today's 10", node: <Suspense fallback={<PartLoading name="Today's 10" rows={8} screen />}><ExplosiveToday onOpen={openBreakout} /></Suspense> },
      { tab: "exploder", id: "explodenext", title: "Most likely to explode next", cap: true, node: <Suspense fallback={<PartLoading name="Most likely to explode next" rows={8} />}><ExplodeNext onOpen={(s) => openBreakout({ id: s, name: s, kind: "equity" })} /></Suspense> },
      { tab: "exploder", id: "justhappened", title: "Just happened", cap: true, node: <Suspense fallback={<PartLoading name="Just happened" rows={6} />}><JustHappened onOpen={(s) => openBreakout({ id: s, name: s, kind: "equity" })} /></Suspense> },
      { tab: "exploder", id: "bigmove", title: "Every scored stock: most likely to move big", cap: true, node: <Suspense fallback={<PartLoading name="Every scored stock: most likely to move big" rows={8} />}><BigMoveList groups={["stocks"]} onOpenStock={openBreakout} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "exploder", id: "bigmoveassets", title: "Coins, futures and currencies ranked for a big move (the test did not pass)", cap: true, node: <Suspense fallback={<PartLoading name="Coins, futures and currencies ranked for a big move (the test did not pass)" rows={8} />}><BigMoveList groups={["coins", "futures"]} onOpenStock={openBreakout} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "exploder", id: "assets", title: "Coins and other assets: going up or down?", cap: true, node: <Suspense fallback={<PartLoading name="Coins and other assets: going up or down?" />}><ExplosiveAssets board={board} onOpenCoin={openBreakout} onOpenBoard={openBoardId} /></Suspense> },
      { tab: "exploder", id: "week", title: "This week's stock list", cap: true, node: <Suspense fallback={<PartLoading name="This week's stock list" rows={8} screen />}><ExplosiveV2 onOpen={openBreakout} /></Suspense> },
      { tab: "exploder", id: "board", title: "Explosive stocks & assets", cap: true, node: <Suspense fallback={<PartLoading name="Explosive stocks & assets" rows={8} />}><ExplosiveBoard onOpen={openBreakout} /></Suspense> },
      { tab: "exploder", id: "drivers", title: "What's pushing these stocks", cap: true, node: <Suspense fallback={<PartLoading name="What's pushing these stocks" />}><DriversBoard list="explosive" onOpen={openBreakout} /></Suspense> },
      { tab: "exploder", id: "squeeze", title: "Short squeeze watch", cap: true, node: <Suspense fallback={<PartLoading name="Short squeeze watch" screen />}><SqueezeWatch list="explosive" onOpen={openBreakout} /></Suspense> },
      { tab: "exploder", id: "radar", title: "What trips the breakout rules today", cap: true, node: <Suspense fallback={<PartLoading name="What trips the breakout rules today" />}><ExplosionRadar onOpen={openBreakout} /></Suspense> },
      { tab: "exploder", id: "trials", title: "Late-stage drug trials finishing soon", cap: true, node: <TrialsSweep2Card /> },
      { tab: "exploder", id: "whatmoves", title: "What moves stocks most", cap: true, node: <Suspense fallback={<PartLoading name="What moves stocks most" rows={8} />}><WhatMovesStocks /></Suspense> },
      // Owner 2026-12-07 ("hide anything similar"): the research panels sit in one closed fold at the bottom.
      { tab: "exploder", id: "research", title: "Research behind this tab", pinnable: false, node: (
        // uiux9 item 5: built the first time it opens (Explosive › Research was the site's heaviest first render, 36,083 words).
        <Fold lazy summary="Research behind this tab" hint="the signals tested, the exploder study and the research map" className="rounded-xl border border-border bg-surface">
          <Suspense fallback={<PartLoading name="Research behind this tab" />}>
            <div className="space-y-4"><ExplosiveV3 /><ExploderStudy /><ExplosiveResearch /></div>
          </Suspense>
        </Fold>
      ) },
      // Under $10: the lists themselves are never capped or shortened (owner); the cards under them can be.
      { tab: "cheap", id: "today", title: "Today's 10", node: <Suspense fallback={<PartLoading name="Today's 10" rows={8} screen />}><Under10Today onOpen={openBreakout} /></Suspense> },
      { tab: "cheap", id: "lists", title: "Under $10 lists", node: <Suspense fallback={<PartLoading name="Under $10 lists" rows={8} screen />}><CheapStocks afterGrowth={<BackdropStrip />} /></Suspense> },
      { tab: "cheap", id: "bigmove", title: "Under $10: most likely to move big", cap: true, node: <Suspense fallback={<PartLoading name="Under $10: most likely to move big" rows={8} />}><BigMoveList groups={["stocks"]} band="under10" onOpenStock={openBreakout} /></Suspense> },
      { tab: "cheap", id: "drivers", title: "What's pushing these stocks", cap: true, node: <Suspense fallback={<PartLoading name="What's pushing these stocks" />}><DriversBoard list="under10" onOpen={openBreakout} /></Suspense> },
      { tab: "cheap", id: "squeeze", title: "Short squeeze watch", cap: true, node: <Suspense fallback={<PartLoading name="Short squeeze watch" screen />}><SqueezeWatch list="under10" onOpen={openBreakout} /></Suspense> },
      { tab: "cheap", id: "wide", title: "All stocks under $10", node: <Suspense fallback={<PartLoading name="All stocks under $10" rows={8} />}><Under10Wide /></Suspense> },
      { tab: "cheap", id: "sweep", title: "More readings on cheap stocks", span: 6, node: <CheapSweepCard /> },
      { tab: "cheap", id: "trials", title: "Late-stage drug trials finishing soon", span: 6, cap: true, node: <TrialsSweep2Card /> },
      { tab: "options", id: "unusual", title: "Unusual options", cap: true, node: <Suspense fallback={<PartLoading name="Unusual options" rows={8} />}><UnusualOptions /></Suspense> },
      { tab: "options", id: "explorer", title: "Chain explorer", node: <Suspense fallback={<PartLoading name="Chain explorer" screen />}><OptionsExplorer /></Suspense> },
      { tab: "options", id: "bigcalls", title: "Big and unusual calls today", cap: true, node: <BigCallsToday /> },
      { tab: "options", id: "chain", title: "Option chain", cap: true, node: <Suspense fallback={<PartLoading name="Option chain" />}><OptionsChain pickable /></Suspense> },
      { tab: "options", id: "activity", title: "Options activity", cap: true, node: <Suspense fallback={<PartLoading name="Options activity" rows={8} />}><OptionsActivity /></Suspense> },
      { tab: "options", id: "research", title: "Research behind this tab", pinnable: false, node: (
        <Fold summary="Research behind this tab" hint="how the options lean was tested" className="rounded-xl border border-border bg-surface">
          <OptionsLeanTabEvidence />
        </Fold>
      ) },
      { tab: "options", id: "sentiment", title: "Market sentiment today", span: 6, node: <SentimentToday /> },
      { tab: "options", id: "gauges", title: "Market sentiment gauges", span: 6, node: <SentimentGauges /> },
      { tab: "options", id: "sweep", title: "More options readings", span: 6, node: <OptionsSweepCard /> },
      { tab: "options", id: "sweep2", title: "Options: other sources", span: 6, node: <OptionsSweep2Card /> },
    ] as DeskCardDef[]).map((def) => [`${def.tab}:${def.id}`, def]),
  );
  const cardsOf = (t: Tab) => Object.values(deskCards).filter((def) => def.tab === t).map((def) => renderDeskCard(def));
  const boardAt = checkedAt;

  const tabLabel = tab === "markets" && selected ? marketTitle(selected) : navItem(tab)?.label ?? "Today";
  // uiux8: group › family › page, the page named as its part row names it, no name twice (wayfinding.ts).
  const crumb = crumbOf(tab, tab === "markets" && selected ? marketTitle(selected) : null);
  return (
    <DeskLayoutProvider>
    <PageViewsProvider tab={tab} initialView={tab === initialTab ? initialView : null}>
      <DocTitle tab={tab} market={tab === "markets" && selected ? marketTitle(selected) : null} />
    <div className="shell min-h-screen bg-bg text-fg" data-rail={rail ? "true" : "false"}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-ink">
        Skip to the page
      </a>
      <CommandPalette
        open={finderOpen}
        onClose={() => {
          setFinderOpen(false);
          setPaletteSeed(null);
        }}
        initialQuery={paletteSeed?.query ?? ""}
        notice={paletteSeed?.notice ?? null}
        pages={paletteRef.current.pages}
        sections={sectionIndex}
        board={boardQuotes ?? []}
        current={tab}
        pinned={pins.map((id) => `page:${id}`)}
        recent={paletteRecent}
        recentEntries={paletteRecentEntries}
        onPick={pickEntry}
        onTogglePin={togglePinned}
      />
      {/* On a computer the pages sit in a side column that folds to an icon rail; on a phone they move to a bar at the bottom. */}
      <aside aria-label="Navigation" className="hidden overflow-hidden border-r border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className={`flex h-14 shrink-0 items-center gap-2 border-b border-border ${rail ? "justify-center px-2" : "px-3"}`}>
          <button type="button" onClick={() => go("today")} aria-label="Pulse Desk, back to Today" className="flex min-w-0 items-center gap-2.5 rounded-md text-left">
            <span className="brand-mark grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary text-primary-ink">
              <Activity size={16} aria-hidden="true" />
            </span>
            {!rail && <span className="truncate text-sm font-semibold tracking-tight">Pulse Desk</span>}
          </button>
          {!rail && (
            <button type="button" onClick={() => setRailSaved(true)} aria-label="Fold the side column to icons" title="Fold to icons" className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
              <PanelLeftClose size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {rail ? (
          <nav aria-label="Sections" className="flex flex-1 flex-col items-center gap-1 overflow-y-auto py-3">
            <button type="button" onClick={() => setRailSaved(false)} aria-label="Open the side column" title="Open the side column" className="mb-2 grid h-9 w-9 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
              <PanelLeftOpen size={16} aria-hidden="true" />
            </button>
            <button type="button" onClick={openPalette} aria-label="Search the site" title={`Search pages, sections, markets, tests (${isMac ? "⌘K" : "Ctrl K"})`} className="mb-2 grid h-9 w-9 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
              <Search size={16} aria-hidden="true" />
            </button>
            {MENU.map((group) => {
              const label = group.label || "Start";
              const Icon = GROUP_ICON[label] ?? LayoutGrid;
              const current = here?.label === group.label;
              return (
                <Tooltip key={label} tip={label} side="right">
                  <button
                    type="button"
                    aria-label={label}
                    aria-current={current ? "true" : undefined}
                    onClick={() => {
                      if (!group.label) go("today");
                      else {
                        toggleGroup(label, true);
                        setRailSaved(false);
                      }
                    }}
                    className={`relative grid h-10 w-10 place-items-center rounded-md ${current ? "bg-surface-3 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
                  >
                    <Icon size={18} aria-hidden="true" />
                  </button>
                </Tooltip>
              );
            })}
          </nav>
        ) : (
          <>
        {/* Round 4: one search for everything (the same palette as the header's box and ⌘K). */}
        <div className="px-3 pb-2 pt-3">
          <button type="button" onClick={openPalette} className="relative flex h-8 w-full items-center rounded-md border border-border bg-bg pl-8 pr-12 text-left text-sm text-muted hover:border-border-strong">
            <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            Search everything
            <kbd aria-hidden="true" suppressHydrationWarning className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border px-1 font-mono text-[11px] text-muted">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
        </div>
        <nav aria-label="Sections" className="flex flex-1 flex-col gap-px overflow-y-auto px-3 pb-3">
          {(
            <>
              {/* nav2b: the shortcuts at the top; tabs8: each page shows once in the column (sidebarGroups in nav.ts). */}
              <div className="pb-2">
                <p className="t-label flex items-center gap-1.5 px-2.5 pb-1 pt-1"><Sun size={12} aria-hidden="true" />Start here</p>
                {SIDEBAR.start.map((item) => menuById.get(item.id)).filter((item): item is FinderItem => !!item).map((item) => navEntry(item, false, true))}
              </div>
              {pinnedItems.length > 0 && (
                <div className="pb-2">
                  <p className="t-label flex items-center gap-1.5 px-2.5 pb-1 pt-1"><Pin size={12} aria-hidden="true" />Pinned</p>
                  {pinnedItems.map((item) => navEntry(item, false))}
                </div>
              )}
              {recentItems.length > 0 && (
                <div className="pb-2">
                  <p className="t-label flex items-center gap-1.5 px-2.5 pb-1 pt-1"><Clock size={12} aria-hidden="true" />Recent</p>
                  {recentItems.map((item) => navEntry(item, false))}
                </div>
              )}
              {SIDEBAR.groups.map((group) => {
                const label = group.label || "Start";
                const current = here?.label === group.label;
                const open = groupOpen(label, here ? here.label || "Start" : undefined, openGroups, false);
                const Icon = GROUP_ICON[label] ?? LayoutGrid;
                return (
                  <div key={label} className={group.label ? "pt-2" : ""}>
                    {group.label && (
                      <button
                        type="button"
                        onClick={() => !current && toggleGroup(label, !open)}
                        aria-expanded={open}
                        className={`flex min-h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-semibold ${current ? "text-fg" : "text-muted hover:bg-surface-2 hover:text-fg"}`}
                      >
                        <Icon size={15} aria-hidden="true" className={`shrink-0 ${current ? "text-primary" : ""}`} />
                        <span className="flex-1">{group.label}</span>
                        {current && <span className="sr-only">, you are here</span>}
                        {/* nav2c: a closed group shows the sum of its pages' "new today" marks, so a mark is not hidden by the fold. */}
                        {!open && (() => { const n = (NAV.find((g) => g.label === group.label)?.items ?? group.items).reduce((sum, item) => sum + (badges[item.id as Tab]?.count ?? 0), 0); return n ? <span className="nav-badge" title={`${n} new today on the pages in this group`}><span aria-hidden="true">{n}</span><span className="sr-only">, {n} new today on the pages in this group</span></span> : null; })()}
                        <ChevronRight size={13} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
                      </button>
                    )}
                    {open && <div className={group.label ? "ml-[1.0625rem] border-l border-border pb-1 pl-2" : "pb-1"}>{group.items.map((item) => navEntry(menuById.get(item.id)!, false, true))}</div>}
                  </div>
                );
              })}
            </>
          )}
        </nav>
        <div className="border-t border-border px-3 py-2">
          {/* The stream line used to fill eight lines here; now its first clause shows and the rest folds (round 2). */}
          <StreamStatusLine extra={boardLive} compact />
          {/* The board rides the same shared stream as the line above, which already names a feed that is down (with its next try and a Reconnect button); a second "Board stream down" line only repeated it (2026-12-13). */}
          {/* tabs14: with stocks closed the stock socket opens, finds nothing to carry and shuts after 10 s (stream-client
              IDLE_CLOSE_MS), so "Connected · markets closed" came and went: the live check's last change on every market
              page (-27 characters at 10.4 s). While closed the line is drawn from the first paint and stays. */}
          {!liveIds.length && (tape === "live" || !stocksOpen) && <p className="text-xs text-muted" suppressHydrationWarning>{stocksOpen ? tapeLine : "Stocks closed · no live trades until the open"}</p>}
        </div>
          </>
        )}
      </aside>
      <div className="flex min-h-screen min-w-0 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <header ref={headRef} className="sticky top-0 z-20 border-b border-border bg-bg/85 backdrop-blur-md">
          <div className="flex h-14 items-center gap-2 px-3 sm:px-4 lg:gap-3 lg:px-6">
            {/* Where you are: group › page. */}
            {/* tabs33: the breadcrumb is clipped and its page name cut with an ellipsis when the row is full; it used to
                draw past its box, under the search box, which in turn covered the market chip ("d · Opens today…"). */}
            <nav aria-label="Breadcrumb" className="crumb hidden overflow-hidden lg:flex">
              {/* uiux8: a part of a merged tab shows its group from 1680 px; below, the side column beside it already shows the
                  group open (the crumb read "Tests & sources › Pr" at 1440 with the live status chips). */}
              <span className={`shrink-0 items-center gap-1.5 text-muted ${crumb.family ? "hidden min-[1680px]:flex" : "flex"}`}>{crumb.group}<ChevronRight size={13} aria-hidden="true" className="shrink-0 text-muted" /></span>
              {/* tabs1: group › family › part, for a part of a merged tab. */}
              {crumb.family ? (<><span className="shrink-0 text-muted">{crumb.family}</span><ChevronRight size={13} aria-hidden="true" className="shrink-0 text-muted" /></>) : null}
              <span className="min-w-0 truncate font-medium text-fg" aria-current="page" title={crumb.page}>{crumb.page}</span>
              {/* nav2: tab › sub-tab. uiux8: from 1536 px (was 1680), with the market clock's detail moved past 1680. */}
              <ViewCrumb>{(label) => (<span className="hidden min-w-0 items-center gap-1.5 2xl:flex"><ChevronRight size={13} aria-hidden="true" className="shrink-0 text-muted" /><span className="truncate text-muted">{label}</span></span>)}</ViewCrumb>
            </nav>
            {/* tabs33: the box kept its flex-1 shrink, and between a long breadcrumb and the status chips it was cut to
                "S" at 1440 px (Stock prices); it keeps room for one word and says "Search" until the long label and the ⌘K mark fit (the side column's box shows ⌘K);
                from 1024 to 1279 px it is the search icon alone. uiux8: to 1535 px (the side column beside it has the full
                search box), so the breadcrumb is not cut at 1440 with the live status chips. */}
            <div className="min-w-0 flex-1 lg:mx-auto lg:max-w-md lg:max-2xl:flex-none 2xl:min-w-[7.5rem]">
              {/* Round 4: the header's box and ⌘K open one palette: markets, pages, sections, tests, sources, changes. */}
              <button type="button" onClick={openPalette} aria-label="Search markets, pages, sections, tests and sources" className="relative flex min-h-11 w-full items-center rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-left text-sm text-muted hover:border-border-strong lg:max-2xl:w-11 lg:max-2xl:pr-0 2xl:pr-14">
                <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <span className="truncate lg:max-2xl:sr-only"><span className="2xl:hidden">Search</span><span className="hidden 2xl:inline">Search a ticker, page, section, test or source</span></span>
                <kbd aria-hidden="true" suppressHydrationWarning className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1 font-mono text-[11px] text-muted 2xl:block">{isMac ? "⌘K" : "Ctrl K"}</kbd>
              </button>
            </div>
            <HeaderStatus checkedAt={checkedAt} streaming={liveIds.length} connecting={!liveIds.length && stocksOpen && tape !== "down"} health={health} feedTotal={feedTotal} />
            {/* The site's health now (watch): green, amber or red from /api/health, at every width. */}
            <HealthPill />
            <span className="hidden sm:block"><HealthDot onOpen={() => pickEntry({ tab: "report", anchor: "daily-check" })} /></span>
            {/* uiux7: one Simple / Detailed switch per screen. A tab with a "How to read" strip has the switch there (in
                view on a phone too); only a tab without one keeps it in the top bar. */}
            {!(tab in HOW_TO_READ) && <ReadingSwitch className="hidden xl:inline-flex" />}
            <StartPageButton tab={tab} />
            <DensityToggle />
            <button type="button" onClick={() => void refresh()} aria-label="Refresh every feed" title="Refresh every feed" className="hidden h-9 w-9 shrink-0 place-items-center rounded-md border border-border bg-surface text-muted hover:border-border-strong hover:text-fg sm:grid">
              <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
            </button>
            {/* A phone's header is the search and a menu; the menu opens every page, the checks and the refresh. */}
            <button type="button" onClick={() => setMoreOpen((open) => !open)} aria-expanded={moreOpen} aria-controls="more-sheet" aria-label="Menu: every page" className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-border bg-surface text-muted hover:text-fg lg:hidden">
              {moreOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
            </button>
          </div>
          {/* Where you are, and the pages beside it, for any page that is not on the bottom bar. */}
          {!PRIMARY.some((item) => item.id === menuIdOf(tab)) && hereMenu && hereMenu.items.length > 1 && (
            <nav aria-label={hereMenu.label || "Pages"} className="no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-border px-3 py-1.5 lg:hidden">
              {/* tabs37: the group's name is left out when a page in it has the same name (the phone row read "Proof Proof Sources…"). */}
              {!hereMenu.items.some((item) => item.label === (hereMenu.short ?? hereMenu.label)) && <span className="t-label shrink-0 pr-1">{hereMenu.short ?? hereMenu.label}</span>}
              {hereMenu.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(familyTarget(item.id, recent))}
                  aria-current={menuIdOf(tab) === item.id ? "page" : undefined}
                  className={`min-h-11 shrink-0 whitespace-nowrap rounded-md px-3 text-sm ${menuIdOf(tab) === item.id ? "bg-surface-3 font-medium text-fg shadow-[inset_0_-2px_0_var(--color-primary)]" : "text-muted hover:text-fg"}`}
                >
                  {item.id === "markets" && selected ? `${selected.symbol} page` : item.label}
                </button>
              ))}
            </nav>
          )}
          {painted && <Suspense fallback={null}><CardLine /></Suspense>}
        </header>
        <main ref={mainRef} id="main" data-tab={tab} tabIndex={-1} className="mx-auto min-h-[100dvh] w-full max-w-[var(--page-max)] flex-1 px-4 py-6 outline-none lg:px-8">
        <AlertsPoller />
        <BuyFlipWatcher />
        <WatchSync />
        <TabOpenCounter />
        <ServiceWorkerSetup />
        <ReadingModeRoot />
        {/* tabs25: the page's own part is at least a screen tall, so the Related row under it is never in view while a page
            is one loading line and then pushed off the screen (Track record, Economy, Politics, Commodities on a phone:
            about 0.1 of layout shift each, live check 50757580229). */}
        <div className="min-h-[calc(100dvh-3rem)]" data-page-body="">
        {/* Long pages get a row of their sections to jump between (round 2: findability first). */}
        <JumpBar tab={tab} onSeen={onSeenSections} reserve={reservesJumpBar(tab)} />
        {/* tabs1: a part of a merged tab shows its family's parts above it (Bets: Kalshi, Polymarket, Both exchanges). */}
        <FamilyBar tab={tab} onGo={go} />
        {/* Plain reading: three sentences on how to read the page, the Simple / Detailed switch and the glossary, on every tab. */}
        {!frameUnder && <HowToRead tab={tab} />}
        {/* Pages whose own content starts with a card get the shared page header (round 2): name, one line, group. */}
        {shell ? <TabShell tab={tab} label={tabLabel} /> : (<>
        {DESK_HEADED[tab] && (
          <PageHeader title={NAV.flatMap((group) => group.items).find((item) => item.id === tab)?.label ?? ""} what={DESK_HEADED[tab]} />
        )}
        {isStripTab(tab) && tab === "markets" && !selected && board === null && !boardError ? (
          // tabs12: a market page drew this strip only once its market was picked (after the price board), and the page
          // under it moved 74 px down (0.805 of markets@phone's 2.0 layout shift in the live check of f9861f49). Its closed
          // line now holds the place while the board is read.
          <section aria-label="Signals firing" className="card mb-4" data-strip-hold><Fold hintLine summary="Signals firing on this page (–)" hint="reading…"><span /></Fold></section>
        ) : isStripTab(tab) && (tab !== "markets" || selected) && !frameUnder ? (
          // uiux7: the strip's code loads late; the same closed line holds its place so the page under it does not jump
          // (the page body moved 44 px down at about 1.2 s on a market page, layout shift 0.31 on SPY).
          <Suspense fallback={<section aria-label="Signals firing" className="card mb-4"><Fold hintLine summary="Signals firing on this page (–)" hint="reading…"><span /></Fold></section>}>
            <SignalsStrip
              tab={tab}
              symbols={tab === "markets" && selected ? [selected.symbol] : tab === "equity" || tab === "futures" || tab === "crypto" || tab === "fx" ? stripSymbols : null}
            />
          </Suspense>
        ) : null}
        {/* tabs8: the markets you opened or starred, one tap away with today's move and BUY / NOT A BUY. */}
        {STRIP_TABS.has(tab) && (
          <RecentStrip
            recent={recentMarkets}
            starred={watch}
            change={(id) => {
              const q = board?.find((row) => row.id === id);
              return q && q.price ? <span className={toneOfText(pct(q.change))}>{changeText(q.id, q.price, q.change, pct)}</span> : null;
            }}
            onOpen={(m) => openMarket({ id: m.id, symbol: m.symbol, name: m.name, kind: m.kind, price: 0, change: 0 })}
          />
        )}
        {/* nav2: the sub-tab bar sits under the header band on pages whose header the desk draws. */}
        {DESK_BAR.has(tab) && viewsOf(tab) ? <ViewBar /> : null}
        {/* Plain reading stage C: a five-step guide for a first visit, closed for good with one click. */}
        {tab === "today" && <NewHere />}
        {tab === "today" && (
          <Today
            board={board}
            boardError={boardError}
            boardNote={boardNote}
            // signals1: the current readings, starred markets first, each opening its page. tabs33: drawn under Today's
            // heading and lead (it stood above them, with the heading's held lead an empty band below it).
            signals={<SignalsToday watch={watch} onOpen={(m) => openMarket({ id: m.id, symbol: m.symbol, name: m.name, kind: m.kind, price: 0, change: 0 })} />}
            record={record}
            recordFailed={recordFailed}
            screener={screener}
            nfl={nfl}
            macro={macro}
            catalysts={catalysts}
            pulse={pulse}
            context={context}
            watch={watch}
            plays={plays}
            onGo={go}
            onOpen={openMarket}
            spyBars={spyBars}
            btcBars={btcBars}
            top={cardsOf("today")}
            more={[
              { title: "Catalysts this week", line: "Every dated event for the names on this desk, sized by its expected move", tab: "live", body: <CatalystCalendar /> },
              { title: "Politicians' newest disclosed buys", line: "The latest House disclosures", tab: "congress", body: <CongressToday onGo={() => go("congress")} /> },
              { title: "Past-year strongest tenth (not confirmed)", line: "The month's top-ranked stocks, not confirmed on complete data", tab: "plays", body: <OpportunityStrip plays={plays} onGo={go} onOpen={openMarket} /> },
              { title: "Outside readings", line: "Consumer sentiment, Arctic Oscillation, snow cover, stablecoins, Treasury interest", tab: "econ", body: <TodaySweep2Card /> },
              { title: "Market sentiment gauges", line: "Fear and greed, put/call and other gauges, untested", tab: "options", body: <SentimentGauges compact /> },
              { title: "What the experts and the media are saying", line: "Share of covered names leaning each way, by class and sector, against five sessions earlier; untested", tab: "equity", body: <Suspense fallback={null}><TodaySentiment /></Suspense> },
              { title: "Weather, pump gasoline and rates", line: "Context cards", tab: "macro", body: <ContextStrip cards={context} /> },
            ]}
          />
        )}

        {tab === "equity" || tab === "futures" || tab === "crypto" || tab === "fx" ? (
          <>
            {/* tabs33: a failed price list says so at the top, with Try again. */}
            {boardNote}
            {/* UI round 5: the page's figures at a glance, from the board this page already loads. */}
            <KpiRow className="mb-4" label={`${assetPage[tab].title} at a glance`} items={boardKpis(tab, board, openMarket)} hold={!board && !boardError ? 6 : 0} holdSubs={3} at={boardAt} every="1 min" live={tab === "crypto" && socket === "live"} />
            {tab === "crypto" && (
              <TabBuyLine
                items={coinItems}
                hold="min-h-[14rem] sm:min-h-[6.5rem]"
                what="coins"
                board="crypto"
                onOpen={(sym) => {
                  const quote = board?.find((q) => q.kind === "crypto" && q.symbol === sym);
                  if (quote) openMarket(quote);
                }}
              />
            )}
            <ViewBar />
            <View k="prices">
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
              krakenSocket={krakenSocket}
              tape={tape}
              kind={tab}
              track={trackRow}
              streamNote={tab === "crypto" ? cryptoArrival(board ?? [], { coinbase: socket === "live", kraken: krakenSocket === "live" }) : tabStreamNote(board ?? [], tab, streaming)}
              streamingFeeds={streaming.yahoo.size ? streaming.yahoo : undefined}
              stockAsOf={sessionDate(board, tab === "crypto" ? "crypto" : tab === "fx" ? "fx" : tab === "futures" ? "futures" : "equity")}
              onOpen={(quote) => {
                setSelected(quote);
                setTab("markets");
              }}
            />
            </View>
            {/* UI round 5: the page's other cards on the dashboard grid (widen, fold or pin each). */}
            <DeskGrid tab={tab}>{cardsOf(tab)}</DeskGrid>
          </>
        ) : tab === "cryptodev" ? (
          <section className="mt-4 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Crypto dev ranking</h2>
              <p className="text-sm text-muted">Which coins have the most coding work on their public GitHub code: the ranking first, then every coin&apos;s figures. This describes the code, not the price.</p>
            </div>
            <CryptoDevTable />
          </section>
        ) : tab === "commodities" ? (
          <>
            <Suspense fallback={<PartLoading name="Commodities" rows={8} screen />}><Commodities movers={<DeskGrid tab="commodities">{cardsOf("commodities")}</DeskGrid>} /></Suspense>
            {/* stocks6: Marketstack's commodity prices, index levels and government bond yields. */}
            <MarketstackMarkets compact />
          </>
        ) : tab === "strategic" ? (
          <Suspense fallback={<PartLoading name="Strategic materials" rows={8} screen />}><StrategicMaterials /></Suspense>
        ) : tab === "events" ? (
          <div className="space-y-4">
            {failedNote([["events", "headline feed"]])}
            <View k="stream"><NewsStream /></View>
            <View k="company"><NewsByTicker onOpen={(symbol) => openMarket({ id: symbol, symbol, name: symbol, kind: "equity", price: 0, change: 0 })} /></View>
            <View k="readers"><NewsBoard /></View>
            <View k="themes" className="space-y-4">
            <AiAttention />
            <HealthSignals />
            <FilmCalendar />
            </View>
          </div>
        ) : tab === "macro" ? (
          <>{failedNote([["macro", "macro readings"]])}<Macro readings={macro} after={<View k="activity"><MacroSweep2Card /></View>} /></>
        ) : tab === "nfl" ? (
          <>
            {/* bets10 item 5: the matchups header draws from a one-line placeholder; its place is held so the view below
               does not jump when it arrives (NFL › Players on a phone: 0.50 of layout shift, live check 2026-12-21). */}
            <Suspense fallback={<PartLoading name="NFL" rows={8} screen />}><NflHold><NflDesk /></NflHold></Suspense>
            <View k="players" className="mt-4">
              <Nfl board={nfl} error={nflError} />
            </View>
            <View k="standings" className="mt-4"><NflSweep2Card /></View>
            <View k="more" className="mt-4">
            <Fold summary="More data" hint="player usage, college football, quarterback ratings" className="rounded-xl border border-border bg-surface">
              <div className="space-y-4">
                <Suspense fallback={<PartLoading name="How much each player was used" rows={8} />}><NflverseUsage /></Suspense>
                <CollegeFootball />
                <NflSweepCard />
              </div>
            </Fold>
            </View>
          </>
        ) : tab === "plays" ? (
          <>
          <div className="mb-2"><CopyNote at={copies.plays ?? null} /></div>
          {failedNote([["plays", "stored rankings"]])}
          <PlaysPage
            result={plays}
            failed={!plays && !!feedFailed.plays}
            onOpen={(pick) => openMarket({ id: pick.symbol, symbol: pick.symbol, name: pick.name, kind: "equity", price: 0, change: 0 })}
          />
          </>
        ) : tab === "portfolio" ? (
          <PortfolioPage now={portfolio} onOpen={(symbol, name) => openMarket({ id: symbol, symbol, name, kind: "equity", price: 0, change: 0 })} />
        ) : tab === "weather" ? (
          <>
            {failedNote([["weather", "weather contracts and forecasts"]])}
            <WeatherPage cities={weather} after={<>
              <View k="ladders"><WeatherToday cities={weather} /></View>
              <View k="record"><BetsStrategy tab="weather" onOpenTests={() => go("report")} /></View>
            </>} />
          </>
        ) : tab === "sports" ? (
          <Suspense fallback={<PartLoading name="Sports" rows={8} screen />}><SportsSlate /></Suspense>
        ) : tab === "props" ? (
          <>
            <ViewBar />
            <View k="week"><Suspense fallback={<PartLoading name="NFL props this week" rows={8} screen />}><PropsWeek board={props} /></Suspense></View>
            <View k="model" className="mt-4"><PropsPage board={props} /></View>
          </>
        ) : tab === "econ" ? (
          <>
            {failedNote([["economy", "economic calendar"], ["events", "headline feed"]])}
            <Economy events={economy} after={<>
              <View k="calendar"><Suspense fallback={<PartLoading name="Economic calendar" rows={8} />}><EconCalendar events={economy} /></Suspense></View>
              <View k="record"><BetsStrategy tab="economy" onOpenTests={() => go("report")} /></View>
            </>} />
          </>
        ) : tab === "politics" ? (
          <>{failedNote([["politics", "politics markets"]])}{/* tabs1 stage A: nothing paired on both exchanges: open on Busiest questions. */}<DefaultIsEmpty tab="politics" empty={politics ? politics.matches.length === 0 : null} /><PoliticsPage data={politics} after={<><View k="questions"><PoliticsGroups data={politics} /></View><View k="money"><PoliticsSweepCard /></View><View k="money"><PoliticsSweep2Card /></View><View k="record"><BetsStrategy tab="politics" onOpenTests={() => go("report")} /></View></>} /></>
        ) : tab === "picks" ? (
          <>
            <BackdropStrip />
            <Suspense fallback={<PartLoading name="Model picks score" rows={8} screen />}><Picks onOpen={(pick) => openMarket({ id: pick.symbol, symbol: pick.symbol, name: pick.name, kind: "equity", price: 0, change: 0 })} /></Suspense>
          </>
        ) : tab === "exploder" ? (
          // Stocks round 5 (owner screenshot: the body blank while it loaded): each part waits for its own code under its
          // own name, so the parts that are ready paint at once and none holds the page empty. UI round 5: the parts sit
          // on the dashboard grid; the very long ones scroll inside their card (every row kept), "Show the whole card"
          // lets them run full length.
          <>
            <BackdropStrip />
            <DeskGrid tab="exploder">
              {cardsOf("exploder")}
            </DeskGrid>
          </>
        ) : tab === "cheap" ? (
          <DeskGrid tab="cheap">{cardsOf("cheap")}</DeskGrid>
        ) : tab === "options" ? (
          <DeskGrid tab="options">{cardsOf("options")}</DeskGrid>
        ) : tab === "live" ? null : tab === "screener" ? (
          <>
          <BackdropStrip />
          <div className="mb-2"><CopyNote at={copies.screener ?? null} /></div>
          {failedNote([["screener", "stock scan"]])}
          <Screener
            frame={frameNode}
            failed={!screener && !!feedFailed.screener}
            breakout={<Suspense fallback={<PartLoading name="Breakout watchlist" />}><BreakoutWatchlist onOpen={openBreakout} /></Suspense>}
            result={screener}
            onOpen={(market, price, change) => {
              // The stored close is not the price now: the header shows "–" until the series or board has one (audit M3).
              void price;
              void change;
              openMarket({ id: market.s, symbol: market.s, name: market.n, kind: "equity", price: 0, change: 0 });
            }}
            // Every instrument (screener upgrade 2026-12-07): opens with its own kind; the price is the page's live read.
            onOpenAny={(row) => openMarket({ id: row.id ?? row.s, symbol: row.s, name: row.n, kind: row.pk, price: 0, change: 0 })}
          />
          </>
        ) : tab === "holdings" ? (
          <>
          <BackdropStrip />
          {holdingNote && <p className="mb-3 text-sm text-down">{holdingNote}</p>}
          <Suspense fallback={<PartLoading name="My holdings" rows={8} screen />}>
          <HoldingsPage
            holdings={holdings}
            board={board ?? []}
            plays={plays}
            suggestions={watch}
            onAdd={addHolding}
            onPaid={(id, paid) => saveHoldings((cur) => cur.map((h) => (h.id === id ? { ...h, paid } : h)))}
            onQty={(id, qty) => saveHoldings((cur) => cur.map((h) => (h.id === id ? (qty == null ? (({ qty: _drop, ...rest }) => rest)(h) : { ...h, qty }) : h)))}
            onReplace={(list) => saveHoldings(() => list)}
            onRemove={(id) => saveHoldings((cur) => cur.filter((h) => h.id !== id))}
            onOpen={(holding) => openMarket({ id: holding.id, symbol: holding.symbol, name: holding.name, kind: holding.kind as Quote["kind"], price: 0, change: 0 })}
          />
          </Suspense>
          <HoldingsExtra holdings={holdings} board={board ?? []} />
          </>
        ) : tab === "desk" ? (
          <MyDesk cards={deskCards} board={board ?? []} starred={watch} onOpen={(q) => openMarket(q as Quote)} onGo={go} />
        ) : tab === "changelog" ? (
          <Suspense fallback={<PartLoading name="Changelog" rows={8} screen />}><ChangelogPage /></Suspense>
        ) : tab === "glossary" ? (
          <GlossaryPage />
        ) : tab === "model" ? (
          <Suspense fallback={<PartLoading name="How the model works" rows={8} screen />}><ModelPage /></Suspense>
        ) : tab === "sources" ? (
          <SourcesPage />
        ) : tab === "bets" ? (
          // bets4: the coverage mood board belongs to the Events sub-tab and mounts with it (live check page weight).
          <Suspense fallback={<PartLoading name="Kalshi vs Polymarket" rows={8} screen />}><BetsPage frame={frameNode} onOpenTests={() => go("report")} eventsExtra={<div className="mt-4"><Suspense fallback={<PartLoading name="Coverage mood across bets" rows={6} />}><BetMoodBoard /></Suspense></div>} /></Suspense>
        ) : tab === "kalshi" ? (
          <Suspense fallback={<PartLoading name="Kalshi" rows={8} screen />}><BetsPage key="kalshi" only="kalshi" frame={frameNode} onOpenTests={() => go("report")} /></Suspense>
        ) : tab === "polymarket" ? (
          <Suspense fallback={<PartLoading name="Polymarket" rows={8} screen />}><BetsPage key="polymarket" only="polymarket" frame={frameNode} onOpenTests={() => go("report")} recordExtra={<div className="mt-4"><PolymarketHistory /></div>} /></Suspense>
        ) : tab === "works" ? (
          <Suspense fallback={<PartLoading name="What passed a test" rows={8} screen />}><WorksPage now={portfolio} onOpen={(pick) => openMarket({ id: pick.symbol, symbol: pick.symbol, name: pick.name, kind: "equity", price: 0, change: 0 })} /></Suspense>
        ) : tab === "catalysts" ? (
          <Suspense fallback={<PartLoading name="Catalysts" rows={8} />}><CatalystsTab onOpen={(s) => openMarket({ id: s, symbol: s, name: s, kind: "equity", price: 0, change: 0 })} /></Suspense>
        ) : tab === "deals" ? (
          <Suspense fallback={<PartLoading name="Small-company deals" rows={8} />}><SmallDealsTab /></Suspense>
        ) : tab === "funds" ? (
          <Suspense fallback={<PartLoading name="Hedge funds and other big investors" rows={8} />}><FundsTab /></Suspense>
        ) : tab === "undervalued" ? (
          <Suspense fallback={<PartLoading name="Undervalued" rows={8} />}><UndervaluedTab /></Suspense>
        ) : tab === "dividends" ? (
          <Suspense fallback={<PartLoading name="Dividends" rows={8} />}><DividendsTab /></Suspense>
        ) : tab === "swing" ? (
          <Suspense fallback={<PartLoading name="Swing candidates and setups" rows={8} />}><SwingTab /></Suspense>
        ) : tab === "buy" ? (
          <Suspense fallback={<PartLoading name="What to buy and bet on" rows={8} />}><TopPicksTab /></Suspense>
        ) : tab === "spikes" ? (
          <Suspense fallback={<PartLoading name="Spikes" rows={8} screen />}><SpikesPanel onOpen={(pick) => openMarket({ id: pick.symbol, symbol: pick.symbol, name: pick.name, kind: "equity", price: 0, change: 0 })} /></Suspense>
        ) : tab === "challenge" ? (
          <Suspense fallback={<PartLoading name="$1K challenge" rows={8} screen />}><ChallengePage onOpen={(pick) => openMarket({ id: pick.symbol, symbol: pick.symbol, name: pick.name, kind: "equity", price: 0, change: 0 })} /></Suspense>
        ) : tab === "record" ? (
          <RecordPage record={record} failed={failedNote([["record", "track record"]])} />
        ) : tab === "setups" ? (
          <>
          <BackdropStrip />
          <div className="mb-2"><CopyNote at={copies.setups ?? null} /></div>
          <Setups
            setups={setups}
            error={setupError}
            spyCloses={spyBars?.map((bar) => bar.c) ?? null}
            spyFailed={spyFailed}
            onOpen={(s) => {
              const match = board?.find((q) => q.id === s.id);
              setSelected(
                match ?? { id: s.id, symbol: s.symbol, name: s.name, kind: s.kind, price: s.last, change: Number.NaN },
              );
              setTab("markets");
            }}
          />
          </>
        ) : tab === "windows" ? (
          <BuyingWindowsTab onOpen={openWindow} />
        ) : tab === "congress" ? (
          <CongressTradesTab onOpen={(symbol) => openMarket({ id: symbol, symbol, name: symbol, kind: "equity", price: 0, change: 0 })} />
        ) : tab === "board" ? (
          <BoardTab onOpen={(symbol, name, kind) => openMarket({ id: symbol, symbol, name: name ?? symbol, kind: kind as Quote["kind"], price: 0, change: 0 })} />
        ) : tab === "report" ? (
          <Report record={record} screener={screener} nfl={nfl} checkedAt={checkedAt} />
        ) : tab === "today" ? null : (
          // Only the Chart tab falls through to here (tabs upgrade 2026-12-07: Today used to draw the whole chart page and
          // its 1,384-row price list under its own content, about 18,000 pixels of a page nobody asked for).
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
            <aside className="order-2 min-w-0 rounded-xl border border-border bg-surface lg:order-1">
              <p className="border-b border-border px-4 py-3 text-xs font-medium uppercase tracking-wider text-muted">
                Prices
              </p>
              <div className="border-b border-border px-3 py-2">
                <input
                  value={quoteQuery}
                  onChange={(event) => setQuoteQuery(event.target.value)}
                  placeholder="Filter symbol or name"
                  className="min-h-11 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
                />
              </div>
              {boardError ? <div className="px-3 pt-3">{boardNote ?? <p className="py-3 text-sm text-down">{boardError}</p>}</div> : null}
              {!board && !boardError && <p className="px-4 py-6 text-sm text-muted">Loading public quotes…</p>}
              {board && shownQuotes.length === 0 && <p className="px-4 py-6 text-sm text-muted">No symbol matches.</p>}
              <div className="max-h-[70vh] overflow-auto">
                {quoteGroups.map(({ label, rows, total }) =>
                  rows.length ? (
                    <div key={label}>
                      <p className="px-4 pt-3 text-xs uppercase tracking-wider text-muted">{label}</p>
                      <ul>
                        {rows.map((q) => (
                          <li key={q.id} ref={trackRow(q.id)}>
                            <button
                              type="button"
                              onClick={() => setSelected(q)}
                              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left ${
                                selected?.id === q.id ? "bg-surface-2" : "hover:bg-surface-2"
                              }`}
                            >
                              <span>
                                <span className="block text-sm font-medium">{q.symbol}</span>
                                <span className="block text-xs text-muted">{fundLabel(q.symbol, q.name)}</span>
                              </span>
                              <span className="text-right">
                                <span className="block font-mono text-sm">{q.price ? fmt(q.price) : "—"}</span>
                                <span className={`block font-mono text-xs ${toneOfText(q.price ? pct(q.change) : "")}`}>
                                  {q.price ? changeText(q.id, q.price, q.change, pct) : ""}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {total > rows.length && (
                        <button type="button" onClick={() => setSideOpen((cur) => new Set([...cur, label]))} className="min-h-11 w-full px-4 py-2 text-left text-xs text-muted hover:bg-surface-2 hover:text-fg" data-side-more={label}>
                          Show all {total.toLocaleString("en-US")} {label === "FX" ? "currencies" : label.toLowerCase()} ({(total - rows.length).toLocaleString("en-US")} more; the filter above searches them all)
                        </button>
                      )}
                    </div>
                  ) : null,
                )}
              </div>
            </aside>

            {/* tabs20: until a market is open (the server's page, and the board's first read on /?tab=markets) the
                section holds a screen's height on a phone. It was one line high, the Prices list sat under it in view,
                and the list was pushed off the screen when the market drew (0.28 of layout shift at about 1.2 s on every
                phone market page in the live check of 814ab6f6). */}
            <section className={`order-1 min-w-0 rounded-xl border border-border bg-surface p-4 lg:order-2 ${!selected && board === null && !boardError ? MARKET_WAIT_HOLD : ""}`} data-market-wait={!selected && board === null && !boardError ? "" : undefined}>
              {!selected && <p className="text-sm text-muted">{board === null && !boardError ? "Opening the market…" : "Pick a market."}</p>}
              {selected && (
                <>
                  {/* uiux7: one fixed order for every market page (src/lib/market-layout.ts); nextlevel bet 9: header, facts,
                      the passed range, chart, key figures, where prices are heading, the up-or-down line, then the
                      evidence blocks; the sub-tabs close the page. */}
                  {marketBlocks(selected.kind, { fund: fundHere }).map((block) => (
                    <Fragment key={block}>
                      {block === "header" ? (
                        <>
                        {/* tabs10 (ux2 C leftover): on a phone the name block and the price each take the full width from the
                            first paint. They were sized by their content, so when the verdict line landed the name block
                            widened, the price no longer fitted beside it and dropped below (the page moved 105 to 239 px). */}
                        {/* tabs21: from the small width up the header is one row that never wraps: the name block takes
                            the room left (sm:flex-1) and the price keeps its own (sm:shrink-0). The name block was sized by
                            its content, so when the verdict line landed it widened and the price wrapped under it, and every
                            block below moved (0.13-0.15 on the wide market pages, live check of 3b3698d7). The name row is
                            one line at every width (a long name is cut, whole in its title): on a phone it wrapped when the
                            name arrived with the board ("^GSPC" to "^GSPC S&P 500 index", +48 px). */}
                        <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 sm:flex-nowrap" data-market-header>
                          <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                            <p className="t-label text-muted">{marketKindWord(selected.kind, { symbol: selected.symbol, fund: fundHere })}</p>
                            <div className="flex flex-nowrap items-center gap-x-1" data-market-name-row>
                              <h1 data-market-h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight" title={nameHere || undefined}>
                                {selected.symbol}
                                {fundLabel(selected.symbol, nameHere).toUpperCase() !== selected.symbol.toUpperCase() && <span className="ml-2 text-base font-normal text-muted">{fundLabel(selected.symbol, nameHere)}</span>}
                              </h1>
                              <button
                                type="button"
                                onClick={() => toggleWatch(selected)}
                                aria-pressed={watch.some((item) => item.id === selected.id)}
                                aria-label={watch.some((item) => item.id === selected.id) ? "Remove from watchlist" : "Add to watchlist"}
                                title={watch.some((item) => item.id === selected.id) ? "Remove from watchlist" : "Add to watchlist"}
                                className="ml-1 inline-grid h-11 w-11 shrink-0 place-items-center align-middle text-muted hover:text-primary sm:ml-2 sm:h-auto sm:w-auto"
                              >
                                <Star size={18} className={watch.some((item) => item.id === selected.id) ? "fill-primary text-primary" : ""} />
                              </button>
                              {holdings.some((h) => h.id === selected.id) ? (
                                <button type="button" onClick={() => setTab("holdings")} className="ml-1 inline-flex min-h-11 shrink-0 items-center rounded-full border border-up/50 px-3 align-middle sm:ml-3 sm:min-h-0 sm:px-2.5 sm:py-0.5 text-xs font-normal text-up hover:bg-surface-2">
                                  In your holdings →
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={headPrice == null}
                                  onClick={() => {
                                    if (headPrice != null) addHolding(selected, headPrice);
                                    setTab("holdings");
                                  }}
                                  title="Adds it to your holdings at the current price. You can correct the price you paid there."
                                  className="ml-1 inline-flex min-h-11 shrink-0 items-center rounded-full border border-border px-3 align-middle text-xs sm:ml-3 sm:min-h-0 sm:px-2.5 sm:py-0.5 font-normal text-muted hover:border-primary hover:text-primary disabled:opacity-50"
                                >
                                  I hold this
                                </button>
                              )}
                            </div>
                            {/* ux1: the verdict in the header, the same reading the Signal card below gives (shared read).
                                tabs14: a fixed 28 px row (was a minimum), so the placeholder and the one-line verdict take the same
                                height: the line under it moved 3 px on a future's page when the verdict landed. */}
                            <div className="mt-1.5 flex h-7 items-center overflow-hidden">
                              <HeaderVerdict
                                kind={selected.kind}
                                id={selected.id}
                                name={selected.name}
                                chartBars={seriesHere?.bars ?? (seriesError && !loadingSeries ? [] : null)}
                                chartSource={seriesHere?.onlySource ? `this page's daily chart (${seriesHere.onlySource})` : selected.kind === "crypto" ? "this page's daily chart (the coin's exchange candles or Yahoo Finance)" : "this page's daily chart (Yahoo Finance)"}
                              />
                            </div>
                          </div>
                          <div className="w-full sm:w-auto sm:shrink-0"><TickerPrice market={selected.kind === "crypto" && seriesHere && headPrint === seriesHere ? { ...selected, dayBasis: "utc-day" } : selected} fallback={{ price: headPrice, asOf: headPrint?.asOf ?? null }} change={headPrice != null ? headChange : null} lastClose={seriesHere?.bars.at(-1)?.c ?? null} /></div>
                        </div>
                        {/* stocks6: Marketstack's latest price (the plan's real-time part), with its time and source. */}
                        {selected.kind === "equity" && <MarketstackLiveLine symbol={selected.id} other={{ price: headPrice, asOf: headPrint?.asOf ?? null }} />}
                        {/* stocks6 (owner 2026-12-14): every Marketstack figure held for this listing: company, history, splits, dividends, fund holdings. */}
                        {selected.kind === "equity" && <MarketstackFacts symbol={selected.id} />}
                        {frameNode ? <div className="mt-3" data-frame-under-header="">{frameNode}</div> : null}
                        {/* dataaudit M27: an id no source knows drew a page of dashes and "Upstream 404". */}
                        {(() => {
                          const notFound = seriesError && /\b404\b/.test(seriesError) && !seriesHere && !board?.some((q) => q.id === selected.id) ? (
                            <p className="mt-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
                              No market called <span className="font-mono">{selected.id}</span> was found: no source has prices for it, so the figures below are empty. Check the symbol, or use the search to find the market (a currency pair is written EURUSD).
                            </p>
                          ) : null;
                          // stocks6: a listing with no daily chart (an OTC or foreign name) shows its stored close or why there is none.
                          if (selected.kind === "equity" && seriesError && !seriesHere) return <ListingClose id={selected.id} missing={notFound} />;
                          return notFound;
                        })()}
                        </>
                      ) : block === "signal" ? (
                        <>
                        <SignalCard
                          kind={selected.kind}
                          id={selected.id}
                          symbol={selected.symbol}
                          name={selected.name}
                          chartBars={seriesHere?.bars ?? (seriesError && !loadingSeries ? [] : null)}
                          chartSource={seriesHere?.onlySource ? `this page's daily chart (${seriesHere.onlySource})` : selected.kind === "crypto" ? "this page's daily chart (the coin's exchange candles or Yahoo Finance)" : "this page's daily chart (Yahoo Finance)"}
                        />
                        <StrategiesFound kind={selected.kind} id={selected.id} feed={selected.feed} />
                        </>
                      ) : block === "facts" ? (
                        <TickerStrip
                          part="facts"
                          market={selected}
                          bars={seriesHere?.bars ?? []}
                          meta={seriesHere?.meta}
                          livePrice={livePrice}
                          liveAt={headPrint?.asOf ?? null}
                          profile={tickerProfile}
                          compare={compare?.id ?? null}
                          onCompare={(typed) => {
                            const id = typed ? compareIdOf(typed, selected.kind) : null;
                            setCompare(id && id !== selected.id ? { id, kind: selected.kind } : null);
                          }}
                          compareState={compareSeries}
                        />
                      ) : block === "range" ? (
                        <RangeFirst kind={selected.kind} id={selected.id} symbol={selected.symbol} fund={fundHere} />
                      ) : block === "chart" ? (
                        <div className="mb-4">
                          <PriceChart
                            bars={series && series.id === selected.id ? series.bars : []}
                            symbol={selected.symbol}
                            kind={selected.kind}
                            span={span}
                            onSpan={setSpan}
                            benchBars={benchBars}
                            benchName={benchName}
                            benchLabel={seriesHere?.kind === "crypto" ? "BTC" : "SPY"}
                            events={series && series.id === selected.id ? series.events : null}
                            loading={loadingSeries}
                            error={seriesError}
                            onRetry={seriesError ? () => setSeriesTry((n) => n + 1) : undefined}
                            market={{ id: selected.id, feed: selected.feed }}
                            windowZone={windowZone && windowZone.id === selected.id ? windowZone.zone : null}
                            newsFlags={chartFlags}
                            compare={compare && compareSeries.bars ? { bars: compareSeries.bars, label: compare.id } : null}
                            verdictBench={spyBars}
                          />
                          {series && series.id === selected.id && <p className="mt-1 font-mono text-xs text-muted">Price: <PriceAt asOf={board?.find((q) => q.id === selected.id)?.asOf ?? series.asOf} kind={selected.kind} symbol={selected.id} />{series.timezone ? ` · exchange time zone ${series.timezone}` : ""}{series.badPrints ? ` · ${series.badPrints} bad print${series.badPrints === 1 ? "" : "s"} left out of the history` : ""}{series.onlySource ? ` · every bar from ${series.onlySource} (Yahoo does not carry this listing; splits undone)` : ""}{series.olderFrom && series.bars.length ? ` · bars before Yahoo's ten years, from ${new Date(series.bars[0].t).toISOString().slice(0, 10)}: ${series.olderFrom} (splits undone)` : ""}{series.olderNote ? ` · ${series.olderNote}` : ""}{series.unconfirmed?.length ? <span className="text-primary" title="A move of more than 40% in a day with no split or dividend on record is held as unconfirmed until a second read of the source gives the same close."> · unconfirmed: {series.unconfirmed.map((u) => `${new Date(u.t).toISOString().slice(0, 10)} ${u.move > 0 ? "+" : ""}${Math.round(u.move * 100)}%`).join(", ")} (waiting for a second read to agree)</span> : null}{series.uncertain ? <span className="text-primary"> · {series.uncertain}</span> : null}</p>}
                          {relWindow && (
                            <p className="mt-1 font-mono text-xs text-muted">
                              Over this window: {selected.symbol} {isTreasuryYield(selected.id) ? changeText(selected.id, seriesHere?.bars.at(-1)?.c ?? null, relWindow.own, signedPct) : signedPct(relWindow.own)}, {benchName} {signedPct(relWindow.bench)}. A description, not a tested signal.
                            </p>
                          )}
                        </div>
                      ) : block === "figures" ? (
                        <section aria-label="Key figures" className="mb-4 space-y-2" data-market-figures>
                          <TickerStrip
                            part="cells"
                            market={selected}
                            bars={seriesHere?.bars ?? []}
                            meta={seriesHere?.meta}
                            livePrice={livePrice}
                            liveAt={headPrint?.asOf ?? null}
                            profile={tickerProfile}
                            compare={compare?.id ?? null}
                            onCompare={(typed) => {
                              const id = typed ? compareIdOf(typed, selected.kind) : null;
                              setCompare(id && id !== selected.id ? { id, kind: selected.kind } : null);
                            }}
                            compareState={compareSeries}
                          />
                          {/* Where the price sits in its own year and against its averages: arithmetic on the loaded daily closes, not a signal. */}
                          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs sm:grid-cols-3">
                            {([
                              [`${stats ? yearWindowLabel(stats.sessions, statYear, statUnit) : "52-week"} high (closes)`, stats ? fmt(stats.high, stats.high < 20 ? 4 : 2) : "–", stats ? `${signedPct(stats.fromHigh)} from it${stats.highDay !== "now" ? ` · ${stats.highDay}` : " · today"}` : "", "The highest daily close of the past year, and how far the price is below it."],
                              [`${stats ? yearWindowLabel(stats.sessions, statYear, statUnit) : "52-week"} low (closes)`, stats ? fmt(stats.low, stats.low < 20 ? 4 : 2) : "–", stats ? `${signedPct(stats.fromLow)} above it${stats.lowDay !== "now" ? ` · ${stats.lowDay}` : " · today"}` : "", "The lowest daily close of the past year, and how far the price is above it."],
                              ["Against its 20-day average", signedPct(stats?.vs20), "average close", "How far the price is above (+) or below (−) the average close of the last 20 sessions."],
                              ["Against its 50-day average", signedPct(stats?.vs50), "average close", "How far the price is above (+) or below (−) the average close of the last 50 sessions."],
                              ["Against its 200-day average", signedPct(stats?.vs200), "average close", "How far the price is above (+) or below (−) the average close of the last 200 sessions."],
                              ["Typical daily swing", stats?.atr != null ? `${(stats.atr * 100).toFixed(2)}%` : "–", stats?.atr != null && stats.last > 0 ? `about ${fmt(stats.atr * stats.last, stats.last < 20 ? 4 : 2)} a day` : "typical daily range", "The average true range over 14 days (ATR): how much the price usually moves in a day."],
                            ] as const).map(([label, value, note, hover]) => (
                              <div key={label} className="min-w-0 bg-surface px-3 py-2" title={hover}>
                                <dt className="text-[11px] uppercase tracking-wider text-muted">{label}</dt>
                                <dd className="font-mono text-sm">{value}</dd>
                                <dd className="truncate text-[11px] text-muted">{note}</dd>
                              </div>
                            ))}
                          </dl>
                          {stats ? (
                            <p className="text-[11px] text-muted" data-range-source>
                              From {stats.sessions < statYear ? `${stats.sessions} ${statUnit}s (less than a year of history)` : `the last ${statYear} daily closes`} to {stats.day}{livePrice != null ? ", measured from the live price" : ""}. {rangeSourceText({ source: seriesHere?.source, olderFrom: seriesHere?.olderFrom, loading: false, hasStats: true })} {selected.kind === "fx" ? "A currency's daily close is its price at the start of that day, not the end." : "Descriptions only; none of these is a tested signal."}
                            </p>
                          ) : (
                            <p className="text-[11px] text-muted" data-range-source>{rangeSourceText({ loading: loadingSeries, error: seriesError, hasStats: false })}</p>
                          )}

                          <div>
                            <KeyStats market={selected} price={headPrice} isFund={(seriesHere?.meta?.type ?? "").toUpperCase() === "ETF"} />
                          </div>
                        </section>
                      ) : block === "lead" ? (
                        <TickerStrip
                          part="lead"
                          market={selected}
                          bars={seriesHere?.bars ?? []}
                          meta={seriesHere?.meta}
                          livePrice={livePrice}
                          liveAt={headPrint?.asOf ?? null}
                          profile={tickerProfile}
                          compare={compare?.id ?? null}
                          onCompare={(typed) => {
                            const id = typed ? compareIdOf(typed, selected.kind) : null;
                            setCompare(id && id !== selected.id ? { id, kind: selected.kind } : null);
                          }}
                          compareState={compareSeries}
                        />
                      ) : block === "heading" ? (
                        <>
                        {/* models5 stage B: "Where prices are heading" (direction only from a passed test, the conformal range of stage A, the swing forecast, the market state). */}
                        {selected.kind === "equity" && !fundHere && (
                          <div className="mb-4">
                            <Suspense fallback={null}><HeadingBlock symbol={selected.symbol} rangeAbove /></Suspense>
                          </div>
                        )}
                        </>
                      ) : block === "growth" ? (
                        <>
                        {/* under10all: the growth card's top line and one line of figures, visible without changing tab (stocks only; a fund has no revenue). */}
                        {selected.kind === "equity" && !fundHere && (
                          <div className="mb-4">
                            <Suspense fallback={null}><GrowthCardSummary symbol={selected.symbol} name={selected.name} /></Suspense>
                          </div>
                        )}
                        </>
                      ) : block === "related" ? (
                        <>
                        {selected.kind === "equity" && tickerProfile && (tickerProfile.peers.length > 0 || tickerProfile.sectorFund) && (
                          <div className="mb-4">
                            <RelatedTickers profile={tickerProfile} onOpen={(m) => openMarket({ ...m, price: 0, change: 0 })} />
                          </div>
                        )}
                        </>
                      ) : null}
                    </Fragment>
                  ))}
                  {/* UI round 5: the market page's facts in tabs (each with its source and time on its card); every panel
                      stays loaded, "Everything" shows them all in order. */}
                  <PageTabs
                    param="mt"
                    label={`${selected.symbol}: parts of this page`}
                    fallback="signals"
                    tabs={[
                      { key: "signals", label: "Signals and tests" },
                      { key: "company", label: selected.kind === "crypto" ? "The coin" : selected.kind === "equity" ? (fundHere ? "The fund" : "Company and events") : "What moves it" },
                      ...(selected.kind === "equity" ? [{ key: "flows" as const, label: "Flows, options, politicians" }] : []),
                      { key: "context", label: "Context and news" },
                    ]}
                    panels={{
                      signals: (
                        <>
                          <div className="mb-4">
                            <MarketCard
                              market={{ id: selected.id, symbol: selected.symbol, name: selected.name, kind: selected.kind }}
                              variant="full"
                              as="h2"
                              held={holdings.some((h) => h.id === selected.id)}
                              portfolio={portfolio}
                              asOf={series && series.id === selected.id && series.bars.length ? new Date(series.bars[series.bars.length - 1].t).toISOString().slice(0, 10) : null}
                              onGo={(to) => setTab(to)}
                            />
                          </div>
                          <div className="mb-4 empty:hidden"><Suspense fallback={null}><BigMoveLine id={selected.id} /></Suspense></div>
                          {selected.kind === "equity" && (<div className="mb-4 empty:hidden"><Suspense fallback={null}><RiskStripFor symbol={selected.symbol} /></Suspense></div>)}
                          {selected.kind === "equity" && selected.symbol !== "SPY" && (<Fold inset lazy open={jumpedToday(seriesHere?.bars) || undefined} key={`beside-${selected.symbol}`} summary="Its big one-day rises and what we found beside them" hint="or that we found nothing" className="mb-4"><Suspense fallback={<p className="text-muted">Loading…</p>}><BesideRisesTable symbol={selected.symbol} /></Suspense></Fold>)}
                          {selected.kind === "equity" && selected.symbol !== "SPY" && (<Fold inset lazy key={`falls-${selected.symbol}`} summary="What it did in past market falls" hint="against SPY, and how long it took to come back" className="mb-4"><Suspense fallback={<p className="text-muted">Loading…</p>}><PastFallsTable symbol={selected.symbol} /></Suspense></Fold>)}
                          {selected.kind === "equity" && selected.symbol !== "SPY" && (<Fold inset lazy key={`accounts-${selected.symbol}`} summary="Its accounts beside past long winners" hint="and how often the same accounts led nowhere" className="mb-4"><Suspense fallback={<p className="text-muted">Loading…</p>}><OwnAccountsTable symbol={selected.symbol} /></Suspense></Fold>)}
                          {selected.kind === "equity" && (<div className="mb-4 empty:hidden"><Suspense fallback={null}><EvidenceBlock symbol={selected.symbol} /></Suspense></div>)}
                          {selected.kind === "equity" && <StockCatalystIds symbol={selected.symbol} />}
                          {selected.kind === "equity" && (<div className="mb-4 empty:hidden"><Suspense fallback={null}><SmallDealsBlock symbol={selected.symbol} /></Suspense></div>)}
                          {selected.kind === "equity" && (<div className="mb-4 empty:hidden"><Suspense fallback={null}><FundLine symbol={selected.symbol} /></Suspense></div>)}
                          {/* tabs38: on a phone "What people are saying" (two untested scores and their stories) starts closed as one
                              line: it was 2,688 px of markets:stock's 16,447 px (live check 51513720952). A computer shows it whole. */}
                          <PhoneFold holds="what people are saying (experts and media; untested)" className="mb-4"><div className="empty:hidden"><Suspense fallback={null}><SayingBlock symbol={selected.symbol} kind={selected.kind} name={selected.name} /></Suspense></div></PhoneFold>
                          {selected.kind !== "equity" && (<div className="mb-4 empty:hidden"><Suspense fallback={null}><OneHere key={selected.id} id={selected.id} kind={selected.kind} /></Suspense></div>)}
                          {selected.kind !== "fx" && (<div className="mb-4"><Suspense fallback={null}><BreakoutChecklist id={selected.id} kind={selected.kind} name={selected.name} /></Suspense></div>)}
                          {status && (
                            <Fold inset summary="Where it stands against its trend line (a description, not a tested rule)" className="mt-4">
                              <StatusStrip status={{ ...status, checks: status.checks.filter((check) => check.id !== "entry") }} price={livePrice ?? seriesHere?.price ?? null} format={(n) => fmt(n, n < 20 ? 4 : 2)} />
                            </Fold>
                          )}
                          {seriesHere && (
                            <Fold inset summary="Trend readings (descriptions; none told direction)" className="mt-3">
                              <TrendNote bars={seriesHere.bars} kind={seriesHere.kind} />
                            </Fold>
                          )}
                        </>
                      ),
                      company: (
                        <>
                          {/* A fund (Yahoo calls it an ETF) has no earnings, filings, insiders, analysts' targets or company
                              dates: those cards only said "–" for it (tabs upgrade 2026-12-07), so a fund's page skips them. */}
                          {fundHere && (
                            <p className="mb-4 rounded-lg border border-border bg-bg px-3 py-2 text-sm text-muted">
                              {selected.symbol} is a fund, so this page leaves out the company cards (earnings, analysts&apos; price targets, filings, insiders and company dates); its options and after-hours trading are under Flows, its backdrop under Context and news. Fund type from Yahoo&apos;s chart answer.
                            </p>
                          )}
                          {selected.kind === "equity" && !fundHere && (
                            <div className="mb-4">
                              <StockCatalystsCard symbol={selected.symbol} />
                            </div>
                          )}
                          {selected.kind === "equity" && !fundHere && (
                            <div className="mb-4">
                              <Suspense fallback={<PartLoading name="Catalyst timeline" />}><CatalystTimelineCard symbol={selected.symbol} /></Suspense>
                            </div>
                          )}
                          {selected.kind === "equity" && !fundHere && (
                            <div className="mb-4">
                              <PriceTarget symbol={selected.symbol} price={headPrice} />
                            </div>
                          )}
                          {/* A coin has no earnings: its page leads with order flow, supply and demand, tech catalysts and the network (coin-desk.tsx). */}
                          {selected.kind === "crypto" ? (
                            <>
                              <div className="mb-4"><CoinDrivers id={selected.id} name={selected.name} /></div>
                              <div className="mb-4"><CoinDesk id={selected.id} name={selected.name} /></div>
                              <div className="mb-4"><CoinDevCard id={selected.id} name={selected.name} /></div>
                            </>
                          ) : (
                            fundHere ? null : <div className="mb-4">{selected.kind === "equity" ? <EarningsOutlook symbol={selected.symbol} /> : <NoEarnings kind={selected.kind} />}</div>
                          )}
                          {/* under10all: the whole growth card (the Under $10 card) for any stock with SEC quarters. */}
                          {selected.kind === "equity" && !fundHere && (
                            <div className="mb-4">
                              <Suspense fallback={null}><GrowthCardFor symbol={selected.symbol} name={selected.name} price={headPrice} /></Suspense>
                            </div>
                          )}
                          {selected.kind === "equity" && !fundHere && (
                            <div className="mb-4">
                              <StockFactsCard symbol={selected.symbol} />
                            </div>
                          )}
                          {/* shortages B: the commodities this company (or fund) is listed under, with how its shares have moved with each; nothing when it is in no list. */}
                          {selected.kind === "equity" && (
                            <Suspense fallback={null}><div className="mb-4 empty:hidden"><CommodityExposure symbol={selected.symbol} /></div></Suspense>
                          )}
                          {selected.kind === "equity" && (
                            <>
                              {!fundHere && (
                                <>
                                  <Suspense fallback={null}><div className="mb-4 empty:hidden"><ValueBlock symbol={selected.symbol} /></div></Suspense>
                                  <div className="mb-4">
                                    <CompanyFundamentals symbol={selected.symbol} price={headPrice} />
                                  </div>
                                  <div className="mb-4">
                                    <InsiderFilings symbol={selected.symbol} />
                                  </div>
                                  <div className="mb-4">
                                    <FilingsPanel symbol={selected.symbol} />
                                  </div>
                                </>
                              )}
                              <div className="mb-4">
                                <AttentionCard symbol={selected.symbol} name={selected.name} />
                              </div>
                            </>
                          )}
                          {(selected.kind === "futures" || selected.kind === "fx") && (
                            <div className="mb-4">
                              <WhatMoves id={selected.id} kind={selected.kind} feed={selected.feed ?? null} />
                            </div>
                          )}
                        </>
                      ),
                      flows: (
                        <>
                          {selected.kind === "equity" && (
                            <div className="mb-4">
                              <Suspense fallback={null}><StockSqueezeCard symbol={selected.symbol} /></Suspense>
                            </div>
                          )}
                          {selected.kind === "equity" && (
                            <div className="mb-4">
                              <Suspense fallback={null}><StockAfterHoursCard symbol={selected.symbol} /></Suspense>
                              <Suspense fallback={null}><StockDriversCard symbol={selected.symbol} bars={series && series.id === selected.id ? series.bars : null} /></Suspense>
                            </div>
                          )}
                          {selected.kind === "equity" && (
                            <>
                              <div className="mb-4">
                                <ImpliedMove symbol={selected.symbol} price={headPrice} />
                              </div>
                              <Suspense fallback={null}><OptionsChain symbol={selected.symbol} /></Suspense>
                              <OptionsFlowCard symbol={selected.symbol} />
                              <Suspense fallback={null}><OptionsCardPanel symbol={selected.symbol} /></Suspense>
                              <OptionsLeanCard symbol={selected.symbol} />
                              <SentimentCard symbol={selected.symbol} />
                              <div className="mb-4">
                                <CongressLine symbol={selected.symbol} />
                              </div>
                            </>
                          )}
                        </>
                      ),
                      context: (
                        <>
                          <div className="mb-4">
                            <AssetContext symbol={selected.symbol} kind={selected.kind} name={selected.name} price={headPrice} id={selected.id} streamId={selected.kind === "crypto" ? selected.id : (selected.feed ?? selected.id)} closes={chartCloses} volumes={chartVolumes} splitDays={chartSplitDays} />
                          </div>
                          {news && <NewsLean news={news} change20={signal?.change20 ?? null} />}
                          <AssetNews symbol={selected.symbol} kind={selected.kind} onFlags={setNewsFlags} />
                        </>
                      ),
                    }}
                  />
                  {selected.kind === "fx" && (
                    <p className="mt-3 text-xs text-muted">FX quotes are spot levels. Change may cover only the current trading day.</p>
                  )}
                  {selected.kind === "futures" && (
                    <p className="mt-3 text-xs text-muted">{futuresPageNote(selected.id)}</p>
                  )}
                </>
              )}
            </section>
          </div>
        )}
        </>)}
        {/* Live stays mounted once opened, hidden on other tabs, so its connections survive a tab switch (audit M23). */}
        {liveSeen && (
          <div hidden={tab !== "live" || shell}>
            <Suspense fallback={<PartLoading name="Live movers" rows={8} screen />}><LiveMonitorPage onOpen={openFromLive} after={<LiveSweep2Card />} /></Suspense>
          </div>
        )}
        </div>
        {!shell && <RelatedRow tab={tab} />}
        <BackToTop />
        </main>
        <AppFooter onSources={() => go("sources")} />
      </div>

      {/* The phone's bar: the four places most visits are for, and everything else one tap away under More. */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {PRIMARY.map(({ id, label, Icon }) => {
            const on = menuIdOf(tab) === id && !moreOpen;
            return (
              <li key={id}>
                <button type="button" onClick={() => go(familyTarget(id, recent))} aria-current={on ? "page" : undefined} className={`flex h-16 w-full flex-col items-center justify-center gap-1 text-xs ${on ? "font-semibold text-primary" : "text-muted hover:text-fg"}`}>
                  <span className={`grid h-7 w-12 place-items-center rounded-full ${on ? "bg-primary/15" : ""}`}><Icon size={19} aria-hidden="true" /></span>
                  {label}
                </button>
              </li>
            );
          })}
          <li>
            <button type="button" onClick={() => setMoreOpen((open) => !open)} aria-expanded={moreOpen} aria-controls="more-sheet" className={`flex h-16 w-full flex-col items-center justify-center gap-1 text-xs ${moreOpen || !PRIMARY.some((item) => item.id === menuIdOf(tab)) ? "font-semibold text-primary" : "text-muted hover:text-fg"}`}>
              <span className={`grid h-7 w-12 place-items-center rounded-full ${moreOpen || !PRIMARY.some((item) => item.id === menuIdOf(tab)) ? "bg-primary/15" : ""}`}>{moreOpen ? <X size={19} aria-hidden="true" /> : <LayoutGrid size={19} aria-hidden="true" />}</span>
              {!moreOpen && !PRIMARY.some((item) => item.id === menuIdOf(tab)) ? (() => {
                // tabs35: a short name chosen per page (bar-label.ts) instead of the page's own name cut mid-word ("Swing s…").
                const page = NAV.flatMap((group) => group.items).find((item) => item.id === tab);
                return page ? <span className="max-w-full truncate px-1" title={page.label}><span aria-hidden="true">{barLabel(page.id, page.label)}</span><span className="sr-only">{page.label}, more pages</span></span> : "More";
              })() : "More"}
            </button>
          </li>
        </ul>
      </nav>
      {moreOpen && (
        <div className="fixed inset-0 z-20 lg:hidden">
          <button type="button" aria-label="Close the list of pages" onClick={() => setMoreOpen(false)} className="absolute inset-0 bg-bg/70 backdrop-blur-sm" />
          <div id="more-sheet" role="dialog" aria-label="Every page" className="absolute inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] max-h-[75vh] overflow-y-auto rounded-t-2xl border-t border-border bg-surface px-4 pb-4">
            {/* Type to narrow the list; pinned and recent pages sit on top, one tap each. */}
            <div className="sticky top-0 z-10 -mx-4 border-b border-border bg-surface px-4 pb-2 pt-3">
              <button type="button" onClick={() => { setMoreOpen(false); openPalette(); }} className="relative flex h-11 w-full items-center rounded-xl border border-border bg-bg pl-9 pr-3 text-left text-muted">
                <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                Search pages, markets, sections, tests…
              </button>
              <StartPageButton tab={tab} wide={false} />
              {pinnedItems.length + recentPhone.length > 0 && (
                <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
                  {[...pinnedItems, ...recentPhone].map((item) => (
                    <button key={item.id} type="button" onClick={() => go(item.id as Tab)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-bg px-3 text-sm">
                      {pins.includes(item.id) ? <Pin size={12} aria-hidden="true" className="fill-current text-primary" /> : <Clock size={12} aria-hidden="true" className="text-muted" />}
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {(MENU.map((group) => ({ ...group, label: group.label || "Start" })) as Array<{ label: string; items: Array<{ id: Tab; label: string; hint: string; section?: string }> }>).map((group) => (
              <section key={group.label} className="py-2">
                <h2 className={`px-1 pb-1.5 text-sm font-semibold ${here && (here.label || "Start") === group.label ? "text-primary" : "text-fg/90"}`}>{group.label}</h2>
                <div className="grid grid-cols-2 gap-1.5">
                  {group.items.map((item) => (
                    <button
                      key={`${item.id}|${item.section ?? ""}`}
                      type="button"
                      onClick={() => go(familyTarget(item.id, recent))}
                      aria-current={menuIdOf(tab) === item.id && !item.section ? "page" : undefined}
                      className={`min-h-14 rounded-xl border px-3 py-2 text-left ${menuIdOf(tab) === item.id && !item.section ? "border-2 border-primary bg-primary/10" : "border-border bg-bg hover:bg-surface-2"}`}
                    >
                      <span className={`block text-sm ${menuIdOf(tab) === item.id && !item.section ? "font-semibold text-primary" : "font-medium"}`}>
                        {menuIdOf(tab) === item.id && !item.section ? <span className="sr-only">Current page: </span> : null}
                        {item.id === "markets" && selected && !item.section ? `${selected.symbol} page` : item.label}
                      </span>
                      <span className="block text-xs leading-snug text-muted">{item.hint}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            <div className="mt-2 rounded-xl border border-border bg-bg px-4 py-3">
              {/* The header's checks, for a phone whose header is only the search and this menu. */}
              <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-border pb-2">
                <span className="status-chip" suppressHydrationWarning>
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${marketClock(Date.now()).open ? "bg-up" : "bg-muted"}`} />
                  {marketClock(Date.now()).label} · {marketClock(Date.now()).detail}
                </span>
                <HealthDot onOpen={() => pickEntry({ tab: "report", anchor: "daily-check" })} />
                <button type="button" onClick={() => void refresh()} className="status-chip ml-auto min-h-11">
                  <RefreshCw size={14} aria-hidden="true" className={busy ? "animate-spin" : ""} /> Refresh
                </button>
              </div>
              {feeds}
            </div>
          </div>
        </div>
      )}
    </div>
    </PageViewsProvider>
    </DeskLayoutProvider>
  );
}

/** A market's name for the breadcrumb and browser tab: "AAPL · Apple Inc.", or just "AAPL" when no name is known. */
function marketTitle(m: { symbol: string; name: string }): string {
  const name = fundLabel(m.symbol, m.name).trim();
  return name && name.toUpperCase() !== m.symbol.toUpperCase() ? `${m.symbol} · ${name}` : m.symbol;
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

// The pages and their groups live in src/lib/nav.ts (round 4), with the aliases old and guessed addresses route by.
/** The phone's bottom bar. Everything else is under More. */
// tabs1: Kalshi and Polymarket are one Bets tab and Holdings is part of My desk, so the bar shows the families and the
// "Start here" trio (Today, What to buy, My desk); each entry is current on any part of its family.
const SIDEBAR = sidebarGroups();
const PRIMARY: Array<{ id: Tab; label: string; Icon: typeof Sun }> = [
  { id: "today", label: "Today", Icon: Sun },
  { id: "buy", label: "Buy", Icon: Gauge },
  { id: "kalshi", label: "Bets", Icon: Target },
  { id: "desk", label: "My desk", Icon: Wallet },
];
/**
 * Pages whose own component opens straight into a card, without a page title: the desk draws the shared PageHeader
 * for them (UI/UX round 2, 2026-12-07), with one plain line on what the page shows. A page that draws its own title
 * is not listed here.
 */
/** Pages where the desk itself draws the sub-tab bar (nav2), right under the page header; the others place it inside their own component. */
const DESK_BAR: ReadonlySet<Tab> = new Set<Tab>(["cheap", "exploder", "options", "events", "swing", "buy", "spikes", "dividends", "deals"]);
const DESK_HEADED: Partial<Record<Tab, string>> = {
  catalysts: "Upcoming company events, what history says about each kind of event, the last 72 hours, and past price explosions with what came before them. Size records, not directions; not advice.",
  cheap: "US stocks from $1 to under $10: which ones tend to jump, and what is moving them.",
  exploder: "Stocks, coins and other assets flagged for likely big moves either way, and what the tests say about each flag.",
  spikes: "Stocks that traded far more than usual at the last close, and what history says about days like that.",
  buy: "Every market's top rows from the best model the site has, ranked, each with its live record and an untested or passed badge. Firm wording only after a registered test has passed.",
  deals: "Strategic investments and share sales in small companies priced $0.01 to $5, from their own SEC filings. Each deal's pluses and minuses, with the sentence behind each. Not tested yet, and not advice.",
  undervalued: "Every US-listed stock with enough stored figures, ranked cheap on valuation, quality, momentum and context, each with one verdict: BUY or NOT A BUY, and why. Not tested yet, and not advice.",
  dividends: "Which stocks and funds pay the most in dividends, and which have made their holders the most money. Past payments and prices, described: not a tested signal, and not advice.",
  swing: "One combined ranking of swing candidates, twelve strategy families and five scored setups, each with its record after costs. None has passed a test yet: a watch list with a live record, not picks.",
  funds: "The US stocks that large managers hold, from the reports they must file each quarter. Always old: up to 45 days late. A description, not advice.",
  options: "Big and unusual option trades, and the option chain for any stock.",
  congress: "What House members disclosed buying and selling, and when.",
  events: "Headlines as they land: press releases, regulators, markets and crypto news, tagged by ticker.",
  picks: "One learned score for every stock, re-fitted each month.",
};

/** How much a figure has earned: scored on unseen history, scored and found empty, or still waiting. */
function Badge({ tone, children }: { tone: "scored" | "none" | "pending"; children: ReactNode }) {
  return <Pill tone={tone === "scored" ? "up" : tone === "pending" ? "accent" : "muted"} dot>{children}</Pill>;
}

/** The recommendation field: what the scored evidence supports, and why. */
function Recommend({ rec, compact = false, label = "Recommendation" }: { rec: Recommendation; compact?: boolean; /** The small heading; the bet tabs say "What the record says" (tabs upgrade 2026-12-07: no advice wording). */ label?: string }) {
  const edge = rec.tone === "act" ? "border-primary/50" : rec.tone === "caution" ? "border-down/50" : "border-border";
  const mark = rec.tone === "act" ? "text-primary" : rec.tone === "caution" ? "text-down" : "text-muted";
  const reasons = (
    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-muted">
      {rec.why.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
  return (
    <div className={`${compact ? "mt-2" : "mt-4"} rounded-xl border ${edge} bg-surface-2 ${compact ? "px-3 py-2" : "p-4"}`}>
      <p className="flex flex-wrap items-center gap-2">
        <span className={`text-xs font-semibold uppercase tracking-wider ${mark}`}>{label}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold uppercase tracking-wider ${edge} ${mark}`}>{rec.headline}</span>
      </p>
      <p className={`mt-1 ${compact ? "text-sm" : "text-base"}`}>{rec.text}</p>
      {compact ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-primary">Why</summary>
          {reasons}
        </details>
      ) : (
        <>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-muted">Why</p>
          {reasons}
        </>
      )}
    </div>
  );
}

function Card({ title, badge, action, onAction, children }: { title: string; badge?: ReactNode; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <Panel className="flex flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="min-w-0 text-base font-semibold tracking-tight">{title}</h2>
        {badge}
      </div>
      <div className="min-w-0 flex-1 px-4 py-3">{children}</div>
      {action && onAction && <PanelLink onClick={onAction}>{action}</PanelLink>}
    </Panel>
  );
}

function QuoteRow({ symbol, name, price, change, onClick, asOf, now, stream, sinceLastTrade }: { /** Quote.sinceLastTrade: the change is not the day's (e2e14). */ sinceLastTrade?: true; symbol: string; name: string; price: number | null; change: number | null; onClick: () => void; /** When the print is from (ms), so a Friday close does not read as today's (audit upgrade). */ asOf?: number | null; now?: number; /** A market the board does not carry: its streamed price while on screen (realtime A), in place of a dash. */ stream?: { id: string; kind: "equity" | "crypto" } | null }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left hover:text-primary">
        <span className="min-w-0 truncate">
          <span className="font-mono text-sm">{symbol}</span>
          <span className="ml-2 text-xs text-muted">{fundLabel(symbol, name)}</span>
        </span>
        <span className="shrink-0 text-right font-mono text-xs">
          {price ? fmt(price, price < 20 ? 4 : 2) : ""}
          {change != null && price ? <span className={`ml-2 ${change >= 0 ? "text-up" : "text-down"}`}><span aria-hidden="true" className="text-[0.75em]">{arrowOf(change)} </span>{pct(change)}</span> : null}
          {sinceLastTrade && price ? <span className="block text-[11px] text-muted" title={SINCE_LAST_TRADE.title}>{SINCE_LAST_TRADE.text}</span> : null}
          {!price && (stream ? <NowCell id={stream.id} kind={stream.kind} /> : "–")}
          {now != null && price ? <span className="block text-[11px] text-muted" suppressHydrationWarning>{printAge(asOf, now, asOf != null && now - asOf < STREAM_LIVE_MS)}</span> : null}
        </span>
      </button>
    </li>
  );
}

function Today({
  board,
  boardError,
  boardNote,
  signals,
  record,
  recordFailed,
  screener,
  nfl,
  macro,
  catalysts,
  pulse,
  context,
  watch,
  plays,
  onGo,
  onOpen,
  spyBars,
  btcBars,
  top,
  more,
}: {
  /**
   * The page's main cards on the dashboard grid (UI round 5), in order: what the tested rule holds, open buying windows
   * (round 4: second), what changed since the close, then where your holdings and watchlist stand.
   */
  top: ReactNode;
  /** Everything else Today used to stack in full: each a folded row with a link to the page that carries it. */
  more: Array<{ title: string; line: string; tab: Tab; body: ReactNode }>;
  /** Daily closes already loaded for the market strip's 50-day state. */
  spyBars: Series["bars"] | null;
  btcBars: Series["bars"] | null;
  plays: PlaysResult | null;
  board: Quote[] | null;
  /** Why the price board did not load (clientwatch: shown instead of "Loading prices…" for good). */
  boardError?: string | null;
  /** tabs33: the failed price board's line with Try again, drawn in place of the five tiles. */
  boardNote?: ReactNode;
  /** tabs33: "Signals today", drawn under the heading. */
  signals?: ReactNode;
  record: RecordResult | null;
  /** Why the track record did not load (clientwatch). */
  recordFailed?: string | null;
  screener: ScreenerResult | null;
  nfl: NflBoard | null;
  macro: MacroReading[] | null;
  catalysts: Catalyst[] | null;
  pulse: BtcPulse | null;
  context: ContextCard[] | null;
  watch: WatchItem[];
  onGo: (tab: Tab) => void;
  onOpen: (quote: Quote) => void;
}) {
  const track = useTrackRecord();
  const now = useNow();
  const rec = record?.record ?? null;
  const levels = rec ? [...rec.entry, ...rec.exit] : [];
  // Every kind of estimate, counted on the server (audit M4).
  const graded = rec ? (rec.kinds ?? []).reduce((sum, row) => sum + row.graded, 0) : 0;
  const waiting = rec ? (rec.kinds ?? []).reduce((sum, row) => sum + row.waiting, 0) : 0;
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(0)}%` : "—");

  // A stock's move from Friday must not rank beside a coin's move from this morning (audit M5): a quote other than a
  // coin's counts only when it is from the newest session (today's once it has opened, else the last closed one).
  const sessionStart = (() => {
    const day = isMarketOpen(now) ? newYorkNow(now).day : lastClosedSession(now, 0);
    return Date.parse(`${day}T00:00:00Z`);
  })();
  const fresh = [...(board ?? [])]
    .filter((quote) => quote.price && Number.isFinite(quote.change) && (quote.kind === "crypto" || (quote.asOf != null && quote.asOf >= sessionStart)))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  // Split by kind, so a 0.4% currency move does not crowd out stocks and coins (audit upgrade).
  const moverGroups: Array<[string, Quote[]]> = [
    ["Stocks and funds", fresh.filter((quote) => quote.kind === "equity").slice(0, 4)],
    ["Coins", fresh.filter((quote) => quote.kind === "crypto").slice(0, 3)],
    ["Futures and currencies", fresh.filter((quote) => quote.kind === "futures" || quote.kind === "fx").slice(0, 3)],
  ];
  const [moverKind, setMoverKind] = useState(0);
  // The market strip: five yardsticks from the board, each with its 50-day state where its daily closes are loaded.
  const above50 = (bars: Series["bars"] | null, price: number | null) => {
    const closes = (bars ?? []).map((bar) => bar.c).filter((c) => Number.isFinite(c) && c > 0);
    if (closes.length < 50 || price == null || !(price > 0)) return null;
    const line = closes.slice(-50).reduce((a, b) => a + b, 0) / 50;
    return price / line - 1;
  };
  const strip = ([
    // Round 3: a fund's price under an index's name read wrong (SPY trades near 700, the index near 7,000).
    ["SPY", "S&P 500 fund · SPY", spyBars],
    ["QQQ", "Nasdaq 100 fund · QQQ", null],
    ["BTC-USD", "Bitcoin", btcBars],
    ["ZN=F", "10-year note", null],
    ["DXY", "Dollar", null],
  ] as const).map(([id, label, bars]) => {
    const quote = board?.find((row) => row.id === id) ?? null;
    return { id, label, quote, vs50: bars ? above50(bars, quote?.price ?? null) : null, hasBars: bars != null };
  });
  // tabs29: what the markets are doing, in a sentence, from the same tiles and the same newest-session movers.
  const todayText = todayLead(
    strip.filter((x) => (x.id === "SPY" || x.id === "BTC-USD") && x.quote && x.quote.price > 0).map((x) => ({ name: x.id === "SPY" ? "The S&P 500 fund (SPY)" : "Bitcoin over 24 h", change: x.quote!.change, vs50: x.vs50 })),
    moverGroups[0][1][0] ?? null,
    moverGroups[1][1][0] ?? null,
  );
  const btcLive = board?.find((quote) => quote.id === "BTC-USD")?.price ?? pulse?.last ?? null;
  const left = pulse ? Math.round((Date.parse(pulse.settle) - now) / 1000) : null;
  const est = pulse?.model && btcLive != null && left != null && left > 0 ? estimateBtc(pulse.model, pulse.line, btcLive, left) : null;

  const scan = screener?.board ?? null;
  const surges = scan ? scan.rows.filter((row) => row.surge || row.plunge).sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0)).slice(0, 5) : [];
  const games = (nfl?.games ?? []).filter((game) => game.state === "pre").slice(0, 3);
  const statesOn = (macro ?? []).flatMap((reading) => reading.states.filter((state) => state.on).map((state) => state.label));
  const soon = (catalysts ?? []).slice(0, 5);
  // tabs1 stage A: cards with nothing to say today fold into one "Quiet today" line (src/lib/quiet-today.ts).
  const quiet = quietCards({ watch: watch.length, games: nfl ? games.length : null, statesOn: macro ? statesOn.length : null, soon: catalysts ? soon.length : null });
  const [showQuiet, setShowQuiet] = useState(false);
  const isQuiet = (id: string) => !showQuiet && quiet.some((c) => c.id === id);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Today</h1>
        {/* tabs33: the lead's place is held only while the board is being read; once it has answered (or failed) with no
            sentence to give, the held place was an empty band under the heading. */}
        <TabLead className="mt-1" hold={!board && !boardError} text={todayText} />
      </div>

      {signals ? <div className="[&>section]:mb-0">{signals}</div> : null}

      {/* nextlevel bet 1 (proof builder, 2026-12-14): the 3-line "What holds up" strip leads Today (owner yes). */}
      <ProofStrip />

      {/* tabs33: a failed board drew five tiles of bare dashes and "not on the board"; it says so once, with Try again. */}
      {boardNote ?? <ul aria-label="Market strip" className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-border bg-border sm:grid-cols-3 lg:grid-cols-5 max-sm:[&>li:last-child]:col-span-2">
        {strip.map((item) => {
          const has = !!item.quote && item.quote.price > 0;
          // tabs29: every tile says how old its price is. SPY's and Bitcoin's showed the 50-day state in its place; they
          // now carry both, and the 50-day line keeps its place until the daily closes are read.
          const age = item.quote ? printAge(item.quote.asOf, now) : "not on the board";
          const with50 = item.id === "SPY" || item.id === "BTC-USD";
          const line50 = item.hasBars ? (item.vs50 == null ? "50-day: –" : `${item.vs50 >= 0 ? "Above" : "Below"} 50-day ${signedPct(item.vs50)}`) : "\u00a0";
          const full = `${item.hasBars && item.vs50 != null ? `${item.vs50 >= 0 ? "above" : "below"} its 50-day average (${signedPct(item.vs50)}); ` : ""}${age}`;
          // tabs33: a board that answered without this market drew three rows of dashes; the tile says it in one line.
          if (board && !has) {
            return (
              <li key={item.id} className="min-w-0 bg-surface px-3 py-2.5" data-tile-missing="">
                <span className="t-label block truncate">{item.label}</span>
                <span className="mt-1 block text-xs text-muted">No price on the board just now</span>
              </li>
            );
          }
          return (
            <li key={item.id} className="min-w-0 bg-surface">
              <button type="button" disabled={!item.quote} onClick={() => item.quote && onOpen(item.quote)} title={`${item.label}: ${full}`} className="block w-full px-3 py-2.5 text-left transition-colors hover:bg-surface-2 disabled:hover:bg-surface">
                <span className="t-label block truncate">{item.label}</span>
                <span className="mt-0.5 flex items-baseline justify-between gap-2 whitespace-nowrap">
                  <span className="num text-base font-semibold">{has ? fmt(item.quote!.price, item.quote!.price < 20 ? 4 : 2) : "–"}</span>
                  <span className={`num text-xs ${!has ? "text-muted" : item.quote!.change >= 0 ? "text-up" : "text-down"}`}>{has ? <><span aria-hidden="true" className="text-[0.75em]">{arrowOf(item.quote!.change)} </span>{changeText(item.quote!.id, item.quote!.price, item.quote!.change, pct)}</> : "–"}</span>
                </span>
                {has && item.quote!.sinceLastTrade ? <span className="block truncate text-xs text-muted" title={SINCE_LAST_TRADE.title}>{SINCE_LAST_TRADE.text}</span> : null}
                <DaySpark symbol={item.id === "DXY" ? "DX-Y.NYB" : item.id} w={72} h={16} />
                {with50 ? <span className="block truncate text-xs text-muted">{line50}</span> : null}
                <span className="block truncate text-xs text-muted" suppressHydrationWarning>{age}</span>
              </button>
            </li>
          );
        })}
      </ul>}

      <ViewBar />
      <DeskGrid tab="today">
      {top}

      <View k="around" className="desk-full pt-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Around the desk</h2>
        <p className="mt-0.5 text-sm text-muted">A green badge means a figure was scored on history it was not built on; grey means it was scored and showed nothing.</p>
        {quietLine(quiet) ? (
          <p className="mt-2 text-sm text-muted">
            {showQuiet ? `${quiet.length} quiet card${quiet.length === 1 ? "" : "s"} shown below.` : quietLine(quiet)}{" "}
            <button type="button" onClick={() => setShowQuiet((v) => !v)} className="min-h-11 text-primary underline underline-offset-2 sm:min-h-0">
              {showQuiet ? "Fold them again" : "Show them"}
            </button>
          </p>
        ) : null}
      </View>
        <DeskCard tab="today" id="record" title="Track record" span={4} pinnable={false}>
        <Card title="Track record" badge={<Badge tone={graded ? "scored" : "pending"}>{graded ? "Graded live" : "Filling in"}</Badge>} action="See the full record" onAction={() => onGo("record")}>
          {!record && <p className="text-sm text-muted">{recordFailed ?? "Loading…"}</p>}
          {record && !rec && <p className="text-sm text-down">No database is attached, so nothing is being recorded.</p>}
          {rec && (
            <>
              <p className="font-mono text-3xl tracking-tight text-primary">{graded.toLocaleString("en-US")}</p>
              <p className="text-sm">estimates graded, {waiting.toLocaleString("en-US")} waiting on their outcome.</p>
              <ul className="mt-3 space-y-1 font-mono text-xs text-muted">
                <li>Bitcoin side called right: {share(rec.btc.hits, rec.btc.graded)} of {rec.btc.graded}</li>
                <li>Bitcoin 80% range held: {share(rec.btc.inRange, rec.btc.graded)}</li>
                <li>{rec.prices.points.toLocaleString("en-US")} price points stored</li>
              </ul>
            </>
          )}
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="btc15" title="Bitcoin, this 15 minutes" span={4} pinnable={false}>
        <Card title="Bitcoin, this 15 minutes" badge={<Badge tone="none">Range scored; direction untested</Badge>} action="Open crypto" onAction={() => onGo("crypto")}>
          {!est && <p className="text-sm text-muted">{btcLive ? "Waiting for the next window." : "Waiting for the live print."}</p>}
          {est && left != null && (
            <>
              <p className="font-mono text-3xl tracking-tight">{fmt(est.mid)}</p>
              <p className="text-sm">estimated close in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.</p>
              <ul className="mt-3 space-y-1 font-mono text-xs text-muted">
                <li>80% range {fmt(est.low)} to {fmt(est.high)}</li>
                <li>
                  Closes above its open: <span className={est.pAbove >= 0.5 ? "text-up" : "text-down"} title={track("btc15") ?? undefined}>{Math.round(est.pAbove * 100)}%</span> <span className="text-muted">(untested: record 2026-12-12-m5-btc15-forward running)</span>
                </li>
              </ul>
            </>
          )}
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="watchlist" quiet={isQuiet("watchlist")} title="Your watchlist" span={4} pinnable={false}>
        <Card title="Your watchlist" action={watch.length ? undefined : "Find a market"} onAction={() => onGo("screener")}>
          {!watch.length && <p className="text-sm text-muted">Nothing starred yet. Open any market's chart and press the star to keep it here.</p>}
          <ul className="divide-y divide-border">
            {watch.map((item) => {
              const live = board?.find((quote) => quote.id === item.id);
              // A starred market the board does not carry streams on its own while it is on screen (realtime A).
              const stream = live ? null : item.kind === "crypto" ? { id: item.id, kind: "crypto" as const } : item.kind === "equity" ? { id: item.symbol, kind: "equity" as const } : null;
              return <QuoteRow key={item.id} symbol={item.symbol} name={item.name} price={live?.price ?? null} change={live?.change ?? null} sinceLastTrade={live?.sinceLastTrade} asOf={live?.asOf ?? null} now={now} stream={stream} onClick={() => onOpen({ ...item, price: live?.price ?? 0, change: live?.change ?? Number.NaN })} />;
            })}
          </ul>
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="movers" title="Biggest moves on the board" span={4} pinnable={false}>
        <Card title="Biggest moves on the board" action="All stocks" onAction={() => onGo("equity")}>
          {!board && <p className="text-sm text-muted">{boardError ?? "Loading prices…"}</p>}
          <div role="tablist" aria-label="Kind of market" className="-mt-1 mb-1 flex gap-1.5 overflow-x-auto">
            {moverGroups.map(([label], k) => (
              <button key={label} type="button" role="tab" aria-selected={moverKind === k} onClick={() => setMoverKind(k)} className={`min-h-9 shrink-0 rounded-full border px-2.5 text-xs ${moverKind === k ? "border-primary text-primary" : "border-border text-muted"}`}>{label}</button>
            ))}
          </div>
          {board && !moverGroups[moverKind][1].length && <p className="text-sm text-muted">No move from the current trading day yet. Stocks count only once their day has traded.</p>}
          <ul className="divide-y divide-border">
            {moverGroups[moverKind][1].map((quote) => (
              <QuoteRow key={quote.id} symbol={quote.symbol} name={quote.name} price={quote.price} change={quote.change} sinceLastTrade={quote.sinceLastTrade} asOf={quote.asOf ?? null} now={now} onClick={() => onOpen(quote)} />
            ))}
          </ul>
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="unusual" title="Unusual days" span={4} pinnable={false}>
        <Card
          title={scan?.day ? `Unusual days, ${scan.day}` : "Unusual days"}
          badge={<Badge tone="none">Tested, did not pass</Badge>}
          action={scan ? `All ${scan.scanned.toLocaleString("en-US")} stocks scanned` : "Open the screener"}
          onAction={() => onGo("screener")}
        >
          {!screener && <p className="text-sm text-muted">Loading the scan…</p>}
          {screener && !scan?.day && <p className="text-sm text-muted">No scan stored yet.</p>}
          <ul className="divide-y divide-border">
            {surges.map((row) => {
              const market = screener?.names[row.symbol];
              return (
                <li key={row.symbol}>
                  <button type="button" onClick={() => onOpen({ id: row.symbol, symbol: row.symbol, name: market?.n ?? row.symbol, kind: "equity", price: 0, change: 0 })} className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left hover:text-primary">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-sm">{row.symbol}</span>
                      <span className="ml-2 text-xs text-muted">{market?.n ?? ""}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs">
                      <span className={toneOfText(pct(row.ret1))}>{pct(row.ret1)}</span>
                      <span className="ml-2 text-muted">{row.z != null ? `${Math.abs(row.z).toFixed(1)}×` : ""}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="games" quiet={isQuiet("games")} title="Next games" span={4} pinnable={false}>
        <Card title="Next games" badge={<Badge tone="none">Described only</Badge>} action="All games" onAction={() => onGo("nfl")}>
          {!nfl && <p className="text-sm text-muted">Loading games…</p>}
          {nfl && !games.length && <p className="text-sm text-muted">No games left to kick off this week.</p>}
          <ul className="space-y-3">
            {games.map((game) => (
              <li key={game.id}>
                <p className="text-sm font-medium">
                  {game.away} at {game.home}
                  <span className="ml-2 font-mono text-xs font-normal text-muted" suppressHydrationWarning>
                    {new Date(game.when).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {(["RB", "WR", "TE"] as const).map((position) => (game.picks[position][0] ? `${position} ${game.picks[position][0].name}` : null)).filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="macro" quiet={isQuiet("macro")} title="Macro states on now" span={4} pinnable={false}>
        <Card title="Macro states on now" badge={<Badge tone="none">Tested, did not pass</Badge>} action="Open macro" onAction={() => onGo("macro")}>
          {!macro && <p className="text-sm text-muted">Loading readings…</p>}
          {macro && !statesOn.length && <p className="text-sm text-muted">None of the thirteen states is on.</p>}
          <ul className="space-y-1.5 text-sm">
            {statesOn.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </Card>

        </DeskCard>

        <DeskCard tab="today" id="coming" quiet={isQuiet("coming")} title="Coming up" span={4} pinnable={false}>
        <Card title="Coming up" action="Earnings and the Fed" onAction={() => onGo("equity")}>
          {!catalysts && <p className="text-sm text-muted">Loading the calendar…</p>}
          {catalysts && !soon.length && <p className="text-sm text-muted">Nothing scheduled for the names on this desk in the next eight trading days.</p>}
          <ul className="space-y-2">
            {soon.map((row) => (
              <li key={`${row.when}-${row.name}`} className="flex items-baseline justify-between gap-3 text-sm">
                <span>{row.name}</span>
                <span className="shrink-0 font-mono text-xs text-muted">{row.when}</span>
              </li>
            ))}
          </ul>
        </Card>
        </DeskCard>
      </DeskGrid>

      <View k="more"><TodayMore rows={more} onGo={onGo} /></View>
    </div>
  );
}

/**
 * The rest of Today (round 4: "Today is a dump"): each block that used to be stacked in full is one row here, folded,
 * with a link to the page that carries it. A row's content is drawn only when it is opened, so the page reads (and
 * loads) as a summary; nothing is removed, and the search opens any of them by name.
 */
function TodayMore({ rows, onGo }: { rows: Array<{ title: string; line: string; tab: Tab; body: ReactNode }>; onGo: (tab: Tab) => void }) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  return (
    <section aria-labelledby="today-more" className="pt-2">
      <h2 id="today-more" className="text-xs font-semibold uppercase tracking-wider text-muted">More from around the site</h2>
      <div className="mt-2 divide-y divide-border overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
        {rows.map((row) => (
          <Fold key={row.title} summary={row.title} hint={row.line} onToggle={(open) => open && setOpened((o) => ({ ...o, [row.title]: true }))}>
            <button type="button" onClick={() => onGo(row.tab)} className="mb-3 inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline">
              See all on {navItem(row.tab)?.label ?? row.tab} ›
            </button>
            {opened[row.title] ? <div className="-mx-4 -mb-3">{row.body}</div> : null}
          </Fold>
        ))}
      </div>
    </section>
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

function TabButton({ active, onClick, label, hint }: { active: boolean; onClick: () => void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative w-full rounded-lg py-1.5 pl-3 pr-8 text-left ${active ? "bg-primary/15 text-fg before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-primary" : "text-fg/85 hover:bg-surface-2 hover:text-fg"}`}
    >
      <span className={`block text-sm ${active ? "font-semibold" : "font-medium"}`}>{label}</span>
      {hint && <span className="block text-xs leading-snug text-muted">{hint}</span>}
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
          <span key={rule.id} className={`rounded-md border border-border bg-bg px-2 py-1 font-mono text-xs ${up ? "text-up" : "text-down"}`}>
            {rule.label}: {up ? "yes" : "no"}
          </span>
        ))}
      </div>
      {scored && (
        <p className="mt-3 text-sm text-muted">
          {held
            ? `${held} of these rules separated up months from down months in both halves of history for ${KIND_NAME[kind] ?? kind}.`
            : `None of these rules told the next month's direction in ${KIND_NAME[kind] ?? kind}: months after an up reading were not reliably better than months after a down one.`}{" "}
          Holding {KIND_NAME[kind] ?? kind} only while higher than 12 months ago returned {pc(scored.trend.yearly)} a year ({YEARLY_BASIS}) with a worst fall of {pc(Math.abs(scored.trend.worstFall))}, against {pc(scored.always.yearly)} and {pc(Math.abs(scored.always.worstFall))} for always holding ({scored.from} to {scored.to}).
        </p>
      )}
    </div>
  );
}

function TrendTests() {
  // No "−0%" for a small negative that rounds to zero (math audit 3).
  const pc = (x: number, digits = 1) => `${x < 0 && Number(Math.abs(x * 100).toFixed(digits)) !== 0 ? "−" : ""}${Math.abs(x * 100).toFixed(digits)}%`;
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
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Class</th>
              <th className="py-1 pr-3 font-medium">Rule</th>
              <th className="py-1 pr-3 font-medium text-right">Gap, first half</th>
              <th className="py-1 pr-3 font-medium text-right">Gap, second half</th>
              <th className="py-1 pr-3 font-medium text-right">Always: a year / worst fall</th>
              <th className="py-1 pr-3 font-medium text-right">Trend: a year / worst fall</th>
              <th className="py-1 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {trendResults.rows.map((row) => (
              <tr key={`${row.kind}-${row.rule}`} className="border-t border-border">
                <td className="py-2 pr-3 font-sans">{KIND_NAME[row.kind] ?? row.kind} ({row.names})</td>
                <td className="py-2 pr-3 font-sans text-muted">{label(row.rule)}</td>
                <td className="py-2 pr-3 text-right">{pc(row.first.gap)} ({row.first.t.toFixed(1)} se)</td>
                <td className="py-2 pr-3 text-right">{pc(row.second.gap)} ({row.second.t.toFixed(1)} se)</td>
                <td className="py-2 pr-3 text-right">{pc(row.always.yearly, 0)} / {pc(row.always.worstFall, 0)}</td>
                <td className="py-2 pr-3 text-right">{pc(row.trend.yearly, 0)} / {pc(row.trend.worstFall, 0)}</td>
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

function CrowdTests() {
  const pc = (x: number | null, digits = 1) => (x == null ? "—" : truePct(x, digits));
  const h = crowdResults.headToHead;
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs uppercase tracking-wider text-muted">The crowd on weather contracts, scored</p>
        <Badge tone="scored">Crowd is calibrated</Badge>
      </div>
      <p className="mt-2 text-sm">
        {crowdResults.contracts.toLocaleString("en-US")} settled daily-high contracts in {crowdResults.cities.join(", ")}, {crowdResults.from} to {crowdResults.to}. Each price was read about {crowdResults.leadHours} hours before the contract closed. If the crowd is honest, a contract priced near 20% should happen about one time in five.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Priced</th>
              <th className="py-1 pr-3 font-medium text-right">Average price</th>
              <th className="py-1 pr-3 font-medium text-right">Happened</th>
              <th className="py-1 font-medium text-right">Contracts</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {crowdResults.bands.map((band) => (
              <tr key={band.band} className="border-t border-border">
                <td className="py-2 pr-3">{bandLabel(band.band)}</td>
                <td className="py-2 pr-3 text-right">{pc(band.price)}</td>
                <td className="py-2 pr-3 text-primary text-right">{band.n ? pc(band.yes / band.n) : "—"}</td>
                <td className="py-2 text-right">{band.n.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">
        Against a forecast: on the same {h.contracts.toLocaleString("en-US")} contracts the crowd's miss score was {h.crowd?.toFixed(3)} and a day-ahead forecast blurred by {h.spread}°F scored {h.ours?.toFixed(3)} (lower is better; always saying 50% scores 0.250). The forecast was worse by {h.gap?.toFixed(3)}, give or take {h.gapSe?.toFixed(3)}. Where a forecast and the crowd disagree, the crowd has usually been right, so a disagreement is not an opening by itself.
      </p>
      <p className="mt-2 text-xs text-muted">Re-run with <span className="font-mono">npm run backtest:crowd</span>.</p>
    </section>
  );
}

// tabs35: the stored entry and macro results (100 kB of generated figures) are read when their part draws, not in every
// page's first load (use-loaded.ts). Module-level loaders, so every part shares one import.
const loadEntryResults = () => import("@/lib/entry-results");
const loadMacroResults = () => import("@/lib/macro-results");

function EntryTests() {
  const entry = useLoaded(loadEntryResults);
  if (!entry) return <Skeleton rows={8} label="Loading the price-level tests" className="min-h-96 rounded-xl border border-border bg-surface px-5 py-4" />;
  return <EntryTestsBody entryResults={entry.entryResults} />;
}

function EntryTestsBody({ entryResults }: { entryResults: EntryResults }) {
  const pc = (x: number, digits = 1) => truePct(x, digits);
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <h3 className="text-xs uppercase tracking-wider text-muted">Price levels: an earlier check, not registered</h3>
      <p className="mt-2 text-sm">
        The method was chosen on the same 2023-2026 data it was scored on, so these figures are not the site's standard and are not shown on market or holding cards. The registered tests are {levelsFill.registerId} (whether quoted fill odds held: {[...new Set(levelsFill.classes.map((c) => c.verdict))].join(" or ")}) and {levelsWait.registerId} (what waiting at a level costs or saves). The earlier waiting figures in the table below are withdrawn.
      </p>
      <p className="mt-2 text-sm text-muted">
        A level is quoted with a chance of trading in the next {entryResults.horizon} sessions. The first two columns should match. The last column is the average entry price against buying at once, when an order that never fills is bought at the final close instead. Run on {entryResults.generatedAt.slice(0, 10)}.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Class</th>
              <th className="py-1 pr-3 font-medium text-right">Quoted</th>
              <th className="py-1 pr-3 font-medium text-right">Filled</th>
              <th className="py-1 pr-3 font-medium text-right">Cases</th>
              <th className="py-1 pr-3 font-medium text-right">Discount when filled</th>
              <th className="py-1 pr-3 font-medium text-right">Waiting vs buying at once</th>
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
                    <td className="py-2 pr-3 text-right">{pc(row.odds, 0)}</td>
                    <td className="py-2 pr-3 text-primary text-right">{pc(row.fills.hits / Math.max(1, row.fills.n))}</td>
                    <td className="py-2 pr-3 text-right">{row.fills.n.toLocaleString("en-US")}</td>
                    <td className="py-2 pr-3 text-right">{pc(row.discount, 2)}</td>
                    <td className="py-2 pr-3 text-right">{row.improvement >= 0 ? "+" : "−"}{pc(Math.abs(row.improvement), 2)} ± {pc(row.improvementSe, 2)}</td>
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
        <li>
          Calm and wild stretches: the 50% level filled{" "}
          {entryResults.classes.map((cls) => `${KIND_NAME[cls.kind] ?? cls.kind} ${pc(cls.regimes.calm.hits / Math.max(1, cls.regimes.calm.n), 0)} / ${pc(cls.regimes.middle.hits / Math.max(1, cls.regimes.middle.n), 0)} / ${pc(cls.regimes.wild.hits / Math.max(1, cls.regimes.wild.n), 0)}`).join(" · ")}{" "}
          in each market's calmest, middle and wildest thirds. All three should be near 50%.
        </li>
        <li>Exit plans: a session that touched both stop and target is counted as the stop. A plan's average result only means something next to simply holding for the same {entryResults.horizon} sessions: none of these plans picks a direction, they only cut the range of outcomes.</li>
        <li>Re-run with <span className="font-mono">npm run backtest:entry</span>.</li>
      </ul>
      <p className="mt-4 text-xs uppercase tracking-wider text-muted">Exit levels and plans</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Class</th>
              <th className="py-1 pr-3 text-right font-medium">Exit 75 / 50 / 25 traded</th>
              <th className="py-1 pr-3 text-right font-medium">Tight: target / stop first</th>
              <th className="py-1 pr-3 text-right font-medium">Reach</th>
              <th className="py-1 pr-3 text-right font-medium">Wide</th>
              <th className="py-1 text-right font-medium">Holding averaged</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {entryResults.classes.map((cls) => (
              <tr key={cls.kind} className="border-t border-border">
                <td className="py-2 pr-3 font-sans">{KIND_NAME[cls.kind] ?? cls.kind}</td>
                <td className="py-2 pr-3 text-right text-primary">{cls.exits.map((row) => pc(row.fills.hits / Math.max(1, row.fills.n))).join(" / ")}</td>
                {cls.plans.map((plan) => (
                  <td key={plan.id} className="py-2 pr-3 text-right">
                    {pc(plan.target.hits / Math.max(1, plan.target.n), 0)} / {pc(plan.stop.hits / Math.max(1, plan.stop.n), 0)}
                    <span className="text-muted"> (learned {pc(plan.learned.target, 0)} / {pc(plan.learned.stop, 0)})</span>
                  </td>
                ))}
                <td className="py-2 text-right">{cls.hold >= 0 ? "+" : "−"}{pc(Math.abs(cls.hold), 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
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
      <Fold summary="Why" className="mt-3" inset>
        <p className="text-sm text-muted">
          A large bet needs a rule that made more money than simply holding, on data it was not built on, without a drop you cannot sit through. No name on this desk clears that.
        </p>
        <ul className="mt-3 space-y-2 text-sm">
          <li>{stateLine("pull5", "B")}</li>
          <li>{stateLine("above200", "B")}</li>
          <li>A weather line that disagrees with the crowd is a one-degree forecast, not a contract that pays often enough to size up.</li>
        </ul>
      </Fold>
    </section>
  );
}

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
    title: "Currencies",
    blurb: "Spot quotes. They sit still until the FX week reopens, about Sunday 5 PM ET.",
  },
};

/**
 * tabs25: the place of the NFL matchups block while it is read. On Best players it is a header of about 460 px; on every
 * other sub-tab the block is the page and is longer than a screen (Standings 0.19 wide with an 18rem hold).
 */
function NflHold({ children }: { children: ReactNode }) {
  const { active } = usePageView();
  return <div className={active === "players" ? "min-h-[28.75rem]" : "min-h-[100dvh]"} data-nfl-hold="">{children}</div>;
}

/** A clock that ticks once a second, for the parts of a page that print ages. Kept out of Desk so the rest of the page is not redrawn every second (audit L5). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);
  return now;
}

/** The price table's line on how many of its rows ride the live stream and how many the 15-second poll prices. */
function tabStreamNote(board: Quote[], kind: Quote["kind"], streaming: { yahoo: ReadonlySet<string>; coinbase: ReadonlySet<string> }): string {
  const rows = board.filter((quote) => quote.kind === kind);
  if (!rows.length || (!streaming.yahoo.size && !streaming.coinbase.size)) return "";
  const ids = rows.map((quote) => (quote.kind === "crypto" ? `c:${quote.id}` : quote.feed ?? `-:${quote.id}`));
  const on = new Set<string>([...streaming.yahoo, ...[...streaming.coinbase].map((id) => `c:${id}`)]);
  return tableSplitText(ids, on);
}

function sessionDate(board: Quote[] | null, kind: Quote["kind"]): string | null {
  // The latest print of that kind, not the first in the list (audit L1).
  const stamp = (board ?? []).filter((quote) => quote.kind === kind && quote.asOf).reduce<number | null>((max, quote) => (max == null || quote.asOf! > max ? quote.asOf! : max), null);
  return stamp ? new Date(stamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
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
    try {
      window.localStorage.setItem("pulse-desk-alerts", JSON.stringify(alerts));
    } catch {
      /* storage is blocked: the alerts last until the page closes */
    }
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
        <input value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="Symbol" aria-label="Symbol" className="min-h-11 w-28 rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-sm" />
        <select value={side} onChange={(event) => setSide(event.target.value === "below" ? "below" : "above")} aria-label="Above or below" className="min-h-11 rounded-md border border-border bg-bg px-2 py-1.5 text-sm">
          <option value="above">Above</option>
          <option value="below">Below</option>
        </select>
        <input value={level} onChange={(event) => setLevel(event.target.value)} inputMode="decimal" placeholder="Price" aria-label="Price" className="min-h-11 w-28 rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-sm" />
        <button type="submit" className="min-h-11 rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-ink">Set alert</button>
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

/** The price lists' sort keys, for reading a saved view back. */
/** signals1: the lists also sort by the stored Signal reading (buy first, strongest first). */
type BookSort = SortKey | "signal";
const BOOK_SORTS: readonly BookSort[] = ["symbol", "age", "change", "ret5", "ret20", "signal"];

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
  krakenSocket,
  tape,
  kind,
  stockAsOf,
  onOpen,
  track,
  streamNote,
  streamingFeeds,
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
  krakenSocket: "connecting" | "live" | "down";
  tape: "connecting" | "live" | "down";
  /** Which kind of market the page lists, so the change column can say what it is measured from (audit L4). */
  kind: Quote["kind"];
  stockAsOf: string | null;
  onOpen: (quote: Quote) => void;
  /** Marks a row for useVisibleIds, so rows on screen get the stream's room first. */
  track?: (id: string) => (el: Element | null) => void;
  /** How many of this tab's rows ride the live stream and how many the 15-second poll prices. */
  streamNote?: string;
  /** The Yahoo symbols riding a socket now; a row outside it is priced by the 15-second poll and says so. */
  streamingFeeds?: ReadonlySet<string>;
}) {
  const now = useNow();
  // Sortable columns (audit upgrade): symbol, age of the print, change, and for stocks the stored 5- and 20-day change.
  // tabs2 A: with no order chosen in this browser, stocks open by the day's move with US listings first, currencies and
  // futures in their groups (majors first; index and rate futures first), each group A to Z.
  const [sort, setSort] = useState<{ key: BookSort; desc: boolean }>(() => bookDefaultSort(kind));
  // signals1: the Signal column (stocks, funds, coins, futures) from the stored readings.
  const showSignal = kind === "equity" || kind === "crypto" || kind === "futures";
  const signalCells = useSignalCells();
  // Stocks are kept by symbol; coins and futures by their id (BTC-USD, CL=F), which a coin's row shows as BTC.
  const signalKeyOf = (quote: Quote) => (signalCells.cells.has(quote.symbol) ? quote.symbol : quote.id);
  // stage 3: "Buys only" keeps the rows whose stored verdict is BUY.
  const [onlyBuys, setOnlyBuys] = useState(false);
  const [bySector, setBySector] = useState(false);
  const grouped = kind === "fx" || kind === "futures";
  const [byGroup, setByGroup] = useState(grouped);
  const fetchTrends = useServerFn(loadBoardTrends);
  const [trends, setTrends] = useState<BoardTrends | null>(null);
  const stockSymbols = kind === "equity" ? allQuotes.filter((quote) => quote.kind === "equity").map((quote) => quote.symbol).sort().join(",") : "";
  useEffect(() => {
    if (!stockSymbols) return;
    let alive = true;
    // Read once per list of names (not on every 15-second poll); a failed read keeps the columns already shown.
    // stocks6: sent in the order the table opens in (largest day move first), so the rows on screen are the first the
    // server fills from Yahoo when the scan does not cover them (live check 12-14: the top movers showed "–").
    const order = new Map(allQuotes.filter((quote) => quote.kind === "equity").map((quote) => [quote.symbol, Math.abs(quote.change) || 0]));
    const ordered = stockSymbols.split(",").sort((a, b) => (order.get(b) ?? 0) - (order.get(a) ?? 0));
    // tabs29: the stored figures first (they waited up to 8 s for the rows Yahoo is asked for), then those rows.
    const put = (got: BoardTrends) => alive && (got.day || !trends) && setTrends(got);
    fetchTrends({ data: { symbols: ordered, stored: true } })
      .then((got) => {
        put(got);
        if (alive && (got.toRead || !got.day)) return fetchTrends({ data: { symbols: ordered } }).then((all) => (all.day || !got.day) && put(all)).catch(() => put({ ...got, toRead: 0 }));
      })
      .catch(() => alive && setTrends((cur) => cur ?? { day: null, rows: {}, unavailable: "did not load" }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockSymbols]);
  const extra = trends?.rows ?? {};
  /** No figure yet, and one is still being read: the cell says so rather than showing a dash. */
  const trendWaiting = (t: { ret5: number | null; ret20: number | null } | undefined) => (trends == null || !!trends.toRead) && t?.ret5 == null && t?.ret20 == null;
  const showTrend = kind === "equity";
  // Stocks round 5: a sector filter kept in the address (?sector=Technology), the next stored earnings date for each
  // stock (the site's catalyst store, no outside read), and a CSV of what is shown.
  const [sectorPick, setSectorPick] = useUrlText("sector");
  const catalystIdx = useCatalystIndex()?.index ?? null;
  const nextEarnings = (symbol: string): string | null => {
    if (!showTrend || !catalystIdx) return null;
    const d = recordOfLite(symbol.toUpperCase(), catalystIdx.recs[symbol.toUpperCase()]).earnings?.date ?? null;
    return d && d >= catalystIdx.day ? d : null;
  };
  const sectorList = showTrend ? [...new Set(Object.values(extra).map((t) => t.sec).filter((x): x is string => !!x))].sort() : [];
  const sector = sectorList.includes(sectorPick) ? sectorPick : "";
  // The sort is kept in this browser per page (tabs upgrade 2026-12-07), so Stocks, Futures and Currencies open the way they were left.
  const viewKey = `pulse-desk-view:book:${kind}`;
  useEffect(() => {
    try {
      const first = bookDefaultSort(kind);
      const saved = readSavedView<BookSort>(window.localStorage.getItem(viewKey), BOOK_SORTS, { key: first.key, dir: first.desc ? "desc" : "asc" });
      setSort({ key: saved.key, desc: saved.dir === "desc" });
    } catch {
      /* a private window: the default order */
    }
  }, [viewKey, kind]);
  const pick = (key: BookSort) =>
    setSort((cur) => {
      const next = cur.key === key ? { key, desc: !cur.desc } : { key, desc: key !== "symbol" };
      try {
        window.localStorage.setItem(viewKey, JSON.stringify({ key: next.key, dir: next.desc ? "desc" : "asc" }));
      } catch {
        /* not kept */
      }
      return next;
    });
  const inSector = (rows: Quote[]) => {
    const kept = sector ? rows.filter((quote) => extra[quote.symbol]?.sec === sector) : rows;
    return showSignal && onlyBuys ? buysOnly(kept, signalKeyOf, signalCells.cells) : kept;
  };
  const sorted = groups.map(([label, rows]) => {
    const inOrder = sort.key === "signal" ? bySignal(inSector(rows), signalKeyOf, signalCells.cells, sort.desc) : sortQuotes(inSector(rows), sort.key, sort.desc, extra);
    return [label, kind === "equity" ? usFirst(inOrder) : inOrder] as [string, Quote[]];
  });
  const csvRows = sorted.flatMap(([, rows]) => rows).map((quote) => [quote.symbol, quote.name, extra[quote.symbol]?.sec ?? "", quote.price > 0 ? quote.price : null, quote.price > 0 && !quote.sinceLastTrade ? Number(quote.change.toFixed(4)) : null, extra[quote.symbol]?.ret5 ?? null, extra[quote.symbol]?.ret20 ?? null, nextEarnings(quote.symbol) ?? "", quote.asOf ? new Date(quote.asOf).toISOString() : ""]);
  const ordered: Array<[string, Quote[], number | null]> = showTrend && bySector
    ? sorted.flatMap(([, rows]) => groupAverages(rows, (quote) => quote.group?.replace(/^US stocks: /, "") ?? extra[quote.symbol]?.sec ?? "Funds and others").map((g) => [g.label, g.rows, g.avg] as [string, Quote[], number | null]))
    : grouped && byGroup
      ? sorted.flatMap(([, rows]) => groupsInOrder(rows, kind as "fx" | "futures").map(([g, r]) => [g, r, null] as [string, Quote[], number | null]))
      : sorted.map(([label, rows]) => [label, rows, null]);
  const head = (key: BookSort, label: string, className = "") => (
    <th className={`px-3 py-2 font-medium ${className}`} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => pick(key)} className={`inline-flex min-h-8 items-center gap-1 text-left ${sort.key === key ? "text-fg" : "hover:text-fg"}`}>
        {label}
        <span aria-hidden="true">{sort.key === key ? (sort.desc ? "▼" : "▲") : ""}</span>
      </button>
    </th>
  );
  const sortChips: Array<[BookSort, string]> = [["symbol", "A–Z"], ["change", "Day move"], ["age", "Newest print"], ...(showTrend ? ([["ret5", "5 days"], ["ret20", "20 days"]] as Array<[BookSort, string]>) : []), ...(showSignal ? ([["signal", "Signal"]] as Array<[BookSort, string]>) : [])];
  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* tabs25: the header keeps one shape from the first paint. The up/down line, the CSV button and the sector list
            arrived with the board, the title block widened and the controls wrapped under it, and the whole table moved
            down 124 px (Currencies 0.40 wide) or 144 px (Stocks 0.26 wide, live check 50757580229). The controls now
            always sit on their own row and each late part's place is kept. */}
        <div className="w-full" data-book-head="">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {/* tabs32: a list that failed to load said "0 names" (and "Download 0 (CSV)"), as if the market had no names. */}
            {loading ? `Reading prices. ${blurb}` : !total && error && !query ? `The price list could not be read just now. ${blurb}` : `${total} names. ${blurb}`}
          </p>
          {/* assets2-c: where the US session stands, from the exchange calendar (holidays and half days included). */}
          {kind === "equity" ? <SessionLine className="mt-1" /> : null}
          <div className="mt-2 min-h-[13rem] sm:min-h-[3.75rem]" data-book-lead="">
          {!loading && (() => {
            // The lead (tabs upgrade 2026-12-07): up against down and the biggest moves each way, from the rows as they
            // stand. Outside crypto only rows printed within 20 hours of the newest print count, so a row still
            // holding an older session's move does not lead.
            const mine = allQuotes.filter((quote) => quote.kind === kind);
            const newest = Math.max(0, ...mine.map((quote) => quote.asOf ?? 0));
            const lead = bookLead(mine, 3, kind === "crypto" || !newest ? null : newest - 20 * 3600_000);
            if (!lead.counted) return null;
            const name = (quote: Quote) => (
              <button key={quote.id} type="button" onClick={() => onOpen(quote)} className="cell-tap gap-[0.5ch] font-mono text-primary hover:underline">
                {quote.symbol} <span className={toneOfText(pct(quote.change))}>{changeText(quote.id, quote.price, quote.change, pct)}</span>
              </button>
            );
            const join = (list: Quote[]) => list.map((quote, i) => <span key={quote.id}>{i ? ", " : ""}{name(quote)}</span>);
            return (
              <p className="max-w-5xl text-sm">
                {lead.up.toLocaleString("en-US")} up and {lead.down.toLocaleString("en-US")} down of {lead.counted.toLocaleString("en-US")} priced{kind === "crypto" ? ` ${basisWordsFor(mine)}` : " against the prior close"}.
                {lead.top.length ? <> Biggest rises: {join(lead.top)}.</> : null}
                {lead.bottom.length ? <> Biggest falls: {join(lead.bottom)}.</> : null}
                <span className="block text-xs text-muted">Source: this page&apos;s live board (Yahoo{kind === "crypto" ? ", Coinbase, Kraken and other exchanges" : ""}) · newest price {newest ? new Date(newest).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "–"}, page read {checkedAt ? new Date(checkedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "–"}. What happened, not a forecast.</span>
              </p>
            );
          })()}
          </div>
        </div>
        {/* Round 3: the sort chips are one segmented control (styles.css .seg). */}
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div role="group" aria-label="Sort the list" className="seg no-scrollbar">
            {sortChips.map(([key, label]) => (
              <button key={key} type="button" onClick={() => pick(key)} aria-pressed={sort.key === key} className="seg-item">
                {label}{sort.key === key ? (sort.desc ? " ▼" : " ▲") : ""}
              </button>
            ))}
          </div>
          {showSignal && <BuysOnlyToggle on={onlyBuys} onChange={setOnlyBuys} />}
          {kind === "crypto" && (() => {
            // tabs9: how many coins the Signal column reads, and the commonest reason the others are not read.
            const coins = allQuotes.filter((quote) => quote.kind === "crypto");
            const read = coins.filter((quote) => signalCells.cells.has(signalKeyOf(quote))).length;
            const why = coins.map((quote) => (signalCells.cells.has(signalKeyOf(quote)) ? null : signalCells.notRead.get(quote.id))).filter((x): x is string => !!x);
            const short = why.filter((x) => x.startsWith("Only ")).length;
            if (!coins.length || !signalCells.day) return null;
            return <span className="text-xs text-muted" data-coin-signal-count="">Signal read for {read} of {coins.length} coins{why.length ? `; ${why.length} not read${short ? ` (${short} have fewer than 210 daily closes, the rule's minimum)` : ""}, the reason on each row` : ""}.</span>;
          })()}
          {showTrend && (
            <div className="seg">
              <button type="button" onClick={() => setBySector((on) => !on)} aria-pressed={bySector} className="seg-item">By sector</button>
            </div>
          )}
          {grouped && (
            <div className="seg">
              <button type="button" onClick={() => setByGroup((on) => !on)} aria-pressed={byGroup} className="seg-item">By group</button>
            </div>
          )}
          {showTrend && (
            <select aria-label="Only one sector" value={sector} disabled={!sectorList.length} onChange={(e) => setSectorPick(e.target.value)} className="min-h-9 w-48 rounded-md border border-border bg-surface px-2 text-sm">
              <option value="">Every sector</option>
              {sectorList.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          )}
          <span className={loading || (error && !total) ? "invisible" : undefined} aria-hidden={loading || (error && !total) ? "true" : undefined}><CsvButton name={`${kind === "equity" ? "stock" : kind}-prices`} header={["symbol", "name", "sector", "price", kind === "crypto" ? "change_24h" : "change_vs_prior_close", "move_5d", "move_20d", "next_earnings", "print_time_utc"]} rows={csvRows} /></span>
        </div>
      </div>
      <Fold summary="How these prices update" hint="live feeds and timing" className="mt-3" inset>
        {!loading && streamNote ? <p className="mb-2 max-w-3xl text-xs text-muted" data-stream-note="">{streamNote}</p> : null}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-surface px-4 py-3">
            <p className="text-xs uppercase tracking-wider text-primary">Live</p>
            <p className="mt-1 text-sm">
              {socket === "live" ? `${allQuotes.filter((quote) => quote.kind === "crypto" && liveIds.includes(quote.id)).length} coins are on the Coinbase socket. A row marked Live is the tape, a second or two old.` : socket === "down" ? "The coin socket dropped. Those rows show the last print until it reconnects." : "Connecting to the coin socket."}
            </p>
            <p className="mt-1 font-mono text-xs text-muted" suppressHydrationWarning>Page clock {new Date(now).toLocaleTimeString("en-US")}</p>
          </div>
          <div className="rounded-lg border border-border bg-surface px-4 py-3">
            <p className="text-xs uppercase tracking-wider text-muted">Streaming when open</p>
            <p className="mt-1 text-sm">
              Stocks, futures and currencies stream on a second socket while their markets trade{stockAsOf ? `. The last print on this tab is ${stockAsOf}` : ""}.{" "}
              {tape === "live" ? "It is connected, and a row ticks only when that market trades." : tape === "down" ? "It dropped and is reconnecting. Rows show the 15-second check until it is back." : "It is connecting."}{" "}
              Rows are also checked every 15 seconds{checkedAt ? `; the prices here were read at ${new Date(checkedAt).toLocaleTimeString("en-US")}` : ""}. A listing whose exchange is shut keeps the price read after its close until it opens.
            </p>
          </div>
        </div>
        {showTrend && (
          <p className="mt-2 text-xs text-muted">
            {trends?.day ? `The 5- and 20-day columns are the daily scan's stored change to the ${trends.day} close, not live. Sectors are from the stock list; funds have none.` : trends?.unavailable ? "The 5- and 20-day columns need the stored scan, which did not answer; they show –." : "Reading the stored 5- and 20-day changes…"}
            {trends?.toRead ? ` ${trends.toRead.toLocaleString("en-US")} rows it does not cover are being read from Yahoo Finance's daily closes.` : trends?.others ? ` Rows the scan does not cover (mostly funds and Toronto listings): ${trends.others.count.toLocaleString("en-US")} filled from Yahoo Finance's daily closes${trends.others.day ? ` to the ${trends.others.day} close` : ""}, marked with a dot.${trends.others.paused ? ` ${trends.others.paused}` : ""}` : ""}
          </p>
        )}
      </Fold>
      <input
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder="Filter by symbol or name"
        aria-label="Filter by symbol or name"
        className="mt-3 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
      />
      <PriceAlerts quotes={allQuotes} />
      {error && <p className="mt-3 text-sm text-down">{error}</p>}
      {!loading && ordered.map(([label, rows, avg]) => (
        <div key={label} className="card mt-4 overflow-hidden">
          <h2 className="card-head t-h3">
            {label} · {rows.length}
            {bySector && showTrend ? <span className={`num ml-2 text-xs font-normal normal-case ${avg == null ? "" : avg >= 0 ? "text-up" : "text-down"}`}>average {avg == null ? "–" : pct(avg)} today</span> : null}
          </h2>
          {/* Stocks round 5: a long list scrolls inside its card with the column header kept on screen. UI round 5: past
              300 rows only the rows in view are drawn (every row stays in the list, the sort and the CSV). */}
          <WindowedTable
            rows={rows}
            label={label}
            colSpan={(showTrend ? 8 : 5) + (showSignal ? 1 : 0)}
            head={
              <thead className="sticky top-0 z-[2] bg-surface">
                <tr className="border-b border-border-strong text-left text-xs text-muted">
                  {head("symbol", "Symbol")}
                  <th className="hidden px-3 py-2 font-medium sm:table-cell">Name</th>
                  {head("age", "Status", "hidden sm:table-cell")}
                  <th className="px-3 py-2 text-right font-medium">Price</th>
                  {head("change", kind === "crypto" ? `Change ${basisWordsFor(allQuotes.filter((quote) => quote.kind === "crypto"))}` : "Vs prior close", "text-right")}
                  {showSignal && head("signal", "Signal", "hidden sm:table-cell")}
                  {showTrend && head("ret5", "5 days", "hidden text-right md:table-cell")}
                  {showTrend && head("ret20", "20 days", "hidden text-right md:table-cell")}
                  {showTrend && <th className="hidden px-3 py-2 text-right font-medium xl:table-cell" title="The next earnings date in the site's catalyst store (estimated or confirmed by the company)">Next earnings</th>}
                </tr>
              </thead>
            }
            renderRow={(quote) => {
                  const live = !!quote.asOf && liveIds.includes(quote.id);
                  const t = extra[quote.symbol];
                  return (
                    <tr key={quote.id} ref={track?.(quote.id)} className="border-b border-border last:border-0">
                      <td className="px-3 py-1.5">
                        <button type="button" onClick={() => onOpen(quote)} className="group -my-2 flex min-h-11 min-w-11 flex-col items-start justify-center text-left">
                          <span className="font-mono font-medium text-fg group-hover:text-primary">{quote.symbol}</span>
                          {/* On a phone the name column is hidden, so the name rides under the symbol. */}
                          <span className="max-w-[9rem] truncate text-xs text-muted sm:hidden">
                            {live ? <span className="text-primary">Live · </span> : null}
                            {fundLabel(quote.symbol, quote.name)}
                          </span>
                        </button>
                      </td>
                      <td className="hidden max-w-[22rem] px-3 py-1.5 text-muted sm:table-cell xl:max-w-[16rem]" title={quote.name}>
                        <span className="block truncate">{fundLabel(quote.symbol, quote.name)}</span>
                        {/* Coins: the ten-driver strip from the last daily snapshot (coin-drivers.tsx), display only. */}
                        {kind === "crypto" && <CoinDriverStrip coin={quote.symbol} className="mt-1" />}
                      </td>
                      <td className="hidden px-3 py-1.5 font-mono text-xs sm:table-cell">{(() => {
                        const st = rowStatus({ asOf: quote.asOf, kind: quote.kind, symbol: quote.symbol, live, streamed: quote.kind === "crypto" ? (quote.venue === "kraken" ? krakenSocket === "live" : quote.venue ? false : socket === "live") : !!quote.feed && tape === "live" && (!streamingFeeds || streamingFeeds.has(quote.feed)), now, readTime: quote.readTime });
                        return <span className={st.tone === "live" ? "text-primary" : st.tone === "stream" ? "text-fg" : "text-muted"}>{st.text}</span>;
                      })()}</td>
                      <td className="px-3 py-1.5 text-right font-mono">
                        {/* tabs13: a currency rate to four decimals under 20 (EUR read "1.07", a 0.5% move hidden in the rounding). */}
                        {quote.price > 0 ? fmt(quote.price, quote.kind === "fx" && quote.price < 20 ? 4 : 2) : "–"}
                        {quote.price > 0 && listingCurrency(quote.id) ? <span className="ml-1 text-xs text-muted">{listingCurrency(quote.id)}</span> : null}
                        {/* The status column is hidden on a phone, so the print's age rides under the price. */}
                        <span className={`block text-[11px] sm:hidden ${live ? "text-primary" : "text-muted"}`} suppressHydrationWarning>{printAge(quote.asOf, now, live)}</span>
                        {showTrend && (
                          <span className="block text-[11px] text-muted md:hidden">{trendWaiting(t) ? "5d and 20d: reading…" : <>5d {signedPct(t?.ret5)} · 20d {signedPct(t?.ret20)}</>}</span>
                        )}
                      </td>
                      <td className={`px-4 py-2 text-right font-mono ${quote.price > 0 && pct(quote.change) !== "0.00%" ? (quote.change > 0 ? "text-up" : "text-down") : "text-muted"}`}>{quote.price > 0 ? changeText(quote.id, quote.price, quote.change, pct) : "–"}{quote.price > 0 && quote.sinceLastTrade ? <span className="block text-[11px] font-sans text-muted" title={SINCE_LAST_TRADE.title}>{SINCE_LAST_TRADE.text}</span> : null}</td>
                      {showSignal && <td className="hidden px-3 py-1.5 sm:table-cell"><SignalCellView cell={signalCells.cells.get(signalKeyOf(quote))} notRead={signalCells.notRead.get(quote.id) ?? (quote.group === "World stock indexes" ? WORLD_INDEX_NOT_READ : undefined)} /></td>}
                      {showTrend && <td className={`hidden px-4 py-2 text-right font-mono md:table-cell ${toneOfText(signedPct(t?.ret5))}`}>{trendWaiting(t) ? <span className="text-xs text-muted">reading…</span> : signedPct(t?.ret5)}</td>}
                      {showTrend && <td className={`hidden px-4 py-2 text-right font-mono md:table-cell ${toneOfText(signedPct(t?.ret20))}`}>{trendWaiting(t) ? <span className="text-xs text-muted">reading…</span> : signedPct(t?.ret20)}{t?.from === "yahoo" ? <span className="ml-0.5 text-muted" title="From Yahoo Finance's daily closes: the scan does not cover this row">·</span> : null}</td>}
                      {showTrend && <td className="hidden whitespace-nowrap px-3 py-2 text-right font-mono text-xs text-muted xl:table-cell">{(() => { const d = nextEarnings(quote.symbol); return d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : looksLikeFund(quote.symbol, quote.name) ? <span title="A fund reports no earnings">fund</span> : catalystIdx ? <span className="font-sans" title="No upcoming earnings date in the site's stored earnings calendar for this stock (the calendar lists the dates companies have announced)">none set</span> : "–"; })()}</td>}
                    </tr>
                  );
            }}
          />
          {!rows.length && (
            <p className="px-4 py-3 text-sm text-muted">
              {query.trim() ? <>Nothing on this list matches “{query.trim()}”. </> : onlyBuys ? `${kind === "equity" ? noBuysHere(signalCells) : "Nothing on this list is a BUY at the last stored close."} ` : "Nothing on this list yet. "}
              {query.trim() && (
                <button type="button" className="text-primary hover:underline" onClick={() => onQuery("")}>Clear the filter</button>
              )}
              {query.trim() ? " · " : ""}Find (Ctrl or ⌘ K) searches every market the site carries.
            </p>
          )}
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
      {rows && !rows.length && <p className="px-4 py-4 text-sm text-muted">No covered company reports in the next eight trading days, and the Fed date did not load.</p>}
      <ul>
        {(rows ?? []).map((row) => (
          <li key={`${row.when}-${row.name}`} className="border-b border-border px-4 py-3 last:border-0">
            <p className="font-mono text-xs text-muted">{row.when}</p>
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
  const track = useTrackRecord();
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
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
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
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {rows.map((card) => (
                <article key={card.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-medium">{card.title}</p>
                    {card.forecastF != null && <p className="font-mono text-sm text-primary">{card.forecastF}°F</p>}
                  </div>
                  {card.when ? <p className="font-mono text-xs text-muted">{card.when} UTC</p> : null}
                  <ul className="mt-3 space-y-2">
                    {card.rows.map((row) => (
                      <li key={row.label} className={`flex items-center gap-3 ${row.forecast ? "rounded-md bg-primary/10 px-2 py-1" : ""}`}>
                        <span className="min-w-0 flex-1 text-sm">
                          {row.label}
                          {row.forecast ? <span className="mt-0.5 block text-xs uppercase tracking-wider text-primary">Forecast</span> : null}
                        </span>
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                          <span className={`block h-full rounded-full ${row.forecast ? "bg-primary" : "bg-up/70"}`} style={{ width: `${Math.round(row.crowd * 100)}%` }} />
                        </span>
                        <span className="w-12 text-right font-mono text-sm text-up">{crowdPct(row.crowd)}</span>
                        {row.ours != null && (
                          <span className="w-16 text-right font-mono text-xs text-muted" title={["What 81 ensemble forecasts say.", track(`crowd-ours:${group}`) ?? track("crowd-ours")].filter(Boolean).join(" ")}>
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
          <p className="text-xs uppercase tracking-wider text-muted">{card.label}</p>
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
  return `${row.label}: ${row.question.toLowerCase()} ${pct1(row.rate)} of the time on ${names} names (${row.n.toLocaleString("en-US")} cases, 95% range ${pct1(row.low)} to ${pct1(row.high)}). Any day did the same ${pct1(row.baseRate)}. Verdict: ${row.verdict}.`;
}

function TestMetric({ id, label }: { id: string; label: string }) {
  const row = testRow(id, "B");
  if (!row) return null;
  return (
    <Metric
      label={label}
      value={pct1(row.rate)}
      detail={`${row.hits.toLocaleString("en-US")} of ${row.n.toLocaleString("en-US")} cases on ${backtest.groups.B?.length ?? 0} names, each counted once.`}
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
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Group</th>
              <th className="py-1 pr-3 font-medium">State</th>
              <th className="py-1 pr-3 font-medium">Question</th>
              <th className="py-1 pr-3 font-medium text-right">Result</th>
              <th className="py-1 pr-3 font-medium text-right">Cases</th>
              <th className="py-1 pr-3 font-medium text-right">95% range</th>
              <th className="py-1 pr-3 font-medium text-right">Any day</th>
              <th className="py-1 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {backtest.rows.map((row) => (
              <tr key={`${row.group}-${row.id}`} className="border-t border-border">
                <td className="py-2 pr-3">{row.group}</td>
                <td className="py-2 pr-3 font-sans">{row.label}</td>
                <td className="py-2 pr-3 font-sans text-muted">{row.question}</td>
                <td className="py-2 pr-3 text-right">{pct1(row.rate)}</td>
                <td className="py-2 pr-3 text-right">{row.n.toLocaleString("en-US")}</td>
                <td className="py-2 pr-3 text-right">{pct1(row.low)} to {pct1(row.high)}</td>
                <td className="py-2 pr-3 text-right">{pct1(row.baseRate)}</td>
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

function PropsTests() {
  const pc = (x: number | null, digits = 1) => (x == null ? "—" : truePct(x, digits));
  const r = propsResults;
  const agree = r.boxScoreAgreement;
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs uppercase tracking-wider text-muted">NFL props, scored</p>
        <Badge tone="none">Crowd is ahead</Badge>
      </div>
      <p className="mt-2 text-sm">
        {r.all.n.toLocaleString("en-US")} settled rushing-yard, receiving-yard and reception contracts from weeks {r.weeks[0]} to {r.weeks[1]}. For each one the model's chance came from the player's games before that one. Before correction its miss score was {r.all.brier?.toFixed(3)}, against {r.all.flat?.toFixed(3)} for quoting the same rate on everything.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Raw model said</th>
              <th className="py-1 pr-3 font-medium text-right">On average</th>
              <th className="py-1 pr-3 font-medium text-right">Happened</th>
              <th className="py-1 font-medium text-right">Contracts</th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {r.all.bands.map((band) => (
              <tr key={band.band} className="border-t border-border">
                <td className="py-2 pr-3">{bandLabel(band.band)}</td>
                <td className="py-2 pr-3 text-right">{pc(band.said)}</td>
                <td className="py-2 pr-3 text-primary text-right">{band.n ? pc(band.yes / band.n) : "—"}</td>
                <td className="py-2 text-right">{band.n.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">
        The raw model is too sure of itself above about 30%, so a correction is applied. Learned on weeks {r.calibrationTest.learnedOn.join("–")} and judged on weeks {r.calibrationTest.testedOn.join("–")}, it moved the miss score from {r.calibrationTest.before?.toFixed(3)} to {r.calibrationTest.after?.toFixed(3)}. Against the crowd on {r.headToHead.n} recent contracts priced before kickoff: crowd {r.headToHead.crowd?.toFixed(3)}, corrected model {r.headToHead.ours?.toFixed(3)}. The crowd is still better by {r.headToHead.gap?.toFixed(3)}, give or take {r.headToHead.gapSe?.toFixed(3)}.
      </p>
      <p className="mt-2 text-xs text-muted">
        Data check: this project's box scores settle {agree.checked - agree.disagree} of {agree.checked.toLocaleString("en-US")} contracts the same way the exchange did. Re-run with <span className="font-mono">npm run backtest:props</span>.
      </p>
    </section>
  );
}

function DataChecks({ record, screener, nfl, checkedAt }: { record: RecordResult | null; screener: ScreenerResult | null; nfl: NflBoard | null; checkedAt: number | null }) {
  const entryResults = useLoaded(loadEntryResults)?.entryResults ?? null;
  const age = (iso: string | null | undefined) => (iso ? (Date.now() - Date.parse(iso)) / 86400000 : null);
  const days = (n: number | null) => (n == null ? "unknown" : n < 1 ? "today" : `${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"} ago`);
  const lastRun = record?.record?.runs[0]?.at;
  const runAge = lastRun ? (Date.now() - Date.parse(`${lastRun.replace(" ", "T")}:00Z`)) / 3600000 : null;
  const checks: Array<{ what: string; state: string; ok: boolean }> = [
    { what: "Prices", state: checkedAt ? `checked ${Math.max(0, Math.round((Date.now() - checkedAt) / 1000))} seconds ago` : "not loaded", ok: checkedAt != null && Date.now() - checkedAt < 180000 },
    { what: "Collector", state: runAge == null ? "no run recorded" : `last ran ${runAge < 1 ? `${Math.round(runAge * 60)} minutes` : `${runAge.toFixed(1)} hours`} ago`, ok: runAge != null && runAge * 60 <= RUN_LIMIT_MIN },
    { what: "Database", state: record?.record ? (record.record.persistent ? "attached and permanent" : "in memory only") : "not attached", ok: !!record?.record?.persistent },
    { what: "NFL box scores", state: nfl ? `through week ${nfl.throughWeek}, this is week ${nfl.week}` : "not loaded", ok: !!nfl && !nfl.stale },
    { what: "NFL box scores against the exchange", state: `${propsResults.boxScoreAgreement.checked - propsResults.boxScoreAgreement.disagree} of ${propsResults.boxScoreAgreement.checked.toLocaleString("en-US")} settlements agree`, ok: propsResults.boxScoreAgreement.disagree === 0 },
    { what: "Stock list", state: `built ${days(age(screener?.universe.builtAt))}`, ok: (age(screener?.universe.builtAt) ?? 99) < 45 },
    { what: "Stock scan", state: screener?.board?.day ? `latest session ${screener.board.day}, ${screener.board.scanned.toLocaleString("en-US")} stocks` : "none stored", ok: (age(screener?.board?.day) ?? 99) < 5 },
    // tabs35: while the stored results are still arriving the row says so; it is not counted as needing attention.
    { what: "Entry and exit scoring", state: entryResults ? `run ${days(age(entryResults.generatedAt))}` : "reading…", ok: !entryResults || (age(entryResults.generatedAt) ?? 99) < 45 },
    { what: "Weather crowd scoring", state: `run ${days(age(crowdResults.generatedAt))}`, ok: (age(crowdResults.generatedAt) ?? 99) < 45 },
    { what: "Props scoring", state: `run ${days(age(propsResults.generatedAt))}, through week ${propsResults.throughWeek}`, ok: (age(propsResults.generatedAt) ?? 99) < 10 },
    { what: "Trend and pattern scoring", state: `run ${days(age(trendResults.generatedAt))}`, ok: (age(trendResults.generatedAt) ?? 99) < 45 },
  ];
  const stale = checks.filter((check) => !check.ok).length;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Is the data current?</h2>
        <Badge tone={stale ? "pending" : "scored"}>{stale ? `${stale} need attention` : "All current"}</Badge>
      </div>
      <ul className="divide-y divide-border">
        {checks.map((check) => (
          <li key={check.what} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
            <span>{check.what}</span>
            <span className={`text-right font-mono text-xs ${check.ok ? "text-muted" : "text-down"}`}>{check.state}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Report({ record, screener, nfl, checkedAt }: { record: RecordResult | null; screener: ScreenerResult | null; nfl: NflBoard | null; checkedAt: number | null }) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Tests</p>
        <h1 className="mt-1 text-2xl font-semibold">What each method did on past data</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Every table here is written by a script in this project and can be run again. Nothing on this page was typed in by hand. Proof › Track record shows what the same methods have done since they went live.
        </p>
      </section>
      <ViewBar />
      <View k="register"><Standing /></View>
      <View k="register"><RegisterLead /></View>
      {/* tabs11: moved here from Track record, so "Every test ... on the Tests tab" (Bets) lands on the edge table it names. */}
      <View k="edge"><PmEdgeTable /></View>
      <View k="health" className="space-y-4">
      <SiteStatusPanel />
      <HealthPanel />
      <DataChecks record={record} screener={screener} nfl={nfl} checkedAt={checkedAt} />
      </View>
      <View k="scoreboard"><ForwardScoreboard /></View>
      <View k="market"><ModelVsMarketPanel /></View>
      <View k="timing" className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-4">
        <h2 className="text-base font-semibold">When to buy: three registered tests</h2>
        <p className="mt-1 text-sm text-muted">Each rule was written down before its data was read. Short answers: the time of day made no clear difference for stocks and funds; going in all at once beat spreading it over months only for single stocks, though spreading softened the bad cases; and the day after a big earnings move was no better an entry than any other day.</p>
      </section>
      <EntryOpenClose />
      <EntrySpread />
      <EntryEarnings />
      <EntryTests />
      </View>
      <View k="other" className="space-y-4">
      <CrowdTests />
      <PropsTests />
      <TrendTests />
      <StatsContext />
      </View>
    </div>
  );
}

function BtcCard({ price, pulse }: { price: number | null; pulse: BtcPulse | null }) {
  const track = useTrackRecord();
  const now = useNow();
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
        {settle != null ? ` · closes ${new Date(settle).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}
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
              <p className="text-xs uppercase tracking-wider text-muted">Estimated close</p>
              <p className="font-mono text-3xl font-semibold tracking-tight">{fmt(est.mid)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-muted">80% range</p>
              <p className="font-mono text-lg">{fmt(est.low)} to {fmt(est.high)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-muted">Closes above its open</p>
              <p className={`font-mono text-lg ${est.pAbove >= 0.5 ? "text-up" : "text-down"}`} title={track("btc15") ?? undefined}>{Math.round(est.pAbove * 100)}%</p>
            </div>
          </div>
          <p className="mt-3 text-sm">
            Live <span className="font-mono">{fmt(live)}</span>. The window opened at <span className="font-mono">{fmt(pulse.line)}</span>, so price is {fmt(Math.abs(live - pulse.line))} {live >= pulse.line ? "above" : "below"} it. The estimate moves with every print and the range narrows as the window runs out.
          </p>
          <Fold summary="How this estimate works" hint="fit, scores and limits" className="mt-3" inset>
            <p className="text-xs text-muted">
              Fitted on the older 60% of {model.windows.toLocaleString("en-US")} windows from the last {pulse.days} days, then scored on the {model.testWindows.toLocaleString("en-US")} it had not seen. The 80% range held the close {share(model.cover80)} of the time ({model.cover80.hits.toLocaleString("en-US")} of {model.cover80.n.toLocaleString("en-US")}). When it gave one side 70% or more, that side won {share(model.conf70)} of {model.conf70.n.toLocaleString("en-US")} times. Its error score is {model.brier.toFixed(3)} against {model.brierFlat.toFixed(3)} for always saying 50%. The range is widened or narrowed for the hour in New York and for weekday or weekend, because the busy stretch follows the US stock session: four moves in five reach about {Math.round((Math.max(...model.hourScale) - 1) * 100)}% further than usual at the liveliest hour of the week. On unseen windows it held {share(model.coverBusy)} in the liveliest quarter of the week and {share(model.coverQuiet)} in the quietest. Those figures come from shapes learned on the older windows; the estimate shown is then refitted on every window, so it does not ignore the newest weeks.{model.sideBy?.[1]?.n ? ` Five minutes in, the favored side was quoted at ${(model.sideBy[1].quoted * 100).toFixed(1)}% on average and won ${share(model.sideBy[1])}; ten minutes in, ${(model.sideBy[2].quoted * 100).toFixed(1)}% and ${share(model.sideBy[2])}.${(model.temper?.[1] ?? 1) < 1 ? " The five-minute figure is deliberately pulled toward 50%, because untouched it ran about three points too sure." : ""}` : ""}
            </p>
            <p className="mt-1 text-xs text-muted">
              Nearly all of that comes from where price already sits against the open, which anyone trading this window can also see. It is a best estimate of the close, not an entry.
            </p>
          </Fold>
          <Suspense fallback={null}><BtcTestLine className="mt-2" /></Suspense>
        </>
      )}
    </section>
  );
}

function PremarketSection({ premarket, names, onOpen }: { premarket: ScreenerResult["premarket"]; names: ScreenerResult["names"]; onOpen: (market: Found, price: number, change: number) => void }) {
  const scan = premarket.scan;
  const today = nyClock(Date.now()).day;
  const fresh = scan != null && scan.day === today;
  const signed = (x: number) => fmtSignedPct(x, 1);
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Before the open</h2>
          <span className="text-xs text-muted">{fresh ? `${scan.rows.length} flagged · read ${time(scan.at)} New York time` : "not run yet today"}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          Each weekday from 8:00 a.m. New York time until the open, about every half hour, each stock's last pre-market trade is compared with its last close. A stock is listed when that gap is at least {PREMARKET_MULTIPLE} times its own usual daily move. The trades come from one exchange (IEX, through Alpaca's free feed), which sees a small share of pre-market trading: many stocks have no trade to read, and one small trade can sit far from where the stock opens. A split or dividend overnight can look like a gap. This is a list of what moved, not of what to buy: the after-close version of this flag showed no edge.
        </p>
        {!premarket.connected && <p className="mt-2 text-xs text-down">Alpaca is not connected on this host, so this scan cannot run.</p>}
        {premarket.connected && !fresh && <p className="mt-2 text-xs text-muted">Today's scan has not run yet{scan ? `; the last one was for ${scan.day}` : ""}. Outside those hours the lists below, from the last finished session, are the newest there is.</p>}
        {fresh && <p className="mt-2 text-xs text-muted">{scan.traded.toLocaleString("en-US")} of {scan.asked.toLocaleString("en-US")} stocks had a pre-market trade to read. Gaps are measured from the close of {scan.closeDay ?? "the last session"}.</p>}
      </div>
      {fresh && scan.rows.length > 0 && (
        <ul className="grid grid-cols-1 divide-y divide-border md:grid-cols-2 md:divide-y-0">
          {scan.rows.map((row) => {
            const market = names[row.symbol];
            return (
              <li key={row.symbol}>
                <button type="button" disabled={!market} onClick={() => market && onOpen(market, row.price, row.gap)} className="flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left hover:bg-bg">
                  <span className="min-w-0">
                    <span className="font-mono text-sm">{row.symbol}</span>
                    <span className="ml-2 truncate text-xs text-muted">{market?.n ?? ""}</span>
                  </span>
                  <span className="min-w-0 max-w-[65%] text-right">
                    <span className={`text-sm tabular-nums ${toneOfText(signed(row.gap))}`}>{signed(row.gap)}</span>
                    <span className="ml-2 text-xs text-muted">{Math.abs(row.multiple).toFixed(1)}× usual · {row.price.toFixed(2)} at {time(row.tradedAt)}{Number.isFinite(row.prevClose) ? ` · last close ${row.prevClose.toFixed(2)}` : ""}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {fresh && scan.rows.length === 0 && <p className="px-4 py-3 text-sm text-muted">No stock with a pre-market trade has moved that far this morning.</p>}
    </section>
  );
}

type ScreenSort = "size" | "z" | "d1" | "d5" | "d20" | "volume";
function Screener({ result, onOpen, onOpenAny, breakout, failed = false, frame }: { /** uiux9 item 4: How to read and the Signals strip, under this page's header. */ frame?: ReactNode; result: ScreenerResult | null; /** tabs32: the scan's read failed (the note above says when and why), so it is not "Loading…" for good. */ failed?: boolean; onOpen: (market: Found, price: number, change: number) => void; onOpenAny: (row: SnapRow) => void; /** The breakout watchlist, drawn by the desk; it sits in its own sub-tab (nav2). */ breakout?: ReactNode }) {
  const [order, setOrder] = useState<ScreenSort>("size");
  // The heavy-volume list for the same session, so a flagged row can show its volume against usual (one stored read).
  const fetchSpikes = useServerFn(loadSpikes);
  const [spikes, setSpikes] = useState<SpikesResult | null>(null);
  // screener2: the every-stock list's counts for the header (one stored read).
  const fetchEvery = useServerFn(loadEveryCounts);
  const [every, setEvery] = useState<Awaited<ReturnType<typeof loadEveryCounts>>["counts"]>(null);
  useEffect(() => {
    let alive = true;
    fetchSpikes().then((got) => alive && setSpikes(got)).catch(() => {});
    fetchEvery().then((got) => alive && setEvery(got.counts)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [fetchSpikes, fetchEvery]);
  if (!result) return <>{breakout}<p className="mt-4 text-sm text-muted">{failed ? "The latest scan did not load; the line above says why, with a button to ask again." : "Loading the latest scan…"}</p></>;
  const board = result.board;
  const volumeOf = new Map(spikes?.day && spikes.day === board?.day ? spikes.rows.map((r) => [r.symbol, r.volumeRatio]) : []);
  const sortRow = (a: ScreenRow, b: ScreenRow) => {
    const num = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? -Infinity : x);
    switch (order) {
      case "z": return num(Math.abs(b.z ?? NaN)) - num(Math.abs(a.z ?? NaN));
      case "d1": return num(Math.abs(b.ret1)) - num(Math.abs(a.ret1));
      case "d5": return num(b.ret5) - num(a.ret5);
      case "d20": return num(b.ret20) - num(a.ret20);
      case "volume": return num(volumeOf.get(b.symbol)) - num(volumeOf.get(a.symbol));
      default: return (result.names[b.symbol]?.cap ?? 0) - (result.names[a.symbol]?.cap ?? 0);
    }
  };
  const pc = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(1)}%` : "—");
  const signed = (x: number, digits = 1) => fmtSignedPct(x, digits);
  const avgMove = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : signed(x, 2));
  const column: Record<string, "surge" | "plunge" | "high63" | "low63"> ={ surge: "surge", plunge: "plunge", high: "high63", low: "low63" };
  // The $1B+ scan's own header (stage B moved it from the page header into its sub-tabs).
  const scanHeader = (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <h2 className="text-base font-semibold">{board?.day ? `${board.scanned.toLocaleString("en-US")} stocks worth $1 billion or more scanned for ${board.day}` : "No scan stored yet"}</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">US stocks worth $1 billion or more that did something unusual at the last close.</p>
      <Fold summary="How this works" hint="what is scanned and how flags are judged" className="mt-3" inset>
        <p className="text-sm text-muted">
          Every US-listed stock worth $1 billion or more is measured after each close: {result.universe.markets.toLocaleString("en-US")} of the {result.universe.listed.toLocaleString("en-US")} listed. A flag says something measurable happened today. Whether it has meant anything afterwards is shown beside each one, on history and since this scan began. Use the search bar at the top to open any of them.
        </p>
      </Fold>
      {result.unavailable && <p className="mt-3 text-sm text-down">The stored scans could not be read: {result.unavailable}</p>}
      {board?.day && (() => {
        // Which session the lists are from, when a later one has closed but is not scanned yet (audit H5).
        const closed = lastClosedSession(Date.now(), 20);
        const behind = sessionsBetween(board.day, closed);
        return (
          <>
            <p className="mt-3 font-mono text-xs text-muted">
              Close of {board.day} · {board.scanned.toLocaleString("en-US")} of {result.universe.markets.toLocaleString("en-US")} stocks measured{board.scanned < result.universe.markets * 0.8 ? " (a partial scan)" : ""} · {board.days} sessions stored
            </p>
            <p className="mt-1 font-mono text-xs text-muted">
              {result.wide
                ? `Wider scan, close of ${result.wide.day}: ${result.wide.asked.toLocaleString("en-US")} of ${result.wide.total.toLocaleString("en-US")} other listed stocks and ADRs asked for, ${result.wide.measured.toLocaleString("en-US")} measured${result.wide.done ? "" : " (in progress)"} · listed below`
                : "Wider scan of the other listed stocks and ADRs: – (none stored yet)"}
            </p>
            {behind > 0 && (
              <p className="mt-2 rounded-md border border-down/50 px-3 py-2 text-sm text-down">
                These lists are from the {board.day} close; {behind} later {behind === 1 ? "session has" : "sessions have"} not been scanned yet.
              </p>
            )}
          </>
        );
      })()}
      {board?.day && (
        <div className="mt-3 flex gap-1.5 overflow-x-auto" role="group" aria-label="Order every list by">
          {([["size", "Largest"], ["z", "× usual move"], ["d1", "Day move"], ["d5", "5 days"], ["d20", "20 days"], ["volume", "Volume × usual"]] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setOrder(id)} aria-pressed={order === id} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${order === id ? "border-primary text-primary" : "border-border text-muted"}`}>{label}</button>
          ))}
        </div>
      )}
      {order === "volume" && !volumeOf.size && <p className="mt-2 text-xs text-muted">No heavy-volume list is stored for this trading day yet, so the volume order has nothing to sort by.</p>}
    </section>
  );
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Screener</p>
        {/* screener2 stage B (owner 2026-12-20: "lets upgrade the screener page to cover all stocks"): the header is the
            whole universe's; the $1B+ scan's own header and lines are in its sub-tabs below. */}
        {/* tabs25: the counts were the title (five lines on a phone once read, two before), so every sub-tab moved 96 px or
            more as they landed (0.11 to 0.17 on seven phone views, live check 50757580229). The title is fixed, the counts are
            one held line, and what they leave out is one tap away. */}
        <h1 className="mt-1 text-2xl font-semibold">Every US stock and fund the site holds a price for</h1>
        <p className="mt-2 min-h-[6.25rem] max-w-5xl text-sm sm:min-h-[2.5rem]" data-every-counts>
          {every?.rows
            ? `${every.rows.toLocaleString("en-US")} stocks and funds · ${every.today.toLocaleString("en-US")} priced at the ${every.day} close${newerWords(every)} · ${every.measuredToday.toLocaleString("en-US")} measured · ${every.readToday.toLocaleString("en-US")} with a BUY / NOT A BUY reading. Not advice.`
            : "The counts are being read from the store."}
        </p>
        <Fold summary="What is counted, and why some have no reading" className="mt-2" lazy>
          <p className="text-xs text-muted">Every US-listed and OTC stock, ADR and fund with a stored close, each with its close date and source.</p>
          {every?.rows ? <p className="mt-2 font-mono text-xs text-muted" data-every-coverage>{coverageLine(every)}</p> : null}
          {every?.whyNo?.text?.length ? (
            // screener4 S1: every listing without a reading, under one named reason.
            <>
              <p className="mt-2 text-xs font-medium">{(every.whyNo.rows - every.whyNo.read.n).toLocaleString("en-US")} have no BUY / NOT A BUY reading:</p>
              <ul className="mt-1 space-y-1 text-xs text-muted" data-every-why-no>
                {every.whyNo.text.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
        </Fold>
      </section>
      {frame}

      <ViewBar />
      <View k="every"><Suspense fallback={<PartLoading name="Every listed stock" rows={8} />}><EveryStock onOpen={(symbol, name) => onOpen({ s: symbol, n: name, sec: "", ind: "", cap: 0 }, 0, 0)} /></Suspense></View>
      <View k="opportunities" className="space-y-4"><BestBuys onOpen={(symbol, name) => onOpen({ s: symbol, n: name, sec: "", ind: "", cap: 0 }, 0, 0)} /><Opportunities onOpen={(symbol, name) => onOpen({ s: symbol, n: name, sec: "", ind: "", cap: 0 }, 0, 0)} /></View>
      <View k="screen"><Suspense fallback={<PartLoading name="Screen everything" rows={8} />}><ScreenAll onOpen={onOpenAny} /></Suspense></View>

      {breakout && <View k="breakout">{breakout}</View>}

      <View k="unusual" className="space-y-4"><ScansToday onOpen={(symbol, name) => onOpen({ s: symbol, n: name, sec: "", ind: "", cap: 0 }, 0, 0)} />{scanHeader}<Suspense fallback={<PartLoading name="Unusual moves" rows={8} />}><ScreenerTable result={result} onOpen={(market) => onOpen(market, 0, 0)} /></Suspense></View>

      <View k="premarket" className="space-y-4">
      <PremarketSection premarket={result.premarket} names={result.names} onOpen={onOpen} />

      <Halts />
      </View>

      <View k="unusual" className="space-y-4">
      {board && board.day && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {SCREENS.map((screen) => {
            const rows = board.rows.filter((row) => row[column[screen.id]]).sort(sortRow);
            const bySector = Object.entries(rows.reduce<Record<string, number>>((acc, row) => {
              const sec = result.names[row.symbol]?.sec || "Other";
              acc[sec] = (acc[sec] ?? 0) + 1;
              return acc;
            }, {})).sort((x, y) => y[1] - x[1]);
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
                      <span className="font-mono text-xs text-primary">{rows.length} on {board.day}</span>
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{screen.blurb}</p>
                  {bySector.length > 1 && <p className="mt-1 text-xs text-muted">By sector: {bySector.slice(0, 6).map(([sec, n]) => `${sec} ${n}`).join(" · ")}{bySector.length > 6 ? ` · ${bySector.length - 6} more` : ""}</p>}
                  <Fold summary="How this flag has done" hint="on history and since the scan began" className="mt-2" inset>
                    {past && (
                      <p className="text-xs text-muted">
                        On ten years of {screenResults.names} of today's largest markets (a sample of survivors, about a quarter of them funds, unlike the stocks scanned here): higher {screenResults.horizon} sessions later {pc(past.first.hits + past.second.hits, pastN)} of {pastN.toLocaleString("en-US")} times, against {pc(past.first.baseHits + past.second.baseHits, pastBaseN)} on any day. Verdict: {past.verdict}.
                      </p>
                    )}
                    {past && (
                      <p className="mt-1 text-xs text-muted">
                        Average move over those {screenResults.horizon} sessions: {avgMove(past.avg)} after a flag, {avgMove(past.baseAvg)} on any day. First half of the ten years: higher {pc(past.first.hits, past.first.n)} of {past.first.n.toLocaleString("en-US")} flags (any day {pc(past.first.baseHits, past.first.baseN)}); second half: {pc(past.second.hits, past.second.n)} of {past.second.n.toLocaleString("en-US")} (any day {pc(past.second.baseHits, past.second.baseN)}).
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted">
                      {live && live.flagged
                        ? `Since this scan began: higher ${pc(live.up, live.flagged)} of ${live.flagged.toLocaleString("en-US")} flags, against ${pc(board.base.up, board.base.n)} for every stock scanned. Average move over those ${screenResults.horizon} sessions: ${avgMove(live.avg)} after a flag, ${avgMove(board.base.avg)} for every stock scanned.`
                        : `Since this scan began: nothing graded yet. A flag is graded ${screenResults.horizon} sessions after it is raised.`}
                    </p>
                  </Fold>
                </div>
                {!rows.length && <p className="px-4 py-6 text-sm text-muted">None on {board.day}.</p>}
                <ul className="max-h-[26rem] divide-y divide-border overflow-auto">
                  {rows.slice(0, 60).map((row) => {
                    const market = result.names[row.symbol] ?? { s: row.symbol, n: row.symbol, sec: "", ind: "", cap: 0 };
                    return (
                      <li key={row.symbol}>
                        <button type="button" onClick={() => onOpen(market, row.close, row.ret1)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2">
                          <span className="min-w-0">
                            <span className="font-mono text-sm">{row.symbol}</span>
                            <span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">{market.n}</span>
                            <span className="block text-xs text-muted">{market.sec}{market.ind ? ` · ${market.ind}` : ""}{market.cap ? ` · $${market.cap >= 1000 ? `${(market.cap / 1000).toFixed(0)}B` : `${market.cap}M`}` : ""}</span>
                          </span>
                          <span className="max-w-[11rem] text-right font-mono text-xs sm:max-w-[20rem]">
                            <span className={toneOfText(signed(row.ret1))}>{signed(row.ret1)}</span>
                            {/* Chips wrap cleanly on a phone instead of breaking mid-phrase. */}
                            <span className="mt-0.5 flex flex-wrap justify-end gap-1 text-[11px] text-muted">
                              {row.z != null && <span className="rounded border border-border px-1">{Math.abs(row.z).toFixed(1)}× move</span>}
                              {volumeOf.has(row.symbol) && <span className="rounded border border-primary/40 px-1 text-primary">{volumeOf.get(row.symbol)!.toFixed(1)}× volume</span>}
                              <span className="rounded border border-border px-1">5d {Number.isFinite(row.ret5) ? signed(row.ret5, 0) : "–"}</span>
                              <span className="rounded border border-border px-1">20d {Number.isFinite(row.ret20) ? signed(row.ret20, 0) : "–"}</span>
                              <TiltChip symbol={row.symbol} className="max-w-full !px-1 !py-0 text-left" focusable={false} />
                              <CongressChip symbol={row.symbol} className="!px-1 !py-0" />
                            </span>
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

      <WideScanSection wide={result.wide} onOpen={(symbol, name) => onOpen({ s: symbol, n: name, sec: "", ind: "", cap: 0 }, 0, 0)} />
      </View>

      <View k="short"><ShortInterestSection /></View>

      <View k="analysts"><AnalystInsider /></View>

      <View k="history"><ScreenHistory /></View>

      <p className="text-xs text-muted">
        {board?.days ? `${board.days} session${board.days === 1 ? "" : "s"} stored so far. ` : ""}The scan runs once a day after the US close. The list of stocks it covers and the screens' history scores are refreshed with each release of the site.
      </p>
    </div>
  );
}

/** The scored record of the lead rule, in the shape the recommendation field wants. */
function leadRecord() {
  const row = factorResults.rows.find((r) => r.id === "momentum");
  if (!row) return null;
  const funds = rotationResults.rows.filter((r) => r.verdict === "holds in both halves").length;
  const outside = outsideCheck();
  const caveat = `${outside.note}${funds ? "" : ` The same rule also showed no edge on ${rotationResults.rows.map((r) => r.label.toLowerCase()).join(", ")}.`}`;
  // Proven means it held here and on complete data over the same years.
  return { first: row.first.gap, second: row.second.gap, winMonths: row.winMonths, months: row.months, proven: row.verdict === "holds in both halves" && outside.confirmed, worstFall: row.top.worstFall, allWorstFall: row.all.worstFall, caveat };
}

/** Candidates: the past year's strongest stocks that are still above where they were a year ago. */
function candidatesOf(plays: PlaysResult | null) {
  return (plays?.plays?.lists.momentum ?? []).filter((pick) => pick.up12 !== false);
}

const capText = (cap: number) => (cap >= 1000 ? `$${(cap / 1000).toFixed(0)}B` : cap ? `$${cap}M` : "");
const gainText = (x: number) => fmtSignedPct(x, 0);

function OpportunityStrip({ plays, onGo, onOpen }: { plays: PlaysResult | null; onGo: (tab: Tab) => void; onOpen: (quote: Quote) => void }) {
  const lead = leadRecord();
  const all = candidatesOf(plays);
  const top = [...all].sort((a, b) => b.cap - a.cap).slice(0, 6);
  return (
    <section className="rounded-xl border border-primary/40 bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-medium">Past-year strongest tenth (not confirmed)</h2>
          <p className="text-xs text-muted">
            {lead ? `The past year's strongest stocks. That group beat the average stock in ${Math.round(lead.winMonths * 100)}% of ${lead.months} months.` : "The past year's strongest stocks."}
            {(() => {
              const rule = playsCompare.holds.find((row) => row.id === "monthly" && row.holds);
              return rule ? ` The list's rule holds a name until it drops off at a monthly check, ${rule.medianStay} months in the middle case.` : "";
            })()}
          </p>
        </div>
        {lead && <Badge tone={lead.proven ? "scored" : "pending"}>{lead.proven ? "Held up on stocks" : "A lead, not proven"}</Badge>}
      </div>
      {!plays && <p className="px-4 py-4 text-sm text-muted">Loading candidates…</p>}
      {plays && !top.length && <p className="px-4 py-4 text-sm text-muted">No ranking stored yet. The first arrives with the next run after the US close.</p>}
      <ul className="grid divide-border sm:grid-cols-2 xl:grid-cols-3">
        {top.map((pick) => (
          <li key={pick.symbol} className="border-b border-border sm:border-r">
            <button type="button" onClick={() => onOpen({ id: pick.symbol, symbol: pick.symbol, name: pick.name, kind: "equity", price: 0, change: 0 })} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2">
              <span className="min-w-0">
                <span className="font-mono text-sm font-medium">{pick.symbol}</span>
                <span className="ml-2 truncate text-xs text-muted">{pick.name}</span>
                <span className="block text-xs text-muted">{pick.sector} · {capText(pick.cap)} · rank {pick.rank}{pick.months != null ? (pick.months === 1 ? " · new this month" : ` · month ${Math.min(pick.months, 13)} on the list`) : ""}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-mono text-lg text-up">{gainText(pick.score)}</span>
                <span className="block text-xs uppercase tracking-wider text-muted">{(plays?.plays && gainSpan(plays.plays.asOf)) ?? "Ranked gain"}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <PanelLink onClick={() => onGo("plays")}>{all.length ? `See all ${all.length} candidates and why they are here` : "Open opportunities"}</PanelLink>
    </section>
  );
}


/** The registered waiting sentence for an order to buy large US company stock below the price (the 50-in-100 level). */
const STOCK_WAIT = levelsWait.site.rows.find((r) => r.kind === "single-stocks" && r.side === "buy" && r.odds === 0.5) ?? null;
const lowerFirstWord = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

/** Every variable that was scored for picking or timing a stock, with what the test showed and whether the page uses it. */
function variableChecks(): Array<{ name: string; found: string; used: "used" | "shown" | "dropped" }> {
  const pcm = (x: number) => fmtSignedPct(x, 2);
  const out: Array<{ name: string; found: string; used: "used" | "shown" | "dropped" }> = [];
  const lead = factorResults.rows.find((row) => row.id === "momentum");
  const outside = outsideCheck();
  if (lead) out.push({ name: "Twelve-month gain", found: `The top tenth beat the average stock by ${pcm(lead.first.gap)} then ${pcm(lead.second.gap)} a month in this site's history. ${outside.note}`, used: lead.verdict === "holds in both halves" ? "used" : "dropped" });
  for (const row of playsCompare.rows) {
    const better = row.verdict === "better in both halves";
    out.push({ name: row.label, found: `${pcm(row.first.gap)} then ${pcm(row.second.gap)} a month against the whole list. ${row.verdict === "worse in both halves" ? "Worse in both halves." : better ? "Better in both halves." : "No better."}`, used: better ? (row.id === "top-of-list" ? "used" : "shown") : "dropped" });
  }
  const fresh = playsCompare.decay.filter((d) => d.holds).map((d) => d.lag);
  out.push({ name: "How old the list is", found: fresh.length ? `In this site's history the edge cleared the bar only in month ${fresh.join(" and ")} after a list forms.` : "The edge did not clear the bar at any age.", used: "used" });
  const exit = playsCompare.holds.find((row) => row.id === "monthly");
  if (exit) out.push({ name: "When to sell", found: `Five exits scored on this site's history. ${exit.holds ? `Only selling when a name drops off kept the edge; names stayed ${exit.medianStay} months in the middle case.` : "None kept the edge."}`, used: exit.holds ? "used" : "dropped" });
  // Register 2026-12-02-levels-wait-or-now replaced the earlier, unregistered waiting figure (withdrawn).
  const wait = STOCK_WAIT;
  if (wait?.siteSentence) out.push({ name: "Waiting for a lower price to buy", found: `${wait.siteSentence} Registered test ${levelsWait.registerId}; the earlier unregistered waiting figure is withdrawn.`, used: "dropped" });
  const guarded = factorResults.rows.find((row) => row.id === "momentum+market");
  if (guarded) out.push({ name: "Whether the whole market is rising", found: `Holding winners only while the average stock is above its ten-month average: ${pcm(guarded.first.gap)} then ${pcm(guarded.second.gap)} a month. ${guarded.verdict === "holds in both halves" ? "Held." : "Did not clear the bar."}`, used: guarded.verdict === "holds in both halves" ? "used" : "dropped" });
  const spread = factorResults.rows.find((row) => row.id === "momentum+sectors");
  if (spread) out.push({ name: "Spreading across sectors", found: `Taking the top tenth inside each sector: ${pcm(spread.first.gap)} then ${pcm(spread.second.gap)} a month. ${spread.verdict === "holds in both halves" ? "Held, but did not beat the plain list." : "Did not clear the bar."}`, used: "dropped" });
  for (const id of ["momentum6", "reversal", "lowvol", "nearhigh"]) {
    const row = factorResults.rows.find((r) => r.id === id);
    const f = FACTORS.find((x) => x.id === id);
    if (row && f) out.push({ name: f.label, found: `${pcm(row.first.gap)} then ${pcm(row.second.gap)} a month against the average stock. ${row.verdict === "holds in both halves" ? "Held in both halves." : "No edge."}`, used: row.verdict === "holds in both halves" ? "shown" : "dropped" });
  }
  const outsideRules = frenchResults.rules.filter((rule) => rule.id !== "momentum");
  const passed = outsideRules.filter((rule) => rule.rows.some((row) => row.span === "ours" && row.verdict === "holds in both halves"));
  out.push({ name: `${outsideRules.length} more rules on complete data (value, size, profitability, reversal and others)`, found: passed.length ? `${passed.map((rule) => rule.label).join(", ")} cleared the bar since 2001.` : "None cleared the bar since 2001. The table is above.", used: "dropped" });
  out.push({ name: `${signalResults.rows.length - 1} published signals on complete data (earnings surprises, short interest, financial strength and others)`, found: signalResults.usable.length ? `${signalResults.usable.join(", ")} passed in a usable form.` : "None passed in a form a small account could use. The test was registered before its data was read.", used: "dropped" });
  out.push({ name: "Chart patterns, trend rules, macro states, daily screens", found: "Each was scored for whether prices rise or fall next. None held in both halves. The results are on the Tests tab.", used: "dropped" });
  return out;
}

function PlaysPage({ result, onOpen, failed = false }: { result: PlaysResult | null; /** tabs32: the rankings' read failed: say so instead of "Loading candidates…" for good. */ failed?: boolean; onOpen: (pick: { symbol: string; name: string }) => void }) {
  const [sector, setSector] = useState("All");
  const [size, setSize] = useState(0);
  const [order, setOrder] = useState<"strength" | "size">("strength");
  const [only, setOnly] = useState(false);
  const [strong, setStrong] = useState(true);
  const [more, setMore] = useState(false);
  const [allLeft, setAllLeft] = useState(false);
  const [shown, setShown] = useState("reversal");
  const [fresh, setFresh] = useState(false);
  const [lastMonth, setLastMonth] = useState<"any" | "up" | "down">("any");
  const [copied, setCopied] = useState<string | null>(null);
  const pc = (x: number, digits = 1) => fmtSignedPct(x, digits);
  const lead = factorResults.rows.find((row) => row.id === "momentum");
  const guarded = factorResults.rows.find((row) => row.id === "momentum+market");
  const outside = outsideCheck();
  const proven = lead?.verdict === "holds in both halves" && outside.confirmed;
  const pooled = (row: (typeof factorResults.rows)[number]) => (row.first.gap * row.first.months + row.second.gap * row.second.months) / (row.first.months + row.second.months);
  const all = candidatesOf(result);
  const dropped = (result?.plays?.lists.momentum ?? []).length - all.length;
  const sectors = ["All", ...[...new Set(all.map((pick) => pick.sector).filter(Boolean))].sort()];
  const double = playsCompare.rows.find((row) => row.id === "both-spans");
  const holdRule = playsCompare.holds.find((row) => row.id === "monthly" && row.holds);
  const left = result?.plays?.left ?? [];
  const doubles = all.filter((pick) => pick.six).length;
  // The strongest half of the whole top tenth is the narrowing that beat the list in both halves.
  const topHalf = playsCompare.rows.find((row) => row.id === "top-of-list");
  const halfRank = Math.ceil((result?.plays?.lists.momentum ?? []).length / 2);
  const isStrong = (pick: { rank?: number }) => topHalf?.verdict === "better in both halves" && pick.rank != null && pick.rank <= halfRank;
  const strongCount = all.filter(isStrong).length;
  const window = result?.plays ? buyWindow(result.plays.asOf, new Date()) : null;
  const checks = variableChecks();
  const list = all
    .filter((pick) => (sector === "All" || pick.sector === sector) && pick.cap >= size && (!only || pick.six) && (!strong || !strongCount || isStrong(pick)))
    .filter((pick) => (!fresh || pick.months === 1) && (lastMonth === "any" || (pick.month1 != null && (lastMonth === "up" ? pick.month1 >= 0 : pick.month1 < 0))))
    .sort((a, b) => (order === "size" ? b.cap - a.cap : (a.rank ?? 0) - (b.rank ?? 0)));
  const freshCount = all.filter((pick) => pick.months === 1).length;
  // "Since ranked": each candidate's move from the ranking month-end close to the newest stored close, from the scan.
  const fetchSince = useServerFn(loadSinceDay);
  const [since, setSince] = useState<SinceDay | null>(null);
  const rankedAt = result?.plays?.asOf ?? "";
  const sinceKey = all.map((pick) => pick.symbol).join(",");
  // tabs11: each listed stock's one BUY or NOT A BUY today (its Screener row's reading); a place on the ranking is not a reading.
  const read = useSignalCells(all.map((pick) => pick.symbol));
  useEffect(() => {
    if (!rankedAt || !sinceKey) return;
    let alive = true;
    fetchSince({ data: { symbols: sinceKey.split(","), after: rankedAt } }).then((got) => alive && setSince(got)).catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rankedAt, sinceKey]);
  const copyList = () => {
    const text = list.map((pick) => pick.symbol).join(" ");
    void navigator.clipboard?.writeText(text).then(() => setCopied(`${list.length} symbols copied`), () => setCopied("Copy was blocked by the browser"));
    globalThis.setTimeout(() => setCopied(null), 2500);
  };
  const rec = result?.record;
  const factor = FACTORS.find((f) => f.id === shown) ?? FACTORS[0];
  const other = result?.plays?.lists[factor.id] ?? [];
  const select = "rounded-md border border-border bg-bg px-2 py-1.5 text-sm";
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Past-year strongest tenth (not confirmed)</p>
          <Badge tone={proven ? "scored" : "pending"}>{proven ? "Held up on stocks" : "A lead, not proven"}</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">{all.length ? `${all.length} candidates this month` : "Candidates"}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">The stocks that gained the most over the past year and are still above where they stood a year ago.</p>
        {outside.equal && !outside.confirmed && (
          <div className="mt-4 rounded-xl border border-down/50 bg-down/10 px-4 py-3">
            <p className="text-xs uppercase tracking-wider text-down">Checked against complete data: not confirmed</p>
            <p className="mt-1 text-sm">{outside.note}</p>
            <p className="mt-1 text-xs text-muted">The table is further down this page, under "The same rule on complete data". Read every figure from this site's own history, including the ones just below, with that in mind.</p>
          </div>
        )}
        {window && (
          <div className={`mt-4 rounded-xl border px-4 py-3 ${window.state === "open" ? "border-up/50 bg-up/10" : window.state === "last" ? "border-primary/50 bg-primary/10" : "border-down/50 bg-down/10"}`}>
            <p className="text-xs uppercase tracking-wider text-muted">Buy window</p>
            <p className="mt-1 text-lg font-semibold">
              {window.state === "open" && `Open: ${window.daysLeft} day${window.daysLeft === 1 ? "" : "s"} left`}
              {window.state === "last" && "Last day: a new list forms at tonight's close"}
              {window.state === "stale" && "Closed: this list is past its tested month"}
              {window.state === "early" && "Not open yet"}
            </p>
            <Fold summary="What the buy window means" className="mt-2" inset>
              <p className="text-sm text-muted">
                This list was ranked on the {window.formedClose} close. In this site's own history its edge showed only in the first month after a list forms, which runs to {window.closes}.{outside.confirmed ? "" : " On complete data the rule shows no edge since 2001, so the window marks when the list is current, not when buying is known to pay."}{" "}
                {window.state === "open" && `Inside that month no day is better than another. For large US companies, the registered waiting test found: ${lowerFirstWord(STOCK_WAIT?.siteSentence ?? "not shown.")}`}
                {window.state === "last" && "Anything bought today is bought on a list that is replaced tomorrow. The names that stay on the new list carry on; the ones that drop off lose the edge."}
                {window.state === "stale" && "A newer ranking should have replaced it. Until the collector stores one, treat these names as unranked."}
              </p>
            </Fold>
          </div>
        )}
        <Fold summary="How this list works" hint="why these stocks, how sure, the risk" className="mt-4" inset>
          <p className="text-sm text-muted">
            These are the stocks that gained the most over the eleven months ending a month before the ranking, and are still above where they stood a year ago. The latest month is left out on purpose, so the figure on each card is not the plain twelve-month gain. {proven
              ? "Of everything tested on this site, this is the one rule about which stocks to hold that has cleared the bar, here and on complete data."
              : "Of everything tested on this site, that is the one rule about which stocks to hold that has come close to earning its place. It is a lead, not a proven edge."}{" "}
            It is a statement about the group. Any single name can fall, and the group has fallen further than the market at its worst.
          </p>
          {lead && (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-bg px-4 py-3">
                <p className="text-xs uppercase tracking-wider text-muted">Why they are here</p>
                <p className="mt-1 font-mono text-2xl text-primary">{Math.round(lead.winMonths * 100)}%</p>
                <p className="text-xs text-muted">of {lead.months} months, the past year's top tenth beat the average stock, by {pc(pooled(lead))} a month ({sureHalves(lead.first.t, lead.second.t)}).</p>
              </div>
              <div className="rounded-xl border border-border bg-bg px-4 py-3">
                <p className="text-xs uppercase tracking-wider text-muted">How sure</p>
                <p className={`mt-1 font-mono text-2xl ${proven ? "text-up" : "text-fg"}`}>{proven ? "Held up" : "Not proven"}</p>
                <p className="text-xs text-muted">
                  Edge of {pc(lead.first.gap)} a month in the first half of history ({lead.first.t.toFixed(1)} standard errors) and {pc(lead.second.gap)} in the second ({lead.second.t.toFixed(1)}). The bar is 2.0 in both.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-bg px-4 py-3">
                <p className="text-xs uppercase tracking-wider text-muted">The risk</p>
                <p className="mt-1 font-mono text-2xl text-down">{pc(lead.top.worstFall, 0)}</p>
                <p className="text-xs text-muted">worst fall for the top tenth, against {pc(lead.all.worstFall, 0)} for every stock. Winners fall hard when the market turns.</p>
              </div>
            </div>
          )}
          <div className="mt-4 rounded-xl border border-border bg-bg px-4 py-3">
            <p className="text-xs uppercase tracking-wider text-muted">Two checks on that result</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm">
              {lead?.recent && (
                <li>
                  Recent years only, where the fewest failed companies are missing: {lead.recent.map((w) => `${pc(w.gap)} a month over the last ${w.span / 12} years (${w.t.toFixed(1)} standard errors)`).join(", and ")}. The edge is the same size as over the whole history, though that few months cannot settle it alone.
                </li>
              )}
              <li>
                Funds, where nothing is missing: the same rule on {rotationResults.rows.map((r) => `${r.funds} ${r.label.toLowerCase()} (${pc(r.first.gap)} then ${pc(r.second.gap)} a month)`).join(", ")} showed {rotationResults.rows.some((r) => r.verdict === "holds in both halves") ? "an edge on some" : "no edge on any"}. So this is at best something about individual stocks, and it has not been confirmed free of the missing-companies problem.
              </li>
            </ul>
          </div>
          <ul className="mt-4 list-disc space-y-1.5 pl-4 text-sm text-muted">
            {holdRule && <li>How long: in this site's own history, the only exit that kept the edge was the simplest one. {holdRule.label}, checked once a month. A name stayed on the list for {holdRule.medianStay} months in the middle case and {holdRule.meanStay.toFixed(1)} on average. Every longer hold tested below lost the edge.</li>}
            {STOCK_WAIT?.siteSentence && <li>Timing, from the registered waiting test on large US companies: {STOCK_WAIT.siteSentence}</li>}
            {guarded && <li>Holding winners only while the average stock is above its ten-month average: edge {pc(guarded.first.gap)} then {pc(guarded.second.gap)} a month, worst fall {pc(guarded.top.worstFall, 0)}. Verdict: {guarded.verdict}.</li>}
            <li>{factorResults.notes[0]}</li>
            <li>
              {rec && rec.months > 0
                ? `Graded since this site began watching: the list beat the average stock in ${rec.beat} of ${rec.months} months (averaging ${pc(rec.top ?? 0)} a month against ${pc(rec.all ?? 0)}).`
                : `Each month's list is written down and graded a month later against every stock scanned. ${rec?.pending ?? 0} waiting; none graded yet.`}
              {rec?.late ? ` ${rec.late} earlier list${rec.late === 1 ? " was" : "s were"} written later than the cut-off before the next month's first session, so ${rec.late === 1 ? "it is" : "they are"} not counted.` : ""}
            </li>
            <li>The list is the same for everyone. It knows nothing about your situation, and a candidate is not a promise.</li>
          </ul>
        </Fold>
      </section>

      <ViewBar />
      <View k="list">
      <section className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-medium">This month's candidates</h2>
            <p className="text-xs text-muted">
              {result?.plays ? `Ranked at the end of ${result.plays.asOf} across ${result.plays.stocks.toLocaleString("en-US")} stocks.` : "The ranking is refreshed once a day after the close."}
              {dropped > 0 ? ` ${dropped} of the top tenth ${dropped === 1 ? "was" : "were"} left out for falling below their level of a year ago.` : ""}
              {/* Stocks round 5: turnover, from the stored list itself (months on the list; names that left). */}
              {all.length ? ` Turnover: ${freshCount} of ${all.length} are new this month (${Math.round((freshCount / all.length) * 100)}%), ${left.length} left.` : ""}
              {result?.updatedAt ? ` The stored lists were last written ${result.updatedAt} UTC.` : ""}
              {since?.day ? ` "Since ranked" runs from the ${rankedAt} close to the ${since.day} close, from the daily scan; it describes, it does not grade.` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Sector" value={sector} onChange={(event) => setSector(event.target.value)} className={select}>
              {sectors.map((name) => (
                <option key={name} value={name}>{name === "All" ? "All sectors" : name}</option>
              ))}
            </select>
            <select aria-label="Company size" value={size} onChange={(event) => setSize(Number(event.target.value))} className={select}>
              <option value={0}>Any size</option>
              <option value={10000}>$10B and up</option>
              <option value={100000}>$100B and up</option>
            </select>
            {strongCount > 0 && (
              <label className="flex items-center gap-1.5 rounded-md border border-primary/50 bg-bg px-2 py-1.5 text-sm">
                <input type="checkbox" checked={strong} onChange={(event) => setStrong(event.target.checked)} />
                Strongest half only ({strongCount})
              </label>
            )}
            {doubles > 0 && (
              <label className="flex items-center gap-1.5 rounded-md border border-border bg-bg px-2 py-1.5 text-sm">
                <input type="checkbox" checked={only} onChange={(event) => setOnly(event.target.checked)} />
                Six-month winners too ({doubles})
              </label>
            )}
            {freshCount > 0 && (
              <label className="flex items-center gap-1.5 rounded-md border border-border bg-bg px-2 py-1.5 text-sm">
                <input type="checkbox" checked={fresh} onChange={(event) => setFresh(event.target.checked)} />
                New this month ({freshCount})
              </label>
            )}
            <select aria-label="Last month's move" value={lastMonth} onChange={(event) => setLastMonth(event.target.value === "up" ? "up" : event.target.value === "down" ? "down" : "any")} className={select}>
              <option value="any">Any last month</option>
              <option value="up">Up last month</option>
              <option value="down">Down last month</option>
            </select>
            <CsvButton name={`top-ranked-${rankedAt || "month"}`} header={["symbol", "name", "sector", "market_value_musd", "rank", "score", "months_on_list", "last_month_move", "six_month_top_tenth_too", "since_ranked"]} rows={list.map((pick) => [pick.symbol, pick.name, pick.sector, pick.cap, pick.rank ?? null, pick.score, pick.months ?? null, pick.month1 ?? null, pick.six ? "yes" : "no", since?.rows[pick.symbol]?.change ?? null])} className="min-h-11 sm:min-h-0" />
            <button type="button" onClick={copyList} disabled={!list.length} className="min-h-11 rounded-md border border-border px-3 text-sm text-muted hover:text-fg disabled:opacity-50 sm:min-h-0 sm:py-1.5">{copied ?? `Copy ${list.length} symbols`}</button>
            <select aria-label="Order" value={order} onChange={(event) => setOrder(event.target.value === "size" ? "size" : "strength")} className={select}>
              <option value="size">Largest first</option>
              <option value="strength">Strongest first</option>
            </select>
          </div>
        </div>
        {!result && <p className="px-4 py-6 text-sm text-muted">{failed ? "The stored rankings did not load; the line above says why, with a button to ask again." : "Loading candidates…"}</p>}
        {result?.unavailable && <p className="px-4 py-6 text-sm text-down">The stored rankings could not be read: {result.unavailable}</p>}
        {result && !result.unavailable && !all.length && <p className="px-4 py-6 text-sm text-muted">No ranking stored yet. The first arrives with the next run after the US close.</p>}
        {all.length > 0 && !list.length && <p className="px-4 py-6 text-sm text-muted">No candidate matches those filters.</p>}
        {list.length > 0 && <StockBuyState read={read} className="border-b border-border px-4 py-2" />}
        <Boxed label="This month's candidates">
        <ul className="grid grid-cols-1 lg:grid-cols-2">
          {list.slice(0, more ? 400 : 30).map((pick) => (
            <li key={pick.symbol} className="border-b border-border lg:border-r">
              <button type="button" onClick={() => onOpen(pick)} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2">
                <span className="min-w-0">
                  <span className="font-mono text-sm font-medium">{pick.symbol}</span>
                  <span className="ml-2 text-sm">{pick.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{pick.sector}{pick.cap ? ` · ${capText(pick.cap)}` : ""}</span>
                  <span className="mt-1 block" data-play-signal={pick.symbol}><SignalCellView cell={read.cells.get(pick.symbol)} notRead={read.notRead.get(pick.symbol)} /></span>
                  {/* On a phone the six badges fold into one line; the full set shows from the small breakpoint up. */}
                  <span className="mt-1 block truncate text-xs text-muted sm:hidden">
                    {[`Rank ${pick.rank}`, isStrong(pick) ? "strongest twentieth" : null, pick.months === 1 ? "new" : pick.months != null ? `${pick.months >= 12 ? "12+" : pick.months} mo` : null, pick.six ? "6-mo winner" : null, pick.month1 != null ? `last month ${gainText(pick.month1)}` : null].filter(Boolean).join(" · ")}
                  </span>
                  <span className="mt-1.5 hidden flex-wrap gap-1.5 sm:flex">
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs uppercase tracking-wider text-muted">Rank {pick.rank} of {result?.plays?.stocks.toLocaleString("en-US")}</span>
                    <span className="rounded-full border border-up/40 px-2 py-0.5 text-xs uppercase tracking-wider text-up">Above its level a year ago</span>
                    {isStrong(pick) && <span className="rounded-full border border-primary/60 bg-primary/10 px-2 py-0.5 text-xs uppercase tracking-wider text-primary">Strongest twentieth</span>}
                    {pick.months != null && <span className="rounded-full border border-border px-2 py-0.5 text-xs uppercase tracking-wider text-muted">{pick.months === 1 ? "New this month" : pick.months >= 12 ? "On the list a year or more" : `On the list ${pick.months} months`}</span>}
                    {pick.six && <span className="rounded-full border border-primary/50 px-2 py-0.5 text-xs uppercase tracking-wider text-primary">Also a six-month winner</span>}
                    {pick.month1 != null && (
                      <span className={`rounded-full border px-2 py-0.5 text-xs uppercase tracking-wider ${pick.month1 >= 0 ? "border-border text-muted" : "border-down/40 text-down"}`}>Last month {gainText(pick.month1)}</span>
                    )}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-mono text-xl text-up">{gainText(pick.score)}</span>
                  <span className="block text-xs uppercase tracking-wider text-muted">{(result?.plays && gainSpan(result.plays.asOf)) ?? "Ranked gain"}</span>
                  <span className={`mt-0.5 block font-mono text-xs ${toneOfText(signedPct(since?.rows[pick.symbol]?.change))}`} title={since?.day ? `From the ${rankedAt} close to the ${since.day} close, compounded from the stored daily moves` : undefined}>
                    {since?.rows[pick.symbol]?.change == null ? "since ranked: not stored yet" : `since ranked ${signedPct(since.rows[pick.symbol].change)}`}
                  </span>
                  <span className="mt-1 block text-xs text-primary">Chart and levels →</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        </Boxed>
        {list.length > 30 && (
          <button type="button" onClick={() => setMore((open) => !open)} className="w-full px-4 py-2 text-left text-xs text-primary hover:bg-surface-2">
            {more ? "Show the first 30" : `Show all ${list.length}`}
          </button>
        )}
      </section>
      </View>

      <View k="others" className="space-y-4">
      {left.length > 0 && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">Dropped off this month</h2>
            <p className="text-xs text-muted">{left.length} names were on last month's list and are not on this one. Under the list's rule, this is where a name stops being a candidate. Largest first.</p>
          </div>
          <div className="flex flex-wrap gap-1.5 px-4 py-3">
            {(allLeft ? left : left.slice(0, 40)).map((pick) => (
              <button key={pick.symbol} type="button" onClick={() => onOpen(pick)} title={pick.name} className="rounded-full border border-down/40 px-2.5 py-1 font-mono text-xs text-down hover:bg-surface-2">
                {pick.symbol}
              </button>
            ))}
            {left.length > 40 && (
              <button type="button" onClick={() => setAllLeft((v) => !v)} className="min-h-8 px-2 py-1 text-xs text-primary hover:underline">
                {allLeft ? "Show the first 40" : `and ${left.length - 40} more: show all ${left.length}`}
              </button>
            )}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-medium">Names under the other rules</h2>
            <p className="text-xs text-muted">For reference. None of these rules earned a place, so these are not candidates.</p>
          </div>
          <select aria-label="Rule" value={shown} onChange={(event) => setShown(event.target.value)} className={select}>
            {FACTORS.filter((f) => f.id !== "momentum").map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
          </select>
        </div>
        {!other.length && <p className="px-4 py-6 text-sm text-muted">Nothing stored for this rule yet.</p>}
        <ul className="grid sm:grid-cols-2">
          {[...other].sort((a, b) => b.cap - a.cap).slice(0, 20).map((pick) => (
            <li key={pick.symbol} className="border-b border-border">
              <button type="button" onClick={() => onOpen(pick)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2">
                <span className="min-w-0 truncate">
                  <span className="font-mono text-sm">{pick.symbol}</span>
                  <span className="ml-2 text-xs text-muted">{pick.name}</span>
                </span>
                <span className="font-mono text-xs text-muted">{pick.sector}</span>
              </button>
            </li>
          ))}
        </ul>
        {other.length > 0 && (
          <Fold summary={`All ${other.length} names stored for this rule, with their figures`} hint={result?.updatedAt ? `written ${result.updatedAt} UTC` : "in the rule's own order"}>
            <p className="mb-2 text-xs text-muted">
              The list above shows the 20 largest companies. This is everything stored, in the rule's own order. "Rule's number" is the figure the rule ranks on ({factor.blurb}), shown as stored; its unit differs from rule to rule. "Last month" is the stock's price change over the latest month. "Six-month too" marks a stock that is also in the top tenth over six months. None of these rules earned a place, so this is for reference only.
            </p>
            <div className="max-h-[30rem] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-surface uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-2 text-right font-medium">Rank</th>
                    <th className="px-2 py-2 font-medium">Stock</th>
                    <th className="px-2 py-2 font-medium">Sector</th>
                    <th className="px-2 py-2 text-right font-medium">Rule's number</th>
                    <th className="px-2 py-2 text-right font-medium">Last month</th>
                    <th className="px-2 py-2 font-medium">Above a year ago</th>
                    <th className="py-2 pl-2 font-medium">Six-month too</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {other.map((pick, i) => (
                    <tr key={pick.symbol} className="cursor-pointer border-t border-border hover:bg-surface-2" tabIndex={i === 0 ? 0 : -1} data-row-click="" onClick={() => onOpen(pick)}>
                      <td className="py-1.5 pr-2 text-right text-muted">{pick.rank ?? i + 1}</td>
                      <td className="px-2 py-1.5 font-sans"><span className="font-mono text-sm">{pick.symbol}</span> <span className="text-muted">{pick.name}</span></td>
                      <td className="px-2 py-1.5 font-sans text-muted">{pick.sector || "–"}</td>
                      <td className="px-2 py-1.5 text-right">{typeof pick.score === "number" && Number.isFinite(pick.score) ? pick.score.toFixed(3) : "–"}</td>
                      <td className="px-2 py-1.5 text-right">{pick.month1 != null && Number.isFinite(pick.month1) ? pc(pick.month1) : "–"}</td>
                      <td className="px-2 py-1.5 font-sans text-muted">{pick.up12 == null ? "–" : pick.up12 ? "yes" : "no"}</td>
                      <td className="py-1.5 pl-2 font-sans text-muted">{pick.six == null ? "–" : pick.six ? "yes" : "no"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}
      </section>
      </View>

      <View k="tests">
      <Fold summary="How this was tested" hint="complete data, every rule and variable, holding periods" className="rounded-xl border border-border bg-surface">
        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">The same rule on complete data</h2>
              <p className="text-xs text-muted">
                Kenneth French's data library publishes this rule on every US-listed stock, including the ones that later failed. Edge is the top tenth's monthly return minus the average of all ten tenths. The bar is the same: two standard errors in both halves.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Years and weighting</th>
                    <th className="px-2 py-2 font-medium text-right">Edge, first half</th>
                    <th className="px-2 py-2 font-medium text-right">Second half</th>
                    <th className="px-2 py-2 font-medium text-right">Last 5 years</th>
                    <th className="px-2 py-2 font-medium text-right">Top tenth, a year</th>
                    <th className="px-2 py-2 font-medium text-right">Average, a year</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {frenchResults.rows.map((row) => (
                    <tr key={`${row.weight}-${row.span}`} className="border-t border-border">
                      <td className="px-4 py-2 font-sans">
                        {row.spanLabel}
                        <span className="block text-xs text-muted">{row.weightLabel}. {row.from} to {row.to}.</span>
                      </td>
                      <td className="px-2 py-2 text-right">{pc(row.first.gap, 2)} <span className="text-muted">({row.first.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.second.gap, 2)} <span className="text-muted">({row.second.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.recent.gap, 2)} <span className="text-muted">({row.recent.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.top.yearly, 1)}</td>
                      <td className="px-2 py-2 text-muted text-right">{pc(row.average.yearly, 1)}</td>
                      <td className={`px-4 py-2 font-sans ${row.verdict.startsWith("holds") ? "text-up" : "text-muted"}`}>{row.verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted">
              {lead && outside.equal && <li>This site's own history shows the top tenth earning {pc(lead.top.yearly, 0)} a year by simple average since 2001. On complete data it compounded at {pc(outside.equal.top.yearly, 1)}, against {pc(outside.equal.average.yearly, 1)} for the average. The difference is the companies that failed.</li>}
              <li>The two tests are not identical. French sorts every listed stock, tiny ones included, into tenths set by New York Stock Exchange companies; this site ranks about 2,400 companies worth $1 billion or more today. The complete data is still the one to believe.</li>
              {(() => {
                const big = frenchResults.bigMomentum.find((row) => row.span === "ours");
                return big ? <li>To close that gap, the rule was also run among the biggest fifth of companies only, weighted by size, which is the nearest complete-data match to this site's list: {pc(big.first.gap, 2)} then {pc(big.second.gap, 2)} a month since {big.from.slice(0, 4)} ({big.first.t.toFixed(1)} and {big.second.t.toFixed(1)} standard errors). {big.verdict === "holds in both halves" ? "It held." : "No edge there either, so the pretend account no longer follows this list."}</li> : null;
              })()}
              <li>Source: {frenchResults.note} Re-run with <span className="font-mono">npm run backtest:french</span>.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">{frenchResults.rules.length} stock rules on complete data</h2>
              <p className="text-xs text-muted">
                The best-known ways of picking stocks, each from the same library, failed companies included. For every rule the tenth that published research favors was fixed before scoring. Edge is that tenth's monthly return minus the average of all ten, with every stock counted the same.
                {(() => {
                  const since = frenchResults.rules.filter((rule) => rule.rows.some((row) => row.span === "ours" && row.verdict === "holds in both halves")).length;
                  const ever = frenchResults.rules.filter((rule) => rule.rows.some((row) => row.span === "all" && row.verdict === "holds in both halves")).length;
                  return ` Since 2001, ${since === 0 ? "none" : since} of the ${frenchResults.rules.length} cleared the bar. Over each rule's whole record, ${ever} did.`;
                })()}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Rule</th>
                    <th className="px-2 py-2 font-medium text-right">Since 2001, each half</th>
                    <th className="px-2 py-2 font-medium">Verdict</th>
                    <th className="px-2 py-2 font-medium text-right">Whole record, each half</th>
                    <th className="px-2 py-2 font-medium">Verdict</th>
                    <th className="px-2 py-2 font-medium text-right">Last 5 years</th>
                    <th className="px-4 py-2 font-medium">Weighted by size</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {frenchResults.rules.map((rule) => {
                    const cell = (span: string, weight: string) => rule.rows.find((row) => row.span === span && row.weight === weight);
                    const ours = cell("ours", "equal");
                    const all = cell("all", "equal");
                    const sized = [cell("ours", "value"), cell("all", "value")];
                    const tone = (verdict?: string) => (verdict?.startsWith("holds") ? "text-up" : verdict?.startsWith("backwards") ? "text-down" : "text-muted");
                    const short = (verdict?: string) => (verdict ? verdict.replace(" in both halves", "") : "—");
                    return (
                      <tr key={rule.id} className="border-t border-border">
                        <td className="px-4 py-2 font-sans">
                          {rule.label}
                          <span className="block text-xs text-muted">{rule.blurb} {rule.need === "filings" ? "Needs company filings to rank." : "Can be ranked from prices."}</span>
                        </td>
                        <td className="px-2 py-2 text-right">{ours ? <>{pc(ours.first.gap, 2)} <span className="text-muted">({ours.first.t.toFixed(1)})</span>, {pc(ours.second.gap, 2)} <span className="text-muted">({ours.second.t.toFixed(1)})</span></> : "—"}</td>
                        <td className={`px-2 py-2 font-sans ${tone(ours?.verdict)}`}>{short(ours?.verdict)}</td>
                        <td className="px-2 py-2 text-right">{all ? <>{pc(all.first.gap, 2)} <span className="text-muted">({all.first.t.toFixed(1)})</span>, {pc(all.second.gap, 2)} <span className="text-muted">({all.second.t.toFixed(1)})</span><span className="block text-xs text-muted">from {all.from.slice(0, 4)}</span></> : "—"}</td>
                        <td className={`px-2 py-2 font-sans ${tone(all?.verdict)}`}>{short(all?.verdict)}</td>
                        <td className="px-2 py-2 text-right">{ours ? pc(ours.recent.gap, 2) : "—"}</td>
                        <td className="px-4 py-2 font-sans text-muted">{sized.map((row) => short(row?.verdict)).join(" since 2001, ")} overall</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted">
              <li className="text-fg">On complete data, no well-known way of picking stocks has beaten the average stock reliably since 2001. The ones that worked over the long record earned most of it decades ago.</li>
              <li>The figure in brackets is the edge in standard errors; the bar is 2 in both halves. With {frenchResults.rules.length} rules and two spans, one or two would be expected to pass by luck alone, so a lone pass deserves doubt as well.</li>
              <li>This is why the site's own stock tests need this check: its history holds only survivors, and that alone can make a rule look good.</li>
              <li>These are tenths of all listed stocks, re-sorted every month or year by the library. They are returns of groups, before any trading cost.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">The closing test: {signalResults.rows.length - 1} published signals that are not price or ratio sorts</h2>
              <p className="text-xs text-muted">
                Earnings surprises, the reaction to earnings, revenue surprises, short interest, financial strength and analyst revisions: the stock signals with the best published evidence, on complete data from {signalResults.from} to {signalResults.to}. The list, the yardstick, the cost and the pass rule were written down and committed on {signalResults.registered}, before any return was downloaded. Edge is the favored tenth's monthly return minus the market's, with companies weighted by size, which is the form a small account could hold.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Signal</th>
                    <th className="px-2 py-2 font-medium text-right">Weighted by size, each half</th>
                    <th className="px-2 py-2 font-medium text-right">Smallest edge it could have shown</th>
                    <th className="px-2 py-2 font-medium text-right">Every stock equal, each half</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {signalResults.rows.map((row) => {
                    const cell = (side: (typeof row)["sized"]) => (side.months < 120 ? <span className="font-sans text-muted">too few months to read</span> : <>{pc(side.first.gap, 2)} <span className="text-muted">({side.first.t.toFixed(1)})</span>, {pc(side.second.gap, 2)} <span className="text-muted">({side.second.t.toFixed(1)})</span></>);
                    const needed = Math.max(row.sized.first.needed, row.sized.second.needed) * 12;
                    return (
                      <tr key={row.id} className="border-t border-border">
                        <td className="px-4 py-2 font-sans">
                          {row.id === "composite" ? "All eight together" : row.id}
                          <span className="block text-xs text-muted">{row.what}</span>
                        </td>
                        <td className="px-2 py-2 text-right">{cell(row.sized)}</td>
                        <td className="px-2 py-2 text-right">about {(needed * 100).toFixed(0)}% a year</td>
                        <td className="px-2 py-2 text-right">{cell(row.equal)}</td>
                        <td className={`px-4 py-2 font-sans ${row.verdict === "usable" ? "text-up" : "text-muted"}`}>{row.verdict}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted">
              <li className="text-fg">
                {signalResults.usable.length
                  ? `${signalResults.usable.join(", ")} passed in a usable form.`
                  : `None passed in a form a small account could use. Weighted by size, no signal reached two standard errors in both halves even before costs. With these eight added to the ${signalResults.earlierTries} rules above, ${signalResults.earlierTries + signalResults.rows.length - 1} well-known ways of picking stocks have now failed on complete data since 2001, and this site has stopped looking for one in free data.`}
              </li>
              {signalResults.real.length > 0 && (
                <li>
                  "Real but not usable" ({signalResults.real.map((id) => (id === "composite" ? "all eight together" : id)).join(", ")}): it passed only with every stock counted equally, which is dominated by small companies that are costly to trade.
                  {(() => {
                    const all = signalResults.rows.find((row) => row.id === "composite");
                    const net = all?.equal.net.find((n) => n.cost === signalResults.passCost);
                    return net ? ` At a cost of ${(net.cost * 100).toFixed(1)}% a round trip, all eight together were left with ${pc(net.first.gap, 2)} then ${pc(net.second.gap, 2)} a month, which ${net.passes ? "still passes" : "no longer passes"}.` : "";
                  })()}
                </li>
              )}
              <li>"Smallest edge it could have shown" is the gap that would have reached two standard errors in the noisier half. A fail means no edge above that size, not proof of none. Edges after publication are usually 1 to 3% a year, well under what 25 years of data can detect.</li>
              <li>Source: {signalResults.source}. These are returns of groups of stocks, not a list this site could show. Re-run with <span className="font-mono">npm run backtest:signals</span>; the registered rules are in <span className="font-mono">research/register.json</span>.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Every variable that was checked</h2>
              <p className="text-xs text-muted">{checks.length} things were scored for picking or timing a stock. {checks.filter((c) => c.used === "used").length} decide what is on this page, {checks.filter((c) => c.used === "shown").length} are shown as a marker, and the rest were dropped because they did not hold up.</p>
            </div>
            <ul className="divide-y divide-border">
              {checks.map((check) => (
                <li key={check.name} className="flex gap-3 px-4 py-2.5 text-sm">
                  <span className={`mt-0.5 h-fit w-16 shrink-0 rounded-full border px-2 py-0.5 text-center text-xs uppercase tracking-wider ${check.used === "used" ? "border-up/50 text-up" : check.used === "shown" ? "border-primary/50 text-primary" : "border-border text-muted"}`}>{check.used === "used" ? "Used" : check.used === "shown" ? "Marker" : "Dropped"}</span>
                  <span>
                    <span className="font-medium">{check.name}.</span> <span className="text-muted">{check.found}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="border-t border-border px-4 py-3 text-xs text-muted">
              Not on this site at all, so nothing here speaks to them: company earnings and guidance, valuation, analyst ratings, insider and fund buying, options activity, and the tone of news. A name can be on this list and be poor on any of those.
            </p>
          </section>


          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">How long to hold</h2>
              <p className="text-xs text-muted">
                {playsCompare.holds.length} exit rules. Each buys a stock the month it enters the top tenth and keeps it until the stated exit. Edge is the held group's monthly return minus the average stock's. A rule holds only at two standard errors in both halves. {outside.confirmed ? "" : SURVIVOR_NOTE}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Exit</th>
                    <th className="px-2 py-2 font-medium text-right">Typical hold</th>
                    <th className="px-2 py-2 font-medium text-right">Edge, first half</th>
                    <th className="px-2 py-2 font-medium text-right">Second half</th>
                    <th className="px-2 py-2 font-medium text-right">Last 5 years</th>
                    <th className="px-2 py-2 font-medium text-right">A year / worst fall</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {playsCompare.holds.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="px-4 py-2 font-sans">
                        {row.label}
                        <span className="block text-xs text-muted">{row.blurb} About {row.size} held at a time.</span>
                      </td>
                      <td className="px-2 py-2 text-right">{row.medianStay} months <span className="text-muted">(mean {row.meanStay.toFixed(1)})</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.first.gap, 2)} <span className="text-muted">({row.first.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.second.gap, 2)} <span className="text-muted">({row.second.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.recent.gap, 2)} <span className="text-muted">({row.recent.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.yearly, 0)} / {pc(row.worstFall, 0)}</td>
                      <td className={`px-4 py-2 font-sans ${row.holds ? "text-up" : "text-muted"}`}>{row.holds ? "holds in both halves" : "edge lost"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted">
              <li>The typical hold is how long names actually stayed under each rule, not a promise for any one of them. Some left after a month; a few stayed for years.</li>
              <li>No trading cost or tax is charged. Selling after a couple of months is costly on both counts, and that cost comes straight out of the edge.</li>
              <li>Whether a name was new to the list or had been on it for months made no difference that cleared the bar; both are in the table below.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">And the stocks that are not on the list?</h2>
              <p className="text-xs text-muted">Three groups, each held for the following month against the average stock. {outside.confirmed ? "" : SURVIVOR_NOTE}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Group</th>
                    <th className="px-2 py-2 font-medium text-right">Against the average, first half</th>
                    <th className="px-2 py-2 font-medium text-right">Second half</th>
                    <th className="px-2 py-2 font-medium text-right">Last 5 years</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {playsCompare.groups.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="px-4 py-2 font-sans">
                        {row.label}
                        <span className="block text-xs text-muted">{row.blurb} About {row.size.toLocaleString("en-US")} stocks.</span>
                      </td>
                      <td className="px-2 py-2 text-right">{pc(row.first.gap, 2)} <span className="text-muted">({row.first.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.second.gap, 2)} <span className="text-muted">({row.second.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.recent.gap, 2)} <span className="text-muted">({row.recent.t.toFixed(1)} se)</span></td>
                      <td className="px-4 py-2 font-sans text-muted">{row.verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted">
              <li>A stock that drops off the list went on to do about what the average stock did. Dropping off means the edge is gone; it is not a sign the stock will fall.</li>
              <li>The weakest tenth looks strong here, and that is the missing-companies problem in plain view: the past year's worst stocks that went on to fail are not in this history, so only the ones that recovered are counted. It is not a reason to buy losers, and it did not clear the bar anyway.</li>
              <li>The middle trails the average only because both ends sit above it.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Can the list be narrowed?</h2>
              <p className="text-xs text-muted">
                {playsCompare.rows.length} ways of keeping about half of the list, each scored against the whole list from {playsCompare.from} to {playsCompare.to}. A narrower list earns a marker above only by beating the list it came from at two standard errors in both halves. {outside.confirmed ? "" : SURVIVOR_NOTE}
                {double ? ` Stocks that are also six-month winners did: ${pc(double.first.gap, 2)} then ${pc(double.second.gap, 2)} a month more than the list.` : ""}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Kept</th>
                    <th className="px-2 py-2 font-medium text-right">Against the list, first half</th>
                    <th className="px-2 py-2 font-medium text-right">Second half</th>
                    <th className="px-2 py-2 font-medium text-right">Last 5 years</th>
                    <th className="px-2 py-2 font-medium text-right">A year / swing / worst fall</th>
                    <th className="px-2 py-2 font-medium text-right">Return per unit of swing</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {playsCompare.rows.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="px-4 py-2 font-sans">
                        {row.label}
                        <span className="block text-xs text-muted">{row.blurb} About {row.size} stocks.</span>
                      </td>
                      <td className="px-2 py-2 text-right">{pc(row.first.gap, 2)} <span className="text-muted">({row.first.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{pc(row.second.gap, 2)} <span className="text-muted">({row.second.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-2 text-right">{row.recent[0] ? <>{pc(row.recent[0].gap, 2)} <span className="text-muted">({row.recent[0].t.toFixed(1)} se)</span></> : "—"}</td>
                      <td className="px-2 py-2 text-right">{pc(row.kept.yearly, 0)} / {(row.kept.swing * 100).toFixed(0)}% / {pc(row.kept.worstFall, 0)}</td>
                      <td className="px-2 py-2 text-right">{(row.kept.yearly / row.kept.swing).toFixed(2)}</td>
                      <td className={`px-4 py-2 font-sans ${row.verdict.startsWith("better") ? "text-up" : row.verdict.startsWith("worse") ? "text-down" : "text-muted"}`}>{row.verdict}</td>
                    </tr>
                  ))}
                  {playsCompare.rows[0] && (
                    <tr className="border-t border-border text-muted">
                      <td className="px-4 py-2 font-sans">The whole list</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">{pc(playsCompare.rows[0].list.yearly, 0)} / {(playsCompare.rows[0].list.swing * 100).toFixed(0)}% / {pc(playsCompare.rows[0].list.worstFall, 0)}</td>
                      <td className="px-2 py-2 text-right">{(playsCompare.rows[0].list.yearly / playsCompare.rows[0].list.swing).toFixed(2)}</td>
                      <td className="px-4 py-2 font-sans">the yardstick</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted">
              <li>Trying {playsCompare.rows.length} ideas makes it likelier that one clears the bar by luck, so treat a pass here as weaker than a pass on the first try.</li>
              <li>The narrower lists that won also swing more and fell further than the list they came from.</li>
              {double?.recent[0] && <li>Over the last five years alone, the six-month marker added {pc(double.recent[0].gap, 2)} a month ({double.recent[0].t.toFixed(1)} standard errors). {double.recent[0].t >= 2 ? "It has kept its edge recently." : "That is far smaller than over the whole history, so most of its edge may be gone. Read the marker as a description, not a reason."}</li>}
              <li>The missing-companies problem applies with more force to the most extreme winners. Returns here are lifted by it.</li>
              <li>Re-run with <span className="font-mono">npm run compare:plays</span>.</li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">How long a name stays good</h2>
              <p className="text-xs text-muted">
                One month's list followed into later months, each against the average stock over the same month. About {Math.round(playsCompare.carried * 100)}% of a list is still on the next month's list. {outside.confirmed ? "" : SURVIVOR_NOTE}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-px bg-border sm:grid-cols-5">
              {playsCompare.decay.map((d) => (
                <div key={d.lag} className="bg-surface px-4 py-3">
                  <p className="text-xs uppercase tracking-wider text-muted">{d.lag === 1 ? "First month" : `Month ${d.lag}`}</p>
                  <p className={`mt-1 font-mono text-lg ${d.holds ? "text-up" : "text-muted"}`}>{pc(d.first.gap, 2)} · {pc(d.second.gap, 2)}</p>
                  <p className="text-xs text-muted">{d.first.t.toFixed(2)} and {d.second.t.toFixed(2)} standard errors against a bar of 2. {d.holds ? "Holds." : "Does not clear the bar."}</p>
                </div>
              ))}
            </div>
            <p className="border-t border-border px-4 py-3 text-xs text-muted">
              Each cell shows the first and second half of history. {(() => {
                const last = [...playsCompare.decay].reverse().find((d) => d.holds);
                return last ? `The edge clears the bar only through month ${last.lag} after a list is formed, so a name that has dropped off the current list is no longer a candidate here.` : "The edge did not clear the bar at any distance.";
              })()}
            </p>
          </section>

          <section className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">Every rule that was tested</h2>
              <p className="text-xs text-muted">
                {factorResults.rows.length} rules, each run on {factorResults.stocks.toLocaleString("en-US")} stocks month by month from {factorResults.from} to {factorResults.to}. Edge is the top tenth's monthly return minus the average stock's. A rule is proven only at two standard errors in both halves.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Rule</th>
                    <th className="px-2 py-2 font-medium text-right">Edge, first half</th>
                    <th className="px-2 py-2 font-medium text-right">Edge, second half</th>
                    <th className="px-2 py-2 font-medium text-right">Beat the average</th>
                    <th className="px-2 py-2 font-medium text-right">Top tenth: a year / worst fall</th>
                    <th className="px-2 py-2 font-medium text-right">Every stock</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {factorResults.rows.map((row) => {
                    const f = FACTORS.find((x) => x.id === row.id);
                    return (
                      <tr key={row.id} className="border-t border-border">
                        <td className="px-4 py-2 font-sans">
                          {f?.label ?? (row.id === "momentum+sectors" ? "Twelve-month winners, spread across sectors" : "Twelve-month winners, market in an uptrend")}
                          <span className="block text-xs text-muted">{f?.blurb ?? (row.id === "momentum+sectors" ? "The top tenth inside each sector, so the list is not all one industry." : "The same rule, held only while the average stock is above its ten-month average.")}</span>
                        </td>
                        <td className="px-2 py-2 text-right">{pc(row.first.gap)} <span className="text-muted">({row.first.t.toFixed(1)} se)</span></td>
                        <td className="px-2 py-2 text-right">{pc(row.second.gap)} <span className="text-muted">({row.second.t.toFixed(1)} se)</span></td>
                        <td className="px-2 py-2 text-right">{Math.round(row.winMonths * 100)}% of months</td>
                        <td className="px-2 py-2 text-right">{pc(row.top.yearly, 0)} / {pc(row.top.worstFall, 0)}</td>
                        <td className="px-2 py-2 text-muted text-right">{pc(row.all.yearly, 0)} / {pc(row.all.worstFall, 0)}</td>
                        <td className={`px-4 py-2 font-sans ${row.verdict.startsWith("holds") ? "text-up" : "text-muted"}`}>{row.verdict}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted">
              {factorResults.notes.map((line) => (
                <li key={line}>{line}</li>
              ))}
              <li>The yearly figures in this table are twelve times the average month. That runs higher than what the money would have compounded to, and far higher than the complete-data figures above.</li>
              <li>Re-run with <span className="font-mono">npm run backtest:factors</span>. It takes several minutes.</li>
            </ul>
          </section>
        </div>
      </Fold>
      </View>
    </div>
  );
}

function PortfolioPage({ now, onOpen }: { now: PortfolioNow | null | undefined; onOpen?: (symbol: string, name: string) => void }) {
  const fundLive = useFundPrices(now);
  const pc = (x: number | null, digits = 1) => (x == null ? "—" : `${x < 0 && Number(Math.abs(x * 100).toFixed(digits)) !== 0 ? "−" : ""}${Math.abs(x * 100).toFixed(digits)}%`);
  // The gap between two yearly figures shown to one decimal, from the figures as shown, in percentage points and said by its sign.
  const givenUp = (base: number, other: number) => {
    const d = Math.round(base * 1000) / 10 - Math.round(other * 1000) / 10;
    const pts = Math.abs(d).toFixed(1);
    return Math.abs(d) < 0.05 ? "It matched 60/40's yearly return" : d > 0 ? `It gave up ${pts} percentage points a year` : `It earned ${pts} percentage points a year more`;
  };
  const money = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const r = portfolioResults;
  const yard = r.rows.find((row) => row.id === "sixty");
  const calm = r.rows.find((row) => row.id === "parityTrend");
  const better = r.rows.filter((row) => row.verdict.startsWith("better"));
  return (
    <div className="space-y-4">
      <ViewBar />
      <View k="stock" className="space-y-4">
<Suspense fallback={<PartLoading name="Model portfolio" rows={8} screen />}>      <ModelPortfolio />
</Suspense>      </View>
      <View k="rules" className="space-y-4">
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">What each rule holds now</h2>
          <p className="text-xs text-muted">{now ? `From closes through ${now.asOf}. The swing shown is how much these weights moved over the past 60 trading sessions (about three months), as a yearly figure: a description, not a forecast.` : now === null ? "The fund prices did not load." : "Loading fund prices…"}</p>
        </div>
        {now && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="sticky left-0 z-10 bg-surface px-4 py-2 font-medium">Fund</th>
                  <th className="px-2 py-2 font-medium">Trend</th>
                  <th className="px-2 py-2 text-right font-medium">Room to check level</th>
                  <th className="px-2 py-2 font-medium">If the month ended today</th>
                  <th className="px-2 py-2 text-right font-medium">Past 60 trading days' swing</th>
                  <th className="px-2 py-2 text-right font-medium">Last close</th>
                  <th className="px-2 py-2 text-right font-medium">Ten-month average</th>
                  <th className="px-2 py-2 text-right font-medium">Next check level</th>
                  <th className="px-2 py-2 font-medium">Dip day?</th>
                  {RULES.map((rule) => (
                    <th key={rule.id} className="px-2 py-2 text-right font-medium">{rule.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {now.funds.map((fund) => {
                  // The price now (live while streaming, else today's close) against the level the next month-end check uses: a
                  // preview of that check, not the rule's reading (fresh1: roomToLevel, the one formula).
                  const room = roomToLevel(fundLive.get(fund.symbol) ?? fund.price, fund.exit);
                  const preview = room == null || !Number.isFinite(room) ? null : room >= 0 ? "in" : "out";
                  return (
                  <tr key={fund.symbol} className="border-t border-border">
                    <td className="sticky left-0 z-10 bg-surface px-4 py-2 font-sans">
                      {onOpen ? (
                        <button type="button" onClick={() => onOpen(fund.symbol, PORTFOLIO_ASSETS.find(([s]) => s === fund.symbol)?.[1] ?? fund.symbol)} title={`Open ${fund.symbol} on the Chart`} className="cell-tap font-mono text-primary hover:underline">
                          {fund.symbol}
                        </button>
                      ) : (
                        <span className="font-mono">{fund.symbol}</span>
                      )}
                      <span className="ml-2 hidden text-xs text-muted sm:inline">{PORTFOLIO_ASSETS.find(([s]) => s === fund.symbol)?.[1]}</span>
                    </td>
                    <td className={`px-2 py-2 font-sans ${fund.up === false ? "text-down" : fund.up ? "text-up" : "text-muted"}`}>{fund.up == null ? "—" : fund.up ? "up" : "down"}</td>
                    <td className={`px-2 py-2 text-right ${room == null ? "text-muted" : room >= 0 ? "text-up" : "text-down"}`}>{signedPct(room)}</td>
                    <td className="px-2 py-2 font-sans">{preview == null ? "–" : preview === "in" ? (fund.up === false ? <span className="text-up">would come back in</span> : <span className="text-up">stays in</span>) : fund.up === false ? <span className="text-down">stays out</span> : <span className="text-down">would go out</span>}</td>
                    <td className="px-2 py-2 text-right text-muted">{pc(fund.yearlySwing, 0)}</td>
                    <td className="px-2 py-2 text-right">{money(fund.price)}</td>
                    <td className="px-2 py-2 text-right text-muted">{money(fund.line)}</td>
                    <td className="px-2 py-2 text-right text-muted">{money(fund.exit)}</td>
                    <td className="px-2 py-2 font-sans text-muted">{!fund.dip ? "–" : fund.dip.above && fund.dip.low ? "yes" : `no (${fund.dip.above ? "above" : "below"} its 200-session average, ${fund.dip.low ? "at" : "not at"} a ten-session low)`}</td>
                    {now.rules.map((rule) => (
                      <td key={rule.id} className="px-2 py-2 text-right">{rule.weights[fund.symbol] ? pc(rule.weights[fund.symbol], 0) : <span className="text-muted" title="This rule holds none of this fund now">0%</span>}</td>
                    ))}
                  </tr>
                  );
                })}
                <tr className="border-t border-border">
                  <td className="px-4 py-2 font-sans" colSpan={9}>Cash</td>
                  {now.rules.map((rule) => (
                    <td key={rule.id} className="px-2 py-2 text-right">{rule.cash > 0.005 ? pc(rule.cash, 0) : <span className="text-muted" title="This rule holds no cash now">0%</span>}</td>
                  ))}
                </tr>
                <tr className="border-t border-border text-primary">
                  <td className="px-4 py-2 font-sans" colSpan={9}>Swing over the past 60 trading days, as a yearly figure (a description, not a forecast)</td>
                  {now.rules.map((rule) => (
                    <td key={rule.id} className="px-2 py-2 text-right">{pc(rule.yearlySwing, 0)}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {/* tabs11: while the funds load, rows of the table's own height hold its place (portfolio/rules on a phone shifted 0.425 when the table landed). */}
        {now === undefined && (
          <div aria-busy="true" data-holds-table="">
            <div className="h-8 border-b border-border" />
            {PORTFOLIO_ASSETS.map(([symbol]) => (
              <div key={symbol} className="h-9 border-t border-border px-4 py-2"><span className="block h-3 w-16 animate-pulse rounded bg-border" /></div>
            ))}
            <div className="h-10 border-t border-border" />
          </div>
        )}
        {now && (
          <Fold summary="What the columns mean" className="border-t border-border">
            <p className="text-xs text-muted">
              Prices count dividends, as the rules were scored. "Ten-month average" is the fund's average month-end close over the last ten finished months: the trend rules hold a fund only while it closed the last month above that. "Next check level" is what its close must beat at the next month-end check{now.funds[0]?.checkOn ? `, on ${now.funds[0].checkOn}` : ""}, to stay held. "Room to check level" is today's close against that level, and "If the month ended today" says what the check would read at today's close; the real check uses the month-end close, and a few days can change it. "Dip day" is a description of today: the fund is above its 200-session average and closed at the lowest of its last ten sessions. Over the latest session the nine funds moved {now.dayMove != null && Number.isFinite(now.dayMove) ? `${now.dayMove >= 0 ? "+" : "−"}${Math.abs(now.dayMove * 100).toFixed(2)}%` : "–"} on average, which is what holding all nine in equal amounts did that day; one day says nothing about the next.
            </p>
          </Fold>
        )}
      </section>

      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Portfolio</p>
          <Badge tone="scored">Risk scored</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">Model portfolios across nine funds</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">Five ways of spreading money across nine funds, and how each did.</p>
        {yard && calm && (
          <Recommend
            rec={{
              headline: "Trade-off",
              tone: "none",
              text: better.length
                ? `${better.map((row) => RULES.find((x) => x.id === row.id)?.label).join(" and ")} gave more return for the risk than 60/40 in both halves.`
                : `No rule beat a plain 60/40 on return for the risk taken in both halves. If the aim is smaller falls, “${RULES.find((x) => x.id === "parityTrend")?.label}” delivered them, at a price.`,
              why: [
                `60/40 returned ${pc(yard.all.yearly)} a year (the average month × 12, not compounded) with a worst fall of ${pc(Math.abs(yard.all.worstFall), 0)}.`,
                `Equal risk, uptrends only returned ${pc(calm.all.yearly)} a year with a worst fall of ${pc(Math.abs(calm.all.worstFall), 0)}. ${givenUp(yard.all.yearly, calm.all.yearly)} and was in cash ${pc(1 - calm.invested, 0)} of the time on average.`,
                `Return per unit of swing: 60/40 ${yard.first.ratio.toFixed(2)} then ${yard.second.ratio.toFixed(2)} across the two halves; equal risk with the trend filter ${calm.first.ratio.toFixed(2)} then ${calm.second.ratio.toFixed(2)}.`,
                `Risk can be forecast, roughly: next month's swing was within 30% of the forecast in ${pc(r.risk.within30, 0)} of ${r.risk.months} months, and more than 30% above it in ${pc(r.risk.under, 0)}.`,
                "Which trade-off suits depends on how large a fall someone can sit through, which this page cannot know. It is the same for everyone and is not advice about your money.",
              ],
            }}
          />
        )}
        <Fold summary="How this works" hint="the period tested and the risk forecast" className="mt-3" inset>
          <p className="text-sm text-muted">
            Five ways of spreading money across stocks, bonds, gold, real estate and commodities, each run month by month from {r.from} to {r.to} with dividends included. None of them forecasts returns. They use the two things this project has found to be predictable: how much each fund swings, and whether it is above its own trend.
          </p>
          <p className="mt-2 text-xs text-muted">
            More on that risk forecast, over the same {r.risk.months} months: forecast and outcome moved together with a correlation of {Number.isFinite(r.risk.correlation) ? r.risk.correlation.toFixed(2) : "–"} (1 would be a perfect match, 0 no link at all), and in the middle month the swing that followed was {Number.isFinite(r.risk.median) ? r.risk.median.toFixed(2) : "–"} times the forecast (1.00 would be spot on).
          </p>
        </Fold>
      </section>
      </View>

      <View k="scored" className="space-y-4">
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">The five rules, scored</h2>
          <p className="text-xs text-muted">{r.months} months. "A year" is the average month × 12 (not compounded, so a little above a compounded yearly rate when months swing). Ratio is yearly return divided by yearly swing; the two halves split at {r.split}.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Rule</th>
                <th className="px-2 py-2 font-medium text-right">A year</th>
                <th className="px-2 py-2 font-medium text-right">Swing</th>
                <th className="px-2 py-2 font-medium text-right">Worst fall</th>
                <th className="px-2 py-2 font-medium text-right">Ratio: all / 1st / 2nd</th>
                <th className="px-2 py-2 font-medium text-right">Invested</th>
                <th className="px-4 py-2 font-medium">Against 60/40</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {r.rows.map((row) => {
                const rule = RULES.find((x) => x.id === row.id);
                return (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-4 py-2 font-sans">
                      {rule?.label}
                      <span className="block text-xs text-muted">{rule?.blurb}</span>
                    </td>
                    <td className="px-2 py-2 text-right">{pc(row.all.yearly)}</td>
                    <td className="px-2 py-2 text-right">{pc(row.all.swing)}</td>
                    <td className="px-2 py-2 text-down text-right">{pc(row.all.worstFall, 0)}</td>
                    <td className="px-2 py-2 text-right">{row.all.ratio.toFixed(2)} / {row.first.ratio.toFixed(2)} / {row.second.ratio.toFixed(2)}</td>
                    <td className="px-2 py-2 text-muted text-right">{pc(row.invested, 0)}</td>
                    <td className={`px-4 py-2 font-sans ${row.verdict.startsWith("better") ? "text-up" : "text-muted"}`}>{row.verdict}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Fold summary="Each half of the history on its own" hint={`before and after ${r.split}`} className="border-t border-border">
          <p className="mb-2 text-xs text-muted">The table above gives the whole period, with only the ratio split in two. These are the same three figures for each half: the yearly return, the yearly swing, and the worst fall from a high to the low that followed.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="py-2 pr-2 font-medium">Rule</th>
                  <th className="px-2 py-2 text-right font-medium">1st half: a year</th>
                  <th className="px-2 py-2 text-right font-medium">Swing</th>
                  <th className="px-2 py-2 text-right font-medium">Worst fall</th>
                  <th className="px-2 py-2 text-right font-medium">2nd half: a year</th>
                  <th className="px-2 py-2 text-right font-medium">Swing</th>
                  <th className="py-2 pl-2 text-right font-medium">Worst fall</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {r.rows.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="py-2 pr-2 font-sans">{RULES.find((x) => x.id === row.id)?.label ?? row.id}</td>
                    <td className="px-2 py-2 text-right">{pc(row.first.yearly)}</td>
                    <td className="px-2 py-2 text-right">{pc(row.first.swing)}</td>
                    <td className="px-2 py-2 text-right text-down">{pc(row.first.worstFall, 0)}</td>
                    <td className="px-2 py-2 text-right">{pc(row.second.yearly)}</td>
                    <td className="px-2 py-2 text-right">{pc(row.second.swing)}</td>
                    <td className="py-2 pl-2 text-right text-down">{pc(row.second.worstFall, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
        <p className="border-t border-border px-4 py-3 text-xs text-muted">Cash earns nothing here and no trading cost is charged. Re-run with <span className="font-mono">npm run backtest:portfolio</span>.</p>
      </section>
      </View>
    </div>
  );
}

/** The past test's whole-period totals, added up from its two halves, so the copy cannot drift from the file (audit L2). */
const pickPast = (() => {
  const halves = weatherPick.halves;
  const sum = (pick: (h: (typeof halves)[number]) => number) => halves.reduce((a, h) => a + (Number.isFinite(pick(h)) ? pick(h) : 0), 0);
  const month = (iso: string | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" }) : "–");
  const from = halves[0]?.from;
  const to = halves[halves.length - 1]?.to;
  const year = (iso: string | undefined) => (iso ? iso.slice(0, 4) : "–");
  const span = year(from) === year(to) ? `${month(from)} to ${month(to)} ${year(to)}` : `${month(from)} ${year(from)} to ${month(to)} ${year(to)}`;
  return { days: sum((h) => h.days).toLocaleString("en-US"), ours: sum((h) => h.oursRight).toLocaleString("en-US"), crowd: sum((h) => h.crowdRight).toLocaleString("en-US"), span };
})();

function WeatherPage({ cities, after }: { cities: WeatherCity[] | null; /** Parts the desk adds to this page; drawn inside the page's column so the sub-tab bar keeps following (nav2b). */ after?: ReactNode }) {
  const c = crowdResults.corrected;
  const blend = crowdResults.sourceTest;
  const blendScore = blend.sources.find((x) => x.id === blend.source)?.ours ?? c.ours;
  const temp = (x: number | null) => (x == null ? "—" : `${x.toFixed(1)}°F`);
  const closeTime = (iso: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "at a time the exchange has not posted");
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Weather</p>
          <Badge tone="none">Crowd is ahead</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">The next two days' highs and lows: the crowd's odds and ours</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">Each station's temperature ranges, with the crowd's odds next to ours. So far the crowd has been right more often.</p>
        <WeatherLead cities={cities} />
        <Fold summary="How this works" hint="the model and its score" className="mt-3" inset>
          <p className="text-sm text-muted">
            For each station the page shows what people are paying for each temperature range and what this site's model gives it. The model averages three separate weather models (the American GFS, the European ECMWF and the German ICON), moves that by how far the station's official reading has been from the same blend lately, and spreads it by how much those misses varied.
          </p>
          <p className="mt-2 max-w-3xl text-sm">
            Scored on {blend.contracts.toLocaleString("en-US")} settled daily-high contracts: the crowd's miss score was <span className="font-mono text-primary">{blend.crowd?.toFixed(3)}</span>. A single day-ahead forecast scored {c.plain?.toFixed(3)}, the same with the station correction {c.ours?.toFixed(3)}, and the three-model blend with the correction {blendScore?.toFixed(3)}. Each step helped and the crowd is still better. Where the two columns disagree, the crowd has usually been right.
          </p>
          <CombineNote result={crowdResults.combine} ours="this site's forecast" unit="contracts" />
        </Fold>
      </section>
      <ViewBar />
      <View k="record" className="space-y-4">
      <Fold summary="How our pick has done" hint="tested on the past" inset>
        <p className="text-sm text-muted">
          Tested on the past: on {pickPast.days} station-days from {pickPast.span}, each priced a day and a half ahead, our forecast's likeliest range was right {pickPast.ours} times and the crowd's favourite {pickPast.crowd}. It was behind at every station and in every month. Our pick below is still our own forecast, as that is what the pick means (owner decision 2026-12-24); this is how it has done.
        </p>
      </Fold>
      <Fold summary="Charts: model against market" hint="calibration and the running log-loss gap" inset>
        <WeatherModelVsMarket />
      </Fold>
      </View>
      <View k="stations ladders" className="space-y-4">
      {!cities && <p className="text-sm text-muted">Loading forecasts and contracts for seven stations…</p>}
      {cities && !cities.some((city) => city.days.length) && (
        <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
          {cities.length ? "No station has an open contract right now; this fills in once the exchange posts the next days' highs and lows." : "No stations came back from the weather feed this time; see the note above for the reason when it failed."}
        </p>
      )}
      {cities && cities.length > 0 && (
        <p className="text-xs text-muted">
          Prices <ReadAt at={cities[0]?.readAt} every="30 min" />
        </p>
      )}
      </View>
      <View k="stations">
      {cities && cities.some((city) => city.days.length) && (
        <section className="rounded-xl border border-border bg-surface">
          <h2 className="border-b border-border px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted">One line per station: the next open day</h2>
          {/* tabs1 stage A: lead with the day still open; decided days are named once, not once per station. */}
          {decidedLine(cities) ? <p className="border-b border-border px-4 py-2 text-xs text-muted">{decidedLine(cities)}</p> : null}
          <ul className="divide-y divide-border text-xs">
            {cities.filter((city) => city.days.length).map((city) => {
              const d = leadDay(city.days)!;
              // tabs7: the crowd's top range, firm or not; a loose one says "wide quote" (a 5% range was named the favourite).
              const fav = crowdFavourite(d.rows);
              const shut = d.closes ? Date.parse(d.closes) : NaN;
              const left = Number.isFinite(shut) ? Math.round((shut - Date.now()) / 60_000) : null;
              return (
                <li key={city.series} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-2 sm:grid-cols-[10rem_6rem_minmax(0,1fr)_auto]">
                  <span className="truncate font-medium">{city.place} <span className="font-normal text-muted">{city.kind}</span></span>
                  <span className="text-right font-mono text-muted sm:text-left">{d.day}</span>
                  <span className="truncate">
                    crowd {fav ? `${fav.label} ${crowdPct(fav.crowd)}${fav.wide ? " (wide quote: a rough middle)" : ""}` : "no range priced"} · ours {temp(d.center)}{d.center != null ? ` (${forecastIssueNote(city.readAt, d.day, city.today)})` : ""}{d.nws != null ? ` · NWS ${d.nws}°F` : ""}
                  </span>
                  <span className="text-right font-mono text-muted" suppressHydrationWarning>{left == null ? "close –" : left <= 0 ? "closed" : left < 120 ? `closes in ${left} min` : `closes in ${Math.round(left / 60)} h`}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      </View>
      <View k="ladders">
      {cities?.some((city) => city.days.length) ? <BetterPickRule group="Weather" /> : null}
      {/* tabs38: a phone drew all seven stations' ladders, 7,458 px of Weather › Ladders' 12,277 px (live check 51508659654);
          it starts with three and a Show all. The stations view lists every station in one line each. */}
      {/* tabs39: items-start: a station whose only day is folded ("all but decided") kept the height of the open card
          beside it, an empty box of about 600 px (key shot weather-pick@wide, run 51549368103). */}
      <PhoneList as="div" first={3} total={(cities ?? []).length} noun="stations' ladders" className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        {(cities ?? []).map((city) => (
          <section key={city.series} className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">{city.place}, daily {city.kind}</h2>
              <p className="mt-0.5 text-xs text-muted">
                {city.shift != null && city.spread != null
                  ? `On the ${city.sample} of the last 21 days with a full record (an official reading and every model's 24 hours), the official ${city.station} reading ran ${Math.abs(city.shift).toFixed(1)}°F ${city.shift >= 0 ? "above" : "below"} the day-ahead forecast on average, and was within 2°F on ${city.within2} of them.`
                  : `Too few recent days to correct for ${city.station}; the three-model average is used as it stands.`}
                {city.spread != null && Number.isFinite(city.spread) ? ` Those misses were scattered by about ${city.spread.toFixed(1)}°F either side of that average (a measure of scatter, never taken as less than 1°F), and that figure sets how widely our chances are spread across the ranges.` : ""}
              </p>
            </div>
            {city.failed && <p className="px-4 pt-3 text-sm text-down">Kalshi was not read for this station just now, so some of its contracts may be missing. It is asked again on the next refresh.</p>}
            {!city.days.length && !city.failed && <p className="px-4 py-6 text-sm text-muted">No open contracts with a tight quote right now.</p>}
            {(() => {
            const dayBlock = (forecast: WeatherCity["days"][number]) => {
              // A loose range (bid and ask far apart) is shown in the table but never picked (audit H5).
              const crowdTop = forecast.rows.filter((row) => !row.loose).sort((a, b) => b.crowd - a.crowd)[0];
              const oursTop = forecast.rows.filter((row) => !row.loose && row.ours != null).sort((a, b) => (b.ours ?? 0) - (a.ours ?? 0))[0];
              return (
                <div key={forecast.eventId} className="border-b border-border px-4 py-3 last:border-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">{forecast.day}</p>
                    <p className="font-mono text-xs text-muted">
                      ours {temp(forecast.center)}
                      {forecast.nws != null ? ` · Weather Service ${forecast.nws}°F` : ""}
                      {forecast.ensemble != null && city.shift != null ? ` · three models ${temp(forecast.ensemble)}` : ""}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted" suppressHydrationWarning>
                    {forecast.passed ? passedWords(forecast.passed).how : forecast.members > 0 ? `Our figure averages ${forecast.members} weather ${forecast.members === 1 ? "model" : "models"} for this day.` : "No weather model had a figure for this day."}{" "}
                    {new Set(forecast.rows.map((row) => row.closes)).size <= 1
                      ? `Trading closes ${closeTime(forecast.closes)}.`
                      : `Trading closes: ${forecast.rows.map((row) => `${row.label}, ${closeTime(row.closes)}`).join("; ")}.`}
                  </p>
                  {crowdTop && (
                    <div className="mt-2">
                      {/* Owner decision 2026-12-24 ("Yes, our own"): the pick is our forecast's range, outlined when it differs; the price's range stays beside it (stack.ts weatherShownPick). */}
                      {(() => {
                        const shown = weatherShownPick(crowdTop, oursTop?.ours != null ? { label: oursTop.label, ours: oursTop.ours } : null, forecast.settled, crowdPct, forecast.passed ? passedWords(forecast.passed) : null);
                        return <PickPair group="Weather" crowd={crowdTop.label} crowdSub={`${crowdPct(crowdTop.crowd)} at today's prices`} ours={shown.ours} oursSub={shown.oursSub} differs={shown.differs} note={shown.note ?? undefined} />;
                      })()}
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="mt-2 w-full text-left text-sm">
                      <thead className="text-xs uppercase tracking-wider text-muted">
                        <tr>
                          <th className="py-1 pr-3 font-medium">Range</th>
                          <th className="py-1 pr-3 text-right font-medium">Crowd</th>
                          <th className="py-1 text-right font-medium">Ours</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono text-xs">
                        {forecast.rows.map((row) => (
                          <tr key={row.ticker} className={`border-t border-border ${row.loose ? "text-muted grayscale" : ""}`}>
                            <td className="py-1.5 pr-3 font-sans">{row.label}{row.loose ? <span className="ml-1 text-[10px] text-muted">loose quote</span> : null}</td>
                            <td className={`py-1.5 pr-3 text-right ${row === crowdTop ? "text-primary" : ""}`} title={row.loose ? "The bid and the ask are far apart, so this is a rough figure (the last trade, kept inside the quote), not an agreed price. It is never used as a pick." : undefined}>{row.loose ? "about " : ""}{crowdPct(row.crowd)}</td>
                            <td className={`py-1.5 text-right ${row === oursTop ? "text-fg" : "text-muted"}`}>{row.ours == null ? "—" : crowdPct(row.ours)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Recommend
                    compact
                    label="What the record says"
                    rec={recommendEvent({
                      subject: `${city.place}'s ${city.kind} on ${forecast.day}`,
                      crowdFavorite: crowdTop ? { label: crowdTop.label, p: crowdTop.crowd } : null,
                      oursFavorite: oursTop?.ours != null ? { label: oursTop.label, p: oursTop.ours } : null,
                      settled: forecast.settled,
                      crowdScore: blend.crowd,
                      oursScore: blendScore,
                      scoredOn: blend.contracts,
                    })}
                  />
                </div>
              );
            };
            // tabs1 stage A: days still open first; a decided day folds into one line (its ladder is inside).
            const split = splitDecided(city.days);
            return (
              <>
                {/* tabs31: a station's next open days drawn in full made Weather › Ladders 16,186 px tall on a phone once
                    Kalshi listed the next day (10,810 before); a phone starts with the nearest open day. */}
                {split.open.slice(0, 1).map(dayBlock)}
                {split.open.length > 1 && (
                  <PhoneFold holds={`the next ${split.open.length - 1 === 1 ? "open day's ladder" : `${split.open.length - 1} open days' ladders`}`} className="max-sm:px-4">
                    {split.open.slice(1).map(dayBlock)}
                  </PhoneFold>
                )}
                {split.decided.map((forecast) => (
                  <Fold key={forecast.eventId} summary={`${forecast.day}: all but decided`} hint="the crowd can see the thermometer; nothing left to forecast" className="border-b border-border px-4 py-2 last:border-0">
                    {dayBlock(forecast)}
                  </Fold>
                ))}
              </>
            );
            })()}
          </section>
        ))}
      </PhoneList>
      </View>
      <View k="record" className="space-y-4">
      <PickScore group="Weather" />
      <Suspense fallback={<PartLoading name="Weather forward record" rows={8} />}><WeatherForwardRecord /></Suspense>
      <WeatherPickTables />
      </View>
      <View k="more" className="space-y-4">
      <WeatherSweep2Card />
      <Fold summary="More data" hint="normals, live readings, hazards, outlooks" className="rounded-xl border border-border bg-surface">
        <div className="space-y-4">
          <WeatherNormals />
          <WeatherLiveSources />
          <Hazards />
          <WeatherOutlooks />
          <WeatherSweepCard />
        </div>
      </Fold>
      </View>
      {after}
    </div>
  );
}

function PropsPage({ board }: { board: PropBoard | null }) {
  const r = propsResults;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">NFL props</p>
          <Badge tone="none">Crowd is ahead</Badge>
        </div>
        <h2 className="mt-1 text-xl font-semibold">How the site's props model has scored</h2>
        <p className="mt-2 max-w-3xl text-sm text-muted">The lines above show this model's figure as context only: on settled lines it did worse than the crowd's price.</p>
        <Fold summary="How this works" hint="the model and its score" className="mt-3" inset>
          <p className="text-sm text-muted">
            Only games that have not kicked off are listed. For each player the page shows the contract priced nearest to even money, which is his line, with what people are paying and what this site's model gives it. The model works from the player's own earlier games this season and is then corrected for being too sure of itself. It does not know about injuries, weather or the opponent.
          </p>
          <p className="mt-2 max-w-3xl text-sm">
            Scored on {r.all.n.toLocaleString("en-US")} settled contracts. Against the crowd on {r.headToHead.n} recent ones: crowd miss score <span className="font-mono text-primary">{r.headToHead.crowd?.toFixed(3)}</span>, this model {r.headToHead.ours?.toFixed(3)}. The crowd is better, so a gap between the two columns is not an opening by itself.
          </p>
          <CombineNote result={r.combine} ours="this site's model" unit="contracts" />
        </Fold>
        <Recommend
          compact
          label="What the record says"
          rec={{
            headline: "Crowd's price",
            tone: "none",
            text: "Take the crowd's price on each line as the estimate. There is no edge in these lines for this model.",
            why: [
              `On ${r.headToHead.n} recent settled contracts priced before kickoff, the crowd's miss score was ${r.headToHead.crowd?.toFixed(3)} and this model's was ${r.headToHead.ours?.toFixed(3)} (lower is better).`,
              `Reading only a player's last six games, or adjusting for the opposing defense, did not improve the model: ${r.variants.map((v) => `${v.id} ${v.corrected?.toFixed(4)}`).join(", ")}.`,
              "The model does not know about injuries, weather or a change of quarterback. The crowd does.",
              "Where the two columns differ by a lot, check for news before reading it as a mistake by the crowd.",
            ],
          }}
        />
        {board && board.throughWeek > 0 && <p className="mt-2 text-xs text-muted">Player histories run through week {board.throughWeek}. {board.contracts.toLocaleString("en-US")} contracts with a tight quote are open.</p>}
        {board && seasonBehindText(board.seasonBehind, board.throughWeek) && <p className="mt-1 text-xs text-down">{seasonBehindText(board.seasonBehind, board.throughWeek)}</p>}
      </section>
      <PickScore group="Props" />
      <Suspense fallback={<PartLoading name="Player props" rows={8} />}><PropsBook /></Suspense>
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
      {note ? <span className="w-20 shrink-0 text-right font-mono text-xs text-muted">{note}</span> : null}
    </li>
  );
}

function Economy({ events, after }: { events: EconEvent[] | null; /** Parts the desk adds to this page; drawn inside the page's column so the sub-tab bar keeps following (nav2b). */ after?: ReactNode }) {
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "Time not posted");
  const now = useNow();
  const [week, setWeek] = useState(false);
  // How long until a release, in plain words; "–" when the time is not posted.
  const countdown = (iso: string | null) => {
    const t = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(t)) return "–";
    const min = Math.round((t - now) / 60_000);
    if (min <= 0) return "out";
    if (min < 60) return `in ${min} min`;
    if (min < 48 * 60) return `in ${Math.round(min / 60)} h`;
    return `in ${Math.round(min / 1440)} days`;
  };
  const weekEnd = now + 7 * 86_400_000;
  // A find box over the release names, e.g. "CPI" or "jobs" (tabs upgrade 2026-12-07).
  const [find, setFind] = useState("");
  const findWords = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (events ?? []).filter((event) => (!week || (event.when != null && Date.parse(event.when) <= weekEnd)) && findWords.every((w) => event.title.toLowerCase().includes(w)));
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Economy</p>
          <Badge tone="pending">Being graded</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">What is coming out, when, and what the crowd expects</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">The next economic numbers, in the order they come out, with the crowd's pick and ours.</p>
        <Fold summary="How this works" hint="where our pick comes from" className="mt-3" inset>
          <p className="text-sm text-muted">
            Each card is the next release of one number, in the order they arrive, with the prices people are paying on it. For a ladder of "above X" contracts the crowd's middle is the value it puts even money on. Each card shows the crowd's pick and ours. Ours comes from a named outside source where one states a chance for the release (a central-bank nowcast, rate futures); where none does it is the crowd's. On weather contracts the same crowd was well calibrated; these prices are being written down so the same check can be made on economic releases.
          </p>
        </Fold>
        <Fold summary="Charts: model against market" hint="the market's calibration; no model record yet" className="mt-2" inset>
          <EconModelVsMarket />
        </Fold>
      </section>
      <ViewBar />
      <View k="next"><EconLead events={events} /></View>
      <View k="releases" className="space-y-4">
      {events && events.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>
            Prices <ReadAt at={events[0]?.readAt} every="30 min" />
          </span>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a release, e.g. CPI" aria-label="Find an economic release by name" className="ml-auto min-h-9 w-44 rounded-full border border-border bg-bg px-3 text-xs" />
          <button type="button" onClick={() => setWeek((on) => !on)} aria-pressed={week} className={`min-h-9 rounded-full border px-3 ${week ? "border-primary text-primary" : "border-border"}`}>
            {week ? `Releases in the next 7 days (${shown.length})` : "Only the next 7 days"}
          </button>
          <span className="w-full">{showingLine(shown.length, events.length, "releases")}</span>
        </div>
      )}
      {findWords.length > 0 && events && events.length > 0 && !shown.length && (
        <p className="text-sm text-muted">
          No release{week ? " in the next seven days" : ""} matches “{find.trim()}”.{" "}
          <button type="button" className="text-primary hover:underline" onClick={() => setFind("")}>Clear</button>
        </p>
      )}
      {!events && <p className="text-sm text-muted">Loading the next releases…</p>}
      {events && !events.length && (
        <>
          <p className="text-sm text-muted">No economic release is open for trading right now, or the calendar did not load (a note above says so when it failed).</p>
          <ExchangePauseNote className="mt-1" />
        </>
      )}
      {shown.length > 0 ? <BetterPickRule group="Economy" /> : null}
      {/* tabs36: econ/releases was 12,098 px on a phone, 11,082 of it these cards (live check 51334381440). A phone starts
          with the next 5 releases in time order, then "Show all"; a computer draws every card. */}
      <PhoneList as="div" first={5} open={findWords.length > 0} total={shown.length} noun="releases" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {shown.map((event) => (
          <section key={event.id} className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-medium">{event.title}</h2>
              <p className="mt-0.5 font-mono text-xs text-muted" suppressHydrationWarning>{when(event.when)}{event.when ? <span className="text-primary"> · {countdown(event.when)}</span> : null}{Number.isFinite(event.volume) && event.volume > 0 ? ` · ${Math.round(event.volume).toLocaleString("en-US")} contracts traded so far` : ""}</p>
            </div>
            <div className="px-4 py-3">
              <EconPicks event={event} />
              <CardReads reads={event.reads} />
              <ul className="space-y-2">
                {event.rows.map((row) => (
                  <OddsBar key={row.ticker} label={row.label} p={row.crowd} note={row.ours == null ? undefined : `ours ${crowdPct(row.ours)}`} />
                ))}
              </ul>
              {event.ladder && event.curve ? <LadderCurve curve={event.curve} middle={event.middle} title={event.title} /> : null}
              <p className="mt-2 text-xs text-muted" suppressHydrationWarning>
                {new Set(event.rows.map((row) => row.closes)).size <= 1
                  ? `Trading on these lines closes ${event.rows[0]?.closes ? when(event.rows[0].closes) : "at a time the exchange has not posted"}.`
                  : `Trading closes: ${event.rows.map((row) => `${row.label}, ${row.closes ? when(row.closes) : "time not posted"}`).join("; ")}.`}
              </p>
            </div>
          </section>
        ))}
      </PhoneList>
      {week && !findWords.length && events && events.length > 0 && !shown.length && <p className="text-sm text-muted">No release with a posted time falls in the next seven days.</p>}
      </View>
      <View k="record"><PickScore group="Economy" /></View>
      <View k="money" className="space-y-4">
      <FedMoneyCard />
      <EconomyExtras />
      <EconomySweepCard />
      <Sweep3EconomyCard />
      <EconomySweep2Card />
      </View>
      <View k="world"><WorldEconomyCard /></View>
      {after}
    </div>
  );
}

/** The running score of the two picks on one events page, from the site's own forward record. */
let pickTallies: { at: number; value: Promise<PickTally[]> } | null = null;
/** How long one read of the pick record is shared before a card that opens asks again: the collector grades every quarter hour (audit L10). */
const PICK_TALLIES_MS = 15 * 60_000;
/** The pick record, fetched once for the whole page however many cards ask for it, and again once it is a quarter hour old. */
function usePickTallies(): PickTally[] | null {
  const fetchPicks = useServerFn(loadPickRecord);
  const [tallies, setTallies] = useState<PickTally[] | null>(null);
  useEffect(() => {
    let live = true;
    if (!pickTallies || Date.now() - pickTallies.at > PICK_TALLIES_MS) {
      const asked = { at: Date.now(), value: fetchPicks().catch(() => {
        if (pickTallies === asked) pickTallies = null;
        return [] as PickTally[];
      }) };
      pickTallies = asked;
    }
    pickTallies.value.then((t) => live && setTallies(t));
    return () => {
      live = false;
    };
  }, [fetchPicks]);
  return tallies;
}

/**
 * The third line on a card: whichever of the two picks has done better on this page so far (register: our-pick-rule,
 * amendment 2). tabs1 stage A: the reason is the same on every card of a page, so it is said once, above the cards
 * (BetterPickRule), and each card names only the pick and whose it is; the reason stays in the card's tooltip.
 */
function BetterPick({ group, crowd, ours }: { group: string; crowd: ReactNode; ours: ReactNode }) {
  const tallies = usePickTallies();
  if (!tallies) return null;
  const better = betterPick(group, tallies.find((x) => x.group === group));
  return (
    <p className="mt-2 rounded-lg border border-border px-3 py-2 text-xs text-muted" title={`${better.side === "ours" ? "Ours" : "The crowd's"}: ${better.why}.`}>
      <span className="uppercase tracking-wider">Pick with the better record</span>{" "}
      <span className="font-mono text-sm text-fg">{better.side === "ours" ? ours : crowd}</span>{" "}
      <span>({better.side === "ours" ? "ours" : "the crowd's"}; why: above the cards)</span>
    </p>
  );
}

/** Said once above a page's cards: which pick the "better record" line names, and why (tabs1 stage A). */
function BetterPickRule({ group }: { group: string }) {
  const tallies = usePickTallies();
  if (!tallies) return null;
  return <p className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">{betterPickRuleLine(betterPick(group, tallies.find((x) => x.group === group)))}</p>;
}

function PickScore({ group }: { group: string }) {
  const tallies = usePickTallies();
  // tabs25: its place is kept while the tallies are read; it used to appear above the record table and push it down.
  if (!tallies) return <section aria-busy="true" className="min-h-[14rem] rounded-xl border border-border bg-surface px-5 py-4 text-sm text-muted" data-pick-score-hold="">Reading the score so far…</section>;
  const t = tallies.find((x) => x.group === group);
  const ahead = t && t.differed >= 30 && t.oursRightWhenDiffered > t.crowdRightWhenDiffered;
  return (
    <section className={`rounded-xl border bg-surface px-5 py-4 ${ahead ? "border-primary/60" : "border-border"}`}>
      <p className="text-xs uppercase tracking-wider text-muted">Score so far: crowd pick against {ownCallWord(group)}</p>
      {t && t.events > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-md">
          <div className="rounded-lg border border-border px-3 py-2">
            <p className="text-xs text-muted">Crowd pick right</p>
            <p className="font-mono text-lg text-primary">{Math.round((100 * t.crowdRight) / t.events)}%</p>
          </div>
          <div className="rounded-lg border border-border px-3 py-2">
            <p className="text-xs text-muted">{ownCallWord(group).replace(/^./, (ch) => ch.toUpperCase())} right</p>
            <p className="font-mono text-lg text-fg">{Math.round((100 * t.oursRight) / t.events)}%</p>
          </div>
        </div>
      )}
      <p className="mt-2 max-w-3xl text-sm text-muted">{pickLine(t)}</p>
      <p className="mt-2 max-w-3xl text-sm">
        {t && t.differed > 0 && t.oursRightWhenDiffered === t.crowdRightWhenDiffered ? <>Neither pick has the better record here: they are level. The site's rule names <span className="font-medium text-fg">{betterPick(group, t).side === "ours" ? "ours" : "the crowd's"}</span> on a tie; a tie is not evidence that either is better.</> : <>Pick with the better record on this page: <span className="font-medium text-fg">{betterPick(group, t).side === "ours" ? "ours" : "the crowd's"}</span>.</>} <span className="text-muted">{betterPick(group, t).why.replace(/^./, (ch) => ch.toUpperCase())}. Each card shows both: our own call, and this one.</span>
      </p>
      <Fold summary="How this is counted" className="mt-2" inset>
        {t && t.events > 0 && (
          <p className="text-xs text-muted">
            The pick this page was showing as "Our pick" at the time (the crowd's on days when we had no say of our own) was right on {t.shownRight.toLocaleString("en-US")} of those {t.events.toLocaleString("en-US")} ({Math.round((100 * t.shownRight) / t.events)}%).
            {t.rows > 0 && t.crowdMiss != null && t.oursMiss != null && Number.isFinite(t.crowdMiss) && Number.isFinite(t.oursMiss)
              ? ` Miss score on the same ${t.rows.toLocaleString("en-US")} priced lines: crowd ${t.crowdMiss.toFixed(3)}, ours ${t.oursMiss.toFixed(3)}. It is the average squared gap between the chance given and what happened (0 or 1), so lower is better and always saying 50% scores 0.250.`
              : ""}
          </p>
        )}
        <p className="mt-2 text-xs text-muted">The crowd pick is what people are paying right now and moves with the prices; our pick is our own call on how it ends. Counted from this site's own record: each pick was written down before its outcome existed, once per event, on the first day it appeared. It updates as events settle.</p>
      </Fold>
    </section>
  );
}

/** Outside figures about a card's question: each source's own number, named and linked. Context, never a pick. */
function CardReads({ reads }: { reads?: CardReadFull[] }) {
  if (!reads?.length) return null;
  const asOf = (iso: string) => {
    const t = Date.parse(iso);
    return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;
  };
  const noted = reads.filter((r) => r.detail || r.method);
  return (
    <div className="mb-3 rounded-lg border border-border">
      <p className="border-b border-border px-3 py-1.5 text-xs uppercase tracking-wider text-muted">What outside sources say</p>
      <ul className="divide-y divide-border">
        {reads.map((r) => (
          <li key={`${r.id}-${r.label}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-1.5">
            <span className="min-w-0 flex-1 text-xs">
              <span className="block text-fg">{r.label}</span>
              <a href={r.url} target="_blank" rel="noreferrer" className="text-muted hover:text-primary hover:underline">{r.source}</a>
              {asOf(r.asOf) ? <span className="text-muted" suppressHydrationWarning> · figure from {asOf(r.asOf)}</span> : null}
              {r.chance != null && Number.isFinite(r.chance) && r.chanceFor ? <span className="block text-muted">The source's own chance for "{r.chanceFor}": <span className="font-mono text-fg">{crowdPct(r.chance)}</span></span> : null}
            </span>
            <span className="max-w-[55%] text-right font-mono text-sm text-fg">{r.value}</span>
          </li>
        ))}
      </ul>
      {noted.length > 0 && (
        <Fold summary="What these figures mean" hint="each source's note, and how any chance was worked out" className="border-t border-border">
          <ul className="space-y-2 text-xs text-muted">
            {noted.map((r) => (
              <li key={`${r.id}-${r.label}`}>
                <span className="text-fg">{r.label}.</span> {r.detail}
                {r.method ? <span className="mt-0.5 block">How the chance was worked out: {r.method}</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">These are the sources' figures, not this site's forecast.</p>
        </Fold>
      )}
    </div>
  );
}

/** The crowd's pick and this site's, side by side: the same two boxes on every events page. */
function PickPair({ crowd, crowdSub, ours, oursSub, differs, note, group }: { crowd: ReactNode; crowdSub: ReactNode; ours: ReactNode; oursSub: ReactNode; differs: boolean; note?: ReactNode; group?: string }) {
  // tabs38: data-pick-pair names the group, so the live check's key shots can photograph the Weather card (weather-pick).
  return (
    <div className="mb-3" data-pick-pair={group ?? ""}>
      {/* tabs41: items-start: a short Crowd pick box no longer stretches to its neighbour's height (key shot weather-pick@phone,
          live check 51569763880: about 80 px of empty box under "71% at today's prices"). */}
      <div className="grid grid-cols-2 items-start gap-2">
        <div className="rounded-lg border border-border px-3 py-2">
          <p className="text-xs uppercase tracking-wider text-muted">Crowd pick</p>
          <p className="mt-0.5 break-words font-mono text-base text-primary">{crowd}</p>
          <p className="text-xs text-muted">{crowdSub}</p>
        </div>
        <div className={`rounded-lg border px-3 py-2 ${differs ? "border-primary/60" : "border-border"}`}>
          <p className="text-xs uppercase tracking-wider text-muted">Our pick</p>
          <p className="mt-0.5 break-words font-mono text-base text-fg">{ours}</p>
          <p className="text-xs text-muted">{oursSub}</p>
        </div>
      </div>
      {group ? <BetterPick group={group} crowd={crowd} ours={ours} /> : null}
      {note ? <p className="mt-2 text-xs text-muted">{note}</p> : null}
    </div>
  );
}

/** The two picks on an Economy card: what the prices favour, and what this site picks and on whose word. */
function EconPicks({ event }: { event: EconEvent }) {
  const num = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 });
  const crowd = event.crowdPick;
  const ours = event.ourPick;
  if (!crowd || !ours) return null;
  const crowdText = crowd.kind === "middle" ? num(crowd.value) : crowd.label;
  // A source whose rungs give no middle still names a side of its split rung (econ-pick.ts): that is its pick, never the crowd's number.
  const oursText = ours.kind === "middle" ? (ours.value != null ? num(ours.value) : ours.split ? `${ours.split.label}: ${ours.split.ours >= 0.5 ? "yes" : "no"}` : crowdText) : (ours.label ?? crowdText);
  const fromSource = ours.basis === "source";
  /** True when the pick shown is our own call, taken from a named outside source, and not the crowd's. */
  const own = fromSource && !ours.partial;
  // models1 (owner 2026-12-24, register 2026-12-24-models1-economy-no-copied-pick): our pick never copies the price. With
  // no outside source of our own, the card names the crowd's pick once and says we have none, as Politics cards do.
  if (!own) {
    return (
      <p className="mb-3 text-sm" data-econ-no-own-pick="">
        <span className="text-muted">Crowd pick:</span> <span className="font-mono font-medium text-primary">{crowdText}</span>{" "}
        <span className="text-xs text-muted">{crowd.kind === "middle" ? "as likely above as below" : `${crowdPct(crowd.chance)} at today's prices`}</span>
        <span className="block text-xs text-muted">
          {ours.partial && ours.source ? <>No pick of our own here: {ours.url ? <a href={ours.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{ours.source}</a> : ours.source} speaks on too few lines to name one, and on those it sits on the crowd's side.</> : "No pick of our own here: no outside source states a chance for this release right now."}
        </span>
      </p>
    );
  }
  return (
    <div className="mb-3">
      <div className="grid grid-cols-2 items-start gap-2">
        <div className="rounded-lg border border-border px-3 py-2">
          <p className="text-xs uppercase tracking-wider text-muted">Crowd pick</p>
          <p className="mt-0.5 font-mono text-lg text-primary">{crowdText}</p>
          <p className="text-xs text-muted">{crowd.kind === "middle" ? "as likely above as below" : `${crowdPct(crowd.chance)} at today's prices`}</p>
        </div>
        <div className={`rounded-lg border px-3 py-2 ${own && !ours.agrees ? "border-primary/60" : "border-border"}`}>
          <p className="text-xs uppercase tracking-wider text-muted">Our pick</p>
          <p className="mt-0.5 font-mono text-lg text-fg">{oursText}</p>
          <p className="text-xs text-muted">
            {ours.kind === "favorite" && ours.chance != null ? `${crowdPct(ours.chance)}, from ` : "from "}
            {ours.source && ours.url ? (
              <><a href={ours.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{ours.source}</a></>
            ) : null}
          </p>
        </div>
      </div>
      <BetterPick group="Economy" crowd={crowdText} ours={oursText} />
      <p className="mt-2 text-xs text-muted">
        {ours.agrees
              ? "The outside source and the crowd point the same way."
            : ours.split
              ? `They differ on "${ours.split.label}": the crowd says ${crowdPct(ours.split.crowd)}, ${ours.source?.startsWith("our ") ? "we say" : "the source"} ${crowdPct(ours.split.ours)}.`
              : "The outside source and the crowd favour different outcomes."}
        {" Our pick is the source's call, whatever today's prices say; it has not yet been shown to beat the crowd here, and both are written down daily so it can be scored."}
      </p>
    </div>
  );
}

/** tabs26: one exchange's busiest questions; a phone starts with the first four (each card is about 1,000 px there). */
function PhoneFieldCards({ fields }: { fields: Field[] }) {
  const { rowClass, more } = usePhoneRows(4, fields.length, "questions");
  return (
    <>
      {fields.map((field, i) => (
        <div key={field.id} className={rowClass(i)}><FieldCard field={field} /></div>
      ))}
      {more}
    </>
  );
}

function FieldCard({ field }: { field: Field }) {
  /** The outside source's own chance for one listed name, when it gave one. Shown beside the crowd's price; it moves nothing. */
  const sourceChance = (outcome: Field["outcomes"][number]): number | null => {
    const v = field.ourPick?.byTicker?.[outcome.ticker ?? outcome.name];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-medium">{field.title}</h3>
        <p className="mt-0.5 font-mono text-xs text-muted" suppressHydrationWarning>
          {field.venue}
          {/* A listed close already past (Polymarket keeps trading some questions after their first end date; tabs upgrade
              2026-12-07) is said as such rather than read as a date to come. */}
          {field.closes && Number.isFinite(Date.parse(field.closes)) ? (Date.parse(field.closes) < Date.now() ? ` · listed close ${new Date(field.closes).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} has passed; still trading` : ` · closes ${new Date(field.closes).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`) : ""}
          {Number.isFinite(field.volume) && field.volume > 0 ? (field.venue === "Kalshi" ? ` · ${Math.round(field.volume).toLocaleString("en-US")} contracts traded in the last day` : ` · $${Math.round(field.volume).toLocaleString("en-US")} traded in the last day`) : ""}
        </p>
      </div>
      {field.crowdPick && field.ourPick?.basis === "crowd" && (
        // No outside source speaks on this question: one line, not three boxes that all name the crowd's favourite (tabs upgrade 2026-12-07).
        <p className="px-4 pt-3 text-sm">
          <span className="text-muted">Crowd's favourite:</span> <span className="font-medium">{field.crowdPick.label}</span> <span className="font-mono">{crowdPct(field.crowdPick.chance)}</span>
          <span className="block text-xs text-muted">No outside source states a chance for this question right now, so this site has no view of its own here.</span>
        </p>
      )}
      {field.crowdPick && field.ourPick && field.ourPick.basis !== "crowd" && (
        <div className="px-4 pt-3">
          <PickPair
            group="Politics"
            crowd={field.crowdPick.label}
            crowdSub={`${crowdPct(field.crowdPick.chance)} at today's prices`}
            ours={field.ourPick.label}
            oursSub={
              <>
                {field.ourPick.partial ? "the crowd's; checked by " : `${crowdPct(field.ourPick.chance)}, from `}
                {field.ourPick.url ? <a href={field.ourPick.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{field.ourPick.source}</a> : field.ourPick.source}
              </>
            }
            differs={!field.ourPick.agrees}
            note={field.ourPick.agrees ? "The outside source and the crowd favour the same outcome. The source has not been shown to beat the crowd here." : "We and the crowd differ: our pick is the outside source's call, whatever today's prices say. One other venue's word has not been shown to beat the crowd here."}
          />
        </div>
      )}
      {field.reads?.length ? <div className="px-4 pt-3"><CardReads reads={field.reads} /></div> : null}
      <ul className="space-y-2 px-4 py-3">
        {field.outcomes.map((outcome) => (
          <OddsBar key={outcome.name} label={outcome.name} p={outcome.p} note={sourceChance(outcome) == null ? undefined : `source ${crowdPct(sourceChance(outcome) as number)}`} />
        ))}
      </ul>
      {field.outcomes.some((outcome) => sourceChance(outcome) != null) && (
        <p className="px-4 pb-3 text-xs text-muted">"Source" is the chance {field.ourPick?.source ?? "the outside source"} gives that name. It is that source's figure, not this site's forecast, and it has not been shown to beat the crowd here.</p>
      )}
    </section>
  );
}

function PoliticsPage({ data, after }: { data: Politics | null; /** Parts the desk adds to this page; drawn inside the page's column so the sub-tab bar keeps following (nav2b). */ after?: ReactNode }) {
  // tabs7: show only names whose gap (as shown, whole points) is at least this; 0 shows every name.
  const [minGap, setMinGap] = useState(0);
  if (!data) return <><p className="text-sm text-muted">Loading political markets from two venues…</p>{after}</>;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted">Politics</p>
          <Badge tone="pending">Being graded</Badge>
        </div>
        <h1 className="mt-1 text-2xl font-semibold">What two markets are paying on the same contests</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">The busiest political questions on Kalshi and Polymarket, side by side.</p>
        <PoliticsLead data={data} />
        <Fold summary="How this works" hint="where our pick comes from" className="mt-3" inset>
          <p className="text-sm text-muted">
            The busiest political markets on Kalshi and Polymarket. Where both list at least three of the same names under titles that share words, the prices are set side by side. Each card shows the crowd's pick and ours. Ours is an outside source's (another market, a poll average) where one states a chance for the question; where none does it is the crowd's. This desk has no model of its own for politics.
          </p>
        </Fold>
      </section>
      {data.readAt && (
        <p className="text-xs text-muted">
          Prices <ReadAt at={data.readAt} every="30 min" />
        </p>
      )}

      <ViewBar />
      <View k="same">
      <section className="rounded-xl border border-primary/40 bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Same names on both venues</h2>
          <p className="text-xs text-muted">Paired by the names they list and the words in their titles, not by reading the rules. The two questions are worded differently and can settle differently, so a gap is a prompt to read both, not free money.</p>
        </div>
        {!data.matches.length && <p className="px-4 py-6 text-sm text-muted">No pair of events shares three names right now.</p>}
        {data.matches.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-2 text-xs text-muted">
            <span>Pairs and names are ordered by the widest gap first (the gap as shown, in whole points).</span>
            {[0, 5, 10].map((n) => (
              <button key={n} type="button" aria-pressed={minGap === n} onClick={() => setMinGap(n)} className={`rounded-full border px-2 py-0.5 ${minGap === n ? "border-primary text-primary" : "border-border hover:text-fg"}`}>
                {n === 0 ? "Every name" : `Gaps of ${n} points or more`}
              </button>
            ))}
            {minGap > 0 && <span>{gapsAtLeast(data.matches, minGap).reduce((a, m) => a + m.shared.length, 0)} of {data.matches.reduce((a, m) => a + m.shared.length, 0)} names shown.</span>}
          </div>
        )}
        {minGap > 0 && data.matches.length > 0 && !gapsAtLeast(data.matches, minGap).length && <p className="px-4 py-3 text-sm text-muted">No paired name is {minGap} points or more apart right now.</p>}
        <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
          {gapsAtLeast(data.matches, minGap).sort((a, b) => widestShownGap(b.shared) - widestShownGap(a.shared) || Math.max(0, ...b.shared.map((r) => Math.abs(r.gap))) - Math.max(0, ...a.shared.map((r) => Math.abs(r.gap)))).map((match) => (
            <div key={`${match.kalshi.id}-${match.poly.id}`} className="border-b border-border px-4 py-3">
              <p className="text-sm font-medium">{match.kalshi.title}</p>
              <p className="text-xs text-muted">Polymarket: {match.poly.title}</p>
              {[match.kalshi, match.poly].filter((f) => f.storedAt).map((f) => (
                <p key={f.venue} className="text-xs text-muted">
                  {f.venue} prices from the site&apos;s stored list, <ReadAt at={f.storedAt} every="30 min" /> (this event was not in the live read)
                </p>
              ))}
              <div className="overflow-x-auto">
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Name</th>
                      <th className="py-1 pr-3 text-right font-medium">Kalshi</th>
                      <th className="py-1 pr-3 text-right font-medium">Polymarket</th>
                      <th className="py-1 text-right font-medium">Gap</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {[...match.shared].sort(byShownGap).map((row) => (
                      <tr key={row.name} className="border-t border-border">
                        <td className="py-1.5 pr-3 font-sans">{row.name}</td>
                        <td className="py-1.5 pr-3 text-right">{crowdPct(row.kalshi)}</td>
                        <td className="py-1.5 pr-3 text-right">{crowdPct(row.poly)}</td>
                        <td className={`py-1.5 text-right ${Math.abs(Math.round(row.kalshi * 100) - Math.round(row.poly * 100)) >= 5 ? "text-primary" : "text-muted"}`}>{shownGapPts(row.kalshi, row.poly)} pts</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </section>
      </View>

      <View k="busiest" className="space-y-3">
      <BetterPickRule group="Politics" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-xs uppercase tracking-wider text-muted">Kalshi, busiest over the last 24 hours</h2>
          {data.failed?.includes("Kalshi") ? (
            <p className="text-sm text-down">{data.kalshi.length ? "Kalshi's list stopped part way just now, so some of its questions may be missing below." : "Kalshi was not read just now."} It is asked again on the next refresh.</p>
          ) : (
            !data.kalshi.length && <p className="text-sm text-down">Nothing loaded from Kalshi.</p>
          )}
          <PhoneFieldCards fields={data.kalshi} />
        </div>
        <div className="space-y-3">
          <h2 className="text-xs uppercase tracking-wider text-muted">Polymarket, busiest over the last 24 hours</h2>
          {!data.poly.length && <p className="text-sm text-down">Nothing loaded from Polymarket.</p>}
          <PhoneFieldCards fields={data.poly} />
        </div>
      </div>
      </View>
      <View k="record"><PickScore group="Politics" /></View>
      {after}
    </div>
  );
}

function RecordTable({ rows, quotedHead }: { rows: RecordRow[]; quotedHead: string }) {
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(1)}%` : "—");
  // tabs2 B: on a phone a long table shows its first rows, then every row on request.
  const [allRows, setAllRows] = useState(false);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-muted">
          <tr className="border-b border-border">
            <th className="px-4 py-2 font-medium">What</th>
            <th className="px-4 py-2 font-medium text-right">{quotedHead}</th>
            <th className="px-4 py-2 font-medium text-right">Happened</th>
            <th className="px-4 py-2 font-medium text-right">Graded</th>
            <th className="px-4 py-2 font-medium text-right">Waiting</th>
          </tr>
        </thead>
        <tbody className="font-mono text-xs">
          {rows.map((row, i) => (
            <tr key={`${row.group}-${row.label}`} className={`border-t border-border ${i >= RECORD_PHONE_ROWS && !allRows ? "max-sm:hidden" : ""}`}>
              <td className="px-4 py-2 font-sans">{row.group === "nfl" ? POSITION_NAME[row.label as Pos] ?? row.label : `${KIND_NAME[row.group] ?? row.group}, ${row.label}`}</td>
              <td className="px-4 py-2 text-muted text-right">{row.quoted != null ? `${Math.round(row.quoted * 100)}%` : "best in game"}</td>
              <td className="px-4 py-2 text-primary text-right">{share(row.hits, row.graded)}</td>
              <td className="px-4 py-2 text-right">{row.graded.toLocaleString("en-US")}</td>
              <td className="px-4 py-2 text-muted text-right">{row.pending.toLocaleString("en-US")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!allRows && rows.length > RECORD_PHONE_ROWS && (
        <button type="button" onClick={() => setAllRows(true)} className="m-2 min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg sm:hidden">
          Show all {rows.length} rows
        </button>
      )}
    </div>
  );
}

let recordExtra: Promise<RecordExtra | null> | null = null;
/** Stored detail the main record does not carry (settled contracts by page, stored price marks), fetched once for the page. */
function useRecordExtra(): RecordExtra | null | undefined {
  const fetchExtra = useServerFn(loadRecordExtra);
  const [extra, setExtra] = useState<RecordExtra | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    recordExtra ??= fetchExtra().catch(() => {
      recordExtra = null;
      return null;
    });
    recordExtra.then((e) => live && setExtra(e));
    return () => {
      live = false;
    };
  }, [fetchExtra]);
  return extra;
}

/** The settled event contracts split by the page they came from, the ones closed without a score, and the newest rows in full. */
function CrowdDetail() {
  const extra = useRecordExtra();
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(0)}%` : "–");
  const chance = (p: number | null) => (p == null || !Number.isFinite(p) ? "–" : `${(p * 100).toFixed(0)}%`);
  if (extra === undefined) return <p className="border-t border-border px-4 py-3 text-xs text-muted">Loading the settled contracts by page…</p>;
  const crowd = extra?.crowd;
  if (!crowd) return <p className="border-t border-border px-4 py-3 text-xs text-muted">The settled contracts by page did not load.</p>;
  if (!crowd.groups.length) return null;
  return (
    <>
      <div className="border-t border-border px-4 py-3">
        <h3 className="text-sm font-medium">The same check, page by page</h3>
        <p className="mt-1 text-xs text-muted">
          The table above pools every kind of contract. Here each page's daily prices are checked on their own: of those the crowd priced in each range, how many happened. A well-judged crowd has "happened" close to the range. {crowd.voided.toLocaleString("en-US")} daily {crowd.voided === 1 ? "price was" : "prices were"} closed without a score because the exchange gave no yes or no within two weeks; they count nowhere. The counts below are daily prices too: a contract listed for 20 days counts 20 times.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="py-2 pr-3 font-medium">Page</th>
                <th className="px-2 py-2 text-right font-medium" title="Daily prices, not contracts">Settled</th>
                <th className="px-2 py-2 text-right font-medium" title="Daily prices, not contracts">No score</th>
                <th className="px-2 py-2 text-right font-medium" title="Daily prices, not contracts">Waiting</th>
                {crowd.groups[0].bands.map((band) => (
                  <th key={band.band} className="px-2 py-2 text-right font-medium">Priced {bandLabel(band.band)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {crowd.groups.map((g) => (
                <tr key={g.group} className="border-t border-border align-top">
                  <td className="py-2 pr-3 font-sans">{g.group}</td>
                  <td className="px-2 py-2 text-right">{g.settled.toLocaleString("en-US")}</td>
                  <td className="px-2 py-2 text-right text-muted">{g.voided.toLocaleString("en-US")}</td>
                  <td className="px-2 py-2 text-right text-muted">{g.waiting.toLocaleString("en-US")}</td>
                  {g.bands.map((band) => (
                    <td key={band.band} className="px-2 py-2 text-right">
                      {band.n ? (
                        <>
                          <span className="text-primary">{share(band.yes, band.n)}</span> of {band.n.toLocaleString("en-US")}
                          <span className="block text-muted">avg price {chance(band.price)}</span>
                        </>
                      ) : (
                        <span className="text-muted">–</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {crowd.newest.length > 0 && (
        <Fold summary="The newest settled contracts, one by one" hint={`${crowd.newest.length} rows, newest first`} className="border-t border-border">
          <p className="mb-2 text-xs text-muted">Each row is one contract as it was written down: the crowd's price for "yes" that day, this site's own chance where it gave one, how long was left before trading closed, and how it ended. "Settled on" is the figure the exchange published, where it gave one. Times are UTC.</p>
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-surface uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="py-2 pr-2 font-medium">Settled</th>
                  <th className="px-2 py-2 font-medium">Page</th>
                  <th className="px-2 py-2 font-medium">Contract</th>
                  <th className="px-2 py-2 font-medium">Written down</th>
                  <th className="px-2 py-2 text-right font-medium">Crowd</th>
                  <th className="px-2 py-2 text-right font-medium">Ours</th>
                  <th className="px-2 py-2 font-medium">Ended</th>
                  <th className="py-2 pl-2 font-medium">Settled on</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {crowd.newest.map((row) => (
                  <tr key={`${row.ticker}|${row.day}`} className="border-t border-border align-top">
                    <td className="whitespace-nowrap py-1.5 pr-2 text-muted">{row.gradedAt ?? "–"}</td>
                    <td className="px-2 py-1.5 font-sans">{row.group}</td>
                    <td className="px-2 py-1.5 font-sans">
                      {row.title || row.ticker || "–"}
                      {row.label ? <span className="block text-muted">{row.label}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-muted">{row.day || "–"}{row.hoursLeft != null ? `, ${Math.round(row.hoursLeft).toLocaleString("en-US")}h left` : ""}</td>
                    <td className="px-2 py-1.5 text-right">{chance(row.quoted)}</td>
                    <td className="px-2 py-1.5 text-right">{chance(row.ours)}</td>
                    <td className={`px-2 py-1.5 font-sans ${row.hit == null ? "text-muted" : row.hit ? "text-up" : ""}`}>{row.hit == null ? "no score" : row.hit ? "happened" : "did not happen"}</td>
                    <td className="py-1.5 pl-2">{row.value ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
    </>
  );
}

/** What is held for each market in the stored price marks: how many, from when to when, and the last one. */
function PriceMarks() {
  const extra = useRecordExtra();
  const marks = extra?.marks;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="px-4 py-3">
        <h2 className="text-sm font-medium">Stored price marks</h2>
        <p className="text-xs text-muted">Every time the collector runs it writes down the price it saw for each market on the board, once per market per quote time. These are the site's own stored copies of quotes, kept so estimates can be graded later.</p>
      </div>
      {extra === undefined && <p className="border-t border-border px-4 py-3 text-sm text-muted">Loading the stored marks…</p>}
      {extra !== undefined && !marks && <p className="border-t border-border px-4 py-3 text-sm text-muted">The stored marks did not load.</p>}
      {marks && !marks.rows.length && <p className="border-t border-border px-4 py-3 text-sm text-muted">Nothing stored yet.</p>}
      {marks && marks.rows.length > 0 && (
        <Fold summary="Market by market" hint={marks.symbols > marks.rows.length ? `the ${marks.rows.length} with the most marks, of ${marks.symbols.toLocaleString("en-US")} markets` : `${marks.rows.length.toLocaleString("en-US")} markets`} className="border-t border-border">
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-surface uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="py-2 pr-2 font-medium">Market</th>
                  <th className="px-2 py-2 font-medium">Kind</th>
                  <th className="px-2 py-2 text-right font-medium">Marks stored</th>
                  <th className="px-2 py-2 font-medium">First (UTC)</th>
                  <th className="px-2 py-2 font-medium">Last (UTC)</th>
                  <th className="py-2 pl-2 text-right font-medium">Last stored price</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {marks.rows.map((row) => (
                  <tr key={row.symbol} className="border-t border-border">
                    <td className="py-1.5 pr-2">{row.symbol}</td>
                    <td className="px-2 py-1.5 font-sans text-muted">{row.kind || "–"}</td>
                    <td className="px-2 py-1.5 text-right">{row.points.toLocaleString("en-US")}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-muted">{row.first ?? "–"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-muted">{row.last ?? "–"}</td>
                    <td className="py-1.5 pl-2 text-right">{row.price == null ? "–" : fmt(row.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
    </section>
  );
}

function RecordPage({ record: result, failed }: { record: RecordResult | null; /** tabs35: the failed read's line with Try again; null while the read is out or answered. */ failed?: ReactNode }) {
  if (!result) return failed ? <>{failed}</> : <p className="text-sm text-muted">Loading the record…</p>;
  if (!result.record) {
    return (
      <section className="rounded-xl border border-down/40 bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-down">Record</p>
        <h1 className="mt-1 text-2xl font-semibold">No database is attached, so nothing is being recorded.</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          The collector is built and scheduled, but this host has nowhere to keep what it collects. Attach a Postgres database to the project (it must provide DATABASE_URL) and redeploy. From then on every price and every estimate is stored and graded here.
        </p>
        <p className="mt-2 font-mono text-xs text-muted">{result.unavailable}</p>
      </section>
    );
  }
  const record = result.record;
  const share = (hits: number, n: number) => (n ? `${((100 * hits) / n).toFixed(1)}%` : "—");
  // Every kind of estimate in the table, counted on the server (audit M4: this used to add up four kinds only).
  const kinds = [...(record.kinds ?? [])].sort((a, b) => b.graded + b.waiting + b.voided - (a.graded + a.waiting + a.voided));
  const graded = kinds.reduce((sum, row) => sum + row.graded, 0);
  const waiting = kinds.reduce((sum, row) => sum + row.waiting, 0);
  const voided = kinds.reduce((sum, row) => sum + row.voided, 0);
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Record</p>
        <h1 className="mt-1 text-2xl font-semibold">{graded.toLocaleString("en-US")} estimates graded, {waiting.toLocaleString("en-US")} waiting on their outcome</h1>
        <ReadAt at={record.at} prefix="counted, " />
        <p className="mt-2 max-w-3xl text-sm">What the site said before each outcome existed, and how it came out. {kinds[0] ? `Most graded: ${kinds.filter((k) => k.graded > 0).slice(0, 3).map((k) => `${k.kind} (${k.graded.toLocaleString("en-US")})`).join(", ")}.` : ""}</p>
        {kinds.length > 0 && (
          <details className="mt-2 text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center text-muted">
              By kind: {kinds.length} kinds{voided ? `, and ${voided.toLocaleString("en-US")} closed with no yes or no` : ""}
            </summary>
            <WideTable className="mt-2 overflow-x-auto" ariaLabel="Estimates by kind">
              <table className="w-full text-left text-xs">
                <thead className="uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Kind</th>
                    <th className="py-1 pr-3 text-right font-medium">Graded</th>
                    <th className="py-1 pr-3 text-right font-medium">Happened</th>
                    <th className="py-1 pr-3 text-right font-medium">No score</th>
                    <th className="py-1 text-right font-medium">Waiting</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {kinds.map((k) => (
                    <tr key={k.kind} className="border-t border-border">
                      <td className="py-1 pr-3">{k.kind}</td>
                      <td className="py-1 pr-3 text-right">{k.graded.toLocaleString("en-US")}</td>
                      <td className="py-1 pr-3 text-right">{share(k.hits, k.graded)}</td>
                      <td className="py-1 pr-3 text-right">{k.voided.toLocaleString("en-US")}</td>
                      <td className="py-1 text-right">{k.waiting.toLocaleString("en-US")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </WideTable>
            <p className="mt-1 text-xs text-muted">"Happened" is the share of graded estimates whose event came true. It is not a score by itself: a fair estimate of 30% should come true about 30% of the time, which the tests below and on the Tests tab check.</p>
          </details>
        )}
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Every estimate this site shows is written down before its outcome exists and graded afterwards. Nothing here is a backtest: a row only fills in as time passes. The Tests tab is what the methods did on past data; this is what they have done since.
        </p>
        {!record.persistent && (
          <p className="mt-3 text-sm text-down">
            No database is attached, so this record lives in memory and is lost whenever the server restarts. Attach one and it becomes permanent.
          </p>
        )}
      </section>
      <ViewBar />
      {/* tabs11 (owner 2026-12-20): "Do we have an edge?" moved to Proof › Tests (v=edge); ?tab=record&v=edge and #pm-edge redirect there (movedView). */}

      <View k="calls" className="space-y-4">
      {/* tabs26: the scorecard and the best-buys record belong to this sub-tab. They stood above the sub-tabs, so on a
          phone Event contracts, Price marks and Collector each began about 23,000 px down the page. */}
      <Suspense fallback={<p className="text-sm text-muted">Weekly progress: loading…</p>}><WeeklyScorecardPanel /></Suspense>
      <Suspense fallback={<CallScorecardSkeletonLazy />}><CallScorecardPanel /></Suspense>
      <BestBuysRecord />
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Metric
          label="Price points stored"
          value={record.prices.points.toLocaleString("en-US")}
          detail={`${record.prices.markets.toLocaleString("en-US")} markets.`}
          note={record.prices.first && record.prices.last ? `From ${record.prices.first.slice(0, 16)} to ${record.prices.last.slice(0, 16)} UTC.` : "Nothing collected yet."}
        />
        <Metric
          label="Bitcoin, side called"
          value={share(record.btc.hits, record.btc.graded)}
          detail={`${record.btc.hits.toLocaleString("en-US")} of ${record.btc.graded.toLocaleString("en-US")} windows closed on the side the estimate favored.`}
          note={record.btc.quoted != null ? `It quoted ${(record.btc.quoted * 100).toFixed(1)}% on average, so that is the number to match. ${record.btc.pending} waiting.` : `${record.btc.pending} waiting.`}
        />
        <Metric
          label="Bitcoin, 80% range"
          value={share(record.btc.inRange, record.btc.graded)}
          detail={`${record.btc.inRange.toLocaleString("en-US")} of ${record.btc.graded.toLocaleString("en-US")} closes landed inside the range.`}
          note="A range quoted at 80% should hold about four closes in five."
        />
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Entry levels</h2>
          <p className="text-xs text-muted">Written once a day after the US close for every market on the board, graded five trading days later against each day's low. "Happened" should match "Quoted".</p>
        </div>
        {record.entry.length ? <RecordTable rows={record.entry} quotedHead="Quoted" /> : <p className="px-4 py-6 text-sm text-muted">None written yet.</p>}
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Exit levels</h2>
          <p className="text-xs text-muted">The sell-side mirror, graded five trading days later against each day's high.</p>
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
      </View>

      <View k="events">
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Event contracts: the crowd's price against what happened</h2>
          <p className="text-xs text-muted">Every event contract on the board is written down once a day with its price, and read back when it settles. A contract listed for twenty days gives twenty daily prices, so the first table counts daily prices; the second counts each contract once, at the last price written before it closed. {record.crowd.pending.toLocaleString("en-US")} waiting.</p>
        </div>
        {record.crowd.graded ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Priced</th>
                  <th className="px-4 py-2 font-medium text-right">Average price</th>
                  <th className="px-4 py-2 font-medium text-right">Happened</th>
                  <th className="px-4 py-2 font-medium text-right">Daily prices</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {record.crowd.bands.filter((band) => band.n).map((band) => (
                  <tr key={band.band} className="border-t border-border">
                    <td className="px-4 py-2">{bandLabel(band.band)}</td>
                    <td className="px-4 py-2 text-muted text-right">{band.price != null ? `${(band.price * 100).toFixed(1)}%` : "–"}</td>
                    <td className="px-4 py-2 text-primary text-right">{share(band.yes, band.n)}</td>
                    <td className="px-4 py-2 text-right">{band.n.toLocaleString("en-US")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(record.crowd.lastBands ?? []).some((band) => band.n) && (
              <table className="mt-2 w-full border-t border-border text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 font-medium">Last price before close</th>
                    <th className="px-4 py-2 font-medium text-right">Average price</th>
                    <th className="px-4 py-2 font-medium text-right">Happened</th>
                    <th className="px-4 py-2 font-medium text-right">Contracts</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {record.crowd.lastBands.filter((band) => band.n).map((band) => (
                    <tr key={band.band} className="border-t border-border">
                      <td className="px-4 py-2">{bandLabel(band.band)}</td>
                      <td className="px-4 py-2 text-muted text-right">{band.price != null ? `${(band.price * 100).toFixed(1)}%` : "–"}</td>
                      <td className="px-4 py-2 text-primary text-right">{share(band.yes, band.n)}</td>
                      <td className="px-4 py-2 text-right">{band.n.toLocaleString("en-US")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <p className="px-4 py-6 text-sm text-muted">None settled yet. Daily weather contracts settle the next morning.</p>
        )}
        {record.crowd.paired.length > 0 && (
          <p className="border-t border-border px-4 py-3 text-xs text-muted">
            Where the site gave its own odds too (lower miss score is better):{" "}
            {record.crowd.paired.map((row) => `${row.group}, ${row.n.toLocaleString("en-US")} settled: crowd ${row.crowd.toFixed(3)}, ours ${row.ours.toFixed(3)}`).join(" · ")}.
          </p>
        )}
        <CrowdDetail />
      </section>
      </View>

      <View k="calls">
      <section className="rounded-xl border border-border bg-surface px-4 py-3">
        <h2 className="text-sm font-medium">Games: the betting line's favorite</h2>
        <p className="mt-1 text-sm">
          {record.games.graded
            ? `The favorite won ${share(record.games.hits, record.games.graded)} of ${record.games.graded} games. The line gave it ${record.games.quoted != null ? `${(record.games.quoted * 100).toFixed(1)}%` : "—"} on average.`
            : "No game graded yet."}{" "}
          <span className="text-muted">{record.games.pending} waiting.</span>
        </p>
      </section>
      </View>

      <View k="marks"><PriceMarks /></View>

      <View k="collector"><CollectorRuns runs={record.runs} /></View>
    </div>
  );
}

/** The collector's recent runs, with a filter for the ones that hit a problem (a failure, or a note saying something failed or was skipped). */
function CollectorRuns({ runs }: { runs: NonNullable<RecordResult["record"]>["runs"] }) {
  const [problems, setProblems] = useState(false);
  const lastRun = runs[0];
  const bad = (run: (typeof runs)[number]) => !run.ok || /fail|refus|error|skipp|timed out|paused/i.test(run.note ?? "");
  const shown = problems ? runs.filter(bad) : runs;
  // nav2: the runs as a table that scrolls inside itself (it was a wall of notes about ten screens long); a long note
  // shows two lines until pressed. "Everything" shows every note in full, as before.
  const { all: longView } = usePageView();
  const [wide, setWide] = useState<ReadonlySet<string | number>>(new Set());
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-medium">Collector</h2>
          <p className="text-xs text-muted">{lastRun ? `Last ran ${lastRun.at.slice(0, 16)} UTC and took ${Number.isFinite(lastRun.ms) ? (lastRun.ms / 1000).toFixed(1) : "–"} seconds.` : "It has not run yet."}</p>
        </div>
        <button type="button" onClick={() => setProblems((on) => !on)} aria-pressed={problems} className={`min-h-9 rounded-full border px-3 text-xs ${problems ? "border-primary text-primary" : "border-border text-muted"}`}>
          {problems ? `Runs with a problem (${shown.length} of ${runs.length})` : "Only runs with a problem"}
        </button>
      </div>
      {problems && !shown.length && <p className="px-4 py-3 text-xs text-muted">None of the {runs.length} runs shown failed or noted a failure.</p>}
      <div className={longView ? "overflow-x-auto" : "max-h-[70vh] overflow-auto"} tabIndex={longView ? undefined : 0} role={longView ? undefined : "region"} aria-label={longView ? undefined : "Collector runs, scrolls"}>
        <table className="w-full text-left font-mono text-xs">
          <thead className="sticky top-0 z-[1] bg-surface text-[11px] uppercase tracking-wider text-muted shadow-[inset_0_-1px_0_var(--color-border)]">
            <tr>
              <th scope="col" className="whitespace-nowrap px-4 py-2 font-medium">Ran (UTC)</th>
              <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">Took</th>
              <th scope="col" className="whitespace-nowrap px-2 py-2 font-medium">Result</th>
              <th scope="col" className="px-4 py-2 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((run) => {
              const open = longView || wide.has(run.id);
              const long = (run.note ?? "").length > 220;
              return (
                <tr key={run.id} className={`border-t border-border align-top ${bad(run) ? "bg-down/5" : ""}`}>
                  <td className={`whitespace-nowrap px-4 py-1.5 ${run.ok ? "text-muted" : "text-down"}`}>{run.at.slice(0, 16)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right text-muted">{Number.isFinite(run.ms) ? `${(run.ms / 1000).toFixed(1)}s` : "–"}</td>
                  <td className={`px-2 py-1.5 ${run.ok ? "whitespace-nowrap text-muted" : "min-w-[9rem] text-down"}`}>{run.ok ? "ok" : runFailureLabel(run.note).replace(/^, /, "")}</td>
                  <td className="min-w-[18rem] px-4 py-1.5">
                    <span className={open ? "" : "line-clamp-2"}>{run.note}</span>
                    {long && !longView && (
                      <button type="button" onClick={() => setWide((was) => { const next = new Set(was); if (next.has(run.id)) next.delete(run.id); else next.add(run.id); return next; })} aria-expanded={open} className="ml-1 font-sans text-primary hover:underline">
                        {open ? "less" : "whole note"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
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
  const tilt = (x: number) => {
    const points = Math.round((x - 1) * 100);
    return points === 0 ? "0%" : `${points > 0 ? "+" : "−"}${Math.abs(points)}%`;
  };
  return (
    <li className="flex items-baseline justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className={`text-sm ${rank === 0 ? "font-semibold" : ""}`}>{pick.name}</span>
        <span className="ml-2 font-mono text-xs text-muted">{pick.team}</span>
        {pick.status && <span className="ml-2 text-xs text-down">{pick.status}</span>}
        <span className="mt-0.5 block font-mono text-xs text-muted">
          {pick.looks.toFixed(1)} looks a game{pick.share != null ? ` (${Math.round(pick.share * 100)}% of his team's at the position, among those expected to play)` : ""} · {pick.redZone.toFixed(1)} inside the 20 · {pick.games} games
        </span>
        <span className="block font-mono text-xs text-muted">
          defense {tilt(pick.defense)} · game {tilt(pick.gameTotal)}{pick.absence >= 0.3 ? ` · teammate out +${pick.absence.toFixed(1)}` : ""}
        </span>
      </span>
      <span className={`font-mono text-sm ${rank === 0 ? "text-primary" : ""}`}>{pick.proj.toFixed(1)}</span>
    </li>
  );
}

/**
 * tabs25: a game's players by position. A phone starts with the likeliest name at each position (the page was 31,691 px
 * tall there, 16 games of nine players); the others are one tap away. A computer shows them all.
 */
function NflGamePicks({ picks }: { picks: NflBoard["games"][number]["picks"] }) {
  const [all, setAll] = useState(false);
  const more = POSITIONS.reduce((n, p) => n + Math.max(0, picks[p].length - 1), 0);
  return (
    <>
      <div className={`grid grid-cols-1 gap-x-6 px-4 py-2 sm:grid-cols-3 ${all ? "" : "max-sm:[&_li:nth-child(n+2)]:hidden"}`}>
        {POSITIONS.map((p) => (
          <div key={p}>
            <p className="pt-2 text-xs uppercase tracking-wider text-muted">{POSITION_NAME[p]}</p>
            {picks[p].length ? (
              <ul className="divide-y divide-border">
                {picks[p].map((pick, i) => (
                  <NflPlayer key={pick.pid} pick={pick} rank={i} />
                ))}
              </ul>
            ) : (
              <p className="py-2 text-xs text-muted">No one with two games played.</p>
            )}
          </div>
        ))}
      </div>
      {!all && more > 0 && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 px-4 text-sm text-primary sm:hidden" data-phone-more="">
          Show the other {more} players
        </button>
      )}
    </>
  );
}

function Nfl({ board, error }: { board: NflBoard | null; error: string | null }) {
  // A failed refresh keeps a board that had already loaded and says so above it (audit L7).
  if (error && !board) return <p className="text-sm text-down">{error}</p>;
  if (!board) return <p className="text-sm text-muted">Loading this week's games, lines and injury reports…</p>;
  const scores = board.scores;
  const used = scores?.variants.find((v) => v.variant === board.variant) ?? null;
  const share = (t: { hits: number; n: number }) => (t.n ? `${Math.round((100 * t.hits) / t.n)}%` : "—");
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        {error && <p className="mb-2 text-sm text-down">The last refresh failed ({error}), so the games below are from the read before it.</p>}
        <p className="text-xs uppercase tracking-wider text-muted">NFL · {board.year} week {board.week}</p>
        {board.readAt && (
          <p className="mt-1 text-xs text-muted">
            Lines and injury reports <ReadAt at={board.readAt} every="30 min" />
          </p>
        )}
        <h1 className="mt-1 text-2xl font-semibold">Best back, receiver and tight end in each game, by a described-only projection</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">The likeliest top running back, receiver and tight end in each game this week.</p>
        <Fold summary="How this works" hint="how players are scored and ranked" className="mt-3" inset>
          <p className="text-sm text-muted">
            A player's number is a tenth of a point per yard, six per touchdown and half a point per catch. A look is a carry or a target. {scores?.variants.length ?? 0} ways of projecting were scored week by week, each week from earlier weeks only. The ranking uses the one that missed by the least: {VARIANT_NAME[board.variant] ?? board.variant}.
          </p>
        </Fold>
        {board.stale && (
          <p className="mt-3 text-sm text-down">
            The box scores stop at week {board.throughWeek}. Run <span className="font-mono">npm run nfl:update</span> to bring in the weeks since.
          </p>
        )}
      </section>

      {!board.games.length && <p className="text-sm text-muted">No games are on this week's schedule.</p>}
      {board.games.length > 0 ? <BetterPickRule group="NFL" /> : null}
      {/* tabs27: games still to play lead (a Monday read opened on Thursday's final); a phone starts with four games. */}
      <PhoneList as="div" first={4} total={board.games.length} noun="games" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {[...board.games.filter((g) => g.state !== "post"), ...board.games.filter((g) => g.state === "post")].map((game) => (
          <section key={game.id} className="rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold">{game.away} at {game.home}</h2>
                <p className="font-mono text-xs text-muted" suppressHydrationWarning>
                  {game.state === "post" ? "Final" : game.state === "in" ? "In progress" : new Date(game.when).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted">
                {game.line ? `${game.line}, total ${game.total ?? "—"}` : game.state === "post" ? "Betting line taken down after the final" : "No betting line posted"}
                {game.homeImplied != null && game.awayImplied != null ? ` · implied ${game.away} ${game.awayImplied.toFixed(1)}, ${game.home} ${game.homeImplied.toFixed(1)}` : ""}
                {" · "}{game.indoor ? "Indoors" : game.weather ?? (game.state === "post" ? "Outdoors" : "Outdoors, no forecast posted")}
              </p>
              {game.homeWin != null && (
                <div className="mt-2">
                  <PickPair
                    group="NFL"
                    crowd={`${game.homeWin >= 0.5 ? game.home : game.away} to win`}
                    crowdSub={`${Math.round(Math.max(game.homeWin, 1 - game.homeWin) * 100)}% by the betting line, bookmaker's margin taken out`}
                    ours={`${(game.books?.home ?? game.homeWin) >= 0.5 ? game.home : game.away} to win`}
                    oursSub={game.books ? `${Math.round(Math.max(game.books.home, 1 - game.books.home) * 100)}% by the average of ${game.books.books} bookmakers` : "the crowd's: we have no independent view of who wins a game"}
                    differs={game.books != null && game.books.home >= 0.5 !== game.homeWin >= 0.5}
                    note="Our own picks in this game are the players below: the likeliest best back, receiver and tight end."
                  />
                  {game.books && (
                    <p className="-mt-1 mb-2 rounded-lg border border-border px-3 py-2 text-xs text-muted">
                      <span className="text-fg">Bookmakers' consensus:</span>{" "}
                      <span className="font-mono text-fg">{game.books.home >= 0.5 ? game.home : game.away} {Math.round(Math.max(game.books.home, 1 - game.books.home) * 100)}%</span>, the average of {game.books.books} books with each margin taken out (they range from {Math.round((game.books.home >= 0.5 ? game.books.low : 1 - game.books.high) * 100)}% to {Math.round((game.books.home >= 0.5 ? game.books.high : 1 - game.books.low) * 100)}%). It is shown for comparison; it is not recorded or scored.
                    </p>
                  )}
                </div>
              )}
              {game.state !== "pre" && <p className="mt-1 text-xs text-muted">These are rebuilt from season figures and today's injury list, not saved from before kickoff, so a player hurt in the game drops out of them. The picks as they stood an hour before kickoff are on the Record tab.</p>}
            </div>
            <NflGamePicks picks={game.picks} />
            {game.state === "pre" && used && scores && (
              <div className="px-4 pb-3">
                <Recommend
                  compact
                  rec={{
                    headline: "Likeliest names (described only)",
                    tone: "none",
                    text: `Likeliest to lead this game: ${POSITIONS.map((p) => (game.picks[p][0] ? `${p} ${game.picks[p][0].name}` : null)).filter(Boolean).join(", ")}${game.homeWin != null ? `. The line favors ${game.homeWin >= 0.5 ? game.home : game.away} at ${Math.round(Math.max(game.homeWin, 1 - game.homeWin) * 100)}%.` : "."}`,
                    why: [
                      `Scored on weeks ${scores.fromWeek} to ${scores.toWeek}, each from earlier weeks only: the top pick was the game's best ${POSITIONS.map((p) => `${p} ${share(used.top1[p])} of the time (${Math.round(scores.random1[p] * 100)}% by chance)`).join(", ")}.`,
                      "A pick is right about half the time at running back and tight end and less often at receiver, so it is the likeliest single name, not a sure one.",
                      game.homeWin != null ? "The win chance is the betting line with the bookmaker's margin taken out. It is the market's number, not this site's." : "No betting line is posted for this game.",
                      ...(game.missing.length ? [`Left out as unavailable: ${game.missing.join(", ")}.`] : []),
                      ...game.notes,
                    ],
                  }}
                />
              </div>
            )}
            {game.missing.length > 0 && <p className="border-t border-border px-4 py-2 text-xs text-muted">Left out: {game.missing.join(", ")}.</p>}
            {game.notes.map((note) => (
              <p key={note} className="border-t border-border px-4 py-2 text-xs text-down">{note}</p>
            ))}
          </section>
        ))}
      </PhoneList>

      {scores && used && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">How often the top pick was right</h2>
            <p className="text-xs text-muted">
              Weeks {scores.fromWeek} to {scores.toWeek}. In each game the projected best player at a position was compared with who really was best, among players who took the field.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Position</th>
                  <th className="px-4 py-2 font-medium text-right">Was the best</th>
                  <th className="px-4 py-2 font-medium text-right">In the top two</th>
                  <th className="px-4 py-2 font-medium text-right">Picking at random</th>
                  <th className="px-4 py-2 font-medium text-right">Games</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {POSITIONS.map((p) => (
                  <tr key={p} className="border-t border-border">
                    <td className="px-4 py-2 font-sans">{POSITION_NAME[p]}</td>
                    <td className="px-4 py-2 text-primary text-right">{share(used.top1[p])}</td>
                    <td className="px-4 py-2 text-right">{share(used.top2[p])}</td>
                    <td className="px-4 py-2 text-muted text-right">{Math.round(scores.random1[p] * 100)}% / {Math.round(scores.random2[p] * 100)}%</td>
                    <td className="px-4 py-2 text-muted text-right">{used.top1[p].n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Fold summary="Every method compared, and where the figures come from" hint={`${scores.variants.length} methods`} className="border-t border-border">
          <div>
            <p className="text-xs text-muted">Average miss per player, by method (lower is better):</p>
            <ul className="mt-1 grid gap-x-6 font-mono text-xs sm:grid-cols-2">
              {scores.variants.map((v) => (
                <li key={v.variant} className={v.variant === board.variant ? "text-primary" : "text-muted"}>
                  {v.miss.toFixed(2)} · {VARIANT_NAME[v.variant] ?? v.variant}{v.variant === board.variant ? " (used)" : ""}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Smallest miss of all: {VARIANT_NAME[scores.best] ?? scores.best}{scores.best === board.variant ? ", the one in use" : ""}. The season's box scores were last built {board.builtAt && Number.isFinite(Date.parse(board.builtAt)) ? `${board.builtAt.slice(0, 16).replace("T", " ")} UTC` : "–"}, through week {board.throughWeek}.
            </p>
            <Fold summary="How often each method's top pick was right, by position" hint={`${scores.variants.length} methods`} className="mt-2" inset>
              <p className="mb-2 text-xs text-muted">For each method: how often its top pick at a position was the best in the game, and how often he was in the top two. The table above shows only the method in use. Picking at random would be right {POSITIONS.map((p) => `${p} ${Math.round(scores.random1[p] * 100)}%`).join(", ")} of the time.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="uppercase tracking-wider text-muted">
                    <tr className="border-b border-border">
                      <th className="py-2 pr-2 font-medium">Method</th>
                      <th className="px-2 py-2 text-right font-medium">Average miss</th>
                      <th className="px-2 py-2 text-right font-medium">Players scored</th>
                      {POSITIONS.map((p) => (
                        <th key={p} className="px-2 py-2 text-right font-medium">{p}: best / top two</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {scores.variants.map((v) => (
                      <tr key={v.variant} className={`border-t border-border ${v.variant === board.variant ? "text-primary" : ""}`}>
                        <td className="py-1.5 pr-2 font-sans">{VARIANT_NAME[v.variant] ?? v.variant}{v.variant === board.variant ? " (used)" : ""}</td>
                        <td className="px-2 py-1.5 text-right">{Number.isFinite(v.miss) ? v.miss.toFixed(2) : "–"}</td>
                        <td className="px-2 py-1.5 text-right text-muted">{v.cases.toLocaleString("en-US")}</td>
                        {POSITIONS.map((p) => (
                          <td key={p} className="px-2 py-1.5 text-right">{share(v.top1[p])} / {share(v.top2[p])} <span className="text-muted">of {v.top1[p].n}</span></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
            <p className="mt-2 text-xs text-muted">
              The defense, betting-total and missing-teammate figures beside each player are shown for context. They move the ranking only when the method in use includes them, which it does when that method has the smallest miss. Snap counts are not published in any free feed, so a player's share of carries and targets stands in for them. A scratch announced after the injury report, or a role change this week, is not in any of this.
            </p>
          </div>
          </Fold>
        </section>
      )}
    </div>
  );
}

function Macro(props: { readings: MacroReading[] | null; /** Parts the desk adds to this page; drawn inside the page's column so the sub-tab bar keeps following (nav2b). */ after?: ReactNode }) {
  const results = useLoaded(loadMacroResults);
  if (!results) return <Skeleton rows={10} label="Loading the macro tests" className="min-h-96" />;
  return <MacroBody {...props} macroResults={results.macroResults} />;
}

function MacroBody({ readings, after, macroResults }: { readings: MacroReading[] | null; after?: ReactNode; macroResults: MacroResults }) {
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
  const move = (x: number | null | undefined) => fmtSignedPct(x, 2, "–");
  const rate = (hits: number, n: number) => (n ? `${Math.round((100 * hits) / n)}% of ${n}` : "–");
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Macro</p>
        <h1 className="mt-1 text-2xl font-semibold">
          {kept.length ? `${kept.length} macro ${kept.length === 1 ? "state" : "states"} held up` : "No macro state has earned an entry."}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">Economic conditions that are on now, and whether any has moved markets on past data.</p>
        <Fold summary="How this was tested" hint="states, markets and the bar" className="mt-3" inset>
          <p className="text-sm text-muted">
            {MACRO_STATES.length} states were written down first, then each was scored on {MACRO_TARGETS.length} markets: was the market higher {macroResults.horizon} sessions later more often than on any day? That is {macroResults.tests} tests. {macroResults.scored} had enough cases to judge and {tooFew} did not. A row counts only if it shows in both halves of history, because with this many tests one lucky half is expected. Chance alone would pass about {macroResults.expectedByChance}. Scored {macroResults.generatedAt.slice(0, 10)}.
          </p>
        </Fold>
      </section>

      <ViewBar />
      <View k="now" className="space-y-4">
      <MacroLead readings={readings} kept={kept.length} keptStates={[...new Set(kept.map((row) => row.state))]} states={MACRO_STATES.length} />

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Where each indicator is now</h2>
          <p className="text-xs text-muted">The newest reading that is already public, using the same publication delay the scoring used.</p>
        </div>
        {!readings && <p className="px-4 py-6 text-sm text-muted">Loading the latest readings…</p>}
        {readings && !readings.length && <p className="px-4 py-6 text-sm text-down">No macro series loaded.</p>}
        {readings?.some((reading) => reading.snapshotAt) && (
          <p className="border-b border-border px-4 py-2 text-xs text-down">
            {(() => {
              // How many weekdays old the saved copy is, said at the red line (audit M12).
              const at = readings.find((reading) => reading.snapshotAt)?.snapshotAt ?? null;
              const taken = at ? Date.parse(at) : NaN;
              const age = Number.isFinite(taken) ? weekdaysBetween(taken, Date.now()) : null;
              const ageText = age == null ? "" : age === 0 ? " (today)" : ` (${age} weekday${age === 1 ? "" : "s"} ago${age > 3 ? ", older than the three weekdays the daily check allows" : ""})`;
              return `The live source refused this server, so some readings come from a copy saved on ${at ? at.slice(0, 10) : "–"}${ageText}. Each row shows the date of its reading.`;
            })()}
          </p>
        )}
        <ul className="divide-y divide-border">
          {(readings ?? []).map((reading) => {
            const active = reading.states.filter((state) => state.on);
            return (
              <li key={reading.id} className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[1fr_auto] sm:items-baseline">
                <span>
                  <span className="text-sm font-medium">{reading.name}</span>
                  <span className="mt-1 block text-xs text-muted">
                    {active.length ? active.map((state) => state.label).join(" · ") : "None of its states is on."} {reading.note}
                  </span>
                </span>
                <span className="text-right font-mono text-sm">
                  {reading.unit === "$" ? "$" : ""}{reading.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}{reading.unit && reading.unit !== "$" ? ` ${reading.unit}` : ""}
                  <span className="block text-xs text-muted">{reading.date}</span>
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
                <span className="mt-1 block font-mono text-xs text-muted">
                  average move over {macroResults.horizon} sessions {move(row.avgOn)} while on, {move(row.avgAny)} on any day · history from {row.from ?? "–"}, halves split at {row.split ?? "–"} · {row.target} prices {macroResults.spans[row.target]?.from ?? "–"} to {macroResults.spans[row.target]?.to ?? "–"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      </View>

      <View k="tests">
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Every state against every market</h2>
          <p className="text-xs text-muted">
            Each cell is how many points more (or fewer) often the market was higher {macroResults.horizon} sessions later while the state was on, against any day. A dot means too few cases. Grey numbers did not repeat in both halves, so they are noise until they do.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-xs uppercase tracking-wider text-muted">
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
                        {gap == null ? "·" : fmtSigned(gap, 0)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Fold summary="Every test in figures" hint={`${macroResults.rows.length} rows: the counts, the average moves and the dates behind each cell`} className="border-t border-border">
          <p className="mb-2 text-xs text-muted">
            One row for each state and market. "Higher while on" is how often the market closed higher {macroResults.horizon} sessions later when the state was on, in each half of its history, with the any-day rate in brackets. "Average move" is the average change over those {macroResults.horizon} sessions while the state was on, against any day. A grey verdict means the two halves did not agree or there were too few cases, so the row is noise until it repeats. None of these is a forecast.
          </p>
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-surface uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="py-2 pr-2 font-medium">State</th>
                  <th className="px-2 py-2 font-medium">Market</th>
                  <th className="px-2 py-2 text-right font-medium">Higher while on, 1st half</th>
                  <th className="px-2 py-2 text-right font-medium">2nd half</th>
                  <th className="px-2 py-2 text-right font-medium">Average move: on / any day</th>
                  <th className="px-2 py-2 font-medium">History from</th>
                  <th className="px-2 py-2 font-medium">Halves split at</th>
                  <th className="py-2 pl-2 font-medium">Verdict</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {macroResults.rows.map((row) => (
                  <tr key={`${row.state}|${row.target}`} className="border-t border-border">
                    <td className="py-1.5 pr-2 font-sans">{MACRO_STATES.find((state) => state.id === row.state)?.label ?? row.state}</td>
                    <td className="px-2 py-1.5">{row.target}</td>
                    <td className="px-2 py-1.5 text-right">{rate(row.first.hits, row.first.n)} <span className="text-muted">({rate(row.first.baseHits, row.first.baseN)})</span></td>
                    <td className="px-2 py-1.5 text-right">{rate(row.second.hits, row.second.n)} <span className="text-muted">({rate(row.second.baseHits, row.second.baseN)})</span></td>
                    <td className="px-2 py-1.5 text-right">{move(row.avgOn)} / {move(row.avgAny)}</td>
                    <td className="px-2 py-1.5 text-muted">{row.from ?? "–"}</td>
                    <td className="px-2 py-1.5 text-muted">{row.split ?? "–"}</td>
                    <td className={`py-1.5 pl-2 font-sans ${row.verdict.includes("both halves") ? "text-fg" : "text-muted"}`}>{row.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted">
            Price history used for each market: {MACRO_TARGETS.map(([symbol]) => `${symbol} ${macroResults.spans[symbol]?.from ?? "–"} to ${macroResults.spans[symbol]?.to ?? "–"}`).join(" · ")}. A test starts where both the market's prices and the indicator's readings exist.
          </p>
        </Fold>
        <p className="px-4 py-3 text-xs text-muted">
          Blocks are {macroResults.horizon} sessions apart so no two cases share a day. Sectors move together, so one macro state is closer to one bet than to {MACRO_TARGETS.length}. Re-run with <span className="font-mono">npm run backtest:macro</span>. To try an idea, add a state to <span className="font-mono">src/lib/macro.ts</span> and score it before it is shown.
        </p>
      </section>
      </View>

      <View k="published"><Suspense fallback={<PartLoading name="Published figures" rows={8} />}><MacroExtraSection /></Suspense></View>
      <View k="money" className="space-y-4">
      <RatesExtra />
      <MarketWide />
      </View>
      <View k="activity" className="space-y-4">
      <ActivityIndex />
      <CensusIndicators />
      </View>
      {after}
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

/** What the scan stored for one name, in full: its reason, its checklist points and its two swing bands. Descriptions, never calls. */
function SetupFacts({ s, className = "pb-2" }: { s: Setup; className?: string }) {
  const n = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : fmt(x));
  return (
    <div className={`text-xs text-muted ${className}`}>
      <p>
        {s.why}
        {s.day ? <span> Read at the close of {s.day}.</span> : null}
      </p>
      <p className="mt-1 font-mono">
        checklist {Number.isFinite(s.score) ? s.score : "–"} of 6 · lower band {n(s.stop)} · upper band {n(s.target)}{s.upOdds != null && Number.isFinite(s.upOdds) ? ` · higher five sessions later ${Math.round(s.upOdds * 100)}%` : ""}
      </p>
      <p className="mt-1 flex flex-wrap gap-1 font-mono text-[11px]">
        <span className="rounded border border-border px-1" title="RSI over 14 sessions from simple averages of closing gains and losses, as this pattern's test read it; the Signal card and the Screener show Wilder's RSI, which can differ by several points">RSI (simple) {s.rsi != null && Number.isFinite(s.rsi) ? Math.round(s.rsi) : "–"}</span>
        <span className="rounded border border-border px-1">vs 20-day {signedPct(s.vs20)}</span>
        <span className="rounded border border-border px-1">vs 50-day {signedPct(s.vs50)}</span>
        <span className="rounded border border-border px-1">avg move {s.atrPct != null && Number.isFinite(s.atrPct) ? `${(s.atrPct * 100).toFixed(1)}%` : "–"}</span>
        <span className="rounded border border-border px-1">{s.day ? `closed bar ${s.day}` : "bar date –"}</span>
      </p>
      <PatternMatchLine s={s} />
    </div>
  );
}

function BuyStatus({
  market,
  failed,
  blocked,
  onOpen,
}: {
  market: { up: boolean; last: number; line: number } | null;
  failed: boolean;
  blocked: Setup[];
  onOpen: (s: Setup) => void;
}) {
  if (!market && !failed) return <p className="min-h-[44rem] text-sm text-muted">Checking whether the S&P is above its 50-day.</p>;
  if (!market) {
    // The S&P series failed to load: say so rather than wait for ever (audit H6).
    return (
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Pattern only, not tested to work</p>
        <h2 className="mt-1 text-2xl font-semibold">No stock rule beat its base rate.</h2>
        <p className="mt-2 text-sm text-down">The S&P series did not load, so whether it is above its 50-day is not known here.</p>
        {blocked.length > 0 && <p className="mt-4 text-sm font-medium">{blocked.length} names match the old pullback; they are listed under each group below. They are not buys.</p>}
      </section>
    );
  }
  if (!market.up) {
    return (
      <section className="rounded-xl border border-down/40 bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Pattern only, not tested to work</p>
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
                  <SetupFacts s={s} />{s.kind === "equity" && <TiltChip symbol={s.symbol} className="mb-1" />}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-5">
      <p className="text-xs uppercase tracking-wider text-muted">Pattern only, not tested to work</p>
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
                <SetupFacts s={s} />{s.kind === "equity" && <TiltChip symbol={s.symbol} className="mb-1" />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Setups({
  setups,
  error,
  spyCloses,
  spyFailed,
  onOpen,
}: {
  setups: Setup[] | null;
  error: string | null;
  spyCloses: number[] | null;
  spyFailed: boolean;
  onOpen: (s: Setup) => void;
}) {
  // Which kinds of market the lists below show (a display filter; the scan itself is unchanged).
  const [kinds, setKinds] = useState<"all" | "equity" | "crypto" | "other">("all");
  // A find box over symbol and name (tabs upgrade 2026-12-07); display only, like the kind chips.
  const [find, setFind] = useState("");
  const findWords = find.toLowerCase().split(/\s+/).filter(Boolean);
  const keep = (s: Setup) =>
    (kinds === "all" || (kinds === "other" ? s.kind === "fx" || s.kind === "futures" : s.kind === kinds)) &&
    findWords.every((w) => `${s.symbol} ${s.name} ${s.id}`.toLowerCase().includes(w));
  // analyze() never returns stance "enter", so there is no entry list to show (audit M28).
  const blocked = (setups ?? []).filter((s) => s.pattern === "pullback" && s.kind !== "crypto");
  const coinsBlocked = (setups ?? []).filter((s) => s.pattern === "pullback" && s.kind === "crypto");
  const exits = (setups ?? []).filter((s) => s.stance === "exit" && keep(s));
  const waits = (setups ?? []).filter((s) => s.stance === "wait" && s.pattern !== "pullback" && keep(s));
  const market = marketState(spyCloses);
  // Thumbnails for the matches shown first: the blocked pullbacks and coins, then trend breaks, then stand-asides.
  const shownRows = [...blocked, ...coinsBlocked, ...exits, ...waits];
  const thumbIds = useMemo(() => shownRows.map((s) => s.id), [shownRows.map((s) => s.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each scanned row carries its own thumbnail closes (market.functions.ts readSetups), so no second read is needed.
  const carried = useMemo(() => Object.fromEntries((setups ?? []).filter((s) => s.thumb?.length).map((s) => [s.id, s.thumb!])), [setups]);
  return (
    <PatternThumbs ids={thumbIds} carried={carried}>
    <div className="space-y-4">
      {/* The tab's lead (tabs upgrade 2026-12-07): it had no heading, and opened on the conviction box. */}
      <div>
        <h1 className="text-xl font-semibold">Chart patterns</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">Which markets on the board match a pullback, a trend break or neither, read at each daily close. None of these patterns beat its own base rate when it was tested, so they describe a chart; they do not say what it does next.</p>
      </div>
      {!setups && !error && <div aria-hidden="true" className="min-h-[19rem] rounded-xl border border-border bg-bg sm:min-h-[10rem]" data-setups-answer-hold="" />}
      {/* tabs27: the answer stands in the box held for it; it was 38 px shorter wide, and everything below moved up (0.24). */}
      {setups && (
        <div className="sm:min-h-[10rem]">
        <AnswerLine
          trust={[testRow("pullTarget", "B")?.verdict, testRow("breakDrop", "B")?.verdict].every((v) => v === "no edge") ? "no edge" : "untested"}
          sentence={`${setups.length.toLocaleString("en-US")} markets scored: ${blocked.length + coinsBlocked.length} match the pullback pattern, ${(setups ?? []).filter((s) => s.stance === "exit").length} show a trend break and ${(setups ?? []).filter((s) => s.stance === "wait" && s.pattern !== "pullback").length} match neither. On names the rules were not built on, the pullback test read "${testRow("pullTarget", "B")?.verdict ?? "–"}" and the trend-break test "${testRow("breakDrop", "B")?.verdict ?? "–"}" against any day, so none of these is an up or down call.`}
          source="The site's daily pattern scan (Yahoo Finance daily closes); tests on ten years of daily prices"
          asOf={(() => { const d = (setups ?? []).map((s) => s.day).filter((x): x is string => !!x).sort().pop(); return d ? `the ${d} close` : null; })()}
        />
        </div>
      )}
      <ViewBar />
      <View k="status" className="space-y-4">
      <Conviction />
      {/* tabs25: the card's list of blocked names comes with the scan; its place is kept until then (0.25 wide on Where the
          patterns stand, live check 50757580229). */}
      <div className={!setups && !error ? "min-h-[80rem] sm:min-h-[44rem]" : undefined} data-buy-status-hold="">
        <BuyStatus market={market} failed={spyFailed} blocked={blocked} onOpen={onOpen} />
      </div>
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Crypto</p>
        <h2 className="mt-1 text-xl font-semibold">No crypto rule has passed a test</h2>
        <p className="mt-2 text-sm text-muted">
          Same shape as the stock pullback, with Bitcoin as the market. The stock version failed on a second set of names, and this coin version was never in that test. A coin is not a buy.
        </p>
        {!!coinsBlocked.length && (
          <>
            <p className="mt-4 text-sm">
              {coinsBlocked.every(pullbackMarketDown)
                ? "These coins are pullbacks, but Bitcoin is under its 50-day. Not buys."
                : coinsBlocked.some(pullbackMarketDown)
                  ? "These coins match the pullback pattern; for those marked “Pullback, market down”, Bitcoin is under its 50-day. The pattern did not beat its base rate when tested. Not buys."
                  : "These coins match the pullback pattern, which did not beat its base rate when tested. Not buys."}
            </p>
            <ul className="mt-2 divide-y divide-border">
              {coinsBlocked.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onOpen(s)} className="flex w-full items-baseline justify-between py-2 text-left">
                    <span className="font-mono text-sm">{s.symbol}</span>
                    <span className="text-xs text-muted">{s.name}</span>
                  </button>
                  <SetupFacts s={s} />{s.kind === "equity" && <TiltChip symbol={s.symbol} className="mb-1" />}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      </View>
      {!setups && !error && (
        <p className="text-sm text-muted">Scoring the full list on ten years of daily prices. This pass takes a couple of minutes.</p>
      )}
      {error && <p className="text-sm text-down">{error}</p>}
    <View k="lists" className="space-y-4">
    <div className="space-y-3">
      <p className="font-mono text-xs text-muted">{(setups ?? []).length} names scored. No name here is a buy or a sell.</p>
      <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Kind of market">
        {([["all", "All"], ["equity", "Stocks and funds"], ["crypto", "Coins"], ["other", "Futures and currencies"]] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setKinds(id)} aria-pressed={kinds === id} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${kinds === id ? "border-primary text-primary" : "border-border text-muted"}`}>{label}</button>
        ))}
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a name" aria-label="Find a name in these lists" className="min-h-9 w-36 shrink-0 rounded-full border border-border bg-bg px-3 text-xs sm:w-48" />
      </div>
      {findWords.length > 0 && !exits.length && !waits.length && (
        <p className="text-sm text-muted">
          No scored name matches “{find.trim()}” here: the scan covers the board&apos;s stocks, funds and coins. Find (Ctrl or ⌘ K) opens any market on the Chart.{" "}
          <button type="button" className="text-primary hover:underline" onClick={() => setFind("")}>Clear</button>
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <SetupGroup title={`Trend break (${exits.length})`} hint="A description, not a sell. Each row shows how often a break was followed by a drop, against any day." rows={exits} onOpen={onOpen} />
        <SetupGroup title={`Stand aside (${waits.length})`} hint="No entry and no exit" rows={waits} onOpen={onOpen} />
      </div>
    </div>
      <Fold summary="How to read these lists" inset>
        <p className="text-xs text-muted">
          Under each name is what the scan stored for it. The sentence is the scan's own reason. "Checklist" is points out of 6 for trend conditions being met: 1 for a close above the 50-day average, 2 for a rising 20-day average above the 50-day, 3 for a pullback to the 20-day or 2 for a close through the prior 20-day high; for a trend break it is counted the other way round. The two bands are the last close minus 1.5 and plus 2.2 of the market's average daily moves: they show how far the price usually swings, and are not a tested stop or a price target. "Higher five sessions later" is how often this market closed higher five sessions after sitting above its 50-day average, on the later part of its own history; it is left off a row when that rate did not clear the any-day rate.
        </p>
      </Fold>
    </View>
      <View k="tests" className="space-y-4">
      {/* tabs25: two stored test results; they waited on the scan for no reason and pushed the figures under them away. */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TestMetric id="pullTarget" label="Pullback: up 2.2 moves before down 1.5" />
        <TestMetric id="breakDrop" label="Trend break: down 1 move before up 1.2" />
      </section>
      </View>
      <View k="revenue"><RevenueLag /></View>
      <View k="tests"><StatsContext /></View>
    </div>
    </PatternThumbs>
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
  const dense = !usePageView().all;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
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
        <p className="text-xs text-muted">{hint}{dense ? " One line a name; “Facts” opens what the scan stored for it." : ""}</p>
      </div>
      {/* nav2: in a sub-tab the list scrolls inside its card, one line a name (every name kept); "Everything" is the long list with each name's facts open. */}
      <ul className={dense ? "max-h-[72vh] divide-y divide-border overflow-auto" : undefined} tabIndex={dense ? 0 : undefined} aria-label={dense ? `${title}, scrolls` : undefined}>
        {rows.map((s) => (
          <li key={s.id} className={dense ? "relative" : undefined}>
            <button
              type="button"
              onClick={() => onOpen(s)}
              className={`grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 text-left hover:bg-surface-2 ${dense ? "py-2 pr-20" : "py-3"}`}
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
                <span className="mt-1 block font-mono text-xs text-muted">
                  {s.stance === "exit" && s.exitHitRate != null && s.exitBaseRate != null
                    ? `Dropped first ${Math.round(s.exitHitRate * 100)}% of ${s.exitSamples} · any day ${Math.round(s.exitBaseRate * 100)}%`
                    : s.upOdds != null && s.above50
                      ? `Above 50-day, later history ${Math.round(s.upOdds * 100)}%`
                      : "No scored edge"}
                </span>
              </span>
            </button>
            {dense && (
              <button type="button" onClick={() => setOpen((was) => { const next = new Set(was); if (next.has(s.id)) next.delete(s.id); else next.add(s.id); return next; })} aria-expanded={open.has(s.id)} aria-label={`${s.symbol}: what the scan stored`} className="absolute right-2 top-2 min-h-8 rounded-md border border-border px-2 text-xs text-muted hover:border-border-strong hover:text-fg">
                {open.has(s.id) ? "Hide" : "Facts"}
              </button>
            )}
            {(!dense || open.has(s.id)) && <SetupFacts s={s} className="px-4 pb-3" />}
            {(!dense || open.has(s.id)) && s.kind === "equity" && <TiltChip symbol={s.symbol} className="mx-4 mb-3" />}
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
        <h2 className="text-sm font-medium">BBC Business headlines</h2>
        <span className="ml-auto font-mono text-xs text-muted">In the BBC's order, not by time</span>
      </div>
      {events?.[0]?.readAt && (
        <p className="px-4 pt-2 text-xs text-muted">
          Feed <ReadAt at={events[0].readAt} every="30 min" />
        </p>
      )}
      {!events && <p className="px-4 py-6 text-sm text-muted">Scanning public news…</p>}
      {events && !events.length && <p className="px-4 py-6 text-sm text-muted">The BBC feed did not answer. Nothing to show.</p>}
      <ul>
        {(events ?? []).map((e) => (
          <li key={e.url} className="border-b border-border last:border-0">
            <a href={e.url} target="_blank" rel="noreferrer" className="block px-4 py-3 hover:bg-surface-2">
              <p className="text-sm font-medium">{e.title}</p>
              <p className="mt-1 font-mono text-xs text-muted">
                {e.source}
                {e.date && Number.isFinite(Date.parse(e.date)) ? <span suppressHydrationWarning>{` · ${new Date(e.date).toLocaleString("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`}</span> : ""}
              </p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A percent with a true minus and no plus (a level or share that can be negative); a figure that rounds to zero has no sign. */
function truePct(x: number, digits = 1): string {
  const text = Math.abs(x * 100).toFixed(digits);
  return `${x < 0 && Number(text) !== 0 ? "−" : ""}${text}%`;
}

/**
 * ux2 B3: make the open page the one the desk opens on (this browser only); pressed again, Today is the start page
 * again. Hidden on a market page (it needs a market). `wide` is the header's icon button; otherwise a phone row.
 */
function StartPageButton({ tab, wide = true }: { tab: Tab; wide?: boolean }) {
  const [home, setHome] = useState<Tab | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        setHome(homeTabOf(window.localStorage.getItem(HOME_KEY)));
      } catch {
        setHome(null);
      }
    };
    read();
    window.addEventListener(HOME_EVENT, read);
    return () => window.removeEventListener(HOME_EVENT, read);
  }, []);
  if (!canBeHome(tab)) return null;
  const isHome = home ? home === tab : tab === "today";
  const label = isHome ? (tab === "today" ? "Today is your start page" : "This is your start page (press to go back to Today)") : "Open this page first next time";
  const press = () => {
    if (isHome && tab === "today") return;
    try {
      if (isHome || tab === "today") window.localStorage.removeItem(HOME_KEY);
      else window.localStorage.setItem(HOME_KEY, tab);
    } catch {
      /* private mode: no start page is kept */
    }
    window.dispatchEvent(new Event(HOME_EVENT));
  };
  if (!wide)
    return (
      <button type="button" onClick={press} aria-pressed={isHome} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-bg px-3 text-sm text-muted">
        <HomeIcon size={14} aria-hidden="true" className={isHome ? "text-primary" : ""} />
        {label}
      </button>
    );
  return (
    <button type="button" onClick={press} aria-pressed={isHome} aria-label={label} title={label} className={`hidden h-9 w-9 shrink-0 place-items-center rounded-md border bg-surface hover:border-border-strong hover:text-fg sm:grid ${isHome ? "border-primary/60 text-primary" : "border-border text-muted"}`}>
      <HomeIcon size={15} aria-hidden="true" />
    </button>
  );
}
