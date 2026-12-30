import { CheapYesLine } from "@/components/cheap-yes-line";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isBoardFailed, loadWrongBoard } from "@/lib/mispriced.functions";
import { isFailed, loadOutsideRecord } from "@/lib/bets.functions";
import type { OutsideGap } from "@/lib/outside-record";
import type { DisagreePart, LockedPart, PastPart, WrongBoard } from "@/lib/mispriced.server";
import type { LockedRow } from "@/lib/mispriced";
import { perHundred } from "@/lib/upsets";
import { checkEveryWords } from "@/lib/e2e7/check-cadence";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Chance } from "@/components/ui/chance";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { Status } from "@/components/ui/status";
import { fmtSignedPct } from "@/components/ui/format";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket", both: "Kalshi and Polymarket" };
const cents = (x: number) => `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}¢`;
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
const money = (x: number) => `$${Math.abs(x) >= 100 ? Math.round(x).toLocaleString("en-US") : x.toFixed(2)}`;
const pct = (x: number) => fmtSignedPct(x, Math.abs(x) < 0.01 ? 2 : Math.abs(x) < 0.1 ? 1 : 0);
const when = (iso: string | null) => {
  if (!iso) return "unknown";
  const t = Date.parse(iso.includes("T") || iso.endsWith("Z") ? iso : `${iso.replace(" ", "T")}Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : iso;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const KIND: Record<LockedRow["kind"], { label: string; tone: PillTone; what: string }> = {
  deadline: { label: "Nested deadlines", tone: "accent", what: "The earlier deadline is priced above the later one, though it can only come true if the later one does." },
  threshold: { label: "Threshold out of order", tone: "accent", what: "The harder threshold is priced above the easier one, though the easier one comes true whenever the harder one does." },
  "field-yes": { label: "Every outcome under $1", tone: "accent", what: "One \"yes\" of every outcome costs less than the dollar the winner pays." },
  cross: { label: "Across the two exchanges", tone: "muted", what: "\"Yes\" on one exchange and \"no\" on the other cost less than the dollar one of them must pay." },
  ladder: { label: "Ladder out of order", tone: "muted", what: "On one question's ladder, an easier outcome is priced below a harder one." },
  "field-no": { label: "Bids over $1", tone: "muted", what: "The bids for every outcome add to more than a dollar, so betting against all of them collects more than can be lost." },
};

/**
 * Where the market is wrong, and where it has been: three parts, strongest evidence first. Provable contradictions
 * (money locked in whatever happens) are kept apart from disagreement (unproven), and both from the record of how
 * often the price has lost. Same for everyone; nothing here is advice, and the site places no trades.
 */
export function BetWrong({ only }: { only?: "kalshi" | "polymarket" }) {
  const fetchBoard = useServerFn(loadWrongBoard);
  const [board, setBoard] = useState<WrongBoard | { failed: string } | undefined>(undefined);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setBoard(undefined);
    fetchBoard({ data: { venue: only } })
      .then((b) => live && setBoard(b))
      .catch(() => live && setBoard({ failed: "The board could not be read just now." }));
    return () => {
      live = false;
    };
  }, [fetchBoard, only, tries]);
  const retry = () => setTries((t) => t + 1);
  if (board === undefined)
    return (
      <Panel label="Where the market is wrong">
        <PanelHeader eyebrow="Where the market is wrong" title="Checking the prices against each other…" />
        <Status kind="loading">Asking the exchanges for live prices on related questions, and reading the records. This can take twenty seconds.</Status>
      </Panel>
    );
  if (isBoardFailed(board))
    return (
      <Panel label="Where the market is wrong">
        <PanelHeader eyebrow="Where the market is wrong" title="The board did not load" />
        <Status kind="error">{board.failed}</Status>
        <RetryButton onClick={retry} />
      </Panel>
    );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {board.locked.ok ? <LockedPanel part={board.locked.data} only={only} /> : <FailedPanel eyebrow="Provably wrong right now" failed={board.locked.failed} onRetry={retry} />}
      {board.disagree.ok ? <DisagreePanel part={board.disagree.data} only={only} /> : <FailedPanel eyebrow="Another market disagrees" failed={board.disagree.failed} onRetry={retry} />}
      {/* Owner 2026-12-07: what past cases did (base rates, upsets, price bands) folds away; the live parts above stay. */}
      {board.past.ok ? (
        <Fold summary="Research behind this tab" hint="how often the market has been wrong before: base rates, upsets, price bands" className="rounded-xl border border-border bg-surface">
          <PastPanel part={board.past.data} only={only} />
        </Fold>
      ) : (
        <FailedPanel eyebrow="How often the market has been wrong" failed={board.past.failed} onRetry={retry} />
      )}
    </div>
  );
}

function RetryButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-11 w-full items-center border-t border-border px-4 py-2 text-left text-sm font-medium text-primary hover:bg-surface-2 sm:px-5">
      Try again
    </button>
  );
}

function FailedPanel({ eyebrow, failed, onRetry }: { eyebrow: string; failed: string; onRetry: () => void }) {
  return (
    <Panel label={eyebrow}>
      <PanelHeader eyebrow={eyebrow} title="This part did not load" />
      <Status kind="error">{failed} The other parts of this board are unaffected.</Status>
      <RetryButton onClick={onRetry} />
    </Panel>
  );
}

// ------------------------------------------------------------------ part 1

export function LockedPanel({ part, only }: { part: LockedPart; only?: string }) {
  const { count, profit, outlay, beatCash, cashKnown } = part.headline;
  const r = part.related;
  const lookedLine = `Just now this page looked at ${plural(r.looked.deadlineGroups, "group")} of questions that differ only in a deadline, ${plural(r.looked.thresholdGroups, "ladder")} the ladder check cannot read, and ${plural(r.looked.fields, "one-winner question")}${r.stored ? `; ${plural(r.stored, "contradiction")} in the stored prices, ${r.asked} asked of the exchange again` : ""}${r.liveAt ? ` at ${when(r.liveAt)}` : ""}.${r.note ? ` ${r.note}.` : ""}`;
  return (
    <Panel tone={count && beatCash ? "accent" : "plain"} label="Provably wrong right now">
      <PanelHeader tone={count && beatCash ? "accent" : "plain"} eyebrow="Provably wrong right now" title={count ? `${plural(count, "set")} ${count === 1 ? "locks" : "lock"} in money right now: ${money(profit)} on ${money(outlay)}${part.cash && cashKnown === count ? `; ${beatCash ? `${beatCash} ${beatCash === 1 ? "beats" : "beat"}` : "none beats"} cash over the wait` : ""}` : part.rows.length ? `${plural(part.rows.length, "set")} whose size is not known` : "No prices contradict each other right now"}>
        Prices that cannot all be right: buying the set pays more than it costs whatever happens, after the exchanges' fees. This is the only kind of "wrong" that can be proved on the day.
        {count > 0 && part.cash && cashKnown > 0 && cashKnown < count ? ` ${beatCash === 0 ? "None" : `${beatCash} of ${cashKnown}`} ${beatCash === 1 ? "locks" : "lock"} in more than the same money would earn in Treasury bills (${(part.cash.rate * 100).toFixed(2)}% a year) while it waits to pay.` : ""}
      </PanelHeader>
      {part.rows.length === 0 ? (
        <Status kind="empty">No prices contradict each other right now: that is the normal state.</Status>
      ) : (
        <Fold summary={`The ${plural(part.rows.length, "set")}`} hint="most dollars locked in first" open={part.rows.length <= 3 ? true : undefined}>
          <ul className="-mx-4 -my-3 divide-y divide-border">
            {part.rows.map((row) => (
              <LockedItem key={row.key} row={row} only={only} />
            ))}
          </ul>
        </Fold>
      )}
      {part.unsure?.length ? (
        <Fold summary={`${plural(part.unsure.length, "pair")} under $1 that ${part.unsure.length === 1 ? "is" : "are"} not proof`} hint="the site cannot confirm both sides are one bet, so both could lose" className="border-t border-border">
          <ul className="-mx-4 -my-3 divide-y divide-border" data-not-lockins="">
            {part.unsure.map((r) => (
              <li key={r.key} className="px-4 py-2.5 text-[13px] sm:px-5" suppressHydrationWarning>
                {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="row-title font-medium hover:underline">{r.title}</a> : <span className="block font-medium">{r.title}</span>}
                <span className="block text-muted">{KIND[r.kind].label}: the two sides cost {money(r.outlay)} with fees where one of them paying would bring {money(r.outlay + r.profit)}, checked {when(r.checkedAt)}. {r.condition}</span>
              </li>
            ))}
          </ul>
        </Fold>
      ) : null}
      <Fold summary="How this check works" hint="what was looked at and what was left out" className="border-t border-border">
      <p className="text-[13px] text-muted" suppressHydrationWarning>
        {lookedLine}
        {part.log ? ` The across-exchange, ladder and field checks run ${checkEveryWords(part.log.checks)}; the last ran ${when(part.log.lastAt)}.` : " The record of the regular check could not be read."}
        {r.setAside ? ` ${plural(r.setAside, "one-winner question")} priced under a dollar in all ${r.setAside === 1 ? "was" : "were"} left out: none lists a catch-all outcome ("Other"), so nothing makes one of the listed outcomes win.` : ""}
        {r.incomplete ? ` ${plural(r.incomplete, "one-winner question")} with a catch-all ${r.incomplete === 1 ? "was" : "were"} also left out: an outcome that can still win was missing from the set, the exchange can add outcomes later, or its whole list could not be read.` : ""}
      </p>
      </Fold>
      <Fold summary="What counts as provably wrong" hint="and what is left out" className="border-t border-border">
        <ul className="space-y-1.5 text-muted">
          {(Object.keys(KIND) as Array<LockedRow["kind"]>).map((k) => (
            <li key={k}>
              <span className="text-fg">{KIND[k].label}:</span> {KIND[k].what}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-muted">
          Each set is asked of the exchange before it is shown, and the dollars are what the shares standing at those prices lock in after each exchange's own fee (Kalshi's rounded up to the cent on each order). The money is tied up until the last bet in the set closes, so a few cents on a dollar for months can be worth less than cash. Prices move within seconds; a set shown here may be gone by the time anyone looks. Questions are matched by their exact words; the exchange's rules decide what counts, and two questions that read alike can still settle differently.
        </p>
        <p className="mt-2 text-muted">The full list of contradictions across the two exchanges, with both sets of rules side by side and a calculator for a chosen stake, is in "Prices that are provably wrong" further down this tab. Nothing here is advice, and this site places no trades.</p>
      </Fold>
    </Panel>
  );
}

function LockedItem({ row, only }: { row: LockedRow; only?: string }) {
  const kind = KIND[row.kind];
  return (
    <li className="px-4 py-3 sm:px-5">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <Pill tone={kind.tone} dot>
              {kind.label}
            </Pill>
            {!only || row.venue === "both" ? <span className="text-xs text-muted">{VENUE[row.venue] ?? row.venue}</span> : null}
          </span>
          {row.url ? (
            <a href={row.url} target="_blank" rel="noreferrer" className="row-title mt-1 text-sm font-medium leading-snug hover:underline">
              {row.title}
            </a>
          ) : (
            <span className="mt-1 block text-sm font-medium leading-snug">{row.title}</span>
          )}
        </span>
        {row.noSize ? <span className="shrink-0 text-right text-[13px] text-muted">size not known</span> : <Chance value={money(row.profit)} note={`on ${money(row.outlay)} · ${pct(row.percent)}`} tone="up" size="md" />}
      </span>
      {row.legs.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-[13px]">
          {row.legs.slice(0, 8).map((leg, i) => (
            <li key={`${leg.side}-${leg.label}-${i}`}>
              Buy <span className="font-medium">{leg.side === "yes" ? "yes" : "no"}</span> on "{leg.label}" at <span className="font-mono">{cents(leg.price)}</span>
              {leg.event !== row.title ? <span className="text-muted"> ({leg.event})</span> : null}
            </li>
          ))}
          {row.legs.length > 8 && <li className="text-muted">and {row.legs.length - 8} more outcomes, each "yes" at its asking price</li>}
        </ul>
      )}
      <span className="mt-1.5 block text-[13px] text-muted" suppressHydrationWarning>
        {row.noSize ? "The bids add to more than $1 after fees, but how many shares stand behind them was not read, so no money figure is given. " : ""}
        {row.costPerSet != null && row.paysPerSet != null ? `A set costs ${money(row.costPerSet)} with fees and pays at least ${money(row.paysPerSet)}. ` : ""}
        {row.sets != null ? `${plural(row.sets, "set")} ${row.sets === 1 ? "stands" : "stand"} at these prices. ` : row.how === "live" ? "The exchange does not publish how many shares stand at every price, so the figures are for one set. " : ""}
        {row.how === "live" ? `Checked live ${when(row.checkedAt)}.` : `Seen by the regular check ${when(row.checkedAt)}; the full list below asks again.`}{" "}
        {row.days != null ? `Pays when the last bet closes, in ${plural(row.days, "day")}: the money is tied up until then.` : "When it pays is not known: the money is tied up until the last bet closes."}
        {row.cash != null && !row.noSize ? ` Left in Treasury bills that long, the same ${money(row.outlay)} would earn about ${money(row.cash)}${row.profit > row.cash ? ", less than this locks in." : ", more than this locks in."}` : ""}
      </span>
      {row.condition && <span className="mt-1 block text-[13px] text-muted">{row.condition}</span>}
    </li>
  );
}

// ------------------------------------------------------------------ part 2

const VERDICT: Record<string, string> = { "filling in": "filling in", usable: "usable", "nothing found": "nothing found" };

/** One reading in the forward record, named the way both the board's rows and the record's open gaps name it. */
const gapKey = (g: { venue: string; event: string; outcome: string; source: string; side: string }) => `${g.venue}|${g.event}|${g.outcome}|${g.source}|${g.side}`;

function DisagreePanel({ part, only }: { part: DisagreePart; only?: string }) {
  const n = part.total;
  // What was written down with each reading (the quote's two sides, the source's own time, how its chance was worked
  // out) lives in the forward record's stored rows. They are read from this site's store, once, when the list is opened.
  const fetchRecord = useServerFn(loadOutsideRecord);
  const [stored, setStored] = useState<Map<string, OutsideGap> | "loading" | "failed" | null>(null);
  const readStored = (open: boolean) => {
    if (!open || stored) return;
    setStored("loading");
    fetchRecord()
      .then((r) => setStored(r && !isFailed(r) && Array.isArray(r.gaps) ? new Map(r.gaps.map((g) => [gapKey(g), g])) : "failed"))
      .catch(() => setStored("failed"));
  };
  return (
    <Panel label="Another market disagrees">
      <PanelHeader eyebrow="Another market disagrees · unproven" title={n ? `${plural(n, "bet")} where another market disagrees` : "No outside market disagrees by 5 points or more right now"}>
        {part.usable.length ? `So far ${part.usable.join(", ")} ${part.usable.length === 1 ? "has" : "have"} beaten the price in the forward record; no other source has.` : "No source has yet shown it beats the price here."} A difference of opinion is not a mistake in the price: it is proved wrong only when the bet settles, and only on average over many bets.
      </PanelHeader>
      {n === 0 ? (
        <Status kind="empty">{part.marks ? "No comparable outside market is 5 points or more away from an asking price, after the fee, at its latest reading." : "The forward record has no readings yet; it starts with the collector's next run."}</Status>
      ) : (
        <Fold summary={n > part.rows.length ? `The ${part.rows.length} with the most to gain if the other market is right, of ${n}` : `The ${plural(n, "bet")}`} hint="each with that source's record" onToggle={readStored}>
          <ul className="-mx-4 -my-3 divide-y divide-border">
            {part.rows.map((g, i) => (
              <li key={`${g.venue}-${g.event}-${g.outcome}-${g.source}-${i}`} className="px-4 py-3 sm:px-5">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <a href={g.url} target="_blank" rel="noreferrer" className="row-title text-sm text-muted hover:underline">
                      {g.event}
                    </a>
                    <span className="mt-0.5 block font-semibold leading-snug">
                      {g.side === "yes" ? "Yes" : "No"} on "{g.outcome}"
                    </span>
                  </span>
                  <Chance value={`${pts(g.sourceChance)} vs ${pts(g.price)}`} note="source vs asking price" size="md" />
                </span>
                <span className="mt-1 block text-[13px]" suppressHydrationWarning>
                  {g.source} gave "{g.side}" {pts(g.sourceChance)} in 100; {only ? "the exchange" : VENUE[g.venue]} asked <span className="font-mono">{cents(g.price)}</span> plus a fee of <span className="font-mono">{cents(g.fee)}</span>. Both read together {when(g.readAt)}; either may have moved since. {g.closesAt ? `The bet closes ${when(g.closesAt)}.` : "The exchange gave no closing time for the bet."}
                </span>
                <CheapYesLine venue={g.venue} side={g.side} price={g.price} className="mt-1" />
                <StoredReading stored={stored} row={stored instanceof Map ? stored.get(gapKey(g)) : undefined} />
                <span className="mt-1 block text-[13px] text-muted">
                  If {g.source} is right, a dollar returns {pct(g.ifSourceRight)} on average. {g.ifExchangeRight != null ? `If the exchange's price is right, it returns ${pct(g.ifExchangeRight)} on average.` : "The exchange's middle price was not quoted, so what it loses if the exchange is right is not known."} If the side wins, a dollar returns {pct(g.ifWins)}; if it loses, the dollar is gone.
                </span>
                <span className="mt-1 block text-[13px] text-muted">
                  {g.record ? `${g.source}'s forward record: ${g.record.settled} of ${g.record.needed} questions settled${g.record.settled && g.record.verdict !== "filling in" ? `, ${pct(g.record.mean)} a dollar on average` : ""}; verdict: ${VERDICT[g.record.verdict] ?? g.record.verdict}.` : `${g.source} has no forward record yet.`}
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <Fold summary="Which sources count" hint="and why this proves nothing yet" className="border-t border-border">
        <p className="text-muted">
          Only the sources the forward record admits, and only where the source's chance is for the same outcome and date as the exchange's question: bookmakers' lines, options and futures prices, PredictIt's quotes, Smarkets, and the Cleveland Fed's and the BLS's inflation figures on single-month questions. The Cleveland Fed's figure is a model and the BLS's is a published number, not markets; other models, weather forecasts and play-money sites are shown beside each question but never here. The gap must be 5 points or more after the exchange's fee at the source's latest reading.
        </p>
        <p className="mt-2 text-muted">
          A source's verdict stays "filling in" until 100 of its questions have settled. Each figure was written down when it was read and is never changed; nothing is read anew on this page. {part.since ? `The record began ${part.since} and holds ${part.marks.toLocaleString("en-US")} readings.` : ""} The other exchange is not used here: a strictly matched question priced differently on the two is either a contradiction (in the part above) or set aside because its rules differ.
        </p>
      </Fold>
    </Panel>
  );
}

