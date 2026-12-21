import { PhoneList } from "@/components/ui/phone-list";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StockSignal, useSignalCells } from "@/components/signals-today";
import { FilingFlagChip } from "@/components/filing-flag-chip";
import { View } from "@/components/ui/page-views";
import { WideTable } from "@/components/ui/wide-table";
import { AnswerLine } from "@/components/ui/answer-line";
import { CatalystChip, EarningsWindowChip } from "@/components/catalysts";
import { useLivePrices } from "@/lib/use-live-prices";
import { useStreamPrice } from "@/lib/use-stream-price";
import { isLive } from "@/lib/stream-hub";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapBoard, type CheapLoad, type CheapRow } from "@/lib/cheap.functions";
import { CHEAP_RULE, ARMS, ADJUSTED_BAND_CAVEAT, type ArmId } from "@/lib/cheap-screen";
import type { ArmTally, BaseTally } from "@/lib/cheap-forward";
import type { CheapArmResult, CheapStocksResults } from "@/lib/cheap-stocks-results";
import { Pill } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { m6NextOpenResults as NEXT_OPEN } from "@/lib/m6-next-open-results";
import { m7VolMatchedResults as VOL_MATCHED } from "@/lib/m7-vol-matched-results";
import { volMatchedLine } from "@/lib/best-plays";
import { CheapGrowthLists, CheapPriceNotes, useCheapGrowth } from "@/components/cheap-growth";
import { Fold } from "@/components/ui/fold";
import { readSavedUnder10, savedLabel } from "@/lib/saved-under-10";
import { StockFactsFor } from "@/components/stock-facts";
import { TiltChip } from "@/components/tilt-chip";
import { CongressChip } from "@/components/congress-trades";
import { SqueezeChips, useSqueezeMap } from "@/components/squeeze-watch";
import { AfterHoursChip, useAfterHoursMap } from "@/components/after-hours";
import { DriversStrip, useDriversMap } from "@/components/drivers-panel";
import { lastClosedSession, newYorkNow, sessionsBetween } from "@/lib/nyse-calendar";
import { passes, pct, share, sortRows, usd as usdShort, type Filterable } from "@/lib/cheap-context";
import { CheapBreakoutChecklist, DtcCell, explodeFor, useCheapBreakout } from "@/components/cheap-breakout";
import { AgeBadge, ContextControls, ContextFigures, ContextLines, ContextSources, Hidden, LeanCell, OPTIONS_LEAN_LABEL, SentimentCellFor, SENTIMENT_LABEL, RankCell, RunningFlags, UnusualOptionsMark, useCheapContext, useContextKit, type ContextKit } from "@/components/cheap-context";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { fmtPct, toneOfText } from "@/components/ui/format";
import { signedFixed } from "@/lib/signed-text";
import { lineageNote } from "@/lib/lineage";

