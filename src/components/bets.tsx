import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { impliedText, sureSide } from "@/lib/bets";
import { loadBetRecord, loadBets, type BetsResult } from "@/lib/bets.functions";
import type { BetRecord } from "@/lib/bets.server";
import { crowdResults } from "@/lib/crowd-results";
import { propsResults } from "@/lib/props-results";
import { PRICE_BANDS } from "@/lib/events";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const BANDS: Array<[string, string]> = [["", "Any price"], ["long", "Long shots, under 10%"], ["lean_no", "Unlikely, 10 to 40%"], ["toss", "Toss-ups, 40 to 60%"], ["lean_yes", "Likely, 60 to 90%"], ["sure", "Near certain, over 90%"]];
const FLOORS: Array<[string, string]> = [["any", "Any trading"], ["some", "Some: 100 contracts or $1K today"], ["solid", "Solid: 500 contracts or $5K today"], ["heavy", "Heavy: 5K contracts or $50K today"]];
const SORTS: Array<[string, string]> = [["volume", "Most traded today"], ["sure", "Most sure to win"], ["tight", "Cheapest to trade"], ["total", "Most traded ever"], ["closing", "Closing soonest"], ["likely", "Most likely first"], ["unlikely", "Least likely first"]];

const cents = (x: number | null) => (x == null ? "—" : `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`);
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
 * Every open bet the collector has stored from Kalshi and Polymarket, in one
 * searchable list. The reading given for each is the price itself, because
 * that is what the scoring found to be the best estimate.
 */
