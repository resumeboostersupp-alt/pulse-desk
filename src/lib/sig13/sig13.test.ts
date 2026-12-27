// sig13 (register 2026-12-25-sig13-blank-check-trust-band): blank-check listings trading near the cash held in trust are
// not read and are left out of the Opportunities, Best buys and wide forward records. Hand-made rows shaped like the 22
// trust-band BUYs sig12 counted on 2026-12-24 (19 read outside the registered data, 3 thin and recorded); no real names
// beyond the three symbols the count printed. No network.
import "../../../scripts/no-real-fetch.mjs"; // no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { leaveOutTrustBand, trustBandLine, trustBandListing, TRUST_BAND_NOT_READ } from "./trust-band.ts";
import { trustRemoved, type TrustRow } from "./check.ts";
import { countsAddUp, writeCountsLine, type WriteCounts } from "../e2e6/write-counts.ts";

aliasImports();

const OUTSIDE = "Read on a longer or Marketstack history: not in the registered forward record.";
// The 22 rows' shape: shares named "... Acquisition Corp", "... Merger Corp" and the like, $10.05 to $11.80, a 20-session
// move within a few tenths of a percent; 19 on Marketstack-filled young histories (outside), 3 thin (AIIA, TVA, VLOS).
const NAMES = ["Alpha Acquisition Corp", "Beta Acquisition Corp. II", "Gamma Acquisition Corp III", "Delta Merger Corp", "Epsilon SPAC Holdings Inc", "Zeta Blank-Check Co", "KRAKacquisition Corp", "Eta Acquisition1 Corp"];
const shape: TrustRow[] = Array.from({ length: 22 }, (_, i) => {
  const thin = i >= 19;
  return {
    symbol: thin ? ["AIIA", "TVA", "VLOS"][i - 19] : `SP${String(i).padStart(2, "0")}`,
    name: NAMES[i % NAMES.length],
    close: 10.05 + (i % 8) * 0.25,
    verdict: i % 3 ? 1 : 2,
    kind: "stock",
    inScan: false,
    liquidity: "thin",
    outside: !thin,
    ret20: 0.002 + (i % 4) * 0.001,
  };
});
// Kept: a fund, a merged company far from $10, a named row just outside each edge, unnamed flat near-$10 BUYs, no close.
const kept: TrustRow[] = [
  { symbol: "SPCX", name: "SPAC and New Issue ETF", close: 10.2, verdict: 1, kind: "stock", inScan: false, liquidity: "liquid", outside: false, ret20: 0.001 },
  { symbol: "MRGD", name: "Old Acquisition Holdings Inc", close: 44, verdict: 1, kind: "stock", inScan: false, liquidity: "liquid", outside: false, ret20: 0.05 },
  { symbol: "LOWE", name: "Low Acquisition Corp", close: 9.49, verdict: 1, kind: "stock", inScan: false, liquidity: "thin", outside: false, ret20: 0 },
  { symbol: "HIGH", name: "High Acquisition Corp", close: 12.51, verdict: 1, kind: "stock", inScan: false, liquidity: "thin", outside: false, ret20: 0 },
  { symbol: "NOCL", name: "No Close Acquisition Corp", close: null, verdict: 1, kind: "stock", inScan: false, liquidity: "thin", outside: false, ret20: null },
  ...Array.from({ length: 10 }, (_, i): TrustRow => ({ symbol: `FL${i}`, name: `Flat Development Corp ${i}`, close: 10 + i * 0.1, verdict: 1, kind: "stock", inScan: false, liquidity: "liquid", outside: false, ret20: 0.004 })),
];

