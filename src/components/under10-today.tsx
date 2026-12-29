// "Today's 10" on the Under $10 tab (u10explode2 stage a; owner 2026-12-14: the tab's default view). The session's ten
// strongest 20-day runs among stocks from $1 to $10, by the one Under $10 rule whose past-data pass survives the
// correction across every idea the register tried; its past record as ranges, the falls beside the rises, the live
// record's state, and on every row the risks on file (or "not read") and what buying and selling once costs.
// Rules and words: src/lib/under10-today.ts. Not advice: no buy or sell words, no sizing, no orders.
import { LaggardMark } from "@/components/laggard-mark";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { useServerFn } from "@tanstack/react-start";
import { loadUnder10Today, type U10TodayLoad } from "@/lib/under10-today.functions";
import { armBHistory, fdrWordFor, recordLine, u10Counts, U10_TODAY_REGISTER, type Rescore, type U10Row } from "@/lib/under10-today";
import { earlierLine, under10NextOpen } from "@/lib/tests2/under10-traded";
import { m6RegisterFdr } from "@/lib/m6-register-fdr-results";
import { trustFor } from "@/lib/plain/trust";
import { useStoredRead, CopyNote } from "@/components/ui/stored-copy";
import { Pill } from "@/components/ui/pill";
import { LiveQuote } from "@/components/ui/live-quote";
import { EmptyState, ReadFailed, Skeleton } from "@/components/ui/states";
import { Plain } from "@/components/plain/plain";
import { SymbolCatalystTypeChip } from "@/components/catalyst-id-chips";
import { AMBER } from "@/components/growth-row";
import { usd } from "@/lib/cheap-context";
import { TodayContextLine, useTodayContext, type ContextRead } from "@/components/today-context-line";

type OpenStock = (m: { id: string; name: string; kind: "equity" }) => void;

