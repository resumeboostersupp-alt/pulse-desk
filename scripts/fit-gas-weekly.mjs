// Registered test: 2026-12-02-gas-weekly-3day (research/register.json). Fit side only: frozen before any crowd
// price is read. No exchange host is asked and no crowd price or outcome is read here.
//
//   node scripts/fit-gas-weekly.mjs
//
// Writes research/frozen/gas-weekly-fit.json and src/lib/gas-fit.ts (generated). Re-running reads every download
// from data/cache/gas-weekly/ and reproduces both files byte for byte except "frozenAt" (kept from the first run when
// the frozen file exists and its data hashes match).
//
// DATA (EIA's public history pages on www.eia.gov; no key, not the keyed api.eia.gov):
//   retail  EMM_EPMR_PTE_NUS_DPG  US regular gasoline, all formulations, weekly (Monday) survey price, $/gal
//           https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMM_EPMR_PTE_NUS_DPG&f=W
//   spot    EER_EPMRU_PF4_Y35NY_DPG  New York Harbor conventional gasoline, regular, daily spot, $/gal
//           https://www.eia.gov/dnav/pet/hist/EER_EPMRU_PF4_Y35NY_DPGD.htm
// The entry names the file PET_PRI_SPT_S1_D.xls. That is an old binary Excel file; no parser for it is installed
// (node_modules has hyparquet only), so the same EIA series are read from EIA's public HTML history pages instead.
// The spot table's only series named "RBOB" is Los Angeles RBOB, a California blend; the New York Harbor conventional
// regular series from the same table is used as the national wholesale gasoline price (fixed before fitting).
//
// MODEL (fixed before fitting). Origin t = an EIA survey Monday.
//   dR7 = retail(t) - retail(t-7)                      the last 7 days' retail change
//   dW  = mean spot over calendar days [t-9, t-3] minus mean spot over [t-16, t-10]
//         (last week's wholesale change, lagged 3+ days because EIA posts spot prices once a week, on Wednesday)
//   drift over h days = (h/7) * (a*dR7 + b*dW), no intercept
//   a, b by least squares on target retail(t+7) - retail(t).
//   Error table: the 7-day residuals (in sample, whole fit window); for h = 1..7 days the residuals are scaled by
//   (h/7)^k, where k is the slope of log(RMS error) on log(horizon) measured at 7, 14, 21 and 28 days with the same
//   frozen a, b. EIA's survey is weekly, so only the 7-day errors are measured directly; h < 7 rests on k.
//
// FIT-SIDE PLACEBO (diagnostic, not the registered decision): fit a, b on origins before 2022-01-01, then on origins
// 2022-01-03 to 2024-12-23 compare 7-day errors of the full model against drift = 0 (pure persistence). The full
// model must have the lower mean squared error. The registered placebos are scored on the exam, not here.
// The second registered placebo (RBOB shifted 26-78 weeks, 200 shifts) needs refits on shifted data; those 200
// refits are frozen here (seeded) so the exam can score them without fitting anything after seeing a result.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { refuseAtStart } from "./refused-guard.mjs";
// dataaudit9 stage B: gasprices.aaa.com is on the refused list (scope everywhere): stop before any request.
refuseAtStart(["gasprices.aaa.com"], "fit-gas-weekly.mjs");

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const ENTRY_ID = "2026-12-02-gas-weekly-3day";
const CACHE = here("../data/cache/gas-weekly/");
const OUT_JSON = here("../research/frozen/gas-weekly-fit.json");
const OUT_TS = here("../src/lib/gas-fit.ts");
const UA = "PulseDesk/1.0 (personal research)";
const FIT_FROM = "2010-01-01";
const FIT_TO = "2024-12-31"; // every date read for the fit, targets included, is on or before this
const HOLD_FROM = "2022-01-01";
const QUANT_P = Array.from({ length: 99 }, (_, i) => (i + 1) / 100);
const SHIFTS = 200, SHIFT_MIN_W = 26, SHIFT_MAX_W = 78, SEED = 20261202;

const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === ENTRY_ID);
if (!entry) throw new Error("The registered test is missing from research/register.json.");

