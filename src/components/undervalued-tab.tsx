// The Undervalued tab (value1, 2026-12-14; owner: "a undervalued stocks tab that lists undervalued stocks when factoring
// in all indicators", "buying signals and indicators that are easy to read", "You need To clearly indicate if something is
// a buy or not"). One stored list (src/lib/value/view.server.ts), ranked by one value score (src/lib/value/score.ts), each
// row with one verdict, BUY or NOT A BUY, and its reason (src/lib/value/view.ts valueVerdict). Every figure carries its
// date and source on hover, and a missing figure says why. The score and the verdict are not tested yet: a forward
// record is registered (2026-12-14-value1-value-score-forward) and the page says so on one small line.
import { LaggardMark } from "@/components/laggard-mark";
import { TabLead } from "@/components/ui/tab-lead";
import { valueLead } from "@/lib/tab-leads";
import { SinceCall } from "@/components/since-call";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { EarningsCell, useNextEarnings } from "@/components/ui/earnings-cell";
import { Range52Cell, useRange52 } from "@/components/ui/range52-cell";
import type { Range52For } from "@/lib/range52.functions";
import type { EarningsFor } from "@/lib/next-earnings.functions";
import { useServerFn } from "@tanstack/react-start";
import { loadValue, loadValueForSymbol, type PastTest, type ValueFor, type ValuePrevious, type ValueListRow, type ValueLoad, type ValueQuery, type Verdict } from "@/lib/value/value.functions";
import { CAP_BANDS, CONTEXT_EMPTY, DEFAULT_QUERY, NEAR_BANDS, PRICE_BANDS, SOURCES, insiderEmpty, rankMove, shortWhy, sparseHidden, type ColumnKey } from "@/lib/value/view";
import { METHOD_WORDS, VALUE_ID, YIELD_KEYS, YIELD_WORDS, type Fig } from "@/lib/value/score";
import { marketHref } from "@/lib/market-address";
import { signedMinus } from "@/lib/signed-text";
import { ratingWords, verdictNote, verdictWord } from "@/lib/rating-words";
import { ratingEvidence, valueCoverageClause } from "@/lib/rating-evidence";
import { lineageNote } from "@/lib/lineage";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { UntestedTag } from "@/components/uiux9/untested-tag";
import { quietUntested } from "@/lib/uiux9/lead";

// tabs20 item 1 (learn5 hand-over): the value score's top fifth reads plain BUY only once its own forward record passes
// (rating-words.ts, board stocks-value); until then "LEANS UP", "not a proven edge".
const VALUE_WORDS = ratingWords("stocks-value", "buy");

const NOT_TESTED = `Not tested yet: the score and the BUY / NOT A BUY verdict have a forward record (${VALUE_ID}) judged on 2028-06-30 or at 18 monthly lists. Ranked cheap on these measures; not an order and not advice.`;
/** The one small test line: "not tested yet" until the forward test is judged, then its verdict (register display rule). */
const testLine = (t: { due: boolean; headline: string } | null | undefined) => (t?.due ? `${t.headline} (${VALUE_ID}). Ranked cheap on these measures; not an order and not advice.` : NOT_TESTED);
const n0 = (x: number) => x.toLocaleString("en-US");
const x1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : `${x.toFixed(1)}×`);
// pipeline4 display spec: the true minus and no sign on a zero ("-0.0%" Accruals and "-12.1%" on the live tab, 2026-12-19).
const pc = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? null : `${signedMinus(x * 100, d, { plus: false })}%`);
const sgn = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? null : `${signedMinus(x * 100, d)}%`);
const bn = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(x >= 1e11 ? 0 : 1)}B` : `$${(x / 1e6).toFixed(0)}M`);
const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}K` : `$${x.toFixed(0)}`);

/** A figure, or a dash that says why on hover. */
function F({ f, show, title }: { f: Fig; show: (v: number) => string | null; title: string }) {
  if (f.value == null) return <span className="text-muted" title={`No figure: ${f.why ?? "not on file"}`}>{shortWhy(f.why) ?? "–"}</span>;
  return <span title={title}>{show(f.value) ?? "–"}</span>;
}
const Dash = ({ why }: { why: string }) => <span className="text-muted" title={`No figure: ${why}`}>–</span>;

