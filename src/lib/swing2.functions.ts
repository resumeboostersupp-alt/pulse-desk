import { createServerFn } from "@tanstack/react-start";
import type { Swing2Load } from "@/lib/swing2.server";
import { plainUnavailable } from "./plain-unavailable.ts";

// Swing round 2's read for the Swing setups tab (2026-12-08). Store only: the nightly list (kv), the tally and the
// forward record (estimates). No outside host is asked from here.

export type Swing2Answer = Swing2Load & { unavailable: string | null };

let kept: { at: number; value: Swing2Answer } | null = null;

export const loadSwing2 = createServerFn({ method: "GET" }).handler(async (): Promise<Swing2Answer> => {
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.value;
  try {
    const [{ getSql }, { readSwing2 }] = await Promise.all([import("@/lib/db"), import("@/lib/swing2.server")]);
    const value: Swing2Answer = { ...(await readSwing2(await getSql())), unavailable: null };
    kept = { at: Date.now(), value };
    return value;
  } catch (e) {
    return { view: null, tally: null, track: [], trackDays: 0, unavailable: plainUnavailable(e, "The stored list could not be read.", "swing2.functions.ts") };
  }
});