// The whole-register count (models6, register 2026-12-14-m6-register-wide-fdr): each arm's word read from its results file.
const FDR_WORD = fdrWordFor(m6RegisterFdr, "B");
const FDR_A = fdrWordFor(m6RegisterFdr, "A");
const HISTORY = armBHistory(under10NextOpen as unknown as Rescore, FDR_WORD);

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.round(Math.abs(x) * 100)}%`;

function useToday() {
  const ask = useServerFn(loadUnder10Today);
  const r = useStoredRead<U10TodayLoad>("under10-today", () => ask().catch(() => ({ view: null, unavailable: "The database did not answer." }) as U10TodayLoad), (load) => !!load.view && !load.unavailable);
  return { load: r.value, loading: r.loading && !r.value, copyAt: r.copyAt, failed: r.failed };
}

function Row({ r, onOpen, context }: { r: U10Row; onOpen?: OpenStock; context: ContextRead }) {
  const serious = r.flags.filter((f) => f.avoid);
  return (
    <li className="border-b border-border py-3 last:border-b-0" data-testid="u10-today-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-6 text-right text-xs tabular-nums text-muted">{r.rank}</span>
        <button type="button" onClick={() => onOpen?.({ id: r.s, name: r.name, kind: "equity" })} className="min-h-11 text-left font-semibold hover:underline sm:min-h-0">
          {r.s}
          <span className="ml-1.5 font-normal text-muted">{r.name !== r.s ? r.name : ""}</span>
        </button>
        <LiveQuote id={r.s} kind="equity" fallback={{ price: r.close, asOf: null }} prefix="$" digits={r.close < 1 ? 4 : 2} staleAge={false} className="text-xs" />
        <SymbolCatalystTypeChip symbol={r.s} price={r.close} />
        <LaggardMark symbol={r.s} className="" />
        {r.alsoA ? <Pill tone="muted" title="Also flagged today by the breakout rule (a 63-day closing high on 3 times the usual dollar volume).">also a breakout</Pill> : null}
        {serious.length ? <Pill tone="down" title="One of the four facts the register's avoid flag is made of: shares up 50% or more in a year, going-concern doubt, cash under 2 quarters, or a listing notice.">serious risk</Pill> : null}
      </div>
      <p className="mt-1 text-sm sm:ml-9">
        Up {signed(r.ret20)} over the last 20 trading days, among the strongest runs of all stocks from $1 to $10 that day.
        {r.sector ? <span className="text-muted"> {r.sector}.</span> : null}
      </p>
      <p className="mt-1 text-xs sm:ml-9" data-testid="u10-today-risk">
        <span className="font-semibold">What could sink it: </span>
        {r.flags.length ? <span>{r.flags.map((f) => f.text).join(" · ")}</span> : null}
        {r.unread ? (
          <span className={AMBER}>{r.flags.length ? " · " : ""}filings and share count not read yet, so share sales, &quot;going concern&quot; doubt, reverse splits and listing notices are unknown</span>
        ) : !r.flags.length ? (
          <span className="text-muted">none of the risks the site reads is on file (share sales, share growth, short cash, &quot;going concern&quot; doubt, reverse splits, listing notices, closes under $1, thin trading)</span>
        ) : null}
      </p>
      <p className="mt-0.5 text-xs text-muted sm:ml-9" data-testid="u10-today-cost">
        {r.dv != null ? `${usd(r.dv)} changes hands a day. ` : "Dollars traded a day not on file. "}
        {r.cost}
      </p>
      <TodayContextLine c={context.ctx(r.s)} price={r.close} kept={context.kept} />
    </li>
  );
}

export function Under10Today({ onOpen }: { onOpen?: OpenStock }) {
  const { load, loading, copyAt, failed } = useToday();
  const view = load?.view ?? null;
  const context = useTodayContext((view?.rows ?? []).map((r) => r.s));
  if (loading) return <Skeleton rows={6} label="Loading today's 10" className="min-h-[100dvh]" />;
  // tabs34: a failed read said "Today's 10 is not built yet" with the error as its reason.
  if (!view && load?.unavailable) return <ReadFailed what="Today's 10" detail={load.unavailable} />;
  if (!view || !view.rows.length) return <EmptyState title="Today's 10 is not built yet" reason="The record writes the day's picks after each session's close." />;
  const intro = {
    says: `The 10 stocks from $1 to $10 with the strongest rise over the last 20 trading days${view.day ? `, at the ${view.day} close` : ""}. This rule's picks rose 30% more often than other cheap stocks on past data. They also fell 30% more often.`,
    means: "A big swing is more likely here than in other cheap stocks, and it can go either way. Most picks did not rise 30%; the typical one ended a little lower.",
    scale: null,
    scaleLabel: null,
    trust: trustFor("passed-past", { what: "for how often its picks rose 30%, on stocks still listed today", record: recordLine(view.record), testId: U10_TODAY_REGISTER }),
  };
  return (
    <section className="space-y-3" aria-label="Today's 10 under $10" data-testid="under10-today">
      <CopyNote at={copyAt} failed={failed} />
      {/* fresh1: the list's session as a chip, amber when a newer close is due and the list was not rebuilt. */}
      <SessionAsOf day={view.day} />
      <Plain line={intro} className="rounded-xl border border-border bg-surface p-3" />
      {HISTORY ? (
        <div className="space-y-1 rounded-xl border border-border bg-surface p-3 text-xs" data-testid="u10-today-history">
          <p>{HISTORY.says}</p>
          <p>{HISTORY.ranges}</p>
          <p>{HISTORY.falls}</p>
          <p className="text-muted">{earlierLine("B")}</p>
          <p className="text-muted">{HISTORY.costs}</p>
          <p className="text-muted">{HISTORY.caveat}</p>
          <p className="text-muted">{HISTORY.verdict}</p>
        </div>
      ) : null}
      <div>
        <h3 className="text-sm font-semibold">Today&apos;s 10</h3>
        <p className="text-xs" data-testid="u10-today-counts">{u10Counts(view.rows)}</p>
        <ol className="mt-1">
          {view.rows.map((r) => <Row key={r.s} r={r} onOpen={onOpen} context={context} />)}
        </ol>
        <p className="mt-1 text-xs text-muted">
          {view.armBCount > view.rows.length ? `${view.armBCount} stocks met the rule that day; these are the first ${view.rows.length} by their 20-day rise. ` : ""}
          Risk facts read for {view.read.setupRead} of the {view.rows.length} from company filings; {view.read.onWide} are on the full Under $10 list with a share count.
        </p>
      </div>
      <div className="rounded-xl border border-border bg-surface p-3 text-xs" data-testid="u10-today-arm-a">
        <p>
          <span className="font-semibold">Breakout rule today ({view.armA.length}): </span>
          {view.armA.length ? view.armA.map((a) => `${a.s} $${a.close.toFixed(2)}`).join(", ") : "none"}.
        </p>
        <p className="mt-1 text-muted">The breakout rule (a 63-day closing high on 3 times the usual dollar volume) also passed on past data{FDR_A === "does not survive the whole-register correction" ? ", but its pass does not survive the correction across every idea the register tried, so it is listed, not ranked" : ""}. Both rules&apos; full lists and records are under &quot;Price flags&quot;.</p>
      </div>
    </section>
  );
}
