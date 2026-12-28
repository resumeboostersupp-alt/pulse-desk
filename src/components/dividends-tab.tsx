// The Dividends tab (dividends round, 2026-12-12; owner: "a dividends tab for stocks providing the most dividends and
// which ones make the most money"). One stored table (dividends.server.ts), six ranked views of it in sub-tabs (the sixth, Safest payers, shows an untested score with its parts), one
// set of filters over all of them, and a drawer per row. Every figure is a description of past payments and prices:
// nothing here is a tested signal, and the page says so. Rules and conventions: src/lib/dividends.ts.
import { SecHoldNote } from "@/components/source-hold";
import { TabLead } from "@/components/ui/tab-lead";
import { dividendLead } from "@/lib/tab-leads";
import { SignalCellView, useSignalCells } from "@/components/signals-today";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStreamPrice } from "@/lib/use-stream-price";
import { useTickFlash } from "@/components/ui/live-quote";
import { useServerFn } from "@tanstack/react-start";
import { loadDividendDetail, loadDividends, type DividendDetail, type DividendsLoad, type DivRow } from "@/lib/dividends.functions";
import { CAP_BANDS, DESCRIPTIVE, figureChecksLast, FORM_LABEL, FORM_TEXT, NO_FILTERS, STREAK_BANDS, TRAP_LABEL, TR_CONVENTION, YIELD_BANDS, liveYields, passes, regularYield, streakText, trapText, type CapBand, type DivFilters, type Form, type Freq, type Structure, type TrapCode, type YieldBand } from "@/lib/dividends";
import { View, usePageView } from "@/components/ui/page-views";
import { PhoneFold } from "@/components/ui/phone-list";
import { WindowedTable } from "@/components/ui/windowed-table";
import { DetailDrawer } from "@/components/ui/detail-drawer";
import { EarningsCell, useNextEarnings } from "@/components/ui/earnings-cell";
import { CsvButton } from "@/components/ui/csv-button";
import { KpiRow, type Kpi } from "@/components/ui/kpi-row";
import { Pill } from "@/components/ui/pill";
import { nextSort, sortRows, type SortDir, type SortValue } from "@/components/ui/data-table-sort";
import { fmtPct, fmtUsd } from "@/components/ui/format";
import { GrowthCardFor } from "@/components/growth-card";
import { marketHref } from "@/lib/market-address";
import { TrustLine } from "@/components/plain/plain";
import { lineageNote } from "@/lib/lineage";
import { dividendTrust } from "@/lib/plain/say-b";
import { simpleColumns } from "@/lib/plain/reading-mode";
import { PART_ORDER, partWhyWords, SAFETY_CUT_TEST, SAFETY_LACKS, SAFETY_MAX, SAFETY_PORTFOLIO_TEST, SAFETY_UNTESTED, safety } from "@/lib/dividend-safety";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { buyByDay } from "@/lib/tabs23";
import { inExCalendar, passedExText, upcomingEx } from "@/lib/tabs37/ex-day";
import { yieldAgainstOwnYears } from "@/lib/dividend-own-years";
import { newYorkNow } from "@/lib/nyse-calendar";

const n0 = (x: number) => x.toLocaleString("en-US");
const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `$${x.toFixed(x < 2 ? 3 : 2)}`);
const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "–" : fmtPct(x, d));
/** A level (a yield, a payout ratio), which has no direction: no plus sign. */
const lvl = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const usd = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtUsd(x, 1));
const tone = (x: number | null | undefined) => (x == null ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const UNTESTED = "described, not a tested signal";
const PART_LABEL: Record<string, string> = { earnings: "Profit", cash: "Cash flow", debt: "Debt", record: "Record", recent: "Latest" };
const PART_TITLE: Record<string, string> = {
  earnings: `Covered by profit: dividends as a share of net income, same twelve months (SEC). 50% or less: ${SAFETY_MAX.earnings} points; up to 75%: 20; up to 100%: 10; more, or paid in a loss: 0.`,
  cash: `Covered by free cash flow: dividends as a share of cash from operations less capital spending (SEC). 50% or less: ${SAFETY_MAX.cash}; up to 75%: 17; up to 100%: 8; more, or negative cash flow: 0.`,
  debt: `Net debt against a year's operating profit (SEC). More cash than debt, or 1.5 times or less: ${SAFETY_MAX.debt}; up to 3 times: 8; more: 0.`,
  record: `Complete calendar years without a lower regular dividend. 10 or more: ${SAFETY_MAX.record}; 5 or more: 14; 3 or more: 8; 1 or more: 4; none: 0.`,
  recent: `The latest payments: on rhythm and not lower than the one before: ${SAFETY_MAX.recent}; amounts vary: 5; lower or overdue: 0.`,
};
/** A part's points out of its most, or a dash where the part had no figure (left out of the score, not counted as zero). */
const partCell = (r: DivRow, i: number) => {
  const pts = r.scp?.[i];
  const key = PART_ORDER[i];
  if (pts != null) return <span title={PART_TITLE[key]}>{pts}/{SAFETY_MAX[key]}</span>;
  const w = partWhyWords(key, r.scw?.[i]);
  return <span className="text-[11px] text-muted" title={w.long}>{w.short}</span>;
};

type Col = { key: string; label: string; numeric: boolean; right?: boolean; title?: string; value: (r: DivRow) => SortValue; cell: (r: DivRow) => ReactNode; csv?: (r: DivRow) => unknown };

const payoutCell = (r: DivRow) =>
  r.poNote === "n/c" ? <span className="text-muted" title="Payout ratio not comparable for this structure (a fund, a property trust or a partnership): its dividends are not paid from the earnings or free cash flow the site stores.">not comparable</span>
  : r.secEnd == null ? <span className="text-muted" title="No SEC dividend figures stored for this listing yet (the company's file is read again each week), or it does not file them.">–</span>
  : <span title={`Dividends paid over net income / over free cash flow, twelve months to ${r.secEnd} (SEC filings).${r.poNote === "loss" ? " A dash beside a loss: the base was zero or negative." : ""}`} className={(r.poE != null && r.poE > 1) || (r.poF != null && r.poF > 1) || r.poNote === "loss" ? "text-warn" : ""}>{r.poE == null ? (r.poNote === "loss" ? "loss" : "–") : lvl(r.poE, 0)} / {r.poF == null ? (r.poNote === "loss" ? "neg." : "–") : lvl(r.poF, 0)}</span>;

function Flags({ r }: { r: DivRow }) {
  if (!r.traps.length) return <span className="text-xs text-muted" title="No flag raised for this payer">none</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {r.traps.map((t) => (<Pill key={t} tone="down" title={trapText(t, r)}>{TRAP_LABEL[t]}</Pill>))}
    </span>
  );
}

/**
 * fresh1 (2026-12-14): the price and the yields follow the live price while the row is on screen, through the same
 * formula the stored table uses (dividends.ts yieldOn / liveYields); a live price a split away from the stored close
 * is not used. Each cell asks the shared stream for its symbol only while it is in view.
 */
function useRowLive(symbol: string) {
  const ref = useRef<HTMLSpanElement>(null);
  const q = useStreamPrice(symbol, "yahoo", ref);
  return { ref, price: q?.price ?? null };
}

/** The live check's marks (figure-check.ts): only while the cell shows the stored value. */
const figAttrs = (live: boolean, path: string, scale?: number) => (live ? {} : { "data-fig": `dividends-view|${path}`, ...(scale ? { "data-fig-scale": String(scale) } : {}) });

