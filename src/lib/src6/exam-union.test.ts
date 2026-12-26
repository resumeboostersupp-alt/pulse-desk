// src6 (register 2026-12-26-src6-props-exam-injury-site-read): the props gate's exam reader takes a week only the site's
// own read holds, keeps every committed week as committed, and counts where the two differ. An in-memory Postgres with
// every migration; no request.
//   node --experimental-strip-types --test src/lib/src6/exam-union.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { examDocOf } from "../props-exam/check.server.ts";
import { EXAM_INJURIES_2026 } from "../props-exam/injuries-exam-2026.ts";
import { EXAM_INJ_KEY, emptyStore } from "./exam-injuries.ts";

test("the reader's document: committed weeks as committed, a week only the site holds from the site, differences counted", async () => {
  const sql = await migratedDb();
  const none = await examDocOf(sql);
  assert.deepEqual(none.weeks, EXAM_INJURIES_2026.weeks, "no site read: the committed document alone");
  assert.deepEqual(none.lists, EXAM_INJURIES_2026.lists);
  const [firstKey] = Object.keys(EXAM_INJURIES_2026.lists);
  const site = { ...emptyStore(EXAM_INJURIES_2026.frozenAt), weeks: [Number(firstKey.split("|")[0]), 16], reads: [{ readAt: "2026-12-29T12:00:00.000Z", lastModified: null, weeks: [Number(firstKey.split("|")[0]), 16], rowsByWeek: {} }], lists: { [firstKey]: [{ name: "Not The Same", status: "Out" }], "16|BUF": [{ name: "Bill Snow", status: "Out" }] } };
  await sql`insert into kv (key, value, at) values (${EXAM_INJ_KEY}, ${JSON.stringify(site)}::jsonb, now())`;
  const doc = await examDocOf(sql);
  assert.deepEqual(doc.fromSite, [16]);
  assert.deepEqual(doc.weeks, [...EXAM_INJURIES_2026.weeks, 16]);
  assert.deepEqual(doc.lists[firstKey], EXAM_INJURIES_2026.lists[firstKey as keyof typeof EXAM_INJURIES_2026.lists], "the committed list is kept");
  assert.deepEqual(doc.lists["16|BUF"], [{ name: "Bill Snow", status: "Out" }]);
  assert.ok((doc.bothDiffer[firstKey.split("|")[0]] ?? 0) >= 1);
  assert.deepEqual(doc.reads.at(-1), { readAt: "2026-12-29T12:00:00.000Z", weeks: [16] });
  await sql`update kv set value = '"broken"'::jsonb where key = ${EXAM_INJ_KEY}`;
  assert.deepEqual((await examDocOf(sql)).weeks, EXAM_INJURIES_2026.weeks, "an unreadable store adds nothing");
});
