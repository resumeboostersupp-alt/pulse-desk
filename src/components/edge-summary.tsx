// "What actually works": the edge ledger in one section (edge audit 2026-12-08). Every row, figure and verdict is read
// from src/lib/edge-ledger-results.ts (scripts/edge-ledger.mjs over the results files); this component types none.
// The registered verdicts are shown beside the edge verdicts and are never changed by them. No advice, no sizing.
import { edgeLedger } from "@/lib/edge-ledger-results";
import { audit20RegisterFdr as R } from "@/lib/audit21/register-fdr-results";
import { EDGE_VERDICTS, EDGE_WORD, type EdgeVerdict } from "@/lib/edge-ledger";
import { TestLink } from "@/components/ui/site-link";
import { Fold } from "@/components/ui/fold";

const HEADS: Record<EdgeVerdict, { title: string; note: string }> = {
  "real edge after costs": { title: "Real edge after costs", note: "Beat its baseline after realistic costs, in recent years, and survived the register-wide false-discovery check." },
  "edge before costs only": { title: "Edge before costs only", note: "A gap that trading costs take away. Shown as context, never as a pick." },
  "not yet testable": { title: "Not yet shown", note: "Too few independent events, a survivors-only history, or a forward record still filling in. Treat as unproven." },
  "no edge": { title: "No edge: ignore for trading", note: "Tested, and no advantage over the obvious baseline after costs (the market's own price, the average stock, SPY or always holding)." },
};

/** Register tests whose family cells are hit rates of big moves (not returns), so a survivor there is not a return edge. */
const HIT_RATE_TESTS = new Set(["2026-12-02-cheap-stock-jump", "2026-12-05-breakout-rules-history"]);

export function EdgeSummary() {
  const L = edgeLedger;
  const real = L.rows.filter((r) => r.verdict === "real edge after costs");
  const survivors = L.family.bhSurvivors;
  return (
    <section id="what-actually-works" className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">What actually works after costs</h2>
        <p className="mt-1 text-sm">
          {real.length
            ? `${real.length} of ${L.rows.length} things the site shows has a real edge after realistic trading costs: ${real.map((r) => r.name).join("; ")}.`
            : `None of the ${L.rows.length} things the site shows as a possible advantage has yet shown a real edge after realistic trading costs.`}{" "}
          Across {L.family.cells} return, direction and hit-rate checks in {L.family.registerIds} registered tests, {survivors.length} survive{survivors.length === 1 ? "s" : ""} a 5% false-discovery check{survivors.length ? ` (${survivors.map((s) => `part ${s.label} of ${s.registerId}${HIT_RATE_TESTS.has(s.registerId) ? ", on its hit rate of big moves, not its return after costs" : ""}`).join("; ")})` : ""}. Counted again on {R.generatedAt} across the whole register up to {R.cutoffId} (every idea tried, {R.m} parts): {R.bhSurvivors.length} survive{R.bhSurvivors.length === 1 ? "s" : ""} (<TestLink id={R.registerId}>the count</TestLink>).
        </p>
        <p className="mt-1 text-xs text-muted">
          What held up is mostly about risk and size, not direction: the scores find stocks that will swing a lot either way, and the fund rule swings less. Each line says its test's own verdict and what it showed after costs. Edge ledger of {L.generated}; costs assumed: large US stocks {pct(L.costsAssumed.largeStock)}, stocks under $10 {pct(L.costsAssumed.cheapStock)}, SPY {pct(L.costsAssumed.spy)}, futures {pct(L.costsAssumed.futures)} a round trip.
        </p>
      </div>
      <div className="divide-y divide-border">
        {EDGE_VERDICTS.map((v) => {
          const rows = L.rows.filter((r) => r.verdict === v);
          if (!rows.length) return null;
          const body = (
            <ul className="mt-2 space-y-2">
              {rows.map((r) => (
                <li key={r.id} className="text-sm">
                  <span className="font-medium">{r.name}</span>
                  <span className="text-xs text-muted"> · {r.where}</span>
                  <span className="block text-xs text-muted">
                    {r.line} Registered verdict: {r.verdictRegistered ?? "–"} (<TestLink id={r.registerIds[0]} />).
                  </span>
                </li>
              ))}
            </ul>
          );
          return (
            <div key={v} className="px-4 py-3">
              <p className="text-xs uppercase tracking-wider text-muted">
                {HEADS[v].title} · {rows.length}
              </p>
              <p className="text-xs text-muted">{HEADS[v].note}</p>
              {v === "no edge" ? <Fold summary={`${rows.length} things to ignore for trading`} hint={EDGE_WORD[v]} className="mt-1">{body}</Fold> : body}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const pct = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${(x * 100).toFixed(2).replace(/\.?0+$/, "")}%` : "–");
