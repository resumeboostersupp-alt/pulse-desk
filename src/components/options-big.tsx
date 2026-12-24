// "Big and unusual calls today" (and puts) from Alpaca's indicative option feed (options2, owner 2026-12-14: "Yes look
// for another free source"). Display only: context, not a direction claim; every flag untested and in no score.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { PhoneList } from "@/components/ui/phone-list";
import { UntestedChip } from "@/components/ui/untested-chip";
import { fmtSignedPct } from "@/components/ui/format";
import { nyTime } from "@/lib/feed-freshness";
import { flowIsCurrent } from "@/lib/options-flow";
import { BIG_CONTEXT, BIG_FLAG_WORDS, BIG_RULE, type BigRow } from "@/lib/options-big";
import { loadBigOptions, type BigView } from "@/lib/options-flow.functions";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const times = (x: number | null | undefined) => (ok(x) ? `${x >= 10 ? x.toFixed(0) : x.toFixed(1)}x` : "–");
const money = (x: number | null | undefined) => (!ok(x) ? "–" : x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);
const strikeText = (x: number) => `$${Number.isInteger(x) ? x.toFixed(0) : x.toFixed(2)}`;
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};

type Kind = "C" | "P" | "both";
type Sort = "premium" | "volOi" | "volAvg" | "days";
const sortValue = (s: Sort, r: BigRow): number => (s === "premium" ? -(r.premium ?? 0) : s === "volOi" ? -(r.volOi ?? 0) : s === "volAvg" ? -(r.volAvg ?? 0) : r.daysLeft);

function AvgCell({ r, avg }: { r: BigRow; avg: string }) {
  if (r.avgVolume == null) return <span className="text-muted" title={avg === "paused" ? "The bars that give the average are paused (Alpaca turned them down)" : "The average was not read this time"}>not read</span>;
  if (!r.avgDays) return <span className="text-muted" title={`No trade in the ${BIG_RULE.avgSessions} sessions before; nothing to compare with`}>no trades before</span>;
  return <span title={`Mean daily volume over ${r.avgDays} session${r.avgDays === 1 ? "" : "s"} (days without a trade count as zero)`}>{whole(r.avgVolume)} / {r.avgDays}d</span>;
}

