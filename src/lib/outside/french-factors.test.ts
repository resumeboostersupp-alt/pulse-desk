// The Fama-French factor readers against the library's four zip files read live on 2026-12-07 (one request each),
// trimmed to their last 320 days / 30 months and zipped again (deflate), so the unzip path is the real one.
//
//   node --experimental-strip-types --test src/lib/outside/french-factors.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { FACTORS, factorReturns, frenchUrl, joinFactors, lagDays, parseFrenchTable } from "./french-factors.ts";
import { unzipFirst } from "./zip-first.ts";

const zip = (name: string) => readFileSync(new URL(`../__fixtures__/free-feeds/french-${name}.zip`, import.meta.url));
const text = (name: string) => unzipFirst(zip(name))!;

const close = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} vs ${b}`);

test("unzip: the single entry of a deflated archive, null for anything that is not a zip", () => {
  assert.match(text("F-F_Research_Data_5_Factors_2x3_daily"), /^This file was created by using the 202609 CRSP database/);
  assert.equal(unzipFirst(new TextEncoder().encode("<!doctype html><title>Just a moment...</title>")), null);
  assert.equal(unzipFirst(new Uint8Array(0)), null);
  // A hand-built stored (method 0) and deflated (method 8) archive.
  const build = (body: Buffer, method: 0 | 8) => {
    const data = method === 8 ? deflateRawSync(body) : body;
    const name = Buffer.from("a.csv");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(0, 42);
    const cdAt = local.length + name.length + data.length;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt32LE(cdAt, 16);
    return Buffer.concat([local, name, data, central, name, end]);
  };
  assert.equal(unzipFirst(build(Buffer.from("x,y\n1,2"), 0)), "x,y\n1,2");
  assert.equal(unzipFirst(build(Buffer.from("x,y\n1,2"), 8)), "x,y\n1,2");
});

test("tables: daily and monthly, percents to fractions, the annual block and missing marks left out", () => {
  const d5 = parseFrenchTable(text("F-F_Research_Data_5_Factors_2x3_daily"), "daily")!;
  assert.deepEqual(d5.columns, ["Mkt-RF", "SMB", "HML", "RMW", "CMA", "RF"]);
  assert.equal(d5.crsp, "202609");
  assert.equal(d5.rows.length, 320);
  assert.equal(d5.rows.at(-1)?.[0], "2026-09-30");
  close(d5.rows.at(-1)?.[1][0], -0.0026);
  const m5 = parseFrenchTable(text("F-F_Research_Data_5_Factors_2x3"), "monthly")!;
  assert.equal(m5.rows.length, 30, "the annual table after the monthly one is not read");
  assert.equal(m5.rows.at(-1)?.[0], "2026-09");
  const mm = parseFrenchTable(text("F-F_Momentum_Factor"), "monthly")!;
  assert.deepEqual(mm.columns, ["Mom"]);
  const missing = parseFrenchTable("x\n,Mkt-RF,SMB\n20260101, -99.99, 1.00\n20260102, 0.50, 0.25\n", "daily")!;
  assert.deepEqual(missing.rows, [["2026-01-01", [null, 0.01]], ["2026-01-02", [0.005, 0.0025]]]);
  assert.equal(parseFrenchTable("<html>", "daily"), null);
  assert.equal(parseFrenchTable(null, "monthly"), null);
  assert.equal(frenchUrl("dailyMom"), "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Momentum_Factor_daily_CSV.zip");
});

test("factor returns: last day, month to date, year to date and twelve months for all six factors", () => {
  const d5 = parseFrenchTable(text("F-F_Research_Data_5_Factors_2x3_daily"), "daily");
  const dm = parseFrenchTable(text("F-F_Momentum_Factor_daily"), "daily");
  const m5 = parseFrenchTable(text("F-F_Research_Data_5_Factors_2x3"), "monthly");
  const mm = parseFrenchTable(text("F-F_Momentum_Factor"), "monthly");
  const store = { daily: joinFactors(d5, dm, 400), monthly: joinFactors(m5, mm, 24), crsp: d5!.crsp };
  assert.equal(store.monthly.length, 24);
  assert.equal((store.daily[0] as Record<string, unknown>).RF, undefined, "the risk-free rate is not a factor");
  const f = factorReturns(store)!;
  assert.equal(f.asOfDay, "2026-09-30");
  assert.equal(f.asOfMonth, "2026-09");
  assert.equal(f.twelveFrom, "2025-10");
  assert.deepEqual(f.lines.map((l) => l.id), FACTORS.map((x) => x.id));
  const mkt = f.lines[0];
  close(mkt.lastDay, -0.0026);
  // September's daily returns compound to within a few hundredths of a point of the library's own monthly figure.
  assert.ok(Math.abs(mkt.monthToDate! - -0.0107) < 0.0005, `${mkt.monthToDate}`);
  // Twelve months: October 2025 to September 2026 monthly returns compounded.
  const months = store.monthly.slice(-12).map((r) => r["Mkt-RF"]!);
  close(mkt.twelveMonths, months.reduce((a, x) => a * (1 + x), 1) - 1);
  const mom = f.lines.find((l) => l.id === "Mom")!;
  close(mom.lastDay, 0.0032);
  assert.ok(f.lines.every((l) => l.yearToDate != null && l.twelveMonths != null));
  // Monthly files a month behind the daily: twelve months comes from the daily rows instead.
  const behind = factorReturns({ ...store, monthly: store.monthly.slice(0, -1) })!;
  assert.equal(behind.twelveFrom, "2025-10");
  assert.ok(Math.abs(behind.lines[0].twelveMonths! - mkt.twelveMonths!) < 0.01);
  // A gap in a window shows "–" for that window only.
  const gap = factorReturns({ ...store, daily: store.daily.map((r) => (r.d === "2026-09-15" ? { ...r, HML: null } : r)) })!;
  assert.equal(gap.lines.find((l) => l.id === "HML")?.monthToDate, null);
  assert.notEqual(gap.lines.find((l) => l.id === "SMB")?.monthToDate, null);
  assert.equal(factorReturns({ daily: [], monthly: [], crsp: null }), null);
  assert.equal(lagDays("2026-09-30", Date.parse("2026-12-07T15:00:00Z")), 68);
});