// ---------- download (one reader per host, paced, cached) ----------
const SOURCES = {
  retail: { file: "retail_w.html", url: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMM_EPMR_PTE_NUS_DPG&f=W" },
  spot: { file: "spot_nyh_d.html", url: "https://www.eia.gov/dnav/pet/hist/EER_EPMRU_PF4_Y35NY_DPGD.htm" },
  aaa: { file: "aaa_national.html", url: "https://gasprices.aaa.com/" },
};
let lastAsk = 0;
async function cached(key) {
  const { file, url } = SOURCES[key];
  const path = `${CACHE}${file}`;
  if (existsSync(path)) return readFileSync(path, "utf8");
  const wait = 1500 - (Date.now() - lastAsk);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastAsk = Date.now();
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(30000) });
  if (res.status !== 200) throw new Error(`${new URL(url).host} answered ${res.status}; stop and report (no retry with another client).`);
  const text = await res.text();
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(path, text);
  return text;
}
const sha = (s) => createHash("sha256").update(s).digest("hex");

// ---------- parse ----------
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const DAY = 86_400_000;
const dayNum = (s) => Date.parse(`${s}T00:00:00Z`) / DAY;
const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);

function parseWeekly(html) {
  const out = new Map();
  const rowRe = /<td class='B6'>&nbsp;&nbsp;(\d{4})-([A-Z][a-z]{2})<\/td>([\s\S]*?)<\/tr>/g;
  for (const m of html.matchAll(rowRe)) {
    const y = Number(m[1]);
    const cells = [...m[3].matchAll(/<td class='B5'>(\d{2})\/(\d{2})&nbsp;<\/td>\s*<td class='B3'>([\d.]*)/g)];
    for (const c of cells) {
      const v = Number(c[3]);
      if (!c[3] || !Number.isFinite(v)) continue;
      out.set(Date.UTC(y, Number(c[1]) - 1, Number(c[2])) / DAY, v);
    }
  }
  return out;
}
function parseDaily(html) {
  const out = new Map();
  const rowRe = /<td class='B6'>&nbsp;&nbsp;(\d{4}) ([A-Z][a-z]{2})-\s*(\d{1,2}) to [^<]*<\/td>([\s\S]*?)<\/tr>/g;
  for (const m of html.matchAll(rowRe)) {
    const start = Date.UTC(Number(m[1]), MON[m[2]], Number(m[3])) / DAY;
    const cells = [...m[4].matchAll(/<td class='B3'>([^<]*)<\/td>/g)].map((c) => c[1].trim());
    cells.forEach((c, i) => {
      const v = Number(c);
      if (c && Number.isFinite(v) && v > 0) out.set(start + i, v);
    });
  }
  return out;
}

// ---------- model pieces (mirrored in src/lib/gas-model.ts; the test checks they agree on a frozen example) ----------
function meanSpot(spot, from, to) {
  let s = 0, n = 0;
  for (let d = from; d <= to; d++) if (spot.has(d)) { s += spot.get(d); n++; }
  return n >= 2 ? s / n : null;
}
const wholesaleChange = (spot, t) => {
  const w1 = meanSpot(spot, t - 9, t - 3);
  const w0 = meanSpot(spot, t - 16, t - 10);
  return w1 == null || w0 == null ? null : w1 - w0;
};
function rows(retail, spot, from, to, hDays = 7, spotShiftDays = 0) {
  const shifted = spotShiftDays ? new Map([...spot].map(([d, v]) => [d + spotShiftDays, v])) : spot;
  const out = [];
  for (const [t, r] of retail) {
    if (t < dayNum(from) || t + hDays > dayNum(to)) continue;
    const prev = retail.get(t - 7), next = retail.get(t + hDays);
    if (prev == null || next == null) continue;
    const dW = wholesaleChange(shifted, t);
    if (dW == null) continue;
    out.push({ t, dR7: r - prev, dW, y: next - r });
  }
  return out.sort((x, y) => x.t - y.t);
}
function ols2(rs) {
  let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
  for (const { dR7: x, dW: w, y: z } of rs) { sxx += x * x; sxy += x * w; syy += w * w; sxz += x * z; syz += w * z; }
  const det = sxx * syy - sxy * sxy;
  return { a: (syy * sxz - sxy * syz) / det, b: (sxx * syz - sxy * sxz) / det };
}
const round = (x, d = 6) => Math.round(x * 10 ** d) / 10 ** d;
const quantile = (sorted, p) => {
  const i = p * (sorted.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
};
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- run ----------
const retailHtml = await cached("retail");
const spotHtml = await cached("spot");
const retailAll = parseWeekly(retailHtml);
const spotAll = parseDaily(spotHtml);
const cut = (m) => new Map([...m].filter(([d]) => d <= dayNum(FIT_TO)));
const retail = cut(retailAll), spot = cut(spotAll);
console.log(`Retail weeks parsed: ${retailAll.size} (${dayStr(Math.min(...retailAll.keys()))} to ${dayStr(Math.max(...retailAll.keys()))}); spot days: ${spotAll.size} (${dayStr(Math.min(...spotAll.keys()))} to ${dayStr(Math.max(...spotAll.keys()))}).`);
console.log(`Kept for the fit (on or before ${FIT_TO}): ${retail.size} retail weeks, ${spot.size} spot days.`);

const fitRows = rows(retail, spot, FIT_FROM, FIT_TO);
const { a, b } = ols2(fitRows);
const resid = fitRows.map((r) => r.y - (a * r.dR7 + b * r.dW));
const rms = (xs) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length);
console.log(`\nFit ${FIT_FROM} to ${FIT_TO}: n = ${fitRows.length} weeks; a = ${a.toFixed(4)} (last 7 days' retail change), b = ${b.toFixed(4)} (lagged wholesale change). 7-day RMS error ${rms(resid).toFixed(4)} $/gal; persistence RMS ${rms(fitRows.map((r) => r.y)).toFixed(4)}.`);

