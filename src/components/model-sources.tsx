// "Data behind the models" (What works page, 2026-12-07): every source on the owner's list of free market-data
// sources, what it feeds, when it was last read, and each feature family's registered test, in plain words first.
// Display only; nothing here is a call. Built from the catalogue (model-features.ts), the generated results file
// (model-sources-results.ts) and the store (the SEC history test's progress, the new feeds' last read).
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FEATURES, SOURCES, SEC_HISTORY_ID, SURVIVORS_ONLY, type FeatureEntry, type SourceEntry } from "@/lib/model-features";
import { modelSourcesResults, type YearlyFeatureResult } from "@/lib/model-sources-results";
import { loadModelSources, type ModelSourcesLoad, type ModelSourcesStatus } from "@/lib/model-sources.functions";
import { fmtSignedPct } from "@/components/ui/format";

const dash = "–";
const pctOr = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, dash);
const when = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace("T", " ") + " UTC" : dash);

type Trust = { word: string; detail: string; tone: "pass" | "fail" | "wait" | "none" };

const YEARLY: Record<string, YearlyFeatureResult> = Object.fromEntries(
  [...modelSourcesResults.worldBankFx.features, ...modelSourcesResults.owidCommodities.features].map((f) => [f.key, f]),
);

const SEC_RULE: Record<string, string> = { "sec-revenue-growth": "revenueGrowth", "sec-revenue-fall": "revenueFall", "sec-no-burn": "noBurn", "sec-short-runway": "shortRunway", "sec-share-growth": "shareGrowth" };

/** How far to trust one feature, in plain words, from its own registered test only. */
export function trustOf(f: FeatureEntry, status: ModelSourcesStatus | null): Trust {
  const y = YEARLY[f.id];
  if (y) {
    const nums = `${y.periods} years, ${pctOr(y.mean)} a year after cost on average (t ${y.t ?? dash})`;
    if (y.verdict === "passed") return { word: "Passed its test", detail: nums, tone: "pass" };
    if (y.verdict === "too few to tell") return { word: "Too few years to tell", detail: nums, tone: "none" };
    return { word: "Tested: cannot tell up from down", detail: `${nums}. Not used by any model; shown as context.`, tone: "fail" };
  }
  if (f.registerId === SEC_HISTORY_ID) {
    const r = status?.sec.results?.rules.find((x) => x.key === SEC_RULE[f.id]);
    if (r) {
      const h = r.horizons.find((x) => x.h === 20) ?? r.horizons[0];
      const nums = `${h?.dates ?? 0} month-ends, ${pctOr(h?.net)} after cost at 20 sessions (t ${h?.tNet == null ? dash : h.tNet.toFixed(1)}). ${SURVIVORS_ONLY}`;
      if (r.verdict === "passed") return { word: "Passed its test", detail: nums, tone: "pass" };
      if (r.verdict === "passed in part") return { word: "A real lean, too small to trade", detail: nums, tone: "fail" };
      if (r.verdict === "points the other way") return { word: "Tested: went the other way", detail: nums, tone: "fail" };
      if (r.verdict === "too few to tell") return { word: "Too few to tell", detail: nums, tone: "none" };
      return { word: "Tested: cannot tell up from down", detail: nums, tone: "fail" };
    }
    const s = status?.sec;
    return { word: "Being tested", detail: s ? `${s.covered.toLocaleString("en-US")} of ${s.universe.toLocaleString("en-US")} companies gathered so far; judged once at 1,000.` : "The server is gathering the companies' filings; judged once at 1,000 companies.", tone: "wait" };
  }
  if (f.source === "fred") return { word: "Scored before, as market-wide context", detail: "Each state was scored against every sector on the Macro tab; on the Drivers card these never count for one stock.", tone: "none" };
  return { word: "Untested", detail: "No test registered.", tone: "none" };
}

function freshness(s: SourceEntry, status: ModelSourcesStatus | null): string {
  const key = s.id === "worldbank" ? "feed:model-worldbank" : s.id === "owid" ? "feed:model-owid" : s.id === "sec" ? "feed:sec-history" : null;
  if (!key) return s.status === "read" ? s.cadence : dash;
  return status ? when(status.feeds[key]) : dash;
}

