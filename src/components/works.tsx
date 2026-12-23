import { levelsFill } from "@/lib/levels-fill-results";
import { Boxed, View, ViewBar } from "@/components/ui/page-views";
import { levelsWait } from "@/lib/levels-wait-results";
import { outsideCheck } from "@/lib/outside-check";
import { RULES } from "@/lib/portfolio";
import type { PortfolioNow } from "@/lib/portfolio.functions";
import { frenchResults } from "@/lib/french-results";
import { fundTrendResults } from "@/lib/fund-trend-results";
import { signalResults } from "@/lib/signal-results";
import { shortSignalResults } from "@/lib/short-signal-results";
import { priceDrivers } from "@/lib/price-drivers";
import { fundTiming } from "@/lib/fund-timing-results";
import { pullbackRepeat } from "@/lib/pullback-repeat-results";
import { useState } from "react";
import { Fold } from "@/components/ui/fold";
import { WideTable } from "@/components/ui/wide-table";
import { WorksLead } from "@/components/proof-tabs";
import { EdgeSummary } from "@/components/edge-summary";
import { EdgeSearch } from "@/components/edge-search";
import { ModelAuditFold } from "@/components/model-audit-fold";
import { PassedTablePanel } from "@/components/passed-table";
import { HoldsUpPanel, WeeklyDigestPanel } from "@/components/holds-up";
import { FactorReturnsCard } from "@/components/fed-money";
import { ModelSourcesSection } from "@/components/model-sources";
import { lastClosedSession, sessionsBetween } from "@/lib/nyse-calendar";
import { historyResults } from "@/lib/history-results";
import { HISTORY_QUESTIONS, historyPct, historyVerdictWords, type HistoryCell, type HistoryEntry } from "@/lib/history-study";
import { fmtSignedPct } from "@/components/ui/format";

const pct = (x: number, d = 0) => {
  const text = Math.abs(x * 100).toFixed(d);
  return `${x < 0 && Number(text) !== 0 ? "−" : ""}${text}%`;
};
const signed = (x: number, d = 1) => fmtSignedPct(x, d);
const money = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The short list of things on this site that passed a test, what each is good
 * for, and what it says today. Everything else that was tried is on the other
 * tabs with its result. Built only from the generated results files and the
 * live fund readings, so it cannot claim more than they show.
 */
