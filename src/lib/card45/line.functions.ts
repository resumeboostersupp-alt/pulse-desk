import { createServerFn } from "@tanstack/react-start";
import type { LineAnswer } from "@/lib/card45/line";

/** The open practice cards for the one line on every page. It never throws: a read that failed is "not known". */
export const loadCardLine = createServerFn({ method: "GET" })
  .validator((input: { opening: boolean }) => ({ opening: input?.opening === true }))
  .handler(async ({ data }): Promise<LineAnswer> => {
    const now = Date.now();
    try {
      const { lineAnswer } = await import("@/lib/card45/line.server");
      return await lineAnswer(async () => (await import("@/lib/db")).getSql(), now, data.opening);
    } catch {
      return { on: true, now: new Date(now).toISOString(), cards: null };
    }
  });
