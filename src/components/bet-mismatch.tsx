// "Mismatches to watch": where a source outside the two exchanges prices a bet differently from the exchange by more
// than the fee, the source's own range and two cents (betsmodel, owner 2026-12-08). Folded research section on the
// Kalshi, Polymarket and Both-exchanges tabs. Every family here is UNTESTED until its registered test passes
// (2026-12-08-bm-flags-*-forward, judged 2027-06-30); only then may a row read "Site's pick". Display only: no stake,
// no order, no "buy" wording. Rules in src/lib/bet-models/*.
import { CheapYesLine } from "@/components/cheap-yes-line";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadModelBoard, type Failed } from "@/lib/bet-models/reference.functions";
import type { LiveRef, ModelBoard, PastLine } from "@/lib/bet-models/reference.server";
import { SPECS, type FamilyRecord } from "@/lib/bet-models/types";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";
import { chancePct } from "@/components/ui/bet-format";
import { fmtSigned, fmtSignedPct } from "@/components/ui/format";
import { dayTimeET, whenText } from "@/lib/plain/say-b";
import { trustBadgeOfState } from "@/lib/plain/trust";
import { notCompared } from "@/lib/quote-age";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const isFailed = (x: unknown): x is Failed => x != null && typeof x === "object" && typeof (x as Failed).failed === "string";
// e2e1: the lists' own chance wording (bet-format.ts chancePct, fine): 0.9996 read "100.0%" here and "over 99.9%" on the list.
const pct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : chancePct(x, true));
const cents = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(1)}¢`);
const signed = (x: number) => fmtSigned(x * 100, 1, "¢");
const ago = (iso: string | null, now = Date.now()) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "time not known";
  const m = Math.max(0, Math.round((now - t) / 60000));
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

/** kpm1: when each side of a pair was read (rows kept before 2026-12 carry only the older of the two). */
const crossLegs = (c: ModelBoard["cross"][number]) => [{ venue: "kalshi", at: c.kalshiSeenAt ?? c.seenAt }, { venue: "polymarket", at: c.polymarketSeenAt ?? c.seenAt }];

function Row({ r, passed }: { r: LiveRef; passed: boolean }) {
  const f = r.flag;
  const side = f ? f.side : r.gap.lean;
  const chance = side === "no" ? 1 - r.p : r.p;
  const lo = side === "no" ? 1 - r.high : r.low;
  const hi = side === "no" ? 1 - r.low : r.high;
  const title = r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : r.event;
  return (
    <li className="border-t border-border py-2 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <Pill tone={passed && f ? "accent" : "muted"}>{passed && f ? "Site's pick" : f ? "Mismatch to watch (untested)" : "Gap, not flagged"}</Pill>
        {r.url ? (
          <a className="font-medium underline-offset-2 hover:underline" href={r.url} target="_blank" rel="noreferrer">{title}</a>
        ) : (
          <span className="font-medium">{title}</span>
        )}
        <span className="text-muted">{VENUE[r.venue] ?? r.venue} · {whenText({ venue: r.venue, key: r.eventId, closesAt: r.closesAt, now: Date.now(), title: r.event })}</span>
      </div>
      <p className="mt-1">
        {side ? <>{passed && f ? "Our pick" : "Our lean"}: <strong>{side === "yes" ? "Yes" : "No"}</strong>{passed && f ? "" : " (untested)"}. </> : null}
        Reference {pct(chance)} (range {pct(lo)} to {pct(hi)}) against {f ? <>a cost of {cents(f.cost)} with the fee</> : <>a quote of {cents(r.bid)} bid, {cents(r.ask)} ask</>}.
        {f ? <> Left after fees: {signed(f.edge)} a share if the reference is right, {signed(f.edgeNear)} at the range's near end; {fmtSignedPct(f.ev, 0)} expected per $1.</> : null}
        {f && (f.side === "yes" ? r.askSize : r.bidSize) != null ? <> About {Math.round((f.side === "yes" ? r.askSize : r.bidSize) as number).toLocaleString("en-US")} shares rested at that price when the quote was stored.</> : null}
        {!f && r.staleQuote ? " The stored quote is over 30 minutes old, so nothing is flagged." : null}
      </p>
      <CheapYesLine venue={r.venue} side={side} price={f ? f.price : r.ask} />
      <p className="text-muted">
        {SPECS[r.family].label} · source figure {ago(r.asOf)} · quote {ago(r.quoteAt)} · test {SPECS[r.family].testId}
      </p>
      {r.insight && (r.insight.lines.length > 0 || r.insight.inputs.length > 0) ? (
        <div className="mt-1 text-muted">
          <p><span className="font-medium">What's driving it:</span> {r.insight.lines.join(" ")}</p>
          {r.insight.inputs.length ? <p>What matters most: {r.insight.inputs.map((i) => `${i.name} ${i.value}`).join(" · ")}</p> : null}
          {r.insight.news.length ? (
            <ul className="list-disc pl-5">
              {r.insight.news.map((n) => (
                <li key={n.url}><a className="underline-offset-2 hover:underline" href={n.url} target="_blank" rel="noreferrer">{n.title}</a></li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** algo26: a game close to its start or past it. The bookmakers' chance and the price are two different moments, so no gap is worked out. */
function PastRow({ r }: { r: PastLine }) {
  const start = r.startsAt ? dayTimeET(r.startsAt) : null;
  return (
    <li className="border-t border-border py-2 first:border-t-0" data-past-line="">
      <p>
        {r.url ? <a className="font-medium underline-offset-2 hover:underline" href={r.url} target="_blank" rel="noreferrer">{r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : r.event}</a> : <span className="font-medium">{r.outcome && r.outcome !== r.event ? `${r.event}: ${r.outcome}` : r.event}</span>}{" "}
        <span className="text-muted">({VENUE[r.venue] ?? r.venue})</span>
      </p>
      <p className="text-muted">
        {r.state === "started" ? `Was due to start ${start ?? "on a day that has passed"}` : `Due to start ${start ?? "within the hour"}`}. Bookmakers' line from before the start: {pct(r.chance)}, read {ago(r.lineAt)}. Price now: {cents(r.bid)} bid, {cents(r.ask)} ask, read {ago(r.quoteAt)}.
      </p>
    </li>
  );
}

function RecordLine({ r, refs }: { r: FamilyRecord; refs: number }) {
  const tone = r.state === "passed" ? "up" : r.state === "no edge" ? "down" : "muted";
  const word = trustBadgeOfState(r.state);
  return (
    <li className="border-t border-border py-1.5 first:border-t-0">
      <span className="font-medium">{SPECS[r.family].label}</span> <Pill tone={tone}>{word}</Pill> <span className="text-muted">{refs} priced now.</span> {r.line}
      {r.refsGraded > 0 && r.logLossRef != null && r.logLossMid != null ? (
        <span className="text-muted"> On {r.refsGraded} settled references the reference's log loss is {r.logLossRef.toFixed(3)} against the price's {r.logLossMid.toFixed(3)} (lower is better).</span>
      ) : null}
      <span className="block text-muted">{SPECS[r.family].method}</span>
    </li>
  );
}

export function BetMismatch({ venue }: { venue: "kalshi" | "polymarket" | "both" }) {
  const read = useServerFn(loadModelBoard);
  const [board, setBoard] = useState<ModelBoard | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || board) return;
    let live = true;
    read({ data: { venue } })
      .then((b) => {
        if (!live) return;
        if (isFailed(b)) setFailed(b.failed);
        else setBoard(b);
      })
      .catch(() => live && setFailed("The mismatch list could not be read just now."));
    return () => {
      live = false;
    };
  }, [open, board, venue, read]);
  const passed = new Set((board?.records ?? []).filter((r) => r.state === "passed").map((r) => r.family));
  return (
    <Panel label="Mismatches to watch">
      <PanelHeader eyebrow="Research · untested" title="Mismatches to watch: where an outside source disagrees with the price">
        <p className="text-muted">
          For coin prices, Fed decisions, inflation releases, daily temperature and game winners the site reads a source outside the two exchanges and works out its own chance. A row is flagged only when the gap clears the fee, the source's own range and two more cents. None of these has passed its test yet, so none is a pick.
        </p>
      </PanelHeader>
      <Fold summary="Show the mismatches and each source's record" hint="untested; judged 30 June 2027" open={open} onToggle={setOpen}>
        {failed ? (
          <Status kind="error">{failed}</Status>
        ) : !board ? (
          <Status kind="loading">Reading the kept list…</Status>
        ) : !board.at ? (
          <Status kind="empty">No reference has been worked out yet. The collector writes the first ones on its next run.</Status>
        ) : (
          <div className="space-y-4">
            <p className="text-muted">Worked out {ago(board.at)} from stored figures; a page view asks no exchange and no outside source anything. Quotes move: check the exchange's own page.</p>
            <section>
              <h3 className="font-semibold">Each source's record so far</h3>
              <ul>{board.records.map((r) => <RecordLine key={r.family} r={r} refs={board.counts.find((c) => c.family === r.family)?.refs ?? 0} />)}</ul>
            </section>
            <section>
              <h3 className="font-semibold">Flagged now ({board.flags.length})</h3>
              {board.flags.length ? <ul>{board.flags.map((r) => <Row key={`${r.venue}|${r.id}|${r.family}`} r={r} passed={passed.has(r.family)} />)}</ul> : <p className="text-muted">Nothing clears the rule right now.</p>}
            </section>
            {board.watch.length ? (
              <Fold inset summary={`Widest gaps that did not clear the rule (${board.watch.length})`} hint="inside the fee or the source's range">
                <ul>{board.watch.map((r) => <Row key={`${r.venue}|${r.id}|${r.family}`} r={r} passed={false} />)}</ul>
              </Fold>
            ) : null}
            {board.past?.length ? (
              <Fold inset summary={`Games whose bookmakers' line is from before the start (${board.past.length})`} hint="not compared with the price">
                <p className="text-muted">These games are due to start within the hour, or were due to have started. The line was read before the start and the price moves with the game, so the two are not compared.</p>
                <ul>{board.past.map((r) => <PastRow key={`${r.venue}|${r.id}`} r={r} />)}</ul>
              </Fold>
            ) : null}
            {board.cross.length ? (
              <Fold inset summary={`Matched questions priced differently on the two exchanges (${board.cross.length})`} hint="after both fees, at stored quotes">
                <ul>
                  {board.cross.map((c) => (
                    <li key={c.kalshiUrl + c.polymarketUrl + c.title} className="border-t border-border py-1.5 first:border-t-0">
                      {c.title}: {notCompared(crossLegs(c), Date.now()) ?? <>{signed(c.afterFees)} a pair after both fees, quotes read Kalshi {ago(c.kalshiSeenAt ?? null)}, Polymarket {ago(c.polymarketSeenAt ?? null)}.</>} <a className="underline-offset-2 hover:underline" href={c.kalshiUrl} target="_blank" rel="noreferrer">Kalshi</a> · <a className="underline-offset-2 hover:underline" href={c.polymarketUrl} target="_blank" rel="noreferrer">Polymarket</a>
                      {c.unsure === undefined ? <span className="text-muted"> The two rules can differ; read both before treating them as one bet.</span> : c.unsure ? <span className="text-warn" data-pair-unsure=""> {c.unsure}</span> : <span className="text-muted"> The rule check takes them as one bet; read both rules before relying on it.</span>}
                    </li>
                  ))}
                </ul>
              </Fold>
            ) : null}
            {board.crowds.length ? (
              <Fold inset summary={`Other crowds on politics, culture and tech questions (${board.crowds.length})`} hint="context only: no independent reference">
                <p className="text-muted">For these questions the site reads no independent source, only other crowds. A question is matched only when its wording agrees on the names, numbers and dates (and, on Manifold, at least 20 people have traded it); a loose match is left out, never forced. The other crowd's chance is context: it is never ranked or flagged.</p>
                <ul>
                  {board.crowds.map((c) => (
                    <li key={`${c.venue}|${c.id}|${c.source}`} className="border-t border-border py-1.5 first:border-t-0">
                      {c.outcome && c.outcome !== c.event ? `${c.event}: ${c.outcome}` : c.event} <span className="text-muted">({VENUE[c.venue] ?? c.venue})</span>: {c.source} {pct(c.chance)} against {cents(c.bid)} bid, {cents(c.ask)} ask, read {ago(c.at)}.
                    </li>
                  ))}
                </ul>
              </Fold>
            ) : null}
          </div>
        )}
      </Fold>
    </Panel>
  );
}
