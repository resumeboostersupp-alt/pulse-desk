import { useEffect, useMemo, useState } from "react";
import { WideTable } from "@/components/ui/wide-table";
import { useServerFn } from "@tanstack/react-start";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { loadExplosiveV2View, type ExplosiveV2Load, type V2Card, type V2StripRow } from "@/lib/explosive-v2.functions";
import { explosiveV2Results as R } from "@/lib/explosive-v2-results";
import { ingredientTable, tableCounts, type IngredientRow } from "@/lib/explosive-ingredients-table";
import { INGREDIENT_WORDS, NOT_ADVICE, TARGETS, dash, type IngredientId, type TargetId } from "@/lib/explosive-v2";
import { explosiveLifecycleResults as LR } from "@/lib/explosive-lifecycle-results";
import { STAGE6_WORDS, type Stage6 } from "@/lib/explosive-lifecycle";
import { RESEARCH_MAP } from "@/lib/explosive-research-map";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { LiveQuote } from "@/components/ui/live-quote";
import { DaySpark } from "@/components/day-spark";
import { CatalystChip } from "@/components/catalysts";
import { SqueezeChips, useSqueezeMap } from "@/components/squeeze-watch";
import { fmtPct } from "@/components/ui/format";
import { readFailedText } from "@/lib/tabs34/read-failed";
import { V2_TRADED } from "@/lib/tests3/round3e";

// explosive-v2 on the Explosive tab (owner 2026-12-07: "upgrade how we can identify assets and stocks that are about to
// explode"). Register entries 2026-12-07-explosive-v2-history (verdicts below, read from the generated results file)
// and 2026-12-07-explosive-v2-forward (the weekly list and its tally, read from the database). v1 (the frozen exploder
// score) is shown beside v2 until v2's forward test settles. A chance is shown as a forecast only for a target whose
// history test PASSED; otherwise the card shows v2's historical rate for its tenth, labelled as context. No buy or sell
// words, no sizing, no orders.

type Open = (m: { id: string; name: string; kind: "equity" | "crypto" | "futures" }) => void;

const num = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const pct = (x: number | null | undefined, d = 1) => (num(x) ? `${(x * 100).toFixed(d)}%` : dash);
const in100 = (x: number | null | undefined) => (num(x) ? `${Math.round(x * 100)} in 100` : dash);
const signed = (x: number | null | undefined, d = 0) => (num(x) ? fmtPct(x, d) : dash);
const tName = (id: TargetId) => TARGETS.find((t) => t.id === id)?.words ?? id;
const verdictTone = (v: string) => (v === "PASSED" ? "up" : v === "VOID" ? "down" : "muted");

function useV2() {
  const fetchV2 = useServerFn(loadExplosiveV2View);
  // Stocks round 5: this browser's last copy shows at once (marked with its time) until the fresh read lands.
  const r = useStoredRead<ExplosiveV2Load>("explosive-v2", () => fetchV2().catch(() => ({ view: null, unavailable: "The database did not answer." }) as ExplosiveV2Load), (load) => !!load.view && !load.unavailable);
  return { load: r.value, loading: r.loading && !r.value, copyAt: r.copyAt, failed: r.failed };
}

const STAGE6_TONE: Record<Stage6, "up" | "down" | "accent" | "muted"> = { 1: "muted", 2: "accent", 3: "accent", 4: "up", 5: "muted", 6: "down" };

/** What the past shows at a stage, for the card's size class (lifecycle record, descriptive). */
function pastAt(stage: Stage6, big: boolean): string {
  const r = LR.stages.find((x) => x.stage === stage && x.size === (big ? "large" : "small"));
  if (!r) return dash;
  const x = big ? 10 : 20;
  const h14 = r.horizons.find((h) => h.h === 14);
  return `Past, ${big ? "large" : "small"} caps in this stage (n ${r.n.toLocaleString("en-US")}): within 14 sessions +${x}% ${in100(h14?.up)}, −${x}% ${in100(h14?.down)}; median worst fall in 30 sessions ${signed(r.medianMae30)}. Descriptive.`;
}

