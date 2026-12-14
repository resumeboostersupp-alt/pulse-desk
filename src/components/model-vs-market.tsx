// Model against market, drawn only from the generated results files (display only; no new verdict): for NFL games,
// weather and the economy, (a) a reliability chart with the model's and the market's chances against how often the
// outcome came true, and (b) the cumulative log-loss gap over time, model minus market (below 0 = the model was
// better), with the registered verdict quoted beside it. Plain SVG in theme colours, sized by viewBox, in the style of
// accuracy-charts.tsx. Where a file holds no model record against the market, the chart says so instead of drawing one.
import type { ReactNode } from "react";
import { useTextUnits } from "@/components/ui/chart-kit";
import { Fold } from "@/components/ui/fold";
import { wilson } from "@/components/accuracy-charts";
import { nflGameResults } from "@/lib/nfl-game-results";
import { weatherBias } from "@/lib/weather-bias-results";
import { weatherPick } from "@/lib/weather-pick-results";
import { crowdResults } from "@/lib/crowd-results";
import { accuracy } from "@/lib/accuracy-results";

/** One reliability point: the mean chance said in a band, the share that came true, and how many. */
export type RelPoint = { said: number; came: number; n: number };
/** One step of the cumulative gap: the label of the period, its own gap, its weight, and the running weighted gap. */
export type GapPoint = { label: string; gap: number; n: number; cum: number; se?: number | null };