test("classifier: the name rule AND the $9.50 to $12.50 band, edges inclusive; never a fund, an unnamed flat listing or a row with no close", () => {
  for (const r of shape) assert.ok(trustBandListing(r), `${r.symbol} ${r.name} at ${r.close}`);
  for (const r of kept) assert.equal(trustBandListing(r), false, `${r.symbol} ${r.name} at ${r.close}`);
  assert.ok(trustBandListing({ symbol: "E1", name: "Edge Acquisition Corp", close: 9.5 }));
  assert.ok(trustBandListing({ symbol: "E2", name: "Edge Acquisition Corp", close: 12.5 }));
  assert.equal(trustBandListing({ symbol: "E3", name: null, close: 10 }), false);
  const out = leaveOutTrustBand([...kept, ...shape]);
  assert.equal(out.left.length, 22);
  assert.equal(out.kept.length, kept.length);
  assert.deepEqual(out.kept, kept, "the list's own order, the same objects");
  assert.deepEqual(out.left, [...out.left].sort());
  assert.match(trustBandLine(out.left)!, new RegExp(`^${TRUST_BAND_NOT_READ}: 22 blank-check listings are left out .*AIIA, SP00, .* and 14 more\\.$`));
  assert.equal(trustBandLine([]), null);
  assert.match(trustBandLine(["AIIA"])!, /1 blank-check listing is left out/);
});

test("check: on the 22 rows' shape the rule removes 3 BUYs from Opportunities, 4 readings from the wide record, 22 from the Best buys ranking and none from its pool", () => {
  const notBuy: TrustRow = { symbol: "NBUY", name: "Quiet Acquisition Corp", close: 10.4, verdict: -1, kind: "stock", inScan: false, liquidity: "thin", outside: false, ret20: 0.003 };
  const unit: TrustRow = { symbol: "UNIT", name: "Alpha Acquisition Corp Unit", close: 10.4, verdict: 1, kind: "unit", inScan: false, liquidity: "thin", outside: false, ret20: 0 };
  const r = trustRemoved("2026-12-24", [...shape, ...kept, notBuy, unit]);
  assert.equal(r.marked, 23, "units are not in any record, so not counted");
  assert.deepEqual(r.markedByVerdict, { buy: 22, notBuy: 1, noReading: 0 });
  assert.deepEqual(r.wouldLeaveOut.opportunities, ["AIIA", "TVA", "VLOS"]);
  assert.equal(r.wouldLeaveOut.bestRanked.length, 22);
  assert.deepEqual(r.wouldLeaveOut.bestPool, []);
  assert.deepEqual(r.wouldLeaveOut.wideForward, ["AIIA", "NBUY", "TVA", "VLOS"], "the wide record holds every reading, so a NOT A BUY goes too");
  assert.equal(r.unnamedFlatKept.length, 11, "sig12's flatUnnamedBuys (the 10 flat listings and the fund): kept, never left out");
  assert.deepEqual(r.unnamedFlatKept.map(([s]) => s).filter((s) => !s.startsWith("FL")), ["SPCX"]);
});

type Put = { s: string; name: string; close: number; verdict: number | null; liquidity?: string; reason?: string | null; inScan?: boolean };
const put = (sql: Sql, day: string, o: Put) => sql`insert into screener_rows (symbol, name, venue, exchange, kind, band, close, day, bars, verdict, reading, liquidity, dollar_vol, in_scan, reason) values
  (${o.s}, ${o.name}, 'listed', 'nyse', 'stock', 'mid', ${o.close}, ${day}::date, ${o.inScan ? 1 : 250}, ${o.verdict}, ${o.verdict == null ? null : o.verdict > 0 ? "buy" : "none"}, ${o.liquidity ?? "liquid"}, ${o.liquidity === "thin" ? 200000 : 5000000}, ${o.inScan ?? false}, ${o.reason ?? null})
  on conflict (symbol) do update set verdict = excluded.verdict, reading = excluded.reading, day = excluded.day, reason = excluded.reason, name = excluded.name, close = excluded.close`;

