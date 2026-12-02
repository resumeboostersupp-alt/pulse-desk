import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSeries, type Quote, type Series } from "@/lib/market.functions";
import { fmt } from "@/lib/signals";
import { entryLevels, entryVol, exitLevels, planLevels } from "@/lib/entry";
import { entryResults } from "@/lib/entry-results";
import { gainOn, holdingStatus, sellCall, type Holding } from "@/lib/holdings";
import { loadPortfolio, type FundState } from "@/lib/portfolio.functions";
import { loadHoldingContext } from "@/lib/bets.functions";
import type { HoldingContext } from "@/lib/outside.server";
import { matchedRisk } from "@/lib/matched-risk-results";
import { SELL_TESTS, freshLabel, pastFlipRate } from "@/lib/sell-tests";
import { playsCompare } from "@/lib/plays-compare";
import { outsideCheck } from "@/lib/outside-check";
import type { PlaysResult } from "@/lib/plays.functions";
import { TREND_RULES, monthEnds } from "@/lib/trend";
import { trendResults } from "@/lib/trend-results";

type Candidate = { id: string; symbol: string; name: string; kind: Quote["kind"] };

const STATE_STYLE: Record<string, { label: string; box: string; text: string }> = {
  hold: { label: "Hold", box: "border-up/50 bg-up/10", text: "text-up" },
  // The same reading while the list's rule is unconfirmed: stated, not endorsed.
  listed: { label: "On the list", box: "border-primary/50 bg-primary/10", text: "text-primary" },
  exit: { label: "Exit", box: "border-down/50 bg-down/10", text: "text-down" },
  caution: { label: "Caution", box: "border-primary/50 bg-primary/10", text: "text-primary" },
  none: { label: "No rule", box: "border-border bg-surface-2", text: "text-muted" },
};

const digits = (price: number) => (price < 20 ? 4 : 2);
const signed = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;
const share = (hits: number, n: number) => `${Math.round((100 * hits) / Math.max(1, n))}%`;

