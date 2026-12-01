import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { leaderOf } from "@/lib/bets";
import { loadBetGaps, loadBetRecord, loadLiveQuotes, loadQuestions, type QuestionsResult } from "@/lib/bets.functions";
import { BetDetailPanel, Move } from "@/components/bet-detail";
import { betsBacktest } from "@/lib/bets-backtest";
import { betTrend } from "@/lib/bet-trend-results";
import { BetForecastTests } from "@/components/bet-forecast-tests";
import type { BetGaps, BetRecord, QuestionRow } from "@/lib/bets.server";
import { crowdResults } from "@/lib/crowd-results";
import { propsResults } from "@/lib/props-results";
import { PRICE_BANDS } from "@/lib/events";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const FLOORS: Array<[string, string]> = [["any", "Any trading"], ["some", "Some: 100 contracts or $1K"], ["solid", "Solid: 500 contracts or $5K"], ["heavy", "Heavy: 5K contracts or $50K"]];
const SURES: Array<[number, string]> = [[0.6, "At least 60 in 100"], [0.7, "At least 70 in 100"], [0.8, "At least 80 in 100"], [0.9, "At least 90 in 100"]];
const VIEWS: Array<[string, string]> = [["volume", "Most traded"], ["movers", "Biggest moves"], ["closing", "Closing soon"]];
const MORE_VIEWS: Array<[string, string]> = [["sure", "Most sure"], ["payout", "Likely, paying most"], ["open", "Closest to even"]];

const cents = (x: number | null) => (x == null ? "—" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`);
const chanceText = (x: number) => `${(x * 100).toFixed(x > 0.99 || x < 0.01 ? 1 : 0)} in 100`;
const amount = (venue: string, x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)}K` : x.toFixed(0)) + (venue === "polymarket" ? " $" : " contracts");
function closesText(iso: string | null): string {
  if (!iso) return "No close date";
  const days = (Date.parse(iso) - Date.now()) / 86400000;
  if (days < 0) return "Closing";
  if (days < 1) return `Closes in ${Math.max(1, Math.round(days * 24))} hours`;
  if (days < 60) return `Closes in ${Math.round(days)} days`;
  return `Closes ${iso.slice(0, 10)}`;
}

/**
 * One question on one line: what is asked, the outcome the crowd prices highest, its chance and how far it moved today.
 * Pressing it opens the full panel, which is where costs, sizes, the chart and the rules are.
 */