function LivePrice({ r }: { r: DivRow }) {
  const { ref, price } = useRowLive(r.s);
  const y = liveYields(r, price);
  const tick = useTickFlash(y.live ? y.price : null);
  return (
    <span ref={ref} {...figAttrs(y.live, `rows[s=${r.s}].p`)} title={y.live ? "Live price (stream)" : `Stored close, ${r.pDay}`} className={tick === "up" ? "rounded bg-up/20 text-up" : tick === "down" ? "rounded bg-down/20 text-down" : "transition-colors duration-700"}>
      {money(y.price)}
    </span>
  );
}

function LiveYield({ r, which, className = "" }: { r: DivRow; which: "yT" | "yF" | "yR"; className?: string }) {
  const { ref, price } = useRowLive(r.s);
  const y = liveYields(r, price);
  return (
    <span ref={ref} {...(which === "yR" ? {} : figAttrs(y.live, `rows[s=${r.s}].${which}`, 100))} className={className} title={y.live ? "At the live price" : `At the ${r.pDay} close`}>
      {lvl(y[which], 2)}
    </span>
  );
}

const C: Record<string, Col> = {
  s: { key: "s", label: "Ticker", numeric: false, value: (r) => r.s, cell: () => null },
  n: { key: "n", label: "Name", numeric: false, value: (r) => r.n, cell: (r) => <span className="block max-w-[13rem] truncate text-muted" title={`${r.n}${r.sec ? ` · ${r.sec}` : ""} · ${r.kind}`}>{r.n}</span> },
  p: { key: "p", label: "Price", numeric: true, right: true, title: "The live price while this row is on screen (the shared stream); the latest stored regular-session close until a trade arrives. The list is sorted by the stored close.", value: (r) => r.p, cell: (r) => <LivePrice r={r} />, csv: (r) => r.p },
  yT: { key: "yT", label: "Trailing yield", numeric: true, right: true, title: "Every payment with an ex-dividend day in the 365 days to the read day, over the latest stored close. Specials are included here and marked.", value: (r) => r.yT, cell: (r) => (r.basisBreak ? <span className="text-xs text-muted" title={`The price is ${(r.basisBreak.readClose / r.p).toFixed(2)} times off the close at the read of ${r.basisBreak.readDay}: a split, most likely. The payments on file are per the old share, so no yield is shown until the listing is read again (it is read first).`}>split since the read? re-reading</span> : <LiveYield r={r} which="yT" className="font-semibold" />), csv: (r) => r.yT ?? "" },
  yR: { key: "yR", label: "Regular yield", numeric: true, right: true, title: "The trailing yield without one-off (special) payments: paid in the last 12 months less the specials, over the latest stored close. Where it is far below the trailing yield, the trailing figure rests on a one-off.", value: (r) => regularYield(r.ttm, r.special, r.p, r.basisBreak), cell: (r) => { const v = regularYield(r.ttm, r.special, r.p, r.basisBreak); return v == null ? <span className="text-muted" title={r.basisBreak ? "A split since the read, most likely: waiting for the next read" : "No stored close for this listing"}>–</span> : <LiveYield r={r} which="yR" className={r.special > 0 ? "text-warn" : ""} />; }, csv: (r) => regularYield(r.ttm, r.special, r.p, r.basisBreak) ?? "" },
  yF: { key: "yF", label: "Forward yield", numeric: true, right: true, title: "The latest regular payment times the payments in a year at the payer's usual rhythm, over the latest stored close. Specials are left out. No figure for a payer whose amounts vary, whose payment is overdue, or with no fixed rhythm.", value: (r) => r.yF, cell: (r) => (r.yF == null ? <span className="text-muted" title={r.variable ? "Amounts vary from payment to payment: no fixed rate to annualise" : "No fixed rhythm, or the payment is overdue"}>–</span> : <LiveYield r={r} which="yF" />), csv: (r) => r.yF ?? "" },
  ttm: { key: "ttm", label: "Paid in 12 months", numeric: true, right: true, title: "Cash per share over the 365 days to the read day (on today's share basis)", value: (r) => r.ttm, cell: (r) => <>{money(r.ttm)}{r.special > 0 ? <span className="ml-1 text-warn" title={`${money(r.special)} of it was one-off (special) payments`}>*</span> : null}</> },
  freq: { key: "freq", label: "Paid", numeric: false, title: "The payer's usual rhythm, from the gaps between its last twelve regular payments", value: (r) => r.freq, cell: (r) => <span className="text-muted">{r.freq}{r.variable ? ", varies" : ""}</span> },
  last: { key: "last", label: "Last ex-day", numeric: false, title: "The newest ex-dividend day on file and its amount per share", value: (r) => r.lastDay, cell: (r) => <span className="text-muted">{r.lastDay ?? "–"}{r.lastAmt != null ? ` · ${money(r.lastAmt)}` : ""}</span> },
  next: { key: "next", label: "Next ex-day (est.)", numeric: false, title: "An ESTIMATE: the last regular ex-day plus the payer's usual gap. Not an announced date; a company can move, change or stop a payment. Under it, the last session to buy and still be paid it (a share bought on the ex-day or later is not).", value: (r) => upcomingEx(r.nextEst, newYorkNow(Date.now()).day), cell: (r) => <NextExCell nextEst={r.nextEst} />, csv: (r) => upcomingEx(r.nextEst, newYorkNow(Date.now()).day) ?? "" },
  po: { key: "po", label: "Payout: earnings / cash flow", numeric: true, title: "Dividends paid over net income, and over free cash flow (cash from operations less capital spending), same twelve months, from SEC filings", value: (r) => r.poE ?? r.poF, cell: payoutCell, csv: (r) => (r.poNote === "n/c" ? "not comparable" : r.poE ?? "") },
  streak: { key: "streak", label: "Raises in a row", numeric: true, right: true, title: "Complete calendar years in a row whose regular dividend was above the year before. The store holds about twelve years, so a run that fills it reads \"N+\".", value: (r) => r.streak, cell: (r) => streakText(r.streak, r.streakPlus), csv: (r) => streakText(r.streak, r.streakPlus) },
  noCut: { key: "noCut", label: "Years without a cut", numeric: true, right: true, title: "Complete calendar years in a row whose regular dividend was not below the year before (within 2%)", value: (r) => r.noCut, cell: (r) => streakText(r.noCut, r.noCutPlus), csv: (r) => streakText(r.noCut, r.noCutPlus) },
  g1: { key: "g1", label: "Growth 1y", numeric: true, right: true, title: "Last complete calendar year's regular dividend against the year before", value: (r) => r.g1, cell: (r) => <span className={tone(r.g1)}>{pct(r.g1)}</span> },
  g3: { key: "g3", label: "3y", numeric: true, right: true, title: "Growth a year, compounded, over three complete calendar years", value: (r) => r.g3, cell: (r) => <span className={tone(r.g3)}>{pct(r.g3)}</span> },
  g5: { key: "g5", label: "5y", numeric: true, right: true, title: "Growth a year, compounded, over five complete calendar years", value: (r) => r.g5, cell: (r) => <span className={tone(r.g5)}>{pct(r.g5)}</span> },
  g10: { key: "g10", label: "10y", numeric: true, right: true, title: "Growth a year, compounded, over ten complete calendar years", value: (r) => r.g10, cell: (r) => <span className={tone(r.g10)}>{pct(r.g10)}</span> },
  raise: { key: "raise", label: "Last raise", numeric: false, title: "The newest regular payment that was above the one before it, and by how much. Not shown for a payer whose amounts vary.", value: (r) => r.raiseDay, cell: (r) => (r.raiseDay ? <span>{r.raiseDay} <span className="text-up">{pct(r.raisePct)}</span></span> : <span className="text-muted">–</span>), csv: (r) => r.raiseDay ?? "" },
  tr1: { key: "tr1", label: "Total return 1y", numeric: true, right: true, title: `With dividends. ${TR_CONVENTION}`, value: (r) => r.tr1, cell: (r) => <span className={tone(r.tr1)}>{pct(r.tr1)}</span> },
  tr3: { key: "tr3", label: "3y a year", numeric: true, right: true, title: `A year, compounded, with dividends. ${TR_CONVENTION}`, value: (r) => r.tr3, cell: (r) => <span className={tone(r.tr3)}>{pct(r.tr3)}</span> },
  tr5: { key: "tr5", label: "5y total return a year", numeric: true, right: true, title: `A year, compounded, with dividends. ${TR_CONVENTION}`, value: (r) => r.tr5, cell: (r) => <span className={`font-semibold ${tone(r.tr5)}`}>{pct(r.tr5)}</span> },
  tr10: { key: "tr10", label: "10y a year", numeric: true, right: true, title: `A year, compounded, with dividends. ${TR_CONVENTION}`, value: (r) => r.tr10, cell: (r) => <span className={tone(r.tr10)}>{pct(r.tr10)}</span> },
  pr5: { key: "pr5", label: "Price alone 5y", numeric: true, right: true, title: "The same five years on the price alone, a year", value: (r) => r.pr5, cell: (r) => <span className={tone(r.pr5)}>{pct(r.pr5)}</span> },
  dv5: { key: "dv5", label: "From dividends 5y", numeric: true, right: true, title: "Total return a year less price return a year over five years: what the dividends added, in points a year", value: (r) => r.dv5, cell: (r) => (r.dv5 == null ? "–" : `${(r.dv5 * 100).toFixed(1)} pts`) },
  inc5: { key: "inc5", label: "Income on $10,000 from 5y ago", numeric: true, right: true, title: "$10,000 of shares bought at the month-end close five years ago, dividends taken as cash: what those shares paid over the last twelve months. An illustration of the past, not a projection.", value: (r) => r.inc5, cell: (r) => (r.inc5 == null ? "–" : `$${Math.round(r.inc5).toLocaleString("en-US")}`) },
  inc10: { key: "inc10", label: "from 10y ago", numeric: true, right: true, title: "The same for $10,000 of shares bought ten years ago. An illustration of the past, not a projection.", value: (r) => r.inc10, cell: (r) => (r.inc10 == null ? "–" : `$${Math.round(r.inc10).toLocaleString("en-US")}`) },
  paid: { key: "paid", label: "Dividends paid", numeric: true, right: true, title: "Cash paid as dividends over twelve months (cash-flow statement, SEC filings)", value: (r) => r.paid, cell: (r) => <span className="font-semibold">{usd(r.paid)}</span> },
  buy: { key: "buy", label: "Buybacks", numeric: true, right: true, title: "Cash paid to buy back the company's own shares over the same twelve months (SEC filings). Shown separately: a buyback is not income to a holder.", value: (r) => r.buy, cell: (r) => usd(r.buy) },
  both: { key: "both", label: "Both", numeric: true, right: true, title: "Dividends plus buybacks", value: (r) => (r.paid == null && r.buy == null ? null : (r.paid ?? 0) + (r.buy ?? 0)), cell: (r) => (r.paid == null && r.buy == null ? "–" : usd((r.paid ?? 0) + (r.buy ?? 0))) },
  secEnd: { key: "secEnd", label: "12 months to", numeric: false, title: "The last day of the twelve months the dollar figures cover", value: (r) => r.secEnd, cell: (r) => <span className="text-muted">{r.secEnd ?? "–"}</span> },
  check: { key: "check", label: "Two sources", numeric: false, title: "The dividend per share in the SEC filing against the stored payments over the same twelve months. \"differs\" is a reason to open the row, not a verdict on either.", value: (r) => r.check, cell: (r) => (r.check === "agrees" ? <span className="text-muted">agree</span> : r.check === "differs" ? <span className="text-warn">differ</span> : <span className="text-muted">–</span>) },
  sc: { key: "sc", label: "Safety score (untested)", numeric: true, right: true, title: `0 to 100: the points earned over the points that could be judged, from five fixed parts (profit ${SAFETY_MAX.earnings}, cash flow ${SAFETY_MAX.cash}, debt ${SAFETY_MAX.debt}, record ${SAFETY_MAX.record}, latest payments ${SAFETY_MAX.recent}). ${SAFETY_UNTESTED}`, value: (r) => r.sc ?? null, cell: (r) => (r.sc == null ? <span className="text-muted">–</span> : <span className="font-semibold">{r.sc}</span>) },
  pE: { key: "pE", label: PART_LABEL.earnings, numeric: true, right: true, title: PART_TITLE.earnings, value: (r) => r.scp?.[0] ?? null, cell: (r) => partCell(r, 0) },
  pC: { key: "pC", label: PART_LABEL.cash, numeric: true, right: true, title: PART_TITLE.cash, value: (r) => r.scp?.[1] ?? null, cell: (r) => partCell(r, 1) },
  pD: { key: "pD", label: PART_LABEL.debt, numeric: true, right: true, title: PART_TITLE.debt, value: (r) => r.scp?.[2] ?? null, cell: (r) => partCell(r, 2) },
  pR: { key: "pR", label: PART_LABEL.record, numeric: true, right: true, title: PART_TITLE.record, value: (r) => r.scp?.[3] ?? null, cell: (r) => partCell(r, 3) },
  pL: { key: "pL", label: PART_LABEL.recent, numeric: true, right: true, title: PART_TITLE.recent, value: (r) => r.scp?.[4] ?? null, cell: (r) => partCell(r, 4) },
  flags: { key: "flags", label: "Flags", numeric: true, title: "Yield traps are flagged, never hidden: a yield high because the price fell, a payment cut or overdue, a gap in the payments on file, a one-off payment, or dividends above both profit and free cash flow", value: (r) => r.traps.length, cell: (r) => <Flags r={r} />, csv: (r) => r.traps.map((t) => TRAP_LABEL[t]).join("; ") },
};
const cols = (keys: string) => keys.split(" ").map((k) => C[k]);

