// "What to buy and bet on" (picks round, owner 2026-12-08). Owner decision: "Rank all, label honestly": every market's
// top rows from the best model the site has, each with its live record and an "Untested" or "Passed" badge; firm buy
// or bet wording only after the section's registered test passed (src/lib/top-picks.ts wording). The page consumes
// other rounds' models and one stored picture (src/lib/top-picks.server.ts); a page view asks no exchange and no
// outside source anything. No stake, number of shares or order anywhere. Design: research/picks-design.md.
import { LaggardMark } from "@/components/laggard-mark";
import { readWithin } from "@/components/client-watch";
import { failedWords } from "@/lib/deadline";
import { recordCountWords } from "@/lib/plain/say";
import { MIN_FOR_BANDS } from "@/lib/call-scorecard";
import { View } from "@/components/ui/page-views";
import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadTopPicks, type TopPicksLoad } from "@/lib/top-picks.functions";
import type { BetsPart, ListPart, StocksPart, TopPicksView } from "@/lib/top-picks.server";
import { COMING, SECTION_LABEL, TEST_ID, TOP_N, wording, type Agreement, type BetRow, type MoverRow, type RiskItem, type Section as PickSection, type SectionRecord, type StockRow } from "@/lib/top-picks";
import { SPECS, type FamilyRecord } from "@/lib/bet-models/types";
import { BestBets, BestBetsToday } from "@/components/best-bets";
import { BetCards } from "@/components/bet-cards";
import { BEST_BETS_NAME } from "@/lib/card29/owner";
import { CheapYesLine } from "@/components/cheap-yes-line";
import { RiskStrip } from "@/components/risk-strip";
import { EvidenceCountLine } from "@/components/evidence-block";
import { Section } from "@/components/ui/section";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { NowCell } from "@/components/ui/now-cell";
import { Status } from "@/components/ui/status";
import { Tooltip } from "@/components/ui/tooltip";
import { SiteLink, TestLink, TickerLink } from "@/components/ui/site-link";
import { whenText } from "@/lib/plain/say-b";
import { fmtPrice, fmtSigned, fmtSignedPct } from "@/components/ui/format";
import { trustBadgeOfState } from "@/lib/plain/trust";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pct = (x: number | null | undefined, d?: number) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d ?? (x < 0.1 || x > 0.9 ? 1 : 0))}%`);
const cents = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(1)}¢`);
const signedC = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x * 100, 1, "¢"));
const ago = (iso: string | null | undefined, now = Date.now()) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "time not known";
  const m = Math.max(0, Math.round((now - t) / 60000));
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const recordOf = (view: TopPicksView, s: PickSection) => view.records.find((r) => r.section === s) ?? null;
/** Plain reading (stage B): the section badge in the site's fixed trust words; the rule that picks it is unchanged. */
const SHOWN_BADGE: Record<string, string> = { Passed: "Tested and passed", Untested: "Not tested yet", "Did not pass": "Tested, did not pass", "Too few to tell": "Too little data" };
const BADGE_TONE: Record<string, PillTone> = { Passed: "up", Untested: "muted", "Did not pass": "down", "Too few to tell": "muted", "Tested and passed": "up", "Tested, did not pass": "down", "Too little data": "muted", "Not tested yet": "muted" };

/** The section's badge: its registered test's state and live record, linked to the record section below. */
function Badge({ section, record }: { section: PickSection; record: SectionRecord | null }) {
  const w = wording(section, record?.state ?? "collecting");
  // Plain reading: one result is not a hit rate. Below the site's own floor for reading a rate the badge says so.
  const live = record ? recordCountWords(record.picksGraded, record.written, record.hitRate, MIN_FOR_BANDS) : "no record yet";
  return (
    <a href={`#record-${section}`} className="no-underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" title={`${record?.line ?? "No pick written yet."} Test ${TEST_ID[section]}.`}>
      <Pill tone={BADGE_TONE[w.badge]} dot>{SHOWN_BADGE[w.badge] ?? w.badge}: {live}</Pill>
    </a>
  );
}

