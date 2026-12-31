import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExplosiveForwardBoard, type ExplosiveForwardLoad, type Tally } from "@/lib/explosive.functions";
import { againLine } from "@/lib/sig25/said";
import { explosiveCorrection, explosiveH1, explosiveH5Daily, explosiveH6, explosiveH8History } from "@/lib/explosive-results";
import type { HResult, HRow } from "@/lib/explosive-results-types";
import { LABEL_WORDS } from "@/lib/explosive-rules";
import { WARNINGS } from "@/lib/cheap-breakout";
import { HYPOTHESIS_TRADED } from "@/lib/tests3/round3e";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { fmtPct } from "@/components/ui/format";

// "Research: explosive moves": the owner's research doc's hypotheses H1-H8, each with the doc's evidence grade, the
// site's own verdict and its numbers. Every figure is read from src/lib/explosive-results.ts (generated) or the stored
// forward tallies; none is typed in. Register entries 2026-12-06-explosive-*. No buy or sell words, no sizing.

const dash = "–";
const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? dash : `${(x * 100).toFixed(d)}%`);
const signed = (x: number | null | undefined, d = 2) => (x == null || !Number.isFinite(x) ? dash : fmtPct(x, d));
const times = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? dash : `${x.toFixed(2)}x`);
const pval = (x: number | null | undefined) => (x == null ? dash : x < 0.0001 ? "<0.0001" : x.toFixed(4));

/**
 * The doc's evidence grade for each hypothesis (A: peer-reviewed / large sample; B: working paper or vendor study
 * with data and method; C: practitioner convention). `from`: "owner's notes" where the owner's notes state the grade;
 * otherwise the builder's reading of the doc's scale, to be checked against the doc. Our own verdict outranks it.
 */
const GRADES: Record<string, { grade: string; from: "owner's notes" | "builder's reading" }> = {
  H1: { grade: "A", from: "owner's notes" },
  H2: { grade: "C", from: "builder's reading" },
  H3: { grade: "A/B", from: "owner's notes" },
  H4: { grade: "B", from: "builder's reading" },
  H5: { grade: "B", from: "builder's reading" },
  H6: { grade: "A", from: "builder's reading" },
  H7: { grade: "B", from: "builder's reading" },
  H8: { grade: "C", from: "builder's reading" },
};

const DRIVERS: Array<[string, string]> = [
  ["Information shock", "News the price had not priced: results, approvals, deals. The spark in most big days."],
  ["Short squeeze", "Shorts forced to buy back into a rise. Fuel: days to cover, borrow cost."],
  ["Gamma squeeze", "Option dealers buying shares to hedge calls they sold as the price climbs. Fuel: call open interest."],
  ["Attention", "A crowd arriving at once (lists of movers, social media). Usually fades."],
  ["Thin supply", "Few shares free to trade, so a modest wave of buying moves the price far."],
  ["Leverage", "Crowded leveraged positions; in crypto, crowded longs paying funding can be flushed out."],
];

function VerdictPill({ v }: { v: string }) {
  const tone = v === "holds" ? "accent" : "muted";
  return (
    <Pill tone={tone} dot={v === "holds"}>
      {v === "holds" ? "Holds here" : v === "fails" ? "Fails here" : v === "inconclusive" ? "Inconclusive" : v}
    </Pill>
  );
}

function Grade({ h }: { h: string }) {
  const g = GRADES[h];
  return g ? <span className="text-xs text-muted" title={`Evidence grade (${g.from}). Our own test outranks it.`}>Doc grade {g.grade}{g.from === "builder's reading" ? "*" : ""}</span> : null;
}

