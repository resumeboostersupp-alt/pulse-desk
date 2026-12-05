import { createServerFn } from "@tanstack/react-start";
import type { KeyedSources } from "@/lib/keyed-sources.server";

export type { KeyedSources } from "@/lib/keyed-sources.server";

// One GET per free-key source, so each tab asks only for its own. Each is switched off (no request) until its key is set.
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
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("films");
  } catch {
    return null;
  }
});
export const loadFootballView = createServerFn({ method: "GET" }).handler(async (): Promise<KeyedSources["football"] | null> => {
  try {
    return await (await import("@/lib/keyed-sources.server")).loadKeyed("football");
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
