import { phoneCut } from "@/components/ui/phone-list";
import { PageHeader } from "@/components/ui/page-header";
import { KEPT_SOURCE } from "@/lib/petroleum-kept";
import { NewsSentimentFold } from "@/components/news-sentiment-fold";
import { View, ViewBar, openPanel } from "@/components/ui/page-views";
import { SegmentedControl } from "@/components/ui/segmented";
import { useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Table, UNTESTED, day, tone, useFeed, when } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { LiveQuote } from "@/components/ui/live-quote";
import { signedPct } from "@/lib/desk-figures";
import { CropProgress } from "@/components/keyed-sources";
import { NassQuickStats } from "@/components/nass-quickstats";
import { loadCommoditiesView, type CommoditiesView } from "@/lib/commodities.functions";
import { COMMODITIES, COMMODITY_GROUPS, FULL_MONTH, CFTC_PAGE, YAHOO_PAGE, type CommodityDef, type CommodityGroup, type SpreadStat } from "@/lib/outside/commodities";
import { EIA_LEAF, EIA_LEAF_IDS, ESMIS_WASDE_PAGE, REAL_YIELD_PAGE, WASDE_PAGE, WNGSR_PAGE, WPSR_PAGE } from "@/lib/outside/commodity-supply";
import { NINO_PAGE, USDM_CREDIT, USDM_PAGE } from "@/lib/outside/weather-sweep";
import { headlineContract } from "@/lib/commodity-overview";
import { DASH, noSupplyNote, pctText, readLines, supplyFacts, type ReadInputs } from "@/lib/commodity-reads";
import type { FeedView } from "@/lib/feed-cache.server";
import { SeasonChart } from "@/components/macro-markets";
import { ChokepointsCard, JodiOilBlock } from "@/components/global-macro";
import { CommodityOverview, GasWeather, ReleaseStrip, SpotBasis, WeatherAndCrops, WorldPrices } from "@/components/commodities-round2";
import { FAO_PAGE, PINK_PAGE } from "@/lib/outside/world-prices";
import { SupplyShockWatch } from "@/components/supply-shock-watch";
import { Shortages } from "@/components/shortages";
import { CommodityCompanies } from "@/components/commodity-companies";
import { CASH_CARDS, CashPrices } from "@/components/cash-prices";
import { DATAMART_GUIDE } from "@/lib/mars-cash";
import { signedMinus } from "@/lib/signed-text";
import { D1_UNKNOWN, rollJoinText } from "@/lib/tab-extras";

// The Commodities tab (2026-12-06): one card per commodity, grouped Energy / Metals / Grains & oilseeds / Softs /
// Livestock. Each card leads with the price and its changes, then the supply-and-demand figures with their dates and
// sources, the futures curve, who holds the contracts, and the calendar month's past record. Every figure is context;
// none is used in any score. Method and sources are folded at the foot.

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const fix = (x: number | null | undefined, d = 2) => (ok(x) ? x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : DASH);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : DASH);
const signedWhole = (x: number | null | undefined) => (ok(x) ? signedMinus(x, 0, { group: true }) : DASH);
const ext = { target: "_blank", rel: "noreferrer", className: "underline underline-offset-2" } as const;

function Change({ label, x }: { label: string; x: number | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={`font-mono text-sm ${tone(x)}`}>{pctText(x)}</p>
    </div>
  );
}

/** A line from the 52-week low to high with a mark at the price. */
function RangeBar({ lo, hi, place, dp }: { lo: number | null; hi: number | null; place: number | null; dp: number }) {
  if (!ok(lo) || !ok(hi) || !ok(place)) return <p className="text-xs text-muted">52-week range: {DASH}</p>;
  return (
    <div className="text-xs text-muted">
      <div className="flex justify-between font-mono">
        <span>{fix(lo, dp)}</span>
        <span>52-week range</span>
        <span>{fix(hi, dp)}</span>
      </div>
      <div role="img" className="relative mt-1 h-1.5 rounded-full bg-surface-2" aria-label={`${Math.round(place * 100)}% of the way from the 52-week low to the high`}>
        <span className="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-primary" style={{ left: `${Math.min(100, Math.max(0, place * 100))}%` }} />
      </div>
    </div>
  );
}

