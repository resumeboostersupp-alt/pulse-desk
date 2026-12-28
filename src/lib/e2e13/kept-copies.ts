// e2e13 item 3: every place the site holds a kept copy that could outlive a fix, found by reading the source. Pure (the
// files are handed in); scripts/kept-copies.mjs prints it. A line-based reading: it finds the writes, not what they mean.
//   memory  - a module-level store in server code. Dies with its server; a deploy starts new servers, so it cannot
//             outlive a fix. It can hide one behind an older copy it was filled from.
//   edge    - an answer the CDN keeps. Vercel keys its cache by deployment, so a deploy starts empty.
//   browser - localStorage/sessionStorage/an answer with max-age. Outlives a deploy by its own life.
//   kv      - a stored row. Outlives a deploy until its writer next runs: the only place a wrong figure can stay.
export type CopyPlace = "memory" | "edge" | "browser" | "kv";
export type CopySite = { place: CopyPlace; file: string; line: number; text: string; stamp: "build" | "rule" | null };

const PLACES: ReadonlyArray<[CopyPlace, RegExp]> = [
  ["kv", /insert into kv\b/i],
  ["edge", /s-maxage=|\bsharedCache\(/],
  ["browser", /(local|session)Storage\.setItem\(|["'`](private|public), max-age=[1-9]/],
  ["memory", /^(export )?(const|let) \w*(memo|cache|kept|held|cached|memory)\w*\b.*(new Map|= null|= \{)/i],
];
/** A stamp naming the build, or the rule the figure was worked out by, within a few lines of the write. */
const BUILD = /\bBUILD_ID\b|\bbuild\b *[,:]/;
const RULE = /\b[A-Z][A-Z0-9_]*(_VERSION|_RULE)\b|\b(rule|version|ver|rulesV|tierRule) *:/;

export function keptCopies(files: ReadonlyArray<{ file: string; text: string }>): CopySite[] {
  const out: CopySite[] = [];
  for (const { file, text } of files) {
    // The head script's own error counters and this file's patterns are not copies of a figure.
    if (/(^|\/)(client-errors|kept-copies)\.ts$/.test(file)) continue;
    const lines = text.split("\n");
    // A file that compares a copy's build stamps what it writes, wherever the value is put together.
    const compares = /\bfromOtherBuild\(/.test(text) && !/^export function fromOtherBuild/m.test(text);
    lines.forEach((l, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(l) || /\bwhat: "/.test(l)) return;
      for (const [place, re] of PLACES) {
        if (!re.test(l)) continue;
        const near = lines.slice(Math.max(0, i - 6), i + 3).join("\n");
        out.push({ place, file, line: i + 1, text: l.trim().slice(0, 160), stamp: BUILD.test(near) || (compares && place === "kv" && /saveKept/.test(near)) ? "build" : RULE.test(near) ? "rule" : null });
        break;
      }
    });
  }
  return out;
}

/** Per place: how many, and how many carry each stamp. */
export function copyCounts(sites: readonly CopySite[]): Record<CopyPlace, { n: number; files: number; build: number; rule: number; none: number }> {
  const of = (p: CopyPlace) => {
    const own = sites.filter((s) => s.place === p);
    const by = (k: CopySite["stamp"]) => own.filter((s) => s.stamp === k).length;
    return { n: own.length, files: new Set(own.map((s) => s.file)).size, build: by("build"), rule: by("rule"), none: by(null) };
  };
  return { memory: of("memory"), edge: of("edge"), browser: of("browser"), kv: of("kv") };
}
