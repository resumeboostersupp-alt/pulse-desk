import { fmtSigned } from "@/components/ui/format";
import { dollarPrice } from "@/lib/display-text";
import type { ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Table, UNTESTED, day, num, tone, usd, useFeed, when } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { signedPct } from "@/lib/desk-figures";
import { signedMinus } from "@/lib/signed-text";
import type { FeedView } from "@/lib/feed-cache.server";
import {
  loadCryptoSweep2View,
  loadEconomySweep2View,
  loadFuturesSweep2View,
  loadLiveSweep2View,
  loadMacroSweep2View,
  loadNflSweep2View,
  loadPoliticsSweep2View,
  loadStocksSweep2View,
  loadTodaySweep2View,
  loadTrialsSweep2View,
  loadWeatherSweep2View,
} from "@/lib/free-sweep-2.functions";
import { AVG_RATES_PAGE, INTEREST_PAGE, UMICH_CREDIT, UMICH_PAGE } from "@/lib/outside/macro-sweep2";
import { SNOW_PAGE, TELE_PAGE, teleWords } from "@/lib/outside/weather-sweep2";
import { TFF_PAGE, type TffRow } from "@/lib/outside/futures-sweep2";
import { DERIBIT_FUT_PAGE, LLAMA_CREDIT, LLAMA_PAGE, OKX_LIQ_PAGE } from "@/lib/outside/crypto-sweep2";
import { houseFloorPage } from "@/lib/outside/politics-sweep2";
import { FPI_CREDIT, FPI_PAGE } from "@/lib/outside/nfl-sweep2";
import { CTGOV_CREDIT, CTGOV_PAGE, USASPENDING_PAGE, trialPage } from "@/lib/outside/stocks-sweep2";

// Cards for free-data sweep 2 (2026-12-06). The figures come first; where each came from, when it was read, and how
// to read it sit in a closed fold at the foot of the card. Missing figures show "–". Context only; nothing here is
// used in any score.

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
// The shared formatter (bug sweep 3): a figure that rounds to zero carries no sign ("-0.0%" was showing on the futures premium table).
const signed = (x: number | null | undefined, d = 1, unit = "") => fmtSigned(x, d, unit, "–");
const fix = (x: number | null | undefined, d = 2) => (ok(x) ? x.toFixed(d) : "–");
const pctOf = (x: number | null | undefined, d = 0) => (ok(x) ? `${x.toFixed(d)}%` : "–");
const monthName = (ym: string | null | undefined) => (ym ? new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "–");
const ext = (href: string, text: ReactNode) => (
  <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
    {text}
  </a>
);

function pick<V, K extends keyof V>(v: V | null | undefined, k: K): V[K] | null | undefined {
  return v === undefined ? undefined : v === null ? null : v[k];
}

type Src = { name: string; href: string; feed?: FeedView<unknown> | null; about: ReactNode };

