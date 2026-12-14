import { createServerFn } from "@tanstack/react-start";
import type { ClientErrorsBlock } from "@/lib/client-errors";

// Browser errors for Sources › Data status (clientwatch). Store only.
export const loadClientErrors = createServerFn({ method: "GET" }).handler(async (): Promise<ClientErrorsBlock | null> => {
  try {
    const sql = await (await import("@/lib/db")).getSql();
    return await (await import("@/lib/client-errors.server")).clientErrorsBlock(sql);
  } catch {
    return null;
  }
});
