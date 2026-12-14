import type { PortfolioNow } from "@/lib/portfolio.functions";
import { Day, Plain } from "@/components/plain/plain";
import { Term } from "@/components/plain/term";
import { plainRule } from "@/lib/plain/say";
import { Fragment, useState, type ReactNode } from "react";
import { betsBacktest } from "@/lib/bets-backtest";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";
import { MarketCard } from "@/components/market-card";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { useFundPrices } from "@/lib/use-fund-prices";
import { fundLevel, roomToLevel } from "@/lib/portfolio-readings";

const money = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (x: number, d = 1) => fmtSignedPct(x, d);

/** How far a price sits from its line, drawn on a scale of 15% either side. The middle mark is the line itself. */
function RoomBar({ room }: { room: number }) {
  const span = 0.15;
  const share = Math.min(1, Math.abs(room) / span) * 50;
  return (
    <span className="relative block h-2 w-full rounded-full bg-surface-2" aria-hidden="true">
      <span className={`absolute top-0 h-2 rounded-full ${room >= 0 ? "bg-up" : "bg-down"}`} style={room >= 0 ? { left: "50%", width: `${share}%` } : { right: "50%", width: `${share}%` }} />
      <span className="absolute left-1/2 top-[-2px] h-3 w-px bg-fg/60" />
    </span>
  );
}

/**
 * The first thing on the page: what the one rule that passed its tests says to
 * hold today, with the price that would change it. Everything else on the site
 * either describes or was tested and did not hold, and is said to be so here.
 */