const tone = (t: Trust["tone"]) => (t === "pass" ? "text-up" : t === "fail" ? "text-down" : "text-muted");

export function useModelSources(): ModelSourcesLoad | null | undefined {
  const fetchIt = useServerFn(loadModelSources);
  const [load, setLoad] = useState<ModelSourcesLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchIt()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchIt]);
  return load;
}

export function ModelSourcesSection() {
  const load = useModelSources();
  const status = load?.status ?? null;
  const trusts = FEATURES.map((f) => ({ f, t: trustOf(f, status) }));
  const passed = trusts.filter((x) => x.t.tone === "pass");
  const read = SOURCES.filter((s) => s.status === "read" || s.status === "read on the server");
  const decisions = SOURCES.filter((s) => s.status === "owner decision" || s.status === "skipped");
  const refused = SOURCES.filter((s) => s.status === "refused");
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Data behind the models: do these sources say whether a price goes up or down?</h2>
        <p className="mt-1 text-sm">
          {passed.length
            ? `${passed.length} of ${FEATURES.length} features from these sources passed a registered test: ${passed.map((x) => x.f.label).join("; ")}.`
            : "Not yet. None of the new features passed its test: after them, prices went up about as often as they went down. They are shown as context only, and no model uses them."}
        </p>
        <p className="mt-1 text-xs text-muted">
          Sources read: {read.map((s) => s.name).join(", ")}. Each test was written down before its outcome was looked at; the world-figure tests use one year per decision, so they have little power.
        </p>
      </div>
      <div className="overflow-x-auto px-4 py-3">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3 font-normal">What it is</th>
              <th className="py-1 pr-3 font-normal" title="Whether this feature told up from down in its own registered test">Up or down? How far to trust it</th>
              <th className="py-1 pr-3 font-normal" title="Which of the site's models could use it if it passes">Could feed</th>
              <th className="py-1 font-normal" title="Point-in-time: a figure is used only from the day it was published">Usable from</th>
            </tr>
          </thead>
          <tbody>
            {trusts.map(({ f, t }) => (
              <tr key={f.id} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">{f.label}<div className="text-xs text-muted">{SOURCES.find((s) => s.id === f.source)?.name ?? f.source}</div></td>
                <td className="py-1.5 pr-3"><span className={tone(t.tone)}>{t.word}</span><div className="text-xs text-muted">{t.detail}</div></td>
                <td className="py-1.5 pr-3 text-xs">{f.feeds.join(", ")}</td>
                <td className="py-1.5 text-xs text-muted">{f.releaseLag}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border px-4 py-3">
        <h3 className="text-xs font-medium">Every source on the list</h3>
        <div className="overflow-x-auto">
          <table className="mt-1 w-full text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Source</th>
                <th className="py-1 pr-3 font-normal">Status</th>
                <th className="py-1 pr-3 font-normal" title="When the site last read it (UTC), or how often it reads it">Last read</th>
                <th className="py-1 font-normal">What it gives the models</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map((s) => (
                <tr key={s.id} className="border-t border-border align-top">
                  <td className="py-1 pr-3">{s.name}{s.host ? <div className="text-muted">{s.host}</div> : null}</td>
                  <td className="py-1 pr-3">{s.status}</td>
                  <td className="py-1 pr-3 text-muted">{freshness(s, status)}</td>
                  <td className="py-1">{s.gives}<div className="text-muted">{s.terms}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {load && load.unavailable ? <p className="mt-2 text-xs text-muted">Store not reachable here ({load.unavailable}); last-read times show {dash}.</p> : null}
      </div>
      <p className="border-t border-border px-4 py-3 text-xs text-muted">
        Waiting on the owner: {decisions.map((s) => s.name).join(", ")}. Not contacted: {refused.map((s) => s.name).join(", ")}. Oil and gas figures: Energy Institute Statistical Review of World Energy, via Our World in Data (CC BY 4.0); country figures: World Bank (CC BY 4.0). Results generated {modelSourcesResults.generatedAt.slice(0, 10)}.
      </p>
    </section>
  );
}
