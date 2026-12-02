import { createServerFn } from "@tanstack/react-start";
import type { WrongBoard } from "@/lib/mispriced.server";

export type WrongBoardResult = WrongBoard | { failed: string };
export const isBoardFailed = (x: unknown): x is { failed: string } => x != null && typeof x === "object" && typeof (x as { failed?: unknown }).failed === "string";

/** Where the market is wrong right now (provably), where another market disagrees (unproven), and how often it has been wrong. */
export const loadWrongBoard = createServerFn({ method: "POST" })
  .validator((input: { venue?: string }) => ({ venue: input?.venue === "kalshi" || input?.venue === "polymarket" ? input.venue : undefined }))
  .handler(async ({ data }): Promise<WrongBoardResult> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { wrongBoard } = await import("@/lib/mispriced.server");
      return await wrongBoard(await getSql(), data.venue);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return { failed: /timeout|timed out|abort/i.test(message) ? "The board took too long to answer." : "The board could not be read just now." };
    }
  });
