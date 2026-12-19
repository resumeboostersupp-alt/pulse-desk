// The module boundary (enterprise1, 2026-12-19): nothing the browser loads may import a `.server` module as a value.
// A `.server` file holds database access, keys and outside readers; pulled into the client bundle it ships server code
// to every visitor (and fails at run time on node-only modules). Type-only imports are erased and fine; server
// functions (`*.functions.ts`) reach `.server` code by dynamic import() inside their handlers, which the build keeps
// on the server. This walks every static value import from the browser's entry points (pages, components, the
// router) and fails on the first chain that reaches a `.server` file, naming the chain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const SRC = new URL("..", import.meta.url).pathname.replace(/\/$/, "");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Static value imports and re-exports of a file (type-only ones left out). */
export function valueImports(src: string): string[] {
  const out: string[] = [];
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const m of code.matchAll(/^\s*(?:import|export)\s+(type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/gm)) {
    if (m[1]) continue;
    const spec = m[2].trim();
    const braces = /^\{([\s\S]*)\}$/.exec(spec);
    if (braces && braces[1].split(",").map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith("type "))) continue;
    out.push(m[3]);
  }
  for (const m of code.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

const isServer = (p: string) => /\.server\.tsx?$/.test(p) || /\/server\//.test(relative(SRC, p));

test("no static value import chain from a browser entry point reaches a .server module", () => {
  const entries = [...files(join(SRC, "components")), ...["routes/index.tsx", "routes/__root.tsx", "routes/s.$sym.tsx", "router.tsx"].map((p) => join(SRC, p)).filter(existsSync)];
  const seen = new Map<string, string | null>(); // file -> the file that first imported it
  const queue: string[] = [];
  for (const e of entries) {
    seen.set(e, null);
    queue.push(e);
  }
  const bad: string[] = [];
  while (queue.length) {
    const f = queue.shift()!;
    for (const spec of valueImports(readFileSync(f, "utf8"))) {
      const to = resolveImport(f, spec);
      if (!to || seen.has(to)) continue;
      seen.set(to, f);
      if (isServer(to)) {
        const chain = [to];
        for (let p: string | null | undefined = f; p; p = seen.get(p)) chain.push(p);
        bad.push(chain.reverse().map((p) => relative(SRC, p)).join(" -> "));
        continue;
      }
      queue.push(to);
    }
  }
  assert.deepEqual(bad, [], "make the import `import type`, or move the call into a server function's handler as a dynamic import()");
  assert.ok(seen.size > 100, `walked only ${seen.size} files: the walker is broken`);
});

test("the walker sees value imports and skips type-only ones", () => {
  assert.deepEqual(valueImports('import type { A } from "./a.server";\nimport { type B, type C } from "./b.server";\nimport { d } from "./d.server";\nexport { e } from "./e";\nimport "./side";'), ["./d.server", "./e", "./side"]);
});