function SpreadTile({ s }: { s: SpreadStat }) {
  const v = s.unit.startsWith("$ ") ? `$${fix(s.value, s.id === "crush" ? 2 : 2)}` : fix(s.value, s.id === "soyCorn" ? 3 : 2);
  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <p className="text-xs text-muted">{s.name}</p>
      <p className="font-mono text-base">
        {v} <span className="text-xs text-muted">{s.unit.startsWith("$ ") ? s.unit.slice(2) : s.unit === "ratio" ? "" : s.unit}</span>
      </p>
      <RangeBar lo={s.lo52} hi={s.hi52} place={s.place52} dp={2} />
      <p className="mt-1 text-[11px] text-muted">
        a year ago {fix(s.yearAgo, 2)} · {day(s.date)} · {s.legs}
      </p>
    </div>
  );
}

function inputsFor(def: CommodityDef, v: CommoditiesView): ReadInputs {
  const drought = v.weather?.drought?.data;
  const nino = v.weather?.nino?.data;
  return {
    changes: v.prices.data?.rows.find((r) => r.id === def.id)?.changes ?? null,
    curve: v.curves.data?.[def.id] ?? null,
    cot: def.cftc ? (v.cot.data?.find((c) => c.code === def.cftc) ?? null) : null,
    seasons: v.seasons.data?.[def.id] ?? null,
    petroleum: v.petroleum.data ?? null,
    gas: v.gas.data ?? null,
    sheets: v.wasde.data?.sheets ?? null,
    meats: v.wasde.data?.meats ?? null,
    wasdeReport: v.wasde.data?.report || null,
    realYields: v.realYields.data ?? null,
    spreads: v.prices.data?.spreads ?? null,
    drought: drought ? { date: drought.latest.date, d1: drought.latest.d1, monthAgoD1: drought.monthAgo?.d1 ?? null } : null,
    nino: nino ? { week: nino.latest.week, n34: nino.latest.n34 } : null,
    now: Date.parse(v.at) || Date.now(),
  };
}

