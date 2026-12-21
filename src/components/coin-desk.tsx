import { useEffect, useState, type ReactNode } from "react";
import { EthereumChain } from "@/components/etherscan-readings";
import { useServerFn } from "@tanstack/react-start";
import { Area, Bar, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { day, num, pct, tone, usd, when } from "@/components/feed-panel";
import { loadCoinDeskView, loadCoinExtrasView, type CoinDeskView } from "@/lib/coin-desk.functions";
import type { CoinExtra } from "@/lib/coin-desk";
import { cvd, meanFunding, oiChange, oiReference, coinOf, fundingIntervalHours, fundingPerYear, okxDay } from "@/lib/coin-flow";
import { ETF_TEXT, UNLOCKS_TEXT, coinChipText, noneKnownText, TABLE_CHECKED, type CoinCatalyst } from "@/lib/coin-catalysts";
import { FORWARD_ID, JUDGE_DAY, flowLabel } from "@/lib/coin-flow-forward";
import type { FeedView } from "@/lib/feed-cache.server";
import { fmtPct, fmtSigned } from "@/components/ui/format";

// The coin page (owner 2026-12-06: crypto pages built for crypto, not stocks): order flow, supply and demand, tech and
// derivatives catalysts and the network, with a source and a read time on every figure and "–" when missing. Nothing
// here is a forecast or advice; order flow stays "Untested" until register 2026-12-07-crypto-orderflow-forward passes.

const DASH = "–";
const CONTEXT = "Untested — shown as context, not used in any score.";

// One read per coin shared by the coin page's cards and its price chart, kept for a minute in the browser.
const memo = new Map<string, { at: number; p: Promise<CoinDeskView | null> }>();

export function useCoinDesk(id: string | null | undefined): CoinDeskView | null | undefined {
  const read = useServerFn(loadCoinDeskView);
  const coin = coinOf(id);
  const [v, setV] = useState<CoinDeskView | null | undefined>(undefined);
  useEffect(() => {
    if (!coin) {
      setV(null);
      return;
    }
    let alive = true;
    const go = () => {
      let hit = memo.get(coin);
      if (!hit || Date.now() - hit.at > 60_000) {
        hit = { at: Date.now(), p: read({ data: { id: coin } }).catch(() => null) };
        memo.set(coin, hit);
      }
      hit.p.then((x) => alive && setV((old) => x ?? old ?? null));
    };
    setV(undefined);
    go();
    const t = setInterval(go, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [read, coin]);
  return v;
}

function Src({ feed, href, name }: { feed: FeedView<unknown> | null | undefined; href?: string; name?: string }) {
  const label = name ?? feed?.source ?? DASH;
  return (
    <span className="text-[11px] text-muted">
      Source: {href ? <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{label}</a> : label}
      {feed?.readAt ? ` · read ${when(feed.readAt)}` : feed ? " · not read yet" : ""}
      {feed?.note ? ` · ${feed.note}` : ""}
      {feed?.off ? ` · ${feed.off}` : ""}
    </span>
  );
}

function Card({ title, eyebrow, children }: { title: string; eyebrow?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        {eyebrow && <p className="text-[11px] uppercase tracking-wider text-muted">{eyebrow}</p>}
        <h2 className="text-base font-semibold">{title}</h2>
      </div>
      <div className="space-y-4 px-4 py-3">{children}</div>
    </section>
  );
}

/** A label, a figure and its source line, in a grid cell. */
function Fig({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0 bg-surface px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wider text-muted">{label}</dt>
      <dd className="font-mono text-sm">{value}</dd>
      {note && <dd className="text-[11px] text-muted">{note}</dd>}
    </div>
  );
}
const Grid = ({ children }: { children: ReactNode }) => <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs min-[400px]:grid-cols-2 lg:grid-cols-3">{children}</dl>;

const coins = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? DASH : x >= 1e9 ? `${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : num(x, d));
const fund = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : fmtPct(x, 4));
/** An OKX daily row's day (OKX days start 16:00 UTC the day before): "Nov 7". */
const okxDayLabel = (t: number) => new Date(`${okxDay(t)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const hourLabel = (t: number) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", timeZone: "UTC" });

/** The coin page's cards, in the order a crypto trader reads them. */
export function CoinDesk({ id, name }: { id: string; name: string }) {
  const v = useCoinDesk(id);
  if (v === undefined) return <p className="text-sm text-muted">Reading order flow, supply and catalysts…</p>;
  if (v === null) return <p className="text-sm text-muted">{DASH} The coin figures could not be read just now.</p>;
  return (
    <div className="space-y-4">
      <OrderFlowCard v={v} name={name} />
      <SupplyDemandCard v={v} />
      <CoinCatalystsCard v={v} />
      <NetworkCard v={v} />
    </div>
  );
}

function OrderFlowCard({ v, name }: { v: CoinDeskView; name: string }) {
  const label = flowLabel(v.forward?.verdicts ?? []);
  const tape = v.tape.data?.tape ?? null;
  const book = v.tape.data?.book ?? null;
  const hours = v.history.data?.hours ?? [];
  const series = cvd(hours.filter((h) => Date.parse(v.today) - h.t < 8 * 86400_000)).map((x) => ({ ...x, label: hourLabel(x.t) }));
  const depth = book?.depth.map((d) => ({ pct: d.pct, bid: d.bidUsd, ask: d.askUsd })) ?? [];
  return (
    <Card title={`${name}: buy and sell order flow`} eyebrow="Order flow">
      <p className="text-xs text-muted">Who is hitting whom: buyers lifting offers against sellers hitting bids, and how much is resting near the price. {label}</p>

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-sm font-medium">Cumulative volume delta, hourly (OKX spot takers, last 7 days)</h3>
          <Src feed={v.history} href="https://www.okx.com/trading-data" />
        </div>
        {series.length ? (
          <div className="mt-2 h-40 w-full" aria-label="Cumulative volume delta">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} minTickGap={40} />
                <YAxis yAxisId="d" hide domain={["auto", "auto"]} />
                <YAxis yAxisId="c" orientation="right" width={52} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(x: number) => coins(Math.abs(x)).replace(/^/, x < 0 ? "−" : "")} />
                <Tooltip formatter={(x: number, k: string) => [`${x >= 0 ? "+" : "−"}${coins(Math.abs(x), 1)} ${v.coin}`, k === "cvd" ? "Running delta" : "Hour's delta"]} labelFormatter={(t: number) => `${hourLabel(t)} UTC`} contentStyle={{ fontSize: 11 }} />
                <ReferenceLine yAxisId="c" y={0} stroke="var(--color-border)" />
                <Bar yAxisId="d" dataKey="delta" isAnimationActive={false} fill="var(--color-muted)" opacity={0.35} />
                <Line yAxisId="c" dataKey="cvd" stroke="var(--color-primary)" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="mt-1 text-sm text-muted">{DASH} OKX gave no hourly taker volume for {v.coin} (it lists only coins it trades).</p>
        )}
        <p className="mt-1 text-[11px] text-muted">Each bar is one hour's taker buying minus selling in {v.coin}; the line is the running total from the left edge. One venue (OKX spot); the newest hour is still running.</p>
      </div>

      <Grid>
        <Fig label="Book imbalance within 1%" value={<span className={tone(book?.imbalance1)}>{pct(book?.imbalance1)}</span>} note={book ? `bid ${usd(book.bid1)} · offered ${usd(book.ask1)}` : DASH} />
        <Fig label="Book imbalance within 2%" value={<span className={tone(book?.imbalance2)}>{pct(book?.imbalance2)}</span>} note={book ? `bid ${usd(book.bid2)} · offered ${usd(book.ask2)}` : DASH} />
        <Fig label="Spread" value={book ? `${book.spreadBps.toFixed(2)} bp` : DASH} note={book ? `${num(book.bestBid, book.mid < 10 ? 4 : 2)} / ${num(book.bestAsk, book.mid < 10 ? 4 : 2)}` : DASH} />
        <Fig label="Tape sample: taker buys vs sells" value={<span className={tone(tape?.imbalance)}>{pct(tape?.imbalance)}</span>} note={tape ? `last ${num(tape.trades)} trades over ${num(tape.seconds)} s: bought ${usd(tape.buyUsd)}, sold ${usd(tape.sellUsd)}` : DASH} />
        <Fig label="Taker buys vs sells, last 24 h (OKX)" value={<OkxDay v={v} />} note="completed hours only" />
        <Fig label="Large trades in the sample" value={tape ? `${tape.large.length}` : DASH} note={`$250k or more; $1M+ marked whale`} />
      </Grid>
      <Src feed={v.tape} href={`https://exchange.coinbase.com/trade/${v.coin}-USD`} />

      {depth.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">Depth: dollars resting within 0.1% to 2% of the mid (Coinbase)</h3>
          <div className="mt-2 h-36 w-full" aria-label="Order book depth">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={depth} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <XAxis dataKey="pct" tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => `${x.toFixed(1)}%`} />
                <YAxis orientation="right" width={52} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(x: number) => usd(x)} />
                <Tooltip formatter={(x: number, k: string) => [usd(x), k === "bid" ? "Bids below" : "Offers above"]} labelFormatter={(x: number) => `within ${x.toFixed(1)}% of the mid`} contentStyle={{ fontSize: 11 }} />
                <Area dataKey="bid" stroke="var(--color-up)" fill="var(--color-up)" fillOpacity={0.15} isAnimationActive={false} />
                <Area dataKey="ask" stroke="var(--color-down)" fill="var(--color-down)" fillOpacity={0.15} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[11px] text-muted">Green: bids below the mid; red: offers above, both added up as the distance grows. One venue; resting orders can be pulled at any moment.</p>
        </div>
      )}

      {tape && tape.large.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] text-left text-xs">
            <thead className="text-muted"><tr><th className="py-1 pr-2 font-normal">Time (UTC)</th><th className="py-1 pr-2 font-normal">Taker</th><th className="py-1 pr-2 text-right font-normal">Size</th><th className="py-1 text-right font-normal">Price</th></tr></thead>
            <tbody>
              {tape.large.map((t, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="py-1 pr-2 font-mono">{t.t.slice(11, 19)}</td>
                  <td className={`py-1 pr-2 ${t.taker === "buy" ? "text-up" : "text-down"}`}>{t.taker === "buy" ? "bought" : "sold"}{t.whale ? " · whale" : ""}</td>
                  <td className="py-1 pr-2 text-right font-mono">{usd(t.usd)}</td>
                  <td className="py-1 text-right font-mono">{num(t.price, t.price < 10 ? 4 : 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ForwardLine v={v} />
      <Fold summary="How order flow is read" hint="method" inset>
        <ul className="list-disc space-y-1 pl-5 text-xs">
          <li>Coinbase reports each trade with the side of the resting order; the site flips it, so "bought" means a buyer crossed the spread. The sample is Coinbase's last 1,000 trades, which for Bitcoin can be under a minute.</li>
          <li>Book imbalance = (dollars bid − dollars offered) / both, counting resting orders within 1% (or 2%) of the mid on Coinbase's level-2 book. Read at most once a minute per coin while the page is open.</li>
          <li>Cumulative volume delta adds up each hour's taker buying minus selling on OKX spot (its trading-statistics feed); the daily version is a pane on the price chart.</li>
          <li>Register {FORWARD_ID} asks, from 2026-12-07 and before any outcome, whether the last hour's taker imbalance and the 1% book imbalance tell the next 4 and 24 hours' direction of Bitcoin, Ether and Solana better than a coin flip and than the previous day's move (Brier score, judged {JUDGE_DAY}). Until it passes, every reading here is {CONTEXT.toLowerCase().replace(/\.$/, "")}.</li>
          <li>Not advice: nothing here says to buy, sell or how much.</li>
        </ul>
      </Fold>
    </Card>
  );
}

function OkxDay({ v }: { v: CoinDeskView }) {
  const x = v.extras.find((e) => e.label.startsWith("Volume delta"));
  return <>{x?.value.split(" (")[0] ?? DASH}</>;
}

function ForwardLine({ v }: { v: CoinDeskView }) {
  const f = v.forward;
  if (!f) return <p className="text-xs text-muted">Forward record {FORWARD_ID}: no hour written yet (it starts with the hour ending 2026-12-07 00:00 UTC).</p>;
  return (
    <p className="text-xs text-muted">
      Forward record {FORWARD_ID}: {num(f.written)} coin-hours written, {num(f.graded)} graded, {num(f.missed)} missed. {f.tallies.map((t, i) => `${t.h} hours: ${f.verdicts[i]}${t.hitRate != null ? `, direction right ${Math.round(t.hitRate * 100)}% of ${num(t.rows)}` : ""}`).join(" · ")}. Judged {JUDGE_DAY}; figures as of {when(f.at)}.
    </p>
  );
}

function SupplyDemandCard({ v }: { v: CoinDeskView }) {
  const s = v.supplyView;
  const h = v.history.data;
  const oiNow = h?.oi.at(-1) ?? null;
  const fundNow = h?.funding.at(-1) ?? null;
  const fund7 = h ? meanFunding(h.funding, Date.parse(v.tape.readAt ?? new Date().toISOString())) : null;
  // OKX settles some perpetuals every 8 hours and others every 4 or 1: the interval is read from the records' own times.
  const fundHours = h ? fundingIntervalHours(h.funding) : null;
  const oiNote = (days: number) => {
    const ref = h ? oiReference(h.oi, days) : null;
    return `${days} days ${pct(oiChange(h?.oi ?? [], days))}${ref ? ` (from ${okxDayLabel(ref.t)})` : ""}`;
  };
  const pos = v.positioning.data?.find((p) => p.coin === v.coin) ?? null;
  const liq = v.liq.data?.find((l) => l.coin === v.coin) ?? null;
  const basis = v.basis.data?.find((b) => b.coin === v.coin) ?? null;
  const near = basis?.curve.find((c) => c.annualised != null) ?? null;
  const st = v.stables.data;
  const etf = v.etf?.data ?? null;
  const d7 = v.funding7d.data?.[v.coin] ?? null;
  return (
    <Card title="Supply and demand" eyebrow="Coins, money and leverage">
      <div>
        <h3 className="mb-1 text-sm font-medium">Supply</h3>
        <Grid>
          <Fig label="In circulation" value={`${coins(s.circulating)} ${v.coin}`} note={s.max != null ? `of a cap of ${coins(s.max)}` : "no fixed cap (or none reported)"} />
          <Fig label="Issued so far" value={pct(s.issuedShare, 2, false)} note="circulating / cap" />
          <Fig label="New supply a year" value={pct(s.inflation, 2, false)} note={s.inflationNote} />
          <Fig label="Token unlocks ahead" value={DASH} note="paid data only" />
          <Fig label="Coinbase share of volume" value={pct(s.coinbaseShare, 1, false)} note="Coinbase 24 h / all venues (CoinGecko)" />
        </Grid>
        <Src feed={v.supply} href={`https://www.coingecko.com/en/coins/${v.supply.data?.[v.coin.toLowerCase()]?.id ?? ""}`} name="CoinGecko (Data provided by CoinGecko)" />
      </div>

      <div>
        <h3 className="mb-1 text-sm font-medium">Money coming in</h3>
        <Grid>
          <Fig label="Dollar stablecoins, 7 days" value={<span className={tone(st?.change7d)}>{st?.change7d != null ? fmtSigned(st.change7d, 1, "%") : DASH}</span>} note={st ? `${usd(st.total)} in all; 30 days ${st.change30d != null ? fmtSigned(st.change30d, 1, "%") : DASH}` : DASH} />
          {v.coin === "BTC" ? (
            <Fig label="US spot ETF flows, 5 days" value={<span className={tone(etf?.sum5)}>{usd(etf?.sum5)}</span>} note={etf ? `20 days ${usd(etf.sum20)} · through ${day(etf.updatedThrough)}` : DASH} />
          ) : (
            <Fig label="Spot ETF flows" value={DASH} note={v.coin === "ETH" ? "no free Ether fund-flow source is read" : "no US spot fund for this coin is tracked"} />
          )}
        </Grid>
        <div className="flex flex-col gap-0.5">
          <Src feed={v.stables} href="https://defillama.com/stablecoins" name="DefiLlama (Data: DefiLlama.)" />
          {v.etf && <Src feed={v.etf} href="https://www.tftc.io/bitcoin-etf-flows" name="TFTC ETF tracker (CC BY 4.0)" />}
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-medium">Leverage</h3>
        <Grid>
          <Fig label="Open interest, OKX futures" value={usd(oiNow?.oiUsd)} note={h ? `${oiNote(7)} · ${oiNote(30)}` : DASH} />
          <Fig label="Funding, OKX perpetual" value={<span className={tone(fundNow?.rate)}>{fund(fundNow?.rate)}</span>} note={fundHours ? `per ${fundHours} h${fundNow ? `, ${(fundingPerYear(fundNow.rate, fundHours) * 100).toFixed(1)}% a year simple` : ""} · 7-day mean ${fund(fund7)}` : `interval unknown · 7-day mean ${fund(fund7)}`} />
          <Fig label="Funding, Deribit 7-day mean" value={<span className={tone(d7?.mean)}>{fund(d7?.mean)}</span>} note={d7?.mean != null ? (d7.mean > 0.0001 ? `above the H8 line of 0.01%: crowded longs (H8 ${v.h8})` : `below the H8 line of 0.01% (H8 ${v.h8})`) : "BTC and ETH only"} />
          <Fig label="Futures premium, Deribit" value={near?.annualised != null ? `${near.annualised.toFixed(2)}% a year` : DASH} note={near ? `${near.name}, ${near.days} days` : "BTC and ETH only"} />
          <Fig label="Forced closes, OKX perpetual" value={liq ? `longs ${usd(liq.longUsd)} · shorts ${usd(liq.shortUsd)}` : DASH} note={liq ? `last ${liq.count} over ${liq.minutes} min, newest ${when(liq.newest)}` : "BTC and ETH only"} />
          <Fig label="Accounts long per short, OKX" value={pos?.ratio != null ? num(pos.ratio, 2) : DASH} note={pos ? `a week before ${num(pos.ratioWeekAgo, 2)} · accounts, not money` : "BTC and ETH only"} />
        </Grid>
        <div className="flex flex-col gap-0.5">
          <Src feed={v.history} href="https://www.okx.com/trading-data" name="OKX (open interest, funding)" />
          <Src feed={v.funding7d} href="https://www.deribit.com/statistics/BTC/funding-rate" name="Deribit (funding)" />
          <Src feed={v.basis} href="https://www.deribit.com/futures/BTC" name="Deribit (futures)" />
          <Src feed={v.liq} href="https://www.okx.com/trade-swap/btc-usdt-swap" name="OKX (forced closes)" />
          {pos && <Src feed={v.positioning} href="https://www.okx.com/trading-data" name="OKX (accounts long per short)" />}
        </div>
      </div>
      <p className="text-[11px] text-muted">{CONTEXT} Register 2026-12-06-explosive-h8-crypto-flush-history tested the funding line on history: {v.h8}.</p>
    </Card>
  );
}

function CatalystRow({ c, today }: { c: CoinCatalyst; today: string }) {
  return (
    <li className="border-t border-border py-1.5 text-sm first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className={c.scope === "network" ? "font-medium" : ""}>{c.title}</span>
        <span className="font-mono text-xs text-muted">{day(c.date)}{c.time ? ` · ${c.time}` : ""}</span>
      </div>
      <p className="text-[11px] text-muted">
        {coinChipText(c, today)} · {c.scope === "market-wide" ? "market-wide" : c.confidence === "computed" ? "by the calendar rule" : c.confidence} · {c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{c.source}</a> : c.source}
        {c.detail ? ` · ${c.detail}` : ""}
      </p>
    </li>
  );
}

function CoinCatalystsCard({ v }: { v: CoinDeskView }) {
  const network = v.catalysts.filter((c) => c.scope === "network");
  const rest = v.catalysts.filter((c) => c.scope !== "network");
  const h = v.halving;
  return (
    <Card title="Tech and market catalysts" eyebrow="Next 90 days">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">The network</h3>
        {network.length ? <ul>{network.map((c, i) => <CatalystRow key={i} c={c} today={v.today} />)}</ul> : <p className="py-1 text-sm text-muted">{noneKnownText(v.coin)}</p>}
        {v.coin === "BTC" && (
          <p className="mt-1 text-sm">
            Halving: {h ? <>block {num(h.nextHeight)}, {num(h.blocksLeft)} blocks away, about {day(h.estDate)} (reward {h.subsidyNow} → {h.subsidyNext} BTC). Estimated at ten minutes a block from height {num(h.height)}.</> : `${DASH} the block height could not be read.`}
          </p>
        )}
        <p className="mt-1 text-[11px] text-muted">{UNLOCKS_TEXT} {ETF_TEXT} Upgrade table checked {TABLE_CHECKED}.</p>
      </div>
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Derivatives expiries and market-wide days</h3>
        {rest.length ? <ul>{rest.slice(0, 16).map((c, i) => <CatalystRow key={i} c={c} today={v.today} />)}</ul> : <p className="py-1 text-sm text-muted">{DASH}</p>}
        {v.coin !== "BTC" && v.coin !== "ETH" && <p className="text-[11px] text-muted">Deribit and CME expiries are listed for Bitcoin and Ether only.</p>}
      </div>
      <p className="text-[11px] text-muted">{CONTEXT} Coins have no earnings, dividends or splits.</p>
    </Card>
  );
}

const ehs = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : `${(x / 1e18).toFixed(0)} EH/s`);

function NetworkCard({ v }: { v: CoinDeskView }) {
  const n = v.network?.data ?? null;
  return (
    <Card title="On-chain activity" eyebrow="The network">
      {v.coin === "BTC" ? (
        <>
          <Grid>
            <Fig label="Fee for the next block" value={n?.fees?.fastest != null ? `${n.fees.fastest} sat/vB` : DASH} note={n?.fees ? `within an hour ${n.fees.hour ?? DASH} sat/vB` : DASH} />
            <Fig label="Hashrate" value={ehs(n?.hashrate?.current)} note={`on a month ago ${pct(n?.hashrate?.change)}`} />
            <Fig label="Next difficulty change" value={<span className={tone(n?.difficulty?.change)}>{pct(n?.difficulty?.change)}</span>} note={n?.difficulty ? `${num(n.difficulty.remainingBlocks)} blocks to go, about ${when(n.difficulty.retargetAt)}` : DASH} />
            <Fig label="Block height" value={num(v.height)} note="next retarget height − blocks left" />
            <Fig label="Active addresses" value={DASH} note="no free source is read" />
          </Grid>
          <Src feed={v.network} href="https://mempool.space" />
        </>
      ) : v.coin === "ETH" ? (
        // etherscan1 (2026-12-20): Etherscan's gas, supply, burn and stablecoin mints once its key is saved and read.
        <EthereumChain fallback={<p className="text-sm text-muted">{DASH} Ether gas and burn are read from Etherscan once its key is saved; active addresses: no free source is read. The halving and block height above are Bitcoin&apos;s.</p>} />
      ) : (
        <p className="text-sm text-muted">
          {DASH} No free on-chain source is read for {v.coin}. The halving and block height above are Bitcoin&apos;s.
        </p>
      )}
      <p className="text-[11px] text-muted">{CONTEXT}</p>
    </Card>
  );
}

// ------------------------------------------------------------------ the Explosive tab's coin rows

let extrasMemo: { at: number; p: Promise<Record<string, CoinExtra[]> | null> } | null = null;

/** Crypto-specific readings under a coin row on the Explosive tab (display only; the board's own readings and tilt are unchanged). */
export function CoinRowExtras({ coin }: { coin: string }) {
  const read = useServerFn(loadCoinExtrasView);
  const [v, setV] = useState<Record<string, CoinExtra[]> | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!extrasMemo || Date.now() - extrasMemo.at > 5 * 60_000) extrasMemo = { at: Date.now(), p: read().catch(() => null) };
    extrasMemo.p.then((x) => alive && setV(x));
    return () => {
      alive = false;
    };
  }, [read]);
  const rows = v?.[coin] ?? null;
  if (v === undefined) return <p className="mt-1 text-[11px] text-muted">Reading crypto order flow…</p>;
  if (!rows) return <p className="mt-1 text-[11px] text-muted">{DASH} Crypto order-flow readings could not be read just now.</p>;
  return (
    <div className="mt-2 rounded-md border border-border px-2 py-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Crypto readings (display only)</p>
      <ul className="mt-1 space-y-1 text-xs">
        {rows.map((r) => (
          <li key={r.label}>
            <span className="text-muted">{r.label}:</span> <span className="font-mono">{r.value}</span>
            <span className="text-[11px] text-muted"> · {r.source}{r.at ? `, read ${when(r.at)}` : ""}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-muted">{CONTEXT} Not part of the board's tilt or its registered test.</p>
    </div>
  );
}

