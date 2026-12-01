// Do US stocks earn more around the turn of each month?
//
//   node scripts/backtest-turn-of-month.mjs            (uses the cached downloads)
//   node scripts/backtest-turn-of-month.mjs --refresh  (downloads them again)
//
// Register entry: research/register.json, id "2026-12-01-turn-of-month",
// written down on 2026-12-01 before any of this data was read.
//
// The claim: the stock market's daily gain, after taking off what Treasury bills
// paid, is bigger from the last trading day of a month through the third
// trading day of the next month (days -1, +1, +2, +3) than on the month's other
// days. Each month gives one number: the window's average day minus the other
// days' average day. Months are the unit. The rule passes only if that number
// is above zero by two standard errors in ALL THREE periods: 1926-1987 (before
// it was published), 1988-2005 (the best-known confirming study's sample) and
// 2006-2025 (after that study ended).
//
// Data: Kenneth French's daily market-minus-bills and bills series, built from
// the CRSP file of every listed US stock. SPY from 1993 is shown for reference
// only. Also reported, as the entry requires: Etula and co-authors' day -8 to -4
// window; the Saturday sessions the exchange held before 1952; and a "money
// version" (hold stocks only in the window, bills otherwise, after a 0.05% cost
// per round trip) against simply holding, with the plain warning that it earns
// less in total and every gain is short-term for tax. A placebo window in the
// middle of the month is run the same way and must not pass.
//
// Writes src/lib/turn-of-month-results.ts.
import { inflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-turn-of-month";
const REGISTERED = "2026-12-01";
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const FILE = "F-F_Research_Data_Factors_daily";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const REFRESH = process.argv.includes("--refresh");
const COST = 0.0005; // 0.05% per round trip, as registered.
const PERIODS = [
  { id: "before", label: "Before it was published", from: "1926-07", to: "1987-12" },
  { id: "study", label: "The best-known study's sample", from: "1988-01", to: "2005-12" },
  { id: "after", label: "After that study ended", from: "2006-01", to: "2025-12" },
];

mkdirSync(CACHE, { recursive: true });

/** Downloads (or reads from cache) one of the library's zipped tables and returns its lines. Same zip reading as backtest-french.mjs. */
async function fetchLines(file) {
  const cached = `${CACHE}turn-of-month-${file}.zip`;
  let zip;
  if (!REFRESH && existsSync(cached)) {
    zip = readFileSync(cached);
  } else {
    const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(60000) });
    if (res.status === 429 || res.status === 403) throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
    if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
    zip = Buffer.from(await res.arrayBuffer());
    writeFileSync(cached, zip);
  }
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

/** The daily table: [{ date: YYYY-MM-DD, ex: market minus bills, rf: bills }], as fractions. */
function dailyTable(lines) {
  const start = lines.findIndex((line) => /^\s*,?\s*Mkt-RF/i.test(line));
  if (start < 0) throw new Error("Daily table heading not found.");
  const head = lines[start].split(",").map((cell) => cell.trim());
  const iEx = head.indexOf("Mkt-RF");
  const iRf = head.indexOf("RF");
  if (iEx < 0 || iRf < 0) throw new Error(`Unexpected columns: ${head.join("|")}`);
  const rows = [];
  for (let i = start + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((cell) => cell.trim());
    if (!/^\d{8}$/.test(cells[0])) {
      if (rows.length) break;
      continue;
    }
    const ex = Number(cells[iEx]);
    const rf = Number(cells[iRf]);
    // Missing days are marked with -99.99 or -999.
    if (cells.length !== head.length || !Number.isFinite(ex) || !Number.isFinite(rf) || ex <= -99 || rf <= -99) continue;
    rows.push({ date: `${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`, ex: ex / 100, rf: rf / 100 });
  }
  return rows;
}

/** SPY daily total returns from Yahoo, cached. Reference only. Returns null if Yahoo refuses. */
async function spyDaily() {
  const cached = `${CACHE}turn-of-month-spy.json`;
  if (!REFRESH && existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8"));
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(30000) });
  if (res.status === 429 || res.status === 403) {
    console.log(`Yahoo refused the SPY request (${res.status}). SPY reference skipped; not retried.`);
    return null;
  }
  if (!res.ok) {
    console.log(`Yahoo answered ${res.status} for SPY. SPY reference skipped.`);
    return null;
  }
  const r = (await res.json()).chart.result[0];
  const adj = r.indicators.adjclose?.[0]?.adjclose ?? [];
  const closes = [];
  r.timestamp.forEach((stamp, i) => {
    if (adj[i] != null && Number.isFinite(adj[i]) && adj[i] > 0) closes.push([new Date(stamp * 1000).toISOString().slice(0, 10), adj[i]]);
  });
  writeFileSync(cached, JSON.stringify(closes));
  return closes;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const sd = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