/** What the forward record wrote down with a reading, beyond the two figures compared: display only. */
function StoredReading({ stored, row }: { stored: Map<string, OutsideGap> | "loading" | "failed" | null; row: OutsideGap | undefined }) {
  if (stored == null || stored === "loading") return <span className="mt-1 block text-[13px] text-muted">Reading what was written down with this figure…</span>;
  if (stored === "failed") return <span className="mt-1 block text-[13px] text-muted">What was written down with this figure (the quote's two sides, the source's own time and how its chance was worked out) could not be read just now.</span>;
  if (!row) return <span className="mt-1 block text-[13px] text-muted">The stored reading behind this row was not among those read back just now, so its quote's two sides, the source's own time and how its chance was worked out are not shown.</span>;
  return (
    <span className="mt-1 block text-[13px] text-muted" suppressHydrationWarning>
      Written down with it: the most anyone offered for "yes" was <span className="font-mono">{row.bid == null ? "–" : cents(Number(row.bid))}</span> and the least anyone asked was <span className="font-mono">{row.ask == null ? "–" : cents(Number(row.ask))}</span>. The source's own time for its figure: {row.sourceAsOf ? when(row.sourceAsOf) : "–"}. How its chance was worked out: {row.method ? row.method : "nothing written down (the source publishes the chance itself, or the reading is from before this was kept)."}
    </span>
  );
}

