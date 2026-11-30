// Checks stock-selection rules on data where no company is missing.
//
//   npm run backtest:french
//
// This site's own stock history holds only companies that are still large
// today, which flatters every result. Kenneth French's data library publishes
// monthly returns for US stocks sorted into tenths on one measure at a time,
// built from the CRSP database of every listed stock including the ones that
// later failed or were delisted. It is free and is the standard reference.
//
// Fifteen rules are read. For each, the tenth that the published research says
// should do best was written down before scoring (`good` below). The question
// is the one asked everywhere on this site: did that tenth beat the average of
// all ten by two standard errors in both halves? It is asked twice, over the
// whole record and over 2001 onward, and with stocks counted equally and by
// size. Writes src/lib/french-results.ts.
import { inflateRawSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const RULES = [
  { id: "momentum", file: "10_Portfolios_Prior_12_2", good: "high", label: "Past year's winners", blurb: "Biggest gain over the past twelve months, skipping the latest one.", need: "prices" },
  { id: "reversal1", file: "10_Portfolios_Prior_1_0", good: "low", label: "Last month's losers", blurb: "Biggest fall over the latest month, on the idea that sharp drops bounce.", need: "prices" },
  { id: "reversal60", file: "10_Portfolios_Prior_60_13", good: "low", label: "Five-year losers", blurb: "Weakest over the five years before the latest one.", need: "prices" },
  { id: "size", file: "Portfolios_Formed_on_ME", good: "low", label: "Smallest companies", blurb: "The smallest tenth by market value.", need: "prices" },
  { id: "variance", file: "Portfolios_Formed_on_VAR", good: "low", label: "Steadiest stocks", blurb: "Smallest daily swings over the past two months.", need: "prices" },
  { id: "resvar", file: "Portfolios_Formed_on_RESVAR", good: "low", label: "Steadiest after the market's pull", blurb: "Smallest daily swings once the market's own moves are taken out.", need: "prices" },
  { id: "beta", file: "Portfolios_Formed_on_BETA", good: "low", label: "Least tied to the market", blurb: "Lowest sensitivity to the market's moves.", need: "prices" },
  { id: "value", file: "Portfolios_Formed_on_BE-ME", good: "high", label: "Cheapest on book value", blurb: "Highest book value for the price.", need: "filings" },
  { id: "earnings", file: "Portfolios_Formed_on_E-P", good: "high", label: "Cheapest on earnings", blurb: "Highest earnings for the price.", need: "filings" },
  { id: "cashflow", file: "Portfolios_Formed_on_CF-P", good: "high", label: "Cheapest on cash flow", blurb: "Highest cash flow for the price.", need: "filings" },
  { id: "dividend", file: "Portfolios_Formed_on_D-P", good: "high", label: "Highest dividend yield", blurb: "Highest dividends for the price, among payers.", need: "filings" },
  { id: "profit", file: "Portfolios_Formed_on_OP", good: "high", label: "Most profitable", blurb: "Highest operating profit against book value.", need: "filings" },
  { id: "investment", file: "Portfolios_Formed_on_INV", good: "low", label: "Slowest-growing balance sheets", blurb: "Smallest growth in total assets: companies investing cautiously.", need: "filings" },
  { id: "accruals", file: "Portfolios_Formed_on_AC", good: "low", label: "Lowest accruals", blurb: "Earnings backed by cash rather than by accounting entries.", need: "filings" },
  { id: "issuance", file: "Portfolios_Formed_on_NI", good: "low", label: "Fewest new shares issued", blurb: "Smallest growth in share count, among companies that issued shares.", need: "filings" },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Downloads one of the library's zipped tables and returns its lines. */
async function fetchLines(file) {
  const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  // A zip's index sits at the end of the file. Read the first entry from it.
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1").split(/\r?\n/);
}

/**
 * The monthly table under a heading, as [YYYY-MM, ten returns as fractions].
 * Every file ends its columns with the ten tenths, lowest first, whatever
 * comes before them. Headings are spelled several ways across files.
 */
function table(lines, pattern) {
  const start = lines.findIndex((line) => pattern.test(line));
  if (start < 0) throw new Error(`Table not found: ${pattern}`);
  const head = lines[start + 1].split(",").map((cell) => cell.trim());
  const firstTenth = head.at(-10);
  const lastTenth = head.at(-1);
  if (!/^Lo/.test(firstTenth) || !/^Hi/.test(lastTenth)) throw new Error(`Unexpected columns: ${head.join("|")}`);
  const rows = [];
  for (let i = start + 2; i < lines.length; i++) {
    const cells = lines[i].split(",").map((cell) => cell.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const values = cells.slice(-10).map(Number);
    // Missing months are marked with -99.99 or -999.
    if (cells.length !== head.length || values.some((v) => !Number.isFinite(v) || v <= -99)) continue;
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
  { id: "equal", label: "Every stock counted the same", pattern: /Equal Weight(ed)? Returns -- Monthly/i },
  { id: "value", label: "Weighted by company size", pattern: /Value Weight(ed)? Returns -- Monthly/i },
];
// The same span this site's own test covers, and the whole record.
const SPANS = [
  { id: "ours", label: "Since 2001, the span of this site's own test", from: "2001-02" },
  { id: "all", label: "The whole record", from: "0000-00" },
];

let note = "";
const rules = [];
for (const rule of RULES) {
  const lines = await fetchLines(rule.file);
  if (!note) note = lines[0].trim();
  const rows = [];
  for (const weight of WEIGHTS) {
    const data = table(lines, weight.pattern);
    for (const span of SPANS) {
      const cut = data.filter((row) => row.month >= span.from);
      if (cut.length < 48) continue;
      const avg = cut.map((row) => mean(row.r));
      const pick = rule.good === "high" ? 9 : 0;
      const top = cut.map((row) => row.r[pick]);
      const bottom = cut.map((row) => row.r[9 - pick]);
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
        verdict: first.t >= 2 && second.t >= 2 ? "holds in both halves" : first.t <= -2 && second.t <= -2 ? "backwards in both halves" : "no edge",
        winMonths: topGap.filter((g) => g > 0).length / cut.length,
        top: curve(top),
        average: curve(avg),
        // The tenth at the other end, which the rule says should do worst.
        weakest: { first: stretch(bottomGap.slice(0, half)), second: stretch(bottomGap.slice(half)), ...curve(bottom) },
      });
    }
  }
  rules.push({ id: rule.id, label: rule.label, blurb: rule.blurb, good: rule.good, need: rule.need, rows });
  process.stdout.write(".");
  await sleep(400);
}
console.log("");

// One more, fixed before it was run (research/plan-2026-11-30.json, item 1): the
// winners rule among the BIGGEST companies only, weighted by size. This is the
// closest complete-data stand-in for what this site's own list and its pretend
// account do, which rank companies worth $1 billion or more. Twenty-five
// portfolios: five sizes by five levels of past-year gain. The claim tested is
// that the biggest fifth's strongest fifth beats the biggest fifth's average.
const bigLines = await fetchLines("25_Portfolios_ME_Prior_12_2");
const bigStart = bigLines.findIndex((line) => /Value Weight(ed)? Returns -- Monthly/i.test(line));
const bigHead = bigLines[bigStart + 1].split(",").map((cell) => cell.trim());
if (bigHead.length !== 26) throw new Error(`Unexpected columns in the 25-portfolio file: ${bigHead.length}`);
const bigData = [];
for (let i = bigStart + 2; i < bigLines.length; i++) {
  const cells = bigLines[i].split(",").map((cell) => cell.trim());
  if (!/^\d{6}$/.test(cells[0])) break;
  // The last five columns are the biggest fifth, weakest past year first.
  const values = cells.slice(-5).map(Number);
  if (cells.length !== 26 || values.some((v) => !Number.isFinite(v) || v <= -99)) continue;
  bigData.push({ month: `${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, r: values.map((v) => v / 100) });
}
const bigMomentum = SPANS.map((span) => {
  const cut = bigData.filter((row) => row.month >= span.from);
  const avg = cut.map((row) => mean(row.r));
  const top = cut.map((row) => row.r[4]);
  const gaps = top.map((r, k) => r - avg[k]);
  const half = Math.floor(cut.length / 2);
  const first = stretch(gaps.slice(0, half));
  const second = stretch(gaps.slice(half));
  return { span: span.id, spanLabel: span.label, from: cut[0].month, to: cut.at(-1).month, months: cut.length, first, second, recent: stretch(gaps.slice(-60)), verdict: first.t >= 2 && second.t >= 2 ? "holds in both halves" : "no edge", top: curve(top), average: curve(avg) };
});

const out = { generatedAt: new Date().toISOString(), source: BASE, note, rows: rules.find((r) => r.id === "momentum").rows, rules, bigMomentum };
const header = `// Generated by \`npm run backtest:french\` (scripts/backtest-french.mjs). Do not edit by hand.
export type FrenchStretch = { months: number; gap: number; t: number };
export type FrenchRow = { weight: "equal" | "value"; weightLabel: string; span: "ours" | "all"; spanLabel: string; from: string; to: string; months: number; first: FrenchStretch; second: FrenchStretch; recent: FrenchStretch; verdict: "holds in both halves" | "backwards in both halves" | "no edge"; winMonths: number; top: { yearly: number; worstFall: number }; average: { yearly: number; worstFall: number }; weakest: { first: FrenchStretch; second: FrenchStretch; yearly: number; worstFall: number } };
/** One rule: which end of the sort the research favors, what it needs to be ranked (prices alone, or company filings), and its four tests. */
export type FrenchRule = { id: string; label: string; blurb: string; good: "high" | "low"; need: "prices" | "filings"; rows: FrenchRow[] };

/** \`rows\` is the past-year's-winners rule, kept at the top level for the pages that check it. */
/** The winners rule among the biggest fifth of companies only, weighted by size. */
export type FrenchBigRow = { span: "ours" | "all"; spanLabel: string; from: string; to: string; months: number; first: FrenchStretch; second: FrenchStretch; recent: FrenchStretch; verdict: "holds in both halves" | "no edge"; top: { yearly: number; worstFall: number }; average: { yearly: number; worstFall: number } };

export const frenchResults: { generatedAt: string; source: string; note: string; rows: FrenchRow[]; rules: FrenchRule[]; bigMomentum: FrenchBigRow[] } = `;
const target = fileURLToPath(new URL("../src/lib/french-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x, d = 2) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(d)}%`.padStart(7);
console.log(note);
for (const span of SPANS) {
  console.log(`\n${span.label}. The favored tenth minus the average of all ten, per month: first half, second half, last five years.`);
  for (const rule of rules) {
    const cell = (weight) => {
      const r = rule.rows.find((row) => row.span === span.id && row.weight === weight);
      return r ? `${pc(r.first.gap)} (${r.first.t.toFixed(1)}) ${pc(r.second.gap)} (${r.second.t.toFixed(1)}) ${pc(r.recent.gap)}  ${r.verdict.replace(" in both halves", "").padEnd(9)}` : "".padEnd(52);
    };
    const from = rule.rows.find((row) => row.span === span.id)?.from ?? "";
    console.log(`  ${rule.label.padEnd(33)} ${from}  equal: ${cell("equal")} | by size: ${cell("value")}`);
  }
}
console.log("\nWinners among the biggest fifth of companies, by size, against that fifth's average:");
for (const b of bigMomentum) console.log(`  ${b.spanLabel.padEnd(46)} ${b.from}  1st ${pc(b.first.gap)} (${b.first.t.toFixed(1)})  2nd ${pc(b.second.gap)} (${b.second.t.toFixed(1)})  last 5y ${pc(b.recent.gap)}  top ${pc(b.top.yearly, 1)}/yr vs ${pc(b.average.yearly, 1)}/yr  ${b.verdict}`);
console.log(`\nWrote ${target}`);