/** Mean, standard error, t and count of a list of monthly gaps. smallestDetectable = 2 SE: the smallest average gap that would have cleared the bar. */
const stat = (gaps) => {
  const se = gaps.length > 1 ? sd(gaps) / Math.sqrt(gaps.length) : 0;
  const m = mean(gaps);
  return { mean: m, se, t: se > 0 ? m / se : 0, count: gaps.length, smallestDetectable: 2 * se };
};

/**
 * Groups trading days into months and gives each month m its turn: day -1 is
 * the last trading day of month m-1, days +1..+3 the first three of month m.
 * "Other days" are month m's remaining days except its own last day, which is
 * day -1 of the next turn. Day -k is the k-th last trading day of month m.
 */
function months(days) {
  const byMonth = new Map();
  for (const d of days) {
    const key = d.date.slice(0, 7);
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(d);
  }
  const keys = [...byMonth.keys()].sort();
  const out = [];
  for (let k = 1; k < keys.length; k++) {
    const prev = byMonth.get(keys[k - 1]);
    const cur = byMonth.get(keys[k]);
    if (cur.length < 12) continue; // a month too short to hold every window; never happens in full months
    const n = cur.length;
    out.push({ month: keys[k], prevLast: prev.at(-1), days: cur, n });
  }
  return out;
}

/** The window-minus-other gap for each month, for a given set of days. */
function gaps(monthsList, pick) {
  return monthsList.map((m) => {
    const { inside, outside } = pick(m);
    return { month: m.month, gap: mean(inside.map((d) => d.ex)) - mean(outside.map((d) => d.ex)) };
  });
}

// Main window: days -1, +1, +2, +3. Other days: +4 through -2 of the same month.
const turn = (m) => ({ inside: [m.prevLast, ...m.days.slice(0, 3)], outside: m.days.slice(3, m.n - 1) });
// Etula and others: days -8 to -4 of the month (8th-last to 4th-last trading day),
// against the month's days outside both that window and the turn window.
const etula = (m) => ({ inside: m.days.slice(m.n - 8, m.n - 3), outside: [...m.days.slice(3, m.n - 8), ...m.days.slice(m.n - 3, m.n - 1)] });
// Placebo: four trading days in mid-month, +9 to +12, against the month's days outside both it and the turn.
const placebo = (m) => ({ inside: m.days.slice(8, 12), outside: [...m.days.slice(3, 8), ...m.days.slice(12, m.n - 1)] });

function byPeriod(list) {
  return PERIODS.map((p) => {
    const cut = list.filter((g) => g.month >= p.from && g.month <= p.to);
    return { id: p.id, label: p.label, from: cut[0]?.month ?? p.from, to: cut.at(-1)?.month ?? p.to, ...stat(cut.map((g) => g.gap)) };
  });
}

/**
 * Money version. Each month's turn: buy at the close of day -2, hold through
 * day +3, then bills until the next turn. 0.05% taken once per round trip (on
 * day +3). Buy-and-hold earns market return every day. Compounded to months;
 * return per unit of risk = average monthly gain over bills / its swing, x sqrt(12).
 */
function money(monthsList, from, to) {
  const cut = monthsList.filter((m) => m.month >= from && m.month <= to);
  const strat = [];
  const hold = [];
  const bill = [];
  for (const m of cut) {
    // One "cycle" per month: day -1 plus all of month m except its last day.
    const cycle = [m.prevLast, ...m.days.slice(0, m.n - 1)];
    let s = 1;
    let h = 1;
    let b = 1;
    cycle.forEach((d, i) => {
      const market = d.ex + d.rf;
      h *= 1 + market;
      b *= 1 + d.rf;
      if (i <= 3) s *= 1 + market;
      else s *= 1 + d.rf;
      if (i === 3) s *= 1 - COST;
    });
    strat.push(s - 1);
    hold.push(h - 1);
    bill.push(b - 1);
  }
  const summary = (r) => {
    const excess = r.map((x, i) => x - bill[i]);
    let level = 1;
    let peak = 1;
    let worst = 0;
    for (const x of r) {
      level *= 1 + x;
      peak = Math.max(peak, level);
      worst = Math.min(worst, level / peak - 1);
    }
    return { yearly: level ** (12 / Math.max(1, r.length)) - 1, growthOf1: level, perRisk: (mean(excess) / sd(excess)) * Math.sqrt(12), worstFall: worst };
  };
  return { from: cut[0]?.month, to: cut.at(-1)?.month, months: cut.length, windowOnly: summary(strat), buyAndHold: summary(hold), bills: summary(bill), daysInvestedShare: (4 * cut.length) / cut.reduce((a, m) => a + m.n, 0) };
}