function RowsTable({ rows, eventLabel }: { rows: HRow[]; eventLabel: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="first-frozen w-full min-w-[640px] text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="py-1 pr-3 font-medium">Group</th>
            <th className="py-1 pr-3 font-medium text-right">n</th>
            <th className="py-1 pr-3 font-medium text-right" title={eventLabel}>Hit rate</th>
            <th className="py-1 pr-3 font-medium text-right">Base</th>
            <th className="py-1 pr-3 font-medium text-right">Lift</th>
            <th className="py-1 pr-3 font-medium text-right">Recall</th>
            <th className="py-1 pr-3 font-medium text-right">Excess (t)</th>
            <th className="py-1 pr-3 font-medium text-right">Mean after costs</th>
            <th className="py-1 pr-3 font-medium text-right">Median after costs</th>
            <th className="py-1 pr-3 font-medium text-right">Worst fall</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-border">
              <td className="py-1 pr-3">{r.label}{r.anecdotal ? <span className="text-muted"> (anecdotal)</span> : null}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{r.n.toLocaleString("en-US")}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{pct(r.hitRate)}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{pct(r.baseRate)}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{times(r.lift)}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{pct(r.recall)}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{signed(r.meanExcess)}{r.t != null ? ` (${r.t.toFixed(1)})` : ""}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{signed(r.meanAfterCost)}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{signed(r.medianAfterCost)}</td>
              <td className="py-1 pr-3 tabular-nums text-right">{signed(r.worstDrawdown)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryCard({ h, r }: { h: string; r: HResult }) {
  const k = explosiveCorrection.registerIds.indexOf(r.registerId);
  return (
    <div className="space-y-2 border-t border-border px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{r.hypothesis}</span>
        <VerdictPill v={r.status === "scored" ? r.verdict : "not yet run"} />
        <Grade h={h} />
        <span className="text-xs text-muted">History test</span>
      </div>
      <p className="text-sm">{r.headline}</p>
      {h === "H6" && <p className="text-sm">{againLine("MAX")}</p>}
      {HYPOTHESIS_TRADED[h] ? <p className="text-sm">{HYPOTHESIS_TRADED[h]}</p> : null}
      <p className="text-xs text-muted">
        Flagged: {r.firing} Hit rate counts {r.event}. After costs: {r.trade}. Primary: {r.primary.label} {signed(r.primary.effect)}, p {pval(r.primary.p)}, adjusted across the four history tests {pval(k >= 0 ? explosiveCorrection.bh[k] : null)} (BH), {pval(k >= 0 ? explosiveCorrection.holm[k] : null)} (Holm). Early half {signed(r.early.effect)} ({r.early.from ?? dash} to {r.early.to ?? dash}), late half {signed(r.late.effect)} ({r.late.from ?? dash} to {r.late.to ?? dash}). {r.verdictWhy}
      </p>
      <RowsTable rows={r.table} eventLabel={r.event} />
      <Fold summary="By liquidity tier, and the figures behind it" inset>
        <div className="space-y-2 px-4 py-2">
          <RowsTable rows={r.tiers} eventLabel={r.event} />
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
            {r.facts.map((f) => (
              <li key={f.label}>{f.label}: {f.value}</li>
            ))}
            {r.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      </Fold>
    </div>
  );
}

function ForwardCard({ h, t, kind }: { h: string; t: Tally | null; kind: string }) {
  return (
    <div className="space-y-1 border-t border-border px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{t?.label ?? h}</span>
        <Pill tone="muted">{t ? (t.state === "not collecting" ? "Not measurable yet" : t.state === "decided" ? "Ready to decide" : "Filling in") : "Not loaded"}</Pill>
        <Grade h={h} />
        <span className="text-xs text-muted">{kind}</span>
      </div>
      {t ? (
        <p className="text-xs text-muted">
          {t.firings.toLocaleString("en-US")} firings{t.firings < 30 ? " (anecdotal)" : ""}: hit rate {pct(t.precision)} vs {pct(t.baseRate)} across {t.base.toLocaleString("en-US")} recorded cases; mean after costs {signed(t.meanAfterCost)}, median {signed(t.medianAfterCost)}. {t.note} No verdict until the registered count or date.
        </p>
      ) : (
        <p className="text-xs text-muted">The forward record did not load.</p>
      )}
    </div>
  );
}

export function ExplosiveResearch() {
  const fetchBoard = useServerFn(loadExplosiveForwardBoard);
  const [load, setLoad] = useState<ExplosiveForwardLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);
  const tallies = load?.view?.tallies ?? [];
  const tally = (id: string) => tallies.find((t) => t.id.includes(id)) ?? null;
  return (
    <Panel label="Research: explosive moves">
      <PanelHeader eyebrow="Research: explosive moves" title="What the owner's research doc claims, and what this site found">
        Ideas about what comes before a big move, each checked against our own records. Untested ideas are marked.
      </PanelHeader>
      <Fold summary="How this research works" hint="each idea, its grade and our test" className="mx-4 my-3 sm:mx-5" inset>
      <p className="pb-2 text-xs text-muted">Each hypothesis from the doc, its evidence grade, and our own test. Descriptive records of past and recorded moves; not forecasts, not advice, no sizing. Our test outranks the grade.</p>
      <div className="space-y-3 text-sm">
        <p>
          <span className="font-medium">Fuel, spark, confirmation.</span> The doc's model: <em>fuel</em> is a setup that makes a big move possible (days to cover, borrow, call open interest, a small float); a <em>spark</em> is a dated event (results, a filing, an index change, a lockup ending); <em>confirmation</em> is the tape (heavy volume, a gap). Setups are fuel, not timers: most never ignite.
        </p>
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
          {WARNINGS.map((w) => (
            <li key={w}>{w}</li>
          ))}
          <li>The radar on this tab is itself a list of recent movers, so the winners-list warning applies to it.</li>
        </ul>
        <Fold summary="The doc's drivers of explosive moves, and the event labels" inset>
          <div className="space-y-2 px-4 py-2 text-xs">
            <ul className="space-y-0.5">
              {DRIVERS.map(([k, v]) => (
                <li key={k}>
                  <span className="font-medium">{k}.</span> <span className="text-muted">{v}</span>
                </li>
              ))}
            </ul>
            <ul className="space-y-0.5 text-muted">
              {Object.entries(LABEL_WORDS).map(([k, v]) => (
                <li key={k}>
                  <span className="font-mono">{k}</span>: {v}
                </li>
              ))}
            </ul>
            <p className="text-muted">* A grade marked with a star is the builder's reading of the doc's A/B/C scale and should be checked against the doc; unstarred grades are from the owner's notes.</p>
          </div>
        </Fold>
      </div>
      <HistoryCard h="H1" r={explosiveH1} />
      <ForwardCard h="H2" t={tally("-h2-")} kind="Forward only (five-minute volume is recent-only on free feeds)" />
      <ForwardCard h="H3" t={tally("-h3-")} kind="Forward only (strike-level option volume has no free history); the OCC daily call-lean proxy is the separate options-lean test" />
      <ForwardCard h="H4" t={tally("-h4-")} kind="Forward only; needs open interest per strike" />
      <HistoryCard h="H5" r={explosiveH5Daily} />
      <ForwardCard h="H5" t={tally("-h5-")} kind="Forward: the five-minute version, without look-ahead" />
      <HistoryCard h="H6" r={explosiveH6} />
      <div className="space-y-1 border-t border-border px-4 py-3 text-sm sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">H7: order-flow imbalance over seconds</span>
          <Pill tone="muted">Not built</Pill>
          <Grade h="H7" />
        </div>
        <p className="text-xs text-muted">Needs full order-book feeds at seconds resolution and a server next to the exchange. No free source gives that, so it is not built and not tested here.</p>
      </div>
      <HistoryCard h="H8" r={explosiveH8History} />
      <ForwardCard h="H8" t={tally("-h8-")} kind="Forward, from the UTC day 2026-12-07" />
      <div className="border-t border-border px-4 py-3 text-xs text-muted sm:px-5">
        H9 (cheap prediction-market contracts), H10 (outcome prices that do not add to $1) and the cross-venue lead/lag tests live with the Bets tabs.
        {load === undefined ? " Reading the forward records…" : load === null ? " The forward records did not load." : load.unavailable ? ` ${load.unavailable}` : load.view ? ` Forward records: ${load.view.sessions} sessions written${load.view.skipped ? `, ${load.view.skipped} skipped` : ""}${load.view.latest ? `, newest ${load.view.latest}` : ""}; ${load.view.cryptoDays} crypto days. ${load.view.notes.join(" ")}` : ""}
        {" "}{explosiveCorrection.note}
      </div>
      </Fold>
    </Panel>
  );
}
