import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useLivePrices } from "@/lib/use-live-prices";
import { Fold } from "@/components/ui/fold";
import { Boxed } from "@/components/ui/page-views";
import { loadModelBoard, type LiveBuy, type LiveSell, type ModelBoard, type ModelLoad } from "@/lib/model-portfolio.functions";
import { MODEL_RULE, YEARLY_BASIS, yearlyBasisHeadline, type Block, type ModelPortfolioResults } from "@/lib/model-portfolio";
import { PAPER_START, paperComparison, paperNow, type PaperAccount } from "@/lib/paper-account";
import { Pill } from "@/components/ui/pill";
import { AnswerLine } from "@/components/ui/answer-line";
import { moversSince } from "@/lib/proof-tabs";
import { wordIs } from "@/lib/verdict-words";
import { StockFactsFor } from "@/components/stock-facts";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { picksEngineHarness } from "@/lib/picks-models-results";
import { verdictOf } from "@/lib/picks-models";
import { signedMinus } from "@/lib/signed-text";
import { lateMonthsLine } from "@/lib/sig6/on-time";

/** Matches the shape of LivePrice in use-live-prices.ts: asOf may be unknown. */
export type LivePrices = Record<string, { price: number; asOf: number | null; /** False when the quote is a last print: market closed, or delayed. */ live?: boolean }>;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${signedMinus(x * 100, digits, { plus: false })}%`);
const signed = (x: number) => fmtSignedPct(x, 1);
const money = (x: number) => `$${x.toFixed(2)}`;
/** A price's time, with its date when it is not from today. */
const time = (ms: number) => {
  const at = new Date(ms);
  const clock = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? clock : `${at.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} ${clock}`;
};
const monthsText = (x: number | null | undefined) => (x == null ? "n/a" : `${Number.isInteger(x) ? x : x.toFixed(1)} month${x === 1 ? "" : "s"}`);
const monthName = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};
const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

const dollars = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
const dollarGap = (x: number) => (Math.round(x) === 0 ? "$0" : `${x > 0 ? "+" : "−"}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`);

/** The pretend $100,000: what it is worth now at live prices, beside the same money spread across every stock. */
function PaperBox({ paper, live, late }: { paper: PaperAccount; live?: LivePrices; late?: ModelBoard["late"] }) {
  const now = paperNow(paper, (s) => live?.[s]?.price);
  const gain = now.balance - paper.start;
  const sinceMonthEnd = now.balance - paper.balance;
  // Rule against yardstick over the months the yardstick was measured only (a month it was not is left out, not 0%).
  const cmp = paperComparison(paper);
  const measuredOf = new Map(cmp.rows.map((r) => [r.month, r]));
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">The fake-money account</h3>
        <Pill tone="muted">Pretend money, no real trades</Pill>
      </div>
      <p className="mt-1 text-sm text-muted">
        A pretend {dollars(PAPER_START)} was put into the rule's {paper.positions.length} holdings in equal amounts at the {monthName(paper.since)} month-end. It follows every sale and purchase the rule makes, and pays 0.10% of each amount traded.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Worth now</p>
          <p className="font-mono text-2xl">{dollars(now.balance)}</p>
          <p className={`text-xs ${toneOfText(dollarGap(gain))}`}>{dollarGap(gain)} ({signed(gain / paper.start)}) since the start</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">At the {monthName(paper.asOf)} month-end</p>
          <p className="font-mono text-2xl">{dollars(paper.balance)}</p>
          <p className={`text-xs ${toneOfText(dollarGap(sinceMonthEnd))}`}>{dollarGap(sinceMonthEnd)} since then{now.priced < paper.positions.length ? `, ${now.priced} of ${paper.positions.length} holdings priced live` : ""}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Same money in every stock</p>
          <p className="font-mono text-2xl">{dollars(paper.yard)}</p>
          <p className="text-xs text-muted">At the {monthName(paper.asOf)} month-end; it is updated once a month, not live. Rule {dollarGap(cmp.gap)} against it then{cmp.skipped.length ? ", counting only the months both were measured" : ""}.</p>
          {cmp.skipped.length > 0 && <p className="text-xs text-muted">Not measured: {cmp.skipped.map(monthName).join(", ")}. The average of every stock could not be worked out for {cmp.skipped.length === 1 ? "that month" : "those months"}, so the yardstick is left where it was and {cmp.skipped.length === 1 ? "the month is" : "they are"} left out of the comparison rather than counted as 0%.</p>}
        </div>
      </div>
      {paper.months.length > 1 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[24rem] text-left font-mono text-xs">
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-3 font-sans font-medium">Month-end</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">The rule</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Every stock</th>
                <th className="py-1 text-right font-sans font-medium" title="The rule against every stock over the months both were measured.">Ahead or behind</th>
              </tr>
            </thead>
            <tbody>
              {[...paper.months].reverse().slice(0, 24).map((m) => (
                <tr key={m.month} className="border-t border-border">
                  <td className="py-1 pr-3 font-sans">{monthName(m.month)}</td>
                  <td className="py-1 pr-3 text-right">{dollars(m.balance)}</td>
                  <td className="py-1 pr-3 text-right">{measuredOf.get(m.month)?.measured === false ? <span className="font-sans text-muted" title="The average of every stock could not be worked out for this month; the yardstick is left where it was.">{dollars(m.yard)}, not measured</span> : dollars(m.yard)}</td>
                  {(() => {
                    const r = measuredOf.get(m.month);
                    const gap = r ? r.balance - r.yard : m.balance - m.yard;
                    return <td className={`py-1 text-right ${toneOfText(dollarGap(gap))}`}>{dollarGap(gap)}</td>;
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {paper.trades.length > 0 && (
        <details className="mt-3 rounded-lg border border-border">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm">Every fake trade so far ({paper.trades.length}), with the reason</summary>
          <ul className="space-y-1 border-t border-border px-3 py-2 text-xs">
            {paper.trades.map((t, k) => (
              <li key={`${t.month}-${t.side}-${t.symbol}-${k}`}>
                <span className="text-muted">{monthName(t.month)}:</span> {t.side === "buy" ? "bought" : "sold"} {dollars(t.dollars)} of <span className="font-mono">{t.symbol}</span>. <span className="text-muted">{t.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-2 text-xs text-muted">
        Fake dollars only: nothing is bought or sold anywhere, and {dollars(paper.costPaid)} of pretend cost has been taken off so far. {late?.some((r) => r.onTime === false) ? "Each month-end balance is fixed when the rule acts; the first was set late (see the forward record). " : "Each month-end balance is fixed before the next month's prices exist. "}Prices do not fold in dividends, on either side. One month, or a few, says nothing about whether the rule works; its history test did not pass.
      </p>
    </section>
  );
}

/** The shared harness's after-cost record of the site's learned picks score (research/models4-design.md section 6), read from the stored file. */
function HarnessRecord() {
  const r = picksEngineHarness;
  const v = verdictOf(r);
  const e = r.excess;
  if (!v || !e || e.mean == null) return null;
  return (
    <p className="mt-2 text-xs text-muted">
      For comparison, the site's learned picks score (a different ranking from this rule) was re-tested through the shared test harness after a {(r.cost * 100).toFixed(1)}% round-trip cost: its {r.months}-month record was {e.mean >= 0 ? "ahead of" : "behind"} the average stock by {Math.abs(e.mean * 100).toFixed(2)}% a month (t {e.t == null ? "–" : e.t.toFixed(2)}, 2 needed), so it {v === "passed" ? "passed" : v === "void" ? "decided nothing" : "did not pass"}. Neither is advice.
    </p>
  );
}

const HISTORY_WORDS: Record<ModelPortfolioResults["verdict"], { text: string; tone: "up" | "muted" }> = {
  PASS: { text: "Passed its registered test on history", tone: "up" },
  "NO EDGE": { text: "Did not beat owning every stock on its registered test", tone: "muted" },
  VOID: { text: "No valid history result", tone: "muted" },
};

const FORWARD_WORDS: Record<ModelBoard["forward"]["status"], string> = {
  "too few": "Forward record too short to count",
  collecting: "Forward record still collecting",
  PASS: "Passed the forward test",
  "NO EDGE": "No edge in the forward test",
  VOID: "Forward test void",
};

function closeness(rank: number | null, topTenth: number, topFifth: number): { text: string; tone: string } {
  if (rank == null) return { text: "Not ranked this month", tone: "text-down" };
  if (rank <= topTenth) return { text: `Inside the top tenth (leaves below rank ${topFifth})`, tone: "text-up" };
  if (rank <= topFifth) return { text: `In the top fifth, not the top tenth: closer to leaving (leaves below rank ${topFifth})`, tone: "text-muted" };
  return { text: "Below the top fifth", tone: "text-down" };
}

type Row = { symbol: string; name: string; sector: string; bought: string; monthsHeld: number | null; rank: number | null; close: number | null };

function HoldingsTable({ rows, live, topTenth, topFifth, asOf, paper }: { rows: Row[]; live?: LivePrices; topTenth: number; topFifth: number; asOf: string | null; paper?: PaperAccount | null }) {
  const fake = paper ? paperNow(paper, (s) => live?.[s]?.price).bySymbol : null;
  const fakeIn = paper ? new Map(paper.positions.map((p) => [p.symbol, p.dollars])) : null;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="py-1 pr-3 font-medium">Stock</th>
            <th className="py-1 pr-3 font-medium">Sector</th>
            <th className="py-1 pr-3 font-medium">Bought</th>
            <th className="py-1 pr-3 font-medium">Held for</th>
            <th className="py-1 pr-3 text-right font-medium">Rank now</th>
            <th className="py-1 pr-3 font-medium">How close to leaving</th>
            <th className="py-1 pr-3 text-right font-medium">Price</th>
            {fake && <th className="py-1 text-right font-medium">Fake money</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const now = live?.[r.symbol];
            const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
            const near = topFifth ? closeness(r.rank, topTenth, topFifth) : null;
            return (
              <tr key={r.symbol} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">
                  <span className="font-mono">{r.symbol}</span>
                  <span className="block max-w-[14rem] truncate text-xs text-muted" title={r.name}>{r.name}</span>
                  <details className="mt-1 max-w-[16rem] text-xs">
                    <summary className="cursor-pointer text-muted">Stored facts</summary>
                    <StockFactsFor symbol={r.symbol} className="mt-1" />
                  </details>
                </td>
                <td className="py-1.5 pr-3 text-xs">{r.sector}</td>
                <td className="py-1.5 pr-3 font-mono text-xs">{monthName(r.bought)}</td>
                <td className="py-1.5 pr-3 text-xs">{r.monthsHeld == null ? "n/a" : r.monthsHeld === 0 ? "New this month" : monthsText(r.monthsHeld)}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{r.rank ?? "n/a"}</td>
                <td className={`py-1.5 pr-3 text-xs ${near?.tone ?? "text-muted"}`}>{near?.text ?? "n/a"}</td>
                <td className="py-1.5 pr-3 text-right font-mono">
                  {fresh ? (
                    <span title={`${fresh.live === false ? "Last price" : "Live"}${fresh.asOf != null ? `, ${time(fresh.asOf)}` : ""}.${r.close != null ? ` Month-end close ${money(r.close)}.` : ""}`}>
                      {money(fresh.price)}
                      {r.close != null && <span className={`block text-xs ${fresh.price >= r.close ? "text-up" : "text-down"}`}>{signed(fresh.price / r.close - 1)}</span>}
                    </span>
                  ) : r.close != null ? (
                    <span title={`Close at the ${asOf ?? ""} month-end`}>{money(r.close)}</span>
                  ) : (
                    <span className="text-muted">n/a</span>
                  )}
                </td>
                {fake && (
                  <td className="py-1.5 text-right font-mono">
                    {fake[r.symbol] != null ? dollars(fake[r.symbol]) : "n/a"}
                    {fakeIn?.get(r.symbol) != null && <span className="block text-xs text-muted">{dollars(fakeIn.get(r.symbol) as number)} at month-end</span>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted">
        {live ? "Price is the latest quote where one is in (live in market hours, otherwise the last print; hover for its time); the small figure is its change since the month-end close. Otherwise it is the month-end close." : "Price is the month-end close."} Rank is out of every stock the rule could rank at that month-end.
      </p>
    </div>
  );
}

function BlockLine({ label, b }: { label: string; b: Block }) {
  return (
    <tr className="border-t border-border">
      <td className="py-1.5 pr-3 font-sans text-xs">
        {label}
        <span className="block text-muted">
          {b.from} to {b.to}, {b.months} months
        </span>
      </td>
      <td className="py-1.5 pr-3 text-right">{pc(b.portfolio.yearly)} / {pc(b.yardstick.yearly)}</td>
      <td className="py-1.5 pr-3 text-right">{pc(b.portfolio.swing)} / {pc(b.yardstick.swing)}</td>
      <td className="py-1.5 pr-3 text-down text-right">{pc(b.portfolio.worstFall, 0)} / {pc(b.yardstick.worstFall, 0)}</td>
      <td className="py-1.5 pr-3 text-right">{pc(b.ahead, 0)}</td>
      <td className="py-1.5 text-right">{b.gap.t.toFixed(1)}</td>
    </tr>
  );
}

function Changes({ sells, buys, skipped, asOf, first, turnover, cost }: { sells: LiveSell[]; buys: LiveBuy[]; skipped: LiveBuy[]; asOf: string; first: boolean; turnover: number | null; cost: number | null }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">Changes at the {monthName(asOf)} month-end</h3>
      {first ? (
        <p className="mt-1 text-sm text-muted">This was the first month-end: all 20 slots were filled from the ranking, best first, at most {MODEL_RULE.maxPerSector} a sector.</p>
      ) : !sells.length && !buys.length ? (
        <p className="mt-1 text-sm text-muted">Nothing changed: every holding was still in the top fifth, so nothing was sold or bought and nothing was traded.</p>
      ) : null}
      {sells.length > 0 && (
        <div className="mt-2">
          <p className="text-xs uppercase tracking-wider text-muted">Sold</p>
          <ul className="mt-1 space-y-1 text-sm">
            {sells.map((s) => (
              <li key={s.symbol}>
                <span className="font-mono">{s.symbol}</span> {s.name}, held {monthsText(s.monthsHeld)} since {monthName(s.bought)}. <span className="text-muted">{s.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {buys.length > 0 && !first && (
        <div className="mt-2">
          <p className="text-xs uppercase tracking-wider text-muted">Bought</p>
          <ul className="mt-1 space-y-1 text-sm">
            {buys.map((b) => (
              <li key={b.symbol}>
                <span className="font-mono">{b.symbol}</span> {b.name} ({b.sector}). <span className="text-muted">{b.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {skipped.length > 0 && (
        <div className="mt-2">
          <p className="text-xs uppercase tracking-wider text-muted">Passed over for the sector cap</p>
          <Boxed label="Passed over for the sector cap" max={40}>
          <ul className="mt-1 space-y-1 text-sm">
            {skipped.map((b) => (
              <li key={b.symbol}>
                <span className="font-mono">{b.symbol}</span> {b.name}, rank {b.rank}. <span className="text-muted">{b.reason}</span>
              </li>
            ))}
          </ul>
          </Boxed>
        </div>
      )}
      {(sells.length > 0 || buys.length > 0) && <p className="mt-2 text-xs text-muted">When a slot changes hands every holding is brought back to an equal amount, and 0.10% of each amount traded is counted as cost.</p>}
      {turnover != null && cost != null && (
        <p className="mt-2 text-xs text-muted">
          Traded at this month-end: {pc(turnover, 1)} of the portfolio changed hands, counting sales and purchases together{first ? " (the first fill buys everything, so it counts the whole portfolio)" : ""}. Cost counted for it: {pc(cost, 3)} of the portfolio, taken off the following month's return.
        </p>
      )}
    </section>
  );
}

/**
 * The model stock portfolio: the 20 stocks one fixed, registered rule holds now, how long each has been held,
 * when it is next reviewed and what would make it leave, with the rule's record against owning every stock.
 * A description of what a rule holds, not advice. Pass `live` to use the caller's live price map.
 */
function TwoRuns({ history }: { history: ModelLoad["history"] }) {
  const { first, second } = history.comparedWithFirst;
  const check = history.monthlyCheck;
  const p = (v: number | null, d = 1) => (v == null ? "n/a" : pc(v, d));
  const n = (v: number | null) => (v == null ? "n/a" : v.toFixed(2));
  const rows: Array<[string, string, string]> = [
    ["Result", first.verdict, second.verdict],
    ["Period", `${first.from} to ${first.to}`, `${second.from} to ${second.to}`],
    ["Stocks in the file", first.stocks.toLocaleString("en-US"), second.stocks.toLocaleString("en-US")],
    ["Stocks ranked in an average month", Math.round(first.avgRanked).toLocaleString("en-US"), Math.round(second.avgRanked).toLocaleString("en-US")],
    ["Portfolio a year / every stock a year (average month × 12)", `${p(first.portfolioYearly)} / ${p(first.yardstickYearly)}`, `${p(second.portfolioYearly)} / ${p(second.yardstickYearly)}`],
    ["Worst fall, portfolio / every stock", `${p(first.portfolioWorstFall, 0)} / ${p(first.yardstickWorstFall, 0)}`, `${p(second.portfolioWorstFall, 0)} / ${p(second.yardstickWorstFall, 0)}`],
    ["Gap a month", p(first.gapPerMonth, 2), p(second.gapPerMonth, 2)],
    ["Standard errors, earlier / later half (2 needed in both)", `${n(first.firstHalfT)} / ${n(first.secondHalfT)}`, `${n(second.firstHalfT)} / ${n(second.secondHalfT)}`],
    ["Random portfolios beaten", p(first.placeboBeaten, 1), p(second.placeboBeaten, 1)],
  ];
  return (
    <Fold summary="The two history runs side by side" className="mt-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium"></th>
              <th className="py-1 pr-3 font-medium text-right">First run</th>
              <th className="py-1 font-medium text-right">Second run (of record)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b]) => (
              <tr key={label} className="border-t border-border">
                <td className="py-1 pr-3 text-muted">{label}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{a}</td>
                <td className="py-1 tabular-nums text-right">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        The first run's price file held prices only every third month for {check.firstRunFile.fewerThan12OfLast13.toLocaleString("en-US")} of its {check.firstRunFile.stocks.toLocaleString("en-US")} stocks, so those could not be ranked and were missing from the yardstick too. The second run read complete monthly prices for {check.used.toLocaleString("en-US")} stocks and left {check.leftOutMissingMonths} out. Sources: first, {first.source}; second, {second.source}.
      </p>
    </Fold>
  );
}

/** Every scored forward month as stored: the two returns, what the cost took off, and how much changed hands. */
function ForwardMonths({ months, forward }: { months: ModelBoard["forwardMonths"]; forward: ModelBoard["forward"] }) {
  const g = forward.gap;
  const p = (v: number | null, d = 2) => (v == null || !Number.isFinite(v) ? "–" : pc(v, d));
  return (
    <Fold summary="The forward record month by month" hint={`${months.length} scored${months.some((m) => m.counted === false) ? ` (${months.filter((m) => m.counted === false).length} not counted)` : ""}, ${forward.pending} waiting for prices`} className="mt-3" inset>
      {months.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left font-mono text-xs">
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-3 font-sans font-medium">Month to</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">The rule</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Every stock</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Ahead or behind</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Before cost</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Cost</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Changed hands</th>
                <th className="py-1 pr-3 text-right font-sans font-medium">Holdings with no price</th>
                <th className="py-1 text-right font-sans font-medium">Stocks in "every stock"</th>
              </tr>
            </thead>
            <tbody>
              {[...months].reverse().map((m) => (
                <tr key={m.to} className="border-t border-border">
                  <td className="py-1 pr-3 font-sans">{/^\d{4}-\d{2}$/.test(m.to) ? monthName(m.to) : m.to}{m.counted === false ? " (written late, not counted)" : ""}</td>
                  <td className="py-1 pr-3 text-right">{p(m.port)}</td>
                  <td className="py-1 pr-3 text-right">{p(m.yard)}</td>
                  <td className={`py-1 pr-3 text-right ${m.port >= m.yard ? "text-up" : "text-down"}`}>{p(m.port - m.yard)}</td>
                  <td className="py-1 pr-3 text-right">{p(m.gross)}</td>
                  <td className="py-1 pr-3 text-right">{p(m.cost, 3)}</td>
                  <td className="py-1 pr-3 text-right">{p(m.turnover, 1)}</td>
                  <td className="py-1 pr-3 text-right">{m.missing ?? "–"}</td>
                  <td className="py-1 text-right">{m.yardN != null ? m.yardN.toLocaleString("en-US") : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted">No month has been scored yet.</p>
      )}
      <p className="mt-2 text-xs text-muted">
        {g ? `Average gap ${p(g.mean)} a month over ${g.months} months, with a margin of error of ${p(g.se)}; the gap is ${g.t.toFixed(1)} times that margin. ` : ""}
        "Changed hands" is the share of the portfolio traded at the month-end that set these holdings. A holding with no price is counted as unchanged for the month. A few months say nothing about whether the rule works; its history test did not pass.
      </p>
    </Fold>
  );
}

/** The first history run, kept on file after the second run replaced it as the result of record. */
function FirstRun({ first }: { first: ModelLoad["firstHistory"] }) {
  const run = first.run;
  const h = first.holding;
  return (
    <Fold summary="The first history run in full" hint="kept on file; the second run is the result of record" className="mt-3" inset>
      <p className="text-sm">{yearlyBasisHeadline(first.headline)}</p>
      <p className="mt-1 text-xs text-muted">
        Result: {first.verdict}{wordIs(first.verdict, "passNoEdgeVoid", "PASS") ? "" : `, because ${first.why}`}. {first.stocks.toLocaleString("en-US")} stocks, {first.from} to {first.to}, halves split at {first.split}; {first.source}. Run {first.generatedAt.slice(0, 10)}.
      </p>
      {run && (
        <div className="mt-2 overflow-x-auto">
          <table className="first-frozen w-full min-w-[36rem] text-left font-mono text-xs">
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-3 font-sans font-medium">Period</th>
                <th className="py-1 pr-3 font-sans font-medium text-right">A year (month × 12): rule / every stock</th>
                <th className="py-1 pr-3 font-sans font-medium text-right">Swing</th>
                <th className="py-1 pr-3 font-sans font-medium text-right">Worst fall</th>
                <th className="py-1 pr-3 font-sans font-medium text-right">Months ahead</th>
                <th className="py-1 font-sans font-medium text-right">Std errors</th>
              </tr>
            </thead>
            <tbody>
              <BlockLine label="Whole history" b={run.whole} />
              <BlockLine label="Earlier half" b={run.first} />
              <BlockLine label="Later half" b={run.second} />
              <BlockLine label="Latest 5 years" b={run.recent} />
            </tbody>
          </table>
        </div>
      )}
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
        {run && <li>About {run.tradesPerYear.toFixed(0)} trades a year; {pc(run.turnoverPerYear, 0)} of the portfolio changed hands a year; cost {pc(run.costPerYear, 2)} of the portfolio a year.</li>}
        {first.doubleCost && <li>At double the cost: {pc(first.doubleCost.whole.portfolio.yearly)} a year, {first.doubleCost.clearsBar ? "still clearing the bar" : "not clearing the bar"}.</li>}
        {h && <li>Holdings: {h.completed.toLocaleString("en-US")} completed and {h.open} still open at the end; median stay {monthsText(h.median)}, average {monthsText(h.mean == null ? null : Math.round(h.mean * 10) / 10)}, a quarter under {monthsText(h.q25)}, a quarter over {monthsText(h.q75)}, longest {monthsText(h.longest)}; {pc(h.under3, 0)} left in under {MODEL_RULE.shortHold} months.</li>}
        {first.placebo && <li>Against chance: bigger gap than {pc(first.placebo.beaten, 0)} of {first.placebo.draws} random-ranking runs (their middle gap {pc(first.placebo.medianGap, 2)} a month, 95% of them under {pc(first.placebo.p95, 2)}); {first.placebo.cleared} cleared the bar.</li>}
        {first.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
        <li>{first.survivorNote}</li>
      </ul>
      {first.lastHoldings.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Where this run ended, the rule held: {first.lastHoldings.map((x) => `${x.symbol} (${x.sector}, since ${x.bought})`).join(", ")}.
        </p>
      )}
    </Fold>
  );
}

export function ModelPortfolio({ live }: { live?: LivePrices }) {
  const fetchBoard = useServerFn(loadModelBoard);
  const [load, setLoad] = useState<ModelLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);

  const history = load?.history ?? null;
  const board = load?.board ?? null;
  const liveBoard = board && board.asOf ? board : null;
  const rows: Row[] = useMemo(() => {
    if (liveBoard) return liveBoard.holdings.map((h) => ({ symbol: h.symbol, name: h.name, sector: h.sector, bought: h.bought, monthsHeld: h.monthsHeld, rank: h.rank, close: h.close }));
    return (history?.lastHoldings ?? []).map((h) => ({ symbol: h.symbol, name: h.symbol, sector: h.sector, bought: h.bought, monthsHeld: null, rank: null, close: null }));
  }, [liveBoard, history]);
  const symbols = useMemo(() => rows.map((r) => r.symbol), [rows]);
  const hub = useLivePrices(live ? [] : symbols, []);
  const liveMap = useMemo<LivePrices | undefined>(() => {
    if (live) return live;
    if (!hub.prices.size) return undefined;
    return Object.fromEntries([...hub.prices].map(([symbol, v]) => [symbol, { price: v.price, asOf: v.asOf, live: v.status === "live" }]));
  }, [live, hub.prices]);

  const h = history?.holding ?? null;
  const run = history?.run ?? null;
  const words = history ? HISTORY_WORDS[history.verdict] : null;
  const forward = liveBoard?.forward ?? null;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">The model stock portfolio: what the rule holds now</h2>
        <p className="mt-1 text-sm text-muted">The {MODEL_RULE.slots} stocks one fixed rule holds now, reviewed each month-end.</p>
        {/* tabs44: the answer line's place on a phone while the portfolio is read: it landed about 253 px tall above the
            comparison line and the fold, which were pushed down (portfolio/all and portfolio/stock 0.079 on a phone, live
            check 51689189383). */}
        {load === undefined && <div className="max-sm:mt-3 max-sm:min-h-[15rem]" aria-hidden="true" data-answer-held="" />}
        {history && (() => {
          // Since the month-end the rule last set its holdings: the biggest movers at the latest prices (a description).
          const m = liveBoard ? moversSince(rows, (sym) => liveMap?.[sym]?.price ?? null, 3) : null;
          const list = (xs: Array<{ symbol: string; move: number }>) => xs.map((x) => `${x.symbol} ${signed(x.move)}`).join(", ");
          const moved = m && m.priced ? ` Since the ${monthName(liveBoard!.asOf!)} month-end: ${m.best.length ? `best ${list(m.best)}` : "none up"}; ${m.worst.length ? `worst ${list(m.worst)}` : "none down"} (${m.priced} of ${rows.length} priced).` : "";
          const latest = m && m.priced ? Math.max(...rows.map((r) => liveMap?.[r.symbol]?.asOf ?? 0)) : 0;
          return (
            <AnswerLine
              className="mt-3"
              trust={wordIs(history.verdict, "passNoEdgeVoid", "PASS") ? "passed" : wordIs(history.verdict, "passNoEdgeVoid", "VOID") ? "untested" : "no edge"}
              sentence={`${words?.text ?? "–"}, so this is only what the rule holds, not a pick.${forward ? ` ${FORWARD_WORDS[forward.status]}.` : ""}${moved}`}
              source={m && m.priced ? "the site's price feed (live in market hours, else the last print)" : "the rule's stored month-end holdings"}
              asOf={latest > 0 ? time(latest) : liveBoard?.updatedAt ? liveBoard.updatedAt.slice(0, 10) : null}
            />
          );
        })()}
        <HarnessRecord />
        <Fold summary="How this works" hint="the rule, how long holdings stay, limits" className="mt-3" inset>
        <p className="text-sm text-muted">
          One fixed rule, written down before it was run. At each month-end it ranks every stock in the site's list (US stocks worth $1 billion or more) by its gain over the twelve months ending a month earlier, and holds {MODEL_RULE.slots} of them in equal amounts, at most {MODEL_RULE.maxPerSector} from one sector.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
          <li>
            Each holding is reviewed on the next month-end{liveBoard?.nextReview ? `, ${dayName(liveBoard.nextReview)}` : ""}. It stays while it is in the top fifth of the ranking{liveBoard?.topFifth ? ` (rank ${liveBoard.topFifth} or better of ${liveBoard.ranked.toLocaleString("en-US")})` : ""}. When it drops out it is sold, and the slot goes to the highest-ranked stock not already held.
          </li>
          {h && h.median != null && (
            <li>
              On history, holdings like these stayed about {monthsText(h.median)} (the median of {h.completed.toLocaleString("en-US")} completed holdings). A quarter left within {monthsText(h.q25)} and a quarter lasted beyond {monthsText(h.q75)}. The longest stayed {monthsText(h.longest)}; {pc(h.under3, 0)} left in under {MODEL_RULE.shortHold} months.
            </li>
          )}
          <li>This is one fixed rule, the same for every reader. It does not know anyone's circumstances, it is not advice about anyone's money, and the site places no trades.</li>
        </ul>
        </Fold>

        {/* tabs23: the holdings table is far taller than a screen; the loading line holds one (portfolio/all 0.40). */}
        {load === undefined && <p className="mt-3 min-h-[100dvh] text-sm text-muted" data-portfolio-loading="">Loading…</p>}
        {load === null && <p className="mt-3 text-sm text-muted">The portfolio did not load.</p>}
        {liveBoard ? (
          <>
            <p className="mt-3 text-xs text-muted">
              Holdings as of the {monthName(liveBoard.asOf!)} month-end{liveBoard.updatedAt ? `, set ${liveBoard.updatedAt.slice(0, 10)}` : ""}.
              {liveBoard.refusal ? ` The price feed refused a request (${liveBoard.refusal.status}), so reads are paused for a day.` : ""}
            </p>
            <Boxed label="The rule's holdings" max={56}>
            <HoldingsTable rows={rows} live={liveMap} topTenth={liveBoard.topTenth} topFifth={liveBoard.topFifth} asOf={liveBoard.asOf} paper={liveBoard.paper} />
            </Boxed>
          </>
        ) : load && history && rows.length ? (
          <>
            <p className="mt-3 text-xs text-muted">
              {board ? "The live portfolio has not been set yet." : `No live portfolio on this host: ${load.unavailable}.`} Shown instead: the {rows.length} stocks the rule held where its history run ended ({history.to ? `the month to ${monthName(history.to)}` : "the last month"}), with the month each was bought.
            </p>
            <Boxed label="The rule's holdings" max={56}>
            <HoldingsTable rows={rows} live={liveMap} topTenth={0} topFifth={0} asOf={null} />
            </Boxed>
          </>
        ) : null}
      </section>

      {liveBoard?.paper ? (
        <PaperBox paper={liveBoard.paper} live={liveMap} late={liveBoard.late} />
      ) : (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">The fake-money account</h3>
          <p className="mt-1 text-sm text-muted">
            A pretend {dollars(PAPER_START)} goes into the rule's holdings in equal amounts the first time the live portfolio is set, then follows every sale and purchase, beside the same money spread across every stock. It has not started yet. No real money is involved.
          </p>
        </section>
      )}

      {liveBoard && liveBoard.asOf && <Changes sells={liveBoard.sells} buys={liveBoard.buys} skipped={liveBoard.skipped} asOf={liveBoard.asOf} first={liveBoard.first} turnover={liveBoard.turnover} cost={liveBoard.cost} />}

      <Fold summary="The record and how it was tested" hint="history, forward record, price-file check" className="rounded-xl border border-border bg-surface">
        <div className="space-y-4">
      {history && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">The record, good and bad</h3>
          {history.void && !run ? (
            <p className="mt-1 text-sm text-muted">No history result: {history.void}.</p>
          ) : (
            run && (
              <>
                <p className={`mt-1 text-sm ${history.comparedWithFirst.agree ? "text-muted" : "font-semibold"}`}>{history.comparedWithFirst.firstLine}</p>
                <p className="mt-1 text-sm">{yearlyBasisHeadline(history.headline)}</p>
                <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
                  <li>
                    Return: {pc(run.whole.portfolio.yearly)} a year after costs ({YEARLY_BASIS}), against {pc(run.whole.yardstick.yearly)} for owning every stock in the list equally. It was ahead in {pc(run.whole.ahead, 0)} of months.
                  </li>
                  <li>
                    Worst fall: {pc(Math.abs(run.whole.portfolio.worstFall), 0)} from a peak, against {pc(Math.abs(run.whole.yardstick.worstFall), 0)} for every stock. It swung {pc(run.whole.portfolio.swing, 0)} a year against {pc(run.whole.yardstick.swing, 0)}.
                  </li>
                  <li>
                    The registered test: ahead of owning every stock by at least 2 standard errors in both halves of history, after costs. Result: {history.verdict}{wordIs(history.verdict, "passNoEdgeVoid", "PASS") ? "" : `, because ${history.why}`}.
                    {!wordIs(history.verdict, "passNoEdgeVoid", "PASS") && " So this list is only what the rule holds; it has not beaten the yardstick and is not a recommendation."}
                  </li>
                  <li>
                    Latest 5 years: {pc(run.recent.portfolio.yearly)} a year against {pc(run.recent.yardstick.yearly)}, worst fall {pc(Math.abs(run.recent.portfolio.worstFall), 0)} against {pc(Math.abs(run.recent.yardstick.worstFall), 0)}.
                  </li>
                  <li>
                    Cost: 0.10% of every amount bought or sold, about {run.tradesPerYear.toFixed(0)} trades a year, {pc(run.costPerYear, 2)} of the portfolio a year. At double that cost it returned {history.doubleCost ? pc(history.doubleCost.whole.portfolio.yearly) : "n/a"} a year{history.doubleCost ? (history.doubleCost.clearsBar ? " and still cleared the bar" : " and did not clear the bar") : ""}. Taxes are not counted.
                  </li>
                  {history.placebo && (
                    <li>
                      Against chance: the same rule run on a random ranking {history.placebo.draws} times. The real rule's gap was bigger than {pc(history.placebo.beaten, 0)} of them; {history.placebo.cleared} of {history.placebo.draws} random runs cleared the bar.
                    </li>
                  )}
                  <li>{history.survivorNote}</li>
                </ul>
                <div className="mt-3 overflow-x-auto">
                  <table className="first-frozen w-full min-w-[36rem] text-left font-mono text-xs">
                    <thead className="uppercase tracking-wider text-muted">
                      <tr>
                        <th className="py-1 pr-3 font-sans font-medium">Period</th>
                        <th className="py-1 pr-3 font-sans font-medium text-right">A year (month × 12): rule / every stock</th>
                        <th className="py-1 pr-3 font-sans font-medium text-right">Swing</th>
                        <th className="py-1 pr-3 font-sans font-medium text-right">Worst fall</th>
                        <th className="py-1 pr-3 font-sans font-medium text-right">Months ahead</th>
                        <th className="py-1 font-sans font-medium text-right">Std errors</th>
                      </tr>
                    </thead>
                    <tbody>
                      <BlockLine label="Whole history" b={run.whole} />
                      <BlockLine label="Earlier half" b={run.first} />
                      <BlockLine label="Later half" b={run.second} />
                      <BlockLine label="Latest 5 years" b={run.recent} />
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}
          {run && <TwoRuns history={history} />}
          <p className="mt-3 text-sm">
            <span className="text-muted">Forward record: </span>
            {forward ? (
              forward.graded ? (
                <>
                  {forward.graded} month{forward.graded === 1 ? "" : "s"} scored; the rule was ahead in {forward.ahead}. Average month {pc(forward.portfolio, 2)} against {pc(forward.yardstick, 2)} for every stock. {forward.note}.
                </>
              ) : (
                <>Holdings are written down at each month-end before the next month's prices exist; none has been scored yet. {forward.note}.</>
              )
            ) : (
              "not available on this host."
            )}
            {liveBoard && lateMonthsLine(liveBoard.late ?? []) ? ` ${lateMonthsLine(liveBoard.late ?? [])}` : ""}
          </p>
          {forward && liveBoard && <ForwardMonths months={liveBoard.forwardMonths} forward={forward} />}
          {load?.firstHistory && <FirstRun first={load.firstHistory} />}
        </section>
      )}
      {history && (
        <p className="text-xs text-muted">
          Test registered {history.registerId.slice(0, 10)} before the rule was run. History: {history.stocks.toLocaleString("en-US")} stocks, all with complete monthly prices ({history.monthlyCheck.leftOutMissingMonths} more were left out for missing months); {history.from} to {history.to}, halves split at {history.split}; {history.source}. Run {history.generatedAt.slice(0, 10)}. Live rankings use the same monthly feed as the site's other stock lists, which does not fold in dividends.
        </p>
      )}
      {history && (
        <Fold summary="How the history price file was checked" hint={`${history.monthlyCheck.used.toLocaleString("en-US")} of ${history.monthlyCheck.listed.toLocaleString("en-US")} listed stocks used`} inset>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
            <li>
              This is the second run of the registered test, made under its amendment "{history.amendment}" on a complete monthly price file. Seed {history.seed}; cost {pc(history.cost, 2)} of each amount traded.
            </li>
            <li>
              Of {history.monthlyCheck.listed.toLocaleString("en-US")} stocks in the list: {history.monthlyCheck.notFound.toLocaleString("en-US")} were not found at the price source, {history.monthlyCheck.unreadable.toLocaleString("en-US")} came back unreadable, and {history.monthlyCheck.fewerThan24Months.toLocaleString("en-US")} had fewer than 24 months of prices, too few to rank. That left {history.monthlyCheck.inFile.toLocaleString("en-US")} in the file.
            </li>
            <li>
              How often the source gave a price: {Object.entries(history.monthlyCheck.granularity).map(([k, v]) => `${v.toLocaleString("en-US")} stocks ${k === "1mo" ? "monthly" : k === "3mo" ? "every third month" : `at "${k}"`}`).join(", ") || "–"}.
            </li>
            <li>
              In the last thirteen months ({history.monthlyCheck.lastThirteen[0] ?? "–"} to {history.monthlyCheck.lastThirteen[1] ?? "–"}), {history.monthlyCheck.fewerThan12OfLast13.toLocaleString("en-US")} stocks had fewer than 12 monthly prices. In the first run's file ({history.monthlyCheck.firstRunFile.lastThirteen[0] ?? "–"} to {history.monthlyCheck.firstRunFile.lastThirteen[1] ?? "–"}) that was {history.monthlyCheck.firstRunFile.fewerThan12OfLast13.toLocaleString("en-US")} of {history.monthlyCheck.firstRunFile.stocks.toLocaleString("en-US")}.
            </li>
            <li>
              Left out for a missing month: {history.monthlyCheck.leftOutMissingMonths.toLocaleString("en-US")}{history.monthlyCheck.leftOutSymbols.length ? ` (${history.monthlyCheck.leftOutSymbols.join(", ")})` : ""}. Used in the run: {history.monthlyCheck.used.toLocaleString("en-US")}.
            </li>
            {history.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
            {history.holding && (
              <li>
                Holdings on history: {history.holding.completed.toLocaleString("en-US")} completed and {history.holding.open} still open at the end; the average stay was {monthsText(history.holding.mean == null ? null : Math.round(history.holding.mean * 10) / 10)}.
              </li>
            )}
            {history.run && <li>On history about {pc(history.run.turnoverPerYear, 0)} of the portfolio changed hands a year.</li>}
            {history.placebo && (
              <li>
                Random-ranking runs: their middle gap was {pc(history.placebo.medianGap, 2)} a month and 95% of them stayed under {pc(history.placebo.p95, 2)}; {pc(history.placebo.clearedShare, 0)} cleared the bar{history.placebo.broken ? ", too many for the test to be trusted" : ""}.
              </li>
            )}
          </ul>
        </Fold>
      )}
        </div>
      </Fold>
    </div>
  );
}