const W = 320;
const H = 240;
const PAD = { l: 34, r: 10, t: 10, b: 30 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const MODEL = "var(--color-primary)";
const MARKET = "var(--color-muted)";

/** Running weighted mean of each period's gap. Pure. */
export function cumulativeGap(rows: ReadonlyArray<{ label: string; gap: number | null; n: number; se?: number | null }>): GapPoint[] {
  let sum = 0;
  let w = 0;
  const out: GapPoint[] = [];
  for (const r of rows) {
    if (r.gap == null || !Number.isFinite(r.gap) || !(r.n > 0)) continue;
    sum += r.gap * r.n;
    w += r.n;
    out.push({ label: r.label, gap: r.gap, n: r.n, cum: sum / w, se: r.se ?? null });
  }
  return out;
}

function Legend({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="flex flex-wrap gap-x-3 px-1 text-[11px] text-muted">
      {items.map(([label, color]) => (
        <span key={label} className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}

/** The model's and the market's chances against how often the outcome came true, with 95% bars (Wilson). */
export function ReliabilityPair({ model, market, caption, modelLabel = "Model", marketLabel = "Market" }: { model: readonly RelPoint[]; market: readonly RelPoint[]; caption: ReactNode; modelLabel?: string; marketLabel?: string }) {
  const [svgRef, fs] = useTextUnits(W);
  const sx = (v: number) => PAD.l + v * PW;
  const sy = (v: number) => PAD.t + (1 - v) * PH;
  const series: Array<[readonly RelPoint[], string, number, string]> = [
    [market, MARKET, -0.006, marketLabel],
    [model, MODEL, 0.006, modelLabel],
  ];
  if (!model.length && !market.length) return <p className="text-xs text-muted">– No bands to draw.</p>;
  return (
    <figure className="rounded-lg border border-border p-2">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Reliability: chance said against share that came true" className="h-auto w-full max-w-md">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={sx(0)} x2={sx(1)} y1={sy(t)} y2={sy(t)} stroke="var(--color-border)" strokeWidth={0.5} />
            <text x={PAD.l - 4} y={sy(t) + 3} textAnchor="end" fontSize={fs(11)} fill="var(--color-muted)">{pct(t)}</text>
            <text x={sx(t)} y={H - PAD.b + 11} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)">{pct(t)}</text>
          </g>
        ))}
        <line x1={sx(0)} y1={sy(0)} x2={sx(1)} y2={sy(1)} stroke="var(--color-muted)" strokeDasharray="3 3" strokeWidth={0.75} />
        <text x={sx(0.5)} y={H - 4} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)">Chance said</text>
        <text x={9} y={sy(0.5)} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)" transform={`rotate(-90 9 ${sy(0.5)})`}>Came true</text>
        {series.map(([pts, color, nudge, label]) => {
          const shown = pts.filter((p) => p.n > 0 && Number.isFinite(p.said) && Number.isFinite(p.came));
          return (
            <g key={label}>
              <polyline points={shown.map((p) => `${sx(p.said + nudge)},${sy(p.came)}`).join(" ")} fill="none" stroke={color} strokeWidth={1} strokeOpacity={0.6} />
              {shown.map((p, i) => {
                const [lo, hi] = wilson(p.came, p.n);
                return (
                  <g key={i}>
                    <title>{`${label}: said ${pct(p.said)}, came true ${pct(p.came)} of ${p.n.toLocaleString("en-US")} (95% bar ${pct(lo)} to ${pct(hi)})`}</title>
                    <line x1={sx(p.said + nudge)} x2={sx(p.said + nudge)} y1={sy(lo)} y2={sy(hi)} stroke={color} strokeWidth={1} />
                    <circle cx={sx(p.said + nudge)} cy={sy(p.came)} r={Math.max(2, Math.min(5, Math.sqrt(p.n) / 4))} fill={color} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <Legend items={[[modelLabel, MODEL], [marketLabel, MARKET]]} />
      <figcaption className="px-1 text-[11px] text-muted">{caption} Dashed line: came true exactly as often as said. Bars: 95% range (Wilson). Dot size grows with the count.</figcaption>
    </figure>
  );
}

/** The running log-loss gap, model minus market, period by period: below 0 the model was better so far. */
export function GapChart({ points, caption, unit = "log loss" }: { points: readonly GapPoint[]; caption: ReactNode; unit?: string }) {
  const [svgRef, fs] = useTextUnits(W);
  if (!points.length) return <p className="text-xs text-muted">– No scored periods to draw.</p>;
  const vals = points.flatMap((p) => [p.cum, p.gap, ...(p.se ? [p.gap - 1.96 * p.se, p.gap + 1.96 * p.se] : [])]);
  const top = Math.max(0.005, ...vals) * 1.15;
  const bot = Math.min(-0.005, ...vals) * 1.15;
  const sy = (v: number) => PAD.t + ((top - v) / (top - bot)) * PH;
  const step = points.length > 1 ? PW / (points.length - 1) : 0;
  const sx = (i: number) => (points.length > 1 ? PAD.l + i * step : PAD.l + PW / 2);
  const ticks = [top, top / 2, 0, bot / 2, bot].filter((t, i, a) => a.indexOf(t) === i);
  const fmt = (v: number) => (Math.abs(v) < 0.0005 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(3)}`);
  return (
    <figure className="rounded-lg border border-border p-2">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cumulative ${unit} gap, model minus market`} className="h-auto w-full max-w-md">
        <rect x={PAD.l} y={sy(0)} width={PW} height={Math.max(0, sy(bot) - sy(0))} fill="var(--color-up)" opacity={0.05} />
        <rect x={PAD.l} y={sy(top)} width={PW} height={Math.max(0, sy(0) - sy(top))} fill="var(--color-down)" opacity={0.05} />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={PAD.l + PW} y1={sy(t)} y2={sy(t)} stroke={t === 0 ? "var(--color-fg)" : "var(--color-border)"} strokeWidth={t === 0 ? 0.75 : 0.5} />
            <text x={PAD.l - 4} y={sy(t) + 3} textAnchor="end" fontSize={fs(11)} fill="var(--color-muted)">{fmt(t)}</text>
          </g>
        ))}
        <text x={PAD.l + 3} y={sy(top) + 9} fontSize={fs(11)} fill="var(--color-muted)">market better</text>
        <text x={PAD.l + 3} y={sy(bot) - 3} fontSize={fs(11)} fill="var(--color-muted)">model better</text>
        {points.map((p, i) => (
          <g key={p.label}>
            <title>{`${p.label}: this period ${fmt(p.gap)}${p.se ? ` (±${(1.96 * p.se).toFixed(3)})` : ""}, running ${fmt(p.cum)} over ${points.slice(0, i + 1).reduce((a, q) => a + q.n, 0).toLocaleString("en-US")}`}</title>
            {p.se ? <line x1={sx(i)} x2={sx(i)} y1={sy(p.gap - 1.96 * p.se)} y2={sy(p.gap + 1.96 * p.se)} stroke={MARKET} strokeWidth={1} /> : null}
            <circle cx={sx(i)} cy={sy(p.gap)} r={2} fill={MARKET} />
            <text x={sx(i)} y={H - PAD.b + 11} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)">{p.label}</text>
          </g>
        ))}
        <polyline points={points.map((p, i) => `${sx(i)},${sy(p.cum)}`).join(" ")} fill="none" stroke={MODEL} strokeWidth={1.5} />
        {points.map((p, i) => <circle key={`c${p.label}`} cx={sx(i)} cy={sy(p.cum)} r={2.5} fill={MODEL} />)}
        <text x={9} y={sy((top + bot) / 2)} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)" transform={`rotate(-90 9 ${sy((top + bot) / 2)})`}>{`Model − market, ${unit}`}</text>
      </svg>
      <Legend items={[["Running gap", MODEL], ["Each period", MARKET]]} />
      <figcaption className="px-1 text-[11px] text-muted">{caption} Below the zero line the model was better; above it the market was.</figcaption>
    </figure>
  );
}

