// The strategy view on the prediction-market tabs (Kalshi, Polymarket, Both exchanges, Politics, Economy, Weather):
// a plain guide to the strategy families with what this site has tested and found, the market-quality board with
// the brief's filter, the H10 gap log, the groups that move together and the forward tests registered 2026-12-06.
// Nothing here places an order, sizes a stake or advises anyone.
import { CheapYesLine } from "@/components/cheap-yes-line";
import { cheapLimits, cheapRead } from "@/lib/algo23/cheap-line";
import { fmtSigned } from "@/components/ui/format";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadStrategy, type StrategyResult } from "@/lib/bets-strategy.functions";
import type { BoardRow, ForwardStatus, StrategyBoard } from "@/lib/bets-strategy.server";
import { QUALITY_FILTER, contractsText, type Stat, type Slope } from "@/lib/bets-strategy";
import { Panel, PanelHeader, PanelLink } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { InfoPop } from "@/components/ui/info-pop";
import { WideTable } from "@/components/ui/wide-table";
import { Skeleton } from "@/components/ui/states";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const HOURS: number[] = [6, 24, 72];

const et = (iso: string | null | undefined) => {
  if (!iso) return "–";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "–";
  return `${new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET`;
};
const cents = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}¢`);
const dollars = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${Math.round(x)}`);
const hoursText = (h: number | null) => (h == null ? "–" : h < 48 ? `${Math.max(0, Math.round(h))}h` : `${Math.round(h / 24)}d`);
const signed = (x: number | null | undefined, unit = "¢", scale = 100, d = 1) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x * scale, d, unit));
const tText = (s: Stat | Slope) => (s.t == null ? "" : ` (t ${s.t.toFixed(1)})`);

/** The strategy families of the owner's research doc. Grades use the doc's scale; this site's own result outranks the grade. */
const FAMILIES: Array<{ id: string; name: string; idea: string; grade: string; gradeWhy: string }> = [
  { id: "make", name: "Make, don't take", idea: "Leave a resting order and let others cross the spread, instead of paying it.", grade: "B", gradeWhy: "a working paper on Kalshi's own fills (Bürgi, Deng and Whelan)" },
  { id: "longshots", name: "Avoid long shots", idea: "Very cheap contracts tend to come true less often than their price says.", grade: "A", gradeWhy: "the favourite-longshot lean is long documented in betting markets; on Kalshi only a working paper" },
  { id: "arbitrage", name: "Arbitrage", idea: "Prices that cannot all be right lock in money whatever happens, after fees.", grade: "B", gradeWhy: "working papers on Polymarket and cross-exchange gaps" },
  { id: "model", name: "Model against market", idea: "Trade only where a tested forecast disagrees with the price by more than the fee.", grade: "C", gradeWhy: "practitioner convention" },
  { id: "flow", name: "Follow informed flow", idea: "Large one-sided trades may come from people who know more.", grade: "B", gradeWhy: "vendor and working-paper studies of Polymarket accounts" },
  { id: "cross", name: "Cross-exchange lead", idea: "One exchange may move first and the other follow.", grade: "B", gradeWhy: "working papers comparing the two exchanges" },
];

function stateWord(state: string) {
  return state === "passed" ? "Passed" : state === "did not pass" ? "Did not pass" : state === "too few to tell" ? "Too few to tell" : "Filling in";
}

