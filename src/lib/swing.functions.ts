import { createServerFn } from "@tanstack/react-start";
import type { SwingFor, SwingLoad } from "@/lib/swing.server";
import { plainUnavailable } from "./plain-unavailable.ts";

// The Swing setups tab's reads (swing round, 2026-12-08). Store only: the nightly list and tally (kv), the forward
// record (estimates) and a candidate's stored closes. No outside host is asked from here.

export type SwingAnswer = SwingLoad & { unavailable: string | null };

let kept: { at: number; value: SwingAnswer } | null = null;

export const loadSwing = createServerFn({ method: "GET" }).handler(async (): Promise<SwingAnswer> => {
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.value;
  try {
    const [{ getSql }, { readSwing }] = await Promise.all([import("@/lib/db"), import("@/lib/swing.server")]);
    const value: SwingAnswer = { ...(await readSwing(await getSql())), unavailable: null };
    kept = { at: Date.now(), value };
    return value;
  } catch (e) {
    return { view: null, tally: null, track: [], trackDays: 0, unavailable: plainUnavailable(e, "The stored list could not be read.", "swing.functions.ts") };
  }
});

const SYMBOL = /^[A-Z0-9.^=-]{1,12}$/;

export const loadSwingFor = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => {
    const symbol = String(input?.symbol ?? "").trim().toUpperCase();
    return { symbol: SYMBOL.test(symbol) ? symbol : "" };
  })
  .handler(async ({ data }): Promise<SwingFor | null> => {
    if (!data.symbol) return null;
    try {
      const [{ getSql }, { readSwingFor }] = await Promise.all([import("@/lib/db"), import("@/lib/swing.server")]);
      return await readSwingFor(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });
