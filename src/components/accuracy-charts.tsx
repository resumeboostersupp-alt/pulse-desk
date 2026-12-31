import { useEffect, useState, type ReactNode } from "react";
import type { CalibrationBand } from "@/lib/calibration-results";
import { rangeCalibration } from "@/lib/range-calibration-results";
import { verdictState, type Verdict, type VerdictState } from "@/lib/test-ledger";
import { Fold } from "@/components/ui/fold";
import { useTextUnits } from "@/components/ui/chart-kit";
// Bug sweep 3: a test's entry is #test-<id> since round 4; the dots still linked to #<id>, so tapping one did nothing.
import { testAnchor } from "@/lib/palette";

// Charts of the site's own accuracy, drawn only from generated results files and the register's verdicts: a
// calibration curve (what the price said against what came true, with 95% bars), range coverage (what a range said
// it would hold against what it held), and the scoreboard of registered tests. Plain SVG in theme colours, sized by
// viewBox so they shrink on a phone. Nothing here is a new claim; each figure is in the file it names.

const W = 320;
const H = 240;
const PAD = { l: 34, r: 10, t: 10, b: 30 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
/** Scales for a square chart whose both axes run from `lo` to 1. */
const scales = (lo = 0) => ({ sx: (v: number) => PAD.l + ((v - lo) / (1 - lo)) * PW, sy: (v: number) => PAD.t + (1 - (v - lo) / (1 - lo)) * PH });
const pct = (x: number) => `${Math.round(x * 100)}%`;

function Frame({ label, xLabel, yLabel, children, ticks = [0, 0.25, 0.5, 0.75, 1], lo = 0 }: { label: string; xLabel: string; yLabel: string; children: ReactNode; ticks?: number[]; lo?: number }) {
  const { sx, sy } = scales(lo);
  // charts-a: 8-unit text drew at about 6 px on a phone; the labels now keep 11 px at every width.
  const [svgRef, fs] = useTextUnits(W);
  return (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-auto w-full max-w-md">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={sx(lo)} x2={sx(1)} y1={sy(t)} y2={sy(t)} stroke="var(--color-border)" strokeWidth={0.5} />
          <text x={PAD.l - 4} y={sy(t) + 3} textAnchor="end" fontSize={fs(11)} fill="var(--color-muted)">{pct(t)}</text>
          <text x={sx(t)} y={H - PAD.b + 11} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)">{pct(t)}</text>
        </g>
      ))}
      <line x1={sx(lo)} y1={sy(lo)} x2={sx(1)} y2={sy(1)} stroke="var(--color-muted)" strokeDasharray="3 3" strokeWidth={0.75} />
      <text x={sx((lo + 1) / 2)} y={H - 4} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)">{xLabel}</text>
      <text x={9} y={sy((lo + 1) / 2)} textAnchor="middle" fontSize={fs(11)} fill="var(--color-muted)" transform={`rotate(-90 9 ${sy((lo + 1) / 2)})`}>{yLabel}</text>
      {children}
    </svg>
  );
}

