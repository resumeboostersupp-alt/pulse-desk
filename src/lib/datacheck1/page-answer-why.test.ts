// datacheck1: the 17:08Z collector run of 2026-12-22 (Watch run 51118664345) stored "weather empty (old copy kept),
// economy empty (old copy kept), props empty (old copy kept)": Kalshi had refused, every Kalshi ask of the three boards
// threw "Kalshi is cooling off after a refusal", and each board read as empty with no cause named. A priced answer that
// comes back empty while an exchange is paused now says so, and the note reads as a step cut short. Failing first: on
// main's stored-answer.server.ts the note names no cause. PGLite, no network.
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";

aliasImports({ "@/lib/db": DB_STUB });
const sql = await migratedDb();
const S = await import("../stored-answer.server.ts");
const G = await import("../bets-guard.ts");
const { noteState } = await import("../collector-budget.ts");

const T = Date.parse("2026-12-22T17:08:30Z");
const board = (name: string, rows: number) => ({ name, refreshMs: 10 * 60_000, priced: true, compute: async () => ({ rows: Array.from({ length: rows }, (_, i) => i) }), keep: (d: { rows: number[] }) => d.rows.length > 0 });

test("a priced board read as empty while Kalshi is paused names the pause, and the run reads it as cut short", async () => {
  G.forgetRefusals();
  G.noteRefusal("api.elections.kalshi.com", Date.parse("2026-12-22T17:01:00Z"), null);
  const note = await S.warmAnswer(board("dc1-weather", 0), { sql, clock: () => T });
  assert.equal(note, "dc1-weather empty: Kalshi paused after a refusal at 17:01 UTC, until 17:16 UTC (old copy kept)");
  assert.equal(noteState(`page answers: nfl stored, ${note}`), "degraded");
  G.forgetRefusals();
});

test("an empty read with no exchange paused, and a full read, keep their old notes", async () => {
  G.forgetRefusals();
  G.noteRefusal("api.example.org", T - 60_000, null);
  assert.equal(await S.warmAnswer(board("dc1-econ", 0), { sql, clock: () => T }), "dc1-econ empty (old copy kept)");
  assert.equal(await S.warmAnswer(board("dc1-props", 3), { sql, clock: () => T }), "dc1-props stored");
  G.forgetRefusals();
});
