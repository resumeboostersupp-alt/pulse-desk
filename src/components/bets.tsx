import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { leaderOf } from "@/lib/bets";
import { loadBetRecord, loadQuestions, type QuestionsResult } from "@/lib/bets.functions";
import type { BetRecord, QuestionRow } from "@/lib/bets.server";
import { crowdResults } from "@/lib/crowd-results";
import { propsResults } from "@/lib/props-results";
import { PRICE_BANDS } from "@/lib/events";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const FLOORS: Array<[string, string]> = [["any", "Any trading"], ["some", "Some: 100 contracts or $1K"], ["solid", "Solid: 500 contracts or $5K"], ["heavy", "Heavy: 5K contracts or $50K"]];
const SURES: Array<[number, string]> = [[0.6, "At least 60 in 100"], [0.7, "At least 70 in 100"], [0.8, "At least 80 in 100"], [0.9, "At least 90 in 100"]];
const SORTS: Array<[string, string]> = [["volume", "Most traded"], ["sure", "Most sure of the outcome"], ["payout", "Likely, and paying the most"], ["open", "Most open: closest to even"], ["closing", "Closing soonest"]];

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

/** One question: what is being asked, the most likely outcome in plain words, and the runners-up when one of several must win. */
function Question({ row, rank }: { row: QuestionRow; rank: number | null }) {
  const lead = leaderOf(row.top, row.exclusive);
  const field = row.exclusive && row.top.length > 1;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      {rank != null && <span className="w-10 shrink-0 pt-0.5 font-mono text-sm text-muted">#{rank}</span>}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{row.title}</p>
        <p className="mt-1 text-[11px] text-muted">
          <span className="rounded-full border border-border px-1.5 py-0.5 uppercase tracking-wider">{VENUE[row.venue] ?? row.venue}</span>
          {row.category ? ` · ${row.category}` : ""} · {closesText(row.closesAt)} · {amount(row.venue, row.volumeDay)} in the day before the last refresh
          {field ? ` · ${row.outcomes} possible outcomes` : ""}
          {row.url && (
            <>
              {" · "}
              <a href={row.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">Open on {VENUE[row.venue] ?? "the exchange"}</a>
            </>
          )}
        </p>
        {field && (
          <ul className="mt-2 space-y-1">
            {row.top.map((o, k) => (
              <li key={o.id} className="flex items-center gap-2 text-xs">
                <span className={`w-40 shrink-0 truncate ${k === 0 ? "font-semibold" : "text-muted"}`}>{o.outcome}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg" aria-hidden="true">
                  <span className={`block h-full ${k === 0 ? "bg-primary" : "bg-border"}`} style={{ width: `${Math.round((o.price ?? 0) * 100)}%` }} />
                </span>
                <span className="w-16 shrink-0 text-right font-mono">{o.price == null ? "—" : `${(o.price * 100).toFixed(o.price < 0.1 || o.price > 0.99 ? 1 : 0)}%`}</span>
              </li>
            ))}
            {row.outcomes > row.top.length && <li className="text-[11px] text-muted">and {row.outcomes - row.top.length} less likely</li>}
          </ul>
        )}
      </div>
      <div className="w-56 shrink-0 text-right">
        {lead ? (
          <>
            <p className="text-[11px] uppercase tracking-wider text-muted">Most likely</p>
            <p className={`text-base font-semibold ${lead.named ? "" : lead.against ? "text-down" : "text-up"}`}>
              {lead.named ? lead.label : lead.against ? "No, it will not" : "Yes, it will"}
            </p>
            <p className="font-mono text-sm">{chanceText(lead.chance)}</p>
            <p className="mt-1 text-[11px] text-muted">
              {lead.cost != null && lead.pays != null ? `A share costs ${cents(lead.cost)}, pays ${cents(lead.pays)} more if right, loses ${cents(lead.cost)} if wrong.` : "No two-sided quote, so no reliable price to buy at."}
            </p>
            {lead.cost != null && lead.pays != null && lead.cost > 0 && (
              <p className="mt-0.5 text-[11px] text-muted">
                Returns <span className="font-mono text-fg">+{((lead.pays / lead.cost) * 100).toFixed(lead.pays / lead.cost < 0.1 ? 1 : 0)}%</span> if right. Breaks even if right {Math.ceil(lead.cost * 100)} times in 100.
              </p>
            )}
          </>
        ) : (
          <p className="text-xs text-muted">No price</p>
        )}
      </div>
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
  const [offset, setOffset] = useState(0);
  const [panel, setPanel] = useState(false);
  const [minSure, setMinSure] = useState(0.7);
  const [result, setResult] = useState<QuestionsResult | null>(null);
  const [record, setRecord] = useState<BetRecord | null>(null);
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
    setBusy(true);
    fetchQuestions({ data: { q, venue, category, sort, offset, floor: floor || undefined, minSure } })
      .then((page) => live && setResult(page))
      .catch(() => live && setResult({ rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: "The list did not load." }))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [fetchQuestions, q, venue, category, sort, offset, floor, minSure]);

  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };
  const select = "rounded-md border border-border bg-bg px-2 py-1.5 text-sm";
  const shown = (result?.counts ?? []).filter((c) => !only || c.venue === only);
  const bets = shown.reduce((sum, c) => sum + c.bets, 0);
  const questions = shown.reduce((sum, c) => sum + c.questions, 0);
  const names = [...new Set((result?.categories ?? []).filter((c) => !venue || c.venue === venue).map((c) => c.category))];
  const ranking = sort === "sure" || sort === "open" || sort === "payout";
  const weather = crowdResults.combine;
  const props = propsResults.combine;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">{only ? VENUE[only] : "Both exchanges"}</p>
        <h1 className="mt-1 text-2xl font-semibold">{questions ? `${questions.toLocaleString()} open questions${only ? ` on ${VENUE[only]}` : " across Kalshi and Polymarket"}` : "Open questions"}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          {bets ? `${bets.toLocaleString()} bets, gathered into questions. ` : ""}Where one of several outcomes must win, such as who gets a nomination, the outcomes are shown together with the front-runner first. A bet that stands alone is a yes-or-no question, and the likelier side is named.
          {result?.asOf ? ` Prices are as of ${result.asOf} UTC and refresh every four hours, so check the exchange before relying on one.` : ""}
          {result?.cover ? ` ${result.cover.kalshiWhole ? "All of Kalshi's quoted markets are here" : "Kalshi's list is too long for one pass, so each refresh reads a stretch and continues where the last stopped"}; Polymarket is its ${result.cover.polymarketEvents.toLocaleString()} most traded events.` : ""} The site only reads these markets and cannot place a bet.
        </p>
        <div className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm">
          <p className="text-[11px] uppercase tracking-wider text-muted">What "most likely" means here</p>
          <p className="mt-1">
            It is the outcome the crowd has priced highest, read straight from the exchange. It is not a forecast made by this site.{" "}
            {weather.mix.verdict !== "too few" ? `On ${weather.judged.toLocaleString()} settled weather contracts the price beat this site's own forecast, and mixing the forecast in made it worse. ` : ""}
            {props.mix.verdict !== "too few" ? `On ${props.judged} NFL player contracts this site's model added nothing. ` : ""}
            So the price is the best estimate available, and nothing tested here says which prices are wrong.
          </p>
        </div>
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
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3">
          <input aria-label="Search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Search: fed, election, bitcoin, a team, a name…" className="min-w-[220px] flex-1 rounded-md border border-border bg-bg px-3 py-1.5 text-sm" />
          <select aria-label="Exchange" hidden={!!only} value={venue} onChange={(event) => { reset(setVenue)(event.target.value); setCategory(""); }} className={select}>
            <option value="">Both exchanges</option>
            {(result?.counts ?? []).map((c) => (
              <option key={c.venue} value={c.venue}>{VENUE[c.venue] ?? c.venue}</option>
            ))}
          </select>
          <select aria-label="Subject" value={category} onChange={(event) => reset(setCategory)(event.target.value)} className={select}>
            <option value="">Every subject</option>
            {names.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <select aria-label="Trading in the last day" value={floor || (ranking ? "solid" : "any")} onChange={(event) => reset(setFloor)(event.target.value)} className={select}>
            {FLOORS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
          <select aria-label="Order" value={sort} onChange={(event) => reset(setSort)(event.target.value)} className={select}>
            {SORTS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        </div>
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
            <Question key={`${row.venue}-${row.key}`} row={row} rank={ranking ? offset + index + 1 : null} />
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
      <p className="px-1 text-xs text-muted">
        Names and questions are shown exactly as the exchange lists them. Volume is the trading in the 24 hours before the last refresh; Kalshi counts contracts and Polymarket counts dollars, so the two are not comparable. The cost of a "No" share is one dollar less the best bid for "Yes".
      </p>
    </div>
  );
}
