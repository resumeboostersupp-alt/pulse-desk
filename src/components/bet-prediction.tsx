import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isFailed, loadBetOutside, loadBetRecord } from "@/lib/bets.functions";
import { predict, TIER_BADGE, TIER_MEANING, type Evidence, type OutsideEvidence, type Prediction as Predicted, type PredictInput, type RecordInput, type Tier } from "@/lib/predict";
import { atlasCell } from "@/lib/atlas-lookup";
import type { BetDetail, DetailOutcome } from "@/lib/bet-detail.server";
import { otherAge } from "@/components/bet-detail-words";
import { notCompared, tooOldToCompare, type QuoteLeg } from "@/lib/quote-age";
import type { BetRecord } from "@/lib/bets.server";
import type { OutsideRead } from "@/lib/outside/types";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { storedWhen, wrongTimes } from "@/components/ui/bet-format";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);
/** When an outside source's figure is from, on the visitor's clock; the source's own text when it is not a time; nothing when it gave none. */
const figureFrom = (iso: string | null | undefined): string => {
  if (typeof iso !== "string" || !iso.trim()) return "";
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : iso.trim().slice(0, 40);
};

// The record is the same for every question on an exchange, so it is asked for once per visit.
const records = new Map<string, Promise<BetRecord | null>>();

/** When an outcome's own quote was read: its stored time, else the live answer's (kpm2: never another outcome's). */
const ownRead = (o: DetailOutcome, detail: BetDetail): string | null => o.storedAt || detail.storedAt || (!detail.live ? detail.at : "") || null;
/** kpm1's rule: the other exchange's price is set beside this one only while both were read within the verdicts' limit. */
const legsOf = (o: DetailOutcome, detail: BetDetail): QuoteLeg[] => [{ venue: detail.venue, at: detail.live && o.fresh === true ? detail.at : ownRead(o, detail) }, { venue: o.elsewhere?.venue ?? "", at: o.elsewhere?.seenAt }];
export const otherComparable = (o: DetailOutcome, detail: BetDetail, now: number): boolean => !!o.elsewhere && !tooOldToCompare(legsOf(o, detail), now);
const pickOf = (p: Predicted, detail: BetDetail): DetailOutcome | undefined => (Array.isArray(detail.outcomes) ? detail.outcomes : []).find((o) => o.id === p.pick.outcomeId);

/** The question as plain data for the prediction engine. A quote is current when given just now, or stored within the engine's limit. */
function predictionInput(detail: BetDetail, outside: OutsideRead[], record: RecordInput | undefined, now: number): PredictInput {
  const list = Array.isArray(detail.outcomes) ? detail.outcomes : [];
  // Kalshi's record for bets like each outcome, from the archive atlas (null where there is no certain match).
  const atlas = Object.fromEntries(list.map((o) => [o.id, atlasCell({ venue: detail.venue, id: o.id, title: detail.title, category: detail.category, closesAt: detail.closesAt, yesPrice: o.price, now })]));
  return {
    venue: detail.venue,
    title: detail.title,
    category: detail.category,
    rules: detail.rules,
    closesAt: detail.closesAt,
    exclusive: detail.exclusive,
    total: detail.total,
    closed: detail.closed,
    outcomes: (Array.isArray(detail.outcomes) ? detail.outcomes : []).map((o) => {
      const fresh = detail.live && o.fresh === true;
      return { id: o.id, label: o.outcome, other: o.other || null, price: o.price, bid: o.bid, ask: o.ask, fresh, readAt: fresh ? null : ownRead(o, detail), closed: o.closed === true, elsewhere: otherComparable(o, detail, now) ? o.elsewhere : null };
    }),
    outside,
    audit: record === undefined ? undefined : { record },
    atlas,
    now,
  };
}