function Question({ row, rank, open, onToggle, watched, onWatch }: { row: QuestionRow; rank: number | null; open: boolean; onToggle: () => void; watched: boolean; onWatch: () => void }) {
  const lead = leaderOf(row.top, row.exclusive);
  const field = row.exclusive && row.top.length > 1;
  // The leader's move over the day. When the likelier side is "no", a fall in the price of "yes" is a rise for it.
  const first = row.top.find((o) => o.price != null);
  const moved = first?.change == null ? null : lead?.against ? -first.change : first.change;
  const next = field ? row.top.slice(1, 3).filter((o) => o.price != null) : [];
  return (
    <li className={open ? "bg-surface-2/40" : ""}>
      <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
        <button type="button" onClick={onWatch} aria-pressed={watched} title={watched ? "Stop watching this question" : "Watch this question"} className={`shrink-0 text-base leading-none ${watched ? "text-primary" : "text-muted hover:text-fg"}`}>
          {watched ? "★" : "☆"}
        </button>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left hover:text-primary">
          <span className="min-w-0">
            <span className="block text-sm font-medium">{rank != null && <span className="mr-2 font-mono text-muted">#{rank}</span>}{row.title}</span>
            <span className="mt-0.5 block truncate text-[11px] font-normal text-muted">
              {VENUE[row.venue] ?? row.venue} · {closesText(row.closesAt)} · {amount(row.venue, row.volumeDay)} traded today
              {next.length ? ` · then ${next.map((o) => `${o.outcome} ${Math.round((o.price ?? 0) * 100)}%`).join(", ")}` : ""}
            </span>
          </span>
          <span className="shrink-0 text-right">
            {lead ? (
              <>
                <span className="block max-w-[9rem] truncate text-xs text-muted sm:max-w-[14rem]">{lead.named ? lead.label : lead.against ? "No" : "Yes"}</span>
                <span className="block font-mono text-lg leading-tight text-fg">
                  {Math.round(lead.chance * 100)}%
                  {moved != null && Math.abs(moved) >= 0.005 && (
                    <span className="ml-1.5 text-xs" title="Move over the last day, in points of chance"><Move change={moved} /></span>
                  )}
                </span>
              </>
            ) : (
              <span className="text-xs text-muted">No price</span>
            )}
          </span>
        </button>
      </div>
      {open && (
        <div className="mx-3 mb-3 overflow-hidden rounded-lg border border-border sm:mx-4">
          {row.url && (
            <p className="border-b border-border bg-bg px-4 py-2 text-xs">
              <a href={row.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">Open on {VENUE[row.venue] ?? "the exchange"} ↗</a>
              {row.category ? <span className="text-muted"> · {row.category}</span> : null}
              {field ? <span className="text-muted"> · {row.outcomes} possible outcomes</span> : null}
            </p>
          )}
          <BetDetailPanel venue={row.venue} questionKey={row.key} />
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
export function BetsPage({ only }: { only?: "kalshi" | "polymarket" }) {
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
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [watch, setWatch] = useState<string[]>([]);
  const [watching, setWatching] = useState(false);
  /** Counts up once a minute while the page is in view, so the list and its live prices are re-read. */
  const [tick, setTick] = useState(0);
  const lastTick = useRef(0);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("pulse-desk-bet-watch") ?? "[]") as unknown;
      if (Array.isArray(saved)) setWatch(saved.filter((x) => typeof x === "string").slice(0, 200));
    } catch { /* a private window keeps no list */ }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, 60000);
    return () => window.clearInterval(timer);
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
  const [panel, setPanel] = useState(false);
  const [minSure, setMinSure] = useState(0.7);
  const [result, setResult] = useState<QuestionsResult | null>(null);
  const [record, setRecord] = useState<BetRecord | null>(null);
  const fetchLive = useServerFn(loadLiveQuotes);
  /** When the prices on screen were last asked of the exchanges themselves, and how many answered. */
  const [liveAt, setLiveAt] = useState<{ at: string; n: number; refused: boolean } | null>(null);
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
  useEffect(() => {
    let live = true;
    // A minute's refresh swaps the figures in place; only a change the visitor made dims the list.
    if (lastTick.current === tick) setBusy(true);
    lastTick.current = tick;
    fetchQuestions({ data: { q, venue, category, sort, offset, floor: watching ? "any" : floor || undefined, minSure, decided: decided || watching, keys: watching ? watch : undefined } })
      .then(async (page) => {
        if (!live) return;
        setResult(page);
        setLiveAt(null);
        // The stored list decides what is shown; the prices beside it are then asked of the exchanges now.
        const ids = { kalshi: [] as string[], polymarket: [] as string[] };
        for (const row of page.rows) for (const o of row.top) (row.venue === "polymarket" ? ids.polymarket : ids.kalshi).push(o.id);
        if (!ids.kalshi.length && !ids.polymarket.length) return;
        const now = await fetchLive({ data: ids }).catch(() => null);
        if (!live || !now) return;
        setResult({
          ...page,
          rows: page.rows.map((row) => {
            const top = row.top.map((o) => {
              const quote = now.quotes[`${row.venue}|${o.id}`];
              return quote ? { ...o, price: quote.price ?? o.price, bid: quote.bid, ask: quote.ask } : o;
            });
            if (row.exclusive && top.length > 1) top.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
            return { ...row, top };
          })
            // The stored price can be a couple of hours old. A question the live price shows to be all but settled is set aside too.
            .filter((row) => decided || watching || sort === "movers" || sort === "sure" || sort === "open" || sort === "payout" || !((row.exclusive || row.outcomes === 1) && (leaderOf(row.top, row.exclusive)?.chance ?? 0) >= 0.985)),
        });
        setLiveAt({ at: now.at, n: Object.keys(now.quotes).length, refused: now.refused });
      })
      .catch(() => live && setResult({ rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: "The list did not load." }))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchQuestions, fetchLive, q, venue, category, sort, offset, floor, minSure, decided, tick, watchKeys]);

  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };
  const select = "rounded-md border border-border bg-bg px-2 py-1.5 text-sm";
  const shown = (result?.counts ?? []).filter((c) => !only || c.venue === only);
  const bets = shown.reduce((sum, c) => sum + c.bets, 0);
  const questions = shown.reduce((sum, c) => sum + c.questions, 0);
  const names = [...new Set((result?.categories ?? []).filter((c) => !venue || c.venue === venue).map((c) => c.category))];
  const ranking = sort === "sure" || sort === "open" || sort === "payout" || sort === "movers";
  const weather = crowdResults.combine;
  const props = propsResults.combine;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">{only ? VENUE[only] : "Both exchanges"}</p>
        <h1 className="mt-1 text-2xl font-semibold">{questions ? `${questions.toLocaleString()} open questions${only ? ` on ${VENUE[only]}` : " across Kalshi and Polymarket"}` : "Open questions"}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted" suppressHydrationWarning>
          <span className={`inline-block h-2 w-2 rounded-full ${liveAt && !liveAt.refused ? "animate-pulse bg-up" : "bg-muted"}`} aria-hidden="true" />
          {liveAt ? `Live prices, asked at ${new Date(liveAt.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "Asking the exchange for live prices…"}
          {liveAt?.refused ? " (one exchange refused, so some are stored)" : ""}
          <span>· Press a question for costs, sizes, a chart and the rules.</span>
        </p>
        <button
          type="button"
          onClick={() => {
            setExtrasOpen(true);
            setGaps(undefined);
            setGapsOpen(true);
            window.setTimeout(() => document.getElementById("bet-gaps")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
          }}
          className="mt-2 text-sm text-primary hover:underline"
        >
          See the prices that are provably wrong ↓
        </button>
        <details className="mt-3 rounded-xl border border-border bg-bg">
          <summary className="cursor-pointer px-4 py-2 text-sm text-muted">How to read this page</summary>
          <div className="space-y-2 border-t border-border px-4 py-3 text-sm">
            <p>
              "Most likely" is the outcome the crowd has priced highest, read straight from the exchange. It is not a forecast made by this site.{" "}
              {weather.mix.verdict !== "too few" ? `On ${weather.judged.toLocaleString()} settled weather contracts the price beat this site's own forecast, and mixing the forecast in made it worse. ` : ""}
              {props.mix.verdict !== "too few" ? `On ${props.judged} NFL player contracts this site's model added nothing. ` : ""}
              So the price is the best estimate available, and nothing tested here says which prices are wrong.
            </p>
            <p className="text-muted">
              Where one of several outcomes must win, such as who gets a nomination, the outcomes are shown together with the front-runner first. A bet that stands alone is a yes-or-no question, and the likelier side is named.
              {result?.cover ? ` ${result.cover.kalshiWhole ? "All of Kalshi's quoted markets are here" : "Kalshi's list is too long for one pass, so each refresh reads a stretch and continues where the last stopped"}; Polymarket is its ${result.cover.polymarketEvents.toLocaleString()} most traded events.` : ""} Which questions are listed, and their order, come from the stored list{result?.asOf ? `, last re-read at ${result.asOf.slice(11)} UTC` : ""}, which is re-read every half hour; the prices beside them are asked of the exchange when the page opens and each minute after. The percentage is the chance the crowd gives for the outcome named above it, and the small figure beside it is the move over the last day in points. The site only reads these markets and cannot place a bet.
            </p>
          </div>
        </details>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div role="tablist" aria-label="Order" className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2">
          {VIEWS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={!watching && sort === id} onClick={() => { setWatching(false); setSort(id); setOffset(0); }} className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${!watching && sort === id ? "bg-primary text-primary-ink" : "text-muted hover:bg-surface-2 hover:text-fg"}`}>
              {label}
            </button>
          ))}
          <button type="button" role="tab" aria-selected={watching} onClick={() => { setWatching(true); setOffset(0); }} className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${watching ? "bg-primary text-primary-ink" : "text-muted hover:bg-surface-2 hover:text-fg"}`}>
            ★ Watching{watch.length ? ` (${watch.length})` : ""}
          </button>
          <select aria-label="More orders" value={!watching && MORE_VIEWS.some(([id]) => id === sort) ? sort : ""} onChange={(event) => { if (event.target.value) { setWatching(false); setSort(event.target.value); setOffset(0); } }} className={`ml-auto shrink-0 rounded-lg border px-2 py-1.5 text-sm ${!watching && MORE_VIEWS.some(([id]) => id === sort) ? "border-primary bg-bg text-primary" : "border-border bg-bg text-muted"}`}>
            <option value="">More…</option>
            {MORE_VIEWS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-1.5 overflow-x-auto border-b border-border px-3 py-2">
          {["", ...names.slice(0, 14)].map((name) => (
            <button key={name || "all"} type="button" aria-pressed={category === name} onClick={() => reset(setCategory)(name)} className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs ${category === name ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`}>
              {name || "Every subject"}
            </button>
          ))}
        </div>
        <div className="border-b border-border px-3 py-2 sm:px-4">
          <input aria-label="Search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Search: fed, election, bitcoin, a team, a name…" className="w-full rounded-md border border-border bg-bg px-3 py-1.5 text-sm" />
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer">More filters</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select aria-label="Exchange" hidden={!!only} value={venue} onChange={(event) => { reset(setVenue)(event.target.value); setCategory(""); }} className={select}>
                <option value="">Both exchanges</option>
                {(result?.counts ?? []).map((c) => (
                  <option key={c.venue} value={c.venue}>{VENUE[c.venue] ?? c.venue}</option>
                ))}
              </select>
              <select aria-label="Trading in the last day" value={floor || (ranking ? "solid" : "any")} onChange={(event) => reset(setFloor)(event.target.value)} className={select}>
                {FLOORS.map(([id, label]) => (
                  <option key={id} value={id}>{label}</option>
                ))}
              </select>
              {!ranking && (
                <label className="flex items-center gap-1.5" title="Questions the crowd puts at 98.5 in 100 or more, such as a game that has finished but not yet been settled">
                  <input type="checkbox" checked={decided} onChange={(event) => { setDecided(event.target.checked); setOffset(0); }} />
                  Show ones all but settled
                </label>
              )}
            </div>
          </details>
        </div>
        {watching && (
          <p className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            {watch.length ? "The questions you starred, kept in this browser only." : "Nothing starred yet. Press the star beside any question to keep it here."}
          </p>
        )}
        {!watching && sort === "movers" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Biggest moves over the last day</p>
            <p className="mt-1">Questions where an outcome's price moved most since this time yesterday, by the exchange's own figures. At least two points, with a two-sided quote and solid trading.</p>
            <p className="mt-1 text-xs text-muted">A move says the crowd changed its mind, usually on news. It does not say the move will continue: nothing tested here found that it does.</p>
          </div>
        )}
        {sort === "sure" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Ranked by how sure the outcome is</p>
            <p className="mt-1">
              Questions where the crowd is most sure of the answer, most certain first. For a field of candidates that is how far ahead the front-runner is. Only questions that are still open, have a real two-sided quote and traded at least the amount chosen above are ranked.
            </p>
            <p className="mt-1 text-xs text-muted">
              Both exchanges pay every winning share whatever the trading, so thin volume does not put a payout at risk. It makes the price unreliable: the price shown may be good for only a few shares. And being sure is not the same as being a good bet: a share at 98¢ pays 2¢ if it wins and loses 98¢ if it does not, so it has to be right more than 49 times in 50 to break even, before fees.
            </p>
          </div>
        )}
        {sort === "payout" && (
          <div className="border-b border-border bg-primary/10 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Likely, and paying the most</p>
              <select aria-label="How sure" value={minSure} onChange={(event) => { setMinSure(Number(event.target.value)); setOffset(0); }} className={select}>
                {SURES.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <p className="mt-1">
              Outcomes the crowd puts at {Math.round(minSure * 100)} in 100 or better, ordered by what a share returns if it wins, after paying the asking price. Only questions that are still open, have a two-sided quote and traded at least the amount chosen above.
            </p>
            <p className="mt-1 text-xs text-muted">
              Read this before using it. Sureness and payout pull against each other: the price is the crowd's chance, so an outcome at 70 in 100 costs about 70¢ and returns about 43% if right, and one at 90 in 100 costs about 90¢ and returns about 11%. At a fair price the wins and losses cancel, and the gap between buying and selling plus the exchange's fee tips it slightly against you. So this list is not a list of good bets. It is the largest payout available at the level of sureness you choose. It would only make money if these outcomes win more often than their price says, and the grade on this tab is where that shows: so far the scored prices have been about right.
            </p>
          </div>
        )}
        {!result && <p className="px-4 py-6 text-sm text-muted">Loading…</p>}
        {result?.unavailable && <p className="px-4 py-6 text-sm text-down">No database is attached, so bets cannot be stored.</p>}
        {result && !result.unavailable && !bets && <p className="px-4 py-6 text-sm text-muted">Nothing stored yet. The first list arrives with the next refresh.</p>}
        {result && bets > 0 && !result.rows.length && <p className="px-4 py-6 text-sm text-muted">No question matches that search.</p>}
        <ul className={`divide-y divide-border ${busy ? "opacity-60" : ""}`}>
          {(result?.rows ?? []).map((row, index) => (
            <Question
              key={`${row.venue}-${row.key}`}
              row={row}
              rank={ranking && !watching ? offset + index + 1 : null}
              open={openKey === `${row.venue}|${row.key}`}
              onToggle={() => setOpenKey(openKey === `${row.venue}|${row.key}` ? null : `${row.venue}|${row.key}`)}
              watched={watch.includes(`${row.venue}|${row.key}`)}
              onWatch={() => toggleWatch(`${row.venue}|${row.key}`)}
            />
          ))}
        </ul>
        {result && result.total > 50 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-muted">
            <span>
              {(offset + 1).toLocaleString()} to {Math.min(offset + 50, result.total).toLocaleString()} of {result.total.toLocaleString()}
            </span>
            <span className="flex gap-3">
              <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="text-primary disabled:text-muted">← Earlier</button>
              <button type="button" disabled={offset + 50 >= result.total || offset >= 4950} onClick={() => setOffset(offset + 50)} className="text-primary disabled:text-muted">More →</button>
            </span>
          </div>
        )}
      </section>
      <details id="bet-extras" open={extrasOpen} onToggle={(event) => setExtrasOpen(event.currentTarget.open)} className="rounded-xl border border-border bg-surface">
        <summary className="cursor-pointer px-5 py-4 text-sm font-medium">
          Tests and extra lists <span className="font-normal text-muted">· prices that disagree, rankings, how backing the favourite turned out</span>
        </summary>
        <div className="px-5 pb-5">
        {only && (
          <div className="mt-3 rounded-xl border border-primary/40 bg-bg">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted">Extra: ranking and grading</p>
                <p className="mt-0.5 text-sm">Rank {VENUE[only]}'s questions by how sure the outcome is, and see how backing the likelier side has done on bets that settled.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => { setSort(sort === "sure" ? "volume" : "sure"); setOffset(0); }} className="rounded-md border border-primary px-3 py-1.5 text-sm text-primary hover:bg-surface-2">
                  {sort === "sure" ? "Back to most traded" : "Rank by sureness"}
                </button>
                <button type="button" onClick={() => { setSort(sort === "payout" ? "volume" : "payout"); setOffset(0); }} className="rounded-md border border-primary px-3 py-1.5 text-sm text-primary hover:bg-surface-2">
                  {sort === "payout" ? "Back to most traded" : "Likely, and paying the most"}
                </button>
                <button type="button" onClick={() => setPanel((open) => !open)} aria-expanded={panel} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2">
                  {panel ? "Hide the grade" : "Show the grade"}
                </button>
              </div>
            </div>
            {panel && !record && <p className="border-t border-border px-4 py-3 text-sm text-muted">Loading the record…</p>}
            {panel && record && (
              <div className="overflow-x-auto border-t border-border">
                {record.settled === 0 ? (
                  <p className="px-4 py-3 text-sm">
                    {record.bets ? `${record.bets.toLocaleString()} bets have had their price written down since ${record.since}; none has settled yet.` : "No price has been written down yet. The first are written with the next refresh."} Each day the price of the most traded bets that close within six weeks is recorded, and when a bet settles it is graded here: how often the likelier side won, and what a share of it made or lost.
                  </p>
                ) : (
                  <>
                    <table className="w-full text-left text-sm">
                      <thead className="text-[11px] uppercase tracking-wider text-muted">
                        <tr>
                          <th className="px-4 py-2 font-medium">Crowd's chance for the likelier side</th>
                          <th className="px-2 py-2 font-medium">Settled bets</th>
                          <th className="px-2 py-2 font-medium">Price said</th>
                          <th className="px-2 py-2 font-medium">It won</th>
                          <th className="px-4 py-2 font-medium">Result per share, before fees</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono text-xs">
                        {record.bands.map((band) => (
                          <tr key={band.from} className="border-t border-border">
                            <td className="px-4 py-1.5">{Math.round(band.from * 100)} to {Math.min(100, Math.round(band.to * 100))} in 100</td>
                            <td className="px-2 py-1.5">{band.n.toLocaleString()}</td>
                            <td className="px-2 py-1.5">{band.n ? `${(band.said * 100).toFixed(1)}%` : "—"}</td>
                            <td className="px-2 py-1.5">{band.n ? `${(band.right * 100).toFixed(1)}%` : "—"}</td>
                            <td className={`px-4 py-1.5 ${band.n < 30 ? "text-muted" : band.t >= 2 ? "text-up" : band.t <= -2 ? "text-down" : ""}`}>
                              {band.n ? `${band.result >= 0 ? "+" : "−"}${Math.abs(band.result * 100).toFixed(1)}¢` : "—"}
                              {band.n >= 30 ? <span className="text-muted"> ({band.t.toFixed(1)} se)</span> : band.n ? <span className="font-sans text-muted"> too few to read</span> : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="px-4 pb-3 pt-2 text-xs text-muted">
                      {record.settled.toLocaleString()} settled bets since {record.since}, each counted once at the last price written down at least a day before it closed; {record.waiting.toLocaleString()} more are waiting to settle. "Result per share" is what buying the likelier side at that price made or lost on average. Near zero means the price was fair. Bets settling the same day often move together, so the real uncertainty is wider than shown.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {only && (
          <details className="mt-3 rounded-xl border border-border bg-bg">
            <summary className="cursor-pointer px-4 py-3 text-sm">
              Tested on history: has backing the favourite paid on {VENUE[only]}? <span className="text-muted">{betsBacktest[only].bands.some((band) => band.verdict === "paid") ? "In one band, yes." : "No, in no band."}</span>
            </summary>
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Crowd's chance for the favourite</th>
                    <th className="px-2 py-2 font-medium">Settled bets</th>
                    <th className="px-2 py-2 font-medium">Price said</th>
                    <th className="px-2 py-2 font-medium">It won</th>
                    <th className="px-2 py-2 font-medium">Per share, first half</th>
                    <th className="px-2 py-2 font-medium">Second half</th>
                    <th className="px-4 py-2 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {betsBacktest[only].bands.map((band) => (
                    <tr key={band.from} className="border-t border-border">
                      <td className="px-4 py-1.5">{Math.round(band.from * 100)} to {Math.min(100, Math.round(band.to * 100))} in 100</td>
                      <td className="px-2 py-1.5">{band.all.n}</td>
                      <td className="px-2 py-1.5">{(band.all.said * 100).toFixed(1)}%</td>
                      <td className="px-2 py-1.5">{(band.all.right * 100).toFixed(1)}%</td>
                      <td className="px-2 py-1.5">{band.first.result >= 0 ? "+" : "−"}{Math.abs(band.first.result * 100).toFixed(1)}¢ <span className="text-muted">({band.first.t.toFixed(1)} se)</span></td>
                      <td className="px-2 py-1.5">{band.second.result >= 0 ? "+" : "−"}{Math.abs(band.second.result * 100).toFixed(1)}¢ <span className="text-muted">({band.second.t.toFixed(1)} se)</span></td>
                      <td className={`px-4 py-1.5 font-sans ${band.verdict === "paid" ? "text-up" : band.verdict === "cost" ? "text-down" : "text-muted"}`}>{band.verdict === "paid" ? "Paid" : band.verdict === "cost" ? "Lost money" : band.verdict === "fair" ? "Did not pay" : "Too few to read"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-4 pb-3 pt-2 text-xs text-muted">
                {betsBacktest[only].markets} settled {VENUE[only]} bets, each priced a day before it closed, the favourite bought at {only === "kalshi" ? "the asking price" : "the price plus half a cent"} and held to the end. Every band together: {betsBacktest[only].overall.result >= 0 ? "+" : "−"}{Math.abs(betsBacktest[only].overall.result * 100).toFixed(1)}¢ a share ({betsBacktest[only].overall.t.toFixed(1)} standard errors), before fees. The test and its pass rule were written down on {betsBacktest.registered} before any settled price was read: a band counts as paying only if it is two standard errors above zero in both halves with at least {betsBacktest.minPerHalf} bets in each. None did. {only === "kalshi" ? `${betsBacktest.kalshi.noQuote} of ${betsBacktest.kalshi.seen} bets had no two-sided quote a day ahead and are left out. ` : ""}These bets all settled within a few days of each other, and bets on the same day move together, so the true uncertainty is wider than shown. Read plainly: ranking by sureness finds the favourites, and favourites bought at the offered price have not paid.
              </p>
            </div>
          </details>
        )}
        <BetForecastTests record={only ? record : null} />
        <details className="mt-3 rounded-xl border border-border bg-bg">
          <summary className="cursor-pointer px-4 py-3 text-sm">
            Do news and trends show which prices are wrong? <span className="text-muted">Tested on the price's own trend: no. News tone and attention could not be tested.</span>
          </summary>
          <div className="space-y-2 border-t border-border px-4 py-3 text-sm">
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
        </details>
        <div id="bet-gaps" className="mt-3 scroll-mt-20 rounded-xl border border-primary/40 bg-bg">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted">Prices that are provably wrong</p>
              <p className="mt-0.5 text-sm">Where two prices cannot both be right: the same bet priced differently on the two exchanges, a harder outcome priced above an easier one, and outcomes that add to more than 100. Each is asked of the exchange again when you open this.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {gapsOpen && (
                <button type="button" onClick={() => setGaps(undefined)} disabled={gaps === undefined} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2 disabled:opacity-50">
                  Check again now
                </button>
              )}
              <button type="button" onClick={() => { if (!gapsOpen) setGaps(undefined); setGapsOpen((open) => !open); }} aria-expanded={gapsOpen} className="rounded-md border border-primary px-3 py-1.5 text-sm text-primary hover:bg-surface-2">
                {gapsOpen ? "Hide the list" : "Show the list"}
              </button>
            </div>
          </div>
          {gapsOpen && gaps === undefined && <p className="border-t border-border px-4 py-3 text-sm text-muted">Comparing the two exchanges…</p>}
          {gapsOpen && gaps === null && <p className="border-t border-border px-4 py-3 text-sm text-down">The comparison did not load.</p>}
          {gapsOpen && gaps && (
            <div className="border-t border-border">
              <p className="px-4 py-3 text-xs text-muted">
                Read this first. Nothing tested on this site can say a price is wrong by judgement: where its own models were scored against these prices, the prices won. What can be shown is arithmetic. If "yes" can be bought on one exchange and "no" on the other for less than the dollar the pair must pay, one of the two prices is off, whichever way the question ends. {gaps.liveChecked ? `Pairs are found in the stored list (as of ${gaps.asOf ?? "the last refresh"} UTC), then ${gaps.liveChecked} of them were asked of both exchanges again when you opened this, at ${gaps.liveAt} UTC. The "now" columns are those live answers, with how many pairs stand at exactly those prices; buying more than that moves the price against you. The list is ordered by how many dollars can be locked in, largest first.` : `${gaps.liveNote || "The live check did not run."} These are stored quotes as of ${gaps.asOf ?? "the last refresh"} UTC, hours old.`} A live gap can still close in the seconds it takes to place two orders, and one that stays open is often explained by the two exchanges settling on different rules or dates. Check both rule pages before treating any pair as the same bet. This site cannot place orders.
              </p>
              <div className="overflow-x-auto border-t border-border">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Same bet on both exchanges</th>
                      <th className="px-2 py-2 font-medium">Buy "yes" now</th>
                      <th className="px-2 py-2 font-medium">Buy "no" now</th>
                      <th className="px-2 py-2 font-medium">Gap now, after Kalshi's fee</th>
                      <th className="px-2 py-2 font-medium">Pairs on offer at those prices</th>
                      <th className="px-2 py-2 font-medium">At the last refresh</th>
                      <th className="px-4 py-2 font-medium">Money tied up until</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs">
                    {gaps.cross.map((gap) => {
                      const live = gap.live;
                      const cheap = live?.cheap ?? gap.cheap;
                      const other = cheap === "kalshi" ? "polymarket" : "kalshi";
                      const yes = cheap === "kalshi" ? gap.kalshi : gap.polymarket;
                      const no = cheap === "kalshi" ? gap.polymarket : gap.kalshi;
                      const until = [gap.kalshi.closesAt, gap.polymarket.closesAt].filter(Boolean).sort().at(-1);
                      const there = live ? live.net > 0 : gap.net > 0;
                      const yearly = live && live.net > 0 && gap.years ? live.net / (1 - live.gap) / gap.years : null;
                      return (
                        <tr key={`${gap.question}|${gap.outcome}`} className={`border-t border-border ${there ? "" : "text-muted"}`}>
                          <td className="px-4 py-1.5">
                            <span className="font-medium">{gap.outcome}</span> · {gap.question}
                            <span className="block text-[11px] text-muted">
                              Polymarket calls it "{gap.polymarket.event}". {gap.kalshi.closesAt !== gap.polymarket.closesAt ? `Closing dates differ: Kalshi ${gap.kalshi.closesAt ?? "—"}, Polymarket ${gap.polymarket.closesAt ?? "—"}.` : ""}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 font-mono">
                            {yes.url ? <a href={yes.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{VENUE[cheap]}</a> : VENUE[cheap]} {live ? cents(live.yesAsk) : "—"}
                          </td>
                          <td className="px-2 py-1.5 font-mono">
                            {no.url ? <a href={no.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{VENUE[other]}</a> : VENUE[other]} {live ? cents(live.noCost) : "—"}
                          </td>
                          <td className={`px-2 py-1.5 font-mono ${live && live.net > 0 ? "text-up" : ""}`}>
                            {!live ? <span className="font-sans">could not be checked</span> : live.net > 0 ? `+${(live.net * 100).toFixed(1)}¢` : live.gap > 0 ? <span className="font-sans">eaten by the fee</span> : <span className="font-sans">gone: both now cost {((1 - live.gap) * 100).toFixed(1)}¢</span>}
                          </td>
                          <td className="px-2 py-1.5 font-mono">
                            {!live || !(live.net > 0) ? "—" : live.shares == null ? <span className="font-sans">size not published</span> : live.shares < 1 ? <span className="font-sans">under one pair</span> : (
                              <>
                                {live.shares.toLocaleString()}
                                <span className="block font-sans text-[11px] text-muted">locks in ${(live.shares * live.net).toFixed(live.shares * live.net < 100 ? 2 : 0)} for ${(live.shares * (1 - live.gap)).toFixed(0)} put in</span>
                              </>
                            )}
                          </td>
                          <td className="px-2 py-1.5 font-mono text-muted">{gap.net > 0 ? `+${(gap.net * 100).toFixed(1)}¢` : "nothing"}</td>
                          <td className="px-4 py-1.5 font-mono">
                            {until ?? "—"}
                            {yearly != null && <span className="block font-sans text-[11px] text-muted">about {(yearly * 100).toFixed(yearly < 0.1 ? 1 : 0)}% a year</span>}
                          </td>
                        </tr>
                      );
                    })}
                    {!gaps.cross.length && (
                      <tr className="border-t border-border">
                        <td className="px-4 py-3 text-muted" colSpan={7}>No pair can be bought on both sides for under a dollar at the stored quotes.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <p className="px-4 pb-3 pt-2 text-xs text-muted">
                  {gaps.paired.toLocaleString()} bets were found on both exchanges with every word of the question and outcome agreeing; {gaps.gapped} show a gap, {gaps.netted} of them after Kalshi's standard fee{gaps.cross.length < gaps.gapped ? `; the ${gaps.cross.length} largest are listed` : ""}.{gaps.tooWide ? ` ${gaps.tooWide} more pairs sit over 10¢ apart and are left out: two prices for one bet do not stand that far apart, so those are almost certainly different bets that share their words.` : ""} Polymarket's fee, where it charges one, is not taken off. Games are left out because their prices move by the minute. "A year" is the gap as a yearly return on the money tied up until the later closing date: a cent locked in for two years is worth less than a savings account.
                </p>
              </div>
              <div className="overflow-x-auto border-t border-border">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">A harder outcome priced above an easier one</th>
                      <th className="px-2 py-2 font-medium">Buy "yes" on the easier</th>
                      <th className="px-2 py-2 font-medium">Buy "no" on the harder</th>
                      <th className="px-2 py-2 font-medium">Gap now, after fee</th>
                      <th className="px-4 py-2 font-medium">Pairs on offer</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs">
                    {gaps.ladders.filter((gap) => !only || gap.venue === only).map((gap) => {
                      const live = gap.live;
                      const net = live ? live.net : gap.net;
                      return (
                        <tr key={`${gap.venue}|${gap.easy.id}|${gap.hard.id}`} className={`border-t border-border ${net != null && net > 0 ? "" : "text-muted"}`}>
                          <td className="px-4 py-1.5">
                            {gap.url ? <a href={gap.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{gap.event}</a> : gap.event}
                            <span className="ml-1 text-[11px] text-muted">{VENUE[gap.venue]}</span>
                            <span className="block text-[11px] text-muted">"{gap.easy.label}" happens whenever "{gap.hard.label}" does, so it cannot be worth less.</span>
                          </td>
                          <td className="px-2 py-1.5 font-mono">{gap.easy.label} {cents(live ? live.easyAsk : gap.easy.ask)}</td>
                          <td className="px-2 py-1.5 font-mono">{gap.hard.label} {live ? (live.hardBid == null ? "—" : cents(1 - live.hardBid)) : cents(1 - gap.hard.bid)}</td>
                          <td className={`px-2 py-1.5 font-mono ${net != null && net > 0 ? "text-up" : ""}`}>
                            {!live ? <span className="font-sans">not checked live: {gap.net > 0 ? `+${(gap.net * 100).toFixed(1)}¢ stored` : "nothing after fee"}</span> : live.gap == null || live.gap <= 0 ? <span className="font-sans">gone</span> : live.net != null && live.net > 0 ? `+${(live.net * 100).toFixed(1)}¢` : <span className="font-sans">eaten by the fee</span>}
                          </td>
                          <td className="px-4 py-1.5 font-mono">{live && live.net != null && live.net > 0 ? (live.shares == null ? <span className="font-sans">size not published</span> : live.shares < 1 ? <span className="font-sans">under one pair</span> : `${live.shares.toLocaleString()} (locks in $${(live.shares * live.net).toFixed(2)})`) : "—"}</td>
                        </tr>
                      );
                    })}
                    {!gaps.ladders.filter((gap) => !only || gap.venue === only).length && (
                      <tr className="border-t border-border">
                        <td className="px-4 py-3 text-muted" colSpan={5}>No ladder has a harder outcome priced above an easier one.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <p className="px-4 pb-3 pt-2 text-xs text-muted">
                  {gaps.laddersChecked.toLocaleString()} ladders were checked, such as "above 90, above 100, above 110" or "by March, by June". On a ladder the easier outcome happens whenever the harder one does, so buying "yes" on the easier and "no" on the harder pays at least a dollar; where the two cost less than a dollar together, one of the prices is wrong. Only outcomes worded the same way but for the figure are compared. On Kalshi the fee is charged on both, which eats most of these.
                </p>
              </div>
              <div className="overflow-x-auto border-t border-border">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">One-winner question where the bids add to more than 100</th>
                      <th className="px-2 py-2 font-medium">Outcomes</th>
                      <th className="px-2 py-2 font-medium">Bids add to</th>
                      <th className="px-2 py-2 font-medium">After fee</th>
                      <th className="px-4 py-2 font-medium">Traded in the day</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs">
                    {gaps.fields.filter((field) => !only || field.venue === only).map((field) => (
                      <tr key={`${field.venue}|${field.event}`} className={`border-t border-border ${field.net > 0 ? "" : "text-muted"}`}>
                        <td className="px-4 py-1.5">
                          {field.url ? <a href={field.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{field.event}</a> : field.event}
                          <span className="ml-1 text-[11px] text-muted">{VENUE[field.venue]}</span>
                        </td>
                        <td className="px-2 py-1.5 font-mono">{field.outcomes}</td>
                        <td className="px-2 py-1.5 font-mono">{(field.bids * 100).toFixed(1)}</td>
                        <td className={`px-2 py-1.5 font-mono ${field.net > 0 ? "text-up" : ""}`}>
                          {field.net > 0 ? `+${(field.net * 100).toFixed(1)}¢` : "nothing left"}
                          {field.net > 0 && <span className="block font-sans text-[11px] text-muted">for ${(field.outcomes - field.bids).toFixed(2)} put in, betting against all {field.outcomes}</span>}
                        </td>
                        <td className="px-4 py-1.5 font-mono">{amount(field.venue, field.volumeDay)}</td>
                      </tr>
                    ))}
                    {!gaps.fields.filter((field) => !only || field.venue === only).length && (
                      <tr className="border-t border-border">
                        <td className="px-4 py-3 text-muted" colSpan={5}>No one-winner question has bids that add to more than 100.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <p className="px-4 pb-3 pt-2 text-xs text-muted">
                  Only one outcome can win, so if the bids for all of them add to more than 100, betting against every one collects more than the one loss can cost. {gaps.fieldsChecked.toLocaleString()} one-winner questions were checked. On Kalshi the fee is charged on each outcome, which eats most small gaps; the column shows what is left.
                </p>
              </div>
            </div>
          )}
        </div>
        {(!only || only === "kalshi") && (
          <details className="mt-3 rounded-xl border border-border bg-bg">
            <summary className="cursor-pointer px-4 py-3 text-sm">How prices like these have turned out, on {crowdResults.contracts.toLocaleString()} settled Kalshi weather contracts</summary>
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Priced at</th>
                    <th className="px-2 py-2 font-medium">Average price</th>
                    <th className="px-2 py-2 font-medium">Settled yes</th>
                    <th className="px-4 py-2 font-medium">Contracts</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {crowdResults.bands.map((band) =>
                    band.n ? (
                      <tr key={band.band} className="border-t border-border">
                        <td className="px-4 py-1.5">{Math.round(PRICE_BANDS[band.band][0] * 100)} to {Math.min(100, Math.round(PRICE_BANDS[band.band][1] * 100))}¢</td>
                        <td className="px-2 py-1.5">{((band.price ?? 0) * 100).toFixed(1)}¢</td>
                        <td className="px-2 py-1.5">{((100 * band.yes) / band.n).toFixed(1)}%{band.n < 30 ? " (too few to read)" : ""}</td>
                        <td className="px-4 py-1.5 text-muted">{band.n}</td>
                      </tr>
                    ) : null,
                  )}
                </tbody>
              </table>
              <p className="px-4 pb-3 pt-2 text-xs text-muted">{crowdResults.from} to {crowdResults.to}, priced the evening before. Where there are enough contracts to read, the share that settled yes sits close to the price, long shots included. This covers weather only.</p>
            </div>
          </details>
        )}
        </div>
      </details>
      <p className="px-1 text-xs text-muted">
        Names and questions are shown exactly as the exchange lists them. Volume is the trading in the 24 hours before the last refresh; Kalshi counts contracts and Polymarket counts dollars, so the two are not comparable. The cost of a "No" share is one dollar less the best bid for "Yes".
      </p>
    </div>
  );
}
