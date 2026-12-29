import { useMemo, useRef, useState } from "react";
import { day, tone, when } from "@/components/feed-panel";
import { LiveQuote } from "@/components/ui/live-quote";
import { pickPrice } from "@/lib/stream-hub";
import { useStreamPrice } from "@/lib/use-stream-price";
import { useSpotBackup } from "@/lib/use-spot-backup";
import { secondSourceCheck, secondSourceLine } from "@/lib/commodity-second";
import type { CommoditiesView } from "@/lib/commodities.functions";
import type { CommodityDef } from "@/lib/outside/commodities";
import { DASH, pctText } from "@/lib/commodity-reads";
import { dayLead } from "@/lib/markets-lead";
import { basis, basisInSync, columnMax, curveWords, frontContract, gasDemandWords, heatLevel, outlookTally, overviewRows, sortRows, type OverviewRow, type SortKey } from "@/lib/commodity-overview";
import { easternWhen, nextReleases } from "@/lib/commodity-calendar";
import { FAO_CREDIT, FAO_PAGE, PINK_CREDIT, PINK_PAGE, monthWords, type WorldSeries } from "@/lib/outside/world-prices";
import { USDM_PAGE } from "@/lib/outside/weather-sweep";
import { CPC_PAGE_610, CPC_PAGE_814 } from "@/lib/outside/cpc-outlooks";
import { Fold } from "@/components/ui/fold";
import { rollJoinText } from "@/lib/tab-extras";
import { TabBuyLine } from "@/components/tab-buy-line";
import { BuysOnlyToggle, SignalCellView, buysOnly, bySignal, useSignalCells } from "@/components/signals-today";

// Commodities tab, round 2 (2026-12-07): the overview table, the release strip, world prices (monthly), spot against
// future for gold and silver, and weather for crops and gas demand. Every figure names its source and date; nothing
// here is a forecast, and none of it is used in any score.

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const ext = { target: "_blank", rel: "noreferrer", className: "underline underline-offset-2" } as const;
const fix = (x: number | null | undefined, d = 2) => (ok(x) ? x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : DASH);

// Literal class names so the stylesheet keeps them.
const HEAT: Record<number, string> = { [-3]: "bg-down/40 [&_.text-down]:text-fg", [-2]: "bg-down/25 [&_.text-down]:text-fg", [-1]: "bg-down/10", 0: "", 1: "bg-up/10", 2: "bg-up/25 [&_.text-up]:text-fg", 3: "bg-up/40 [&_.text-up]:text-fg" };

// ---------------------------------------------------------------- overview

const COLS: Array<{ key: Exclude<SortKey, "name">; label: string; title: string; centre?: number }> = [
  { key: "d1", label: "Day", title: "Change on the last close before" },
  { key: "w1", label: "1 wk", title: "Change on the close a week earlier" },
  { key: "m1", label: "1 mo", title: "Change on the close 30 days earlier" },
  { key: "ytd", label: "YTD", title: "Change since the last close of last year" },
  { key: "y1", label: "1 yr", title: "Change on the close a year earlier" },
  { key: "place52", label: "52-wk range", title: "Where the last close sits between the 52-week low (left) and high (right)", centre: 0.5 },
  { key: "roll12", label: "Curve", title: "Front against the month about a year later: backwardation when the later month is cheaper, with the roll yield a year (positive = backwardation)" },
  { key: "cotPct", label: "Funds, 3-yr %ile", title: "CFTC managed-money net as a percentile of the last three years of weeks", centre: 0.5 },
  { key: "seasonMedian", label: "This month, past yrs", title: "Median change over this calendar month in past years (up to ten)" },
];

// uiux7 C (phone): below 640 px the table keeps Market, Last, Day and 1 mo (it fits a 375 px screen); "More columns"
// brings the rest back.
const PHONE_COLS: ReadonlySet<string> = new Set(["d1", "m1"]);
const phoneCls = (key: string, all: boolean) => (all || PHONE_COLS.has(key) ? "" : "hidden sm:table-cell");

