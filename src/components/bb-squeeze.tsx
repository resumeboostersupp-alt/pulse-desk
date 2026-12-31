import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Section } from "@/components/ui/section";
import { Pill } from "@/components/ui/pill";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { CsvButton } from "@/components/ui/csv-button";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { useUrlState, useUrlText } from "@/components/ui/use-url-state";
import { TestLink, TickerLink } from "@/components/ui/site-link";
import { Fold } from "@/components/ui/fold";
import { fmtPrice } from "@/components/ui/format";
import { Term } from "@/components/plain/term";
import { loadBbSqueeze, type BbLoad } from "@/lib/bb-squeeze.functions";
import { BB, BB_PRICE, BREAK_RULE_ID, bandPlace, inPrice, untestedBreak, volXGap, type BbKind, type BbRow } from "@/lib/bb-squeeze";
import { isBuyCode, recordLine } from "@/lib/signals/asset-signal";
import { verdictWord } from "@/lib/rating-words";
import { SignalCellView, useSignalCells, type SignalCell } from "@/components/signals-today";
import { bbDirectionResults, bbExpansionResults } from "@/lib/bb-squeeze-results";
import { BREAK_TRADED, EXPANSION_TRADED } from "@/lib/tests3/round3d";

/**
 * "Tightest Bollinger bands" on the Swing setups tab (bbsqueeze stage a, 2026-12-14; owner: "give me a list of stocks
 * in the swing trads tab that displays stocks with the tightest bollinger bands"). Descriptive: it says which stocks
 * are unusually quiet against their own past year, never which way they will go. The two tests already on file are
 * linked in the card: %b did not tell next week's direction, and the tight-range breakout did not beat costs.
 */
export const BB_DIRECTION_TEST = "2026-12-06-indicator-direction-baselines";
export const BB_BREAKOUT_TEST = "2026-12-08-swing-setups-history";
/** bbsqueeze stage b: registered 2026-12-14 before any outcome; scored once in the models6 Actions job (bb-squeeze-results.ts). */
export const BB_EXPANSION_TEST = "2026-12-14-bb-squeeze-expansion-history";
export const BB_TREND_TEST = "2026-12-14-bb-squeeze-direction-history";


// The tested lines, read from the stored run (the entries' own display rules). Survivors only, held-out 2024-12 to 2026-11.
const passedH = bbExpansionResults.members.filter((m) => m.pass).map((m) => Number(m.member.replace("h=", "")));
const shownH = bbExpansionResults.expansion.filter((e) => passedH.includes(e.h));
const EXPANSION_LINE = shownH.length
  ? `Tested: after a squeeze, moves over the next ${shownH.map((e) => e.h).join(" / ")} trading days were ${shownH.map((e) => `${Math.round(((e.held.ratio ?? 1) - 1) * 100)}%`).join(" / ")} larger than for stocks equally quiet today (held-out years, ${shownH.map((e) => e.held.squeeze.toLocaleString("en-US")).join(" / ")} stock-days; today's listings only). Which way is not known.`
  : "Our test: quiet spells were NOT followed by bigger moves than the current calm implies.";
const e5 = bbExpansionResults.expansion[0];
const EXPANSION_SIZE_LINE = shownH.length && e5.held.unscaledSqueeze != null && e5.held.unscaledOther != null
  ? `"Larger" is against the stock's own recent calm: in plain size, squeezed stocks moved about as much as other stocks (${(e5.held.unscaledSqueeze * 100).toFixed(1)}% against ${(e5.held.unscaledOther * 100).toFixed(1)}% over ${e5.h} days). The quiet spell tends to end; it does not promise an unusually big move.`
  : "";
const DIRECTION_LINE = bbDirectionResults.members.every((m) => m.pass) ? "squeeze break-ups with the trend beat SPY after costs on held-out years" : "squeeze break-ups with the trend did not beat SPY after costs";

