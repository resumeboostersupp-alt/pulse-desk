// Every colour class a component names must exist (bug sweep 3, 2026-12-08). Tailwind writes no rule for a class
// whose colour is not in the theme, and says nothing: "bg-accent"/"text-accent" shipped on the Crypto developer chart
// with no colour at all, and this sweep found "text-foreground" (7 places), "text-text", "bg-background/90" and
// "text-muted-foreground" the same way: bold labels that were meant to stand out read in the inherited grey.
// The test reads the theme's tokens from src/styles.css and every string in the components and routes, and fails on a
// colour utility whose colour is neither a theme token, a Tailwind palette colour, nor a non-colour value of that
// utility (text-sm, border-t, bg-transparent …).
//
//   node --experimental-strip-types --test src/lib/theme-classes.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = new Set([...readFileSync(join(SRC, "styles.css"), "utf8").matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
const PALETTE = /^(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(50|[1-9]00|950)$/;
const PLAIN = new Set(["black", "white", "transparent", "current", "inherit"]);
/** Values of each utility that are not colours. */
const OTHER: Record<string, RegExp> = {
  text: /^(xs|sm|base|lg|xl|[2-9]xl|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$/,
  bg: /^(none|fixed|local|scroll|cover|contain|auto|center|top|bottom|left|right|repeat|no-repeat|clip-[a-z]+|origin-[a-z]+|blend-[a-z-]+|gradient-to-[a-z]+|linear-to-[a-z]+|linear|radial|conic)$/,
  border: /^(\d+|[trblxyse](-\d+)?|solid|dashed|dotted|double|hidden|none|collapse|separate|spacing-.+)$/,
  ring: /^(\d+|inset|offset-.+)$/,
  outline: /^(\d+|none|hidden|solid|dashed|dotted|double|offset-.+)$/,
  divide: /^([xy](-\d+|-reverse)?|solid|dashed|dotted|double|none)$/,
  decoration: /^(\d+|auto|from-font|solid|dashed|dotted|double|wavy|clone|slice)$/,
  stroke: /^\d+$/,
  fill: /^none$/,
};
const CLASS = /(?<![\w/.-])(?:[a-z0-9-]+:)*(bg|text|border|ring|fill|stroke|divide|outline|decoration)-([a-z][a-z0-9-]*)(?:\/\d+)?(?![\w-])/g;

export function unknownColourClasses(source: string): string[] {
  const out: string[] = [];
  for (const lit of source.matchAll(/"[^"\n]*"|`[^`]*`|'[^'\n]*'/g)) {
    // Only strings that look like class lists: several space-separated utility words, no sentence punctuation.
    const text = lit[0].slice(1, -1);
    for (const m of text.matchAll(CLASS)) {
      const [whole, util, value] = m;
      if (tokens.has(value) || PLAIN.has(value) || PALETTE.test(value) || OTHER[util]?.test(value)) continue;
      // Side borders take a colour too: border-t-primary.
      const side = util === "border" ? /^[trblxyse]-(.+)$/.exec(value)?.[1] : undefined;
      if (side && (tokens.has(side) || PLAIN.has(side) || PALETTE.test(side))) continue;
      out.push(whole);
    }
  }
  return out;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

test("the theme's colour tokens are read from styles.css", () => {
  for (const t of ["bg", "surface", "fg", "muted", "primary", "up", "down", "warn", "info", "border"]) assert.ok(tokens.has(t), t);
  assert.ok(!tokens.has("accent") && !tokens.has("foreground"));
});

test("the checker flags a colour that is not in the theme and passes the ones that are", () => {
  assert.deepEqual(unknownColourClasses('<b className="text-foreground bg-accent/20 hover:text-muted-foreground">'), ["text-foreground", "bg-accent/20", "hover:text-muted-foreground"]);
  assert.deepEqual(unknownColourClasses('"text-fg bg-surface-2 border-t border-primary/40 text-xs text-right bg-amber-500/10 md:text-up divide-y divide-border stroke-down border-t-primary decoration-dotted"'), []);
});

test("no component or route names a colour class the theme does not define", () => {
  const bad: string[] = [];
  for (const dir of ["components", "routes", "lib"]) {
    for (const f of files(join(SRC, dir))) for (const c of unknownColourClasses(readFileSync(f, "utf8"))) bad.push(`${f.slice(SRC.length + 1)}: ${c}`);
  }
  assert.deepEqual(bad, []);
});
