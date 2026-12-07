import { createServerFn } from "@tanstack/react-start";

export type MacroReading = {
  id: string;
  name: string;
  unit: string;
  note: string;
  value: number;
  date: string;
  /** Set when the live source refused this server and a saved reading was used instead. */
  snapshotAt: string | null;
  states: Array<{ id: string; label: string; on: boolean | null }>;
};

/** The macro readings, kept half an hour in one kv row shared by every server instance (macro.server.ts). */
export const loadMacro = createServerFn({ method: "GET" }).handler(async (): Promise<MacroReading[]> => {
  const { readMacro } = await import("@/lib/macro.server");
  const sql = await import("@/lib/db").then((m) => m.getSql()).catch(() => null);
  return readMacro({ sql });
});
