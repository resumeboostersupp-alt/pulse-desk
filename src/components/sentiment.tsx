// Sentiment, read as separate factors: options activity, media and short interest, each with its own test status.
// Display only: nothing here feeds a pick, a score or a list. Not advice.
import { useEffect, useMemo, useState } from "react";
import { UntestedChip } from "@/components/ui/untested-chip";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { pctPlace } from "@/lib/ordinal";
import { Pill } from "@/components/ui/pill";
import { ReadAt } from "@/components/ui/read-at";
import { cellText, HEAVY_DTC, LIGHT_DTC, optionsStatus, SENTIMENT_RULE, SENTIMENT_TEST_ID, TWO_FACTORS, UNTESTED, USUAL_MIN_DAYS, type SentimentRow } from "@/lib/sentiment";
import { matchText } from "@/lib/headline-tone-v2";
import { OptionsChainReadings } from "@/components/options-unusual";
import { loadSentimentBadgeSet, loadSentimentCardView, loadSentimentTodayView, type SentimentCardView, type SentimentEvidence, type SentimentSet, type SentimentTodayView } from "@/lib/sentiment.functions";
import { fmtPct } from "@/components/ui/format";
import { signedFixed } from "@/lib/signed-text";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pc = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const signedPct = (x: number | null | undefined) => (ok(x) ? fmtPct(x, 2) : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const nth = (p: number | null | undefined) => (ok(p) ? `${pctPlace(p)} percentile` : "–");
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};

/** The method, folded and closed: how each factor is read and what the tests say. */
export function SentimentMethod({ evidence }: { evidence: SentimentEvidence | null }) {
  const o = evidence?.options ?? null;
  const f = evidence?.forward ?? null;
  return (
    <Fold lazy summary="How sentiment is read" hint="and what has been tested" className="mt-3" inset>
      <div className="space-y-2 text-xs">
        <p>{TWO_FACTORS} Each factor is shown on its own; they are never added into a score.</p>
        <p>
          <span className="font-medium">Options.</span> Calls divided by calls plus puts on the newest day OCC published, for every listed US stock with at least {SENTIMENT_RULE.minContracts} contracts that day, ranked against each other. Top fifth: calls-heavy; bottom fifth: puts-heavy; between them: balanced. Most stocks trade more calls than puts, so the rank says more than the share. {optionsStatus(o)}
          {o && (
            <>
              {" "}On {day(o.from)} to {day(o.to)} (today's listings only, so failed companies are missing) the top fifth beat the same-day average over the next 20 sessions by {signedPct(o.mean)} on average (t {ok(o.t) ? o.t.toFixed(2) : "–"}){o.afterCost === false ? ", but not by enough to clear the 0.5% round-trip cost in both halves" : ""}. {o.others.map((c) => `${c.label}: ${c.verdict.toLowerCase()}`).join("; ")}. Register entry {o.registerId}.
            </>
          )}{" "}
          OCC does not say who bought, or whether a trade opened or closed a position; heavy call volume is often hedging or call selling.
        </p>
        <p>
          <span className="font-medium">Media.</span> The company's headlines on Yahoo's per-company feed from the {SENTIMENT_RULE.windowDays} days before the read, scored with fixed lists of good and bad business words (the lists frozen for the Under $10 growth record). At least {SENTIMENT_RULE.minHeadlines} headlines are needed: net good words lean good, net bad words lean bad, otherwise mixed. Coverage compares the headlines of the last 24 hours with the stock's own average over at least {USUAL_MIN_DAYS} earlier days read. The feed carries many headlines that are not about the company (market roundups, other tickers), and the word count does not see negation or which company a word is about. {UNTESTED}
        </p>
        <p>
          <span className="font-medium">Short interest.</span> FINRA's twice-monthly report: shares sold short divided by usual daily volume (days to cover). {HEAVY_DTC} days or more reads heavily shorted, under {LIGHT_DTC} lightly. It cuts both ways: pressure from sellers, or fuel for a squeeze, so it is not part of the agreement line. <UntestedChip />
        </p>
        <p>
          <span className="font-medium">Agreement.</span> "Factors agree bullish" when options are calls-heavy and headlines lean good; "agree bearish" when options are puts-heavy and headlines lean bad; otherwise "Mixed". Whether good headlines add anything to heavy call buying is a forward test written down before any outcome ({SENTIMENT_TEST_ID}): from the {day(SENTIMENT_RULE.firstDay)} session, the top fifth with good headlines against the whole top fifth over 20 sessions, judged once at {SENTIMENT_RULE.decideAt} counted sessions or on {day(SENTIMENT_RULE.endDay)}.{" "}
          {f ? `${f.note} ${whole(f.written)} sessions written, ${whole(f.counted)} counted so far.` : "Nothing written yet."}
        </p>
        <p className="text-muted">Not advice: no buy, sell or size is implied by any factor.</p>
      </div>
    </Fold>
  );
}

const agreeTone = (a: SentimentRow["agreement"]) => (a === "Factors agree bullish" ? "↑" : a === "Factors agree bearish" ? "↓" : "");

/** A compact cell for list rows. Muted always: the agreement is untested. */
export function SentimentCell({ row }: { row: SentimentRow | null | undefined }) {
  if (!row) return <span className="text-xs text-muted">–</span>;
  const title = [
    `Options: ${row.options.label}${row.options.pct != null ? ` (${nth(row.options.pct)}, ${pc(row.options.share)} calls on ${day(row.options.day)})` : row.options.why ? ` (${row.options.why})` : ""}. ${row.options.topFifth ? "In the tested top fifth." : ""}`,
    `Media: ${row.media.tone}${row.media.count != null ? ` (${row.media.count} headlines, net ${row.media.net})` : ""}; ${row.media.attention}. Untested.`,
    `Short interest: ${row.short.label}${row.short.daysToCover != null ? ` (${row.short.daysToCover.toFixed(1)} days to cover)` : ""}. Untested.`,
    `${row.agreement}. ${TWO_FACTORS} Not advice.`,
  ].join(" ");
  const arrow = agreeTone(row.agreement);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs" title={title}>
      <span>{cellText(row)}</span>
      {arrow && <Pill tone="muted">agree {arrow}</Pill>}
    </span>
  );
}