type Key = "s" | "v" | "rule" | "close" | "width" | "pct" | "days" | "pctB" | "brk" | "volX" | "toUpper" | "toLower" | "vol20";
const PHONE: ReadonlySet<Key> = new Set(["v", "pct", "brk"]);
const COLS: ReadonlyArray<{ k: Exclude<Key, "s" | "v" | "rule">; label: string; title: string }> = [
  { k: "pct", label: "Vs past year", title: "Today's band width against the market's own last 250 trading days: the share of those days with narrower bands. 0% = the narrowest of its year." },
  { k: "width", label: "Band width", title: "Bandwidth: upper band minus lower band, as a share of the 20-day average price" },
  { k: "pctB", label: "%B", title: "Where the close sits between the bands (%B): 0% on the lower band, 100% on the upper band, above 100% outside it" },
  { k: "days", label: "Days quiet", title: "Trading days in a row, up to the last stored session, with the bands in the narrowest 20% of the market's past year" },
  { k: "brk", label: "Band broke", title: `The most recent first close outside the band after a squeeze (narrowest 20% on one of the 5 sessions before), in the last ${BB.breakLook} trading days: up or down, and the date. "Not yet": no such close.` },
  { k: "volX", label: "Vol on break", title: "Volume on the break session over its mean of the 20 sessions before (stored daily volumes only). \"no break\": nothing to measure; \"not stored\": the daily volumes are not kept for that stock (hover for which)." },
  { k: "toUpper", label: "To upper", title: "How far the close must rise to touch the upper band, as a share of the close (negative: already above it)" },
  { k: "toLower", label: "To lower", title: "How far the close must fall to touch the lower band, as a share of the close (negative: already below it)" },
  { k: "close", label: "Last close", title: "The stored close the bands are worked out from" },
  { k: "vol20", label: "Avg volume", title: "Mean shares traded a day over the last 20 stored trading days (Marketstack's daily store, or the chart's own volumes for the breakout reader's markets). Where neither holds the stock, FINRA's average daily volume for its newest short-interest period (marked F, with the settlement day on hover). A dash when none is stored." },
];
const pctText = (x: number) => `${Math.round(x * 100)}%`;
const signed = (x: number | undefined) => (x == null ? "–" : `${x >= 0 ? "" : "−"}${Math.abs(x * 100).toFixed(1)}%`);
const vol = (x: number | null) => (x == null ? "–" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${Math.round(x / 1e3)}K` : String(Math.round(x)));
const SHOW = 50;
const KIND_WORD: Record<BbKind, string> = { stock: "Stock", etf: "Fund (ETF)", crypto: "Coin", futures: "Future" };
const KINDS = ["all", "stock", "etf", "crypto", "futures"] as const;
const LISTS = ["tightest", "up", "down", "rule", "all"] as const;
type List = (typeof LISTS)[number];
const LIST_WORD: Record<List, string> = { tightest: "Tightest bands", up: "Broke up", down: "Broke down", rule: "Meets the breakout rule", all: "Every row kept" };

function breakCell(r: BbRow) {
  if (r.brk === undefined) return <span className="text-muted" title="Stored before the break was read">–</span>;
  if (!r.brk) return <span className="text-muted">not yet</span>;
  const up = r.brk.dir === "up";
  return (
    <span className={up ? "text-up" : "text-down"} title={`First close ${up ? "above the upper" : "below the lower"} band on ${r.brk.day}, ${r.brk.ago === 0 ? "the last stored session" : `${r.brk.ago} session${r.brk.ago === 1 ? "" : "s"} before the last`}; trend at the break ${r.brk.trend == null ? "not read" : r.brk.trend ? "up (above its 50-day average and stronger than SPY over 63 sessions)" : "not up"}`}>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span> {up ? "up" : "down"} <span className="text-xs text-muted">{r.brk.day.slice(5)}</span>
    </span>
  );
}

/** tabs11: the band-breakout rule's own result for a row (its test failed, so it never sets the row's verdict). */
const metRule = (r: BbRow) => isBuyCode(r.v) || /^meets the breakout rule/.test(r.why ?? "");
function ruleCell(r: BbRow) {
  if (r.v == null) return <span className="text-xs text-muted" title="Stored before the rule was read; the next build fills it">not read yet</span>;
  if (metRule(r)) return <span className="text-xs font-semibold text-fg" title={r.why || "meets the breakout rule"}>met</span>;
  return <span className="text-xs text-muted">{r.why || "not met"}</span>;
}

function cell(r: BbRow, k: Exclude<Key, "s" | "v" | "rule">) {
  switch (k) {
    case "close": return fmtPrice(r.close);
    case "width": return `${(r.width * 100).toFixed(1)}%`;
    case "pct": return pctText(r.pct);
    case "days": return r.days ? String(r.days) : "–";
    case "pctB": return <span title={bandPlace(r.pctB)}>{pctText(r.pctB)} <span className="text-xs text-muted">{bandPlace(r.pctB)}</span></span>;
    case "brk": return breakCell(r);
    case "volX": {
      const gap = volXGap(r);
      if (gap || r.brk?.volX == null) return gap ? <span className="text-xs text-muted" title={gap.title}>{gap.text}</span> : "–";
      return <span className={r.brk.volX >= BB.volumeX ? "font-semibold text-fg" : ""}>{r.brk.volX.toFixed(1)}×</span>;
    }
    case "toUpper": return signed(r.toUpper);
    case "toLower": return signed(r.toLower);
    case "vol20": return r.volFrom ? <span title={`${r.volFrom}: FINRA's average daily volume for the short-interest period settled that day, not Marketstack's last 20 sessions`}>{vol(r.vol20)} <span className="text-xs text-muted">F</span></span> : vol(r.vol20);
  }
}

const sortVal = (r: BbRow, k: Key, sig: ReadonlyMap<string, SignalCell>): number | string => {
  switch (k) {
    case "s": return r.s;
    case "v": return sig.get(r.s)?.rank ?? -9;
    case "rule": return metRule(r) ? 1 : r.v == null ? -1 : 0;
    case "vol20": return r.vol20 ?? -1;
    case "brk": return r.brk ? (r.brk.dir === "up" ? 100 : 50) - r.brk.ago : -1;
    case "volX": return r.brk?.volX ?? -1;
    case "toUpper": return r.toUpper ?? 9;
    case "toLower": return r.toLower ?? 9;
    default: return r[k];
  }
};

export function BbSqueeze() {
  const ask = useServerFn(loadBbSqueeze);
  const { value, copyAt, loading, failed } = useStoredRead<BbLoad>("bb-squeeze", () => ask(), (v) => !v.unavailable);
  const [price, setPrice] = useUrlState("bbprice", BB_PRICE, "any");
  const [sec, setSec] = useUrlText("bbsector");
  const [kind, setKind] = useUrlState("bbkind", KINDS, "all");
  const [list, setList] = useUrlState("bblist", LISTS, "tightest");
  const [sort, setSort] = useState<{ k: Key; dir: 1 | -1 }>({ k: "pct", dir: 1 });
  const [all, setAll] = useState(false);
  const [wide, setWide] = useState(false);
  const view = value?.view ?? null;
  const assets = value?.assets ?? null;
  const record = view?.record ?? untestedBreak();
  // Stocks from the stored closes (the tightest, then every break kept); coins, futures, funds and stocks the stored
  // closes do not hold from the breakout reader's charts.
  const pool = useMemo(() => {
    const tight = (view?.rows ?? []).map((r) => ({ ...r, k: r.k ?? ("stock" as BbKind) }));
    const extra = (view?.extra ?? []).map((r) => ({ ...r, k: r.k ?? ("stock" as BbKind) }));
    const have = new Set([...tight, ...extra].map((r) => r.s));
    const fromAssets = (assets?.rows ?? []).filter((r) => !have.has(r.s));
    return { tight: [...tight, ...fromAssets.filter((r) => r.pct <= BB.squeezeAt)], every: [...tight, ...extra, ...fromAssets] };
  }, [view, assets]);
  // tabs11: one reading per stock site-wide. The Verdict column is the stock's own BUY or NOT A BUY (the Screener's
  // row, the market card, every other list); the band-breakout rule is its own column and never sets the verdict.
  const symbols = useMemo(() => pool.every.map((r) => r.s), [pool]);
  const sig = useSignalCells(symbols);
  const sectors = useMemo(() => [...new Set(pool.every.map((r) => r.sec).filter(Boolean))].sort(), [pool]);
  const rows = useMemo(() => {
    const base = list === "tightest" ? pool.tight : pool.every;
    const list2 = base.filter((r) =>
      (kind === "all" || r.k === kind) &&
      (r.k === "crypto" || r.k === "futures" || inPrice(r.close, price)) &&
      (!sec || r.sec === sec) &&
      (list === "up" ? r.brk?.dir === "up" : list === "down" ? r.brk?.dir === "down" : list === "rule" ? metRule(r) : true),
    );
    return [...list2].sort((a, b) => {
      const x = sortVal(a, sort.k, sig.cells);
      const y = sortVal(b, sort.k, sig.cells);
      return (x < y ? -1 : x > y ? 1 : a.pct - b.pct || a.width - b.width) * sort.dir;
    });
  }, [pool, price, sec, kind, list, sort, sig.cells]);
  const met = pool.every.filter(metRule).length;
  const shown = all ? rows : rows.slice(0, SHOW);
  const head = (k: Key, label: string, title?: string, phone = true) => {
    const on = sort.k === k;
    return (
      <th key={k} scope="col" title={title} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={`${k === "s" ? "" : "text-right"} ${phone || wide ? "" : "hidden sm:table-cell"}`}>
        <button type="button" className={`dt-sort ${on ? "text-fg" : ""}`} onClick={() => setSort((cur) => ({ k, dir: cur.k === k ? ((-cur.dir) as 1 | -1) : 1 }))}>
          {label}
          <span aria-hidden="true" className={`dt-caret ${on ? "opacity-100" : "opacity-0"}`}>{on && sort.dir === -1 ? "▼" : "▲"}</span>
        </button>
      </th>
    );
  };
  return (
    <Section
      id="tightest-bands"
      title="Bollinger bands"
      what={<>How tight each market&apos;s <Term id="bollinger-bands">price bands</Term> are against its own year. Which way they broke. Each row&apos;s one BUY or NOT A BUY, the same as on its Screener row.</>}
      actions={<Pill tone="muted" title={recordLine(record)}>{met ? `${met} meet the breakout rule` : "No row meets the breakout rule"}</Pill>}
      flush
    >
      <div className="space-y-2 px-4 pt-3 text-sm">
        <p>
          <span className="font-semibold">Breakout rule (its own column):</span> the bands were in their narrowest 20% of the past year, the price then closed above the upper band for the first time in the last {BB.freshAgo + 1} sessions, on at least {BB.volumeX}× its usual volume, above its 50-day average and stronger than SPY. The Verdict column is the stock&apos;s own reading from the site&apos;s signal rule; this rule does not change it.
        </p>
        <p>
          <span className="font-semibold">{record.tested ? (record.verdict === "passed" ? "Tested: passed." : `Tested: ${record.verdict}.`) : "Not tested yet."}</span>{" "}
          {record.tested && record.verdict !== "passed" ? `On held-out years, stocks meeting this rule did not beat SPY after costs (${record.effect}; ${record.cases}), so meeting it is shown, not counted as a reason to buy.` : record.tested ? `${record.effect}, ${record.cases}.` : "Until its test passes, meeting it is shown, not counted as a reason to buy."}{" "}
          {BREAK_TRADED} <TestLink id={BREAK_RULE_ID}>the test</TestLink>
        </p>
        <p>{EXPANSION_LINE} {EXPANSION_TRADED} <TestLink id={BB_EXPANSION_TEST}>the test</TestLink></p>
        <p className="text-muted">{EXPANSION_SIZE_LINE}</p>
        <p className="text-muted">
          Our other tests: {DIRECTION_LINE} without the volume rule (<TestLink id={BB_TREND_TEST}>squeeze break with the trend</TestLink>). Where the price sits in its band did not tell next week&apos;s direction (<TestLink id={BB_DIRECTION_TEST}>direction test</TestLink>). The tight-range breakout setup did not beat costs (<TestLink id={BB_BREAKOUT_TEST}>breakout test</TestLink>).
        </p>
        {view || assets ? (
          <p className="text-xs text-muted" data-bb-coverage>
            {view ? <>Read {view.eligible.toLocaleString("en-US")} of {view.scanned.toLocaleString("en-US")} stocks and funds in the stored daily closes of {view.day} (built {view.builtAt.slice(0, 16).replace("T", " ")} UTC); {view.inSqueeze.toLocaleString("en-US")} in their narrowest 20%{view.broke ? `, ${view.broke.up.toLocaleString("en-US")} broke up and ${view.broke.down.toLocaleString("en-US")} broke down in the last ${BB.breakLook} sessions, ${view.broke.ruleMet} meet the BUY rule` : ""}.{view.spyFrom ? "" : " SPY's closes were not stored, so the trend was not read."} </> : null}
            {assets ? <>Coins, futures and funds: {assets.read} of the {assets.listed} markets the breakout reader charts, session of {assets.day} (read {assets.at.slice(0, 16).replace("T", " ")} UTC).</> : " Coins, futures and funds: not stored yet (written when the breakout reader next finishes a session)."}
          </p>
        ) : null}
        <CopyNote at={copyAt} failed={failed} />
        {value?.unavailable && <p className="text-sm text-down">{value.unavailable}</p>}
      </div>
      <div className="flex flex-wrap items-end gap-3 px-4 py-3">
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Show
          <select value={list} onChange={(e) => setList(e.target.value as List)} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
            {LISTS.map((l) => <option key={l} value={l}>{LIST_WORD[l]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
            <option value="all">All</option>
            {KINDS.slice(1).map((k) => <option key={k} value={k}>{KIND_WORD[k as BbKind]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Price
          <select value={price} onChange={(e) => setPrice(e.target.value as (typeof BB_PRICE)[number])} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
            <option value="any">Any (stocks and funds $5+)</option>
            <option value="5-20">$5-20</option>
            <option value="20-100">$20-100</option>
            <option value="100+">$100+</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Sector
          <select value={sec} onChange={(e) => setSec(e.target.value)} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
            <option value="">All</option>
            {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        {view && (
          <CsvButton
            name="tightest-bollinger-bands"
            header={["symbol", "name", "kind", "sector", "verdict", "breakout_rule", "close", "pct_b", "band_width", "width_percentile_250d", "days_in_narrowest_20pct", "break", "break_day", "volume_on_break_x", "trend_at_break", "to_upper_band", "to_lower_band", "avg_volume_20d", "as_of"]}
            rows={rows.map((r) => { const c = sig.cells.get(r.s); return [r.s, r.n, r.k ?? "stock", r.sec, c ? verdictWord(c.board ?? "stocks-indicator", isBuyCode(c.code)) : "not read", r.v == null ? "not read" : metRule(r) ? "met" : r.why || "not met", r.close, r.pctB, r.width, r.pct, r.days, r.brk?.dir ?? (r.brk === null ? "not yet" : ""), r.brk?.day ?? "", r.brk?.volX ?? "", r.brk?.trend == null ? "" : String(r.brk.trend), r.toUpper ?? "", r.toLower ?? "", r.vol20 ?? "", view.day]; })}
          />
        )}
      </div>
      {loading && !value ? (
        <div className="px-4 pb-4"><Skeleton rows={8} label="Loading the tightest bands" /></div>
      ) : !view && !assets ? (
        <div className="px-4 pb-4">{failed ? <ErrorState detail="The stored list could not be read." /> : <EmptyState title="No list stored yet." reason="It is built from stored closes after the nightly scan of every stock." />}</div>
      ) : !rows.length ? (
        <div className="px-4 pb-4"><EmptyState title="No stock matches these filters." reason="Clear a filter to see the rest." /></div>
      ) : (
        <>
          <div className="dt-scroll overflow-auto border-t border-border" style={{ maxHeight: "70vh" }}>
            <table className="dt">
              <caption className="sr-only">Stocks with the tightest Bollinger bands against their own past year</caption>
              <thead>
                <tr>
                  {head("s", "Ticker")}
                  {head("v", "Verdict", "The stock's one BUY or NOT A BUY after the last stored close: the same reading as its Screener row and its market page")}
                  {head("rule", "Breakout rule", "Whether the row meets the band-breakout rule above, or the first part it misses. Its test did not beat SPY after costs, so it never sets the verdict.", false)}
                  <th scope="col" className={`text-right ${wide ? "" : "hidden sm:table-cell"}`} title={`${NOW_HEADER_TITLE} The bands use the stored close.`}>Now</th>
                  {COLS.map((c) => head(c.k, c.label, c.title, PHONE.has(c.k)))}
                  <th scope="col" className={wide ? "" : "hidden sm:table-cell"}>Sector</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.s} data-bb-row={r.s}>
                    <td>
                      <TickerLink symbol={r.s} name={r.n} />
                      <span className="ml-1.5 hidden text-xs text-muted sm:inline">{r.n.length > 22 ? `${r.n.slice(0, 21)}…` : r.n}</span>
                      {r.k && r.k !== "stock" ? <span className="ml-1.5 text-[10px] uppercase text-muted">{KIND_WORD[r.k]}</span> : null}
                    </td>
                    <td className="max-w-[16rem]">
                      <SignalCellView cell={sig.cells.get(r.s)} notRead={sig.notRead.get(r.s)} />
                    </td>
                    <td className={`max-w-[14rem] ${wide ? "" : "hidden sm:table-cell"}`}>{ruleCell(r)}</td>
                    <td className={`num whitespace-nowrap text-right ${wide ? "" : "hidden sm:table-cell"}`}><NowCell id={r.s} /></td>
                    {COLS.map((c) => (
                      <td key={c.k} className={`num whitespace-nowrap text-right ${PHONE.has(c.k) || wide ? "" : "hidden sm:table-cell"}`}>{cell(r, c.k)}</td>
                    ))}
                    <td className={`whitespace-nowrap ${wide ? "" : "hidden sm:table-cell"}`}>{r.sec || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2 px-4 py-2">
            <button type="button" aria-expanded={wide} onClick={() => setWide((on) => !on)} className="min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg sm:hidden">
              {wide ? "Fewer columns" : `More columns (${COLS.length + 5} in all)`}
            </button>
            {rows.length > SHOW && (
              <button type="button" onClick={() => setAll((on) => !on)} className="min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg">
                {all ? `Show the first ${SHOW}` : `Show all ${rows.length}`}
              </button>
            )}
          </div>
        </>
      )}
      <Fold summary="How this list is worked out" hint="bands, the yearly comparison and what is left out" className="mx-4 mb-3" inset>
        <p className="text-xs text-muted">
          Bands: the 20-day average close, plus and minus two population standard deviations of those 20 closes (divided by 20, not 19). %B = (close − lower) / (upper − lower). Width is the gap between the bands over the average. Each stock&apos;s width today is ranked against its own last {BB.window} trading days. Stocks at ${BB.minPrice} or more with a full year of stored closes are read; a stock with an unexplained one-day jump of 30% or more is left out until the split is on file.
          {view ? ` Left out today: ${view.short} short of a year, ${view.under5} under $${BB.minPrice}, ${view.suspect} with a jump.` : ""} The list keeps the {BB.keep} tightest and up to {BB.keepExtra} more with a break in the last {BB.breakLook} sessions. Coins and futures are read at any price; the breakout rule was tested on US stocks only. Volume on the break needs the break session&apos;s volume and the 20 before it stored (Marketstack&apos;s daily store for stocks, the chart&apos;s own volumes for the breakout reader&apos;s markets).
        </p>
      </Fold>
    </Section>
  );
}
