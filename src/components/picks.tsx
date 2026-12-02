import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { PicksHistory } from "@/components/picks-history";
import { RuleSweepTable } from "@/components/rule-sweep";
import { StockFactsFor } from "@/components/stock-facts";
import { loadPicksBoard, type AvoidPick, type BuyPick, type PickReading, type PicksBoard, type PicksLoad } from "@/lib/picks.functions";
import { PICKS_RULE, VERDICT_WORDS, type ListEntry, type PicksResults } from "@/lib/picks-engine";
import { picksEngineResults } from "@/lib/picks-engine-results";
import { PAPER_START, type PaperAccount } from "@/lib/paper-account";

const pct = (x: number | null | undefined, digits = 0) => (x == null || !Number.isFinite(x) ? "not known" : `${Math.abs(x * 100).toFixed(digits)}%`);
const signedPct = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "not known" : `${x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(digits)}%`);
const price = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "not known" : `$${x.toFixed(2)}`);
const dollars = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "not known" : `$${Math.round(x).toLocaleString("en-US")}`);
const monthName = (m: string | null | undefined) => {
  if (!m) return "not known";
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};
const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthsWord = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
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

function PickCard({ p, asOf, hit }: { p: BuyPick; asOf: string; hit: { day: string; close: number; stop: number } | null }) {
  const below = p.stop != null && p.entry != null && p.entry > 0 ? 1 - p.stop / p.entry : null;
  return (
    <article className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold">
          <span className="font-mono">{p.symbol}</span> <span className="font-normal text-muted">{p.name}</span>
        </h4>
        <span className="text-xs text-muted">{p.sector}</span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">Price at the {monthName(asOf)} month-end</dt>
        <dd className="text-right font-mono">{price(p.close)}</dd>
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
        <dt className="text-muted">Size</dt>
        <dd className="text-right">
          <span className="font-mono">{dollars(p.sizeDollars)}</span>
          <span className="block text-xs text-muted">{pct(p.weight)} of the list, in the pretend account without stops</span>
        </dd>
        <dt className="text-muted">How long on the list</dt>
        <dd className="text-right">{p.monthsHeld === 0 ? "New this month" : `Since ${monthName(p.bought)}, ${monthsWord(p.monthsHeld)}`}</dd>
      </dl>
      <p className="mt-1 text-xs text-muted">
        Sized by risk instead, it would get {dollars(p.riskDollars)}. That figure is reported only and not used, until sizing by risk has a test of its own.
      </p>
      {hit && (
        <p className="mt-2 rounded border border-down/50 px-2 py-1 text-sm text-down">
          Its stop was hit on {dayName(hit.day)} at {price(hit.close)}. In the account with stops its money now sits in cash until the month-end.
        </p>
      )}
      <div className="mt-2">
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
    </article>
  );
}

function AvoidTable({ rows, asOf }: { rows: AvoidPick[]; asOf: string }) {
  return (
    <div className="mt-3 space-y-2">
      {rows.map((a) => (
        <details key={a.symbol} className="rounded-lg border border-border">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 px-3 py-1 text-sm">
            <span className="font-mono font-semibold">{a.symbol}</span>
            <span className="text-muted">{a.name}</span>
            <span className="ml-auto font-mono">{price(a.close)}</span>
          </summary>
          <div className="border-t border-border px-3 py-2 text-sm">
            <p className="text-xs text-muted">
              {a.sector}. Price at the {monthName(asOf)} month-end: {price(a.close)}. {a.monthsHeld === 0 ? "New on the list this month." : `On the list since ${monthName(a.bought)}, ${monthsWord(a.monthsHeld)}.`}
            </p>
            <div className="mt-1">
              <Readings readings={a.readings} side="avoid" />
            </div>
            <StockFactsFor symbol={a.symbol} className="mt-2" />
          </div>
        </details>
      ))}
    </div>
  );
}

function NotLiveLists({ r }: { r: PicksResults }) {
  const Row = ({ e }: { e: ListEntry }) => (
    <li className="flex flex-wrap items-baseline gap-x-3 border-t border-border py-1.5 text-sm">
      <span className="font-mono font-semibold">{e.symbol}</span>
      <span className="text-muted">{e.sector}</span>
      <span className="ml-auto font-mono">{price(e.price)}</span>
      <span className="w-full text-xs text-muted">On the list since {monthName(e.bought)}.</span>
      <StockFactsFor symbol={e.symbol} className="w-full" />
    </li>
  );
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
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold">{r.buyHeading}</h4>
          <ul className="mt-1">
            {r.lastLists.buy.map((e) => (
              <Row key={e.symbol} e={e} />
            ))}
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold">What the model ranks lowest</h4>
          <ul className="mt-1">
            {r.lastLists.avoid.map((e) => (
              <Row key={e.symbol} e={e} />
            ))}
          </ul>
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
  const tiles: Array<[string, number, string]> = [
    ["The list, with stops", stops.balance, `A stock that closes at or below its stop is sold at that close, and its money sits in cash until the month-end. ${dollars(stops.costPaid)} of pretend cost paid so far.`],
    ["The list, no stops", plain.balance, `Follows the list exactly, paying 0.10% of every amount traded. ${dollars(plain.costPaid)} of pretend cost paid so far.`],
    ["The same money in every stock", plain.yard, "Every stock in the site's list in equal amounts, rebalanced each month, no cost."],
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
          On history, the {PICKS_RULE.slots} highest-ranked stocks at equal amounts returned {signedPct(h.list.yearly)} a year after costs, against {signedPct(h.average.yearly)} for the average stock. Their worst fall from a peak was {pct(Math.abs(h.list.worstFall))}, against {pct(Math.abs(h.average.worstFall))}. Of {h.picks.toLocaleString("en-US")} picks, {pct(h.hitRate)} beat the average stock while held, {pct(h.missRate)} trailed it, and {pct(h.lostMoney)} lost money outright. No model picks only winners. {history.survivorNote} {history.sectorNote}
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
              {rec.months >= 12 ? `returned ${signedPct(rec.list?.yearly)} a year, against ${signedPct(rec.average?.yearly)} for the average stock.` : `returned ${signedPct(total(t?.buyMonths ?? [], "port"))} over those months in all, against ${signedPct(total(t?.buyMonths ?? [], "yard"))} for the average stock. A yearly figure is not shown before 12 months.`}{" "}
              Worst fall from a peak: {pct(Math.abs(rec.list?.worstFall ?? 0))}, against {pct(Math.abs(rec.average?.worstFall ?? 0))} for the average stock.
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
      </div>
    </section>
  );
}

