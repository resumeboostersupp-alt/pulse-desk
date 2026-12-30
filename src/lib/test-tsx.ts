// Test-only: lets `node --test` import the app's .tsx components, so a test can read what a visitor would be shown
// (renderToStaticMarkup) instead of the source text. TypeScript turns the file into plain JavaScript in memory; server
// calls are stood in for by functions that never answer. No network, no bundler.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { aliasImports } from "./test-pglite.ts";

const START = `data:text/javascript,${encodeURIComponent(`
const never = () => new Promise(() => {});
const chain = () => Object.assign(never, { middleware: chain, inputValidator: chain, validator: chain, handler: chain });
export const createServerFn = chain;
export const createMiddleware = () => ({ server: () => ({}), client: () => ({}) });
export const useServerFn = (fn) => fn;
export const createIsomorphicFn = () => ({ server: () => ({ client: (f) => f }), client: (f) => f });
`)}`;

let ready = false;
export function tsxImports(stubs: Record<string, string> = {}): void {
  if (ready) return;
  ready = true;
  aliasImports({ "@tanstack/react-start": START, ...stubs });
  registerHooks({
    load(url, context, next) {
      if (!url.startsWith("file:") || !/\.tsx?$/.test(url) || url.includes("/node_modules/")) return next(url, context);
      const source = readFileSync(fileURLToPath(url), "utf8");
      const out = ts.transpileModule(source, { fileName: fileURLToPath(url), compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, verbatimModuleSyntax: false } });
      return { format: "module", source: out.outputText.replaceAll("import.meta.env", "({})"), shortCircuit: true };
    },
  });
}

/** The words on a piece of drawn HTML, tags taken out. */
export const wordsOf = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