function ForwardLine({ forward }: { forward: ForwardStatus | null }) {
  if (!forward) return <p className="text-muted">The forward tests' figures are worked out every three hours once the collector has stored quotes; none are stored yet.</p>;
  const { lead, flow, mm } = forward;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Stored since {forward.since ?? "–"}: {forward.ticks.toLocaleString("en-US")} quotes and {forward.trades.toLocaleString("en-US")} trades. Worked out {et(forward.at)}.</p>
      <div>
        <p className="font-medium">Which exchange moves first? <span className="font-normal text-muted">· {stateWord(lead.state)}</span></p>
        <p className="text-muted">{lead.intervals.toLocaleString("en-US")} intervals over {lead.pairs} pairs (needs 2,000 over 30). Kalshi's next move against Polymarket's last: slope {lead.polyLeads.slope == null ? "–" : lead.polyLeads.slope.toFixed(2)}{tText(lead.polyLeads)}; the other way: {lead.kalshiLeads.slope == null ? "–" : lead.kalshiLeads.slope.toFixed(2)}{tText(lead.kalshiLeads)}. {lead.finding}</p>
      </div>
      <div>
        <p className="font-medium">Do large one-sided trades point the way? <span className="font-normal text-muted">· {stateWord(flow.state)}</span></p>
        <p className="text-muted">{flow.events} events in {flow.markets} markets (needs 200 in 30). Move two hours on, in the flow's direction: {signed(flow.move.mean)}{tText(flow.move)}; after the spread and fees: {signed(flow.afterCost.mean)}{tText(flow.afterCost)}.</p>
      </div>
      <div>
        <p className="font-medium">Paper market making, filled by the public tape <span className="font-normal text-muted">· {stateWord(mm.state)}</span></p>
        <p className="text-muted">{mm.fills} paper fills ({mm.bySide.bought} bids, {mm.bySide.sold} offers); {mm.why} Result per contract held to settlement, after the maker fee: {signed(mm.all.mean)}{tText(mm.all)}.</p>
        <p className="mt-1 text-xs text-muted">This fill rule flatters: it assumes the paper order was there with its size available, that nobody reacted to it and that it was never cancelled. A real resting order waits behind others at its price and is filled more often just before the price moves against it.</p>
      </div>
    </div>
  );
}

/** tabs24: a phone draws this many market cards first (each card is about 200 px), then "Show all". */
export const QUALITY_PHONE_ROWS = 12;