/** Loads the factors for a list once per set of symbols; undefined while loading, null if it failed. */
export function useSentimentBadges(symbols: string[]): SentimentSet | null | undefined {
  const fetchSet = useServerFn(loadSentimentBadgeSet);
  const key = useMemo(() => [...new Set(symbols.map((s) => s.toUpperCase()))].sort().slice(0, 300).join(","), [symbols]);
  const [got, setGot] = useState<SentimentSet | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setGot(undefined);
    if (!key) {
      setGot(null);
      return;
    }
    fetchSet({ data: { symbols: key.split(",") } })
      .then((v) => alive && setGot(v))
      .catch(() => alive && setGot(null));
    return () => {
      alive = false;
    };
  }, [fetchSet, key]);
  return got;
}

function Factor({ name, value, detail, status }: { name: string; value: string; detail: string; status: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs uppercase tracking-wider text-muted">{name}</p>
      <p className="mt-0.5 text-base font-semibold">{value}</p>
      <p className="mt-0.5 text-xs">{detail}</p>
      <p className="mt-1 text-[11px] text-muted">{status}</p>
    </div>
  );
}

/** The stock page's card. */
export function SentimentCard({ symbol }: { symbol: string }) {
  const fetchView = useServerFn(loadSentimentCardView);
  const [view, setView] = useState<SentimentCardView | null | undefined>(undefined);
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
  const row = view?.row;
  return (
    <section className="mb-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Sentiment</h2>
        {row && <span className="text-sm font-medium">{row.agreement === "–" ? "Not enough to compare" : row.agreement}</span>}
      </div>
      <p className="mt-1 text-xs text-muted">{TWO_FACTORS}</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the factors…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The sentiment factors did not load.</p>}
      {view && row && (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Factor
              name="Options"
              value={row.options.label}
              detail={row.options.pct != null ? `${pc(row.options.share)} calls (${whole(row.options.calls)} calls, ${whole(row.options.puts)} puts) on ${day(row.options.day)}: ${nth(row.options.pct)} of ${whole(view.ranked)} stocks that day. ${row.options.topFifth ? "In the top fifth, the group tested on history." : "Not in the tested top fifth."}` : (row.options.why ?? "–")}
              status={row.options.topFifth ? optionsStatus(view.evidence.options) : `${optionsStatus(view.evidence.options)} Only the top fifth was tested as a signal.`}
            />
            <Factor
              name="Media"
              value={row.media.tone === "–" ? "–" : `${row.media.tone}${row.media.attention !== "–" ? `, ${row.media.attention}` : ""}`}
              detail={row.media.count != null ? `${row.media.count} headlines in ${SENTIMENT_RULE.windowDays} days (${row.media.positive} with more good words, ${row.media.negative} with more bad). Last 24 hours: ${whole(row.media.n24)}${row.media.usual24 != null ? ` against a usual ${row.media.usual24.toFixed(1)}` : `; its usual needs ${USUAL_MIN_DAYS} days read (${row.media.usualDays} so far)`}.` : (row.media.why ?? "–")}
              status={UNTESTED}
            />
            <Factor
              name="Short interest"
              value={row.short.label}
              detail={row.short.daysToCover != null ? `${row.short.daysToCover.toFixed(1)} days to cover, FINRA report of ${day(row.short.date)}${ok(row.short.change) ? `; shares short ${signedPct(row.short.change)} since the report before` : ""}.` : "No FINRA reading stored."}
              status={UNTESTED}
            />
          </div>
          <OptionsChainReadings symbol={symbol} />
          {row.media.readAt && (
            <p className="mt-2 text-xs text-muted">
              Headlines <ReadAt at={row.media.readAt} every="12 hours" />
              {view.readNote ? ` · ${view.readNote}` : ""}
            </p>
          )}
          {view.headlines.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {view.headlines.map((h) => (
                <li key={h.url} className="flex gap-2">
                  <span className={`w-6 shrink-0 text-right font-mono ${h.score > 0 ? "text-up" : h.score < 0 ? "text-down" : "text-muted"}`} title="Good words minus bad words in this headline">
                    {h.score > 0 ? `+${h.score}` : h.score}
                  </span>
                  <a href={h.url} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate hover:underline" title={h.title}>
                    {h.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {(view.v2 || view.accel) && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {view.v2 && (
                <Factor
                  name="Headline tone v2"
                  value={view.v2.label}
                  detail={view.v2.count ? `Mean ${ok(view.v2.mean) ? signedFixed(view.v2.mean, 2) : "–"} per headline over ${view.v2.count} distinct headlines (${view.v2.good} good, ${view.v2.bad} bad${view.v2.duplicates ? `; ${view.v2.duplicates} syndicated copies counted once` : ""}). Reads negation ("fails to beat" is bad). Hover a headline below for its words.` : "No headline in the window."}
                  status={`${view.v2Tallies?.tone ? `${view.v2Tallies.tone.note} ` : ""}${UNTESTED}`}
                />
              )}
              {view.accel && (
                <Factor
                  name="Attention acceleration"
                  value={view.accel.label}
                  detail={ok(view.accel.z) ? `Today ${whole(view.accel.today)} headlines against a usual ${view.accel.usual?.toFixed(1)} (z ${view.accel.z.toFixed(1)}); last 5 days read ${ok(view.accel.trend5) ? signedFixed(view.accel.trend5, 1) : "–"} against usual. Acceleration, not level.` : (view.accel.why ?? "–")}
                  status={`${view.v2Tallies?.accel ? `${view.v2Tallies.accel.note} ` : ""}${UNTESTED}`}
                />
              )}
            </div>
          )}
          {view.v2 && view.v2.headlines.length > 0 && (
            <Fold summary="Tone v2 by headline" hint="matched words on hover" className="mt-2" inset>
              <ul className="space-y-1 text-xs">
                {view.v2.headlines.map((h) => (
                  <li key={h.url + h.title} className="flex gap-2" title={matchText(h.matches)}>
                    <span className={`w-6 shrink-0 text-right font-mono ${h.score > 0 ? "text-up" : h.score < 0 ? "text-down" : "text-muted"}`}>{h.score > 0 ? `+${h.score}` : h.score}</span>
                    <a href={h.url} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate hover:underline">{h.title}</a>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
          <SentimentMethod evidence={view.evidence} />
        </>
      )}
    </section>
  );
}

/** The Options tab's list: most calls-heavy with good headlines, most puts-heavy with bad headlines. */
export function SentimentToday() {
  const fetchView = useServerFn(loadSentimentTodayView);
  const [view, setView] = useState<SentimentTodayView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const t = view?.today ?? null;
  const List = ({ title, rows, empty }: { title: string; rows: NonNullable<typeof t>["bullish"]; empty: string }) => (
    // min-w-0 and its own scroller: a grid item is as wide as its table otherwise, and pushed a phone's page sideways.
    <div className="min-w-0 overflow-x-auto">
      <p className="text-sm font-medium">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-1 text-xs text-muted">{empty}</p>
      ) : (
        <table className="mt-1 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">Stock</th>
              <th className="py-1 pr-2 text-right font-normal">Calls</th>
              <th className="py-1 pr-2 text-right font-normal">Rank that day</th>
              <th className="py-1 text-right font-normal">Headlines (net)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.symbol} className="border-t border-border" title={`${whole(r.calls)} calls, ${whole(r.puts)} puts. Media ${r.tone}; ${r.attention}. Headlines read ${r.readAt ?? "–"}.`}>
                <td className="max-w-[12rem] truncate py-1 pr-2">
                  <span className="font-mono font-medium">{r.symbol}</span> <span className="text-muted">{r.name ?? ""}</span>
                </td>
                <td className="py-1 pr-2 text-right font-mono">{pc(r.share)}</td>
                <td className="py-1 pr-2 text-right font-mono">{nth(r.pct)}</td>
                <td className="py-1 text-right font-mono">
                  {whole(r.count)} ({ok(r.net) && r.net > 0 ? `+${r.net}` : whole(r.net)})
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Sentiment today</h2>
      <p className="mt-1 text-xs text-muted">{TWO_FACTORS} Where options and headlines point the same way on the newest OCC day. Not advice.</p>
      {view === undefined && <p className="mt-2 min-h-[100dvh] text-sm text-muted">Reading the lists…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The sentiment lists did not load.</p>}
      {view && !t && <p className="mt-2 text-sm text-muted">Not built yet: the collector builds these lists after OCC's file for a session is stored.</p>}
      {t && (
        <>
          <p className="mt-2 text-xs text-muted">
            OCC day {day(t.day)}: {whole(t.ranked)} stocks ranked; headlines read for {whole(t.readTop)} of the {whole(t.top)} calls-heavy (top fifth) and {whole(t.readBottom)} puts-heavy. <ReadAt at={t.builtAt} every="1 day" />
          </p>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <List title="Calls-heavy, headlines leaning good" rows={t.bullish} empty="None read so far." />
            <List title="Puts-heavy, headlines leaning bad" rows={t.bearish} empty="None read so far." />
          </div>
        </>
      )}
      {view && <SentimentMethod evidence={view.evidence} />}
    </section>
  );
}
