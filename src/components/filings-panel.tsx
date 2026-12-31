import { SecHoldNote } from "@/components/source-hold";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { StockNumbers } from "@/components/company-numbers";
import { StockSigns } from "@/components/company-signs";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { acceptedWords, clockWords, isToday } from "@/lib/filings/search";
import { loadFilingsPanel, type FilingsView } from "@/lib/filings/filings.functions";

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined, d = 0) => (ok(x) ? `${(x * 100).toFixed(d)}%` : DASH);
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH);

/** The register's verdict as a badge: "untested" until its registered test is judged. */
function TestBadge({ verdict }: { verdict: string | undefined }) {
  const v = verdict ?? "not yet run";
  if (v === "passed") return <Pill tone="accent" dot>Tested: passed</Pill>;
  if (v === "passed in part") return <Pill tone="accent" dot>Tested: passed in part</Pill>;
  if (v === "did not pass") return <Pill tone="muted">Tested: no edge</Pill>;
  if (v === "too few to tell") return <Pill tone="muted">Tested: too few to tell</Pill>;
  return <Pill tone="muted" title="Written down as a test before any result; not judged yet">Untested</Pill>;
}

function ext(url: string | null, text: string) {
  return url ? (
    <a href={url} target="_blank" rel="noreferrer noopener" className="underline decoration-dotted underline-offset-2">
      {text}
    </a>
  ) : (
    <>{text}</>
  );
}

/**
 * "What the filings say": the company's own 10-K, 10-Q and results releases read for the registered readings. Facts in
 * plain words, each with its test's badge; nothing here is a forecast or advice.
 */
export function FilingsPanel({ symbol }: { symbol: string }) {
  const fetchView = useServerFn(loadFilingsPanel);
  const [state, setState] = useState<{ symbol: string; view: FilingsView | null } | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView({ data: { symbol } })
      .then((v) => alive && setState({ symbol, view: v }))
      .catch(() => alive && setState({ symbol, view: null }));
    return () => {
      alive = false;
    };
  }, [fetchView, symbol]);
  const view = state && state.symbol === symbol ? state.view : undefined;
  const m = view?.measures;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">What the filings say</h2>
        <Pill tone="muted">Facts, not a forecast</Pill>
      </div>
      <p className="mt-1 text-xs text-muted">Read from the company's own annual (10-K) and quarterly (10-Q) reports and results releases filed with the SEC. Each reading is being tested before the site leans on it.<SecHoldNote /></p>
      <StockNumbers symbol={symbol} />
      <StockSigns symbol={symbol} />
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the filings…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The filings did not load.</p>}
      {view && view.newest.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold">Newest papers</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {view.newest.map((p) => (
              <li key={p.accession}>
                {p.acceptedAt && isToday(p, Date.now()) ? <><Pill tone="accent">Today</Pill> <span className="font-mono">{clockWords(p.acceptedAt)}</span></> : <span className="font-mono text-muted">{acceptedWords(p.acceptedAt, p.filed)}</span>} · {ext(p.url, `${p.what} (${p.form})`)}
                {p.waiting ? <span className="text-xs text-muted"> · not read here yet</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      {view && view.note && <p className="mt-2 text-sm text-muted">{view.note}</p>}
      {view && view.status === "ok" && (
        <div className="mt-3 space-y-4">
          {view.papers.map((p) => (
            <div key={p.accession}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  Latest {p.form} {ext(p.url, `(filed ${day(p.filed)})`)}
                </h3>
                <TestBadge verdict={view.verdicts.similarity} />
              </div>
              {ok(p.simDoc) ? (
                <p className="mt-1 text-sm">
                  {pct(1 - p.simDoc)} of its sentences are new or reworded against the same report a year earlier
                  {ok(p.typicalDoc) && p.typicalN >= 30 ? ` (the typical company's: ${pct(1 - p.typicalDoc)}, from ${p.typicalN.toLocaleString("en-US")} reports filed in the year before it)` : ""}.
                  {ok(p.simRf) ? ` Risk factors alone: ${pct(1 - p.simRf)} new or reworded.` : ""}
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted">No report a year earlier on file to compare with.</p>
              )}
              {p.changes.filter((c) => c.added.length || c.removed.length).map((c) => (
                <Fold key={c.section} summary={<span className="text-sm">{c.label}: {ok(c.shareNew) ? `${pct(c.shareNew)} of sentences new` : "what changed"}</span>} className="mt-2">
                  {c.added.length > 0 && (
                    <>
                      <p className="mt-1 text-xs text-muted">Added this year</p>
                      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{c.added.map((s, i) => <li key={i}>{s}</li>)}</ul>
                    </>
                  )}
                  {c.removed.length > 0 && (
                    <>
                      <p className="mt-2 text-xs text-muted">No longer said</p>
                      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">{c.removed.map((s, i) => <li key={i}>{s}</li>)}</ul>
                    </>
                  )}
                </Fold>
              ))}
            </div>
          ))}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Warnings in the last three years</h3>
              <TestBadge verdict={view.verdicts.flags} />
            </div>
            {view.events.length === 0 ? (
              <p className="mt-1 text-sm text-muted">None of the five registered warnings (going-concern doubt, material weakness, restatement notice, late filing, auditor resignation).</p>
            ) : (
              <ul className="mt-1 space-y-1 text-sm">
                {view.events.map((e, i) => (
                  <li key={i}>
                    <span className="font-medium">{e.label}</span> · {ext(e.url, day(e.filed))}
                    {e.quote && <span className="block text-xs text-muted">"{e.quote}"</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {view.guidance && (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">Latest results release {ext(view.guidance.url, `(${day(view.guidance.filed)})`)}</h3>
                <TestBadge verdict={view.verdicts.guidance} />
              </div>
              {/* earn1: the rule that sorts a forecast into raised, kept or cut has not had its accuracy check (300 releases read by hand), so its word is not shown; the release's own sentence is. */}
              {view.guidance.sentence ? <p className="mt-1 text-sm">What it says about its forecast: &ldquo;{view.guidance.sentence}&rdquo;</p> : <p className="mt-1 text-sm text-muted">No sentence about a changed or repeated forecast was found in it.</p>}
            </div>
          )}
          {m && m.asOf && (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">From the filed figures (as of {day(m.asOf)})</h3>
                <TestBadge verdict={view.verdicts.measures} />
              </div>
              <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <div><dt className="text-xs text-muted">Share count, 12 months</dt><dd className="font-mono">{ok(m.share_chg_12m) ? `${m.share_chg_12m >= 0 ? "+" : ""}${pct(Math.exp(m.share_chg_12m) - 1, 1)}` : DASH}</dd></div>
                <div><dt className="text-xs text-muted">Cash runway</dt><dd className="font-mono">{ok(m.runway_months) ? `${m.runway_months.toFixed(0)} months` : DASH}</dd></div>
                <div><dt className="text-xs text-muted">Accruals (of assets)</dt><dd className="font-mono">{pct(m.accruals, 1)}</dd></div>
                <div><dt className="text-xs text-muted">Gross profit / assets</dt><dd className="font-mono">{pct(m.gross_prof, 1)}</dd></div>
                <div><dt className="text-xs text-muted">Asset growth, 12 months</dt><dd className="font-mono">{pct(m.asset_growth, 1)}</dd></div>
                <div><dt className="text-xs text-muted">F-score (0-9)</dt><dd className="font-mono">{ok(m.fscore) ? m.fscore : DASH}</dd></div>
              </dl>
              <p className="mt-1 text-xs text-muted">Cash runway is cash and short-term investments over the last year's operating cash burn; shown only when the business burns cash.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
