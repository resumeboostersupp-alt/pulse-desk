import { createServerFn } from "@tanstack/react-start";
import type { ModelBoard } from "@/lib/bet-models/reference.server";

export type Failed = { failed: string };

/**
 * The folded "Mismatches to watch" section on the Kalshi and Polymarket tabs: the kept picture of the collector's
 * betsmodel step. One kv read; it never asks an exchange or an outside source anything on a page view.
 */
export const loadModelBoard = createServerFn({ method: "POST" })
  .validator((input: { venue?: string }) => input)
  .handler(async ({ data }): Promise<ModelBoard | Failed> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { modelBoard } = await import("@/lib/bet-models/reference.server");
      return await modelBoard(await getSql(), String(data?.venue ?? ""));
    } catch {
      return { failed: "The mismatch list could not be read just now." };
    }
  });