export function BetsPage({ only }: { only?: "kalshi" | "polymarket" }) {
  const fetchBets = useServerFn(loadBets);
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [venue, setVenue] = useState<string>(only ?? "");
  const [category, setCategory] = useState("");
  const [band, setBand] = useState("");
  const [sort, setSort] = useState("volume");
  // How much trading a bet needs to be listed. The sureness ranking asks for "solid" unless told otherwise.
  const [floor, setFloor] = useState("");
  const [panel, setPanel] = useState(false);
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<BetsResult | null>(null);
  const [busy, setBusy] = useState(false);
  const fetchRecord = useServerFn(loadBetRecord);
  const [record, setRecord] = useState<BetRecord | null>(null);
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
    fetchBets({ data: { q, venue, category, band, sort, offset, floor: floor || undefined } })
      .then((page) => live && setResult(page))
      .catch(() => live && setResult({ rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: "The list did not load." }))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [fetchBets, q, venue, category, band, sort, offset, floor]);

  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };
  const select = "rounded-md border border-border bg-bg px-2 py-1.5 text-sm";
  const total = result?.counts.reduce((sum, c) => sum + c.n, 0) ?? 0;
  const categories = (result?.categories ?? []).filter((c) => !venue || c.venue === venue);
  const names = [...new Set(categories.map((c) => c.category))];
  const weather = crowdResults.combine;
  const props = propsResults.combine;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">{only ? VENUE[only] : "All bets"}</p>
        <h1 className="mt-1 text-2xl font-semibold">
          {only
            ? `${(result?.counts.find((c) => c.venue === only)?.n ?? 0).toLocaleString()} open bets on ${VENUE[only]}`
            : total
              ? `${total.toLocaleString()} open bets across Kalshi and Polymarket`
              : "Open bets across Kalshi and Polymarket"}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Every open bet the collector has stored{result?.asOf ? `, as of ${result.asOf} UTC` : ""}: {result?.cover ? `${result.cover.kalshiWhole ? "all of Kalshi's quoted markets" : "Kalshi's quoted markets, read in stretches (the list is too long for one pass, so each refresh continues where the last stopped)"} and Polymarket's ${result.cover.polymarketEvents.toLocaleString()} most traded events` : "Kalshi's quoted markets and Polymarket's most traded events"}. Prices refresh every few hours, so check the exchange before relying on one. The site only reads these markets; it cannot place a bet.
        </p>
        <div className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm">
          <p className="text-[11px] uppercase tracking-wider text-muted">The best choice on each bet</p>
          <p className="mt-1">
            The price. A bet at 30¢ says the crowd puts it at about 30 in 100, and that has been the best estimate this site can find.{" "}
            {weather.mix.verdict !== "too few" ? `On ${weather.judged.toLocaleString()} settled weather contracts the price beat this site's forecast (${weather.crowd?.toFixed(3)} against ${weather.ours?.toFixed(3)} miss score), and mixing the forecast in made it worse. ` : ""}
            {props.mix.verdict !== "too few" ? `On ${props.judged} NFL player contracts mixing in this site's model made no difference. ` : ""}
            So this page does not mark bets as good or bad. A price can still be wrong; nothing tested here says which ones are.
          </p>
          <p className="mt-2">
            What can be chosen well is which prices to trust and what trading costs.{" "}
            <button type="button" onClick={() => { setSort("tight"); setOffset(0); }} className="text-primary hover:underline">
              Show the cheapest to trade first
            </button>
            : bets where buying and selling are closest together and somebody traded today. A wide gap means the price shown is a guess and getting in and out costs that gap.
          </p>
        </div>
        {only && (
          <div className="mt-3 rounded-xl border border-primary/40 bg-bg">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted">Extra: ranking and grading</p>
                <p className="mt-0.5 text-sm">Rank {VENUE[only]}'s bets by how sure the outcome is, and see how that ranking has done on bets that settled.</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setSort(sort === "sure" ? "volume" : "sure"); setOffset(0); }} className="rounded-md border border-primary px-3 py-1.5 text-sm text-primary hover:bg-surface-2">
                  {sort === "sure" ? "Back to most traded" : "Rank by sureness"}
                </button>
                <button type="button" onClick={() => setPanel((open) => !open)} aria-expanded={panel} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2">
                  {panel ? "Hide the grade" : "Show the grade"}
                </button>
              </div>
            </div>
            {panel && !record && <p className="border-t border-border px-4 py-3 text-sm text-muted">Loading the record…</p>}
            {panel && record && (
          <div className="overflow-x-auto border-t border-border">
            <p className="px-4 pt-3 text-[11px] uppercase tracking-wider text-muted">The ranking's own record on {VENUE[only]}</p>
            {record.settled === 0 ? (
              <p className="px-4 pb-3 pt-1 text-sm">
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
                  {record.settled.toLocaleString()} settled bets since {record.since}, each counted once at the last price written down at least a day before it closed; {record.waiting.toLocaleString()} more are waiting to settle. "Result per share" is what buying the likelier side at that price made or lost on average. Near zero means the price was fair; it needs two standard errors either way, on a few hundred bets, before it means anything. Bets settling the same day often move together, so the real uncertainty is wider than shown.
                </p>
              </>
            )}
          </div>
            )}
          </div>
        )}
        {(!only || only === "kalshi") && (
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-bg">
            <p className="px-4 pt-3 text-[11px] uppercase tracking-wider text-muted">How prices like these have turned out</p>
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
            <p className="px-4 pb-3 pt-2 text-xs text-muted">
              {crowdResults.contracts.toLocaleString()} settled Kalshi weather contracts, {crowdResults.from} to {crowdResults.to}, priced the evening before. Where there are enough contracts to read, the share that settled yes sits close to the price, including the long shots. That is the evidence that the price is the best choice. It covers weather only; other subjects have not been scored yet.
            </p>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3">
          <input aria-label="Search bets" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Search: fed, election, bitcoin, a team…" className="min-w-[220px] flex-1 rounded-md border border-border bg-bg px-3 py-1.5 text-sm" />
          <select aria-label="Exchange" hidden={!!only} value={venue} onChange={(event) => { reset(setVenue)(event.target.value); setCategory(""); }} className={select}>
            <option value="">Both exchanges</option>
            {(result?.counts ?? []).map((c) => (
              <option key={c.venue} value={c.venue}>{VENUE[c.venue] ?? c.venue} ({c.n.toLocaleString()})</option>
            ))}
          </select>
          <select aria-label="Subject" value={category} onChange={(event) => reset(setCategory)(event.target.value)} className={select}>
            <option value="">Every subject</option>
            {names.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <select aria-label="Price" value={band} onChange={(event) => reset(setBand)(event.target.value)} className={select}>
            {BANDS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
          <select aria-label="Trading today" value={floor || (sort === "sure" ? "solid" : "any")} onChange={(event) => reset(setFloor)(event.target.value)} className={select}>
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
              These are the outcomes the crowd is most sure of, most certain first. It is the market's own judgement, not a prediction made by this site: the site's tests found nothing that beats the price. Only bets that are still open, have a real two-sided quote and traded at least the amount chosen above today are ranked.
            </p>
            <p className="mt-1 text-xs text-muted">
              On volume: both exchanges pay out every winning share whatever the trading, so thin volume does not put a payout at risk. What it does is make the price unreliable: on a thinly traded bet the price shown may be good for only a few shares, and buying more moves it against you. That is why the ranking leaves thin bets out. Being sure is not the same as being a good bet. A share of the likelier side at 98¢ pays 2¢ if it wins and loses 98¢ if it does not, so it has to be right more than 49 times in 50 just to break even, before fees. On the contracts scored so far, bets priced as near-certain were right about as often as the price said and no more.
            </p>
          </div>
        )}
        {!result && <p className="px-4 py-6 text-sm text-muted">Loading bets…</p>}
        {result?.unavailable && <p className="px-4 py-6 text-sm text-down">No database is attached, so bets cannot be stored.</p>}
        {result && !result.unavailable && !total && <p className="px-4 py-6 text-sm text-muted">Nothing stored yet. The first list arrives with the collector's next run.</p>}
        {result && total > 0 && !result.rows.length && <p className="px-4 py-6 text-sm text-muted">No bet matches that search.</p>}
        <ul className={`divide-y divide-border ${busy ? "opacity-60" : ""}`}>
          {(result?.rows ?? []).map((bet, index) => (
            <li key={`${bet.venue}-${bet.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              {sort === "sure" && <span className="w-10 shrink-0 font-mono text-sm text-muted">#{offset + index + 1}</span>}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{bet.outcome === bet.event ? bet.event : bet.outcome}</p>
                {bet.outcome !== bet.event && <p className="text-xs text-muted">{bet.event}</p>}
                <p className="mt-1 text-[11px] text-muted">
                  <span className="rounded-full border border-border px-1.5 py-0.5 uppercase tracking-wider">{VENUE[bet.venue] ?? bet.venue}</span>
                  {bet.category ? ` · ${bet.category}` : ""} · {closesText(bet.closesAt)} · {amount(bet.venue, bet.volumeDay)} today
                  {bet.url && (
                    <>
                      {" · "}
                      <a href={bet.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">Open on {VENUE[bet.venue] ?? "the exchange"}</a>
                    </>
                  )}
                </p>
              </div>
              <div className="w-44 shrink-0">
                <div className="flex items-baseline justify-between">
                  <span className="font-mono text-lg">{cents(bet.price)}</span>
                  <span className="text-xs text-muted">{impliedText(bet.price)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg" aria-hidden="true">
                  <div className="h-full bg-primary" style={{ width: `${Math.round((bet.price ?? 0) * 100)}%` }} />
                </div>
                <p className="mt-1 font-mono text-[11px] text-muted">{bet.bid != null && bet.ask != null ? `buy yes ${cents(bet.ask)} · sell yes ${cents(bet.bid)}` : "last trade, no two-sided quote"}</p>
                {(() => {
                  const sure = sureSide(bet.price, bet.bid, bet.ask);
                  return sure ? (
                    <p className="mt-1 text-[11px]">
                      Likelier: <span className={`font-semibold ${sure.side === "Yes" ? "text-up" : "text-down"}`}>{sure.side}</span>, {(sure.chance * 100).toFixed(sure.chance > 0.99 ? 1 : 0)} in 100.
                      {sure.cost != null && sure.pays != null ? ` Costs ${cents(sure.cost)}, pays ${cents(sure.pays)} more if right, loses ${cents(sure.cost)} if wrong.` : ""}
                    </p>
                  ) : null;
                })()}
              </div>
            </li>
          ))}
        </ul>
        {result && result.total > 60 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-muted">
            <span>
              {(offset + 1).toLocaleString()} to {Math.min(offset + 60, result.total).toLocaleString()} of {result.total.toLocaleString()}
            </span>
            <span className="flex gap-3">
              <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 60))} className="text-primary disabled:text-muted">← Earlier</button>
              <button type="button" disabled={offset + 60 >= result.total || offset >= 4940} onClick={() => setOffset(offset + 60)} className="text-primary disabled:text-muted">More →</button>
            </span>
          </div>
        )}
      </section>
      <p className="px-1 text-xs text-muted">
        "Buy yes" is what a yes share costs now and "sell yes" is what one fetches; the gap between them is a cost of trading, on top of each exchange's fees. Kalshi volume is counted in contracts and Polymarket's in dollars, so the two are not comparable. Polymarket's list is its most traded events, not all of them.
      </p>
    </div>
  );
}