/** A card: title, the untested label, the data, a short required credit, and the sources and method folded away. */
function Card({ title, children, credit, sources }: { title: string; children: ReactNode; credit?: ReactNode; sources: Src[] }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="mt-0.5 text-xs text-muted">{UNTESTED}</p>
      </div>
      <div className="space-y-4 px-4 py-3">{children}</div>
      {credit && <p className="px-4 pb-2 text-xs text-muted">{credit}</p>}
      <Fold summary="Sources and method" className="border-t border-border">
        <ul className="space-y-2 text-xs text-muted">
          {sources.map((s) => (
            <li key={s.name}>
              <span className="font-medium text-fg">{ext(s.href, s.name)}</span>
              {s.feed?.readAt ? <> · <ReadAt at={s.feed.readAt} every={s.feed.everyMs} /></> : ""}
              {s.feed?.note ? <span className="block">{s.feed.note}</span> : null}
              <span className="block">{s.about}</span>
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}

/** One block of data: a heading, then the body when there is data, else a one-line status. */
/** `hold`: classes for the reading line that hold the place of what arrives (tabs24), e.g. a min height. */
function Block<T>({ title, feed, children, hold }: { title?: string; feed: FeedView<T> | null | undefined; children: (data: T) => ReactNode; hold?: string }) {
  return (
    <div>
      {title && <h3 className="mb-1 text-sm font-medium">{title}</h3>}
      {feed === undefined && <p className={`text-sm text-muted ${hold ?? ""}`}>Reading…</p>}
      {(feed === null || (feed && feed.data == null && !feed.off)) && <p className="text-sm text-muted">Could not be read just now.</p>}
      {feed?.off && <p className="text-sm text-muted">{feed.off}</p>}
      {feed?.data != null && children(feed.data)}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-mono text-lg font-semibold">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Today

/** Today tab: a strip of headline readings from the sweep's feeds. */
export function TodaySweep2Card() {
  const v = useFeed(useServerFn(loadTodaySweep2View), 15 * 60_000);
  const u = v?.umich;
  return (
    <Card
      title="Outside readings"
      sources={[
        { name: "University of Michigan Surveys of Consumers", href: UMICH_PAGE, about: "Monthly; preliminary mid-month, final at month end." },
        { name: "NOAA Climate Prediction Center (AO)", href: TELE_PAGE, about: "Daily Arctic Oscillation from the GFS analysis, with its forecast." },
        { name: "NOAA NOHRSC snow analysis", href: SNOW_PAGE, about: "Modelled share of the lower 48 under snow, daily." },
        { name: "DefiLlama stablecoins", href: LLAMA_PAGE, about: "Dollar-pegged stablecoins in circulation." },
        { name: "US Treasury Fiscal Data", href: INTEREST_PAGE, about: "Interest on public debt, last full month." },
      ]}
    >
      {v === undefined ? (
        <p className="text-sm text-muted">Reading…</p>
      ) : v === null ? (
        <p className="text-sm text-muted">Could not be read just now.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label={`Consumer sentiment, ${monthName(u?.latest.month)}`} value={fix(u?.latest.sentiment, 1)} sub={`Households expect ${pctOf(u?.latest.infl1y, 1)} inflation next year`} />
          <Stat label="Arctic Oscillation" value={signed(v.ao?.latest.value, 2)} sub={`${teleWords(v.ao?.latest.value)}; in a week ${signed(v.ao?.day7, 1)}`} />
          <Stat label="US under snow" value={pctOf(v.snow?.coverPct, 1)} sub={`A month ago ${pctOf(v.snow?.lastMonthPct, 1)}`} />
          <Stat label="Stablecoins in circulation" value={usd(v.stables?.total)} sub={`${signed(v.stables?.change30d, 1, "%")} in 30 days`} />
          <Stat label={`Treasury interest, ${monthName(v.interest?.date.slice(0, 7))}`} value={usd(v.interest?.month)} sub={`Average rate ${pctOf(v.interest?.avgRate?.total, 2)}`} />
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Economy

/** Economy tab: University of Michigan sentiment and inflation expectations. */
export function EconomySweep2Card() {
  const v = useFeed(useServerFn(loadEconomySweep2View));
  const f = pick(v, "umich");
  return (
    <Card
      title="How households feel, and the inflation they expect"
      credit={UMICH_CREDIT}
      sources={[{ name: "University of Michigan Surveys of Consumers", href: UMICH_PAGE, feed: f, about: "The index of consumer sentiment (1966 = 100) and the median price rise households expect over the next year and the next five to ten years. Published twice a month: preliminary mid-month, final at month end. Reuse needs written consent; the survey is credited by name." }]}
    >
      <Block feed={f}>
        {(d) => (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Stat label={`Sentiment, ${monthName(d.latest.month)}`} value={fix(d.latest.sentiment, 1)} sub={`Month before ${fix(d.prev?.sentiment, 1)}; a year earlier ${fix(d.yearAgo?.sentiment, 1)}; year's range ${fix(d.low12, 1)} to ${fix(d.high12, 1)}`} />
              <Stat label="Inflation expected, next year" value={pctOf(d.latest.infl1y, 1)} sub={`Month before ${pctOf(d.prev?.infl1y, 1)}; a year earlier ${pctOf(d.yearAgo?.infl1y, 1)}`} />
              <Stat label="Inflation expected, 5 to 10 years" value={pctOf(d.latest.infl5y, 1)} sub={`Month before ${pctOf(d.prev?.infl5y, 1)}; a year earlier ${pctOf(d.yearAgo?.infl5y, 1)}`} />
            </div>
            <Table head={["Month", "Sentiment", "Next year", "5-10 years"]} rows={[...d.months].reverse().slice(0, 7).map((m) => [monthName(m.month), fix(m.sentiment, 1), pctOf(m.infl1y, 1), pctOf(m.infl5y, 1)])} min={360} />
          </div>
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Macro

/** Macro tab: what the Treasury pays in interest. */
export function MacroSweep2Card() {
  const v = useFeed(useServerFn(loadMacroSweep2View));
  const f = pick(v, "interest");
  return (
    <Card
      title="What the national debt costs"
      sources={[
        { name: "Treasury Fiscal Data: interest expense", href: INTEREST_PAGE, feed: f, about: "Interest on debt held by the public (public issues), summed over its lines for each month. Accrued, not cash paid. The fiscal year starts on October 1. Free without restriction." },
        { name: "Treasury Fiscal Data: average interest rates", href: AVG_RATES_PAGE, about: "The average rate on marketable Treasury debt at month end, by kind of security." },
      ]}
    >
      <Block feed={f}>
        {(d) => (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Stat label={`Interest, ${monthName(d.date.slice(0, 7))}`} value={usd(d.month)} sub={ok(d.yearAgoMonth) ? `A year earlier ${usd(d.yearAgoMonth)} (${signed((d.month / d.yearAgoMonth - 1) * 100, 1, "%")})` : undefined} />
              <Stat label="Last 12 months" value={usd(d.trailing12)} sub={ok(d.fytd) ? `Fiscal year so far ${usd(d.fytd)}${ok(d.fytdYearAgo) ? `, a year earlier ${usd(d.fytdYearAgo)}` : ""}` : undefined} />
              <Stat label="Average rate on marketable debt" value={pctOf(d.avgRate?.total, 3)} sub={`A year earlier ${pctOf(d.avgRate?.yearAgo, 3)}`} />
            </div>
            {d.avgRate && d.avgRate.byType.length > 0 && <Table head={["Security", `Average rate, ${day(d.avgRate.date)}`]} rows={d.avgRate.byType.map((x) => [x.name, pctOf(x.rate, 3)])} min={320} />}
          </div>
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Weather

/** Weather tab: the Arctic and North Atlantic Oscillations with forecasts, and US snow cover. */
export function WeatherSweep2Card() {
  const v = useFeed(useServerFn(loadWeatherSweep2View));
  const tele = pick(v, "tele");
  const snow = pick(v, "snow");
  return (
    <Card
      title="Cold-air patterns and snow cover"
      sources={[
        { name: "NOAA CPC daily AO and NAO (GFS)", href: TELE_PAGE, feed: tele, about: "Daily index values from the GFS analysis and the GFS 15-day forecast made on the newest day; close to, not exactly, CPC's official index. A negative AO or NAO tends to let Arctic air spill into the eastern US; a positive one tends to keep it bottled up. Not tested here against the temperature contracts. NOAA open data." },
        { name: "NOAA NOHRSC national snow analysis", href: SNOW_PAGE, feed: snow, about: "Modelled from satellite, station and airborne readings; lower 48. Public domain." },
      ]}
    >
      <Block title="Arctic and North Atlantic Oscillation" feed={tele}>
        {(d) => (
          <Table
            head={["Index", "Today", "Reading", "7-day mean", "30-day mean", "In a week", "In two weeks"]}
            rows={d.map((t) => [t.name, <span key="v" className={tone(t.latest.value)}>{signed(t.latest.value, 2)}</span>, teleWords(t.latest.value), signed(t.mean7, 2), signed(t.mean30, 2), signed(t.day7, 2), signed(t.day14, 2)])}
          />
        )}
      </Block>
      <Block title="Lower 48 under snow" feed={snow}>
        {(d) => (
          <p className="text-sm">
            {day(d.date)}: <span className="font-mono font-semibold">{pctOf(d.coverPct, 1)}</span> of the lower 48 under snow (a month earlier {pctOf(d.lastMonthPct, 1)}); average depth {ok(d.depthIn) ? `${d.depthIn.toFixed(1)} in` : "–"}, water content {ok(d.sweIn) ? `${d.sweIn.toFixed(1)} in` : "–"}.
          </p>
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Futures, Currencies, Options (CFTC TFF)

const tffHead = ["Market", "Leveraged funds net", "Week", "Net, % of open interest", "Place in year's range", "Asset managers net", "Week", "Place in year's range"];
const tffRow = (r: TffRow) => [
  r.plain,
  <span key="l" className={tone(r.levNet)}>{ok(r.levNet) ? signedMinus(r.levNet, 0, { plus: false, group: true }) : "–"}</span>,
  ok(r.levChange) ? signedMinus(r.levChange, 0, { group: true }) : "–",
  signedPct(r.levShare),
  ok(r.levInRange) ? `${Math.round(r.levInRange * 100)}%` : "–",
  <span key="a" className={tone(r.assetMgrNet)}>{ok(r.assetMgrNet) ? signedMinus(r.assetMgrNet, 0, { plus: false, group: true }) : "–"}</span>,
  ok(r.assetMgrChange) ? signedMinus(r.assetMgrChange, 0, { group: true }) : "–",
  ok(r.assetMgrInRange) ? `${Math.round(r.assetMgrInRange * 100)}%` : "–",
];
const tffAbout = "Weekly CFTC Traders in Financial Futures report, futures only: positions as of Tuesday, out on Friday. Leveraged funds are hedge funds and trading firms; asset managers are pension funds, insurers and mutual funds. Net is long minus short, in contracts. 0% is the most short week of the last year, 100% the most long. Public data.";

/** Futures tab: who holds the financial futures (CFTC TFF), and the Deribit bitcoin and ether basis curve. */
export function FuturesSweep2Card() {
  const v = useFeed(useServerFn(loadFuturesSweep2View));
  const tff = pick(v, "tff");
  const basis = pick(v, "basis");
  return (
    <Card
      title="Fund positions in stock, bond and bitcoin futures; the crypto futures curve"
      sources={[
        { name: "CFTC Traders in Financial Futures", href: TFF_PAGE, feed: tff, about: tffAbout },
        { name: "Deribit dated futures", href: DERIBIT_FUT_PAGE, feed: basis, about: "Each dated future's mark price against Deribit's index. Annualised premium = premium × 365 ÷ days left, shown from a week out (shorter ones swing too much). One venue." },
      ]}
    >
      <Block title="Leveraged funds and asset managers" feed={tff} hold="min-h-[17rem]">
        {(d) => (
          <div className="space-y-1">
            <p className="text-xs text-muted">Report of {day(d.date)}.</p>
            <Table head={tffHead} rows={d.rows.filter((r) => r.group !== "fx").map(tffRow)} min={720} />
          </div>
        )}
      </Block>
      <Block title="Bitcoin and ether futures: premium to the index" feed={basis}>
        {(d) => (
          <div className="space-y-3">
            {d.map((b) => (
              <div key={b.coin}>
                <p className="text-sm">
                  {b.coin} index <span className="font-mono">{dollarPrice(b.index)}</span>; perpetual {signed(b.perpPremium, 2, "%")} to it.
                </p>
                <Table head={["Expiry", "Days", "Price", "Premium", "Annualised", "Open interest"]} rows={b.curve.map((c) => [day(c.expiry), fix(c.days, 1), num(c.mark, 0), signed(c.basis, 2, "%"), signed(c.annualised, 1, "%"), usd(c.openInterestUsd)])} min={480} />
              </div>
            ))}
          </div>
        )}
      </Block>
    </Card>
  );
}

/** Currencies tab: leveraged funds and asset managers in the currency futures (CFTC TFF). */
export function FxSweep2Card() {
  const v = useFeed(useServerFn(loadFuturesSweep2View));
  const tff = pick(v, "tff");
  return (
    <Card title="Fund positions in currency futures" sources={[{ name: "CFTC Traders in Financial Futures", href: TFF_PAGE, feed: tff, about: `${tffAbout} Each contract is the foreign currency against the dollar: long means betting it rises against the dollar.` }]}>
      <Block feed={tff}>
        {(d) => (
          <div className="space-y-1">
            <p className="text-xs text-muted">Report of {day(d.date)}.</p>
            <Table head={tffHead} rows={d.rows.filter((r) => r.group === "fx").map(tffRow)} min={720} />
          </div>
        )}
      </Block>
    </Card>
  );
}

/** Options tab: positioning in VIX futures (CFTC TFF). */
export function OptionsSweep2Card() {
  const v = useFeed(useServerFn(loadFuturesSweep2View));
  const tff = pick(v, "tff");
  return (
    <Card title="Who is betting on volatility (VIX futures)" sources={[{ name: "CFTC Traders in Financial Futures", href: TFF_PAGE, feed: tff, about: `${tffAbout} Leveraged funds short VIX futures are, broadly, betting that markets stay calm.` }]}>
      <Block feed={tff}>
        {(d) => {
          const rows = d.rows.filter((r) => r.group === "vol" || r.group === "equity");
          return rows.length ? <Table head={tffHead} rows={rows.map(tffRow)} min={720} /> : <p className="text-sm text-muted">– The CFTC's latest report held no volatility or equity-index rows.</p>;
        }}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Crypto

/** Crypto tab: stablecoin supply, money locked per chain and decentralised-exchange volume (DefiLlama). */
export function CryptoSweep2Card() {
  const v = useFeed(useServerFn(loadCryptoSweep2View));
  const stables = pick(v, "stables");
  const defi = pick(v, "defi");
  return (
    <Card
      title="Stablecoins, DeFi and decentralised exchanges"
      credit={LLAMA_CREDIT}
      sources={[
        { name: "DefiLlama stablecoins", href: LLAMA_PAGE, feed: stables, about: "Dollar-pegged stablecoins only. Growing supply means more dollars parked on crypto rails; it has often been read as buying power, not tested here." },
        { name: "DefiLlama chains and DEX volume", href: "https://defillama.com/", feed: defi, about: "Total value locked per chain and trading volume on decentralised exchanges. DefiLlama's API needs no key; its terms forbid republishing without permission." },
      ]}
    >
      <Block title="Stablecoins in circulation" feed={stables}>
        {(d) => (
          <div className="space-y-2">
            <p className="text-sm">
              <span className="font-mono font-semibold">{usd(d.total)}</span>: {signed(d.change1d, 2, "%")} in a day, {signed(d.change7d, 1, "%")} in a week, {signed(d.change30d, 1, "%")} in 30 days.
            </p>
            <Table head={["Coin", "Supply", "Share", "7 days", "30 days"]} rows={d.top.map((c) => [`${c.symbol} (${c.name})`, usd(c.supply), `${fix(c.share, 1)}%`, signed(c.change7d, 1, "%"), signed(c.change30d, 1, "%")])} min={420} />
          </div>
        )}
      </Block>
      <Block title="DeFi and decentralised exchanges" feed={defi}>
        {(d) => (
          <div className="space-y-2">
            {d.dexs && (
              <p className="text-sm">
                DEX volume in 24 hours <span className="font-mono font-semibold">{usd(d.dexs.total24h)}</span> ({signed(d.dexs.change1d, 1, "%")} on the day before); last 7 days {usd(d.dexs.total7d)} ({signed(d.dexs.change7dOver7d, 1, "%")} on the 7 before); last 30 days {usd(d.dexs.total30d)} ({signed(d.dexs.change30dOver30d, 1, "%")}).
                {d.dexs.prediction && d.dexs.prediction.volume24h > 0 ? <> DefiLlama counts {d.dexs.prediction.names.join(" and ")} (prediction market{d.dexs.prediction.names.length === 1 ? "" : "s"}, {usd(d.dexs.prediction.volume24h)} in 24 hours) inside these totals; {d.dexs.prediction.names.length === 1 ? "it is" : "they are"} not an exchange of coins and {d.dexs.prediction.names.length === 1 ? "is" : "are"} left out of the table.</> : null}
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {d.chains && <Table head={["Chain", "Value locked", "Share"]} rows={d.chains.top.map((c) => [c.name, usd(c.tvl), `${fix(c.share, 1)}%`])} min={300} />}
              {d.dexs && <Table head={["Exchange", "24-hour volume", "7 days"]} rows={d.dexs.top.map((p) => [p.name, usd(p.volume24h), signed(p.change7d, 1, "%")])} min={300} />}
            </div>
          </div>
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Live

/** Live tab: the latest forced closes (liquidations) on OKX's BTC and ETH perpetuals. */
export function LiveSweep2Card() {
  const v = useFeed(useServerFn(loadLiveSweep2View), 2 * 60_000);
  const f = pick(v, "liquidations");
  return (
    <Card title="Forced closes on OKX perpetuals" sources={[{ name: "OKX liquidation orders", href: OKX_LIQ_PAGE, feed: f, about: "The last 100 forced closes in each USDT perpetual, valued at the bankruptcy price. Kept five minutes. One venue; a burst of long closes means leveraged buyers were wiped out on a drop." }]}>
      <Block feed={f}>
        {(d) => (
          <Table
            head={["Coin", "Closes", "Over", "Longs closed", "Shorts closed", "Largest", "Newest"]}
            rows={d.map((x) => [x.coin, num(x.count), `${num(x.minutes)} min`, <span key="l" className={x.longUsd > 0 ? "text-down" : "text-muted"}>{usd(x.longUsd)}</span>, <span key="s" className={x.shortUsd > 0 ? "text-up" : "text-muted"}>{usd(x.shortUsd)}</span>, x.largest ? `${usd(x.largest.usd)} ${x.largest.side}` : "–", when(x.newest)])}
          />
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Politics

/** Politics tab: the bills on the House floor this week. */
export function PoliticsSweep2Card() {
  const v = useFeed(useServerFn(loadPoliticsSweep2View), 30 * 60_000);
  const f = pick(v, "floor");
  return (
    <Card title="On the House floor this week" sources={[{ name: "US House, Majority Leader's floor schedule (docs.house.gov)", href: f?.data ? houseFloorPage(f.data.week) : "https://docs.house.gov/floor/", feed: f, about: "The bills scheduled for floor action, as published and updated through the week. Scheduled is not passed. Public domain." }]}>
      <Block feed={f}>
        {(d) => (
          <div className="space-y-3 text-sm">
            <p>
              Week of {day(d.week)}: <span className="font-mono font-semibold">{num(d.count)}</span> bills scheduled.
            </p>
            {d.groups.map((g) => (
              <div key={g.name}>
                <p className="text-xs font-medium text-muted">{g.name}</p>
                <ul className="mt-0.5 space-y-0.5">
                  {g.items.slice(0, 25).map((i, k) => (
                    <li key={k} className="break-words">
                      <span className="font-mono">{i.bill || "–"}</span> {i.title}
                    </li>
                  ))}
                  {g.items.length > 25 && <li className="text-xs text-muted">and {g.items.length - 25} more</li>}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- NFL

/** NFL tab: ESPN's Football Power Index and playoff chances. */
export function NflSweep2Card() {
  const v = useFeed(useServerFn(loadNflSweep2View), 30 * 60_000);
  const f = pick(v, "fpi");
  return (
    <Card title="Power ratings and playoff chances (ESPN FPI)" credit={FPI_CREDIT} sources={[{ name: "ESPN Football Power Index", href: FPI_PAGE, feed: f, about: "FPI is ESPN's estimate of a team's points margin against an average team on a neutral field; the chances come from ESPN simulating the rest of the season. ESPN's model, not this site's; an unofficial feed." }]}>
      <Block feed={f}>
        {(d) => (
          <Table
            head={["Team", "Record", "FPI", "Offence", "Defence", "Projected wins", "Playoffs", "Division", "Reach Super Bowl", "Win it"]}
            rows={d.teams.map((t) => [t.name, `${num(t.w)}-${num(t.l)}${ok(t.t) && t.t > 0 ? `-${t.t}` : ""}`, signed(t.fpi, 1), signed(t.off, 1), signed(t.def, 1), fix(t.projW, 1), pctOf(t.playoffs, 1), pctOf(t.division, 1), pctOf(t.superBowl, 1), pctOf(t.champion, 1)])}
            min={820}
          />
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Under $10 and Before a sharp rise

/** Under $10 and Before a sharp rise: phase 3 drug trials whose main measurements finish in the next 30 days. */
export function TrialsSweep2Card() {
  const v = useFeed(useServerFn(loadTrialsSweep2View), 30 * 60_000);
  const f = pick(v, "trials");
  return (
    <Card title="Late-stage drug trials finishing soon" credit={CTGOV_CREDIT} sources={[{ name: "ClinicalTrials.gov", href: CTGOV_PAGE, feed: f, about: "Industry-led phase 3 trials whose primary completion date (when the main measurement on the last patient is taken) falls in the next 30 days, soonest first. Most dates are the sponsor's estimate and slip; results usually come weeks or months later. Sponsors are named as registered; many are private or foreign. Not matched to tickers." }]}>
      {/* tabs24: "Reading…" became the trial list, filling the card to its 920 px cap and moving the page under it
          (exploder/research 0.41 on a phone, live check 50734319098); the line holds most of the cap while read. */}
      <Block feed={f} hold="min-h-[40rem]">
        {(d) => (
          <div className="space-y-1">
            <p className="text-sm">
              <span className="font-mono font-semibold">{num(d.total)}</span> trials due in the next 30 days; the first {num(d.rows.length)}:
            </p>
            <Table head={["Due", "Sponsor", "Trial", "Patients", "Condition"]} rows={d.rows.map((r) => [day(r.date.length === 7 ? `${r.date}-15` : r.date) + (r.estimated ? " (est.)" : ""), r.sponsor, ext(trialPage(r.nct), r.title.length > 90 ? `${r.title.slice(0, 87)}…` : r.title), num(r.enrollment), r.conditions.join(", ") || "–"])} min={760} />
          </div>
        )}
      </Block>
    </Card>
  );
}

// ---------------------------------------------------------------- Stocks

/** Stocks tab: the largest new federal contracts. */
export function StocksSweep2Card() {
  const v = useFeed(useServerFn(loadStocksSweep2View), 30 * 60_000);
  const f = pick(v, "awards");
  return (
    <Card title="Largest new federal contracts" sources={[{ name: "USAspending.gov", href: USASPENDING_PAGE, feed: f, about: "New contracts whose award starts in the last ten days, largest first, by the amount awarded so far. Agencies report with a lag, so the newest days fill in later. Recipients are often a subsidiary, not the listed parent; not matched to tickers. Public domain." }]}>
      {/* tabs24: "Reading…" became a 2,300 px table and moved the cards beside and under it (equity/catalysts 0.55 wide,
          live check after tabs23); the line holds a screen while read. */}
      <Block feed={f} hold="min-h-[100dvh]">
        {(d) => (
          <Table
            head={["Starts", "Recipient", "Amount", "Agency", "What for"]}
            rows={d.map((a) => [day(a.start), a.link ? ext(a.link, a.recipient) : a.recipient, usd(a.amount), a.agency, <span key="d" className="whitespace-normal font-sans">{a.description || "–"}</span>])}
            min={760}
          />
        )}
      </Block>
    </Card>
  );
}
