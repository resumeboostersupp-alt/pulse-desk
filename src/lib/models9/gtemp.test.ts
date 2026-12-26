// models9: gtemp-ytd-v1 (register 2026-12-26-models9-gtemp-ytd-forward). Synthetic kept copies only; `now` injected.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GTEMP_V1, contractLine, firstSource, gtempFields, gtempLine, gtempYear, gtempYearFigure, type Era5Anomaly, type GistempMonth } from "./gtemp-ytd.ts";

const OFFSET = 0.6;
const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** GISTEMP months 2020-01 .. 2026-11 (value by year and month), ERA5 days 2024-08-01 .. `through` at value - OFFSET. */
function kept(through: string, monthValue: (y: number, m: number) => number, lastMonth = "2026-11") {
  const gistemp: GistempMonth[] = [];
  for (let y = 2020; y <= 2026; y++) for (let m = 1; m <= 12; m++) if (`${y}-${pad(m)}` <= lastMonth) gistemp.push({ month: `${y}-${pad(m)}-01`, value: monthValue(y, m) });
  const era5: Era5Anomaly[] = [];
  for (let t = Date.UTC(2024, 7, 1); ; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d > through) break;
    const y = Number(d.slice(0, 4));
    const m = Number(d.slice(5, 7));
    const wiggle = (Number(d.slice(8, 10)) % 2 === 0 ? 0.01 : -0.01) * (daysIn(y, m) % 2 === 0 ? 1 : 1);
    era5.push({ date: d, anomaly: monthValue(y, m) - OFFSET + wiggle });
  }
  return { gistemp, era5 };
}
const flat = (y: number) => (y === 2024 ? 1.28 : y === 2026 ? 1.2 : 1.1);
const NOW = Date.parse("2026-12-26T00:05:00Z");
const NASA = { rules_primary: "If the annual global surface temperature anomaly for 2026, as reported by NASA GISS (GISTEMP), is the highest on record, then the market resolves to Yes.", title: "Will 2026 be the hottest year on record?" };

test("gtempYear reads the event ticker's year", () => {
  assert.equal(gtempYear("KXGTEMP-26"), 2026);
  assert.equal(gtempYear("KXGTEMP-2027"), 2027);
  assert.equal(gtempYear("KXGTEMP-26-T1.5"), 2026);
  assert.equal(gtempYear("KXGTEMP"), null);
});

test("firstSource takes the source named first, primary rule before secondary", () => {
  assert.equal(firstSource(NASA), "NASA");
  assert.equal(firstSource({ rules_primary: "Resolves per NOAA NCEI's Global Climate Report; if NOAA does not publish, NASA GISTEMP is used." }), "NOAA");
  assert.equal(firstSource({ rules_primary: "Resolves Yes if the year is the hottest.", rules_secondary: "Source: Copernicus ERA5." }), "Copernicus");
  assert.equal(firstSource({ rules_primary: "Resolves Yes if the year is the hottest." }), null);
  assert.equal(firstSource({}), null);
});

test("contractLine: record, above and below strikes; anything else is silent", () => {
  assert.deepEqual(contractLine(NASA), { kind: "record" });
  assert.deepEqual(contractLine({ strike_type: "greater", floor_strike: 1.3 }), { kind: "above", strike: 1.3 });
  assert.deepEqual(contractLine({ strike_type: "less", cap_strike: 1.1 }), { kind: "below", strike: 1.1 });
  assert.equal(contractLine({ strike_type: "between", floor_strike: 1.1, cap_strike: 1.2, title: "hottest" }), null);
  assert.equal(contractLine({ title: "Global temperature in 2026" }), null);
});

test("the year's figure: published months plus December from ERA5 days and the 24-month offset", () => {
  const { gistemp, era5 } = kept("2026-12-23", flat);
  const fig = gtempYearFigure(2026, gistemp, era5, NOW);
  assert.ok(typeof fig !== "string", String(fig));
  assert.equal(fig.known, 11);
  assert.equal(fig.offsetN, GTEMP_V1.offsetMonths);
  assert.ok(Math.abs(fig.offset - OFFSET) < 0.005, String(fig.offset));
  assert.equal(fig.estimates.length, 1);
  assert.equal(fig.estimates[0].month, "2026-12");
  assert.equal(fig.estimates[0].days, 23);
  assert.ok(Math.abs(fig.estimates[0].value - 1.2) < 0.01);
  assert.ok(Math.abs(fig.ytd - 1.2) < 0.002, String(fig.ytd));
  assert.deepEqual(fig.record && { year: fig.record.year, value: Math.round(fig.record.value * 100) / 100 }, { year: 2024, value: 1.28 });
  // sd: one missing month, 8 of 31 days unobserved, plus the revision term.
  const s = fig.offsetSd;
  const want = Math.sqrt((s * s + ((31 - 23) / 31) ** 2 * 0.15 ** 2) / 144 + 0.02 ** 2);
  assert.ok(Math.abs(fig.sd - want) < 1e-12);
  assert.equal(fig.era5Last, "2026-12-23");
});

