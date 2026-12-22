// The market-wide sentiment dashboard (owner 2026-12-07): one card per gauge, each with its own source, read time,
// percentile against its own history, a history chart so extremes can be seen, and its own test verdict. Gauges are
// never added together. Display only: nothing here feeds a pick, a score or a list. Not advice.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { ReadAt } from "@/components/ui/read-at";
import { pctPlace } from "@/lib/ordinal";
import { GAUGES_TEST_ID, type GaugeReading, type SourceRow } from "@/lib/sentiment-gauges";
import { ACCEL_ID } from "@/lib/attention-accel";
import { loadSentimentDashboardView, type SentimentDashboard } from "@/lib/sentiment-gauges.functions";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};
const fmt = (g: Pick<GaugeReading, "unit">, x: number | null | undefined) => (!ok(x) ? "–" : g.unit === "ratio" ? x.toFixed(2) : g.unit === "percent" ? `${x.toFixed(1)}%` : x.toFixed(g.unit === "score" ? 0 : 1));
const zoneTone = (z: GaugeReading["zone"]) => (z === "extreme fear" || z === "fear" ? "down" : z === "extreme greed" || z === "greed" ? "up" : "muted");
const statusTone: Record<SourceRow["status"], string> = { green: "text-up", amber: "text-primary", red: "text-down", grey: "text-muted" };

function History({ g }: { g: GaugeReading }) {
  const data = g.history.map(([d, v]) => ({ t: Date.parse(d.length === 7 ? `${d}-15T00:00:00Z` : `${d}T00:00:00Z`), v }));
  if (data.length < 2) return <p className="mt-2 text-[11px] text-muted">Not enough kept history to draw.</p>;
  const sorted = [...data.map((x) => x.v)].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
  const lo = q(0.1), hi = q(0.9);
  return (
    <div className="mt-2 h-20" aria-label={`${g.name} history`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 2, right: 2, bottom: 0, left: 0 }}>
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} hide />
          <YAxis width={34} domain={["auto", "auto"]} tick={{ fontSize: 9, fill: "var(--color-muted)" }} tickFormatter={(x: number) => fmt(g, x)} />
          {/* The shown history's own top and bottom tenths, shaded: where its extremes sit. */}
          <ReferenceArea y1={hi} y2={sorted[sorted.length - 1]} fill="var(--color-muted)" fillOpacity={0.12} ifOverflow="hidden" />
          <ReferenceArea y1={sorted[0]} y2={lo} fill="var(--color-muted)" fillOpacity={0.12} ifOverflow="hidden" />
          <Tooltip formatter={(x: number) => [fmt(g, x), g.name]} labelFormatter={(x: number) => day(new Date(x).toISOString())} contentStyle={{ fontSize: 11 }} />
          <Line dataKey="v" stroke="var(--color-primary)" dot={false} strokeWidth={1.3} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function GaugeCard({ g }: { g: GaugeReading }) {
  return (
    <div className="min-w-0 rounded-lg border border-border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-xs uppercase tracking-wider text-muted" title={g.what}>{g.name}</p>
        {g.zone !== "–" && <Pill tone={zoneTone(g.zone)}>{g.zone}</Pill>}
      </div>
      <p className="mt-0.5 text-lg font-semibold">{fmt(g, g.value)}</p>
      <p className="text-xs">
        {ok(g.pct) ? `${pctPlace(g.pct)} percentile of its last ${g.historyN.toLocaleString("en-US")} readings` : "Percentile –"} · as of {g.asOf ? (g.asOf.length === 7 ? g.asOf : day(g.asOf)) : "–"}
      </p>
      <History g={g} />
      <p className="mt-1 text-[11px] text-muted">{g.verdict.line}</p>
      <p className="mt-1 text-[11px] text-muted">
        <a href={g.page} target="_blank" rel="noreferrer noopener" className="hover:text-primary hover:underline">{g.source}</a>
        {g.readAt ? <> · <ReadAt at={g.readAt} every={g.unit === "percent" || g.id === "umich" ? "1 day" : ["vix", "vix-term", "vix9d-ratio", "skew", "vvix"].includes(g.id) ? "90 min" : "6 hours"} /></> : null}
        {g.note ? ` · ${g.note}` : ""}
      </p>
    </div>
  );
}

