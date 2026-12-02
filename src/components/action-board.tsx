import type { PortfolioNow } from "@/lib/portfolio.functions";
import { betsBacktest } from "@/lib/bets-backtest";

const money = (x: number) => x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;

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
  const rows = funds
    // The level that decides the next month-end check is the average of the nine finished month-end closes (the
    // close must beat the average of itself and those nine), not last month's ten-month average.
    .map((fund) => {
      const level = fund.exit ?? fund.line;
      return { fund, level, room: level ? fund.price / level - 1 : null };
    })
    .sort((a, b) => Number(b.fund.up !== false) - Number(a.fund.up !== false) || (b.room ?? 0) - (a.room ?? 0));
  const held = rows.filter((row) => row.fund.up !== false);
  const out = rows.filter((row) => row.fund.up === false);
  // A held fund this close to its line could be sold at the next month-end check.
  const close = held.filter((row) => row.room != null && row.room < 0.02);

  return (
    <section className="rounded-xl border border-primary/50 bg-surface">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">What the tested rule says now</p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight">
            {portfolio ? `The rule holds ${held.length} of ${funds.length} funds, ${out.length} in cash` : portfolio === null ? "Fund prices did not load" : "Reading the funds…"}
          </h2>
        </div>
        {portfolio && <p className="font-mono text-[11px] text-muted">as of the {portfolio.asOf} close · checked at each month-end</p>}
      </div>

      {portfolio && (
        <>
          {/* On a phone a six-column table runs off the edge, so each fund is two lines. */}
          <ul className="divide-y divide-border sm:hidden">
            {rows.map(({ fund, level, room }) => {
              const hold = fund.up !== false;
              return (
                <li key={fund.symbol} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <span className="font-mono font-medium">{fund.symbol}</span>
                      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${hold ? "border-up/50 text-up" : "border-border text-muted"}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${hold ? "bg-up" : "bg-muted"}`} aria-hidden="true" />
                        {hold ? "Rule: in" : "Rule: out"}
                      </span>
                    </span>
                    {room != null && (
                      <span className="flex items-center gap-2">
                        <span className="w-16"><RoomBar room={room} /></span>
                        <span className={`w-12 text-right font-mono text-xs ${room >= 0 ? "text-up" : "text-down"}`}>{signed(room)}</span>
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {fund.name} · <span className="font-mono">{money(fund.price)}</span>
                    {level ? ` · the rule ${hold ? "sells" : "buys back"} if a month ends ${hold ? "below" : "above"} about ${money(level)}` : " · too new to read"}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Fund</th>
                  <th className="px-2 py-2 font-medium">The rule says</th>
                  <th className="px-2 py-2 text-right font-medium">Last close</th>
                  <th className="px-2 py-2 text-right font-medium">Level at the next check</th>
                  <th className="px-2 py-2 font-medium">Distance from that level</th>
                  <th className="px-4 py-2 font-medium">What would change it</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ fund, level, room }) => {
                  const hold = fund.up !== false;
                  return (
                    <tr key={fund.symbol} className="border-t border-border">
                      <td className="px-4 py-2">
                        <span className="font-mono font-medium">{fund.symbol}</span>
                        <span className="ml-2 hidden text-xs text-muted sm:inline">{fund.name}</span>
                      </td>
                      <td className="px-2 py-2">
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${hold ? "border-up/50 text-up" : "border-border text-muted"}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${hold ? "bg-up" : "bg-muted"}`} aria-hidden="true" />
                          {hold ? "Rule: in" : "Rule: out"}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-xs">{money(fund.price)}</td>
                      <td className="px-2 py-2 text-right font-mono text-xs">{level ? money(level) : "—"}</td>
                      <td className="px-2 py-2">
                        {room == null ? (
                          <span className="text-xs text-muted">Too new to read</span>
                        ) : (
                          <span className="flex items-center gap-2">
                            <span className="w-24"><RoomBar room={room} /></span>
                            <span className={`font-mono text-xs ${room >= 0 ? "text-up" : "text-down"}`}>{signed(room)}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-xs text-muted">
                        {!level ? "—" : hold ? `The rule sells if it ends a month below about ${money(level)}` : `The rule buys back if it ends a month above about ${money(level)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted">
            {close.length > 0 && (
              <p className="text-fg">
                Watch at month end: {close.map((row) => `${row.fund.symbol} (${signed(row.room ?? 0)})`).join(", ")} {close.length === 1 ? "is" : "are"} within 2% of the level the next check uses, so that check could turn the rule's reading to sell.
              </p>
            )}
            <p>
              This is the one buy and sell rule here that held up on these nine funds: hold each fund only while it is above its own ten-month average, checked once at month end. It fell less than holding everything, for a lower return. A stricter test on a hundred years of US stocks could not tell its smaller falls apart from simply holding less stock, so read it as a way of holding less in bad stretches, not as an edge. Tested again on markets this site had never used (foreign stocks, commodities and long Treasuries, back to 1938), it was again not shown to beat holding less, and choosing among 34 rules by their past record did no better. Each level is the average of the last nine month-end closes, so it is fixed until the check and moves at each month end. The same for everyone who opens this page; it does not know what you own or can afford to lose.
            </p>
          </div>
        </>
      )}

      <div className="grid gap-px border-t border-border bg-border sm:grid-cols-3">
        <button type="button" onClick={() => onGo("works")} className="bg-surface px-4 py-3 text-left hover:bg-surface-2">
          <p className="text-[11px] uppercase tracking-wider text-muted">Single stocks and coins</p>
          <p className="mt-1 text-sm">No tested buy or sell point</p>
          <p className="mt-0.5 text-xs text-muted">Every stock-picking rule tried here failed once failed companies were counted. A chart shows where a stock stands; nothing here says when to buy it. See what was tried →</p>
        </button>
        <button type="button" onClick={() => onGo("bets")} className="bg-surface px-4 py-3 text-left hover:bg-surface-2">
          <p className="text-[11px] uppercase tracking-wider text-muted">Kalshi and Polymarket</p>
          <p className="mt-1 text-sm">A prediction on every bet, and prices that disagree</p>
          <p className="mt-0.5 text-xs text-muted">The same bet priced differently on the two exchanges, with how many dollars each gap can lock in. {betsBacktest.paid.length === 0 ? "Buying the favourite did not pay in a test here." : ""} Open the list →</p>
        </button>
        <button type="button" onClick={() => onGo("holdings")} className="bg-surface px-4 py-3 text-left hover:bg-surface-2">
          <p className="text-[11px] uppercase tracking-wider text-muted">What you hold</p>
          <p className="mt-1 text-sm">Each holding against its line</p>
          <p className="mt-0.5 text-xs text-muted">Add what you own and the page shows where each stands and the price at which its trend reading would flip. Open holdings →</p>
        </button>
      </div>
    </section>
  );
}
