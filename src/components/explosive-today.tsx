import { testedOn } from "@/lib/sig24/tested-on";
import { useMemo, useState, type ReactNode } from "react";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { useServerFn } from "@tanstack/react-start";
import { loadExplosiveToday, type TodayLoad } from "@/lib/explosive-today.functions";
import {
  DOLLAR_FLOORS, NO_TODAY_FILTERS, PRICE_FLOORS, RULES_ID, TOP_FIRST_DAY, TOP_ID,
  SPARK_ID, countsLine, historyRangeLine, passesToday, riskState, shareWords, shortlistLine, sparkLine, tallyLine, todayCounts, todayIntroLine, twoChancesLine, volShare,
  type TodayFilters, type TodayRow, type TodayView,
} from "@/lib/explosive-today";
import { explosive4Stocks } from "@/lib/explosive4-results";
import { AUDIT_ID, auditLines, contractionLine, reasonsShown, type AuditResult, type ContractionResult } from "@/lib/explosive-audit";
import { explosiveAudit } from "@/lib/explosive-audit-results";
import { explosiveContraction } from "@/lib/explosive-contraction-results";
import { ablationLines, reasonsWithoutShort } from "@/lib/m9-explosive4-ablation";
import { m9Explosive4Ablation } from "@/lib/m9-explosive4-ablation-results";
import { FORWARD_ID, STOCKS_ID, inHundred } from "@/lib/explosive4";
import { usd } from "@/lib/cheap-context";
import { v3UpChance } from "@/lib/squeeze-v3";
import { squeezeV3History } from "@/lib/squeeze-v3-results";
import { costLine, wilsonRange } from "@/lib/trade-cost";
import { AMBER } from "@/components/growth-row";
import { TodayContextLine, useTodayContext, type ContextRead } from "@/components/today-context-line";
import { INPUTS_TRADED, MOVES_TRADED } from "@/lib/tests3/round3c";
import { ClosesOnlyFold } from "@/components/explosive-closes-fold";
import { useSqueezeMap } from "@/components/squeeze-watch";
import { SymbolCatalystTypeChip } from "@/components/catalyst-id-chips";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { LiveQuote } from "@/components/ui/live-quote";
import { EmptyState, ReadFailed, Skeleton } from "@/components/ui/states";
import { Plain } from "@/components/plain/plain";
import { plainBigMove } from "@/lib/plain/say";

// "Today's 10" (u10explode stage A, 2026-12-12). The frozen explosive4 chances, read as a trader with ten minutes
// needs them: the size chance and, apart from it, what is known about direction (nothing tested); why the name is
// here; what could sink it; whether it trades; whether it is new. Written in three parts (what it says, what it
// means, how much to trust it) so the plain-reading kit can wrap it. Register: 2026-12-08-explosive4-stocks-history
// (the chance), 2026-12-12-explosive-top10-forward (the scorecard), 2026-12-12-u10explode-ground-rules.
// Not advice: no buy or sell words, no sizing, no orders.

type OpenStock = (m: { id: string; name: string; kind: "equity" }) => void;

const stocksPrimary = explosive4Stocks.groups.find((g) => g.group === "stocks")?.primary ?? null;
const VOL = volShare(stocksPrimary?.arms as Parameters<typeof volShare>[0]);
// u10explode stage C: the stored audit and volatility re-score (shown only when the re-run reproduced the history test).
const AUDIT = auditLines(explosiveAudit as AuditResult | null);
// u10explode stage D: the registered contraction ablation (no measurable help), so tight-range reasons are not given here.
const CONTRACTION = explosiveContraction as unknown as ContractionResult;
const CONTRACTION_LINE = contractionLine(CONTRACTION);
// models9 H8: the registered earnings and short-selling ablation (earnings help; short selling no measurable help, so its
// reasons are not given here).
const ABLATION = ablationLines(m9Explosive4Ablation);
const SHOWN = explosive4Stocks.status === "scored" && !!explosive4Stocks.groups.find((g) => g.group === "stocks")?.showNumber;
// u10explode2 stage a: ranges for how far the chance holds at its level (top tenth on held-out data; 10 highest a day).
const CAL = (stocksPrimary?.cal as { table?: Array<{ n: number; meanP: number; rate: number }> } | undefined)?.table ?? null;
const RANGE_LINE = historyRangeLine({
  topTenth: CAL && CAL.length ? CAL[CAL.length - 1] : null,
  top10: explosiveAudit && (explosiveAudit as AuditResult).reproduces ? (explosiveAudit as AuditResult).rescore.top.model10 : null,
  range: wilsonRange,
});