function QualityTable({ rows, showVenue }: { rows: BoardRow[]; showVenue: boolean }) {
  // tabs24: on a phone the 60 market cards made every Record view 4.5 to 7 times as tall as on a computer (econ/record
  // 13,547 px against 1,909, politics/record 13,810 against 2,111, live check after tabs23); the first 12 show there.
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="px-4 py-3 text-sm text-muted">No stored market meets this view right now.</p>;
  return (
    <>
    // A wide table (round 2, 2026-12-07): phone cards, the market name held in view while the figures scroll, and a
    // column that says the same on every row (often "untested: …" in Model edge) said once above the table.
    <WideTable full className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">Market</th>
            <th className="px-2 py-2 font-medium text-right">Bid / ask</th>
            <th className="px-2 py-2 font-medium text-right">Spread <InfoPop label="What the spread is">Ask less bid.</InfoPop></th>
            <th className="px-2 py-2 font-medium text-right">Round trip, fees in <InfoPop label="What round trip means">Buying at the ask and selling at the bid, with a one-contract taker fee each way.</InfoPop></th>
            <th className="px-2 py-2 font-medium text-right">Depth <InfoPop label="What depth means">Contracts standing at the best bid and ask, where the listing publishes them.</InfoPop></th>
            <th className="px-2 py-2 font-medium text-right">Traded, last 24 h</th>
            <th className="px-2 py-2 font-medium text-right">Closes in</th>
            <th className="px-2 py-2 font-medium">Settles by</th>
            <th className="px-2 py-2 font-medium">Warnings</th>
            <th className="px-4 py-2 font-medium text-right">Model edge</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.venue}|${r.id}`} className={`border-t border-border align-top ${i >= QUALITY_PHONE_ROWS && !all ? "phone-cut" : ""}`}>
              <td className="max-w-[300px] px-4 py-2">
                {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="row-title font-medium hover:text-primary hover:underline">{r.event}</a> : <span className="font-medium">{r.event}</span>}
                <span className="block text-xs text-muted">{r.outcome !== r.event ? `${r.outcome} · ` : ""}{showVenue ? `${VENUE[r.venue] ?? r.venue} · ` : ""}seen at {et(r.seenAt)}, may be gone</span>
              </td>
              <td className="px-2 py-2 font-mono text-xs text-right">{cents(r.bid)} / {cents(r.ask)}</td>
              <td className={`px-2 py-2 font-mono text-xs ${r.quality.spreadC != null && r.quality.spreadC >= QUALITY_FILTER.minSpreadC && r.quality.spreadC <= QUALITY_FILTER.maxSpreadC ? "" : "text-muted"} text-right`}>{r.quality.spreadC == null ? <span className="font-sans" title={ONE_SIDED_TITLE}>one-sided</span> : `${r.quality.spreadC}¢`}</td>
              <td className="px-2 py-2 font-mono text-xs text-right">{r.quality.roundTripC == null ? <span className="font-sans text-muted" title={ONE_SIDED_TITLE}>one-sided</span> : `${r.quality.roundTripC}¢`}</td>
              <td className="px-2 py-2 font-mono text-xs text-right">{r.quality.depthBid == null && r.quality.depthAsk == null ? <span className="font-sans text-muted">{r.venue === "polymarket" ? "not in listing" : "–"}</span> : `${contractsText(r.quality.depthBid)} / ${contractsText(r.quality.depthAsk)} contracts`}</td>
              <td className="px-2 py-2 font-mono text-xs text-right">{r.quality.dayDollarsApprox ? "≈" : ""}{dollars(r.quality.dayDollars)}</td>
              <td className="px-2 py-2 font-mono text-xs text-right">{hoursText(r.quality.hoursToClose)}</td>
              <td className="max-w-[160px] px-2 py-2 text-xs">{r.quality.settles || <span className="text-muted">not named</span>}</td>
              <td className="max-w-[180px] px-2 py-2 text-xs">{r.flags.length ? r.flags.map((f) => <span key={f.text} className={`mb-0.5 block ${f.kind === "jump" ? "text-down" : ""}`}>{f.text}</span>) : <span className="text-muted">none</span>}</td>
              <td className="max-w-[220px] px-4 py-2 text-xs text-right">
                {r.edge.state === "tested" ? (
                  <span>
                    {r.edge.source}: {Math.round((r.edge.side === "yes" ? r.edge.chance : 1 - r.edge.chance) * 100)} in 100 for "{r.edge.side}" at {cents(r.edge.price)}; after the fee {signed(r.edge.edge)}
                    <CheapYesLine venue={r.venue} side={r.edge.side} price={r.edge.price} />
                  </span>
                ) : (
                  <span className="text-muted">untested: {r.edge.note}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </WideTable>
    {rows.length > QUALITY_PHONE_ROWS && (
      <button type="button" className="min-h-11 px-4 text-xs text-primary hover:underline sm:hidden" onClick={() => setAll((a) => !a)} data-show-first>
        {all ? "Show fewer" : `Show all ${rows.length.toLocaleString("en-US")} markets`}
      </button>
    )}
    </>
  );
}

function H10Block({ board }: { board: StrategyBoard }) {
  const t = board.h10;
  const KIND: Record<string, string> = { cross: "Matched questions on both exchanges, not each confirmed as one bet", ladder: "Ladder rungs out of order", field: "One-winner field, bids over $1", "field-yes": "One-winner field, asks under $1", deadline: "Nested deadlines", threshold: "Thresholds out of order", "field-no": "One-winner field, against all" };
  return (
    <div className="space-y-2">
      <p>
        Buying "yes" and "no" on one market always costs a dollar plus the spread, because one book serves both sides, so the scanner never lists that. What it looks for is prices on different markets that cannot all be right: the same bet on both exchanges (paired only when every word of the question and outcome agrees, with both sets of rules shown and a warning that they may still differ), ladders and deadlines out of order, and one-winner fields whose prices add away from a dollar. Fields count only where the exchange marks exactly one winner; the looser grouping used for display is never used for money. Every price is the ask that can actually be taken, with the size standing there and both exchanges' fees counted. Each sighting is labelled "seen at &lt;time&gt;, may be gone": the books move between reads. The live scan is the price-gap fold on this tab.
      </p>
      {t && t.rows.length ? (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Kind</th>
                <th className="px-2 py-2 font-medium text-right">Spells</th>
                <th className="px-2 py-2 font-medium text-right">Seen at one check only</th>
                <th className="px-2 py-2 font-medium text-right">Median open</th>
                <th className="px-2 py-2 font-medium text-right">90th pct</th>
                <th className="px-2 py-2 font-medium text-right">Longest</th>
                <th className="px-4 py-2 font-medium text-right">Dollars left over, median / total</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {t.rows.map((r) => (
                <tr key={r.kind} className="border-t border-border">
                  <td className="px-4 py-1.5 font-sans">{KIND[r.kind] ?? r.kind}</td>
                  <td className="px-2 py-1.5 text-right">{r.spells}</td>
                  <td className="px-2 py-1.5 text-right">{r.seenOnce}</td>
                  <td className="px-2 py-1.5 text-right">{r.medianMinutes == null ? "–" : `${Math.round(r.medianMinutes)} min`}</td>
                  <td className="px-2 py-1.5 text-right">{r.p90Minutes == null ? "–" : `${Math.round(r.p90Minutes)} min`}</td>
                  <td className="px-2 py-1.5 text-right">{r.longestMinutes == null ? "–" : `${Math.round(r.longestMinutes)} min`}</td>
                  <td className="px-4 py-1.5 text-right">{r.medianProfit == null ? "–" : `$${r.medianProfit.toFixed(2)}`} / ${r.totalProfit.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted">No spell has been logged yet. The log began on 6 December 2026; earlier gaps kept only their latest spell, so how long they lasted is not known.</p>
      )}
      {t ? <p className="text-xs text-muted">{t.checks.toLocaleString("en-US")} checks since {t.since ?? "the log began"}; {t.checksWithAny.toLocaleString("en-US")} found at least one gap that locked in money after fees. A spell ends when a gap is not seen for 50 minutes. Checks are about a quarter hour apart, so a gap that opens and closes between them is never seen. Register entry 2026-12-06-h10-gap-sightings: descriptive, no pass or fail.</p> : null}
    </div>
  );
}

/**
 * The strategy view for one bets tab. `venue` keeps it to one exchange; `tab` to one subject. `onOpenTests` takes the
 * reader to the Tests tab when the page that holds this view can switch tabs.
 */

/** tabs14: a book with no bid or no ask has no spread and no round trip; the row says so instead of a dash. */
const ONE_SIDED_TITLE = "No two-sided book: no bid, no ask, or the two cross, so there is no spread and no price to sell back at.";
export function BetsStrategy({ venue, tab, onOpenTests }: { venue?: "kalshi" | "polymarket"; tab?: "politics" | "economy" | "weather"; onOpenTests?: () => void }) {
  const fetchStrategy = useServerFn(loadStrategy);
  const [quality, setQuality] = useState(false);
  const [hours, setHours] = useState(24);
  const [data, setData] = useState<StrategyResult | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fetchStrategy({ data: { venue, tab, quality, hours } })
      .then((d) => live && setData(d))
      .catch(() => live && setData({ failed: "The strategy view could not be read just now." }))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [fetchStrategy, venue, tab, quality, hours]);
  const board = data && "board" in data ? data.board : null;
  const findings = data && "findings" in data ? data.findings : [];
  const said = (id: string) => findings.find((f) => f.id === id)?.said ?? "";
  const fw = board?.forward ?? null;
  const tested: Record<string, string> = {
    make: `Resting orders on Kalshi (2 Dec, fills since May 2025): ${said("2026-12-02-kalshi-longshot-fills") || "–"} H9, a new dated split of the same fills (6 Dec): ${said("2026-12-06-h9-maker-taker-split") || "–"} It reads the same archive, so it is not independent, and the 2 December verdict stands. Paper market making on live tapes: ${fw ? stateWord(fw.mm.state).toLowerCase() : "starting"}.`,
    longshots: `Cheap Yes bought at the asking price, read once on 30 December: ${cheapRead.bets} bets on each exchange, asked about ${Math.round(cheapRead.kalshi.asked)}¢ on Kalshi and ${Math.round(cheapRead.polymarket.asked)}¢ on Polymarket, came true ${Math.round(cheapRead.kalshi.came)}% and ${Math.round(cheapRead.polymarket.came)}% of the time. ${cheapLimits} The 2 December test: the lean was there before April 2025 and gone or reversed after. How often bets at each price came true: ${said("2026-12-02-archive-calibration-atlas") || "–"}`,
    arbitrage: "Display only, below and in the price-gap fold. How often such gaps appear and how long they last is being logged from 6 December (H10, no pass or fail).",
    model: `A model edge is shown only where an outside source has passed the site's forward record${board?.usableSources.length ? ` (${board.usableSources.join(", ")})` : "; none has yet, so every edge reads 'untested'"}. Buying the likelier side a day out: ${said("2026-11-30-likelier-side") || "–"} Kinds of bet that looked mispriced early: ${said("2026-12-02-archive-discover-confirm") || "–"}`,
    flow: `Not tested on history: no trade tape was stored. A forward test of large one-sided trades started 6 December: ${fw ? stateWord(fw.flow.state).toLowerCase() : "starting"}.`,
    cross: `Not testable on stored history: the site kept one price a day, and Kalshi's could be hours older than Polymarket's, which alone would make Polymarket look first. A forward test reading both at once started 6 December: ${fw ? stateWord(fw.lead.state).toLowerCase() : "starting"}.`,
  };
  const where = tab ? { politics: "politics", economy: "economy", weather: "weather" }[tab] : venue ? VENUE[venue] : "both exchanges";
  return (
    <Panel label="Strategy view">
      <PanelHeader eyebrow="Strategy view" title="What has been tested, and how each market looks">
        The plain facts of each market ({where}), and what the site's tests found. Read-only: no orders, no stakes, no advice.
      </PanelHeader>
      <div className="space-y-3 px-4 py-4 sm:px-5">
        {data && "failed" in data ? <p className="text-sm text-down">{data.failed}</p> : null}
        <div className="rounded-xl border border-border">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-sm">
            <span className="font-medium">Market quality</span>
            <button type="button" aria-pressed={quality} onClick={() => setQuality((q) => !q)} className={`min-h-11 rounded-lg border px-3 ${quality ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`}>
              {quality ? "Showing only 3-8¢ spread, $1K+ a day, named settlement" : "Show only 3-8¢ spread, $1K+ a day, named settlement"}
            </button>
            <label className="ml-auto flex items-center gap-1 text-muted">
              Warn when news is due within
              <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="min-h-11 rounded-lg border border-border bg-bg px-2 text-fg">
                {HOURS.map((h) => <option key={h} value={h}>{h} hours</option>)}
              </select>
            </label>
          </div>
          {loading && !board ? <Skeleton rows={6} label="Loading the stored markets" /> : board ? <QualityTable rows={board.rows} showVenue={!venue} /> : null}
          {board ? (
            <Fold summary="How this table works" hint="what is counted and what the warnings mean" className="border-t border-border">
            <p className="text-xs text-muted">
              The {board.looked.toLocaleString("en-US")} most traded stored markets here{tab ? " on this subject" : ""}, {board.passing.toLocaleString("en-US")} of which pass the filter; up to 60 shown, most traded first. Prices as stored at the last refresh (newest {et(board.asOf)}); any may be gone. "Traded, last 24 h" is dollars over the last 24 hours (not since midnight); Kalshi counts contracts, so its figure (≈) is contracts times price. Depth is the contracts standing at the best bid and ask; Polymarket's listing does not publish it. A warning marks a scheduled release (the Fed's statement, weekly jobless claims) or the market's own close inside the chosen window, or a move of 10 points or more today: times when a resting order is most likely to be filled just before the price moves against it. The model edge is the outside source's chance less the price and the fee, shown only for a source that has passed the forward record.
            </p>
            </Fold>
          ) : null}
        </div>

        {board && board.groups.length ? (
          <Fold inset summary="Questions that move together" hint={`${board.groups.length} groups`}>
            <p className="mb-2 text-muted">Bets in one group answer to the same news: the Fed's months, one election, one city's weather. Holding several is one bet several times over, not several bets.</p>
            <ul className="space-y-1.5">
              {board.groups.map((g) => (
                <li key={g.label}>
                  <span className="font-medium">{g.label}</span> <span className="text-muted">· {g.questions} questions on {g.venues.map((v) => VENUE[v] ?? v).join(" and ")}</span>
                  <span className="block text-xs text-muted">{g.examples.join(" · ")}</span>
                </li>
              ))}
            </ul>
          </Fold>
        ) : null}

        {/* Owner 2026-12-07: research folds into one closed fold at the foot of the panel; nothing inside is changed. */}
        <Fold inset summary="Research behind this tab" hint="strategy guide, arbitrage log, forward tests">
          <div className="space-y-3">
        <Fold inset summary="Strategy guide: six families, the evidence behind each, and what this site found" hint="The site's own test outranks the grade.">
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Family</th>
                  <th className="px-2 py-2 font-medium">Evidence grade</th>
                  <th className="px-4 py-2 font-medium">What this site tested and found</th>
                </tr>
              </thead>
              <tbody>
                {FAMILIES.map((f) => (
                  <tr key={f.id} className="border-t border-border align-top">
                    <td className="px-4 py-2"><span className="font-medium">{f.name}</span><span className="block text-xs text-muted">{f.idea}</span></td>
                    <td className="px-2 py-2"><span className="font-mono">{f.grade}</span><span className="block text-xs text-muted">{f.gradeWhy}</span></td>
                    <td className="px-4 py-2 text-xs">{loading && !board ? "Loading…" : tested[f.id]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 space-y-2 text-xs text-muted">
            <p>What the grades mean: A, peer-reviewed with a large sample; B, a working paper or a vendor that shows its data and method; C, practitioner convention untested here. This site set the grade on each row; its own test result beside it counts for more.</p>
            <p>From outside reading, not measured by this site: on Kalshi, people who took the price on offer lost about 32% on average and people whose own offers were taken lost about 10%, over more than 300,000 contracts (<a className="text-primary hover:underline" href="https://cepr.org/voxeu/columns/economics-kalshi-prediction-market" target="_blank" rel="noreferrer">Bürgi, Deng and Whelan, CESifo Working Paper 12122, 2025</a>).</p>
            <p>The arithmetic for one contract: expected profit = q − p − fee, where q is the chance the outcome happens, p the price paid and fee the exchange's fee. It is only as good as q, and this site shows a q only from a source that has passed its forward record. Kalshi's taker fee is 0.07 × p × (1 − p) per contract, rounded up to the cent on each order (2¢ on one contract at 50¢); makers pay nothing except on series Kalshi designates, at 0.0175 × p × (1 − p). Polymarket charges what each market's own listing states, on the same p × (1 − p) shape; many list none.</p>
          </div>
          {onOpenTests ? (
            <div className="-mx-4 -mb-3 mt-3">
              <PanelLink onClick={onOpenTests}>Every test, its register entry and all its figures, on the Tests tab</PanelLink>
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted">Every test named here, with its register entry and all its figures, is on the Tests tab.</p>
          )}
        </Fold>

        {board ? (
          <Fold inset summary="Arbitrage: how often prices lock in money, and for how long (H10)" hint={board.h10 && board.h10.rows.length ? `${board.h10.rows.reduce((a, r) => a + r.spells, 0)} spells logged` : "log started 6 Dec"}>
            <H10Block board={board} />
          </Fold>
        ) : null}

        {board ? (
          <Fold inset summary="Forward tests registered 6 December 2026" hint="written down before any data was read">
            <ForwardLine forward={board.forward} />
            <p className="mt-3 text-xs text-muted">Register entries 2026-12-06-cross-venue-lead-lag, 2026-12-06-large-trade-imbalance and 2026-12-06-paper-market-making. Each was written down before its first quote was stored, with its bar, its placebo and its judging date (2027-06-30 at the latest); the four pass-or-fail strategy tests of that day are corrected together for multiple testing. Paper only: nothing is ever placed.</p>
          </Fold>
        ) : null}
          </div>
        </Fold>
      </div>
    </Panel>
  );
}