// horizon exponent k from 7, 14, 21, 28 days (same a, b; drift scaled by h/7)
const horizons = [7, 14, 21, 28].map((h) => {
  const rs = rows(retail, spot, FIT_FROM, FIT_TO, h);
  return { h, n: rs.length, rms: rms(rs.map((r) => r.y - (h / 7) * (a * r.dR7 + b * r.dW))) };
});
const lx = horizons.map((x) => Math.log(x.h)), ly = horizons.map((x) => Math.log(x.rms));
const mx = lx.reduce((s, x) => s + x, 0) / 4, my = ly.reduce((s, x) => s + x, 0) / 4;
const k = lx.reduce((s, x, i) => s + (x - mx) * (ly[i] - my), 0) / lx.reduce((s, x) => s + (x - mx) ** 2, 0);
console.log(`Horizon RMS: ${horizons.map((x) => `${x.h}d ${x.rms.toFixed(4)} (n ${x.n})`).join("; ")}; k = ${k.toFixed(3)}.`);

const sortedResid = [...resid].sort((x, y) => x - y);
const q7 = QUANT_P.map((p) => quantile(sortedResid, p));
const errorTable = Array.from({ length: 7 }, (_, i) => {
  const h = i + 1, s = (h / 7) ** k;
  return { daysAhead: h, scale: round(s, 4), rms: round(rms(resid) * s, 4), quantiles: q7.map((q) => round(q * s, 4)) };
});

// fit-side placebo (diagnostic): held out in time
const trainRows = rows(retail, spot, FIT_FROM, "2021-12-31");
const testRows = rows(retail, spot, HOLD_FROM, FIT_TO);
const tr = ols2(trainRows);
const mse = (xs) => xs.reduce((s, x) => s + x * x, 0) / xs.length;
const mae = (xs) => xs.reduce((s, x) => s + Math.abs(x), 0) / xs.length;
const eFull = testRows.map((r) => r.y - (tr.a * r.dR7 + tr.b * r.dW));
const ePers = testRows.map((r) => r.y);
// bootstrap of the MSE gap by 4-week blocks, for an honest sense of size (diagnostic)
const rnd = mulberry32(SEED);
const d2 = testRows.map((_, i) => ePers[i] ** 2 - eFull[i] ** 2);
const boots = [];
for (let s = 0; s < 2000; s++) {
  let sum = 0, n = 0;
  while (n < d2.length) { const st = Math.floor(rnd() * (d2.length - 3)); for (let j = 0; j < 4 && n < d2.length; j++, n++) sum += d2[st + j]; }
  boots.push(sum / n);
}
boots.sort((x, y) => x - y);
const placebo = {
  label: "DIAGNOSTIC (fit side, not the registered decision): drift = 0 must score worse than the full model on a held-out-in-time slice of the fit data.",
  trainOrigins: { from: dayStr(trainRows[0].t), to: dayStr(trainRows.at(-1).t), n: trainRows.length, a: round(tr.a, 4), b: round(tr.b, 4) },
  heldOutOrigins: { from: dayStr(testRows[0].t), to: dayStr(testRows.at(-1).t), n: testRows.length },
  mseFull: round(mse(eFull), 6), msePersistence: round(mse(ePers), 6), maeFull: round(mae(eFull), 4), maePersistence: round(mae(ePers), 4),
  mseGap90: [round(quantile(boots, 0.05), 6), round(quantile(boots, 0.95), 6)],
  persistenceWorse: mse(ePers) > mse(eFull),
};
console.log(`\nPlacebo (diagnostic), held out ${placebo.heldOutOrigins.from} to ${placebo.heldOutOrigins.to} (n ${testRows.length}), trained a ${tr.a.toFixed(4)}, b ${tr.b.toFixed(4)}: MSE full ${placebo.mseFull} vs persistence ${placebo.msePersistence}; MAE ${placebo.maeFull} vs ${placebo.maePersistence}; MSE gap (persistence minus full) 90% block-bootstrap interval [${placebo.mseGap90.join(", ")}]. Persistence worse: ${placebo.persistenceWorse ? "YES" : "NO"}.`);

