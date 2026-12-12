import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, pct, tone, usd, useFeed, when } from "@/components/feed-panel";
import { dollarPrice } from "@/lib/display-text";
import { Fold } from "@/components/ui/fold";
import { loadBitcoinPanelView } from "@/lib/bitcoin-network.functions";

const ehs = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x / 1e18).toFixed(0)} EH/s`);
const sat = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x} sat/vB`);

/** Crypto tab: US spot Bitcoin ETF flows (TFTC, CC BY 4.0) and the Bitcoin network (mempool.space). Context only. */
export function BitcoinNetwork() {
  const read = useServerFn(loadBitcoinPanelView);
  const v = useFeed(read);
  const f = <K extends "flows" | "network">(k: K) => (v === undefined ? undefined : v === null ? null : v[k]);
  return (
    <Panel title="Bitcoin: fund flows and the network" intro="Money into and out of the US spot Bitcoin funds each day, and the state of the Bitcoin network: what a transaction costs, the next difficulty change and the computing power securing it.">
      <FeedBlock
        title="US spot Bitcoin fund flows"
        feed={f("flows")}
        href="https://www.tftc.io/bitcoin-etf-flows"
        extra={v?.flows.data ? <p className="mt-1 text-xs text-muted">{v.flows.data.attribution}</p> : <p className="mt-1 text-xs text-muted">Data: The Commoner Bitcoin ETF Tracker by TFTC, tftc.io/bitcoin-etf-flows, licensed CC BY 4.0.</p>}
      >
        {(d) => (
          <>
            <p className="text-sm">
              Latest day {day(d.days[0]?.date)}: <span className={`font-semibold ${tone(d.days[0]?.net)}`}>{usd(d.days[0]?.net)}</span>. Last 5 days <span className={tone(d.sum5)}>{usd(d.sum5)}</span>, last 20 days <span className={tone(d.sum20)}>{usd(d.sum20)}</span>, since the funds opened in January 2024 <span className={tone(d.sinceLaunch)}>{usd(d.sinceLaunch)}</span>.
              {d.days[0]?.assets != null && <> Funds hold {usd(d.days[0].assets)} in all.</>}
            </p>
            <Fold summary="Day by day, with the largest funds" hint={`${d.days.length} days, newest first`} className="mt-2" inset>
              <div className="px-3 pb-2">
                <Table
                  head={["Day", "Net flow", "Bitcoin price", "Largest moves"]}
                  min={560}
                  rows={d.days.map((x) => [day(x.date), <span className={tone(x.net)}>{usd(x.net)}</span>, dollarPrice(x.btc), x.funds.slice(0, 3).map((g) => `${g.fund} ${usd(g.usd)}`).join(", ") || "–"])}
                />
              </div>
            </Fold>
            <p className="mt-1 text-xs text-muted">Flows are reported after the US market closes and follow the price as much as they lead it. Updated through {day(d.updatedThrough)}.</p>
          </>
        )}
      </FeedBlock>

      <FeedBlock title="The Bitcoin network" feed={f("network")} href="https://mempool.space">
        {(d) => (
          <ul className="space-y-1 text-sm">
            <li>
              Fees to be picked up: next block {sat(d.fees?.fastest)}, within half an hour {sat(d.fees?.halfHour)}, within an hour {sat(d.fees?.hour)}, cheapest {sat(d.fees?.economy)}.
            </li>
            <li>
              Difficulty period {pct(d.difficulty?.progress, 0, false)} done, {num(d.difficulty?.remainingBlocks)} blocks to go (about {when(d.difficulty?.retargetAt)}); expected change <span className={tone(d.difficulty?.change)}>{pct(d.difficulty?.change)}</span>, last change <span className={tone(d.difficulty?.previousChange)}>{pct(d.difficulty?.previousChange)}</span>.
            </li>
            <li>
              Hashrate {ehs(d.hashrate?.current)}, <span className={tone(d.hashrate?.change)}>{pct(d.hashrate?.change)}</span> on a month ago ({ehs(d.hashrate?.monthAgo)}).
            </li>
          </ul>
        )}
      </FeedBlock>
    </Panel>
  );
}