function StageChip({ stage, ranBy, big }: { stage: Stage6 | null; ranBy: number | null; big: boolean }) {
  if (stage == null) return <Pill tone="muted">stage {dash}</Pill>;
  const w = STAGE6_WORDS[stage];
  return (
    <Pill tone={STAGE6_TONE[stage]} dot title={`${w.line}. ${pastAt(stage, big)}`}>
      {stage}. {w.chip}
      {(stage === 5 || stage === 6) && num(ranBy) ? ` ${signed(ranBy)} off its 10-session low` : ""}
    </Pill>
  );
}

/** What the past shows for a card's tenth of v2 (JUDGE years), per target, labelled by that target's verdict. */
function ChanceLines({ c }: { c: V2Card }) {
  return (
    <ul className="mt-1 space-y-0.5 text-[11px]">
      {R.targets.map((t) => {
        const d = t.deciles[c.decile - 1];
        const passed = t.verdict === "PASSED";
        return (
          <li key={t.target} title={`Register 2026-12-07-explosive-v2-history, ${t.target}: ${t.verdict}. ${passed ? "Shown as a forecast." : "Not better than v1 on later history, so shown as the past rate of this tenth, context only."}`}>
            <span className="text-muted">{tName(t.target)}:</span> {passed ? <b>{pct(d?.rate)} chance</b> : <span>past rate for this tenth {in100(d?.rate)}</span>}
            <span className="text-muted"> · fell 25% in 10 sessions {in100(d?.downRate)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Checklist({ c, asOf, eligible }: { c: V2Card; asOf: string | null; eligible: number }) {
  const used = new Set(R.targets.flatMap((t) => t.uses));
  const lines: Array<{ on: boolean | null; label: string; source: string; note: string }> = [
    { on: eligible > 0 ? c.v1Rank <= Math.floor(eligible * 0.1) : null, label: `v1 swing score: rank ${c.v1Rank}`, source: "Yahoo daily closes and volumes", note: "carried (2026-12-02-exploder-anatomy)" },
    ...(["N1", "N2", "N3", "N4", "N5"] as IngredientId[]).map((id) => ({
      on: c.flags[id] ?? null,
      label: INGREDIENT_WORDS[id].name,
      source: INGREDIENT_WORDS[id].source,
      note: used.has(id) ? "carried, used by v2" : "did not carry: shown, not used",
    })),
  ];
  return (
    <ul className="mt-1 grid gap-x-3 text-[11px] sm:grid-cols-2">
      {lines.map((l) => (
        <li key={l.label} className={l.on ? "" : "text-muted"} title={`${l.source}, as of the close of ${asOf ?? dash}. ${l.note}.`}>
          {l.on === true ? "✓" : l.on === false ? "·" : dash} {l.label} <span className="text-muted">({l.note})</span>
        </li>
      ))}
    </ul>
  );
}

function Card({ c, asOf, eligible, onOpen, squeeze }: { c: V2Card; asOf: string | null; eligible: number; onOpen?: Open; squeeze: ReturnType<typeof useSqueezeMap> }) {
  const late = c.stage6 === 5 || c.stage6 === 6;
  return (
    <li className={`rounded-lg border border-border p-3 ${late ? "text-muted grayscale" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="font-semibold hover:underline" onClick={() => onOpen?.({ id: c.symbol, name: c.name, kind: "equity" })}>
          {c.symbol}
        </button>
        <span className="truncate text-xs text-muted">{c.name}</span>
        <StageChip stage={(c.stage6 as Stage6 | null) ?? null} ranBy={c.ranBy} big={c.big} />
        <Pill tone="muted" title="0-100 from v2's rank among this week's eligible stocks. A ranking, not a probability.">rank score {c.rankScore}</Pill>
        <span className="ml-auto flex items-center gap-2 text-sm">
          <DaySpark symbol={c.symbol} />
          <LiveQuote id={c.symbol} kind="equity" fallback={{ price: c.close, asOf: null }} prefix="$" digits={c.close < 1 ? 4 : 2} staleAge={false} />
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-muted">
        <span title="v2 rank among the week's eligible stocks">v2 #{c.v2Rank}</span>
        <span>· v1 #{c.v1Rank}</span>
        <span>· {c.sector || dash}</span>
        <span>· list close ${c.close.toFixed(c.close < 1 ? 4 : 2)} ({asOf ?? dash})</span>
      </div>
      <ChanceLines c={c} />
      {c.stage6 != null ? <p className="mt-0.5 text-[11px] text-muted">{pastAt(c.stage6 as Stage6, c.big)}</p> : null}
      <Checklist c={c} asOf={asOf} eligible={eligible} />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <CatalystChip symbol={c.symbol} />
        <SqueezeChips symbol={c.symbol} map={squeeze} />
      </div>
    </li>
  );
}

function Strip({ rows }: { rows: V2StripRow[] }) {
  if (!rows.length) return <p className="text-xs text-muted">No weekly v2 list has been written in the last 30 days yet; the first is written after the next weekly close read.</p>;
  const counts = rows.reduce<Record<string, number>>((a, r) => ((a[r.outcome] = (a[r.outcome] ?? 0) + 1), a), {});
  return (
    <div>
      <p className="text-xs text-muted">
        Each week's v2 top 20 since its list close, against the newest board listing. Not graded until 60 sessions pass (graded rows say so). {Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(" · ")}
      </p>
      <div className="mt-1 flex flex-wrap gap-1">
        {rows.map((r) => (
          <span key={`${r.day}-${r.symbol}`} className={`rounded border px-1.5 py-0.5 text-[11px] ${r.outcome === "exploded" ? "border-up/60 text-up" : r.outcome === "collapsed" || r.outcome === "fell" ? "border-down/50 text-down" : "border-border text-muted"}`} title={`${r.name}: listed ${r.day} at $${r.close.toFixed(2)}; ${r.last == null ? "no newer price" : `$${r.last.toFixed(2)} now`}${r.graded ? " (graded)" : " (ungraded)"}`}>
            {r.symbol} {signed(r.move)}
          </span>
        ))}
      </div>
    </div>
  );
}

function IngredientTable({ rows }: { rows: IngredientRow[] }) {
  const counts = tableCounts(rows);
  const Row = ({ r }: { r: IngredientRow }) => (
    <tr className="border-t border-border/60 align-top">
      <td className="py-1 pr-2">{r.name}{r.inV2 ? <span className="ml-1 text-[10px] text-primary">in v2</span> : null}</td>
      <td className="py-1 pr-2"><Pill tone={r.state === "carried" ? "up" : r.state === "failed" ? "down" : "muted"}>{r.verdict}</Pill></td>
      <td className="py-1 pr-2 text-muted">{r.event}</td>
      <td className="py-1 pr-2">{r.effect}</td>
      <td className="py-1 text-right tabular-nums">{r.n == null ? dash : r.n.toLocaleString("en-US")}</td>
    </tr>
  );
  const head = (
    <thead className="text-left text-muted">
      <tr><th className="pr-2">Ingredient</th><th className="pr-2">Verdict</th><th className="pr-2">Event</th><th className="pr-2">Effect</th><th className="text-right">n</th></tr>
    </thead>
  );
  return (
    <div className="text-xs">
      <p className="text-muted">Every ingredient tested so far: {counts.carried} carried on data their test did not fit, {counts.failed} failed, {counts.open} open (inconclusive or too few). v2 may use only ones that carried; registered ids are on the Tests tab.</p>
      <WideTable className="mt-1 overflow-x-auto">
        <table className="w-full min-w-[640px]">{head}<tbody>{rows.filter((r) => r.state === "carried").map((r, k) => <Row key={k} r={r} />)}</tbody></table>
      </WideTable>
      <Fold summary={`What failed or is open (${counts.failed + counts.open})`} lazy>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">{head}<tbody>{rows.filter((r) => r.state !== "carried").map((r, k) => <Row key={k} r={r} />)}</tbody></table>
        </div>
      </Fold>
    </div>
  );
}

function StageTable() {
  const L = LR.lead;
  return (
    <div className="space-y-2 text-xs">
      <p className="max-w-[70ch]">
        <b>Lead time:</b> of {L.starts.toLocaleString("en-US")} starts of a +25% move (10 sessions), {pct(L.ledShare)} were preceded by Accumulation or Pre-breakout (median lead {L.medianLead ?? dash} sessions, 75th percentile {L.p75Lead ?? dash}), while {pct(L.stage23Share)} of all stock-sessions sit in those stages. A session in them was followed by a move start within 10 sessions {pct(L.stage23FollowedShare)} of the time, against {pct(L.anyFollowedShare)} for any session. On this history the early stages came before moves less often than chance, not more.
      </p>
      <WideTable className="overflow-x-auto">
      <table className="first-frozen [&_th:not(:first-child)]:text-right [&_td:not(:first-child)]:text-right w-full min-w-[620px]">
        <thead className="text-left text-muted"><tr><th>Stage</th><th>Size</th><th>n</th>{[3, 7, 14, 30].map((h) => <th key={h}>{h} sessions up / down</th>)}<th>Median worst fall (30)</th></tr></thead>
        <tbody>
          {LR.stages.map((r) => (
            <tr key={`${r.size}-${r.stage}`} className="border-t border-border/60">
              <td className="py-1">{r.stage}. {STAGE6_WORDS[r.stage as Stage6].chip}</td>
              <td>{r.size === "large" ? "large (+/−10%)" : "small (+/−20%)"}</td>
              <td className="tabular-nums">{r.n.toLocaleString("en-US")}</td>
              {r.horizons.map((h) => <td key={h.h}>{in100(h.up)} / {in100(h.down)}</td>)}
              <td>{signed(r.medianMae30)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </WideTable>
      <p className="text-muted">Register 2026-12-07-explosive-lifecycle-history, a descriptive record: 2023-01 to 2026-11, today's listings only, closes only, size class as of 2026-12-02. No stage enters any score.</p>
    </div>
  );
}

function MetricsTable() {
  return (
    <div className="overflow-x-auto text-xs">
      <table className="first-frozen [&_th:not(:first-child)]:text-right [&_td:not(:first-child)]:text-right w-full min-w-[620px]">
        <thead className="text-left text-muted"><tr><th>Target</th><th>Model</th><th>Precision @10</th><th>@20</th><th>Recall @20</th><th>PR-AUC</th><th>Top 10 after costs (10 sessions, vs all)</th><th>Worst fall</th></tr></thead>
        <tbody>
          {LR.metrics.flatMap((m) => (["v1", "v2"] as const).map((k) => (
            <tr key={`${m.target}-${k}`} className="border-t border-border/60">
              <td className="py-1">{tName(m.target as TargetId)} <span className="text-muted">(base {pct(m.base)})</span></td>
              <td>{k}</td>
              <td>{pct(m[k].precisionAt10)}</td>
              <td>{pct(m[k].precisionAt20)}</td>
              <td>{pct(m[k].recallAt20)}</td>
              <td>{m[k].prAuc ?? dash}</td>
              <td>{signed(m[k].top10NetMean, 2)}</td>
              <td>{signed(m[k].top10WorstDrawdown)}</td>
            </tr>
          )))}
        </tbody>
      </table>
      <p className="mt-1 text-muted">Held-out months from 2025-06 ({LR.metrics[0]?.dates ?? 0} dates). After costs = the top 10's 10-session return minus the same-day average of all eligible stocks minus an assumed spread-and-slippage round trip by liquidity. Both lists lost to the average after costs.</p>
    </div>
  );
}

/** The plain summary, from the file: whether any target passed, and how v1 compared with the base rate. */
function plainly(): string {
  const passed = R.targets.filter((x) => x.verdict === "PASSED");
  const v1Lower = R.targets.filter((x) => num(x.brier.v1) && num(x.brier.base) && x.brier.v1 < x.brier.base).length;
  return `${passed.length ? `v2 beat v1 on held-out months for ${passed.map((x) => tName(x.target)).join(", ")}.` : "Plainly: on held-out months v2 was no better than v1 for any target."} v1 recalibrated had a lower Brier score than the base rate on ${v1Lower} of ${R.targets.length} targets, and its top picks also fell 25% within 10 sessions far more often than the average stock. Coins have no v2 chance (tested descriptively only).`;
}

export function ExplosiveV2({ onOpen }: { onOpen?: Open }) {
  const { load, loading, copyAt, failed } = useV2();
  const squeeze = useSqueezeMap();
  const view = load?.view ?? null;
  const [kind, setKind] = useState<"stocks" | "coins">("stocks");
  const [under10, setUnder10] = useState(false);
  const [stage, setStage] = useState<Stage6 | "all">("all");
  const [sector, setSector] = useState<string>("all");
  const table = useMemo(() => ingredientTable(), []);
  const sectors = useMemo(() => [...new Set((view?.cards ?? []).map((c) => c.sector).filter(Boolean))].sort(), [view]);
  const cards = (view?.cards ?? []).filter((c) => (!under10 || c.close < 10) && (stage === "all" || c.stage6 === stage) && (sector === "all" || c.sector === sector)).slice(0, 30);
  const t = view?.tally ?? null;
  return (
    <Panel id="explosive-v2" label="Explosive v2">
      <PanelHeader eyebrow="Stocks only · explosive v2 · v1 beside it until v2's forward test settles" title="This week's stock list: about to move? (it cannot tell up from down)" aside={<Pill tone="muted">history verdict: {R.verdict}</Pill>}>
        <p className="mt-1 text-xs text-muted">{NOT_ADVICE}</p>
      </PanelHeader>
      <div className="space-y-4 px-4 py-3 sm:px-5">
                <p className="text-xs text-muted">{plainly()} {V2_TRADED}</p>

        <section aria-label="This week's v2 list">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">This week's list</span>
            {(["stocks", "coins"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`rounded border px-2 py-0.5 ${kind === k ? "border-primary text-primary" : "border-border text-muted"}`}>{k === "stocks" ? "Stocks" : "Coins"}</button>
            ))}
            <label className="flex items-center gap-1"><input type="checkbox" checked={under10} onChange={(e) => setUnder10(e.target.checked)} /> Under $10</label>
            <select className="rounded border border-border bg-surface px-1" value={stage} onChange={(e) => setStage(e.target.value === "all" ? "all" : (Number(e.target.value) as Stage6))} aria-label="Stage">
              <option value="all">Any stage</option>
              {([1, 2, 3, 4, 5, 6] as Stage6[]).map((s) => <option key={s} value={s}>{s}. {STAGE6_WORDS[s].chip}</option>)}
            </select>
            <select className="rounded border border-border bg-surface px-1" value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Sector">
              <option value="all">Any sector</option>
              {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <span className="min-h-8 basis-full text-muted sm:min-h-4">{view?.day ? `List of the close of ${view.day}: ${view.covered.toLocaleString("en-US")} of ${view.eligible.toLocaleString("en-US")} eligible stocks read; prices live.` : loading ? "Loading this week's list…" : load?.unavailable ? readFailedText("This week's list") : "No weekly v2 list written yet: the first is written with the exploder forward test's next weekly read."}</span>
          </div>
          <CopyNote at={copyAt} failed={failed} />
          {kind === "coins" ? (
            <div className="mt-2 text-xs">
              <p>No v2 chance for coins. Coiling on {R.coins.coins} coins' daily closes ({R.coins.coinDays.toLocaleString("en-US")} coin-days, history, descriptive only):</p>
              <ul className="mt-1 text-muted">
                <li>All coin-days: +25% in 10 days {in100(R.coins.base.UP25_10)}, +50% in 20 {in100(R.coins.base.UP50_20)}</li>
                <li>Coiled (n {R.coins.N1.n.toLocaleString("en-US")}): {in100(R.coins.N1.UP25_10)} and {in100(R.coins.N1.UP50_20)}</li>
                <li>Coil break (n {R.coins.N2.n.toLocaleString("en-US")}): {in100(R.coins.N2.UP25_10)} and {in100(R.coins.N2.UP50_20)}</li>
              </ul>
              <p className="mt-1 text-muted">Funding and open-interest compression and exchange outflows were not tested: two coins with short open-interest history, and no free keyless outflow source. The crypto flush test (H8) runs forward; the coin rows on the board below keep their supply-and-demand readings.</p>
            </div>
          ) : (
            <ul className="mt-2 grid gap-2 lg:grid-cols-2">
              {cards.map((c) => <Card key={c.symbol} c={c} asOf={view?.day ?? null} eligible={view?.eligible ?? 0} onOpen={onOpen} squeeze={squeeze} />)}
              {/* tabs26: the cards' place while they load (the two folds below were pushed off the screen, 0.14 wide). */}
              {loading && <li className="min-h-[100dvh] text-xs text-muted" data-week-held="">Loading this week's list…</li>}
              {!cards.length && view?.cards.length ? <li className="text-xs text-muted">No card matches these filters.</li> : null}
            </ul>
          )}
        </section>

                {/* Owner 2026-12-07: the research tables (every ingredient tested, the lifecycle stages, the ranking metrics)
            are kept for anyone who wants them, folded shut under one line, not laid out on the page. */}
        <Fold summary="Research behind the list" hint="v2 against v1, the last 30 days, every ingredient tested, the six stages, ranking metrics" lazy>
          <div className="space-y-4">
            <section aria-label="v2 verdicts">
          <ul className="grid gap-2 sm:grid-cols-3">
            {R.targets.map((x) => (
              <li key={x.target} className="rounded-lg border border-border p-2 text-xs">
                <div className="flex items-center gap-1 font-medium">{tName(x.target)} <Pill tone={verdictTone(x.verdict)}>{x.verdict}</Pill></div>
                <div className="mt-1 text-muted">{x.uses.length ? `v2 = v1 + ${x.uses.map((id) => INGREDIENT_WORDS[id].name).join(", ")}` : "no new ingredient carried: v2 = v1"}</div>
                <div className="mt-1">Top 20 a date hit: v2 {pct(x.top20.v2)} · v1 {pct(x.top20.v1)} · all {pct(x.top20.base)}</div>
                <div className="text-muted">…and fell 25% in 10 sessions: v2 {pct(x.top20.v2Down)} · all {pct(x.top20.baseDown)}</div>
                <div className="text-muted">Brier v2 {x.brier.v2 ?? dash} · v1 {x.brier.v1 ?? dash} · base {x.brier.base ?? dash} ({x.months} months, {x.from} to {x.to})</div>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">{plainly()}</p>
          <p className="mt-1 text-xs text-muted">Squeeze-v2 and the catalyst size score are separate tests (their verdicts are in the table below); their chips sit on each card. v2's history could only use squeeze-v1 and the earnings date itself, which predate them.</p>
        </section>
            <section aria-label="How the last 30 days went">
          <h3 className="text-sm font-medium">How the last 30 days went</h3>
          <Strip rows={view?.strip ?? []} />
          <p className="mt-1 text-xs text-muted">
            Forward test (2026-12-07-explosive-v2-forward): {t ? `${t.status} — ${t.why} Weeks written ${t.weeksWritten}, graded ${t.weeksGraded}.` : dash}
          </p>
        </section>
            <section aria-label="Ingredient table">
              <h3 className="text-sm font-medium">Every ingredient tested</h3>
              <IngredientTable rows={table} />
            </section>
            <section aria-label="Lifecycle stages and lead time">
              <h3 className="text-sm font-medium">Six-stage lifecycle: what the past shows at each stage</h3>
              <StageTable />
            </section>
            <section aria-label="Ranking metrics">
              <h3 className="text-sm font-medium">Ranking metrics: precision, recall, PR-AUC, returns after costs (v1 and v2)</h3>
              <MetricsTable />
            </section>
          </div>
        </Fold>

        <Fold summary="Method, refusals and caveats" lazy>
          <div className="space-y-1 text-xs text-muted">
            <p>{R.headline}</p>
            <p>Three stretches: ingredients had to carry on {R.stretches.search[0]}–{R.stretches.search[1]} and repeat on {R.stretches.check[0]}–{R.stretches.check[1]}, matched on v1's tenth; v2 was then judged on months from {R.stretches.judgeFrom} that neither choice saw, by the Brier score against v1 recalibrated and the base rate.</p>
            <ul className="list-disc pl-4">{R.notTestable.map((x) => <li key={x.what}><b>{x.what}</b>: {x.why}</li>)}</ul>
            <ul className="list-disc pl-4">{R.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
            <p className="pt-1 font-medium text-fg">The owner's research (2026-12-07), item by item</p>
            <ul className="list-disc pl-4">{RESEARCH_MAP.map((m) => <li key={m.item}><b>{m.item}</b> — {m.cls}: {m.where}</li>)}</ul>
          </div>
        </Fold>
      </div>
    </Panel>
  );
}
