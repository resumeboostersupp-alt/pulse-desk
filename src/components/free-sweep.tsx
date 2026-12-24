import { fmtSigned } from "@/components/ui/format";
import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, tone, usd, useFeed, when } from "@/components/feed-panel";
import { signedPct } from "@/lib/desk-figures";
import {
  loadCheapSweepView,
  loadCryptoSweepView,
  loadEconomySweepView,
  loadFuturesSweepView,
  loadFxSweepView,
  loadNflSweepView,
  loadOptionsSweepView,
  loadPoliticsSweepView,
  loadWeatherSweepView,
} from "@/lib/free-sweep.functions";
import { DTS_TAX_PAGE, GRID_PAGE, PD_PAGE } from "@/lib/outside/macro-sweep";
import { H10_PAGE, TREASURY_FX_PAGE } from "@/lib/outside/fx-sweep";
import { NINO_PAGE, USDM_CREDIT, USDM_PAGE, ninoWords } from "@/lib/outside/weather-sweep";
import { MM_PAGE } from "@/lib/outside/futures-sweep";
import { KRAKEN_OI_PAGE, OKX_OPTION_PAGE, PAPRIKA_CREDIT, PAPRIKA_PAGE } from "@/lib/outside/crypto-sweep";
import { POLY_TRADE_FLOOR, polyEventPage } from "@/lib/outside/politics-sweep";
import { QBR_CREDIT, QBR_PAGE } from "@/lib/outside/nfl-sweep";
import { REGSHO_PAGE } from "@/lib/outside/cheap-sweep";
import { NYFED_TERMS } from "@/lib/outside/rates-feeds";

// Cards for the free-data sweep of 2026-12-06, one per tab. Each reads its own server function, keeps what is on
// screen when a re-read fails, and shows "–" for any missing figure. Context only; nothing here is used in any score.

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
// The shared formatter (bug sweep 3): a figure that rounds to zero carries no sign ("-0.0%" was showing on the futures premium table).
const signed = (x: number | null | undefined, d = 1, unit = "") => fmtSigned(x, d, unit, "–");
const fix = (x: number | null | undefined, d = 2) => (ok(x) ? x.toFixed(d) : "–");
/** Millions of dollars as dollars. */
const musd = (x: number | null | undefined) => (ok(x) ? usd(x * 1e6) : "–");

function pick<V, K extends keyof V>(v: V | null | undefined, k: K): V[K] | null | undefined {
  return v === undefined ? undefined : v === null ? null : v[k];
}

// ---------------------------------------------------------------- Economy

