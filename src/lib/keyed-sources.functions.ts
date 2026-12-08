import { createServerFn } from "@tanstack/react-start";
import type { KeyedSources } from "@/lib/keyed-sources.server";

export type { KeyedSources } from "@/lib/keyed-sources.server";

// One GET per source, so each tab asks only for its own. The free-key ones are switched off (no request) until their key is
// set; Census indicators and crop progress need no key. TMDB and CollegeFootballData read the kept copy only (sources round 3,
// 2026-12-08): the collector's "more keyless feeds" step reads them when due.
export const loadCensusView = createServerFn({ method: "GET" }).handler(async (): Promise<KeyedSources["census"] | null> => {
  try {
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("census");
  } catch {
    return null;
  }
});
export const loadCropsView = createServerFn({ method: "GET" }).handler(async (): Promise<KeyedSources["crops"] | null> => {
  try {
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("crops");
  } catch {
    return null;
  }
});
export const loadFilmsView = createServerFn({ method: "GET" }).handler(async (): Promise<KeyedSources["films"] | null> => {
  try {
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("films", { storeOnly: true });
  } catch {
    return null;
  }
});
export const loadFootballView = createServerFn({ method: "GET" }).handler(async (): Promise<KeyedSources["football"] | null> => {
  try {
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("football", { storeOnly: true });
  } catch {
    return null;
  }
});
export const loadFinraOtcView = createServerFn({ method: "GET" }).handler(async (): Promise<KeyedSources["finra"] | null> => {
  try {
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("finra");
  } catch {
    return null;
  }
});

/** FINRA's weekly ATS and other-OTC shares for a few stocks (keyless; the whole store stays on the server). */
export const loadFinraWeeksView = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).toUpperCase().replace(/[^A-Z0-9.-]/g, "").slice(0, 12)).filter(Boolean).slice(0, 50) }))
  .handler(async ({ data }) => {
    try {
      return await (await import("@/lib/keyed-sources.server")).finraWeeksFor(data.symbols);
    } catch {
      return null;
    }
  });
