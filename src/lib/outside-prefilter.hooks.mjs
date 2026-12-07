/* eslint-disable @typescript-eslint/ban-ts-comment -- test-only loader, deliberately unchecked */
// @ts-nocheck
// Test-only. Loaded with `node --import` by outside-prefilter.test.ts around each outside reader's own test file:
// every function a reader module exports is wrapped so that each call whose first argument is a question, and whose
// answer is not empty, is written to the file named by PREFILTER_RECORD. The reader files themselves are not edited:
// the wrapping happens to their source as it is loaded, in this process only. No network: fetch is refused unless
// a test puts its own stub in place.
import { registerHooks } from "node:module";

const RECORDER = new URL("./outside-prefilter.recorder.mjs", import.meta.url).href;
const READER_FILE = /\/src\/lib\/outside\/([^/]+\.ts)$/;

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    const m = READER_FILE.exec(url.split("?")[0]);
    if (!m || m[1].endsWith(".test.ts") || m[1] === "types.ts" || m[1] === "readers.ts" || result.source == null) return result;
    let src = String(result.source);
    const names = new Set();
    // An exported const cannot be re-pointed at its wrapper; as a let it can, and nothing else changes.
    src = src.replace(/^export const (\w+)/gm, (_all, name) => {
      names.add(name);
      return `export let ${name}`;
    });
    for (const f of src.matchAll(/^export (?:async\s+)?function\s*\*?\s*(\w+)/gm)) names.add(f[1]);
    // `export default x;` exports the value at that moment; `export { x as default }` follows the wrapped binding.
    src = src.replace(/^export default (\w+);[ \t]*$/m, (_all, name) => `export { ${name} as default };`);
    const file = m[1];
    const wraps = [...names].map((n) => `if (typeof ${n} === "function") ${n} = __pfWrap(${JSON.stringify(file)}, ${JSON.stringify(n)}, ${n});`);
    src += `\nimport { __pfWrap } from ${JSON.stringify(RECORDER)};\n${wraps.join("\n")}\n`;
    return { ...result, source: src };
  },
});

globalThis.fetch = async (input) => {
  throw new Error(`no network in the prefilter proof (${String(input)})`);
};
