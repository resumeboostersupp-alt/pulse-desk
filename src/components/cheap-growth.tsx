import { newYorkNow } from "@/lib/nyse-calendar";
import { useEffect, useState } from "react";
import { CatalystChip, EarningsWindowChip } from "@/components/catalysts";
import { StockFactsFor } from "@/components/stock-facts";
import { CashPileLine, NewerQuarterLabel } from "@/components/cash-pile";
import { useServerFn } from "@tanstack/react-start";
import { loadCheapGrowthBoard, type GrowthLoad, type GrowthNoteData, type GrowthRow } from "@/lib/cheap-growth.functions";
import { GROWTH_RULE, type GrowthVerdict } from "@/lib/cheap-growth";
import type { GrowthTally } from "@/lib/cheap-growth";
import type { BaseTally } from "@/lib/cheap-forward";
import { COLLECTOR_EVERY_MIN, FIGURES_PER_PASS, finishSentence } from "@/lib/cheap-growth-pace";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { readSavedUnder10, savedLabel } from "@/lib/saved-under-10";
import { ContextFigures, ContextLines, Hidden, LeanCell, OPTIONS_LEAN_LABEL, SentimentCellFor, SENTIMENT_LABEL, type ContextKit } from "@/components/cheap-context";
import { passes, sortRows, type Filterable } from "@/lib/cheap-context";

