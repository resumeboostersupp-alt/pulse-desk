// tabs14 stage b (2026-12-20): the Dividends table built by older code is built again at the next pass; the chart's
// BUY history band draws its days in at most a few redraws; the phone holds for the Signal card and the header verdict.
//
//   node --experimental-strip-types --test src/lib/tabs14-b.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { VIEW_KEY, VIEW_SHAPE, type DivView } from "./dividends.ts";
import { BAND_PUBLISH_MS, BAND_SLICE, BAND_SLICE_MS, bandPublishes } from "./signals/use-verdict-band.ts";

aliasImports();
const { collectDividends, loadDividendsView } = await import("./dividends.server.ts");

const source = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

test("Dividends: a stored table without this code's shape is built again, though it is fresh and of the same session", async () => {
  const sql = await migratedDb();
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const keep = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  await keep("day-quotes", { day, at: new Date(now - 3_600_000).toISOString(), rows: { PAYR: [50, 49, 4e6] } });
  const old = { at: new Date(now - 60_000).toISOString(), day, rows: [], counts: { listed: 1, read: 0, payers: 0 }, oldestRead: null, newestRead: null };
  await keep(VIEW_KEY, old);
  // Nothing is read (every listing tried a moment ago), so only the shape makes the table stale.
  await keep("dividends:state", { tried: { PAYR: now } });
  await collectDividends(sql, { fetch: async () => new Response(null, { status: 404 }), now, listings: async () => new Map() });
  const view = (await loadDividendsView(sql)) as DivView;
  assert.equal(view.shape, VIEW_SHAPE);
  assert.notEqual(view.at, old.at);
  // Built by this code: left alone on the next pass.
  await collectDividends(sql, { fetch: async () => new Response(null, { status: 404 }), now: now + 60_000, listings: async () => new Map() });
  assert.equal(((await loadDividendsView(sql)) as DivView).at, view.at);
});

test("chart BUY history: slices run on past the least number of days for a time budget, and redraw at most twice a second", () => {
  assert.ok(BAND_SLICE >= 10 && BAND_SLICE_MS > 0 && BAND_SLICE_MS <= 16, "a slice stays inside one frame");
  assert.equal(bandPublishes(true, 0), true, "the last slice always draws");
  assert.equal(bandPublishes(false, BAND_PUBLISH_MS - 1), false);
  assert.equal(bandPublishes(false, BAND_PUBLISH_MS), true);
  // A five-year window of 1,260 days drawn in 40-day slices was 32 redraws; at most ceil(total / 500 ms) + 1 now.
  assert.ok(BAND_PUBLISH_MS >= 250);
});

test("phone holds: the Signal card holds a screen while reading, the header verdict row has one fixed height", () => {
  assert.match(source("signal-card.tsx"), /export const SIGNAL_READING_HOLD = "min-h-\[100dvh\] sm:min-h-\[40rem\]";/);
  assert.match(source("signal-card.tsx"), /loading \|\| waitingForChart \? SIGNAL_READING_HOLD : ""/);
  assert.match(source("desk.tsx"), /<div className="mt-1\.5 flex h-7 items-center overflow-hidden">\s*<HeaderVerdict/);
});

test("stocks closed: the sidebar's stock tape line is drawn from the first paint and does not go at the socket's idle close", () => {
  assert.match(source("desk.tsx"), /\{!liveIds\.length && \(tape === "live" \|\| !stocksOpen\) && <p className="text-xs text-muted" suppressHydrationWarning>\{stocksOpen \? tapeLine : "Stocks closed · no live trades until the open"\}<\/p>\}/);
});

test("econ next releases: a release with no outside figure says so", () => {
  assert.match(source("proof-tabs.tsx"), />no outside call<\/span>/);
});