function Verdict({ id, verdict, words }: { id: string; verdict: string; words: string }) {
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <p className="text-xs uppercase tracking-wider text-muted">Registered verdict</p>
      <p className="mt-1 font-medium">{verdict}</p>
      <p className="mt-1 text-xs text-muted">“{words}”</p>
      <p className="mt-1 text-[11px] text-muted">Register entry {id}. Quoted from its results file; these charts add no new verdict.</p>
    </div>
  );
}

// ------------------------------------------------------------------ NFL games

export function nflPanels() {
  const r = nflGameResults;
  const rel = (bands: typeof r.reliability.model): RelPoint[] => bands.filter((b) => b.n > 0 && b.said != null && b.happened != null).map((b) => ({ said: b.said!, came: b.happened!, n: b.n }));
  const gap = cumulativeGap(r.bySeason.map((s) => ({ label: String(s.season), gap: s.model.logLoss != null && s.market.logLoss != null ? s.model.logLoss - s.market.logLoss : null, n: s.games })));
  return { r, model: rel(r.reliability.model), market: rel(r.reliability.market), gap };
}

/** NFL game model against the betting market's win chances, 2018-2025 (register 2026-12-05-nfl-game-model-history). */
export function NflModelVsMarket() {
  const { r, model, market, gap } = nflPanels();
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_1fr_minmax(0,16rem)]">
      <ReliabilityPair model={model} market={market} modelLabel="Model's home-win chance" marketLabel="Betting market's" caption={<>Home-team win chances on {r.games.toLocaleString("en-US")} games, {r.test[0]}–{r.test[1]} (fitted on {r.train[0]}–{r.train[1]}).</>} />
      <GapChart points={gap} unit="log loss per game" caption={<>Season by season, weighted by games: the running gap ends at {gap.length ? `${gap[gap.length - 1].cum >= 0 ? "+" : "−"}${Math.abs(gap[gap.length - 1].cum).toFixed(4)}` : "–"} (whole-period log loss: model {r.overall.model.logLoss?.toFixed(4) ?? "–"}, market {r.overall.market.logLoss?.toFixed(4) ?? "–"}).</>} />
      <Verdict id={r.registerId} verdict={r.verdict} words={r.headline} />
    </div>
  );
}

// ------------------------------------------------------------------ weather

const monthSpan = (from: string, to: string) => {
  const m = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return `${m(from)}–${m(to)} ${to.slice(0, 4)}`;
};

export function weatherPanels() {
  const w = weatherBias;
  const model: RelPoint[] = w.calibration.filter((c) => c.n > 0 && c.meanChance != null && c.observed != null).map((c) => ({ said: c.meanChance!, came: c.observed!, n: c.n }));
  const market: RelPoint[] = crowdResults.bands.filter((b) => b.n > 0 && b.price != null).map((b) => ({ said: b.price!, came: b.yes / b.n, n: b.n }));
  // The file's crowd stat is (crowd score − corrected score), positive when the model is better; model minus market is its negative.
  const gap = cumulativeGap(w.crowd.halves.map((h) => ({ label: monthSpan(h.from, h.to), gap: h.logLoss.mean == null ? null : -h.logLoss.mean, n: h.stationDays, se: h.logLoss.se })));
  return { w, model, market, gap };
}