export function VerdictBadge({ v, big = false }: { v: Verdict; big?: boolean }) {
  // uiux9 item 2: a buy on the untested value ranking reads quieter (no fill) and carries the one Untested tag; once its
  // forward record passes (VALUE_WORDS.proven) it keeps the full look. Same verdict and words.
  const quiet = quietUntested(v.buy, VALUE_WORDS.proven);
  return (
    <span className="inline-flex flex-col">
      <span
        data-testid="value-verdict"
        title={v.buy ? `${v.line} ${ratingEvidence("stocks-value", "buy").line}` : v.line}
        data-evidence={v.buy ? "" : undefined}
        data-proven={v.buy ? (VALUE_WORDS.proven ? "1" : "0") : undefined}
        data-quiet={quiet ? "untested" : undefined}
        className={`inline-flex w-fit items-center gap-1 rounded-md border px-2 py-0.5 ${quiet ? "font-medium" : "font-semibold"} ${big ? "text-sm" : "text-xs"} ${v.buy ? (quiet ? "border-up/40 text-up" : "border-up/50 bg-up/10 text-up") : "border-border text-muted"}`}
      >
        <span aria-hidden="true">{v.buy ? "▲" : "○"}</span>
        {v.buy ? VALUE_WORDS.word : "NOT A BUY"}
      </span>
      {quiet ? <UntestedTag big={big} /> : null}
    </span>
  );
}
const reasonText = (v: Verdict) => (v.buy ? `top fifth, quality passes${VALUE_WORDS.note ? `; ${VALUE_WORDS.note}` : ""}` : v.reason);

function tierCell(r: ValueListRow) {
  const label = r.quality.tier === "passes" ? "quality passes" : r.quality.tier === "trap" ? "value trap risk" : "quality unclear";
  return <span className={r.quality.tier === "passes" ? "text-up" : r.quality.tier === "trap" ? "text-down" : "text-muted"} title={r.quality.why.join("; ")}>{label}</span>;
}

function secTitle(r: ValueListRow, what: string) {
  return `${what}. Twelve months to ${r.asOf.ttmEnd ?? "–"} (${r.asOf.basis ?? "–"}), balance sheet ${r.asOf.balanceEnd ?? "–"}, filed ${r.asOf.filed ?? "–"}; source: ${SOURCES.sec}, read ${r.asOf.secRead?.slice(0, 10) ?? "–"}. Price: the ${r.day} close.${r.asOf.debtNotFiled ? " No debt figure filed: counted as none." : ""}${r.asOf.sharesNote ? ` Shares: ${r.asOf.sharesNote}.` : ""}`;
}

type Col = { key: ColumnKey | null; label: string; title: string; cell: (r: ValueListRow) => ReactNode; group: string };

