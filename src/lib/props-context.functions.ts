import { createServerFn } from "@tanstack/react-start";
import type { PropsContextView } from "@/lib/props-context.server";
import type { AgreeTally } from "@/lib/props-agree.server";

export type { BookLine, GameContext, PropsContextView } from "@/lib/props-context.server";
export type { AgreeTally } from "@/lib/props-agree.server";

export type PropsContextPayload = { context: PropsContextView | null; agree: AgreeTally | null; asOf: string };

/**
 * Context for this week's player props (usage trends, defense against the position, kickoff weather, injuries, stored
 * sportsbook lines) and the forward record's counts. Asks only the readers the site already runs. Null on failure.
 */
export const loadPropsContextView = createServerFn({ method: "GET" }).handler(async (): Promise<PropsContextPayload | null> => {
  try {
    const [{ getSql }, { loadPropsContext }, { agreeTally }] = await Promise.all([import("@/lib/db"), import("@/lib/props-context.server"), import("@/lib/props-agree.server")]);
    const sql = await getSql();
    const [context, agree] = await Promise.all([loadPropsContext(Date.now(), { sql }).catch(() => null), agreeTally(sql).catch(() => null)]);
    return { context, agree, asOf: new Date().toISOString() };
  } catch {
    return null;
  }
});