/** Binomial 95% bar for a share p of n, by the Wilson interval (it stays inside 0..1 for small n). */
export function wilson(p: number, n: number, z = 1.96): [number, number] {
  if (!(n > 0)) return [0, 1];
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** A band's sample size for its bar: n over its design effect when the file counted bets by question, else n. */
export function effectiveN(b: { n: number; nEff?: number }): number {
  return typeof b.nEff === "number" && Number.isFinite(b.nEff) && b.nEff > 0 ? Math.min(b.n, b.nEff) : b.n;
}

/** What the price said against how often bets came true, per price band, with 95% bars on "came true". */
export function CalibrationCurve({ bands, caption }: { bands: readonly CalibrationBand[]; caption: string }) {
  const { sx, sy } = scales(0);
  const shown = bands.filter((b) => b.n > 0);
  if (!shown.length) return <p className="text-xs text-muted">No bands to draw.</p>;
  return (
    <figure className="rounded-lg border border-border p-2">
      <Frame label={caption} xLabel="Price said" yLabel="Came true">
        {shown.map((b) => {
          // Math fix 2026-12-07: several bets on one question move together, so the bar uses the band's effective
          // size (n over its design effect, counted by question) where the results file carries it.
          const [lo, hi] = wilson(b.came, effectiveN(b));
          const off = Math.abs(b.z) >= 2;
          const color = off ? (b.came > b.said ? "var(--color-up)" : "var(--color-down)") : "var(--color-fg)";
          return (
            <g key={b.from}>
              <title>{`Priced ${Math.round(b.from * 100)} to ${Math.round(b.to * 100)}: ${b.n} bets, said ${pct(b.said)}, came true ${pct(b.came)} (95% bar ${pct(lo)} to ${pct(hi)}${b.questions != null ? `; ${b.questions} questions` : ""})`}</title>
              <line x1={sx(b.said)} x2={sx(b.said)} y1={sy(lo)} y2={sy(hi)} stroke={color} strokeWidth={1} />
              <circle cx={sx(b.said)} cy={sy(b.came)} r={Math.max(2, Math.min(5, Math.sqrt(b.n) / 3))} fill={color} />
            </g>
          );
        })}
      </Frame>
      <figcaption className="px-1 text-[11px] text-muted">
        {caption}. Dashed line: came true exactly as often as priced. Bars: 95% range for the share that came true (Wilson){shown.some((b) => b.nEff != null) ? ", widened where several bets share one question, since those settle together" : ""}; coloured where the gap is two standard errors or more{shown.some((b) => b.nEff != null) ? ", counted the same way" : ""}. Dot size grows with the number of bets.
      </figcaption>
    </figure>
  );
}

type CoveragePoint = { key: string; label: string; level: number; held: number; periods: number; calibrated: boolean; half: number };

/** Each class and horizon's stated level against the share of periods its range held, per half of history (the site's model, else HAR). */
export function coveragePoints(): CoveragePoint[] {
  const out: CoveragePoint[] = [];
  for (const c of rangeCalibration.cells) {
    const model = c.models[(c.siteModel ?? "har") as "har" | "ewma"];
    if (!model) continue;
    for (const h of model.halves ?? []) {
      for (const lv of h.levels ?? []) {
        const held = lv.coverage?.[0];
        const periods = lv.coverage?.[6];
        if (typeof held !== "number" || typeof periods !== "number") continue;
        out.push({ key: `${c.cls}-${c.horizon}-${h.half}-${lv.level}`, label: `${c.label}, ${c.horizon === "week" ? "weekly" : "monthly"}, half ${h.half}`, level: lv.level, held, periods, calibrated: c.verdict === "calibrated", half: h.half });
      }
    }
  }
  return out;
}

export function RangeCoverageChart() {
  const pts = coveragePoints();
  if (!pts.length) return null;
  const lo = Math.max(0, Math.floor(Math.min(0.4, ...pts.map((p) => p.held)) * 10) / 10);
  const { sx, sy } = scales(lo);
  const calibrated = new Set(pts.filter((p) => p.calibrated).map((p) => p.label.replace(/, half \d$/, ""))).size;
  return (
    <figure className="rounded-lg border border-border p-2">
      <Frame label="Ranges: the share they said they would hold against the share they held" xLabel="Range said it would hold" yLabel="Held" lo={lo} ticks={[0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].filter((t) => t >= lo)}>
        {pts.map((p, i) => {
          // A small sideways step per point so the two halves and the classes at one level do not sit on top of each other.
          const jitter = ((i % 8) - 3.5) * 0.004;
          const color = p.calibrated ? "var(--color-up)" : "var(--color-muted)";
          return (
            <g key={p.key}>
              <title>{`${p.label}: said ${pct(p.level)}, held ${(p.held * 100).toFixed(1)}% of ${p.periods} periods`}</title>
              <circle cx={sx(p.level + jitter)} cy={sy(p.held)} r={2.5} fill={color} fillOpacity={0.85} />
            </g>
          );
        })}
      </Frame>
      <figcaption className="px-1 text-[11px] text-muted">
        Register 2026-12-02-range-calibration: {calibrated} of {rangeCalibration.cells.length} class-and-horizon ranges passed (green); grey ones did not or had too few periods. Each dot is one class, horizon and half of history at the 50, 80 or 95 level. On the dashed line a range held exactly as often as it said.
      </figcaption>
    </figure>
  );
}

const STATE_ROW: Array<{ state: VerdictState; label: string; color: string }> = [
  { state: "pass", label: "Passed", color: "var(--color-up)" },
  { state: "part", label: "In part", color: "var(--color-primary)" },
  { state: "fail", label: "Did not pass", color: "var(--color-down)" },
  { state: "too few", label: "Too few", color: "var(--color-muted)" },
  { state: "void", label: "Void", color: "var(--color-muted)" },
  { state: "record", label: "Record", color: "var(--color-fg)" },
  { state: "closed", label: "Not run", color: "var(--color-muted)" },
  { state: "open", label: "Open", color: "var(--color-muted)" },
];

/**
 * Every registered test as one dot, by the day it was registered and its verdict; a dot links to the test's entry.
 * The register's tests do not share one measure, so no effect size is drawn: the dot says only what the rule decided.
 */
/** tabs12: whether the reader points with a mouse (a dot 5 px wide is a link only then). */
function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    const q = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(pointer: fine)") : null;
    if (!q) return;
    const set = () => setFine(q.matches);
    set();
    q.addEventListener?.("change", set);
    return () => q.removeEventListener?.("change", set);
  }, []);
  return fine;
}

