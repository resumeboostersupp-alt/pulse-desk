// weak2 (W1, 2026-12-23): one quiet load (?quiet=1) of every page of the site, judged on what it asked of other hosts
// and whether it drew anything. Pure parts; scripts/quiet-sweep.mjs runs them in the live check after the key shots.
// weak1's key shots check the quiet view on two pages (today, ccl-1d); this covers every tab in src/lib/nav.ts.
import { quietVerdict } from "./key-shots-lib.mjs";

/** Fewer characters than this in `main` after the load settles: the page drew nothing a reader can use. */
export const QUIET_BLANK_CHARS = 200;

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
    if (typeof rec.textChars === "number" && rec.textChars < QUIET_BLANK_CHARS) problems.push(`blank in the quiet view (${rec.textChars} characters in main)`);
  }
  return { clean: problems.length === 0, problems };
}

/** The step summary: the count, then one row per page that is not clean. */
export function sweepMarkdown(records) {
  const judged = records.map((r) => ({ r, v: sweepVerdict(r) }));
  const clean = judged.filter((x) => x.v.clean).length;
  const lines = ["## Quiet view, every page (weak2)", "", `Quiet view, every page at wide: ${clean} of ${records.length} clean.`, ""];
  const dirty = judged.filter((x) => !x.v.clean);
  if (dirty.length) {
    lines.push("| page | photo | problems |", "|---|---|---|");
    for (const { r, v } of dirty) lines.push(`| ${r.tab} | ${r.file ?? "(no photo)"} | ${v.problems.join("; ")} |`);
  }
  return `${lines.join("\n")}\n`;
}
