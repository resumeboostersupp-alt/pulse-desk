// etherscan1 (2026-12-20): Ethereum gas, supply and burn, and the day's large USDT and USDC mints and burns, read from
// Etherscan's kept copies. Shown on the Crypto tab (beside the Bitcoin network) and on the ETH coin page. With no key
// saved it shows nothing (or the caller's fallback); Data status names the key. Context only: in no score, no BUY.
import type { ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Block, SourceLine, fixed, useFeed, when } from "@/components/feed-bits";
import { Panel } from "@/components/feed-panel";
import { loadEtherscanView, type EtherscanView } from "@/lib/etherscan.functions";
import { expectedCadenceMs } from "@/lib/feed-classes";
import { ES_CREDIT, ES_PAGE } from "@/lib/etherscan/parse";

const gwei = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x < 10 ? x.toFixed(2) : x.toFixed(0)} gwei`);
const eth = (x: number | null | undefined, digits = 0) => (x == null || !Number.isFinite(x) ? "–" : `${x.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })} ETH`);
const musd = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : `$${(x / 1e6).toFixed(x >= 1e8 ? 0 : 1)}M`);

function useEtherscan(): EtherscanView | null | undefined {
  const read = useServerFn(loadEtherscanView);
  return useFeed<EtherscanView>(read, 10 * 60_000);
}
const hasData = (v: EtherscanView | null | undefined): v is EtherscanView => !!v && (!!v.chain.data || !!v.stables.data);

/** The ETH coin page: the readings, or the caller's fallback while there are none (no key saved, nothing read yet). */
export function EthereumChain({ fallback = null }: { fallback?: ReactNode }) {
  const v = useEtherscan();
  return hasData(v) ? <ChainBody v={v} /> : <>{fallback}</>;
}

/** The Crypto tab: its own panel beside the Bitcoin one, shown only once something has been read. */
export function EthereumPanel() {
  const v = useEtherscan();
  if (!hasData(v)) return null;
  return (
    <Panel title="Ethereum: gas, burn and stablecoin mints" intro="What a transaction costs now, how much Ether is burnt, and the dollars of USDT and USDC issued or redeemed on Ethereum in the last day.">
      <ChainBody v={v} />
    </Panel>
  );
}

function ChainBody({ v }: { v: EtherscanView }) {
  const c = v.chain.data;
  const s = v.stables.data;
  return (
    <div className="space-y-3">
      {c ? (
        <Block title="Ethereum: gas, supply and burn">
          {c.gas ? (
            <p className="text-sm">
              Priority gas: safe <span className="font-mono">{gwei(c.gas.safe)}</span>, standard <span className="font-mono">{gwei(c.gas.propose)}</span>, fast <span className="font-mono">{gwei(c.gas.fast)}</span>
              {c.gas.baseFee != null ? <span className="text-xs text-muted">; base fee {gwei(c.gas.baseFee)}</span> : null}.
            </p>
          ) : null}
          {c.supply ? (
            <p className="text-sm">
              Supply <span className="font-mono">{eth(c.supply.supplyEth)}</span>; burnt since EIP-1559 <span className="font-mono">{eth(c.supply.burntEth)}</span>.
              {c.day ? <> Over the last {fixed(c.day.hours, 0)} hours: <span className="font-mono">{eth(c.day.burntEth, 1)}</span> burnt, supply {c.day.netEth >= 0 ? "up" : "down"} <span className="font-mono">{eth(Math.abs(c.day.netEth), 1)}</span>.</> : <span className="text-xs text-muted"> The day&apos;s burn shows after a day of reads.</span>}
            </p>
          ) : null}
          <SourceLine source={ES_CREDIT} href={ES_PAGE} readAt={v.chain.readAt} every={expectedCadenceMs("feed:s5-etherscan-chain")} note={v.chain.note} />
        </Block>
      ) : null}
      {s ? (
        <Block title="Stablecoins minted and burnt on Ethereum, last 24 hours">
          <ul className="space-y-0.5 text-sm">
            {s.coins.map((k) => (
              <li key={k.coin}>
                {k.coin}: minted <span className="font-mono">{musd(k.minted)}</span> ({k.mints}), burnt <span className="font-mono">{musd(k.burnt)}</span> ({k.burns}), net <span className={`font-mono ${k.net > 0 ? "text-up" : k.net < 0 ? "text-down" : ""}`}>{k.net < 0 ? "−" : "+"}{musd(Math.abs(k.net))}</span>
                {!k.full ? <span className="text-xs text-muted"> (at least: a page of 1,000 was full)</span> : null}
              </li>
            ))}
          </ul>
          {s.large.length ? (
            <ul className="mt-1 space-y-0.5 text-xs">
              {s.large.map((e) => (
                <li key={`${e.tx}-${e.side}`}>
                  <span className="font-mono">{musd(e.usd)}</span> {e.coin} {e.side === "mint" ? "minted" : "burnt"} {when(e.at)} <a className="underline underline-offset-2" href={`${ES_PAGE}/tx/${e.tx}`} target="_blank" rel="noreferrer">tx</a>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-xs text-muted">None of $1M or more.</p>}
          <p className="mt-1 text-xs text-muted">Ethereum only: USDT and USDC also live on other chains. A mint is new coins issued against deposits; a burn is coins redeemed.</p>
          <SourceLine source={ES_CREDIT} href={ES_PAGE} readAt={v.stables.readAt} every={expectedCadenceMs("feed:s5-etherscan-stables")} note={v.stables.note} />
        </Block>
      ) : null}
    </div>
  );
}