function Cell({ r, k, max, centre, extra = "" }: { r: OverviewRow; k: Exclude<SortKey, "name">; max: number; centre?: number; extra?: string }) {
  const v = r[k];
  const heat = HEAT[heatLevel(v as number | null, max, centre ?? 0)];
  let body: React.ReactNode;
  if (k === "place52")
    body = ok(r.place52) ? (
      <span className="inline-flex items-center gap-1" title={`52-week range ${fix(r.lo52, r.dp)}–${fix(r.hi52, r.dp)}`}>
        <span role="img" className="relative inline-block h-1.5 w-14 rounded-full bg-surface-2" aria-label={`${Math.round(r.place52 * 100)}% of the way from the 52-week low to the high`}>
          <span className="absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-primary" style={{ left: `${Math.min(100, Math.max(0, r.place52 * 100))}%` }} />
        </span>
        <span>{Math.round(r.place52 * 100)}%</span>
      </span>
    ) : (
      DASH
    );
  else if (k === "roll12") {
    // commodities4: the word and the number describe the same months (curveWords).
    const cw = curveWords(r.shape, r.roll12);
    body = (
      <span title={r.rollMonths ? `Roll yield from ${r.rollMonths}, a year (positive = the later month is cheaper)` : "No contract about a year out answered: the word is the next month against the front"}>
        {cw.word ?? DASH} {ok(r.roll12) ? <span className={tone(r.roll12)}>{pctText(r.roll12)}</span> : ""}
        {cw.near && <span className="block text-[10px] text-muted">{cw.near}</span>}
      </span>
    );
  }
  else if (k === "cotPct") body = ok(r.cotPct) ? <span title={`${r.cotWeeks ?? DASH} weeks, latest ${day(r.cotDate)}`}>{Math.round(r.cotPct * 100)}</span> : DASH;
  else if (k === "seasonMedian") body = ok(r.seasonMedian) ? <span title={`${r.seasonYears} years`} className={tone(r.seasonMedian)}>{pctText(r.seasonMedian)}</span> : DASH;
  else body = <span className={tone(v as number | null)}>{pctText(v as number | null)}</span>;
  return <td className={`whitespace-nowrap px-2 py-1 text-right font-mono ${heat} ${extra}`}>{body}</td>;
}

/** The day in one line (tabs upgrade 2026-12-07); the counting is dayLead in markets-lead.ts. */
function DayLead({ rows, readAt }: { rows: OverviewRow[]; readAt: string | null }) {
  const d = dayLead(rows);
  if (!d.up && !d.down) return null;
  // tabs29: the day the closes belong to, not only when they were read (over a weekend the two are days apart).
  const last = Math.max(0, ...rows.map((r) => r.lastAt ?? 0));
  const closeDay = last ? new Date(last).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" }) : null;
  return (
    <p className="mt-1 text-sm">
      Over the last daily close: {d.up} of {rows.length} up, {d.down} down.
      {d.top ? <> Biggest rise: {d.top.name} <span className={`font-mono ${tone(d.top.d1)}`}>{pctText(d.top.d1)}</span>.</> : null}
      {d.bottom ? <> Biggest fall: {d.bottom.name} <span className={`font-mono ${tone(d.bottom.d1)}`}>{pctText(d.bottom.d1)}</span>.</> : null}
      <span className="block text-xs text-muted">Source: Yahoo Finance daily closes of each front-month future{closeDay ? `, the newest of ${closeDay}` : ""} · read {when(readAt)}. A description, not a forecast.</span>
    </p>
  );
}

// uiux7: aria-sort belongs on the header cell (it sat on the button, where screen readers do not read it).
const ariaSortOf = (sort: { key: SortKey | "signal" | null; dir: "asc" | "desc" }, key: SortKey): "ascending" | "descending" | "none" => (sort.key === key ? (sort.dir === "desc" ? "descending" : "ascending") : "none");