// ------------------------------------------------------------------ part 3

function PastPanel({ part, only }: { part: PastPart; only?: string }) {
  const lead = part.rates.find((r) => r.sure);
  const rec = part.record;
  const floor = Math.round(part.floor * 100);
  return (
    <Panel label="How often the market has been wrong">
      <PanelHeader eyebrow="How often the market has been wrong" title={lead?.sure ? `${VENUE[lead.venue]} picks at ${floor} or more have lost ${perHundred(lead.sure.lost)} in 100` : `How often picks at ${floor} or more have lost`}>
        Being wrong about one time in ten at 90 is what an accurate price looks like; no kind of bet has been shown to be reliably mispriced.
      </PanelHeader>
      <div className="space-y-2 px-4 py-3 text-sm sm:px-5">
        {part.rates.map((r) => (
          <p key={r.venue}>
            <span className="font-medium">{VENUE[r.venue]}:</span>{" "}
            {r.sure ? (
              <>
                {plural(r.sure.n, "pick")} priced {floor} or more a day before the close (on average {pts(r.sure.said)}) lost {perHundred(r.sure.lost)} times in 100{r.long ? `; ${plural(r.long.n, "bet")} priced under 10 (on average ${pts(r.long.said)}) won ${perHundred(r.long.won)} times in 100` : ""}.{" "}
                <span className="text-muted">
                  {r.study}, {r.from} to {r.to}{r.scope ? `; ${r.scope}` : ""}.
                </span>
              </>
            ) : (
              <span className="text-muted">no rate: {r.note}.</span>
            )}
          </p>
        ))}
        <p>
          {rec.total ? (
            <>
              <span className="font-medium">This site's own record:</span> {rec.lost} of {plural(rec.total, `pick`)} marked {floor} or more {rec.lost === 1 ? "has" : "have"} lost since the record began ({rec.since} to {rec.until}){rec.total ? `, ${perHundred(rec.lost / rec.total)} in 100` : ""}
              {!only && Object.keys(rec.byVenue).length > 1 ? ` (${Object.entries(rec.byVenue).map(([v, t]) => `${VENUE[v] ?? v} ${t.lost} of ${t.total}`).join(", ")})` : ""}.
            </>
          ) : (
            <span className="text-muted">This site's own record has no settled pick marked at {floor} or more yet.</span>
          )}
          {part.asOf ? <> <ReadAt at={part.asOf} every="30 min" /></> : null}
        </p>
      </div>
      {rec.upsets.length > 0 && (
        <Fold summary={`The ${rec.upsets.length === 1 ? "upset" : `${rec.upsets.length} biggest upsets`} the record has seen settle`} hint="newest first" className="border-t border-border">
          <p className="mb-2 text-muted">Read against the {rec.total.toLocaleString("en-US")} picks at {floor} or more: an upset is expected about once for every ten at 90, and less often the surer the price.</p>
          <ul className="-mx-4 -mb-3 divide-y divide-border">
            {rec.upsets.map((u) => (
              <li key={`${u.venue}-${u.id}`} className="px-4 py-2.5 sm:px-5">
                <span className="block text-sm">{u.title ? `${u.title}${u.outcome && u.outcome !== u.title ? `: ${u.outcome}` : ""}` : `${VENUE[u.venue]} bet ${u.id}`}</span>
                <span className="block text-[13px] text-muted">
                  The price favoured "{u.side}" at {pts(u.chance)} in 100 on {u.day}; "{u.side === "yes" ? "no" : "yes"}" came true. {VENUE[u.venue]}, closed {u.closes}.
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <Fold summary="By price band" hint="every band, with counts and dates" className="border-t border-border">
        {part.rates.map((r) => (
          <div key={r.venue} className="mb-3 last:mb-0">
            <p className="font-medium">
              {VENUE[r.venue]} <span className="font-normal text-muted">· {r.study}, {r.from ?? "?"} to {r.to ?? "?"}, {plural(r.bets, "bet")}{r.scope ? `; ${r.scope}` : ""}</span>
            </p>
            {r.bands.some((b) => b.n > 0) ? (
              <div className="mt-1 overflow-x-auto">
                <table className="w-full min-w-[18rem] text-left text-[13px] tabular-nums">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-normal">Priced</th>
                      <th className="py-1 pr-2 text-right font-normal">Bets</th>
                      <th className="py-1 pr-2 text-right font-normal">Average price</th>
                      <th className="py-1 text-right font-normal">Came true</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.bands
                      .filter((b) => b.n > 0)
                      .map((b) => (
                        <tr key={b.from} className="border-t border-border">
                          <td className="py-1 pr-2">
                            {Math.round(b.from * 100)} to {Math.round(b.to * 100)}
                          </td>
                          <td className="py-1 pr-2 text-right">{b.n.toLocaleString("en-US")}</td>
                          <td className="py-1 pr-2 text-right">{pts(b.said)}</td>
                          <td className="py-1 text-right">{perHundred(b.came)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-muted">No bands: {r.note}.</p>
            )}
          </div>
        ))}
        <p className="mt-2 text-muted">
          Each bet is counted once, at its price a day before it closed. A band whose bets came true about as often as they were priced is an accurate price, however often its favourites lost. The site's own record uses each graded bet's last daily price written one to two days before it closed, so a bet that stopped being among the most traded is left out.{part.rates.some((r) => r.venue === "polymarket") ? ` The archive study could not be used for Polymarket: ${part.atlasNote}` : ""}
        </p>
      </Fold>
    </Panel>
  );
}
