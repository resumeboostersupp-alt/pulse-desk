// signals1 stage 2: the Signal card's context chips. Each is marked not tested, comes from the store, and never changes
// the card's reading.
//   node --experimental-strip-types --test src/lib/signals/context.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { insiderChip, moodChips, senateChip, shortChip } from "./context.ts";
import type { S3Row } from "../sentiment3-day.ts";

aliasImports();
const { contextChipsFor } = await import("./context.server.ts");

const row = (sym: string, media: number | null, last7: number): S3Row => [sym, "e", media, 20, last7, null, 0, [], 0, 0, 0, 0];

test("mood and buzz: from the asset's daily records; too little says so", () => {
  assert.deepEqual(moodChips([]).map((c) => c.value), ["none stored", "none stored"]);
  const recs = Array.from({ length: 8 }, (_, i) => ({ day: `2026-12-0${i + 1}`, row: row("UPCO", i === 7 ? 40 : 0, i === 7 ? 9 : 3) }));
  const [mood, buzz] = moodChips(recs);
  assert.equal(mood.value, "+40 of ±100");
  assert.match(mood.line, /lean positive; 9 in the last 7 days/);
  assert.equal(mood.asOf, "2026-12-08");
  assert.equal(buzz.value, "3.0x usual");
  assert.equal(moodChips(recs.slice(-3))[1].value, "not enough history");
  assert.equal(moodChips([{ day: "2026-12-08", row: row("X", null, 1) }])[0].value, "too few stories");
});

test("short interest, insiders (open-market only, 90 days) and Senate (365 days)", () => {
  assert.equal(shortChip(null).value, "none stored");
  const s = shortChip({ settle: "2026-11-28", shares: 1_200_000, previous: 1_000_000, daysToCover: 2.345 });
  assert.equal(s.value, "1,200,000 shares");
  assert.match(s.line, /\+20% since the report before; 2.3 days to cover/);
  const ins = insiderChip(
    [
      { filed: "2026-12-01", code: "P", shares: 1000, price: 10 },
      { filed: "2026-11-01", code: "S", shares: 2000, price: 1000 },
      { filed: "2026-12-02", code: "A", shares: 9e9, price: 0 },
      { filed: "2026-01-01", code: "P", shares: 1, price: 1 },
    ],
    "2026-12-14",
  );
  assert.equal(ins.value, "1 buys · 1 sales");
  assert.match(ins.line, /about \$10K bought, \$2.0M sold/);
  assert.equal(insiderChip([], "2026-12-14").value, "none in 90 days");
  const sen = senateChip([{ filed: "2026-10-01", tx: "buy" }, { filed: "2026-09-01", tx: "partial sale" }, { filed: "2025-01-01", tx: "sell" }], "2026-12-14");
  assert.equal(sen.value, "1 buys · 1 sales");
  assert.equal(senateChip([], "2026-12-14").value, "none in a year");
  for (const c of [s, ins, sen, ...moodChips([])]) assert.equal(c.tested, false);
});

test("the store read: a stock gets five chips, a coin two; missing tables give the none-stored line", async () => {
  const sql = await migratedDb();
  const recs = Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-0${i + 1}`, rows: [row("UPCO", 20, 4), row("BTC-USD", -30, 6)] }));
  for (const r of recs) await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('sentiment3-day', 'all', ${r.day}, now(), 0, ${JSON.stringify(r)}::jsonb)`;
  await sql`insert into short_interest_reports (settle_date, symbol, short_shares, previous_shares, days_to_cover) values ('2026-11-28', 'UPCO', 500, 400, 1.5)`;
  await sql`insert into insider_trades (accession, seq, symbol, filed, code, shares, price) values ('a1', 1, 'UPCO', '2026-12-01', 'P', 100, 20)`;
  await sql`insert into senate_trades (id, n, filer, filed, owner, ticker, asset, asset_type, tx) values ('s1', 1, 'x', '2026-11-01', 'Self', 'UPCO', 'Up Co', 'Stock', 'buy')`;
  const stock = await contextChipsFor(sql, "equity", ["UPCO"], "2026-12-14");
  assert.deepEqual(stock.map((c) => c.id), ["mood", "buzz", "short", "insider", "senate"]);
  assert.deepEqual(stock.map((c) => c.value), ["+20 of ±100", "1.0x usual", "500 shares", "1 buys · 0 sales", "1 buys · 0 sales"]);
  const coin = await contextChipsFor(sql, "crypto", ["BTC-USD", "BTC"], "2026-12-14");
  assert.deepEqual(coin.map((c) => [c.id, c.value]), [["mood", "−30 of ±100"], ["buzz", "1.0x usual"]]);
  const none = await contextChipsFor(sql, "equity", ["NOPE"], "2026-12-14");
  // dataaudit10 F3: NOPE's Form 4 list was never read (no kv sec-form4:NOPE), so the insider chip says so instead of "none".
  assert.deepEqual(none.map((c) => c.value), ["none stored", "none stored", "none stored", "not read", "none in a year"]);
});

test("context never reaches the reading: cardReading takes no context, and the card says it is not part of the reading", () => {
  const src = readFileSync(new URL("./asset-signal.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /context/i, "the pure reading module never reads the context chips");
  const card = readFileSync(new URL("../../components/signal-card.tsx", import.meta.url), "utf8");
  assert.match(card, /Context \(not part of the reading\)/);
  // tabs32: the line moved into the reading cell's fold, as a template string (still on every context cell).
  assert.match(card, /Not tested yet as a signal\. From \$?\{c\.source\}/);
});
