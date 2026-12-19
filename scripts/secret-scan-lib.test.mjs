import { test } from "node:test";
import assert from "node:assert/strict";
import { scanDiff } from "./secret-scan-lib.mjs";

// Made-up values, assembled at run time so this file never holds a secret's shape itself.
const j = (...p) => p.join("");
const diffOf = (file, lines) => [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join("\n");
const ids = (file, lines) => scanDiff(diffOf(file, lines)).map((f) => f.id);

test("each secret shape is found on an added line, with its line number and never its whole value", () => {
  const lines = [
    j("-----BEGIN ", "RSA PRIVATE KEY-----"),
    j("const k = 'AK", "IA", "ABCDEFGHIJKLMNOP';"),
    j("token: gh", "p_", "a".repeat(36)),
    j("x = 'sk", "_live_", "abcdefghijklmnop1234'"),
    j("DATABASE_URL=postgres", "://app:", "s3cr3tPassw0rd@db.example.invalid/x"),
    j("const apiKey = \"", "A1b2C3d4E5f6G7h8I9j0K1l2M3", "\";"),
    j("open('/Us", "ers/somebody/Documents/x')"),
    j("auth eyJ", "hbGciOiJIUzI1NiJ9", ".eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0", ".abcdefghijklmnop"),
  ];
  const found = scanDiff(diffOf("src/a.ts", lines));
  assert.deepEqual(found.map((f) => f.id), ["private-key", "aws-key", "github-token", "stripe-key", "url-password", "assigned-secret", "home-path", "jwt"]);
  assert.deepEqual(found.map((f) => f.line), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const f of found) assert.ok(f.hint.length <= 5);
});

test("names, placeholders and runner paths are not secrets", () => {
  assert.deepEqual(
    ids("x.yml", [
      "CRON_SECRET: ${{ secrets.CRON_SECRET }}",
      "const secret = process.env.CRON_SECRET;",
      "postgres://user:password@localhost:5432/db",
      "postgres://app:${PGPASSWORD}@host/db",
      "path: /home/runner/work/x",
      "token: 'short'",
      'const password = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";',
    ]),
    [],
  );
});

test("the lock file is not read, removed lines are not read, and `secret-scan: ignore` excuses one line", () => {
  assert.deepEqual(ids("package-lock.json", [j('"x": "AK', 'IAABCDEFGHIJKLMNOP"')]), []);
  assert.deepEqual(scanDiff(["+++ b/a.ts", "@@ -1 +0,0 @@", j("-AK", "IAABCDEFGHIJKLMNOP")].join("\n")), []);
  assert.deepEqual(ids("a.ts", [j("const fake = 'AK", "IAABCDEFGHIJKLMNOP'; // secret-scan: ignore")]), []);
});
