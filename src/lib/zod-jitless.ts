// weak3 (W1, 2026-12-23): zod's object schemas probe for eval at construction (`new Function("")` in a try, zod
// v4/core/util.js allowsEval). The probe is caught, but a strict policy still reports it: every page's live-check
// record carried one report-only "Evaluating a string as JavaScript violates ... 'unsafe-eval'" line (49 of 49 quiet
// pages in live check 51338110528). jitless skips the probe; zod then parses without compiled fast paths (the only
// schemas in the page are the preview bridge's few message shapes). Imported first in src/router.tsx, so it runs
// before any schema is built.
import { config } from "zod";

config({ jitless: true });

export const ZOD_JITLESS = true;
