// cicd1: the shapes by which a workflow step "succeeds" without doing its work, read from the workflow files. Used by
// scripts/workflow-silent.test.mjs (every such shape must be on its allowlist with a reason).
/** Lines of a workflow with comments removed (a quoted '#' is kept: only a '#' after a space or at the start). */
const code = (text) => text.split("\n").map((l) => l.replace(/(^|\s)#(?![{]).*$/, ""));

/** The run blocks of a workflow: [{ start, lines }] (line numbers are 1-based). */
export function runBlocks(text) {
  const lines = code(text);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:-\s+)?run:\s*(\|)?\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (!m[2]) {
      out.push({ start: i + 1, lines: [m[3]] });
      continue;
    }
    const indent = m[1].length;
    const body = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (l.trim() === "") { body.push(""); continue; }
      if (l.length - l.trimStart().length <= indent) break;
      body.push(l);
    }
    out.push({ start: i + 2, lines: body });
    i = j - 1;
  }
  return out;
}

/** The name of the step a line (1-based) is in: the nearest `- name:` at or above it ("" when the step has none). */
export function stepAt(text, line) {
  const lines = text.split("\n");
  for (let i = line - 1; i >= 0; i--) {
    const m = /^\s*-\s+name:\s*["']?(.+?)["']?\s*$/.exec(lines[i]);
    if (m) return m[1];
    if (/^\s*-\s+(?:uses|run):/.test(lines[i]) && i !== line - 1) return "";
  }
  return "";
}

/** `continue-on-error: true` lines (1-based). */
export const continueOnError = (text) => code(text).flatMap((l, i) => (/^\s*continue-on-error:\s*true\b/.test(l) ? [i + 1] : []));

/** Every silent shape in a workflow, as "kind: step name" strings (one per occurrence). */
export function silentShapes(text) {
  return [
    ...continueOnError(text).map((l) => `continue-on-error: ${stepAt(text, l)}`),
    ...curlOrTrue(text).map((l) => `curl failure ignored: ${stepAt(text, l)}`),
    ...uncheckedCodes(text).map((l) => `HTTP answer never judged: ${stepAt(text, l)}`),
  ].sort();
}

/** curl commands whose failure is thrown away: a curl (or its continuation) ending in `|| true`, `|| :` or `|| echo ...`, with no answer kept. */
export function curlOrTrue(text) {
  const out = [];
  for (const b of runBlocks(text)) {
    // Join backslash continuations into one command.
    const cmds = [];
    let cur = null;
    b.lines.forEach((l, k) => {
      if (cur == null) cur = { line: b.start + k, text: "" };
      cur.text += ` ${l.trim().replace(/\\$/, "")}`;
      if (!/\\\s*$/.test(l)) { cmds.push(cur); cur = null; }
    });
    for (const c of cmds) if (/\bcurl\b/.test(c.text) && !/\w+=\$\(\s*curl/.test(c.text) && /\|\|\s*(?:true|:|echo\b[^|&;]*)\s*\)?\s*$/.test(c.text)) out.push(c.line);
  }
  return out;
}

/**
 * HTTP answers captured and never judged: `x=$(curl ... -w "%{http_code}" ...)` where nothing after it in the same run
 * block tests $x (a test, a comparison, a case, handing it to a checker, or writing it to a file or step output that a
 * later step judges). An `echo` of it to the log alone does not count.
 */
export function uncheckedCodes(text) {
  const out = [];
  for (const b of runBlocks(text)) {
    b.lines.forEach((l, k) => {
      const m = /\b(\w+)=\$\(\s*curl\b/.exec(l);
      if (!m) return;
      // Only answers that are an HTTP status.
      const cmd = b.lines.slice(k, k + 6).join(" ");
      if (!/%\{http_code\}/.test(cmd)) return;
      const v = m[1];
      const ref = new RegExp(`\\$\\{?${v}\\b`);
      // The rest of the capture's own line after its "); " counts too (c=$(curl ...); echo "lane $c" >> lanes.txt).
      const rest = l.includes("); ") ? l.slice(l.indexOf("); ") + 3) : "";
      const used = [rest, ...b.lines.slice(k + 1)].some((x) => {
        if (!ref.test(x)) return false;
        if (/^\s*echo\b/.test(x) && !/>>?\s*\S|\|\s*tee\b/.test(x)) return false;
        return true;
      });
      if (!used) out.push(b.start + k);
    });
  }
  return out;
}

/** A run block's commands with backslash continuations joined: [{ line, text }] (line numbers are 1-based). */
function commands(block) {
  const out = [];
  let cur = null;
  block.lines.forEach((l, k) => {
    cur ??= { line: block.start + k, text: "" };
    cur.text += ` ${l.trim().replace(/\\$/, "")}`;
    if (!/\\\s*$/.test(l)) { out.push(cur); cur = null; }
  });
  if (cur) out.push(cur);
  return out;
}

/** A program that does a job's own work (not a reader of its output such as jq, cat or head). */
const WORK = /(?:^|[;&|(]\s*|\bdo\s+|\bthen\s+)(?:\w+=\S*\s+)*(?:node|npm|npx|python3?|bash\s+scripts\/\S+)\s/;

/**
 * cicd2 round 2: exit codes thrown away. GitHub runs a step with `bash -e` and no pipefail, so `node x.mjs | tee log`
 * takes tee's exit code; `node x.mjs || true` and `set +e` drop it outright.
 */
export function lostExitCodes(text) {
  const out = [];
  for (const b of runBlocks(text)) {
    let pipefail = false;
    for (const c of commands(b)) {
      if (/\bset\s+-[a-z]*o\s+pipefail\b/.test(c.text)) pipefail = true;
      if (/\bset\s+\+e\b/.test(c.text)) out.push({ line: c.line, kind: "set +e" });
      // Inside $( ... ) the value is what is kept; a pipe there is judged by what the step does with it.
      const bare = c.text.replace(/\$\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "$V").replace(/"[^"]*"|'[^']*'/g, '""').trim();
      if (!WORK.test(bare)) continue;
      if (/\|\|\s*(?:true|:)\s*$/.test(bare)) out.push({ line: c.line, kind: "exit code ignored" });
      else if (!pipefail && /(?:node|npm|npx|python3?|bash)\s[^|]*[^|]\|(?!\|)/.test(bare)) out.push({ line: c.line, kind: "pipe without pipefail" });
    }
  }
  return out;
}
