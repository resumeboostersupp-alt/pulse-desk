import { LaggardMark } from "@/components/laggard-mark";
import { SiteLink } from "@/components/ui/site-link";
import { FilingFlagChip } from "@/components/filing-flag-chip";
import { marketLink } from "@/lib/go-event";
import { useEffect, useState } from "react";
import { View, ViewBar, usePageView } from "@/components/ui/page-views";
import { OptionsLeanBadge, useOptionsLeanBadges } from "@/components/options-lean";
import { useServerFn } from "@tanstack/react-start";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { CsvButton } from "@/components/ui/csv-button";
import { Fold } from "@/components/ui/fold";
import { usePhoneRows } from "@/components/ui/phone-list";
import { Pill } from "@/components/ui/pill";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { PicksHistory } from "@/components/picks-history";
import { RuleSweepTable } from "@/components/rule-sweep";
import { StockFactsFor } from "@/components/stock-facts";
import { TiltChip } from "@/components/tilt-chip";
import { SignalCellView, StockBuyState, useSignalCells } from "@/components/signals-today";
import { loadPicksBoard, type AvoidPick, type BuyPick, type PickReading, type PicksBoard, type PicksLoad } from "@/lib/picks.functions";
import { PICKS_RULE, READINGS, VERDICT_WORDS, type ListEntry, type PicksResults } from "@/lib/picks-engine";
import { picksEngineResults } from "@/lib/picks-engine-results";
import { PAPER_START, paperComparison, type PaperAccount } from "@/lib/paper-account";
import { loadSinceDay, type SinceDay } from "@/lib/board-trends.functions";
import { lastSessionOfMonth } from "@/lib/nyse-calendar";
import { CalibrationCharts, HistoryMonths, LiveRecordMonthly, ModelUpgrades, PicksAnswer, WhyCard } from "@/components/picks-models";
import { fmtSignedPct } from "@/components/ui/format";
import { YEARLY_BASIS } from "@/lib/model-portfolio";
import { signedMinus } from "@/lib/signed-text";
import { marginClause } from "@/lib/sig9/record-words";
import { sureWords } from "@/lib/buys13/sure";

/** Where a pick stands now: its newest stored close, from the month-end close and the scan's compounded daily moves since. */
type PickNow = { last: number; day: string; vsEntry: number | null; toStop: number | null };
function pickNow(p: BuyPick, since: SinceDay | null): PickNow | null {
  const move = since?.rows[p.symbol];
  if (!move || !since?.day || p.close == null || !Number.isFinite(p.close) || p.close <= 0) return null;
  const last = p.close * (1 + move.change);
  return {
    last,
    day: since.day,
    vsEntry: p.entry != null && p.entry > 0 ? last / p.entry - 1 : null,
    toStop: p.stop != null && p.stop > 0 ? last / p.stop - 1 : null,
  };
}

const pct = (x: number | null | undefined, digits = 0) => (x == null || !Number.isFinite(x) ? "not known" : `${Math.abs(x * 100).toFixed(digits)}%`);
/** A worst fall as a positive share, or "–" when it is not known (never "0%"). */
const fallText = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${Math.abs(x * 100).toFixed(0)}%`);
/** Signed both ways ("+2.10%", "−2.10%"): the ahead/behind columns are read by their sign. */
const signedPct = (x: number | null | undefined, digits = 1) => fmtSignedPct(x, digits, "not known");
const price = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "not known" : `$${x.toFixed(2)}`);
const dollars = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "not known" : `$${Math.round(x).toLocaleString("en-US")}`);
const monthName = (m: string | null | undefined) => {
  if (!m) return "not known";
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};
const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthsWord = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
const scoreText = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${signedMinus(x, 3, { plus: false })}`);
const placeText = (place: number | null | undefined, ranked?: number | null) => (place == null || !Number.isFinite(place) ? "–" : `${place.toLocaleString("en-US")}${ranked ? ` of ${ranked.toLocaleString("en-US")}` : ""}`);
const SCORE_GLOSS = "The score is the model's own number for the month: higher means it ranks the stock higher. Only the order matters, and the highest-ranked list did not beat the average stock on history.";
const upDown = (x: number) => `${x >= 0 ? "up" : "down"} ${pct(x)}`;

/** One reading in plain words, with where it ranks among the stocks scored that month. */
function readingWords(r: PickReading): string {
  const v = r.value;
  const what = (() => {
    if (v == null || !Number.isFinite(v)) return r.label;
    switch (r.id) {
      case "ret12":
        return `It was ${upDown(v)} over the 12 months ending a month ago`;
      case "ret6":
        return `It was ${upDown(v)} over the 6 months ending a month ago`;
      case "ret1":
        return `It was ${upDown(v)} last month`;
      case "swing":
        return `In a typical month over the last year it moved about ${pct(v)} up or down`;
      case "belowHigh":
        return v <= 0 ? "It ended the month at its 12-month high" : `It ended the month ${pct(v)} below its 12-month high`;
      case "upShare":
        return `${Math.round(v * 12)} of its last 12 months were up`;
      case "deepFall":
        return v <= 0 ? "It had no fall from a high in the last year" : `Its deepest fall in the last year was ${pct(v)}`;
      case "vsSector":
        return `Its 12-month gain was ${Math.abs(Math.round(v * 100))} percentage points ${v >= 0 ? "above" : "below"} its sector's average`;
      case "ret13to36":
        return `It was ${upDown(v)} from three years ago to one year ago`;
      default:
        return r.label;
    }
  })();
  return `${what}, higher than ${Math.round(r.rank * 100)}% of the stocks scored that month.`;
}