/** Matches LivePrices in cheap-stocks.tsx. */
type LivePrices = Record<string, { price: number; asOf: number | null }>;

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number) => (Number.isFinite(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%` : "–");
const money = (x: number) => (Number.isFinite(x) ? `$${x.toFixed(x < 2 ? 3 : 2)}` : "n/a");

/** A dollar amount in short form: $1.2B (billion), $3.4M (million), $560K (thousand). */
const usd = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const sign = x < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${Math.round(a)}`;
};
const dash = (x: number | null | undefined, digits = 0) => (x == null || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`);
/** A revenue figure the source shows rounded is stored as the range it could be. */
const revenueText = (r: { lo: number; hi: number } | null) => (!r ? "–" : r.lo === r.hi ? usd(r.lo) : `${usd(r.lo)} to ${usd(r.hi)}`);

const VERDICT_WORDS: Record<GrowthVerdict, string> = {
  "NOT YET": "Record being built, nothing passed",
  PASS: "Passed the forward test",
  "NO EDGE": "No edge in the forward test",
  VOID: "Forward test void",
};

/** Fetch the growth layer once. Pass `enabled: false` when a parent already holds the load. */
export function useCheapGrowth(enabled = true): GrowthLoad | null | undefined {
  const fetchBoard = useServerFn(loadCheapGrowthBoard);
  const [load, setLoad] = useState<GrowthLoad | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    // When the database does not answer, the last saved lists stand in, marked as a saved copy.
    const fallback = async (unavailable: string): Promise<GrowthLoad> => {
      const saved = await readSavedUnder10();
      return saved ? { board: saved.growth, unavailable: null, savedAt: saved.savedAt } : { board: null, unavailable };
    };
    fetchBoard()
      .then((l) => (l.board ? l : fallback(l.unavailable)))
      .catch(() => fallback("The growth lists did not load."))
      .then((l) => alive && setLoad(l));
    return () => {
      alive = false;
    };
  }, [fetchBoard, enabled]);
  return load;
}

/**
 * The plain-words business note for one price-flagged stock, for the price arms' tables.
 * Renders nothing when there is no note for the symbol.
 */
export function GrowthNote({ symbol, notes }: { symbol: string; notes: Record<string, GrowthNoteData> | null | undefined }) {
  const n = notes?.[symbol];
  if (!n) return null;
  return (
    <span className={`block whitespace-normal text-xs ${n.status === "ok" ? "text-fg" : "text-muted"}`}>
      {n.summary}
      {n.ageNote ? <span className="text-muted"> {n.ageNote}</span> : null}
      <CashPileLine pile={n.pile} compact />
      <NewerQuarterLabel date={n.newerReported} />
    </span>
  );
}

/** One line: how often flags jumped and fell within 60 sessions, against any cheap stock, with equal weight. */
function RecordLine({ t, base }: { t: GrowthTally; base: BaseTally }) {
  if (!t.graded) {
    return (
      <p className="text-sm text-muted">
        Forward record: {t.written ? `${t.written} flags written down, none old enough to grade yet (each is graded ${GROWTH_RULE.horizon} sessions later).` : "no flags written down yet."}
      </p>
    );
  }
  return (
    <p className="text-sm">
      <span className="text-muted">Forward record: </span>
      of {t.graded.toLocaleString()} flags ({t.stocks} stocks), <span className="font-mono">{pc(t.jumpRate)}</span> rose 30% or more within {GROWTH_RULE.horizon} sessions and <span className="font-mono">{pc(t.dropRate)}</span> fell 30% or more. Any cheap stock: <span className="font-mono">{pc(base.jumpRate)}</span> rose 30%, <span className="font-mono">{pc(base.dropRate)}</span> fell 30%. Average {GROWTH_RULE.horizon}-session return {pc(t.avg)} against {pc(base.avg)}; median {pc(t.median)} against {pc(base.median)}.
    </p>
  );
}

function ListTable({ rows, live, day, kit }: { rows: GrowthRow[]; live?: LivePrices; day: string | null; kit?: ContextKit }) {
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock met this rule{day ? ` on ${day}` : ""}.</p>;
  const today = newYorkNow(Date.now()).day; // the New York day: a UTC day turns over at 7-8 p.m. ET
  const view = kit?.view ?? null;
  const priceOf = (r: GrowthRow) => {
    const now = live?.[r.symbol];
    return now && Number.isFinite(now.price) && now.price > 0 ? now.price : Number.isFinite(r.close) ? r.close : null;
  };
  // The growth rows carry no list place of their own; "rank" keeps the order the list gave them.
  const all: Array<Filterable & { r: GrowthRow }> = rows.map((r, i) => ({ r, symbol: r.symbol, price: priceOf(r), ret: null, rank: i + 1, ctx: view?.rows[r.symbol] ?? null, lists: kit?.lists[r.symbol] ?? 0 }));
  const shown = kit ? sortRows(all.filter((x) => passes(x, kit.filters)), kit.sort) : all;
  const compact = kit?.compact ?? false;
  const priceCell = (r: GrowthRow) => {
    const now = live?.[r.symbol];
    const fresh = now && Number.isFinite(now.price) && now.price > 0 ? now : null;
    return fresh ? (
      <span title={`Live. Close on ${day} was ${money(r.close)}.`}>
        {money(fresh.price)} {Number.isFinite(r.close) && r.close > 0 && <span className={`text-xs ${fresh.price >= r.close ? "text-up" : "text-down"}`}>{signed(fresh.price / r.close - 1)}</span>}
      </span>
    ) : (
      <span title={`Close on ${day}`}>{money(r.close)}</span>
    );
  };
  return (
    <div className="mt-3">
      {/* Phones: one card a stock instead of the nine-column table. */}
      <ul className="space-y-2 sm:hidden">
        {shown.map(({ r, ctx }) => {
          const f = r.facts;
          return (
            <li key={r.symbol} className="rounded-lg border border-border p-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">
                  <span className="font-mono font-medium">{r.symbol}</span> {!compact && <span className="text-xs text-muted">{r.name}</span>}
                </span>
                <span className="shrink-0 font-mono">{priceCell(r)}</span>
              </div>
              {!r.counted && <p className="text-[10px] text-muted">listed earlier, not counted again</p>}
              <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                <div><dt className="inline text-muted">Quarter revenue </dt><dd className="inline font-mono">{f ? usd(f.revenue) : "–"}</dd></div>
                <div><dt className="inline text-muted">On a year earlier </dt><dd className="inline font-mono">{dash(f?.yoy)}</dd></div>
                <div><dt className="inline text-muted">Quarters up </dt><dd className="inline font-mono">{f && f.rises != null ? `${f.rises} of ${f.steps}` : "–"}</dd></div>
                <div><dt className="inline text-muted">Last four quarters </dt><dd className="inline font-mono">{usd(f?.ttm)}</dd></div>
                <div className="col-span-2">
                  <dt className="inline text-muted">Cash </dt>
                  <dd className="inline font-mono">{usd(f?.cash)}</dd>
                  {f && f.runway != null && Number.isFinite(f.runway) && <span className="text-[10px] text-muted"> · {f.runway.toFixed(1)} quarters at the last quarter's use</span>}
                  {f?.noBurn && <span className="text-[10px] text-muted"> · not using cash</span>}
                </div>
                {kit && <div className="col-span-2 flex items-center gap-1"><dt className="text-muted">Options</dt><dd><LeanCell symbol={r.symbol} kit={kit} /></dd></div>}
                {kit && <div className="col-span-2 flex items-center gap-1"><dt className="text-muted">Sentiment</dt><dd><SentimentCellFor symbol={r.symbol} kit={kit} /></dd></div>}
                <div className="col-span-2 flex flex-wrap items-center gap-1"><dt className="text-muted">Next catalyst</dt><dd><CatalystChip symbol={r.symbol} /> <EarningsWindowChip symbol={r.symbol} sessions={GROWTH_RULE.horizon} /></dd></div>
              </dl>
              {f && <p className="mt-0.5 text-[10px] text-muted">Figures to {f.latestEnd}{f.firstRevenue ? "; first revenue on file" : ""}</p>}
              {!compact && <p className="mt-1 text-xs">{r.summary}{r.ageNote && <span className="block text-muted">{r.ageNote}</span>}</p>}
              {!compact && kit && <ContextFigures c={ctx ?? undefined} />}
              {!compact && kit && <ContextLines c={ctx ?? undefined} today={today} />}
            </li>
          );
        })}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
      <table className="w-full min-w-[64rem] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-muted">
            <th className="sticky left-0 z-10 bg-surface py-1 pr-3 font-medium">Symbol</th>
            <th className="py-1 pr-3 font-medium">Name</th>
            <th className="py-1 pr-3 text-right font-medium">Price</th>
            <th className="py-1 pr-3 text-right font-medium">Latest quarter revenue</th>
            <th className="py-1 pr-3 text-right font-medium">On a year earlier</th>
            <th className="py-1 pr-3 text-right font-medium">Quarters up</th>
            <th className="py-1 pr-3 text-right font-medium">Last four quarters</th>
            <th className="py-1 pr-3 text-right font-medium">Cash</th>
            {kit && <th className="py-1 pr-3 font-medium" title={OPTIONS_LEAN_LABEL}>Options lean</th>}
            {kit && <th className="py-1 pr-3 font-medium" title={SENTIMENT_LABEL}>Sentiment</th>}
            <th className="py-1 font-medium">The business, in plain words</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ r, ctx }) => {
            const f = r.facts;
            return (
              <tr key={r.symbol} className={`border-t border-border align-top ${compact ? "whitespace-nowrap" : ""}`}>
                <td className="sticky left-0 z-10 bg-surface py-1.5 pr-3 font-mono">
                  {r.symbol}
                  {!r.counted && <span className="block text-[10px] text-muted" title={`Already counted in this list in the last ${GROWTH_RULE.horizon} sessions, so not counted again in the record.`}>listed earlier</span>}
                  <span className="mt-0.5 block font-sans"><CatalystChip symbol={r.symbol} /> <EarningsWindowChip symbol={r.symbol} sessions={GROWTH_RULE.horizon} /></span>
                  {!compact && kit && <span className="block max-w-[18rem]"><ContextLines c={ctx ?? undefined} today={today} /></span>}
                </td>
                <td className="max-w-[12rem] truncate py-1.5 pr-3" title={r.name}>{r.name}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">{priceCell(r)}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                  {f ? usd(f.revenue) : "–"}
                  {f && <span className="block text-[10px] text-muted">to {f.latestEnd}</span>}
                  {f?.firstRevenue && <span className="block text-[10px] text-muted">first revenue on file</span>}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                  {dash(f?.yoy)}
                  {f && f.yoyLo != null && f.yoyHi != null && f.yoyLo !== f.yoyHi && <span className="block text-[10px] text-muted">{dash(f.yoyLo)} to {dash(f.yoyHi)}</span>}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">{f && f.rises != null ? `${f.rises} of ${f.steps}` : "–"}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">{usd(f?.ttm)}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                  {usd(f?.cash)}
                  {f && f.runway != null && Number.isFinite(f.runway) && <span className="block text-[10px] text-muted">{f.runway.toFixed(1)} quarters at the last quarter's use</span>}
                  {f?.noBurn && <span className="block text-[10px] text-muted">not using cash</span>}
                </td>
                {kit && <td className="py-1.5 pr-3"><LeanCell symbol={r.symbol} kit={kit} /></td>}
                {kit && <td className="py-1.5 pr-3"><SentimentCellFor symbol={r.symbol} kit={kit} /></td>}
                <td className={`${compact ? "max-w-[24rem] truncate" : "min-w-[16rem]"} py-1.5`} title={compact ? r.summary : undefined}>
                  {r.summary}
                  {!compact && r.ageNote && <span className="block text-xs text-muted">{r.ageNote}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {kit && <Hidden shown={shown.length} total={rows.length} />}
      {kit && <p className="mt-1 text-xs text-muted">{OPTIONS_LEAN_LABEL}. {SENTIMENT_LABEL}. The lines under each symbol are filed facts read for context; none is used by these lists' rules or records.</p>}
      <p className="mt-1 text-xs text-muted">
        The figures the rule read, as the source reported them on the list's day. "On a year earlier" is the latest quarter's revenue against the same quarter a year before; where the source rounds its figures, the smaller line is the range the true change could lie in. "Quarters up" counts how many of the last quarter-to-quarter steps rose. K is thousand, M million, B billion. These are descriptions of filed figures, not a tested signal.
      </p>
      {rows.some((r) => r.quarters.length > 0) && (
        <Fold summary="Revenue quarter by quarter" hint="every quarter on file for each stock above" className="mt-3" inset>
          <div className="space-y-3">
            {rows.filter((r) => r.quarters.length > 0).map((r) => (
              <div key={r.symbol}>
                <p className="text-xs font-medium"><span className="font-mono">{r.symbol}</span> <span className="font-normal text-muted">{r.name}</span></p>
                <QuarterTable quarters={r.quarters} />
              </div>
            ))}
          </div>
        </Fold>
      )}
    </div>
  );
}

type Quarter = GrowthRow["quarters"][number];
type Flow = GrowthNoteData["flows"][number];
type SecQuarter = NonNullable<GrowthNoteData["sec"]>["quarters"][number];

/** Same quarter when the two period ends are within ten days (28 or 29 February, a 52 or 53 week year). */
const sameQuarter = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 10 * 86400000;

/** Every stored quarter for one company: revenue as the source shows it, the SEC's figure when read, cash and cash flow. */
function QuarterTable({ quarters, flows = [], sec = [] }: { quarters: Quarter[]; flows?: Flow[]; sec?: SecQuarter[] }) {
  const ends = [...quarters.map((q) => q.end)];
  for (const e of [...flows.map((f) => f.end), ...sec.map((q) => q.end)]) if (!ends.some((x) => sameQuarter(x, e))) ends.push(e);
  ends.sort();
  if (!ends.length) return <p className="text-xs text-muted">No quarter is on file.</p>;
  const hasSec = sec.length > 0;
  const hasFlows = flows.length > 0;
  return (
    <div className="mt-1 overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-0.5 pr-3 font-medium">Quarter to</th>
            <th className="py-0.5 pr-3 text-right font-medium">Revenue</th>
            {hasSec && <th className="py-0.5 pr-3 text-right font-medium">Revenue filed with the SEC</th>}
            {hasFlows && <th className="py-0.5 pr-3 text-right font-medium">Cash held</th>}
            {hasFlows && <th className="py-0.5 text-right font-medium">Cash from the business</th>}
          </tr>
        </thead>
        <tbody>
          {ends.map((end) => {
            const q = quarters.find((x) => sameQuarter(x.end, end));
            const s = sec.find((x) => sameQuarter(x.end, end));
            const fl = flows.find((x) => sameQuarter(x.end, end));
            return (
              <tr key={end} className="border-t border-border">
                <td className="py-0.5 pr-3 font-mono">{end}</td>
                <td className="py-0.5 pr-3 text-right font-mono">{revenueText(q?.revenue ?? null)}</td>
                {hasSec && <td className="py-0.5 pr-3 text-right font-mono">{s ? `${usd(s.val)} (${s.form})` : "–"}</td>}
                {hasFlows && <td className="py-0.5 pr-3 text-right font-mono">{fl && fl.cash != null ? usd(fl.cash + (fl.shortTerm ?? 0)) : "–"}</td>}
                {hasFlows && <td className="py-0.5 text-right font-mono">{usd(fl?.ocf)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The one-time judgement of a list, once it has been made: every number the verdict rests on. */
function JudgementLine({ t }: { t: GrowthTally }) {
  const j = t.judgement;
  if (!j) return null;
  const c = j.comparison;
  const p = j.placebo;
  return (
    <p className="text-xs text-muted">
      Judged once, on flags up to {j.end}: {j.n.toLocaleString()} graded flags, {j.note}.
      {c ? ` Rose 30% or more: ${pc(c.rate)} of flags against ${pc(c.baseRate)} of any cheap stock, a gap of ${c.excess == null ? "–" : `${(c.excess * 100).toFixed(1)} points`}${c.z != null ? `, which is ${c.z.toFixed(1)} times its margin of error (the bar is ${GROWTH_RULE.seBar})` : ""}, over ${c.months} months. Average return ${pc(c.avg)} against ${pc(c.baseAvg)}.` : ""}
      {p ? ` Chance check: the gap was at least as large as ${p.beaten == null ? "–" : pc(p.beaten, 0)} of ${p.draws} random picks from the same days (95% of them stayed under ${p.p95 == null ? "–" : `${(p.p95 * 100).toFixed(1)} points`}); ${pc(p.cleared, 0)} of the random picks would have passed the rule themselves${p.broken ? ", too many for the test to be trusted" : ""}.` : ""}
    </p>
  );
}

/**
 * Three short lists for cheap stocks whose business is visibly growing: growing
 * revenue; early revenue with cash to get there; either of those with good news.
 * Each row says in plain words what the filed figures and recent headlines show,
 * and each list carries its forward record. Pass `load` (even while it is still
 * undefined, i.e. loading) to reuse a parent's fetch; leave the prop out to fetch here.
 */
export function CheapGrowthLists(props: { live?: LivePrices; load?: GrowthLoad | null; /** The Under $10 page's filters, sort, row mode and context; leave out to show the lists unfiltered. */ kit?: ContextKit }) {
  const { live, kit } = props;
  // The prop's presence, not its value, decides: a parent still loading passes undefined and must not cause a second fetch.
  const external = "load" in props;
  const own = useCheapGrowth(!external);
  const load = external ? props.load : own;
  const board = load?.board ?? null;
  const anyPassed = board?.lists.some((l) => l.forward.verdict === "PASS") ?? false;
  const notes = board ? Object.values(board.notes) : [];
  const complete = notes.filter((n) => n.status !== "unread" && n.status !== "error").length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">Under $10: is the business growing?</h2>
        <p className="mt-1 text-sm text-muted">Cheap stocks whose business is growing: revenue rising quarter after quarter, or a young company with the cash to reach revenue.</p>
        {load?.savedAt && <p className="mt-2 text-xs text-muted">{savedLabel(load.savedAt)}: the database is not answering, so these are the last saved lists.</p>}
        <Fold summary="How these lists work" hint="tests, sources and limits" className="mt-3" inset>
        <ul className="list-disc space-y-1 pl-4 text-sm">
          <li>{anyPassed ? "A list has passed its forward test." : "Nothing here has passed a test yet. These are descriptions, with a record being built, not a finding."}</li>
          <li>Customer numbers are not in any free filing data, so revenue stands in for them.</li>
          <li>Figures are as last reported and can be months old; each row shows how old. Figures older than {GROWTH_RULE.maxFigureAgeDays} days are not used.</li>
          <li>The headline lean is a crude count of good and bad business words in titles. It misses sarcasm, negation and context.</li>
          <li>
            Each list is judged once, at {GROWTH_RULE.target} flagged stocks over {GROWTH_RULE.minSessions} sessions or on {GROWTH_RULE.deadline}: a flag is a JUMP if it closes 30% above its flag-day close within {GROWTH_RULE.horizon} sessions, and falls are shown with equal weight.
          </li>
          <li>This gives no advice and places no trades.</li>
        </ul>
        {board && (
          <p className="mt-3 text-xs text-muted">
            {board.day ? `Lists from the ${board.day} close; ${board.groupSize.toLocaleString()} stocks in the cheap group.` : "No session has been written down yet."}
            {board.coverage.group
              ? ` Company figures: ${board.coverage.withFigures.toLocaleString()} of ${board.coverage.group.toLocaleString()} cheap companies have them on file, ${board.coverage.nothingOnFile.toLocaleString()} have none at the source, ${(board.coverage.group - board.coverage.everRead).toLocaleString()} not read yet (each is re-read at most once a week).`
              : ""}
            {board.coverage.finish && board.coverage.group ? ` ${finishSentence(board.coverage.finish, Date.now())} Up to ${FIGURES_PER_PASS} companies are read a pass, for about a minute, when the collector runs (at most every ${COLLECTOR_EVERY_MIN} minutes); companies on one of the site's lists are read first.` : ""}
            {board.coverage.session
              ? ` On ${board.day}: ${board.coverage.session.usable.toLocaleString()} with usable figures, ${board.coverage.session.stale.toLocaleString()} too old, ${board.coverage.session.unclearG + board.coverage.session.unclearE} too close to a line to tell, ${board.coverage.session.noHeadlines} of ${board.coverage.session.headlineEligible} with no recent headlines${board.coverage.session.newsWaited ? "; the headline feed refused, so the good-news list waited" : ""}.`
              : ""}
            {board.refusals.length ? ` Reads stopped after a refusal, until someone checks: ${board.refusals.map((r) => `${r.host} (${r.status})`).join(", ")}.` : ""}
          </p>
        )}
        </Fold>
        {load === undefined && <p className="mt-3 text-sm text-muted">Loading…</p>}
        {load === null && <p className="mt-3 text-sm text-muted">The growth lists did not load.</p>}
        {load && !board && <p className="mt-3 text-sm text-muted">The growth lists are not available right now: {load.unavailable}</p>}
        {board?.day && <p className="mt-2 text-xs text-muted">Lists from the {board.day} close.</p>}
      </div>
      {board &&
        board.lists.map((l) => (
          <section key={l.id} className="rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">{l.label}</h3>
              <Pill tone={l.forward.verdict === "PASS" ? "up" : "muted"} dot>
                {VERDICT_WORDS[l.forward.verdict]}
              </Pill>
            </div>
            <p className="mt-1 text-sm text-muted">{l.blurb}</p>
            <ListTable rows={l.rows} live={live} day={board.day} kit={kit} />
            <div className="mt-3 space-y-1.5">
              <RecordLine t={l.forward} base={board.base} />
              <p className="text-xs text-muted">
                {l.forward.statusNote}.{l.forward.ageMedian != null ? ` Figures were a median ${Math.round(l.forward.ageMedian)} days old at the flag (oldest ${l.forward.ageMax}).` : ""}
                {l.id === "N" ? ` Check: the same list with the headline score flipped has ${l.forward.verdict === "NOT YET" ? `${board.flipped.written} flags written down` : `verdict ${board.flipped.verdict}`}; good news only counts if the flipped list does not also pass.` : ""}
              </p>
              <p className="text-xs text-muted">
                Counted so far: {l.forward.written.toLocaleString()} flags written down over {l.forward.sessions.toLocaleString()} sessions; {l.forward.graded.toLocaleString()} graded, {l.forward.pending.toLocaleString()} waiting for their {GROWTH_RULE.horizon} sessions, {l.forward.noPrice.toLocaleString()} closed with no price to grade.
                {l.forward.graded ? ` ${l.forward.jumps.toLocaleString()} rose 30% or more and ${l.forward.drops.toLocaleString()} fell 30% or more.` : ""}
              </p>
              <JudgementLine t={l.forward} />
            </div>
            {l.id === "N" && (
              <Fold summary="The flipped check list" hint={`${board.flippedRows.length} stocks on ${board.day ?? "–"}: bad headlines where the list above wants good ones`} className="mt-3" inset>
                <p className="text-xs text-muted">
                  This is a check on the good-news list, not a list of its own: the same rule with the headline score reversed. If it did as well as the list above, the headlines would be adding nothing. It has not passed any test.
                </p>
                <ListTable rows={board.flippedRows} live={live} day={board.day} kit={kit} />
                <div className="mt-3 space-y-1.5">
                  <RecordLine t={board.flipped} base={board.base} />
                  <p className="text-xs text-muted">
                    {board.flipped.statusNote}. {board.flipped.written.toLocaleString()} flags written down, {board.flipped.graded.toLocaleString()} graded, {board.flipped.pending.toLocaleString()} waiting, {board.flipped.noPrice.toLocaleString()} with no price.
                  </p>
                  <JudgementLine t={board.flipped} />
                </div>
              </Fold>
            )}
          </section>
        ))}
      {board && notes.length > 0 && (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-base font-semibold">The business behind today's price flags</h3>
          <p className="mt-1 text-sm text-muted">
            What each stock the two price rules flagged{board.priceDay ? ` on ${board.priceDay}` : ""} actually does and what its last filed figures show, with amounts in dollars so they can be checked against the company's own report. {complete} of {notes.length} have figures read; the rest fill in over the next passes.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
            <li>The figures come from Nasdaq's public company pages, which are sometimes wrong. When a quarter is missing or far out of line with the quarters around it, no growth figure is given and the reason is shown.</li>
            <li>How long the cash lasts is the cash divided by one quarter's use. It ignores debt and any money the company could raise.</li>
            <li>These are descriptions, not a finding and not advice.</li>
          </ul>
          <ul className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {notes.map((n) => {
              const d = n.detail;
              const now = live?.[n.symbol];
              return (
                <li key={n.symbol} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p>
                      <span className="font-mono font-medium">{n.symbol}</span> <span className="text-muted">{n.name}</span>
                    </p>
                    {now && Number.isFinite(now.price) && now.price > 0 && <span className="font-mono text-xs text-muted">{money(now.price)}</span>}
                  </div>
                  {d.what && <p className="mt-0.5 text-xs text-muted">{d.what}</p>}
                  <p className={`mt-2 ${d.status === "ok" || d.status === "no-revenue" ? "" : "text-muted"}`}>{d.revenue}</p>
                  {d.cautions.length > 0 && (
                    <p className="mt-1 text-xs text-down">Why: {d.cautions.join("; ")}.</p>
                  )}
                  {d.check && <p className="mt-1 text-xs text-muted">{d.check}</p>}
                  {n.sec && (
                    <p className="mt-1 text-xs text-muted">
                      SEC copy: {n.sec.quarters.length} quarter{n.sec.quarters.length === 1 ? "" : "s"} of revenue on file{n.sec.filed ? `, the newest filed on ${n.sec.filed}` : ""}{n.sec.tag ? `, reported under the line "${n.sec.tag}"` : ""}{n.sec.readAt ? `; read ${n.sec.readAt.slice(0, 10)}` : ""}.
                    </p>
                  )}
                  {d.cash && <p className="mt-1">{d.cash}</p>}
                  <CashPileLine pile={n.pile} className="mt-1" />
                  <NewerQuarterLabel date={n.newerReported} className="mt-1" />
                  <StockFactsFor symbol={n.symbol} className="mt-2" />
                  <p className="mt-2 text-xs text-muted">{d.headlineLean}</p>
                  {d.headlines.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-xs">
                      {d.headlines.map((h) => (
                        <li key={h.url}>
                          <a href={h.url} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-2 hover:decoration-fg">
                            {h.title}
                          </a>{" "}
                          <span className="text-muted">({h.date.slice(0, 10)})</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(d.age || d.readAt) && <p className="mt-2 text-[11px] text-muted">{d.age}{d.readAt ? ` Read from the source on ${d.readAt.slice(0, 10)}.` : ""}</p>}
                  {(n.quarters.length > 0 || n.flows.length > 0 || (n.sec?.quarters.length ?? 0) > 0) && (
                    <Fold summary="Quarter by quarter" hint="the stored figures behind this note" className="mt-2" inset>
                      <QuarterTable quarters={n.quarters} flows={n.flows} sec={n.sec?.quarters ?? []} />
                      <p className="mt-2 text-[11px] text-muted">
                        Revenue is as Nasdaq's company page shows it; a range means the page rounds the figure. {n.sec ? "The SEC column is the company's own filed figure, with the kind of report it came from (10-Q is a quarterly report, 10-K an annual one). " : ""}Cash held includes short-term investments. Cash from the business is what operations brought in over the quarter; a minus means cash was used. Figures as filed, not a tested signal.
                      </p>
                    </Fold>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {board && <p className="text-xs text-muted">Test registered {board.registerId.slice(0, 10)}, forward only, before any company figure or headline was read for it. Figures from Nasdaq's public company pages; headlines from Yahoo Finance's company feed.</p>}
    </div>
  );
}