type ViewDef = { k: string; title: string; what: ReactNode; cols: Col[]; sort: { key: string; dir: SortDir }; only?: (r: DivRow) => boolean; foot: ReactNode; /** Plain reading: the five columns Simple shows; the rest are in Detailed. */ simple: string; /** A label shown in both readings (the safety score's "untested"). */ badge?: { text: string; title: string } };

/** tabs23: the estimated ex-day, and under it the last session to buy and still be paid it (an estimate too). */
/** tabs37: an estimate that has passed since the payer's read shows as a dash, with the passed date in its title. */
function NextExCell({ nextEst: stored }: { nextEst: string | null }) {
  const today = newYorkNow(Date.now()).day;
  const nextEst = upcomingEx(stored, today);
  if (!nextEst) return <span className="text-muted" title={passedExText(stored, today) ?? undefined} data-ex-passed={stored ? "" : undefined} suppressHydrationWarning>–</span>;
  const by = buyByDay(nextEst, today);
  return (
    <span>
      ~{nextEst}
      {by ? <span className="block text-[11px] text-muted" title={`The last session to own the shares at the close and still be paid, if the ex-day is ${nextEst} as estimated. Not an announced date.`} data-buy-by="" suppressHydrationWarning>~{by.words}</span> : null}
    </span>
  );
}

