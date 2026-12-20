// Lineage on screen (pipeline4 item 4): one helper writes every figure's source note, and 20 figures are spot-checked
// against the store they say they come from (data-status/registry.ts), so a note cannot name a source its store does not.
//
//   node --experimental-strip-types --test src/lib/lineage.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DATASETS } from "./data-status/registry.ts";
import { FIGURES, lineageNote, type FigureId } from "./lineage.ts";

/** Words naming a provider; a note's source must share one with its store's registry source. */
const PROVIDERS = ["Yahoo", "Coinbase", "FINRA", "SEC", "Form 4", "House Clerk", "Alpha Vantage", "Kalshi", "Polymarket", "VoteHub", "FRED", "EIA", "Weather Service", "slate", "publisher"];

const SPOT: FigureId[] = ["live-price", "day-change", "stock-close", "return-5d-20d", "52w-place", "split-adjusted", "market-value", "short-share", "days-to-cover", "insider-buys", "congress-trade", "earnings-date", "dividend-yield", "bet-price", "bet-record", "headline", "poll-average", "gasoline-price", "station-high", "dfs-salary"];

test("20 figures, spot-checked: each names a stored dataset, a source its store's registry row also names, and how it is worked out", () => {
  assert.equal(SPOT.length, 20);
  const byId = new Map(DATASETS.map((d) => [d.id, d]));
  for (const id of SPOT) {
    const f = FIGURES[id];
    const d = byId.get(f.dataset);
    assert.ok(d, `${id}: dataset ${f.dataset} is on Data status`);
    const shared = PROVIDERS.filter((p) => f.source.includes(p) && d!.source.toLowerCase().includes(p.toLowerCase()));
    assert.ok(shared.length > 0 || /^the site's own|computed/.test(d!.source), `${id}: "${f.source}" vs the store's "${d!.source}"`);
    const note = lineageNote(id, { readAt: "3 min ago" });
    assert.ok(note.startsWith(`${f.label}: ${f.how}. From ${f.source}, read 3 min ago.`), note);
    assert.match(note, /Sources › Data status\.$/);
    assert.ok(note.length <= 260, `${id}: ${note.length} characters`);
    assert.doesNotMatch(note, /\bkv\b|owner|migration|switch|undefined|null/, `${id}: no internal words in a visitor's note`);
  }
});

test("every figure in the list has a store on Data status, and the hover reaches the page through ReadAt", () => {
  const ids = new Set(DATASETS.map((d) => d.id));
  for (const [id, f] of Object.entries(FIGURES)) assert.ok(ids.has(f.dataset), `${id}: ${f.dataset}`);
  assert.equal(lineageNote("day-change"), "Day change: the price against the previous session's official close. From Yahoo Finance. How fresh each store is: Sources › Data status.");
  const readAt = readFileSync(new URL("../components/ui/read-at.tsx", import.meta.url), "utf8");
  assert.match(readAt, /title=\{from \? `\$\{s\.title\} \$\{lineageNote\(from\)\}` : s\.title\}/);
  for (const [file, id] of [["crypto-board", "live-price"], ["news-board", "headline"], ["politics-groups", "poll-average"], ["dfs-salaries", "dfs-salary"], ["sports-slate", "bet-price"], ["news-by-ticker", "live-price"]]) {
    assert.match(readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), "utf8"), new RegExp(`<ReadAt [^>]*from="${id}"`), file);
  }
});