function HoldingCard({
  holding,
  series,
  failed,
  live,
  plays,
  fund,
  fundsKnown,
  onPaid,
  onRemove,
  onOpen,
}: {
  holding: Holding;
  series: Series | undefined;
  failed: boolean;
  live: number | null;
  plays: PlaysResult | null;
  fund: FundState | undefined;
  fundsKnown: boolean;
  onPaid: (paid: number) => void;
  onRemove: () => void;
  onOpen: () => void;
}) {
  const [why, setWhy] = useState(false);
  const fetchContext = useServerFn(loadHoldingContext);
  const [context, setContext] = useState<HoldingContext | null>(null);
  useEffect(() => {
    let live = true;
    fetchContext({ data: { symbol: holding.symbol, kind: holding.kind, name: holding.name } })
      .then((c) => live && setContext(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fetchContext, holding.symbol, holding.kind, holding.name]);
  const read = useMemo(() => {
    if (!series) return null;
    const bars = series.bars.filter((bar) => Number.isFinite(bar.c) && bar.c > 0);
    if (bars.length < 30) return null;
    const scored = entryResults.classes.find((cls) => cls.kind === holding.kind);
    const vol = entryVol(bars, bars.length - 1);
    const last = live ?? bars[bars.length - 1].c;
    const months = monthEnds(bars.map((bar) => ({ d: new Date(bar.t).toISOString().slice(0, 10), c: bar.c }))).map((m) => m.c);
    const up12 = TREND_RULES.find((rule) => rule.id === "mom12")?.up(months, months.length - 1) ?? null;
    const list = plays?.plays?.lists.momentum ?? [];
    const pick = holding.kind === "equity" ? list.find((row) => row.symbol === holding.id) : undefined;
    const rule = playsCompare.holds.find((row) => row.id === "monthly" && row.holds);
    const dropped = playsCompare.groups.find((row) => row.id === "left");
    const outside = outsideCheck();
    const status = holdingStatus({
      confirmed: outside.confirmed,
      outsideNote: outside.note,
      leftAfter: dropped ? { first: dropped.first.gap, second: dropped.second.gap, verdict: dropped.verdict } : null,
      kind: holding.kind,
      symbol: holding.symbol,
      listed: pick && pick.rank != null && plays?.plays ? { months: pick.months ?? 1, rank: pick.rank, of: plays.plays.stocks } : null,
      left: holding.kind === "equity" && (plays?.plays?.left ?? []).some((row) => row.symbol === holding.id),
      // The exit can only be read once a ranking with last month's leavers is stored.
      listKnown: list.length > 0 && plays?.plays?.left != null,
      up12,
      trend: trendResults.rows.find((row) => row.kind === holding.kind && row.rule === "mom12"),
      holdRule: rule ? { medianStay: rule.medianStay, meanStay: rule.meanStay } : null,
    });
    return {
      last,
      status,
      scored,
      exits: scored && vol ? exitLevels(scored.riseGrid, last, vol) : [],
      adds: scored && vol ? entryLevels(scored.grid, last, vol) : [],
      plans: vol ? planLevels(last, vol) : [],
    };
  }, [series, live, plays, holding]);

  const style = STATE_STYLE[read?.status.state === "hold" && !outsideCheck().confirmed ? "listed" : (read?.status.state ?? "none")];
  const gain = read ? gainOn(holding.paid, read.last) : null;
  const sell = fundsKnown ? sellCall(holding.symbol, fund, { pass: matchedRisk.pass === true }, freshLabel(holding.symbol)) : null;
  const flip = sell && sell.state === "in" && fund && fund.exit ? pastFlipRate(fund.price / fund.exit - 1) : null;
  const held = Math.max(0, Math.round((Date.now() - Date.parse(`${holding.since}T00:00:00Z`)) / 86400000));
  const SELL_STYLE = { in: "border-up/50 bg-up/10", watch: "border-primary/50 bg-primary/10", out: "border-down/50 bg-down/10", none: "border-border bg-surface-2" } as const;
  return (
    <li className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-muted">{holding.kind} · held since {holding.since}</p>
          <p className="mt-0.5">
            <span className="font-mono text-lg font-semibold">{holding.symbol}</span>
            <span className="ml-2 text-sm text-muted">{holding.name}</span>
          </p>
        </div>
        <div className={`rounded-xl border px-4 py-2 text-right ${style.box}`}>
          <p className={`text-xs font-semibold uppercase tracking-wider ${style.text}`}>{read ? style.label : failed ? "No data" : "Loading"}</p>
          <p className="text-sm">{read ? read.status.headline : failed ? "The price history did not load." : "Reading the price history…"}</p>
        </div>
      </div>

      <div className="grid gap-px bg-border sm:grid-cols-3">
        <div className="bg-surface px-4 py-3">
          <label className="text-[11px] uppercase tracking-wider text-muted" htmlFor={`paid-${holding.id}`}>You paid</label>
          <input
            id={`paid-${holding.id}`}
            type="number"
            min="0"
            step="any"
            defaultValue={holding.paid}
            onBlur={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next) && next > 0 && next !== holding.paid) onPaid(next);
            }}
            className="mt-1 block w-full rounded-md border border-border bg-bg px-2 py-1 font-mono text-lg"
          />
        </div>
        <div className="bg-surface px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-muted">Now</p>
          <p className="mt-1 font-mono text-lg">{read ? fmt(read.last, digits(read.last)) : "—"}</p>
        </div>
        <div className="bg-surface px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-muted">Since you bought</p>
          <p className={`mt-1 font-mono text-lg ${gain == null ? "text-muted" : gain >= 0 ? "text-up" : "text-down"}`}>{gain == null ? "—" : signed(gain)}</p>
        </div>
      </div>

      {sell && (
        <div className={`mx-4 mt-4 rounded-lg border px-3 py-2 ${SELL_STYLE[sell.state]}`}>
          <p className="text-[11px] uppercase tracking-wider text-muted" suppressHydrationWarning>When to sell · held {held} day{held === 1 ? "" : "s"}</p>
          <p className="mt-0.5 text-sm font-medium">{sell.headline}</p>
          <ul className="mt-1.5 space-y-1 text-xs text-muted">
            {flip && (
              <li>
                In a century of US industry baskets, when the price stood {flip.band.replace(" above L", "")} above the level, the month-end check turned the rule to sell {Math.round(flip.rate * 100)} times in 100 ({flip.months.toLocaleString()} cases). That is a past rate for baskets of stocks, not a forecast for this fund.
              </li>
            )}
            {sell.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {sell.state !== "none" && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-xs text-primary">{SELL_TESTS.length} other ways to buy and sell were tested: {SELL_TESTS.some((t) => t.pass) ? `${SELL_TESTS.filter((t) => t.pass).length} passed` : "none passed"}</summary>
              <ul className="mt-1.5 space-y-1.5 text-xs text-muted">
                {SELL_TESTS.map((t) => (
                  <li key={t.id}>
                    <span className="text-fg">{t.asked}</span> {t.found}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {context && context.lines.length > 0 && (
        <div className="mx-4 mt-3 rounded-lg border border-border px-3 py-2">
          <p className="text-[11px] uppercase tracking-wider text-muted">Also on the public record</p>
          <ul className="mt-1 space-y-1 text-xs text-muted">
            {context.lines.map((line) => (
              <li key={line.source}>
                <a href={line.url} target="_blank" rel="noreferrer" className="text-fg hover:underline">{line.source}</a>: {line.text}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted">Background only. None of this has been tested here as a reason to buy or sell.</p>
        </div>
      )}

      {read && (
        <div className="space-y-4 px-4 py-4">
          <p className="text-sm">{read.status.why[0]}</p>

          {read.exits.length > 0 && read.scored && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-down">If selling: where a resting sell order has traded, next {entryResults.horizon} sessions</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {read.exits.map((level) => {
                  const row = read.scored?.exits.find((r) => r.odds === level.odds);
                  const fromPaid = gainOn(holding.paid, level.price);
                  return (
                    <div key={level.odds} className="rounded-lg border border-border bg-bg px-3 py-2">
                      <p className="text-[11px] uppercase tracking-wider text-muted">{Math.round(level.odds * 100)}% chance</p>
                      <p className="font-mono text-base">{fmt(level.price, digits(level.price))}</p>
                      <p className="font-mono text-[11px] text-muted">
                        {fromPaid == null ? "" : `${signed(fromPaid)} on what you paid`}
                        {row ? ` · traded ${share(row.fills.hits, row.fills.n)} when scored` : ""}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {read.plans.length > 0 && read.scored && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">A stop and a target from today's price</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {read.plans.map((plan) => {
                  const row = read.scored?.plans.find((r) => r.id === plan.id);
                  if (!row) return null;
                  return (
                    <div key={plan.id} className="rounded-lg border border-border bg-bg px-3 py-2">
                      <p className="text-[11px] uppercase tracking-wider text-muted">{plan.label}</p>
                      <p className="font-mono text-sm">
                        <span className="text-down">{fmt(plan.stopPrice, digits(plan.stopPrice))}</span>
                        <span className="mx-1 text-muted">/</span>
                        <span className="text-up">{fmt(plan.targetPrice, digits(plan.targetPrice))}</span>
                      </p>
                      <p className="font-mono text-[11px] text-muted">
                        target first {share(row.target.hits, row.target.n)} · stop first {share(row.stop.hits, row.stop.n)} · average {signed(row.average, 2)}
                      </p>
                    </div>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] text-muted">
                Simply holding for the same {entryResults.horizon} sessions averaged {signed(read.scored.hold, 2)}.{" "}
                {(() => {
                  const scored = read.scored;
                  const name = (id: string) => read.plans.find((x) => x.id === id)?.label ?? id;
                  const higher = scored.plans.filter((p) => p.average > scored.hold);
                  const clear = higher.filter((p) => p.average - scored.hold > 2 * p.averageSe);
                  if (!higher.length) return "No stop-and-target plan beat that.";
                  if (!clear.length) return `${higher.map((p) => name(p.id)).join(" and ")} averaged a little more, by less than two standard errors, so no plan is shown to beat it.`;
                  return `${clear.map((p) => name(p.id)).join(" and ")} averaged more by over two standard errors, though markets in a class move together, so that error is too narrow.`;
                })()}
              </p>
            </div>
          )}

          {read.adds.length > 0 && read.scored && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-up">If adding: where a resting buy order has filled, next {entryResults.horizon} sessions</p>
              <p className="mt-1 font-mono text-sm">
                {read.adds.map((level) => `${Math.round(level.odds * 100)}%: ${fmt(level.price, digits(level.price))}`).join("   ·   ")}
              </p>
            </div>
          )}

          <div>
            <button type="button" onClick={() => setWhy((open) => !open)} aria-expanded={why} className="text-xs text-primary hover:underline">
              {why ? "Hide the reasons" : `Why: ${read.status.why.length} reasons`}
            </button>
            {why && (
              <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-muted">
                {read.status.why.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="flex gap-4 border-t border-border px-4 py-2 text-xs">
        <button type="button" onClick={onOpen} className="text-primary hover:underline">Chart and full levels →</button>
        <button type="button" onClick={onRemove} className="ml-auto text-muted hover:text-down">Remove</button>
      </div>
    </li>
  );
}

export function HoldingsPage({
  holdings,
  board,
  plays,
  suggestions,
  onAdd,
  onPaid,
  onRemove,
  onOpen,
}: {
  holdings: Holding[];
  board: Quote[];
  plays: PlaysResult | null;
  /** Markets the visitor is already watching, offered as one-click additions. */
  suggestions: Candidate[];
  onAdd: (market: Candidate, paid: number) => void;
  onPaid: (id: string, paid: number) => void;
  onRemove: (id: string) => void;
  onOpen: (holding: Holding) => void;
}) {
  const fetchSeries = useServerFn(loadSeries);
  const [series, setSeries] = useState<Record<string, Series>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const ids = holdings.map((h) => h.id).join("|");
  useEffect(() => {
    for (const holding of holdings) {
      if (series[holding.id] || failed[holding.id]) continue;
      fetchSeries({ data: { id: holding.id, kind: holding.kind as Quote["kind"], symbol: holding.symbol, name: holding.name } })
        .then((result) => setSeries((cur) => ({ ...cur, [holding.id]: result })))
        .catch(() => setFailed((cur) => ({ ...cur, [holding.id]: true })));
    }
    // The list of ids is what matters; the maps are written by this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const fetchFunds = useServerFn(loadPortfolio);
  const [funds, setFunds] = useState<FundState[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchFunds()
      .then((p) => live && setFunds(p?.funds ?? null))
      .catch(() => live && setFunds(null));
    return () => {
      live = false;
    };
  }, [fetchFunds]);
  const livePrice = (id: string) => {
    const row = board.find((quote) => quote.id === id);
    return row && Number.isFinite(row.price) && row.price > 0 ? row.price : null;
  };
  const offered = suggestions.filter((item) => !holdings.some((h) => h.id === item.id)).slice(0, 12);
  const rule = playsCompare.holds.find((row) => row.id === "monthly" && row.holds);
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-5 py-5">
        <p className="text-xs uppercase tracking-wider text-muted">Holdings</p>
        <h1 className="mt-1 text-2xl font-semibold">{holdings.length ? `${holdings.length} position${holdings.length === 1 ? "" : "s"}, read against what has been scored` : "What you hold, read against what has been scored"}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Each card says one of four things. <span className="text-primary">On the list</span>: it is on the strongest-tenth list, which the list's rule keeps. <span className="text-down">Exit</span>: it has dropped off the strongest-tenth list, where the scored rule lets it go because the edge is gone. <span className="text-primary">Caution</span>: it is below its level of a year ago, in a kind of market where holding only while above that level cut the worst fall. <span>No rule</span>: nothing scored on this site speaks, and the card says so.
          {rule ? ` The list's rule keeps a name until it drops off at a monthly check, typically ${rule.medianStay} months.` : ""}
        </p>
        <p className="mt-2 max-w-3xl text-xs text-muted">
          {outsideCheck().confirmed ? "" : "The strongest-tenth list is a lead, not a proven edge: it held in this site's own history but not on complete data that includes failed companies. "}Your list is kept in this browser only and is never sent anywhere. The cards apply the same rules to everyone; they know nothing about your taxes, your other holdings or what you can afford to lose.
        </p>
        <p className="mt-3 text-sm">To add a position, search for any market at the top of the page, open it, and press <span className="font-medium">I hold this</span>.</p>
        {offered.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted">From your watchlist:</span>
            {offered.map((item) => {
              const price = livePrice(item.id);
              return (
                <button key={item.id} type="button" disabled={price == null} onClick={() => price != null && onAdd(item, price)} title={price == null ? "No live price yet" : `Add at ${price}`} className="rounded-full border border-border px-2.5 py-1 font-mono text-xs hover:bg-surface-2 disabled:opacity-50">
                  + {item.symbol}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {holdings.length === 0 && (
        <section className="rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted">
          Nothing here yet. Add what you hold and each position gets a hold, exit, caution or no-rule reading, with the price levels and the reasons.
        </section>
      )}

      <ul className="grid gap-4 xl:grid-cols-2">
        {holdings.map((holding) => (
          <HoldingCard
            key={holding.id}
            holding={holding}
            series={series[holding.id]}
            failed={!!failed[holding.id]}
            live={livePrice(holding.id)}
            plays={plays}
            fund={funds?.find((f) => f.symbol === holding.symbol)}
            fundsKnown={Array.isArray(funds)}
            onPaid={(paid) => onPaid(holding.id, paid)}
            onRemove={() => onRemove(holding.id)}
            onOpen={() => onOpen(holding)}
          />
        ))}
      </ul>
    </div>
  );
}