function Table({ def, rows, onOpen, day }: { def: ViewDef; rows: readonly DivRow[]; onOpen: (s: string, list: readonly DivRow[]) => void; day: string }) {
  const [sort, setSort] = useState(def.sort);
  const keep = useMemo(() => simpleColumns(def.cols.map((c) => c.key), def.simple.split(" ")), [def]);
  /** Simple shows the view's key columns; Detailed shows every column (CSS only, nothing taken out of the page). */
  const hide = (key: string) => (keep.has(key) ? "" : "detail-only");
  const shown = useMemo(() => {
    const col = def.cols.find((c) => c.key === sort.key) ?? def.cols[0];
    // tabs8: a yield flagged "check the figure" never leads a yield sort (figureChecksLast).
    return figureChecksLast(sortRows(def.only ? rows.filter(def.only) : rows, col.value, sort.dir), col.key);
  }, [rows, sort, def]);
  // tabs11: each payer's one BUY or NOT A BUY today (its Screener row's reading) under its symbol; a dividend is not a reading.
  const read = useSignalCells(rows.map((r) => r.s));
  return (
    <section className="rounded-xl border border-border bg-surface p-4" data-testid={`dividends-${def.k}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{def.title}</h2>
        {def.badge ? <Pill tone="muted" title={def.badge.title}>{def.badge.text}</Pill> : <span className="detail-only"><Pill tone="muted" title={DESCRIPTIVE}>{UNTESTED}</Pill></span>}
      </div>
      <p className="simple-only mt-1 text-xs" title={DESCRIPTIVE}><TrustLine trust={dividendTrust()} /></p>
      <div className="mt-1 text-sm text-muted">{def.what}</div>
      <div className="mt-2 flex items-center justify-end gap-2 text-xs">
        <span className="text-muted">{n0(shown.length)} shown</span>
        <CsvButton name={`dividends-${def.k}-${day}`} header={[...def.cols.map((c) => c.label), "Sector", "Structure", "Legal structure", "Market value ($M)", "Close of", "Payments read on"]} rows={shown.map((r) => [...def.cols.map((c) => (c.csv ? c.csv(r) : c.value(r))), r.sec, r.kind, r.form ?? "", r.cap ?? "", r.pDay, r.asOf])} />
      </div>
      <div className="mt-2">
        <WindowedTable
          rows={shown}
          colSpan={def.cols.length}
          label={def.title}
          tableClass="w-full text-xs"
          head={
            <thead className="sticky top-0 z-10 bg-surface">
              <tr className="text-left text-muted">
                {def.cols.map((col) => (
                  <th key={col.key} scope="col" aria-sort={sort.key === col.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={`whitespace-nowrap border-b border-border py-1 pr-3 font-medium ${col.right ? "text-right" : ""} ${hide(col.key)}`}>
                    <button type="button" title={col.title} onClick={() => setSort((s) => nextSort(s, col.key, col.numeric))} className="min-h-8 hover:text-fg">
                      {col.label}{sort.key === col.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
          }
          renderRow={(r) => (
            <tr key={r.s} onClick={() => onOpen(r.s, shown)} className="cursor-pointer border-b border-border align-top hover:bg-primary/5">
              {def.cols.map((col) =>
                col.key === "s" ? (
                  <td key="s" className="whitespace-nowrap py-1.5 pr-3">
                    {/* tabs40: on a phone the ticker is a full 44 px tap (it was 31x20: dividends/all@phone had 175 controls under 44 px, live check 51549368103). */}
                    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(r.s, shown); }} aria-label={`${r.s}: open its dividend history`} className="font-mono font-semibold text-fg underline decoration-border underline-offset-2 hover:decoration-fg max-sm:-my-2 max-sm:inline-flex max-sm:min-h-11 max-sm:min-w-11 max-sm:items-center">{r.s}</button>
                    {r.kind !== "Stock" && " "}
                    {r.kind !== "Stock" && <span className="ml-1 rounded bg-primary/15 px-1 text-[10px] text-fg">{r.kind}</span>}
                    {r.form && " "}
                    {r.form && <span className="ml-1 rounded bg-primary/15 px-1 text-[10px] text-fg" title={FORM_TEXT[r.form]}>{r.form}</span>}
                    <span className="block" data-div-signal={r.s}><SignalCellView cell={read.cells.get(r.s)} notRead={read.notRead.get(r.s)} /></span>
                  </td>
                ) : (
                  <td key={col.key} className={`py-1.5 pr-3 ${col.right ? "whitespace-nowrap text-right font-mono" : ""} ${hide(col.key)}`}>{col.cell(r)}</td>
                ),
              )}
            </tr>
          )}
        />
        {shown.length === 0 && <p className="mt-2 text-sm text-muted">No payer on file matches these filters{def.only ? " and has the figures this view needs" : ""}.</p>}
      </div>
      <div className="mt-2 text-xs text-muted">{def.foot}</div>
    </section>
  );
}

function YearBars({ d }: { d: DividendDetail }) {
  const years = d.summary?.years ?? [];
  if (!years.length) return <p className="text-sm text-muted">No complete calendar year of payments on file yet.</p>;
  const max = Math.max(...years.map((y) => y.rate + y.special), 1e-9);
  const close = new Map(d.yearEnd.map((y) => [y.year, y.close]));
  return (
    <div>
      <ul className="space-y-1" aria-label="Dividends per share by calendar year">
        {years.map((y, i) => {
          const before = years[i - 1];
          const change = before && before.rate > 0 && y.rate > 0 ? y.rate / before.rate - 1 : null;
          const c = close.get(y.year);
          return (
            <li key={y.year} className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-2 text-xs">
              <span className="font-mono text-muted">{y.year}</span>
              <span className="flex h-3 overflow-hidden rounded-sm bg-border/40" title={`${y.n} regular payment${y.n === 1 ? "" : "s"}${y.special > 0 ? `, plus ${money(y.special)} one-off` : ""}${y.normalised ? "; put on the usual number of payments (an ex-day slipped over New Year)" : ""}`}>
                <span className="h-full bg-primary" style={{ width: `${(y.rate / max) * 100}%` }} />
                {y.special > 0 && <span className="h-full bg-warn" style={{ width: `${(y.special / max) * 100}%` }} />}
              </span>
              <span className="whitespace-nowrap font-mono">
                {money(y.rate)}{y.special > 0 ? ` + ${money(y.special)}` : ""}
                {change != null && Math.abs(change) >= 0.001 ? <span className={`ml-1 ${change > 0 ? "text-up" : change < -0.02 ? "text-down" : "text-muted"}`}>{change > 0 ? "raised" : change < -0.02 ? "cut" : ""} {pct(change)}</span> : null}
                {c ? <span className="ml-1 text-muted" title="That year's regular dividends over the year's last close">· {lvl((y.rate + y.special) / c, 1)} yield</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-[11px] text-muted">Regular dividends per share by calendar year of the ex-dividend day (one-off payments in the second colour), on today&apos;s share basis; the yield is that year&apos;s payments over the year&apos;s last close. The current year is left out until it is complete.</p>
    </div>
  );
}

function Detail({ row }: { row: DivRow }) {
  const fetchDetail = useServerFn(loadDividendDetail);
  const [d, setD] = useState<DividendDetail | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setD(undefined);
    fetchDetail({ data: { symbol: row.s } }).then((x) => alive && setD(x)).catch(() => alive && setD(null));
    return () => {
      alive = false;
    };
  }, [fetchDetail, row.s]);
  const s = d?.summary ?? null;
  // tabs24: the company's next report beside its next ex-day (a dividend is raised, held or cut with the results), from
  // the earnings dates the site stores; one read for the open row.
  const earnings = useNextEarnings([row.s]);
  // tabs28: is today's yield high for this payer? Its regular dividends over the price, now and at its own year-ends.
  const regular = regularYield(row.ttm, row.special, row.p, row.basisBreak);
  const own = d && s ? yieldAgainstOwnYears(regular, s.years, d.yearEnd, Number(row.pDay.slice(0, 4))) : null;
  const facts: Array<[string, ReactNode, string?]> = [
    ["Trailing yield", row.basisBreak ? "not shown: a split since the read?" : lvl(row.yT, 2), row.basisBreak ? `The ${row.pDay} close of ${money(row.p)} is ${(row.basisBreak.readClose / row.p).toFixed(2)} times off the close at the read of ${row.basisBreak.readDay}; the payments on file are per the old share. It is read again first.` : `${money(row.ttm)} a share over the 365 days to ${row.asOf}, on the ${row.pDay} close of ${money(row.p)}`],
    ["Forward yield", row.basisBreak ? "not shown until the next read" : row.yF == null ? "no fixed rate" : lvl(row.yF, 2), row.fwd != null ? `${money(row.fwd)} a share a year at the latest regular payment` : undefined],
    ["Against its own years", d === undefined ? "reading…" : own ? `${lvl(regular, 1)} now` : "–", d === undefined ? undefined : own ? own.words : "needs today's regular yield and three of the last five years with a dividend and a year-end price"],
    ["Paid", `${row.freq}${row.variable ? ", amounts vary" : ""}`],
    ["Raises in a row", streakText(row.streak, row.streakPlus), "complete calendar years"],
    ["Years without a cut", streakText(row.noCut, row.noCutPlus)],
    ["Total return, 5 years", row.tr5 == null ? "–" : `${pct(row.tr5)} a year`, row.pr5 != null ? `price alone ${pct(row.pr5)} a year` : undefined],
    ["Total return, 10 years", row.tr10 == null ? "–" : `${pct(row.tr10)} a year`, row.pr10 != null ? `price alone ${pct(row.pr10)} a year` : undefined],
    ["Next ex-day", upcomingEx(row.nextEst, newYorkNow(Date.now()).day) ? `~${row.nextEst}` : "–", passedExText(row.nextEst, newYorkNow(Date.now()).day) ?? "an estimate from past dates, not an announcement"],
    ["Next report", <EarningsCell key="er" got={earnings} symbol={row.s} />, "a dividend is usually raised, held or cut with the results"],
  ];
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">{DESCRIPTIVE}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        {facts.map(([k, v, sub]) => (
          <div key={k}>
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="font-mono font-semibold">{v}</dd>
            {sub && <dd className="text-[11px] text-muted">{sub}</dd>}
          </div>
        ))}
      </dl>
      {row.traps.length > 0 && (
        <ul className="space-y-1 rounded-md border border-border p-2 text-xs" aria-label="Flags on this yield">
          {row.traps.map((t: TrapCode) => (<li key={t}><span className="font-semibold text-down">{TRAP_LABEL[t]}:</span> {trapText(t, row, s)}</li>))}
        </ul>
      )}
      <section>
        <h3 className="mb-1 text-sm font-semibold">Dividend history</h3>
        {d === undefined ? <p className="text-sm text-muted">Loading…</p> : d === null || !d.summary ? <p className="text-sm text-muted">The stored payments did not load.</p> : <YearBars d={d} />}
      </section>
      {d && d.payments.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">Last payments</h3>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-muted"><th className="py-1 pr-3 font-medium">Ex-dividend day</th><th className="py-1 pr-3 text-right font-medium">Per share</th><th className="py-1 font-medium">Note</th></tr></thead>
            <tbody>
              {d.payments.slice(0, 12).map((e) => (<tr key={e.day} className="border-t border-border"><td className="py-1 pr-3 font-mono">{e.day}</td><td className="py-1 pr-3 text-right font-mono">{money(e.amount)}</td><td className="py-1 text-muted">{e.special ? "one-off (special)" : ""}</td></tr>))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-muted">Source: {d.source}, read {d.readAt?.slice(0, 10) ?? "–"}{d.currency && d.currency !== "USD" ? `; amounts in ${d.currency}` : ""}. Amounts are on today&apos;s share basis (earlier payments are restated for later splits).{d.splits.length ? ` Splits in the window: ${d.splits.map((x) => x.day).join(", ")}.` : ""}</p>
        </section>
      )}
      {row.form && (
        <section data-testid="dividends-structure">
          <h3 className="mb-1 text-sm font-semibold">{FORM_LABEL[row.form]}</h3>
          <p className="text-xs text-muted">{FORM_TEXT[row.form]}</p>
        </section>
      )}
      <section>
        <h3 className="mb-1 text-sm font-semibold">Cash to shareholders and what covered it (SEC filings)</h3>
        {s?.sec ? (
          <div className="text-xs">
            <p>Twelve months to {s.sec.end} ({s.sec.basis}): dividends paid <span className="font-mono font-semibold">{usd(s.sec.paid)}</span>, buybacks <span className="font-mono font-semibold">{usd(s.sec.buybacks)}</span>.{" "}
              {row.poNote === "n/c" ? "Payout ratio not comparable for this structure." : <>Dividends were {s.sec.payoutEarnings != null ? lvl(s.sec.payoutEarnings, 0) : s.sec.lossEarnings ? "paid in a loss-making period (no ratio)" : "–"} of net income and {s.sec.payoutFcf != null ? lvl(s.sec.payoutFcf, 0) : s.sec.lossFcf ? "paid while free cash flow was negative (no ratio)" : "–"} of free cash flow.</>}
              {s.sec.sharesChange != null ? ` Diluted share count ${s.sec.sharesChange < 0 ? "fell" : "rose"} ${lvl(Math.abs(s.sec.sharesChange))} over the last fiscal year on file.` : ""}
              {s.sec.netDebtToOperatingIncome != null ? ` Net debt is ${s.sec.netDebtToOperatingIncome.toFixed(1)} times a year's operating income.` : ""}
            </p>
            {s.sec.checkNote && <p className={`mt-1 ${s.sec.check === "differs" ? "text-warn" : "text-muted"}`}>{s.sec.check === "differs" ? "The two sources differ. " : s.sec.check === "agrees" ? "The two sources agree. " : ""}{s.sec.checkNote}.</p>}
          </div>
        ) : (
          <p className="text-xs text-muted">{row.kind === "Fund" ? "A fund files no income statement of this kind with the SEC." : "No SEC dividend figures are stored for this listing yet. Company files are read again each week on the server; a foreign company that files yearly (forms 20-F, 40-F) has none."}</p>
        )}
      </section>
      <SafetyParts row={row} summary={s} />
      <section>
        <h3 className="mb-1 text-sm font-semibold">Payment, record and declaration dates (Marketstack)</h3>
        {d && d.marketstack.shown && d.marketstack.rows.length > 0 ? (
          <table className="w-full text-xs">
            <thead><tr className="text-left text-muted"><th className="py-1 pr-3 font-medium">Ex-day</th><th className="py-1 pr-3 text-right font-medium">Per share</th><th className="py-1 pr-3 font-medium">Declared</th><th className="py-1 pr-3 font-medium">Record</th><th className="py-1 pr-3 font-medium">Paid</th><th className="py-1 font-medium">Rhythm</th></tr></thead>
            <tbody>
              {d.marketstack.rows.slice(0, 8).map((m) => (<tr key={m.exDay} className="border-t border-border"><td className="py-1 pr-3 font-mono">{m.exDay}</td><td className="py-1 pr-3 text-right font-mono">{money(m.amount)}</td><td className="py-1 pr-3 font-mono">{m.declaredDay ?? "–"}</td><td className="py-1 pr-3 font-mono">{m.recordDay ?? "–"}</td><td className="py-1 pr-3 font-mono">{m.payDay ?? "–"}</td><td className="py-1 text-muted">{m.frequency ?? "–"}</td></tr>))}
            </tbody>
          </table>
        ) : (
          <p className="text-xs text-muted">{d === undefined ? "Loading…" : d?.marketstack.shown ? "Marketstack holds no dividend rows for this listing." : `${/^not shown yet/i.test(d?.marketstack.why ?? "") ? (d?.marketstack.why ?? "").replace(/^n/, "N") : `Not shown yet: ${d?.marketstack.why ?? "not available"}`}. Marketstack's rows are shown only once its figures have passed the comparison with a second source; until then the ex-days above are the only dates on file.`}</p>
        )}
        {d?.marketstack.shown && <p className="mt-1 text-[11px] text-muted">Source: {d.marketstack.source}.</p>}
      </section>
      {row.kind !== "Fund" && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">Is the business growing?</h3>
          <GrowthCardFor key={row.s} symbol={row.s} name={row.n} heading={false} />
        </section>
      )}
      <p className="text-xs text-muted">
        <a href={marketHref(row.s)} className="underline decoration-border underline-offset-2 hover:text-fg hover:decoration-fg">Open {row.s}&apos;s page</a> for its chart (the Catalysts filter there has a Dividends layer), filings, options and news. No advice.
      </p>
    </div>
  );
}