/** The table, the read count and the method, from one stored value. */
export function BigOptionsAlpaca() {
  const fetchView = useServerFn(loadBigOptions);
  const [view, setView] = useState<BigView | null | undefined>(undefined);
  const [kind, setKind] = useState<Kind>("C");
  const [minPremium, setMinPremium] = useState(0);
  const [sort, setSort] = useState<Sort>("premium");
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const entries = useMemo(() => Object.values(view?.today?.symbols ?? {}), [view]);
  const latestDay = useMemo(() => entries.map((e) => e.day).sort().pop() ?? null, [entries]);
  const read = useMemo(() => entries.filter((e) => e.day === latestDay), [entries, latestDay]);
  const avgBy = useMemo(() => new Map(read.map((e) => [e.symbol, e.avg])), [read]);
  const rows = useMemo(
    () =>
      read
        .flatMap((e) => e.rows)
        .filter((r) => (kind === "both" || r.type === kind) && (r.premium ?? 0) >= minPremium)
        .sort((a, b) => sortValue(sort, a) - sortValue(sort, b) || (b.premium ?? 0) - (a.premium ?? 0))
        .slice(0, 150),
    [read, kind, minPremium, sort],
  );
  const final = read.length > 0 && read.every((e) => e.final);
  const newest = read.map((e) => Date.parse(e.readAt)).sort((a, b) => a - b).pop() ?? null;
  const word = kind === "P" ? "puts" : kind === "both" ? "calls and puts" : "calls";
  const sel = "min-h-11 max-w-full rounded-md border border-border bg-bg px-2 py-1 text-sm";
  return (
    <div>
      <h2 className="text-lg font-semibold">{flowIsCurrent(latestDay, Date.now()) ? `Big and unusual ${word} today` : `Big and unusual ${word} on ${day(latestDay)} (not read since)`}</h2>
      <p className="mt-1 text-xs text-muted">
        Single option contracts that traded at least {BIG_RULE.volOi}x their open interest, at least {BIG_RULE.avgMultiple}x their own average day, or with an estimated premium of $250k or more. Read from Alpaca's indicative option feed (derived from OPRA; trades 15 minutes late; open interest is the previous day's), most-traded underlyings first. <UntestedChip />
      </p>
      <p className="mt-1 text-xs text-muted">{BIG_CONTEXT}</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the stored chains…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The stored chains did not load.</p>}
      {view?.paused && <p className="mt-2 text-sm text-down">{view.paused}. The rows below are the last ones read.</p>}
      {view?.oiPaused && <p className="mt-1 text-xs text-muted">Open interest: {view.oiPaused}.</p>}
      {view?.barsPaused && <p className="mt-1 text-xs text-muted">Own averages: {view.barsPaused}.</p>}
      {view && (
        <>
          <p className="mt-2 text-xs text-muted">
            {latestDay
              ? `Volumes for ${day(latestDay)}${final ? ", final" : " so far (15 minutes late)"}. Read ${read.length} of ${view.today?.ranked ?? read.length} most-traded underlyings (ordered by each one's total option volume at its last read), latest ${nyTime(newest)}.`
              : "No chain has been read from Alpaca yet: the collector reads them in its next options pass."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <select className={sel} value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Calls or puts">
              <option value="C">Calls</option>
              <option value="P">Puts</option>
              <option value="both">Calls and puts</option>
            </select>
            <select className={sel} value={minPremium} onChange={(e) => setMinPremium(Number(e.target.value))} aria-label="Minimum estimated premium">
              <option value={0}>Any premium</option>
              <option value={100_000}>$100k+</option>
              <option value={250_000}>$250k+</option>
              <option value={1_000_000}>$1M+ (whale)</option>
            </select>
            <select className={sel} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="premium">Largest premium</option>
              <option value="volOi">Highest volume / open interest</option>
              <option value="volAvg">Highest volume / own average</option>
              <option value="days">Fewest days left</option>
            </select>
          </div>
          {/* tabs40: on a phone each contract is a card (contract, premium, volume against open interest and its own
              average, why flagged), the first ten with "Show all"; the 12-column table scrolled both ways there. */}
          {rows.length > 0 && (
            <div className="mt-2 sm:hidden" data-phone-cards="big">
              <PhoneList first={10} total={rows.length} noun="contracts" className="space-y-2">
                {rows.map((r) => (
                  <li key={`${r.id}-${r.readAt}`} className="rounded-lg border border-border p-2 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span><span className="font-mono font-semibold">{r.symbol}</span> {strikeText(r.strike)} {r.type === "C" ? "call" : "put"}, {day(r.expiry)}</span>
                      <span className="shrink-0 text-right font-mono" title="Volume x mid x 100: an estimate, not traded value">{money(r.premium)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      Volume <span className="font-mono text-fg">{whole(r.volume)}</span>, <span className="font-mono text-fg">{times(r.volOi)}</span> open interest, <span className="font-mono text-fg">{times(r.volAvg)}</span> its own average; strike {fmtSignedPct(r.strikeVsSpot)} vs price; {r.daysLeft} days left
                    </p>
                    <p className="mt-0.5 text-xs">
                      <span className={r.flags.includes("whale") ? "font-semibold" : ""}>{r.flags.map((f) => BIG_FLAG_WORDS[f]).join(" · ")}</span>
                      <span className="text-muted">; last trade {r.side}; read {nyTime(Date.parse(r.readAt))}, Alpaca indicative</span>
                    </p>
                  </li>
                ))}
              </PhoneList>
            </div>
          )}
          {/* tabs39: up to 150 rows: the table scrolls in its own box (75% of the screen) with its header kept in view. */}
          <div className="mt-2 hidden max-h-[75vh] overflow-auto sm:block" tabIndex={0} aria-label="Big and unusual calls, scrolls">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-surface text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Contract</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Strike against the stock's price at the read (above the price is positive)">Strike vs price</th>
                  <th className="py-1 pr-2 text-right font-normal">Days left</th>
                  <th className="py-1 pr-2 text-right font-normal">Volume</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Previous day's open interest, from Alpaca's contracts list">Open interest</th>
                  <th className="py-1 pr-2 text-right font-normal">Vol / OI</th>
                  <th className="py-1 pr-2 text-right font-normal" title={`Mean daily volume over up to ${BIG_RULE.avgSessions} prior sessions, from daily option bars`}>Own average</th>
                  <th className="py-1 pr-2 text-right font-normal">Vol / average</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Volume x mid x 100 (the last price without a two-sided quote): an estimate, not traded value">Premium (est.)</th>
                  <th className="py-1 pr-2 font-normal" title="Where the last trade sat against the quote; a hint only, there is no trade tape">Last trade</th>
                  <th className="py-1 pr-2 font-normal">Why flagged</th>
                  <th className="py-1 pr-2 font-normal">Read</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.id}-${r.readAt}`} className="border-t border-border align-top">
                    <td className="py-1 pr-2">
                      <span className="font-mono">{r.symbol}</span> {strikeText(r.strike)} {r.type === "C" ? "call" : "put"}, {day(r.expiry)}
                    </td>
                    <td className="py-1 pr-2 text-right font-mono" title={`Price ${strikeText(r.spot)} at the read`}>{fmtSignedPct(r.strikeVsSpot)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{r.daysLeft}</td>
                    <td className="py-1 pr-2 text-right font-mono">{whole(r.volume)}</td>
                    <td className="py-1 pr-2 text-right font-mono" title={r.oiDate ? `As of ${day(r.oiDate)}` : "Not read"}>{whole(r.openInterest)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{times(r.volOi)}</td>
                    <td className="py-1 pr-2 text-right font-mono"><AvgCell r={r} avg={avgBy.get(r.symbol) ?? "not answered"} /></td>
                    <td className="py-1 pr-2 text-right font-mono">{times(r.volAvg)}</td>
                    <td className="py-1 pr-2 text-right font-mono" title={r.priceFrom === "last" ? "From the last price (no two-sided quote)" : "From the mid of the quote"}>{money(r.premium)}</td>
                    <td className="py-1 pr-2 text-xs">{r.side}</td>
                    <td className="py-1 pr-2">
                      <span className="flex flex-wrap gap-1">
                        {r.flags.map((f) => (
                          <Pill key={f} tone={f === "whale" ? "accent" : "muted"}>{BIG_FLAG_WORDS[f]}</Pill>
                        ))}
                      </span>
                    </td>
                    <td className="py-1 pr-2 text-xs text-muted" title={r.source}>
                      {nyTime(Date.parse(r.readAt))}, Alpaca indicative
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {latestDay && !rows.length && <p className="mt-2 text-sm text-muted">No contract meets these filters for {day(latestDay)}.</p>}
          <Fold summary="How these rows are found" hint="source, flags, budget and limits" className="mt-3" inset>
            <ul className="list-disc space-y-1 pl-5">
              <li>Source: Alpaca's free indicative option feed on the site's own key: each contract's volume for the day, an indicative bid and ask (derived from OPRA, not the consolidated quote), the last trade (15 minutes late) and the previous day's open interest. Nasdaq's chains, read before, refused the site on 2026-12-08 and are not asked again.</li>
              <li>Flags: volume at least {BIG_RULE.volOi}x open interest with at least {BIG_RULE.volOiMinVolume} contracts; at least {BIG_RULE.avgMultiple}x the contract's own mean daily volume over up to {BIG_RULE.avgSessions} prior sessions, with at least {BIG_RULE.avgMinVolume} contracts and {BIG_RULE.avgMinDays} sessions of history; estimated premium of $250k or more ($1M or more: whale).</li>
              <li>Own average: from Alpaca's daily option bars; a session without a trade counts as zero, counted from the contract's first bar in the window.</li>
              <li>Budget: up to {BIG_RULE.chainDays} days of expiries and strikes within {Math.round(BIG_RULE.band * 100)}% of the price; the most-traded underlyings first, a few a pass, each re-read at most every 2 hours while the market is open and once after the close.</li>
              <li>Context, not a call on direction: the options lean (calls) passed before costs only and did not pass after a 0.5% cost. No test is registered on these rows; none is used in any score. No advice, sizing or orders.</li>
            </ul>
          </Fold>
        </>
      )}
    </div>
  );
}
