// @ts-check
// Secret scan on diffs (enterprise1, 2026-12-19). The repository is PUBLIC: a key, token, password-bearing database
// address, private key or a local home-folder path that lands in a commit is published at once. CI reads the lines a
// push ADDS (scripts/secret-scan.mjs) and fails on any of the shapes below. Names of secrets (CRON_SECRET,
// ${{ secrets.X }}, process.env.X) are fine; only values are looked for. A line that must keep such a shape (a test's
// made-up value) carries `secret-scan: ignore` on the same line. Pure.

/** @type {Array<{ id: string, re: RegExp }>} */
export const PATTERNS = [
  { id: "private-key", re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { id: "aws-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: "github-token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/ },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { id: "stripe-key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/ },
  { id: "google-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "ai-key", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/ },
  { id: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: "url-password", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:@/'"`]+:(?!password@|pass@|secret@|\$\{|\*+@|<)[^\s@/'"`]{6,}@/i },
  { id: "assigned-secret", re: /\b(?:api[_-]?key|secret|token|passw(?:or)?d|auth[_-]?key|access[_-]?key)["']?\s*[:=]\s*["'`](?=[A-Za-z0-9+/_-]*[0-9])(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{24,}["'`]/i },
  { id: "home-path", re: /(?:^|[\s'"`(=:])\/(?:Users|home)\/(?!runner\/|user\/|you\/|me\/|<|\$|\*)[A-Za-z0-9._-]+\// },
];

/** Files whose added lines are not read (lock-file integrity hashes, binary data). */
export const SKIP = [/^package-lock\.json$/, /\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|zip|gz)$/i];

/**
 * The findings in a unified diff (`git diff -U0`): each added line that has a secret's shape.
 * The matched text is never returned whole (the report itself goes to a public log): only its first 4 characters.
 * @param {string} diff
 * @returns {Array<{ file: string, line: number, id: string, hint: string }>}
 */
export function scanDiff(diff) {
  const out = [];
  let file = "";
  let skip = false;
  let line = 0;
  for (const raw of String(diff).split("\n")) {
    if (raw.startsWith("+++ ")) {
      file = raw.replace(/^\+\+\+ (?:b\/)?/, "").trim();
      skip = file === "/dev/null" || SKIP.some((re) => re.test(file));
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      const text = raw.slice(1);
      if (!skip && !/secret-scan: ignore/.test(text)) {
        for (const p of PATTERNS) {
          const m = p.re.exec(text);
          if (m) out.push({ file, line, id: p.id, hint: `${m[0].trim().slice(0, 4)}…` });
        }
      }
      line++;
    }
  }
  return out;
}
