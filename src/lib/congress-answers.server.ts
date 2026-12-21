// tabs29: the politicians' trades tab's kept first answers (stored-answer.server.ts); the page functions and the
// collector's warm-up (page-answers.server.ts) read them. Server only.
import type { CongressLean, CongressPage, CongressSummary } from "./congress-trades.server.ts";
import { CONGRESS_FIRST, CONGRESS_TODAY } from "./congress-trades.functions.ts";

const KEPT = { refreshMs: 30 * 60_000, maxServeMs: 3 * 3600_000 } as const;
const congressParts = () => Promise.all([import("@/lib/db").then((m) => m.getSql()), import("./congress-trades.server.ts")]);
export const congressPageAnswer = { name: "congress-page", ...KEPT, compute: async (): Promise<CongressPage> => { const [sql, S] = await congressParts(); return S.loadCongressPageFrom(sql, CONGRESS_FIRST); }, keep: (p: CongressPage) => p.rows.length > 0 };
export const congressTodayAnswer = { name: "congress-today", ...KEPT, compute: async (): Promise<CongressPage> => { const [sql, S] = await congressParts(); return S.loadCongressPageFrom(sql, CONGRESS_TODAY); }, keep: (p: CongressPage) => p.rows.length > 0 };
export const congressLeanAnswer = { name: "congress-lean", ...KEPT, compute: async (): Promise<CongressLean> => { const [sql, S] = await congressParts(); return S.loadCongressLeanFrom(sql, {}); }, keep: (l: CongressLean) => l.rows > 0 };
export const congressSummaryAnswer = { name: "congress-summary", ...KEPT, compute: async (): Promise<CongressSummary> => { const [sql, S] = await congressParts(); return S.loadCongressSummaryFrom(sql, { days: 90 }); } };