// tabs23: when each row's company next reports (one read for the page's rows); a BUY just before a report carries a gap
// risk its value score does not see.
const Earnings = createContext<EarningsFor | null | undefined>(undefined);
function NextReport({ symbol }: { symbol: string }) {
  return <EarningsCell got={useContext(Earnings)} symbol={symbol} />;
}
// tabs24: where each row's close sits in its 52-week range (one read for the page's rows): a cheap stock at its low is
// a different buy from one at its high.
const Range52s = createContext<Range52For | null | undefined>(undefined);
function Place52({ symbol, day }: { symbol: string; day: string }) {
  return <Range52Cell got={useContext(Range52s)} symbol={symbol} day={day} />;
}
// tabs27: each row's rank against the previous session's list, so a stock that has just become cheap stands out.
const Previous = createContext<ValuePrevious | null | undefined>(undefined);
function RankMove({ r }: { r: ValueListRow }) {
  const m = rankMove(r, useContext(Previous));
  if (!m) return <Dash why="no earlier session's list has been kept yet; the first comparison comes with the next session's list" />;
  if (m.move == null) return <span title={m.title}>new</span>;
  return (
    <span title={m.title}>
      {m.move === 0 ? <span className="text-muted">same</span> : m.move > 0 ? `▲ ${n0(m.move)}` : `▼ ${n0(-m.move)}`}
      {m.turned && <span className="block text-[11px] text-muted">{m.turned === "buy" ? `new ${VALUE_WORDS.word}` : `was ${VALUE_WORDS.word}`}</span>}
    </span>
  );
}
const COLS: Col[] = [
  { key: "verdict", group: "", label: "Verdict", title: `${VALUE_WORDS.word}: in the top fifth of the list, quality passes and no Sell signal. Otherwise NOT A BUY with the reason. ${VALUE_WORDS.proven ? "" : "Not a proven edge: its forward record is still running."}`, cell: (r) => <span className="flex flex-col gap-0.5"><VerdictBadge v={r.verdict} /><span className="text-[11px] text-muted" title={r.verdict.line}>{reasonText(r.verdict)}</span></span> },
  { key: "rank", group: "", label: "#", title: "The list's own order: quality passes, then unclear, then value trap risk; within each, value score high to low", cell: (r) => r.rank },
  { key: null, group: "", label: "Since last list", title: "Places moved up or down the list since the previous session's list; a change of quality tier moves a stock as well as its score", cell: (r) => <RankMove r={r} /> },
  { key: null, group: "", label: "Stock", title: "Opens the stock's page", cell: (r) => <><a className="font-medium hover:underline" href={marketHref(r.s, "equity")} title={r.n}>{r.s}<span className="ml-1 hidden font-normal text-muted xl:inline">{r.n.slice(0, 24)}</span></a><LaggardMark symbol={r.s} /></> },
  { key: "score", group: "Score", label: "Value score", title: "Valuation plus the momentum tilt, 0 to 100 (higher = cheaper on these measures). Not tested yet.", cell: (r) => <span title={`Valuation ${r.valuation}, tilt ${r.tilt > 0 ? "+" : ""}${r.tilt}`}>{r.score.toFixed(1)}</span> },
  // tabs21: under the close the score was worked on, the price now and the move since, once the stream has a newer print.
  { key: "close", group: "", label: "Price", title: "The session close the score was worked on; under it, the price now and the move since when the stream has a newer print", cell: (r) => <><span title={`The ${r.day} close; source: ${SOURCES.close}`}>${r.close.toFixed(2)}</span><SinceCall symbol={r.s} kind="equity" close={r.close} day={r.day} compact /></> },
  { key: null, group: "", label: "Next report", title: "When the company next reports earnings, from the dates the site stores (the catalysts store: Alpha Vantage's earnings calendar since Nasdaq refused the site on 2026-12-08); ~ an expected date, bold inside a week, amber when the date was read more than 3 days ago", cell: (r) => <NextReport symbol={r.s} /> },
  { key: null, group: "", label: "52-week place", title: "Where the close sits between the lowest (0%) and highest (100%) daily close of the last 52 weeks, from the Screener's stored rows; red near the low (10% or under), green near the high (90% or over)", cell: (r) => <Place52 symbol={r.s} day={r.day} /> },
  { key: "marketValue", group: "", label: "Mkt value", title: "Close times the filed share count (split adjusted)", cell: (r) => <span title={secTitle(r, "Market value")}>{bn(r.marketValue)}</span> },
  { key: null, group: "", label: "Sector", title: "Nasdaq's sector for the listing", cell: (r) => <span className="text-muted">{r.sector || "–"}</span> },
  { key: "pe", group: "Valuation", label: "P/E", title: "Price over twelve months' earnings", cell: (r) => <F f={r.ratios.pe} show={(v) => v.toFixed(1)} title={secTitle(r, "P/E")} /> },
  { key: "forwardPe", group: "Valuation", label: "Fwd P/E", title: "Price over analysts' fiscal-year forecast (shown, not scored)", cell: (r) => <F f={r.ratios.forwardPe} show={(v) => v.toFixed(1)} title={`Forecast stored ${r.asOf.forecastDay ?? "–"}; source: ${SOURCES.forecast}`} /> },
  { key: "evEbit", group: "Valuation", label: "EV/EBIT", title: "Enterprise value over twelve months' operating profit", cell: (r) => <F f={r.ratios.evEbit} show={(v) => v.toFixed(1)} title={secTitle(r, "EV/EBIT")} /> },
  { key: "evSales", group: "Valuation", label: "EV/sales", title: "Enterprise value over twelve months' revenue", cell: (r) => <F f={r.ratios.evSales} show={(v) => v.toFixed(2)} title={secTitle(r, "EV/sales")} /> },
  { key: "pb", group: "Valuation", label: "P/B", title: "Market value over book value", cell: (r) => <F f={r.ratios.pb} show={(v) => v.toFixed(2)} title={secTitle(r, "Price/book")} /> },
  { key: "fcfYield", group: "Valuation", label: "FCF yield", title: "Twelve months' free cash flow over market value", cell: (r) => <F f={r.ratios.fcfYield} show={(v) => pc(v)} title={secTitle(r, "Free-cash-flow yield")} /> },
  { key: "peg", group: "Valuation", label: "PEG", title: "P/E over three-year profit growth in percent (shown, not scored)", cell: (r) => <F f={r.ratios.peg} show={(v) => v.toFixed(2)} title={secTitle(r, "PEG")} /> },
  { key: "dividendYield", group: "Valuation", label: "Div yield", title: "Trailing dividend yield (shown, not scored)", cell: (r) => <F f={r.ratios.dividendYield} show={(v) => pc(v, 2)} title={`As of ${r.asOf.dividendDay ?? "–"}; source: ${SOURCES.dividend}`} /> },
  { key: null, group: "Valuation", label: "vs sector / own", title: "The yields' percentiles against the sector (100 = cheapest) and against the stock's own last five fiscal year ends", cell: (r) => <span title={YIELD_KEYS.map((k) => `${YIELD_WORDS[k].label}: sector ${r.sectorPct[k] ?? "–"}${r.peers[k] === "all" ? " (all stocks: under 10 sector peers)" : ""}, own ${r.ownPct[k] ?? "–"}`).join("\n") + (r.ownWhy ? `\nOwn history: ${r.ownWhy}` : "")}>{r.valuation.toFixed(0)}{Object.keys(r.ownPct).length ? "" : <span className="text-muted"> *</span>}</span> },
  { key: "fscore", group: "Quality", label: "F-score", title: "Piotroski F-score, 0 to 9", cell: (r) => <F f={r.quality.fscore} show={(v) => `${v}/9`} title={secTitle(r, "Piotroski F-score")} /> },
  { key: "altmanZ", group: "Quality", label: "Altman Z", title: "Altman Z (1968); under 1.81 = distress. Not used for Finance.", cell: (r) => <F f={r.quality.altmanZ} show={(v) => v.toFixed(2)} title={secTitle(r, "Altman Z")} /> },
  { key: "interestCover", group: "Quality", label: "Int. cover", title: "Operating profit over interest paid", cell: (r) => <F f={r.quality.interestCover} show={(v) => x1(v)} title={secTitle(r, "Interest cover")} /> },
  { key: "accruals", group: "Quality", label: "Accruals", title: "Net income less operating cash flow, over assets (lower is better)", cell: (r) => <F f={r.quality.accruals} show={(v) => pc(v)} title={secTitle(r, "Accruals")} /> },
  { key: "dilution3y", group: "Quality", label: "3-yr dilution", title: "Change in the share count over about three years", cell: (r) => <F f={r.quality.dilution3y} show={(v) => sgn(v)} title={secTitle(r, "Share count change, three years")} /> },
  { key: null, group: "Quality", label: "Quality", title: "Quality passes, unclear or value trap risk", cell: tierCell },
  { key: null, group: "Momentum", label: "Signal", title: "The Signal card's own verdict and reading on the session (signals1)", cell: (r) => (r.signalVerdict ? <span className={r.signalVerdict.buy ? "text-up" : r.signalVerdict.code === -1 ? "text-down" : "text-muted"} title={`Signal card: ${verdictWord("stocks-indicator", r.signalVerdict.buy)}${r.signalVerdict.reason ? ` (${r.signalVerdict.reason})` : ""}; source: ${SOURCES.signal}.${verdictNote("stocks-indicator") ? ` Not a proven edge: ${ratingWords("stocks-indicator", "buy").why}.` : ""}`}>{verdictWord("stocks-indicator", r.signalVerdict.buy)}{r.signalVerdict.reason ? <span className="ml-1 text-[11px] text-muted">{r.signalVerdict.reason}</span> : null}</span> : r.signal ? <span className={r.signal === "buy" ? "text-up" : r.signal === "sell" ? "text-down" : "text-muted"} title={`Source: ${SOURCES.signal}`}>{r.signal === "buy" ? "Buy signal" : r.signal === "sell" ? "Sell signal" : r.signal === "watch" ? "Watch" : "No signal"}</span> : <span className="text-muted" title={`No figure: ${CONTEXT_EMPTY.signal.why}`}>{CONTEXT_EMPTY.signal.text}</span>) },
  { key: "targetGap", group: "Context", label: "Target", title: "Analysts' mean price target against the close", cell: (r) => (r.ctx.target ? <span title={`Mean target $${r.ctx.target.mean.toFixed(2)}${r.ctx.target.analysts ? ` from ${r.ctx.target.analysts} analysts` : ""}, read ${r.ctx.target.day}; source: ${SOURCES.target}`}>{sgn(r.ctx.target.gap, 0)}</span> : <Dash why={r.ctx.targetWhy ?? "no target stored"} />) },
  { key: "insiderNet", group: "Context", label: "Insiders 90d", title: "Open-market buys less sales by insiders, last 90 days", cell: (r) => (r.ctx.insider ? <span className={r.ctx.insider.bought > r.ctx.insider.sold ? "text-up" : r.ctx.insider.sold > r.ctx.insider.bought ? "text-down" : ""} title={`${r.ctx.insider.buys} buys (${usd(r.ctx.insider.bought)}), ${r.ctx.insider.sells} sales (${usd(r.ctx.insider.sold)}); last ${r.ctx.insider.last}; source: ${SOURCES.insider}`}>{r.ctx.insider.bought >= r.ctx.insider.sold ? "+" : "−"}{usd(Math.abs(r.ctx.insider.bought - r.ctx.insider.sold))}</span> : <span className="text-muted" title={`No figure: ${insiderEmpty(r.ctx.insiderRead).why}`}>{insiderEmpty(r.ctx.insiderRead).text}</span>) },
  { key: "senateNet", group: "Context", label: "Senate 1y", title: "Senators' reported buys less sales, last 365 days", cell: (r) => (r.ctx.senate ? <span title={`${r.ctx.senate.buys} buys (${usd(r.ctx.senate.boughtLo)}–${usd(r.ctx.senate.boughtHi)}), ${r.ctx.senate.sells} sales; last ${r.ctx.senate.last}; source: ${SOURCES.senate}`}>{r.ctx.senate.buys}/{r.ctx.senate.sells}</span> : <span className="text-muted" title="No senator reported a trade in this stock in the last 365 days (the Senate's own disclosure record, read in full).">no trades</span>) },
  { key: "shortPct", group: "Context", label: "Short", title: "Shares sold short as a share of the share count", cell: (r) => (r.ctx.short ? <span title={`${n0(r.ctx.short.shares)} shares short at ${r.ctx.short.settle}; source: ${SOURCES.short}${r.ctx.short.pctWhy ? `. No share of the count shown: ${r.ctx.short.pctWhy}` : ""}`} data-short-why={r.ctx.short.pctWhy ? "" : undefined}>{pc(r.ctx.short.pctShares) ?? n0(r.ctx.short.shares)}</span> : <Dash why="no short-interest report in 90 days" />) },
  { key: "daysToCover", group: "Context", label: "Days to cover", title: "Short shares over average daily volume", cell: (r) => (r.ctx.short?.daysToCover != null ? <span title={`Settled ${r.ctx.short.settle}; source: ${SOURCES.short}`}>{r.ctx.short.daysToCover.toFixed(1)}</span> : <Dash why="no short-interest report in 90 days" />) },
  { key: "mood", group: "Context", label: "News mood", title: "Media mood from -100 to +100", cell: (r) => (r.ctx.mood?.media != null ? <span className={r.ctx.mood.media > 0 ? "text-up" : r.ctx.mood.media < 0 ? "text-down" : ""} title={`${r.ctx.mood.last7} stories in 7 days, record ${r.ctx.mood.day}; source: ${SOURCES.mood}`}>{signedMinus(r.ctx.mood.media, 0)}</span> : <span className="text-muted" title={`No figure: ${CONTEXT_EMPTY.mood.why}`}>{CONTEXT_EMPTY.mood.text}</span>) },
];

