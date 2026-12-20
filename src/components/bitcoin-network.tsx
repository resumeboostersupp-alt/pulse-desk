import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, pct, tone, usd, useFeed, when } from "@/components/feed-panel";
import { dollarPrice } from "@/lib/display-text";
import { Fold } from "@/components/ui/fold";
import { loadBitcoinPanelView } from "@/lib/bitcoin-network.functions";
import { CM_CREDIT, CM_PAGE, mvrvWords, type CmSummary } from "@/lib/outside/coinmetrics";
import { onchainHistory } from "@/lib/onchain-history-results";
import { EthereumPanel } from "@/components/etherscan-readings";

// The registered history test of these two readings (2026-12-19-sources2-onchain-history), read from its results file.
const onchainTested =
  (onchainHistory.verdict as string) === "PASS"
    ? `Tested on 2011-2026 history (${onchainHistory.registerId}): ${onchainHistory.headline}`
    : `No tested edge: on 2011-2026 history neither the net flow nor MVRV ranked the next 30 days' price on both periods (${onchainHistory.registerId}); context only, in no score.`;

const ehs = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x / 1e18).toFixed(0)} EH/s`);
const coins = (x: number | null | undefined, sym: string) => (x == null || !Number.isFinite(x) ? "–" : `${(x / 1e6).toFixed(2)}M ${sym}`);
const ratio = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x.toFixed(2));
const sat = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x} sat/vB`);

/** Crypto tab: US spot Bitcoin ETF flows (TFTC, CC BY 4.0) and the Bitcoin network (mempool.space). Context only. */
export function BitcoinNetwork() {
  const read = useServerFn(loadBitcoinPanelView);
  const v = useFeed(read);
  const f = <K extends "flows" | "network">(k: K) => (v === undefined ? undefined : v === null ? null : v[k]);
  const onchain = v === undefined ? undefined : v === null ? null : (v.onchain ?? null);
  const row = (c: CmSummary | null) =>
    c == null
      ? null
      : [
          c.asset === "BTC" ? "Bitcoin" : "Ether",
          day(c.day),
          <span className={tone(c.netOff7)}>{usd(c.netOff7)}</span>,
          <span className={tone(c.netOff30)}>{usd(c.netOff30)}</span>,
          <>{coins(c.exSupply, c.asset)} ({pct(c.exSupplyShare, 1, false)}), {pct(c.exSupplyChange30)}</>,
          <span title={mvrvWords(c.mvrv)}>{ratio(c.mvrv)} (a month ago {ratio(c.mvrvMonthAgo)})</span>,
          <span className={tone(c.activeChange)}>{pct(c.activeChange)}</span>,
        ];
  return (
    <>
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

      <FeedBlock title="On-chain: coins on and off exchanges, and price against holders' cost" feed={onchain} href={CM_PAGE} extra={<p className="mt-1 text-xs text-muted">{onchainTested} {CM_CREDIT}</p>}>
        {(d) => (
          <>
            <Table
              head={["Coin", "Day", "Net off exchanges, 7 days", "30 days", "On exchanges (share), 30-day change", "MVRV", "Active addresses vs a month before"]}
              min={640}
              rows={[row(d.btc), row(d.eth)].filter((r): r is NonNullable<typeof r> => r != null)}
            />
            <p className="mt-1 text-xs text-muted">Positive net = more dollars of coin left exchanges than arrived. MVRV is market value over what every coin last moved at: 1.0 = price at holders' average cost{d.btc ? `; bitcoin's is ${mvrvWords(d.btc.mvrv)}` : ""}.</p>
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
    {/* etherscan1 (2026-12-20): Etherscan's Ethereum readings, shown only once its key is saved and read. */}
    <EthereumPanel />
    </>
  );
}