/**
 * The Picks page (register 2026-12-02-picks-engine): the history verdict first, then the model's
 * highest-ranked list as pick cards, the lowest-ranked list, the three pretend accounts side by side,
 * the record, and the full history record.
 */
export function Picks() {
  const fetchBoard = useServerFn(loadPicksBoard);
  const [load, setLoad] = useState<PicksLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);
  return <PicksView load={load} />;
}

/** The page itself, from a loaded board: undefined while loading, null when the load failed. */
export function PicksView({ load }: { load: PicksLoad | null | undefined }) {
  const history = load?.history ?? picksEngineResults;
  const board = load?.board ?? null;
  const state = board?.state ?? null;
  const hits = board?.stopsLive && state && board.stopsLive.asOf === state.asOf ? board.stopsLive.hits : {};
  const buyPassed = history.verdicts.buy === "PASS ON HISTORY";

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4">
        <p className="text-base font-semibold">{VERDICT_WORDS.buy[history.verdicts.buy]}</p>
        <p className="mt-1 text-sm">{VERDICT_WORDS.avoid[history.verdicts.avoid]}</p>
        <h2 className="mt-3 text-lg font-semibold">Picks: one learned score, re-fitted each month</h2>
        <p className="mt-1 text-sm text-muted">
          Each month-end the model scores every stock in the site's list from nine readings of its past prices, with weights learned only from earlier months, and names the {PICKS_RULE.slots} highest and the {PICKS_RULE.slots} lowest scores. Both lists are written down before the next month's prices exist, and graded against the average stock once they do. {buyPassed ? "" : "Because the highest-ranked list did not beat the average stock on history, it is shown as what the model ranks highest, not as anything to buy. It is still logged every month, so the running record can be checked."}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-muted">
          <li>This is one rule, the same for every reader. It knows nobody's circumstances, it is not advice about anyone's money, and the site places no trades.</li>
          <li>No model picks only winners. On history, {pct(history.buy?.whole.missRate)} of the highest-ranked picks trailed the average stock while held, and {pct(history.buy?.whole.lostMoney)} lost money outright.</li>
          <li>{history.survivorNote}</li>
          <li>{history.sectorNote}</li>
        </ul>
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
              {state.buy.length} stocks, at most {PICKS_RULE.maxPerSector} from one sector, none under ${PICKS_RULE.minPrice}, from {state.ranked.toLocaleString("en-US")} scored. A stock stays while its score is in the top fifth, the best {state.fifth.toLocaleString("en-US")}. The stop is where the stock would be down 2.5 times its usual 20-session move from its entry price, checked on daily closes.
              {state.stopsHit.length ? ` In the month to the ${monthName(state.asOf)} month-end, ${state.stopsHit.length} stop${state.stopsHit.length === 1 ? " was" : "s were"} hit: ${state.stopsHit.map((h) => h.symbol).join(", ")}.` : ""}
              {state.unchecked.length ? ` The daily prices of ${state.unchecked.join(", ")} could not be read at the month-end, so their stops were not checked that month.` : ""}
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {state.buy.map((p) => (
                <PickCard key={p.symbol} p={p} asOf={state.asOf} hit={hits[p.symbol] ?? null} />
              ))}
            </div>
            {state.buySells.length > 0 && (
              <Fold summary={`Left the list this month (${state.buySells.length})`} className="mt-3">
                <ul className="space-y-1 text-xs">
                  {state.buySells.map((s) => (
                    <li key={s.symbol}>
                      <span className="font-mono">{s.symbol}</span> after {monthsWord(s.monthsHeld)}. <span className="text-muted">{s.reason}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </section>
          <section className="rounded-xl border border-border bg-surface p-4">
            <h3 className="text-base font-semibold">What the model ranks lowest</h3>
            <p className="mt-1 text-sm text-muted">
              The {state.avoid.length} lowest scores by the same rules. Nobody is assumed to sell these short; the list is graded on whether it trails the average stock.
              {history.avoid && history.avoid.whole.gap.mean < 0 ? " On history it did not: as a whole the lowest-ranked list did better than the average stock." : ""}
            </p>
            <AvoidTable rows={state.avoid} asOf={state.asOf} />
          </section>
        </>
      ) : (
        <NotLiveLists r={history} />
      )}

      <Balances plain={board?.plain ?? null} stops={board?.stops ?? null} />
      <Record board={board} history={history} />
      <PicksHistory results={history} />
      <RuleSweepTable />
    </div>
  );
}