function useToday() {
  const ask = useServerFn(loadExplosiveToday);
  const r = useStoredRead<TodayLoad>("explosive-today", () => ask().catch(() => ({ view: null, unavailable: "The database did not answer." }) as TodayLoad), (load) => !!load.view && !load.unavailable);
  return { load: r.value, loading: r.loading && !r.value, copyAt: r.copyAt, failed: r.failed };
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="text-sm">
      <span className="font-semibold">{label} </span>
      {children}
    </p>
  );
}

function Row({ row, onOpen, squeezeUp, graded, context }: { row: TodayRow; onOpen?: OpenStock; squeezeUp: number | null; graded: number | null; context: ContextRead }) {
  const two = twoChancesLine(row.p, squeezeUp);
  const moved = row.rankWas == null ? null : row.rankWas - row.rank;
  const reasons = reasonsWithoutShort(reasonsShown(row.reasons, CONTRACTION), m9Explosive4Ablation);
  const line = plainBigMove({ name: row.id, p: row.p, showNumber: SHOWN, move: "25% or more", days: 10, dayUnit: "trading days", reasons, kind: SHOWN ? "passed-past" : "failed", graded, testId: STOCKS_ID });
  const risk = riskState(row);
  const cost = costLine(row.price);
  return (
    <li className="border-b border-border py-3 last:border-b-0" data-testid="today-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-6 text-right text-xs tabular-nums text-muted">{row.rank}</span>
        <button type="button" onClick={() => onOpen?.({ id: row.id, name: row.name, kind: "equity" })} className="min-h-11 text-left font-semibold hover:underline sm:min-h-0">
          {row.id}
          <span className="ml-1.5 font-normal text-muted">{row.name !== row.id ? row.name : ""}</span>
        </button>
        <LiveQuote id={row.id} kind="equity" fallback={{ price: row.price, asOf: null }} prefix="$" digits={row.price < 1 ? 4 : 2} staleAge={false} className="text-xs" />
        {/* catalysts4's identified-catalyst chip (lead event of the last two weeks): a label, not a forecast. */}
        <SymbolCatalystTypeChip symbol={row.id} price={row.price} />
        {row.isNew ? <Pill tone="accent" title="Not on the list the session before">new today</Pill> : moved != null && Math.abs(moved) >= 10 ? <Pill tone="muted" title={`Place ${row.rankWas} the session before`}>{moved > 0 ? `up ${moved} places` : `down ${-moved} places`}</Pill> : null}
      </div>
      {/* Simple (u10explode2): what it says and what it means for this row; how far to trust it is said once above the
          ten, not ten times. The risk line is never blank: risks on file, "not read", or what was looked for. */}
      <div className="simple-only mt-1 space-y-0.5 text-sm sm:ml-9" data-testid="today-row-simple">
        <p>{line.says}</p>
        <p className="text-muted">{line.means}</p>
      </div>
      <p className="mt-1 text-xs sm:ml-9" data-testid="today-row-risk" data-tone={risk.tone}>
        <span className="font-semibold">What could sink it: </span>
        <span className={risk.tone === "unread" ? AMBER : risk.tone === "clear" ? "text-muted" : ""}>{risk.text}</span>
      </p>
      {cost ? <p className="mt-0.5 text-xs text-muted sm:ml-9" data-testid="today-row-cost">{row.dollarVol != null ? `${usd(row.dollarVol)} changes hands a day. ` : ""}{cost}</p> : null}
      <TodayContextLine c={context.ctx(row.id)} price={row.price} kept={context.kept} />
      <div className="detail-only ml-0 mt-1 grid gap-x-6 gap-y-1 text-xs sm:ml-9 sm:grid-cols-2">
        <div>
          <span className="text-muted">Big move (25% either way, 10 trading days): </span>
          {SHOWN ? <b className="tabular-nums">{inHundred(row.p)}</b> : <span>ranked #{row.rank}; no chance shown</span>}
          <span className="text-muted"> · {SHOWN ? "tested on past data for size, on all stocks, not on a picked list; live check running" : "the score did not pass its test"}</span>
        </div>
        <div>
          <span className="text-muted">Direction: </span>
          <b>not known</b>
          <span className="text-muted"> · no up-or-down test has passed</span>
        </div>
        <div className="sm:col-span-2">
          <span className="text-muted">Why it is here: </span>
          {reasons.length ? reasons.slice(0, 3).join("; ") : "the model's other inputs together (no single one stands out)"}
          {row.swingsRank != null ? <span className="text-muted"> · #{row.swingsRank} by recent swings alone</span> : null}
        </div>
        {row.catalyst || row.context.length || row.helps.length ? (
          <div className="sm:col-span-2">
            <span className="text-muted">Facts on file: </span>
            {[
              row.catalyst ? `${row.catalyst.what} ${row.catalyst.date}` : null,
              ...row.context.map((c) => `${c.label}: ${c.value}`),
              ...row.helps,
            ].filter(Boolean).join(" · ")}
            <span className="text-muted"> · facts, not tested as signals</span>
          </div>
        ) : null}
        {row.dollarVol == null ? <div className="text-muted sm:col-span-2">Dollars traded a day: not stored for this day.</div> : null}
        {two ? <div className="text-muted sm:col-span-2" data-testid="two-chances">{two}</div> : null}
      </div>
    </li>
  );
}

export function ExplosiveToday({ onOpen }: { onOpen?: OpenStock }) {
  const { load, loading, copyAt, failed } = useToday();
  const sq = useSqueezeMap();
  const [filters, setFilters] = useState<TodayFilters>(NO_TODAY_FILTERS);
  const [all, setAll] = useState(false);
  const view = load?.view ?? null;
  const rows = useMemo(() => (view?.rows ?? []).filter((r) => passesToday(r, filters)), [view, filters]);
  // The deals and tightest-Bollinger facts for the rows on screen (the first 60 when the whole list is open).
  const context = useTodayContext(rows.slice(0, all ? 60 : 10).map((r) => r.id));
  if (loading) return <Skeleton rows={6} label="Loading today's list" className="min-h-[100dvh]" />;
  // tabs34: a failed read said "Today's list is not built yet" with the error as its reason.
  if (!view && load?.unavailable) return <ReadFailed what="Today's list" detail={load.unavailable} />;
  if (!view || !view.rows.length) return <EmptyState title="Today's list is not built yet" reason={view?.note ?? "The collector builds it after each session's reads."} />;
  const filtered = filters.minDollars > 0 || filters.minPrice > 0 || filters.hideUnread;
  const shown = all ? rows : rows.slice(0, 10);
  const under10 = view.rows.slice(0, 10).filter((r) => r.price < 10).length;
  const nameOf = new Map(view.rows.map((r) => [r.id, r]));
  // Squeeze v3's +25% chance in place of the rebuilt score's (owner 2026-12-14: v3's +25% on screen).
  const squeezeUp = (id: string) => {
    const r = sq?.get(id);
    return r ? v3UpChance(r.v2?.p ?? null, r.v3?.p ?? null, squeezeV3History).p : null;
  };
  const set = (patch: Partial<TodayFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const judged = stocksPrimary?.judge as { rows?: number; big?: number; up?: number; down?: number } | undefined;
  return (
    <section className="space-y-3" aria-label="Today's 10" data-testid="explosive-today">
      <CopyNote at={copyAt} failed={failed} />
      {/* fresh1: the list's session as a chip, amber when a newer close is due and the list was not rebuilt. */}
      <SessionAsOf day={view.day} />
      <Plain line={todayIntroLine({ day: view.day, shown: SHOWN, volWords: VOL ? shareWords(VOL.share) : null, tally: view.tally, testId: STOCKS_ID })} className="simple-only rounded-xl border border-border bg-surface p-3" />
      {RANGE_LINE ? <p className="text-xs text-muted" data-testid="today-range-line">How far a chance holds at its own level: {RANGE_LINE}</p> : null}
      <div className="detail-only space-y-1.5 rounded-xl border border-border bg-surface p-3">
        <Part label="What it says.">
          These are the stocks the model gives the highest chance of moving 25% or more, up or down, within the next 10 trading days{view.day ? `, from the ${view.day} close` : ""}.
        </Part>
        <Part label="What it means.">
          A big move is more likely here than elsewhere. Which way is not known: among the big movers in the test, {judged?.up != null ? `${Math.round(judged.up * 100)} in 100 rose and ${Math.round((judged.down ?? 0) * 100)} in 100 fell` : "some rose and some fell"}, in one rising stretch of the market.{" "}
          {VOL ? `${shareWords(VOL.share).replace(/^./, (c) => c.toUpperCase())} of the model's skill is simply that stocks which have been swinging keep swinging.` : ""}{AUDIT ? ` ${AUDIT.volatility}` : ""}
        </Part>
        <Part label="How much to trust it.">
          {SHOWN ? "Tested and passed on past data, for the size of the move only." : "The score did not pass its test; only the order is shown."}{" "}
          <span data-tested-on="big-move">{testedOn("big-move").short}</span>{" "}
          {VOL && VOL.p20Model != null && VOL.p20Vol != null ? `In that test the 20 highest chances a date moved 25% ${inHundred(VOL.p20Model)} times; the 20 most volatile stocks, picked with no model, ${inHundred(VOL.p20Vol)}.` : ""}{" "}
          The live check is still running: {tallyLine(view.tally)}
        </Part>
        <p className="text-xs text-muted" data-testid="shortlist-line">{shortlistLine(view)}</p>
        {view.note ? <p className="text-xs text-muted">{view.note}</p> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1">
          <span className="text-muted">Trading</span>
          <select className="min-h-11 rounded border border-border bg-surface px-2 sm:min-h-0 sm:py-1" value={filters.minDollars} onChange={(e) => set({ minDollars: Number(e.target.value) })} aria-label="Least dollars traded a day">
            {DOLLAR_FLOORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted">Price</span>
          <select className="min-h-11 rounded border border-border bg-surface px-2 sm:min-h-0 sm:py-1" value={filters.minPrice} onChange={(e) => set({ minPrice: Number(e.target.value) })} aria-label="Lowest share price">
            {PRICE_FLOORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-1 sm:min-h-0">
          <input type="checkbox" checked={filters.hideUnread} onChange={(e) => set({ hideUnread: e.target.checked })} />
          <span>Only stocks whose filings were read</span>
        </label>
        <span className="text-muted">{rows.length} of {view.rows.length} stocks{filtered ? " · filters change what is shown here, not the record" : ""}</span>
      </div>

      <div>
        <h3 className="text-sm font-semibold">{filtered ? `The ${Math.min(10, rows.length)} highest that pass the filters` : "Today's 10"}</h3>
        {!filtered ? <p className="text-xs text-muted">{under10} of the 10 trade under $10. Low-priced, thinly traded stocks reach a 25% move most easily and cost the most to trade.</p> : null}
        <p className="text-xs" data-testid="today-counts">{countsLine(todayCounts(shown.slice(0, 10)))}</p>
        {rows.length ? (
          <ol className="mt-1">
            {shown.map((r) => <Row key={r.id} row={r} onOpen={onOpen} squeezeUp={squeezeUp(r.id)} graded={view.tally?.model10.rows ?? null} context={context} />)}
          </ol>
        ) : (
          <p className="mt-1 text-xs text-muted">No stock passes these filters. A stock with no dollar figure stored is hidden by a trading floor.</p>
        )}
        {rows.length > 10 ? (
          <button type="button" className="mt-1 min-h-11 text-xs text-primary hover:underline sm:min-h-0" onClick={() => setAll((a) => !a)}>
            {all ? "Show the 10" : `Show all ${rows.length} with these facts`}
          </button>
        ) : null}
      </div>

      <div className="rounded-xl border border-border bg-surface p-3 text-xs" data-testid="today-moves">
        <h3 className="text-sm font-semibold">New on the list and gone from it</h3>
        {view.prevDay ? (
          <div className="mt-1 space-y-1">
            <p>
              <span className="text-muted">Joined since {view.prevDay} ({view.joined.length}): </span>
              {view.joined.length ? view.joined.slice(0, 30).map((s) => `${s}${nameOf.get(s) ? ` #${nameOf.get(s)!.rank}` : ""}`).join(", ") : "none"}
              {view.joined.length > 30 ? ` and ${view.joined.length - 30} more` : ""}
            </p>
            <p>
              <span className="text-muted">Left ({view.left.length}): </span>
              {view.left.length ? view.left.slice(0, 30).join(", ") : "none"}
              {view.left.length > 30 ? ` and ${view.left.length - 30} more` : ""}
            </p>
            <p className="text-muted">A stock can join or leave because the site's chart shortlist changed. So a change here is not news about the stock by itself.</p>
          </div>
        ) : (
          <p className="mt-1 text-muted">No earlier day's list is stored yet to compare with.</p>
        )}
      </div>

      <ClosesOnlyFold />

      <div className="rounded-xl border border-border bg-surface p-3 text-xs" data-testid="today-scorecard">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Has the top 10 been right?</h3>
          <Pill tone="muted" title={`Register ${TOP_ID}: written down before any session it counts. Judged at 60 graded sessions.`}>filling in</Pill>
        </div>
        <p className="mt-1">{tallyLine(view.tally)}</p>
        <p className="mt-1" title={`Register ${SPARK_ID}: does a dated report inside the window add to a top-tenth chance beyond what the chance already prices? Size only.`} data-testid="spark-line">{sparkLine(view.spark)}</p>
        <p className="mt-1 text-muted">
          Each session from {TOP_FIRST_DAY} the model's 10 and 50 highest chances are written down beside the 10 and 50 stocks that have simply been swinging the most, from the same scored stocks, before any later close exists. Ten trading days later both lists are counted the same way. If the model's list does no better than the most volatile list, the page will say so.
          {view.tally && view.tally.shared10 != null ? ` So far the two top-10 lists share ${view.tally.shared10.toFixed(1)} names a session on average.` : ""}
        </p>
        <Fold summary="How this is made" hint="the tests behind the chance and the scorecard" className="mt-2 rounded-lg border border-border">
          <div className="space-y-1.5 text-xs">
            <p title={explosive4Stocks.answer}>The chance: register {STOCKS_ID}. {explosive4Stocks.headline}</p>
            <p data-testid="moves-traded">{MOVES_TRADED}</p>
            <p>{testedOn("big-move", view.rows.length).full}</p>
            {VOL ? <p>How much is volatility: the model's miss score (Brier, lower is better) was {VOL.model.toFixed(4)} against {VOL.base.toFixed(4)} for always saying the average; recent swings alone scored {VOL.vol.toFixed(4)}, which is {Math.round(VOL.share * 100)}% of the model's gain.</p> : null}
            {AUDIT ? <p title={`Register ${AUDIT_ID}: diagnostic, published either way`}>{AUDIT.topTen} {AUDIT.relative}</p> : null}
            {AUDIT ? <p className="text-muted">{AUDIT.audit}</p> : null}
            {CONTRACTION_LINE ? <p>{CONTRACTION_LINE}</p> : null}
            {ABLATION ? <p data-testid="ablation-earn">{ABLATION.earn}</p> : null}
            {ABLATION ? <p data-testid="ablation-short">{ABLATION.short}</p> : null}
            <p>{INPUTS_TRADED}</p>
            <p>The model's own live record: register {FORWARD_ID}. The top-10 scorecard: register {TOP_ID}. The rules every later version must follow (a fixed number of tries, new months only, stricter bars for anything signed): register {RULES_ID}.</p>
            <p className="text-muted">Tested on stocks still listed today, so companies that failed are missing from the history. Size, not direction. A list of past patterns, not advice; no orders, no sizing.</p>
          </div>
        </Fold>
      </div>
    </section>
  );
}
