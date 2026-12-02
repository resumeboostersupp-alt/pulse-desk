import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBetsHealth } from "@/lib/bets-health.functions";
import { statusLine, sinceWords, VENUE_NAME, type BetsPicture, type Finding, type Level, type Venue } from "@/lib/bets-health";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Panel } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";

/** The visitor's own clock, e.g. "09:14". */
const localClock = (iso: string): string => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "an unknown time";
};
const TONE: Record<Level, PillTone> = { ok: "up", watch: "accent", broken: "down" };
const WORD: Record<Level, string> = { ok: "Data flowing", watch: "Worth a look", broken: "Not flowing" };
const n = (x: number) => x.toLocaleString();
const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–");

/**
 * Is this exchange's data flowing? One line at the top of its tab: all well, or the plainest reason it is not,
 * with what lies behind it one tap away. Read from the database only. Renders nothing while loading or when the
 * picture cannot be had, so it never pushes the page about.
 */
export function BetsStatus({ venue }: { venue: Venue }) {
  const fetchHealth = useServerFn(loadBetsHealth);
  const [picture, setPicture] = useState<BetsPicture | null>(null);
  useEffect(() => {
    let live = true;
    const read = () =>
      fetchHealth()
        .then((p) => live && setPicture(p))
        .catch(() => undefined);
    read();
    // The collector runs every quarter hour; re-reading every five minutes keeps the line's ages honest.
    const timer = setInterval(read, 5 * 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [fetchHealth]);
  if (!picture) return null;

  const status = statusLine(picture, venue, localClock);
  const v = picture.venues[venue];
  const problems = status.findings.filter((f) => f.level !== "ok");
  return (
    <Panel label={`Is ${VENUE_NAME[venue]}'s data flowing?`} className="mb-3">
      <div role={status.level === "broken" ? "alert" : "status"} className="flex items-start gap-2 px-4 pt-3 text-sm sm:px-5">
        <Pill tone={TONE[status.level]} dot>
          {WORD[status.level]}
        </Pill>
        <p className={`min-w-0 flex-1 leading-snug ${status.level === "broken" ? "text-down" : ""}`}>{status.line}</p>
      </div>
      {problems.length > 1 && <p className="px-4 pt-1 text-xs text-muted sm:px-5">{problems.length - 1} more {problems.length === 2 ? "finding" : "findings"} in the detail below.</p>}
      <Fold summary="What lies behind this" hint="read from this site's own store">
        <div className="space-y-3">
          <Findings findings={status.findings} />
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-xs">
            <Row label="Open bets stored" value={`${n(v.open)} (${n(v.questions)} questions)`} />
            <Row label="Newest quote read" value={v.newestAgeMin == null ? "never" : `${sinceWords(v.newestAgeMin)} ago`} />
            <Row label="Oldest quote still shown" value={v.oldestAgeMin == null ? "–" : `${sinceWords(v.oldestAgeMin)} ago`} />
            <Row label="Read in the last 30 min / 2 hours / day" value={`${share(v.seen30, v.open)} / ${share(v.seen120, v.open)} / ${share(v.seen1440, v.open)}`} />
            <Row label="With a price to buy and to sell" value={share(v.twoSided, v.open)} />
            <Row label="Bid above ask · price outside 0–1 · no outcome name" value={`${n(v.bidAboveAsk)} · ${n(v.outsideUnit)} · ${n(v.emptyOutcome)}`} />
            <Row label="Closed over a day ago, still listed" value={n(v.closedListed)} />
            <Row label="Last refusal from the exchange" value={v.refusedAt ? `${localClock(v.refusedAt)}${v.coolingUntil ? `, not asked until ${localClock(v.coolingUntil)}` : ""}` : "none on record"} />
            <Row label="Graded in the last day (void)" value={`${n(v.gradedDay)} (${n(v.voidDay)})`} />
            <Row label="Waiting to be graded (over a day)" value={`${n(v.waiting)} (${n(v.waitingOverDay)})`} />
            <Row label="Prices written to the daily record today" value={n(v.marksToday)} />
            <Row label="Questions read live today for outside sources" value={`${n(v.askedToday)}${v.missedOnce ? `; ${n(v.missedOnce)} did not answer` : ""}`} />
            <Row label="Outside marks today / in all / settled (both exchanges)" value={`${n(picture.forward.today)} / ${n(picture.forward.all)} / ${n(picture.forward.settled)}`} />
            <Row label="Outside sources' figures recorded today / in all" value={`${n(picture.observations.today)} / ${n(picture.observations.all)}`} />
            <Row label="Last check for contradicting prices" value={picture.gaps.lastCheckAgeMin == null ? "never" : `${sinceWords(picture.gaps.lastCheckAgeMin)} ago`} />
          </dl>
          <p className="text-xs text-muted">
            Every figure here is counted from what this site has stored; nothing is asked of the exchanges to make it. A stored quote is the exchange&apos;s price when it was last read, not now. This says whether the data is arriving, not whether any price is right.
          </p>
        </div>
      </Fold>
    </Panel>
  );
}

function Findings({ findings }: { findings: Finding[] }) {
  return (
    <ul className="space-y-1.5">
      {findings.map((f) => (
        <li key={f.id} className="flex items-start gap-2">
          <Pill tone={TONE[f.level]} dot>
            {f.level === "ok" ? "ok" : f.level === "watch" ? "watch" : "broken"}
          </Pill>
          <span className="min-w-0 flex-1 leading-snug">{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </>
  );
}
