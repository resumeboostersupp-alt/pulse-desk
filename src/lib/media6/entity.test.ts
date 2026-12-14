// media6 entity features, pure (no database). SYNTHETIC headlines and outlets.
//   node --experimental-strip-types --test src/lib/media6/entity.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { companyEntity } from "../sentiment-core/index.ts";
import { featuresAt, featuresLine, isAdverse8k, readStories, reliability, type M6Story } from "./entity.ts";

const NV = companyEntity("NVDA", "NVIDIA Corporation");
const T = Date.parse("2026-12-15T13:00:00Z");
const H = 3_600_000;
let n = 0;
const s = (title: string, hoursAgo: number, outlet = "Reuters", source = "google-news", fetchedLag = 0.5): M6Story => {
  n++;
  const pub = new Date(T - hoursAgo * H).toISOString();
  return { id: `s${n}`, title, snippet: null, url: `https://news.example/${n}`, source, outlet, published: pub, fetched: new Date(T - hoursAgo * H + fetchedLag * H).toISOString(), cluster: null };
};

function history(): M6Story[] {
  const out: M6Story[] = [];
  for (let d = 2; d <= 12; d++) out.push(s(d % 2 ? "Nvidia wins new chip contract" : "Nvidia faces lawsuit over chip design", d * 24));
  return out;
}

test("reliability is fixed in advance: tiers for media, official 1, the company's own 0.2, paid releases 0", () => {
  assert.equal(reliability("media", 1), 1);
  assert.equal(reliability("media", 2), 0.6);
  assert.equal(reliability("media", 3), 0.3);
  assert.equal(reliability("media", 0), 0);
  assert.equal(reliability("official", 1), 1);
  assert.equal(reliability("company", 0), 0.2);
  assert.equal(reliability("promoter", 0), 0);
});

test("wire copies fold into one story; surprise reads today against its own 30 days; buzz against its own pace", () => {
  const stories = [...history(), s("Nvidia upgraded to Buy at a major bank", 3, "Reuters"), s("Nvidia upgraded to Buy at a major bank", 2, "CNBC")];
  const reads = readStories(stories, NV, "equity");
  assert.equal(reads.length, stories.length, "every story is about Nvidia");
  const f = featuresAt(reads, new Map(), T);
  assert.equal(f.novel24h, 1, "the CNBC copy is the same story");
  assert.ok(f.surprise != null && f.surprise > 0, `surprise ${f.surprise}`);
  assert.ok(f.buzz > 0, `buzz ${f.buzz}`);
  assert.equal(f.drivers[0].stance, "positive");
  assert.match(featuresLine(f), /new story in 24 hours/);
});

test("point in time: a story stored after the as-of time is not counted, and the 24-hour change uses what was stored then", () => {
  const base = [...history(), s("Nvidia wins new chip contract", 30), s("Nvidia faces lawsuit over chip design", 1)];
  const late = s("Nvidia beats estimates and raises guidance", 2, "Reuters", "google-news", 5); // stored 3 hours AFTER the as-of time
  const reads = readStories([...base, late], NV, "equity");
  const a = featuresAt(reads, new Map(), T);
  const b = featuresAt(readStories(base, NV, "equity"), new Map(), T);
  assert.deepEqual(a, b);
  assert.equal(a.change, a.level != null && a.levelPrev != null ? a.level - a.levelPrev : null);
});

test("no stories in the last 24 hours: no surprise; fewer than two in 7 days: no level", () => {
  const f = featuresAt(readStories([s("Nvidia wins new chip contract", 200)], NV, "equity"), new Map(), T);
  assert.equal(f.surprise, null);
  assert.equal(f.level, null);
  assert.equal(f.novel24h, 0);
});

test("a stored cluster folds copies even when their titles differ", () => {
  const a = s("Nvidia upgraded to Buy at a major bank", 3);
  const b = s("Bank lifts Nvidia to Buy, sees upside", 2, "CNBC");
  const f = featuresAt(readStories([...history(), a, b], NV, "equity"), new Map([[a.id, "c1"], [b.id, "c1"]]), T);
  assert.equal(f.novel24h, 1);
});

test("adverse 8-K items", () => {
  assert.equal(isAdverse8k("2.05,9.01"), true);
  assert.equal(isAdverse8k("2.02, 9.01"), false);
  assert.equal(isAdverse8k(""), false);
});