/** The corrected weather model against Kalshi's daily-high prices (registers 2026-12-02-weather-bias-correction and -corrected-pick-hit). */
export function WeatherModelVsMarket() {
  const { w, model, market, gap } = weatherPanels();
  const first = w.crowd.halves[0]?.from ?? "–";
  const last = w.crowd.halves[w.crowd.halves.length - 1]?.to ?? "–";
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_1fr_minmax(0,16rem)]">
      <ReliabilityPair
        model={model}
        market={market}
        modelLabel="Corrected model"
        marketLabel="Crowd's price"
        caption={<>Model: {model.reduce((a, p) => a + p.n, 0).toLocaleString("en-US")} range contracts, {w.data.scoringRange.from} to {w.data.scoringRange.to} (weather-bias file). Crowd: {crowdResults.contracts.toLocaleString("en-US")} settled contracts, {crowdResults.from} to {crowdResults.to}, priced about {crowdResults.leadHours} hours ahead (crowd file). The two rest on different days, so read each against the dashed line, not against each other.</>}
      />
      <GapChart points={gap} unit="log loss per station-day" caption={<>Same station-days priced by the crowd 30–36 hours ahead, {first} to {last}, in two halves ({w.crowd.pricedStationDays.toLocaleString("en-US")} station-days). Bars: 95% range of each half.</>} />
      <div className="space-y-3">
        <Verdict id={w.registerId} verdict={`Correction: ${w.pass ? "passed" : "did not pass"}; against the crowd: ${w.crowd.status}`} words={w.crowd.note} />
        <Verdict id={weatherPick.registerId} verdict={weatherPick.verdict === "LOSES" ? "Did not beat the crowd" : weatherPick.verdict} words={weatherPick.plain} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ economy

export function econPanels() {
  const cat = accuracy.polymarket.categories.find((c) => /^econ/i.test(c.category)) ?? null;
  const market: RelPoint[] = (cat?.bands ?? []).filter((b) => b.n > 0).map((b) => ({ said: b.said, came: b.came, n: b.n }));
  return { cat, market };
}

/**
 * Economy: no model of this site has a scored record against the price on economic releases. The page's pick is the
 * crowd's unless a model or outside source passes its own test (2026-12-02-our-pick-rule); the outside sources' money
 * record is forward (2026-12-02-outside-forward, still running). So only the market's own reliability is drawn.
 */
export function EconModelVsMarket() {
  const { cat, market } = econPanels();
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_1fr_minmax(0,16rem)]">
      {cat ? (
        <ReliabilityPair model={[]} market={market} marketLabel="Polymarket's price" modelLabel="Model (none scored)" caption={<>Polymarket's “{cat.category}” questions a day before they closed: {cat.bets.toLocaleString("en-US")} bets, {accuracy.polymarket.from} to {accuracy.polymarket.to} (register {accuracy.registerId}). No model line: no economic model here has a scored record.</>} />
      ) : (
        <p className="text-xs text-muted">– No economy band in the accuracy file.</p>
      )}
      <div className="rounded-lg border border-border p-3 text-sm text-muted">
        <p className="font-medium text-fg">Log-loss gap: nothing to draw yet</p>
        <p className="mt-1 text-xs">No model of this site's has been scored against the price on economic releases, so there is no model-minus-market line. Whether taking the side of an outside source the page quotes (central-bank nowcasts, rate futures) makes money after fees at the asking price is being recorded forward (2026-12-02-outside-forward, still running); that record is scored in money, not log loss.</p>
      </div>
      <Verdict id="2026-12-02-our-pick-rule" verdict="A rule, not a finding" words="'Our pick' on every events page is the crowd's pick unless a model or outside source has passed its own registered test against the crowd on that page." />
    </div>
  );
}

/** All three, for the Tests tab. */
export function ModelVsMarketPanel() {
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <h2 className="text-base font-semibold">Model against market: NFL games, weather, economy</h2>
      <p className="mt-1 text-sm text-muted">For each, how often the model's and the market's chances came true, and the running log-loss gap (model minus market; below zero the model was better). Drawn from the results files; the verdicts are quoted, not re-decided.</p>
      <Fold summary="NFL games" hint={nflGameResults.verdict} className="mt-2" inset>
        <NflModelVsMarket />
      </Fold>
      <Fold summary="Weather (daily highs)" hint={weatherBias.crowd.status} inset>
        <WeatherModelVsMarket />
      </Fold>
      <Fold summary="Economy" hint="no model record" inset>
        <EconModelVsMarket />
      </Fold>
    </section>
  );
}
