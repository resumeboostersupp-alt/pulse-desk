import { useEffect, useRef, useState, type ReactNode } from "react";
import { RatingReportCard } from "@/components/rating-report-card";
import { nyTime } from "@/lib/feed-freshness";
import { useServerFn } from "@tanstack/react-start";
import { leaderOf, listLine, shutLast } from "@/lib/bets";
import { loadBetGaps, loadBetRecord, loadLiveQuotes, loadQuestionMarks, loadQuestions, type QuestionMarks, type QuestionsResult } from "@/lib/bets.functions";
import { BetDetailPanel } from "@/components/bet-detail";
import { RuleMark } from "@/components/bet-terms";
import { VerdictBadge, VerdictLines } from "@/components/bet-verdict";
import { BetFacts, BetMoodChip, BetMove } from "@/components/ui/bet-card-line";
import { short as shortCount } from "@/lib/bet-card";
import { betsBacktest } from "@/lib/bets-backtest";
import { betTrend } from "@/lib/bet-trend-results";
import { BetForecastTests } from "@/components/bet-forecast-tests";
import { BetGapsPanel } from "@/components/bet-gaps";
import { BetsStrategy } from "@/components/bets-strategy";
import { OutsideLedger } from "@/components/outside-ledger";
import { BetPicks } from "@/components/bet-picks";
import { MarketBoard } from "@/components/bet-board";
import { BetValuePage } from "@/components/bet-value";
import { BetCards } from "@/components/bet-cards";
import { BetMismatch } from "@/components/bet-mismatch";
import { BetsStatus } from "@/components/bets-status";
import type { BetGaps, BetRecord, QuestionRow } from "@/lib/bets.server";
import { crowdResults } from "@/lib/crowd-results";
import { propsResults } from "@/lib/props-results";
import { PRICE_BANDS } from "@/lib/events";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Chance } from "@/components/ui/chance";
import { Status } from "@/components/ui/status";
import { Fold } from "@/components/ui/fold";
import { View, ViewBar, openPanel, useViewLive } from "@/components/ui/page-views";
import { BET_SEARCH_EVENT, betQueryOf, takeBetSearch, withBetQuery } from "@/lib/bet-search-request";
import { chancePct, moveBesideLive, storedWhen } from "@/components/ui/bet-format";
import { RealCostText } from "@/components/real-cost";
import { realCosts } from "@/lib/real-cost";
import { WrongRecord } from "@/components/bet-accuracy";
import { LiveQuote } from "@/components/ui/live-quote";
import { betUnderlying } from "@/lib/bet-underlying";
import { ReadAt } from "@/components/ui/read-at";
import { lineReads } from "@/lib/quote-age";
import { shutWords, type ShutWhy } from "@/lib/shut-markets";
import { useShowFirst } from "@/components/ui/show-first";
import { FIRST_ROWS } from "@/lib/show-first";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const FLOORS: Array<[string, string]> = [["any", "Any trading"], ["some", "Some: 100 contracts or $1K"], ["solid", "Solid: 500 contracts or $5K"], ["heavy", "Heavy: 5K contracts or $50K"]];
const SURES: Array<[number, string]> = [[0.6, "At least 60 in 100"], [0.7, "At least 70 in 100"], [0.8, "At least 80 in 100"], [0.9, "At least 90 in 100"]];
/** Every order, each one tap away: the visitor sees which is chosen without opening a menu. */
const VIEWS: Array<[string, string]> = [["volume", "Most traded"], ["closing", "Closing soon"], ["movers", "Biggest moves"], ["sure", "Most sure"], ["payout", "Likely, paying most"], ["open", "Closest to even"]];
const VIEW_NAME = Object.fromEntries(VIEWS) as Record<string, string>;
/** A question the live price puts at this or more is all but settled, and is set aside unless asked for. */
const SETTLED = 0.985;

// e2e1: the same rounding as the row's 24-hour figure (bet-card.ts short): toFixed(0) on thousands read 999,600 as "1000K" and 1,450 as "1K" beside "1.4K".
const amount = (venue: string, x: number) => (venue === "polymarket" ? "$" : "") + shortCount(x) + (venue === "polymarket" ? "" : " contracts");
const storedClock = (asOf: string | null) => storedWhen(asOf);

/**
 * One question on one line: what is asked, the outcome the crowd prices highest, its chance and how far it moved today.
 * Pressing it opens the full panel, which is where costs, sizes, the chart and the rules are.
 */
const NO_ROWS: QuestionRow[] = [];