/** One piece of evidence as a sentence, with its heading. Every sentence that states a test result is kept here. */
function Line({ e, p, detail }: { e: Evidence; p: Predicted; detail: BetDetail }): ReactNode {
  const venue = VENUE[detail.venue] ?? "The exchange";
  switch (e.kind) {
    case "quote": {
      const w = e.spread;
      return (
        <li>
          <span className="text-fg">{e.live ? "The live price." : e.closed || detail.closed ? "The last price." : "The stored price."}</span> {venue} {e.live ? "has" : "had"} it at {pts(p.price)}
          {e.live ? "" : ` when it was last read (${e.readAt ? storedWhen(e.readAt) : "at a time not stored"}), so it may have moved since`}
          {w == null ? ", with no two-sided quote, so that figure is the last trade and may be stale." : e.firmness === "firm" ? `, and buyers and sellers are within ${pts(w)} of each other: a firm figure.` : e.firmness === "fairly firm" ? `, with buyers and sellers ${pts(w)} apart: fairly firm.` : `, but buyers and sellers are ${pts(w)} apart, so the true figure could sit anywhere in that range.`}
        </li>
      );
    }
    case "other exchange":
      return (
        <li>
          <span className="text-fg">The other exchange.</span> {VENUE[e.venue] ?? e.venue}'s stored quote for the same bet, read {otherAge(pickOf(p, detail)?.elsewhere?.seenAt)}, is {pts(e.chance)}.{" "}
          {e.agrees ? "The two agree, which is as much confirmation as a price gets." : `They differ by ${pts(Math.abs(e.gap))}; the middle of the two is ${pts((e.chance + p.price) / 2)}. Check that both settle on the same rules before reading anything into it.`}
        </li>
      );
    case "field":
      return (
        <li>
          <span className="text-fg">The rest of the question.</span> {e.whole ? `Its ${e.outcomes} outcomes are priced at ${pts(e.sum)} in all, where exactly 100 would be consistent.` : `Only the likeliest ${e.outcomes} of its ${e.total} outcomes are read here, and they are priced at ${pts(e.sum)} in all.`}{" "}
          {e.applied != null ? `Scaled to add to 100 the leader comes to ${pts(e.applied)}, which is the figure given above: on ${e.events} settled questions that scaling beat the raw price.` : e.tested ? `Scaling them to add to 100 was tested on ${e.events} settled questions and did not beat the raw price, so it is not applied.` : "Scaling them to add to 100 has not been shown to beat the raw price, so it is not applied."}
        </li>
      );
    case "audit":
      return (
        <li>
          <span className="text-fg">How accurate this price has been.</span> Of {e.band.n.toLocaleString("en-US")} settled {venue} bets whose "yes" was priced {Math.round(e.band.from * 100)} to {Math.round(e.band.to * 100)} a day ahead ({e.from} to {e.to}), {(e.band.came * 100).toFixed(1)}% came true against {(e.band.said * 100).toFixed(1)}% priced.{" "}
          {e.corrected != null ? `A correction learned on earlier bets beat the price on later ones, so the figure above is the corrected chance, ${pts(e.corrected)}, and not the exchange's ${pts(p.price)}.` : e.wide ? "That gap is wider than chance for this row, but no correction built on it beat the price on later bets, so the price is not adjusted." : "That is within what chance allows, so the price is not adjusted."}
        </li>
      );
    case "record":
      return (
        <li>
          <span className="text-fg">The track record.</span>{" "}
          {e.state === "loading"
            ? "Loading…"
            : e.state === "unread"
              ? "The record could not be read just now; it will be asked for again when another question is opened."
              : e.state === "enough"
                ? `Of ${e.band.n.toLocaleString("en-US")} ${venue} predictions this site wrote down at ${Math.round(e.band.from * 100)} to ${Math.round(e.band.to * 100)} in 100 and has since seen settle, ${(e.band.right * 100).toFixed(0)}% came true, against ${(e.band.said * 100).toFixed(0)}% predicted.`
                : `Too few ${venue} predictions at this level have settled since the record began${e.since ? ` on ${e.since}` : ""} to say how often they come true${e.band ? ` (${e.band.n} so far)` : ""}.`}
        </li>
      );
    case "atlas":
      return (
        <li>
          <span className="text-fg">Kalshi's record for bets like this.</span> {e.sentence}.
        </li>
      );
    case "outside":
      return <OutsideLine e={e} />;
  }
}

