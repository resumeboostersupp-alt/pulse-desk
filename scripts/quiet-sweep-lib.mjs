// weak2 (W1, 2026-12-23): one quiet load (?quiet=1) of every page of the site, judged on what it asked of other hosts
// and whether it drew anything. Pure parts; scripts/quiet-sweep.mjs runs them in the live check after the key shots.
// weak1's key shots check the quiet view on two pages (today, ccl-1d); this covers every tab in src/lib/nav.ts.
import { quietVerdict } from "./key-shots-lib.mjs";

/** Fewer characters than this in `main` after the load settles: the page drew nothing a reader can use. */
export const QUIET_BLANK_CHARS = 200;

/** tabs38: how long a page that looked blank is watched again before it is called blank (past BOARD_DEADLINE_MS, 30 s). */
export const SECOND_LOOK_MS = 35_000;

/** One quiet load per tab, in the nav's order, each tab once. Today is the bare address. */
export function quietTabShots(tabIds) {
  const seen = new Set();
  const out = [];
  for (const tab of tabIds) {
    if (typeof tab !== "string" || !tab || seen.has(tab)) continue;
    seen.add(tab);
    out.push({ id: `quiet-tab-${tab}`, tab, path: tab === "today" ? "/?quiet=1" : `/?tab=${encodeURIComponent(tab)}&quiet=1`, quiet: true });
  }
  return out;
}

/** The key shots' quiet verdict, plus: a page that did not load, and a page that loaded blank. */
export function sweepVerdict(rec) {
  const problems = [];
  if (rec.error) problems.push(`did not load: ${rec.error}`);
  else {
    problems.push(...quietVerdict(rec).problems);
    if (typeof rec.textChars === "number" && rec.textChars < QUIET_BLANK_CHARS) {
      // tabs38: drawn on the second look means a slow read, not a page the quiet view breaks; it stays a problem.
      const late = rec.secondLook && typeof rec.secondLook.chars === "number" && rec.secondLook.chars >= QUIET_BLANK_CHARS ? rec.secondLook : null;
      problems.push(late ? `slow in the quiet view: ${rec.textChars} characters in main at first, ${late.chars} after ${Math.round(late.afterMs / 1000)} s` : `blank in the quiet view (${rec.textChars} characters in main)`);
    }
  }
  return { clean: problems.length === 0, problems };
}

/**
 * weak3: the browser's policy reports (report-only and enforced), counted per kind and source. A report names what the
 * page tried (an eval, a connection, a frame) and, from the console message's location, which script asked. Pages
 * stay clean or dirty on the verdict above; this line only counts, so a cause can be traced and its removal seen.
 * Kinds: "eval" (unsafe-eval), "connect", "frame", "script", "other". The source is the script's file name (no query).
 */
export function policyReports(records) {
  const byKey = new Map();
  let pages = 0;
  for (const r of records) {
    const list = Array.isArray(r.cspRefusals) ? r.cspRefusals : [];
    if (list.length) pages++;
    for (const raw of list) {
      const text = typeof raw === "string" ? raw : String(raw?.text ?? "");
      const at = typeof raw === "string" ? "" : String(raw?.at ?? "");
      const kind = /unsafe-eval|Evaluating a string/i.test(text) ? "eval" : /connect/i.test(text) ? "connect" : /frame/i.test(text) ? "frame" : /script/i.test(text) ? "script" : "other";
      const source = at ? (at.split("?")[0].split("/").pop() || at).replace(/:\d+(:\d+)?$/, "") : "(no location)";
      const key = `${kind}|${source}`;
      byKey.set(key, (byKey.get(key) ?? 0) + 1);
    }
  }
  const kinds = [...byKey.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, n]) => ({ kind: k.split("|")[0], source: k.split("|").slice(1).join("|"), n }));
  return { pages, of: records.length, kinds };
}

/** The step summary: the count, then one row per page that is not clean. */
export function sweepMarkdown(records) {
  const judged = records.map((r) => ({ r, v: sweepVerdict(r) }));
  const clean = judged.filter((x) => x.v.clean).length;
  const reports = policyReports(records);
  const lines = ["## Quiet view, every page (weak2)", "", `Quiet view, every page at wide: ${clean} of ${records.length} clean.`, ""];
  lines.push(`Policy reports: ${reports.pages} of ${reports.of} pages${reports.kinds.length ? ` (${reports.kinds.map((k) => `${k.kind} from ${k.source} ×${k.n}`).join("; ")})` : ""}.`, "");
  const dirty = judged.filter((x) => !x.v.clean);
  if (dirty.length) {
    lines.push("| page | photo | problems |", "|---|---|---|");
    for (const { r, v } of dirty) lines.push(`| ${r.tab} | ${r.file ?? "(no photo)"} | ${v.problems.join("; ")} |`);
  }
  return `${lines.join("\n")}\n`;
}
