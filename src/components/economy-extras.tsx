import { useServerFn } from "@tanstack/react-start";
import { fmtSigned } from "@/components/ui/format";
import { FeedBlock, Panel, day, num, tone, usd, useFeed } from "@/components/feed-panel";
import { loadEconomyExtrasView } from "@/lib/economy-extras.functions";
import { CARTS_PAGE, NFCI_PAGE, type CartsCell } from "@/lib/outside/chicago-fed";
import { FXS_PAGE } from "@/lib/outside/nyfed-swaps";
import { EIA_WEEKLY } from "@/lib/outside/eia-weekly";
import { NYFED_TERMS } from "@/lib/outside/rates-feeds";
import { ChicagoFedLabour } from "@/components/src1-readings";

type Key = "chicago" | "swaps" | "eia";

const idx = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x, 2));
const mom = (c: CartsCell | undefined) => (c == null || c.value == null || !Number.isFinite(c.value) ? "–" : `${fmtSigned(c.value, 1, "%")}${c.projected ? "*" : ""}`);

/** Economy tab: Chicago Fed NFCI and CARTS, New York Fed swap lines, EIA weekly gas storage and refinery use. Context only. */
export function EconomyExtras() {
  const read = useServerFn(loadEconomyExtrasView);
  const v = useFeed(read);
  const f = <K extends Key>(k: K) => (v === undefined ? undefined : v === null ? null : v[k]);
  return (
    <Panel title="Financial conditions, retail spending, swap lines and energy stocks" intro="Weekly readings from the Chicago Fed, the New York Fed and the Energy Information Administration.">
      <FeedBlock title="Chicago Fed: financial conditions and retail sales" feed={f("chicago")} href={NFCI_PAGE}>
        {(d) => (
          <div className="space-y-3 text-sm">
            {d.nfci ? (
              <div>
                <p>
                  Financial conditions index (NFCI), week to {day(d.nfci.latest.date)}: <span className="font-mono font-semibold">{idx(d.nfci.latest.nfci)}</span>. A week earlier {idx(d.nfci.weekAgo?.nfci)}, four weeks earlier {idx(d.nfci.monthAgo?.nfci)}, a year earlier {idx(d.nfci.yearAgo?.nfci)}.
                </p>
                <p className="mt-0.5">
                  Adjusted for the state of the economy (ANFCI): <span className="font-mono">{idx(d.nfci.latest.anfci)}</span>. Range over the last year {idx(d.nfci.lowYear)} to {idx(d.nfci.highYear)}.
                </p>
                <p className="mt-0.5 text-xs text-muted">Zero is the average since 1971. Below zero, money is easier to raise than usual; above zero, harder.</p>
              </div>
            ) : (
              <p className="text-muted">Financial conditions index: –</p>
            )}
            {d.carts ? (
              <div>
                <p className="font-medium">
                  Retail and food services sales, excluding cars (change on the month){" "}
                  <a className="text-xs font-normal underline underline-offset-2" href={CARTS_PAGE} target="_blank" rel="noreferrer">CARTS</a>
                </p>
                <ul className="mt-1 space-y-0.5">
                  {d.carts.months.map((m) => (
                    <li key={m.label} className="flex flex-wrap gap-x-3">
                      <span className="w-16 text-muted">{m.label}</span>
                      <span className={`font-mono ${tone(m.nominal.value)}`}>{mom(m.nominal)}</span>
                      <span className="text-muted">after prices: <span className={`font-mono ${tone(m.real.value)}`}>{mom(m.real)}</span></span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-muted">* is the Chicago Fed's own estimate from weekly spending data; figures without * are the Census Bureau's published change.</p>
              </div>
            ) : (
              <p className="text-muted">Retail sales estimate: –</p>
            )}
          </div>
        )}
      </FeedBlock>

      <FeedBlock title="Fed swap lines with other central banks" feed={f("swaps")} href={FXS_PAGE} extra={<p className="mt-1 text-xs text-muted">{NYFED_TERMS}</p>}>
        {(d) => (
          <div className="space-y-1 text-sm">
            <p>
              Latest operations ({day(d.latestTrade)}): <span className="font-mono">{usd(d.latestTotal)}</span> in all. Still lent out today: <span className="font-mono">{usd(d.outstanding)}</span>.
            </p>
            <ul className="space-y-0.5">
              {d.latest.map((o, i) => (
                <li key={i} className="break-words">
                  {o.counterparty}: <span className="font-mono">{usd(o.amountUsd)}</span> for {num(o.termDays)} days at {o.rate == null ? "–" : `${o.rate.toFixed(2)}%`}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">Dollars the Fed lends other central banks, which pass them on to their own banks. Small weekly amounts are routine; a jump is a sign of dollar strain abroad.</p>
          </div>
        )}
      </FeedBlock>

      <FeedBlock title="Gas in storage and refinery use (weekly)" feed={f("eia")} href={EIA_WEEKLY.storage.page}>
        {(d) => (
          <ul className="space-y-1 text-sm">
            {d.map((s) => {
              const def = EIA_WEEKLY[s.id];
              const fmt = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : def.unit === "%" ? `${x.toFixed(1)}%` : `${num(x)} ${def.unit}`);
              const chg = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : def.unit === "%" ? fmtSigned(x, 1, " points") : `${x > 0 ? "+" : x < 0 && num(Math.abs(x)) !== num(0) ? "−" : ""}${num(Math.abs(x))} ${def.unit}`);
              return (
                <li key={s.id} className="break-words">
                  {def.name}, week to {day(s.latest.period)}: <span className="font-mono font-semibold">{fmt(s.latest.value)}</span> (<span className={tone(s.change)}>{chg(s.change)}</span> on the week; a year earlier {fmt(s.yearAgo?.value)}).
                </li>
              );
            })}
          </ul>
        )}
      </FeedBlock>
      <ChicagoFedLabour />
    </Panel>
  );
}
