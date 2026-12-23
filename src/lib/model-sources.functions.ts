import { createServerFn } from "@tanstack/react-start";
import type { ModelSourcesStatus } from "@/lib/sec-history.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ModelSourcesStatus } from "@/lib/sec-history.server";

/**
 * The What works page's "Data behind the models": the SEC history test's progress or judged result and when each new
 * source was last read. From the site's own store only; the outside reads happen in the collector. No database on
 * this host: the reason is returned.
 */
export type ModelSourcesLoad = { status: ModelSourcesStatus; unavailable: null } | { status: null; unavailable: string };

export const loadModelSources = createServerFn({ method: "GET" }).handler(async (): Promise<ModelSourcesLoad> => {
  try {
    const [{ getSql }, { readModelSourcesStatus }] = await Promise.all([import("@/lib/db"), import("@/lib/sec-history.server")]);
    return { status: await readModelSourcesStatus(await getSql()), unavailable: null };
  } catch (error) {
    return { status: null, unavailable: plainUnavailable(error, "The database did not answer.", "model-sources.functions.ts") };
  }
});
