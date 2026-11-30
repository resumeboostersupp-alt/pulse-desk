import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { impliedText } from "@/lib/bets";
import { loadBets, type BetsResult } from "@/lib/bets.functions";
import { crowdResults } from "@/lib/crowd-results";
import { propsResults } from "@/lib/props-results";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const BANDS: Array<[string, string]> = [["", "Any price"], ["long", "Long shots, under 10%"], ["lean_no", "Unlikely, 10 to 40%"], ["toss", "Toss-ups, 40 to 60%"], ["lean_yes", "Likely, 60 to 90%"], ["sure", "Near certain, over 90%"]];
const SORTS: Array<[string, string]> = [["volume", "Most traded today"], ["total", "Most traded ever"], ["closing", "Closing soonest"], ["likely", "Most likely first"], ["unlikely", "Least likely first"]];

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
export function BetsPage() {
  const fetchBets = useServerFn(loadBets);
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [venue, setVenue] = useState("");
  const [category, setCategory] = useState("");
  const [band, setBand] = useState("");
  const [sort, setSort] = useState("volume");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<BetsResult | null>(null);
  const [busy, setBusy] = useState(false);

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
    fetchBets({ data: { q, venue, category, band, sort, offset } })
      .then((page) => live && setResult(page))
      .catch(() => live && setResult({ rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: "The list did not load." }))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [fetchBets, q, venue, category, band, sort, offset]);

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
        <p className="text-xs uppercase tracking-wider text-muted">All bets</p>
        <h1 className="mt-1 text-2xl font-semibold">{total ? `${total.toLocaleString()} open bets across Kalshi and Polymarket` : "Open bets across Kalshi and Polymarket"}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Every open bet the collector has stored{result?.asOf ? `, as of ${result.asOf} UTC` : ""}: {result?.cover ? `${result.cover.kalshiWhole ? "all of Kalshi's quoted markets" : "Kalshi's quoted markets, read in stretches (the list is too long for one pass, so each refresh continues where the last stopped)"} and Polymarket's ${result.cover.polymarketEvents.toLocaleString()} most traded events` : "Kalshi's quoted markets and Polymarket's most traded events"}. Prices refresh every few hours, so check the exchange before relying on one. The site only reads these markets; it cannot place a bet.
        </p>
        <div className="mt-3 rounded-xl border border-border bg-bg px-4 py-3 text-sm">
          <p className="text-[11px] uppercase tracking-wider text-muted">The pick on each bet</p>
          <p className="mt-1">
            The price. A bet at 30¢ says the crowd puts it at about 30 in 100, and that has been the best estimate this site can find.{" "}
            {weather.mix.verdict !== "too few" ? `On ${weather.judged.toLocaleString()} settled weather contracts the price beat this site's forecast (${weather.crowd?.toFixed(3)} against ${weather.ours?.toFixed(3)} miss score), and mixing the forecast in made it worse. ` : ""}
            {props.mix.verdict !== "too few" ? `On ${props.judged} NFL player contracts mixing in this site's model made no difference. ` : ""}
            So this page does not mark bets as good or bad. A price can still be wrong; nothing tested here says which ones are.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3">
          <input aria-label="Search bets" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Search: fed, election, bitcoin, a team…" className="min-w-[220px] flex-1 rounded-md border border-border bg-bg px-3 py-1.5 text-sm" />
          <select aria-label="Exchange" value={venue} onChange={(event) => { reset(setVenue)(event.target.value); setCategory(""); }} className={select}>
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
          <select aria-label="Order" value={sort} onChange={(event) => reset(setSort)(event.target.value)} className={select}>
            {SORTS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        </div>
        {!result && <p className="px-4 py-6 text-sm text-muted">Loading bets…</p>}
        {result?.unavailable && <p className="px-4 py-6 text-sm text-down">No database is attached, so bets cannot be stored.</p>}
        {result && !result.unavailable && !total && <p className="px-4 py-6 text-sm text-muted">Nothing stored yet. The first list arrives with the collector's next run.</p>}
        {result && total > 0 && !result.rows.length && <p className="px-4 py-6 text-sm text-muted">No bet matches that search.</p>}
        <ul className={`divide-y divide-border ${busy ? "opacity-60" : ""}`}>
          {(result?.rows ?? []).map((bet) => (
            <li key={`${bet.venue}-${bet.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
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