async function seeded(day: string): Promise<Sql> {
  const sql = await migratedDb();
  for (let i = 0; i < 4; i++) await put(sql, day, { s: `S${i}`, name: `Scan Co ${i}`, close: 50, verdict: i ? -6 : 2, inScan: true });
  for (let i = 0; i < 12; i++) await put(sql, day, { s: `W${String(i).padStart(2, "0")}`, name: `Wide Co ${i}`, close: 20 + i, verdict: 1 });
  // Two thin trust-band BUYs recorded (AIIA and TVA type), one read outside the registered data, one NOT A BUY in the band,
  // one liquid one (so the Best buys pool loses a name), and a fund and an unnamed flat listing that stay.
  await put(sql, day, { s: "AIIA", name: "Alpha Acquisition Corp", close: 10.31, verdict: 1, liquidity: "thin" });
  await put(sql, day, { s: "TVA", name: "Beta Acquisition Corp. II", close: 10.62, verdict: 2, liquidity: "thin" });
  await put(sql, day, { s: "SP01", name: "Gamma Acquisition Corp III", close: 10.9, verdict: 1, liquidity: "thin", reason: `Above its average. ${OUTSIDE}` });
  await put(sql, day, { s: "NBUY", name: "Quiet Merger Corp", close: 10.4, verdict: -1, liquidity: "thin" });
  await put(sql, day, { s: "LIQA", name: "Liquid Acquisition Corp", close: 11.2, verdict: 1 });
  await put(sql, day, { s: "SPCX", name: "SPAC and New Issue ETF", close: 10.2, verdict: 1 });
  await put(sql, day, { s: "FLAT", name: "Flat Development Corp", close: 10.05, verdict: 1 });
  return sql;
}

test("records: from the rule's first written session the three records leave trust-band listings out, list them and still add up", async () => {
  const { writeOpps } = await import("../screener-opps.server.ts");
  const { writeBest } = await import("../screener-best.server.ts");
  const { writeForward } = await import("../screener-every.server.ts");
  const { sessionCloseMs } = await import("../nyse-calendar.ts");
  const day = "2026-12-22";
  const at = sessionCloseMs(day)! + 9 * 3600_000;
  const sql = await seeded(day);
  // 1 scan BUY + 12 wide + AIIA, TVA, SP01 (outside), LIQA, SPCX, FLAT = 19 BUYs; Opportunities leaves out SP01 (outside)
  // and AIIA, TVA, LIQA (trust band): 15 kept.
  assert.match(await writeOpps(sql, day, at), /opportunities record written \(15 BUYs\)/);
  assert.match(await writeBest(sql, day, at), /best buys report card written \(10 names, pool 15\)/);
  assert.match(await writeForward(sql, day, at), /forward record written \(14 names outside the scan, 4 trust-band blank-check listings left out\)/);
  const rows = await sql<{ kind: string; detail: Record<string, unknown> }>`select kind, detail from estimates order by kind`;
  const of = (k: string) => rows.find((r) => r.kind === k)!.detail;
  const opp = of("screener3-opps-day");
  const best = of("screener4-best-day");
  const wide = of("screener2-wide-day");
  assert.deepEqual(opp.trustBand, ["AIIA", "LIQA", "TVA"], "before (main): no trustBand key and AIIA, TVA in the rows");
  const oppSyms = (opp.rows as Array<[string]>).map((r) => r[0]);
  for (const s of ["AIIA", "TVA", "LIQA", "SP01", "NBUY"]) assert.ok(!oppSyms.includes(s), s);
  for (const s of ["SPCX", "FLAT", "W00"]) assert.ok(oppSyms.includes(s), s);
  const o = opp.writeCounts as WriteCounts;
  assert.equal(o.trustBand, 3);
  assert.equal(o.outsideRecord, 1);
  assert.equal(o.buysRead, 19);
  assert.ok(countsAddUp(o, true));
  assert.match(writeCountsLine(o, "opportunities"), /1 read outside the registered data .*left out, 3 blank-check listings near the cash in trust left out, 0 share classes left out, 15 kept/);
  assert.deepEqual(best.trustBand, ["AIIA", "LIQA", "SP01", "TVA"], "Best buys ranks outside rows as tier c, so SP01 is left out here");
  const pool = JSON.stringify([best.top, best.pool]);
  for (const s of ["AIIA", "TVA", "LIQA", "SP01"]) assert.ok(!pool.includes(`"${s}"`), s);
  assert.ok(pool.includes('"SPCX"') && pool.includes('"FLAT"'));
  const b = best.writeCounts as WriteCounts;
  assert.equal(b.trustBand, 4);
  assert.ok(countsAddUp(b, false));
  assert.deepEqual(wide.trustBand, ["AIIA", "LIQA", "NBUY", "TVA"], "any verdict; the outside row was never in the wide record");
  const wideSyms = (wide.rows as Array<[string]>).map((r) => r[0]);
  for (const s of ["AIIA", "TVA", "LIQA", "NBUY", "SP01"]) assert.ok(!wideSyms.includes(s), s);
  assert.ok(wideSyms.includes("SPCX") && wideSyms.includes("FLAT"));
});