function Card({ def, v }: { def: CommodityDef; v: CommoditiesView }) {
  const x = inputsFor(def, v);
  const c = x.changes;
  const facts = supplyFacts(def, x);
  const reads = readLines(def, x);
  const month = new Date(x.now).getUTCMonth();
  const seasonNow = x.seasons?.[month];
  const seasonNext = x.seasons?.[(month + 1) % 12];
  const k = x.cot;
  const contract = headlineContract(x.curve?.points, c?.price, c?.lastAt ? new Date(c.lastAt).toISOString().slice(0, 10) : null);
  return (
    <article id={`commod-${def.id}`} className="flex scroll-mt-20 flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{def.name}</h3>
          <p className="text-xs text-muted">
            {def.yahoo} · {def.unit}
          </p>
        </div>
        <div className="text-right">
          {/* The daily close, replaced by the shared stream's price (marked Live) while the contract trades and the card is on screen. */}
          <p className="font-mono text-xl"><LiveQuote id={def.yahoo} kind="futures" fallback={{ price: c && ok(c.price) ? c.price : null, asOf: c?.lastAt ?? null }} digits={def.dp} staleAge={false} /></p>
          <p className="text-[11px] text-muted">{c?.lastAt ? `close ${day(new Date(c.lastAt).toISOString())}${contract ? `, ${contract} contract` : ""}` : DASH}</p>
        </div>
      </header>

      <div className="grid grid-cols-4 gap-2">
        <Change label="Day" x={c?.d1} />
        <Change label="Week" x={c?.w1} />
        <Change label="Month" x={c?.m1} />
        <Change label="Year" x={c?.y1} />
      </div>
      {rollJoinText(c?.rollJoin) && <p className="text-xs text-muted" title="Yahoo's front-month series moved to the next contract at its newest daily bar; earlier closes are scaled by the gap so the changes and the 52-week range measure moves, not the jump between two contracts.">{rollJoinText(c?.rollJoin)}</p>}
      {c?.d1Unknown ? <p className="text-xs text-muted" title={D1_UNKNOWN.title}>{D1_UNKNOWN.text}</p> : null}
      <RangeBar lo={c?.lo52 ?? null} hi={c?.hi52 ?? null} place={c?.place52 ?? null} dp={def.dp} />

      <section>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Supply and demand</h4>
        {facts.length ? (
          <ul className="mt-1 space-y-1.5">
            {facts.map((f, i) => (
              <li key={i} className="text-sm">
                <span className="text-muted">{f.label}: </span>
                <span className="font-mono font-medium">{f.value}</span>
                {f.compare && <span className="block text-xs text-muted">{f.compare}</span>}
                <span className="block text-[11px] text-muted">
                  {f.source}, {f.date}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted">{noSupplyNote(def)}</p>
        )}
      </section>

      {/* media5: the contract's stored news, its lean and 24-hour and 7-day change, loaded when opened. */}
      <NewsSentimentFold symbol={def.yahoo} kind="futures" name={def.name} />

      {CASH_CARDS.has(def.id) && <CashPrices def={def} v={v} future={{ price: c && ok(c.price) ? c.price : null, asOf: c?.lastAt ?? null }} />}

      {def.id === "CL" && <JodiOilBlock />}

      {(def.id === "GC" || def.id === "SI") && <SpotBasis def={def} future={{ price: c && ok(c.price) ? c.price : null, asOf: c?.lastAt ?? null }} />}

      {def.id === "NG" && (
        <section>
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Weather for gas demand</h4>
          <div className="mt-1">
            <GasWeather v={v} />
          </div>
        </section>
      )}

      <section>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Futures curve</h4>
        {x.curve ? (
          <>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {x.curve.points.map((p) => (
                <span key={p.symbol} className="rounded border border-border px-2 py-0.5 text-xs">
                  {p.label} <span className="font-mono">{fix(p.price, def.dp)}</span>
                </span>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">
              Next vs front <span className={`font-mono ${tone(x.curve.frontToNext)}`}>{pctText(x.curve.frontToNext, 2)}</span> ({x.curve.shape ?? DASH}); furthest shown vs front{" "}
              <span className="font-mono">{pctText(x.curve.frontToFar, 2)}</span>
              {x.curve.points[0] ? <> · <span className={x.curve.kept ? "text-warn" : undefined}>{x.curve.kept ? "kept from an earlier read: " : ""}prices of {x.curve.points[0].date}</span></> : null}
            </p>
            <p className="text-xs text-muted">
              {x.curve.far12 && x.curve.points[0] ? (
                <>
                  {x.curve.far12.label} <span className="font-mono">{fix(x.curve.far12.price, def.dp)}</span>: roll yield from {x.curve.points[0].label}{" "}
                  <span className={`font-mono ${tone(x.curve.roll12)}`}>{pctText(x.curve.roll12, 1)}</span> a year (positive when the later month is cheaper)
                </>
              ) : (
                <>Roll yield to the month about a year out: {DASH} (no contract that far out answered)</>
              )}
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted">{DASH} (no listed months answered)</p>
        )}
      </section>

      <section>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Who holds the contracts (CFTC)</h4>
        {k ? (
          <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
            <p>
              <span className="text-muted">Hedge funds net </span>
              <span className={`font-mono ${tone(k.mmNet)}`}>{signedWhole(k.mmNet)}</span>
            </p>
            <p className="text-right text-xs text-muted">
              {ok(k.mmNetShare) ? `net ${signedPct(k.mmNetShare)} of open interest` : DASH}
            </p>
            <p className="text-xs text-muted">
              week <span className={`font-mono ${tone(k.mmChange)}`}>{signedWhole(k.mmChange)}</span>
            </p>
            <p className="text-right text-xs text-muted">{ok(k.mmPercentile) ? `above ${Math.round(k.mmPercentile * 100)}% of ${k.weeks} weeks` : DASH}</p>
            <p className="text-xs text-muted">
              Producers and users net <span className="font-mono">{signedWhole(k.prodNet)}</span>
            </p>
            <p className="text-right text-xs text-muted">
              Swap dealers net <span className="font-mono">{signedWhole(k.swapNet)}</span>
            </p>
            <p className="col-span-2 text-[11px] text-muted">Contracts, positions as of {day(k.date)}.</p>
          </div>
        ) : (
          <p className="mt-1 text-xs text-muted">{DASH}</p>
        )}
      </section>

      <section>
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">This time of year</h4>
        <p className="mt-1 text-xs text-muted">
          {[seasonNow, seasonNext].map((s, i) =>
            s && s.years ? (
              <span key={i} className="mr-3 inline-block">
                {FULL_MONTH[s.month]}: average <span className={`font-mono ${tone(s.avg)}`}>{pctText(s.avg)}</span>, higher in {Math.round((s.upShare ?? 0) * s.years)} of {s.years} years
              </span>
            ) : (
              <span key={i} className="mr-3 inline-block">{FULL_MONTH[(month + i) % 12]}: {DASH}</span>
            ),
          )}
        </p>
        <SeasonChart seasons={x.seasons} now={x.now} />
        {x.seasons && <p className="text-[11px] text-muted">Average change in each calendar month over the years of free history (this month highlighted). A description of past years, not a forecast.</p>}
      </section>

      {reads.length > 0 && (
        <section className="rounded-lg bg-bg px-3 py-2">
          <h4 className="text-xs font-medium text-muted">Where the figures stand</h4>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
            {reads.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted">{UNTESTED}</p>
        </section>
      )}
    </article>
  );
}

function SourceRow({ feed, href }: { feed: FeedView<unknown>; href: string }) {
  return (
    <li>
      <a href={href} {...ext}>
        {feed.source}
      </a>
      {feed.readAt ? ` · read ${when(feed.readAt)}` : " · not read yet"}
      {feed.refusedSince ? ` · refusing the site since ${when(feed.refusedSince)}` : ""}
      {feed.note ? ` · ${feed.note}` : ""}
      {feed.off ? ` · ${feed.off}` : ""}
    </li>
  );
}

function Details({ v }: { v: CommoditiesView }) {
  const p = v.petroleum.data;
  const g = v.gas.data;
  const w = v.wasde.data;
  const nameOf = (code: string) => COMMODITIES.find((c) => c.cftc === code)?.name ?? code;
  return (
    <div className="space-y-2">
      <Fold summary="Weekly petroleum, in full" hint="EIA, against the five years before" className="rounded-xl border border-border bg-surface">
        {p ? (
          <Table
            head={["Series", "Week", "Latest", "Week change", "5-yr average", "5-yr low–high", "vs 5-yr", "Year ago"]}
            min={720}
            rows={EIA_LEAF_IDS.filter((id) => p[id]).map((id) => {
              const s = p[id]!;
              const pc = EIA_LEAF[id].unit === "%";
              const m = (x: number | null | undefined) => (ok(x) ? (pc ? x : x / 1000) : null);
              const u = pc ? "%" : " M";
              return [
                <a key="n" href={EIA_LEAF[id].page} {...ext}>{EIA_LEAF[id].name}</a>,
                day(s.date),
                `${fix(m(s.value), 1)}${u}`,
                `${ok(s.weekChange) ? (s.weekChange > 0 ? "+" : "") : ""}${fix(m(s.weekChange), 2)}${pc ? " pts" : " M"}`,
                ok(s.avg5) ? `${fix(m(s.avg5), 1)}${u}` : DASH,
                ok(s.min5) && ok(s.max5) ? `${fix(m(s.min5), 1)}–${fix(m(s.max5), 1)}` : DASH,
                pc ? `${fix(s.vsAvg5, 1)} pts` : pctText(s.vsAvg5),
                ok(s.yearAgo) ? `${fix(m(s.yearAgo), 1)}${u}` : DASH,
              ];
            })}
          />
        ) : (
          <p className="text-muted">{DASH} {v.petroleum.note ?? ""}</p>
        )}
        {p && v.petroleum.note && <p className="mt-2 text-xs">{v.petroleum.note}</p>}
        <p className="mt-2 text-xs text-muted">Thousand-barrel figures shown in millions of barrels (M). Source: {v.petroleum.source === KEPT_SOURCE ? "EIA's weekly stocks as the Macro tab's reader keeps them from EIA's API (the newest week and the one before)" : "EIA Weekly Petroleum Status Report history pages"}, week ending on the date shown.</p>
      </Fold>

      <Fold summary="Natural gas storage by region" hint="EIA, with its own 5-year average" className="rounded-xl border border-border bg-surface">
        {g ? (
          <Table
            head={["Region", "Bcf", "Week change", "5-yr average", "vs 5-yr", "vs year ago"]}
            rows={[g.total, ...g.regions].map((r) => [r.name, whole(r.value), signedWhole(r.netChange), whole(r.avg5), pctText(r.vsAvg5), pctText(r.vsYear)])}
          />
        ) : (
          <p className="text-muted">{DASH} {v.gas.note ?? ""}</p>
        )}
        {g && <p className="mt-2 text-xs text-muted">Week ending {day(g.week)}, released {day(g.released)}. Five-year average years: {g.avgYears ?? DASH}.</p>}
      </Fold>

      <Fold summary="USDA balance sheets" hint={w ? `WASDE, ${w.report}` : "WASDE"} className="rounded-xl border border-border bg-surface">
        {w ? (
          <div className="space-y-4">
            {w.sheets.map((s) => (
              <div key={s.id}>
                <h4 className="text-sm font-medium">
                  US {s.name.toLowerCase()} <span className="text-xs text-muted">({s.unit})</span>
                </h4>
                <Table
                  head={["", ...s.cols.map((c) => c.label)]}
                  min={560}
                  rows={[
                    ["Production", ...s.cols.map((c) => fix(c.production, s.id === "cotton" ? 2 : 0))],
                    ["Exports", ...s.cols.map((c) => fix(c.exports, s.id === "cotton" ? 2 : 0))],
                    ["Total use", ...s.cols.map((c) => fix(c.totalUse, s.id === "cotton" ? 2 : 0))],
                    ["Ending stocks", ...s.cols.map((c) => fix(c.endingStocks, s.id === "cotton" ? 2 : 0))],
                    ["Stocks-to-use", ...s.cols.map((c) => (ok(c.stocksToUse) ? `${(c.stocksToUse * 100).toFixed(1)}%` : DASH))],
                    ...(s.priceUnit ? [[`Farm price (${s.priceUnit})`, ...s.cols.map((c) => fix(c.price, 2))]] : []),
                  ]}
                />
              </div>
            ))}
            {w.meats.map((m) => (
              <div key={m.id}>
                <h4 className="text-sm font-medium">
                  US {m.id} <span className="text-xs text-muted">({m.unit})</span>
                </h4>
                <Table
                  head={["Year", "Production", "Exports", "Ending stocks", "Total use", "Per person (lb)"]}
                  rows={m.years.map((y) => [y.label, whole(y.production), whole(y.exports), whole(y.endingStocks), whole(y.use), fix(y.perCapita, 1)])}
                />
              </div>
            ))}
            <p className="text-xs text-muted">
              Stocks-to-use is ending stocks divided by total use (sugar: USDA&apos;s own ratio). The last two columns are this marketing year&apos;s projection in the previous and the latest report.{" "}
              <a href={w.url} {...ext}>Text of the report</a>.
            </p>
            <p className="text-xs text-muted">
              Next WASDE release dates: {DASH} (USDA&apos;s schedule page on usda.gov refused the read on 2026-12-06, answer 403, so no dates are copied here; the schedule is on <a href={WASDE_PAGE} {...ext}>usda.gov</a>).
            </p>
          </div>
        ) : (
          <p className="text-muted">{DASH} {v.wasde.note ?? ""}</p>
        )}
      </Fold>

      <Fold summary="Who holds the contracts, every market" hint="CFTC Disaggregated report" className="rounded-xl border border-border bg-surface">
        {v.cot.data ? (
          <Table
            head={["Market", "Week of", "Hedge funds net", "Week change", "Net, % of open interest", "Place in 3 years", "Producers net", "Swap dealers net"]}
            min={760}
            rows={v.cot.data.map((k) => [nameOf(k.code), day(k.date), signedWhole(k.mmNet), signedWhole(k.mmChange), ok(k.mmNetShare) ? signedPct(k.mmNetShare) : DASH, ok(k.mmPercentile) ? `${Math.round(k.mmPercentile * 100)}%` : DASH, signedWhole(k.prodNet), signedWhole(k.swapNet)])}
          />
        ) : (
          <p className="text-muted">{DASH} {v.cot.note ?? ""}</p>
        )}
        <p className="mt-2 text-xs text-muted">Positions as of Tuesday, published the following Friday. &quot;Place in 3 years&quot;: the share of weekly reports since then with a lower hedge-fund net.</p>
      </Fold>

      <Fold summary="Crop condition and progress" hint="USDA NASS weekly report" className="rounded-xl border border-border bg-surface">
        <CropProgress />
      </Fold>

      <Fold summary="Farm prices, grain stocks and herds" hint="USDA NASS Quick Stats" className="rounded-xl border border-border bg-surface">
        <NassQuickStats />
      </Fold>

      <Fold summary="How these figures are made, and their sources" className="rounded-xl border border-border bg-surface">
        <div className="space-y-2 text-xs text-muted">
          <p>
            Prices are each front-month future&apos;s daily closes for two years from Yahoo Finance; day, week, month and year changes compare the last close with the last close on or before that many calendar days back. The 52-week range uses the same closes. When a front month rolls to the next contract the series can jump.
          </p>
          <p>
            The futures curve asks Yahoo for the next listed contract months by their exchange symbols and shows the first four that answer with a price within six days of the newest. Next above front is called contango; next below front, backwardation. In grains and livestock the curve also carries harvest and seasonal patterns, so its shape there is not only about stocks.
          </p>
          <p>
            Inventories are compared with the same week in each of the five years before (the newest report within four days of the same calendar date), as EIA does for its own 5-year average. Natural gas uses EIA&apos;s published 5-year average. USDA balance sheets are read from the newest WASDE text file; stocks-to-use is ending stocks over total use.
          </p>
          <p>
            Spreads: the 3-2-1 crack is ((2 × RBOB + 1 × heating oil) × 42 − 3 × WTI) ÷ 3, with RBOB and heating oil in dollars a gallon and the result in dollars a barrel; the soybean board crush is meal × 0.022 + oil × 0.11 − beans ÷ 100, in dollars a bushel; both from front months on the same day, so they are rough margins, not what a refinery or crusher earns.
          </p>
          <p>
            &quot;This time of year&quot; is the average change over each calendar month from month-end closes built from ten years of Yahoo daily closes (the running month left out; a month counts only when the month before it has a close). It is a description of the past, not a test, and is not used anywhere.
          </p>
          <p className="font-medium text-fg">{UNTESTED} Nothing on this tab is advice, and no figure here has been tested as a predictor.</p>
          <ul className="list-disc space-y-1 pl-4">
            <SourceRow feed={v.prices} href={YAHOO_PAGE} />
            <SourceRow feed={v.curves} href={YAHOO_PAGE} />
            <SourceRow feed={v.seasons} href={YAHOO_PAGE} />
            <SourceRow feed={v.cot} href={CFTC_PAGE} />
            <SourceRow feed={v.petroleum} href={WPSR_PAGE} />
            <SourceRow feed={v.gas} href={WNGSR_PAGE} />
            <SourceRow feed={v.wasde} href={v.wasde.data?.url ?? ESMIS_WASDE_PAGE} />
            <SourceRow feed={v.realYields} href={REAL_YIELD_PAGE} />
            <SourceRow feed={v.pink} href={v.pink.data?.url ?? PINK_PAGE} />
            <SourceRow feed={v.fao} href={FAO_PAGE} />
            {v.cash && <SourceRow feed={v.cash} href={DATAMART_GUIDE} />}
            {v.weather?.drought && <SourceRow feed={v.weather.drought} href={USDM_PAGE} />}
            {v.weather?.nino && <SourceRow feed={v.weather.nino} href={NINO_PAGE} />}
          </ul>
          <p>
            USDA WASDE: <a href={WASDE_PAGE} {...ext}>usda.gov</a>. {USDM_CREDIT}
          </p>
          <p>
            The overview&apos;s roll yield compares the front month with the listed month nearest a year later (10 to 14 months out), scaled to a year: (front ÷ later − 1) × 12 ÷ months apart. World Bank and FAO files are read once a month, a few days after their usual release; their figures are monthly averages, so they lag the daily futures above.
          </p>
          <p>Not read, and why:</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>Baker Hughes rig counts (published only as a 7 MB spreadsheet), SPDR gold trust holdings (the file now answers as a PDF), COMEX and NYMEX warehouse stocks (a host this site does not use).</li>
            <li>Ethanol, uranium and gasoil futures: Yahoo&apos;s ethanol (EH=F) and uranium (UX=F) ids answered with no price on 2026-12-07, and Yahoo carries no gasoil future, so they are left out rather than read from another site.</li>
            <li>CFTC positions for COMEX aluminium: the Disaggregated report has no row for that contract (only the Midwest premium, a different one), so its percentile is {DASH}.</li>
            <li>Cobalt: not in the World Bank&apos;s monthly file.</li>
            <li>Cash grain bids and a feeder cattle cash price: not in the keyless USDA livestock data mart this tab reads. USDA&apos;s MyMarketNews API carries them but needs a personal key, which this site does not have.</li>
            <li>Drought over corn, soybean, wheat and cattle areas: the Drought Monitor publishes these on a separate site (agindrought.unl.edu), not on the statistics service this tab reads, so the national share is shown instead and labelled.</li>
            <li>WASDE dates for 2027 and USDA&apos;s rice, oats and dairy tables: usda.gov refuses this site&apos;s reader, so they are not read from it or from anywhere else.</li>
          </ul>
        </div>
      </Fold>
    </div>
  );
}

/** tabs16: cards per group drawn first when every group is shown (30 cards made Commodities › Cards 45,493 px tall on a phone). */
export const GROUP_FIRST = 3;

/** One group's cards: its first `first` and "Show all N", or all of them (a chosen group, or a group no longer than first + 1). */
function GroupCards({ group, defs, v, first }: { group: CommodityGroup; defs: readonly CommodityDef[]; v: CommoditiesView; first: number }) {
  const [all, setAll] = useState(false);
  const cut = !all && defs.length > first + 1;
  // tabs25: with every group shown a phone starts each group with its first card (27,809 px tall with three each).
  const phone = first === Infinity ? "" : phoneCut(1, defs.length, all);
  return (
    <section>
      <h3 className="text-base font-semibold">{group}</h3>
      <div className={`mt-2 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 ${phone}`}>
        {(cut ? defs.slice(0, first) : defs).map((def) => (
          <Card key={def.id} def={def} v={v} />
        ))}
      </div>
      {(cut || phone) && (
        <button type="button" className={`mt-1 min-h-11 px-1 text-xs text-primary hover:underline sm:min-h-8 ${cut ? "" : "sm:hidden"}`} onClick={() => setAll(true)} data-show-first>
          Show all {defs.length} {group.toLowerCase()}
        </button>
      )}
    </section>
  );
}

/** The Commodities tab. */
export function Commodities({ movers }: { /** The "most likely to move big" card, drawn by the desk; it sits in its own sub-tab (nav2). */ movers?: ReactNode } = {}) {
  const v = useFeed(useServerFn(loadCommoditiesView), 10 * 60_000);
  const [group, setGroup] = useState<CommodityGroup | "All">("All");
  const groups: CommodityGroup[] = group === "All" ? COMMODITY_GROUPS : [group];
  const byGroup = useMemo(() => new Map(COMMODITY_GROUPS.map((g) => [g, COMMODITIES.filter((c) => c.group === g)])), []);
  let body: ReactNode;
  // The chosen group's cards (2026-12-07 fix: the chips used to change only the cards at the bottom of the page, so
  // picking a group looked like nothing happened). A chosen group's cards now come first, under the chips.
  const cards =
    v &&
    groups.map((g) => <GroupCards key={g} group={g} defs={byGroup.get(g) ?? []} v={v} first={group === "All" ? GROUP_FIRST : Infinity} />);
  if (v === undefined) body = <p className="min-h-[100dvh] text-sm text-muted">Reading prices, curves, inventories, USDA balance sheets and positioning…</p>;
  else if (v === null) body = <p className="text-sm text-muted">The commodity figures could not be read just now.</p>;
  else
    body = (
      <>
        {group !== "All" && <View k="cards" className="space-y-4" lazy>{cards}</View>}
        <View k="shortages" className="space-y-4" lazy><Shortages /><CommodityCompanies /></View>
        <View k="shock" lazy><SupplyShockWatch only={group === "All" ? undefined : group} /></View>
        <View k="overview" className="space-y-4">
        <ReleaseStrip now={Date.parse(v.at) || Date.now()} />
        <CommodityOverview
          v={v}
          onPick={(id) => {
            // tabs16: the picked card's own group, so it is drawn whole (All draws each group's first cards).
            setGroup(COMMODITIES.find((c) => c.id === id)?.group ?? "All");
            openPanel("cards");
            window.setTimeout(() => document.getElementById(`commod-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
          }}
        />
        </View>
        <View k="weather" lazy>
        <div id="weather-crops" className="scroll-mt-20">
          <WeatherAndCrops v={v} />
        </div>
        </View>
        <View k="overview" className="space-y-4">
        {v.prices.data?.spreads.length ? (
          <section>
            <h3 className="text-sm font-medium">Spreads and ratios</h3>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {v.prices.data.spreads.map((s) => (
                <SpreadTile key={s.id} s={s} />
              ))}
            </div>
          </section>
        ) : null}
        {v.prices.note && <p className="text-xs text-muted">{v.prices.note}</p>}
        </View>
        {group === "All" && <View k="cards" className="space-y-4" lazy>{cards}</View>}
        <View k="world" lazy><WorldPrices v={v} /></View>
        <View k="lanes" lazy>
        <div id="chokepoints" className="scroll-mt-20">
          <ChokepointsCard />
        </div>
        </View>
        <View k="sources" lazy><Details v={v} /></View>
      </>
    );
  return (
    <section className="space-y-4">
      <PageHeader
        title="Commodities"
        what={<>Prices, supply and demand, the futures curve and who holds the contracts, for {COMMODITIES.length} commodities. Every figure carries its date and source.</>}
        at={v ? v.at : null}
        every="10 min"
        className="!mb-4"
      />
      <ViewBar />
      {/* The group chips narrow the cards and the supply-shock watch, so they show on those two sub-tabs. */}
      <View k="cards shock">
      <SegmentedControl
        label="Commodity groups"
        value={group}
        onChange={(g) => setGroup(g)}
        options={(["All", ...COMMODITY_GROUPS] as const).map((g) => ({ value: g, label: g }))}
      />
      </View>
      {movers && <View k="movers" lazy>{movers}</View>}
      {body}
    </section>
  );
}
