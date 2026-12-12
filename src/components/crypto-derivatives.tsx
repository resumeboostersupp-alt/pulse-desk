import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, num, pct, tone, usd, useFeed } from "@/components/feed-panel";
import { loadCryptoDerivativesView, type CryptoDerivatives as CryptoDerivativesData } from "@/lib/crypto-derivatives.functions";
import { OpenInterestBlocks } from "@/components/sources3-panels";
import { fmtSigned } from "@/components/ui/format";
import { dollarPrice } from "@/lib/display-text";

const vol = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x.toFixed(1)}%`);
/** Funding on an 8-hour footing, shown in hundredths of a percent with a plain sign. */
const fund = (x: number | null | undefined) => pct(x, 4);

/** Crypto tab: volatility, funding and positioning from six derivatives venues. Context only. */
export function CryptoDerivatives() {
  const read = useServerFn(loadCryptoDerivativesView);
  const v = useFeed(read);
  const f = <K extends keyof CryptoDerivativesData>(k: K): CryptoDerivativesData[K] | null | undefined => (v === undefined ? undefined : v === null ? null : v[k]);
  return (
    <Panel
      title="Crypto derivatives: swing, funding and positioning"
      intro="What Bitcoin and Ether futures and options traders are paying and how they are leaning, from six venues. Funding is what holders of bets on a rise pay holders of bets on a fall; it is shown per 8 hours so venues can be compared. A positive figure means the rising side pays."
    >
      <FeedBlock title="Deribit: expected and actual swing, and funding" feed={f("deribit")} href="https://www.deribit.com/statistics/BTC/volatility-index">
        {(rows) => (
          <Table
            head={["Coin", "DVOL (options' yearly swing)", "30 days ago", "30-day low–high", "Swing the price made", "Options over actual", "Funding per 8h", "24h average"]}
            min={760}
            rows={rows.map((r) => [
              r.coin, vol(r.dvol), vol(r.dvol30dAgo), `${vol(r.dvolLow)}–${vol(r.dvolHigh)}`, vol(r.realised),
              <span className={tone(r.premium)}>{r.premium == null ? "–" : fmtSigned(r.premium, 1, " pts")}</span>,
              <span className={tone(r.funding8h)}>{fund(r.funding8h)}</span>, <span className={tone(r.funding8hDay)}>{fund(r.funding8hDay)}</span>,
            ])}
          />
        )}
      </FeedBlock>

      <FeedBlock title="Funding across venues (Hyperliquid, Binance, Bybit)" feed={f("funding")} href="https://app.hyperliquid.xyz/fundingComparison">
        {(d) => (
          <>
            <Table
              head={["Coin", "Hyperliquid", "Binance", "Bybit", "Widest gap"]}
              rows={d.focus.map((c) => {
                const at = (venue: string) => c.venues.find((x) => x.venue === venue)?.rate8h ?? null;
                return [c.coin, <span className={tone(at("Hyperliquid"))}>{fund(at("Hyperliquid"))}</span>, <span className={tone(at("Binance"))}>{fund(at("Binance"))}</span>, <span className={tone(at("Bybit"))}>{fund(at("Bybit"))}</span>, fund(c.spread)];
              })}
            />
            <p className="mt-1 text-xs text-muted">
              Next predicted funding, as Hyperliquid reports it for all three venues ({num(d.coins)} coins listed). On {num(d.allPositive)} coins every venue's rising side pays; on {num(d.allNegative)} every venue's falling side pays. Binance and Bybit figures come through Hyperliquid; the site does not ask those exchanges.
            </p>
          </>
        )}
      </FeedBlock>

      <FeedBlock title="OKX: accounts, taker flow and open bets" feed={f("okx")} href="https://www.okx.com/trading-data">
        {(rows) => (
          <>
            <Table
              head={["Coin", "Accounts long per short", "A week before", "Taker buys share", "Taker volume", "Open bets", "A week before"]}
              min={700}
              rows={rows.map((r) => [r.coin, num(r.ratio, 2), num(r.ratioWeekAgo, 2), pct(r.takerBuyShare, 1, false), usd(r.takerVolume), usd(r.openInterest), usd(r.openInterestWeekAgo)])}
            />
            <p className="mt-1 text-xs text-muted">Daily figures; OKX's day starts at midnight Hong Kong time and the newest day ({rows[0]?.day ?? "–"}) is still running. Accounts are counted, not money.</p>
          </>
        )}
      </FeedBlock>

      <FeedBlock title="Kraken Futures perpetuals" feed={f("kraken")} href="https://futures.kraken.com">
        {(d) => (
          <>
            <Table
              head={["Coin", "Mark price", "24h change", "Open bets", "24h traded", "Funding per 8h", "Predicted next"]}
              min={680}
              rows={d.perps.map((p) => [p.coin, dollarPrice(p.mark), <span className={tone(p.change24h)}>{pct(p.change24h)}</span>, usd(p.openInterestUsd), usd(p.volumeUsd24h), <span className={tone(p.funding8h)}>{fund(p.funding8h)}</span>, fund(p.predicted8h)])}
            />
            <p className="mt-1 text-xs text-muted">Bitcoin perpetual funding per 8 hours, averaged: last day {fund(d.btcFundingDay)}, last week {fund(d.btcFundingWeek)}.</p>
          </>
        )}
      </FeedBlock>

      <FeedBlock title="Bybit: open bets and account split" feed={f("bybit")} href="https://www.bybit.com/data/basic/linear/open-interest">
        {(rows) => (
          <Table
            head={["Coin", "Open bets (coins)", "A week before", "Accounts long", "A week before"]}
            rows={rows.map((r) => [r.coin, num(r.openInterest), num(r.openInterestWeekAgo), pct(r.buyShare, 1, false), pct(r.buyShareWeekAgo, 1, false)])}
          />
        )}
      </FeedBlock>

      <FeedBlock title="Bitfinex margin longs and shorts" feed={f("bitfinex")} href="https://www.bitfinex.com/stats">
        {(rows) => (
          <Table
            head={["Coin", "Margin longs (coins)", "24h change", "Margin shorts (coins)", "24h change", "Longs' share"]}
            min={620}
            rows={rows.map((r) => [
              r.coin, num(r.longs), <span className={tone(r.longs != null && r.longsDayAgo ? r.longs / r.longsDayAgo - 1 : null)}>{pct(r.longs != null && r.longsDayAgo ? r.longs / r.longsDayAgo - 1 : null)}</span>,
              num(r.shorts), <span className={tone(r.shorts != null && r.shortsDayAgo ? r.shorts / r.shortsDayAgo - 1 : null)}>{pct(r.shorts != null && r.shortsDayAgo ? r.shorts / r.shortsDayAgo - 1 : null)}</span>,
              pct(r.longShare, 1, false),
            ])}
          />
        )}
      </FeedBlock>
      <OpenInterestBlocks />
    </Panel>
  );
}
