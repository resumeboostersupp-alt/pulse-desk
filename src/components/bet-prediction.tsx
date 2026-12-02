import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBetRecord } from "@/lib/bets.functions";
import { leaderOf } from "@/lib/bets";
import { fieldCoherence } from "@/lib/field-coherence-results";
import { auditedBand, auditedChance } from "@/components/bet-accuracy";
import type { BetDetail } from "@/lib/bet-detail.server";
import type { BetRecord } from "@/lib/bets.server";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const pts = (x: number) => (x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0);

// The record is the same for every question on an exchange, so it is asked for once per visit.
const records = new Map<string, Promise<BetRecord | null>>();

/**
 * The prediction for one question, with everything this site can bring to it: the live price, how wide the
 * quote is, what the other exchange says about the same bet, whether the question's outcomes add up, and how
 * often this site's written-down predictions at this level of sureness have come true. Where a test showed an
 * adjustment beats the price it is applied; where none did, the prediction is the price and says so.
 */
export function Prediction({ detail }: { detail: BetDetail }) {
  const fetchRecord = useServerFn(loadBetRecord);
  // undefined while it loads, null when it could not be read.
  const [record, setRecord] = useState<BetRecord | null | undefined>(undefined);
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

  const lead = leaderOf(detail.outcomes, detail.exclusive);
  if (!lead) return null;
  const field = detail.exclusive && detail.outcomes.filter((o) => o.price != null).length > 1;
  const o = field ? [...detail.outcomes].filter((x) => x.price != null).sort((a, b) => (b.price as number) - (a.price as number))[0] : detail.outcomes.find((x) => x.price != null);
  if (!o) return null;
  // Everything below is stated for the predicted side: when that is "no", a "yes" quote of 20 to 22 is a "no" of 78 to 80.
  const flip = (x: number | null) => (x == null ? null : lead.against || (!field && o.other && lead.label === o.other) ? 1 - x : x);
  const ends = [flip(o.bid), flip(o.ask)].filter((x): x is number => x != null).sort((a, b) => a - b);
  const low = ends.length === 2 ? ends[0] : null;
  const high = ends.length === 2 ? ends[1] : null;
  const there = o.elsewhere && o.elsewhere.bid != null && o.elsewhere.ask != null ? flip((o.elsewhere.bid + o.elsewhere.ask) / 2) : null;
  const other = detail.venue === "kalshi" ? "polymarket" : "kalshi";
  const sum = field ? detail.outcomes.reduce((a, x) => a + (x.price ?? 0), 0) : null;
  const whole = detail.total <= detail.outcomes.length;
  const adjusted = field && fieldCoherence.pass && detail.venue === "polymarket" && whole && sum != null && sum > 0 ? lead.chance / sum : null;
  // The audit is stated for "yes" prices; a prediction of "no" at 80 is a "yes" priced 20.
  const flipped = flip(0.25) !== 0.25;
  const yesPrice = field ? lead.chance : flipped ? 1 - lead.chance : lead.chance;
  const audit = auditedBand(detail.venue, yesPrice);
  const ownYes = adjusted == null ? auditedChance(detail.venue, yesPrice) : null;
  const own = ownYes == null ? null : !field && flipped ? 1 - ownYes : ownYes;
  const chance = adjusted ?? own ?? lead.chance;
  const band = (Array.isArray(record?.bands) ? record.bands : []).find((b) => lead.chance >= b.from && lead.chance < b.to) ?? null;
  const what = lead.named ? lead.label : lead.against ? "No, it will not happen" : "Yes, it will happen";
  const wide = low != null && high != null ? high - low : null;
  // A price the exchange gave just now is "live"; one it left out of its answer is the stored one, and says so.
  const fresh = detail.live && o.fresh === true && !o.closed;

  return (
    <div className="rounded-lg border border-primary/40 bg-surface px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted">Prediction</p>
      <p className="mt-0.5 text-base font-medium">
        {what}: <span className="font-mono">{pts(chance)} in 100</span>
        {low != null && high != null && <span className="ml-2 text-sm font-normal text-muted">somewhere from {pts(low)} to {pts(high)}</span>}
      </p>
      <ul className="mt-2 space-y-1 text-xs text-muted">
        <li>
          <span className="text-fg">{fresh ? "The live price." : detail.closed ? "The last price." : "The stored price."}</span> {VENUE[detail.venue] ?? "The exchange"} {fresh ? "has" : "had"} it at {pts(lead.chance)}{fresh ? "" : ` when it was last read (${detail.storedAt ? `${detail.storedAt} UTC` : "at the last refresh"}), so it may have moved since`}{wide == null ? ", with no two-sided quote, so that figure is the last trade and may be stale." : wide <= 0.02 ? `, and buyers and sellers are within ${pts(wide)} of each other: a firm figure.` : wide <= 0.06 ? `, with buyers and sellers ${pts(wide)} apart: fairly firm.` : `, but buyers and sellers are ${pts(wide)} apart, so the true figure could sit anywhere in that range.`}
        </li>
        {there != null && (
          <li>
            <span className="text-fg">The other exchange.</span> {VENUE[other]}'s stored quote for the same bet is {pts(there)}. {Math.abs(there - lead.chance) <= 0.02 ? "The two agree, which is as much confirmation as a price gets." : `They differ by ${pts(Math.abs(there - lead.chance))}; the middle of the two is ${pts((there + lead.chance) / 2)}. Check that both settle on the same rules before reading anything into it.`}
          </li>
        )}
        {field && sum != null && (
          <li>
            <span className="text-fg">The rest of the question.</span> {whole ? `Its ${detail.outcomes.length} outcomes are priced at ${pts(sum)} in all, where exactly 100 would be consistent.` : `Only the likeliest ${detail.outcomes.length} of its ${detail.total} outcomes are read here, and they are priced at ${pts(sum)} in all.`}{" "}
            {adjusted != null ? `Scaled to add to 100 the leader comes to ${pts(adjusted)}, which is the figure given above: on ${fieldCoherence.events} settled questions that scaling beat the raw price.` : fieldCoherence.enough ? `Scaling them to add to 100 was tested on ${fieldCoherence.events} settled questions and did not beat the raw price, so it is not applied.` : "Scaling them to add to 100 has not been shown to beat the raw price, so it is not applied."}
          </li>
        )}
        {audit && (
          <li>
            <span className="text-fg">How accurate this price has been.</span> Of {audit.band.n.toLocaleString()} settled {VENUE[detail.venue]} bets whose "yes" was priced {Math.round(audit.band.from * 100)} to {Math.round(audit.band.to * 100)} a day ahead ({audit.venue.from} to {audit.venue.to}), {(audit.band.came * 100).toFixed(1)}% came true against {(audit.band.said * 100).toFixed(1)}% priced.{" "}
            {own != null ? `A correction learned on earlier bets beat the price on later ones, so the figure above is the corrected chance, ${pts(own)}, and not the exchange's ${pts(lead.chance)}.` : Math.abs(audit.band.z) >= 2 ? "That gap is wider than chance for this row, but no correction built on it beat the price on later bets, so the price is not adjusted." : "That is within what chance allows, so the price is not adjusted."}
          </li>
        )}
        <li>
          <span className="text-fg">The track record.</span>{" "}
          {record === undefined ? "Loading…" : record === null ? "The record could not be read just now; it will be asked for again when another question is opened." : band && band.n >= 20 ? `Of ${band.n.toLocaleString()} ${VENUE[detail.venue]} predictions this site wrote down at ${Math.round(band.from * 100)} to ${Math.round(band.to * 100)} in 100 and has since seen settle, ${(band.right * 100).toFixed(0)}% came true, against ${(band.said * 100).toFixed(0)}% predicted.` : `Too few ${VENUE[detail.venue]} predictions at this level have settled since the record began${record.since ? ` on ${record.since}` : ""} to say how often they come true${band ? ` (${band.n} so far)` : ""}.`}
        </li>
        <li>
          <span className="text-fg">News, polls and everything else.</span> Already in the price: it is what people with money at stake make of all of it.{" "}
          {adjusted != null || own != null
            ? "The one adjustment above passed its test; every other way of improving on the price tried here did not, so nothing further is applied."
            : "Ways of improving on it were tested here (its recent trend, shrinking it toward 50, correcting each price band, a correction for each category, trading volume, cheap long shots, the rest of the question) and none passed, so no adjustment is made."}{" "}
          Outside sources are shown beside it but are still being tested. This is the best estimate this site has, not a certainty: at {pts(chance)} in 100 it is wrong about {Math.round((1 - chance) * 100)} times in 100.
        </li>
      </ul>
    </div>
  );
}
