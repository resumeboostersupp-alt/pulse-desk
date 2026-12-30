// rise7: the stored papers no study has used, by the session each could first move the price (papers.server.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { filingTypes } from "../catalysts5/study.ts";
import type { Sql } from "../db.ts";
import { paperKinds, papersPart } from "./papers.server.ts";

test("only what the studies' own list leaves out", () => {
  assert.deepEqual(paperKinds("8-K", "2.02,9.01"), []);
  assert.deepEqual(paperKinds("8-K", "1.01, 2.03, 9.01"), ["8-K 2.03"]);
  for (const f of ["6-K", "425", "SC TO-T", "SC TO-T/A", "DEFM14A", "10-Q", "20-F", "25-NSE", "SC 14D9"]) assert.deepEqual(paperKinds(f, ""), [f]);
  for (const f of ["4", "144", "424B5", "SC 13D", "S-3", "UPLOAD", "SC 13G/A"]) assert.deepEqual(paperKinds(f, ""), []);
  for (const i of ["2.02", "1.01", "1.02", "2.01", "5.01", "1.03", "3.01", "3.02", "5.02", "5.03", "7.01", "8.01"]) { assert.equal(filingTypes("8-K", i).length, 1); assert.deepEqual(paperKinds("8-K", i), []); }
});
const store = (fail = false): Sql => Object.assign(((q: TemplateStringsArray) => Promise.resolve(/marketstack_bars/.test(q.join("")) ? [{ s: "ABC", n: 5 }, { s: "EQNR.XOSL", n: 5 }] : /from securities/.test(q.join("")) ? [{ cik: "7", s: "abc" }] : [])) as unknown as Sql, {
  query: () => (fail ? Promise.reject(new Error("down")) : Promise.resolve([{ cik: "7", form: "6-K", items: null, filed: "2026-03-10", accepted_at: "2026-03-10T21:05:00Z" }, { cik: "7", form: "425", items: "", filed: "2026-03-09", accepted_at: "2026-03-09T12:00:00Z" }, { cik: "7", form: "8-K", items: "2.02", filed: "2026-03-09", accepted_at: null }])),
});
test("a part gives each US listing its papers on the right day, and a failed read is no empty list", async () => {
  const b = JSON.parse(gunzipSync((await papersPart(store(), 0))!).toString("utf8")), n = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  assert.deepEqual([b.clock, b.parts, b.symbols], ["right", 1, [{ s: "ABC", papers: [[n("2026-03-09"), "425"], [n("2026-03-11"), "6-K"]] }]]);
  assert.equal(await papersPart(store(), 1), null);
  await assert.rejects(papersPart(store(true), 0), /down/);
});