test("no look-ahead: ERA5 days after the write are not read", () => {
  const { gistemp, era5 } = kept("2026-12-31", flat);
  const at = Date.parse("2026-12-10T12:00:00Z");
  const fig = gtempYearFigure(2026, gistemp, era5, at);
  assert.ok(typeof fig !== "string");
  assert.equal(fig.estimates[0].days, 10);
  assert.equal(fig.era5Last, "2026-12-10");
});

test("a missing month with fewer than 7 of its own days uses the last 30 days, with the wider variance", () => {
  const { gistemp, era5 } = kept("2026-12-03", flat);
  const fig = gtempYearFigure(2026, gistemp, era5, Date.parse("2026-12-03T12:00:00Z"));
  assert.ok(typeof fig !== "string");
  assert.equal(fig.estimates[0].days, 3);
  const s = fig.offsetSd;
  assert.ok(Math.abs(fig.sd - Math.sqrt((s * s + 0.15 ** 2) / 144 + 0.02 ** 2)) < 1e-12);
});

test("silent reasons: too few months, too few offset months, no copies", () => {
  const { gistemp, era5 } = kept("2026-12-23", flat, "2026-08");
  assert.match(String(gtempYearFigure(2026, gistemp, era5, NOW)), /only 8 of 2026's months/);
  const short = kept("2026-12-23", flat);
  assert.match(String(gtempYearFigure(2026, short.gistemp, short.era5.filter((d) => d.date >= "2026-01-01"), NOW)), /months hold both series/);
  assert.equal(gtempYearFigure(2026, [], short.era5, NOW), "no kept GISTEMP copy");
  assert.equal(gtempYearFigure(2026, short.gistemp, [], NOW), "no kept ERA5 copy");
});

test("the chance: below the record is low, above it high; strikes; NOAA first is silent", () => {
  const { gistemp, era5 } = kept("2026-12-23", flat);
  const fig = gtempYearFigure(2026, gistemp, era5, NOW);
  const rec = gtempFields(NASA, fig);
  assert.ok(rec.oursGtemp != null && rec.oursGtemp <= 0.01, JSON.stringify(rec));
  assert.equal(rec.oursGtemp != null && rec.gtempRecordYear, 2024);
  const hot = kept("2026-12-23", (y) => (y === 2026 ? 1.4 : flat(y)));
  const recHot = gtempFields(NASA, gtempYearFigure(2026, hot.gistemp, hot.era5, NOW));
  assert.ok(recHot.oursGtemp != null && recHot.oursGtemp >= 0.99);
  const above = gtempFields({ ...NASA, strike_type: "greater", floor_strike: 1.2 }, fig);
  assert.ok(above.oursGtemp != null && Math.abs(above.oursGtemp - 0.5) < 0.1, JSON.stringify(above));
  const below = gtempFields({ ...NASA, strike_type: "less", cap_strike: 1.3 }, fig);
  assert.ok(below.oursGtemp != null && below.oursGtemp >= 0.99);
  const noaa = gtempFields({ ...NASA, rules_primary: "As reported by NOAA NCEI." }, fig);
  assert.deepEqual(noaa, { oursGtemp: null, gtempWhy: "the rule names NOAA first; only NASA GISTEMP is kept", gtempVersion: "gtemp-ytd-v1" });
  assert.equal(gtempFields({ title: "hottest" }, fig).oursGtemp, null);
  assert.equal(gtempFields(NASA, "no kept ERA5 copy").oursGtemp, null);
});

test("the card line says the stored figures and labels the estimate; no bare Infinity, NaN or undefined", () => {
  const { gistemp, era5 } = kept("2026-12-23", flat);
  const line = gtempLine(gtempYearFigure(2026, gistemp, era5, NOW));
  assert.match(line, /^NASA GISTEMP: January to November 2026 averaged \+1\.20°C against 1951-1980; the warmest full year kept is 2024 at \+1\.28°C\. Estimate, not NASA's figure: December near \+1\.20°C \(Copernicus ERA5, 23 days through 2026-12-23\), which would put 2026 near \+1\.20°C/);
  const all = kept("2026-12-23", flat, "2026-12");
  const full = gtempLine(gtempYearFigure(2026, all.gistemp, all.era5, NOW));
  assert.match(full, /All twelve months are published: 2026 averaged \+1\.20°C\./);
  for (const l of [line, full, gtempLine("no kept ERA5 copy")]) assert.doesNotMatch(l, /\b(Infinity|NaN|undefined)\b/);
});

test("the KXGTEMP card no longer says no finished global temperature is wired in, and reads the two kept copies", () => {
  const src = readFileSync(new URL("../market.functions.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /No finished global temperature for this year is wired in/);
  assert.match(src, /gtempForEvent\(eventId, markets, Date\.now\(\)\)/);
  assert.match(src, /loadGistemp\(\{ storeOnly: true \}\), loadEra5\(\{ storeOnly: true \}\)/);
});