/** One outside source, saying whether it is a comparable market price or a model, and how far it sits from the exchange. */
function OutsideLine({ e }: { e: OutsideEvidence }) {
  const name = e.url ? (
    <a href={e.url} target="_blank" rel="noreferrer" className="text-fg hover:underline">
      {e.source}
    </a>
  ) : (
    <span className="text-fg">{e.source}</span>
  );
  if (e.chance == null || e.gap == null || e.versus == null)
    return (
      <li>
        {name}
        {e.label || e.value ? `. ${e.label ? `${e.label}: ` : ""}${e.value}` : ""}
        {e.chance != null && e.outcome ? ` (${pts(e.chance)} in 100 for "${e.outcome}", which does not match exactly one outcome here, so it is not compared)` : ""}. Background only.
        {figureFrom(e.asOf) ? <span suppressHydrationWarning> Figure from {figureFrom(e.asOf)}.</span> : null}
      </li>
    );
  const kind = e.comparable ? "a market price for the same outcome, comparable to the exchange's" : "a model, a base rate or a figure that is not a price comparable to the exchange's: shown, never counted toward the badge";
  const gapWords = e.agrees ? "about the same" : `${pts(Math.abs(e.gap))} ${e.gap > 0 ? "higher" : "lower"}`;
  return (
    <li>
      {name} ({kind}) puts {e.about === "pick" ? "the pick" : `"${e.outcome}"`} at <span className="font-mono">{pts(e.chance)} in 100</span> against the exchange's {pts(e.versus)}: {gapWords}.
      {e.method ? <span> {e.method}</span> : null}
      {figureFrom(e.asOf) ? <span suppressHydrationWarning> Figure from {figureFrom(e.asOf)}.</span> : null}
    </li>
  );
}

/**
 * The prediction for one question, with everything this site can bring to it: the price and how firm its quote is,
 * what the other exchange and outside markets and models say, whether the question's outcomes add up, how accurate
 * prices like this have been, and how often this site's own written-down predictions at this level have come true.
 * It is built by src/lib/predict.ts, the same engine as the "Who to pick" board, so the two cannot disagree. Where
 * a test showed an adjustment beats the price it is applied; where none did, the prediction is the price and says so.
 *
 * `questionKey` lets the box ask the outside sources (the server shares one answer with the panel that lists them);
 * without it the badge rests on the quote alone and says so.
 */