test("records: a row written before the rule is never rewritten; the check route says which rows were written under it and who it removes", async () => {
  const { writeOpps } = await import("../screener-opps.server.ts");
  const { sessionCloseMs } = await import("../nyse-calendar.ts");
  const { runSig12 } = await import("../sig12/checks.server.ts");
  const day = "2026-12-22";
  const sql = await seeded(day);
  // A row as a deploy before this rule wrote it: AIIA and TVA held, no trustBand key.
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('screener3-opps-day', 'stocks', ${day}, now(), 2, ${JSON.stringify({ day, rows: [["AIIA", 1], ["TVA", 1]] })}::jsonb)`;
  assert.equal(await writeOpps(sql, day, sessionCloseMs(day)! + 9 * 3600_000), "");
  const [kept] = await sql<{ detail: Record<string, unknown> }>`select detail from estimates where kind = 'screener3-opps-day'`;
  assert.deepEqual(kept.detail.rows, [["AIIA", 1], ["TVA", 1]]);
  const out = (await runSig12(sql, new URLSearchParams({ step: "trust-band" }))) as Record<string, any>;
  assert.equal(out.day, day);
  assert.deepEqual(out.markedByVerdict, { buy: 4, notBuy: 1, noReading: 0 });
  assert.deepEqual(out.wouldLeaveOut, { opportunities: ["AIIA", "LIQA", "TVA"], bestRanked: ["AIIA", "LIQA", "SP01", "TVA"], bestPool: ["LIQA"], wideForward: ["AIIA", "LIQA", "NBUY", "TVA"] });
  assert.deepEqual(out.unnamedFlatKept, [], "FLAT has no stored 20-session move here");
  assert.deepEqual(out.records.opportunities, { slot: day, writtenUnderRule: false, leftOut: null, countAtWrite: null, holdsMarked: ["AIIA", "TVA"] });
  assert.equal(out.records["best-buys"].slot, null);
  assert.deepEqual(await runSig12(sql, new URLSearchParams({ step: "trust-band", day: "12-22" })), { ok: false, error: "day must be YYYY-MM-DD" });
});

test("the BUY on a trust-band blank check is marked on Every stock and the Signal card (owner yes 2026-12-27)", async () => {
  const { trustMarked } = await import("./trust-band.ts");
  const { readFileSync } = await import("node:fs");
  const name = "Armada Acquisition Corp. III";
  assert.equal(trustMarked({ buy: true, name, close: 10.4 }), true);
  assert.equal(trustMarked({ buy: false, name, close: 10.4 }), false, "only a BUY is marked");
  assert.equal(trustMarked({ buy: true, name, close: 18 }), false, "a company priced on its business is not");
  assert.equal(trustMarked({ buy: true, name: "Ford Motor Company", close: 10.4 }), false, "nor is a $10 stock without the name");
  assert.equal(trustMarked({ buy: true, name: null, close: 10.4 }), false);
  assert.equal(trustMarked({ buy: true, name, close: undefined }), false);
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../../components/screener-every.tsx"), /\{trust && <span[^>]*data-trust-mark/);
  assert.equal(read("../../components/signal-card.tsx").match(/data-trust-mark/g)?.length, 2, "the header verdict and the card");
  assert.equal(read("../../components/desk.tsx").match(/^\s+name=\{selected\.name\}$/gm)!.length >= 2, true);
});
