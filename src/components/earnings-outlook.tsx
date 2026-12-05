import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { loadEarningsOutlookView, type EarningsOutlook as View } from "@/lib/earnings-outlook.functions";
import { BEAT_CAVEATS, isBeat } from "@/lib/earnings-beat";
import { earningsBeatResults as R } from "@/lib/earnings-beat-results";
import { wordIs } from "@/lib/verdict-words";

const pc = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const eps = (x: number) => `${x < 0 ? "-" : ""}$${Math.abs(x).toFixed(2)}`;

/** Things that are not companies report no earnings; the page says so rather than showing nothing. */
export function NoEarnings({ kind }: { kind: string }) {
  const what = kind === "crypto" ? "A coin" : kind === "fx" ? "A currency pair" : kind === "futures" ? "A futures contract" : "This";
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Earnings</h2>
      <p className="mt-2 text-sm text-muted">{what} has no earnings report, so there is no chance of a beat to show. Only companies report earnings.</p>
    </section>
  );
}

/** One company's chance of beating analysts' profit forecast at its next report (register 2026-12-02-earnings-beat). */
export function EarningsOutlook({ symbol }: { symbol: string }) {
  const fetchView = useServerFn(loadEarningsOutlookView);
  const [view, setView] = useState<View | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setView(undefined);
    fetchView({ data: { symbol } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView, symbol]);
  const c = view?.chance ?? null;
  const rev = view?.revisions ?? null;
  const tested = wordIs(R.verdict, "passNoEdgeTooFew", "PASS");
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Will it beat earnings next quarter?</h2>
        <Pill tone={tested ? "accent" : "muted"}>{tested ? "Record tested" : wordIs(R.verdict, "passNoEdgeTooFew", "TOO FEW") ? "Too few to test" : "Record did not pass"}</Pill>
      </div>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the earnings record…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The earnings record did not load.</p>}
      {view && view.status !== "ok" && <p className="mt-2 text-sm text-muted">{view.note}</p>}
      {view && view.status === "ok" && c && (
        <>
          <p className="mt-2 text-sm">
            Chance it beats analysts' forecast at its next report: <span className="font-mono text-xl font-semibold">{pc(c.chance)}</span>
            {c.basis === "base rate" ? <span className="text-muted"> (the rate for all companies)</span> : <span className="text-muted"> (from companies with the same record)</span>}
          </p>
          <p className="mt-1 text-sm">
            {view.next?.date ? (
              <>
                Next report expected {day(view.next.date)}
                {view.next.timing ? `, ${view.next.timing}` : ""}
                {view.next.fiscalQuarter ? `, for the quarter ending ${view.next.fiscalQuarter}` : ""}.
              </>
            ) : (
              <>No date for the next report yet.</>
            )}
            {view.next?.consensus != null && (
              <>
                {" "}
                Analysts expect {eps(view.next.consensus)} a share{view.next.analysts ? ` (${view.next.analysts} analysts)` : ""}.
              </>
            )}
          </p>
          {c.k != null && <p className="mt-1 text-sm">Its own record: beat in {c.k} of its last 3 reports.</p>}
          <p className="mt-1 text-xs text-muted">{c.why}</p>
          {rev && (rev.up > 0 || rev.down > 0) && (
            <p className="mt-2 text-sm">
              In the last four weeks analysts raised the forecast for the quarter ending {rev.quarter} {rev.up} {rev.up === 1 ? "time" : "times"} and cut it {rev.down}. <span className="text-muted">A fact, not part of the chance; untested here.</span>
            </p>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Quarter</th>
                  <th className="py-1 pr-2 font-normal">Reported</th>
                  <th className="py-1 pr-2 text-right font-normal">Profit a share</th>
                  <th className="py-1 pr-2 text-right font-normal">Forecast</th>
                  <th className="py-1 text-right font-normal">Result</th>
                </tr>
              </thead>
              <tbody>
                {view.quarters.map((q) => (
                  <tr key={q.fiscalQuarter} className="border-t border-border">
                    <td className="py-1 pr-2">{q.fiscalQuarter}</td>
                    <td className="py-1 pr-2">{q.reported}</td>
                    <td className="py-1 pr-2 text-right font-mono">{eps(q.eps)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{eps(q.consensus)}</td>
                    <td className="py-1 text-right">{isBeat(q) ? "Beat" : q.eps === q.consensus ? "Met" : "Missed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.forecasts && view.forecasts.quarterly.length + view.forecasts.yearly.length > 0 && (
            <Fold summary="Analysts' forecasts ahead" hint="every quarter and year Nasdaq lists" className="mt-3" inset>
              {([["Quarter ending", view.forecasts.quarterly], ["Year ending", view.forecasts.yearly]] as const).map(([head, rows]) =>
                rows.length ? (
                  <div key={head} className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-sm">
                      <thead className="text-xs text-muted">
                        <tr>
                          <th className="py-1 pr-2 font-normal">{head}</th>
                          <th className="py-1 pr-2 text-right font-normal">Forecast a share</th>
                          <th className="py-1 pr-2 text-right font-normal">Lowest</th>
                          <th className="py-1 pr-2 text-right font-normal">Highest</th>
                          <th className="py-1 pr-2 text-right font-normal">Analysts</th>
                          <th className="py-1 text-right font-normal">Raised / cut, 4 weeks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((f) => (
                          <tr key={f.period} className="border-t border-border">
                            <td className="py-1 pr-2">{f.period}</td>
                            <td className="py-1 pr-2 text-right font-mono">{f.consensus == null ? "–" : eps(f.consensus)}</td>
                            <td className="py-1 pr-2 text-right font-mono">{f.low == null ? "–" : eps(f.low)}</td>
                            <td className="py-1 pr-2 text-right font-mono">{f.high == null ? "–" : eps(f.high)}</td>
                            <td className="py-1 pr-2 text-right font-mono">{f.analysts ?? "–"}</td>
                            <td className="py-1 text-right font-mono">{f.up ?? "–"} / {f.down ?? "–"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null,
              )}
              <p className="mt-2 text-xs text-muted">What analysts expect, not this site's view; untested here.</p>
            </Fold>
          )}
          <p className="mt-2 text-xs text-muted">
            Tested on {R.used} large companies: {pc(R.baseRate)} of all their reports beat the forecast. {wordIs(R.verdict, "passNoEdgeTooFew", "PASS") ? "A company's own record passed its test for sharpening the chance." : `A company's own record did not earn a place in the chance (${R.why}).`} Forward record: {view.forward.graded} graded so far
            {view.forward.graded ? `, ${view.forward.hits} beat` : ""}, {view.forward.open} waiting for a report. Worked out when this page opened from figures read {view.readAt ? new Date(view.readAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "today"}; the source changes them at most daily. Source: Nasdaq (Zacks figures).
          </p>
        </>
      )}
      <div className="mt-3 space-y-1 text-xs text-muted">
        {BEAT_CAVEATS.map((x) => (
          <p key={x}>{x}</p>
        ))}
        <p>Register entry {R.registerId}.</p>
      </div>
    </section>
  );
}