function Sources({ s }: { s: Agreement }) {
  if (!s.of) return <span className="text-muted">Sources agreeing: none read</span>;
  const tip = `${s.names.length ? `Pointing the same way: ${s.names.join("; ")}.` : "None points the same way."}${s.against.length ? ` Not: ${s.against.join("; ")}.` : ""} One provider counts once, however many of its figures the site reads. A description: no test says more agreeing sources makes a better pick.`;
  return (
    <Tooltip tip={tip}>
      <span tabIndex={0} className="text-muted underline decoration-dotted underline-offset-2">Sources agreeing: <span className="num text-fg">{s.agree} of {s.of}</span></span>
    </Tooltip>
  );
}

function ShowMore<T>({ rows, first, render, noun }: { rows: readonly T[]; first: number; render: (row: T, i: number) => ReactNode; noun: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, first);
  return (
    <>
      <ol>{shown.map(render)}</ol>
      {rows.length > first && (
        <button type="button" className="mt-1 min-h-11 px-4 text-xs text-primary hover:underline sm:min-h-8" onClick={() => setAll((a) => !a)}>
          {all ? "Show fewer" : `Show all ${rows.length} ${noun}`}
        </button>
      )}
    </>
  );
}

// ------------------------------------------------------------------ bets

function BetLine({ r, record, recorded }: { r: BetRow & { risk: RiskItem[] }; record: SectionRecord | null; recorded: boolean }) {
  const w = wording("bets", record?.state ?? "collecting", r);
  const fam = SPECS[r.family];
  return (
    <li className="border-t border-border px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {r.rank != null && <span className="num text-muted">#{r.rank}</span>}
        <strong className={w.firm ? "text-up" : ""}>{w.text}</strong>
        {r.url ? <a className="font-medium underline-offset-2 hover:underline" href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : <span className="font-medium">{r.title}</span>}
        <span className="text-xs text-muted">{VENUE[r.venue] ?? r.venue} · {whenText({ venue: r.venue, key: r.eventId, closesAt: r.closesAt, now: Date.now(), title: r.title })}</span>
      </div>
      {r.side && r.cost != null ? (
        <p className="mt-1 text-sm">
          Our reference: <span className="num">{pct(r.chance)}</span> for {r.side === "yes" ? "Yes" : "No"} (range <span className="num">{pct(r.near)}</span> to <span className="num">{pct(r.far)}</span>) against a cost of <span className="num">{cents(r.cost)}</span> with the {cents(r.fee)} fee.{" "}
          {r.band === "A" ? <>Left after fees: <span className="num">{signedC(r.nearEdge)}</span> a share at the range's near end, <span className="num">{signedC(r.centreEdge)}</span> if the reference is right.</> : r.band === "B" ? <>The reference leans this way by <span className="num">{signedC(r.centreEdge)}</span> after fees, but its own range reaches the price (<span className="num">{signedC(r.nearEdge)}</span> at the near end).</> : <>Not ranked: {r.unranked}.</>}{" "}
          {r.band !== "none" && r.ev != null ? <>Expected value per $1 if the reference is right: <span className="num">{fmtSignedPct(r.ev, 0)}</span>.</> : null}
          {r.size != null ? <> About {Math.round(r.size).toLocaleString("en-US")} shares rested at that price.</> : null}
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted">Not ranked: {r.unranked}.</p>
      )}
      <CheapYesLine venue={r.venue} side={r.side} price={r.price} className="mt-1" />
      {r.reasons.length > 0 && <p className="mt-1 text-xs text-muted">Why: {r.reasons.join(" · ")}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Badge section="bets" record={record} />
        <Tooltip tip={`${fam.method} This kind of reference's own test (${fam.testId}) is ${r.familyState === "passed" ? "passed" : r.familyState === "no edge" ? "not passed" : "not judged yet"}.`}>
          <span tabIndex={0} className="text-muted underline decoration-dotted underline-offset-2">{fam.label}: {r.familyState === "passed" ? "passed" : r.familyState === "no edge" ? "did not pass" : "untested"}</span>
        </Tooltip>
        <Sources s={r.sources} />
        <span className="text-muted">reference {ago(r.asOf)} · quote {ago(r.quoteAt)}</span>
        {recorded && <span className="text-muted">Written down today as a pick</span>}
      </div>
      {r.risk.length > 0 && <div className="mt-1.5"><RiskStrip items={r.risk} label="Before you bet" /></div>}
    </li>
  );
}

function Bets({ part, record }: { part: BetsPart; record: SectionRecord | null }) {
  const a = part.rows.filter((r) => r.band === "A");
  const b = part.rows.filter((r) => r.band === "B");
  const none = part.rows.filter((r) => r.band === "none");
  const done = new Set(part.writtenToday);
  const line = (r: BetRow & { risk: RiskItem[] }) => <BetLine key={r.key} r={r} record={record} recorded={done.has(r.key)} />;
  return (
    <Section
      id="bets"
      tone="accent"
      flush
      title="Bets: where an outside reference beats the price after fees"
      at={part.at}
      what={<>Kalshi and Polymarket questions that have a source outside the two exchanges (options, futures, a nowcast, weather models, bookmakers). Ranked by what is left after the fee at the near end of the reference's own range. Each day's top {TOP_N.bets} are written down before they settle and graded automatically (<TestLink id={TEST_ID.bets} />). Politics, culture and most company questions have no independent reference and are never ranked.</>}
      actions={<Badge section="bets" record={record} />}
    >
      {part.note ? <Status kind="empty">{part.note}</Status> : null}
      {!part.note && (
        <>
          <p className="px-4 pt-3 text-xs text-muted">
            {part.candidates} {part.candidates === 1 ? "question clears its" : "questions clear their"} reference's whole range after fees; {part.ranked - part.candidates} more lean one way inside the range; {part.unranked} could not be ranked. Priced now: {part.families.filter((f) => f.refs).map((f) => `${f.label} ${f.refs}`).join(", ") || "none"}. Quotes move: check the exchange's own page.
          </p>
          <h3 className="px-4 pt-3 font-semibold">Clears the reference's whole range ({a.length})</h3>
          {a.length ? <ShowMore rows={a} first={TOP_N.bets} render={line} noun="rows" /> : <p className="px-4 py-2 text-sm text-muted">Nothing clears its reference's range after fees right now. That is the usual state: these prices are hard to beat.</p>}
          {b.length > 0 && (
            <Fold lazy summary={`Leans inside the reference's own range (${b.length})`} hint="ranked, not written down as picks">
              <p className="text-xs text-muted">The reference's centre beats the cost, but its range reaches the price, so the gap may be the reference's own error.</p>
              <ShowMore rows={b} first={10} render={line} noun="rows" />
            </Fold>
          )}
          {none.length > 0 && (
            <Fold lazy summary={`Not ranked (${part.unranked})`} hint="stale or one-sided quote, wide quote, or the price already beats the reference">
              {/* tabs15: built on open and 25 at a time (What to buy rendered 34,000 words first, most of them here). */}
              <ShowMore rows={none} first={25} render={line} noun="rows" />
            </Fold>
          )}
        </>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------ movers, coins, stocks

function ModelLine({ model }: { model: { verdict: string; testId: string; headline: string } }) {
  return (
    <p className="px-4 pt-3 text-xs text-muted">
      The model behind this list: {model.headline} <TestLink id={model.testId}>its test</TestLink>
    </p>
  );
}

function MoverLine({ r, section, record, show, modelPassed }: { r: MoverRow; section: "movers" | "coins"; record: SectionRecord | null; show: boolean; modelPassed: boolean }) {
  const w = wording(section, record?.state ?? "collecting", { ...r, modelPassed });
  return (
    <li className="border-t border-border px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="num text-muted">#{r.rank}</span>
        {section === "movers" ? <TickerLink symbol={r.id} name={r.name} /> : <TickerLink symbol={r.id} name={r.name} kind="crypto" />}
        <span className="font-medium">{r.name}</span>
        <strong className={w.firm ? "text-up" : ""}>{w.text}</strong>
        <span className="text-xs text-muted">{r.price != null ? `${fmtPrice(r.price)} at the ${r.barDay ?? "last"} close` : ""}</span>
        <NowCell id={r.id} kind={section === "movers" ? "equity" : "crypto"} inline />
      </div>
      <p className="mt-1 text-sm">
        {show && r.p != null ? <>Chance of a {section === "movers" ? "25%" : `${r.movePct != null ? r.movePct.toFixed(0) : "2-sigma"}%`} move either way within 10 {section === "movers" ? "sessions" : "days"}: <span className="num">{pct(r.p)}</span>.</> : <>Ranked #{r.rank} by the model; no chance is shown because the model did not pass its test.</>}
        {show && r.implied != null ? <> The options market implies <span className="num">{pct(r.implied)}</span> for the same move.</> : null}
        {r.catalyst ? <> Dated event: {r.catalyst}.</> : null} Direction: <strong>either way</strong>.
      </p>
      {r.reasons.length > 0 && <p className="mt-1 text-xs text-muted">Why: {r.reasons.join(" · ")}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Badge section={section} record={record} />
        <Sources s={r.sources} />
      </div>
      {r.risk.length > 0 && <div className="mt-1.5"><RiskStrip items={r.risk} label="Before you buy" /></div>}
      {section === "movers" && <EvidenceCountLine symbol={r.id} />}
    </li>
  );
}

function Movers({ part, section, record }: { part: ListPart; section: "movers" | "coins"; record: SectionRecord | null }) {
  const stocks = section === "movers";
  return (
    <Section
      id={section}
      flush
      title={stocks ? "Big movers to watch: stocks most likely to move 25% within 10 sessions, either way" : "Coins ranked for a big move, either way (the coin test did not pass)"}
      what={stocks ? <>A size call for people who own options-style bets, never a direction: on history the flagged names fell about as often as they rose. The top {TOP_N.movers} of each session are written down and graded 10 sessions later against the rest of the scored list (<TestLink id={TEST_ID.movers} />). A separate record checks them against the stocks swinging most (<TestLink id="2026-12-12-explosive-top10-forward" />). Until that passes, a pass here means bigger swings only.</> : <>The same kind of ranking for coins. The top {TOP_N.coins} each day are written down and graded 10 days later (<TestLink id={TEST_ID.coins} />).</>}
      actions={<Badge section={section} record={record} />}
    >
      <ModelLine model={part.model} />
      {part.rows.length ? <ol className="mt-2">{part.rows.map((r) => <MoverLine key={r.id} r={r} section={section} record={record} show={part.model.showNumber} modelPassed={part.model.showNumber && part.model.verdict === "passed"} />)}</ol> : <Status kind="empty">{part.note ?? "No rows right now."}</Status>}
      {part.rows.length > 0 && <p className="border-t border-border px-4 py-2 text-xs text-muted">{part.scored} scored at the {part.day} close; the full list is on <SiteLink to={{ tab: "exploder" }}>Explosive stocks &amp; assets</SiteLink>.</p>}
    </Section>
  );
}

function StockLine({ r, record }: { r: StockRow; record: SectionRecord | null }) {
  const w = wording("stocks", record?.state ?? "collecting");
  return (
    <li className="border-t border-border px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="num text-muted">#{r.rank}</span>
        <TickerLink symbol={r.symbol} name={r.name} />
        <span className="font-medium">{r.name}</span>
        <strong className={w.firm ? "text-up" : ""}>{w.text}</strong>
        <span className="text-xs text-muted">{r.sector}{r.close != null ? ` · ${fmtPrice(r.close)} at the month-end close` : ""}</span>
        <NowCell id={r.symbol} inline />
        <LaggardMark symbol={r.symbol} className="" />
      </div>
      <p className="mt-1 text-sm">
        Model score <span className="num">{r.score != null ? r.score.toFixed(3) : "–"}</span>{r.place != null ? <> (place <span className="num">{r.place}</span> of the stocks it ranked)</> : null}; on the list {r.monthsHeld} {r.monthsHeld === 1 ? "month" : "months"}.
      </p>
      {r.reasons.length > 0 && <p className="mt-1 text-xs text-muted">Why: {r.reasons.join(" · ")}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Badge section="stocks" record={record} />
        <span className="text-muted">Sources agreeing: <span className="num text-fg">1 of 1</span> (the score only)</span>
      </div>
      {r.risk.length > 0 && <div className="mt-1.5"><RiskStrip items={r.risk} label="Before you buy" /></div>}
      <EvidenceCountLine symbol={r.symbol} />
    </li>
  );
}

function Stocks({ part, record }: { part: StocksPart; record: SectionRecord | null }) {
  return (
    <Section
      id="stocks"
      flush
      title="Stocks to own (monthly): the picks engine's ten highest scores"
      what={<>One learned score per stock, re-fitted each month-end. The ten highest are written down at the month-end and graded a month later against the average stock, after a 0.30% cost (<TestLink id={TEST_ID.stocks} />). The whole list, stops and the pretend account are on <SiteLink to={{ tab: "picks" }}>Model picks score</SiteLink>.</>}
      actions={<Badge section="stocks" record={record} />}
    >
      <ModelLine model={part.model} />
      {part.month && part.rows.length > 0 && <p className="px-4 pt-2 text-xs text-muted">The list written at the {part.month} month-end.</p>}
      {part.note && part.rows.length > 0 && <p className="px-4 pt-2 text-xs text-muted">{part.note}</p>}
      {part.rows.length ? <ol className="mt-2">{part.rows.map((r) => <StockLine key={r.symbol} r={r} record={record} />)}</ol> : <Status kind="empty">{part.note ?? "No monthly list yet."}</Status>}
    </Section>
  );
}

// ------------------------------------------------------------------ records

/** tabs14: a figure a forward record cannot have before its first pick is graded says so, instead of a dash. */
const NOT_GRADED = "none graded yet";

function RecordCard({ r }: { r: SectionRecord }) {
  const w = wording(r.section, r.state);
  const bets = r.section === "bets";
  return (
    <section id={`record-${r.section}`} className="border-t border-border px-4 py-3 first:border-t-0">
      <h3 className="flex flex-wrap items-center gap-2 font-semibold">
        {SECTION_LABEL[r.section]} <Pill tone={BADGE_TONE[w.badge]} dot>{SHOWN_BADGE[w.badge] ?? w.badge}</Pill>
        <span className="text-xs font-normal text-muted"><TestLink id={r.testId} /> · judged {bets ? `on ${r.judgeOn}` : `by ${r.judgeOn}`}</span>
      </h3>
      <p className="mt-1 text-sm">{r.line}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        <div><dt className="text-muted">{bets ? "Picks written / graded" : r.section === "stocks" ? "Monthly lists written / picks graded" : "Lists written / picks graded"}</dt><dd className="num">{r.written} / {r.picksGraded}</dd></div>
        <div><dt className="text-muted">Hit rate (95% interval)</dt><dd className="num">{r.picksGraded ? `${pct(r.hitRate, 0)} (${pct(r.hitLo, 0)} to ${pct(r.hitHi, 0)})` : NOT_GRADED}</dd></div>
        <div><dt className="text-muted">Against: {r.baseWords}</dt><dd className="num">{r.baseRate == null && !r.picksGraded ? NOT_GRADED : pct(r.baseRate, 0)}</dd></div>
        {bets ? (
          <>
            <div><dt className="text-muted">Edge promised (near end / centre)</dt><dd className="num">{signedC(r.promisedNear)} / {signedC(r.promisedCentre)}</dd></div>
            <div><dt className="text-muted">Realised per share after fees</dt><dd className="num">{signedC(r.realised)}{r.realisedSe != null ? ` ± ${(r.realisedSe * 100).toFixed(1)}¢` : ""}</dd></div>
            <div><dt className="text-muted">Per $1 at a flat stake, after fees</dt><dd className="num">{r.perDollar != null ? fmtSignedPct(r.perDollar, 1) : "–"}</dd></div>
          </>
        ) : (
          <div><dt className="text-muted">{r.section === "stocks" ? "Gap to the average stock after cost" : "Picks' rate less the rest's rate"}</dt><dd className="num">{r.gap == null ? (r.picksGraded ? "–" : NOT_GRADED) : r.section === "stocks" ? `${fmtSignedPct(r.gap, 2)} a month` : `${fmtSigned(r.gap * 100, 1)} points`}{r.gapT != null ? ` (t ${r.gapT.toFixed(1)})` : ""}</dd></div>
        )}
      </dl>
      {r.calibration.some((b) => b.n > 0) && (
        <table className="mt-2 text-xs">
          <caption className="whitespace-nowrap text-left text-muted">Calibration: the chance stated against how often it happened</caption>
          <thead><tr className="text-muted"><th className="pr-4 text-left font-normal">Stated</th><th className="pr-4 text-right font-normal">Picks</th><th className="text-right font-normal">Happened</th></tr></thead>
          <tbody>{r.calibration.filter((b) => b.n > 0).map((b) => <tr key={b.lo}><td className="num pr-4">{pct(b.meanP, 0)}</td><td className="num pr-4 text-right">{b.n}</td><td className="num text-right">{pct(b.rate, 0)}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

function FamilyLine({ r }: { r: FamilyRecord }) {
  const word = trustBadgeOfState(r.state);
  return (
    <li className="border-t border-border py-1.5 first:border-t-0">
      <span className="font-medium">{SPECS[r.family].label}</span> <Pill tone={BADGE_TONE[word]}>{word}</Pill> {r.line} <TestLink id={r.testId}>test</TestLink>
    </li>
  );
}

function Records({ view }: { view: TopPicksView }) {
  const e4 = view.others.e4;
  return (
    <Section id="records" flush title="Each list's record" what="Every list this page ranks, with what it has written down, how those rows came out, the rate it is set against, and calibration. A badge anywhere above links here. Verdict words come only from each list's registered test; the running figures are description until its judge date.">
      {view.records.map((r) => <RecordCard key={r.section} r={r} />)}
      <Fold summary="Other ranked lists on the site, and where their records are" hint="mismatch flags, the full big-move lists, swing setups">
        <div className="space-y-3 text-sm">
          <div>
            <p className="font-medium">Mismatches to watch (each kind of reference's 2¢ flags)</p>
            {view.others.families.length ? <ul>{view.others.families.map((r) => <FamilyLine key={r.family} r={r} />)}</ul> : <p className="text-muted">No reference record has been kept yet.</p>}
          </div>
          <div>
            <p className="font-medium">Most likely to move big (every scored row, not only the top ten)</p>
            {e4 && e4.groups.some((g) => g.graded) ? (
              <ul>{e4.groups.map((g) => <li key={g.group} className="border-t border-border py-1.5 first:border-t-0">{g.group}: {g.sessions} sessions graded, {g.graded} rows, {pct(g.rate, 1)} moved big against a stated {pct(g.meanP, 1)}; the top ten a session: {pct(g.topRate, 0)} of {g.topN}.</li>)}</ul>
            ) : (
              <p className="text-muted">Nothing graded yet: the first lists are graded 10 trading days after they are written.</p>
            )}
            <p className="text-xs text-muted">Full record on <SiteLink to={{ tab: "exploder" }}>Explosive stocks &amp; assets</SiteLink>.</p>
          </div>
          <p>Swing setups: each family's graded history is on <SiteLink to={{ tab: "swing" }}>Swing setups</SiteLink> under "Track record". Upward catalysts: no list yet (it comes with the catalysts round). Every call the site has ever written is on <SiteLink to={{ tab: "record" }}>Track record</SiteLink>.</p>
        </div>
      </Fold>
    </Section>
  );
}

// ------------------------------------------------------------------ the page

function useTopPicks(): { load: TopPicksLoad | null; retry: () => void } {
  const read = useServerFn(loadTopPicks);
  const [load, setLoad] = useState<TopPicksLoad | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    readWithin(read(), "The picks")
      .then((r) => live && setLoad(r))
      .catch((e: unknown) => live && setLoad({ view: null, unavailable: failedWords(e, "The picks could not be read just now.") }));
    return () => {
      live = false;
    };
  }, [read, n]);
  return { load, retry: () => { setLoad(null); setN((x) => x + 1); } };
}

export function TopPicksTab() {
  const { load, retry } = useTopPicks();
  // card46: the bet cards do not wait for the ranked lists, and stay when those cannot be read.
  if (!load?.view) return (
    <div className="space-y-4">
      <View k="bets"><BetCards early /></View>
      {load ? <Status kind="error" onRetry={retry}>{load.unavailable ?? "The picks could not be read just now."}</Status> : <Status kind="loading">Reading the ranked bets, the best prices and the lists…</Status>}
    </div>
  );
  return <TopPicksPage view={load.view} />;
}

/** The whole page from one stored picture (no reads of its own). */
export function TopPicksPage({ view: v }: { view: TopPicksView }) {
  const passed = v.records.filter((r) => r.state === "passed").length;
  // tabs2 A: on a phone this paragraph took the whole first screen under the page's own "How to read this page"
  // strip; there it waits behind one line (same words), so Best bets is on the first screen.
  const [leadOpen, setLeadOpen] = useState(false);
  return (
    <div className="space-y-4">
      <div className="card px-4 py-3 text-sm" data-tabs2-lead>
        <button type="button" className="min-h-11 w-full text-left text-sm font-medium sm:hidden" aria-expanded={leadOpen} onClick={() => setLeadOpen((x) => !x)}>
          <span aria-hidden="true">{leadOpen ? "▾" : "▸"}</span> How to read these lists
        </button>
        <div className={leadOpen ? "" : "max-sm:hidden"}>
        <p>
          <strong>How to read this page.</strong> Every market is ranked by the best model the site has, and every list says how far to trust it. {passed === 0 ? "None of the four lists has passed its test yet" : `${passed} of the four lists ${passed === 1 ? "has" : "have"} passed`}, so {passed === 0 ? "every row reads \"Our lean …\" with why it is not firm" : "only those rows use firm wording"}. The site's own tests say size and risk can be forecast and direction mostly cannot, so the strongest things here are the reasons on each bet (a lock-in or a price saving is arithmetic, not a forecast), the big-move list (size, either way) and the warnings on each row.
        </p>
        <p className="mt-1 text-xs text-muted">General lists for every reader, not advice for you. The lists name no stake, no number of shares and no order. Worked out {ago(v.builtAt)} from stored figures.</p>
        </div>
      </div>
      <View k="bets" className="space-y-4">
      <BetCards />
      <BestBets part={v.best} />
      <Bets part={v.bets} record={recordOf(v, "bets")} />
      </View>
      <View k="stocks" className="space-y-4">
      <Movers part={v.movers} section="movers" record={recordOf(v, "movers")} />
      <Stocks part={v.stocks} record={recordOf(v, "stocks")} />
      </View>
      <View k="coins"><Movers part={v.coins} section="coins" record={recordOf(v, "coins")} /></View>
      <View k="record" className="space-y-4">
      <Section id="coming" title="Coming next" what="Lists that other builds are finishing. Each will arrive with its own record and badge; nothing is shown for them until then.">
        <ul className="grid gap-2 sm:grid-cols-2">
          {COMING.map((c) => (
            <li key={c.id} className="rounded-lg border border-dashed border-border px-3 py-2 text-sm">
              <span className="font-medium">{c.title}</span> <Pill>{c.liveOn ? "On its own page" : "Coming"}</Pill>
              <p className="mt-0.5 text-xs text-muted">{c.line}{c.liveOn ? <> <SiteLink to={{ tab: c.liveOn }}>Open it</SiteLink></> : null}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Records view={v} />
      </View>
    </div>
  );
}

/** The Today card: the top of each list in a few lines, and the way in. */
export function TopPicksToday({ onGo }: { onGo: () => void }) {
  const { load } = useTopPicks();
  return <TopPicksTodayCard load={load} onGo={onGo} />;
}

export function TopPicksTodayCard({ load, onGo }: { load: TopPicksLoad | null; onGo: () => void }) {
  const v = load?.view ?? null;
  const movers = v ? v.movers.rows.slice(0, 3) : [];
  return (
    <div className="text-sm">
      {!load ? (
        <p className="text-muted">Reading the lists…</p>
      ) : !v ? (
        <p className="text-muted">{load.unavailable ?? "The lists could not be read just now."}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="t-label text-muted">{BEST_BETS_NAME}</p>
            <BestBetsToday part={v.best} />
          </div>
          <div>
            <p className="t-label text-muted">Big movers, either way</p>
            {movers.length ? <ul>{movers.map((r) => <li key={r.id} className="truncate py-0.5"><TickerLink symbol={r.id} name={r.name} /> {r.name} {r.p != null ? <span className="num text-muted">{pct(r.p)}</span> : null}</li>)}</ul> : <p className="text-muted">No stock is scored right now (the list waits on a listing source).</p>}
          </div>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">
        Every row is labelled untested or passed, with its record.{" "}
        <button type="button" className="text-primary hover:underline" onClick={onGo}>Open What to buy and bet on</button>
      </p>
    </div>
  );
}
