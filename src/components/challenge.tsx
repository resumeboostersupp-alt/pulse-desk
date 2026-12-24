import { useEffect, useState } from "react";
import { chartSummary } from "@/lib/chart-kit";
import { ChartFigure, KitLine } from "@/components/ui/chart-kit";
import { View, ViewBar } from "@/components/ui/page-views";
import { useServerFn } from "@tanstack/react-start";
import { CHALLENGE_COST, CHALLENGE_GOAL, CHALLENGE_RULE, CHALLENGE_START, yearsTo } from "@/lib/challenge";
import { fundTrendResults } from "@/lib/fund-trend-results";
import { frenchResults } from "@/lib/french-results";
import { loadChallenge, type ChallengeResult } from "@/lib/challenge.functions";
import { challengeResults } from "@/lib/challenge-results";
import { outsideCheck } from "@/lib/outside-check";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { AnswerLine } from "@/components/ui/answer-line";
import { ChallengeAgainstRule } from "@/components/proof-tabs";
import { StockFactsFor } from "@/components/stock-facts";
import { drawdowns, monthlyReturns, signedPct } from "@/lib/desk-figures";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";

const money = (x: number, digits = 2) => `$${x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
/** "takes about N years", or "never gets" when the rate never reaches the goal. */
const yearsLabel = (years: number | null) => (years == null ? "never gets" : `takes about ${Math.round(years)} years`);
const signed = (x: number, d = 1) => fmtSignedPct(x, d);

/**
 * The account's value at each stored close against the yardstick, on one dollar scale (charts-a: the shared kit gives
 * dollar ticks, the value and the yardstick under a pointer, tap or arrow keys, and the plain summary line).
 */
function ValueChart({ history }: { history: Array<{ day: string; value: number; bench?: number }> }) {
  const pts = history.filter((p) => Number.isFinite(p.value));
  const tOf = (day: string) => Date.parse(`${day}T12:00:00Z`);
  const value = pts.map((p) => ({ t: tOf(p.day), v: p.value }));
  const bench = pts.filter((p) => p.bench != null && Number.isFinite(p.bench)).map((p) => ({ t: tOf(p.day), v: p.bench as number }));
  if (pts.length < 2) return null;
  const hasBench = bench.length >= 2;
  const dayText = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <ChartFigure className="px-4 py-3" summary={chartSummary(value, { unit: "price", digits: 2 })} height={176}>
      <KitLine
        points={value}
        label="The account"
        height={176}
        tone="primary"
        refs={[{ v: CHALLENGE_START, label: `${money(CHALLENGE_START, 0)} it started with` }]}
        others={hasBench ? [{ points: bench, label: "The yardstick", tone: "muted" }] : []}
        formatValue={(v) => money(v, 0)}
        formatTime={dayText}
      />
      <p className="mt-1 text-xs text-muted">
        <span className="text-primary">━</span> the account{hasBench ? <> · <span>━</span> the yardstick (the same {money(CHALLENGE_START, 0)} held with no picking)</> : null} · dashed: the {money(CHALLENGE_START, 0)} it started with. Points sit on a calendar axis, so a weekend shows as a gap in time.
      </p>
    </ChartFigure>
  );
}

export function ChallengePage({ onOpen }: { onOpen: (pick: { symbol: string; name: string }) => void }) {
  const fetchChallenge = useServerFn(loadChallenge);
  const [result, setResult] = useState<ChallengeResult | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    fetchChallenge().then(setResult).catch(() => setResult({ account: null, holdings: [], value: null, pricedAt: null, updatedAt: null, unavailable: "The account did not load." }));
  }, [fetchChallenge]);

  const account = result?.account ?? null;
  const history = account?.history ?? [];
  // The figures compare like with like: the account's value and the yardstick at the same marked close.
  // A repricing at newer closes that the collector has not marked yet is shown beside it, with its own date.
  const marked = history.at(-1) ?? null;
  const value = marked && Number.isFinite(marked.value) ? marked.value : null;
  const repriced = result?.value != null && Number.isFinite(result.value) && result.pricedAt && marked && result.pricedAt > marked.day ? { value: result.value, day: result.pricedAt } : null;
  const gain = value != null ? value / CHALLENGE_START - 1 : null;
  // How far along the road is, on the scale that matters for compounding: each step is a doubling.
  const doublings = Math.log2(CHALLENGE_GOAL / CHALLENGE_START);
  const done = value != null ? Math.max(0, Math.log2(value / CHALLENGE_START)) : 0;
  const net = challengeResults.rows.find((row) => row.id === "top5");
  const whole = challengeResults.rows.find((row) => row.id === "net");
  const every = challengeResults.rows.find((row) => row.id === "all");
  const outside = outsideCheck();
  const complete = outside.equal;
  const trades = account?.trades ?? [];
  // The highest value the account has been MARKED at (as the drawdown card reads it), never the $1,000 it opened with:
  // the first mark is already net of the opening trades' costs, so $1,000 would be a high it never had.
  const peak = history.reduce((max, point) => Math.max(max, point.value), value ?? -Infinity);
  const dd = drawdowns(history);
  const months = monthlyReturns(history);
  // Each holding's share of the account at the newest prices (cash counted), shown beside its worth.
  const holdingsTotal = (result?.holdings ?? []).reduce((sum, h) => sum + (Number.isFinite(h.value) ? h.value : 0), 0) + (account?.cash ?? 0);
  return (
    <div className="space-y-4">
      <ViewBar />
      <section className="rounded-xl border border-primary/40 bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">The challenge · pretend money</p>
        <h1 className="mt-1 text-2xl font-semibold">{money(CHALLENGE_START, 0)} to {money(CHALLENGE_GOAL, 0)}, using only what this site has scored</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">A pretend account run by a fixed rule, with no one choosing trades. Nothing is bought or sold anywhere.</p>
        <Fold summary="How this works" hint="the rule, costs and the yardstick" className="mt-3" inset>
        <p className="text-sm text-muted">
          A pretend account, run by the collector with no one choosing trades. Every trade is charged {(CHALLENGE_COST * 100).toFixed(1)}%. Nothing is bought or sold anywhere; it is a scoreboard.{" "}
          {CHALLENGE_RULE === "funds"
            ? `It follows the one rule on this site that passed its test on data with nothing missing: nine broad funds in equal amounts, each held only while above its ten-month average, the rest in cash, re-set once a month. ${(account?.rule ?? "winners") === "funds" ? "" : "It opened on the strongest-tenth stock list, which has since failed on complete data, and changes over at the first month-end after that finding."}`
            : "It holds the strongest half of this month's strongest-tenth stock list in equal shares and re-sets when a new month's ranking arrives. That rule held only in this site's survivor-only history."}
        </p>
        </Fold>
        {!result && <div aria-hidden="true" className="mt-4 min-h-[16rem] rounded-xl border border-border bg-bg sm:min-h-[11.25rem]" data-challenge-hold="" />}
        {account && value != null && gain != null && (() => {
          const bench = history.at(-1)?.bench ?? null;
          const gap = bench != null && bench > 0 ? value / bench - 1 : null;
          return (
            <AnswerLine
              className="mt-4"
              trust="untested"
              sentence={`Worth ${money(value)} at the ${marked?.day ?? account.opened} close, ${signed(gain, 2)} since it opened on ${account.opened}${gap != null ? `, ${(Math.abs(gap) * 100).toFixed(2)}% ${gap >= 0 ? "ahead of" : "behind"} the yardstick` : ""}. ${history.length} session${history.length === 1 ? "" : "s"} marked: far too few for its own record to mean anything.`}
              extra={(account.rule ?? "winners") === "funds" ? "It follows the fund uptrend rule, whose tested promise is smaller falls than always holding, not a higher return." : undefined}
              source="the collector's pretend account (closes stored by the site)"
              asOf={marked ? `the ${marked.day} close` : null}
            />
          );
        })()}
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-muted">Worth now</p>
            <p className="mt-1 font-mono text-2xl text-primary">{value != null ? money(value) : "—"}</p>
            <p className="text-xs text-muted">{account ? `at the ${marked?.day ?? account.opened} close` : result ? "not opened yet" : "loading…"}</p>
            {repriced && <p className="text-xs text-muted">{money(repriced.value)} at the {repriced.day} close, not yet marked</p>}
          </div>
          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-muted">Since it opened</p>
            <p className={`mt-1 font-mono text-2xl ${gain == null ? "text-muted" : gain >= 0 ? "text-up" : "text-down"}`}>{gain != null ? signed(gain, 2) : "—"}</p>
            <p className="text-xs text-muted">{account ? `opened ${account.opened}, ${history.length} session${history.length === 1 ? "" : "s"} marked` : "—"}</p>
          </div>
          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-muted">Doublings done</p>
            <p className="mt-1 font-mono text-2xl">{done.toFixed(2)} <span className="text-sm text-muted">of {doublings.toFixed(1)}</span></p>
            <p className="text-xs text-muted">A thousandfold gain is about ten doublings in a row.</p>
          </div>
          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider text-muted">Costs and falls</p>
            <p className="mt-1 font-mono text-2xl">{account ? money(account.costs) : "—"}</p>
            <p className="text-xs text-muted">{account && value != null ? `paid in trading costs. ${value < peak ? `${signed(value / peak - 1)} from its high.` : "At its high."}` : "—"}</p>
          </div>
        </div>
        {dd && history.length > 1 && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-bg px-4 py-3">
              <p className="text-[11px] uppercase tracking-wider text-muted">Below its high</p>
              <p className={`mt-1 font-mono text-xl ${dd.now < 0 ? "text-down" : ""}`}>{dd.now < 0 ? signedPct(dd.now, 2) : "At its high"}</p>
              <p className="text-xs text-muted">High {money(dd.peak)} on {dd.peakDay}. Worst fall so far {signedPct(dd.worst, 2)}.</p>
            </div>
            <div className="rounded-xl border border-border bg-bg px-4 py-3">
              <p className="text-[11px] uppercase tracking-wider text-muted">The yardstick below its high</p>
              <p className={`mt-1 font-mono text-xl ${(dd.benchNow ?? 0) < 0 ? "text-down" : ""}`}>{dd.benchNow == null ? "–" : dd.benchNow < 0 ? signedPct(dd.benchNow, 2) : "At its high"}</p>
              <p className="text-xs text-muted">Its worst fall so far {signedPct(dd.benchWorst, 2)}, over the same {history.length} marked sessions.</p>
            </div>
          </div>
        )}
        {(() => {
          const bench = history.at(-1)?.bench;
          // A missing or zero yardstick has no gap to show (dataaudit4 M5: was ±Infinity%).
          if (value == null || bench == null || !(bench > 0) || !Number.isFinite(value)) return null;
          const gap = value / bench - 1;
          // dataaudit7 B2: the word and colour follow the written gap, so a gap that rounds to 0.00% is "level with".
          const gapText = (Math.abs(gap) * 100).toFixed(2);
          return (
            <p className="mt-4 rounded-xl border border-border bg-bg px-4 py-3 text-sm">
              <span className="text-[11px] uppercase tracking-wider text-muted">The test</span>
              <span className="mt-1 block">
                The same {money(CHALLENGE_START, 0)} in {(account?.rule ?? "winners") === "funds" ? "the yardstick (every scanned stock held equally until the change of rule, all nine funds always held since)" : "every scanned stock held equally"} would be <span className="font-mono">{money(bench)}</span>. The account is{" "}
                {gapText === "0.00" ? "level with" : <><span className={`font-mono ${gap > 0 ? "text-up" : "text-down"}`}>{gapText}%</span> {gap > 0 ? "ahead of" : "behind"}</>} that{history.length < 20 ? `, after ${history.length} session${history.length === 1 ? "" : "s"}, which is far too few to mean anything` : ""}. {(account?.rule ?? "winners") === "funds" ? "The rule's tested promise is a shallower worst fall than always holding, not a higher return, so the fair reading over years is how far each line fell at its worst." : "Beating that line, after costs, over many months is what would show the platform can pick stocks. Matching it would not."}
              </span>
            </p>
          );
        })()}
        {account && (account.rule ?? "winners") === "funds" && <ChallengeAgainstRule held={(result?.holdings ?? []).map((h) => h.symbol)} />}
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-bg" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((done / doublings) * 100)} aria-label="Progress to a million, by doublings">
          <div className="h-full bg-primary" style={{ width: `${Math.min(100, (done / doublings) * 100)}%` }} />
        </div>
        {result?.unavailable && <p className="mt-3 text-sm text-down">The account could not be read: {result.unavailable}</p>}
        {result && !result.unavailable && !account && <p className="mt-3 text-sm text-muted">The account opens on the collector's next run after a ranking and a stored trading day both exist.</p>}
      </section>

      <View k="account" className="space-y-4">
      {account && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-medium">What it holds</h2>
              <p className="text-xs text-muted">{result?.holdings.length} {account.rule === "funds" ? "funds in equal amounts" : "stocks in equal shares"}, set at the end of {account.asOf}{account.cash > 0.005 ? `, with ${money(account.cash)} in cash` : ""}. Re-set {account.rebalances} time{account.rebalances === 1 ? "" : "s"}.{account.unpriced ? ` ${account.unpriced} had no price at the last close and ${account.unpriced === 1 ? "is" : "are"} carried at the last price seen.` : ""}</p>
            </div>
          </div>
          {/* tabs41: on a phone each holding is a card (name as a full-size button, worth, change since bought, share of the
              account, then shares, paid and last close); the eight-column table scrolled sideways there. */}
          <ul className="divide-y divide-border text-xs sm:hidden" data-phone-cards="challenge-holdings">
            {(result?.holdings ?? []).slice(0, all ? 500 : 15).map((h) => {
              const change = h.paid > 0 && Number.isFinite(h.price) ? signed(h.price / h.paid - 1) : "–";
              return (
                <li key={h.symbol} className="px-4 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button type="button" onClick={() => onOpen(h)} className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-sm">
                      <span className="font-mono font-semibold">{h.symbol}</span> <span className="truncate text-muted">{h.name}</span>
                    </button>
                    <span className="shrink-0 text-right font-mono">{money(h.value)} <span className={toneOfText(change)}>{change}</span></span>
                  </div>
                  <p className="font-mono text-muted">
                    {h.shares.toFixed(4)} shares, paid {money(h.paid)}, last {money(h.price)}<span className="font-sans"> · </span>{holdingsTotal > 0 && Number.isFinite(h.value) ? `${((h.value / holdingsTotal) * 100).toFixed(1)}%` : "–"}<span className="font-sans"> of the account</span>
                  </p>
                  <NowCell id={h.symbol} inline />
                  {account.rule !== "funds" && <StockFactsFor symbol={h.symbol} className="mt-1 font-sans" />}
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">{account.rule === "funds" ? "Fund" : "Stock"}</th>
                  <th className="px-2 py-2 font-medium text-right">Shares</th>
                  <th className="px-2 py-2 font-medium text-right">Paid</th>
                  <th className="px-2 py-2 font-medium text-right">Last close{result?.pricedAt ? ` (${result.pricedAt})` : ""}</th>
                  <th className="px-2 py-2 font-medium" title={`${NOW_HEADER_TITLE} Worth and Change use the last close.`}>Now</th>
                  <th className="px-2 py-2 font-medium text-right">Worth</th>
                  <th className="px-2 py-2 font-medium text-right">Share</th>
                  <th className="px-4 py-2 font-medium text-right">Change</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {(result?.holdings ?? []).slice(0, all ? 500 : 15).map((h) => (
                  <tr key={h.symbol} className="border-t border-border">
                    <td className="px-4 py-2">
                      <button type="button" onClick={() => onOpen(h)} className="text-left hover:text-primary">
                        {h.symbol} <span className="font-sans text-muted">{h.name}</span>
                      </button>
                      {account.rule !== "funds" && <StockFactsFor symbol={h.symbol} className="mt-1 max-w-md whitespace-normal font-sans" />}
                    </td>
                    <td className="px-2 py-2 text-right">{h.shares.toFixed(4)}</td>
                    <td className="px-2 py-2 text-right">{money(h.paid)}</td>
                    <td className="px-2 py-2 text-right">{money(h.price)}</td>
                    <td className="px-2 py-2 font-sans"><NowCell id={h.symbol} /></td>
                    <td className="px-2 py-2 text-right">{money(h.value)}</td>
                    <td className="px-2 py-2 text-right">{holdingsTotal > 0 && Number.isFinite(h.value) ? `${((h.value / holdingsTotal) * 100).toFixed(1)}%` : "–"}</td>
                    <td className={`px-4 py-2 ${toneOfText(h.paid > 0 && Number.isFinite(h.price) ? signed(h.price / h.paid - 1) : "–")} text-right`}>{h.paid > 0 && Number.isFinite(h.price) ? signed(h.price / h.paid - 1) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(result?.holdings.length ?? 0) > 15 && (
            <button type="button" onClick={() => setAll((open) => !open)} className="w-full px-4 py-2 text-left text-xs text-primary hover:bg-surface-2">
              {all ? "Show the largest 15" : `Show all ${result?.holdings.length}`}
            </button>
          )}
        </section>
      )}

      {account && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">What the account has done</h2>
            <p className="text-xs text-muted">Written by the collector as it acts. It checks after every stored trading day, and re-sets the holdings as soon as a month has ended and a new ranking exists.</p>
          </div>
          <ul className="divide-y divide-border text-sm">
            {[...(account.log?.length ? account.log : [{ day: account.opened, text: `Opened with ${money(CHALLENGE_START, 0)} on the ${account.asOf} ranking.` }])].reverse().slice(0, 24).map((entry) => (
              <li key={`${entry.day}-${entry.text}`} className="flex gap-3 px-4 py-2.5">
                <span className="shrink-0 font-mono text-xs text-muted">{entry.day}</span>
                <span>{entry.text}</span>
              </li>
            ))}
          </ul>
          {(account.log?.length ?? 0) > 24 && (
            <Fold summary="Earlier entries" hint={`${(account.log?.length ?? 0) - 24} more`} className="border-t border-border">
              <ul className="space-y-1.5">
                {[...(account.log ?? [])].reverse().slice(24).map((entry) => (
                  <li key={`${entry.day}-${entry.text}`} className="flex gap-3">
                    <span className="shrink-0 font-mono text-xs text-muted">{entry.day}</span>
                    <span>{entry.text}</span>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
          <Fold summary="Every pretend trade" hint={`${trades.length} on record, newest first${trades.length >= 400 ? " (only the latest 400 are kept)" : ""}`} className="border-t border-border">
            {trades.length ? (
              <>
              {/* tabs41: on a phone each trade is one line (day, bought or sold, symbol, shares at price, amount and cost), the
                  newest ten first with "Show all"; the seven-column table scrolled sideways there. */}
              <PhoneList first={10} total={trades.length} noun="trades" className="divide-y divide-border text-xs sm:hidden">
                {[...trades].reverse().map((t, k) => {
                  const amount = t.shares * t.price;
                  return (
                    <li key={`${t.day}-${t.symbol}-${t.side}-${k}`} className="py-1.5" data-phone-card="challenge-trade">
                      <div className="flex items-baseline justify-between gap-2">
                        <span><span className="font-mono text-muted">{t.day}</span> {t.side === "buy" ? "Bought" : "Sold"} <span className="font-mono font-semibold">{t.symbol}</span></span>
                        <span className="font-mono">{Number.isFinite(amount) ? money(amount) : "–"}</span>
                      </div>
                      <p className="font-mono text-muted">
                        {Number.isFinite(t.shares) ? t.shares.toFixed(4) : "–"} at {Number.isFinite(t.price) ? money(t.price) : "–"}<span className="font-sans"> · cost </span>{Number.isFinite(amount) ? money(amount * CHALLENGE_COST) : "–"}
                      </p>
                    </li>
                  );
                })}
              </PhoneList>
              {/* tabs39: up to 400 trades: the table scrolls in its own box with its header kept in view. */}
              <div className="hidden max-h-[70vh] overflow-auto sm:block" tabIndex={0} aria-label="Every pretend trade, scrolls">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-surface text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Day</th>
                      <th className="py-1 pr-3 font-medium">Bought or sold</th>
                      <th className="py-1 pr-3 font-medium">Symbol</th>
                      <th className="py-1 pr-3 text-right font-medium">Shares</th>
                      <th className="py-1 pr-3 text-right font-medium">Price</th>
                      <th className="py-1 pr-3 text-right font-medium">Amount</th>
                      <th className="py-1 text-right font-medium">Cost charged</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {[...trades].reverse().map((t, k) => (
                      <tr key={`${t.day}-${t.symbol}-${t.side}-${k}`} className="border-t border-border">
                        <td className="py-1 pr-3 text-muted">{t.day}</td>
                        <td className="py-1 pr-3 font-sans">{t.side === "buy" ? "Bought" : "Sold"}</td>
                        <td className="py-1 pr-3">{t.symbol}</td>
                        <td className="py-1 pr-3 text-right">{Number.isFinite(t.shares) ? t.shares.toFixed(4) : "–"}</td>
                        <td className="py-1 pr-3 text-right">{Number.isFinite(t.price) ? money(t.price) : "–"}</td>
                        <td className="py-1 pr-3 text-right">{Number.isFinite(t.shares * t.price) ? money(t.shares * t.price) : "–"}</td>
                        <td className="py-1 text-right">{Number.isFinite(t.shares * t.price) ? money(t.shares * t.price * CHALLENGE_COST) : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            ) : (
              <p className="text-xs text-muted">No trade is on record yet.</p>
            )}
            <p className="mt-2 text-xs text-muted">Pretend trades at the stored close, written by the collector. Nothing was bought or sold anywhere. The cost column is {(CHALLENGE_COST * 100).toFixed(1)}% of each trade's amount, worked out here from the trade.</p>
          </Fold>
        </section>
      )}
      </View>

      <View k="days" className="space-y-4">
      {history.length > 1 && (
        <section className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">Day by day</h2>
            <p className="text-xs text-muted">The account's value at every stored close, against the yardstick. {history.length < 20 ? "This is far too few sessions to mean anything yet." : "A line being ahead for a stretch is not a finding; the test above says what would be."}</p>
          </div>
          <ValueChart history={history} />
          {months.length > 0 && (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full text-left text-xs">
                <caption className="px-4 pt-3 text-left text-[11px] uppercase tracking-wider text-muted">Month by month, from the last mark of the month before</caption>
                <thead className="text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-1 font-medium">Month</th>
                    <th className="px-2 py-1 text-right font-medium">Account</th>
                    <th className="px-2 py-1 text-right font-medium">Yardstick</th>
                    <th className="px-4 py-1 text-right font-medium">Gap</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {[...months].reverse().map((m) => (
                    <tr key={m.month} className="border-t border-border">
                      <td className="px-4 py-1.5">{m.month}{m.running ? <span className="ml-1 font-sans text-muted">(so far)</span> : null}</td>
                      <td className={`px-2 py-1.5 text-right ${toneOfText(signedPct(m.own, 2))}`}>{signedPct(m.own, 2)}</td>
                      <td className="px-2 py-1.5 text-right text-muted">{signedPct(m.bench, 2)}</td>
                      <td className="px-4 py-1.5 text-right">{m.own != null && m.bench != null ? signedPct(m.own - m.bench, 2) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-4 pb-3 pt-1 text-[11px] text-muted">The first month runs from the opening mark. A month or two ahead or behind is not a finding.</p>
            </div>
          )}
          <ul className="divide-y divide-border font-mono text-xs">
            {[...history].reverse().slice(0, 30).map((point, k, list) => {
              const prior = list[k + 1]?.value;
              return (
                <li key={point.day} className="flex justify-between px-4 py-2">
                  <span className="text-muted">{point.day}</span>
                  <span>
                    {money(point.value)}
                    {prior ? <span className={`ml-3 ${toneOfText(signed(point.value / prior - 1, 2))}`}>{signed(point.value / prior - 1, 2)}</span> : null}
                    {point.bench != null ? <span className="ml-3 text-muted">yardstick {money(point.bench)}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {history.length > 30 && (
            <Fold summary="Earlier sessions" hint={`${history.length - 30} more`} className="border-t border-border">
              <ul className="space-y-1 font-mono text-xs">
                {[...history].reverse().slice(30).map((point) => (
                  <li key={point.day} className="flex justify-between gap-3">
                    <span className="text-muted">{point.day}</span>
                    <span>
                      {money(point.value)}
                      {point.bench != null ? <span className="ml-3 text-muted">yardstick {money(point.bench)}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </section>
      )}
      </View>

      <View k="long" className="space-y-4">
      <Fold summary="How long this could take, and the backtest" hint="years to the goal, narrower versions" className="rounded-xl border border-border bg-surface">
        <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">How long this should take, honestly{CHALLENGE_RULE === "funds" ? " (figures below are for the stock winners rule the account started on)" : ""}</h2>
          <p className="text-xs text-muted">Years from {money(CHALLENGE_START, 0)} to {money(CHALLENGE_GOAL, 0)} at a steady rate, with nothing added along the way.</p>
        </div>
        <div className="grid gap-px bg-border sm:grid-cols-4">
          {challengeResults.cases.map((c) => (
            <div key={c.id} className="bg-surface px-4 py-3">
              <p className="font-mono text-2xl">{c.years == null ? "never" : `${Math.round(c.years)} years`}</p>
              <p className="font-mono text-xs text-muted">{(c.yearly * 100).toFixed(1)}% a year</p>
              <p className="mt-1 text-xs text-muted">{c.label}</p>
            </div>
          ))}
        </div>
        <ul className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted">
          {CHALLENGE_RULE === "funds" && (() => {
            const rule = fundTrendResults.rows.find((row) => row.id === "ma10");
            const big = frenchResults.bigMomentum.find((row) => row.span === "ours");
            return rule ? (
              <li className="text-fg">
                The rule the account follows now returned {(rule.all.yearly * 100).toFixed(1)}% a year, compounded, from {fundTrendResults.from.slice(0, 4)} to {fundTrendResults.to.slice(0, 4)}, with a worst fall of {signed(rule.all.worstFall, 0)}. At that rate {money(CHALLENGE_START, 0)} {yearsLabel(yearsTo(CHALLENGE_START, CHALLENGE_GOAL, rule.all.yearly))} to reach {money(CHALLENGE_GOAL, 0)}. It was chosen because it is the only rule here that passed on complete data, not because it is fast.
                {big ? ` The stock winners rule was checked once more before the change, among the biggest fifth of companies weighted by size: ${signed(big.first.gap, 2)} then ${signed(big.second.gap, 2)} a month since 2001, which is no edge.` : ""}
              </li>
            ) : null;
          })()}
          {complete && (
            <li className="text-fg">
              The figure to believe: on complete data that includes failed companies, the top tenth compounded at {(complete.top.yearly * 100).toFixed(1)}% a year from {complete.from.slice(0, 4)} to {complete.to.slice(0, 4)}, against {(complete.average.yearly * 100).toFixed(1)}% for the average stock. At that rate {money(CHALLENGE_START, 0)} {yearsLabel(yearsTo(CHALLENGE_START, CHALLENGE_GOAL, complete.top.yearly))} to reach {money(CHALLENGE_GOAL, 0)}. {outside.confirmed ? "" : "The rule showed no edge there over those years, so the first two cards above are not to be relied on."}
            </li>
          )}
          {net && every && (
            <li>
              In the backtest, {money(CHALLENGE_START, 0)} put into this rule in {challengeResults.from} was {money(net.final, 0)} by {challengeResults.to} after costs{net.reached ? `, passing a million in ${net.reached}` : ""}. The whole strongest-tenth list made {whole ? money(whole.final, 0) : "–"} and every stock held equally {money(every.final, 0)}.
            </li>
          )}
          {every && <li>Those figures are too high. The history holds only companies that are still large today, which is why even the average stock shows {(every.yearly * 100).toFixed(0)}% a year here against roughly 10% for US stocks over the long run. The last card is the sober one.</li>}
          {net && <li>The rule fell {signed(net.worstFall, 0)} at its worst in the backtest. An account on this road should expect to be cut in half at least once.</li>}
          <li>Can it go faster? Narrower versions were scored and are in the table below. They show higher figures, fall further, and did not clear the bar, so the account does not use them.</li>
          <li>No rule on this site, or anywhere, turns a thousand dollars into a million quickly without taking risks that usually end at zero. What moves the date most is money added along the way, which this account does not do.</li>
          {(() => {
            // The rate of the rule the account follows now, not the stock rule it started on.
            const fundRule = fundTrendResults.rows.find((row) => row.id === "ma10");
            const rate = CHALLENGE_RULE === "funds" ? fundRule?.all.yearly : net?.yearly;
            if (value == null || rate == null) return null;
            const years = yearsTo(value, CHALLENGE_GOAL, rate);
            return <li>From the last marked value, at the {CHALLENGE_RULE === "funds" ? "fund rule's" : "stock rule's"} tested rate of {(rate * 100).toFixed(1)}% a year: {years == null ? "never" : `about ${Math.round(years)} years`}.</li>;
          })()}
        </ul>
        <Fold summary="The backtest year by year" hint={`what ${money(CHALLENGE_START, 0)} was worth at each year end, ${challengeResults.from} to ${challengeResults.to}`} className="border-t border-border">
          {/* tabs42: on a phone each version is a card: its yearly rate, worst fall and when it passed a million first,
              then every year end two across (the four-column table ran sideways under three long labels). */}
          <ul className="space-y-2 sm:hidden" data-phone-cards="challenge-years">
            {challengeResults.rows.map((row) => (
              <li key={row.id} className="rounded-lg border border-border p-2 text-xs">
                <p className="font-medium">{row.label}</p>
                <p className="font-mono text-muted">
                  {(row.yearly * 100).toFixed(1)}%<span className="font-sans"> a year · worst fall </span>
                  <span className="text-down">{signed(row.worstFall, 0)}</span>
                  <span className="font-sans"> · passed a million: </span>
                  {row.reached ?? <span className="font-sans">not in this history</span>}
                </p>
                <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono">
                  {row.points.map((p) => (
                    <div key={p.month} className="flex justify-between gap-1">
                      <dt className="text-muted">{p.month.slice(0, 4)}</dt>
                      <dd className="text-right">{p.value != null && Number.isFinite(p.value) ? money(p.value, 0) : "–"}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">End of</th>
                  {challengeResults.rows.map((row) => (
                    <th key={row.id} className="py-1 pr-3 text-right font-medium">{row.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono">
                {(challengeResults.rows[0]?.points ?? []).map((point) => (
                  <tr key={point.month} className="border-t border-border">
                    <td className="py-1 pr-3 text-muted">{point.month}</td>
                    {challengeResults.rows.map((row) => {
                      const v = row.points.find((x) => x.month === point.month)?.value;
                      return <td key={row.id} className="py-1 pr-3 text-right">{v != null && Number.isFinite(v) ? money(v, 0) : "–"}</td>;
                    })}
                  </tr>
                ))}
                <tr className="border-t border-border text-muted">
                  <td className="py-1 pr-3 font-sans">A year, compounded</td>
                  {challengeResults.rows.map((row) => (
                    <td key={row.id} className="py-1 pr-3 text-right">{(row.yearly * 100).toFixed(1)}%</td>
                  ))}
                </tr>
                <tr className="border-t border-border text-muted">
                  <td className="py-1 pr-3 font-sans">Worst fall</td>
                  {challengeResults.rows.map((row) => (
                    <td key={row.id} className="py-1 pr-3 text-right">{signed(row.worstFall, 0)}</td>
                  ))}
                </tr>
                <tr className="border-t border-border text-muted">
                  <td className="py-1 pr-3 font-sans">Passed a million</td>
                  {challengeResults.rows.map((row) => (
                    <td key={row.id} className="py-1 pr-3 text-right">{row.reached ?? "not in this history"}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            After costs, over {challengeResults.stocks.toLocaleString("en-US")} stocks and {challengeResults.years} years; run {challengeResults.generatedAt.slice(0, 10)}. These figures are too high for the reason given above: the history holds only companies that are still large today. The stock rule they describe has since failed on complete data.
          </p>
        </Fold>
      </section>

      <section className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">More aggressive versions, scored on this site's own history</h2>
          <p className="text-xs text-muted">The same rule holding fewer and fewer of the strongest names, {challengeResults.from} to {challengeResults.to}, after costs. Each is set against the whole strongest-tenth list and counts as better only at two standard errors in both halves.</p>
        </div>
        {/* tabs42: on a phone each version is a card (the seven-column table ran sideways: its verdict sat off the screen). */}
        <ul className="divide-y divide-border text-xs sm:hidden" data-phone-cards="challenge-narrow">
          {challengeResults.narrow.map((row) => (
            <li key={row.id} className="px-4 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <p className="text-sm">
                  {row.label} <span className="text-muted">(about {row.size} stocks)</span>
                  {row.id === "top5" ? <span className="ml-2 whitespace-nowrap rounded-full border border-primary/50 px-2 py-0.5 text-[10px] uppercase tracking-wider text-primary">In use</span> : null}
                </p>
                <span className={row.better ? "text-up" : "text-muted"}>{row.better ? "better in both halves" : "did not clear the bar"}</span>
              </div>
              <p className="font-mono">
                {money(CHALLENGE_START, 0)}<span className="font-sans"> became </span>{money(row.final, 0)}<span className="font-sans"> · </span>{(row.yearly * 100).toFixed(1)}%<span className="font-sans"> a year</span>
              </p>
              <p className="font-mono text-muted">
                <span className="font-sans">Worst fall </span><span className="text-down">{signed(row.worstFall, 0)}</span><span className="font-sans"> · losing years </span>{row.downYears} of {row.years}
              </p>
              <p className="font-mono text-muted">
                <span className="font-sans">Against the list: </span>{signed(row.first.gap, 2)} ({row.first.t.toFixed(1)} se), {signed(row.second.gap, 2)} ({row.second.t.toFixed(1)} se)
              </p>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Holds</th>
                <th className="px-2 py-2 font-medium text-right">$1,000 became</th>
                <th className="px-2 py-2 font-medium text-right">A year</th>
                <th className="px-2 py-2 font-medium text-right">Worst fall</th>
                <th className="px-2 py-2 font-medium text-right">Losing years</th>
                <th className="px-2 py-2 font-medium text-right">Against the list, each half</th>
                <th className="px-4 py-2 font-medium">Verdict</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {challengeResults.narrow.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-4 py-2 font-sans">{row.label} <span className="text-muted">(about {row.size} stocks)</span>{row.id === "top5" ? <span className="ml-2 rounded-full border border-primary/50 px-2 py-0.5 text-[10px] uppercase tracking-wider text-primary">In use</span> : null}</td>
                  <td className="px-2 py-2 text-right">{money(row.final, 0)}</td>
                  <td className="px-2 py-2 text-right">{(row.yearly * 100).toFixed(1)}%</td>
                  <td className="px-2 py-2 text-down text-right">{signed(row.worstFall, 0)}</td>
                  <td className="px-2 py-2 text-right">{row.downYears} of {row.years}</td>
                  <td className="px-2 py-2 text-right">{signed(row.first.gap, 2)} <span className="text-muted">({row.first.t.toFixed(1)} se)</span>, {signed(row.second.gap, 2)} <span className="text-muted">({row.second.t.toFixed(1)} se)</span></td>
                  <td className={`px-4 py-2 font-sans ${row.better ? "text-up" : "text-muted"}`}>{row.better ? "better in both halves" : "did not clear the bar"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border px-4 py-3 text-xs text-muted">The fewer the names, the more these figures lean on a handful of stocks that happened to survive and soar, which is exactly what the missing-companies problem inflates. Borrowing to go faster was not tested: with falls of this size, a borrowed account is wiped out before it recovers.</p>
      </section>
      <p className="px-1 text-xs text-muted">
        Re-run the backtest with <span className="font-mono">npm run backtest:challenge</span>. The live account is graded by time, not by a script: it only moves as sessions are stored.
      </p>
        </div>
      </Fold>
      </View>
    </div>
  );
}
