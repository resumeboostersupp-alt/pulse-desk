import { createServerFn } from "@tanstack/react-start";
import { cleanReport } from "@/lib/stream-delay";

/**
 * A browser's tick-to-screen summary into feed_latency (stream-delay.server.ts). Bounded and validated
 * (stream-delay.ts cleanReport); display only. Never throws; answers how many rows were kept.
 */
export const reportStreamDelay = createServerFn({ method: "POST" })
  .validator((input: { rows: unknown }) => ({ rows: cleanReport(input?.rows) }))
  .handler(async ({ data }): Promise<{ kept: number }> => {
    if (!data.rows.length) return { kept: 0 };
    try {
      const [{ getSql }, { storeDelays }] = await Promise.all([import("@/lib/db"), import("@/lib/stream-delay.server")]);
      return { kept: await storeDelays(await getSql(), data.rows) };
    } catch {
      return { kept: 0 };
    }
  });
