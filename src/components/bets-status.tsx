import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBetsHealth } from "@/lib/bets-health.functions";
import { statusLine, sinceWords, VENUE_NAME, type BetsPicture, type Finding, type Level, type Venue } from "@/lib/bets-health";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Panel } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";

/** The visitor's own clock, e.g. "09:14", with the date in front when it is not today ("Fri Dec 4 09:14"). */
const localClock = (iso: string): string => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "an unknown time";
  const at = new Date(t);
  const clock = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? clock : `${at.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} ${clock}`;
};
const TONE: Record<Level, PillTone> = { ok: "up", watch: "accent", broken: "down" };
const WORD: Record<Level, string> = { ok: "Data flowing", watch: "Worth a look", broken: "Not flowing" };
const n = (x: number) => x.toLocaleString("en-US");
/** A count that may be missing from an older server's answer: never NaN or undefined on the page. */
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-US") : "–");
/** The visitor's own date and clock, e.g. "Dec 2, 09:14". */
const localStamp = (iso: string): string => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : iso || "an unknown time";
};
/** A time with how long ago it was, or "never". */
const stamp = (iso: string | null, ageMin: number | null) => (iso ? `${localStamp(iso)}${ageMin != null && Number.isFinite(ageMin) ? ` (${sinceWords(ageMin)} ago)` : ""}` : "never");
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
  const r = picture.refresh ?? { lastStoredAt: null, lastStoredAgeMin: null, lastTriedAt: null, lastTriedAgeMin: null, cover: null, kalshiMidPass: false, kalshiPassStartedAt: null };
  const forwardRows = Array.isArray(picture.forward?.rows) ? picture.forward.rows : [];
  const observationRows = Array.isArray(picture.observations?.rows) ? picture.observations.rows : [];
  const notes = Array.isArray(picture.notes) ? picture.notes.slice(0, 20) : [];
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
            {v.waitingOnUs != null && <Row label="Of those: waiting on this site over an hour · on the exchange to settle" value={`${n(v.waitingOnUs)} · ${n(v.waitingOnExchange ?? 0)}`} />}
            <Row label="Prices written to the daily record today" value={n(v.marksToday)} />
            <Row label="Questions read live today for outside sources" value={`${n(v.askedToday)}${v.missedOnce ? `; ${n(v.missedOnce)} did not answer` : ""}`} />
            <Row label="Outside marks today / in all / settled (both exchanges)" value={`${n(picture.forward.today)} / ${n(picture.forward.all)} / ${n(picture.forward.settled)}`} />
            <Row label="Outside sources' figures recorded today / in all" value={`${n(picture.observations.today)} / ${n(picture.observations.all)}`} />
            <Row label="Last check for contradicting prices" value={picture.gaps.lastCheckAgeMin == null ? "never" : `${sinceWords(picture.gaps.lastCheckAgeMin)} ago`} />
            <Row label="Checks for contradicting prices in the last day" value={num(picture.gaps?.checksDay)} />
            <Row label="Longest any closed bet has waited to be graded" value={typeof v.oldestWaitHours === "number" && Number.isFinite(v.oldestWaitHours) ? sinceWords(v.oldestWaitHours * 60) : "–"} />
            <Row label="Last day prices were written to the daily record" value={v.lastMarkDay || "–"} />
            <Row label="Questions that did not answer live twice today (left until tomorrow)" value={num(v.missedTwice)} />
            <Row label="Outside marks written under the current rules (both exchanges)" value={num(picture.forward?.rev2All)} />
            <Row label="Last refresh that stored something" value={stamp(r.lastStoredAt, r.lastStoredAgeMin)} />
            <Row label="Last refresh started" value={stamp(r.lastTriedAt, r.lastTriedAgeMin)} />
            <Row label="Kalshi's list: part-way through a pass?" value={r.kalshiMidPass ? `yes${r.kalshiPassStartedAt ? `, began ${localStamp(r.kalshiPassStartedAt)}` : ""}` : "no"} />
            <Row
              label="What the last stored refresh covered"
              value={r.cover ? `Kalshi ${r.cover.kalshiWhole ? "whole list" : "part of its list"}, ${num(r.cover.kalshiPages)} ${r.cover.kalshiPages === 1 ? "page" : "pages"}; Polymarket ${num(r.cover.polymarketEvents)} events${r.cover.refused ? "; an exchange refused during it" : ""}` : "–"}
            />
          </dl>
          {forwardRows.length > 0 && (
            <Fold summary="Outside marks by source" hint={`${forwardRows.length} ${forwardRows.length === 1 ? "row" : "rows"}, both exchanges`} inset>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <caption className="pb-1 text-left text-muted">Each mark is one chance a source implied for a bet, written down beside the exchange's quote of that moment. "Rules" is the version of the record's rules the marks were written under (2 is the current one). Sources are named by the program's own short id. A count of marks, not a test result.</caption>
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-normal">Source</th>
                      <th className="py-1 pr-2 text-right font-normal">Rules</th>
                      <th className="py-1 pr-2 text-right font-normal">Today</th>
                      <th className="py-1 pr-2 text-right font-normal">In all</th>
                      <th className="py-1 text-right font-normal">Settled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forwardRows.map((s) => (
                      <tr key={`${s.source}-${s.rev}`} className="border-t border-border">
                        <td className="py-1 pr-2">{s.source}</td>
                        <td className="py-1 pr-2 text-right">{num(s.rev)}</td>
                        <td className="py-1 pr-2 text-right">{num(s.today)}</td>
                        <td className="py-1 pr-2 text-right">{num(s.all)}</td>
                        <td className="py-1 text-right">{num(s.settled)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
          )}
          {observationRows.length > 0 && (
            <Fold summary="Outside figures recorded, by source" hint={`${observationRows.length} ${observationRows.length === 1 ? "source" : "sources"}, both exchanges`} inset>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <caption className="pb-1 text-left text-muted">Every checkable figure a source stated, kept so each source earns a track record. Sources are named by the program's own short id. A count of figures written down, not a test result.</caption>
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-normal">Source</th>
                      <th className="py-1 pr-2 text-right font-normal">Today</th>
                      <th className="py-1 text-right font-normal">In all</th>
                    </tr>
                  </thead>
                  <tbody>
                    {observationRows.map((s) => (
                      <tr key={s.source} className="border-t border-border">
                        <td className="py-1 pr-2">{s.source}</td>
                        <td className="py-1 pr-2 text-right">{num(s.today)}</td>
                        <td className="py-1 text-right">{num(s.all)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
          )}
          <Fold summary="The collector's last notes" hint={picture.notesKept ? `${notes.length} shown, newest first` : "not kept"} inset>
            {notes.length > 0 ? (
              <ul className="space-y-1.5 text-xs">
                {notes.map((note, i) => (
                  <li key={`${note.at}-${i}`} className="break-words" suppressHydrationWarning>
                    <span className="text-muted">{localStamp(note.at)} · {note.ok ? "ran" : "failed"}:</span> {note.note || "–"}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">{picture.notesKept ? "No notes on record yet." : "The collector does not keep its notes in this store."}</p>
            )}
            <p className="mt-2 text-xs text-muted">The collector is the program that reads the exchanges on a timer. These are its own one-line reports of each run, for both exchanges together, as it wrote them.</p>
          </Fold>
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