/** Economy tab: BLS extras, Treasury tax receipts, primary dealer positions, Lower 48 grid demand (needs EIA_API_KEY). */
export function EconomySweepCard() {
  const v = useFeed(useServerFn(loadEconomySweepView));
  return (
    <Panel title="Wages, prices, tax receipts, dealer positions and power demand" intro="More official releases: the Bureau of Labor Statistics, the Treasury's daily statement, the New York Fed and the Energy Information Administration.">
      <FeedBlock title="More Bureau of Labor Statistics figures" feed={pick(v, "bls")} href="https://www.bls.gov/">
        {(d) => (
          <Table
            head={["Measure", "Period", "Latest", "Change on period", "Change on year"]}
            rows={d.map((x) => [
              <span key="n">{x.name}{x.preliminary ? " (preliminary)" : ""}</span>,
              x.label,
              x.unit === "%" ? `${fix(x.value, 1)}%` : x.unit === "k" ? `${num(x.value)}k` : x.unit === "$" ? `$${fix(x.value)}` : fix(x.value, 1),
              x.unit === "%" ? signed(x.mom, 1, " pts") : x.unit === "k" ? signed(x.mom, 0, "k") : signed(x.mom, 1, "%"),
              x.yoy == null && x.yearAgoMissing ? <span key="y" className="text-muted" title={`BLS published no figure for ${x.yearAgoMissing}`}>no {x.yearAgoMissing} figure</span> : x.unit === "%" ? signed(x.yoy, 1, " pts") : signed(x.yoy, 1, "%"),
            ])}
          />
        )}
      </FeedBlock>

      <FeedBlock title="Tax money coming in (Daily Treasury Statement)" feed={pick(v, "taxes")} href={DTS_TAX_PAGE}>
        {(d) => (
          <div className="space-y-1 text-sm">
            <p>
              Withheld income and payroll taxes on {day(d.date)}: <span className="font-mono font-semibold">{musd(d.withheld.today)}</span>; this month so far {musd(d.withheld.mtd)}; fiscal year so far {musd(d.withheld.fytd)}
              {ok(d.withheldFytdYearAgo) ? (
                <> (a year earlier {musd(d.withheldFytdYearAgo)}, <span className={tone(d.withheld.fytd - d.withheldFytdYearAgo)}>{signed((d.withheld.fytd / d.withheldFytdYearAgo - 1) * 100, 1, "%")}</span>)</>
              ) : null}
              .
            </p>
            <p>
              Last 20 statements: <span className="font-mono">{musd(d.withheld20)}</span>
              {ok(d.withheld20YearAgo) ? <> against {musd(d.withheld20YearAgo)} a year earlier ({signed((d.withheld20 / d.withheld20YearAgo - 1) * 100, 1, "%")}).</> : "."}
            </p>
            {d.corporate && (
              <p>
                Corporate income taxes, fiscal year so far: <span className="font-mono">{musd(d.corporate.fytd)}</span>
                {ok(d.corporateFytdYearAgo) ? ` (a year earlier ${musd(d.corporateFytdYearAgo)})` : ""}.
              </p>
            )}
            <p className="text-xs text-muted">Withheld taxes track wages paid, a day at a time. Paydays, holidays and the calendar move single days a lot; compare long stretches. The fiscal year starts on October 1.</p>
          </div>
        )}
      </FeedBlock>

      <FeedBlock title="Primary dealers' net positions (weekly)" feed={pick(v, "dealers")} href={PD_PAGE} extra={<p className="mt-1 text-xs text-muted">{NYFED_TERMS}</p>}>
        {(d) => (
          <div className="space-y-1">
            <Table
              head={["Securities", "Week of", "Net position", "Week before", "A year earlier", "Year's range"]}
              rows={d.map((s) => [s.name, day(s.latest.date), musd(s.latest.value), musd(s.weekAgo?.value), musd(s.yearAgo?.value), `${musd(s.lowYear)} to ${musd(s.highYear)}`])}
            />
            <p className="text-xs text-muted">What the big bond dealers hold, long minus short. Large Treasury holdings mean dealers are carrying bonds the market has not absorbed.</p>
          </div>
        )}
      </FeedBlock>

      <FeedBlock title="Electricity demand, Lower 48 (daily)" feed={pick(v, "grid")} href={GRID_PAGE}>
        {(d) => (
          <p className="text-sm">
            {day(d.latest.date)}: <span className="font-mono font-semibold">{num(d.latest.mwh / 1000)} GWh</span>. Last 7 days averaged {num(d.weekAvg / 1000)} GWh a day
            {ok(d.prevWeekAvg) ? `; the 7 before, ${num(d.prevWeekAvg / 1000)}` : ""}
            {ok(d.yearAgoWeekAvg) ? `; the same week a year earlier, ${num(d.yearAgoWeekAvg / 1000)} (${signed((d.weekAvg / d.yearAgoWeekAvg - 1) * 100, 1, "%")})` : ""}.
          </p>
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- Currencies

/** Currencies tab: Fed H.10 weekly rates and dollar indexes, Treasury's quarterly reporting rates. */
export function FxSweepCard() {
  const v = useFeed(useServerFn(loadFxSweepView));
  return (
    <Panel title="Official exchange rates and the Fed's dollar index" intro="The Federal Reserve's weekly H.10 release and the Treasury's quarterly reporting rates.">
      <FeedBlock title="Fed H.10: dollar indexes and noon rates in New York" feed={pick(v, "h10")} href={H10_PAGE}>
        {(d) => (
          <div className="space-y-2">
            <p className="text-xs text-muted">Released {day(d.release)}, covering {day(d.dates[0])} to {day(d.dates[d.dates.length - 1])}. "Week" is the change from the first to the last day with data.</p>
            <Table head={["Dollar index (Jan 2006 = 100)", "Latest", "Week"]} rows={d.indexes.map((x) => [x.name === "BROAD" ? "Broad (all main trading partners)" : x.name === "AFE" ? "Advanced economies" : "Emerging economies", fix(x.latest, 2), <span key="c" className={tone(x.change)}>{signed(x.change, 2, "%")}</span>])} min={360} />
            <Table head={["Currency", "Quoted as", "Latest", "Week"]} rows={d.rates.map((x) => [`${x.name} ${x.currency.toLowerCase()}`, x.perUsd ? "per dollar" : "dollars per unit", fix(x.latest, 4), signed(x.change, 2, "%")])} />
          </div>
        )}
      </FeedBlock>
      <FeedBlock title="Treasury reporting rates of exchange (quarterly)" feed={pick(v, "treasury")} href={TREASURY_FX_PAGE}>
        {(d) => (
          <div className="space-y-1">
            <Table head={["Currency", "As of", "Per dollar", "Quarter before", "Change"]} rows={d.rows.map((r) => [r.currency, day(r.date), fix(r.rate, 3), fix(r.prev, 3), signed(r.change, 2, "%")])} />
            <p className="text-xs text-muted">The rates US government agencies must use in their accounts, set once a quarter. A slow official yardstick, not a market price.</p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- Weather

/** Weather tab: weekly Niño sea-surface temperatures (CPC) and the US Drought Monitor. */
export function WeatherSweepCard() {
  const v = useFeed(useServerFn(loadWeatherSweepView));
  return (
    <Panel title="Pacific temperatures and drought" intro="NOAA's weekly Niño readings and the US Drought Monitor.">
      <FeedBlock title="Niño sea-surface temperatures (weekly)" feed={pick(v, "nino")} href={NINO_PAGE}>
        {(d) => (
          <div className="space-y-1 text-sm">
            <p>
              Niño 3.4, week of {day(d.latest.week)}: <span className="font-mono font-semibold">{signed(d.latest.n34, 1, "°C")}</span> from normal ({fix(d.latest.sst34, 1)}°C), {ninoWords(d.latest.n34)}. Four weeks earlier {signed(d.fourWeeks?.n34, 1, "°C")}; twelve weeks earlier {signed(d.twelveWeeks?.n34, 1, "°C")}; a year earlier {signed(d.yearAgo?.n34, 1, "°C")}.
            </p>
            <p>
              Other regions this week: Niño 1+2 {signed(d.latest.n12, 1)}, Niño 3 {signed(d.latest.n3, 1)}, Niño 4 {signed(d.latest.n4, 1)}.
            </p>
            <p className="text-xs text-muted">Anomalies against 1991-2020. El Niño and La Niña are declared on three-month averages, not a single week. A warm central Pacific tilts US winters toward a wet south and a mild north.</p>
          </div>
        )}
      </FeedBlock>
      <FeedBlock title="US Drought Monitor (lower 48)" feed={pick(v, "drought")} href={USDM_PAGE} extra={<p className="mt-1 text-xs text-muted">{USDM_CREDIT}</p>}>
        {(d) => (
          <Table
            head={["Week of", "Abnormally dry or worse", "Moderate drought or worse", "Severe or worse", "Extreme or worse", "Exceptional"]}
            rows={[d.latest, d.weekAgo, d.monthAgo].filter((w) => w != null).map((w) => [day(w!.date), `${fix(w!.d0, 1)}%`, `${fix(w!.d1, 1)}%`, `${fix(w!.d2, 1)}%`, `${fix(w!.d3, 1)}%`, `${fix(w!.d4, 1)}%`])}
          />
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- Futures

/** Futures tab: CFTC managed-money positions in eight commodities. */
export function FuturesSweepCard() {
  const v = useFeed(useServerFn(loadFuturesSweepView));
  return (
    <Panel title="What hedge funds hold in commodity futures" intro="Managed-money positions from the CFTC's weekly Disaggregated Commitments of Traders report (positions as of Tuesday, out on Friday).">
      <FeedBlock title="Managed money, long minus short" feed={pick(v, "managedMoney")} href={MM_PAGE}>
        {(d) => (
          <div className="space-y-1">
            <Table
              head={["Market", "Net (contracts)", "Net, % of open interest", "Change on week", "Place in year's range", "Producers' net"]}
              rows={d.rows.map((r) => [r.plain, <span key="n" className={tone(r.net)}>{num(r.net)}</span>, signedPct(r.netShare), <span key="c" className={tone(r.change)}>{ok(r.change) ? `${r.change > 0 ? "+" : ""}${num(r.change)}` : "–"}</span>, ok(r.inRange) ? `${Math.round(r.inRange * 100)}%` : "–", num(r.producerNet)])}
            />
            <p className="text-xs text-muted">Report of {day(d.date)}. 0% is the most bearish week of the last year, 100% the most bullish. Funds at an extreme have often been late, not early; that has not been tested here.</p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- Crypto and Options

/** Crypto tab: CoinPaprika global figures and Kraken Futures open-interest history. */
export function CryptoSweepCard() {
  const v = useFeed(useServerFn(loadCryptoSweepView));
  return (
    <Panel title="Whole-market size and open interest history" intro="CoinPaprika's market totals and a month of daily open interest on Kraken Futures.">
      <FeedBlock title="All crypto, by market value" feed={pick(v, "paprika")} href={PAPRIKA_PAGE} extra={<p className="mt-1 text-xs text-muted">{PAPRIKA_CREDIT}</p>}>
        {(d) => (
          <div className="space-y-1 text-sm">
            <p>
              Total market value <span className="font-mono font-semibold">{usd(d.marketCap)}</span> ({signed(d.marketCapChange24h, 2, "%")} in a day); traded in 24 hours {usd(d.volume24h)}. Bitcoin's share {fix(d.btcDominance, 1)}%.
            </p>
            <p>
              Peak value {usd(d.marketCapAth)} on {day(d.marketCapAthDate)}; today is {signed(d.fromAth, 1, "%")} from it. {num(d.coins)} coins tracked.
            </p>
          </div>
        )}
      </FeedBlock>
      <FeedBlock title="Open interest on Kraken Futures perpetuals (coins)" feed={pick(v, "krakenOi")} href={KRAKEN_OI_PAGE}>
        {(d) => (
          <Table head={["Coin", "Day", "Open interest", "7 days", "30 days", "Month's range"]} rows={d.map((x) => [x.coin, day(x.latest.date), num(x.latest.close), `${signed(x.change7d, 1, "%")}${x.from7d ? ` since ${day(x.from7d)}` : ""}`, `${signed(x.change30d, 1, "%")}${x.from30d ? ` since ${day(x.from30d)}` : ""}`, `${num(x.low30d)} to ${num(x.high30d)}`])} />
        )}
      </FeedBlock>
    </Panel>
  );
}

/** Options tab: OKX put/call ratios for BTC and ETH options. */
export function OptionsSweepCard() {
  const v = useFeed(useServerFn(loadOptionsSweepView));
  return (
    <Panel title="Crypto options: puts against calls" intro="Daily put/call ratios on OKX, the second-largest crypto options venue.">
      <FeedBlock title="OKX put/call ratio" feed={pick(v, "putCall")} href={OKX_OPTION_PAGE}>
        {(d) => (
          <div className="space-y-1">
            <Table head={["Coin", "Day", "Open interest", "7-day average", "A month earlier", "Volume", "7-day average"]} rows={d.map((x) => [x.coin, day(x.date), fix(x.oiRatio, 2), fix(x.oiRatio7d, 2), `${fix(x.oiRatio30d, 2)}${x.date30d ? ` (${day(x.date30d)})` : ""}`, fix(x.volRatio, 2), fix(x.volRatio7d, 2)])} />
            <p className="text-xs text-muted">Puts held (or traded) for each call. Above 1, more puts than calls. One venue; Deribit is larger.</p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- Politics

/** Politics tab: Polymarket's trade tape for the busiest politics events. */
export function PoliticsSweepCard() {
  const v = useFeed(useServerFn(loadPoliticsSweepView));
  return (
    <Panel title="Big money moving on Polymarket politics" intro={`Trades of $${num(POLY_TRADE_FLOOR)} or more in the last 24 hours, in the five politics events with the most trading. Traders are not named.`}>
      {/* bets10 item 5: five events of large trades arrive about 1,200 px tall on a phone and 550 wide; held while read
         (Politics › Big money: 0.31 of layout shift on a phone, live check 2026-12-21). */}
      <FeedBlock title="Polymarket trade tape" feed={pick(v, "tape")} href="https://polymarket.com/politics" hold="min-h-[72rem] sm:min-h-[34rem]">
        {(d) => (
          <div className="space-y-3 text-sm">
            {!d.coversDay && <p className="text-xs text-muted">The trades read reach back {fix(d.hoursCovered, 1)} hours, not the whole day.</p>}
            {d.events.map((e) => (
              <div key={e.slug}>
                <p className="font-medium">
                  <a className="underline underline-offset-2" href={polyEventPage(e.slug)} target="_blank" rel="noreferrer">{e.title}</a>
                </p>
                <p className="text-xs text-muted">
                  {num(e.count)} large trades: {usd(e.bought)} bought, {usd(e.sold)} sold.
                </p>
                {e.largest.length > 0 && (
                  <ul className="mt-0.5 space-y-0.5 text-xs">
                    {e.largest.map((t, i) => (
                      <li key={i} className="break-words">
                        <span className="font-mono">{usd(t.usd)}</span> {t.side === "BUY" ? "bought" : "sold"} "{t.outcome}" at {Math.round(t.price * 100)}¢ on {t.market} ({when(new Date(t.time).toISOString())})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- NFL

/** NFL tab: ESPN Total QBR via nflverse. */
export function NflSweepCard() {
  const v = useFeed(useServerFn(loadNflSweepView));
  return (
    <Panel title="Quarterback efficiency (ESPN Total QBR)" intro="Each starting quarterback's QBR in the latest week and over the season, from nflverse's copy of ESPN's figures.">
      <FeedBlock title="Total QBR" feed={pick(v, "qbr")} href={QBR_PAGE} extra={<p className="mt-1 text-xs text-muted">{QBR_CREDIT}</p>}>
        {(d) => (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium">Week {d.week}, {d.season}</p>
              <Table head={["Quarterback", "Team", "Opponent", "QBR", "Plays", "Points added"]} rows={d.latestWeek.map((g) => [g.name, g.team, g.opp, fix(g.qbr, 1), num(g.plays), signed(g.pointsAdded, 1)])} />
            </div>
            <div>
              <p className="text-sm font-medium">Season so far (weighted by plays; games of 20+ plays)</p>
              <Table head={["Quarterback", "Team", "Games", "QBR", "EPA total"]} rows={d.season2date.slice(0, 32).map((s) => [s.name, s.team, num(s.games), fix(s.qbr, 1), signed(s.epa, 1)])} />
            </div>
            <p className="text-xs text-muted">QBR runs 0 to 100; 50 is average. Games already played only; not a projection.</p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}

// ---------------------------------------------------------------- Under $10

/** Under $10 tab: Nasdaq's Reg SHO threshold list. */
export function CheapSweepCard() {
  const v = useFeed(useServerFn(loadCheapSweepView));
  return (
    <Panel title="Stocks with persistent delivery failures (Reg SHO threshold list)" intro="Nasdaq-listed stocks where trades have repeatedly failed to settle. Mostly small companies and leveraged funds.">
      {/* tabs42: held while read on a phone (it grew 60 -> 594 px and pushed the trials card: cheap/more@phone moved 0.083,
         live check 51589205865). */}
      <FeedBlock title="Nasdaq threshold list" feed={pick(v, "threshold")} href={REGSHO_PAGE} hold="min-h-[36rem] sm:min-h-0">
        {(d) => (
          <div className="space-y-2 text-sm">
            <p>
              {num(d.count)} stocks on the list for {day(d.day)}.
              {d.added && d.prevDay ? ` Joined since ${day(d.prevDay)}: ${d.added.length ? d.added.join(", ") : "none"}. Left: ${d.dropped?.length ? d.dropped.join(", ") : "none"}.` : ""}
            </p>
            <Table head={["Symbol", "Name", "Nasdaq tier"]} rows={d.rows.map((r) => [r.symbol, r.name, r.tier])} min={420} />
            <p className="text-xs text-muted">A stock joins after five straight settlement days of large failures to deliver; after 13 days on the list brokers must close out the failures. Being on it is not, by itself, a sign of a short squeeze.</p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}
