import { useEffect, useMemo, useState } from "react";
import { useLivePrices } from "@/lib/use-live-prices";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapBoard, type CheapLoad, type CheapRow } from "@/lib/cheap.functions";
import { CHEAP_RULE, ARMS, type ArmId } from "@/lib/cheap-screen";
import type { ArmTally, BaseTally } from "@/lib/cheap-forward";
import type { CheapArmResult, CheapStocksResults } from "@/lib/cheap-stocks-results";
import { Pill } from "@/components/ui/pill";
import { CheapGrowthLists, useCheapGrowth } from "@/components/cheap-growth";
import { Fold } from "@/components/ui/fold";
import { StockFactsFor } from "@/components/stock-facts";
import { lastClosedSession, sessionsBetween } from "@/lib/nyse-calendar";

/** Matches the shape of LivePrice in use-live-prices.ts: asOf may be unknown. */
export type LivePrices = Record<string, { price: number; asOf: number | null; /** False when the quote is a last print: market closed, or delayed. */ live?: boolean }>;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number) => (Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%` : "–");
const money = (x: number) => `$${x.toFixed(x < 2 ? 3 : 2)}`;
const points = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)} points`);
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

function FlagTable({ rows, live, day }: { rows: CheapRow[]; live?: LivePrices; day: string | null }) {
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock was flagged{day ? ` on ${day}` : ""}.</p>;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="py-1 pr-3 text-right font-medium" title="Place in this list on the flag day, by the measure the rule ranks on">#</th>
            <th className="py-1 pr-3 font-medium">Symbol</th>
            <th className="py-1 pr-3 font-medium">Name</th>
            <th className="py-1 pr-3 text-right font-medium">Price</th>
            <th className="py-1 pr-3 text-right font-medium">20-session change</th>
            <th className="py-1 text-right font-medium">Volume vs usual</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const now = live?.[r.symbol];
            const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
            return (
              <tr key={r.symbol} className="border-t border-border align-top">
                <td className="py-1.5 pr-3 text-right font-mono text-muted">{Number.isFinite(r.rank) ? r.rank : "–"}</td>
                <td className="py-1.5 pr-3 font-mono">
                  {r.symbol}
                  <StockFactsFor symbol={r.symbol} className="mt-1 max-w-[18rem] whitespace-normal font-sans" />
                </td>
                <td className="max-w-[14rem] truncate py-1.5 pr-3" title={r.name}>{r.name}</td>
                <td className="py-1.5 pr-3 text-right font-mono">
                  {fresh ? (
                    <span title={`${fresh.live === false ? "Last price" : "Live"}${fresh.asOf != null ? `, ${time(fresh.asOf)}` : ""}. Flagged at the ${day} close of ${money(r.close)}.`}>
                      {money(fresh.price)} <span className={`text-xs ${fresh.price >= r.close ? "text-up" : "text-down"}`}>{signed(fresh.price / r.close - 1)}</span>
                    </span>
                  ) : (
                    <span title={`Close on ${day}`}>{money(r.close)}</span>
                  )}
                </td>
                <td className={`py-1.5 pr-3 text-right font-mono ${r.ret20 >= 0 ? "text-up" : "text-down"}`}>{signed(r.ret20)}</td>
                <td className="py-1.5 text-right font-mono">{Number.isFinite(r.volumeMultiple) ? `${r.volumeMultiple.toFixed(1)}x` : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted">
        # is the stock's place in this list on the flag day, by the measure the rule ranks on. {live ? "Price is the latest quote where one is in (live in market hours, otherwise the last print; hover for its time); the small figure is its change since the flag-day close. Otherwise it is the close." : `Price is the close on ${day}.`}
      </p>
    </div>
  );
}

/** One line: how often flags jumped and fell, against any cheap stock, with equal weight. */
function RecordLine({ label, n, jump, drop, baseJump, baseDrop }: { label: string; n: number; jump: number | null; drop: number | null; baseJump: number | null; baseDrop: number | null }) {
  return (
    <p className="text-sm">
      <span className="text-muted">{label}: </span>
      of {n.toLocaleString()} flags, <span className="font-mono">{pc(jump)}</span> rose 30% or more within 20 sessions and <span className="font-mono">{pc(drop)}</span> fell 30% or more. Any cheap stock: <span className="font-mono">{pc(baseJump)}</span> rose 30%, <span className="font-mono">{pc(baseDrop)}</span> fell 30%.
    </p>
  );
}

function ArmBlock({ id, label, blurb, rows, live, day, history, forward, base, counted = null }: { id: ArmId; label: string; blurb: string; rows: CheapRow[]; live?: LivePrices; day: string | null; history: CheapStocksResults; forward: ArmTally | null; base: BaseTally | null; counted?: number | null }) {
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
      {forward !== null && <FlagTable rows={rows} live={live} day={day} />}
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
        <Fold summary="The history test in full" hint="each half, the chance check and the pass rule" className="mt-3" inset>
          <div className="overflow-x-auto">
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
                    <td className="py-1 pr-3 text-right font-mono">{x.n.toLocaleString()}</td>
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
          </div>
          <p className="mt-2 text-xs text-muted">
            Any cheap stock, by half: {pc(history.base.first.jumpRate)} rose 30% and {pc(history.base.first.dropRate)} fell 30% in the earlier half ({history.base.first.n.toLocaleString()} stock-days, average return {pc(history.base.first.avg)}, median {pc(history.base.first.median)}); {pc(history.base.second.jumpRate)} rose and {pc(history.base.second.dropRate)} fell in the later half ({history.base.second.n.toLocaleString()} stock-days, average {pc(history.base.second.avg)}, median {pc(history.base.second.median)}).
            The flags by half: {pc(h.summary.first.jumpRate)} rose and {pc(h.summary.first.dropRate)} fell in the earlier half, {pc(h.summary.second.jumpRate)} rose and {pc(h.summary.second.dropRate)} fell in the later half.
          </p>
          <p className="mt-2 text-xs text-muted">
            The gap is the flags' share that rose 30% minus the share for any cheap stock. The margin of error comes from reshuffling whole months {history.bootDraws.toLocaleString()} times; the bar was a gap of at least {CHEAP_RULE.seBar} margins in both halves, with the whole-period average return not clearly below any cheap stock's. That bar was {h.passRule ? "met" : "not met"}.
          </p>
          <p className="mt-2 text-xs text-muted">
            Chance check: the gap was at least as large as {h.placebo.beaten == null ? "–" : pc(h.placebo.beaten, 0)} of {h.placebo.draws} random picks of the same number of cheap stocks on the same days (95% of the random picks stayed under {points(h.placebo.p95)}); {pc(h.placebo.cleared, 0)} of the random picks would have passed the rule themselves{h.placebo.broken ? ", too many for the test to be trusted" : ""}.
          </p>
          <p className="mt-2 text-xs text-muted">The run's own summary: {history.headline}</p>
          <p className="mt-2 text-xs text-muted">History is not the final word here: it is flattered by missing dead companies, and the flags fell 30% more often too. The forward record decides.</p>
        </Fold>
      )}
      {forward && base && (
        <Fold summary="The forward record in full" hint={`${forward.written.toLocaleString()} flags written down, ${forward.graded.toLocaleString()} graded`} className="mt-3" inset>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
            <li>
              Flags: {forward.written.toLocaleString()} written down over {forward.sessions.toLocaleString()} sessions, on {forward.stocks.toLocaleString()} different stocks; {forward.graded.toLocaleString()} graded, {forward.pending.toLocaleString()} waiting for their 20 sessions, {forward.noPrice.toLocaleString()} closed with no price to grade.{forward.stopped || forward.vanished ? ` Of the graded, ${forward.stopped.toLocaleString()} stopped trading inside the 20 sessions and were graded on their last close, and ${forward.vanished.toLocaleString()} left the price feed altogether and are counted as a 30% fall.` : ""}{counted != null ? ` ${counted.toLocaleString()} new flags were counted on ${day ?? "the newest session"} (a stock already counted in the last 20 sessions is not counted again).` : ""}
            </li>
            <li>
              Graded flags: {forward.jumps.toLocaleString()} rose 30% or more, {forward.drops.toLocaleString()} fell 30% or more; average 20-session return {pc(forward.avg)}, median {pc(forward.median)}.
            </li>
            <li>
              Any cheap stock: {base.days.toLocaleString()} sessions written down, {base.graded.toLocaleString()} graded, {base.missing.toLocaleString()} with no price{base.stopped ? `, ${base.stopped.toLocaleString()} graded on their last close after they stopped trading` : ""}; {base.n.toLocaleString()} stock-days, of which {base.jumps.toLocaleString()} rose 30% and {base.drops.toLocaleString()} fell 30%; average return {pc(base.avg)}, median {pc(base.median)}.
            </li>
            {forward.comparison ? (
              <li>
                Head to head on the judged flags: {pc(forward.comparison.rate)} of {forward.comparison.n.toLocaleString()} flags rose 30% against {pc(forward.comparison.baseRate)} of {forward.comparison.baseN.toLocaleString()} cheap stock-days, a gap of {points(forward.comparison.excess)} with a margin of error of {forward.comparison.se == null ? "–" : `${(forward.comparison.se * 100).toFixed(1)} points`} (gap ÷ margin {num(forward.comparison.z)}), over {forward.comparison.months} months. Average return {pc(forward.comparison.avg)} against {pc(forward.comparison.baseAvg)}.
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
export function CheapStocks({ live }: { live?: LivePrices }) {
  const fetchBoard = useServerFn(loadCheapBoard);
  const [load, setLoad] = useState<CheapLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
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
  const passed = history?.arms.some((a) => a.verdict === "PASS ON HISTORY") ?? false;
  const forwardPassed = board?.arms.some((a) => a.forward.status === "PASS") ?? false;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">Stocks under $10: which ones tend to jump</h2>
        <p className="mt-1 text-sm text-muted">
          Cheap stocks pay like lottery tickets: a few jump, most drift down. Each session after the close, two fixed rules flag US stocks priced from $1 to under $10 that trade at least $1 million a day and are worth $100 million or more. Each list is shown with how often such flags rose 30% within 20 sessions, and how often they fell 30%, against any cheap stock.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
          <li>
            {forwardPassed
              ? "A rule has passed its forward test."
              : passed
                ? "A rule passed its test on history, but history is not the final word here. No rule has passed the forward test yet."
                : history && !history.void
                  ? "Neither rule has passed its test. These are lists with a record, nothing more."
                  : "Neither rule has passed any test yet."}
          </li>
          <li>History flatters every number here, flagged and base alike: companies that died or were delisted are missing, and the stocks were picked by their size today, so ones that shrank below $100 million are missing too. Prices are adjusted for splits, so a reverse split makes an old price look higher than it traded.</li>
          <li>
            The forward record decides: flags are written down before anything is known, and the test is judged once at {CHEAP_RULE.forwardTarget} graded flags over {CHEAP_RULE.forwardMinSessions} sessions, or on {CHEAP_RULE.forwardDeadline}.
          </li>
          <li>This is a list with a record, not a recommendation. It gives no advice and places no trades.</li>
        </ul>
        {load === undefined && <p className="mt-3 text-sm text-muted">Loading…</p>}
        {load === null && <p className="mt-3 text-sm text-muted">The list did not load.</p>}
        {load && !board && <p className="mt-3 text-sm text-muted">No forward record on this host: {load.unavailable}</p>}
        {board && (
          <p className="mt-3 text-xs text-muted">
            {board.day ? `Lists from the ${board.day} close; ${board.groupSize.toLocaleString()} stocks were in the cheap group that day.` : "No session has been written down yet."}
            {(() => {
              // A list written sessions ago must not read as today's, whatever stopped the writer.
              const behind = board.day ? sessionsBetween(board.day, lastClosedSession(Date.now(), 20)) : 0;
              return behind > 0 ? <span className="text-down">{` These lists are ${behind} session${behind === 1 ? "" : "s"} old: ${behind === 1 ? "the latest close has" : "later closes have"} not been written down yet.`}</span> : null;
            })()}
            {board.stage && board.stage.phase === "chart" ? ` The next session is being read: ${board.stage.todo} stocks to go.` : ""}
            {board.refusal ? ` The price feed refused a request (${board.refusal.status}), so reads are paused for a day.` : ""}
          </p>
        )}
      </div>
      {history &&
        ARMS.map((arm) => {
          const b = board?.arms.find((a) => a.id === arm.id) ?? null;
          return <ArmBlock key={arm.id} id={arm.id} label={arm.label} blurb={arm.blurb} rows={b?.rows ?? []} live={liveMap} day={board?.day ?? null} history={history} forward={b?.forward ?? null} base={board?.base ?? null} counted={b?.counted ?? null} />;
        })}
      <CheapGrowthLists live={liveMap} load={growth} />
      {history && (
        <p className="text-xs text-muted">
          Test registered {history.registerId.slice(0, 10)} before any cheap-stock history was read. History: {history.listed.toLocaleString()} listed stocks, {history.noHistory.toLocaleString()} with no usable history; {history.source}. Run {history.generatedAt.slice(0, 10)}.
        </p>
      )}
    </div>
  );
}
