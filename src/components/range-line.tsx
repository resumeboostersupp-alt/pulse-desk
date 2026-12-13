import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadRanges, type RangesNow } from "@/lib/ranges.functions";
import { marketFor, type ClassFacts } from "@/lib/ranges";
import { Fold } from "@/components/ui/fold";
import { LiveRangeNote } from "@/components/models5-lines";
import { HeadingBlock } from "@/components/heading-block";

// Register 2026-12-02-range-calibration on a fund row or a market page. Every figure comes from the results file
// (held, ended below, ended above, years) or from the live range issued by src/lib/ranges.ts. The wording is the
// registered wording; the 50 and 95 ranges and the fuller notes sit behind one tap, never deleted.

// One request for every line on the page; asked again after an hour.
let shared: { at: number; p: Promise<RangesNow | null> } | null = null;
function useRanges(): RangesNow | null | undefined {
  const fetchRanges = useServerFn(loadRanges);
  const [data, setData] = useState<RangesNow | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (!shared || Date.now() - shared.at > 60 * 60 * 1000) {
      const mine = { at: Date.now(), p: fetchRanges().catch(() => null) };
      shared = mine;
      // A failed read is not kept: the next line that mounts asks again.
      void mine.p.then((d) => { if (d === null && shared === mine) shared = null; });
    }
    void shared.p.then((d) => { if (live) setData(d); });
    return () => { live = false; };
  }, [fetchRanges]);
  return data;
}

const in100 = (x: number) => Math.round(100 * x);
const lowerFirst = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);
const upperFirst = (s: string) => s[0].toUpperCase() + s.slice(1);
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const amount = (x: number, fund: boolean) => (fund ? `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : x.toLocaleString("en-US", { minimumFractionDigits: x < 10 ? 4 : 2, maximumFractionDigits: x < 10 ? 4 : 2 }));
const span = (h: string) => (h === "week" ? "weekly" : "monthly");

/** The registered sentence for a class-horizon that shows no range. */
function noRangeSentence(f: ClassFacts): string | null {
  // The registered sentences, word for word; the horizon is named before them, outside the registered words.
  if (f.tooFew) return `${upperFirst(span(f.horizon))}, ${lowerFirst(f.label)}: too little clean history to test; no range shown.`;
  if (f.notCalibratedHeld80 != null) return `${upperFirst(span(f.horizon))}: Ranges for ${lowerFirst(f.label)} did not hold as often as stated on past data (80-in-100 ranges held ${in100(f.notCalibratedHeld80)} in 100). No range is shown.${f.partlySeenLabel ? ` Marked ${f.partlySeenLabel}: an earlier test had already read part of this history.` : ""}`;
  return null;
}

/**
 * One compact line for a market a range test covered: the registered range where the test showed ranges hold, and
 * the registered not-calibrated or too-few sentence (no range) where it did not. Renders nothing for other markets.
 */
export function RangeLine({ market, className = "" }: { market: string; className?: string }) {
  const m = marketFor(market);
  const data = useRanges();
  if (!m) return null;
  if (data === undefined) return <p className={`text-xs text-muted ${className}`} role="status">Reading this week's range…</p>;
  if (data === null) return <p className={`text-xs text-muted ${className}`}>This week's range did not load.</p>;
  const facts = data.classes.filter((c) => c.cls === m.cls);
  const week = facts.find((c) => c.horizon === "week");
  const month = facts.find((c) => c.horizon === "month");
  if (!week || !month) return null;
  const fund = m.kind === "fund";
  const entry = data.markets.find((x) => x.yahoo === m.yahoo);
  const issuedFor = (h: string) => entry?.horizons.find((x) => x.horizon === h)?.issued ?? null;

  /** The registered card sentences for one shown class-horizon. */
  const rangeText = (f: ClassFacts) => {
    const issued = issuedFor(f.horizon);
    if (!issued || !f.held) return null;
    const r80 = issued.ranges[1];
    const basis = fund ? "value including payouts" : "price";
    return {
      issued,
      head: `80-in-100 range for ${day(issued.targetDate)}: ${amount(r80[3], fund)} to ${amount(r80[4], fund)} (${basis}), issued ${day(issued.originDate)}.`,
      held: `Ranges like this held ${in100(f.held[1].held)} in 100 on ${lowerFirst(f.label)} history this forecast never scored (${f.fromYear}-${f.toYear}).`,
      tails: `It ended below the range ${in100(f.held[1].below)} in 100 times and above it ${in100(f.held[1].above)} in 100.`,
      others: [0, 2].map((li) => `${Math.round(issued.ranges[li][0] * 100)}-in-100 range: ${amount(issued.ranges[li][3], fund)} to ${amount(issued.ranges[li][4], fund)} (held ${in100(f.held![li].held)} in 100).`),
    };
  };

  const notes = (
    <>
      {fund && <p className="text-muted">Value including payouts: the range is for the fund's value with any payout added back. A payout inside the period lowers the quoted price by about that amount.</p>}
      <p className="text-muted">An 80-in-100 range is set so that about 80 in 100 periods like this end inside it. It is issued at the last close before the period starts and held unchanged to its end date; it is not redrawn during the period.</p>
      <p className="text-muted">Earlier work that had read part of this history: {week.touchedBy}</p>
      <p className="text-muted">The same for everyone who opens this page. Not advice. Register entry 2026-12-02-range-calibration.</p>
    </>
  );

  if (!week.showRange) {
    return (
      <div className={`text-sm ${className}`}>
        <p className="text-muted">{noRangeSentence(week)}</p>
        <Fold inset summary="The monthly reading" className="mt-2">
          <div className="space-y-2">
            <p className="text-muted">{noRangeSentence(month)}</p>
            {notes}
          </div>
        </Fold>
        <HeadingBlock market={market} className="mt-2" />
      </div>
    );
  }

  const w = rangeText(week);
  const mo = month.showRange ? rangeText(month) : null;
  return (
    <div className={`text-sm ${className}`}>
      {w ? (
        <p>
          <span className="font-medium">{w.head}</span> <span className="text-muted">{w.held} This is how far it may move, not which way. {w.tails}{week.widthLabel ? ` ${upperFirst(week.widthLabel)}.` : ""}</span>
        </p>
      ) : (
        <p className="text-muted">This week's range could not be issued: the price history did not load or is out of date.</p>
      )}
      <Fold inset summary="50 and 95 in 100, and the notes" className="mt-2">
        <div className="space-y-2">
          {w && (
            <>
              {w.others.map((line) => <p key={line} className="font-mono text-xs sm:text-sm">{line}</p>)}
            </>
          )}
          {week.widthLabel && <p className="text-muted">Width not shown to beat a constant range: the swing forecast that sets the width was not shown to beat plain yardsticks, so a range of a fixed width might have done as well.</p>}
          {month.showRange ? (
            mo ? (
              <p>
                <span className="font-medium">Monthly: {mo.head}</span> <span className="text-muted">{mo.held} {mo.tails} {mo.others.join(" ")}{month.widthLabel ? ` ${upperFirst(month.widthLabel)}.` : ""}</span>
              </p>
            ) : (
              <p className="text-muted">This month's range could not be issued: the price history did not load or is out of date.</p>
            )
          ) : (
            <p className="text-muted">{noRangeSentence(month)}</p>
          )}
          {notes}
        </div>
      </Fold>
      <LiveRangeNote model="xasset" className="mt-1" />
      <HeadingBlock market={market} className="mt-2" />
    </div>
  );
}