export function Prediction({ detail, questionKey }: { detail: BetDetail; questionKey?: string }) {
  const fetchRecord = useServerFn(loadBetRecord);
  const fetchOutside = useServerFn(loadBetOutside);
  // undefined while it loads, null when it could not be read (or was not asked for).
  const [record, setRecord] = useState<BetRecord | null | undefined>(undefined);
  // Not asked for at all (no questionKey) is null from the first paint, so the badge never flashes "checking".
  const [outside, setOutside] = useState<OutsideRead[] | null | undefined>(questionKey ? undefined : null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let live = true;
    setRecord(undefined);
    const venue = detail.venue;
    if (!records.has(venue)) records.set(venue, fetchRecord({ data: { venue } }).catch(() => null));
    records.get(venue)?.then((r) => {
      // A failed read is not kept for the visit: the next question opened asks again.
      if (!r) records.delete(venue);
      if (live) setRecord(r ?? null);
    });
    return () => {
      live = false;
    };
  }, [fetchRecord, detail.venue]);
  // The quote's age is judged against the moment its question was (re)read.
  useEffect(() => setNow(Date.now()), [detail]);
  // The outside sources are asked once per question, not again each time the quotes are re-read: the server keeps
  // them for an hour, and the panel listing them asks only once too.
  const venue = detail.venue;
  useEffect(() => {
    let live = true;
    if (!questionKey) {
      setOutside(null);
      return;
    }
    setOutside(undefined);
    fetchOutside({ data: { venue, key: questionKey } })
      .then((o) => live && setOutside(o && !isFailed(o) && Array.isArray(o.reads) ? o.reads.filter((r) => r != null && typeof r.id === "string" && typeof r.source === "string") : null))
      .catch(() => live && setOutside(null));
    return () => {
      live = false;
    };
  }, [fetchOutside, venue, questionKey]);

  const recordIn: RecordInput = record === undefined ? "loading" : record === null ? null : { bands: Array.isArray(record.bands) ? record.bands : [], since: record.since };
  const p = predict(predictionInput(detail, outside ?? [], recordIn, now));
  if (!p) return null;

  const what = p.pick.named ? p.pick.label : p.pick.no ? "No, it will not happen" : "Yes, it will happen";
  const badge = TIER_BADGE[p.tier];
  const why = p.why.map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join("; ");
  // The two or three strongest items first; the rest fold away under how the number was made.
  const shown = p.evidence.slice(0, 3);
  const rest = p.evidence.slice(3);
  const picked = pickOf(p, detail);
  const apart = picked?.elsewhere && !otherComparable(picked, detail, now) ? notCompared(legsOf(picked, detail), now) : null;

  return (
    <div className="rounded-lg border border-primary/40 bg-surface">
      <div className="px-4 py-3">
        <p className="text-xs uppercase tracking-wider text-muted">Prediction</p>
        <p className="mt-0.5 text-base font-medium">
          {what}: <span className="font-mono">{pts(p.chance)} in 100</span>
          {p.range && <span className="ml-2 text-sm font-normal text-muted"> somewhere from {pts(p.range.low)} to {pts(p.range.high)}</span>}
        </p>
        <div className="mt-1.5 flex flex-wrap items-start gap-x-2 gap-y-1 text-xs text-muted">
          {outside === undefined ? (
            <Pill>Checking outside sources…</Pill>
          ) : (
            <Pill tone={badge.tone} dot title={TIER_MEANING[p.tier]}>
              {badge.label}
            </Pill>
          )}
          <span className="min-w-0 flex-1">
            {p.basis === "price" ? "The chance is the exchange's price." : p.basis === "corrected" ? "The chance is a registered correction of the exchange's price." : "The chance is the exchange's price scaled so the question's outcomes add to 100."}{" "}
            {outside === undefined ? "" : outside === null && p.tier !== "thin or stale" ? "Outside sources were not read for this box, so the badge rests on the quote alone." : `${why}.`}
            {p.modelDisagrees ? " A model or other non-market source disagrees by 5 points or more; that is listed, not counted." : ""}
          </span>
        </div>
        {p.returns != null && p.cost != null && (
          <p className="mt-1 text-xs text-muted">
            A share of the pick costs {pts(p.cost)}¢; a dollar on it returns +{(p.returns * 100).toFixed(0)}% after the fee{detail.venue === "polymarket" ? " (taken at Polymarket's highest listed rate, whatever this question lists)" : ""} if the pick is right. That is not what to expect.
          </p>
        )}
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {shown.map((e, i) => (
            <Line key={`${e.kind}-${i}`} e={e} p={p} detail={detail} />
          ))}
          {apart ? <li data-not-compared="" suppressHydrationWarning><span className="text-fg">The other exchange.</span> {apart}</li> : null}
        </ul>
        <p className="mt-2 text-xs text-muted">This is the best estimate this site has, not a certainty: at {pts(p.chance)} in 100 it is wrong {wrongTimes(p.chance)}. A price can be right on average and still lose on the day; "How often the market has been wrong", below the list, has the record.</p>
      </div>
      <Fold summary="How this number was made" hint={rest.length ? `${rest.length} more ${rest.length === 1 ? "check" : "checks"} and the rules` : "the rules"} className="border-t border-border">
        <ul className="space-y-1.5 text-xs text-muted">
          {rest.map((e, i) => (
            <Line key={`${e.kind}-${i}`} e={e} p={p} detail={detail} />
          ))}
          <li>
            <span className="text-fg">News, polls and everything else.</span> Already in the price: it is what people with money at stake make of all of it.{" "}
            {p.basis !== "price"
              ? "The one adjustment above passed its test; every other way of improving on the price tried here did not, so nothing further is applied."
              : "Ways of improving on it were tested here (its recent trend, shrinking it toward 50, correcting each price band, a correction for each category, trading volume, cheap long shots, the rest of the question) and none passed, so no adjustment is made."}{" "}
            Outside sources are shown beside it but are still being tested.
          </li>
          <li>
            <span className="text-fg">How the badge is decided.</span> By fixed rules, the same ones the "Who to pick" board uses, in this order:{" "}
            {(["thin or stale", "contested", "well supported", "price only"] as Tier[]).map((t) => `${TIER_BADGE[t].label}: ${TIER_MEANING[t]}`).join(" ")} Only another market's price for the same outcome counts; a model or base rate that disagrees never makes a pick contested on its own.
          </li>
        </ul>
      </Fold>
    </div>
  );
}
