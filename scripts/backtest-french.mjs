// Checks the winners rule on data where no company is missing.
//
//   npm run backtest:french
//
// This site's own stock history holds only companies that are still large
// today, which flatters every result. Kenneth French's data library publishes
// monthly returns for ten portfolios sorted on the past year's gain (months
// -12 to -2), built from the CRSP database of every US-listed stock including
// the ones that later failed or were delisted. It is free, goes back to 1927,
// and is the standard reference for this rule.
//
// The question is the same one asked of our own data: did the top tenth beat
// the average of all ten by two standard errors in both halves? Writes
// src/lib/french-results.ts.
import { inflateRawSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/10_Portfolios_Prior_12_2_CSV.zip";
const res = await fetch(SOURCE, { signal: AbortSignal.timeout(60000) });
if (!res.ok) throw new Error(`The data library answered ${res.status}.`);
const zip = Buffer.from(await res.arrayBuffer());

// A zip's index sits at the end of the file. Read the first entry from it.
const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
if (end < 0) throw new Error("Not a zip file.");
const central = zip.readUInt32LE(end + 16);
const method = zip.readUInt16LE(central + 10);
const packed = zip.readUInt32LE(central + 20);
const local = zip.readUInt32LE(central + 42);
const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
const body = zip.subarray(dataAt, dataAt + packed);
const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
const lines = text.split(/\r?\n/);

/** The monthly table that follows a heading, as rows of [YYYY-MM, ten returns as fractions]. */
function table(heading) {
  const start = lines.findIndex((line) => line.trim().startsWith(heading));
  if (start < 0) throw new Error(`Table not found: ${heading}`);
  const rows = [];
  for (let i = start + 2; i < lines.length; i++) {
    const cells = lines[i].split(",").map((cell) => cell.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const values = cells.slice(1, 11).map(Number);
    // Missing months are marked with -99.99 or -999.
    if (values.length !== 10 || values.some((v) => !Number.isFinite(v) || v <= -99)) continue;
    rows.push({ month: `${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, r: values.map((v) => v / 100) });
  }
  return rows;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const stretch = (gaps) => {
  const m = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, gaps.length - 1);
  return { months: gaps.length, gap: m, t: variance > 0 ? m / Math.sqrt(variance / gaps.length) : 0 };
};
const curve = (returns) => {
  let level = 1;
  let peak = 1;
  let worst = 0;
  for (const r of returns) {
    level *= 1 + r;
    peak = Math.max(peak, level);
    worst = Math.min(worst, level / peak - 1);
  }
  return { yearly: level ** (12 / Math.max(1, returns.length)) - 1, worstFall: worst };
};

const WEIGHTS = [
  { id: "equal", label: "Every stock counted the same", heading: "Average Equal Weighted Returns -- Monthly" },
  { id: "value", label: "Weighted by company size", heading: "Value Weight Returns -- Monthly" },
];
// The same span this site's own test covers, and the whole record.
const SPANS = [
  { id: "ours", label: "Since 2001, the span of this site's own test", from: "2001-02" },
  { id: "all", label: "The whole record", from: "0000-00" },
];

const rows = [];
for (const weight of WEIGHTS) {
  const data = table(weight.heading);
  for (const span of SPANS) {
    const cut = data.filter((row) => row.month >= span.from);
    const avg = cut.map((row) => mean(row.r));
    const top = cut.map((row) => row.r[9]);
    const bottom = cut.map((row) => row.r[0]);
    const topGap = top.map((r, k) => r - avg[k]);
    const bottomGap = bottom.map((r, k) => r - avg[k]);
    const half = Math.floor(cut.length / 2);
    const first = stretch(topGap.slice(0, half));
    const second = stretch(topGap.slice(half));
    rows.push({
      weight: weight.id,
      weightLabel: weight.label,
      span: span.id,
      spanLabel: span.label,
      from: cut[0].month,
      to: cut.at(-1).month,
      months: cut.length,
      first,
      second,
      recent: stretch(topGap.slice(-60)),
      verdict: first.t >= 2 && second.t >= 2 ? "holds in both halves" : "no edge",
      winMonths: topGap.filter((g) => g > 0).length / cut.length,
      top: curve(top),
      average: curve(avg),
      // The weakest tenth, the group our own history made look strong.
      weakest: { first: stretch(bottomGap.slice(0, half)), second: stretch(bottomGap.slice(half)), ...curve(bottom) },
    });
  }
}

const out = { generatedAt: new Date().toISOString(), source: SOURCE, note: lines[0].trim(), rows };
const header = `// Generated by \`npm run backtest:french\` (scripts/backtest-french.mjs). Do not edit by hand.
export type FrenchStretch = { months: number; gap: number; t: number };
export type FrenchRow = { weight: "equal" | "value"; weightLabel: string; span: "ours" | "all"; spanLabel: string; from: string; to: string; months: number; first: FrenchStretch; second: FrenchStretch; recent: FrenchStretch; verdict: "holds in both halves" | "no edge"; winMonths: number; top: { yearly: number; worstFall: number }; average: { yearly: number; worstFall: number }; weakest: { first: FrenchStretch; second: FrenchStretch; yearly: number; worstFall: number } };

export const frenchResults: { generatedAt: string; source: string; note: string; rows: FrenchRow[] } = `;
const target = fileURLToPath(new URL("../src/lib/french-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x, d = 2) => `${(100 * x).toFixed(d)}%`.padStart(7);
console.log(out.note);
for (const r of rows) {
  console.log(`\n${r.weightLabel} · ${r.spanLabel} (${r.from} to ${r.to}, ${r.months} months)`);
  console.log(`  top tenth minus the average: 1st ${pc(r.first.gap)} (t ${r.first.t.toFixed(1)})  2nd ${pc(r.second.gap)} (t ${r.second.t.toFixed(1)})  last 5y ${pc(r.recent.gap)} (t ${r.recent.t.toFixed(1)})  beat it ${pc(r.winMonths, 0)} of months  ${r.verdict}`);
  console.log(`  top tenth ${pc(r.top.yearly, 1)}/yr, worst fall ${pc(r.top.worstFall, 0)}   average ${pc(r.average.yearly, 1)}/yr, worst fall ${pc(r.average.worstFall, 0)}`);
  console.log(`  weakest tenth minus the average: 1st ${pc(r.weakest.first.gap)} (t ${r.weakest.first.t.toFixed(1)})  2nd ${pc(r.weakest.second.gap)} (t ${r.weakest.second.t.toFixed(1)})  ${pc(r.weakest.yearly, 1)}/yr`);
}
console.log(`\nWrote ${target}`);
