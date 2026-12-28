// weak46: a test's line in the ledger may not go on saying "not yet run" (or "running") once a round's own notes record
// its reading. 2026-12-20-bets8-history-v3-backtest said so for a week after it was judged. Reads files only.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LEDGER, type RegisterEntry } from "../test-ledger.ts";

const RESEARCH = fileURLToPath(new URL("../../../research/", import.meta.url));
/** Every round's notes, spaces and line ends as one space. */
const notes = readdirSync(RESEARCH, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".md") && !f.startsWith("weak46/"))
  .map((f) => ({ file: f, text: readFileSync(join(RESEARCH, f), "utf8").replace(/\s+/g, " ") }));

/** What a note writes right after a test's full id once it has been read: a result, or the moment it was read. */
const READ = /^`?[)*]*(?: \([^)]*\))?[,:;]?(?: \|[^|]*\|)? ?(?:passed: |did not pass|DID NOT PASS|TOO FEW TO TELL[ .(]|verdict given|(?:was )?(?:read|judged|scored|measured)(?: once)?,? (?:at |on )?(20\d\d-\d\d-\d\d))/;
const register = (JSON.parse(readFileSync(join(RESEARCH, "register.json"), "utf8")) as { entries: RegisterEntry[] }).entries;
/** The newest day in the register: "judged 2027-03-07" is a plan, not a reading. No clock is read. */
const NEWEST = register.map((e) => String(e.registered ?? "").slice(0, 10)).filter((d) => /^20\d\d-\d\d-\d\d$/.test(d)).sort().at(-1)!;
function readIn(id: string, all: ReadonlyArray<{ file: string; text: string }>): string[] {
  const out: string[] = [];
  for (const { file, text } of all) for (let i = text.indexOf(id); i >= 0; i = text.indexOf(id, i + id.length)) {
    const after = text.slice(i + id.length, i + id.length + 200);
    const m = /^[\w-]/.test(after) ? null : READ.exec(after);
    if (m && (!m[1] || m[1] <= NEWEST)) out.push(`${file}: ${id}${after.slice(0, 120)}`);
  }
  return out;
}

const open: Array<[string, string]> = [];
for (const [id, s] of Object.entries(LEDGER)) {
  const o = await s.read(register).catch(() => null) as { verdict?: string } | null;
  if (o?.verdict === "not yet run" || o?.verdict === "running") open.push([id, o.verdict]);
}

test("no line says not yet run, or running, when a round's notes record its reading", () => {
  assert.ok(open.length > 50, String(open.length));
  assert.deepEqual(open.flatMap(([id, v]) => readIn(id, notes).map((l) => `${v}: ${l}`)), []);
});

test("the check finds the three lines this round corrected, as their notes put them, and not a plan or a mention", () => {
  const say = (text: string) => readIn("2026-01-01-x", [{ file: "n.md", text }]).length;
  for (const t of ["History v3 (2026-01-01-x): passed: none.", "the read (register 2026-01-01-x, read once at 2026-12-23T00:00Z) found", "the drawn corpus of 2026-01-01-x, read 2026-12-22 23:31Z through", "| `2026-01-01-x` | `bets8.ts#judgeV3` | verdict given; read only |", "2026-01-01-x DID NOT PASS"]) assert.equal(say(t), 1, t);
  for (const t of ["2026-01-01-x, judged 2099-03-07", "2026-01-01-x-forward, read 2026-12-22", "2026-01-01-x is judged once on the day", "| 2026-01-01-x | not yet run |"]) assert.equal(say(t), 0, t);
});
