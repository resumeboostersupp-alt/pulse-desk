import { createServerFn } from "@tanstack/react-start";
import { isGroup } from "@/lib/card44/ids";
import type { Ask, PastPage } from "@/lib/card44/keep.server";
import type { RecordLine } from "@/lib/card44/words";

const isDay = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x) && Number.isFinite(Date.parse(`${x}T12:00:00Z`)) && new Date(`${x}T12:00:00Z`).toISOString().startsWith(x);

/** One page of old cards, each with its first words; null while the switch is off. A failed read is thrown, so that the page can say so. */
export const loadPastCards = createServerFn({ method: "GET" })
  .validator((input?: { group?: string | null; day?: string | null; after?: { at: string; key: string } | null } | null): Ask => ({
    group: isGroup(input?.group) ? input.group : null,
    day: isDay(input?.day) ? input.day : null,
    after: input?.after && Number.isFinite(Date.parse(input.after.at)) ? { at: new Date(input.after.at).toISOString(), key: String(input.after.key).slice(0, 400) } : null,
  }))
  .handler(async ({ data }): Promise<PastPage | null> => {
    const [{ getSql }, { pastPage }] = await Promise.all([import("@/lib/db"), import("@/lib/card44/keep.server")]);
    return pastPage(await getSql(), data);
  });

/** Counts and days, and from a kind's own day on what its judge wrote; null while the switch is off. */
export const loadCardRecord = createServerFn({ method: "GET" }).handler(async (): Promise<RecordLine[] | null> => {
  const [{ getSql }, { recordView }] = await Promise.all([import("@/lib/db"), import("@/lib/card44/record.server")]);
  return recordView(await getSql());
});