export function Question({ row, pending = false, rank, open, onToggle, watched, onWatch, showVenue = true, stored, shut = false, live = false, shutWhy }: { row: QuestionRow; /** Why its shown outcome is not trading, when the exchange said (kpm2-b). */ shutWhy?: ShutWhy; /** The verdict is still being read (tabs28). */ pending?: boolean; rank: number | null; open: boolean; onToggle: (anchor: HTMLElement | null, close?: boolean) => void; watched: boolean; onWatch: () => void; showVenue?: boolean; /** The exchange was asked just now and gave no price for it: the price is a stored one. */ stored: boolean; /** The exchange said just now that the shown outcome is not trading (betsnext2, debug2 B3). */ shut?: boolean; /** The shown outcome's price was asked of the exchange just now. */ live?: boolean }) {
  const lead = leaderOf(row.top, row.exclusive);
  const field = row.exclusive && row.top.length > 1;
  const self = useRef<HTMLLIElement>(null);
  // The leader's move over the day, from the stored list. When the likelier side is the "no" side (plain "No", or the
  // second of two named sides), a fall in the price of "yes" is a rise for it.
  // listLine (bets.ts, tested in picks-check.test.ts) reads the move from the pick's own outcome, and its runners-up
  // never repeat the pick when two outcomes tie at the top (the live re-sort does not settle ties by name).
  const line = listLine(row.top, row.exclusive);
  const moved = line?.moved ?? null;
  const next = line?.next ?? [];
  const pick = line?.pick ?? null;
  // kpm2: the age beside a row is the shown price's own, not the newest read in the whole list.
  const reads = lineReads(line?.lead.id, next.map((o) => o.id), row.top);
  // kpm3-c: what the shown side really costs, from its own outcome's quote.
  const own = row.top.find((o) => o.id === line?.lead.id);
  const pays = own && line ? realCosts({ venue: row.venue, ...own })[line.lead.yesSide ? "yes" : "no"] : null;
  const under = betUnderlying(row.title);
  return (
    <li ref={self} className={`scroll-mt-20 ${open ? "bg-surface-2/40" : ""}`}>
      <div className="flex items-stretch">
        <button type="button" onClick={onWatch} aria-pressed={watched} aria-label={watched ? "Stop watching this question" : "Watch this question"} title={watched ? "Stop watching this question" : "Watch this question"} className={`grid w-11 shrink-0 place-items-center text-lg leading-none sm:w-12 ${watched ? "text-primary" : "text-muted hover:text-fg"}`}>
          {watched ? "★" : "☆"}
        </button>
        {/* tabs23: on a phone the badge, the chance and the arrow (about 220 px, none shrinks) left the question about 80 px,
            one word a line: a row drew about 1,300 px (bets/questions 38,819 px on a phone, 4,239 wide). There they wrap
            under the question, which keeps the full width. */}
        <button type="button" onClick={() => onToggle(self.current)} aria-expanded={open} className="group flex min-h-16 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 pr-3 text-left sm:flex-nowrap sm:gap-3 sm:pr-4" data-question-row="">
          <span className="min-w-0 basis-full sm:basis-auto">
            <span className="block text-sm font-medium leading-snug group-hover:text-primary">{rank != null && <span className="mr-1.5 font-mono text-muted">#{rank}</span>}{row.title}</span>
            {/* One card layout (betsnext2): the same facts, in the same order and words, as the board and the event list. */}
            <BetFacts
              className="mt-1"
              venue={row.venue}
              eventKey={row.key}
              title={row.title}
              starts={row.starts}
              closesAt={row.closesAt}
              volumeDay={row.volumeDay}
              // Kalshi contracts are valued at the price only for a single bet; a field's contracts span many prices.
              price={row.outcomes === 1 ? (row.top[0]?.price ?? null) : null}
              showVenue={showVenue}
              readAt={shut ? null : reads.at}
              live={live && !shut}
              extra={
                <>
                  {typeof row.volume === "number" && Number.isFinite(row.volume) && row.volume > 0 ? <span>· {amount(row.venue, row.volume)} since it opened</span> : null}
                  <BetMoodChip mood={row.mood} />
                  <RuleMark clash={row.clash} />
                  {shut ? <span className="rounded bg-surface-2 px-1 text-xs text-fg/80" title="The exchange answered the live check and said this outcome is not trading now: a game paused in play, or a market closed before the stored list was re-read. It is moved to the end of the page until it trades again or leaves the list.">{shutWords(row.venue, shutWhy ?? "not trading")}</span> : stored ? <span className="rounded bg-surface-2 px-1 text-xs text-muted" title="The exchange did not give a live price for this question just now">stored price</span> : null}
                </>
              }
            />
            {under && (
              // The market the question names, from the shared stream while the row is on screen. Context only.
              <span className="mt-0.5 flex items-baseline gap-1 text-[13px] text-muted" title={`${under.label} from the shared price stream (${under.kind === "crypto" ? "Coinbase" : "Yahoo"}). Context only: not used in any pick or score.`}>
                <span>{under.label} now</span>
                <LiveQuote id={under.id} kind={under.kind} fallback={null} staleAge={false} />
              </span>
            )}
            {!shut && pays && <span className="mt-0.5 block text-[13px] text-muted"><RealCostText cost={pays} lead={`${line?.lead.yesSide ? "Yes" : "No"} really costs `} /></span>}
            {!shut && next.length > 0 && <span className="mt-0.5 block truncate text-[13px] text-muted">then {next.map((o) => `${o.outcome} ${chancePct(o.price)}`).join(", ")}{reads.nextUnknown ? <span data-next-read=""> · read at a time not stored</span> : reads.nextAt ? <span data-next-read=""> · <ReadAt at={reads.nextAt} every="30 min" /></span> : null}</span>}
            {/* bets5: the question's verdict reason and tested record (the badge leads the right-hand column). */}
            {!shut && <VerdictLines verdict={row.verdict} venue={row.venue} outcome={row.verdict?.outcome} className="mt-0.5" />}
            {pending && !shut && !row.verdict && <span className="mt-0.5 block min-h-8 text-xs text-muted sm:min-h-4" data-verdict-pending>Reading the verdict…</span>}
          </span>
          {!shut && <VerdictBadge verdict={row.verdict} className="shrink-0" />}
          {/* tabs28: the badge's place, held while the verdict is read, so the row does not grow when it lands. */}
          {pending && !shut && !row.verdict && <span aria-hidden="true" className="invisible shrink-0 rounded-md border px-2 py-0.5 text-base font-extrabold tracking-wide">NO BET</span>}
          {lead ? (
            <Chance
              pick={pick}
              value={chancePct(lead.chance)}
              note={shut ? <span className="text-xs text-muted">last price</span> : moved != null && Math.abs(moved) >= 0.005 ? <BetMove venue={row.venue} change={moved} suffix="today" /> : undefined}
            />
          ) : (
            <span className="shrink-0 text-sm text-muted">No price</span>
          )}
          <span aria-hidden="true" className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}>›</span>
        </button>
      </div>
      {open && (
        <div className="mx-3 mb-3 overflow-hidden rounded-xl border border-border sm:mx-4">
          {row.url && (
            <p className="flex min-h-11 flex-wrap items-center gap-x-1.5 border-b border-border bg-bg px-4 py-1 text-sm">
              <a href={row.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">Open on {VENUE[row.venue] ?? "the exchange"} ↗</a>
              {row.category ? <span className="text-muted">· {row.category}</span> : null}
              {field ? <span className="text-muted">· {row.outcomes} possible outcomes</span> : null}
            </p>
          )}
          <BetDetailPanel venue={row.venue} questionKey={row.key} />
          <button type="button" onClick={() => onToggle(self.current, true)} className="flex min-h-11 w-full items-center justify-center gap-2 border-t border-border bg-bg px-4 text-sm font-medium text-primary hover:bg-surface-2">
            <span aria-hidden="true">↑</span> Close this question
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * Every open bet the collector has stored from Kalshi and Polymarket, gathered
 * into questions. Each question shows what the crowd thinks most likely, which
 * for a field of candidates is the front-runner and for a single yes-or-no
 * bet is whichever side the price favors.
 */
export function BetsPage({ only, onOpenTests, eventsExtra, recordExtra, frame }: { /** uiux9 item 4: the How-to-read row and the Signals strip, drawn by the desk under this page's own header (the answer first). */ frame?: ReactNode; only?: "kalshi" | "polymarket"; /** Takes the reader to the Tests tab, from the strategy view. */ onOpenTests?: () => void; /** bets4: parts the desk adds to a sub-tab, mounted with it (the coverage mood board under Events, Polymarket's history under Record). */ eventsExtra?: ReactNode; recordExtra?: ReactNode }) {
  const fetchQuestions = useServerFn(loadQuestions);
  const fetchRecord = useServerFn(loadBetRecord);
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [venue, setVenue] = useState<string>(only ?? "");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("volume");
  const [floor, setFloor] = useState("");
  const [decided, setDecided] = useState(false);
  /** Which question is opened up, and the questions this visitor is watching (kept in this browser only). */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const [watch, setWatch] = useState<string[]>([]);
  const [watching, setWatching] = useState(false);
  /** Counts up every five minutes while the page is in view (and on coming back to it), so the list and its live prices are re-read. */
  const [tick, setTick] = useState(0);
  const lastTick = useRef(0);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("pulse-desk-bet-watch") ?? "[]") as unknown;
      if (Array.isArray(saved)) setWatch(saved.filter((x) => typeof x === "string").slice(0, 200));
    } catch { /* a private window keeps no list */ }
    // The stored list changes only when the collector refreshes it (every half hour), so it is re-read every five
    // minutes while the page is in view, and at once when the visitor comes back to the page after a minute or more
    // away. It was re-read every minute (database health 2026-12-06).
    let lastAt = Date.now();
    const bump = (minGapMs: number) => {
      if (document.visibilityState !== "visible" || Date.now() - lastAt < minGapMs) return;
      lastAt = Date.now();
      setTick((n) => n + 1);
    };
    const timer = window.setInterval(() => bump(4.5 * 60_000), 5 * 60_000);
    const onBack = () => bump(60_000);
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
  }, []);
  const toggleWatch = (id: string) =>
    setWatch((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(-200);
      try {
        window.localStorage.setItem("pulse-desk-bet-watch", JSON.stringify(next));
      } catch { /* not kept past this visit */ }
      return next;
    });
  const watchKeys = watching ? watch.join("\n") : "";
  const [offset, setOffset] = useState(0);
  const [minSure, setMinSure] = useState(0.7);
  const [result, setResult] = useState<QuestionsResult | null>(null);
  // tabs28: the list no longer waits for its verdicts and moods: when this server did not hold them, they are asked for
  // once the rows are on screen. "reading" until they answer; a failed read leaves the rows without a verdict, as before.
  const fetchMarks = useServerFn(loadQuestionMarks);
  const [marks, setMarks] = useState<{ reading: boolean; by: QuestionMarks }>({ reading: false, by: {} });
  // tabs16: a page of 50 questions draws its first 25 and "Show all 50" (Kalshi and Both exchanges › Questions were
  // 34,000 to 38,000 px tall on a phone).
  const { shown: questionRows, more: moreQuestions } = useShowFirst(result?.rows ?? NO_ROWS, FIRST_ROWS, "questions on this page");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState<BetRecord | null>(null);
  const fetchLive = useServerFn(loadLiveQuotes);
  /** When the prices on screen were last asked of the exchanges themselves, how many answered, and for how many of the questions shown. */
  const [liveAt, setLiveAt] = useState<{ at: string; n: number; refused: boolean; rows: number; of: number; failed: boolean } | null>(null);
  /** The questions on screen whose price the exchange gave just now; the rest show the stored price and say so. */
  const [liveRows, setLiveRows] = useState<Set<string> | null>(null);
  /** How many questions on this page the live price showed to be all but settled, and so set aside. */
  const [setAside, setSetAside] = useState(0);
  // bets4 (live check: 33-35k words and 4-10 s data settle on every bet tab): the exchanges' live prices are asked only
  // once the question list is on screen (its sub-tab, or opened on Everything); until then the stored price stands.
  const questionsLive = useViewLive("questions", true);
  const fetchGaps = useServerFn(loadBetGaps);
  const [gapsOpen, setGapsOpen] = useState(false);
  const [gaps, setGaps] = useState<BetGaps | null | undefined>(undefined);
  useEffect(() => {
    if (!gapsOpen || gaps !== undefined) return;
    fetchGaps().then(setGaps).catch(() => setGaps(null));
  }, [fetchGaps, gapsOpen, gaps]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!only) return;
    fetchRecord({ data: { venue: only } }).then(setRecord).catch(() => setRecord(null));
  }, [fetchRecord, only]);
  // Typing waits a moment before it searches, so each letter is not a request.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(typed);
      setOffset(0);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [typed]);
  // ux1: the site search's bet hits (and a shared ?bq= address) open this list with their words typed in.
  useEffect(() => {
    const take = () => {
      const w = takeBetSearch();
      if (w != null) setTyped(w);
    };
    const fromAddress = betQueryOf(window.location.search);
    if (fromAddress) setTyped(fromAddress);
    take();
    window.addEventListener(BET_SEARCH_EVENT, take);
    return () => window.removeEventListener(BET_SEARCH_EVENT, take);
  }, []);
  // The searched words stay in the address, so the list can be shared or reloaded as it is.
  useEffect(() => {
    const next = withBetQuery(window.location.href, q);
    if (next && next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", next);
  }, [q]);
  // A ranking order already keeps out what is settled, and a search or the starred list shows exactly what was asked for.
  const keepSettled = decided || watching || !!q || sort === "movers" || sort === "sure" || sort === "open" || sort === "payout";
  /** The last live read that answered, kept so the timed re-read of the stored list does not drop it (audit M10). */
  const lastLive = useRef<{ at: string; quotes: Record<string, { price: number | null; bid: number | null; ask: number | null; bidSize?: number | null; askSize?: number | null; at?: string }>; refused: boolean; shut: string[]; why?: Record<string, ShutWhy> } | null>(null);
  /** Questions on screen whose shown outcome the exchange said is not trading just now (moved to the end, labelled). */
  const [shutRows, setShutRows] = useState<Set<string>>(new Set());
  const [liveWhy, setLiveWhy] = useState<Record<string, ShutWhy>>({});
  useEffect(() => {
    let live = true;
    // A timed refresh swaps the figures in place; only a change the visitor made dims the list.
    const visitorChange = lastTick.current === tick;
    if (visitorChange) setBusy(true);
    lastTick.current = tick;
    // The stored price can be a couple of hours old. A question the price shows to be all but settled is set aside,
    // and the page says how many, with a way to show them.
    const settled = (row: QuestionRow) => (row.exclusive || row.outcomes === 1) && (leaderOf(row.top, row.exclusive)?.chance ?? 0) >= SETTLED;
    /** The page with the live quotes laid over the stored prices; the questions whose leader has a live price. */
    const overlay = (page: QuestionsResult, read: typeof lastLive.current) => {
      const fresh = new Set<string>();
      const rows = !read ? page.rows : page.rows.map((row) => {
        const quoted = new Set<string>();
        const top = row.top.map((o) => {
          const quote = read.quotes[`${row.venue}|${o.id}`];
          // A quote with no price (an empty book just now) is not a live price: the row keeps its stored price and
          // stays marked "stored price" (audit H2).
          if (!quote || quote.price == null) return o;
          quoted.add(String(o.id));
          // The day's move comes from the stored list. Once the live price has left the stored one by a point or
          // more, that move is out of date (an in-play game can swing tens of points in minutes), so it is not shown.
          return { ...o, price: quote.price, bid: quote.bid, ask: quote.ask, bidSize: quote.bidSize ?? null, askSize: quote.askSize ?? null, at: quote.at ?? read.at, change: moveBesideLive(o.price, quote.price, o.change) };
        });
        if (row.exclusive && top.length > 1) top.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
        // A question counts as live only when the outcome shown as its leader has a live quote: a batch cut short
        // can quote some outcomes and not others, and a leader picked from mixed prices must not be called live.
        if (top[0] && quoted.has(String(top[0].id))) fresh.add(`${row.venue}|${row.key}`);
        return { ...row, top };
      });
      const unsettled = keepSettled ? rows : rows.filter((row) => !settled(row));
      // A question whose shown outcome the exchange just said is not trading goes to the end (debug2 B3).
      const said = new Set(read?.shut ?? []);
      // kpm2-b: the kept answers mark a row too, unless the live check has just quoted it.
      for (const row of page.rows) for (const o of row.top) if (o.shut && !read?.quotes[`${row.venue}|${o.id}`]) said.add(`${row.venue}|${o.id}`);
      const { rows: kept, shut } = shutLast(unsettled, said);
      return { kept, aside: rows.length - unsettled.length, fresh, shut };
    };
    const show = (page: QuestionsResult, read: typeof lastLive.current, failedCheck = false) => {
      const { kept, aside, fresh, shut } = overlay(page, read);
      setSetAside(aside);
      setShutRows(shut);
      setLiveWhy(read?.why ?? {});
      setResult({ ...page, rows: kept });
      if (failedCheck) {
        setLiveRows(new Set());
        setLiveAt({ at: new Date().toISOString(), n: 0, refused: false, rows: 0, of: kept.length, failed: true });
      } else if (read) {
        setLiveRows(fresh);
        setLiveAt({ at: read.at, n: Object.keys(read.quotes).length, refused: read.refused, rows: kept.filter((row) => fresh.has(`${row.venue}|${row.key}`)).length, of: kept.length, failed: false });
      } else {
        setLiveRows(null);
        setLiveAt(null);
      }
    };
    fetchQuestions({ data: { q, venue, category, sort, offset, floor: watching ? "any" : floor || undefined, minSure, decided: decided || watching, keys: watching ? watch : undefined } })
      .then(async (page) => {
        if (!live) return;
        setFailed(false);
        // On a timed re-read the last live prices stay on screen until the new ones arrive; a change the
        // visitor made starts afresh, since those prices were asked for other questions.
        if (visitorChange) lastLive.current = null;
        show(page, lastLive.current);
        if (page.marksPending && page.rows.length) {
          setMarks((m) => ({ reading: true, by: m.by }));
          fetchMarks({ data: { rows: page.rows.map((row) => ({ venue: row.venue, key: row.key, ids: row.top.map((o) => String(o.id)) })) } })
            .catch(() => null)
            .then((by) => live && setMarks((m) => ({ reading: false, by: by ?? m.by })));
        } else setMarks({ reading: false, by: {} });
        // The stored list decides what is shown; the prices beside it are then asked of the exchanges now.
        const ids = { kalshi: [] as string[], polymarket: [] as string[] };
        for (const row of page.rows) for (const o of row.top) (row.venue === "polymarket" ? ids.polymarket : ids.kalshi).push(o.id);
        if (!ids.kalshi.length && !ids.polymarket.length) return;
        if (!questionsLive) return;
        const now = await fetchLive({ data: ids }).catch(() => null);
        if (!live) return;
        if (!now) {
          // The live check itself failed: every price on screen is the stored one, and the page says so.
          lastLive.current = null;
          show(page, null, true);
          return;
        }
        lastLive.current = { at: now.at, quotes: now.quotes, refused: now.refused, shut: Array.isArray(now.shut) ? now.shut : [] };
        show(page, lastLive.current);
      })
      .catch(() => {
        if (!live) return;
        // Keep whatever list was on screen; say the refresh failed rather than emptying the page.
        setFailed(true);
        setResult((old) => old ?? { rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: null });
      })
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchQuestions, fetchLive, q, venue, category, sort, offset, floor, minSure, decided, tick, watchKeys, attempt, questionsLive]);

  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };
  /**
   * Opening or closing a question keeps the row the visitor pressed where it was on screen, so nothing jumps when a
   * question further up folds away. Closing from the foot of an opened question brings its row back into view.
   */
  const toggleOpen = (id: string, anchor: HTMLElement | null, close = false) => {
    const before = anchor?.getBoundingClientRect().top ?? null;
    setOpenKey((key) => (key === id || close ? null : id));
    // After React has drawn the change (a timer, not an animation frame, which a background tab never runs).
    window.setTimeout(() => {
      if (!anchor || before == null) return;
      if (close) {
        if (anchor.getBoundingClientRect().top < 0) anchor.scrollIntoView({ block: "start" });
        return;
      }
      const after = anchor.getBoundingClientRect().top;
      if (Math.abs(after - before) > 1) window.scrollBy(0, after - before);
    }, 0);
  };
  const openGaps = () => {
    setGaps(undefined);
    setGapsOpen(true);
    openPanel("record");
    window.setTimeout(() => document.getElementById("bet-gaps")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };
  const select = "min-h-11 rounded-lg border border-border bg-bg px-2 text-sm";
  const shown = (result?.counts ?? []).filter((c) => !only || c.venue === only);
  const bets = shown.reduce((sum, c) => sum + c.bets, 0);
  const questions = shown.reduce((sum, c) => sum + c.questions, 0);
  const names = [...new Set((result?.categories ?? []).filter((c) => !venue || c.venue === venue).map((c) => c.category))];
  // How many stored bets carry each subject, on the exchange(s) in view: the list's own count, shown on the chips.
  const subjectBets = new Map<string, number>();
  for (const c of result?.categories ?? []) if ((!venue || c.venue === venue) && Number.isFinite(Number(c.n))) subjectBets.set(c.category, (subjectBets.get(c.category) ?? 0) + Number(c.n));
  const ranking = sort === "sure" || sort === "open" || sort === "payout" || sort === "movers";
  const weather = crowdResults.combine;
  const props = propsResults.combine;
  const exchange = only ? VENUE[only] : "the exchanges";
  const chips = (active: boolean) => `min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm ${active ? "border-primary bg-primary text-primary-ink font-medium" : "border-border text-muted hover:text-fg"}`;
  const filtered = !!(category || q || floor || (decided && !ranking) || watching);
  const clearAll = () => {
    setCategory("");
    setTyped("");
    setQ("");
    setFloor("");
    setDecided(false);
    setWatching(false);
    setOffset(0);
  };
  // What the live line at the top says: live only where the exchange answered, stored (with its time) otherwise.
  const liveLine = !liveAt
    ? result?.rows.length
      ? questionsLive
        ? `Showing stored prices, each with its own age, while ${exchange} ${only ? "is" : "are"} asked for live ones…`
        : // kpm1: live prices are asked for only once Questions is open; the line said they were being asked for on every sub-tab, and never finished.
          `Stored prices, the newest read ${storedClock(result.asOf)}. Live ones are asked for in Questions.` // two lines on a phone at most, the box's height
      : questionsLive
        ? `Asking ${exchange} for live prices…`
        : "Reading the stored prices…"
    : liveAt.failed
      ? "The live check did not answer, so every price below is a stored one; each row says when its own was read."
      : liveAt.rows === 0 && liveAt.of > 0
        ? `${only ? VENUE[only] : "Neither exchange"} ${liveAt.refused ? "refused" : "did not answer"} the live check at ${nyTime(Date.parse(liveAt.at))}, so every price below is a stored one, marked "stored price" with its own age.`
        : liveAt.rows < liveAt.of
          ? `Live prices for ${liveAt.rows} of the ${liveAt.of} questions below, asked at ${nyTime(Date.parse(liveAt.at))}; the rest show a stored price, marked "stored price" with its own age.${liveAt.refused ? " One exchange refused." : ""}`
          : `Live prices, asked at ${nyTime(Date.parse(liveAt.at))}`;
  const allLive = !!liveAt && !liveAt.failed && liveAt.of > 0 && liveAt.rows === liveAt.of;
  return (
    <div className="space-y-4">
      <header className="px-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{only ? VENUE[only] : "Both exchanges"}</p>
        {/* tabs24: on a phone the count's title ("70,752 open questions across Kalshi and Polymarket") and the live line
            each take two lines where "Open questions" and "Asking … for live prices…" took one, and the 52 px moved the
            whole page (bets/all and polymarket/all 0.548 on a phone, live check 50734319098); both hold two lines there. */}
        <h1 className="mt-0.5 min-h-16 text-2xl font-semibold tracking-tight sm:min-h-0">{questions ? `${questions.toLocaleString("en-US")} open questions${only ? ` on ${VENUE[only]}` : " across Kalshi and Polymarket"}` : "Open questions"}</h1>
        <p className="mt-1 flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted sm:min-h-0" suppressHydrationWarning>
          <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${allLive ? "animate-pulse bg-up" : "bg-muted"}`} aria-hidden="true" />
          <span className="min-w-0 flex-1">{liveLine}</span>
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={openGaps} className="min-h-11 rounded-full border border-primary/50 px-4 text-sm font-medium text-primary hover:bg-primary/10">
            Is the market wrong? See the proof ↓
          </button>
          {/* uiux3: named for what it opens; "How to read this page" is the strip above it on every tab, and two controls with
              one name opened different things. */}
          <button type="button" onClick={() => setHowOpen((open) => !open)} aria-expanded={howOpen} aria-controls="bet-how" className="min-h-11 rounded-full border border-border px-4 text-sm text-muted hover:text-fg">
            How these prices are read
          </button>
        </div>
        {howOpen && (
          <div id="bet-how" className="mt-3 space-y-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm">
            <p>
              "Most likely" is the outcome the crowd has priced highest, read straight from the exchange. It is not a forecast made by this site.{" "}
              {weather.mix.verdict !== "too few" ? `On ${weather.judged.toLocaleString("en-US")} settled weather contracts the price beat this site's own forecast, and mixing the forecast in made it worse. ` : ""}
              {props.mix.verdict !== "too few" ? `On ${props.judged} NFL player contracts this site's model added nothing. ` : ""}
              So the price is the best estimate available, and nothing tested here says which prices are wrong.
            </p>
            <p className="text-muted">
              Where only one of several outcomes can win, such as who gets a nomination, the outcomes are shown together with the front-runner first. A bet that stands alone is a yes-or-no question, and the likelier side is named.
              {result?.cover ? ` ${result.cover.kalshiWhole ? "All of Kalshi's quoted markets are here" : "Kalshi's list is too long for one pass, so each refresh reads a stretch and continues where the last stopped"}; Polymarket is its ${result.cover.polymarketEvents.toLocaleString("en-US")} most traded events.${Number.isFinite(Number(result.cover.kalshiPages)) ? ` The last refresh that stored anything read ${Number(result.cover.kalshiPages).toLocaleString("en-US")} ${Number(result.cover.kalshiPages) === 1 ? "page" : "pages"} of Kalshi's list` : " How many pages of Kalshi's list the last refresh read is not on record"}${result.cover.refused ? ", and an exchange refused a request during it, so part of the list may be older than the rest." : ", and neither exchange refused a request during it."}` : ""} Which questions are listed, and their order, come from the stored list{result?.asOf ? `, whose newest price was read at ${result.asOf.slice(11)} UTC` : ""}, which is re-read every half hour; the prices beside them are asked of the exchange when the page opens, every five minutes after while it is in view, and when you come back to it, and a question the exchange did not price just now is marked "stored price" with the time its own price was read. The percentage is the chance the crowd gives for the outcome named above it, and the small figure beside it is the move over the last day in points, from the stored list; it is left off a row whose live price has moved a point or more from the stored one, because it would then be out of date. The site only reads these markets and cannot place a bet.
            </p>
            {bets > 0 && (
              <p className="text-muted">
                Made up of {bets.toLocaleString("en-US")} stored bets (a bet is one outcome that can be bought; a question can hold several){!only && shown.length > 1 ? `: ${shown.map((c) => `${VENUE[c.venue] ?? c.venue} ${c.bets.toLocaleString("en-US")} bets in ${c.questions.toLocaleString("en-US")} questions`).join(", ")}` : ""}.
              </p>
            )}
            <p className="text-muted">The small number on each subject is how many bets are stored under it (a bet is one outcome that can be bought; a question can hold several).</p>
            <p className="text-muted">
              Names and questions are shown exactly as the exchange lists them. Volume is the trading in the 24 hours before the last refresh; Kalshi counts contracts and Polymarket counts dollars, so the two are not comparable. "Since it opened" is the exchange's own total for the question over its whole life, in the same units, as stored at the last refresh; it says how busy a question has been, and is not a tested signal. The cost of a "No" share is one dollar less the best bid for "Yes".
            </p>
          </div>
        )}
      </header>
      {frame}

      {/* The decision page leads (betsvalue 2026-12-08): today's opportunities and one card per event with the market's pick,
         our record at that price and the site's pick only where a test passed (bet-value.tsx). */}
      <ViewBar />
      {/* kpm159: "What to bet on". Draws nothing while its switch is off (/api/jobs?mode=bet-cards-on). */}
      <BetCards venue={only} />
      <BetValuePage venue={only ?? "both"} onOpenTests={onOpenTests} eventsExtra={eventsExtra} />

      {/* Folded research (betsmodel 2026-12-08): outside references against the price, untested until their registered tests pass (bet-mismatch.tsx). */}
      <View k="mismatches" defer><BetMismatch venue={only ?? "both"} /></View>

      {/* Then each exchange's markets one per contract: movers, new, closing, most traded, subjects and filters (bet-board.tsx). */}
      <View k="markets" className="space-y-4" defer>
      <MarketBoard venue={only ?? "both"} />

      <BetPicks only={only} />
      </View>

      <View k="questions" defer>
      <Panel label="Every open question">
        <div className="border-b border-border px-4 pt-3 sm:px-5">
          <h2 className="text-lg font-semibold tracking-tight">Every open question</h2>
          <p className="pb-2 text-sm text-muted">Press a question for costs, sizes, a chart and the rules. It opens in place.</p>
        </div>
        <div className="border-b border-border px-3 py-2 sm:px-4">
          <label className="relative block">
            <span className="sr-only">Search questions and outcome names</span>
            <input type="search" aria-label="Search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Search a question or a name: fed, bitcoin, a team…" className="min-h-11 w-full rounded-lg border border-border bg-bg px-3 text-base sm:text-sm" />
          </label>
        </div>
        <div role="group" aria-label="Order" className="flex gap-1.5 overflow-x-auto border-b border-border px-3 py-2">
          {VIEWS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={!watching && sort === id} onClick={() => { setWatching(false); setSort(id); setOffset(0); }} className={chips(!watching && sort === id)}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={watching} onClick={() => { setWatching(true); setOffset(0); }} className={chips(watching)}>
            ★ Watching{watch.length ? ` (${watch.length})` : ""}
          </button>
        </div>
        <div role="group" aria-label="Subject" className="flex gap-1.5 overflow-x-auto border-b border-border px-3 py-2">
          {["", ...names.slice(0, 14)].map((name) => (
            <button key={name || "all"} type="button" aria-pressed={category === name} onClick={() => reset(setCategory)(name)} className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm ${category === name ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:text-fg"}`}>
              {name || "Every subject"}
              {name && subjectBets.has(name) ? <span className="ml-1 font-mono text-xs" title="Bets stored under this subject (a bet is one outcome that can be bought; a question can hold several)">{subjectBets.get(name)!.toLocaleString("en-US")}</span> : null}
            </button>
          ))}
        </div>
        <div className="border-b border-border px-3 sm:px-4">
          <details className="text-sm text-muted">
            <summary className="flex min-h-11 cursor-pointer items-center">More filters{floor && floor !== "any" ? `: ${FLOORS.find(([id]) => id === floor)?.[1] ?? ""}` : ""}</summary>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <select aria-label="Exchange" hidden={!!only} value={venue} onChange={(event) => { reset(setVenue)(event.target.value); setCategory(""); }} className={select}>
                <option value="">Both exchanges</option>
                {(result?.counts ?? []).map((c) => (
                  <option key={c.venue} value={c.venue}>{VENUE[c.venue] ?? c.venue}</option>
                ))}
              </select>
              <select aria-label="Trading in the last day" value={floor || (ranking ? "solid" : "any")} onChange={(event) => reset(setFloor)(event.target.value)} className={`${select} max-w-full`}>
                {FLOORS.map(([id, label]) => (
                  <option key={id} value={id}>{label}</option>
                ))}
              </select>
              {!ranking && (
                <label className="flex min-h-11 items-center gap-2" title="Questions the crowd puts at 98.5 in 100 or more, such as a game that has finished but not yet been settled">
                  <input type="checkbox" checked={decided} onChange={(event) => { setDecided(event.target.checked); setOffset(0); }} className="h-5 w-5" />
                  Show ones all but settled
                </label>
              )}
            </div>
          </details>
        </div>
        <p className="flex min-h-11 flex-wrap items-center gap-x-2 border-b border-border px-4 py-1 text-sm text-muted" aria-live="polite">
          <span className="min-w-0 flex-1">
            Showing: <span className="text-fg">{watching ? "★ Watching" : VIEW_NAME[sort] ?? sort}</span>
            {category ? <> · <span className="text-fg">{category}</span></> : null}
            {q ? <> · matching <span className="text-fg">"{q}"</span></> : null}
            {result && !result.unavailable ? ` · ${result.total.toLocaleString("en-US")} ${result.total === 1 ? "question" : "questions"}` : ""}
          </span>
          {filtered && (
            <button type="button" onClick={clearAll} className="min-h-11 px-2 text-primary hover:underline">Clear</button>
          )}
        </p>
        {watching && (
          <p className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            {watch.length ? "The questions you starred, kept in this browser only." : "Nothing starred yet. Press the star beside any question to keep it here."}
          </p>
        )}
        {!watching && sort === "movers" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Biggest moves over the last day</p>
            <p className="mt-1">Questions where an outcome's price moved most since this time yesterday, by the exchange's own figures. At least two points, with a two-sided quote and solid trading.</p>
            <p className="mt-1 text-xs text-muted">A move says the crowd changed its mind, usually on news. It does not say the move will continue: nothing tested here found that it does.</p>
          </div>
        )}
        {!watching && sort === "sure" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Ranked by how sure the outcome is</p>
            <p className="mt-1">
              Questions where the crowd is most sure of the answer, most certain first. For a field of candidates that is how far ahead the front-runner is. Only questions that are still open, have a real two-sided quote and traded at least the amount chosen under "More filters" are ranked.
            </p>
            <p className="mt-1 text-xs text-muted">Being sure is not the same as being a good bet.</p>
            <Fold summary="How this list works" hint="sureness, payout and thin trading" className="mt-2" inset>
            <p className="text-xs text-muted">
              Both exchanges pay every winning share whatever the trading, so thin volume does not put a payout at risk. It makes the price unreliable: the price shown may be good for only a few shares. And being sure is not the same as being a good bet: a share at 98¢ pays 2¢ if it wins and loses 98¢ if it does not, so it has to be right more than 49 times in 50 to break even, before fees.
            </p>
            </Fold>
          </div>
        )}
        {!watching && sort === "payout" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">Likely, and paying the most</p>
              <select aria-label="How sure" value={minSure} onChange={(event) => { setMinSure(Number(event.target.value)); setOffset(0); }} className={select}>
                {SURES.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <p className="mt-1">
              Outcomes the crowd puts at {Math.round(minSure * 100)} in 100 or better, ordered by what a share returns if it wins, after paying the asking price. Only questions that are still open, have a two-sided quote and traded at least the amount chosen under "More filters".
            </p>
            <p className="mt-1 text-xs text-muted">Not a list of good bets: so far the scored prices have been about right.</p>
            <Fold summary="How this list works" hint="read this before using it" className="mt-2" inset>
            <p className="text-xs text-muted">
              Read this before using it. Sureness and payout pull against each other: the price is the crowd's chance, so an outcome at 70 in 100 costs about 70¢ and returns about 43% if right, and one at 90 in 100 costs about 90¢ and returns about 11%. At a fair price the wins and losses cancel, and the gap between buying and selling plus the exchange's fee tips it slightly against you. So this list is not a list of good bets. It is the largest payout available at the level of sureness you choose. It would only make money if these outcomes win more often than their price says, and the grade on this tab is where that shows: so far the scored prices have been about right.
            </p>
            </Fold>
          </div>
        )}
        {!watching && sort === "open" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Closest to even</p>
            <p className="mt-1">Questions whose likeliest outcome is priced lowest: where the crowd is least sure. Only questions that are still open, have a two-sided quote and traded at least the amount chosen under "More filters".</p>
          </div>
        )}
        {failed && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-border pr-4">
            <Status kind="error">{result?.rows.length ? "The list could not be refreshed just now; the questions below are from the last time it loaded." : "The list could not be read just now."}</Status>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary hover:bg-surface-2">Try again</button>
          </div>
        )}
        {!result && !failed && <Status kind="loading">Loading the stored list of questions…</Status>}
        {result?.unavailable && <Status kind="error">No database is attached, so bets cannot be stored.</Status>}
        {result && !result.unavailable && !failed && !bets && (
          <Status kind="empty">
            {only
              ? `Nothing from ${VENUE[only]} is stored here yet. This list fills only from what ${VENUE[only]} answers this site's server, every half hour; while it stays empty, ${VENUE[only]} is not answering from here. That says nothing about whether questions exist on ${VENUE[only]}.`
              : "Nothing is stored yet. This list fills only from what the exchanges answer this site's server, every half hour; while it stays empty, neither is answering from here."}
          </Status>
        )}
        {result && bets > 0 && !result.rows.length && !busy && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 pr-4">
            <Status kind="empty">
              {watching && !watch.length ? "No question is starred yet." : setAside > 0 ? `The ${setAside === 1 ? "only question" : `${setAside} questions`} here ${setAside === 1 ? "is" : "are"} all but settled at the live price.` : q ? `No open question or outcome name matches "${q}"${category ? ` in ${category}` : ""}.` : "No question matches these filters."}
            </Status>
            {filtered && !setAside && <button type="button" onClick={clearAll} className="ml-4 min-h-11 rounded-md border border-border px-3 text-sm text-primary hover:bg-surface-2">Clear the filters</button>}
          </div>
        )}
        <ul className={`divide-y divide-border transition-opacity ${busy ? "opacity-60" : ""}`} aria-busy={busy}>
          {questionRows.map((row, index) => (
            <Question
              key={`${row.venue}-${row.key}`}
              row={row.verdict || !marks.by[`${row.venue}|${row.key}`] ? row : { ...row, ...marks.by[`${row.venue}|${row.key}`] }}
              pending={marks.reading && !marks.by[`${row.venue}|${row.key}`]}
              rank={ranking && !watching ? offset + index + 1 : null}
              open={openKey === `${row.venue}|${row.key}`}
              onToggle={(anchor, close) => toggleOpen(`${row.venue}|${row.key}`, anchor, close)}
              watched={watch.includes(`${row.venue}|${row.key}`)}
              onWatch={() => toggleWatch(`${row.venue}|${row.key}`)}
              showVenue={!only}
              stored={!!liveRows && !liveRows.has(`${row.venue}|${row.key}`)}
              shut={shutRows.has(`${row.venue}|${row.key}`)}
              shutWhy={((id) => liveWhy[`${row.venue}|${id}`] ?? row.top.find((o) => o.id === id)?.shut)(leaderOf(row.top, row.exclusive)?.id)}
              live={!!liveRows && liveRows.has(`${row.venue}|${row.key}`)}
            />
          ))}
        </ul>
        {moreQuestions && <div className="border-t border-border px-4">{moreQuestions}</div>}
        {!q && !watching && (() => {
          const n = (only ? [only] : ["kalshi", "polymarket"]).reduce((sum, v) => sum + (result?.leftOut?.[v as "kalshi" | "polymarket"] ?? 0), 0);
          return n > 0 ? <p className="border-t border-border px-4 py-2 text-sm text-muted" data-left-out="">{n.toLocaleString("en-US")} {n === 1 ? "market is" : "markets are"} left out because {n === 1 ? "its exchange says it is" : "their exchange says they are"} not trading now. A search still finds {n === 1 ? "it" : "them"}.</p> : null;
        })()}
        {setAside > 0 && !keepSettled && (
          <p className="flex min-h-11 flex-wrap items-center gap-x-2 border-t border-border px-4 py-1 text-sm text-muted">
            <span className="min-w-0 flex-1">{setAside} {setAside === 1 ? "question" : "questions"} on this page {setAside === 1 ? "is" : "are"} set aside: the live price puts {setAside === 1 ? "it" : "them"} at {SETTLED * 100} in 100 or more, such as a game that has finished but not yet been settled.</span>
            <button type="button" onClick={() => { setDecided(true); setOffset(0); }} className="min-h-11 px-2 text-primary hover:underline">Show {setAside === 1 ? "it" : "them"}</button>
          </p>
        )}
        {result && result.total > 50 && (
          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-1 text-sm text-muted">
            <span>
              {(offset + 1).toLocaleString("en-US")} to {Math.min(offset + 50, result.total).toLocaleString("en-US")} of {result.total.toLocaleString("en-US")}
            </span>
            <span className="flex gap-3">
              <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="min-h-11 px-2 text-primary disabled:text-muted">← Earlier</button>
              <button type="button" disabled={offset + 50 >= result.total || offset >= 4950} onClick={() => setOffset(offset + 50)} className="min-h-11 px-2 text-primary disabled:text-muted">More →</button>
            </span>
          </div>
        )}
      </Panel>
      </View>

      <View k="record" className="space-y-4" defer>
      {/* bets9 item 3: every kind of BUY this board writes, from its own graded record (the learn5 report card's Bets rows). */}
      <RatingReportCard group="Bets" venue={only} />
      <BetsStrategy venue={only} onOpenTests={onOpenTests} />

      <Panel id="bet-extras" label="Is the market wrong?">
        <PanelHeader eyebrow="The proof, the record and the tests" title="Is the market wrong?">
          Two kinds of "wrong" are kept apart here. <span className="text-fg">Provably wrong</span>: prices that contradict each other, so a set of trades pays a fixed amount whatever happens, worked out after fees. <span className="text-fg">Disagreement</span>: another market or a model says something different. That is not proof: none has yet beaten the price in a test here. Below them, how often the market has been wrong in the past, and every test of whether anything predicts better than the price.
        </PanelHeader>
        <div className="px-3 pb-4 sm:px-5">
          <BetGapsPanel only={only} gaps={gaps} open={gapsOpen} onToggle={() => { if (!gapsOpen) setGaps(undefined); setGapsOpen((open) => !open); }} onReload={() => setGaps(undefined)} />
          <Fold inset className="mt-3" summary="How often the market has been wrong" hint={only === "kalshi" ? "where Kalshi's record has been off, and whether that could be beaten" : "the favourite lost about as often as its price said; where the record is off"}>
            <WrongRecord only={only} />
          </Fold>
          <OutsideLedger only={only} />
          {only && (
            <Fold inset className="mt-3" summary={`This site's own grade of ${VENUE[only]}'s prices`} hint={record ? (record.settled ? `${record.settled.toLocaleString("en-US")} settled bets since ${record.since}` : "nothing settled yet") : "loading"}>
              {!record ? (
                <p className="text-muted">Loading the record…</p>
              ) : record.settled === 0 ? (
                <p>
                  {record.bets ? `${record.bets.toLocaleString("en-US")} bets have had their price written down since ${record.since}; none has settled yet.` : "No price has been written down yet. The first are written with the next refresh."}{Number.isFinite(Number(record.logged)) && Number(record.logged) > 0 ? ` In all, ${Number(record.logged).toLocaleString("en-US")} daily prices are on record (one per bet per day).` : ""} Each day the price of the most traded bets that close within six weeks is recorded, and when a bet settles it is graded here: how often the likelier side won, and what a share of it made or lost.
                </p>
              ) : (
                <>
                  <div className="-mx-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase tracking-wider text-muted">
                        <tr>
                          <th className="px-4 py-2 font-medium">Crowd's chance for the likelier side</th>
                          <th className="px-2 py-2 font-medium text-right">Settled bets</th>
                          <th className="px-2 py-2 font-medium text-right">Price said</th>
                          <th className="px-2 py-2 font-medium text-right">It won</th>
                          <th className="px-4 py-2 font-medium text-right">Result per share, before fees</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono text-xs">
                        {record.bands.map((band) => (
                          <tr key={band.from} className="border-t border-border">
                            <td className="px-4 py-1.5">{Math.round(band.from * 100)} to {Math.min(100, Math.round(band.to * 100))} in 100</td>
                            <td className="px-2 py-1.5 text-right">{band.n.toLocaleString("en-US")}</td>
                            <td className="px-2 py-1.5 text-right">{band.n ? `${(band.said * 100).toFixed(1)}%` : "—"}</td>
                            <td className="px-2 py-1.5 text-right">{band.n ? `${(band.right * 100).toFixed(1)}%` : "—"}</td>
                            <td className={`px-4 py-1.5 ${band.n < 30 ? "text-muted" : band.t >= 2 ? "text-up" : band.t <= -2 ? "text-down" : ""} text-right`}>
                              {band.n ? `${band.result >= 0 ? "+" : "−"}${Math.abs(band.result * 100).toFixed(1)}¢` : "—"}
                              {band.n >= 30 ? <span className="text-muted"> ({band.t.toFixed(1)} se{band.questions != null && band.questions < band.n ? `, ${band.questions.toLocaleString("en-US")} questions` : ""})</span> : band.n ? <span className="font-sans text-muted"> too few to read</span> : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    {record.settled.toLocaleString("en-US")} settled bets since {record.since}, each counted once at the last price written down at least a day before it closed; {record.waiting.toLocaleString("en-US")} more are waiting to settle{record.asOf ? <> (counted <ReadAt at={record.asOf} every="30 min" />)</> : null}.{Number.isFinite(Number(record.logged)) && Number.isFinite(Number(record.bets)) ? ` The record holds ${Number(record.logged).toLocaleString("en-US")} daily prices written down for ${Number(record.bets).toLocaleString("en-US")} bets (one price per bet per day).` : ""} "Result per share" is what buying the likelier side at that price made or lost on average. Near zero means the price was fair. The standard errors ("se") count the outcomes of one question as one draw, since one wins and the rest lose together; bets on different questions settling the same day can still move together, so read 2 se as a lean, not proof.
                  </p>
                </>
              )}
            </Fold>
          )}
          <BetForecastTests record={only ? record : null} />
          {only && (
            <Fold inset className="mt-3" summary={`Tested on history: has backing the favourite paid on ${VENUE[only]}?`} hint={betsBacktest[only].bands.some((band) => band.verdict === "paid") ? "In one band, yes." : "No, in no band."}>
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Crowd's chance for the favourite</th>
                      <th className="px-2 py-2 font-medium text-right">Settled bets</th>
                      <th className="px-2 py-2 font-medium text-right">Price said</th>
                      <th className="px-2 py-2 font-medium text-right">It won</th>
                      <th className="px-2 py-2 font-medium text-right">Per share, first half</th>
                      <th className="px-2 py-2 font-medium text-right">Second half</th>
                      <th className="px-4 py-2 font-medium">Verdict</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {betsBacktest[only].bands.map((band) => (
                      <tr key={band.from} className="border-t border-border">
                        <td className="px-4 py-1.5">{Math.round(band.from * 100)} to {Math.min(100, Math.round(band.to * 100))} in 100</td>
                        <td className="px-2 py-1.5 text-right">{band.all.n}</td>
                        <td className="px-2 py-1.5 text-right">{(band.all.said * 100).toFixed(1)}%</td>
                        <td className="px-2 py-1.5 text-right">{(band.all.right * 100).toFixed(1)}%</td>
                        <td className="px-2 py-1.5 text-right">{band.first.result >= 0 ? "+" : "−"}{Math.abs(band.first.result * 100).toFixed(1)}¢ <span className="text-muted">({band.first.t.toFixed(1)} se)</span></td>
                        <td className="px-2 py-1.5 text-right">{band.second.result >= 0 ? "+" : "−"}{Math.abs(band.second.result * 100).toFixed(1)}¢ <span className="text-muted">({band.second.t.toFixed(1)} se)</span></td>
                        <td className={`px-4 py-1.5 font-sans ${band.verdict === "paid" ? "text-up" : band.verdict === "cost" ? "text-down" : "text-muted"}`}>{band.verdict === "paid" ? "Paid" : band.verdict === "cost" ? "Lost money" : band.verdict === "fair" ? "Did not pay" : "Too few to read"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">
                {betsBacktest[only].markets} settled {VENUE[only]} bets, each priced a day before it closed, the favourite bought at {only === "kalshi" ? "the asking price" : "the price plus half a cent"} and held to the end. Every band together: {betsBacktest[only].overall.result >= 0 ? "+" : "−"}{Math.abs(betsBacktest[only].overall.result * 100).toFixed(1)}¢ a share ({betsBacktest[only].overall.t.toFixed(1)} standard errors), before fees. The test and its pass rule were written down on {betsBacktest.registered} before any settled price was read: a band counts as paying only if it is two standard errors above zero in both halves with at least {betsBacktest.minPerHalf} bets in each. None did. {only === "kalshi" ? `${betsBacktest.kalshi.noQuote} of ${betsBacktest.kalshi.seen} bets had no two-sided quote a day ahead and are left out. ` : ""}These bets all settled within a few days of each other, and bets on the same day move together, so the true uncertainty is wider than shown. Read plainly: ranking by sureness finds the favourites, and favourites bought at the offered price have not paid.
              </p>
            </Fold>
          )}
          <Fold inset className="mt-3" summary="Do news and trends show which prices are wrong?" hint="Tested on the price's own trend: no. News tone and attention could not be tested.">
            <div className="space-y-2">
              <p>
                If the crowd were slow to take in news, a price that has been moving would keep moving, and siding with the move would pay. On {betTrend.polymarket.trend.moved} settled Polymarket bets whose price moved two points or more between four days and one day before they closed, siding with the move made {(betTrend.polymarket.trend.first.mean * 100).toFixed(1)}¢ a share in the first half and {(betTrend.polymarket.trend.second.mean * 100).toFixed(1)}¢ in the second ({betTrend.polymarket.trend.first.t.toFixed(1)} and {betTrend.polymarket.trend.second.t.toFixed(1)} standard errors, where two were needed in both), before the trading gap. That is no different from nothing: by a day before the close, the move is already in the price.
              </p>
              <p className="text-muted">
                On Kalshi only {betTrend.kalshi.trend.moved} bets in {betTrend.kalshi.trend.whole.questions} questions could be scored, because {betTrend.kalshi.noPrice} of {betTrend.kalshi.picked} had no two-sided quote on both days. That is too few to read, and at that size the measure itself is not reliable, so no Kalshi result is claimed either way.
              </p>
              <p className="text-muted">
                Not tested: whether news is good or bad for an outcome, and how much attention it is getting. The free archive of dated news tone refused requests, and so did Wikipedia's page-view counts{betTrend.attention.refused ? "" : " at first"}; neither was asked again or worked around. So nothing is claimed about sentiment. What the trend result does say is that the one free signal of "news arriving", the price moving, did not point to a wrong price. The test and its pass rule were written down on {betTrend.registered} before any of the data was read, and a version of the measure with the directions shuffled found an effect {(betTrend.polymarket.trend.placeboShare * 100).toFixed(0)} times in 100 on Polymarket, as a sound measure should.
              </p>
            </div>
          </Fold>
          {(!only || only === "kalshi") && (
            <Fold inset className="mt-3" summary={`How prices like these have turned out, on ${crowdResults.contracts.toLocaleString("en-US")} settled Kalshi weather contracts`}>
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Priced at</th>
                      <th className="px-2 py-2 font-medium text-right">Average price</th>
                      <th className="px-2 py-2 font-medium text-right">Settled yes</th>
                      <th className="px-4 py-2 font-medium text-right">Contracts</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {crowdResults.bands.map((band) =>
                      band.n ? (
                        <tr key={band.band} className="border-t border-border">
                          <td className="px-4 py-1.5">{Math.round(PRICE_BANDS[band.band][0] * 100)} to {Math.min(100, Math.round(PRICE_BANDS[band.band][1] * 100))}¢</td>
                          <td className="px-2 py-1.5 text-right">{((band.price ?? 0) * 100).toFixed(1)}¢</td>
                          <td className="px-2 py-1.5 text-right">{((100 * band.yes) / band.n).toFixed(1)}%{band.n < 30 ? " (too few to read)" : ""}</td>
                          <td className="px-4 py-1.5 text-muted text-right">{band.n}</td>
                        </tr>
                      ) : null,
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">{crowdResults.from} to {crowdResults.to}, priced the evening before. Where there are enough contracts to read, the share that settled yes sits close to the price, long shots included. This covers weather only.</p>
            </Fold>
          )}
        </div>
      </Panel>
      {only ? <BetsStatus venue={only} /> : (<><BetsStatus venue="kalshi" /><BetsStatus venue="polymarket" /></>)}
      {recordExtra}
      </View>
    </div>
  );
}