/** Matches the shape of LivePrice in use-live-prices.ts: asOf may be unknown. */
export type LivePrices = Record<string, { price: number; asOf: number | null; /** False when the quote is a last print: market closed, or delayed. */ live?: boolean }>;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number) => (Number.isFinite(x) ? fmtPct(x, 1) : "–");
const money = (x: number) => `$${x.toFixed(x < 2 ? 3 : 2)}`;
const points = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${signedFixed(x * 100, 1)} points`);
const num = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "–" : x.toFixed(digits));
/** The time of a price, with its date when it is not from today, so Friday's last print does not read as Monday's. */
const time = (ms: number) => {
  const at = new Date(ms);
  const clock = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? clock : `${at.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} ${clock}`;
};

const HISTORY_WORDS: Record<CheapArmResult["verdict"], { text: string; tone: "up" | "muted" | "accent" }> = {
  "PASS ON HISTORY": { text: "More jumps on history, and more falls", tone: "accent" },
  "NO EDGE": { text: "No edge on history", tone: "muted" },
  VOID: { text: "No valid history result", tone: "muted" },
};

const FORWARD_WORDS: Record<ArmTally["status"], string> = {
  collecting: "Forward record still collecting",
  PASS: "Passed the forward test",
  "NO EDGE": "No edge in the forward test",
  VOID: "Forward test void (too few flags)",
};

function FlagTable({ arm, rows, live, day, kit }: { arm: ArmId; rows: CheapRow[]; live?: LivePrices; day: string | null; kit?: ContextKit }) {
  // Hooks before the early return: React needs the same hooks in the same order on every render.
  const sqMap = useSqueezeMap();
  const ahMap = useAfterHoursMap();
  const drvMap = useDriversMap("under10");
  // tabs10: each flagged stock's BUY / NOT A BUY, the same reading as its Screener row and market page.
  const listed = useMemo(() => rows.map((r) => r.symbol), [rows]);
  const read = useSignalCells(listed);
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock was flagged{day ? ` on ${day}` : ""}.</p>;
  const today = newYorkNow(Date.now()).day; // the New York day: a UTC day turns over at 7-8 p.m. ET
  const view = kit?.view ?? null;
  const priceOf = (r: CheapRow) => {
    const now = live?.[r.symbol];
    return now && Number.isFinite(now.price) && now.price > 0 ? now.price : r.close;
  };
  const all: Array<Filterable & { r: CheapRow }> = rows.map((r) => ({ r, symbol: r.symbol, price: priceOf(r), ret: Number.isFinite(r.ret20) ? r.ret20 : null, rank: Number.isFinite(r.rank) ? r.rank : null, ctx: view?.rows[r.symbol] ?? null, lists: kit?.lists[r.symbol] ?? 1 }));
  const shown = kit ? sortRows(all.filter((x) => passes(x, kit.filters)), kit.sort) : all;
  const compact = kit?.compact ?? false;
  const move = (symbol: string) => view?.moves.find((m) => m.arm === arm && m.symbol === symbol);
  const flagOf = (symbol: string) => view?.running.find((f) => f.arm === arm && f.symbol === symbol && f.day === day);
  const priceCell = (r: CheapRow) => {
    const now = live?.[r.symbol];
    const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
    return fresh ? (
      <span title={`${fresh.live === false ? "Last price" : "Live"}${fresh.asOf != null ? `, ${time(fresh.asOf)}` : ""}. Flagged at the ${day} close of ${money(r.close)}.`}>
        {money(fresh.price)} <span className={`text-xs ${toneOfText(signed(fresh.price / r.close - 1))}`}>{signed(fresh.price / r.close - 1)}</span>
      </span>
    ) : (
      <span title={`Close on ${day}`}>{money(r.close)}</span>
    );
  };
  return (
    <div className="mt-3">
      {/* Phones: one card a stock. */}
      <div className="sm:hidden">
      <PhoneList first={5} total={shown.length} noun="flagged stocks" className="space-y-2">
        {shown.map(({ r, ctx }) => (
          <li key={r.symbol} className="rounded-lg border border-border p-2.5 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate">
                <span className="font-mono text-muted">#{Number.isFinite(r.rank) ? r.rank : "–"}</span> <span className="font-mono font-medium">{r.symbol}</span>
                <UnusualOptionsMark flag={flagOf(r.symbol)} />
              </span>
              <span className="shrink-0 font-mono"><CheapLivePrice symbol={r.symbol} close={r.close} day={day}>{priceCell(r)}</CheapLivePrice></span>
            </div>
            <RankCell move={move(r.symbol)} />
            <StockSignal symbol={r.symbol} read={read} />
            {!compact && <p className="truncate text-xs text-muted" title={r.name}>{r.name}</p>}
            <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
              <span><span className="text-muted">20 trading days </span><span className={`font-mono ${toneOfText(signed(r.ret20))}`}>{signed(r.ret20)}</span></span>
              <span><span className="text-muted">Volume </span><span className="font-mono">{Number.isFinite(r.volumeMultiple) ? `${r.volumeMultiple.toFixed(1)}x usual` : "–"}</span></span>
              {kit && <span><span className="text-muted">Days to cover </span><span className="font-mono"><DtcCell view={kit.breakout} symbol={r.symbol} /></span></span>}
              {kit && <span className="inline-flex items-center gap-1"><span className="text-muted">Options</span> <LeanCell symbol={r.symbol} kit={kit} /></span>}
              {kit && <span className="inline-flex items-center gap-1"><span className="text-muted">Sentiment</span> <SentimentCellFor symbol={r.symbol} kit={kit} /></span>}
              <span className="inline-flex items-center gap-1"><span className="text-muted">Next catalyst</span> <CatalystChip symbol={r.symbol} /> <EarningsWindowChip symbol={r.symbol} sessions={20} /><FilingFlagChip symbol={r.symbol} /></span>
            </p>
            {!compact && kit && <ContextFigures c={ctx ?? undefined} />}
            {!compact && kit && <ContextLines c={ctx ?? undefined} today={today} />}
            {!compact && <StockFactsFor symbol={r.symbol} className="mt-1" />}
            <SqueezeChips symbol={r.symbol} map={sqMap} />
            <AfterHoursChip symbol={r.symbol} map={ahMap} />
            <DriversStrip symbol={r.symbol} map={drvMap} />
            <TiltChip symbol={r.symbol} className="mt-1" />
            <CongressChip symbol={r.symbol} className="mt-1" />
          </li>
        ))}
      </PhoneList>
      </div>
      {/* Wider screens: the table, with the symbol column kept in view while it scrolls sideways. */}
      <div className="hidden overflow-x-auto sm:block">
        <table className={`w-full text-sm ${kit ? "min-w-[66rem]" : "min-w-[30rem]"}`}>
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-muted">
              <th className="py-1 pr-3 text-right font-medium" title="Place in this list on the flag day, by the measure the rule ranks on, and the move since the list before">#</th>
              <th className="sticky left-0 z-10 bg-surface py-1 pr-3 font-medium">Stock</th>
              <th className="py-1 pr-3 font-medium">Name</th>
              <th className="py-1 pr-3 text-right font-medium">Price</th>
              <th className="py-1 pr-3 text-right font-medium">20-day change</th>
              <th className="py-1 pr-3 text-right font-medium">Volume vs usual</th>
              {kit && <th className="py-1 pr-3 text-right font-medium" title="Short sales as a share of off-exchange volume reported to FINRA, newest file. Untested.">Short-sale share</th>}
              {kit && <th className="py-1 pr-3 text-right font-medium" title="FINRA short interest: shares short ÷ usual daily volume, newest report. Untested.">Days to cover</th>}
              {kit && <th className="py-1 pr-3 text-right font-medium" title="Average close × volume over 20 sessions">$ a day</th>}
              {kit && <th className="py-1 pr-3 text-right font-medium" title="Newest close against the highest close in a year">From 52-wk high</th>}
              {kit && <th className="py-1 pr-3 font-medium" title={OPTIONS_LEAN_LABEL}>Options lean</th>}
              {kit && <th className="py-1 pr-3 font-medium" title={SENTIMENT_LABEL}>Sentiment</th>}
              <th className="py-1 font-medium" title="The stock's next earnings, dividend, split or lock-up, else the next big market-wide day. Untested — shown as context, not used in any score.">Next catalyst</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ r, ctx }) => (
              <tr key={r.symbol} className={`border-t border-border align-top ${compact ? "whitespace-nowrap" : ""}`}>
                <td className="py-1.5 pr-3 text-right font-mono text-muted">
                  {Number.isFinite(r.rank) ? r.rank : "–"}
                  {kit && <RankCell move={move(r.symbol)} />}
                </td>
                <td className={`sticky left-0 z-10 bg-surface py-1.5 pr-3 font-mono ${compact ? "" : "min-w-[11rem] lg:min-w-[16rem]"}`}>
                  {r.symbol}
                  <UnusualOptionsMark flag={flagOf(r.symbol)} />
                  <span className="block whitespace-normal font-sans"><StockSignal symbol={r.symbol} read={read} /></span>
                  {!compact && <StockFactsFor symbol={r.symbol} className="mt-1 max-w-[18rem] whitespace-normal font-sans" />}
                  <span className="block max-w-[20rem] whitespace-normal font-sans"><SqueezeChips symbol={r.symbol} map={sqMap} /><AfterHoursChip symbol={r.symbol} map={ahMap} /><DriversStrip symbol={r.symbol} map={drvMap} /><TiltChip symbol={r.symbol} className="mt-0.5" /><CongressChip symbol={r.symbol} className="mt-0.5" /></span>
                  {!compact && kit && <span className="block max-w-[20rem]"><ContextLines c={ctx ?? undefined} today={today} /></span>}
                </td>
                <td className="max-w-[14rem] truncate py-1.5 pr-3" title={r.name}>
                  {r.name}
                  {!compact && kit && ctx && (ctx.exchange || ctx.marketCap != null) && (
                    <span className="block text-[10px] text-muted" title={ctx.marketCapBasis === "shares × close" ? "Market value: shares on file × the newest close" : "Market value from the cheap list's build"}>
                      {[ctx.exchange, ctx.marketCap != null ? `worth ${usdShort(ctx.marketCap)}` : null, ctx.sector].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </td>
                <td className="py-1.5 pr-3 text-right font-mono"><CheapLivePrice symbol={r.symbol} close={r.close} day={day}>{priceCell(r)}</CheapLivePrice></td>
                <td className={`py-1.5 pr-3 text-right font-mono ${toneOfText(signed(r.ret20))}`}>{signed(r.ret20)}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{Number.isFinite(r.volumeMultiple) ? `${r.volumeMultiple.toFixed(1)}x` : "–"}</td>
                {kit && <td className="py-1.5 pr-3 text-right font-mono" title={ctx?.shortDay ? `FINRA file for ${ctx.shortDay}` : "Not read"}>{share(ctx?.shortShare)}</td>}
                {kit && <td className="py-1.5 pr-3 text-right font-mono"><DtcCell view={kit.breakout} symbol={r.symbol} /></td>}
                {kit && <td className="py-1.5 pr-3 text-right font-mono">{usdShort(ctx?.dollarVolume20)}</td>}
                {kit && <td className="py-1.5 pr-3 text-right font-mono">{pct(ctx?.fromHigh)}</td>}
                {kit && <td className="py-1.5 pr-3"><LeanCell symbol={r.symbol} kit={kit} /></td>}
                {kit && <td className="py-1.5 pr-3"><SentimentCellFor symbol={r.symbol} kit={kit} /></td>}
                <td className="py-1.5"><CatalystChip symbol={r.symbol} /><EarningsWindowChip symbol={r.symbol} sessions={20} /><FilingFlagChip symbol={r.symbol} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {kit && <Hidden shown={shown.length} total={rows.length} />}
      <p className="mt-1 text-xs text-muted">
        # is the stock's place in this list on the flag day, by the measure the rule ranks on{kit ? ", with its move since the list before" : ""}. {live ? "Price is the latest quote where one is in (live in market hours, otherwise the last print; hover for its time); the small figure is its change since the flag-day close. Otherwise it is the close." : `Price is the close on ${day}.`}
        {kit ? ` The columns after volume are context, read from outside sources: none is used by the rule or its record, and none has been tested. ${OPTIONS_LEAN_LABEL}. ${SENTIMENT_LABEL}.` : ""}
      </p>
    </div>
  );
}

/** One line: how often flags jumped and fell, against any cheap stock, with equal weight. */
function RecordLine({ label, n, jump, drop, baseJump, baseDrop }: { label: string; n: number; jump: number | null; drop: number | null; baseJump: number | null; baseDrop: number | null }) {
  return (
    <p className="text-sm">
      <span className="text-muted">{label}: </span>
      of {n.toLocaleString("en-US")} flags, <span className="font-mono">{pc(jump)}</span> rose 30% or more within 20 trading days and <span className="font-mono">{pc(drop)}</span> fell 30% or more. Any cheap stock: <span className="font-mono">{pc(baseJump)}</span> rose 30%, <span className="font-mono">{pc(baseDrop)}</span> fell 30%.
    </p>
  );
}

function ArmBlock({ id, label, blurb, rows, live, day, history, forward, base, counted = null, kit }: { id: ArmId; label: string; blurb: string; rows: CheapRow[]; live?: LivePrices; day: string | null; history: CheapStocksResults; forward: ArmTally | null; base: BaseTally | null; counted?: number | null; kit?: ContextKit }) {
  const h = history.arms.find((a) => a.id === id) ?? null;
  const words = h ? HISTORY_WORDS[h.verdict] : null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{label}</h3>
        <div className="flex flex-wrap gap-2">
          {words && <Pill tone={words.tone} dot>{words.text}</Pill>}
          {forward && <Pill tone={forward.status === "PASS" ? "up" : "muted"} dot>{FORWARD_WORDS[forward.status]}</Pill>}
        </div>
      </div>
      <p className="mt-1 text-sm text-muted">{blurb}</p>
      {forward !== null && <FlagTable arm={id} rows={rows} live={live} day={day} kit={kit} />}
      <div className="mt-3 space-y-1.5">
        {h && !history.void ? (
          <RecordLine label={`History ${history.from} to ${history.to}`} n={h.summary.flagged.n} jump={h.summary.flagged.jumpRate} drop={h.summary.flagged.dropRate} baseJump={history.base.whole.jumpRate} baseDrop={history.base.whole.dropRate} />
        ) : (
          <p className="text-sm text-muted">History: {history.void ? `no result (${history.void})` : "not run yet."}</p>
        )}
        {h && !history.void && (
          <p className="text-xs text-muted">
            Average 20-session return {pc(h.summary.flagged.avg)} against {pc(history.base.whole.avg)} for any cheap stock; median {pc(h.summary.flagged.median)} against {pc(history.base.whole.median)}.
            Earlier half {pc(h.first.rate)} against {pc(h.first.baseRate)}, later half {pc(h.second.rate)} against {pc(h.second.baseRate)}.
          </p>
        )}
        {(() => {
          // models6 audit F5: the same flags measured from the next open (the first price a reader can get), with costs by price band.
          const n = NEXT_OPEN.oneX.arms.find((a) => a.id === id);
          if (!n) return null;
          return (
            <p className="text-xs text-muted">
              Measured from the next open, the first price you could get (<TestLink id={NEXT_OPEN.registerId}>re-test</TestLink>): {n.verdict === "PASS ON HISTORY" ? "still more jumps" : "no edge"}, {pc(n.summary.flagged.jumpRate)} rose 30% against {pc(NEXT_OPEN.oneX.base.whole.jumpRate)} ({n.summary.flagged.n.toLocaleString("en-US")} flags); average 20-session return after a cost by price (2% under $5, 1% to $10) {pc(n.summary.flagged.avg)} against {pc(NEXT_OPEN.oneX.base.whole.avg)}. Today&apos;s listings only, so both are flattered.
            </p>
          );
        })()}
        {/* models7 audit G1: the same flags against stocks of the same recent volatility (2026-12-14-m7-cheap-arms-vol-matched). */}
        <p className="text-xs text-muted">
          {volMatchedLine(VOL_MATCHED.arms.find((a) => a.id === id))} <TestLink id={VOL_MATCHED.registerId}>volatility-matched test</TestLink>
        </p>
        {forward && base ? (
          forward.graded ? (
            <RecordLine label="Forward record" n={forward.graded} jump={forward.jumpRate} drop={forward.dropRate} baseJump={base.jumpRate} baseDrop={base.dropRate} />
          ) : (
            <p className="text-sm text-muted">Forward record: {forward.written ? `${forward.written} flags written down, none old enough to grade yet (each is graded 20 sessions later).` : "no flags written down yet."}</p>
          )
        ) : null}
        {forward && <p className="text-xs text-muted">{forward.statusNote}.</p>}
      </div>
      {h && !history.void && (
        <Fold summary="The history test in full" hint="each half, the chance check and the pass rule" className="mt-3" inset lazy>
          <WideTable className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-xs">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-3 font-medium">Period</th>
                  <th className="py-1 pr-3 text-right font-medium">Flags</th>
                  <th className="py-1 pr-3 text-right font-medium">Rose 30%</th>
                  <th className="py-1 pr-3 text-right font-medium">Any cheap stock</th>
                  <th className="py-1 pr-3 text-right font-medium">Gap</th>
                  <th className="py-1 pr-3 text-right font-medium">Margin of error</th>
                  <th className="py-1 pr-3 text-right font-medium">Gap ÷ margin</th>
                  <th className="py-1 pr-3 text-right font-medium">Average return</th>
                  <th className="py-1 text-right font-medium">Any cheap stock</th>
                </tr>
              </thead>
              <tbody>
                {([["Earlier half", h.first], ["Later half", h.second], ["Whole period", h.whole]] as const).map(([name, x]) => (
                  <tr key={name} className="border-t border-border">
                    <td className="py-1 pr-3">{name}</td>
                    <td className="py-1 pr-3 text-right font-mono">{x.n.toLocaleString("en-US")}</td>
                    <td className="py-1 pr-3 text-right font-mono">{pc(x.rate)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{pc(x.baseRate)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{points(x.excess)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{x.se == null ? "–" : `${(x.se * 100).toFixed(1)} points`}</td>
                    <td className="py-1 pr-3 text-right font-mono">{num(x.z)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{pc(x.avg)}</td>
                    <td className="py-1 text-right font-mono">{pc(x.baseAvg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </WideTable>
          <p className="mt-2 text-xs text-muted">
            Any cheap stock, by half: {pc(history.base.first.jumpRate)} rose 30% and {pc(history.base.first.dropRate)} fell 30% in the earlier half ({history.base.first.n.toLocaleString("en-US")} stock-days, average return {pc(history.base.first.avg)}, median {pc(history.base.first.median)}); {pc(history.base.second.jumpRate)} rose and {pc(history.base.second.dropRate)} fell in the later half ({history.base.second.n.toLocaleString("en-US")} stock-days, average {pc(history.base.second.avg)}, median {pc(history.base.second.median)}).
            The flags by half: {pc(h.summary.first.jumpRate)} rose and {pc(h.summary.first.dropRate)} fell in the earlier half, {pc(h.summary.second.jumpRate)} rose and {pc(h.summary.second.dropRate)} fell in the later half.
          </p>
          <p className="mt-2 text-xs text-muted">
            The gap is the flags' share that rose 30% minus the share for any cheap stock. The margin of error comes from reshuffling whole months {history.bootDraws.toLocaleString("en-US")} times; the bar was a gap of at least {CHEAP_RULE.seBar} margins in both halves, with the whole-period average return not clearly below any cheap stock's. That bar was {h.passRule ? "met" : "not met"}.
          </p>
          <p className="mt-2 text-xs text-muted">
            Chance check: the gap was at least as large as {h.placebo.beaten == null ? "–" : pc(h.placebo.beaten, 0)} of {h.placebo.draws} random picks of the same number of cheap stocks on the same days (95% of the random picks stayed under {points(h.placebo.p95)}); {pc(h.placebo.cleared, 0)} of the random picks would have passed the rule themselves{h.placebo.broken ? ", too many for the test to be trusted" : ""}.
          </p>
          <p className="mt-2 text-xs text-muted">The run's own summary: {history.headline}</p>
          <p className="mt-2 text-xs text-muted">History is not the final word here: it is flattered by missing dead companies, and the flags fell 30% more often too. The forward record decides.</p>
        </Fold>
      )}
      {forward && base && (
        <Fold summary="The forward record in full" hint={`${forward.written.toLocaleString("en-US")} flags written down, ${forward.graded.toLocaleString("en-US")} graded`} className="mt-3" inset lazy>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
            <li>
              Flags: {forward.written.toLocaleString("en-US")} written down over {forward.sessions.toLocaleString("en-US")} sessions, on {forward.stocks.toLocaleString("en-US")} different stocks; {forward.graded.toLocaleString("en-US")} graded, {forward.pending.toLocaleString("en-US")} waiting for their 20 sessions, {forward.noPrice.toLocaleString("en-US")} closed with no price to grade.{forward.stopped || forward.vanished ? ` Of the graded, ${forward.stopped.toLocaleString("en-US")} stopped trading inside the 20 sessions and were graded on their last close, and ${forward.vanished.toLocaleString("en-US")} left the price feed altogether and are counted as a 30% fall.` : ""}{counted != null ? ` ${counted.toLocaleString("en-US")} new flags were counted on ${day ?? "the newest session"} (a stock already counted in the last 20 sessions is not counted again).` : ""}
            </li>
            <li>
              Graded flags: {forward.jumps.toLocaleString("en-US")} rose 30% or more, {forward.drops.toLocaleString("en-US")} fell 30% or more; average 20-session return {pc(forward.avg)}, median {pc(forward.median)}.
            </li>
            <li>
              Any cheap stock: {base.days.toLocaleString("en-US")} sessions written down, {base.graded.toLocaleString("en-US")} graded, {base.missing.toLocaleString("en-US")} with no price{base.stopped ? `, ${base.stopped.toLocaleString("en-US")} graded on their last close after they stopped trading` : ""}; {base.n.toLocaleString("en-US")} stock-days, of which {base.jumps.toLocaleString("en-US")} rose 30% and {base.drops.toLocaleString("en-US")} fell 30%; average return {pc(base.avg)}, median {pc(base.median)}.
            </li>
            {forward.comparison ? (
              <li>
                Head to head on the judged flags: {pc(forward.comparison.rate)} of {forward.comparison.n.toLocaleString("en-US")} flags rose 30% against {pc(forward.comparison.baseRate)} of {forward.comparison.baseN.toLocaleString("en-US")} cheap stock-days, a gap of {points(forward.comparison.excess)} with a margin of error of {forward.comparison.se == null ? "–" : `${(forward.comparison.se * 100).toFixed(1)} points`} (gap ÷ margin {num(forward.comparison.z)}), over {forward.comparison.months} months. Average return {pc(forward.comparison.avg)} against {pc(forward.comparison.baseAvg)}.
              </li>
            ) : (
              <li>No head-to-head comparison yet: none is made until there are graded flags to judge.</li>
            )}
          </ul>
          <p className="mt-2 text-xs text-muted">These are running counts. The test is judged once, as described at the top; nothing here is a finding until then.</p>
        </Fold>
      )}
    </section>
  );
}

/**
 * Stocks under $10 that two fixed rules flag each session, each shown with its record against any cheap stock.
 * A list with a record, not a recommendation. Pass `live` to show live prices in the tables.
 */
/** The page's honest headline: which test, if any, a rule has passed. */
function underTenHeadline(forwardPassed: boolean, passed: boolean, scored: boolean): string {
  return forwardPassed
    ? "A rule has passed its forward test."
    : passed
      ? "A rule passed its test on history, but history is not the final word here. No rule has passed the forward test yet."
      : scored
        ? "Neither rule has passed its test. These are lists with a record, nothing more."
        : "Neither rule has passed any test yet.";
}

export function CheapStocks({ live, afterGrowth }: { live?: LivePrices; afterGrowth?: ReactNode }) {
  const fetchBoard = useServerFn(loadCheapBoard);
  const [load, setLoad] = useState<CheapLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // When the database does not answer, the last saved lists stand in, marked as a saved copy.
    fetchBoard()
      .then(async (l): Promise<CheapLoad> => {
        if (l.board) return l;
        const saved = await readSavedUnder10();
        return saved ? { board: saved.board, unavailable: null, savedAt: saved.savedAt, history: l.history } : l;
      })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);

  const growth = useCheapGrowth();
  const history = load?.history ?? null;
  const board = load?.board ?? null;
  // Live prices for today's flagged stocks only, unless the caller supplies its own map.
  const flagged = useMemo(() => [...new Set((board?.arms ?? []).flatMap((a) => a.rows.map((r) => r.symbol)))], [board]);
  const hub = useLivePrices(live ? [] : flagged, []);
  const liveMap = useMemo<LivePrices | undefined>(() => {
    if (live) return live;
    if (!hub.prices.size) return undefined;
    return Object.fromEntries([...hub.prices].map(([symbol, v]) => [symbol, { price: v.price, asOf: v.asOf, live: v.status === "live" }]));
  }, [live, hub.prices]);
  // Context: one stored read for the whole page (no outside request on a view), and the shared options-lean reader.
  const ctxLoad = useCheapContext();
  const ctxView = ctxLoad?.view ?? null;
  const ctxSymbols = useMemo(() => [...new Set([...flagged, ...Object.keys(ctxView?.rows ?? {})])], [flagged, ctxView]);
  const { kit: baseKit, setFilters, setSort, setCompact } = useContextKit(ctxView, ctxSymbols);
  // The breakout checklist's stored figures: days to cover for the tables, chart rules and EXPLODE outcomes.
  const breakoutLoad = useCheapBreakout();
  const kit: ContextKit = { ...baseKit, breakout: breakoutLoad?.view ?? null };
  const outcomes = useMemo(() => {
    const bv = breakoutLoad?.view;
    if (!bv || !ctxView) return undefined;
    return Object.fromEntries(ctxView.running.map((f) => [`${f.symbol}|${f.day}`, explodeFor(bv, f.symbol, f.day)]));
  }, [breakoutLoad, ctxView]);
  const behind = board?.day ? sessionsBetween(board.day, lastClosedSession(Date.now(), 20)) : 0;
  const passed = history?.arms.some((a) => a.verdict === "PASS ON HISTORY") ?? false;
  const forwardPassed = board?.arms.some((a) => a.forward.status === "PASS") ?? false;

  return (
    <div className="space-y-4">
      {/* Owner 2026-12-07: "is the business growing?" leads the Under $10 tab. */}
      <CheapGrowthLists live={liveMap} load={growth} kit={kit} notesApart />
      {afterGrowth}
      <View k="price">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold" data-lineage="stock-close" title={lineageNote("stock-close")}>Stocks under $10: which ones tend to jump</h2>
        <p className="mt-1 text-sm text-muted">Today's flagged US stocks from $1 to under $10. A few jump, most drift down.</p>
        {load?.savedAt && <p className="mt-2 text-xs text-muted">{savedLabel(load.savedAt)}: the database is not answering, so these are the last saved lists.</p>}
        {/* The honest headline stays in view (it used to sit inside the fold below); a jump list shows no direction. */}
        <AnswerLine
          className="mt-3"
          trust={forwardPassed || passed ? "passed" : history && !history.void ? "no edge" : "untested"}
          sentence={underTenHeadline(forwardPassed, passed, !!history && !history.void)}
          extra="This is a list with a record, not a recommendation."
          source="the daily scan of US stocks from $1 to under $10"
          asOf={board?.day ? `the ${board.day} close` : null}
        />
        <Fold summary="How these lists work" hint="rules, tests and limits" className="mt-3" inset lazy>
        <p className="text-sm text-muted">
          Each session after the close, two fixed rules flag US stocks priced from $1 to under $10 that trade at least $1 million a day and are worth $100 million or more. Each list is shown with how often such flags rose 30% within 20 sessions, and how often they fell 30%, against any cheap stock.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
          <li>
            {underTenHeadline(forwardPassed, passed, !!history && !history.void)}
          </li>
          <li>History flatters every number here, flagged and base alike. Companies that died or were delisted are missing. The stocks were picked by their size today, so ones that shrank below $100 million are missing too. {ADJUSTED_BAND_CAVEAT}</li>
          <li>
            The forward record decides: flags are written down before anything is known, and the test is judged once at {CHEAP_RULE.forwardTarget} graded flags over {CHEAP_RULE.forwardMinSessions} sessions, or on {CHEAP_RULE.forwardDeadline}.
          </li>
          <li>This is a list with a record, not a recommendation. It gives no advice and places no trades.</li>
        </ul>
        </Fold>
        {load === undefined && <Skeleton rows={6} label="Loading the under-$10 lists" className="mt-3" />}
        {load === null && <ErrorState className="mt-3" title="The list did not load." />}
        {load && !board && <p className="mt-3 text-sm text-muted">The lists are not available right now: {load.unavailable}</p>}
        {board && (
          <p className="mt-3 text-xs text-muted">
            {board.day && <span className="mr-2 inline-block align-middle"><AgeBadge behind={behind} /></span>}
            {board.day ? `Lists from the ${board.day} close; ${board.groupSize.toLocaleString("en-US")} stocks were in the cheap group that day.` : "No session has been written down yet."}
            {/* A list written sessions ago must not read as today's, whatever stopped the writer. */}
            {behind > 0 ? <span className="text-down">{` These lists are ${behind} session${behind === 1 ? "" : "s"} old: ${behind === 1 ? "the latest close has" : "later closes have"} not been written down yet.`}</span> : null}
            {board.stage && board.stage.phase === "chart" ? ` The next session is being read: ${board.stage.todo} stocks to go.` : ""}
            {board.refusal ? ` The price feed refused a request (${board.refusal.status}), so reads are paused for a day.` : ""}
          </p>
        )}
      </div>
      </View>
      {/* The filters, sort and row mode act on the growth lists too, so they show on every list's sub-tab. */}
      {board && <View k="growing early news price"><ContextControls kit={kit} setFilters={setFilters} setSort={setSort} setCompact={setCompact} /></View>}
      <View k="price" className="space-y-4">
      {ctxLoad && !ctxView && <p className="text-xs text-muted">The extra columns did not load: {ctxLoad.unavailable}</p>}
      {history &&
        ARMS.map((arm) => {
          const b = board?.arms.find((a) => a.id === arm.id) ?? null;
          return <ArmBlock key={arm.id} id={arm.id} label={arm.label} blurb={arm.blurb} rows={b?.rows ?? []} live={liveMap} day={board?.day ?? null} history={history} forward={b?.forward ?? null} base={board?.base ?? null} counted={b?.counted ?? null} kit={kit} />;
        })}
      {ctxView && <RunningFlags view={ctxView} live={liveMap} outcomes={outcomes} />}
      {ctxView && <CheapBreakoutChecklist view={ctxView} kit={kit} load={breakoutLoad} />}
      {ctxView && <ContextSources view={ctxView} />}
      {history && (
        <p className="text-xs text-muted">
          Test registered {history.registerId.slice(0, 10)} before any cheap-stock history was read. History: {history.listed.toLocaleString("en-US")} listed stocks, {history.noHistory.toLocaleString("en-US")} with no usable history; {history.source}. Run {history.generatedAt.slice(0, 10)}.
        </p>
      )}
      </View>
      {/* tabs21: after the price lists, so it never pushes them off the screen when it lands. */}
      <CheapPriceNotes live={liveMap} load={growth} />
    </div>
  );
}

/**
 * A flagged row's price while it is on screen: the shared stream's tick with a Live mark and the move from the flagged
 * close when the tick is under a minute old; otherwise the row's own price cell (children) unchanged.
 */
function CheapLivePrice({ symbol, close, day, children }: { symbol: string; close: number; day: string | null; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const q = useStreamPrice(symbol, "yahoo", ref);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const live = q != null && isLive(q, Math.max(now, q.receivedAt));
  return (
    <span ref={ref}>
      {live ? (
        <span title={`Live (Yahoo stream), trade at ${time(q.asOf)}. Flagged at the ${day} close of ${money(close)}.`}>
          <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-up align-middle motion-reduce:animate-none" aria-label="Live" />
          {money(q.price)} {close > 0 && <span className={`text-xs ${toneOfText(signed(q.price / close - 1))}`}>{signed(q.price / close - 1)}</span>}
        </span>
      ) : (
        children
      )}
    </span>
  );
}