export function WorksPage({ now, onOpen }: { now: PortfolioNow | null | undefined; onOpen: (pick: { symbol: string; name: string }) => void }) {
  const trendNow = now?.rules.find((rule) => rule.id === "trend");
  const parityNow = now?.rules.find((rule) => rule.id === "parityTrend");
  // The fill-odds verdicts, read from the results file: one phrase when every class reads the same.
  const fillVerdicts = [...new Set(levelsFill.classes.map((c) => c.verdict))];
  const FILL_SUMMARY = levelsFill.void ? "the test decided nothing" : fillVerdicts.length === 1 ? `${fillVerdicts[0]}, for every kind of market tested` : levelsFill.classes.map((c) => `${c.label}: ${c.verdict}`).join("; ");
  const STOCK_WAIT = levelsWait.site.rows.find((r) => r.kind === "single-stocks" && r.side === "buy" && r.odds === 0.5) ?? null;
  const outside = outsideCheck();
  const passedSince = frenchResults.rules.filter((rule) => rule.rows.some((row) => row.span === "ours" && row.verdict === "holds in both halves")).length;
  const held = (now?.funds ?? []).filter((fund) => fund.up !== false);
  const out = (now?.funds ?? []).filter((fund) => fund.up === false);
  // Sorting by room to the line puts the funds nearest a change of reading first (a display order only).
  const [byRoom, setByRoom] = useState(false);
  const roomOf = (fund: { price: number; exit: number | null; line: number | null }) => {
    const level = fund.exit ?? fund.line;
    const r = level ? fund.price / level - 1 : null;
    return r != null && Number.isFinite(r) ? r : null;
  };
  const fundRows = now ? (byRoom ? [...now.funds].sort((a, b) => Math.abs(roomOf(a) ?? Infinity) - Math.abs(roomOf(b) ?? Infinity)) : now.funds) : [];
  // How many trading sessions are left to the month-end check, and whether the readings are behind the last close.
  const checkOn = now?.funds[0]?.checkOn ?? null;
  const sessionsLeft = now && checkOn ? sessionsBetween(now.asOf, checkOn) : null;
  const behind = now ? sessionsBetween(now.asOf, lastClosedSession(Date.now())) : 0;
  return (
    <div className="space-y-4">
      <section data-page-header="" className="pb-2">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">What works</h1>
        <p className="mt-1 max-w-3xl text-base text-fg">What has passed a test here, and what it says today</p>
        <p className="mt-1 max-w-3xl text-sm text-muted">The broad funds the tested uptrend rule holds today. It is about which funds to hold, not a way to pick winning stocks.</p>
        <Fold summary="How this works" hint="what passed, what did not" className="mt-3" inset>
        <p className="max-w-3xl text-sm text-muted">
          A few things on this site have held up when scored on history they were not built on. None of them is a way to pick winning stocks: {passedSince === 0 && signalResults.usable.length === 0 ? `all ${frenchResults.rules.length + signalResults.rows.length - 1} stock-picking rules tested on complete data failed since 2001` : `${passedSince + signalResults.usable.length} of ${frenchResults.rules.length + signalResults.rows.length - 1} stock-picking rules held on complete data since 2001`}. What held up is about which broad funds to hold and when to step aside. An earlier finding about how to place an order was never registered and is withdrawn; section 2 says what the registered tests found.
        </p>
        </Fold>
      </section>

      <ViewBar />
      <View k="holds" className="space-y-4">
      {/* nextlevel bet 1 (proof builder, 2026-12-14): what holds up leads Proof; the full table of passes follows. */}
      <HoldsUpPanel />
      <WeeklyDigestPanel />
      <PassedTablePanel />

      <WorksLead now={now} />

      <EdgeSummary />

      <EdgeSearch />

      <ModelAuditFold />

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">What that rule holds now{now ? `, as of the ${now.asOf} close` : ""}</h2>
        </div>
        {/* tabs24: the holdings (about 570 px) replaced this line (works/all after tabs23); it holds their height. */}
        {now === undefined && <p className="min-h-[36rem] px-4 py-6 text-sm text-muted">Loading the funds…</p>}
        {now === null && <p className="px-4 py-6 text-sm text-down">The fund prices did not load.</p>}
        {now && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
            <span className="text-muted">
              {sessionsLeft != null && checkOn ? `${sessionsLeft} trading session${sessionsLeft === 1 ? "" : "s"} after the ${now.asOf} close until the ${checkOn} check.` : "Next check: –"}
            </span>
            {behind > 1 && <span className="rounded-full border border-down/50 px-2 py-0.5 text-down">These readings are {behind} sessions old: the newest closes did not load.</span>}
            <button type="button" onClick={() => setByRoom((on) => !on)} aria-pressed={byRoom} className={`ml-auto min-h-9 rounded-full border px-3 ${byRoom ? "border-primary text-primary" : "border-border text-muted"}`}>
              {byRoom ? "Nearest the line first" : "Sort by room to the line"}
            </button>
          </div>
        )}
        {now && (
          <Boxed label="The nine funds and the rule's reading" max={60}>
          <WideTable className="overflow-x-auto" ariaLabel="The nine funds and the uptrend rule's reading">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Fund</th>
                  <th className="px-2 py-2 font-medium">Reading</th>
                  <th className="px-2 py-2 font-medium text-right">Last close</th>
                  <th className="px-2 py-2 font-medium text-right">Exit line</th>
                  <th className="px-2 py-2 font-medium text-right">Room above the line</th>
                  <th className="px-2 py-2 font-medium text-right">Next check</th>
                  <th className="px-2 py-2 font-medium">Last change</th>
                  <th className="px-2 py-2 font-medium">Pullback day?</th>
                  <th className="px-2 py-2 font-medium text-right">Equal amounts</th>
                  <th className="px-4 py-2 font-medium text-right">Equal risk</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {fundRows.map((fund) => {
                  // The level the next month-end close must beat, the same one the action board uses; the plain average is the fallback.
                  const level = fund.exit ?? fund.line;
                  const room = level ? fund.price / level - 1 : null;
                  return (
                    <tr key={fund.symbol} className="border-t border-border">
                      <td className="px-4 py-2">
                        <button type="button" onClick={() => onOpen(fund)} className="text-left hover:text-primary">
                          {fund.symbol} <span className="font-sans text-muted">{fund.name}</span>
                        </button>
                      </td>
                      <td className={`px-2 py-2 font-sans ${fund.up === false ? "text-down" : fund.up ? "text-up" : "text-muted"}`}>{fund.up === false ? "Out: in cash" : fund.up ? "Held" : "Held, too new to read"}</td>
                      <td className="px-2 py-2 text-right">{money(fund.price)}</td>
                      <td className="px-2 py-2 text-right">{level ? money(level) : "–"}</td>
                      <td className={`px-2 py-2 ${room == null ? "text-muted" : room >= 0 ? "text-up" : "text-down"} text-right`}>
                        {room == null || !Number.isFinite(room) ? "–" : `${room >= 0 ? "▲" : "▼"} ${signed(room)}`}
                        {room != null && fund.up != null && (fund.up ? room < 0 : room >= 0) ? <span className="block font-sans text-[11px] text-muted">{fund.up ? "would go out" : "would come in"} if the month ended now</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right">{fund.checkOn || "–"}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-sans">{fund.switched ? <><span className={fund.switched.to === "in" ? "text-up" : "text-down"}>{fund.switched.to === "in" ? "In" : "Out"}</span> <span className="font-mono text-muted">{fund.switched.day}</span></> : "–"}</td>
                      <td className="px-2 py-2 font-sans text-muted">{!fund.dip ? "–" : fund.dip.above && fund.dip.low ? "Yes" : `No: ${fund.dip.above ? "above" : "below"} its 200-session average, ${fund.dip.low ? "at" : "not at"} a ten-session low`}</td>
                      <td className="px-2 py-2 text-right">{trendNow ? pct(trendNow.weights[fund.symbol] ?? 0) : "—"}</td>
                      <td className="px-4 py-2 text-right">{parityNow ? pct(parityNow.weights[fund.symbol] ?? 0) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </WideTable>
          </Boxed>
        )}
        {now && (
          <div className="border-t border-border px-4 py-3 text-xs">
            <p>
              {held.length} of {now.funds.length} funds are held{out.length ? `; ${out.map((fund) => fund.symbol).join(", ")} ${out.length === 1 ? "is" : "are"} below ${out.length === 1 ? "its" : "their"} line and held as cash` : ""}. Cash: {trendNow ? pct(trendNow.cash) : "–"} with equal amounts, {parityNow ? pct(parityNow.cash) : "–"} with equal risk.
            </p>
            <Fold summary="How this works" hint="entry, exit and the columns" className="mt-3" inset>
          <ul className="space-y-1.5 text-xs text-muted">
            <li>Entry: a fund is held from the month-end it closes above its line. Exit: it is sold for cash at the first month-end it closes below. The line is each fund's own ten-month average and moves a little every month.</li>
            <li>The reading is taken at month-ends only, as it was when scored. A fund that dips below its line mid-month and recovers by month-end was never sold. "Exit line" is the level the next month-end close must beat for the fund to stay held: the average of the nine finished month-end closes before it, which with that close makes the ten-month average (the plain ten-month average at the last month-end is shown when there are too few months for that). "Room above the line" is the latest close against that level, so it is a guide to how close an exit is, not the test itself. These lines count dividends, as the rule was scored, so a fund's line here sits a little below the one on its chart, which uses prices as traded.</li>
            <li>
              Over the latest session ({now.asOf}) the nine funds moved {typeof now.dayMove === "number" && Number.isFinite(now.dayMove) ? signed(now.dayMove, 2) : "–"} on average: what always holding all nine in equal amounts did that day. One day's move is shown for the record and says nothing about the next.
            </li>
            <li>
              "Next check" is the day of the next month-end reading, when a fund is next held or sold. "Pullback day?" says whether the fund {fundTiming.pullback.rule} at the latest close. That entry day was tested here and {fundTiming.pullback.pass ? "passed" : "did not pass"} (see "When to get in and out of a fund" below), so it is shown for the record and is not a tested signal.
            </li>
            <li>The rule is the same for everyone. It does not know your taxes, your time horizon or what else you own. Selling a fund can create a tax bill that the scoring did not charge.</li>
          </ul>
            </Fold>
          </div>
        )}
      </section>
      </View>

      <View k="rule">
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">1. What to hold: broad funds, each only while it is in an uptrend{(() => {
            const rule = fundTrendResults.rows.find((row) => row.id === "ma10");
            const always = fundTrendResults.rows.find((row) => row.id === "always");
            return rule && always ? ` (worst fall ${signed(rule.all.worstFall, 0)} against ${signed(always.all.worstFall, 0)}; ${pct(rule.all.yearly, 1)} a year against ${pct(always.all.yearly, 1)})` : "";
          })()}</h2>
          <p className="mt-1 text-xs text-muted">Nine broad funds, each held only while it is in an uptrend.</p>
        </div>
        {(() => {
          const inUse = fundTrendResults.rows.find((row) => row.id === "ma10");
          const always = fundTrendResults.rows.find((row) => row.id === "always");
          const cards = [
            { row: fundTrendResults.sixty, label: "60% US stocks, 40% Treasuries", note: "The usual yardstick: always fully invested." },
            { row: always, label: "All nine funds, always held", note: "The same funds with no rule." },
            { row: inUse, label: "All nine funds, uptrends only", note: inUse ? `Invested ${pct(inUse.invested)} of the time on average.` : "" },
          ];
          return (
            <div className="grid gap-px bg-border sm:grid-cols-3">
              {cards.map(({ row, label, note }) =>
                row ? (
                  <div key={row.id} className="bg-surface px-4 py-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
                    <p className="mt-1 font-mono text-lg">
                      {pct(row.all.yearly, 1)} <span className="text-xs text-muted">a year, compounded</span>
                    </p>
                    <p className="font-mono text-sm text-down">worst fall {signed(row.all.worstFall, 0)}</p>
                    <p className="mt-1 text-xs text-muted">{note} Return per unit of swing: {row.all.ratio.toFixed(2)}.</p>
                  </div>
                ) : null,
              )}
            </div>
          );
        })()}
        <Fold summary="How this works" hint="the rule and its record" className="border-t border-border">
        <p className="text-xs text-muted">
          Nine funds covering stocks, bonds, property, gold and commodities. The rule holds a fund only while its month-end close is above its own ten-month average, and holds cash in place of the ones that are not. These are whole markets, so nothing is missing from their history.
        </p>
        <p className="mt-2 text-xs text-muted">
          {fundTrendResults.from} to {fundTrendResults.to}, idle money in Treasury bills. The uptrend rule fell far less at its worst than either always-invested mix, and earned less than 60/40. Over this stretch a plain 60/40 mix earned about as much per unit of swing as the rule did, because US stocks and Treasuries both did well; what the rule added was a much shallower worst fall. It is a way to hold on through bad years, not a way to earn more.
        </p>
        </Fold>
      </section>
      </View>

      <View k="history"><MarketHistorySection /></View>

      <View k="research" className="space-y-4">
      <Fold summary="Research behind this tab" hint="how this was tested and what did not pass: stress test, timing, signals, market history" className="bg-surface rounded-xl border border-border">
        <div className="space-y-4">
      <MarketHistoryResearch />

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Does it depend on the setting? A stress test</h2>
          <p className="mt-1 text-xs text-muted">
            The same nine funds in equal amounts, {fundTrendResults.from} to {fundTrendResults.to}, with the uptrend read {fundTrendResults.rows.length - 1} different ways. Idle money earns the Treasury-bill rate. Returns are compounded. A rule that only works at one setting is not to be trusted.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">A fund is held while it is</th>
                <th className="px-2 py-2 font-medium text-right">A year</th>
                <th className="px-2 py-2 font-medium text-right">Worst fall</th>
                <th className="px-2 py-2 font-medium text-right">Worst fall, each half</th>
                <th className="px-2 py-2 font-medium text-right">Return per unit of swing</th>
                <th className="px-2 py-2 font-medium text-right">Invested</th>
                <th className="px-4 py-2 font-medium text-right">Switches a year</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {fundTrendResults.rows.map((row) => (
                <tr key={row.id} className={`border-t border-border ${row.id === "always" ? "text-muted" : ""}`}>
                  <td className="px-4 py-2 font-sans">{row.label}{row.id === "ma10" ? <span className="ml-2 rounded-full border border-primary/50 px-2 py-0.5 text-[10px] uppercase tracking-wider text-primary">In use</span> : null}</td>
                  <td className="px-2 py-2 text-right">{pct(row.all.yearly, 1)}</td>
                  <td className="px-2 py-2 text-down text-right">{signed(row.all.worstFall, 0)}</td>
                  <td className="px-2 py-2 text-right">{signed(row.first.worstFall, 0)}, {signed(row.second.worstFall, 0)}</td>
                  <td className="px-2 py-2 text-right">{row.all.ratio.toFixed(2)}</td>
                  <td className="px-2 py-2 text-right">{pct(row.invested)}</td>
                  <td className="px-4 py-2 text-right">{row.switchesPerYear.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted">
          <li className="text-fg">
            {fundTrendResults.robust
              ? `Every way of reading the trend cut the worst fall in both halves, to between ${signed(fundTrendResults.fallRange[1], 0)} and ${signed(fundTrendResults.fallRange[0], 0)}. So the protection belongs to the idea, not to one lucky setting.`
              : "Not every way of reading the trend cut the worst fall in both halves, so the result leans on the setting chosen."}
          </li>
          <li>
            {fundTrendResults.betterReturn === 0
              ? `None of them earned more than always holding all nine in both halves. They returned ${pct(fundTrendResults.yearlyRange[0], 1)} to ${pct(fundTrendResults.yearlyRange[1], 1)} a year. The gain is in how much less they fell, which shows in the return per unit of swing.`
              : `${fundTrendResults.betterReturn} of them also earned more than always holding all nine in both halves.`}
          </li>
          <li>Counting idle money as earning nothing, as this rule was first scored, the setting in use returned {pct(fundTrendResults.zero.all.yearly, 1)} a year. Bills add the difference.</li>
          <li>Switches are single funds moving in or out across the nine. No trading cost or tax is charged. This span includes the falls of 2008, 2020 and 2022, but it is one stretch of history. Re-run with <span className="font-mono">npm run compare:fundtrend</span>.</li>
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">2. Where an order could sit, and whether waiting for a better price helps</h2>
        </div>
        <p className="px-4 py-3 text-sm">
          Whether quoted odds of an order trading held up ({levelsFill.registerId}): {FILL_SUMMARY}, so no price levels with odds are shown on market or holding cards. Whether waiting at a level beat trading at the next open ({levelsWait.registerId}), for large US companies: {STOCK_WAIT?.siteSentence ?? "not shown."} Each market card gives the sentence for its own kind of market. The earlier figure that said waiting for a dip made the entry worse was never registered and is withdrawn.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">3. For events: the crowd's price</h2>
        </div>
        <p className="px-4 py-3 text-sm">
          On weather and player contracts the prediction-market price beat this site's own models, and mixing the models into the price did not improve it. Where the two disagree, the price has been right more often.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">When to get in and out of a fund: three timing tests, none passed</h2>
          <p className="mt-1 text-xs text-muted">
            The nine funds, daily, {fundTiming.from} to {fundTiming.to}, cut into two halves at {fundTiming.split}. Each test was written down before its data was read.
          </p>
        </div>
        <div className="space-y-2 px-4 py-3 text-sm">
          <p>
            <span className="font-medium text-down">Correction: the pullback entry did not pass.</span> This page said for a few hours that buying a fund on a day it {fundTiming.pullback.rule} beat buying on any uptrend day, at {fundTiming.pullback.faulty.first.t.toFixed(1)} and {fundTiming.pullback.faulty.second.t.toFixed(1)} standard errors. That was an error in how it was measured, not a finding, and it is withdrawn.
          </p>
          <p className="text-xs text-muted">
            What went wrong. The measure compared each pullback day with the other days of the same month. The days just before a ten-day low are days that were followed by a fall, so the comparison group was built to look bad. Run on made-up prices with no memory, where no day can be a better entry than another, that measure reported an edge of about 1.5% every time. It was caught because the repeat on fresh data came back far stronger than the original, which real effects do not do. The measure now counts every pullback day once against all uptrend days, and a test in the code keeps it from finding anything in random prices.
          </p>
          <p>
            Measured properly: pullback days returned {signed(fundTiming.pullback.first.pullbackMean, 2)} over the next 20 sessions against {signed(fundTiming.pullback.first.uptrendMean, 2)} for any uptrend day in the first half ({fundTiming.pullback.first.t.toFixed(1)} standard errors), and {signed(fundTiming.pullback.second.pullbackMean, 2)} against {signed(fundTiming.pullback.second.uptrendMean, 2)} in the second ({fundTiming.pullback.second.t.toFixed(1)}). Two were needed in both. On three samples the first test never read, it {pullbackRepeat.verdict === "not repeated" ? "did not repeat on any" : pullbackRepeat.verdict === "partly" ? "repeated on some" : "repeated on all"}:
          </p>
        </div>
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Sample</th>
                <th className="px-2 py-2 font-medium text-right">Pullback days</th>
                <th className="px-2 py-2 font-medium text-right">Next 20 trading days</th>
                <th className="px-2 py-2 font-medium text-right">Any uptrend day</th>
                <th className="px-2 py-2 font-medium text-right">Gap</th>
                <th className="px-2 py-2 font-medium text-right">Could have detected</th>
                <th className="px-4 py-2 font-medium text-right">The withdrawn measure said</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {pullbackRepeat.samples.map((sample) => (
                <tr key={sample.id} className="border-t border-border">
                  <td className="px-4 py-1.5 font-sans">{sample.label} <span className="text-muted">{sample.from?.slice(0, 4)} to {sample.to?.slice(0, 4)}</span></td>
                  <td className="px-2 py-1.5 text-right">{sample.whole.pullbackDays.toLocaleString("en-US")}</td>
                  <td className="px-2 py-1.5 text-right">{signed(sample.whole.pullbackMean, 2)}</td>
                  <td className="px-2 py-1.5 text-right">{signed(sample.whole.uptrendMean, 2)}</td>
                  <td className="px-2 py-1.5 text-right">{signed(sample.whole.gap, 2)} <span className="text-muted">({sample.whole.t.toFixed(1)} se)</span></td>
                  <td className="px-2 py-1.5 text-right">{signed(sample.whole.need, 2)}</td>
                  <td className="px-4 py-1.5 text-muted text-right">{signed(sample.faulty.gap, 2)} ({sample.faulty.t.toFixed(1)} se)</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-4 pb-3 pt-2 text-xs text-muted">
            So there is no tested entry day. The gap is positive in two of the four samples and about nothing in the other two, and none reaches the bar. "Could have detected" is the smallest gap each sample would have shown clearly: an edge smaller than that could exist and not be seen here. The "Pullback day?" column in the table above is kept for the record only: it is not a tested entry signal.
          </p>
        </div>
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Way out</th>
                <th className="px-2 py-2 font-medium text-right">First half, a year</th>
                <th className="px-2 py-2 font-medium text-right">Worst fall</th>
                <th className="px-2 py-2 font-medium text-right">Second half, a year</th>
                <th className="px-2 py-2 font-medium text-right">Worst fall</th>
                <th className="px-4 py-2 font-medium text-right">Switches a fund a year</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {fundTiming.exits.map((exit) => (
                <tr key={exit.id} className={`border-t border-border ${exit.id === "monthly" ? "bg-primary/10" : ""}`}>
                  <td className="px-4 py-1.5 font-sans">{exit.label}</td>
                  <td className="px-2 py-1.5 text-right">{signed(exit.first.yearly)}</td>
                  <td className="px-2 py-1.5 text-right">{signed(exit.first.worst, 0)}</td>
                  <td className="px-2 py-1.5 text-right">{signed(exit.second.yearly)}</td>
                  <td className="px-2 py-1.5 text-right">{signed(exit.second.worst, 0)}</td>
                  <td className="px-4 py-1.5 text-right">{exit.whole.switchesPerFundYear.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-4 pb-3 pt-2 text-xs text-muted">
            Exit, {fundTiming.dailyPass || fundTiming.stopPass ? "one passed" : "neither passed"}. Checking the trend every day, or adding a 10% trailing stop, had to beat the monthly check on both return and worst fall in both halves, after a cost of {(fundTiming.cost * 100).toFixed(1)}% a switch. Neither did: both traded more, earned less and fell about as far. So the way out stays the month-end check, and no stop-loss level is shown for funds.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">What moves prices, and what that is good for</h2>
          <p className="mt-1 text-xs text-muted">From a study of the economy, single stocks, other assets and risk, each part checked by a skeptic ({priceDrivers.studied}). It separates three things that are easy to confuse: explaining a move that has happened, describing where things stand, and predicting what comes next.</p>
        </div>
        <div className="space-y-3 px-4 py-3 text-sm">
          {priceDrivers.whatMovesPrices.map((paragraph) => (
            <p key={paragraph.slice(0, 40)}>{paragraph}</p>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">{priceDrivers.beliefs.length} common beliefs the evidence does not support</h2>
          <p className="mt-1 text-xs text-muted">Each is a claim about predicting, set against what was actually found. None of this says the thing does not matter; it says it did not tell you what happens next.</p>
        </div>
        <ul className="divide-y divide-border">
          {priceDrivers.beliefs.map((item) => (
            <li key={item.evidence.slice(0, 40)} className="px-4 py-3 text-sm">
              {item.belief && <p className="font-medium">"{item.belief}"</p>}
              <p className="mt-0.5 text-muted">{item.evidence}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Stocks about to move: eight short-horizon signals, {shortSignalResults.usable.length ? `${shortSignalResults.usable.length} usable` : "none passed"}</h2>
          <p className="mt-1 text-xs text-muted">
            The best-evidenced published signals for catching a stock just before it rises, held for one month, on data with no failed company missing ({shortSignalResults.from} to {shortSignalResults.to}). Written down on {shortSignalResults.registered} before any of their returns was read. Each had to beat the market by two standard errors in both halves, after trading cost.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Signal</th>
                <th className="px-2 py-2 font-medium text-right">First half, a month</th>
                <th className="px-2 py-2 font-medium text-right">Second half, a month</th>
                <th className="px-2 py-2 font-medium text-right">Needed in each</th>
                <th className="px-4 py-2 font-medium">Verdict</th>
              </tr>
            </thead>
            <tbody className="text-xs">
              {shortSignalResults.rows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-4 py-1.5">{row.what}</td>
                  <td className="px-2 py-1.5 font-mono text-right">{signed(row.sized.first.gap, 2)} <span className="text-muted">({row.sized.first.t.toFixed(1)} se)</span></td>
                  <td className="px-2 py-1.5 font-mono text-right">{signed(row.sized.second.gap, 2)} <span className="text-muted">({row.sized.second.t.toFixed(1)} se)</span></td>
                  <td className="px-2 py-1.5 font-mono text-muted text-right">{signed(Math.max(row.sized.first.needed, row.sized.second.needed), 2)}</td>
                  <td className={`px-4 py-1.5 ${row.verdict === "usable" ? "text-up" : "text-muted"}`}>{row.verdict === "usable" ? "Usable" : row.verdict === "real but not usable" ? "Real, not usable" : "No edge seen"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-4 pb-3 pt-2 text-xs text-muted">
            The top tenth by each signal against the whole market, weighted by company size, before cost. The best of them, large companies in an industry rising first, reached two standard errors in the first half and fell below the market in the second. "Needed" is the gap a signal would have had to show: an edge smaller than that could exist and not be seen. One month is the shortest holding period this data supports, so nothing here speaks to days or weeks. As a check on the measure itself, a tenth picked at random each month was scored the same way and, as it should, {shortSignalResults.placeboClean ? "passed for none of them" : "passed for one, so no result is reported"}. These are tests 28 to 36 on stock and fund rules.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">What did not pass, so is not here</h2>
        </div>
        <ul className="list-disc space-y-1.5 px-8 py-3 text-sm text-muted">
          <li>Picking individual stocks. {outside.confirmed ? "" : "The strongest-tenth list on the Opportunities tab held in this site's survivor-only history and failed on complete data. It is a lead, not a method."}</li>
          <li>Calling direction for any single market from chart patterns, trend rules, macro readings, daily screens or heavy-volume days.</li>
          <li>Stop-and-target plans. None beat simply holding for the same days.</li>
          <li>Timing the 15-minute Bitcoin window for profit. The estimate describes a range; it is not an entry.</li>
        </ul>
        <p className="border-t border-border px-4 py-3 text-xs text-muted">The rules above: {RULES.filter((rule) => rule.id === "trend" || rule.id === "parityTrend").map((rule) => `${rule.label} (${rule.blurb})`).join(" ")} Full tables are on the Portfolio and Tests tabs.</p>
      </section>
        </div>
      </Fold>
      <FactorReturnsCard />
      <ModelSourcesSection />
      </View>
    </div>
  );
}

/** A cell's main figure in its own unit: the gap for flag cells, the one-sd gap for the lead/lag cells. */
function historyFigure(key: string, c: HistoryCell, stat: "discover" | "heldOut"): string {
  if (key === "leadLag") return historyPct(stat === "discover" ? c.spread : c.heldOutSpread, 2);
  return historyPct(c[stat].d, key === "seasonality" && (c.id === "S2" || c.id === "S3") ? 1 : key === "weekend" ? 3 : 2);
}
const HISTORY_UNIT: Record<string, string> = {
  extremes: "the next sessions' return over T-bills after the event, against after other sessions",
  seasonality: "S1, S4, S5 per session; S2 per January (smallest tenth minus largest); S3 per year (winter half minus summer half)",
  leadLag: "the gap in SPY's next return between a one-sd rise and a one-sd fall of the leader",
  weekend: "per day, weekend against weekday",
};

/**
 * Market history (register round 'history-study-2026-12-07'): one plain sentence per question with its verdict, and
 * the cells that passed as "history says" lines with their forward record. Everything is read from
 * src/lib/history-results.ts; nothing here is typed in.
 */
function MarketHistorySection() {
  const passed = HISTORY_QUESTIONS.flatMap((q) => (historyResults[q.key] as HistoryEntry).cells.filter((c) => c.verdict === "passed").map((c) => ({ key: q.key, c })));
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Market history: what a century of prices says</h2>
        <p className="mt-1 text-xs text-muted">
          Four questions written down on 2026-12-07 before any of their outcomes was computed: {historyResults.bh.cells} checks in all, judged together so that luck across many tries is paid for. US stocks since 1926 (Kenneth French's file from CRSP), the S&P 500 fund against credit, the dollar, oil, copper and gold since 1993 to 2007, and Bitcoin and Ether since 2015. Each had to hold in both halves of its earlier data, beat a shuffled check, clear a trading cost, and keep its sign on a final stretch scored once.
        </p>
      </div>
      <ul className="divide-y divide-border">
        {HISTORY_QUESTIONS.map((q) => {
          const e = historyResults[q.key] as HistoryEntry;
          return (
            <li key={q.key} className="px-4 py-3 text-sm">
              <p className="font-medium">
                {q.title} <span className={e.verdict === "passed in part" ? "text-up" : "text-muted"}>· {historyVerdictWords(e.verdict, e.passes)}</span>
              </p>
              <p className="mt-0.5 text-muted">{e.headline}</p>
            </li>
          );
        })}
      </ul>
      {passed.length > 0 && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="font-medium">History says ({passed.length})</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
            {passed.map(({ key, c }) => (
              <li key={`${key}-${c.id}`}>
                {c.label}: {historyFigure(key, c, "discover")} before 2006, {historyFigure(key, c, "heldOut")} since (t {c.heldOut.t?.toFixed(1) ?? "–"}; {Math.abs(c.heldOut.d ?? 0) < Math.abs(c.discover.d ?? 0) ? "smaller since" : "as large since"}, {Math.abs(c.heldOut.t ?? 0) >= 1.96 ? "and two standard errors on its own" : "and short of two standard errors on its own"}).
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            These held on history only. From the 2026-12-08 session each is being written down on SPY and IWM before the outcome (register entry 2026-12-07-history-signals-forward, judged on 2029-12-31; January on 2031-02-28): filling in. Until that record passes, no model, buying window, order or size uses them.
          </p>
        </div>
      )}
    </section>
  );
}

/** The research table behind Market history: every cell with its figures, in the tab's closed research fold. */
function MarketHistoryResearch() {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Market history: every check in figures</h2>
        <p className="mt-1 text-xs text-muted">
          Before 2006 (the deciding stretch; for lead/lag and crypto, the earlier 80% of each record), its two halves, a shuffled check (p: how often shuffled dates or shifted events did as well), and the final stretch scored once (from 2006 for US stocks; the last 20% for the others). A check passes only when every column agrees and it survives the false-discovery step across all {historyResults.bh.cells} ({historyResults.bh.discoveries} did). Register entries 2026-12-07-history-extremes, -seasonality, -lead-lag and -crypto-weekend; script scripts/backtest-history-study.mjs.
        </p>
      </div>
      {HISTORY_QUESTIONS.map((q) => {
        const e = historyResults[q.key] as HistoryEntry;
        return (
          <div key={q.key} className="overflow-x-auto border-t border-border">
            <p className="px-4 pt-3 text-xs font-medium">{q.title}: {HISTORY_UNIT[q.key]}</p>
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Check</th>
                  <th className="px-2 py-2 font-medium text-right">Before 2006</th>
                  <th className="px-2 py-2 font-medium text-right">Halves</th>
                  <th className="px-2 py-2 font-medium text-right">p</th>
                  <th className="px-2 py-2 font-medium text-right">Since</th>
                  <th className="px-2 py-2 font-medium text-right">Events</th>
                  <th className="px-4 py-2 font-medium">Verdict</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {e.cells.map((c) => (
                  <tr key={c.id} className="border-t border-border">
                    <td className="px-4 py-1.5">{c.label}</td>
                    <td className="px-2 py-1.5 font-mono text-right">{historyFigure(q.key, c, "discover")} <span className="text-muted">(t {c.discover.t?.toFixed(1) ?? "–"})</span></td>
                    <td className="px-2 py-1.5 font-mono text-muted text-right">{q.key === "leadLag" ? `${Math.sign(c.first.d ?? 0) >= 0 ? "+" : "−"} / ${Math.sign(c.second.d ?? 0) >= 0 ? "+" : "−"}` : `${historyPct(c.first.d, 2)} / ${historyPct(c.second.d, 2)}`}</td>
                    <td className="px-2 py-1.5 font-mono text-muted text-right">{c.placeboP?.toFixed(3) ?? "–"}</td>
                    <td className="px-2 py-1.5 font-mono text-right">{historyFigure(q.key, c, "heldOut")} <span className="text-muted">(t {c.heldOut.t?.toFixed(1) ?? "–"})</span></td>
                    <td className="px-2 py-1.5 font-mono text-muted text-right">{c.discover.episodes}</td>
                    <td className={`px-4 py-1.5 ${c.verdict === "passed" ? "text-up" : "text-muted"}`}>{c.verdict}{c.direction && c.verdict === "passed" ? ` (${c.direction})` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted">
        {historyResults.skipped.map((x) => (
          <p key={x.question}>Not run again: {x.question.toLowerCase()}. {x.why}</p>
        ))}
        <p>{String(historyResults.extremes.heldOutNote ?? "")} Falls of 10% or more from a high happened {historyResults.extremes.cells.find((c) => c.id === "DD10-5")?.discover.episodes ?? "–"} times before 2006, too few to judge by this bar. The events cluster in a few turbulent years, so "Events" counts separate episodes, not sessions.</p>
      </div>
    </section>
  );
}