function Readings({ readings, side }: { readings: PickReading[]; side: "buy" | "avoid" }) {
  if (!readings.length) return <p className="text-xs text-muted">The readings behind this one were not stored.</p>;
  const sorted = [...readings].sort((a, b) => (side === "buy" ? b.push - a.push : a.push - b.push));
  const top = sorted.slice(0, 3);
  return (
    <div className="text-sm">
      <p className="text-xs uppercase tracking-wider text-muted">{side === "buy" ? "What raised its score most" : "What lowered its score most"}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {top.map((r) => (
          <li key={r.id}>{readingWords(r)}</li>
        ))}
      </ul>
      <details className="mt-1">
        <summary className="flex min-h-11 cursor-pointer items-center text-xs text-muted">All nine readings and which way each pushed the score</summary>
        <ul className="list-disc space-y-0.5 pl-4 text-xs">
          {readings.map((r) => (
            <li key={r.id}>
              {readingWords(r)} {r.push >= 0 ? "This raised its score." : "This lowered its score."}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function PickCard({ p, asOf, hit, ranked, now, engineVerdict, onOpen, read }: { read?: ReturnType<typeof useSignalCells>; p: BuyPick; asOf: string; hit: { day: string; close: number; stop: number } | null; ranked?: number; now: PickNow | null; engineVerdict: string; onOpen?: (pick: { symbol: string; name: string }) => void }) {
  const below = p.stop != null && p.entry != null && p.entry > 0 ? 1 - p.stop / p.entry : null;
  return (
    <article className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold">
          {onOpen ? (
            <SiteLink to={marketLink(p.symbol, p.name)} className="inline-flex min-h-11 items-baseline gap-1 text-left no-underline hover:underline sm:min-h-0" title="Open the chart">
              <span className="font-mono">{p.symbol}</span> <span className="font-normal text-muted">{p.name}</span> <span className="text-xs font-normal text-primary">Chart</span>
            </SiteLink>
          ) : (
            <>
              <span className="font-mono">{p.symbol}</span> <span className="font-normal text-muted">{p.name}</span>
            </>
          )}
        </h4>
        <LaggardMark symbol={p.symbol} className="" />
        <span className="text-xs text-muted">{p.sector}</span>
      </div>
      {read && <p className="mt-1 text-xs"><span className="text-muted">Its reading today: </span><SignalCellView cell={read.cells.get(p.symbol)} notRead={read.notRead.get(p.symbol)} /></p>}
      <div className="mt-2">
        <WhyCard side="buy" readings={p.readings} engineVerdict={engineVerdict} />
      </div>
      <p className="mt-2 text-sm">
        <span className="text-muted">Latest stored close: </span>
        <span className="font-mono">{now ? price(now.last) : "–"}</span>
        <span className="text-xs text-muted">{now ? ` (${now.day}; ${now.vsEntry == null ? "–" : signedPct(now.vsEntry)} since it was listed)` : " (not stored yet)"}</span>
        <NowCell id={p.symbol} inline className="block" />
      </p>
      <Fold summary="Price, stop and size details" hint="month-end, entry, stop, size" className="mt-1">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">Price at the {monthName(asOf)} month-end</dt>
        <dd className="text-right font-mono">{price(p.close)}</dd>
        <dt className="text-muted" title={SCORE_GLOSS}>Model score and place</dt>
        <dd className="text-right font-mono">
          {scoreText(p.score)}
          <span className="block font-sans text-xs text-muted">place {placeText(p.place, ranked)} scored</span>
        </dd>
        <dt className="text-muted">Entry price (account with stops)</dt>
        <dd className="text-right font-mono">
          {price(p.entry)}
          <span className="block font-sans text-xs text-muted">{monthName(p.entryMonth)} month-end</span>
        </dd>
        <dt className="text-muted">Stop</dt>
        <dd className="text-right font-mono">
          {p.stop == null ? <span className="font-sans text-xs">None: too few daily prices to measure its usual move</span> : price(p.stop)}
          {below != null && <span className="block font-sans text-xs text-muted">{pct(below)} below entry</span>}
        </dd>
        <dt className="text-muted">Latest stored close</dt>
        <dd className="text-right font-mono">
          {now ? price(now.last) : "–"}
          <span className="block font-sans text-xs text-muted">{now ? `${now.day}: ${now.vsEntry == null ? "–" : signedPct(now.vsEntry)} vs entry, ${now.toStop == null ? "no stop" : `${pct(now.toStop, 1)} ${now.toStop >= 0 ? "above" : "below"} the stop`}` : "not stored yet"}</span>
        </dd>
        <dt className="text-muted">Usual 20-trading-day move at entry</dt>
        <dd className="text-right font-mono">{p.move == null || !Number.isFinite(p.move) ? "–" : pct(p.move, 1)}</dd>
        <dt className="text-muted">Size</dt>
        <dd className="text-right">
          <span className="font-mono">{dollars(p.sizeDollars)}</span>
          <span className="block text-xs text-muted">{pct(p.weight)} of the list, in the pretend account without stops</span>
        </dd>
        <dt className="text-muted">How long on the list</dt>
        <dd className="text-right">{p.monthsHeld === 0 ? "New this month" : `Since ${monthName(p.bought)}, ${monthsWord(p.monthsHeld)}`}</dd>
      </dl>
      <p className="mt-1 text-xs text-muted">
        Sized by risk instead, it would get {dollars(p.riskDollars)}{Number.isFinite(p.riskShare) && p.riskShare > 0 ? ` (${pct(p.riskShare, 1)} of the list)` : ""}. That figure is reported only and not used, until sizing by risk has a test of its own.
      </p>
      </Fold>
      {hit && (
        <p className="mt-2 rounded border border-down/50 px-2 py-1 text-sm text-down">
          Its stop was hit on {dayName(hit.day)} at {price(hit.close)}. In the account with stops its money now sits in cash until the month-end.
        </p>
      )}
      <Fold summary="Its readings, business notes and other context" hint="none of it is a tested call" className="mt-1">
      <div>
        <Readings readings={p.readings} side="buy" />
      </div>
      <div className="mt-2 text-sm">
        <p className="text-xs uppercase tracking-wider text-muted">Business notes, logged only, never part of the score</p>
        {p.notes.length ? (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {p.notes.map((n) => (
              <li key={`${n.kind}-${n.asOf}`}>{n.text}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted">The site holds no business figures for this stock this month, so there are no notes.</p>
        )}
      </div>
      <StockFactsFor symbol={p.symbol} className="mt-2" />
      <TiltChip symbol={p.symbol} className="mt-1" />
      <FilingFlagChip symbol={p.symbol} />
      <PickLean symbol={p.symbol} />
      </Fold>
    </article>
  );
}

function AvoidTable({ rows, asOf, ranked, engineVerdict, onOpen }: { rows: AvoidPick[]; asOf: string; ranked?: number; engineVerdict: string; onOpen?: (pick: { symbol: string; name: string }) => void }) {
  return (
    <div className="mt-3 space-y-2">
      {rows.map((a) => (
        <details key={a.symbol} className="rounded-lg border border-border">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 px-3 py-1 text-sm">
            <span className="font-mono font-semibold">{a.symbol}</span>
            <span className="text-muted">{a.name}</span>
            <span className="ml-auto font-mono">{price(a.close)}</span>
            <span className="w-full text-xs text-muted">{engineVerdict === "PASS ON HISTORY" ? "Points down; that kind of pick passed its test." : "Points down, but that kind of pick failed its test: no call."}</span>
          </summary>
          <div className="border-t border-border px-3 py-2 text-sm">
            <div className="mb-2">
              <WhyCard side="avoid" readings={a.readings} engineVerdict={engineVerdict} />
            </div>
            {onOpen && (
              <button type="button" onClick={() => onOpen({ symbol: a.symbol, name: a.name })} className="mb-2 min-h-11 rounded-md border border-border px-3 text-sm text-primary sm:min-h-0 sm:py-1">
                Open the {a.symbol} chart
              </button>
            )}
            <p className="text-xs text-muted">
              {a.sector}. Price at the {monthName(asOf)} month-end: {price(a.close)}. {a.monthsHeld === 0 ? "New on the list this month." : `On the list since ${monthName(a.bought)}, ${monthsWord(a.monthsHeld)}.`}
            </p>
            <p className="text-xs text-muted" title={SCORE_GLOSS}>
              Model score <span className="font-mono">{scoreText(a.score)}</span>, place <span className="font-mono">{placeText(a.place, ranked)}</span> scored (a higher place number is a lower rank). {Number.isFinite(a.weight) ? `Counts as ${pct(a.weight, 1)} of this list.` : ""}
            </p>
            <div className="mt-1">
              <Readings readings={a.readings} side="avoid" />
            </div>
            <StockFactsFor symbol={a.symbol} className="mt-2" />
            <TiltChip symbol={a.symbol} className="mt-1" />
          </div>
        </details>
      ))}
    </div>
  );
}

// Defined once, outside the list: a row made inside the list was rebuilt on every redraw, which made the page jump.
const NotLiveRow = ({ e, side, verdict, cut = "", onOpen }: { cut?: string; e: ListEntry; side: "buy" | "avoid"; verdict: string; onOpen?: (pick: { symbol: string; name: string }) => void }) => (
    <li className={`flex flex-wrap items-baseline gap-x-3 border-t border-border py-1.5 text-sm ${cut}`}>
      <span className="w-full text-xs">{side === "buy" ? "Points up" : "Points down"}{verdict === "PASS ON HISTORY" ? "; that kind of pick passed its test." : ", but that kind of pick failed its test: no call."}</span>
      {onOpen ? (
        <SiteLink to={marketLink(e.symbol)} className="inline-flex min-h-11 min-w-11 items-center font-mono font-semibold text-primary no-underline hover:underline sm:min-h-0 sm:min-w-0" title="Open the chart">{e.symbol}</SiteLink>
      ) : (
        <span className="font-mono font-semibold">{e.symbol}</span>
      )}
      <span className="text-muted">{e.sector}</span>
      <span className="ml-auto font-mono">{price(e.price)}</span>
      <span className="w-full text-xs text-muted" title={SCORE_GLOSS}>
        On the list since {monthName(e.bought)}. Model score <span className="font-mono">{scoreText(e.score)}</span>, place <span className="font-mono">{placeText(e.place)}</span> among the stocks scored that month.
      </span>
      <StockFactsFor symbol={e.symbol} className="w-full" />
      <TiltChip symbol={e.symbol} />
      <LaggardMark symbol={e.symbol} className="" />
    </li>
  );

function NotLiveLists({ r, onOpen }: { r: PicksResults; onOpen?: (pick: { symbol: string; name: string }) => void }) {
  // nav2: in a sub-tab each list scrolls inside its column (every name kept); "Everything" runs them full length.
  const dense = !usePageView().all;
  // tabs26: on "Everything" a phone starts each list with its first eight names (picks/all stood at 18,559 px).
  const buyRows = usePhoneRows(8, dense ? 0 : r.lastLists.buy.length, "names");
  const avoidRows = usePhoneRows(8, dense ? 0 : r.lastLists.avoid.length, "names");
  const boxed = dense ? "mt-1 max-h-[65vh] overflow-auto rounded-lg border border-border px-2" : "mt-1";
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">The lists when the history ended</h3>
        <Pill tone="muted" dot>
          Not live
        </Pill>
      </div>
      <p className="mt-1 text-sm text-muted">
        These are the lists the rule held at the {monthName(r.lastLists.asOf)} month-end, the last month of its history test. They are not live picks: no stop, size or pretend money is attached to them. The first live lists are written at the {monthName(r.statsUsedAt ? nextMonthLabel(r.statsUsedAt) : null)} month-end, before the next month's first trading session opens. Prices shown are the month-end closes as printed then, the prices the under ${PICKS_RULE.minPrice} rule uses.
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        {/* Stocks round 5: turnover from the lists themselves (on the list since the month-end: new), and a CSV. */}
        {(() => {
          const all = [...r.lastLists.buy, ...r.lastLists.avoid];
          const fresh = all.filter((e) => e.bought === r.lastLists.asOf).length;
          return all.length && r.lastLists.asOf ? <span>Turnover at the {monthName(r.lastLists.asOf)} month-end: {fresh} of {all.length} names were new to the lists.</span> : null;
        })()}
        <CsvButton name={`model-picks-history-${r.lastLists.asOf ?? "lists"}`} header={["list", "symbol", "sector", "place", "score", "month_end_close", "on_list_since"]} rows={[...r.lastLists.buy.map((e) => ["highest", e.symbol, e.sector, e.place, e.score, e.price, e.bought]), ...r.lastLists.avoid.map((e) => ["lowest", e.symbol, e.sector, e.place, e.score, e.price, e.bought])]} />
      </p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold">{r.buyHeading}</h4>
          <ul className={boxed} tabIndex={dense ? 0 : undefined} aria-label={dense ? `${r.buyHeading}, scrolls` : undefined}>
            {r.lastLists.buy.map((e, i) => (
              <NotLiveRow key={e.symbol} e={e} cut={buyRows.rowClass(i)} side="buy" verdict={r.verdicts.buy} onOpen={onOpen} />
            ))}
          </ul>
          {buyRows.more}
        </div>
        <div>
          <h4 className="text-sm font-semibold">What the model ranks lowest</h4>
          <ul className={boxed} tabIndex={dense ? 0 : undefined} aria-label={dense ? "What the model ranks lowest, scrolls" : undefined}>
            {r.lastLists.avoid.map((e, i) => (
              <NotLiveRow key={e.symbol} e={e} cut={avoidRows.rowClass(i)} side="avoid" verdict={r.verdicts.avoid} onOpen={onOpen} />
            ))}
          </ul>
          {avoidRows.more}
        </div>
      </div>
    </section>
  );
}

function nextMonthLabel(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
}

function Balances({ plain, stops }: { plain: PaperAccount | null; stops: PaperAccount | null }) {
  if (!plain || !stops) {
    return (
      <section className="rounded-xl border border-border bg-surface p-4">
        <h3 className="text-base font-semibold">Pretend money</h3>
        <p className="mt-1 text-sm text-muted">
          Three pretend accounts of {dollars(PAPER_START)} each start at the first live month-end: one follows the highest-ranked list and sells a stock when its stop is hit, one follows the same list with no stops, and one holds the same money in every stock. Nothing has been put in yet.
        </p>
      </section>
    );
  }
  // A month the average of every stock could not be measured leaves that account where it was and is named here, not counted as 0%.
  const skipped = paperComparison(plain).skipped;
  const skippedOf = new Set(skipped);
  const skippedNote = skipped.length ? ` Not measured: ${skipped.map((m) => monthName(m)).join(", ")}; it is left where it was for ${skipped.length === 1 ? "that month" : "those months"} rather than grown by 0%, so compare the lists with it over the other months only.` : "";
  const tiles: Array<[string, number, string]> = [
    ["The list, with stops", stops.balance, `A stock that closes at or below its stop is sold at that close, and its money sits in cash until the month-end. ${dollars(stops.costPaid)} of pretend cost paid so far.`],
    ["The list, no stops", plain.balance, `Follows the list exactly, paying 0.10% of every amount traded. ${dollars(plain.costPaid)} of pretend cost paid so far.`],
    ["The same money in every stock", plain.yard, `Every stock in the site's list in equal amounts, rebalanced each month, no cost.${skippedNote}`],
  ];
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Pretend money</h3>
        <Pill tone="muted">Pretend money, no real trades</Pill>
      </div>
      <p className="mt-1 text-sm text-muted">
        Each account began with {dollars(PAPER_START)} at the {monthName(plain.since)} month-end. Balances are at the {monthName(plain.asOf)} month-end and are updated once a month.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="rounded-lg border border-border p-3">
            <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
            <p className="font-mono text-2xl">{dollars(value)}</p>
            <p className={`text-xs ${value >= PAPER_START ? "text-up" : "text-down"}`}>
              {value >= PAPER_START ? "Up" : "Down"} {pct(Math.abs(value / PAPER_START - 1), 1)} since the start
            </p>
            <p className="mt-1 text-xs text-muted">{note}</p>
          </div>
        ))}
      </div>
      {stops.trades.length > 0 && (
        <Fold summary={`Every pretend trade in the account with stops (${stops.trades.length}), with the reason`} className="mt-3">
          <ul className="space-y-1 text-xs">
            {stops.trades.map((t, k) => (
              <li key={`${t.month}-${t.side}-${t.symbol}-${k}`}>
                <span className="text-muted">{monthName(t.month)}:</span> {t.side === "buy" ? "bought" : "sold"} {dollars(t.dollars)} of <span className="font-mono">{t.symbol}</span>. <span className="text-muted">{t.reason}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {plain.trades.length > 0 && (
        <Fold summary={`Every pretend trade in the account with no stops (${plain.trades.length}), with the reason`} className="mt-3">
          <ul className="space-y-1 text-xs">
            {plain.trades.map((t, k) => (
              <li key={`${t.month}-${t.side}-${t.symbol}-${k}`}>
                <span className="text-muted">{monthName(t.month)}:</span> {t.side === "buy" ? "bought" : "sold"} {dollars(t.dollars)} of <span className="font-mono">{t.symbol}</span>. <span className="text-muted">{t.reason}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {(plain.months.length > 0 || stops.months.length > 0) && (
        <Fold summary="The three balances month by month" hint={`${Math.max(plain.months.length, stops.months.length)} month-ends`} className="mt-3">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] text-left font-mono text-xs">
              <thead className="uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-1 pr-3 font-sans font-medium">Month-end</th>
                  <th className="py-1 pr-3 text-right font-sans font-medium">With stops</th>
                  <th className="py-1 pr-3 text-right font-sans font-medium">No stops</th>
                  <th className="py-1 text-right font-sans font-medium">Every stock</th>
                </tr>
              </thead>
              <tbody>
                {[...new Set([...plain.months, ...stops.months].map((m) => m.month))].sort().reverse().map((month) => {
                  const a = stops.months.find((m) => m.month === month);
                  const b = plain.months.find((m) => m.month === month);
                  return (
                    <tr key={month} className="border-t border-border">
                      <td className="py-1 pr-3 font-sans">{monthName(month)}</td>
                      <td className="py-1 pr-3 text-right">{a ? dollars(a.balance) : "–"}</td>
                      <td className="py-1 pr-3 text-right">{b ? dollars(b.balance) : "–"}</td>
                      <td className="py-1 text-right">{b ? dollars(b.yard) : a ? dollars(a.yard) : "–"}{skippedOf.has(month) ? <span className="font-sans text-muted">, not measured</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
      {(plain.positions.length > 0 || stops.positions.length > 0) && (
        <Fold summary="What each account holds" hint={`at the ${monthName(plain.asOf)} month-end`} className="mt-3">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] text-left font-mono text-xs">
              <thead className="uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-1 pr-3 font-sans font-medium">Stock</th>
                  <th className="py-1 pr-3 text-right font-sans font-medium">With stops</th>
                  <th className="py-1 pr-3 text-right font-sans font-medium">No stops</th>
                  <th className="py-1 text-right font-sans font-medium">Month-end price</th>
                </tr>
              </thead>
              <tbody>
                {[...new Set([...plain.positions, ...stops.positions].map((x) => x.symbol))].sort().map((symbol) => {
                  const a = stops.positions.find((x) => x.symbol === symbol);
                  const b = plain.positions.find((x) => x.symbol === symbol);
                  return (
                    <tr key={symbol} className="border-t border-border">
                      <td className="py-1 pr-3">{symbol}</td>
                      <td className="py-1 pr-3 text-right">{a ? dollars(a.dollars) : "–"}</td>
                      <td className="py-1 pr-3 text-right">{b ? dollars(b.dollars) : "–"}</td>
                      <td className="py-1 text-right">{(a?.close ?? b?.close) != null ? price(a?.close ?? b?.close) : "–"}</td>
                    </tr>
                  );
                })}
                <tr className="border-t border-border text-muted">
                  <td className="py-1 pr-3 font-sans">In stocks</td>
                  <td className="py-1 pr-3 text-right">{dollars(stops.positions.reduce((sum, x) => sum + x.dollars, 0))}</td>
                  <td className="py-1 pr-3 text-right">{dollars(plain.positions.reduce((sum, x) => sum + x.dollars, 0))}</td>
                  <td className="py-1 text-right"></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">Pretend dollars in each stock. A dash in the stops column means that account does not hold it, for instance after its stop was hit; whatever an account's balance holds beyond its stocks is sitting in cash.</p>
        </Fold>
      )}
      <p className="mt-2 text-xs text-muted">Fake dollars only: nothing is bought or sold anywhere. Live prices here do not fold in dividends. {LIVE_CAVEAT}</p>
    </section>
  );
}

/** Shown beside every live figure (review fix R5): the caveats the register requires wherever a result is shown. */
const LIVE_CAVEAT =
  "The stocks scored are the site's list of today's US companies worth $1 billion or more, so companies that failed before today are missing, and each stock's sector is the one it has today. A stock whose prices stop for a month, as when a company fails or is bought out, counts as unchanged that month and is left out of the counts of picks, which flatters these figures.";

const total = (months: Array<{ port: number; yard: number }>, key: "port" | "yard") => months.reduce((a, m) => a * (1 + m[key]), 1) - 1;

const STATUS_WORDS: Record<string, string> = {
  "too few": "Too few graded months to say anything yet",
  collecting: "Still collecting graded months",
  PASS: "Ahead of the average stock on the forward test",
  "NO EDGE": "No edge on the forward test",
  VOID: "No valid forward result",
};

function Record({ board, history }: { board: PicksBoard | null; history: PicksResults }) {
  const h = history.buy?.whole ?? null;
  const rec = board?.record ?? null;
  const t = board?.tally ?? null;
  const j = t?.judgement ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">The record</h3>
      {h && (
        <p className="mt-1 text-sm">
          On history, the {PICKS_RULE.slots} highest-ranked stocks at equal amounts returned {signedPct(h.list.yearly)} a year after costs ({YEARLY_BASIS}), against {signedPct(h.average.yearly)} for the average stock (a gap {sureWords(h.gap.t)}). Their worst fall from a peak was {pct(Math.abs(h.list.worstFall))}, against {pct(Math.abs(h.average.worstFall))}. Of {h.picks.toLocaleString("en-US")} picks, {pct(h.hitRate)} beat the average stock while held, {pct(h.missRate)} trailed it, and {pct(h.lostMoney)} lost money outright. No model picks only winners. {history.survivorNote} {history.sectorNote}
        </p>
      )}
      <div className="mt-3 rounded-lg border border-border p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold">Since the lists went live</p>
          {t && <Pill tone={(j?.buy.status ?? t.buy.status) === "PASS" ? "up" : "muted"} dot>{STATUS_WORDS[j?.buy.status ?? t.buy.status]}</Pill>}
        </div>
        {!rec || rec.months === 0 ? (
          <p className="mt-1 text-sm text-muted">
            No live month has been graded yet. A month is graded once the following month-end's prices exist. The forward record says nothing before 24 graded months and is judged once, at 36, with the same bar as the history test.
          </p>
        ) : (
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm">
            <li>
              {monthsWord(rec.months)} graded. The highest-ranked list at equal amounts, after costs and with no stops,{" "}
              {rec.months >= 12 ? `returned ${signedPct(rec.list?.yearly)} a year (the average month × 12, not compounded), against ${signedPct(rec.average?.yearly)} for the average stock.` : `returned ${signedPct(total(t?.buyMonths ?? [], "port"))} over those months in all, against ${signedPct(total(t?.buyMonths ?? [], "yard"))} for the average stock. A yearly figure is not shown before 12 months.`}{" "}
              Worst fall from a peak: {fallText(rec.list?.worstFall)}, against {fallText(rec.average?.worstFall)} for the average stock.
            </li>
            <li>
              Counting each pick once for each graded month it was listed ({rec.stockMonths.toLocaleString("en-US")} in all), {pct(rec.beat)} beat the average stock that month and {pct(rec.trailed)} did not; {pct(rec.lost)} lost money that month. {rec.stoppedOut ? `${rec.stoppedOut} were sold at their stop in the account with stops.` : ""}
            </li>
            {rec.avoidStockMonths > 0 && (
              <li>
                Counting the lowest-ranked stocks the same way ({rec.avoidStockMonths.toLocaleString("en-US")} in all), {pct(rec.avoidTrailed)} did trail the average stock that month; {pct(rec.avoidLost)} lost money that month.
              </li>
            )}
            <li>Live prices do not fold in dividends, for the lists or for the average stock. {LIVE_CAVEAT}</li>
            <li>{j ? `Judged once, at ${j.months} graded months through ${monthName(j.through)}: ${j.buy.note}.` : t?.buy.note ? `${t.buy.note.charAt(0).toUpperCase()}${t.buy.note.slice(1)}.` : ""}</li>
          </ul>
        )}
        {t && (t.buyMonths.length > 0 || t.avoidMonths.length > 0) && (
          <Fold summary="Every graded month" hint={`${t.buyMonths.length} for the highest-ranked list, ${t.avoidMonths.length} for the lowest-ranked`} className="mt-2">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left font-mono text-xs">
                <thead className="uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-sans font-medium">Month to</th>
                    <th className="py-1 pr-3 text-right font-sans font-medium">Highest-ranked list</th>
                    <th className="py-1 pr-3 text-right font-sans font-medium">Average stock</th>
                    <th className="py-1 pr-3 text-right font-sans font-medium">Ahead or behind</th>
                    <th className="py-1 pr-3 text-right font-sans font-medium">Lowest-ranked list</th>
                    <th className="py-1 text-right font-sans font-medium">Against the average</th>
                  </tr>
                </thead>
                <tbody>
                  {[...new Set([...t.buyMonths, ...t.avoidMonths].map((m) => m.month))].sort().reverse().map((month) => {
                    const b = t.buyMonths.find((m) => m.month === month);
                    const a = t.avoidMonths.find((m) => m.month === month);
                    return (
                      <tr key={month} className="border-t border-border">
                        <td className="py-1 pr-3 font-sans">{/^\d{4}-\d{2}$/.test(month) ? monthName(month) : month}</td>
                        <td className="py-1 pr-3 text-right">{b ? signedPct(b.port, 2) : "–"}</td>
                        <td className="py-1 pr-3 text-right">{b ? signedPct(b.yard, 2) : a ? signedPct(a.yard, 2) : "–"}</td>
                        <td className={`py-1 pr-3 text-right ${b ? (b.port >= b.yard ? "text-up" : "text-down") : ""}`}>{b ? signedPct(b.port - b.yard, 2) : "–"}</td>
                        <td className="py-1 pr-3 text-right">{a ? signedPct(a.port, 2) : "–"}</td>
                        <td className="py-1 text-right">{a ? signedPct(a.port - a.yard, 2) : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted">
              The highest-ranked list is after costs and with no stops. The lowest-ranked list is doing what the model expects when it is behind the average stock. {t.buy.pending ? `${t.buy.pending} month${t.buy.pending === 1 ? " is" : "s are"} written down and waiting for prices. ` : ""}
              {t.buy.gap ? `Highest-ranked list: average gap ${signedPct(t.buy.gap.mean, 2)} a month over ${monthsWord(t.buy.gap.months)}, ${marginClause(t.buy.gap)}; ahead in ${t.buy.ahead} of ${t.buy.graded}. ` : ""}
              {t.avoid.gap ? `Lowest-ranked list: it ${t.avoid.gap.mean >= 0 ? "trailed" : "beat"} the average stock by ${pct(Math.abs(t.avoid.gap.mean), 2)} a month on average, ${marginClause(t.avoid.gap)}; behind in ${t.avoid.ahead} of ${t.avoid.graded}. ` : ""}
              A handful of months says nothing either way.
            </p>
          </Fold>
        )}
      </div>
    </section>
  );
}

/** This month's fit and the comings and goings on both lists, as stored with the month-end. */
function MonthDetail({ state, part }: { state: NonNullable<PicksBoard["state"]>; part: "buy" | "avoid" }) {
  const fit = state.fit;
  const buyBuys = state.buyBuys ?? [];
  const avoidBuys = state.avoidBuys ?? [];
  const avoidSells = state.avoidSells ?? [];
  const noStop = state.noStop ?? [];
  if (part === "avoid") {
    if ((!avoidBuys.length && !avoidSells.length) || state.first) return null;
    return (
      <Fold summary="Changes on this list this month" hint={`${avoidBuys.length} joined, ${avoidSells.length} left`} className="mt-3">
        <ul className="space-y-1 text-xs">
          {avoidBuys.map((b) => (
            <li key={`in-${b.symbol}`}>
              Joined: <span className="font-mono">{b.symbol}</span> {b.name} ({b.sector}), place {placeText(b.place, state.ranked)}. <span className="text-muted">{b.reason}</span>
            </li>
          ))}
          {avoidSells.map((x) => (
            <li key={`out-${x.symbol}`}>
              Left: <span className="font-mono">{x.symbol}</span> {x.name} after {monthsWord(x.monthsHeld)}{x.place != null ? `, now at place ${placeText(x.place, state.ranked)}` : ""}. <span className="text-muted">{x.reason}</span>
            </li>
          ))}
        </ul>
      </Fold>
    );
  }
  return (
    <>
      {buyBuys.length > 0 && !state.first && (
        <Fold summary={`Joined the list this month (${buyBuys.length})`} className="mt-3">
          <ul className="space-y-1 text-xs">
            {buyBuys.map((b) => (
              <li key={b.symbol}>
                <span className="font-mono">{b.symbol}</span> {b.name} ({b.sector}), place {placeText(b.place, state.ranked)}. <span className="text-muted">{b.reason}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <Fold summary="The model's fit this month" hint="the weights behind every score" className="mt-3">
        <p className="text-xs text-muted">
          {state.first ? "This was the first live month-end, so every slot was filled from the ranking. " : ""}
          The weights were learned from {fit?.rows != null ? fit.rows.toLocaleString("en-US") : "–"} past stock-months{fit?.through ? `, through ${monthName(fit.through)}` : ""}. A positive weight means a higher reading raised the score; a negative one means it lowered it. {state.yard != null && Number.isFinite(state.yard) ? `The average stock returned ${signedPct(state.yard, 2)} in the month to the ${monthName(state.asOf)} month-end. ` : ""}
          Written {state.at ? state.at.slice(0, 10) : "–"}.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[24rem] text-left text-xs">
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Reading</th>
                <th className="py-1 text-right font-medium">Weight</th>
              </tr>
            </thead>
            <tbody>
              {READINGS.map((r, k) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="py-1 pr-3">{r.label}</td>
                  <td className="py-1 text-right font-mono">{fit?.weights?.[k] != null && Number.isFinite(fit.weights[k]) ? `${fit.weights[k] < 0 ? "−" : "+"}${Math.abs(fit.weights[k]).toFixed(4)}` : "–"}</td>
                </tr>
              ))}
              <tr className="border-t border-border text-muted">
                <td className="py-1 pr-3">Starting point before any reading (the intercept)</td>
                <td className="py-1 text-right font-mono">{fit?.intercept != null && Number.isFinite(fit.intercept) ? `${fit.intercept < 0 ? "−" : "+"}${Math.abs(fit.intercept).toFixed(4)}` : "–"}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {noStop.length > 0 && <p className="mt-2 text-xs text-muted">No stop could be set for {noStop.join(", ")}: too few daily prices to measure the usual move.</p>}
        <p className="mt-2 text-xs text-muted">These weights are how the model ranks, not a finding: the highest-ranked list did not beat the average stock on past data.</p>
      </Fold>
    </>
  );
}

/**
 * The Picks page (register 2026-12-02-picks-engine): the history verdict first, then the model's
 * highest-ranked list as pick cards, the lowest-ranked list, the three pretend accounts side by side,
 * the record, and the full history record.
 */
export function Picks({ onOpen }: { onOpen?: (pick: { symbol: string; name: string }) => void } = {}) {
  const fetchBoard = useServerFn(loadPicksBoard);
  // Stocks round 5: this browser's last copy shows at once, marked with its time, until the fresh read lands.
  const r = useStoredRead<PicksLoad>("picks", () => fetchBoard(), (l) => !!l?.board?.state);
  const load = r.value ?? (r.loading ? undefined : null);
  return (
    <>
      <CopyNote at={r.copyAt} failed={r.failed} />
      <PicksView load={load} onOpen={onOpen} />
    </>
  );
}

/** The page itself, from a loaded board: undefined while loading, null when the load failed. */
export function PicksView({ load, onOpen }: { load: PicksLoad | null | undefined; onOpen?: (pick: { symbol: string; name: string }) => void }) {
  const history = load?.history ?? picksEngineResults;
  const board = load?.board ?? null;
  const state = board?.state ?? null;
  const hits = board?.stopsLive && state && board.stopsLive.asOf === state.asOf ? board.stopsLive.hits : {};
  const buyPassed = history.verdicts.buy === "PASS ON HISTORY";
  // The newest stored close for each listed stock, from the month-end close and the scan's daily moves since (no outside request).
  const fetchSince = useServerFn(loadSinceDay);
  const [since, setSince] = useState<SinceDay | null>(null);
  const [view, setView] = useState<"cards" | "table">("cards");
  const [sortBy, setSortBy] = useState<"rank" | "moved" | "name" | "longest">("rank");
  const [sector, setSector] = useState<string>("all");
  const monthEnd = state?.asOf ? (state.asOf.length === 7 ? lastSessionOfMonth(`${state.asOf}-01`) : state.asOf) : "";
  const symbols = (state?.buy ?? []).map((p) => p.symbol).join(",");
  useEffect(() => {
    if (!monthEnd || !symbols) return;
    let alive = true;
    fetchSince({ data: { symbols: symbols.split(","), after: monthEnd } }).then((got) => alive && setSince(got)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [fetchSince, monthEnd, symbols]);
  const sectors = [...new Set((state?.buy ?? []).map((p) => p.sector || "Other"))].sort();
  const shownBuy = (state?.buy ?? [])
    .filter((p) => sector === "all" || (p.sector || "Other") === sector)
    .map((p) => ({ p, n: pickNow(p, since) }))
    .sort((a, b) =>
      sortBy === "name"
        ? a.p.symbol.localeCompare(b.p.symbol)
        : sortBy === "moved"
          ? (b.n?.vsEntry ?? -Infinity) - (a.n?.vsEntry ?? -Infinity)
          : sortBy === "longest"
            ? b.p.monthsHeld - a.p.monthsHeld
            : (a.p.place ?? Infinity) - (b.p.place ?? Infinity),
    );
  // tabs11: each listed stock's one BUY or NOT A BUY today (its Screener row's reading). The model's direction is the
  // same for every row and its test failed, so it is said once above the table instead of on every row.
  const listed = (state?.buy ?? []).map((p) => p.symbol);
  const read = useSignalCells(listed);
  const anyLatest = shownBuy.some((x) => x.n != null);
  const anyStop = shownBuy.some((x) => x.n?.toStop != null);
  const sectorMix = Object.entries((state?.buy ?? []).reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.sector || "Other"]: (acc[p.sector || "Other"] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4">
        <PicksAnswer history={history} />
        <p className="mt-3 text-sm">{VERDICT_WORDS.buy[history.verdicts.buy]}</p>
        <p className="mt-1 text-sm">{VERDICT_WORDS.avoid[history.verdicts.avoid]}</p>
        <h2 className="mt-3 text-lg font-semibold">Picks: one learned score, re-fitted each month</h2>
        <p className="mt-1 text-sm text-muted">The stocks the model ranks highest and lowest this month.</p>
        <Fold summary="How this works" hint="the score, its record and limits" className="mt-3" inset>
        <p className="text-sm text-muted">
          Each month-end the model scores every stock in the site's list from nine readings of its past prices, with weights learned only from earlier months, and names the {PICKS_RULE.slots} highest and the {PICKS_RULE.slots} lowest scores. Both lists are written down before the next month's prices exist, and graded against the average stock once they do. {buyPassed ? "" : "Because the highest-ranked list did not beat the average stock on history, it is shown as what the model ranks highest, not as anything to buy. It is still logged every month, so the running record can be checked."}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-muted">
          <li>This is one rule, the same for every reader. It knows nobody's circumstances, it is not advice about anyone's money, and the site places no trades.</li>
          <li>No model picks only winners. On history, {pct(history.buy?.whole.missRate)} of the highest-ranked picks trailed the average stock while held, and {pct(history.buy?.whole.lostMoney)} lost money outright.</li>
          <li>{history.survivorNote}</li>
          <li>{history.sectorNote}</li>
        </ul>
        </Fold>
        {load === undefined && <p className="mt-2 text-sm text-muted">Loading the live lists.</p>}
        {load === null && <p className="mt-2 text-sm text-muted">The live lists could not be loaded just now. The history below is complete.</p>}
        {load?.unavailable && <p className="mt-2 text-sm text-muted">The live lists are not available on this site: {load.unavailable}</p>}
        {board?.refusal && <p className="mt-2 text-sm text-muted">The price feed refused a request on {board.refusal.at.slice(0, 10)}, so reads are paused for a day.</p>}
        {board?.skipped.length ? (
          <p className="mt-2 text-sm text-muted">
            Month-ends skipped, never written late: {board.skipped.map((s) => `${monthName(s.month)} (${s.reason})`).join("; ")}.
          </p>
        ) : null}
      </section>

      <ViewBar />
      <View k="lists" className="space-y-4">
      {board?.takenDown ? (
        <section className="rounded-xl border border-border bg-surface p-4 text-sm">
          The forward record was judged with no edge and the highest-ranked list behind the average stock, so, as the rule written in advance says, the lists have come down. The record below stays.
        </section>
      ) : state ? (
        <>
          <section className="rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">{history.buyHeading}</h3>
              <Pill tone="muted" dot>
                {monthName(state.asOf)} month-end
              </Pill>
            </div>
            <p className="mt-1 text-sm text-muted">
              {state.buy.length} stocks from {state.ranked.toLocaleString("en-US")} scored.{" "}
              {/* Stocks round 5: turnover, from the list itself (descriptive; nothing re-scored). */}
              {(() => {
                const fresh = state.buy.filter((p) => p.monthsHeld === 0).length;
                const left = state.buySells.length;
                return state.buy.length ? `Turnover this month: ${fresh} new, ${left} left (${Math.round((fresh / state.buy.length) * 100)}% of the list is new).` : "";
              })()}
            </p>
            <Fold summary="How this list works" hint="sectors, stops and prices" className="mt-2" inset>
            <p className="text-sm text-muted">
              {state.buy.length} stocks, at most {PICKS_RULE.maxPerSector} from one sector, none under ${PICKS_RULE.minPrice}, from {state.ranked.toLocaleString("en-US")} scored. A stock stays while its score is in the top fifth, the best {state.fifth.toLocaleString("en-US")}. The stop is where the stock would be down 2.5 times its usual 20-session move from its entry price, checked on daily closes.
              {state.stopsHit.length ? ` In the month to the ${monthName(state.asOf)} month-end, ${state.stopsHit.length} stop${state.stopsHit.length === 1 ? " was" : "s were"} hit: ${state.stopsHit.map((h) => h.symbol).join(", ")}.` : ""}
              {state.unchecked.length ? ` The daily prices of ${state.unchecked.join(", ")} could not be read at the month-end, so their stops were not checked that month.` : ""}
            </p>
            <p className="mt-1 text-xs text-muted">
              {board?.stopsLive?.checked && board.stopsLive.asOf === state.asOf ? `Stops checked on daily closes through ${dayName(board.stopsLive.checked)}.` : "Stops since the month-end have not been checked yet."}
              {since?.day ? ` Latest closes are the daily scan's, through ${dayName(since.day)}.` : ""}
            </p>
            {sectorMix.length > 0 && (
              <p className="mt-1 text-xs text-muted">Sector mix: {sectorMix.map(([name, n]) => `${name} ${n}`).join(" · ")}.</p>
            )}
            </Fold>
            <Fold summary="View, sort and filter" hint={`${shownBuy.length} of ${state.buy.length} shown`} className="mt-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <div className="flex gap-2" role="group" aria-label="View">
                  {(["cards", "table"] as const).map((v) => (
                    <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} className={`min-h-11 rounded-md border px-3 text-sm sm:min-h-0 sm:py-1 ${view === v ? "border-primary text-primary" : "border-border text-muted"}`}>{v === "cards" ? "Cards" : "Compact table"}</button>
                  ))}
                </div>
                <label className="flex items-center gap-1 text-xs">
                  Sort
                  <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="min-h-11 rounded border border-border bg-surface px-2 sm:min-h-0">
                    <option value="rank">model's rank</option>
                    <option value="moved">most up since listed</option>
                    <option value="longest">longest on the list</option>
                    <option value="name">symbol A to Z</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs">
                  Sector
                  <select value={sector} onChange={(e) => setSector(e.target.value)} className="min-h-11 rounded border border-border bg-surface px-2 sm:min-h-0">
                    <option value="all">every sector</option>
                    {sectors.map((x) => (
                      <option key={x} value={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <CsvButton name={`model-picks-${state.asOf}`} header={["symbol", "name", "sector", "model_place", "of_scored", "month_end_close", "on_list_since", "months_on_list", "weight", "entry_close"]} rows={shownBuy.map(({ p }) => [p.symbol, p.name, p.sector, p.place, state.ranked, p.close, p.bought, p.monthsHeld, p.weight, p.entry])} />
              </div>
            </Fold>
            <StockBuyState read={read} className="mt-2" />
            {view === "table" ? (
              <div className="mt-3 overflow-x-auto">
                <p className="mb-1 text-xs text-muted">Every row is one the model ranks high, {history.verdicts.buy === "PASS ON HISTORY" ? "a kind of pick that passed its registered test" : "a kind of pick that failed its registered test"}; the Signal column is each stock&apos;s own reading.</p>
                <table className="w-full text-left text-xs">
                  <thead className="text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="sticky left-0 bg-surface py-1 pr-2 font-medium">Stock</th>
                      <th className="px-2 py-1 font-medium" title="The stock's one BUY or NOT A BUY after the last stored close: the same reading as its Screener row and market page. The model's rank is not a reading.">Signal</th>
                      <th className="px-2 py-1 text-right font-medium" title="The model's rank among every stock it scored this month: 1 is its highest">Rank</th>
                      <th className="px-2 py-1 text-right font-medium" title={NOW_HEADER_TITLE}>Now</th>
                      {anyLatest && <th className="px-2 py-1 text-right font-medium" title="The newest close the site has stored (not a live price)">Latest close</th>}
                      {anyLatest && <th className="px-2 py-1 text-right font-medium" title="Change from the month-end price it was listed at">Since listed</th>}
                      {anyStop && <th className="py-1 pl-2 text-right font-medium" title="How far the latest close is above the stop level (down 2.5 usual moves from entry)">Room above stop</th>}
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {shownBuy.map(({ p, n }, ri) => {
                      return (
                        <tr key={p.symbol} onClick={onOpen ? () => onOpen({ symbol: p.symbol, name: p.name }) : undefined} tabIndex={onOpen ? (ri === 0 ? 0 : -1) : undefined} data-row-click={onOpen ? "" : undefined} title={onOpen ? "Open the chart" : undefined} className={`border-t border-border ${onOpen ? "cursor-pointer hover:bg-surface-2" : ""} ${hits[p.symbol] ? "text-down" : ""}`}>
                          <td className="sticky left-0 bg-surface py-1.5 pr-2">{p.symbol}{hits[p.symbol] ? <span className="ml-1 font-sans">stop hit</span> : null}<TiltChip symbol={p.symbol} className="ml-1" /><LaggardMark symbol={p.symbol} /></td>
                          <td className="px-2 py-1.5 font-sans"><SignalCellView cell={read.cells.get(p.symbol)} notRead={read.notRead.get(p.symbol)} /></td>
                          <td className="px-2 py-1.5 text-right">{placeText(p.place)}</td>
                          <td className="px-2 py-1.5 text-right font-sans"><NowCell id={p.symbol} /></td>
                          {anyLatest && <td className="px-2 py-1.5 text-right">{n ? price(n.last) : "–"}</td>}
                          {anyLatest && <td className="px-2 py-1.5 text-right">{n?.vsEntry == null ? "–" : signedPct(n.vsEntry)}</td>}
                          {anyStop && <td className="py-1.5 pl-2 text-right">{n?.toStop == null ? "–" : signedPct(n.toStop)}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {shownBuy.map(({ p, n }) => (
                  <PickCard key={p.symbol} p={p} asOf={state.asOf} hit={hits[p.symbol] ?? null} ranked={state.ranked} now={n} engineVerdict={history.verdicts.buy} onOpen={onOpen} read={read} />
                ))}
              </div>
            )}
            {state.buySells.length > 0 && (
              <Fold summary={`Left the list this month (${state.buySells.length})`} className="mt-3">
                <ul className="space-y-1 text-xs">
                  {state.buySells.map((s) => (
                    <li key={s.symbol}>
                      <span className="font-mono">{s.symbol}</span> {s.name} ({s.sector}), on the list since {monthName(s.bought)}, after {monthsWord(s.monthsHeld)}{s.place != null ? `; now at place ${placeText(s.place, state.ranked)}` : ""}. <span className="text-muted">{s.reason}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
            <MonthDetail state={state} part="buy" />
          </section>
          <section className="rounded-xl border border-border bg-surface p-4">
            <h3 className="text-base font-semibold">What the model ranks lowest</h3>
            <p className="mt-1 text-sm text-muted">
              The {state.avoid.length} lowest scores by the same rules. Nobody is assumed to sell these short; the list is graded on whether it trails the average stock.
              {history.avoid && history.avoid.whole.gap.mean < 0 ? " On history it did not: as a whole the lowest-ranked list did better than the average stock." : ""}
            </p>
            <AvoidTable rows={state.avoid} asOf={state.asOf} ranked={state.ranked} engineVerdict={history.verdicts.avoid} onOpen={onOpen} />
            <MonthDetail state={state} part="avoid" />
          </section>
        </>
      ) : (
        <NotLiveLists r={history} onOpen={onOpen} />
      )}
      </View>

      <View k="rules"><Balances plain={board?.plain ?? null} stops={board?.stops ?? null} /></View>
      <View k="research">
      {/* Owner 2026-12-07 ("hide anything similar"): the record, calibration charts and model tests sit in one closed fold. */}
      <Fold summary="Research behind this tab" hint="live record, calibration, model tests, history and rule sweep" className="rounded-xl border border-border bg-surface">
        <div className="space-y-4">
          <LiveRecordMonthly board={board} />
          <CalibrationCharts />
          <ModelUpgrades />
          <Record board={board} history={history} />
          <PicksHistory results={history} />
          <HistoryMonths />
          <RuleSweepTable />
        </div>
      </Fold>
      </View>
    </div>
  );
}

/** Options lean for one pick: context only, in no score (see the Options tab for its test status). */
function PickLean({ symbol }: { symbol: string }) {
  const lean = useOptionsLeanBadges([symbol]);
  if (!lean) return null;
  return (
    <div className="mt-2 text-xs">
      <OptionsLeanBadge lean={lean.leans[symbol.toUpperCase()]} evidence={lean.evidence} />
    </div>
  );
}
