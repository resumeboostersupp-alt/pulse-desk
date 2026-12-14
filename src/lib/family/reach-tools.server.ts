// The family MCP endpoint's personal tools (reach, nextlevel bet 11; owner YES 2026-12-14): the owner's own Claude
// client can ask for their My day and their alerts. Read-only, and always for the person the OAuth token was issued to
// (ctx.person): no argument can name anyone else. No API cost to the site and no text sent to a model by the site.
// Every import is dynamic and inside a handler, so this file loads without the bundler.
import type { Sql } from "../db.ts";
import type { Tool } from "./mcp.server.ts";

const READ_ONLY = "Read-only: it reads what Pulse Desk keeps for you; it cannot trade, order or change anything. Information only, not advice.";

export function reachTools(getSql: () => Promise<Sql>): Tool[] {
  return [
    {
      name: "my_day",
      title: "My day",
      description: `Your morning check: for each stock on your Pulse Desk watchlist, its next company events within 7 days, its last stored close and day move, and its tested range (passed on history: about 80 in 100 closes land inside) with whether the last close is inside; each bet you track with the price of the side you hold, its change since the last daily mark, when it settles and its result; market-wide releases today; your newest alerts. ${READ_ONLY}`,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async (_args, ctx) => {
        const { loadMyDay } = await import("../reach/myday.server.ts");
        const view = await loadMyDay(await getSql(), { person: ctx.person });
        return {
          data: view,
          caveats: [
            "The range is the only tested figure here (register id in rangeTest); every other figure is stored context, not a forecast.",
            "Bet prices are the exchanges' stored prices for the side held; the 'perContract' difference is arithmetic on the person's own entered price, not advice.",
            ...(view.unavailable.length ? [`Could not read just now: ${view.unavailable.join(", ")}.`] : []),
          ],
        };
      },
    },
    {
      name: "my_alerts",
      title: "My alerts",
      description: `Your Pulse Desk alerts of the last days (default 7, at most 60): a watched stock closing outside its tested range, a tracked bet settling, and the site's other alert kinds on your watchlist, each with when it was made and whether it was pushed at once. ${READ_ONLY}`,
      inputSchema: { type: "object", properties: { days: { type: "number", description: "How many days back, 1 to 60 (default 7)." } }, additionalProperties: false },
      run: async (args, ctx) => {
        const { recentAlerts } = await import("../reach/store.server.ts");
        const d = Number(args.days);
        const days = Number.isFinite(d) ? Math.max(1, Math.min(60, Math.round(d))) : 7;
        const alerts = await recentAlerts(await getSql(), ctx.person, { days, limit: 200 });
        return { data: { days, alerts: alerts.map((a) => ({ kind: a.kind, symbol: a.symbol || "–", title: a.title, body: a.body, made: a.made_at, sentAtOnce: a.immediate, released: a.released_at })) }, caveats: ["Alerts describe stored readings; only the range alert rests on a passed test. Not advice."] };
      },
    },
  ];
}
