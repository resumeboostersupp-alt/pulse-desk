import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadHealthSignals, loadOpenFda, loadWastewater } from "./health-signals.server.ts";
import { fdaApprovalsUrl, nwssUrl, parseFdaApprovals, parseFdaRecalls, parseNwss } from "./outside/health-signals.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");

test("openFDA parsers: only original applications approved in the window; recalls with date and firm", () => {
  const a = parseFdaApprovals(fixture("openfda-approvals.json"), NOW);
  assert.equal(a.length, 1, "two of the three applications had their original approval years ago");
  assert.equal(a[0].date, "2026-11-18");
  assert.equal(a[0].brand, "LIVSAYIS");
  assert.equal(a[0].priority, true);
  assert.match(a[0].kind!, /New Molecular Entity/);
  assert.match(a[0].letter!, /^https:\/\/www\.accessdata\.fda\.gov\//);
  const r = parseFdaRecalls(fixture("openfda-recalls.json"));
  assert.equal(r.length, 3);
  assert.match(r[0].date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(r.every((x) => x.firm && x.product.length <= 160));
  assert.deepEqual(parseFdaApprovals({ error: { code: "NOT_FOUND" } }, NOW), []);
  assert.deepEqual(parseFdaRecalls(null), []);
  const u = decodeURIComponent(fdaApprovalsUrl(NOW));
  assert.match(u, /submission_status_date:\[20261021 TO 20261205\]/);
});

test("CDC wastewater: weekly samples, sites, share found and median level; bad rows skipped", () => {
  const w = parseNwss(fixture("cdc-nwss.json"))!;
  assert.deepEqual(w.weeks.map((x) => x.weekStart), ["2026-11-30", "2026-11-23"]);
  const [now, before] = w.weeks;
  assert.deepEqual([now.samples, now.sites, now.detectedShare, now.medianLevel], [4, 3, 1, 4000]);
  assert.deepEqual([before.samples, before.sites, before.detectedShare, before.medianLevel], [3, 3, 2 / 3, 1000]);
  assert.equal(w.newestSample, "2026-12-03");
  assert.equal(parseNwss([]), null);
  assert.equal(parseNwss({ message: "error" }), null);
  const u = new URL(nwssUrl(NOW));
  assert.equal(u.host, "data.cdc.gov");
  assert.match(u.searchParams.get("$where")!, /pcr_target = 'sars-cov-2' AND sample_collect_date >= '2026-10-31'/);
});

test("health loaders: openFDA two requests every six hours; wastewater pauses a day on a refusal", async () => {
  const sql = await memory();
  const ff = fakeFetch([[/drugsfda/, fixture("openfda-approvals.json")], [/enforcement/, fixture("openfda-recalls.json")], [/data\.cdc\.gov/, fixture("cdc-nwss.json")]]);
  const h = await loadHealthSignals({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(h.fda.data!.approvals.length, 1);
  assert.equal(h.fda.data!.updated, "2026-11-25", "the recalls file's own date");
  assert.match(h.fda.data!.disclaimer, /do not rely on openFDA/);
  assert.equal(h.wastewater.data!.weeks.length, 2);
  assert.equal(ff.calls.length, 3);
  await loadOpenFda({ sql, fetch: ff.fetch, now: NOW + 5 * 3600_000 });
  assert.equal(ff.calls.length, 3, "kept six hours");
  const refused = fakeFetch([[/data\.cdc\.gov/, status(403)]]);
  const b = await loadWastewater({ sql, fetch: refused.fetch, now: NOW + 13 * 3600_000 });
  assert.match(b.note!, /403/);
  assert.equal(b.data!.weeks.length, 2);
  await loadWastewater({ sql, fetch: refused.fetch, now: NOW + 30 * 3600_000 });
  assert.equal(refused.calls.length, 1);
});
