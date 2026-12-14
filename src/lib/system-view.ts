// The "System" section of the Sources tab's Data status (infra-b, 2026-12-14; owner: "We need to upgrade the
// infrastructure of the platform"). Pure: the stored blocks /api/health?detail=1 already builds (the daily database
// check, the request tally with its callers, the Marketstack pace, the every-stock step) as plain lines, the ones
// that need a look first. The server half (system-view.server.ts) reads the same stores; no outside request.

export type Level = "green" | "amber" | "red";
export type SystemLine = { id: string; level: Level; text: string };
type Item = { id: string; level: string; text: string };
type Host = { host: string; lastDay: { requests: number; refusals: number; failures: number }; callersDay?: Array<{ caller: string; requests: number; refusals: number }> };
export type SystemInput = {
  database: { at: string | null; level: string; items: Item[] } | null;
  network: { hosts: Host[]; quotas: Array<{ id: string; level: string; text: string }> } | null;
  marketstack: { pace?: { text?: string } | null; updates?: string | null } | null;
  universe: { text?: string | null } | null;
};

export const MAX_HOSTS = 8;
/** A host is red when more than this share of its requests in the day was refused. */
export const REFUSED_RED = 0.1;
const RANK: Record<string, number> = { red: 0, amber: 1, green: 2 };
const lvl = (v: string): Level => (v === "red" || v === "amber" ? v : "green");
const n = (x: number) => Math.round(x).toLocaleString("en-US");

export function systemLines(input: SystemInput): SystemLine[] {
  const out: SystemLine[] = [];
  if (!input.database) out.push({ id: "database", level: "amber", text: "Database: no daily database check is stored yet (db-health runs it once a day)." });
  else for (const i of [...input.database.items].sort((a, b) => (RANK[a.level] ?? 2) - (RANK[b.level] ?? 2))) out.push({ id: i.id, level: lvl(i.level), text: i.text });
  if (!input.network) out.push({ id: "network", level: "amber", text: "Request load: the request tally could not be read." });
  else {
    for (const h of [...input.network.hosts].sort((a, b) => b.lastDay.requests - a.lastDay.requests).slice(0, MAX_HOSTS)) {
      const d = h.lastDay;
      const callers = (h.callersDay ?? []).filter((c) => c.requests > 0);
      const who = callers.length ? `Biggest callers: ${callers.map((c) => `${c.caller} ${n(c.requests)}`).join(", ")}.` : "Callers not counted yet.";
      out.push({ id: `host-${h.host}`, level: d.requests > 0 && d.refusals / d.requests > REFUSED_RED ? "red" : "green", text: `${h.host}: ${n(d.requests)} requests in the last 24 hours (${n(d.refusals)} refused, ${n(d.failures)} failed). ${who}` });
    }
    for (const q of input.network.quotas.filter((q) => q.level !== "green")) out.push({ id: `quota-${q.id}`, level: lvl(q.level), text: q.text });
  }
  const ms = input.marketstack;
  out.push(ms?.pace?.text ? { id: "marketstack", level: "green", text: [ms.pace.text, ms.updates].filter(Boolean).join(" ") } : { id: "marketstack", level: "amber", text: "Marketstack: its pace could not be read." });
  out.push(input.universe?.text ? { id: "universe", level: "green", text: input.universe.text } : { id: "universe", level: "amber", text: "Every stock: the step's state could not be read." });
  return out;
}