// ---------------------------------------------------------------- run
const lines = await fetchLines(FILE);
const note = lines.slice(0, 4).map((l) => l.trim()).filter(Boolean).join(" ");
const days = dailyTable(lines);
console.log(`French daily file: ${days.length} trading days, ${days[0].date} to ${days.at(-1).date}.`);
const allMonths = months(days);

const mainGaps = gaps(allMonths, turn);
const periods = byPeriod(mainGaps);
const pass = periods.every((p) => p.t >= 2);
const etulaPeriods = byPeriod(gaps(allMonths, etula));
const placeboPeriods = byPeriod(gaps(allMonths, placebo));
const placeboPass = placeboPeriods.every((p) => p.t >= 2);

// Saturday sessions before 1952.
const saturdays = days.filter((d) => new Date(`${d.date}T12:00:00Z`).getUTCDay() === 6);
const lastSaturday = saturdays.at(-1)?.date ?? null;
const satInWindow = allMonths.filter((m) => m.month <= "1987-12").reduce((a, m) => a + turn(m).inside.filter((d) => new Date(`${d.date}T12:00:00Z`).getUTCDay() === 6).length, 0);
const windowDaysBefore = allMonths.filter((m) => m.month <= "1987-12").length * 4;
// Same first-period test with the Saturday sessions taken out of the calendar (trading days re-counted).
const weekdayMonths = months(days.filter((d) => new Date(`${d.date}T12:00:00Z`).getUTCDay() !== 6));
const noSaturday = byPeriod(gaps(weekdayMonths, turn))[0];
const saturdayOnlyEra = byPeriod(gaps(allMonths.filter((m) => m.month <= "1952-12"), turn))[0];

// Money version, per period and over the whole tested record.
const moneyRows = [...PERIODS.map((p) => ({ id: p.id, label: p.label, ...money(allMonths, p.from, p.to) })), { id: "all", label: "The whole tested record", ...money(allMonths, "1926-07", "2025-12") }];

// SPY, reference only.
let spy = null;
const spyCloses = await spyDaily();
if (spyCloses && spyCloses.length > 300) {
  const spyDays = [];
  for (let i = 1; i < spyCloses.length; i++) spyDays.push({ date: spyCloses[i][0], ex: spyCloses[i][1] / spyCloses[i - 1][1] - 1, rf: 0 });
  // SPY's own total return; bills are the same on every day of a month to within a hair, so the gap is not changed in any way that matters.
  const spyMonths = months(spyDays).filter((m) => m.month <= "2025-12");
  const spyGaps = gaps(spyMonths, turn);
  spy = {
    from: spyGaps[0].month,
    to: spyGaps.at(-1).month,
    all: stat(spyGaps.map((g) => g.gap)),
    since2006: stat(spyGaps.filter((g) => g.month >= "2006-01").map((g) => g.gap)),
  };
}

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  source: `${BASE}${FILE}_CSV.zip`,
  note,
  dataFrom: days[0].date,
  dataTo: days.at(-1).date,
  window: "Trading days -1 (last day of the month before) to +3 (third day of the month)",
  passRule: "The window's average day must beat the month's other days by two standard errors in all three periods.",
  periods,
  pass,
  verdict: pass ? "PASS" : "no pass",
  killed: (periods.find((p) => p.id === "after")?.t ?? 0) < 2,
  etula: { window: "Trading days -8 to -4 (the 8th-last to the 4th-last day of the month)", periods: etulaPeriods },
  placebo: { window: "Trading days +9 to +12, mid-month", periods: placeboPeriods, pass: placeboPass },
  saturdays: { count: saturdays.length, first: saturdays[0]?.date ?? null, last: lastSaturday, windowDaysThatWereSaturdays: satInWindow, windowDaysBefore1988: windowDaysBefore, firstPeriodWithoutSaturdays: noSaturday, upTo1952: saturdayOnlyEra },
  money: { costPerRoundTrip: COST, rows: moneyRows, taxNote: "Every gain from the window-only version comes from holding four trading days, so in a US taxable account it is all short-term gain, taxed as ordinary income; buy-and-hold gains can be long-term. Twelve round trips a year." },
  spy,
};

