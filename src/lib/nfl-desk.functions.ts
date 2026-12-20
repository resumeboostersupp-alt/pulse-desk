import { createServerFn } from "@tanstack/react-start";
import type { NflDeskView } from "@/lib/nfl-data.server";
import type { PropsContext } from "@/lib/nfl-props-context";

export type { NflDeskView } from "@/lib/nfl-data.server";
export type { Matchup, NflCore, TeamView, Weather, ExchangePrice, ForwardTally, Injury, Side } from "@/lib/nfl-data";
export type { PropsContext, PropGame, PropSide, PropPlayer } from "@/lib/nfl-props-context";
export type { Anchored, AnchoredTally, Chip } from "@/lib/nfl-anchored";

/** The NFL desk: this week's matchups, team ratings, weather, stored exchange prices and the forward record. Null on failure. */
export const loadNflDeskView = createServerFn({ method: "GET" }).handler(async (): Promise<NflDeskView | null> => {
  try {
    const { loadNflDesk } = await import("@/lib/nfl-data.server");
    return await loadNflDesk();
  } catch {
    return null;
  }
});

export type NflPropsContextView = { context: PropsContext | null; coreReadAt: string | null; usageReadAt: string | null; note: string | null };

/** Props context for this week's games. Reads only stored figures and the existing player-usage loader. */
export const loadNflPropsContextView = createServerFn({ method: "GET" }).handler(async (): Promise<NflPropsContextView | null> => {
  try {
    const [{ loadNflCore }, { loadNflverseUsage }, { buildPropsContext, allowedTable }] = await Promise.all([
      import("@/lib/nfl-data.server"),
      import("@/lib/nflverse-usage.server"),
      import("@/lib/nfl-props-context"),
    ]);
    const core = await loadNflCore();
    const usage = await loadNflverseUsage().catch(() => null);
    let allowed = null;
    try {
      // What each defense gave up to each position comes from the site's own box scores (nflverse; nfl-season.server.ts).
      const [nflSeason, { buildIndex }] = await Promise.all([(async () => (await import("@/lib/nfl-season.server")).loadNflSeason())(), import("@/lib/nfl-model")]);
      const index = buildIndex(nflSeason.games, nflSeason.pos, nflSeason.throughWeek + 1);
      allowed = allowedTable(index.allowed, index.leagueAllowed, nflSeason.throughWeek);
    } catch {
      allowed = null;
    }
    if (!core.data) return { context: null, coreReadAt: null, usageReadAt: usage?.readAt ?? null, note: core.note };
    return { context: buildPropsContext(core.data, usage?.summary ?? null, allowed), coreReadAt: core.readAt, usageReadAt: usage?.readAt ?? null, note: core.note ?? usage?.note ?? null };
  } catch {
    return null;
  }
});