// shifted-wholesale refits for the exam's second placebo (seeded, frozen now)
const rs2 = mulberry32(SEED + 1);
const shifted = [];
for (let s = 0; s < SHIFTS; s++) {
  const weeks = SHIFT_MIN_W + Math.floor(rs2() * (SHIFT_MAX_W - SHIFT_MIN_W + 1));
  // Always backward in time (each origin is paired with spot prices 26-78 weeks OLDER). A forward shift would pair a
  // 2026-27 exam event with spot prices from up to 78 weeks after it, which do not exist before the 2027-12-31
  // decision, so those shifts could never be scored. (Reviewer fix, 2026-12-02; the main fit a, b, k, table unchanged.)
  rs2(); // the old sign draw, kept so the week draws stay on the same random stream
  const shiftDays = weeks * 7;
  const rr = rows(retail, spot, FIT_FROM, FIT_TO, 7, shiftDays);
  const f = ols2(rr);
  const res = rr.map((r) => r.y - (f.a * r.dR7 + f.b * r.dW)).sort((x, y) => x - y);
  shifted.push({ shiftDays, a: round(f.a, 6), b: round(f.b, 6), n: rr.length, q7: QUANT_P.map((p) => round(quantile(res, p), 4)) });
}

// AAA - EIA gap, only from what gas-prices.ts reads (the AAA page: today, yesterday, week, month, year ago)
let aaaGap = null;
try {
  const html = await cached("aaa");
  const { parseAaaNational } = await import("../src/lib/outside/gas-prices.ts");
  const g = parseAaaNational(html);
  if (g && g.asOf) {
    const t0 = dayNum(g.asOf);
    const pairs = [["today", 0, g.current], ["yesterday", 1, g.yesterday], ["weekAgo", 7, g.weekAgo], ["monthAgo", 30, g.monthAgo], ["yearAgo", 365, g.yearAgo]]
      .filter(([, , v]) => v != null)
      .map(([name, back, v]) => {
        const d = t0 - back;
        const mon = [...retailAll.keys()].filter((m) => m <= d).sort((x, y) => y - x)[0];
        return { aaa: name, aaaDate: `${dayStr(d)}${name === "monthAgo" ? " (approx.)" : ""}`, aaaPrice: v, eiaMonday: dayStr(mon), eiaPrice: retailAll.get(mon), gap: round(v - retailAll.get(mon), 4) };
      });
    aaaGap = { asOf: g.asOf, pairs, note: "AAA minus EIA on the nearest EIA survey Monday on or before each AAA date. A handful of points from the AAA page's own five figures, outside the fit window; a level gap does not move the model (it starts from AAA's own price and uses only changes), but a difference in how fast the two move would." };
  }
} catch (e) {
  aaaGap = { error: String(e?.message ?? e) };
}
console.log(`\nAAA - EIA gap: ${aaaGap?.pairs ? aaaGap.pairs.map((p) => `${p.aaa} ${p.gap >= 0 ? "+" : ""}${p.gap.toFixed(3)}`).join("; ") : JSON.stringify(aaaGap)}`);

// frozen example for the TS mirror test
const ex = fitRows.at(-1);
const example = { origin: dayStr(ex.t), dR7: round(ex.dR7, 6), dW: round(ex.dW, 6), spotWindow: [...spot].filter(([d]) => d >= ex.t - 16 && d <= ex.t - 3).map(([d, v]) => ({ date: dayStr(d), price: v })).sort((x, y) => (x.date < y.date ? -1 : 1)) };

