// The text a reader sees first in a component's source: JSX text between tags, with comments, <Term> bodies,
// attributes (hovers, class names) and Detailed-only lines taken out. Read by the plain-reading guards
// (plain-guard.test.ts, plain-read.test.ts). Pure; reads no file itself.
/** The JSX text a reader sees first: comments, <Term> bodies, attributes and detail-only lines taken out. */
export function visibleText(source: string): string[] {
  const out: string[] = [];
  const clean = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<Term\b[^>]*>[\s\S]*?<\/Term>/g, "<i/>")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line) && !/detail-only/.test(line));
  for (const line of clean) {
    const bare = line.replace(/\{\/\*.*?\*\/\}/g, "").replace(/\b(title|hover|aria-label|className|what|tip)=(\{`[^`]*`\}|"[^"]*"|\{"[^"]*"\})/g, "");
    for (const m of bare.matchAll(/>([^<>{}=;]*[A-Za-z][^<>{}=;]*)</g)) out.push(m[1].trim());
  }
  return out;
}

