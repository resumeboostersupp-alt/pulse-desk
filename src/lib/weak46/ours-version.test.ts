// weak46 (register 2026-12-28-weak46-own-chance-version): the formula behind our own Weather and Props chances cannot
// change without its version, and a pass opens nothing for another version. Reads source files only; no network.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changes, fingerprint, ROOT, STORE } from "../../../scripts/weak46-formula.mjs";
import { OURS_VERSIONS, oursField, oursVersion, testedVersion, type OursGroup } from "./ours-version.ts";

type Kept = { group: OursGroup; hash: string; units: Record<string, string>; places: string[] };
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const kept = JSON.parse(read(STORE)) as Record<string, Kept>;
const GROUPS = Object.keys(OURS_VERSIONS) as OursGroup[];

for (const group of GROUPS) {
  test(`${group}: the code our chance is worked out with is the code its version names`, async () => {
    const version = oursVersion(group), diff = changes(kept[version], await fingerprint(group));
    assert.deepEqual(diff, [], `The formula behind our own ${group} chance changed and still calls itself ${version}. Give it a new version: node scripts/weak46-formula.mjs ${group} <version>, a new last line in src/lib/weak46/ours-version.ts, and a new register entry naming both.`);
  });
}

test("each version is kept once, with its hash, and named with it in the register", () => {
  const entries = (JSON.parse(read("research/register.json")) as { entries: Array<{ id: string; versions?: string }> }).entries;
  const lines = GROUPS.flatMap((g) => OURS_VERSIONS[g].map((l) => ({ g, ...l })));
  assert.equal(new Set(lines.map((l) => l.version)).size, lines.length);
  assert.deepEqual(Object.keys(kept).sort(), lines.map((l) => l.version).sort());
  for (const l of lines) {
    assert.deepEqual([kept[l.version].group, kept[l.version].hash], [l.g, l.hash]);
    assert.ok(entries.some((e) => typeof e.versions === "string" && e.versions.includes(`${l.version} (hash ${l.hash})`)), `${l.version} with hash ${l.hash} is in no register entry's "versions"`);
  }
  assert.match(lines[0].hash, /^[0-9a-f]{16}$/);
});

test("the check sees a changed figure, a new input and a moved station, and not a comment or a new station", async () => {
  const dir = mkdtempSync(join(tmpdir(), "weak46-"));
  try {
    cpSync(join(ROOT, "src/lib"), join(dir, "src/lib"), { recursive: true, filter: (f) => !/\.test\.|-results\.ts$/.test(f) || f.endsWith("/props-results.ts") });
    const now = async (group: OursGroup, file: string, from: string, to: string) => {
      const path = join(dir, file), was = readFileSync(path, "utf8");
      assert.ok(was.includes(from), `${file}: ${from}`);
      writeFileSync(path, was.replace(from, to));
      try { return changes(kept[oursVersion(group)], await fingerprint(group, dir)); } finally { writeFileSync(path, was); }
    };
    const W = "src/lib/weather.functions.ts", P = "src/lib/props.ts", E = "src/lib/events.ts", C = "src/lib/bp11/correction.ts", B = "src/lib/props.functions.ts";
    const seen: Array<[OursGroup, string, string, string]> = [
      ["Weather", E, "DAY_AHEAD_SPREAD = 2.5", "DAY_AHEAD_SPREAD = 2.4"], ["Weather", C, "n >= 7 ?", "n >= 6 ?"], ["Weather", W, "ensemble + shift : ensemble", "ensemble + shift / 2 : ensemble"],
      ["Weather", W, '"icon_seamless"', '"gem_seamless"'], ["Weather", W, "&past_days=21", "&past_days=30"], ["Weather", W, '["KXHIGHCHI", 41.79', '["KXHIGHCHI", 41.97'], ["Weather", E, "0.2316419", "0.2316418"],
      ["Props", P, "cv: 0.75", "cv: 0.7"], ["Props", P, "8 * curve", "9 * curve"], ["Props", P, "if (n < 3) return null", "if (n < 4) return null"], ["Props", E, "0.2316419", "0.2316418"],
      ["Props", B, "recalibrate(raw, propsResults.calibration)", "recalibrate(raw, { a: 0, b: 1 })"], ["Props", B, "a.week - b.week", "b.week - a.week"],
    ];
    for (const [g, f, a, b] of seen) assert.ok((await now(g, f, a, b)).length >= 1, `${f}: ${a} -> ${b}`);
    await assert.rejects(now("Weather", W, "ensemble + shift : ensemble", "ensemble + shift + nudge : ensemble"), /now reads "nudge"/);
    for (const [g, f, a, b] of [
      ["Weather", E, "  let total = 0;", "  // a note\n  let total  =  0;"], ["Weather", W, '["KXHIGHCHI", 41.79', '["KXHIGHSEA", 47.45, -122.31, "high", "Seattle", "KSEA", 8],\n  ["KXHIGHCHI", 41.79'],
      ["Props", P, "export function defenseFactor", "export function defenceFactor"],
    ] as Array<[OursGroup, string, string, string]>) assert.deepEqual(await now(g, f, a, b), [], `${f}: ${b}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every place that writes our Weather or Props chance on a row names its version beside it", () => {
  const rows = (f: string) => read(f).match(/ours: row\.ours,.{0,60}/g) ?? [];
  assert.deepEqual(rows("src/lib/ledger.server.ts").map((r) => /oursField\("(\w+)", row\.ours\)/.exec(r)?.[1] ?? r).sort(), ["Props", "Props", "Weather"]);
  assert.deepEqual(rows("src/lib/src7/more.ts").map((r) => /oursField\("(\w+)", row\.ours\)/.exec(r)?.[1] ?? r), ["Weather"]);
  assert.deepEqual([oursField("Weather", 0.4), oursField("Props", 0), oursField("Props", null)], [{ oursV: "wx-ours-v1" }, { oursV: "props-ours-v1" }, {}]);
});

test("the version a test passed with: one name, and bare rows only from before it", () => {
  const H = 3600_000, r = (version: string | null, first: number, last: number) => ({ version, first, last });
  assert.deepEqual(testedVersion([r("a", 10 * H, 20 * H), r(null, 0, 11 * H)]), { ok: true, version: "a" });
  for (const [rows, why] of [[[], /no row/], [[r(null, 0, 1)], /no row/], [[r("a", 1, 2), r("b", 3, 4)], /more than one version \(a, b\)/], [[r("a", 10 * H, 20 * H), r(null, 0, 11 * H + 1)], /names no version/]] as Array<[ReturnType<typeof r>[], RegExp]>) {
    const got = testedVersion(rows);
    assert.ok(!got.ok && why.test(got.why), JSON.stringify(got));
  }
});
