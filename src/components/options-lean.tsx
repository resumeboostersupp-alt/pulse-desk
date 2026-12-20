import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { badgeText, describeGap, LEAN_MIN_CONTRACTS, LEANS_CALLS_AT, LEANS_PUTS_AT, leanTone, USUAL_SESSIONS, type LeanEvidence, type OptionsLean } from "@/lib/options-lean";
import { loadOptionsLeanBadgeSet, loadOptionsLeanView, type OptionsLeanView } from "@/lib/options-lean.functions";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pc = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const tval = (x: number | null | undefined) => (ok(x) ? x.toFixed(2) : "–");
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};

/** What the tests say, folded: the published option signals, the two-year history test, the forward test. */
export function OptionsLeanEvidence({ evidence, open = false }: { evidence: LeanEvidence; open?: boolean }) {
  const h = evidence.history;
  return (
    <Fold lazy summary="Does leaning calls or puts predict anything?" hint={evidence.callsPassed || evidence.putsPassed ? "a test passed in part" : "no test has found it does"} className="mt-3" inset open={open || undefined}>
      <p>{evidence.status}</p>
      {evidence.published.length > 0 && (
        <div className="mt-3">
          <p className="font-medium">Published option signals, complete US data with failed companies included</p>
          <ul className="mt-1 space-y-1 text-xs">
            {evidence.published.map((p) => (
              <li key={p.id}>
                <span className="font-mono">{p.id}</span>: {p.what}. Biggest companies' top tenth against the market, per month, {p.from} to {p.to}: first half {describeGap(p.firstGap)} (t {tval(p.firstT)}), second half {describeGap(p.secondGap)} (t {tval(p.secondT)}). Verdict: {p.verdict}.
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">Register entry 2026-12-01-short-horizon-signals; the bar was 2 standard errors in both halves after cost.</p>
        </div>
      )}
      {h && (
        <div className="mt-3">
          <p className="font-medium">
            Two years of OCC volume, {day(h.from)} to {day(h.to)}, {whole(h.counted)} sessions
          </p>
          <table className="mt-1 w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal">Group</th>
                <th className="py-1 pr-2 text-right font-normal">Average gap to the same-day average</th>
                <th className="py-1 pr-2 text-right font-normal">t</th>
                <th className="py-1 text-right font-normal">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {h.cells.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <td className="py-1 pr-2">{c.label}</td>
                  <td className="py-1 pr-2 text-right font-mono">{describeGap(c.whole.mean)}</td>
                  <td className="py-1 pr-2 text-right font-mono">{tval(c.whole.t)}</td>
                  <td className="py-1 text-right">{c.verdict.toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted">Register entry {h.registerId}: each group needed 2.3 standard errors in the stated direction in both halves. Today's listings only, so failed companies are missing; one short period. Full figures on the Tests tab.</p>
        </div>
      )}
      {evidence.forward && evidence.forward.length > 0 && (
        <p className="mt-3 text-xs">
          Forward test of unusual one-sided days (2026-12-02-options-unusual-forward): {evidence.forward.map((a) => `${a.arm === "call" ? "mostly calls" : "mostly puts"} ${a.status.toLowerCase()} (${whole(a.graded)} graded)`).join("; ")}.
        </p>
      )}
      <p className="mt-3 text-xs text-muted">No pick, flag, score or model portfolio on this site uses options lean. It would enter one only after a test passes and a new rule version is written down and tested forward.</p>
    </Fold>
  );
}

/** A compact badge for list rows: the latest day's lean. Coloured only in a direction a registered test passed. */
export function OptionsLeanBadge({ lean, evidence }: { lean: OptionsLean | null | undefined; evidence: LeanEvidence | null | undefined }) {
  if (!lean || lean.callShare == null) return <span className="text-xs text-muted" title={lean ? `Options: ${lean.word}` : "Options lean not loaded"}>–</span>;
  const tone = evidence ? leanTone(lean, evidence) : "muted";
  const usual = lean.usualShare == null ? "" : ` Its own ${USUAL_SESSIONS}-session average: ${pc(lean.usualShare)} calls.`;
  const title = `Options on ${day(lean.day)}: ${whole(lean.calls)} calls, ${whole(lean.puts)} puts (${pc(lean.callShare)} calls), ${lean.word}.${usual} ${evidence?.status ?? ""} Not advice.`;
  return (
    <Pill tone={tone} title={title}>
      {badgeText(lean)}
    </Pill>
  );
}

/** Loads the leans for a list once per set of symbols; returns undefined while loading and null if it failed. */
export function useOptionsLeanBadges(symbols: string[]): { leans: Record<string, OptionsLean>; evidence: LeanEvidence } | null | undefined {
  const fetchSet = useServerFn(loadOptionsLeanBadgeSet);
  const key = useMemo(() => [...new Set(symbols.map((s) => s.toUpperCase()))].sort().slice(0, 300).join(","), [symbols]);
  const [got, setGot] = useState<{ leans: Record<string, OptionsLean>; evidence: LeanEvidence } | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setGot(undefined);
    // An empty list still loads the tests' status (the Options tab uses it for OptionsLeanEvidence).
    fetchSet({ data: { symbols: key ? key.split(",") : [] } })
      .then((v) => alive && setGot(v))
      .catch(() => alive && setGot(null));
    return () => {
      alive = false;
    };
  }, [fetchSet, key]);
  return got;
}

/** The stock page's card: the latest stored day's calls against puts, against the stock's own usual, with the tests' status. */
export function OptionsLeanCard({ symbol }: { symbol: string }) {
  const fetchView = useServerFn(loadOptionsLeanView);
  const [view, setView] = useState<OptionsLeanView | null | undefined>(undefined);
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
  const lean = view?.lean;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Calls against puts</h2>
      <p className="mt-1 text-xs text-muted">Which way this stock's options traded on the latest day stored, end of day from OCC. Context only: it is not used in any pick or score.</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the options record…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The options record did not load.</p>}
      {view && lean && (
        <>
          {lean.day == null && <p className="mt-2 text-sm text-muted">No OCC day is stored yet.</p>}
          {lean.day != null && lean.word === "no options record" && <p className="mt-2 text-sm">No standard options on {symbol} traded on {day(lean.day)} in OCC's record.</p>}
          {lean.day != null && lean.word === "too few contracts" && (
            <p className="mt-2 text-sm">
              On {day(lean.day)}: {whole(lean.calls)} calls and {whole(lean.puts)} puts, under {LEAN_MIN_CONTRACTS} contracts, too few to say which way it leaned.
            </p>
          )}
          {lean.callShare != null && (
            <>
              <p className="mt-2 text-sm">
                On {day(lean.day)}: <span className="font-mono text-xl font-semibold">{pc(lean.callShare)}</span> calls ({whole(lean.calls)} calls, {whole(lean.puts)} puts). It <span className="font-medium">{lean.word === "even" ? "was about even" : lean.word}</span>.
              </p>
              <p className="mt-1 text-sm">
                Its own average over the last {USUAL_SESSIONS} sessions: {lean.usualShare == null ? "–" : `${pc(lean.usualShare)} calls`}
                {lean.usualShare == null ? ` (fewer than 10 sessions with ${LEAN_MIN_CONTRACTS} contracts or more)` : lean.againstUsual ? `, so this day had ${lean.againstUsual}` : ""}.
              </p>
              <div className="mt-2">
                <OptionsLeanBadge lean={lean} evidence={view.evidence} />
              </div>
            </>
          )}
          <p className="mt-3 text-sm">{view.evidence.status}</p>
          <OptionsLeanEvidence evidence={view.evidence} />
        </>
      )}
      <Fold summary="How to read it" hint="and why it can mislead" className="mt-3" inset>
      <div className="space-y-1 text-xs text-muted">
        <p>
          How to read it: the call share is calls divided by calls plus puts, standard contracts only, all accounts and exchanges. At {pc(LEANS_CALLS_AT)} or more it reads "leans calls", at {pc(LEANS_PUTS_AT)} or less "leans puts", between them "even" (the same lines as the Options tab). Most stocks trade more calls than puts on an ordinary day, so the stock's own average is shown beside it.
        </p>
        <p>Why it can mislead: OCC counts both sides of every trade and does not say who bought, or whether a trade opened or closed a position. Heavy call volume is often hedging, covered-call selling or closing trades, not a bet on a rise. End of day, not live. Not advice.</p>
      </div>
      </Fold>
    </section>
  );
}

/** The Options tab's evidence box for options lean (an empty symbol list loads only the tests' status). */
export function OptionsLeanTabEvidence() {
  const lean = useOptionsLeanBadges([]);
  return lean ? <OptionsLeanEvidence evidence={lean.evidence} /> : null;
}