/** The score's five parts with their points and their own figures, worked from the stored summary (pure, no request). */
function SafetyParts({ row, summary }: { row: DivRow; summary: DividendDetail["summary"] }) {
  if (!summary) return null;
  const sf = safety(summary, { name: row.n, sector: row.sec, kind: row.kind, form: row.form });
  if (!sf.parts.length) return null;
  return (
    <section data-testid="dividends-safety-parts">
      <h3 className="mb-1 text-sm font-semibold">Safety score: {sf.score == null ? "not scored" : `${sf.score} of 100`} <span className="font-normal text-muted">(untested)</span></h3>
      <ul className="space-y-1 text-xs">
        {sf.parts.map((p) => (
          <li key={p.key} className="grid grid-cols-[9rem_3.5rem_1fr] gap-2">
            <span>{p.label}</span>
            <span className="text-right font-mono">{p.points == null ? "–" : `${p.points}/${p.max}`}</span>
            <span className="text-muted">{p.said}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-muted">{sf.why ? `${sf.why} ` : ""}The score is the points earned over the points that could be judged; a part with no figure is left out, not counted as zero. {SAFETY_UNTESTED} {SAFETY_LACKS} It never says a dividend is safe.</p>
    </section>
  );
}

const EX_DAY_NOTE = "To receive a dividend the shares must be held before the ex-dividend day. On that day the price usually opens lower by about the dividend, so buying just before it to collect the payment is not free money: the cash received is roughly matched by the fall in the price, and the dividend is taxed.";

export function DividendsTab() {
  const fetchView = useServerFn(loadDividends);
  const [load, setLoad] = useState<DividendsLoad | null | undefined>(undefined);
  const onMethod = usePageView().active === "method";
  useEffect(() => {
    let alive = true;
    fetchView().then((l) => alive && setLoad(l)).catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const [filters, setFilters] = useState<DivFilters>(NO_FILTERS);
  const [open, setOpen] = useState<{ s: string; list: readonly DivRow[] } | null>(null);
  const view = load?.view ?? null;
  const set = (patch: Partial<DivFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const rows = useMemo(() => (view?.rows ?? []).filter((r) => passes(r, filters)), [view, filters]);
  const sectors = useMemo(() => [...new Set((view?.rows ?? []).map((r) => r.sec).filter(Boolean))].sort(), [view]);
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const c = view?.counts ?? null;
  const day = view?.day ?? "";
  // tabs37: the calendar runs from tomorrow (New York) to 60 days ahead; an estimate that has passed since its payer's read is left out.
  const horizon = useMemo(() => {
    const t = new Date();
    return { today: newYorkNow(t.getTime()).day, to: new Date(t.getTime() + 60 * 86_400_000).toISOString().slice(0, 10) };
  }, []);
  const onOpen = (s: string, list: readonly DivRow[]) => setOpen({ s, list });
  const at = open ? open.list.findIndex((r) => r.s === open.s) : -1;
  const openRow = at >= 0 && open ? open.list[at] : null;

  const kpis: Kpi[] = c ? [
    { key: "payers", label: "Payers on file", value: n0(c.payers), sub: `of ${n0(c.read)} listings read`, title: "Listings with a stored close and a dividend payment in the last two years" },
    { key: "median", label: "Middle trailing yield", value: lvl(c.medianYield, 2), sub: "half pay more, half less", title: "The median trailing yield of the payers on file" },
    { key: "read", label: "Listings read", value: `${n0(c.read)} of ${n0(c.listed)}`, sub: c.read < c.listed ? "the most traded first" : "all read", title: "Listings with a stored close whose dividend history has been read. The reader takes up to 16 a pass, the most traded first." },
    { key: "flagged", label: "With a yield flag", value: n0(c.flagged), sub: "flagged, not hidden", title: "Payers carrying at least one flag: price fell, payment cut or overdue, a gap in payments, one-off payment, pays more than it earns, or a figure to check" },
    { key: "scored", label: "With a safety score", value: n0(c.scored ?? 0), sub: "untested score", title: `Payers with enough figures for the safety score (at least one SEC part). ${SAFETY_UNTESTED}` },
    { key: "sec", label: "With SEC cash figures", value: n0(c.withSec), sub: c.secDiffers ? `${n0(c.secAgrees)} agree, ${n0(c.secDiffers)} differ` : `${n0(c.secAgrees)} agree with the payments`, title: "Payers whose stored SEC figures include dividends paid or buybacks; and how the filed dividend per share compares with the stored payments" },
  ] : [];

  const defs: ViewDef[] = [
    {
      k: "yield", simple: "s n p yT flags", title: "Highest yield now", sort: { key: "yT", dir: "desc" },
      cols: cols("s n p yT yR yF ttm freq last po streak tr5 flags"),
      what: <>The dividend as a share of today&apos;s price. A high yield is as often a warning as a reward: it rises when the price falls, and it counts payments that may not repeat. Flags say which; a flagged row is never hidden. Press a row for its history.</>,
      foot: <>Trailing yield: every payment with an ex-dividend day in the 365 days to the day the listing was read, over the {day} close. Forward yield: the latest regular payment annualised at the payer&apos;s usual rhythm, one-off payments left out (* marks a twelve months that includes one). {DESCRIPTIVE}</>,
    },
    {
      k: "money", simple: "s n tr5 pr5 flags", title: "Most money made for holders", sort: { key: "tr5", dir: "desc" }, only: (r) => r.tr1 != null || r.tr5 != null,
      cols: cols("s n tr1 tr3 tr5 tr10 pr5 dv5 inc5 inc10 yT flags"),
      what: <>What a holder actually made: the change in price plus the dividends, put back into the stock. Beside it, the price alone, and what the dividends added. Only listings that pay a dividend are here, so this is not a ranking of all stocks.</>,
      foot: <>{TR_CONVENTION} &quot;Income on $10,000&quot; is what $10,000 of shares bought then paid over the last twelve months with dividends taken as cash: an illustration of the past, not a projection. Listings that stopped trading are not in the store, so long spans leave out the companies that failed (survivorship): past returns here look better than a holder choosing at the time would have got. {DESCRIPTIVE}</>,
    },
    {
      k: "payers", simple: "s n paid buy flags", title: "Biggest payers in dollars", sort: { key: "paid", dir: "desc" }, only: (r) => r.secEnd != null,
      cols: cols("s n paid buy both po secEnd yT check flags"),
      what: <>Total cash handed to shareholders over twelve months, from each company&apos;s own filings with the SEC: dividends, and separately the money spent buying back its own shares. Size, not yield: the largest companies lead.</>,
      foot: <>From the cash-flow statement in the company&apos;s 10-Q and 10-K filings as the site has stored them: the newest four quarters added up, or the last fiscal year where four quarters in a row are not on file. Funds and foreign companies that file yearly forms have no figures here. Companies are read again each week, so a row appears once its company&apos;s file has been read since this tab was added. {DESCRIPTIVE}</>,
    },
    {
      k: "growers", simple: "s n streak g5 flags", title: "Dividend growers", sort: { key: "streak", dir: "desc" }, only: (r) => r.streak > 0 || r.g1 != null,
      cols: cols("s n streak noCut g1 g3 g5 g10 raise yT yF flags"),
      what: <>Payers that have raised the dividend year after year, how fast it has grown, and the last raise. The store holds about twelve years of payments, so the longest run it can show is about ten years, written &quot;10+&quot;.</>,
      foot: <>A year&apos;s dividend is the regular payments with an ex-dividend day in that calendar year; a quarterly or monthly payer with one payment more or fewer than usual in a year is put on its usual count. A raise is over 0.1% above the year before; a cut is over 2% below. Growth rates are a year, compounded. A past run of raises says nothing tested about the next one. {DESCRIPTIVE}</>,
    },
    {
      k: "safety", simple: "s n sc noCut flags", title: "Safest payers (untested score)", sort: { key: "sc", dir: "desc" }, only: (r) => r.sc != null,
      badge: { text: "untested score", title: SAFETY_UNTESTED },
      cols: cols("s n sc pE pC pD pR pL po noCut yT flags"),
      what: <>A score from 0 to 100, with each of its five parts shown. The parts: dividends against profit, dividends against free cash flow, debt, years without a cut, and the latest payments. The score is untested. A written-down test asks whether low scores are followed by more cuts. It is judged in July 2028. The score never says a dividend is safe.</>,
      foot: <>Fixed points, chosen before any outcome was looked at: profit {SAFETY_MAX.earnings}, free cash flow {SAFETY_MAX.cash}, debt {SAFETY_MAX.debt}, years without a cut {SAFETY_MAX.record}, latest payments {SAFETY_MAX.recent}. The score is the points earned over the points that could be judged; a part with no figure is left out, not counted as zero, so a score from two parts is thinner than one from five. Property trusts and partnerships are scored without the profit and cash-flow parts; funds are not scored. The SEC figures are the latest twelve months on file and can be up to a year old. {SAFETY_LACKS} Test: {SAFETY_CUT_TEST}. {DESCRIPTIVE}</>,
    },
    {
      k: "calendar", simple: "s n next yT flags", title: "Next ex-dividend days (estimated)", sort: { key: "next", dir: "asc" }, only: (r) => inExCalendar(r.nextEst, horizon.today, horizon.to),
      cols: cols("s n next last freq ttm yT p flags"),
      what: <>{EX_DAY_NOTE} The dates here are estimates for the next 60 days: each payer&apos;s last regular ex-day plus its usual gap. They are not announcements.</>,
      foot: <>An estimated date can be off by days or weeks, and a company can change or stop a payment. Announced ex-days, record days and payment days come from Marketstack and are shown in a row&apos;s drawer once that source has passed its accuracy comparison; until then no announced date is on file. {DESCRIPTIVE}</>,
    },
  ];

  return (
    <div className="space-y-4">
      <KpiRow items={kpis} label="Dividends at a glance" at={view?.at ?? null} />
      {/* tabs21: the lists hold a screen while the table is read. The method section (2,842 px) sat under a one-line
          "Loading…" in view and was pushed off the screen when the lists landed above it (0.49-0.53 of layout shift on
          dividends/all, live check of 3b3698d7). */}
      {load === undefined && <p className={`text-sm text-muted ${onMethod ? "min-h-[32.5rem] sm:min-h-[3rem]" : "min-h-[100dvh]"}`} data-dividends-loading="">Loading…</p>}
      {load === null && <p className="text-sm text-muted">The dividend table did not load.</p>}
      {load && !view && <p className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">{load.unavailable ? `The table is not available right now: ${load.unavailable}` : "The table has not been built yet. The server reads each listing's dividend history from the first collector run after this tab was added, the most traded first (up to 16 a pass), and the table fills in from then."}</p>}
      {view && c && (
        <>
          {!onMethod && <TabLead text={dividendLead(view.rows, c.medianYield, view.day)} />}
          <p className="text-xs text-muted" data-testid="dividends-asof" data-lineage="dividend-yield" title={lineageNote("dividend-yield", { readAt: view.newestRead ?? null })}>
            <SessionAsOf day={view.day} className="mr-1" />
            Prices are the {view.day} close. Dividend payments are from {SOURCE_WORDS}, read between {view.oldestRead?.slice(0, 10) ?? "–"} and {view.newestRead?.slice(0, 10) ?? "–"} (a payer is read again every 14 days). {n0(c.read)} of {n0(c.listed)} listings have been read so far{c.read < c.listed ? "; the rest are waiting their turn, so a payer may be missing from the lists below" : ""}. Table built {view.at.slice(0, 16).replace("T", " ")} UTC. {DESCRIPTIVE}<SecHoldNote />
          </p>
          {/* tabs26: the filters are for the lists; on the Method view they landed above its text and pushed it off a phone's
              screen (0.48, live check 50776002164) with no list there to filter. */}
          {!onMethod && (
          <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Filters for every dividend list">
            <input type="search" value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Search symbol or name" aria-label="Search the lists" className="min-h-8 w-full rounded-md border border-border bg-surface px-2 sm:w-52" />
            <select value={filters.sector} onChange={(e) => set({ sector: e.target.value })} aria-label="Sector" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="">Every sector</option>
              {sectors.map((s) => (<option key={s} value={s}>{s}</option>))}
            </select>
            <select value={filters.kind} onChange={(e) => set({ kind: e.target.value as "" | Structure })} aria-label="Structure" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="">Stocks and funds</option>
              <option value="Stock">Stocks</option>
              <option value="ADR">ADRs</option>
              <option value="Fund">Funds</option>
            </select>
            <select value={filters.form} onChange={(e) => set({ form: e.target.value as DivFilters["form"] })} aria-label="Legal structure" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="">Any structure</option>
              <option value="plain">Ordinary companies</option>
              {(["REIT", "BDC", "MLP"] as const).map((f: Form) => (<option key={f} value={f}>{FORM_LABEL[f]}</option>))}
            </select>
            <select value={filters.cap} onChange={(e) => set({ cap: e.target.value as CapBand })} aria-label="Market value" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {CAP_BANDS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
            </select>
            <select value={filters.freq} onChange={(e) => set({ freq: e.target.value as "" | Freq })} aria-label="How often it pays" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="">Any rhythm</option>
              {(["monthly", "quarterly", "twice a year", "yearly", "weekly", "irregular"] as const).map((f) => (<option key={f} value={f}>Pays {f}</option>))}
            </select>
            <select value={filters.yieldMin} onChange={(e) => set({ yieldMin: e.target.value as YieldBand })} aria-label="Trailing yield" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {YIELD_BANDS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
            </select>
            <select value={filters.streakMin} onChange={(e) => set({ streakMin: Number(e.target.value) })} aria-label="Years of raises" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              {STREAK_BANDS.map(([k, label]) => (<option key={k} value={k}>{label}</option>))}
            </select>
            <select value={filters.flags} onChange={(e) => set({ flags: e.target.value as DivFilters["flags"] })} aria-label="Yield flags" className="min-h-8 rounded-md border border-border bg-surface px-1.5">
              <option value="all">Flagged and unflagged</option>
              <option value="flagged">Only flagged</option>
              <option value="clean">Only unflagged</option>
            </select>
            {filtered && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="min-h-8 text-muted underline decoration-border underline-offset-2 hover:text-fg">Clear filters</button>}
            <span className="ml-auto text-muted">{n0(rows.length)} of {n0(view.rows.length)} payers</span>
          </div>
          )}
          {defs.map((def, i) => (
            <View key={def.k} k={def.k} lazy={i > 0}>
              <Table def={def} rows={rows} onOpen={onOpen} day={day} />
            </View>
          ))}
        </>
      )}
      <View k="method" lazy>
        <section className="rounded-xl border border-border bg-surface p-4 text-sm" data-testid="dividends-method">
          <h2 className="text-lg font-semibold">Method and sources</h2>
          {/* tabs38: on Everything a phone starts these thirteen notes closed: 2,772 px of dividends/all's 12,339 px
              (live check 51513720952). The Method sub-tab and a computer show them open. */}
          <PhoneFoldInAll holds="the method's 13 notes">
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted">
            <li><span className="text-fg">What this tab is.</span> {DESCRIPTIVE} No row is a recommendation, and nothing here is advice.</li>
            <li><span className="text-fg">Payments and prices.</span> One read per listing of {SOURCE_WORDS}: about twelve years of month-end closes and every ex-dividend day and amount, both on today&apos;s share basis. Listings are those with a stored close from the nightly scans, the most traded first; a payer is read again every 14 days, others every 60. The price in every yield is the latest stored close, named above the table.</li>
            <li><span className="text-fg">One-off payments.</span> A payment at least twice the size of those around it that is off the payer&apos;s rhythm (or is followed by a return to the old size) is treated as a one-off. It counts in the trailing yield, is left out of the forward yield and the growth figures, and is marked.</li>
            <li><span className="text-fg">Total return.</span> {TR_CONVENTION} With month bars the reinvestment price is the month&apos;s close, not the ex-day&apos;s, so a figure can differ slightly from one worked on daily prices.</li>
            <li><span className="text-fg">Survivorship.</span> A company that was delisted or went bankrupt is not in the store, so the long-span rankings contain only companies that are still listed.</li>
            <li><span className="text-fg">Dollars paid, payout ratios.</span> From the company&apos;s own 10-Q and 10-K filings at the SEC, as stored by the site&apos;s weekly read: dividends paid and buybacks (cash-flow statement), net income, and free cash flow (cash from operations less capital spending). Funds, property trusts and partnerships read &quot;not comparable&quot;: they pay from cash measures the site does not store.</li>
            <li><span className="text-fg">Structure labels and size.</span> REIT: the exchange lists the company under real estate investment trusts, or its name says so. MLP: the name carries the legal form of a partnership (L.P., LP, limited partner units); a company merely named &quot;Partners&quot; is an ordinary company. BDC: a hand list of US-listed business development companies written down 2026-12-14, or &quot;BDC&quot; in the name. A REIT or MLP payout ratio reads &quot;not comparable&quot;; a BDC&apos;s is shown on profit as filed. Market value is the figure in the site&apos;s stock lists; listings outside them read &quot;size not on file&quot;.</li>
            <li><span className="text-fg">Two sources compared.</span> Where a filing gives dividends declared per share, it is compared with the stored payments over the same twelve months. Declared and ex-dividend dates fall in different periods, so a gap of up to one payment counts as agreement; a larger one is marked &quot;differ&quot; in the Biggest payers list and explained in the row.</li>
            <li><span className="text-fg">Flags.</span> Price fell: a trailing yield of 6% or more with the price down 30% or more over twelve complete months. Payment cut: the latest regular payment is over 2% below the one before. Payment overdue: none for over 1.6 times the usual gap plus 20 days. Gap in payments: a long silence in the last three years after which payments came back at about the old size, which is either a dividend that was stopped and restarted or payments missing from the source; the tab cannot tell which, so the figures that span it are flagged. One-off payment: 30% or more of the twelve months&apos; cash was one-off. Pays more than it earns: dividends above both net income and free cash flow, or paid in a loss. Check the figure: a trailing yield of 25% or more.</li>
            <li><span className="text-fg">Safety score (untested).</span> Five fixed parts, shown on every row: dividends over profit ({SAFETY_MAX.earnings} points at 50% or less, 20 up to 75%, 10 up to 100%), over free cash flow ({SAFETY_MAX.cash}, 17, 8), net debt over a year&apos;s operating profit ({SAFETY_MAX.debt} for net cash or 1.5 times or less, 8 up to 3 times), complete years without a cut ({SAFETY_MAX.record} for 10 or more, 14 for 5, 8 for 3, 4 for 1) and the latest payments ({SAFETY_MAX.recent} on rhythm, 5 when amounts vary, 0 after a cut or when overdue). The score is the points earned over the points that could be judged; it needs at least one SEC part. {SAFETY_LACKS} Registered test {SAFETY_CUT_TEST}: from the first month the table is built after this change, each payer is written down once a month with its score and parts, and the score is judged in July 2028 on whether low scores were followed by cuts within twelve months more often than high ones. Until then it is labelled untested.</li>
            <li><span className="text-fg">Do the lists beat the market?</span> Not tested yet, so no claim is made. Registered test {SAFETY_PORTFOLIO_TEST}: the top thirty by trailing yield (unflagged), by five-year dividend growth and by safety score, re-formed each month from the same monthly record, against the average payer and the S&amp;P 500 with dividends, judged in August 2028. No history test is offered: the store holds only companies still listed, so a past top-yield list would leave out every payer that failed.</li>
            <li><span className="text-fg">Not here yet.</span> Announced ex-days, record days and payment days (Marketstack holds them; its rows are shown in a row&apos;s drawer only after its accuracy comparison passes). Interest cover and EBITDA (not in the stored SEC figures).</li>
            <li><span className="text-fg">Ex-dividend day.</span> {EX_DAY_NOTE}</li>
          </ul>
          </PhoneFoldInAll>
        </section>
      </View>
      {openRow && open && (
        <DetailDrawer
          title={`${openRow.s} · ${openRow.n}`}
          eyebrow={`Dividends · ${openRow.kind}${openRow.sec ? ` · ${openRow.sec}` : ""}`}
          position={`${at + 1} of ${open.list.length}`}
          onClose={() => setOpen(null)}
          onStep={(by) => setOpen({ s: open.list[Math.min(open.list.length - 1, Math.max(0, at + by))].s, list: open.list })}
        >
          <Detail key={openRow.s} row={openRow} />
        </DetailDrawer>
      )}
    </div>
  );
}

/** tabs38: a part that a phone starts closed on the Everything view only; its own sub-tab shows it open. */
function PhoneFoldInAll({ holds, children }: { holds: string; children: ReactNode }) {
  const pageView = usePageView();
  return pageView.all ? <PhoneFold holds={holds}>{children}</PhoneFold> : <>{children}</>;
}

const SOURCE_WORDS = "Yahoo's monthly chart with its dividend and split events";