function TestsLine({ tests }: { tests: PastTest[] }) {
  if (!tests.length) return null;
  return (
    <details className="rounded-lg border border-border bg-surface p-3 text-xs">
      <summary className="cursor-pointer text-muted">What earlier cheap-stock tests found ({tests.length})</summary>
      <ul className="mt-2 space-y-1">
        {tests.map((t) => (
          <li key={t.id}>
            <span className="font-medium">{t.verdict}</span> · {t.name ?? t.id} <span className="text-muted">({t.id})</span>
            {t.said && <div className="text-muted">{t.said}</div>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function UndervaluedTab() {
  const fetchPage = useServerFn(loadValue);
  const [q, setQ] = useState<ValueQuery>(DEFAULT_QUERY);
  const [load, setLoad] = useState<ValueLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchPage({ data: q }).then((l) => alive && setLoad(l)).catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchPage, q]);
  // tabs29: the first screen's answer, from the list in its own order; it stays while a filter is on.
  // tabs30: worked out in the same render as the list (it was set one effect later, so for one frame the lead's held
  // place was let go and taken back: 0.136 of layout shift wide, 0.152 on a phone, in both tabs29 live checks).
  const p0 = q === DEFAULT_QUERY ? load?.page : null;
  const fresh = p0?.meta ? valueLead(p0.rows[0] ?? null, { count: p0.meta.buys, word: VALUE_WORDS.word }, p0.meta.ranked, p0.meta.day) : null;
  const [keptLead, setKeptLead] = useState<string | null>(null);
  useEffect(() => {
    if (fresh) setKeptLead(fresh);
  }, [fresh]);
  const lead = fresh ?? keptLead;
  const set = (patch: Partial<ValueQuery>) => setQ((x) => ({ ...x, offset: 0, ...patch }));
  const page = load?.page ?? null;
  const meta = page?.meta ?? null;
  // tabs15: a column almost no row on this page has a figure for is left out, saying why (sparseHidden).
  const hidden = page ? sparseHidden(page.rows, q.sort) : [];
  const cols = hidden.length ? COLS.filter((c) => !hidden.some((h) => h.key === c.key)) : COLS;
  const earnings = useNextEarnings(page ? page.rows.map((r) => r.s) : []);
  const places = useRange52(page ? page.rows.map((r) => r.s) : []);
  const sortBy = (key: ColumnKey) => set({ sort: key, dir: q.sort === key ? (q.dir === "asc" ? "desc" : "asc") : key === "rank" || key === "verdict" || key === "pe" || key === "evEbit" || key === "evSales" || key === "pb" || key === "forwardPe" || key === "peg" ? "asc" : "desc" });
  const sel = "rounded-md border border-border bg-surface px-2 py-1 text-sm";

  return (
    <div className="space-y-3" data-testid="undervalued-tab">
      <TabLead text={lead} hold={load === undefined || lead != null} />
      <p className="text-sm">
        Every US-listed stock the site has enough stored figures for, ranked by one value score, with one verdict per row: <span className="font-semibold text-up">{VALUE_WORDS.word}</span> or <span className="font-semibold">NOT A BUY</span> and why. {VALUE_WORDS.proven ? "A BUY" : "It leans up (not a proven edge) for"} a stock in the top fifth of the list whose quality passes and whose indicator rule does not read Sell.
      </p>
      <p className="text-[11px] text-muted" data-testid="value-not-tested">{testLine(page?.test)}</p>
      {/* tabs25: these lines landed over the filters (152 px on a phone, 0.28 of layout shift); their place is kept. */}
      {load === undefined && <p aria-hidden="true" className="min-h-[8.75rem] sm:min-h-[3.75rem]" data-value-asof-hold="" />}
      {meta && (
        <p className="min-h-[8.75rem] text-xs text-muted sm:min-h-[3.75rem]" data-testid="value-asof" data-lineage="value-score" title={lineageNote("value-score", { readAt: meta.at })}>
          <SessionAsOf day={meta.day} className="mr-1" />
          Prices are the {meta.day} close. {n0(meta.ranked)} stocks ranked of {n0(meta.listed)} listed with a close ({n0(meta.buys)} {VALUE_WORDS.word}; {n0(meta.tiers.passes)} quality passes, {n0(meta.tiers.unclear)} unclear, {n0(meta.tiers.trap)} value trap risk). {valueCoverageClause(meta.tiers.passes, meta.ranked)} SEC figures read between {meta.oldestSec?.slice(0, 10) ?? "–"} and {meta.newestSec?.slice(0, 10) ?? "–"}; own-history percentiles for {n0(meta.coverage.ownHistory)}; Signal reading {meta.signalDay === meta.day ? `for ${n0(meta.coverage.signal)}` : `for the ${meta.day} close is not in yet (${meta.signalDay ? `the newest is the ${meta.signalDay} one` : "none is stored"}), so no tilt`}. Built {meta.at.slice(0, 16).replace("T", " ")} UTC.
          {meta.reasons.length > 0 && <span title={meta.reasons.map(([w, n]) => `${n0(n)}: ${w}`).join("\n")}> {n0(meta.notRanked)} not ranked (hover for why).</span>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <label className="flex items-center gap-1 text-sm font-medium"><input type="checkbox" checked={q.buys} onChange={(e) => set({ buys: e.target.checked })} />Buys only</label>
        <select className={sel} aria-label="Sector" value={q.sector} onChange={(e) => set({ sector: e.target.value })}>
          <option value="">All sectors</option>
          {(meta?.sectors ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={sel} aria-label="Market value" value={q.cap} onChange={(e) => set({ cap: e.target.value })}>
          <option value="">Any market value</option>
          {CAP_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
        </select>
        <select className={sel} aria-label="Price" value={q.price} onChange={(e) => set({ price: e.target.value })}>
          <option value="">Any price</option>
          {PRICE_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
        </select>
        <select className={sel} aria-label="Place in its 52-week range" title="By the last close kept for the 52-week column. A stock without 52 weeks of stored closes is left out of all three." value={q.near} onChange={(e) => set({ near: e.target.value })}>
          <option value="">Any 52-week place</option>
          {NEAR_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
        </select>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={q.quality} onChange={(e) => set({ quality: e.target.checked })} />Quality passes</label>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={q.buy} onChange={(e) => set({ buy: e.target.checked })} />Signal is Buy</label>
        <input className={sel} placeholder="Find a stock" aria-label="Find a stock" value={q.search} onChange={(e) => set({ search: e.target.value.toUpperCase().slice(0, 30) })} />
      </div>
      {load === undefined && <p className="min-h-[100dvh] text-sm text-muted">Loading…</p>}
      {load === null && <p className="text-sm text-muted">The list did not load.</p>}
      {load && !page && <p className="text-sm text-muted">The list is not available right now: {load.unavailable}</p>}
      {page && !meta && <p className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">The list has not been built yet. The server builds it from stored figures after each session&apos;s closes are kept.</p>}
      {page && meta && (
        <>
          {hidden.length > 0 && (
            <p className="text-xs text-muted">
              {hidden.map((h) => `${COLS.find((c) => c.key === h.key)?.label ?? h.key} (${h.have} of ${page.rows.length} rows)`).join(" and ")} left out of this page: analysts&apos; forecasts and targets have not been read since Nasdaq refused the site on 2026-12-08. Each stock&apos;s page still shows a stored figure with its date.
            </p>
          )}
          <Earnings.Provider value={earnings}>
          <Range52s.Provider value={places}>
          <Previous.Provider value={page.previous}>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs text-muted">
                <tr>
                  {cols.map((c, i) => (
                    <th key={i} className="whitespace-nowrap px-2 py-1.5 font-medium" title={c.title} aria-sort={c.key && q.sort === c.key ? (q.dir === "asc" ? "ascending" : "descending") : undefined}>
                      {c.key ? <button type="button" className="hover:underline" onClick={() => sortBy(c.key!)}>{c.label}{q.sort === c.key ? (q.dir === "asc" ? " ↑" : " ↓") : ""}</button> : c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.rows.map((r) => (
                  <tr key={r.s} className={`border-t border-border ${r.verdict.buy ? "bg-up/5" : ""}`}>
                    {cols.map((c, i) => <td key={i} className="whitespace-nowrap px-2 py-1.5 tabular-nums">{c.cell(r)}</td>)}
                  </tr>
                ))}
                {!page.rows.length && <tr><td colSpan={cols.length} className="p-4 text-center text-muted">No stock on the list matches these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          </Previous.Provider>
          </Range52s.Provider>
          </Earnings.Provider>
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>{page.total ? `${n0(q.offset + 1)}–${n0(Math.min(page.total, q.offset + q.limit))} of ${n0(page.total)}` : "0"}</span>
            <button type="button" className="rounded border border-border px-2 py-0.5 disabled:opacity-40" disabled={q.offset === 0} onClick={() => setQ((x) => ({ ...x, offset: Math.max(0, x.offset - x.limit) }))}>Previous</button>
            <button type="button" className="rounded border border-border px-2 py-0.5 disabled:opacity-40" disabled={q.offset + q.limit >= page.total} onClick={() => setQ((x) => ({ ...x, offset: x.offset + x.limit }))}>Next</button>
          </div>
        </>
      )}
      <details className="rounded-lg border border-border bg-surface p-3 text-xs" open={false}>
        <summary className="cursor-pointer font-medium">How the value score and the verdict are worked out</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-4">
          {METHOD_WORDS.map((w, i) => <li key={i}>{w}</li>)}
          <li>Verdict: {VALUE_WORDS.word} when the stock is in the top fifth of the list (the same names the forward record grades), its quality passes and the indicator rule does not read Sell signal. Otherwise NOT A BUY, with the first reason that applies: value trap risk, quality unclear, sell signal, not cheap enough. A stock that cannot be ranked reads NOT A BUY: missing data.</li>
        </ol>
        <p className="mt-2 text-muted">Forward P/E, PEG and dividend yield are shown but not scored. Analysts&apos; forecasts and targets were last read on 2026-12-08 (Nasdaq refused the site after that), so each shows its date. * beside a valuation: no own-history percentile (fewer than three past year ends on file).</p>
      </details>
      {load && <TestsLine tests={load.tests} />}
    </div>
  );
}

/** The stock page's small Value block: the verdict, the score and the reason, or why the stock is not on the list. */
export function ValueBlock({ symbol }: { symbol: string }) {
  const read = useServerFn(loadValueForSymbol);
  const [v, setV] = useState<ValueFor | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    read({ data: { symbol } }).then((x) => alive && setV(x)).catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
  }, [read, symbol]);
  if (!v || !v.meta) return null;
  const r = v.row;
  return (
    <section className="rounded-xl border border-border bg-surface p-3 text-sm" data-testid="value-block" aria-label="Value">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Value</span>
        <VerdictBadge v={v.verdict} big />
        <span className="text-xs">{v.verdict.line}</span>
      </div>
      {r ? (
        <p className="mt-1 text-xs text-muted">
          Value score {r.score.toFixed(1)} (rank {n0(r.rank)} of {n0(v.of)}), {r.quality.tier === "passes" ? "quality passes" : r.quality.tier === "trap" ? "value trap risk" : "quality unclear"}. P/E {r.ratios.pe.value?.toFixed(1) ?? r.ratios.pe.why}, EV/EBIT {r.ratios.evEbit.value?.toFixed(1) ?? r.ratios.evEbit.why}, F-score {r.quality.fscore.value ?? "–"}/9. Figures: SEC filings to {r.asOf.ttmEnd ?? "–"}, the {r.day} close.{" "}
          <a className="underline" href="/?tab=undervalued">See the Undervalued list</a>
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted">Not on the Undervalued list for {v.meta.day}: {v.why}.</p>
      )}
      <p className="mt-1 text-[11px] text-muted">{testLine(v.test)}</p>
    </section>
  );
}