export function SentimentSourcesTable({ rows }: { rows: SourceRow[] }) {
  return (
    <div className="mt-2 min-w-0 overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Source</th>
            <th className="py-1 pr-2 font-normal">Last read</th>
            <th className="py-1 pr-2 text-right font-normal">Rows</th>
            <th className="py-1 pr-2 font-normal">Next read</th>
            <th className="py-1 pr-2 font-normal">Status</th>
            <th className="py-1 font-normal">Licence</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-border" title={r.why}>
              <td className="py-1 pr-2">{r.name} <span className="text-muted">{r.host}</span></td>
              <td className="py-1 pr-2 whitespace-nowrap">{r.lastRead ? new Date(r.lastRead).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–"}</td>
              <td className="py-1 pr-2 text-right font-mono">{ok(r.rows) ? r.rows.toLocaleString("en-US") : "–"}</td>
              <td className="py-1 pr-2 whitespace-nowrap">{r.nextRead ? new Date(r.nextRead).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–"}</td>
              <td className={`py-1 pr-2 font-medium ${statusTone[r.status]}`}>{r.status}</td>
              <td className="py-1 text-muted">{r.licence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The dashboard: Options tab (full) and Today (compact: the gauges only). */
export function SentimentGauges({ compact = false }: { compact?: boolean }) {
  const fetchView = useServerFn(loadSentimentDashboardView);
  const [view, setView] = useState<SentimentDashboard | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const gauges = view?.gauges ?? [];
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Market sentiment gauges</h2>
      <p className="mt-1 text-xs text-muted">Each source on its own, ranked against its own history (top and bottom tenths are extremes). They are not added into one score: none of them has passed as a blend. Not advice.</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the gauges…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The sentiment gauges did not load.</p>}
      {view && (
        <>
          <div className={`mt-3 grid gap-2 ${compact ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-3"}`}>
            {(compact ? gauges.filter((g) => g.value != null).slice(0, 6) : gauges).map((g) => (
              <GaugeCard key={g.id} g={g} />
            ))}
          </div>
          {!compact && view.breadth && (
            <div className="mt-3 rounded-lg border border-border p-3 text-xs">
              <p className="uppercase tracking-wider text-muted">Breadth (the site's stored stocks)</p>
              <p className="mt-0.5">
                {ok(view.breadth.above50) ? `${Math.round(view.breadth.above50 * 100)}% above their 50-day average` : "Share above 50-day –"} · {view.breadth.highs.toLocaleString("en-US")} new 52-week highs, {view.breadth.lows.toLocaleString("en-US")} new lows (of {view.breadth.counted52.toLocaleString("en-US")}) · session {day(view.breadth.day)}
              </p>
              <p className="mt-1 text-[11px] text-muted">Kept one reading a day from 2026-12-07 ({view.breadth.history.length} so far); no survivor-free history to test it on. Untested — shown as context, not used in any score.</p>
            </div>
          )}
          {!compact && view.extras.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {view.extras.map((x) => (
                <div key={x.id} className="rounded-lg border border-border p-3 text-xs">
                  <p className="uppercase tracking-wider text-muted">{x.name}</p>
                  <p className="mt-0.5 text-base font-semibold">{x.value}</p>
                  <p>{x.detail}</p>
                  <p className="mt-1 text-[11px] text-muted"><a href={x.page} target="_blank" rel="noreferrer noopener" className="hover:underline">{x.source}</a> · as of {day(x.asOf)} · {x.status}</p>
                </div>
              ))}
            </div>
          )}
          {!compact && view.attention.length > 0 && (
            <Fold summary="Social attention" hint="Mastodon tag counts and their acceleration" className="mt-3" inset>
              <p className="text-xs text-muted">Public posts in the last 24 hours on mastodon.social under each tag (counts only; no post is stored), against the tag's own usual. Accelerating: at least 2 standard deviations above its usual and rising over 5 days. Mastodon is a small, tech-leaning crowd. Untested — shown as context, not used in any score.</p>
              <table className="mt-2 w-full text-left text-xs">
                <tbody>
                  {view.attention.map((a) => (
                    <tr key={a.tag} className="border-t border-border">
                      <th scope="row" className="py-1 pr-2 text-left font-mono font-normal">#{a.tag}</th>
                      <td className="py-1 pr-2 text-right font-mono">{a.n24}{a.capped ? "+" : ""}</td>
                      <td className="py-1 pr-2">{a.accel.label}</td>
                      <td className="py-1 text-muted">{ok(a.accel.z) ? `z ${a.accel.z.toFixed(1)}, usual ${a.accel.usual?.toFixed(1)}` : (a.accel.why ?? "–")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Fold>
          )}
          {!compact && (
            <Fold summary="Sentiment sources" hint="what is read, when, and what was refused" className="mt-3" inset>
              <SentimentSourcesTable rows={view.sources} />
              <ul className="mt-3 space-y-1 text-xs">
                {view.decisions.map((d) => (
                  <li key={d.name}><span className="font-medium">{d.name}</span>: {d.outcome}. <span className="text-muted">{d.note}</span></li>
                ))}
              </ul>
            </Fold>
          )}
          {!compact && (
            <Fold summary="How the gauges are read" hint="and what history says" className="mt-3" inset>
              <div className="space-y-2 text-xs">
                <p>Each gauge's newest value is ranked against its own earlier readings (daily gauges: up to the last 756 sessions; monthly: the last 120 months). The top and bottom tenths are called extreme fear or extreme greed, depending on which end of that gauge means fear; the next fifteen percent either side, fear or greed.</p>
                <p>History test {GAUGES_TEST_ID}, written down before any return was looked at: after an extreme reading, did SPY (bitcoin for the crypto gauge) do better or worse over the next 20 and 60 sessions than after any reading of the same gauge? 36 cells were judged with a shifted-calendar placebo; a cell passes at p ≤ 0.01 with both halves of its history agreeing. {view.results ? view.results.headline : "Not run yet."}</p>
                {view.results?.deviations.map((d) => <p key={d} className="text-muted">Note: {d}</p>)}
                <p>Put/call starts in December 2024 (the OCC files kept here), too short for most cells; breadth and the social counts have no history here and are kept daily from now on. Attention acceleration on stocks is a forward record ({ACCEL_ID}).</p>
                <p className="text-muted">Not advice: no buy, sell or size is implied by any gauge.</p>
              </div>
            </Fold>
          )}
          <p className="mt-2 text-[11px] text-muted">Built <ReadAt at={view.at} every="page view" /></p>
        </>
      )}
    </section>
  );
}
