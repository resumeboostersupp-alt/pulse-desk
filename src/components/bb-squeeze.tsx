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
import { BB, BB_PRICE, bandPlace, inPrice, type BbRow } from "@/lib/bb-squeeze";
import { bbDirectionResults, bbExpansionResults } from "@/lib/bb-squeeze-results";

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

type Key = "s" | "close" | "width" | "pct" | "days" | "pctB" | "vol20";
const PHONE: ReadonlySet<Key> = new Set(["width", "pct"]);
const COLS: ReadonlyArray<{ k: Exclude<Key, "s">; label: string; title: string }> = [
  { k: "pct", label: "Vs past year", title: "Today's band width against the stock's own last 250 trading days: the share of those days with narrower bands. 0% = the narrowest of its year." },
  { k: "width", label: "Band width", title: "Upper band minus lower band, as a share of the 20-day average price" },
  { k: "close", label: "Last close", title: "The stored close the bands are worked out from" },
  { k: "days", label: "Days quiet", title: "Trading days in a row, up to today, with the bands in the stock's narrowest 20% of its past year" },
  { k: "pctB", label: "Where in band", title: "Where the close sits between the bands (%b): 0% on the lower band, 100% on the upper band" },
  { k: "vol20", label: "Avg volume", title: "Mean shares traded a day over the last 20 stored trading days (Marketstack's daily store). Where that store does not hold the stock, FINRA's average daily volume for its newest short-interest period (marked F, with the settlement day on hover). A dash when neither is stored." },
];
const pctText = (x: number) => `${Math.round(x * 100)}%`;
const vol = (x: number | null) => (x == null ? "–" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${Math.round(x / 1e3)}K` : String(Math.round(x)));
const SHOW = 50;

function cell(r: BbRow, k: Exclude<Key, "s">) {
  switch (k) {
    case "close": return fmtPrice(r.close);
    case "width": return `${(r.width * 100).toFixed(1)}%`;
    case "pct": return pctText(r.pct);
    case "days": return r.days ? String(r.days) : "–";
    case "pctB": return <span title={bandPlace(r.pctB)}>{pctText(r.pctB)} <span className="text-xs text-muted">{bandPlace(r.pctB)}</span></span>;
    case "vol20": return r.volFrom ? <span title={`${r.volFrom}: FINRA's average daily volume for the short-interest period settled that day, not Marketstack's last 20 sessions`}>{vol(r.vol20)} <span className="text-xs text-muted">F</span></span> : vol(r.vol20);
  }
}

export function BbSqueeze() {
  const ask = useServerFn(loadBbSqueeze);
  const { value, copyAt, loading, failed } = useStoredRead<BbLoad>("bb-squeeze", () => ask(), (v) => !v.unavailable);
  const [price, setPrice] = useUrlState("bbprice", BB_PRICE, "any");
  const [sec, setSec] = useUrlText("bbsector");
  const [sort, setSort] = useState<{ k: Key; dir: 1 | -1 }>({ k: "pct", dir: 1 });
  const [all, setAll] = useState(false);
  const [wide, setWide] = useState(false);
  const view = value?.view ?? null;
  const sectors = useMemo(() => [...new Set((view?.rows ?? []).map((r) => r.sec).filter(Boolean))].sort(), [view]);
  const rows = useMemo(() => {
    const list = (view?.rows ?? []).filter((r) => inPrice(r.close, price) && (!sec || r.sec === sec));
    if (sort.k === "pct" && sort.dir === 1) return list; // the stored order: percentile, then width, then symbol
    const val = (r: BbRow) => (sort.k === "s" ? r.s : sort.k === "vol20" ? r.vol20 ?? -1 : r[sort.k]);
    return [...list].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : a.pct - b.pct || a.width - b.width) * sort.dir;
    });
  }, [view, price, sec, sort]);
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
      title="Tightest Bollinger bands"
      what={<>Stocks whose <Term id="bollinger-bands">price bands</Term> are narrowest against their own past year.</>}
      actions={<Pill tone="muted" title="Describes how quiet a price has been. Its test was about the size of the next move only (it passed on history); its direction test did not pass.">Descriptive — not a buy signal</Pill>}
      flush
    >
      <div className="space-y-2 px-4 pt-3 text-sm">
        <p>Narrowest bands vs its own past year: price has been unusually quiet.</p>
        <p>{EXPANSION_LINE} <TestLink id={BB_EXPANSION_TEST}>the test</TestLink></p>
        <p className="text-muted">{EXPANSION_SIZE_LINE}</p>
        <p className="text-muted">
          Our tests: {DIRECTION_LINE} (<TestLink id={BB_TREND_TEST}>squeeze break with the trend</TestLink>). Where the price sits in its band did not tell next week&apos;s direction (<TestLink id={BB_DIRECTION_TEST}>direction test</TestLink>). The tight-range breakout setup did not beat costs (<TestLink id={BB_BREAKOUT_TEST}>breakout test</TestLink>).
        </p>
        {view ? (
          <p className="text-xs text-muted">
            From stored closes of {view.day}. {view.eligible.toLocaleString("en-US")} stocks have a full year of bands; {view.inSqueeze.toLocaleString("en-US")} are in their narrowest 20%.
          </p>
        ) : null}
        <CopyNote at={copyAt} failed={failed} />
        {value?.unavailable && <p className="text-sm text-down">{value.unavailable}</p>}
      </div>
      <div className="flex flex-wrap items-end gap-3 px-4 py-3">
        <label className="flex items-center gap-1.5 text-xs text-muted">
          Price
          <select value={price} onChange={(e) => setPrice(e.target.value as (typeof BB_PRICE)[number])} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
            <option value="any">Any ($5+)</option>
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
            header={["symbol", "name", "sector", "close", "band_width", "width_percentile_250d", "days_in_narrowest_20pct", "pct_b", "avg_volume_20d", "as_of"]}
            rows={rows.map((r) => [r.s, r.n, r.sec, r.close, r.width, r.pct, r.days, r.pctB, r.vol20 ?? "", view.day])}
          />
        )}
      </div>
      {loading && !value ? (
        <div className="px-4 pb-4"><Skeleton rows={8} label="Loading the tightest bands" /></div>
      ) : !view ? (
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
                  <th scope="col" className={`text-right ${wide ? "" : "hidden sm:table-cell"}`} title={`${NOW_HEADER_TITLE} The bands use the stored close.`}>Now</th>
                  {COLS.map((c) => head(c.k, c.label, c.title, PHONE.has(c.k)))}
                  <th scope="col" className={wide ? "" : "hidden sm:table-cell"}>Sector</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.s}>
                    <td>
                      <TickerLink symbol={r.s} name={r.n} />
                      <span className="ml-1.5 hidden text-xs text-muted sm:inline">{r.n.length > 22 ? `${r.n.slice(0, 21)}…` : r.n}</span>
                    </td>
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
              {wide ? "Fewer columns" : `More columns (${COLS.length + 3} in all)`}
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
          Bands: the 20-day average close, plus and minus two standard deviations of those closes. Width is the gap between the bands over the average. Each stock&apos;s width today is ranked against its own last {BB.window} trading days. Stocks at ${BB.minPrice} or more with a full year of stored closes are read; a stock with an unexplained one-day jump of 30% or more is left out until the split is on file.
          {view ? ` Left out today: ${view.short} short of a year, ${view.under5} under $${BB.minPrice}, ${view.suspect} with a jump.` : ""} The list keeps the {BB.keep} tightest.
        </p>
      </Fold>
    </Section>
  );
}