/** One sortable table of every commodity; a row click scrolls to its card. */
export function CommodityOverview({ v, onPick }: { v: CommoditiesView; onPick?: (id: string) => void }) {
  const now = Date.parse(v.at) || Date.now();
  const rows = useMemo(() => overviewRows({ rows: v.prices.data?.rows ?? null, curves: v.curves.data ?? null, cot: v.cot.data ?? null, seasons: v.seasons.data ?? null, now }), [v, now]);
  // signals1: a Signal column from the stored coins-and-futures readings (the breakout check's daily charts).
  const signalCells = useSignalCells();
  // commodities4: each last close against Marketstack's stored price for the same session.
  const second = useMemo(() => secondSourceCheck(v.prices.data?.rows ?? null, v.second ?? null), [v]);
  const [sort, setSort] = useState<{ key: SortKey | "signal" | null; dir: "asc" | "desc" }>({ key: null, dir: "desc" });
  const [allCols, setAllCols] = useState(false);
  const [onlyBuys, setOnlyBuys] = useState(false);
  const kept = onlyBuys ? buysOnly(rows, (r) => r.yahoo, signalCells.cells) : rows;
  const shown = sort.key === "signal" ? bySignal(kept, (r) => r.yahoo, signalCells.cells, sort.dir === "desc") : sort.key ? sortRows(kept, sort.key, sort.dir) : kept;
  const max = useMemo(() => Object.fromEntries(COLS.map((c) => [c.key, columnMax(rows, c.key, c.centre ?? 0)])) as Record<string, number>, [rows]);
  const click = (key: SortKey | "signal") => setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: key === "name" ? "asc" : "desc" }));
  // A card hidden by the group filter is shown first (onPick), then scrolled to.
  const go = (id: string) => {
    const el = document.getElementById(`commod-${id}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else onPick?.(id);
  };
  const buyItems = useMemo(() => rows.map((r) => ({ show: r.name, keys: [r.yahoo] })), [rows]);
  const arrow = (key: SortKey | "signal") => (sort.key === key ? (sort.dir === "desc" ? " ↓" : " ↑") : "");
  const monthName = new Date(now).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <h2 className="text-sm font-medium">Every market at a glance</h2>
      <DayLead rows={rows} readAt={v.prices.readAt} />
      {/* tabs12: which commodities read BUY today (the front-month future's shared reading), each opening its card. */}
      <TabBuyLine className="mt-2" items={buyItems} what="commodities" board="futures" onOpen={(name) => { const r = rows.find((x) => x.name === name); if (r) go(r.id); }} />
      <div className="my-1"><BuysOnlyToggle on={onlyBuys} onChange={setOnlyBuys} /></div>
      <p className="text-xs text-muted">
        Click a heading to sort, a row to jump to its card. Colour shows each column&apos;s biggest moves (green up, red down). Prices follow the live stream while a market trades; the changes are from daily closes.
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className={`w-full text-left text-xs ${allCols ? "min-w-[980px]" : "sm:min-w-[980px]"}`}>
          <thead className="text-muted">
            <tr>
              <th className="sticky left-0 z-10 bg-surface py-1 pr-2 font-normal" aria-sort={ariaSortOf(sort, "name")}>
                <button type="button" className="min-h-8 hover:text-fg" onClick={() => click("name")}>Market{arrow("name")}</button>
              </th>
              <th className="px-2 py-1 text-right font-normal">Last</th>
              <th className="px-2 py-1 font-normal" title="BUY or NOT A BUY for the front-month future, from the daily charts the breakout check reads. Sorts BUY first. Not tested yet." aria-sort={sort.key === "signal" ? (sort.dir === "desc" ? "descending" : "ascending") : "none"}>
                <button type="button" className="min-h-8 whitespace-nowrap hover:text-fg" onClick={() => click("signal")}>Signal{arrow("signal")}</button>
              </th>
              {COLS.map((c) => (
                <th key={c.key} className={`px-2 py-1 text-right font-normal ${phoneCls(c.key, allCols)}`} title={c.title} aria-sort={ariaSortOf(sort, c.key)}>
                  <button type="button" className="min-h-8 whitespace-nowrap hover:text-fg" onClick={() => click(c.key)}>
                    {c.key === "seasonMedian" ? `${monthName}, past yrs` : c.label}
                    {arrow(c.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="cursor-pointer border-t border-border hover:bg-surface-2" onClick={() => go(r.id)}>
                <td className="sticky left-0 z-10 max-w-[9rem] bg-surface py-1 pr-2 sm:max-w-none sm:whitespace-nowrap">
                  <button type="button" className="cell-tap text-left hover:underline" onClick={(e) => { e.stopPropagation(); go(r.id); }}>
                    {r.name}
                  </button>
                  <span className="block text-[10px] text-muted">{r.group} · {r.unit}</span>
                  {r.rollJoin && <span className="block text-[10px] text-muted" title={rollJoinText(r.rollJoin) ?? undefined}>rolled {r.rollJoin.day.slice(5)}: joined at the roll</span>}
                  {r.emptyWhy && <span className="block text-[10px] text-muted">{r.emptyWhy}</span>}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right">
                  <LiveQuote id={r.yahoo} kind="futures" fallback={{ price: r.price, asOf: r.lastAt }} digits={r.dp} staleAge={false} />
                </td>
                <td className="whitespace-nowrap px-2 py-1"><SignalCellView cell={signalCells.cells.get(r.yahoo)} /></td>
                {COLS.map((c) => (
                  <Cell key={c.key} r={r} k={c.key} max={max[c.key] ?? 0} centre={c.centre} extra={phoneCls(c.key, allCols)} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {second && <p className="mt-2 text-xs text-muted" data-second-source="">{secondSourceLine(second)}</p>}
      <button type="button" aria-expanded={allCols} onClick={() => setAllCols((on) => !on)} className="mt-2 min-h-11 rounded-lg border border-border px-3 text-sm text-muted hover:text-fg sm:hidden">
        {allCols ? "Fewer columns" : `More columns (${COLS.length + 2} in all)`}
      </button>
      <Fold summary="How this is worked out" hint="sources, read times and what each column is" className="mt-2" inset>
      <p className="text-[11px] text-muted">
        Changes from Yahoo Finance daily closes of each front-month future ({v.prices.readAt ? `read ${when(v.prices.readAt)}` : "not read yet"}); curve from the listed months ({v.curves.readAt ? `read ${when(v.curves.readAt)}` : "not read yet"}); roll yield = (front ÷ the month about a year later − 1), scaled to a year. Fund percentile: the share of CFTC weekly reports over three years with a lower managed-money net ({v.cot.readAt ? `read ${when(v.cot.readAt)}` : "not read yet"}). Past-years column: the median of up to ten past {monthName}s, a description, not a prediction. Missing figures show {DASH}.
      </p>
      </Fold>
    </section>
  );
}

// ---------------------------------------------------------------- release strip

/** The next EIA, CFTC and USDA releases, US Eastern. */
export function ReleaseStrip({ now }: { now: number }) {
  const list = nextReleases(now);
  return (
    <section aria-label="Next reports" className="flex gap-2 overflow-x-auto pb-1">
      {list.map((r) => (
        <div key={r.id} className="min-w-[220px] shrink-0 rounded-lg border border-border px-3 py-2 text-xs">
          <p className="text-muted">{r.name}</p>
          <p className="font-mono text-sm">{easternWhen(r.at)}</p>
          <p className="text-[11px] text-muted">
            {r.note}{" "}
            <a href={r.url} {...ext}>Schedule</a>
          </p>
        </div>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------- world prices

function Spark({ points }: { points: WorldSeries["points"] }) {
  if (points.length < 2) return <span className="text-muted">{DASH}</span>;
  const vs = points.map((p) => p.value);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const w = 84;
  const h = 22;
  const xy = points.map((p, i) => `${((i / (points.length - 1)) * w).toFixed(1)},${(hi > lo ? h - ((p.value - lo) / (hi - lo)) * h : h / 2).toFixed(1)}`);
  const up = vs[vs.length - 1] >= vs[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={up ? "text-up" : "text-down"} role="img" aria-label={`${monthWords(points[0].month)} to ${monthWords(points[points.length - 1].month)}: ${fix(vs[0])} to ${fix(vs[vs.length - 1])}`}>
      <polyline points={xy.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function WorldTable({ series }: { series: WorldSeries[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="sticky left-0 bg-surface py-1 pr-2 font-normal">Benchmark</th>
            <th className="px-2 py-1 text-right font-normal">Month</th>
            <th className="px-2 py-1 text-right font-normal">Price</th>
            <th className="px-2 py-1 text-right font-normal">On the month</th>
            <th className="px-2 py-1 text-right font-normal">On the year</th>
            <th className="px-2 py-1 text-right font-normal">Last 12 months</th>
          </tr>
        </thead>
        <tbody>
          {series.map((s) => {
            const last = s.points[s.points.length - 1];
            return (
              <tr key={s.id} className="border-t border-border">
                <td className="sticky left-0 bg-surface py-1 pr-2">
                  {s.name}
                  <span className="block text-[10px] text-muted">{s.unit}</span>
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right">{monthWords(last?.month)}</td>
                <td className="px-2 py-1 text-right font-mono">{fix(last?.value, last && last.value < 10 ? 2 : last && last.value < 1000 ? 1 : 0)}</td>
                <td className={`px-2 py-1 text-right font-mono ${tone(s.m1)}`}>{pctText(s.m1)}</td>
                <td className={`px-2 py-1 text-right font-mono ${tone(s.y1)}`}>{pctText(s.y1)}</td>
                <td className="px-2 py-1 text-right">
                  <Spark points={s.points} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Monthly global benchmarks: the World Bank Pink Sheet and the FAO Food Price Index. */
export function WorldPrices({ v }: { v: CommoditiesView }) {
  const p = v.pink.data;
  const f = v.fao.data;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-3">
      <div>
        <h3 className="text-sm font-medium">World prices, monthly</h3>
        <p className="text-xs text-muted">Global benchmarks that no free daily feed carries: monthly averages, published early the next month. Context, not a prediction.</p>
      </div>
      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">World Bank (Pink Sheet)</h4>
        {p ? (
          <>
            <WorldTable series={p.series} />
            <p className="mt-1 text-[11px] text-muted">
              Monthly averages in US dollars, latest month {monthWords(p.latest)}; file updated {day(p.updated)}; read {when(v.pink.readAt)}. {p.missing.length ? `Not in the file: ${p.missing.join(", ")}. ` : ""}
              <a href={p.url ?? PINK_PAGE} {...ext}>Source file</a>. {PINK_CREDIT}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted">
            {DASH} {v.pink.note ?? "Not read yet."} The site finds the monthly file through the &quot;Monthly prices&quot; link on <a href={PINK_PAGE} {...ext}>the World Bank&apos;s commodity-markets page</a>; if that link has moved, nothing is shown.
          </p>
        )}
        {p && v.pink.note && <p className="text-[11px] text-muted">{v.pink.note}</p>}
      </div>
      <div>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">FAO Food Price Index</h4>
        {f ? (
          <>
            <WorldTable series={f.series} />
            <p className="mt-1 text-[11px] text-muted">
              Nominal index, 2014-2016 = 100, latest month {monthWords(f.latest)}; read {when(v.fao.readAt)}. <a href={FAO_PAGE} {...ext}>FAO</a>. {FAO_CREDIT}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted">{DASH} {v.fao.note ?? "Not read yet."}</p>
        )}
        {f && v.fao.note && <p className="text-[11px] text-muted">{v.fao.note}</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- spot against future

/**
 * Gold or silver: Pyth's live spot price and the gap to the front future (future − spot), in dollars and annualised
 * over the days to the contract's last trading day. Both numbers follow the stream; nothing is stored.
 */
export function SpotBasis({ def, future }: { def: CommodityDef; future: { price: number | null; asOf: number | null } }) {
  const ref = useRef<HTMLDivElement>(null);
  const spotId = def.id === "GC" ? "XAUUSD=X" : "XAGUSD=X";
  const fq = useStreamPrice(def.yahoo, "yahoo", ref);
  const sq = useStreamPrice(spotId, "yahoo", ref);
  // commodities4: Gold-API's spot (the same backup as the Live strip and the market pages) while Pyth sends none.
  const backup = useSpotBackup(!sq);
  const bk = backup[spotId] ?? null;
  const f = pickPrice(fq, future);
  const s = pickPrice(sq, bk);
  const viaBackup = s.from === "page" && s.price != null;
  const now = Math.max(f.asOf ?? 0, s.asOf ?? 0) || Date.now();
  const front = def.curve ? frontContract(def.curve.months, now) : null;
  // Only when both prices are from about the same time (dataaudit2 M6): the future falls back to a stored price.
  const synced = basisInSync(f.asOf, s.asOf);
  const b = synced ? basis(f.price, s.price, front?.lastTrade ?? null, now) : null;
  return (
    <section ref={ref}>
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Spot and future</h4>
      <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <p>
          <span className="text-muted">{viaBackup ? "Spot (Gold-API, backup) " : "Spot (Pyth) "}</span>
          <LiveQuote id={spotId} kind="fx" fallback={bk ? { price: bk.price, asOf: bk.asOf } : null} digits={def.dp + 1} />
        </p>
        <p className="text-right">
          <span className="text-muted">Future − spot </span>
          <span className={`font-mono ${tone(b?.dollars)}`}>{b ? `${b.dollars >= 0 ? "+" : "−"}$${fix(Math.abs(b.dollars), def.dp)}` : DASH}</span>
        </p>
        <p className="text-xs text-muted">{b ? `${pctText(b.pct, 2)} of spot` : DASH}</p>
        <p className="text-right text-xs text-muted">{b && ok(b.annualised) ? `${pctText(b.annualised, 2)} a year over ${b.days} days` : DASH}</p>
      </div>
      <p className="mt-1 text-[11px] text-muted">
        {!synced && f.price != null && s.price != null ? "No gap shown: the future's price and spot's are more than 30 minutes apart in time, so their difference would carry a market move. " : null}{viaBackup && s.asOf ? `Spot from Gold-API, read ${when(new Date(s.asOf).toISOString())}: a backup while the Pyth Pro stream sends nothing (Pyth has refused the site's key since 2026-12-14). ` : "Spot from the Pyth Pro stream (only while this page is open); "} the future is Yahoo&apos;s front month, which reaches the site about 10 minutes late, so the gap also carries that delay. Annualised to the {front ? `${front.label} contract's last trading day (about ${day(front.lastTrade)}, the contract Yahoo most likely follows)` : "front contract's last trading day"}. A positive gap is the usual cost of carry (interest and storage). Context, not a prediction.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- weather and crops

/** The CPC 6-10 and 8-14 day temperature outlooks at the Weather tab's stations, for gas demand. */
export function GasWeather({ v }: { v: CommoditiesView }) {
  const o = v.outlooks?.data;
  const month = new Date(Date.parse(v.at) || Date.now()).getUTCMonth();
  if (!o) return <p className="text-xs text-muted">Temperature outlook: {DASH} {v.outlooks?.note ?? "(the Weather tab's outlook feed has not been read yet)"}</p>;
  const lines = (["610temp", "814temp"] as const).map((p) => {
    const period = o.periods[p];
    const t = outlookTally(o.stations.map((s) => s.at[p]));
    return { p, period, t };
  });
  return (
    <div className="space-y-1 text-xs">
      {lines.map(({ p, period, t }) => (
        <p key={p}>
          <span className="text-muted">{p === "610temp" ? "6-10 day" : "8-14 day"} temperature outlook{period?.validFrom ? ` (${day(period.validFrom)} to ${day(period.validTo)})` : ""}: </span>
          {period ? gasDemandWords(t, month) : DASH}
          <span className="block text-[11px] text-muted">
            NOAA Climate Prediction Center, issued {day(period?.created)}, read at the {t.stations} Weather-tab cities ({o.stations.map((s) => s.place).join(", ")}), not a population- or gas-weighted national figure. <a href={p === "610temp" ? CPC_PAGE_610 : CPC_PAGE_814} {...ext}>Map</a>.
          </span>
        </p>
      ))}
    </div>
  );
}

/** Drought over the country, and the gas-demand weather, in one block near the top of the tab. */
export function WeatherAndCrops({ v }: { v: CommoditiesView }) {
  const d = v.weather?.drought?.data;
  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <h3 className="text-sm font-medium">Weather and crops</h3>
      <div className="mt-1 grid gap-3 md:grid-cols-2">
        <div className="text-xs">
          <p>
            <span className="text-muted">Lower 48 in drought (D1 or worse): </span>
            <span className="font-mono">{d ? `${fix(d.latest.d1, 1)}%` : DASH}</span>
            {d?.monthAgo && (
              <span className="text-muted">
                {" "}
                ({d.latest.d1 - d.monthAgo.d1 >= 0 ? "+" : "−"}
                {fix(Math.abs(d.latest.d1 - d.monthAgo.d1), 1)} pts over four weeks)
              </span>
            )}
          </p>
          <p className="text-[11px] text-muted">
            US Drought Monitor, map of {day(d?.latest.date)}. This is the share of all land in the lower 48, shown on the corn, soybean, wheat and cattle cards too. The Monitor&apos;s shares for corn, soybean, wheat and cattle areas are published on a separate site (agindrought.unl.edu) that this tab does not read, so crop-area figures are {DASH}. <a href={USDM_PAGE} {...ext}>Drought Monitor</a>.
          </p>
        </div>
        <div>
          <p className="text-xs font-medium">Natural gas demand weather</p>
          <GasWeather v={v} />
        </div>
      </div>
    </section>
  );
}
