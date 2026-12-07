/* eslint-disable @typescript-eslint/ban-ts-comment -- test-only loader, deliberately unchecked */
// @ts-nocheck
// Test-only: see outside-prefilter.hooks.mjs.
import { appendFileSync } from "node:fs";

const OUT = process.env.PREFILTER_RECORD;

function nonEmpty(v) {
  return v !== null && v !== undefined && v !== false && v !== "" && !(Array.isArray(v) && v.length === 0);
}

function record(file, name, q, v) {
  if (!OUT || !nonEmpty(v)) return;
  const s = (x) => (typeof x === "string" ? x : "");
  appendFileSync(OUT, `${JSON.stringify({ file, name, q: { title: s(q.title), category: s(q.category), rules: s(q.rules), venue: s(q.venue) } })}\n`);
}

export function __pfWrap(file, name, fn) {
  const wrapped = function (...args) {
    const out = fn.apply(this, args);
    const q = args[0];
    if (q && typeof q === "object" && typeof q.title === "string") {
      if (out && typeof out.then === "function") out.then((v) => record(file, name, q, v), () => undefined);
      else record(file, name, q, out);
    }
    return out;
  };
  Object.defineProperty(wrapped, "name", { value: fn.name });
  return wrapped;
}
