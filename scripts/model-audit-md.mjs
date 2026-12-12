// Prints research/model-audit-2026-12-08.md from src/lib/model-audit.ts (the one place the audit is written).
//   node --experimental-strip-types scripts/model-audit-md.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { auditMarkdown } from "../src/lib/model-audit.ts";

const out = fileURLToPath(new URL("../research/model-audit-2026-12-08.md", import.meta.url));
writeFileSync(out, auditMarkdown());
console.log(`wrote ${out}`);