const header = `// Generated by \`node scripts/backtest-turn-of-month.mjs\` (scripts/backtest-turn-of-month.mjs). Do not edit by hand.
/** One period's monthly gaps (window average day minus other days' average day): mean, standard error, t, months, and 2 SE (the smallest gap that period could have shown as real). */
export type TurnStat = { mean: number; se: number; t: number; count: number; smallestDetectable: number };
export type TurnPeriod = TurnStat & { id: string; label: string; from: string; to: string };
export type TurnMoneyStats = { yearly: number; growthOf1: number; perRisk: number | null; worstFall: number };
export type TurnMoneyRow = { id: string; label: string; from: string; to: string; months: number; windowOnly: TurnMoneyStats; buyAndHold: TurnMoneyStats; bills: TurnMoneyStats; daysInvestedShare: number };
export type TurnOfMonth = {
  generatedAt: string; registerId: string; registered: string; source: string; note: string; dataFrom: string; dataTo: string;
  window: string; passRule: string; periods: TurnPeriod[]; pass: boolean; verdict: "PASS" | "no pass"; killed: boolean;
  etula: { window: string; periods: TurnPeriod[] };
  placebo: { window: string; periods: TurnPeriod[]; pass: boolean };
  saturdays: { count: number; first: string | null; last: string | null; windowDaysThatWereSaturdays: number; windowDaysBefore1988: number; firstPeriodWithoutSaturdays: TurnPeriod; upTo1952: TurnPeriod };
  money: { costPerRoundTrip: number; rows: TurnMoneyRow[]; taxNote: string };
  spy: { from: string; to: string; all: TurnStat; since2006: TurnStat } | null;
};

export const turnOfMonth: TurnOfMonth = `;
const target = fileURLToPath(new URL("../src/lib/turn-of-month-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 2)};\n`);

// ---------------------------------------------------------------- print
const bp = (x) => `${x >= 0 ? "+" : "-"}${Math.abs(10000 * x).toFixed(2)}bp`.padStart(9);
const pc = (x, d = 1) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(d)}%`;
const row = (p) => `  ${p.label.padEnd(32)} ${p.from}..${p.to}  gap ${bp(p.mean)}/day  SE ${bp(p.se)}  t ${p.t.toFixed(2).padStart(5)}  months ${p.count}  (2 SE = ${bp(p.smallestDetectable)})`;
console.log(note);
console.log("\nTurn of the month (days -1..+3) minus the month's other days, average daily excess return:");
periods.forEach((p) => console.log(row(p)));
console.log(`  VERDICT: ${out.verdict}${out.killed ? "  (fails 2006-2025: the effect has faded since it was published)" : ""}`);
console.log("\nEtula window (days -8..-4) minus the month's other days:");
etulaPeriods.forEach((p) => console.log(row(p)));
console.log("\nPlacebo (days +9..+12, mid-month) minus the month's other days. Must not pass:");
placeboPeriods.forEach((p) => console.log(row(p)));
console.log(`  placebo ${placeboPass ? "PASSES (a warning sign)" : "does not pass"}`);
console.log(`\nSaturday sessions: ${saturdays.length}, ${saturdays[0]?.date} to ${lastSaturday}. ${satInWindow} of ${windowDaysBefore} window days before 1988 were Saturdays.`);
console.log(row({ ...noSaturday, label: "1926-1987 with Saturdays dropped" }));
console.log(row({ ...saturdayOnlyEra, label: "1926-1952, Saturdays counted" }));
console.log(`\nMoney version: in stocks only days -1..+3, bills otherwise, ${pc(COST, 2)} per round trip, against buy-and-hold:`);
for (const r of moneyRows) console.log(`  ${r.label.padEnd(32)} ${r.from}..${r.to}  window-only ${pc(r.windowOnly.yearly)}/yr, per-risk ${r.windowOnly.perRisk.toFixed(2)}, worst fall ${pc(r.windowOnly.worstFall)} | hold ${pc(r.buyAndHold.yearly)}/yr, per-risk ${r.buyAndHold.perRisk.toFixed(2)}, worst fall ${pc(r.buyAndHold.worstFall)} | bills ${pc(r.bills.yearly)}/yr | in stocks ${pc(r.daysInvestedShare, 0)} of days`);
console.log(`  ${out.money.taxNote}`);
if (spy) {
  console.log("\nSPY, reference only (its own total return, not minus bills):");
  console.log(`  ${spy.from}..${spy.to}  gap ${bp(spy.all.mean)}/day  t ${spy.all.t.toFixed(2)}  months ${spy.all.count}`);
  console.log(`  2006-01..${spy.to}  gap ${bp(spy.since2006.mean)}/day  t ${spy.since2006.t.toFixed(2)}  months ${spy.since2006.count}`);
}
console.log(`\nWrote ${target}`);
