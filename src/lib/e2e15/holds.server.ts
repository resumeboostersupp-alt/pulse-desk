// e2e15 item 5: the SEC hold every reader keeps (company-fundamentals.server.ts secPausedAt), for the pages. Store only.
import type { Sql } from "../db.ts";
import type { SourceHold } from "./holds.ts";

export async function secHoldOf(sql: Sql, now: number): Promise<SourceHold | null> {
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  const at = await secPausedAt(sql, now);
  return at == null || now >= at + 86_400_000 ? null : { at: new Date(at).toISOString(), until: new Date(at + 86_400_000).toISOString() };
}
