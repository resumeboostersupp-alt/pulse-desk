import { createServerFn } from "@tanstack/react-start";
import type { Standing } from "@/lib/algo30/standing";
import type { RegisterEntry } from "@/lib/test-ledger";

let kept: { day: string; standing: Standing } | null = null;
/** What the Tests page says first. The register and the results files only change with a deploy, so one a day is kept. */
export const loadStanding = createServerFn({ method: "GET" }).handler(async (): Promise<Standing | null> => {
  try {
    const day = new Date().toISOString().slice(0, 10);
    if (kept?.day === day) return kept.standing;
    const [{ default: raw }, { verdictFor }, { standingOf }] = await Promise.all([import("../../../research/register.json?raw"), import("@/lib/test-ledger"), import("@/lib/algo30/standing")]);
    const entries = (JSON.parse(raw as string) as { entries: RegisterEntry[] }).entries.filter((e) => typeof e?.id === "string");
    const judged = await Promise.all(entries.map(async (e) => ({ id: e.id, verdict: (await verdictFor(e.id, entries)).verdict })));
    kept = { day, standing: standingOf(entries, judged, day) };
    return kept.standing;
  } catch {
    return null;
  }
});