export function ScoreboardChart({ tests }: { tests: ReadonlyArray<{ id: string; date: string; verdict: Verdict; name: string | null; claim: string }> }) {
  const [svgRef, fs] = useTextUnits(320);
  // tabs12: on a touch screen the dots were 376 links 5 px wide (Model, Tests: the most small tap targets after the deal
  // and swing lists); there the list under the chart is the way to each test, and the dots are drawn only.
  const fine = useFinePointer();
  if (!tests.length) return null;
  const days = tests.map((t) => Date.parse(`${t.date}T12:00:00Z`)).filter(Number.isFinite);
  const d0 = Math.min(...days);
  const d1 = Math.max(...days);
  const span = Math.max(1, d1 - d0);
  const rowH = 18;
  const top = 6;
  const left = 74;
  const width = 320;
  const plotW = width - left - 10;
  const height = top + STATE_ROW.length * rowH + 18;
  // Dots on the same day and row are spread sideways.
  const seen = new Map<string, number>();
  return (
    <figure className="rounded-lg border border-border p-2">
      <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Registered tests by day and verdict" className="h-auto w-full max-w-xl">
        {STATE_ROW.map((r, k) => (
          <g key={r.state}>
            <line x1={left} x2={width - 10} y1={top + k * rowH + rowH / 2} y2={top + k * rowH + rowH / 2} stroke="var(--color-border)" strokeWidth={0.5} />
            <text x={left - 4} y={top + k * rowH + rowH / 2 + 3} textAnchor="end" fontSize={fs(10)} fill="var(--color-muted)">{r.label}</text>
          </g>
        ))}
        {tests.map((t) => {
          const k = STATE_ROW.findIndex((r) => r.state === verdictState(t.verdict));
          const row = k < 0 ? STATE_ROW.length - 1 : k;
          const at = Date.parse(`${t.date}T12:00:00Z`);
          const slot = `${row}:${t.date}`;
          const n = seen.get(slot) ?? 0;
          seen.set(slot, n + 1);
          const x = left + ((at - d0) / span) * (plotW - 30) + (n % 6) * 5;
          const y = top + row * rowH + rowH / 2 + (Math.floor(n / 6) % 2 ? 4 : n >= 6 ? -4 : 0);
          const dot = (
            <>
              <title>{`${t.date} · ${t.name ?? t.claim} · ${t.verdict}`}</title>
              <circle cx={x} cy={y} r={2.6} fill={STATE_ROW[row].color} />
            </>
          );
          return fine ? (
            <a key={t.id} href={`#${testAnchor(t.id)}`}>
              {dot}
            </a>
          ) : (
            <g key={t.id}>{dot}</g>
          );
        })}
        <text x={left} y={height - 4} fontSize={fs(11)} fill="var(--color-muted)">{new Date(d0).toISOString().slice(0, 10)}</text>
        <text x={width - 10} y={height - 4} textAnchor="end" fontSize={fs(11)} fill="var(--color-muted)">{new Date(d1).toISOString().slice(0, 10)}</text>
      </svg>
      <Fold summary="How to read this" hint="method">
        <p className="text-xs">
          One dot per registered test, placed by the day it was written down and by what its own pass rule decided, read through the site's test ledger from its generated results file. With a mouse, click a dot to jump to its entry; on a touch screen, the list below has every test. The tests measure different things (log loss, returns, coverage), so no effect size is plotted here; each entry below gives its own figures.
        </p>
      </Fold>
    </figure>
  );
}