export function ActionBoard({ portfolio, onGo }: { portfolio: PortfolioNow | null | undefined; onGo: (tab: "works" | "bets" | "holdings" | "report") => void }) {
  const funds = portfolio?.funds ?? [];
  // fresh1: the distance from the level follows the live price (roomToLevel, the one formula), the last close until a
  // trade arrives; the sort and the "within 2%" watch use the same figure.
  const live = useFundPrices(portfolio);
  const rows = funds
    // The level that decides the next month-end check is the average of the nine finished month-end closes (the
    // close must beat the average of itself and those nine), not last month's ten-month average.
    .map((fund) => {
      const level = fundLevel(fund);
      const now = live.get(fund.symbol);
      return { fund, level, room: roomToLevel(now ?? fund.price, level), live: now != null };
    })
    .sort((a, b) => Number(b.fund.up !== false) - Number(a.fund.up !== false) || (b.room ?? 0) - (a.room ?? 0));
  const held = rows.filter((row) => row.fund.up !== false);
  const out = rows.filter((row) => row.fund.up === false);
  // A held fund this close to its line could be sold at the next month-end check.
  const close = held.filter((row) => row.room != null && row.room < 0.02);

  // One fund at a time opens onto the card: the four tested readings for that fund.
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (symbol: string) => setOpen((cur) => (cur === symbol ? null : symbol));
  const disclose = (symbol: string, where: "list" | "table") => (
    <button
      type="button"
      onClick={() => toggle(symbol)}
      aria-expanded={open === symbol}
      aria-controls={open === symbol ? `readings-${where}-${symbol}` : undefined}
      aria-label={`Show tested readings for ${symbol}`}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-lg text-muted hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <span aria-hidden="true" className={`inline-block transition-transform motion-reduce:transition-none ${open === symbol ? "rotate-90" : ""}`}>›</span>
    </button>
  );
  const card = (fund: { symbol: string; name: string }, where: "list" | "table") => (
    <div id={`readings-${where}-${fund.symbol}`} className="mt-2 overflow-hidden rounded-lg border border-border">
      <MarketCard market={{ id: fund.symbol, symbol: fund.symbol, name: fund.name, kind: "equity" }} variant="compact" frame="embedded" as="h3" portfolio={portfolio} onGo={onGo} />
    </div>
  );

  const ruleSays = (hold: boolean) => <Pill tone={hold ? "up" : "muted"} dot><Term id="rule-in-out">{hold ? "Rule: in" : "Rule: out"}</Term></Pill>;

  return (
    <Panel tone="accent" label="What the tested rule says now">
      <PanelHeader
        tone="accent"
        eyebrow="What the tested rule says now"
        title={portfolio ? `The rule holds ${held.length} of ${funds.length} funds, ${out.length} in cash` : portfolio === null ? "Fund prices did not load" : "Reading the funds…"}
      >
        {portfolio && <span className="font-mono text-xs">as of the <Day at={portfolio.asOf} /> close · checked at each month-end</span>}
      </PanelHeader>

      {portfolio === null && <Status kind="error">Fund prices did not load. The refresh button at the top tries again.</Status>}

      {portfolio && (
        <>
          <div className="border-b border-border px-4 py-3 sm:px-5" data-testid="rule-plain">
            <Plain line={plainRule({ holds: held.length, of: funds.length, asOf: portfolio.asOf, near: close.map((row) => row.fund.symbol) })} />
          </div>
          {close.length > 0 && (
            <p className="border-b border-border bg-primary/10 px-4 py-3 text-sm sm:px-5">
              <span className="font-semibold text-primary">Watch at month end: </span>
              {close.map((row) => `${row.fund.symbol} (${signed(row.room ?? 0)})`).join(", ")} {close.length === 1 ? "is" : "are"} within 2% of the level the next check uses, so that check could turn the rule's reading to sell.
            </p>
          )}
          {/* On a phone a six-column table runs off the edge, so each fund is two lines. */}
          <ul className="divide-y divide-border sm:hidden">
            {rows.map(({ fund, level, room }) => {
              const hold = fund.up !== false;
              return (
                <li key={fund.symbol} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-base font-semibold">{fund.symbol}</span>
                      {ruleSays(hold)}
                    </span>
                    <span className="flex items-center gap-2">
                      {room != null && (
                        <>
                          <span className="w-14"><RoomBar room={room} /></span>
                          <span className={`w-14 text-right font-mono text-sm tabular-nums ${toneOfText(signed(room))}`}>{signed(room)}</span>
                        </>
                      )}
                      {disclose(fund.symbol, "list")}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {fund.name} · <span className="font-mono text-fg">{money(fund.price)}</span>
                    {level ? ` · the rule ${hold ? "sells" : "buys back"} if a month ends ${hold ? "below" : "above"} about ${money(level)}` : " · too new to read"}
                  </p>
                  {open === fund.symbol && card(fund, "list")}
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-5 py-2 font-medium">Fund</th>
                  <th className="px-2 py-2 font-medium">The rule says</th>
                  <th className="px-2 py-2 text-right font-medium">Last close</th>
                  <th className="px-2 py-2 text-right font-medium" title={NOW_HEADER_TITLE}>Now</th>
                  <th className="px-2 py-2 text-right font-medium" title="The fund's own ten-month average: the average of its last nine month-end closes and, at the check, the new one"><Term id="moving-average">Level at the next check</Term></th>
                  <th className="px-2 py-2 font-medium" title="From the live price while one is streaming, else from the last close">Distance from that level</th>
                  <th className="px-2 py-2 font-medium">What would change it</th>
                  <th className="px-5 py-2 font-medium"><span className="sr-only">Tested readings</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ fund, level, room }) => {
                  const hold = fund.up !== false;
                  return (
                    <Fragment key={fund.symbol}>
                    <tr className="border-t border-border">
                      <td className="px-5 py-2.5">
                        <span className="font-mono font-semibold">{fund.symbol}</span>
                        <span className="ml-2 text-sm text-muted">{fund.name}</span>
                      </td>
                      <td className="px-2 py-2.5">{ruleSays(hold)}</td>
                      <td className="px-2 py-2.5 text-right font-mono">{money(fund.price)}</td>
                      <td className="px-2 py-2.5 text-right"><NowCell id={fund.symbol} /></td>
                      <td className="px-2 py-2.5 text-right font-mono">{level ? money(level) : "—"}</td>
                      <td className="px-2 py-2.5">
                        {room == null ? (
                          <span className="text-muted">Too new to read</span>
                        ) : (
                          <span className="flex items-center gap-2">
                            <span className="w-24"><RoomBar room={room} /></span>
                            <span className={`font-mono ${toneOfText(signed(room))}`}>{signed(room)}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-muted">
                        {!level ? "—" : hold ? `The rule sells if it ends a month below about ${money(level)}` : `The rule buys back if it ends a month above about ${money(level)}`}
                      </td>
                      <td className="px-5 py-1 text-right">{disclose(fund.symbol, "table")}</td>
                    </tr>
                    {open === fund.symbol && (
                      <tr>
                        <td colSpan={8} className="px-5 pb-3 pt-0">
                          {card(fund, "table")}
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Fold summary="How this rule was tested, and its limits" hint="not advice" className="border-t border-border">
            <p className="text-muted">
              This is the one buy and sell rule here that held up on these nine funds: hold each fund only while it is above its own ten-month average, checked once at month end. It fell less than holding everything, for a lower return. A stricter test on a hundred years of US stocks could not tell its smaller falls apart from simply holding less stock, so read it as a way of holding less in bad stretches, not as an edge. Tested again on markets this site had never used (foreign stocks, commodities and long Treasuries, back to 1938), it was again not shown to beat holding less, and choosing among 34 rules by their past record did no better. Each level is the average of the last nine month-end closes, so it is fixed until the check and moves at each month end. The same for everyone who opens this page; it does not know what you own or can afford to lose.
            </p>
          </Fold>
        </>
      )}

      <div className="grid gap-px border-t border-border bg-border sm:grid-cols-3">
        <GoTile onClick={() => onGo("bets")} eyebrow="Kalshi and Polymarket" title="A prediction on every bet, and prices that disagree">
          The same bet priced differently on the two exchanges, with how many dollars each gap can lock in. {betsBacktest.paid.length === 0 ? "Buying the favourite did not pay in a test here." : ""}
        </GoTile>
        <GoTile onClick={() => onGo("holdings")} eyebrow="What you hold" title="Each holding against its line">
          Add what you own and the page shows where each stands and the price at which its trend reading would flip.
        </GoTile>
        <GoTile onClick={() => onGo("works")} eyebrow="Single stocks and coins" title="No tested buy or sell point">
          Every stock-picking rule tried here failed once failed companies were counted. A chart shows where a stock stands; nothing here says when to buy it.
        </GoTile>
      </div>
    </Panel>
  );
}

/** A way off the board to the page that holds the detail. */
function GoTile({ onClick, eyebrow, title, children }: { onClick: () => void; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="group flex min-h-11 flex-col bg-surface px-4 py-3 text-left hover:bg-surface-2 sm:px-5">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted">{eyebrow}</span>
      <span className="mt-1 flex items-start justify-between gap-2 text-base font-semibold leading-snug">
        {title}
        <span aria-hidden="true" className="text-primary transition-transform group-hover:translate-x-0.5">→</span>
      </span>
      <span className="mt-1 text-sm text-muted">{children}</span>
    </button>
  );
}
