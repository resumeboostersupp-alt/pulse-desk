import { createServerFn } from "@tanstack/react-start";
import type { Sources3View } from "@/lib/sources3.server";

export type { Sources3View } from "@/lib/sources3.server";

// Sources round 3 (2026-12-08): one GET per part, each reading the kept copy only (the collector's "more keyless feeds"
// step asks the outside hosts), so a page view makes no outside request.
export const loadDeribitOiView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["deribit"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("deribit");
  } catch {
    return null;
  }
});
export const loadBitfinexOiView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["bitfinex"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("bitfinex");
  } catch {
    return null;
  }
});
export const loadNhsnView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["nhsn"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("nhsn");
  } catch {
    return null;
  }
});
export const loadBlsDatesView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["bls"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("bls");
  } catch {
    return null;
  }
});
export const loadMptView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["mpt"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("mpt");
  } catch {
    return null;
  }
});
export const loadNbmView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["nbm"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("nbm");
  } catch {
    return null;
  }
});
export const loadCratesView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["crates"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("crates");
  } catch {
    return null;
  }
});
export const loadCgCommunityView = createServerFn({ method: "GET" }).handler(async (): Promise<Sources3View["coingecko"] | null> => {
  try {
    return await (await import("@/lib/sources3.server")).loadSources3Part("coingecko");
  } catch {
    return null;
  }
});