const hashes = { retail: sha(retailHtml), spot: sha(spotHtml) };
let frozenAt = new Date().toISOString();
if (existsSync(OUT_JSON)) {
  const prev = JSON.parse(readFileSync(OUT_JSON, "utf8"));
  if (prev.dataHashes?.retail === hashes.retail && prev.dataHashes?.spot === hashes.spot) frozenAt = prev.frozenAt;
}
const fit = {
  entryId: ENTRY_ID,
  frozenAt,
  frozenBeforeAnyCrowdPrice: true,
  fitWindow: { from: FIT_FROM, to: FIT_TO, firstOrigin: dayStr(fitRows[0].t), lastOrigin: dayStr(fitRows.at(-1).t) },
  n: fitRows.length,
  a: round(a, 6),
  b: round(b, 6),
  k: round(k, 4),
  horizonRms: horizons.map((x) => ({ h: x.h, n: x.n, rms: round(x.rms, 4) })),
  rms7: round(rms(resid), 4),
  quantileP: QUANT_P,
  errorTable,
  model: "price on settle day = AAA today + (h/7) * (a * (AAA today - AAA a week ago) + b * dW) + error(h); chance above $X = share of the error table above X - centre. dW = mean NY Harbor conventional gasoline spot over calendar days [t-9, t-3] minus over [t-16, t-10], t = the day of the AAA figure used.",
  sources: {
    retail: { series: "EMM_EPMR_PTE_NUS_DPG", url: SOURCES.retail.url, cache: `data/cache/gas-weekly/${SOURCES.retail.file}` },
    wholesale: { series: "EER_EPMRU_PF4_Y35NY_DPG", url: SOURCES.spot.url, cache: `data/cache/gas-weekly/${SOURCES.spot.file}`, why: "The entry names PET_PRI_SPT_S1_D.xls; no .xls parser is installed, so EIA's public HTML history page of the same table is read. That table's only RBOB series is Los Angeles (California blend); New York Harbor conventional regular is used as the national wholesale price, fixed before fitting." },
  },
  dataHashes: hashes,
  settlementNote: "The question settles on AAA's national average (gasprices.aaa.com); the fit uses EIA's weekly survey, a different sample of stations taken on Mondays. The fit uses only changes, so a steady level gap does not matter; a difference in timing or speed between the two would add error the table does not hold. Only the 7-day errors are measured; 1-6 day errors are the 7-day ones scaled by (h/7)^k.",
  placeboFitSide: placebo,
  shiftedWholesalePlacebo: { seed: SEED + 1, shifts: shifted.length, revised: "2026-12-02 reviewer fix: shifts are now all backward (older spot prices); the first version drew a random sign and 102 of 200 shifts were forward, which could not be scored on 2026-27 events. The main model's a, b, k and error table did not change (same fitVersion).", rule: "spot series moved by 26-78 whole weeks back in time (origin t paired with spot from t minus the shift), then a, b and the 7-day error quantiles refit on the same window; for exam use only, scored the same way as the real model with errors scaled by the real model's k", fits: shifted },
  aaaEiaGap: aaaGap,
  mirrorExample: example,
  wayback: "No Wayback (web.archive.org) request was made.",
};
mkdirSync(here("../research/frozen/"), { recursive: true });
writeFileSync(OUT_JSON, `${JSON.stringify(fit, null, 1)}\n`);
const fitVersion = sha(JSON.stringify({ a: fit.a, b: fit.b, k: fit.k, q: errorTable.map((e) => e.quantiles) })).slice(0, 16);
const ts = `// GENERATED by scripts/fit-gas-weekly.mjs from research/frozen/gas-weekly-fit.json. Do not edit by hand.
// The frozen fit for the registered test ${ENTRY_ID} (frozen ${frozenAt.slice(0, 10)}, before any crowd price was read).

export type GasFit = {
  entryId: string;
  fitVersion: string;
  frozenOn: string;
  fitWindow: { from: string; to: string };
  n: number;
  /** Weight on the last 7 days' retail change. */
  a: number;
  /** Weight on last week's wholesale gasoline change (lagged 3+ days). */
  b: number;
  /** Error growth with horizon: error(h) = error(7) * (h/7)^k. */
  k: number;
  quantileP: readonly number[];
  /** errorTable[h-1] = error quantiles in $/gal at h days ahead, at the probabilities in quantileP. */
  errorTable: readonly (readonly number[])[];
};

export const GAS_FIT: GasFit = {
  entryId: ${JSON.stringify(ENTRY_ID)},
  fitVersion: ${JSON.stringify(fitVersion)},
  frozenOn: ${JSON.stringify(frozenAt.slice(0, 10))},
  fitWindow: { from: ${JSON.stringify(FIT_FROM)}, to: ${JSON.stringify(FIT_TO)} },
  n: ${fit.n},
  a: ${fit.a},
  b: ${fit.b},
  k: ${fit.k},
  quantileP: ${JSON.stringify(QUANT_P)},
  errorTable: [
${errorTable.map((e) => `    ${JSON.stringify(e.quantiles)},`).join("\n")}
  ],
};
`;
writeFileSync(OUT_TS, ts);
console.log(`\nWrote ${OUT_JSON} and ${OUT_TS} (fit version ${fitVersion}).`);
